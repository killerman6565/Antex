import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { TriangleAlert, Loader2, Scissors, ScanLine, CheckCircle2 } from "lucide-react";
import { ScanBox } from "@/components/scan-box";
import { apiJson, fmtM, EXCESS_LABELS, type Job, type Allocation } from "@/lib/jobTypes";

export function JobIssueDialog({ job, onClose, onDone }: { job: Job; onClose: () => void; onDone: () => void }) {
  const [allocs, setAllocs] = useState<(Allocation | null)[]>(job.lines.map(() => null));
  const [exclude, setExclude] = useState<string[][]>(job.lines.map(() => []));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [operator, setOperator] = useState("");
  const [decision, setDecision] = useState("");
  const [custApproval, setCustApproval] = useState("");
  const [extraUnits, setExtraUnits] = useState("");
  const [approvedBy, setApprovedBy] = useState("");
  const [note, setNote] = useState("");
  const [shadingBy, setShadingBy] = useState("");
  const [saving, setSaving] = useState(false);
  const [scanned, setScanned] = useState<string[]>([]);
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function loadAll(ex: string[][]) {
    setLoading(true);
    setError("");
    try {
      const out = await Promise.all(
        job.lines.map((l, i) =>
          apiJson("/api/jobs/allocate", { method: "POST", body: { type: l.type, requiredMetres: l.requiredMetres, markerMetres: l.markerLength || 0, exclude: ex[i] } })
        )
      );
      setAllocs(out);
    } catch (e: any) {
      setError(e.message);
    }
    setLoading(false);
  }

  useEffect(() => {
    loadAll(exclude);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function skipRoll(lineIdx: number, rollId: string) {
    const next = exclude.map((x, k) => (k === lineIdx ? [...x, rollId] : x));
    setExclude(next);
    loadAll(next);
  }

  const ready = allocs.every((a) => a !== null);
  const a = allocs as Allocation[];
  const feasible = ready && a.every((x) => x.feasible);
  const mixed = ready && a.some((x) => x.mixed);
  const totalIssued = ready ? a.reduce((s, x) => s + x.issuedMetres, 0) : 0;
  const totalRequired = job.lines.reduce((s, l) => s + l.requiredMetres, 0);
  const excess = Math.round((totalIssued - totalRequired) * 100) / 100;
  const needDecision = ready && feasible && excess > 0.5;
  const decisionOk = (!needDecision || (decision !== "" && approvedBy.trim() !== "" && (decision !== "CUT_EXTRA" || parseFloat(extraUnits) > 0))) && (decision !== "CUT_EXTRA" || custApproval.trim() !== "");
  const allRollIds = ready ? a.flatMap((x) => x.rolls.map((r) => r.rollId)) : [];
  const toScan = allRollIds.filter((id) => !scanned.includes(id));
  const allScanned = ready && toScan.length === 0;
  const valid = ready && feasible && allScanned && operator.trim() !== "" && decisionOk && (!mixed || shadingBy.trim() !== "");

  function onScan(id: string) {
    if (!allRollIds.includes(id)) {
      setScanMsg({ ok: false, text: "Wrong roll. " + id + " is not one of the rolls picked for this job. Put it back and find the roll listed below." });
      return;
    }
    if (scanned.includes(id)) {
      setScanMsg({ ok: true, text: id + " is already confirmed." });
      return;
    }
    setScanned((s) => [...s, id]);
    setScanMsg({ ok: true, text: id + " confirmed." });
  }

  async function submit() {
    setSaving(true);
    setError("");
    try {
      await apiJson("/api/jobs/" + job.id + "/issue", {
        method: "POST",
        body: {
          operator: operator.trim(),
          lines: a.map((x, i) => ({ lineIndex: i, rollIds: x.rolls.map((r) => r.rollId) })),
          excess: needDecision ? { decision, extraUnits, approvedBy: approvedBy.trim(), note, customerApproval: decision === "CUT_EXTRA" ? custApproval.trim() : "" } : null,
          shadingApprovalBy: mixed ? shadingBy.trim() : "",
        },
      });
      onDone();
    } catch (e: any) {
      setError(e.message);
    }
    setSaving(false);
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scissors className="h-4 w-4" />
            Issue to cutting room: {job.jobNo}
          </DialogTitle>
          <DialogDescription>
            Order {job.orderNo} · {job.customer} · {job.patternStyle} · {job.unitsRequired} units. Whole rolls are issued. Anything not used comes back at close-out.
          </DialogDescription>
        </DialogHeader>

        {loading && !ready && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-6">
            <Loader2 className="h-4 w-4 animate-spin" /> Finding rolls…
          </div>
        )}

        {ready && feasible && (
          <div className="rounded-md border p-3 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ScanLine className="h-4 w-4" /> Scan each roll as you pull it
              <Badge variant={allScanned ? "default" : "outline"} className="ml-auto">
                {allRollIds.length - toScan.length} of {allRollIds.length} confirmed
              </Badge>
            </div>
            <ScanBox onScan={onScan} disabled={saving} />
            {scanMsg && (
              <div className={"rounded border px-2 py-1.5 text-xs " + (scanMsg.ok ? "border-green-300 bg-green-50 text-green-900" : "border-red-300 bg-red-50 text-red-900")}>
                {scanMsg.text}
              </div>
            )}
          </div>
        )}

        {ready &&
          job.lines.map((line, i) => {
            const al = a[i];
            return (
              <div key={i} className="rounded-md border p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">{line.type}</span>
                  <span className="text-xs text-muted-foreground">{line.role}</span>
                  <Badge variant="outline" className="ml-auto">Need {fmtM(line.requiredMetres)}</Badge>
                  {line.markerLength > 0 && <Badge variant="outline">Marker {fmtM(line.markerLength)}</Badge>}
                </div>
                {al.rolls.length === 0 ? (
                  <div className="text-sm text-destructive">No stock of this fabric.</div>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="py-1">Roll</th><th>Dye lot</th><th>Shade</th><th>Bin</th><th className="text-right">On roll</th>
                        {line.markerLength > 0 && <th className="text-right">Usable</th>}
                        <th className="text-right">Age</th><th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {al.rolls.map((r) => (
                        <tr key={r.rollId} className="border-t">
                          <td className="py-1 font-mono">
                            {r.rollId}
                            {scanned.includes(r.rollId) && <CheckCircle2 className="ml-1 inline h-3.5 w-3.5 text-green-600" />}
                          </td>
                          <td>{r.lot}</td>
                          <td>{r.shade || "-"}</td>
                          <td>{r.storageLoc || "-"}</td>
                          <td className="text-right font-mono">{fmtM(r.remain)}</td>
                          {line.markerLength > 0 && <td className="text-right font-mono">{fmtM(r.usable)}</td>}
                          <td className="text-right">{r.ageDays} d</td>
                          <td className="text-right">
                            <button type="button" className="text-muted-foreground hover:text-foreground underline" onClick={() => skipRoll(i, r.rollId)}>
                              Use another
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                  <span>Issued {fmtM(al.issuedMetres)}</span>
                  <span>Excess {fmtM(al.excessMetres)}</span>
                  {al.endPieceLoss > 0 && <span>End pieces lost {fmtM(al.endPieceLoss)}</span>}
                </div>
                {al.warnings.map((w, k) => (
                  <div key={k} className="flex items-start gap-2 text-xs rounded bg-amber-50 text-amber-900 border border-amber-200 px-2 py-1.5">
                    <TriangleAlert className="h-3.5 w-3.5 mt-0.5 shrink-0" /> {w}
                  </div>
                ))}
              </div>
            );
          })}

        {ready && feasible && (
          <div className="space-y-3">
            {needDecision && (
              <div className="rounded-md border p-3 space-y-2">
                <div className="text-sm font-semibold">Excess of {fmtM(excess)}: what happens to it?</div>
                {Object.keys(EXCESS_LABELS).map((k) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <input type="radio" name="excess" checked={decision === k} onChange={() => setDecision(k)} />
                    {EXCESS_LABELS[k]}
                  </label>
                ))}
                {decision === "CUT_EXTRA" && (
                  <Input className="h-9 max-w-xs" type="number" placeholder="Extra units to cut" value={extraUnits} onChange={(e) => setExtraUnits(e.target.value)} />
                )}
                {decision === "CUT_EXTRA" && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-2 space-y-2">
                <div className="text-xs">The customer must agree to the extra units before this job can be issued. The job card then shows the new total.</div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const subject = "Extra units available: order " + job.orderNo + " (" + job.patternStyle + ")";
                    const body =
                      "Good day,\n\nOrder " + job.orderNo + ", " + job.patternStyle + ", " + job.unitsRequired + " units.\n\n" +
                      "After allocating fabric we have " + fmtM(excess) + " more than the order needs. That is enough to cut " + (extraUnits || "some") + " extra units.\n\n" +
                      "Please confirm by reply whether you accept the extra units and amend the purchase order. We will not cut the extra units until we have your confirmation.\n\nRegards,\nBMA Stores";
                    window.location.href = "mailto:?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
                  }}
                >
                  Draft email to the customer
                </Button>
                <Input className="h-9" placeholder="Customer approval: who confirmed, and the reference (email date or PO amendment)" value={custApproval} onChange={(e) => setCustApproval(e.target.value)} />
              </div>
            )}
            <Input className="h-9" placeholder="Approved by (name)" value={approvedBy} onChange={(e) => setApprovedBy(e.target.value)} />
                <Input className="h-9" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            )}
            {mixed && (
              <div className="rounded-md border border-amber-300 p-3 space-y-2">
                <div className="text-sm font-semibold">Mixed lots or shades: manager approval</div>
                <Input className="h-9" placeholder="Approved by (manager name)" value={shadingBy} onChange={(e) => setShadingBy(e.target.value)} />
              </div>
            )}
            <Input className="h-9" placeholder="Issued by (your name)" value={operator} onChange={(e) => setOperator(e.target.value)} />
          </div>
        )}

        {ready && feasible && !allScanned && <div className="text-xs text-muted-foreground">Issuing unlocks once every roll above has been scanned.</div>}
        {ready && !feasible && <div className="text-sm text-destructive">Not enough stock to issue this job. Check the warnings above.</div>}
        {error && <div className="text-sm text-destructive">{error}</div>}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || saving || loading} onClick={submit}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Issue to cutting room"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
