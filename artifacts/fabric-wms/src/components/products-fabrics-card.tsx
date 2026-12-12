import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCustomers } from "@/lib/useCustomers";
import { useProducts, GARMENT_CATEGORIES } from "@/lib/useProducts";
import { useFabricTypes } from "@/lib/useFabricTypes";
import { usePricing } from "@/lib/usePricing";
import { useKanbanSettings } from "@/lib/useKanbanSettings";
import { Trash2, TriangleAlert } from "lucide-react";
import { SettingsLink } from "@/components/settings-link";
import { useGarmentTypes } from "@/lib/useGarmentTypes";
import { GARMENT_TYPES } from "@/lib/constants";
import { Tip } from "@/components/field-tip";

const inp = "h-8 rounded-md border border-input bg-background px-2 text-sm w-full";

function NumCell({ value, onCommit, suffix, integer }: { value: number; onCommit: (n: number) => void; suffix?: string; integer?: boolean }) {
  const [txt, setTxt] = useState<string | null>(null);
  const shown = txt === null ? (value ? String(value) : "") : txt;
  return (
    <div className="flex items-center gap-1">
      <input
        className={inp + " text-right font-mono"}
        inputMode="decimal"
        value={shown}
        placeholder="0"
        onChange={(e) => setTxt(e.target.value)}
        onBlur={() => {
          if (txt !== null) {
            const n = integer ? parseInt(txt, 10) : parseFloat(txt.replace(",", "."));
            onCommit(isNaN(n) ? 0 : n);
            setTxt(null);
          }
        }}
      />
      {suffix ? <span className="text-xs text-muted-foreground whitespace-nowrap">{suffix}</span> : null}
    </div>
  );
}

// customer: show only that customer's products (the Settings page picks one). Without it, every customer is listed.
export function ProductsFabricsCard({ customer: onlyCustomer }: { customer?: string } = {}) {
  const { customers } = useCustomers();
  const { garmentTypes } = useGarmentTypes();
  const { products, addProduct, updateProduct, removeProduct } = useProducts();
  const { fabricTypes } = useFabricTypes();
  const { prices, saveAllPrices } = usePricing();
  const { kanbanSettings, setDefaultQty } = useKanbanSettings();
  const [newName, setNewName] = useState<Record<string, string>>({});
  const [newFabric, setNewFabric] = useState<Record<string, string>>({});

  // The central garment type list from Settings, with the built-in list as a fallback while it loads or if it is empty.
  const garmentOptions: string[] = garmentTypes.length ? garmentTypes : [...GARMENT_TYPES];

  function priceOf(type: string): number {
    const p: any = type && prices ? (prices as any)[type] : null;
    return p ? Number(p.price) || 0 : 0;
  }

  function setPrice(type: string, n: number) {
    if (!type) return;
    const next: any = {};
    Object.keys(prices || {}).forEach((k) => {
      const p: any = (prices as any)[k];
      next[k] = { price: p ? p.price : 0, garmentType: p ? p.garmentType : "Other" };
    });
    next[type] = { price: n, garmentType: next[type] ? next[type].garmentType : "Other" };
    saveAllPrices(next);
  }

  return (
    <div className="space-y-6">
      {!onlyCustomer && (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium text-muted-foreground">Customers</CardTitle>
          <p className="text-xs text-muted-foreground">The customers you cut for. This list comes from Settings.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {customers.map((c: string) => {
              const n = (products as any[]).filter((p: any) => p.customer === c).length;
              return (
                <span key={c} className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm">
                  {c} <span className="text-xs text-muted-foreground">{n} product{n === 1 ? "" : "s"}</span>
                </span>
              );
            })}
          </div>
          <p className="text-sm text-muted-foreground">
            <SettingsLink tab="customers">Add or remove customers in Settings.</SettingsLink>
          </p>
        </CardContent>
      </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium text-muted-foreground">Products</CardTitle>
          <p className="text-xs text-muted-foreground">
            Set each product once: its fabric type, the metres one unit needs (include binding), the fabric price, and the dispatch kanban levels. Changes save when you leave a field.
            Price is held per fabric type, so products on the same fabric share it.
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center gap-3 max-w-md">
            <span className="text-sm"><Tip text="Used for a new product until you set its own.">Default units per kanban box</Tip></span>
            <div className="w-24">
              <NumCell integer value={Number((kanbanSettings as any).defaultQty) || 0} onCommit={(n) => { if (n > 0) setDefaultQty(n); }} />
            </div>
          </div>

          {(onlyCustomer ? [onlyCustomer] : customers).filter(Boolean).map((customer: string) => {
            const list: any[] = (products as any[]).filter((p: any) => p.customer === customer);
            return (
              <div key={customer} className="space-y-2">
                <div className="font-semibold">{customer}</div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs  text-muted-foreground">
                        <th className="py-1 pr-2"><Tip text="The garment this customer orders.">Product</Tip></th>
                        <th className="py-1 pr-2 min-w-[150px]"><Tip text="The broad kind of garment (shirt, trousers and so on), used to group products.">Garment type</Tip></th>
                        <th className="py-1 pr-2 min-w-[170px]"><Tip text="The fabric this product is cut from. Choose from the fabric list.">Fabric type</Tip></th>
                        <th className="py-1 pr-2 w-28"><Tip text="Metres of fabric one garment needs, including binding. The stores and Costing use it to plan fabric.">Yield</Tip></th>
                        <th className="py-1 pr-2 w-28"><Tip text="The price of the fabric, in rand per metre. It is held per fabric type, so products on the same fabric share it. This is not the garment price.">Price</Tip></th>
                        <th className="py-1 pr-2 w-24"><Tip text="When the stock of this product falls to this number, it is time to reorder.">Kanban min</Tip></th>
                        <th className="py-1 pr-2 w-24"><Tip text="How many to order or make when stock falls to the minimum.">Reorder</Tip></th>
                        <th className="py-1 pr-2 w-24"><Tip text="How many garments go in one kanban box or carton.">Per box</Tip></th>
                        <th className="py-1 w-8"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((p: any) => {
                        const opts: string[] = p.fabricType && fabricTypes.indexOf(p.fabricType) < 0 ? [p.fabricType].concat(fabricTypes) : fabricTypes;
                        const incomplete = !p.fabricType || !(p.yieldMetres > 0);
                        return (
                          <tr key={p.id} className="border-t">
                            <td className="py-1 pr-2 font-medium">
                              {p.garmentType}
                              {incomplete ? <span title="Choose a fabric type and a yield" className="ml-2 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-800"><TriangleAlert className="h-3 w-3" />Incomplete</span> : null}
                            </td>
                            <td className="py-1 pr-2">
                              <select className={inp} value={(p as any).garmentCategory || ""} onChange={(ev) => updateProduct(p.id, { garmentCategory: ev.target.value } as any)}>
                                <option value="">Select garment type</option>
                                {GARMENT_CATEGORIES.map((g: string) => (<option key={g} value={g}>{g}</option>))}
                              </select>
                            </td>
                            <td className="py-1 pr-2">
                              <select className={inp} value={p.fabricType || ""} onChange={(e) => updateProduct(p.id, { fabricType: e.target.value })}>
                                <option value="">Select fabric type</option>
                                {opts.map((f: string) => (<option key={f} value={f}>{f}</option>))}
                              </select>
                            </td>
                            <td className="py-1 pr-2"><NumCell value={p.yieldMetres} suffix="m" onCommit={(n) => updateProduct(p.id, { yieldMetres: n })} /></td>
                            <td className="py-1 pr-2"><NumCell value={priceOf(p.fabricType)} suffix="R/m" onCommit={(n) => setPrice(p.fabricType, n)} /></td>
                            <td className="py-1 pr-2"><NumCell integer value={p.minStock} onCommit={(n) => updateProduct(p.id, { minStock: n })} /></td>
                            <td className="py-1 pr-2"><NumCell integer value={p.reorderQty} onCommit={(n) => updateProduct(p.id, { reorderQty: n })} /></td>
                            <td className="py-1 pr-2"><NumCell integer value={p.qtyPerKanban} onCommit={(n) => updateProduct(p.id, { qtyPerKanban: n })} /></td>
                            <td className="py-1">
                              <button type="button" className="text-muted-foreground hover:text-destructive" title="Remove product"
                                onClick={() => { if (window.confirm("Remove " + p.garmentType + " from " + customer + "?")) removeProduct(p.id); }}>
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {list.length === 0 ? (<tr><td colSpan={8} className="py-2 text-sm text-muted-foreground">No products yet.</td></tr>) : null}
                    </tbody>
                  </table>
                </div>
                <div className="flex gap-2 max-w-2xl">
                  <select className={inp} value={newName[customer] || ""} onChange={(e) => setNewName({ ...newName, [customer]: e.target.value })}>
                    <option value="">New product: choose a garment type</option>
                    {garmentOptions.map((g: string) => (<option key={g} value={g}>{g}</option>))}
                  </select>
                  <select className={inp} value={newFabric[customer] || ""} onChange={(e) => setNewFabric({ ...newFabric, [customer]: e.target.value })}>
                    <option value="">Fabric type (optional)</option>
                    {fabricTypes.map((f: string) => (<option key={f} value={f}>{f}</option>))}
                  </select>
                  <button type="button" className="h-8 rounded-md border px-3 text-sm font-medium hover:bg-muted"
                    onClick={() => {
                      const name = (newName[customer] || "").trim();
                      if (!name) return;
                      addProduct({ customer, garmentType: name, fabricType: newFabric[customer] || "", yieldMetres: 0, minStock: 0, reorderQty: 0, qtyPerKanban: Number((kanbanSettings as any).defaultQty) || 88 });
                      setNewName({ ...newName, [customer]: "" });
                      setNewFabric({ ...newFabric, [customer]: "" });
                    }}>
                    Add
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">
                  <SettingsLink tab="garments">Add a garment type in Settings.</SettingsLink>
                </p>
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
