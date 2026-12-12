import { useState } from "react";
import { usePricing } from "@/lib/usePricing";
import { useProducts } from "@/lib/useProducts";
import { ProductsFabricsCard } from "@/components/products-fabrics-card";
import { FabricPricesCard } from "@/components/fabric-prices-card";
import { FabricCatalogueCard } from "@/components/fabric-catalogue-card";
import { BinLayoutCard } from "@/components/bin-layout-card";
import { DataExportCard } from "@/components/data-export-card";
import { usePermissions } from "@/lib/permissions";

const TABS = [
  { id: "products", label: "Customers and products", help: "Who you cut for, what you make, and the fabric, yield, price and kanban levels for each product." },
  { id: "fabrics", label: "Fabrics", help: "The fabric list with colours and codes, then the price and low-stock level for each fabric type." },
  { id: "stores", label: "Stores layout", help: "Rows, racks, levels and capacity of the fabric store." },
  { id: "data", label: "Data", help: "Export your data." },
];

// embedded: shown inside the central Settings page. The sub-tab is then reported through onTab and the page hash is left alone.
export default function Pricing({ embedded, initialTab, onTab }: { embedded?: boolean; initialTab?: string; onTab?: (id: string) => void } = {}) {
  const { isAdmin } = usePermissions();
  const visibleTabs = TABS.filter(t => isAdmin || t.id !== "data");
  const initial = (embedded ? initialTab : typeof window !== "undefined" ? window.location.hash.replace("#", "") : "") || "products";
  const [tab, setTab] = useState<string>(TABS.some((t) => t.id === initial) ? initial : "products");
  const { products } = useProducts();
  const { prices, allTypes } = usePricing();

  const list: any[] = products as any[];
  const incomplete = list.filter((p: any) => !p.fabricType || !(p.yieldMetres > 0)).length;
  const unpriced = (allTypes || []).filter((t: string) => {
    const p: any = prices ? (prices as any)[t] : null;
    return !(p && Number(p.price) > 0);
  }).length;

  function pick(id: string) {
    setTab(id);
    if (embedded) {
      if (onTab) onTab(id);
      return;
    }
    try { window.history.replaceState(null, "", "#" + id); } catch (e) { /* ignore */ }
  }

  const activeTab = !isAdmin && tab === "data" ? "products" : tab;
  const current = visibleTabs.find((t) => t.id === activeTab) || TABS[0];

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {!embedded && <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>}
          <p className="text-sm text-muted-foreground">Each fact is entered once. Changes save when you leave a field.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full border px-3 py-1">{list.length} products</span>
          <span className="rounded-full border px-3 py-1">{(allTypes || []).length} fabric types</span>
          {incomplete > 0 ? (
            <button type="button" onClick={() => pick("products")} className="rounded-full bg-amber-100 text-amber-800 px-3 py-1">{incomplete} product{incomplete === 1 ? "" : "s"} need a fabric or yield</button>
          ) : null}
          {unpriced > 0 ? (
            <button type="button" onClick={() => pick("fabrics")} className="rounded-full bg-amber-100 text-amber-800 px-3 py-1">{unpriced} fabric type{unpriced === 1 ? "" : "s"} without a price</button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => pick(t.id)}
            className={"px-4 py-2 text-sm font-medium -mb-px border-b-2 " + (activeTab === t.id ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground -mt-3">{current.help}</p>

      {activeTab === "products" ? <ProductsFabricsCard /> : null}
      {activeTab === "fabrics" ? (
        <div className="space-y-6">
          <FabricCatalogueCard />
          <FabricPricesCard />
        </div>
      ) : null}
      {activeTab === "stores" ? <BinLayoutCard /> : null}
      {isAdmin && activeTab === "data" ? <DataExportCard /> : null}
    </div>
  );
}
