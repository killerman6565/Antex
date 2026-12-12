import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Loader2, Plus, X, CheckCircle2, TriangleAlert } from "lucide-react";
import { apiJson, fmtM, type Job } from "@/lib/jobTypes";
import { RollLabelsDialog } from "@/components/roll-labels-dialog";

const REASONS = ["Remnant", "Rework", "Fabric Flaw", "Shading Issue"];
type RetRow = { rollId: string; metres: string; reason: string; note: string };

const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";

export function JobCloseDialog({ job, onClose, onDone }: { job: Job; onClose: () => void; onDone: () => void }) {
  const issuedRolls = job.lines.flatMap((l) => (l.issued || []).map((r) => ({ ...r, type: l.type })));
  const [actual, setActual] = useState<string[]>(job.lines.map(() => ""));
  const [unitsCut, setUnitsCut] = useState("");
  const [rows, setRows] = useState<RetRow[]>([]);
  const [operator, setOperator] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [labelIds, setLabelIds] = useState<string[] | null>(null);

  const issued = job.issuedMetres || 0;
  const used = actual.reduce((s, v) => s + (parseFloat(v) || 0), 0);
  const returned = rows.reduce((s, r) => s + (parseFloat(r.metres) || 0), 0);
  const unaccounted = Math.round((issued - used - returned) * 100) / 100;
  const allActual = actual.every((v) => v !== "" && !isNaN(parseFloat(v)));
  const rowsOk = rows.every((r) => r.rollId !== "" && parseFloat(r.metres) > 0 && r.reason !== "");
  const valid = allActual && rowsOk && operator.trim() !== "";

  function setRow(i: number, patch: Partial<RetRow>) {
    setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  }

  async function submit() {
    setSaving(true);
    setError("");
    try {
      const closed = await apiJson("/api/jobs/" + job.id + "/close", {
        method: "POST",
        body: {
          operator: operator.trim(),
          actualUnitsCut: unitsCut,
          note,
          lines: actual.map((v, i) => ({ lineIndex: i, actualMetres: v })),
          returns: rows.map((r) => ({ rollId: r.rollId, metres: r.metres, reason: r.reason, note: r.note })),
        },
      });
      // Remnants and quarantined fabric are new rolls: print their labels before finishing.
      const newIds: string[] = ((closed && closed.returns) || []).map((x: any) => String(x.newRollId || "")).filter((x: string) => x !== "");
      if (newIds.length > 0) {
        setLabelIds(newIds);
        setSaving(false);
        return;
      }
      onDone();
    } catch (e: any) {
      setError(e.message);
    }
    setSaving(false);
  }

  if (labelIds) {
    return <RollLabelsDialog rollIds={labelIds} title={"Job closed: print " + labelIds.length + " label(s) for the returned fabric"} onClose={onDone} />;
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Close out {job.jobNo}</DialogTitle>
          <DialogDescription>
            Order {job.orderNo} · {job.patternStyle}. Issued {fmtM(issued)}. Enter what the cutting room actually used and what came back.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="text-sm font-semibold">Actual metres used</div>
          {job.lines.map((l, i) => (
            <div key={i} className="flex items-center gap-3 text-sm">
              <span className="flex-1">{l.type} <span className="text-xs text-muted-foreground">(planned {fmtM(l.requiredMetres)})</span></span>
              <Input className="h-9 w-32" type="number" step="0.01" placeholder="Metres" value={actual[i]} onChange={(e) => setActual((a) => a.map((x, k) => (k === i ? e.target.value : x)))} />
            </div>
          ))}
          <div className="flex items-center gap-3 text-sm">
            <span className="flex-1">Units actually cut <span className="text-xs text-muted-foreground">(required {job.unitsRequired})</span></span>
            <Input className="h-9 w-32" type="number" placeholder="Units" value={unitsCut} onChange={(e) => setUnitsCut(e.target.value)} />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold">Fabric returned to stores</div>
            <Button type="button" size="sm" variant="outline" onClick={() => setRows((r) => [...r, { rollId: "", metres: "", reason: "Remnant", note: "" }])}>
              <Plus className="h-3.5 w-3.5 mr-1" /> Add return
            </Button>
          </div>
          {rows.length === 0 && <div className="text-xs text-muted-foreground">Nothing returned. Add a row for each remnant, rework piece or flawed fabric.</div>}
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 items-center">
              <select className={selectClass + " col-span-4"} value={r.rollId} onChange={(e) => setRow(i, { rollId: e.target.value })}>
                <option value="">Roll…</option>
                {issuedRolls.map((x) => <option key={x.rollId} value={x.rollId}>{x.rollId} ({fmtM(x.metres)})</option>)}
              </select>
              <Input className="h-9 col-span-2" type="number" step="0.01" placeholder="Metres" value={r.metres} onChange={(e) => setRow(i, { metres: e.target.value })} />
              <select className={selectClass + " col-span-3"} value={r.reason} onChange={(e) => setRow(i, { reason: e.target.value })}>
                {REASONS.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
              <Input className="h-9 col-span-2" placeholder="Note" value={r.note} onChange={(e) => setRow(i, { note: e.target.value })} />
              <button type="button" className="col-span-1 text-muted-foreground hover:text-destructive" onClick={() => setRows((rs) => rs.filter((_, k) => k !== i))}>
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="rounded-md border p-3 text-sm space-y-1">
          <div className="flex justify-between"><span>Issued</span><span className="font-mono">{fmtM(issued)}</span></div>
          <div className="flex justify-between"><span>Used</span><span className="font-mono">{fmtM(used)}</span></div>
          <div className="flex justify-between"><span>Returned</span><span className="font-mono">{fmtM(returned)}</span></div>
          <div className={"flex justify-between font-semibold border-t pt-1 " + (Math.abs(unaccounted) > 0.5 ? "text-amber-700" : "text-foreground")}>
            <span className="flex items-center gap-1">
              {Math.abs(unaccounted) > 0.5 ? <TriangleAlert className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Unaccounted
            </span>
            <span className="font-mono">{fmtM(unaccounted)}</span>
          </div>
        </div>

        <Input className="h-9" placeholder="Comment (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <Input className="h-9" placeholder="Closed by (your name)" value={operator} onChange={(e) => setOperator(e.target.value)} />
        {error && <div className="text-sm text-destructive">{error}</div>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || saving} onClick={submit}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Close job"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
