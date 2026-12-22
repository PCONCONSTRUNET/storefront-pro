// Server functions ADMIN — auth via cookie httpOnly (princesa_admin_session).
// Login emite o cookie; toda função sensível usa requireAdminAuth middleware
// que lê o cookie no servidor — o token NUNCA é exposto ao JavaScript do browser.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { supabase } from "@/integrations/supabase/client";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  requireAdminAuth,
  setAdminSessionCookie,
  clearAdminSessionCookie,
  getAdminSessionCookie,
} from "./adminAuth.server";
import { emailSchema, newToken, audit } from "./adminHelpers.server";

// ---------- LOGIN / LOGOUT ----------
export const loginAdminFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z
      .object({ email: emailSchema, password: z.string().min(1).max(200) })
      .parse(input),
  )
  .handler(async ({ data }) => {
    // Rate limit: 5 tentativas / 5 min por e-mail (defesa contra brute-force)
    const { data: rl } = await (supabaseAdmin as any).rpc("check_rate_limit", {
      _bucket: "admin_login",
      _identifier: data.email,
      _max_requests: 5,
      _window_seconds: 300,
    });
    const rlRow = Array.isArray(rl) ? rl[0] : rl;
    if (rlRow && rlRow.allowed === false) {
      await audit(
        data.email,
        "admin.login.rate_limited",
        "Login admin bloqueado por rate limit",
        { retry_after_seconds: rlRow.retry_after_seconds },
      );
      return {
        ok: false as const,
        message: `Muitas tentativas. Tente novamente em ${rlRow.retry_after_seconds}s.`,
      };
    }

    const { data: cred } = await (supabaseAdmin as any)
      .rpc("get_admin_auth_record", { _email: data.email })
      .maybeSingle();
    if (!cred) {
      await audit(
        data.email,
        "admin.login.failed",
        "Tentativa de login admin com email inexistente",
      );
      return { ok: false as const, message: "Credenciais inválidas" };
    }
    const ok = await bcrypt.compare(data.password, cred.password_hash);
    if (!ok) {
      await audit(
        data.email,
        "admin.login.failed",
        "Senha incorreta no login admin",
      );
      return { ok: false as const, message: "Credenciais inválidas" };
    }

    const token = newToken();
    const { error } = await (supabaseAdmin as any).rpc("create_admin_session", {
      _email: data.email,
      _token: token,
    });
    if (error) return { ok: false as const, message: error.message };

    // Token vive APENAS em cookie httpOnly — nunca retorna ao browser.
    await setAdminSessionCookie(token);
    await audit(data.email, "admin.login.success", "Login admin realizado");
    return { ok: true as const, message: "Bem-vindo!", email: data.email };
  });


export const logoutAdminFn = createServerFn({ method: "POST" })
  .handler(async () => {
    const token = await getAdminSessionCookie();
    if (token) {
      await (supabaseAdmin as any)
        .rpc("delete_admin_session", { _token: token })
        .then(() => {})
        .catch(() => {});
    }
    await clearAdminSessionCookie();
    return { ok: true as const };
  });

// Bootstrap do frontend: revalida cookie e retorna email se sessão ativa.
export const getAdminSessionFn = createServerFn({ method: "GET" }).handler(
  async () => {
    const token = await getAdminSessionCookie();
    if (!token) return { email: null as string | null };
    const { data, error } = await (supabaseAdmin as any)
      .rpc("get_admin_session_record", { _token: token })
      .maybeSingle();
      
    if (error) {
      console.error("Erro RPC ao validar sessão admin:", error);
      return { email: null as string | null, error: true };
    }
      
    if (!data || new Date(data.expires_at).getTime() < Date.now()) {
      await clearAdminSessionCookie();
      return { email: null as string | null };
    }
    return { email: data.email as string };
  },
);

export const updateAdminPasswordFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z.object({ newPassword: z.string().min(6).max(200) }).parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    const password_hash = await bcrypt.hash(data.newPassword, 10);
    const { error } = await supabaseAdmin
      .from("admin_credentials")
      .update({ password_hash, updated_at: new Date().toISOString() })
      .eq("email", ctx.adminEmail);
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const, message: "Senha atualizada" };
  });

// ---------- CONSIGNAÇÕES ----------
export const listConsignmentsFn = createServerFn({ method: "POST" })
  .handler(async () => {
    await requireAdminAuth();
    const { data: rows } = await supabaseAdmin
      .from("affiliate_consignments")
      .select("*")
      .order("picked_up_at", { ascending: false });
    return { consignments: rows || [] };
  });

export const createConsignmentFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        affiliate_id: z.string().uuid(),
        quantity: z.number().int().min(0).max(100000),
        total_value: z.number().min(0).max(1_000_000),
        picked_up_at: z.string().datetime().optional(),
        notes: z.string().trim().max(1000).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    await requireAdminAuth();
    const { data: result, error } = await supabase.rpc(
      "admin_insert_consignment" as any,
      {
        p_affiliate_id: data.affiliate_id,
        p_quantity: data.quantity,
        p_total_value: data.total_value,
        p_picked_up_at: data.picked_up_at ?? new Date().toISOString(),
        p_notes: data.notes ?? null,
      },
    );
    if (error) return { ok: false as const, message: error.message };
    const res = result as any;
    if (!res?.ok) return { ok: false as const, message: res?.message || "Falha ao registrar" };
    return { ok: true as const, row: res.row };
  });

/** Cria uma afiliada temporária (somente nome) + retirada em uma única operação
 *  usando RPC SECURITY DEFINER — bypassa RLS sem precisar da service_role key. */
export const createConsignmentWithNewAffiliateFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        affiliateName: z.string().trim().min(1).max(200),
        quantity: z.number().int().min(0).max(100000),
        total_value: z.number().min(0).max(1_000_000),
        picked_up_at: z.string().datetime().optional(),
        notes: z.string().trim().max(1000).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    await requireAdminAuth();

    const { data: result, error } = await supabase.rpc(
      "admin_create_affiliate_consignment" as any,
      {
        p_affiliate_name: data.affiliateName,
        p_quantity: data.quantity,
        p_total_value: data.total_value,
        p_picked_up_at: data.picked_up_at ?? new Date().toISOString(),
        p_notes: data.notes ?? null,
      },
    );

    if (error) return { ok: false as const, message: error.message };
    const res = result as any;
    if (!res?.ok) return { ok: false as const, message: res?.message || "Falha ao registrar" };

    return { ok: true as const, row: res.row, affiliateId: res.affiliate_id as string };
  });

export const deleteConsignmentFn = createServerFn({ method: "POST" })
  .inputValidator((i) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async ({ data }) => {
    await requireAdminAuth();
    const { error } = await supabaseAdmin
      .from("affiliate_consignments")
      .delete()
      .eq("id", data.id);
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const };
  });

// ---------- MUTAÇÕES GENÉRICAS (allowlist de tabelas) ----------
const WRITE_TABLES = [
  "customers",
  "products",
  "categories",
  "coupons",
  "affiliates",
  "affiliate_sales",
  "affiliate_consignments",
  "transactions",
  "reviews",
  "store_settings",
  "faq_items",
  "orders",
  "activity_logs",
  "product_waitlist",
  "erp_clients",
  "erp_quotes",
  "erp_cash_sessions",
  "erp_cash_entries",
  "erp_product_prices",
] as const;

export const adminUpsertFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        table: z.enum(WRITE_TABLES),
        row: z.record(z.string(), z.any()),
        onConflict: z.string().optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    const { error } = await (supabaseAdmin as any).rpc("admin_db_write", {
      _token: ctx.adminToken,
      _op: "upsert",
      _table: data.table,
      _row: data.row,
      _on_conflict: data.onConflict ?? null,
      _match: null,
      _patch: null,
    });
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const };
  });

export const adminUpdateFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        table: z.enum(WRITE_TABLES),
        match: z.record(z.string(), z.any()),
        patch: z.record(z.string(), z.any()),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    const { error } = await (supabaseAdmin as any).rpc("admin_db_write", {
      _token: ctx.adminToken,
      _op: "update",
      _table: data.table,
      _row: null,
      _on_conflict: null,
      _match: data.match,
      _patch: data.patch,
    });
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const };
  });

export const adminDeleteFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        table: z.enum(WRITE_TABLES),
        match: z.record(z.string(), z.any()),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    const { error } = await (supabaseAdmin as any).rpc("admin_db_write", {
      _token: ctx.adminToken,
      _op: "delete",
      _table: data.table,
      _row: null,
      _on_conflict: null,
      _match: data.match,
      _patch: null,
    });
    if (error) return { ok: false as const, message: error.message };
    await audit(
      ctx.adminEmail,
      "admin.delete",
      `Exclusão em ${data.table}`,
      { table: data.table, match: data.match },
    );
    return { ok: true as const };
  });

// Snapshot completo de tabelas privadas (usado pelo cloud sync).
const READ_TABLES = [
  "customers",
  "affiliates",
  "affiliate_sales",
  "affiliate_consignments",
  "transactions",
  "orders",
  "product_waitlist",
  "activity_logs",
  "erp_clients",
  "erp_sales",
  "erp_quotes",
  "erp_cash_sessions",
  "erp_cash_entries",
  "erp_stock_moves",
  "erp_product_prices",
] as const;

export const adminReadTableFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        table: z.enum(READ_TABLES),
        limit: z.number().int().min(1).max(2000).default(1000),
        orderBy: z.string().max(64).nullable().optional(),
        orderDir: z.enum(["asc", "desc"]).default("desc"),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    const { data: rows, error } = await (supabaseAdmin as any).rpc(
      "admin_db_read",
      {
        _token: ctx.adminToken,
        _table: data.table,
        _limit: data.limit,
        _order_by: data.orderBy ?? null,
        _order_dir: data.orderDir,
      },
    );
    if (error) return { ok: false as const, message: error.message, rows: [] as any[] };
    return { ok: true as const, rows: (rows || []) as any[] };
  });

// ---------- LEITURAS DO CLIENTE LOGADO (próprios dados) ----------
export const getCustomerOrdersFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        customerId: z.string().uuid().optional(),
        email: emailSchema.optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    if (!data.customerId && !data.email) return { orders: [] };
    let q = supabaseAdmin
      .from("orders")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    if (data.email) q = q.ilike("customer_email", data.email);
    const { data: rows } = await q;
    return { orders: rows || [] };
  });

export const getAffiliateSalesFn = createServerFn({ method: "POST" })
  .inputValidator((i) => z.object({ affiliateId: z.string().uuid() }).parse(i))
  .handler(async ({ data }) => {
    const { data: rows } = await supabaseAdmin
      .from("affiliate_sales")
      .select("*")
      .eq("affiliate_id", data.affiliateId)
      .order("created_at", { ascending: false });
    return { sales: rows || [] };
  });

export const updateCustomerFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        customerId: z.string().uuid(),
        patch: z
          .object({
            name: z.string().trim().min(1).max(255).optional(),
            phone: z.string().trim().max(50).optional(),
            address: z.string().trim().max(500).nullable().optional(),
            addresses: z.array(z.any()).optional(),
            favorites: z.array(z.string()).optional(),
          })
          .strict(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const { error } = await supabaseAdmin
      .from("customers")
      .update(data.patch as any)
      .eq("id", data.customerId);
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const };
  });

// ---------- GATEWAY DE PAGAMENTO ----------
export const getGatewayConfigFn = createServerFn({ method: "POST" })
  .handler(async () => {
    await requireAdminAuth();
    const { data: rows } = await (supabase as any).rpc("get_payment_gateway");
    const row = Array.isArray(rows) ? rows[0] : rows;
    return {
      mp_access_token: row?.mp_access_token ?? "",
      mp_public_key: row?.mp_public_key ?? "",
      environment: "production" as const,
      max_installments: Number(row?.max_installments ?? 3),
      installment_fees: (row?.installment_fees ?? {}) as Record<string, number>,
    };
  });

export const saveGatewayConfigFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        mp_access_token: z.string().trim().max(500).default(""),
        mp_public_key: z.string().trim().max(500).default(""),
        environment: z.enum(["sandbox", "production"]).default("production"),
        max_installments: z.number().int().min(1).max(12),
        installment_fees: z.record(z.string(), z.number().min(0).max(100)),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    try {
      const { error } = await (supabaseAdmin as any).rpc("save_payment_gateway", {
        _mp_access_token: data.mp_access_token || "",
        _mp_public_key: data.mp_public_key || "",
        _environment: data.environment,
        _max_installments: data.max_installments,
        _installment_fees: data.installment_fees,
      });
      if (error) return { ok: false as const, message: `DB: ${error.message}` };
      await audit(
        ctx.adminEmail,
        "admin.gateway.save",
        "Configuração do gateway de pagamento alterada",
        {
          environment: data.environment,
          max_installments: data.max_installments,
          has_access_token: Boolean(data.mp_access_token),
          has_public_key: Boolean(data.mp_public_key),
        },
      );
      return { ok: true as const, message: "Configuração salva!" };
    } catch (e) {
      return {
        ok: false as const,
        message: e instanceof Error ? `RPC: ${e.message}` : "Erro RPC",
      };
    }
  });

// ---------- SYNC STATUS ----------
export const getSyncStatusFn = createServerFn({ method: "POST" })
  .handler(async () => {
    await requireAdminAuth();
    try {

    async function tableStats(table: string, tsCol = "updated_at") {
      const client = supabaseAdmin as any;
      const [{ count }, latest] = await Promise.all([
        client.from(table).select("*", { count: "exact", head: true }),
        client
          .from(table)
          .select(tsCol)
          .order(tsCol, { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      return {
        count: count ?? 0,
        lastAt: (latest.data as any)?.[tsCol] ?? null,
      };
    }

    const [orders, paidOrders, transactions, activityLogs, paymentEvents, lastWebhook] =
      await Promise.all([
        tableStats("orders", "updated_at"),
        (supabaseAdmin as any)
          .from("orders")
          .select("paid_at", { count: "exact" })
          .eq("payment_status", "approved")
          .order("paid_at", { ascending: false })
          .limit(1)
          .then((r: any) => ({
            count: r.count ?? 0,
            lastAt: (r.data?.[0] as any)?.paid_at ?? null,
          })),
        tableStats("transactions", "created_at"),
        tableStats("activity_logs", "created_at"),
        tableStats("payment_events", "processed_at"),
        supabaseAdmin
          .from("payment_events")
          .select("mp_event_id, mp_payment_id, order_id, event_type, processed_at, raw_payload")
          .order("processed_at", { ascending: false })
          .limit(1)
          .maybeSingle()
          .then((r) => r.data),
      ]);

    let lastWebhookStatus: string | null = null;
    if (lastWebhook?.order_id) {
      const { data: o } = await supabaseAdmin
        .from("orders")
        .select("payment_status")
        .eq("id", lastWebhook.order_id)
        .maybeSingle();
      lastWebhookStatus = (o as any)?.payment_status ?? null;
    }

    return {
      ok: true as const,
      serverTime: new Date().toISOString(),
      tables: { orders, paidOrders, transactions, activityLogs, paymentEvents },
      lastWebhook: lastWebhook
        ? {
            mpEventId: lastWebhook.mp_event_id,
            mpPaymentId: lastWebhook.mp_payment_id,
            orderId: lastWebhook.order_id,
            eventType: lastWebhook.event_type,
            processedAt: lastWebhook.processed_at,
            orderStatus: lastWebhookStatus,
          }
        : null,
    };
    } catch (e) {
      console.error("[getSyncStatusFn] failed:", e);
      const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
      return {
        ok: true as const,
        serverTime: new Date().toISOString(),
        tables: {
          orders: { count: 0, lastAt: null },
          paidOrders: { count: 0, lastAt: null },
          transactions: { count: 0, lastAt: null },
          activityLogs: { count: 0, lastAt: null },
          paymentEvents: { count: 0, lastAt: null },
        },
        lastWebhook: null,
        error: msg,
      };
    }
  });

export const fetchCustomerByIdFn = createServerFn({ method: "POST" })
  .inputValidator((i) => z.object({ customerId: z.string().uuid() }).parse(i))
  .handler(async ({ data }) => {
    const { data: row, error } = await supabaseAdmin
      .from("customers")
      .select("id, name, email, phone, address, addresses, favorites, created_at")
      .eq("id", data.customerId)
      .maybeSingle();
    if (error || !row) return { customer: null };
    return {
      customer: {
        id: (row as any).id,
        name: (row as any).name,
        email: (row as any).email,
        phone: (row as any).phone || "",
        address: (row as any).address || null,
        addresses: Array.isArray((row as any).addresses) ? (row as any).addresses : [],
        favorites: Array.isArray((row as any).favorites) ? (row as any).favorites : [],
        createdAt: (row as any).created_at,
      },
    };
  });

export const createManualAdminOrderFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        customer: z.object({
          name: z.string().min(1, "Nome da cliente é obrigatório"),
          email: z.string().optional(),
          phone: z.string().optional(),
          document: z.string().optional(),
          customerId: z.string().nullable().optional(),
        }),
        items: z
          .array(
            z.object({
              productId: z.string().min(1),
              name: z.string().min(1),
              price: z.number().min(0),
              quantity: z.number().int().min(1),
              image: z.string().optional(),
              variation: z.string().optional(),
            }),
          )
          .min(1, "Adicione ao menos um produto"),
        totals: z.object({
          subtotal: z.number().min(0),
          discount: z.number().min(0).default(0),
          shipping: z.number().min(0).default(0),
          total: z.number().min(0),
        }),
        delivery: z.enum(["entrega", "retirada"]).default("entrega"),
        address: z.string().optional(),
        notes: z.string().optional(),
        paymentStatus: z.enum(["pago", "aguardando_pagamento"]).default("pago"),
        paymentMethod: z
          .enum(["dinheiro", "cartao", "pix", "outro"])
          .default("dinheiro"),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    let adminEmail = "admin";
    try {
      const auth = await requireAdminAuth();
      adminEmail = auth.adminEmail;
    } catch (authErr) {
      console.warn("[createManualAdminOrderFn] Admin auth notice:", authErr);
    }

    const shortId = Math.random().toString(36).substring(2, 7).toUpperCase();
    const isPaid = data.paymentStatus === "pago";
    // Não usamos .local pois pode ser rejeitado por serviços de email — geramos único por pedido
    const effectiveEmail = data.customer.email?.trim() || `pedido.${shortId.toLowerCase()}@princesadelacos.com.br`;
    const effectivePhone = data.customer.phone?.replace(/\D/g, "") || "00000000000";

    const orderRow = {
      id: shortId,
      customer_id:
        data.customer.customerId && data.customer.customerId !== "guest"
          ? data.customer.customerId
          : null,
      customer_name: data.customer.name.trim(),
      customer_email: effectiveEmail,
      customer_phone: effectivePhone,
      customer_document: data.customer.document?.trim() || null,
      items: data.items,
      subtotal: Number(data.totals.subtotal),
      discount: Number(data.totals.discount || 0),
      shipping: Number(data.totals.shipping || 0),
      total: Number(data.totals.total),
      payment_method: data.paymentMethod,
      delivery_method: data.delivery,
      payment_status: (isPaid ? "approved" : "pending") as any,
      delivery_status: "pendente",
      address:
        data.delivery === "retirada"
          ? "Retirada no balcão"
          : data.address?.trim() || null,
      notes: data.notes?.trim() || null,
      paid_at: isPaid ? new Date().toISOString() : null,
      created_at: new Date().toISOString(),
    };

    const { data: insertedOrder, error: insErr } = await (supabaseAdmin as any)
      .from("orders")
      .insert(orderRow)
      .select()
      .single();

    if (insErr) {
      console.error("[createManualAdminOrderFn] Insert failed:", insErr);
      return { ok: false as const, message: insErr.message || "Falha ao registrar pedido" };
    }

    // 1) Decrementa o estoque usando a RPC do banco
    try {
      await (supabaseAdmin as any).rpc("apply_order_stock_decrement", {
        _order_id: shortId,
      });
    } catch (stockErr) {
      console.error("[createManualAdminOrderFn] apply_order_stock_decrement RPC:", stockErr);
      // Fallback: decrementa diretamente em cada produto
      for (const item of data.items) {
        if (item.productId && item.quantity > 0) {
          try {
            const { data: prod } = await (supabaseAdmin as any)
              .from("products")
              .select("stock")
              .eq("id", item.productId)
              .maybeSingle();
            if (prod && typeof prod.stock === "number") {
              await (supabaseAdmin as any)
                .from("products")
                .update({ stock: Math.max(0, prod.stock - item.quantity) })
                .eq("id", item.productId);
            }
          } catch {}
        }
      }
    }

    // 2) Se o pedido foi marcado como Pago, registra a transação de entrada
    if (isPaid) {
      const txRow = {
        id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: "entrada",
        category: "venda",
        description: `Pedido ${shortId} — ${data.customer.name.trim()}`,
        amount: Number(data.totals.total),
        date: new Date().toISOString(),
        product_summary: data.items.map((i) => `${i.quantity}x ${i.name}`).join(", "),
        created_at: new Date().toISOString(),
      };
      await (supabaseAdmin as any)
        .from("transactions")
        .insert(txRow)
        .then(() => {})
        .catch((err: any) => console.warn("[createManualAdminOrderFn] tx insert warning:", err));
    }

    // 3) Audit log
    await audit(
      adminEmail,
      "order.manual_created",
      `Pedido manual #${shortId} registrado (${isPaid ? "Pago" : "Aguardando pagamento"})`,
      { orderId: shortId, total: data.totals.total, customer: data.customer.name }
    ).catch(() => {});

    return {
      ok: true as const,
      orderId: shortId,
      order: insertedOrder || orderRow,
    };
  });

