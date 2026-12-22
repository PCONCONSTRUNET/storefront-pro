import { useMemo, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, Search, Trash2 } from "lucide-react";
import type { Product } from "@/lib/data";
import { brl } from "@/lib/format";
import { unitPriceFor, type ErpItem, type ProductPricing } from "@/lib/erp";

export const inputCls =
  "w-full h-10 px-3 rounded-xl border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/30";

export function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`bg-card rounded-2xl shadow-card ${className}`}>
      {children}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "good" | "bad" | "warn";
}) {
  const color =
    tone === "good"
      ? "text-emerald-600"
      : tone === "bad"
        ? "text-destructive"
        : tone === "warn"
          ? "text-amber-600"
          : "text-foreground";
  return (
    <Panel className="p-4">
      <div className="text-[11px] uppercase tracking-wide font-semibold text-muted-foreground">
        {label}
      </div>
      <div className={`text-xl font-bold mt-1 ${color}`}>{value}</div>
      {hint && (
        <div className="text-xs text-muted-foreground mt-0.5">{hint}</div>
      )}
    </Panel>
  );
}

export function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="text-xs font-medium text-muted-foreground mb-1 block">
        {label}
      </span>
      {children}
    </label>
  );
}

export function Thumb({ product }: { product: Product }) {
  const img = product.image || "";
  const isUrl = /^(https?:|data:|\/)/.test(img);
  return (
    <div className="w-10 h-10 rounded-lg bg-muted overflow-hidden grid place-items-center shrink-0 text-lg">
      {isUrl ? (
        <img
          src={img}
          alt=""
          className="w-full h-full object-cover"
          loading="lazy"
        />
      ) : (
        img || "🎀"
      )}
    </div>
  );
}

/** Busca por nome ou código. Enter seleciona o código exato (ou o único resultado). */
export function ProductSearch({
  products,
  pricing,
  tier,
  onPick,
  autoFocus,
}: {
  products: Product[];
  pricing: Record<string, ProductPricing>;
  tier: "atacado" | "varejo";
  onPick: (p: Product) => void;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const term = q.trim().toLowerCase();

  const results = useMemo(() => {
    const base = products.filter((p) => p.active);
    if (!term) return base.slice(0, 30);
    return base
      .filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          (p.sku || "").toLowerCase().includes(term),
      )
      .slice(0, 30);
  }, [products, term]);

  const pick = (p: Product) => {
    onPick(p);
    setQ("");
    ref.current?.focus();
  };

  return (
    <div>
      <div className="relative">
        <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={ref}
          autoFocus={autoFocus}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const exact = results.find(
              (p) => (p.sku || "").toLowerCase() === term,
            );
            const chosen = exact || (results.length === 1 ? results[0] : null);
            if (chosen) pick(chosen);
          }}
          placeholder="Buscar por nome ou digitar o código do produto (Enter)"
          className={`${inputCls} pl-9`}
        />
      </div>
      <ul className="mt-2 max-h-[46vh] overflow-y-auto space-y-1.5 pr-1">
        {results.length === 0 && (
          <li className="text-sm text-muted-foreground text-center py-8">
            Nenhum produto encontrado.
          </li>
        )}
        {results.map((p) => {
          const { price, tier: used } = unitPriceFor(p, pricing[p.id], 1, tier);
          const wp = pricing[p.id]?.wholesalePrice;
          const out = p.stock <= 0;
          return (
            <li key={p.id}>
              <button
                type="button"
                disabled={out}
                onClick={() => pick(p)}
                className="w-full flex items-center gap-3 p-2 rounded-xl border border-border bg-background hover:bg-muted/50 disabled:opacity-50 disabled:cursor-not-allowed text-left transition-colors"
              >
                <Thumb product={p} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold truncate">{p.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {p.sku ? (
                      <span className="font-mono">{p.sku}</span>
                    ) : (
                      <span className="italic">sem código</span>
                    )}{" "}
                    ·{" "}
                    {out ? (
                      <span className="text-destructive font-semibold">
                        sem estoque
                      </span>
                    ) : (
                      `${p.stock} em estoque`
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold text-primary">
                    {brl(price)}
                  </div>
                  {tier === "atacado" && wp != null && used === "varejo" && (
                    <div className="text-[10px] text-muted-foreground">
                      atacado {brl(wp)} a partir de{" "}
                      {pricing[p.id]?.wholesaleMinQty}un
                    </div>
                  )}
                  {used === "atacado" && (
                    <div className="text-[10px] text-emerald-600 font-semibold">
                      preço atacado
                    </div>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Adiciona (ou soma) um produto nas linhas respeitando o estoque e a tabela de preço. */
export function addProductToLines(
  lines: ErpItem[],
  product: Product,
  pricing: Record<string, ProductPricing>,
  tier: "atacado" | "varejo",
  enforceStock = true,
): { lines: ErpItem[]; warning?: string } {
  const idx = lines.findIndex((l) => l.productId === product.id);
  const qty = (idx >= 0 ? lines[idx].quantity : 0) + 1;
  if (enforceStock && qty > product.stock) {
    return {
      lines,
      warning: `Estoque de "${product.name}" é de ${product.stock} un.`,
    };
  }
  const { price, tier: used } = unitPriceFor(
    product,
    pricing[product.id],
    qty,
    tier,
  );
  const line: ErpItem = {
    productId: product.id,
    name: product.name,
    code: product.sku || undefined,
    quantity: qty,
    unitPrice: price,
    costPrice: pricing[product.id]?.costPrice ?? 0,
    priceTier: used,
  };
  if (idx >= 0) {
    // preserva preço editado manualmente, a menos que a quantidade tenha atingido o atacado
    const prev = lines[idx];
    const manual =
      prev.unitPrice !==
      unitPriceFor(product, pricing[product.id], prev.quantity, tier).price;
    const next = [...lines];
    next[idx] = {
      ...line,
      unitPrice: manual ? prev.unitPrice : price,
      priceTier: manual ? prev.priceTier : used,
    };
    return { lines: next };
  }
  return { lines: [...lines, line] };
}

export function CartLines({
  lines,
  products,
  pricing,
  tier,
  onChange,
  enforceStock = true,
}: {
  lines: ErpItem[];
  products: Product[];
  pricing: Record<string, ProductPricing>;
  tier: "atacado" | "varejo";
  onChange: (lines: ErpItem[]) => void;
  enforceStock?: boolean;
}) {
  if (lines.length === 0)
    return (
      <div className="text-center text-sm text-muted-foreground py-10">
        Nenhum item adicionado.
      </div>
    );

  const setQty = (i: number, raw: number) => {
    const l = lines[i];
    const p = products.find((x) => x.id === l.productId);
    let qty = Math.max(1, Math.floor(raw) || 1);
    if (enforceStock && p) qty = Math.min(qty, Math.max(p.stock, 1));
    const next = [...lines];
    // recalcula a tabela quando a qtd cruza o mínimo do atacado (se o preço não foi editado à mão)
    let unitPrice = l.unitPrice;
    let priceTier = l.priceTier;
    if (p) {
      const wasAuto =
        l.unitPrice === unitPriceFor(p, pricing[p.id], l.quantity, tier).price;
      if (wasAuto) {
        const u = unitPriceFor(p, pricing[p.id], qty, tier);
        unitPrice = u.price;
        priceTier = u.tier;
      }
    }
    next[i] = { ...l, quantity: qty, unitPrice, priceTier };
    onChange(next);
  };

  return (
    <ul className="space-y-2">
      {lines.map((l, i) => (
        <li
          key={l.productId}
          className="rounded-xl border border-border bg-background p-2.5"
        >
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-sm font-semibold truncate">{l.name}</div>
              <div className="text-[11px] text-muted-foreground font-mono">
                {l.code || "sem código"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onChange(lines.filter((_, j) => j !== i))}
              className="text-muted-foreground hover:text-destructive p-1"
              aria-label="Remover item"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2 flex-wrap">
            <div className="flex items-center rounded-lg border border-border">
              <button
                type="button"
                className="h-8 w-8 grid place-items-center"
                onClick={() => setQty(i, l.quantity - 1)}
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <input
                type="number"
                min={1}
                value={l.quantity}
                onChange={(e) => setQty(i, parseInt(e.target.value))}
                className="w-14 h-8 text-center text-sm bg-transparent focus:outline-none"
              />
              <button
                type="button"
                className="h-8 w-8 grid place-items-center"
                onClick={() => setQty(i, l.quantity + 1)}
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <span className="text-xs text-muted-foreground">×</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={l.unitPrice}
              onChange={(e) => {
                const next = [...lines];
                next[i] = {
                  ...l,
                  unitPrice: Math.max(0, parseFloat(e.target.value) || 0),
                };
                onChange(next);
              }}
              className="w-24 h-8 px-2 text-sm rounded-lg border border-border bg-background"
              aria-label="Preço unitário"
            />
            {l.priceTier === "atacado" && (
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-100 rounded-full px-2 py-0.5">
                atacado
              </span>
            )}
            <div className="ml-auto text-sm font-bold">
              {brl(l.quantity * l.unitPrice)}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
