import { useState } from "react";
import { Tip } from "@/components/field-tip";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { usePricing } from "@/lib/usePricing";
import { useMinThresholds } from "@/lib/useMinThresholds";
import { useProducts } from "@/lib/useProducts";

const inp = "h-8 rounded-md border border-input bg-background px-2 text-sm w-full text-right font-mono";

function NumCell({ value, onCommit, suffix }: { value: number; onCommit: (n: number) => void; suffix: string }) {
  const [txt, setTxt] = useState<string | null>(null);
  const shown = txt === null ? (value ? String(value) : "") : txt;
  return (
    <div className="flex items-center gap-1">
      <input
        className={inp}
        inputMode="decimal"
        value={shown}
        placeholder="0"
        onChange={(e) => setTxt(e.target.value)}
        onBlur={() => {
          if (txt !== null) {
            const n = parseFloat(txt.replace(",", "."));
            onCommit(isNaN(n) ? 0 : n);
            setTxt(null);
          }
        }}
      />
      <span className="text-xs text-muted-foreground whitespace-nowrap">{suffix}</span>
    </div>
  );
}

// Price per metre and low-stock level for every fabric type. Price is the same value shown on the Products tab.
export function FabricPricesCard() {
  const { prices, saveAllPrices, allTypes } = usePricing();
  const { thresholds, saveAll } = useMinThresholds();
  const { products } = useProducts();
  const [q, setQ] = useState("");

  const usedBy = (t: string): number => (products as any[]).filter((p: any) => p.fabricType === t).length;
  const priceOf = (t: string): number => {
    const p: any = prices ? (prices as any)[t] : null;
    return p ? Number(p.price) || 0 : 0;
  };
  const minOf = (t: string): number => Number((thresholds as any)[t]) || 0;

  const types: string[] = (allTypes || [])
    .slice()
    .sort((a: string, b: string) => usedBy(b) - usedBy(a) || a.localeCompare(b))
    .filter((t: string) => !q.trim() || t.toLowerCase().indexOf(q.trim().toLowerCase()) >= 0);

  function setPrice(type: string, n: number) {
    const next: any = {};
    Object.keys(prices || {}).forEach((k) => {
      const p: any = (prices as any)[k];
      next[k] = { price: p ? p.price : 0, garmentType: p ? p.garmentType : "Other" };
    });
    next[type] = { price: n, garmentType: next[type] ? next[type].garmentType : "Other" };
    saveAllPrices(next);
  }

  function setMin(type: string, n: number) {
    const next: Record<string, number> = {};
    Object.keys(thresholds || {}).forEach((k) => {
      const v = Number((thresholds as any)[k]);
      if (v > 0) next[k] = v;
    });
    if (n > 0) next[type] = n; else delete next[type];
    saveAll(next);
  }

  const noPrice = (allTypes || []).filter((t: string) => !(priceOf(t) > 0)).length;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-medium text-muted-foreground">Fabric prices and minimum stock</CardTitle>
        <p className="text-xs text-muted-foreground">
          Price per metre drives the stock value on the dashboard. A fabric below its minimum shows as low stock. {noPrice > 0 ? noPrice + " fabric type(s) have no price yet." : "Every fabric type has a price."}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        <input className="h-8 rounded-md border border-input bg-background px-2 text-sm w-full max-w-xs" placeholder="Search fabric types" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs  text-muted-foreground">
                <th className="py-1 pr-2"><Tip text="A fabric quality and colour, for example Kiki Black.">Fabric type</Tip></th>
                <th className="py-1 pr-2 w-24"><Tip text="How many products use this fabric.">Used by</Tip></th>
                <th className="py-1 pr-2 w-36"><Tip text="Rand per metre.">Price</Tip></th>
                <th className="py-1 w-40"><Tip text="Metres in stock below which the stores report flags this fabric as low.">Minimum stock</Tip></th>
              </tr>
            </thead>
            <tbody>
              {types.map((t: string) => {
                const n = usedBy(t);
                return (
                  <tr key={t} className="border-t">
                    <td className="py-1 pr-2 font-medium">
                      {t}
                      {!(priceOf(t) > 0) ? <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800">No price</span> : null}
                    </td>
                    <td className="py-1 pr-2 text-muted-foreground">{n ? n + " product" + (n === 1 ? "" : "s") : "None"}</td>
                    <td className="py-1 pr-2"><NumCell value={priceOf(t)} suffix="R / m" onCommit={(v) => setPrice(t, v)} /></td>
                    <td className="py-1"><NumCell value={minOf(t)} suffix="m" onCommit={(v) => setMin(t, v)} /></td>
                  </tr>
                );
              })}
              {types.length === 0 ? (<tr><td colSpan={4} className="py-2 text-sm text-muted-foreground">No fabric types match.</td></tr>) : null}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
