import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  FileText,
  Landmark,
  Printer,
  QrCode,
  ShoppingCart,
  Wallet,
} from "lucide-react";
import { AdminLayout } from "@/components/AdminLayout";
import {
  CartLines,
  Field,
  Panel,
  ProductSearch,
  addProductToLines,
  inputCls,
} from "@/components/erp/shared";
import { useStore } from "@/lib/store";
import { brl } from "@/lib/format";
import { erpRegisterSaleFn } from "@/lib/erp.functions";
import {
  PAYMENT_LABEL,
  printErpDocument,
  round2,
  sumItems,
  uid,
  useErp,
  type ErpItem,
  type ErpSale,
  type PaymentMethod,
  unitPriceFor,
} from "@/lib/erp";

export const Route = createFileRoute("/admin/pdv")({
  validateSearch: (s: Record<string, unknown>) => ({
    orcamento: typeof s.orcamento === "string" ? s.orcamento : undefined,
  }),
  component: Page,
});

const METHODS: { id: PaymentMethod; icon: typeof Banknote }[] = [
  { id: "dinheiro", icon: Banknote },
  { id: "pix", icon: QrCode },
  { id: "cartao_debito", icon: CreditCard },
  { id: "cartao_credito", icon: CreditCard },
  { id: "boleto", icon: FileText },
  { id: "a_prazo", icon: Landmark },
];

function Page() {
  const erp = useErp();
  const { orcamento } = Route.useSearch();
  useEffect(() => {
    if (!erp.loaded) void erp.load();
  }, [erp.loaded]);

  const openSession = erp.sessions.find((s) => s.status === "aberto");

  return (
    <AdminLayout title="Caixa / PDV">
      {erp.error && (
        <div className="mb-4 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-sm p-3">
          {erp.error}
        </div>
      )}
      {!erp.loaded && !erp.error ? (
        <div className="text-center text-muted-foreground py-16 text-sm">
          Carregando...
        </div>
      ) : !openSession ? (
        <OpenCash />
      ) : (
        <Register quoteId={orcamento} />
      )}
    </AdminLayout>
  );
}

function OpenCash() {
  const { openCash } = useErp();
  const [amount, setAmount] = useState("0");
  const [busy, setBusy] = useState(false);
  return (
    <Panel className="max-w-md mx-auto p-6 text-center space-y-4">
      <div className="w-14 h-14 mx-auto rounded-full bg-primary/10 text-primary grid place-items-center">
        <Wallet className="h-7 w-7" />
      </div>
      <div>
        <h2 className="text-lg font-bold">Caixa fechado</h2>
        <p className="text-sm text-muted-foreground">
          Informe o troco inicial (dinheiro na gaveta) para começar a vender.
        </p>
      </div>
      <Field label="Valor de abertura (R$)" className="text-left">
        <input
          type="number"
          min={0}
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className={inputCls}
        />
      </Field>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await openCash(Math.max(0, parseFloat(amount) || 0), "admin");
            toast.success("Caixa aberto");
          } catch (e: any) {
            toast.error(e?.message || "Não foi possível abrir o caixa");
          } finally {
            setBusy(false);
          }
        }}
        className="w-full h-11 rounded-xl gradient-primary text-primary-foreground font-semibold disabled:opacity-60"
      >
        Abrir caixa
      </button>
    </Panel>
  );
}

function Register({ quoteId }: { quoteId?: string }) {
  const products = useStore((s) => s.products);
  const settings = useStore((s) => s.settings);
  const { clients, sales, quotes, pricing, load } = useErp();

  const [tier, setTier] = useState<"atacado" | "varejo">("atacado");
  const [lines, setLines] = useState<ErpItem[]>([]);
  const [clientId, setClientId] = useState("");
  const [discountText, setDiscountText] = useState("");
  const [discountMode, setDiscountMode] = useState<"R$" | "%">("R$");
  const [method, setMethod] = useState<PaymentMethod>("dinheiro");
  const [received, setReceived] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<ErpSale | null>(null);
  const saleId = useRef(uid("vd"));
  const loadedQuote = useRef<string | null>(null);

  // carrega orçamento aberto para virar venda
  useEffect(() => {
    if (!quoteId || loadedQuote.current === quoteId) return;
    const q = quotes.find((x) => x.id === quoteId);
    if (!q || q.status !== "aberto") return;
    loadedQuote.current = quoteId;
    setLines(q.items);
    setClientId(q.clientId || "");
    setNotes(q.notes);
    if (q.discount > 0) {
      setDiscountMode("R$");
      setDiscountText(String(q.discount));
    }
    toast.info(`Orçamento #${q.number} carregado`);
  }, [quoteId, quotes]);

  const client = clients.find((c) => c.id === clientId);
  const subtotal = round2(sumItems(lines));
  const discount = useMemo(() => {
    const v = parseFloat(discountText.replace(",", ".")) || 0;
    const d = discountMode === "%" ? (subtotal * Math.min(v, 100)) / 100 : v;
    return round2(Math.min(Math.max(d, 0), subtotal));
  }, [discountText, discountMode, subtotal]);
  const total = round2(subtotal - discount);
  const receivedNum = parseFloat(received.replace(",", ".")) || 0;
  const change =
    method === "dinheiro" && receivedNum > 0 ? round2(receivedNum - total) : 0;
  const deferred = method === "a_prazo" || method === "boleto";

  const owed = useMemo(
    () =>
      clientId
        ? sales
            .filter(
              (s) =>
                s.clientId === clientId &&
                s.status === "concluida" &&
                s.paymentStatus === "a_receber",
            )
            .reduce((a, s) => a + s.total, 0)
        : 0,
    [sales, clientId],
  );

  // trocar a tabela recalcula linhas cujo preço não foi editado à mão
  const changeTier = (t: "atacado" | "varejo") => {
    setTier(t);
    setLines((ls) =>
      ls.map((l) => {
        const p = products.find((x) => x.id === l.productId);
        if (!p) return l;
        const auto =
          l.unitPrice ===
          unitPriceFor(p, pricing[p.id], l.quantity, tier).price;
        if (!auto) return l;
        const u = unitPriceFor(p, pricing[p.id], l.quantity, t);
        return { ...l, unitPrice: u.price, priceTier: u.tier };
      }),
    );
  };

  const reset = () => {
    setLines([]);
    setClientId("");
    setDiscountText("");
    setReceived("");
    setDueDate("");
    setNotes("");
    setMethod("dinheiro");
    saleId.current = uid("vd");
    loadedQuote.current = null;
  };

  const finalize = async () => {
    if (lines.length === 0) return toast.error("Adicione ao menos um produto");
    if (method === "dinheiro" && receivedNum > 0 && receivedNum < total)
      return toast.error("Valor recebido menor que o total");
    if (deferred && !client)
      return toast.error("Selecione um cliente para vendas a prazo/boleto");
    if (
      deferred &&
      client &&
      client.creditLimit > 0 &&
      owed + total > client.creditLimit
    )
      return toast.error(
        `Limite de crédito excedido (${brl(owed)} em aberto + ${brl(total)} > ${brl(client.creditLimit)})`,
      );
    setBusy(true);
    try {
      const r = await erpRegisterSaleFn({
        data: {
          id: saleId.current,
          clientId: client?.id ?? null,
          clientName: client?.name || "Consumidor final",
          clientDocument: client?.document || undefined,
          items: lines.map((l) => ({
            productId: l.productId,
            name: l.name,
            code: l.code,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            costPrice: l.costPrice ?? 0,
            priceTier: l.priceTier,
          })),
          discount,
          paymentMethod: method,
          paymentStatus: deferred ? "a_receber" : "pago",
          amountReceived:
            method === "dinheiro" && receivedNum > 0 ? receivedNum : undefined,
          dueDate: deferred && dueDate ? dueDate : undefined,
          quoteId:
            quoteId && loadedQuote.current === quoteId ? quoteId : undefined,
          notes: notes || undefined,
        },
      });
      if (!r.ok) {
        toast.error(r.message);
        return;
      }
      await Promise.all([
        load(),
        useStore
          .getState()
          .sync()
          .catch(() => {}),
      ]);
      const sale = useErp.getState().sales.find((s) => s.id === r.id) || null;
      setDone(sale);
      reset();
      toast.success(`Venda #${r.number} registrada`);
    } catch (e: any) {
      toast.error(e?.message || "Falha ao registrar a venda");
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <Panel className="max-w-md mx-auto p-6 text-center space-y-4">
        <CheckCircle2 className="h-14 w-14 mx-auto text-emerald-500" />
        <div>
          <h2 className="text-lg font-bold">Venda #{done.number} concluída</h2>
          <div className="text-2xl font-bold text-primary mt-1">
            {brl(done.total)}
          </div>
          {done.changeAmount > 0 && (
            <div className="text-sm mt-1">
              Troco: <b>{brl(done.changeAmount)}</b>
            </div>
          )}
          {done.paymentStatus === "a_receber" && (
            <div className="text-sm text-amber-600 mt-1">
              Lançada como conta a receber
            </div>
          )}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => printErpDocument("venda", done, settings.storeName)}
            className="flex-1 h-11 rounded-xl border border-border font-semibold flex items-center justify-center gap-2"
          >
            <Printer className="h-4 w-4" /> Comprovante
          </button>
          <button
            onClick={() => setDone(null)}
            className="flex-1 h-11 rounded-xl gradient-primary text-primary-foreground font-semibold"
          >
            Nova venda
          </button>
        </div>
        <Link
          to="/admin/vendas"
          className="block text-xs text-muted-foreground hover:text-primary"
        >
          Ver todas as vendas
        </Link>
      </Panel>
    );

  return (
    <div className="grid lg:grid-cols-[1fr_420px] gap-4 items-start">
      <Panel className="p-4">
        <div className="flex items-center justify-between mb-3 gap-2 flex-wrap">
          <h2 className="font-bold flex items-center gap-2">
            <ShoppingCart className="h-4 w-4" /> Produtos
          </h2>
          <div className="flex p-1 bg-muted rounded-xl text-xs font-semibold">
            {(["atacado", "varejo"] as const).map((t) => (
              <button
                key={t}
                onClick={() => changeTier(t)}
                className={`px-3 h-7 rounded-lg capitalize ${tier === t ? "bg-card shadow text-foreground" : "text-muted-foreground"}`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <ProductSearch
          autoFocus
          products={products}
          pricing={pricing}
          tier={tier}
          onPick={(p) => {
            const r = addProductToLines(lines, p, pricing, tier);
            if (r.warning) toast.warning(r.warning);
            setLines(r.lines);
          }}
        />
      </Panel>

      <Panel className="p-4 space-y-3 lg:sticky lg:top-0">
        <Field label="Cliente">
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className={inputCls}
          >
            <option value="">Consumidor final</option>
            {clients
              .filter((c) => c.active)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.document ? ` — ${c.document}` : ""}
                </option>
              ))}
          </select>
          {client && owed > 0 && (
            <span className="text-[11px] text-amber-600 mt-1 block">
              Em aberto: {brl(owed)}
              {client.creditLimit > 0
                ? ` de ${brl(client.creditLimit)} de limite`
                : ""}
            </span>
          )}
        </Field>

        <CartLines
          lines={lines}
          products={products}
          pricing={pricing}
          tier={tier}
          onChange={setLines}
        />

        <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
          <Field label="Desconto">
            <input
              value={discountText}
              onChange={(e) => setDiscountText(e.target.value)}
              placeholder="0"
              inputMode="decimal"
              className={inputCls}
            />
          </Field>
          <div className="flex p-1 bg-muted rounded-xl text-xs font-semibold h-10">
            {(["R$", "%"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setDiscountMode(m)}
                className={`px-3 rounded-lg ${discountMode === m ? "bg-card shadow" : "text-muted-foreground"}`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="text-xs font-medium text-muted-foreground mb-1 block">
            Pagamento
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {METHODS.map(({ id, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setMethod(id)}
                className={`h-14 rounded-xl border text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  method === id
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border bg-background hover:bg-muted"
                }`}
              >
                <Icon className="h-4 w-4" /> {PAYMENT_LABEL[id]}
              </button>
            ))}
          </div>
        </div>

        {method === "dinheiro" && (
          <Field label="Valor recebido (opcional)">
            <input
              value={received}
              onChange={(e) => setReceived(e.target.value)}
              inputMode="decimal"
              placeholder={String(total || "")}
              className={inputCls}
            />
            {receivedNum > 0 && (
              <span
                className={`text-xs mt-1 block font-semibold ${change < 0 ? "text-destructive" : "text-emerald-600"}`}
              >
                {change < 0
                  ? `Faltam ${brl(-change)}`
                  : `Troco: ${brl(change)}`}
              </span>
            )}
          </Field>
        )}
        {deferred && (
          <Field label="Vencimento">
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className={inputCls}
            />
          </Field>
        )}
        <Field label="Observações">
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputCls}
          />
        </Field>

        <div className="border-t border-border pt-3 space-y-1 text-sm">
          <div className="flex justify-between text-muted-foreground">
            <span>Subtotal</span>
            <span>{brl(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between text-muted-foreground">
              <span>Desconto</span>
              <span>- {brl(discount)}</span>
            </div>
          )}
          <div className="flex justify-between text-xl font-bold">
            <span>Total</span>
            <span className="text-primary">{brl(total)}</span>
          </div>
        </div>
        <div className="flex gap-2">
          {lines.length > 0 && (
            <button
              onClick={reset}
              className="h-12 px-4 rounded-xl border border-border text-sm font-semibold"
            >
              Limpar
            </button>
          )}
          <button
            onClick={finalize}
            disabled={busy || lines.length === 0}
            className="flex-1 h-12 rounded-xl gradient-primary text-primary-foreground font-bold disabled:opacity-50"
          >
            {busy
              ? "Registrando..."
              : deferred
                ? "Lançar a receber"
                : "Finalizar venda"}
          </button>
        </div>
      </Panel>
    </div>
  );
}
