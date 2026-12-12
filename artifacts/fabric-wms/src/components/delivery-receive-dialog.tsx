import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { SignaturePad } from "@/components/signature-pad";
import { Loader2, Plus, X, PackageCheck } from "lucide-react";
import { useFabricTypes } from "@/lib/useFabricTypes";
import { useBins } from "@/lib/useBins";
import { apiJson, fmtM } from "@/lib/jobTypes";
import type { Delivery } from "@/lib/deliveryTypes";
import { LotCardsSection } from "@/components/lot-cards";
import { RollLabelsDialog } from "@/components/roll-labels-dialog";

type Row = { arrived: boolean; actual: string; bin: string; shade: string };
type Extra = { type: string; lot: string; metres: string; supplierRollNo: string; bin: string; shade: string };

const selectClass = "h-8 w-full rounded-md border border-input bg-background px-2 text-sm";


export function DeliveryReceiveDialog({ delivery, onClose, onDone }: { delivery: Delivery; onClose: () => void; onDone: () => void }) {
  const { fabricTypes } = useFabricTypes();
  const { binNames } = useBins();
  const [defaultBin, setDefaultBin] = useState("RECEIVING");
  const [rows, setRows] = useState<Row[]>(delivery.rolls.map((r) => ({ arrived: true, actual: String(r.metres), bin: "", shade: "" })));
  const [extras, setExtras] = useState<Extra[]>([]);
  const [qcColour, setQcColour] = useState("N/A");
  const [qcShade, setQcShade] = useState("N/A");
  const [qcWidth, setQcWidth] = useState("N/A");
  const [qcPackaging, setQcPackaging] = useState("N/A");
  const [qcNotes, setQcNotes] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  const [guard, setGuard] = useState<string | null>(null);
  const [manager, setManager] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [labelIds, setLabelIds] = useState<string[] | null>(null);

  const binOf = (b: string) => b.trim() || defaultBin.trim();

  function setRow(i: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  }
  function setExtra(i: number, patch: Partial<Extra>) {
    setExtras((es) => es.map((e, k) => (k === i ? { ...e, ...patch } : e)));
  }

  const arrived = delivery.rolls.filter((_, i) => rows[i].arrived);
  const missing = delivery.rolls.length - arrived.length;
  const expectedM = arrived.reduce((s, r) => s + r.metres, 0);
  const actualM = delivery.rolls.reduce((s, _r, i) => s + (rows[i].arrived ? parseFloat(rows[i].actual) || 0 : 0), 0) + extras.reduce((s, e) => s + (parseFloat(e.metres) || 0), 0);
  const offCount = delivery.rolls.filter((r, i) => rows[i].arrived && Math.abs((parseFloat(rows[i].actual) || 0) - r.metres) >= 0.5).length;

  const rowsOk = delivery.rolls.every((_r, i) => !rows[i].arrived || (parseFloat(rows[i].actual) > 0 && binOf(rows[i].bin) !== ""));
  const extrasOk = extras.every((e) => e.type !== "" && parseFloat(e.metres) > 0 && binOf(e.bin) !== "");
  const valid = rowsOk && extrasOk && (arrived.length > 0 || extras.length > 0) && receivedBy.trim() !== "" && !!guard && !!manager;

  async function submit() {
    setSaving(true);
    setError("");
    try {
      const updated = await apiJson("/api/deliveries/" + delivery.id + "/receive", {
        method: "POST",
        body: {
          receivedBy: receivedBy.trim(),
          guardSignature: guard,
          managerSignature: manager,
          qcColour, qcShade, qcWidth, qcPackaging, qcNotes,
          items: delivery.rolls.map((r, i) => ({ idx: r.idx, arrived: rows[i].arrived, actualMetres: rows[i].actual, storageLoc: binOf(rows[i].bin), shade: "" })),
          extras: extras.map((e) => ({ type: e.type, lot: e.lot, metres: e.metres, supplierRollNo: e.supplierRollNo, storageLoc: binOf(e.bin), shade: "" })),
        },
      });
      // Every roll that arrived now has its Roll ID. Offer the labels straight away so each roll is labelled before it is put away.
      const ids: string[] = Array.isArray(updated && updated.rollIds) ? updated.rollIds.map(String) : [
        ...((updated && updated.rolls) || []).filter((r: any) => r.state === "ARRIVED" && r.rollId).map((r: any) => String(r.rollId)),
        ...((updated && updated.extras) || []).filter((x: any) => x.rollId).map((x: any) => String(x.rollId)),
      ];
      if (ids.length > 0) setLabelIds(ids);
      else onDone();
    } catch (e: any) {
      setError(e.message);
    }
    setSaving(false);
  }

  function qcSelect(label: string, value: string, set: (v: string) => void, labels: [string, string, string]) {
    return (
      <div>
        <label className="text-xs text-muted-foreground block mb-1">{label}</label>
        <select className={selectClass} value={value} onChange={(e) => set(e.target.value)}>
          <option value="PASS">{labels[0]}</option>
          <option value="FAIL">{labels[1]}</option>
          <option value="N/A">{labels[2]}</option>
        </select>
      </div>
    );
  }

  // Saved: the rolls exist. Show the labels; closing them finishes the receiving.
  if (labelIds) {
    return <RollLabelsDialog rollIds={labelIds} title={"Receiving saved: print " + labelIds.length + " roll label" + (labelIds.length === 1 ? "" : "s")} onClose={onDone} />;
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><PackageCheck className="h-4 w-4" /> Receive {delivery.ref}: {delivery.supplier}</DialogTitle>
          <DialogDescription>
            DN {delivery.dn || "-"} · PO {delivery.po || "-"} · {delivery.customer || "no customer"} · {delivery.rolls.length} rolls expected. Untick any roll that did not arrive.
          </DialogDescription>
        </DialogHeader>

        <datalist id="bin-options">{binNames.map((b) => <option key={b} value={b} />)}</datalist>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="text-xs text-muted-foreground block mb-1">Default storage location</label>
            <Input list="bin-options" className="h-8 w-44" value={defaultBin} onChange={(e) => setDefaultBin(e.target.value)} />
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, arrived: true })))}>Tick all arrived</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, arrived: false })))}>Untick all</Button>
        </div>

        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-xs">
            <thead className="bg-muted/40 text-left text-muted-foreground">
              <tr>
                <th className="p-2 w-10">Here</th><th className="p-2" title="The roll number the supplier printed on the roll or on the packing list">Supplier roll no.</th><th className="p-2">Fabric</th><th className="p-2">Lot number</th>
                <th className="p-2 text-right">Expected</th><th className="p-2 w-28">Actual (m)</th><th className="p-2 w-36">Location</th>
              </tr>
            </thead>
            <tbody>
              {delivery.rolls.map((r, i) => {
                const diff = (parseFloat(rows[i].actual) || 0) - r.metres;
                return (
                  <tr key={r.idx} className={"border-t " + (rows[i].arrived ? "" : "bg-red-50 text-muted-foreground")}>
                    <td className="p-2"><input type="checkbox" checked={rows[i].arrived} onChange={(e) => setRow(i, { arrived: e.target.checked })} /></td>
                    <td className="p-2 font-mono">{r.supplierRollNo || r.idx}</td>
                    <td className="p-2">{r.type}</td>
                    <td className="p-2">{r.lot || "-"}</td>
                    <td className="p-2 text-right font-mono">{fmtM(r.metres)}</td>
                    <td className="p-2">
                      {rows[i].arrived ? (
                        <div className="flex items-center gap-1">
                          <Input className="h-8" type="number" step="0.01" value={rows[i].actual} onChange={(e) => setRow(i, { actual: e.target.value })} />
                          {Math.abs(diff) >= 0.5 && <span className={"text-[11px] font-semibold " + (diff < 0 ? "text-amber-700" : "text-blue-700")}>{diff > 0 ? "+" : ""}{Math.round(diff * 100) / 100}</span>}
                        </div>
                      ) : <span className="font-semibold text-red-700">Missing</span>}
                    </td>
                    <td className="p-2">{rows[i].arrived && <Input list="bin-options" className="h-8" placeholder={defaultBin} value={rows[i].bin} onChange={(e) => setRow(i, { bin: e.target.value })} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold">Rolls that arrived but are not on the list</div>
            <Button type="button" size="sm" variant="outline" onClick={() => setExtras((e) => [...e, { type: "", lot: "", metres: "", supplierRollNo: "", bin: "", shade: "" }])}>
              <Plus className="h-3.5 w-3.5 mr-1" /> Add extra roll
            </Button>
          </div>
          {extras.map((e, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 items-center">
              <select className={selectClass + " col-span-3"} value={e.type} onChange={(ev) => setExtra(i, { type: ev.target.value })}>
                <option value="">Fabric…</option>
                {fabricTypes.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <Input className="h-8 col-span-2" placeholder="Lot number" value={e.lot} onChange={(ev) => setExtra(i, { lot: ev.target.value })} />
              <Input className="h-8 col-span-2" placeholder="Supplier roll no." value={e.supplierRollNo} onChange={(ev) => setExtra(i, { supplierRollNo: ev.target.value })} />
              <Input className="h-8 col-span-1" type="number" step="0.01" placeholder="m" value={e.metres} onChange={(ev) => setExtra(i, { metres: ev.target.value })} />
              <Input list="bin-options" className="h-8 col-span-2" placeholder={defaultBin} value={e.bin} onChange={(ev) => setExtra(i, { bin: ev.target.value })} />
              <div className="col-span-1" />
              <button type="button" className="col-span-1 text-muted-foreground hover:text-destructive" onClick={() => setExtras((es) => es.filter((_x, k) => k !== i))}><X className="h-4 w-4" /></button>
            </div>
          ))}
        </div>

        <LotCardsSection delivery={delivery} />

        <div className="rounded-md border p-3 space-y-3">
          <div className="text-sm font-semibold">Receiving inspection (optional, leave on Not checked if you cannot check)</div>
          {(qcColour === "FAIL" || qcShade === "FAIL" || qcWidth === "FAIL" || qcPackaging === "FAIL") && <div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">A check (colour, shade, width or weight, or packaging) is marked FAIL. When you save, every roll that arrived goes to Quarantine instead of its storage location, and someone decides what happens to it there. A non-conformance is also raised on the quality register (Order Management, Quality) so the cause and the decision are followed up.</div>}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {qcSelect("Colour", qcColour, setQcColour, ["PASS", "FAIL", "Not checked"])}
            {qcSelect("Shade (matches within each dye lot)", qcShade, setQcShade, ["PASS", "FAIL", "Not checked"])}
            {qcSelect("Width / weight", qcWidth, setQcWidth, ["PASS", "FAIL", "Not checked"])}
            {qcSelect("Packaging", qcPackaging, setQcPackaging, ["PASS", "FAIL", "Not checked"])}
          </div>
          <Input className="h-8" placeholder="QC notes (optional)" value={qcNotes} onChange={(e) => setQcNotes(e.target.value)} />
        </div>

        <div className="rounded-md bg-muted/40 px-3 py-2 text-sm flex flex-wrap gap-x-6 gap-y-1">
          <span>Arrived {arrived.length} of {delivery.rolls.length} rolls</span>
          <span className={missing ? "text-red-700 font-semibold" : ""}>Missing {missing}</span>
          <span>Different length {offCount}</span>
          <span>Extra {extras.length}</span>
          <span className="ml-auto font-mono">Expected {fmtM(expectedM)} · Counted {fmtM(actualM)}</span>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <SignaturePad label="Security guard signature" value={guard} onChange={setGuard} />
          <SignaturePad label="Fabric stores manager signature" value={manager} onChange={setManager} />
        </div>
        <Input className="h-9" placeholder="Received by (your name)" value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} />
        {error && <div className="text-sm text-destructive">{error}</div>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || saving} onClick={submit}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save receiving"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
