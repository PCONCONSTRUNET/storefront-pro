import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Copy,
  Pencil,
  Plus,
  Printer,
  Send,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { AdminLayout } from "@/components/AdminLayout";
import { Modal } from "@/components/AdminModal";
import { confirmDialog } from "@/components/ConfirmDialog";
import {
  CartLines,
  Field,
  Panel,
  ProductSearch,
  addProductToLines,
  inputCls,
} from "@/components/erp/shared";
import { useStore } from "@/lib/store";
import { brl, formatDate } from "@/lib/format";
import {
  printErpDocument,
  quoteWhatsappText,
  round2,
  sumItems,
  uid,
  useErp,
  type ErpItem,
  type ErpQuote,
} from "@/lib/erp";

export const Route = createFileRoute("/admin/orcamentos")({ component: Page });

const addDays = (n: number) =>
  new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

function Page() {
  const erp = useErp();
  const settings = useStore((s) => s.settings);
  const [editing, setEditing] = useState<ErpQuote | "new" | null>(null);
  const [filter, setFilter] = useState<
    "aberto" | "convertido" | "recusado" | "todos"
  >("aberto");

  useEffect(() => {
    if (!erp.loaded) void erp.load();
  }, [erp.loaded]);

  const list = erp.quotes.filter(
    (q) => filter === "todos" || q.status === filter,
  );
  const today = new Date().toISOString().slice(0, 10);

  return (
    <AdminLayout title="Orçamentos">
      {erp.error && (
        <div className="mb-4 rounded-xl bg-destructive/10 text-destructive text-sm p-3">
          {erp.error}
        </div>
      )}
      <Panel className="p-3 mb-3 flex flex-wrap items-center gap-2">
        <div className="flex p-1 bg-muted rounded-xl text-xs font-semibold">
          {(["aberto", "convertido", "recusado", "todos"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 h-8 rounded-lg capitalize ${filter === f ? "bg-card shadow text-foreground" : "text-muted-foreground"}`}
            >
              {f === "aberto"
                ? "Em aberto"
                : f === "convertido"
                  ? "Convertidos"
                  : f === "recusado"
                    ? "Recusados"
                    : "Todos"}
            </button>
          ))}
        </div>
        <button
          onClick={() => setEditing("new")}
          className="ml-auto h-10 px-4 rounded-xl gradient-primary text-primary-foreground text-sm font-semibold flex items-center gap-2"
        >
          <Plus className="h-4 w-4" /> Novo orçamento
        </button>
      </Panel>

      <Panel className="overflow-hidden">
        {list.length === 0 ? (
          <div className="text-center py-14 text-sm text-muted-foreground">
            Nenhum orçamento aqui.
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((q) => {
              const expired =
                q.status === "aberto" && q.validUntil && q.validUntil < today;
              return (
                <li
                  key={q.id}
                  className="px-4 py-3 flex items-center gap-3 flex-wrap"
                >
                  <div className="font-mono text-xs text-muted-foreground w-12">
                    #{q.number}
                  </div>
                  <div className="flex-1 min-w-[160px]">
                    <div className="text-sm font-semibold">
                      {q.clientName || "Sem cliente"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatDate(q.createdAt)} · {q.items.length} itens
                      {q.validUntil && (
                        <>
                          {" "}
                          · válido até{" "}
                          {new Date(q.validUntil + "T12:00").toLocaleDateString(
                            "pt-BR",
                          )}
                        </>
                      )}
                      {expired && (
                        <span className="text-destructive font-semibold">
                          {" "}
                          (vencido)
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-bold uppercase rounded-full px-2 py-1 ${q.status === "aberto" ? "bg-sky-100 text-sky-700" : q.status === "convertido" ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground"}`}
                  >
                    {q.status}
                  </span>
                  <div className="text-sm font-bold w-24 text-right">
                    {brl(q.total)}
                  </div>
                  <div className="flex gap-1">
                    {q.status === "aberto" && (
                      <Link
                        to="/admin/pdv"
                        search={{ orcamento: q.id }}
                        className="h-9 px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <ShoppingCart className="h-3.5 w-3.5" /> Vender
                      </Link>
                    )}
                    <IconBtn
                      title="Imprimir"
                      onClick={() =>
                        printErpDocument("orcamento", q, settings.storeName)
                      }
                    >
                      <Printer className="h-4 w-4" />
                    </IconBtn>
                    <IconBtn
                      title="WhatsApp"
                      onClick={() => {
                        const text = quoteWhatsappText(q, settings.storeName);
                        const phone = q.clientPhone.replace(/\D/g, "");
                        window.open(
                          `https://wa.me/${phone ? (phone.length <= 11 ? "55" + phone : phone) : ""}?text=${encodeURIComponent(text)}`,
                          "_blank",
                        );
                      }}
                    >
                      <Send className="h-4 w-4" />
                    </IconBtn>
                    <IconBtn
                      title="Duplicar"
                      onClick={() =>
                        setEditing({
                          ...q,
                          id: uid("oc"),
                          number: 0,
                          status: "aberto",
                          saleId: null,
                          validUntil: addDays(7),
                        })
                      }
                    >
                      <Copy className="h-4 w-4" />
                    </IconBtn>
                    {q.status === "aberto" && (
                      <IconBtn title="Editar" onClick={() => setEditing(q)}>
                        <Pencil className="h-4 w-4" />
                      </IconBtn>
                    )}
                    <IconBtn
                      title="Excluir"
                      danger
                      onClick={async () => {
                        if (
                          !(await confirmDialog({
                            title: `Excluir orçamento #${q.number}?`,
                            confirmLabel: "Excluir",
                            trashIcon: true,
                          }))
                        )
                          return;
                        try {
                          await erp.deleteQuote(q.id);
                          toast.success("Orçamento excluído");
                        } catch (e: any) {
                          toast.error(e?.message);
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </IconBtn>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {editing && (
        <QuoteEditor
          quote={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </AdminLayout>
  );
}

const IconBtn = ({
  children,
  onClick,
  title,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  title: string;
  danger?: boolean;
}) => (
  <button
    title={title}
    onClick={onClick}
    className={`h-9 w-9 rounded-lg grid place-items-center hover:bg-muted ${danger ? "text-destructive" : "text-muted-foreground"}`}
  >
    {children}
  </button>
);

function QuoteEditor({
  quote,
  onClose,
}: {
  quote: ErpQuote | null;
  onClose: () => void;
}) {
  const products = useStore((s) => s.products);
  const { clients, pricing, saveQuote } = useErp();
  const [id] = useState(quote?.id || uid("oc"));
  const [clientId, setClientId] = useState(quote?.clientId || "");
  const [clientName, setClientName] = useState(quote?.clientName || "");
  const [clientPhone, setClientPhone] = useState(quote?.clientPhone || "");
  const [lines, setLines] = useState<ErpItem[]>(quote?.items || []);
  const [discount, setDiscount] = useState(String(quote?.discount || ""));
  const [validUntil, setValidUntil] = useState(quote?.validUntil || addDays(7));
  const [notes, setNotes] = useState(quote?.notes || "");
  const [busy, setBusy] = useState(false);

  const subtotal = useMemo(() => round2(sumItems(lines)), [lines]);
  const disc = Math.min(
    Math.max(parseFloat(discount.replace(",", ".")) || 0, 0),
    subtotal,
  );
  const total = round2(subtotal - disc);

  const pickClient = (cid: string) => {
    setClientId(cid);
    const c = clients.find((x) => x.id === cid);
    if (c) {
      setClientName(c.name);
      setClientPhone(c.phone);
    }
  };

  const save = async () => {
    if (!clientName.trim()) return toast.error("Informe o cliente");
    if (lines.length === 0) return toast.error("Adicione ao menos um produto");
    setBusy(true);
    try {
      const c = clients.find((x) => x.id === clientId);
      await saveQuote({
        id,
        number: quote?.number ?? 0,
        clientId: clientId || null,
        clientName: clientName.trim(),
        clientDocument: c?.document || "",
        clientPhone,
        items: lines,
        subtotal,
        discount: round2(disc),
        total,
        validUntil: validUntil || null,
        status: "aberto",
        saleId: null,
        notes,
        createdAt: quote?.createdAt || new Date().toISOString(),
      });
      toast.success("Orçamento salvo");
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao salvar");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={
        quote && quote.number ? `Orçamento #${quote.number}` : "Novo orçamento"
      }
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Cliente cadastrado" className="col-span-2">
            <select
              value={clientId}
              onChange={(e) => pickClient(e.target.value)}
              className={inputCls}
            >
              <option value="">— digitar manualmente —</option>
              {clients
                .filter((c) => c.active)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Nome">
            <input
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="WhatsApp">
            <input
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>

        <ProductSearch
          products={products}
          pricing={pricing}
          tier="atacado"
          onPick={(p) =>
            setLines(
              addProductToLines(lines, p, pricing, "atacado", false).lines,
            )
          }
        />
        <CartLines
          lines={lines}
          products={products}
          pricing={pricing}
          tier="atacado"
          onChange={setLines}
          enforceStock={false}
        />

        <div className="grid grid-cols-2 gap-2">
          <Field label="Desconto (R$)">
            <input
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              inputMode="decimal"
              className={inputCls}
            />
          </Field>
          <Field label="Válido até">
            <input
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className={inputCls}
            />
          </Field>
          <Field label="Observações" className="col-span-2">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputCls}
            />
          </Field>
        </div>

        <div className="flex justify-between items-center border-t border-border pt-3">
          <div className="text-xs text-muted-foreground">
            Subtotal {brl(subtotal)}
            {disc > 0 && ` · desconto ${brl(disc)}`}
          </div>
          <div className="text-lg font-bold text-primary">{brl(total)}</div>
        </div>
        <button
          disabled={busy}
          onClick={save}
          className="w-full h-11 rounded-xl gradient-primary text-primary-foreground font-semibold disabled:opacity-60"
        >
          {busy ? "Salvando..." : "Salvar orçamento"}
        </button>
      </div>
    </Modal>
  );
}
