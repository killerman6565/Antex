import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { qFetch, useQualityActions, type QualityAction } from "@/modules/om/hooks/use-quality";
import { dmy, fieldCls, iso, useReasonCodes, useRefreshQms } from "./qmsApi";

const SOURCES: Record<string, string> = { Fit: "Fit approval", PPS: "PPS approval", DC: "DC reject" };
export const STAGE_CHOICES = ["Inbound and pre-production", "Production", "Dispatch", "System-wide", "DC", "Other"];
export const DISPOSITIONS = ["Hold", "Rework", "Release with concession", "Reject"];

const daysOpen = (a: QualityAction) => {
  try {
    const end = a.status === "closed" && a.closedOn ? parseISO(a.closedOn) : new Date();
    return Math.max(0, differenceInCalendarDays(end, parseISO(a.createdAt.slice(0, 10))));
  } catch {
    return 0;
  }
};
const sourceOf = (a: QualityAction) => a.source || SOURCES[a.stage] || "Quality records";

// The one register of non-conformances and corrective actions. It is the list the quality meeting already used, with the columns of the
// QMS workbook's NC and CAPA log. A failed approval, a DC reject, an inspection or an audit finding all end up here, each tagged with where it came from.
export function NcRegister() {
  const { data: actions = [], isLoading } = useQualityActions();
  const [, setLocation] = useLocation();
  const [filter, setFilter] = useState<"open" | "overdue" | "closed" | "all">("open");
  const [adding, setAdding] = useState(false);
  const today = iso(new Date());

  const overdue = actions.filter((a) => a.status === "open" && a.due && a.due < today);
  const closedThisMonth = actions.filter((a) => a.status === "closed" && (a.closedOn || a.updatedAt.slice(0, 10)).slice(0, 7) === today.slice(0, 7));
  const shown = useMemo(
    () => actions.filter((a) => (filter === "all" ? true : filter === "open" ? a.status === "open" : filter === "closed" ? a.status === "closed" : a.status === "open" && a.due && a.due < today)),
    [actions, filter, today],
  );


  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        One register for every failure: what happened, the reason code, how many, what happens to the goods, the root cause, who fixes it by when, and who checked it worked. It is raised in one tap from a failed inspection, a failed fit or PPS, or a DC reject. Open one to fill in the five whys.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-3"><div className="text-xs  text-muted-foreground">Open</div><div className="text-3xl font-semibold">{actions.filter((a) => a.status === "open").length}</div></div>
        <div className="rounded-lg border bg-card p-3"><div className="text-xs  text-muted-foreground">Overdue</div><div className={"text-3xl font-semibold " + (overdue.length ? "text-red-700" : "")}>{overdue.length}</div></div>
        <div className="rounded-lg border bg-card p-3"><div className="text-xs  text-muted-foreground">Closed this month</div><div className="text-3xl font-semibold">{closedThisMonth.length}</div></div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {(["open", "overdue", "closed", "all"] as const).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={"rounded border px-2.5 py-1 text-xs capitalize " + (filter === f ? "bg-[#8c1a1a] text-white" : "hover:bg-muted")}>{f}</button>
        ))}
        <Button type="button" size="sm" className="ml-auto gap-1.5" onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Raise a non-conformance</Button>
      </div>

      <div className="overflow-x-auto rounded border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs  text-muted-foreground">
            <tr><th className="p-2">NC</th><th className="p-2">Raised</th><th className="p-2">Source</th><th className="p-2">Stage</th><th className="p-2">Order</th><th className="p-2">Description</th><th className="p-2">Reason code</th><th className="p-2">Qty</th><th className="p-2">Goods</th><th className="p-2">Owner</th><th className="p-2">Due</th><th className="p-2">Days open</th><th className="p-2">Status</th></tr>
          </thead>
          <tbody>
            {shown.map((a) => {
              const late = a.status === "open" && a.due && a.due < today;
              return (
                <tr key={a.id} className="border-t align-top hover:bg-muted/40">
                  <td className="p-2"><Link href={"/quality/actions/" + a.id} className="font-medium underline">#{a.id}</Link></td>
                  <td className="p-2 whitespace-nowrap">{dmy(a.createdAt.slice(0, 10))}</td>
                  <td className="p-2">{sourceOf(a)}</td>
                  <td className="p-2">{a.stage}</td>
                  <td className="p-2">{a.orderNo || "-"}</td>
                  <td className="max-w-xs p-2">{a.problem.length > 110 ? a.problem.slice(0, 110) + "..." : a.problem}</td>
                  <td className="p-2">{a.reasonCode || "-"}</td>
                  <td className="p-2">{a.qtyAffected ?? "-"}</td>
                  <td className="p-2">{a.disposition || "-"}</td>
                  <td className="p-2">{a.owner || "-"}</td>
                  <td className={"p-2 whitespace-nowrap " + (late ? "font-semibold text-red-700" : "")}>{a.due ? dmy(a.due) : "-"}</td>
                  <td className="p-2">{daysOpen(a)}</td>
                  <td className="p-2"><span className={"rounded px-2 py-0.5 text-xs font-medium " + (a.status === "closed" ? "bg-green-50 text-green-800" : late ? "bg-red-50 text-red-800" : "bg-amber-100 text-amber-900")}>{a.status === "closed" ? "Closed" : late ? "Overdue" : "Open"}</span></td>
                </tr>
              );
            })}
            {!isLoading && shown.length === 0 && <tr><td colSpan={13} className="p-4 text-center text-muted-foreground">Nothing in this view.</td></tr>}
          </tbody>
        </table>
      </div>

      <RaiseNcDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}

// The form for a failure that did not come from an inspection. Used on the Inspections page (the red tile) and by the register.
export function RaiseNcDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const refresh = useRefreshQms();
  const reasons = useReasonCodes();
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState({ problem: "", stage: "Production", reasonCode: "", qtyAffected: "", disposition: "", owner: "", due: "", orderNo: "" });
  const today = iso(new Date());

  async function raise() {
    if (!n.problem.trim()) { toast({ title: "Describe the problem", variant: "destructive" }); return; }
    setBusy(true);
    try {
      const r = await qFetch("POST", "/api/quality/actions", { ...n, qtyAffected: n.qtyAffected === "" ? null : Number(n.qtyAffected), source: "Raised by hand", sourceDate: today });
      refresh();
      onOpenChange(false);
      setLocation("/quality/actions/" + r.id);
    } catch (e: any) {
      toast({ title: "Could not raise it", description: String(e && e.message ? e.message : e), variant: "destructive" });
    }
    setBusy(false);
  }

  return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Raise a non-conformance</DialogTitle>
            <DialogDescription>For a failure that did not come from a form: something seen on the floor, a customer complaint, an audit finding.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs font-medium md:col-span-2">What happened?<textarea className={fieldCls} rows={3} value={n.problem} onChange={(e) => setN({ ...n, problem: e.target.value })} /></label>
            <label className="text-xs font-medium">Stage<select className={fieldCls} value={n.stage} onChange={(e) => setN({ ...n, stage: e.target.value })}>{STAGE_CHOICES.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="text-xs font-medium">Order number<input className={fieldCls} value={n.orderNo} onChange={(e) => setN({ ...n, orderNo: e.target.value })} /></label>
            <label className="text-xs font-medium">Reason code<select className={fieldCls} value={n.reasonCode} onChange={(e) => setN({ ...n, reasonCode: e.target.value })}><option value="">-</option>{reasons.map((r) => <option key={r}>{r}</option>)}</select></label>
            <label className="text-xs font-medium">Quantity affected<input type="number" min={0} className={fieldCls} value={n.qtyAffected} onChange={(e) => setN({ ...n, qtyAffected: e.target.value })} /></label>
            <label className="text-xs font-medium">What happens to the goods<select className={fieldCls} value={n.disposition} onChange={(e) => setN({ ...n, disposition: e.target.value })}><option value="">-</option>{DISPOSITIONS.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label className="text-xs font-medium">Action owner<input className={fieldCls} value={n.owner} onChange={(e) => setN({ ...n, owner: e.target.value })} /></label>
            <label className="text-xs font-medium">Due date<input type="date" className={fieldCls} value={n.due} onChange={(e) => setN({ ...n, due: e.target.value })} /></label>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="button" disabled={busy} onClick={raise}>{busy ? "Saving..." : "Raise and open"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  );
}
