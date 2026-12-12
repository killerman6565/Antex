import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCustomers } from "@/lib/useCustomers";
import { SettingsLink } from "@/components/settings-link";
import { useProducts, type Product } from "@/lib/useProducts";
import { GlendaySieve } from "@/components/glenday-sieve";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Package, PackagePlus, PackageMinus, Truck, AlertTriangle } from "lucide-react";

type Status = "green" | "yellow" | "red" | "blue";

function statusOf(p: Product): Status {
  if (p.incoming) return "blue";
  if (p.currentQty <= p.minStock) return "red";
  if (p.currentQty <= p.reorderQty) return "yellow";
  return "green";
}

const STATUS_META: Record<Status, { label: string; dot: string; border: string; bg: string; pulse: string }> = {
  green: { label: "Full", dot: "bg-green-600", border: "border-green-300", bg: "bg-green-50/60", pulse: "" },
  yellow: { label: "Replenish", dot: "bg-amber-500", border: "border-amber-300", bg: "bg-amber-50/70", pulse: "" },
  red: { label: "Urgent", dot: "bg-red-600", border: "border-red-500", bg: "bg-red-50", pulse: "alert-pulse" },
  blue: { label: "Incoming", dot: "bg-slate-500", border: "border-slate-300", bg: "bg-slate-50", pulse: "" },
};

function ProductCard({ product, onAdjust, onToggleIncoming }: {
  product: Product;
  onAdjust: (id: string, delta: number) => void;
  onToggleIncoming: (id: string) => void;
}) {
  const status = statusOf(product);
  const meta = STATUS_META[status];
  const box = product.qtyPerKanban || 1;

  return (
    <Card className={`border ${meta.border} ${meta.bg} ${meta.pulse}`}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-sm font-semibold leading-tight">{product.garmentType}</CardTitle>
          <span className={`inline-block h-2.5 w-2.5 rounded-full shrink-0 mt-1 ${meta.dot}`} title={meta.label} />
        </div>
        <Badge variant="outline" className="text-[11px] w-fit mt-1">{meta.label}</Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-baseline gap-1.5">
          <span className="text-3xl font-semibold tracking-tight font-mono">{product.currentQty}</span>
          <span className="text-xs text-muted-foreground">on hand</span>
        </div>
        <div className="grid grid-cols-3 gap-2 text-[11px] text-muted-foreground">
          <div>
            <div className="">Min</div>
            <div className="font-mono text-foreground">{product.minStock}</div>
          </div>
          <div>
            <div className="">Reorder</div>
            <div className="font-mono text-foreground">{product.reorderQty}</div>
          </div>
          <div>
            <div className="">Box</div>
            <div className="font-mono text-foreground">{box}</div>
          </div>
        </div>
        <div className="flex items-center gap-2 pt-1">
          <Button
            type="button" size="sm" variant="outline" className="flex-1 h-8 text-xs"
            onClick={() => onAdjust(product.id, -box)}
            disabled={product.currentQty <= 0}
          >
            <PackageMinus className="h-3.5 w-3.5 mr-1" /> Issue box
          </Button>
          <Button
            type="button" size="sm" variant="outline" className="flex-1 h-8 text-xs"
            onClick={() => onAdjust(product.id, box)}
          >
            <PackagePlus className="h-3.5 w-3.5 mr-1" /> Receive box
          </Button>
        </div>
        <button
          type="button"
          onClick={() => onToggleIncoming(product.id)}
          className={`text-[11px] w-full text-center py-1 rounded border ${product.incoming ? "border-blue-300 text-blue-700 bg-blue-50" : "border-transparent text-muted-foreground hover:border-border"}`}
        >
          <Truck className="h-3 w-3 inline mr-1" />
          {product.incoming ? "Marked incoming - tap to clear" : "Mark shipment incoming"}
        </button>
      </CardContent>
    </Card>
  );
}

export default function Dispatch() {
  const { customers } = useCustomers();
  const { productsForCustomer, adjustStock, toggleIncoming, dispatchLog } = useProducts();
  const qc = useQueryClient();
  const KEY = ["/api/settings/kanban-customers"];
  const { data: kanbanList } = useQuery<string[]>({
    queryKey: KEY,
    queryFn: async () => {
      const r = await fetch("/api/settings/kanban-customers");
      if (!r.ok) throw new Error("Failed to load kanban customers");
      const d = await r.json();
      return Array.isArray(d) ? d : ["Savanna Sportswear"];
    },
  });
  const saveKanban = useMutation({
    mutationFn: async (next: string[]) => {
      const r = await fetch("/api/settings/kanban-customers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
      if (!r.ok) throw new Error("Failed to save kanban customers");
      return r.json();
    },
    onSuccess: (_d, v) => { qc.setQueryData(KEY, v); },
  });
  const enabled = (kanbanList || ["Savanna Sportswear"]).filter((c) => customers.includes(c));
  const available = customers.filter((c) => !enabled.includes(c));
  const [pickAdd, setPickAdd] = useState("");
  const [activeCustomer, setActiveCustomer] = useState("");

  const current = enabled.includes(activeCustomer) ? activeCustomer : (enabled[0] || "");
  const items = productsForCustomer(current);
  const urgentCount = items.filter((p) => statusOf(p) === "red").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dispatch</h1>
        <p className="text-muted-foreground text-sm">Finished-goods replenishment kanban, by customer bay.</p>
      </div>

      {enabled.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            No customers on the kanban yet. Add one below.
          </CardContent>
        </Card>
      ) : (
        <Tabs value={current} onValueChange={setActiveCustomer} className="w-full">
          <TabsList className="grid w-full max-w-2xl" style={{ gridTemplateColumns: `repeat(${enabled.length}, minmax(0, 1fr))` }}>
            {enabled.map((c) => (
              <TabsTrigger key={c} value={c}>{c} Bay</TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-xs text-muted-foreground">Kanban customers</span>
        {available.length > 0 && (
          <>
            <select className="h-8 rounded-md border border-input bg-background px-2 text-sm" value={pickAdd} onChange={(e) => setPickAdd(e.target.value)}>
              <option value="">Add an existing customer</option>
              {available.map((c) => (<option key={c} value={c}>{c}</option>))}
            </select>
            <Button type="button" size="sm" variant="outline" className="h-8" disabled={!pickAdd || saveKanban.isPending} onClick={() => { saveKanban.mutate([...enabled, pickAdd]); setActiveCustomer(pickAdd); setPickAdd(""); }}>Add to kanban</Button>
          </>
        )}
        <span className="text-xs text-muted-foreground">
          <SettingsLink tab="customers">Add a new customer in Settings</SettingsLink>
        </span>
        {enabled.length > 1 && current && (
          <button type="button" className="text-xs text-muted-foreground underline" onClick={() => saveKanban.mutate(enabled.filter((c) => c !== current))}>Remove {current} from kanban</button>
        )}
      </div>

      {enabled.length > 0 && (
        <>
          {urgentCount > 0 && (
            <div className="flex items-center gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
              <AlertTriangle className="h-4 w-4" />
              {urgentCount} {urgentCount === 1 ? "product is" : "products are"} at or below minimum stock for {current}.
            </div>
          )}

          {items.length === 0 ? (
            <Card>
              <CardContent className="py-10 flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
                <Package className="h-8 w-8 opacity-30" />
                <p>No products set up for {current} yet.</p>
                <p className="text-xs">Add {current}'s garments in the Settings tab, under Products.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {items.map((p) => (
                <ProductCard key={p.id} product={p} onAdjust={adjustStock} onToggleIncoming={toggleIncoming} />
              ))}
            </div>
          )}

          <GlendaySieve customer={current} log={dispatchLog} />
        </>
      )}
    </div>
  );
}
