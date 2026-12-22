// ERP Atacado — tipos, store de dados e helpers compartilhados pelas telas /admin/pdv,
// /admin/vendas, /admin/orcamentos, /admin/caixa, /admin/estoque e /admin/atacado-clientes.

import { create } from "zustand";
import {
  adminReadTableFn,
  adminUpsertFn,
  adminDeleteFn,
} from "./admin.functions";
import type { Product } from "./data";

// ---------- tipos ----------
export type PaymentMethod =
  | "dinheiro"
  | "pix"
  | "cartao_debito"
  | "cartao_credito"
  | "boleto"
  | "a_prazo";

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  dinheiro: "Dinheiro",
  pix: "PIX",
  cartao_debito: "Cartão débito",
  cartao_credito: "Cartão crédito",
  boleto: "Boleto",
  a_prazo: "A prazo (fiado)",
};

export type ErpItem = {
  productId: string;
  name: string;
  code?: string;
  quantity: number;
  unitPrice: number;
  costPrice?: number;
  priceTier?: "atacado" | "varejo";
};

export type ErpClient = {
  id: string;
  name: string;
  document: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  creditLimit: number;
  active: boolean;
  createdAt: string;
};

export type ErpSale = {
  id: string;
  number: number;
  clientId: string | null;
  clientName: string;
  clientDocument: string;
  items: ErpItem[];
  subtotal: number;
  discount: number;
  total: number;
  costTotal: number;
  paymentMethod: PaymentMethod;
  paymentStatus: "pago" | "a_receber";
  amountReceived: number | null;
  changeAmount: number;
  dueDate: string | null;
  paidAt: string | null;
  status: "concluida" | "cancelada";
  quoteId: string | null;
  seller: string;
  notes: string;
  createdAt: string;
};

export type ErpQuote = {
  id: string;
  number: number;
  clientId: string | null;
  clientName: string;
  clientDocument: string;
  clientPhone: string;
  items: ErpItem[];
  subtotal: number;
  discount: number;
  total: number;
  validUntil: string | null;
  status: "aberto" | "convertido" | "recusado";
  saleId: string | null;
  notes: string;
  createdAt: string;
};

export type CashSession = {
  id: string;
  status: "aberto" | "fechado";
  openingAmount: number;
  closingCounted: number | null;
  closingExpected: number | null;
  openedBy: string;
  notes: string;
  openedAt: string;
  closedAt: string | null;
};

export type CashEntry = {
  id: string;
  sessionId: string | null;
  kind: "venda" | "recebimento" | "suprimento" | "sangria" | "estorno";
  method: string;
  amount: number;
  description: string;
  saleId: string | null;
  createdAt: string;
};

export type StockMove = {
  id: string;
  productId: string;
  productName: string;
  delta: number;
  stockAfter: number | null;
  kind: string;
  reason: string;
  createdAt: string;
};

export type ProductPricing = {
  productId: string;
  costPrice: number;
  wholesalePrice: number | null;
  wholesaleMinQty: number;
};

// ---------- mapeadores snake_case -> camelCase ----------
const num = (v: unknown, d = 0) => (v == null || v === "" ? d : Number(v) || 0);
const arr = (v: any) => (Array.isArray(v) ? v : []);

const toClient = (r: any): ErpClient => ({
  id: r.id,
  name: r.name || "",
  document: r.document || "",
  phone: r.phone || "",
  email: r.email || "",
  address: r.address || "",
  notes: r.notes || "",
  creditLimit: num(r.credit_limit),
  active: r.active !== false,
  createdAt: r.created_at,
});

const toSale = (r: any): ErpSale => ({
  id: r.id,
  number: r.number,
  clientId: r.client_id ?? null,
  clientName: r.client_name || "Consumidor final",
  clientDocument: r.client_document || "",
  items: arr(r.items),
  subtotal: num(r.subtotal),
  discount: num(r.discount),
  total: num(r.total),
  costTotal: num(r.cost_total),
  paymentMethod: r.payment_method,
  paymentStatus: r.payment_status,
  amountReceived: r.amount_received == null ? null : num(r.amount_received),
  changeAmount: num(r.change_amount),
  dueDate: r.due_date ?? null,
  paidAt: r.paid_at ?? null,
  status: r.status,
  quoteId: r.quote_id ?? null,
  seller: r.seller || "",
  notes: r.notes || "",
  createdAt: r.created_at,
});

const toQuote = (r: any): ErpQuote => ({
  id: r.id,
  number: r.number,
  clientId: r.client_id ?? null,
  clientName: r.client_name || "",
  clientDocument: r.client_document || "",
  clientPhone: r.client_phone || "",
  items: arr(r.items),
  subtotal: num(r.subtotal),
  discount: num(r.discount),
  total: num(r.total),
  validUntil: r.valid_until ?? null,
  status: r.status,
  saleId: r.sale_id ?? null,
  notes: r.notes || "",
  createdAt: r.created_at,
});

const toSession = (r: any): CashSession => ({
  id: r.id,
  status: r.status,
  openingAmount: num(r.opening_amount),
  closingCounted: r.closing_counted == null ? null : num(r.closing_counted),
  closingExpected: r.closing_expected == null ? null : num(r.closing_expected),
  openedBy: r.opened_by || "",
  notes: r.notes || "",
  openedAt: r.opened_at,
  closedAt: r.closed_at ?? null,
});

const toEntry = (r: any): CashEntry => ({
  id: r.id,
  sessionId: r.session_id ?? null,
  kind: r.kind,
  method: r.method || "",
  amount: num(r.amount),
  description: r.description || "",
  saleId: r.sale_id ?? null,
  createdAt: r.created_at,
});

const toMove = (r: any): StockMove => ({
  id: r.id,
  productId: r.product_id,
  productName: r.product_name || "",
  delta: num(r.delta),
  stockAfter: r.stock_after == null ? null : num(r.stock_after),
  kind: r.kind,
  reason: r.reason || "",
  createdAt: r.created_at,
});

const toPricing = (r: any): ProductPricing => ({
  productId: r.product_id,
  costPrice: num(r.cost_price),
  wholesalePrice: r.wholesale_price == null ? null : num(r.wholesale_price),
  wholesaleMinQty: Math.max(1, num(r.wholesale_min_qty, 1)),
});

// ---------- store ----------
type ErpState = {
  loaded: boolean;
  loading: boolean;
  error: string | null;
  clients: ErpClient[];
  sales: ErpSale[];
  quotes: ErpQuote[];
  sessions: CashSession[];
  entries: CashEntry[];
  moves: StockMove[];
  pricing: Record<string, ProductPricing>;
  load: () => Promise<void>;
  saveClient: (c: ErpClient) => Promise<void>;
  deleteClient: (id: string) => Promise<void>;
  saveQuote: (q: ErpQuote) => Promise<void>;
  setQuoteStatus: (id: string, status: ErpQuote["status"]) => Promise<void>;
  deleteQuote: (id: string) => Promise<void>;
  savePricing: (p: ProductPricing) => Promise<void>;
  openCash: (openingAmount: number, openedBy: string) => Promise<void>;
  closeCash: (
    id: string,
    counted: number,
    expected: number,
    notes: string,
  ) => Promise<void>;
  addCashEntry: (
    kind: "suprimento" | "sangria",
    amount: number,
    description: string,
  ) => Promise<void>;
};

async function read(table: any, orderBy: string, limit = 2000) {
  const r = await adminReadTableFn({
    data: { table, limit, orderBy, orderDir: "desc" },
  });
  if (!r.ok) throw new Error(r.message);
  return r.rows as any[];
}

async function write(table: any, row: Record<string, any>, onConflict = "id") {
  const r = await adminUpsertFn({ data: { table, row, onConflict } });
  if (!r.ok) throw new Error(r.message || "Falha ao salvar");
}

export const uid = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const useErp = create<ErpState>((set, get) => ({
  loaded: false,
  loading: false,
  error: null,
  clients: [],
  sales: [],
  quotes: [],
  sessions: [],
  entries: [],
  moves: [],
  pricing: {},

  load: async () => {
    if (get().loading) return;
    set({ loading: true, error: null });
    try {
      const [clients, sales, quotes, sessions, entries, moves, prices] =
        await Promise.all([
          read("erp_clients", "name"),
          read("erp_sales", "created_at"),
          read("erp_quotes", "created_at"),
          read("erp_cash_sessions", "opened_at", 200),
          read("erp_cash_entries", "created_at"),
          read("erp_stock_moves", "created_at", 500),
          read("erp_product_prices", "updated_at"),
        ]);
      set({
        clients: clients
          .map(toClient)
          .sort((a, b) => a.name.localeCompare(b.name)),
        sales: sales.map(toSale),
        quotes: quotes.map(toQuote),
        sessions: sessions.map(toSession),
        entries: entries.map(toEntry),
        moves: moves.map(toMove),
        pricing: Object.fromEntries(
          prices.map(toPricing).map((p) => [p.productId, p]),
        ),
        loaded: true,
        loading: false,
      });
    } catch (e: any) {
      set({
        loading: false,
        error:
          e?.message?.includes("does not exist") ||
          e?.message?.includes("not allowed")
            ? "As tabelas do ERP ainda não existem no banco. Aplique a migração 20261222120000_erp_atacado.sql no Supabase."
            : e?.message || "Falha ao carregar dados do ERP",
      });
    }
  },

  saveClient: async (c) => {
    await write("erp_clients", {
      id: c.id,
      name: c.name,
      document: c.document || null,
      phone: c.phone || null,
      email: c.email || null,
      address: c.address || null,
      notes: c.notes || null,
      credit_limit: c.creditLimit,
      active: c.active,
      updated_at: new Date().toISOString(),
    });
    await get().load();
  },

  deleteClient: async (id) => {
    const r = await adminDeleteFn({
      data: { table: "erp_clients" as any, match: { id } },
    });
    if (!r.ok) throw new Error(r.message || "Falha ao excluir");
    await get().load();
  },

  saveQuote: async (q) => {
    await write("erp_quotes", {
      id: q.id,
      client_id: q.clientId,
      client_name: q.clientName,
      client_document: q.clientDocument || null,
      client_phone: q.clientPhone || null,
      items: q.items,
      subtotal: q.subtotal,
      discount: q.discount,
      total: q.total,
      valid_until: q.validUntil || null,
      status: q.status,
      notes: q.notes || null,
      updated_at: new Date().toISOString(),
    });
    await get().load();
  },

  setQuoteStatus: async (id, status) => {
    await write("erp_quotes", {
      id,
      status,
      updated_at: new Date().toISOString(),
    });
    await get().load();
  },

  deleteQuote: async (id) => {
    const r = await adminDeleteFn({
      data: { table: "erp_quotes" as any, match: { id } },
    });
    if (!r.ok) throw new Error(r.message || "Falha ao excluir");
    await get().load();
  },

  savePricing: async (p) => {
    await write(
      "erp_product_prices",
      {
        product_id: p.productId,
        cost_price: p.costPrice,
        wholesale_price: p.wholesalePrice,
        wholesale_min_qty: p.wholesaleMinQty,
        updated_at: new Date().toISOString(),
      },
      "product_id",
    );
    set((s) => ({ pricing: { ...s.pricing, [p.productId]: p } }));
  },

  openCash: async (openingAmount, openedBy) => {
    await write("erp_cash_sessions", {
      id: uid("cs"),
      status: "aberto",
      opening_amount: openingAmount,
      opened_by: openedBy,
    });
    await get().load();
  },

  closeCash: async (id, counted, expected, notes) => {
    await write("erp_cash_sessions", {
      id,
      status: "fechado",
      closing_counted: counted,
      closing_expected: expected,
      notes: notes || null,
      closed_at: new Date().toISOString(),
    });
    await get().load();
  },

  addCashEntry: async (kind, amount, description) => {
    const open = get().sessions.find((s) => s.status === "aberto");
    await write("erp_cash_entries", {
      id: uid("cx"),
      session_id: open?.id ?? null,
      kind,
      method: "dinheiro",
      amount: kind === "sangria" ? -Math.abs(amount) : Math.abs(amount),
      description,
    });
    await get().load();
  },
}));

// ---------- helpers de regra de negócio ----------

/** Preço unitário conforme a tabela (atacado/varejo) e a quantidade. */
export function unitPriceFor(
  product: Product,
  pricing: ProductPricing | undefined,
  qty: number,
  tier: "atacado" | "varejo",
): { price: number; tier: "atacado" | "varejo" } {
  if (
    tier === "atacado" &&
    pricing?.wholesalePrice != null &&
    pricing.wholesalePrice > 0 &&
    qty >= pricing.wholesaleMinQty
  ) {
    return { price: pricing.wholesalePrice, tier: "atacado" };
  }
  return { price: product.price, tier: "varejo" };
}

export const PRODUCT_CODE_PREFIX = "PRD-";

/** Próximo código sequencial livre (PRD-0001, PRD-0002...). `taken` reserva códigos já gerados na mesma leva. */
export function nextProductCode(
  products: Product[],
  taken: string[] = [],
): string {
  let max = 0;
  for (const code of [...products.map((p) => p.sku || ""), ...taken]) {
    const m = /^PRD-(\d+)$/i.exec(code.trim());
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `${PRODUCT_CODE_PREFIX}${String(max + 1).padStart(4, "0")}`;
}

export function isCodeTaken(
  products: Product[],
  code: string,
  exceptId?: string,
) {
  const c = code.trim().toLowerCase();
  return (
    !!c &&
    products.some(
      (p) => p.id !== exceptId && (p.sku || "").trim().toLowerCase() === c,
    )
  );
}

export function sumItems(items: { quantity: number; unitPrice: number }[]) {
  return items.reduce((a, i) => a + i.quantity * i.unitPrice, 0);
}

export const round2 = (n: number) =>
  Math.round((n + Number.EPSILON) * 100) / 100;

/** Converte o texto digitado (aceita vírgula) em número >= 0. */
export function parseMoney(v: string | number | undefined | null): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let t = String(v ?? "")
    .trim()
    .replace(/[^\d.,-]/g, "");
  // "1.234,56" (pt-BR): ponto é milhar, vírgula é decimal. "10.5" / "10,5": o único separador é decimal.
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : 0;
}

export const todayISO = () => new Date().toISOString().slice(0, 10);
export const isSameDay = (iso: string, ref = new Date()) => {
  const d = new Date(iso);
  return (
    d.getFullYear() === ref.getFullYear() &&
    d.getMonth() === ref.getMonth() &&
    d.getDate() === ref.getDate()
  );
};

// ---------- impressão / compartilhamento ----------
const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const fmt = (d: string) =>
  new Date(d).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });
const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

export function printErpDocument(
  kind: "venda" | "orcamento",
  doc: ErpSale | ErpQuote,
  storeName: string,
) {
  const isSale = kind === "venda";
  const title = isSale
    ? `Comprovante de venda #${doc.number}`
    : `Orçamento #${doc.number}`;
  const rows = doc.items
    .map(
      (it) => `<tr><td>${esc(it.code || "")}</td><td>${esc(it.name)}</td>
      <td class="n">${it.quantity}</td><td class="n">${brl(it.unitPrice)}</td>
      <td class="n">${brl(it.quantity * it.unitPrice)}</td></tr>`,
    )
    .join("");
  const sale = doc as ErpSale;
  const quote = doc as ErpQuote;
  const extra = isSale
    ? `<p><b>Pagamento:</b> ${esc(PAYMENT_LABEL[sale.paymentMethod])} — ${
        sale.paymentStatus === "pago"
          ? "Pago"
          : `A receber${sale.dueDate ? ` (venc. ${new Date(sale.dueDate + "T12:00").toLocaleDateString("pt-BR")})` : ""}`
      }</p>`
    : `<p><b>Validade:</b> ${quote.validUntil ? new Date(quote.validUntil + "T12:00").toLocaleDateString("pt-BR") : "—"}</p>`;
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111;margin:0;padding:24px;font-size:13px}
h1{margin:0;font-size:20px;color:#ec4899}h2{margin:2px 0 14px;font-size:15px}
table{width:100%;border-collapse:collapse;margin-top:12px}th,td{padding:7px 6px;border-bottom:1px solid #eee;text-align:left}
th{font-size:10px;text-transform:uppercase;color:#555;background:#fafafa}td.n,th.n{text-align:right;white-space:nowrap}
.tot{margin:12px 0 0 auto;width:260px}.tot div{display:flex;justify-content:space-between;padding:3px 0}.tot .g{font-size:16px;font-weight:700;border-top:2px solid #111;margin-top:4px;padding-top:6px}
.no-print{margin-bottom:16px}@media print{.no-print{display:none}body{padding:0}}
</style></head><body>
<div class="no-print"><button onclick="window.print()">Imprimir</button></div>
<h1>${esc(storeName)}</h1><h2>${esc(title)} · ${fmt(doc.createdAt)}</h2>
<p><b>Cliente:</b> ${esc(doc.clientName || "Consumidor final")}${doc.clientDocument ? ` · ${esc(doc.clientDocument)}` : ""}</p>
${extra}
<table><thead><tr><th>Código</th><th>Produto</th><th class="n">Qtd</th><th class="n">Unitário</th><th class="n">Total</th></tr></thead><tbody>${rows}</tbody></table>
<div class="tot"><div><span>Subtotal</span><span>${brl(doc.subtotal)}</span></div>
${doc.discount > 0 ? `<div><span>Desconto</span><span>- ${brl(doc.discount)}</span></div>` : ""}
<div class="g"><span>Total</span><span>${brl(doc.total)}</span></div></div>
${doc.notes ? `<p style="margin-top:16px"><b>Observações:</b> ${esc(doc.notes)}</p>` : ""}
<script>setTimeout(function(){try{window.focus();window.print()}catch(e){}},400)</script>
</body></html>`;
  const w = window.open("", "_blank", "width=820,height=900");
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  return true;
}

/** Texto pronto para enviar o orçamento por WhatsApp. */
export function quoteWhatsappText(q: ErpQuote, storeName: string) {
  const lines = q.items.map(
    (i) =>
      `• ${i.quantity}x ${i.name} — ${brl(i.unitPrice)} = ${brl(i.quantity * i.unitPrice)}`,
  );
  return [
    `*${storeName}* — Orçamento #${q.number}`,
    q.clientName ? `Cliente: ${q.clientName}` : "",
    "",
    ...lines,
    "",
    q.discount > 0 ? `Desconto: ${brl(q.discount)}` : "",
    `*Total: ${brl(q.total)}*`,
    q.validUntil
      ? `Válido até ${new Date(q.validUntil + "T12:00").toLocaleDateString("pt-BR")}`
      : "",
  ]
    .filter((l, i, a) => l !== "" || (a[i - 1] !== "" && i > 0))
    .join("\n");
}
