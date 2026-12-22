// Server functions do ERP Atacado. Operações que mexem em estoque/caixa passam
// por funções SQL atômicas (erp_*), que validam a sessão admin e rodam numa
// única transação. Cada handler é autocontido (requisito do code-splitter).

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireAdminAuth } from "./adminAuth.server";

export const erpRegisterSaleFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        id: z.string().min(1).max(80).optional(),
        clientId: z.string().max(80).nullable().optional(),
        clientName: z.string().max(200).optional(),
        clientDocument: z.string().max(40).optional(),
        items: z
          .array(
            z.object({
              productId: z.string().min(1),
              name: z.string().min(1).max(300),
              code: z.string().max(80).optional(),
              quantity: z.number().int().min(1).max(100000),
              unitPrice: z.number().min(0),
              costPrice: z.number().min(0).optional(),
              priceTier: z.enum(["atacado", "varejo"]).optional(),
            }),
          )
          .min(1, "Adicione ao menos um produto"),
        discount: z.number().min(0).default(0),
        paymentMethod: z.enum([
          "dinheiro",
          "pix",
          "cartao_debito",
          "cartao_credito",
          "boleto",
          "a_prazo",
        ]),
        paymentStatus: z.enum(["pago", "a_receber"]).default("pago"),
        amountReceived: z.number().min(0).optional(),
        dueDate: z.string().max(20).optional(),
        quoteId: z.string().max(80).nullable().optional(),
        notes: z.string().max(1000).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    const { data: res, error } = await (supabaseAdmin as any).rpc(
      "erp_register_sale",
      {
        _token: ctx.adminToken,
        _sale: data,
      },
    );
    if (error) return { ok: false as const, message: error.message };
    return {
      ok: true as const,
      ...(res as { id: string; number: number; total: number; change: number }),
    };
  });

export const erpCancelSaleFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({ id: z.string().min(1), reason: z.string().max(500).optional() })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    const { error } = await (supabaseAdmin as any).rpc("erp_cancel_sale", {
      _token: ctx.adminToken,
      _id: data.id,
      _reason: data.reason ?? null,
    });
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const };
  });

export const erpSettleSaleFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        id: z.string().min(1),
        method: z
          .enum([
            "dinheiro",
            "pix",
            "cartao_debito",
            "cartao_credito",
            "boleto",
          ])
          .default("pix"),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    const { error } = await (supabaseAdmin as any).rpc("erp_settle_sale", {
      _token: ctx.adminToken,
      _id: data.id,
      _method: data.method,
    });
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const };
  });

export const erpAdjustStockFn = createServerFn({ method: "POST" })
  .inputValidator((i) =>
    z
      .object({
        productId: z.string().min(1),
        delta: z.number().int().min(-100000).max(100000),
        kind: z.enum(["entrada", "ajuste", "perda"]),
        reason: z.string().max(300).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data }) => {
    const ctx = await requireAdminAuth();
    const { data: res, error } = await (supabaseAdmin as any).rpc(
      "erp_adjust_stock",
      {
        _token: ctx.adminToken,
        _product_id: data.productId,
        _delta: data.delta,
        _kind: data.kind,
        _reason: data.reason ?? null,
      },
    );
    if (error) return { ok: false as const, message: error.message };
    return { ok: true as const, stock: (res as { stock: number }).stock };
  });
