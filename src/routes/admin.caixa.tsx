import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowDownCircle, ArrowUpCircle, Lock } from "lucide-react";
import { AdminLayout } from "@/components/AdminLayout";
import { Modal } from "@/components/AdminModal";
import { Field, Panel, Stat, inputCls } from "@/components/erp/shared";
import { brl, formatDate } from "@/lib/format";
import {
  PAYMENT_LABEL,
  parseMoney,
  round2,
  useErp,
  type PaymentMethod,
} from "@/lib/erp";

export const Route = createFileRoute("/admin/caixa")({ component: Page });

const KIND_LABEL: Record<string, string> = {
  venda: "Venda",
  recebimento: "Recebimento",
  suprimento: "Suprimento",
  sangria: "Sangria",
  estorno: "Estorno",
};

function Page() {
  const erp = useErp();
  const [modal, setModal] = useState<
    "suprimento" | "sangria" | "fechar" | "abrir" | null
  >(null);

  useEffect(() => {
    if (!erp.loaded) void erp.load();
  }, [erp.loaded]);

  const session = erp.sessions.find((s) => s.status === "aberto");
  const entries = useMemo(
    () =>
      session ? erp.entries.filter((e) => e.sessionId === session.id) : [],
    [erp.entries, session],
  );

  const byMethod = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of entries)
      if (
        e.kind === "venda" ||
        e.kind === "recebimento" ||
        e.kind === "estorno"
      )
        m[e.method] = (m[e.method] || 0) + e.amount;
    return m;
  }, [entries]);

  const cashIn = entries
    .filter((e) => e.method === "dinheiro")
    .reduce((a, e) => a + e.amount, 0);
  const expectedCash = round2((session?.openingAmount || 0) + cashIn);
  const revenue = entries
    .filter((e) => ["venda", "recebimento", "estorno"].includes(e.kind))
    .reduce((a, e) => a + e.amount, 0);

  return (
    <AdminLayout title="Caixa">
      {erp.error && (
        <div className="mb-4 rounded-xl bg-destructive/10 text-destructive text-sm p-3">
          {erp.error}
        </div>
      )}

      {!session ? (
        <Panel className="p-6 text-center mb-4">
          <Lock className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
          <div className="font-semibold">Caixa fechado</div>
          <p className="text-sm text-muted-foreground mb-3">
            Abra o caixa para registrar vendas e movimentações.
          </p>
          <button
            onClick={() => setModal("abrir")}
            className="h-10 px-5 rounded-xl gradient-primary text-primary-foreground font-semibold text-sm"
          >
            Abrir caixa
          </button>
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <Stat
              label="Entradas do turno"
              value={brl(revenue)}
              hint={`aberto ${formatDate(session.openedAt)}`}
              tone="good"
            />
            <Stat label="Abertura" value={brl(session.openingAmount)} />
            <Stat
              label="Dinheiro esperado na gaveta"
              value={brl(expectedCash)}
            />
            <Stat label="Movimentos" value={String(entries.length)} />
          </div>
          <Panel className="p-3 mb-4 flex flex-wrap gap-2 items-center">
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground flex-1 min-w-[200px]">
              {Object.entries(byMethod).map(([m, v]) => (
                <span key={m}>
                  {PAYMENT_LABEL[m as PaymentMethod] || m}:{" "}
                  <b className="text-foreground">{brl(v)}</b>
                </span>
              ))}
              {Object.keys(byMethod).length === 0 && (
                <span>Sem vendas neste turno ainda.</span>
              )}
            </div>
            <button
              onClick={() => setModal("suprimento")}
              className="h-10 px-3 rounded-xl border border-border text-sm font-semibold flex items-center gap-1.5"
            >
              <ArrowDownCircle className="h-4 w-4 text-emerald-600" />{" "}
              Suprimento
            </button>
            <button
              onClick={() => setModal("sangria")}
              className="h-10 px-3 rounded-xl border border-border text-sm font-semibold flex items-center gap-1.5"
            >
              <ArrowUpCircle className="h-4 w-4 text-destructive" /> Sangria
            </button>
            <button
              onClick={() => setModal("fechar")}
              className="h-10 px-4 rounded-xl bg-foreground text-background text-sm font-semibold"
            >
              Fechar caixa
            </button>
          </Panel>

          <Panel className="overflow-hidden mb-6">
            {entries.length === 0 ? (
              <div className="text-center py-10 text-sm text-muted-foreground">
                Nenhuma movimentação neste turno.
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {entries.map((e) => (
                  <li
                    key={e.id}
                    className="px-4 py-2.5 flex items-center gap-3 text-sm"
                  >
                    <span className="text-[10px] font-bold uppercase bg-muted rounded-full px-2 py-1 w-24 text-center">
                      {KIND_LABEL[e.kind] || e.kind}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="truncate">{e.description}</div>
                      <div className="text-xs text-muted-foreground">
                        {formatDate(e.createdAt)} ·{" "}
                        {PAYMENT_LABEL[e.method as PaymentMethod] || e.method}
                      </div>
                    </div>
                    <div
                      className={`font-bold ${e.amount < 0 ? "text-destructive" : "text-emerald-600"}`}
                    >
                      {brl(e.amount)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}

      <h2 className="font-bold mb-2 text-sm">Turnos anteriores</h2>
      <Panel className="overflow-hidden">
        {erp.sessions.filter((s) => s.status === "fechado").length === 0 ? (
          <div className="text-center py-8 text-sm text-muted-foreground">
            Nenhum turno fechado.
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {erp.sessions
              .filter((s) => s.status === "fechado")
              .map((s) => {
                const diff = round2(
                  (s.closingCounted ?? 0) - (s.closingExpected ?? 0),
                );
                return (
                  <li
                    key={s.id}
                    className="px-4 py-3 text-sm flex flex-wrap items-center gap-x-4 gap-y-1"
                  >
                    <div className="flex-1 min-w-[180px]">
                      <div className="font-semibold">
                        {formatDate(s.openedAt)} →{" "}
                        {s.closedAt ? formatDate(s.closedAt) : ""}
                      </div>
                      {s.notes && (
                        <div className="text-xs text-muted-foreground">
                          {s.notes}
                        </div>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Esperado {brl(s.closingExpected ?? 0)} · Contado{" "}
                      {brl(s.closingCounted ?? 0)}
                    </div>
                    <div
                      className={`font-bold ${diff === 0 ? "text-emerald-600" : "text-destructive"}`}
                    >
                      {diff === 0
                        ? "Confere"
                        : `${diff > 0 ? "Sobra" : "Falta"} ${brl(Math.abs(diff))}`}
                    </div>
                  </li>
                );
              })}
          </ul>
        )}
      </Panel>

      {modal === "abrir" && <OpenModal onClose={() => setModal(null)} />}
      {(modal === "suprimento" || modal === "sangria") && (
        <MoveModal kind={modal} onClose={() => setModal(null)} />
      )}
      {modal === "fechar" && session && (
        <CloseModal
          id={session.id}
          expected={expectedCash}
          onClose={() => setModal(null)}
        />
      )}
    </AdminLayout>
  );
}

function OpenModal({ onClose }: { onClose: () => void }) {
  const { openCash } = useErp();
  const [v, setV] = useState("0");
  return (
    <Modal title="Abrir caixa" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Valor de abertura (R$)">
          <input
            value={v}
            onChange={(e) => setV(e.target.value)}
            inputMode="decimal"
            className={inputCls}
          />
        </Field>
        <button
          onClick={async () => {
            try {
              await openCash(parseMoney(v), "admin");
              toast.success("Caixa aberto");
              onClose();
            } catch (e: any) {
              toast.error(e?.message);
            }
          }}
          className="w-full h-11 rounded-xl gradient-primary text-primary-foreground font-semibold"
        >
          Abrir
        </button>
      </div>
    </Modal>
  );
}

function MoveModal({
  kind,
  onClose,
}: {
  kind: "suprimento" | "sangria";
  onClose: () => void;
}) {
  const { addCashEntry } = useErp();
  const [v, setV] = useState("");
  const [d, setD] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={
        kind === "suprimento"
          ? "Suprimento (entrada de dinheiro)"
          : "Sangria (retirada de dinheiro)"
      }
      onClose={onClose}
    >
      <div className="space-y-3">
        <Field label="Valor (R$)">
          <input
            value={v}
            onChange={(e) => setV(e.target.value)}
            inputMode="decimal"
            autoFocus
            className={inputCls}
          />
        </Field>
        <Field label="Motivo">
          <input
            value={d}
            onChange={(e) => setD(e.target.value)}
            className={inputCls}
            placeholder={
              kind === "sangria"
                ? "Ex.: pagamento de fornecedor"
                : "Ex.: reforço de troco"
            }
          />
        </Field>
        <button
          disabled={busy}
          onClick={async () => {
            const amount = parseMoney(v);
            if (amount <= 0)
              return toast.error("Informe um valor maior que zero");
            if (!d.trim()) return toast.error("Informe o motivo");
            setBusy(true);
            try {
              await addCashEntry(kind, amount, d.trim());
              toast.success("Movimentação registrada");
              onClose();
            } catch (e: any) {
              toast.error(e?.message);
            } finally {
              setBusy(false);
            }
          }}
          className="w-full h-11 rounded-xl gradient-primary text-primary-foreground font-semibold disabled:opacity-60"
        >
          Registrar
        </button>
      </div>
    </Modal>
  );
}

function CloseModal({
  id,
  expected,
  onClose,
}: {
  id: string;
  expected: number;
  onClose: () => void;
}) {
  const { closeCash } = useErp();
  const [counted, setCounted] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const diff = counted === "" ? null : round2(parseMoney(counted) - expected);
  return (
    <Modal title="Fechar caixa" onClose={onClose}>
      <div className="space-y-3">
        <div className="text-sm text-muted-foreground">
          Dinheiro esperado na gaveta:{" "}
          <b className="text-foreground">{brl(expected)}</b>
        </div>
        <Field label="Dinheiro contado (R$)">
          <input
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
            inputMode="decimal"
            autoFocus
            className={inputCls}
          />
        </Field>
        {diff !== null && (
          <div
            className={`text-sm font-semibold ${diff === 0 ? "text-emerald-600" : "text-destructive"}`}
          >
            {diff === 0
              ? "Caixa confere"
              : diff > 0
                ? `Sobra de ${brl(diff)}`
                : `Falta de ${brl(-diff)}`}
          </div>
        )}
        <Field label="Observações">
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className={inputCls}
          />
        </Field>
        <button
          disabled={busy || counted === ""}
          onClick={async () => {
            setBusy(true);
            try {
              await closeCash(id, parseMoney(counted), expected, notes);
              toast.success("Caixa fechado");
              onClose();
            } catch (e: any) {
              toast.error(e?.message);
            } finally {
              setBusy(false);
            }
          }}
          className="w-full h-11 rounded-xl bg-foreground text-background font-semibold disabled:opacity-50"
        >
          Fechar caixa
        </button>
      </div>
    </Modal>
  );
}
