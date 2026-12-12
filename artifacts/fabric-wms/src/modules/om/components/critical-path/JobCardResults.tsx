import { useEffect, useState } from "react";
import { ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { qFetch } from "@/modules/om/hooks/use-quality";

// The phases of the paper Argento job card, in its order.
export const JOB_PHASES = ["Cutting", "Branding", "Sewing", "Clean and F-check", "Pressing", "Packing"] as const;
export type JobCardRow = { phase: string; unitsIn: number | null; unitsOut: number | null; rejects: number | null; reworks: number | null; started: string; finished: string; comments: string; signedBy: string };

const HELP: Record<string, string> = {
  Cutting: "Units cut goes in Units out. Units in can stay blank.",
  Packing: "Units received for packing goes in Units in, units packed in Units out.",
};
const inp = "h-8 w-full rounded-md border border-input bg-background px-2 text-sm";

// After production, before dispatch: type in the numbers from the paper job card, phase by phase. They feed the quality dashboard
// (rejects, reworks and time per phase). It is quick on purpose: the paper stays the working document.
export function JobCardResults({ orderId, orderNo, className = "" }: { orderId: string; orderNo: string; className?: string }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Record<string, JobCardRow>>({});
  const [saving, setSaving] = useState(false);
  const [count, setCount] = useState<number | null>(null);

  const blank = (phase: string): JobCardRow => ({ phase, unitsIn: null, unitsOut: null, rejects: null, reworks: null, started: "", finished: "", comments: "", signedBy: "" });

  useEffect(() => {
    let gone = false;
    qFetch("GET", "/api/quality/job-card-results/" + encodeURIComponent(orderId))
      .then((list: any[]) => { if (!gone) setCount(list.length); if (!gone && open) load(list); })
      .catch(() => undefined);
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, open]);

  function load(list: any[]) {
    const next: Record<string, JobCardRow> = {};
    for (const p of JOB_PHASES) next[p] = blank(p);
    for (const x of list) if (next[x.phase]) next[x.phase] = { phase: x.phase, unitsIn: x.unitsIn, unitsOut: x.unitsOut, rejects: x.rejects, reworks: x.reworks, started: x.started || "", finished: x.finished || "", comments: x.comments || "", signedBy: x.signedBy || "" };
    setRows(next);
  }

  const set = (phase: string, patch: Partial<JobCardRow>) => setRows((r) => ({ ...r, [phase]: { ...(r[phase] || blank(phase)), ...patch } }));
  const numVal = (v: number | null) => (v === null || v === undefined ? "" : String(v));
  const toNum = (s: string): number | null => (s.trim() === "" ? null : Math.max(0, Math.round(Number(s) || 0)));

  const filled = (r: JobCardRow) => r.unitsIn !== null || r.unitsOut !== null || r.rejects !== null || r.reworks !== null || r.started || r.finished || r.comments || r.signedBy;

  async function save() {
    setSaving(true);
    try {
      for (const p of JOB_PHASES) {
        const r = rows[p];
        if (!r || !filled(r)) continue;
        await qFetch("PUT", "/api/quality/job-card-results/" + encodeURIComponent(orderId) + "/" + encodeURIComponent(p), r);
      }
      toast({ title: "Job card results saved", description: "They now count on the quality dashboard." });
      setCount(Object.values(rows).filter(filled).length);
      setOpen(false);
    } catch (e: any) {
      toast({ title: "Could not save", description: String(e && e.message ? e.message : e), variant: "destructive" });
    }
    setSaving(false);
  }

  return (
    <>
      <Button type="button" size="sm" variant="outline" className={"gap-1.5 " + className} onClick={() => setOpen(true)} title="Type in the numbers from the paper job card">
        <ClipboardList className="h-3.5 w-3.5" /> Job card results{count ? " (" + count + " phases)" : ""}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Job card results: order {orderNo}</DialogTitle>
            <DialogDescription>
              Type in what the paper job card says for each phase. Leave a phase empty if it does not apply. Start and finish are the date and time written on the card. Reworks are garments that were repaired and passed (not counted as rejects).
            </DialogDescription>
          </DialogHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs  text-muted-foreground">
                  <th className="py-1 pr-2">Phase</th>
                  <th className="py-1 pr-2 w-20">Units in</th>
                  <th className="py-1 pr-2 w-20">Units out</th>
                  <th className="py-1 pr-2 w-20">Rejects</th>
                  <th className="py-1 pr-2 w-20">Reworks</th>
                  <th className="py-1 pr-2 w-44">Start</th>
                  <th className="py-1 pr-2 w-44">Finish</th>
                  <th className="py-1 pr-2">Comments</th>
                </tr>
              </thead>
              <tbody>
                {JOB_PHASES.map((p) => {
                  const r = rows[p] || blank(p);
                  return (
                    <tr key={p} className="border-t align-top">
                      <td className="py-1 pr-2 font-medium" title={HELP[p] || ""}>{p}</td>
                      <td className="py-1 pr-2"><input className={inp} type="number" min={0} value={numVal(r.unitsIn)} onChange={(e) => set(p, { unitsIn: toNum(e.target.value) })} /></td>
                      <td className="py-1 pr-2"><input className={inp} type="number" min={0} value={numVal(r.unitsOut)} onChange={(e) => set(p, { unitsOut: toNum(e.target.value) })} /></td>
                      <td className="py-1 pr-2"><input className={inp} type="number" min={0} value={numVal(r.rejects)} onChange={(e) => set(p, { rejects: toNum(e.target.value) })} /></td>
                      <td className="py-1 pr-2"><input className={inp} type="number" min={0} value={numVal(r.reworks)} onChange={(e) => set(p, { reworks: toNum(e.target.value) })} /></td>
                      <td className="py-1 pr-2"><input className={inp} type="datetime-local" value={r.started} onChange={(e) => set(p, { started: e.target.value })} /></td>
                      <td className="py-1 pr-2"><input className={inp} type="datetime-local" value={r.finished} onChange={(e) => set(p, { finished: e.target.value })} /></td>
                      <td className="py-1 pr-2"><input className={inp} value={r.comments} onChange={(e) => set(p, { comments: e.target.value })} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Cutting: put the units cut in Units out. Packing: units received in Units in, units packed in Units out.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button disabled={saving} onClick={save}>{saving ? "Saving..." : "Save job card results"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
