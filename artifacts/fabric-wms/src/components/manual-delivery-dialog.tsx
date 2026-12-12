import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Loader2, Plus, ChevronDown, ChevronRight } from "lucide-react";
import { useCustomers } from "@/lib/useCustomers";
import { useFabricTypes } from "@/lib/useFabricTypes";
import { apiJson, fmtM } from "@/lib/jobTypes";

type Lot = { type: string; lot: string; rolls: string; metres: string; open: boolean; over: Record<number, string> };
const newLot = (): Lot => ({ type: "", lot: "", rolls: "", metres: "", open: false, over: {} });
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
const lbl = "text-xs text-muted-foreground mb-1 block";
const lotRolls = (l: Lot) => Array.from({ length: Math.max(0, parseInt(l.rolls, 10) || 0) }, (_, i) => parseFloat(l.over[i] ?? l.metres) || 0);

// Creates an expected delivery in the app. It posts the same one-row-per-roll rows the Excel import does, to the same
// /api/deliveries/import endpoint, so the checks, the delivery ref and tick-off receiving are identical.
export function ManualDeliveryDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { customers } = useCustomers();
  const { fabricTypes } = useFabricTypes();
  const [supplier, setSupplier] = useState("");
  const [dn, setDn] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [customer, setCustomer] = useState("");
  const [lots, setLots] = useState<Lot[]>([newLot()]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const setLot = (i: number, patch: Partial<Lot>) => setLots((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const totalRolls = lots.reduce((s, l) => s + lotRolls(l).length, 0);
  const totalMetres = lots.reduce((s, l) => s + lotRolls(l).reduce((a, b) => a + b, 0), 0);
  const valid = supplier.trim() !== "" && dn.trim() !== "" && lots.every((l) => l.type !== "" && lotRolls(l).length > 0 && lotRolls(l).every((m) => m > 0));

  async function save() {
    setSaving(true);
    setError("");
    try {
      let rowNo = 0;
      const rows = lots.flatMap((l) => lotRolls(l).map((m) => ({
        rowNo: ++rowNo, supplier: supplier.trim(), dn: dn.trim(), po: "", expectedDate, type: l.type, supplierRollNo: "", lot: l.lot.trim(), metres: m, customer, kg: "", width: "", gsm: "", price: "",
      })));
      await apiJson("/api/deliveries/import", { method: "POST", body: { rows } });
      onDone();
    } catch (e: any) {
      setError(e.message);
    }
    setSaving(false);
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Add an expected delivery</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div><label className={lbl}>Supplier</label><Input className="h-9" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></div>
          <div><label className={lbl}>Delivery note number</label><Input className="h-9" value={dn} onChange={(e) => setDn(e.target.value)} /></div>
          <div><label className={lbl}>Expected delivery date</label><Input className="h-9" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} /></div>
          <div>
            <label className={lbl}>Customer</label>
            <select className={selectClass} value={customer} onChange={(e) => setCustomer(e.target.value)}>
              <option value="">None</option>
              {customers.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        {lots.map((l, i) => (
          <div key={i} className="rounded-md border p-3 space-y-2">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="col-span-2">
                <label className={lbl}>Fabric type</label>
                <select className={selectClass} value={l.type} onChange={(e) => setLot(i, { type: e.target.value })}>
                  <option value="">Select…</option>
                  {fabricTypes.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div><label className={lbl}>Dye lot</label><Input className="h-9" value={l.lot} onChange={(e) => setLot(i, { lot: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className={lbl}>Rolls</label><Input className="h-9" type="number" min={1} value={l.rolls} onChange={(e) => setLot(i, { rolls: e.target.value })} /></div>
                <div><label className={lbl}>Metres per roll</label><Input className="h-9" type="number" step="0.01" value={l.metres} onChange={(e) => setLot(i, { metres: e.target.value, over: {} })} /></div>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <button type="button" className="flex items-center gap-1 text-muted-foreground hover:text-foreground" onClick={() => setLot(i, { open: !l.open })}>
                {l.open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />} Edit metres per roll
              </button>
              <span>{lotRolls(l).length} rolls, {fmtM(lotRolls(l).reduce((a, b) => a + b, 0))}</span>
              {lots.length > 1 && <button type="button" className="ml-auto text-muted-foreground hover:text-destructive" onClick={() => setLots((ls) => ls.filter((_, k) => k !== i))}>Remove lot</button>}
            </div>
            {l.open && (
              <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
                {lotRolls(l).map((m, k) => (
                  <label key={k} className="text-xs text-muted-foreground">Roll {k + 1}
                    <Input className="h-8" type="number" step="0.01" value={l.over[k] ?? l.metres} onChange={(e) => setLot(i, { over: { ...l.over, [k]: e.target.value } })} />
                  </label>
                ))}
              </div>
            )}
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setLots((ls) => [...ls, newLot()])}><Plus className="h-3.5 w-3.5 mr-1" /> Add another lot</Button>
        {error && <div className="text-sm text-destructive">{error}</div>}
        <DialogFooter className="items-center">
          <span className="mr-auto text-xs text-muted-foreground">{totalRolls} rolls, {fmtM(totalMetres)}</span>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || saving} onClick={save}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create expected delivery"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
