import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Barcode, Plus, Search, SlidersHorizontal, Wand2 } from "lucide-react";
import { AdminLayout } from "@/components/AdminLayout";
import { Modal } from "@/components/AdminModal";
import { confirmDialog } from "@/components/ConfirmDialog";
import { Field, Panel, Stat, Thumb, inputCls } from "@/components/erp/shared";
import { useStore } from "@/lib/store";
import type { Product } from "@/lib/data";
import { brl, formatDate } from "@/lib/format";
import { erpAdjustStockFn } from "@/lib/erp.functions";
import { isCodeTaken, nextProductCode, parseMoney, useErp } from "@/lib/erp";

export const Route = createFileRoute("/admin/estoque")({ component: Page });

function Page() {
  const erp = useErp();
  const products = useStore((s) => s.products);
  const upsertProduct = useStore((s) => s.upsertProduct);
  const [tab, setTab] = useState<"produtos" | "movimentos">("produtos");
  const [q, setQ] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [edit, setEdit] = useState<Product | "new" | null>(null);
  const [adjust, setAdjust] = useState<Product | null>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!erp.loaded) void erp.load();
  }, [erp.loaded]);

  const withoutCode = products.filter((p) => !p.sku?.trim());
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return products.filter((p) => {
      if (lowOnly && p.stock > (p.minStock ?? 5)) return false;
      return (
        !t ||
        p.name.toLowerCase().includes(t) ||
        (p.sku || "").toLowerCase().includes(t)
      );
    });
  }, [products, q, lowOnly]);

  const costValue = products.reduce(
    (a, p) => a + p.stock * (erp.pricing[p.id]?.costPrice || 0),
    0,
  );
  const wholesaleValue = products.reduce(
    (a, p) => a + p.stock * (erp.pricing[p.id]?.wholesalePrice ?? p.price),
    0,
  );
  const low = products.filter((p) => p.stock <= (p.minStock ?? 5)).length;

  const generateAll = async () => {
    const ok = await confirmDialog({
      title: `Gerar código para ${withoutCode.length} produto(s)?`,
      description:
        "Cada produto sem código recebe o próximo número livre (PRD-0001, PRD-0002...). Códigos existentes não mudam.",
      confirmLabel: "Gerar códigos",
      destructive: false,
    });
    if (!ok) return;
    setGenerating(true);
    try {
      const taken: string[] = [];
      for (const p of withoutCode) {
        const code = nextProductCode(products, taken);
        taken.push(code);
        await upsertProduct({ ...p, sku: code });
      }
      toast.success("Códigos gerados");
    } catch (e: any) {
      toast.error(e?.message || "Falha ao gerar códigos");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <AdminLayout title="Estoque e Produtos (Atacado)">
      {erp.error && (
        <div className="mb-4 rounded-xl bg-destructive/10 text-destructive text-sm p-3">
          {erp.error}
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Stat
          label="Produtos"
          value={String(products.length)}
          hint={`${withoutCode.length} sem código`}
          tone={withoutCode.length ? "warn" : "default"}
        />
        <Stat label="Estoque a custo" value={brl(costValue)} />
        <Stat
          label="Estoque a preço de atacado"
          value={brl(wholesaleValue)}
          tone="good"
        />
        <Stat
          label="Estoque baixo"
          value={String(low)}
          tone={low ? "bad" : "default"}
        />
      </div>

      <Panel className="p-3 mb-3 flex flex-wrap gap-2 items-center">
        <div className="flex p-1 bg-muted rounded-xl text-xs font-semibold">
          {(["produtos", "movimentos"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 h-8 rounded-lg capitalize ${tab === t ? "bg-card shadow text-foreground" : "text-muted-foreground"}`}
            >
              {t === "produtos" ? "Produtos" : "Movimentações"}
            </button>
          ))}
        </div>
        {tab === "produtos" && (
          <>
            <div className="relative flex-1 min-w-[160px]">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Nome ou código"
                className={`${inputCls} pl-9`}
              />
            </div>
            <label className="text-xs flex items-center gap-1.5 font-medium">
              <input
                type="checkbox"
                checked={lowOnly}
                onChange={(e) => setLowOnly(e.target.checked)}
              />{" "}
              Só estoque baixo
            </label>
            {withoutCode.length > 0 && (
              <button
                disabled={generating}
                onClick={generateAll}
                className="h-10 px-3 rounded-xl border border-border text-sm font-semibold flex items-center gap-1.5 disabled:opacity-60"
              >
                <Wand2 className="h-4 w-4" />{" "}
                {generating
                  ? "Gerando..."
                  : `Gerar códigos (${withoutCode.length})`}
              </button>
            )}
            <button
              onClick={() => setEdit("new")}
              className="h-10 px-4 rounded-xl gradient-primary text-primary-foreground text-sm font-semibold flex items-center gap-1.5"
            >
              <Plus className="h-4 w-4" /> Novo produto
            </button>
          </>
        )}
      </Panel>

      {tab === "produtos" ? (
        <Panel className="overflow-hidden">
          {list.length === 0 ? (
            <div className="text-center py-14 text-sm text-muted-foreground">
              Nenhum produto encontrado.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {list.map((p) => {
                const pr = erp.pricing[p.id];
                const isLow = p.stock <= (p.minStock ?? 5);
                return (
                  <li
                    key={p.id}
                    className="px-4 py-3 flex items-center gap-3 flex-wrap"
                  >
                    <Thumb product={p} />
                    <div className="flex-1 min-w-[170px]">
                      <div className="text-sm font-semibold">{p.name}</div>
                      <div className="text-xs text-muted-foreground font-mono">
                        {p.sku || (
                          <span className="italic font-sans">sem código</span>
                        )}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground text-right">
                      <div>
                        Varejo <b className="text-foreground">{brl(p.price)}</b>
                      </div>
                      <div>
                        Atacado{" "}
                        <b className="text-foreground">
                          {pr?.wholesalePrice != null
                            ? brl(pr.wholesalePrice)
                            : "—"}
                        </b>
                        {pr?.wholesalePrice != null && pr.wholesaleMinQty > 1
                          ? ` (${pr.wholesaleMinQty}+)`
                          : ""}
                      </div>
                      <div>
                        Custo{" "}
                        <b className="text-foreground">
                          {pr ? brl(pr.costPrice) : "—"}
                        </b>
                      </div>
                    </div>
                    <div
                      className={`text-sm font-bold w-16 text-center rounded-lg py-1 ${p.stock <= 0 ? "bg-red-100 text-red-700" : isLow ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}`}
                    >
                      {p.stock}
                    </div>
                    <div className="flex gap-1">
                      <button
                        onClick={() => setAdjust(p)}
                        className="h-9 px-3 rounded-lg border border-border text-xs font-semibold flex items-center gap-1.5"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" /> Estoque
                      </button>
                      <button
                        onClick={() => setEdit(p)}
                        className="h-9 px-3 rounded-lg border border-border text-xs font-semibold"
                      >
                        Preços/código
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      ) : (
        <Panel className="overflow-hidden">
          {erp.moves.length === 0 ? (
            <div className="text-center py-14 text-sm text-muted-foreground">
              Nenhuma movimentação registrada.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {erp.moves.map((m) => (
                <li
                  key={m.id}
                  className="px-4 py-2.5 flex items-center gap-3 text-sm"
                >
                  <span className="text-[10px] font-bold uppercase bg-muted rounded-full px-2 py-1 w-24 text-center">
                    {m.kind}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="truncate">{m.productName}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatDate(m.createdAt)}
                      {m.reason ? ` · ${m.reason}` : ""}
                    </div>
                  </div>
                  <div
                    className={`font-bold ${m.delta < 0 ? "text-destructive" : "text-emerald-600"}`}
                  >
                    {m.delta > 0 ? `+${m.delta}` : m.delta}
                  </div>
                  <div className="text-xs text-muted-foreground w-16 text-right">
                    → {m.stockAfter ?? "—"}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {edit && (
        <ProductModal
          product={edit === "new" ? null : edit}
          onClose={() => setEdit(null)}
        />
      )}
      {adjust && (
        <AdjustModal product={adjust} onClose={() => setAdjust(null)} />
      )}
    </AdminLayout>
  );
}

function ProductModal({
  product,
  onClose,
}: {
  product: Product | null;
  onClose: () => void;
}) {
  const products = useStore((s) => s.products);
  const categories = useStore((s) => s.categories);
  const upsertProduct = useStore((s) => s.upsertProduct);
  const { pricing, savePricing } = useErp();
  const pr = product ? pricing[product.id] : undefined;

  const [name, setName] = useState(product?.name || "");
  const [code, setCode] = useState(product?.sku || "");
  const [category, setCategory] = useState(
    product?.category || categories[0]?.id || "",
  );
  const [price, setPrice] = useState(product ? String(product.price) : "");
  const [cost, setCost] = useState(pr ? String(pr.costPrice) : "");
  const [wholesale, setWholesale] = useState(
    pr?.wholesalePrice != null ? String(pr.wholesalePrice) : "",
  );
  const [minQty, setMinQty] = useState(String(pr?.wholesaleMinQty ?? 1));
  const [stock, setStock] = useState("0");
  const [minStock, setMinStock] = useState(String(product?.minStock ?? 5));
  const [showInStore, setShowInStore] = useState(
    product ? !product.hidden : false,
  );
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim()) return toast.error("Informe o nome");
    const finalCode = code.trim() || nextProductCode(products);
    if (isCodeTaken(products, finalCode, product?.id))
      return toast.error(`O código ${finalCode} já está em uso`);
    const retail = parseMoney(price);
    const wh = wholesale.trim() === "" ? null : parseMoney(wholesale);
    if (retail <= 0 && (wh ?? 0) <= 0)
      return toast.error("Informe o preço de varejo ou de atacado");
    setBusy(true);
    try {
      const id = product?.id || `p_${Date.now()}`;
      const base: Product = product || {
        id,
        name: "",
        description: "",
        price: 0,
        image: "",
        gallery: [],
        category,
        categories: category ? [category] : [],
        stock: Math.max(0, parseInt(stock) || 0),
        minStock: 5,
        sku: "",
        active: true,
        variations: [],
      };
      await upsertProduct({
        ...base,
        name: name.trim(),
        sku: finalCode,
        price: retail > 0 ? retail : (wh as number),
        category: product ? base.category : category,
        categories: product ? base.categories : category ? [category] : [],
        minStock: parseInt(minStock) || 0,
        hidden: !showInStore,
      });
      await savePricing({
        productId: id,
        costPrice: parseMoney(cost),
        wholesalePrice: wh,
        wholesaleMinQty: Math.max(1, parseInt(minQty) || 1),
      });
      toast.success(product ? "Produto atualizado" : "Produto cadastrado");
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Falha ao salvar");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={product ? "Preços e código" : "Novo produto"}
      onClose={onClose}
    >
      <div className="grid grid-cols-2 gap-2">
        <Field label="Nome" className="col-span-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputCls}
            disabled={!!product}
          />
        </Field>
        <Field label="Código do produto" className="col-span-2">
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Deixe vazio para gerar"
              className={`${inputCls} font-mono`}
            />
            <button
              type="button"
              onClick={() => setCode(nextProductCode(products))}
              className="h-10 px-3 rounded-xl border border-border text-xs font-semibold whitespace-nowrap flex items-center gap-1.5"
            >
              <Barcode className="h-4 w-4" /> Gerar
            </button>
          </div>
        </Field>
        {!product && (
          <Field label="Categoria" className="col-span-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={inputCls}
            >
              <option value="">Sem categoria</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Preço de custo (R$)">
          <input
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            inputMode="decimal"
            className={inputCls}
          />
        </Field>
        <Field label="Preço de varejo (R$)">
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            className={inputCls}
          />
        </Field>
        <Field label="Preço de atacado (R$)">
          <input
            value={wholesale}
            onChange={(e) => setWholesale(e.target.value)}
            inputMode="decimal"
            className={inputCls}
          />
        </Field>
        <Field label="Atacado a partir de (un)">
          <input
            value={minQty}
            onChange={(e) => setMinQty(e.target.value)}
            inputMode="numeric"
            className={inputCls}
          />
        </Field>
        {!product && (
          <Field label="Estoque inicial">
            <input
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              inputMode="numeric"
              className={inputCls}
            />
          </Field>
        )}
        <Field label="Estoque mínimo">
          <input
            value={minStock}
            onChange={(e) => setMinStock(e.target.value)}
            inputMode="numeric"
            className={inputCls}
          />
        </Field>
        <label className="col-span-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showInStore}
            onChange={(e) => setShowInStore(e.target.checked)}
          />
          Exibir também na loja online (varejo)
        </label>
        <p className="col-span-2 text-[11px] text-muted-foreground">
          Custo e preço de atacado ficam só na área privada e nunca aparecem
          para os clientes da loja.
        </p>
        <button
          disabled={busy}
          onClick={save}
          className="col-span-2 h-11 rounded-xl gradient-primary text-primary-foreground font-semibold disabled:opacity-60"
        >
          {busy ? "Salvando..." : "Salvar"}
        </button>
      </div>
    </Modal>
  );
}

function AdjustModal({
  product,
  onClose,
}: {
  product: Product;
  onClose: () => void;
}) {
  const { load } = useErp();
  const [kind, setKind] = useState<"entrada" | "perda" | "ajuste">("entrada");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`Estoque: ${product.name}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="text-sm text-muted-foreground">
          Estoque atual: <b className="text-foreground">{product.stock}</b>
        </div>
        <div className="flex p-1 bg-muted rounded-xl text-xs font-semibold">
          {(
            [
              ["entrada", "Entrada (+)"],
              ["perda", "Perda (−)"],
              ["ajuste", "Ajuste (±)"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={`flex-1 h-8 rounded-lg ${kind === k ? "bg-card shadow text-foreground" : "text-muted-foreground"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <Field
          label={
            kind === "ajuste" ? "Quantidade (use − para reduzir)" : "Quantidade"
          }
        >
          <input
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            inputMode="numeric"
            autoFocus
            className={inputCls}
          />
        </Field>
        <Field label="Motivo / nota fiscal">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={inputCls}
          />
        </Field>
        <button
          disabled={busy}
          onClick={async () => {
            const n = parseInt(qty);
            if (!n) return toast.error("Informe a quantidade");
            const delta =
              kind === "perda"
                ? -Math.abs(n)
                : kind === "entrada"
                  ? Math.abs(n)
                  : n;
            setBusy(true);
            try {
              const r = await erpAdjustStockFn({
                data: {
                  productId: product.id,
                  delta,
                  kind,
                  reason: reason || undefined,
                },
              });
              if (!r.ok) return toast.error(r.message);
              await Promise.all([
                load(),
                useStore
                  .getState()
                  .sync()
                  .catch(() => {}),
              ]);
              toast.success(`Estoque atualizado: ${r.stock} un`);
              onClose();
            } catch (e: any) {
              toast.error(e?.message || "Falha ao ajustar");
            } finally {
              setBusy(false);
            }
          }}
          className="w-full h-11 rounded-xl gradient-primary text-primary-foreground font-semibold disabled:opacity-60"
        >
          Confirmar
        </button>
      </div>
    </Modal>
  );
}
