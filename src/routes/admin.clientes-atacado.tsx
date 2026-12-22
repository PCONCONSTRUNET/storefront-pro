import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Search, Trash2 } from "lucide-react";
import { AdminLayout } from "@/components/AdminLayout";
import { Modal } from "@/components/AdminModal";
import { confirmDialog } from "@/components/ConfirmDialog";
import { Field, Panel, Stat, inputCls } from "@/components/erp/shared";
import { brl, formatDate } from "@/lib/format";
import { parseMoney, uid, useErp, type ErpClient } from "@/lib/erp";

export const Route = createFileRoute("/admin/clientes-atacado")({
  component: Page,
});

function Page() {
  const erp = useErp();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<ErpClient | "new" | null>(null);

  useEffect(() => {
    if (!erp.loaded) void erp.load();
  }, [erp.loaded]);

  const stats = useMemo(() => {
    const m = new Map<
      string,
      { total: number; count: number; owed: number; last?: string }
    >();
    for (const s of erp.sales) {
      if (!s.clientId || s.status !== "concluida") continue;
      const cur = m.get(s.clientId) || { total: 0, count: 0, owed: 0 };
      cur.total += s.total;
      cur.count += 1;
      if (s.paymentStatus === "a_receber") cur.owed += s.total;
      if (!cur.last || s.createdAt > cur.last) cur.last = s.createdAt;
      m.set(s.clientId, cur);
    }
    return m;
  }, [erp.sales]);

  const t = q.trim().toLowerCase();
  const list = erp.clients.filter(
    (c) =>
      !t ||
      c.name.toLowerCase().includes(t) ||
      c.document.includes(t) ||
      c.phone.includes(t),
  );
  const totalOwed = [...stats.values()].reduce((a, s) => a + s.owed, 0);

  return (
    <AdminLayout title="Clientes de Atacado">
      {erp.error && (
        <div className="mb-4 rounded-xl bg-destructive/10 text-destructive text-sm p-3">
          {erp.error}
        </div>
      )}
      <div className="grid grid-cols-3 gap-3 mb-4">
        <Stat label="Clientes" value={String(erp.clients.length)} />
        <Stat label="Compraram" value={String(stats.size)} />
        <Stat
          label="A receber"
          value={brl(totalOwed)}
          tone={totalOwed > 0 ? "warn" : "default"}
        />
      </div>
      <Panel className="p-3 mb-3 flex gap-2 items-center">
        <div className="relative flex-1">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nome, CPF/CNPJ ou telefone"
            className={`${inputCls} pl-9`}
          />
        </div>
        <button
          onClick={() => setSel("new")}
          className="h-10 px-4 rounded-xl gradient-primary text-primary-foreground text-sm font-semibold flex items-center gap-1.5"
        >
          <Plus className="h-4 w-4" /> Novo cliente
        </button>
      </Panel>
      <Panel className="overflow-hidden">
        {list.length === 0 ? (
          <div className="text-center py-14 text-sm text-muted-foreground">
            Nenhum cliente cadastrado.
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((c) => {
              const s = stats.get(c.id);
              return (
                <li key={c.id}>
                  <button
                    onClick={() => setSel(c)}
                    className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-muted/40"
                  >
                    <div className="w-10 h-10 rounded-full gradient-primary text-primary-foreground grid place-items-center font-bold shrink-0">
                      {c.name[0]?.toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold truncate">
                        {c.name}
                        {!c.active && (
                          <span className="ml-2 text-[10px] text-muted-foreground">
                            (inativo)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {[c.document, c.phone].filter(Boolean).join(" · ") ||
                          "sem contato"}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="font-bold text-primary">
                        {brl(s?.total || 0)}
                      </div>
                      <div className="text-muted-foreground">
                        {s?.count || 0} compras
                        {s?.last ? ` · ${formatDate(s.last)}` : ""}
                      </div>
                      {s && s.owed > 0 && (
                        <div className="text-amber-600 font-semibold">
                          deve {brl(s.owed)}
                        </div>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      {sel && (
        <ClientModal
          client={sel === "new" ? null : sel}
          onClose={() => setSel(null)}
        />
      )}
    </AdminLayout>
  );
}

function ClientModal({
  client,
  onClose,
}: {
  client: ErpClient | null;
  onClose: () => void;
}) {
  const { saveClient, deleteClient, sales } = useErp();
  const [f, setF] = useState({
    name: client?.name || "",
    document: client?.document || "",
    phone: client?.phone || "",
    email: client?.email || "",
    address: client?.address || "",
    notes: client?.notes || "",
    creditLimit: client ? String(client.creditLimit || "") : "",
    active: client?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string | boolean) =>
    setF((p) => ({ ...p, [k]: v }));
  const hasSales = client ? sales.some((s) => s.clientId === client.id) : false;

  return (
    <Modal title={client ? "Editar cliente" : "Novo cliente"} onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Nome / Razão social" className="col-span-2">
          <input
            value={f.name}
            onChange={(e) => set("name", e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="CPF / CNPJ">
          <input
            value={f.document}
            onChange={(e) => set("document", e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="WhatsApp">
          <input
            value={f.phone}
            onChange={(e) => set("phone", e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="E-mail" className="col-span-2">
          <input
            value={f.email}
            onChange={(e) => set("email", e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="Endereço" className="col-span-2">
          <input
            value={f.address}
            onChange={(e) => set("address", e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="Limite de crédito a prazo (R$)" className="col-span-2">
          <input
            value={f.creditLimit}
            onChange={(e) => set("creditLimit", e.target.value)}
            inputMode="decimal"
            placeholder="0 = sem limite"
            className={inputCls}
          />
        </Field>
        <Field label="Observações" className="col-span-2">
          <input
            value={f.notes}
            onChange={(e) => set("notes", e.target.value)}
            className={inputCls}
          />
        </Field>
        <label className="col-span-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={f.active}
            onChange={(e) => set("active", e.target.checked)}
          />{" "}
          Cliente ativo
        </label>
        <div className="col-span-2 flex gap-2">
          {client && (
            <button
              disabled={busy}
              onClick={async () => {
                if (hasSales)
                  return toast.error(
                    "Cliente com vendas não pode ser excluído. Desmarque 'ativo' para ocultá-lo.",
                  );
                if (
                  !(await confirmDialog({
                    title: `Excluir ${client.name}?`,
                    confirmLabel: "Excluir",
                    trashIcon: true,
                  }))
                )
                  return;
                try {
                  await deleteClient(client.id);
                  toast.success("Cliente excluído");
                  onClose();
                } catch (e: any) {
                  toast.error(e?.message);
                }
              }}
              className="h-11 px-4 rounded-xl bg-destructive/10 text-destructive"
              aria-label="Excluir"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          <button
            disabled={busy}
            onClick={async () => {
              if (!f.name.trim()) return toast.error("Informe o nome");
              setBusy(true);
              try {
                await saveClient({
                  id: client?.id || uid("cl"),
                  name: f.name.trim(),
                  document: f.document.trim(),
                  phone: f.phone.trim(),
                  email: f.email.trim(),
                  address: f.address.trim(),
                  notes: f.notes.trim(),
                  creditLimit: parseMoney(f.creditLimit),
                  active: f.active,
                  createdAt: client?.createdAt || new Date().toISOString(),
                });
                toast.success("Cliente salvo");
                onClose();
              } catch (e: any) {
                toast.error(e?.message || "Falha ao salvar");
              } finally {
                setBusy(false);
              }
            }}
            className="flex-1 h-11 rounded-xl gradient-primary text-primary-foreground font-semibold disabled:opacity-60"
          >
            Salvar
          </button>
        </div>
      </div>
    </Modal>
  );
}
