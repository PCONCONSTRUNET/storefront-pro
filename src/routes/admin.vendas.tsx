import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Ban, HandCoins, Printer, Search } from "lucide-react";
import { AdminLayout } from "@/components/AdminLayout";
import { Modal } from "@/components/AdminModal";
import { confirmDialog } from "@/components/ConfirmDialog";
import { Panel, Stat, inputCls } from "@/components/erp/shared";
import { useStore } from "@/lib/store";
import { brl, formatDate } from "@/lib/format";
import { erpCancelSaleFn, erpSettleSaleFn } from "@/lib/erp.functions";
import {
  PAYMENT_LABEL,
  printErpDocument,
  useErp,
  type ErpSale,
} from "@/lib/erp";

export const Route = createFileRoute("/admin/vendas")({ component: Page });

type Period = "hoje" | "7d" | "30d" | "tudo";
type Filter = "todas" | "pagas" | "a_receber" | "canceladas";

function Page() {
  const erp = useErp();
  const settings = useStore((s) => s.settings);
  const [period, setPeriod] = useState<Period>("30d");
  const [filter, setFilter] = useState<Filter>("todas");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<ErpSale | null>(null);

  useEffect(() => {
    if (!erp.loaded) void erp.load();
  }, [erp.loaded]);

  const list = useMemo(() => {
    const now = Date.now();
    const from =
      period === "hoje"
        ? new Date().setHours(0, 0, 0, 0)
        : period === "7d"
          ? now - 7 * 864e5
          : period === "30d"
            ? now - 30 * 864e5
            : 0;
    const term = q.trim().toLowerCase();
    return erp.sales.filter((s) => {
      if (new Date(s.createdAt).getTime() < from) return false;
      if (
        filter === "pagas" &&
        !(s.status === "concluida" && s.paymentStatus === "pago")
      )
        return false;
      if (
        filter === "a_receber" &&
        !(s.status === "concluida" && s.paymentStatus === "a_receber")
      )
        return false;
      if (filter === "canceladas" && s.status !== "cancelada") return false;
      if (
        term &&
        !(
          String(s.number).includes(term) ||
          s.clientName.toLowerCase().includes(term)
        )
      )
        return false;
      return true;
    });
  }, [erp.sales, period, filter, q]);

  const valid = list.filter((s) => s.status === "concluida");
  const revenue = valid.reduce((a, s) => a + s.total, 0);
  const profit = valid.reduce((a, s) => a + (s.total - s.costTotal), 0);
  const receivable = erp.sales
    .filter((s) => s.status === "concluida" && s.paymentStatus === "a_receber")
    .reduce((a, s) => a + s.total, 0);

  return (
    <AdminLayout title="Vendas">
      {erp.error && (
        <div className="mb-4 rounded-xl bg-destructive/10 text-destructive text-sm p-3">
          {erp.error}
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Stat
          label="Faturamento"
          value={brl(revenue)}
          hint={`${valid.length} vendas no período`}
        />
        <Stat
          label="Lucro estimado"
          value={brl(profit)}
          hint="venda − custo cadastrado"
          tone="good"
        />
        <Stat
          label="Ticket médio"
          value={brl(valid.length ? revenue / valid.length : 0)}
        />
        <Stat
          label="A receber (total)"
          value={brl(receivable)}
          tone={receivable > 0 ? "warn" : "default"}
        />
      </div>

      <Panel className="p-3 mb-3 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nº da venda ou cliente"
            className={`${inputCls} pl-9`}
          />
        </div>
        <Seg
          value={period}
          onChange={setPeriod}
          options={[
            ["hoje", "Hoje"],
            ["7d", "7 dias"],
            ["30d", "30 dias"],
            ["tudo", "Tudo"],
          ]}
        />
        <Seg
          value={filter}
          onChange={setFilter}
          options={[
            ["todas", "Todas"],
            ["pagas", "Pagas"],
            ["a_receber", "A receber"],
            ["canceladas", "Canceladas"],
          ]}
        />
        <Link
          to="/admin/pdv"
          search={{ orcamento: undefined }}
          className="h-10 px-4 rounded-xl gradient-primary text-primary-foreground text-sm font-semibold grid place-items-center"
        >
          Nova venda
        </Link>
      </Panel>

      <Panel className="overflow-hidden">
        {list.length === 0 ? (
          <div className="text-center py-14 text-sm text-muted-foreground">
            Nenhuma venda encontrada.
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() => setSel(s)}
                  className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-muted/40"
                >
                  <div className="font-mono text-xs text-muted-foreground w-12">
                    #{s.number}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold truncate">
                      {s.clientName}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatDate(s.createdAt)} ·{" "}
                      {s.items.reduce((a, i) => a + i.quantity, 0)} un ·{" "}
                      {PAYMENT_LABEL[s.paymentMethod]}
                    </div>
                  </div>
                  <StatusPill sale={s} />
                  <div
                    className={`text-sm font-bold w-24 text-right ${s.status === "cancelada" ? "line-through text-muted-foreground" : ""}`}
                  >
                    {brl(s.total)}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {sel && (
        <SaleModal
          sale={erp.sales.find((s) => s.id === sel.id) || sel}
          storeName={settings.storeName}
          onClose={() => setSel(null)}
        />
      )}
    </AdminLayout>
  );
}

function Seg<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: [T, string][];
}) {
  return (
    <div className="flex p-1 bg-muted rounded-xl text-xs font-semibold">
      {options.map(([id, label]) => (
        <button
          key={id}
          onClick={() => onChange(id)}
          className={`px-3 h-8 rounded-lg whitespace-nowrap ${value === id ? "bg-card shadow text-foreground" : "text-muted-foreground"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function StatusPill({ sale }: { sale: ErpSale }) {
  const [label, cls] =
    sale.status === "cancelada"
      ? ["Cancelada", "bg-red-100 text-red-700"]
      : sale.paymentStatus === "a_receber"
        ? ["A receber", "bg-amber-100 text-amber-700"]
        : ["Paga", "bg-emerald-100 text-emerald-700"];
  return (
    <span
      className={`text-[10px] font-bold uppercase rounded-full px-2 py-1 ${cls}`}
    >
      {label}
    </span>
  );
}

function SaleModal({
  sale,
  storeName,
  onClose,
}: {
  sale: ErpSale;
  storeName: string;
  onClose: () => void;
}) {
  const { load } = useErp();
  const [busy, setBusy] = useState(false);

  const run = async (
    fn: () => Promise<{ ok: boolean; message?: string }>,
    okMsg: string,
  ) => {
    setBusy(true);
    try {
      const r = await fn();
      if (!r.ok) return toast.error(r.message || "Falha na operação");
      await Promise.all([
        load(),
        useStore
          .getState()
          .sync()
          .catch(() => {}),
      ]);
      toast.success(okMsg);
    } catch (e: any) {
      toast.error(e?.message || "Falha na operação");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Venda #${sale.number}`} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <div className="flex justify-between items-start">
          <div>
            <div className="font-semibold">{sale.clientName}</div>
            <div className="text-xs text-muted-foreground">
              {formatDate(sale.createdAt)}
              {sale.seller ? ` · ${sale.seller}` : ""}
            </div>
          </div>
          <StatusPill sale={sale} />
        </div>
        <ul className="divide-y divide-border rounded-xl border border-border">
          {sale.items.map((i) => (
            <li
              key={i.productId}
              className="flex justify-between gap-2 px-3 py-2"
            >
              <div className="min-w-0">
                <div className="truncate">{i.name}</div>
                <div className="text-xs text-muted-foreground">
                  {i.quantity} × {brl(i.unitPrice)}
                  {i.code ? ` · ${i.code}` : ""}
                </div>
              </div>
              <div className="font-semibold">
                {brl(i.quantity * i.unitPrice)}
              </div>
            </li>
          ))}
        </ul>
        <div className="space-y-1">
          <Row l="Subtotal" v={brl(sale.subtotal)} />
          {sale.discount > 0 && (
            <Row l="Desconto" v={`- ${brl(sale.discount)}`} />
          )}
          <Row l="Total" v={brl(sale.total)} bold />
          <Row l="Pagamento" v={PAYMENT_LABEL[sale.paymentMethod]} />
          {sale.dueDate && (
            <Row
              l="Vencimento"
              v={new Date(sale.dueDate + "T12:00").toLocaleDateString("pt-BR")}
            />
          )}
          {sale.changeAmount > 0 && (
            <Row l="Troco" v={brl(sale.changeAmount)} />
          )}
        </div>
        {sale.notes && (
          <p className="text-xs text-muted-foreground whitespace-pre-line">
            {sale.notes}
          </p>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            onClick={() => printErpDocument("venda", sale, storeName)}
            className="flex-1 h-10 rounded-xl border border-border font-semibold flex items-center justify-center gap-2"
          >
            <Printer className="h-4 w-4" /> Imprimir
          </button>
          {sale.status === "concluida" &&
            sale.paymentStatus === "a_receber" && (
              <button
                disabled={busy}
                onClick={() =>
                  run(
                    () =>
                      erpSettleSaleFn({ data: { id: sale.id, method: "pix" } }),
                    "Recebimento registrado (PIX)",
                  )
                }
                className="flex-1 h-10 rounded-xl bg-emerald-600 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <HandCoins className="h-4 w-4" /> Marcar recebido
              </button>
            )}
          {sale.status === "concluida" && (
            <button
              disabled={busy}
              onClick={async () => {
                const ok = await confirmDialog({
                  title: `Cancelar venda #${sale.number}?`,
                  description:
                    "Os produtos voltam ao estoque e, se a venda estava paga, o valor é estornado no caixa.",
                  confirmLabel: "Cancelar venda",
                });
                if (ok)
                  await run(
                    () => erpCancelSaleFn({ data: { id: sale.id } }),
                    "Venda cancelada e estoque devolvido",
                  );
              }}
              className="h-10 px-4 rounded-xl bg-destructive/10 text-destructive font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Ban className="h-4 w-4" /> Cancelar
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

const Row = ({ l, v, bold }: { l: string; v: string; bold?: boolean }) => (
  <div
    className={`flex justify-between ${bold ? "font-bold text-base" : "text-muted-foreground"}`}
  >
    <span>{l}</span>
    <span>{v}</span>
  </div>
);
