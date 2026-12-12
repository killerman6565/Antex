import { useState } from "react";
import { Btn, Card, Notice, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

// Settings, Lines: the one planning efficiency per line. Suggested from the last four weeks of actual efficiency on standard minutes; changed with a reason and a review date, so it is always
// clear who set it, when and why. Costing, the order plan, the prediction and the line targets all read this number.
type Row = { id: string; name: string; planned: number | null; actual: number | null; weeksChecked: number; weeksBelow: number; suggested: number | null; minutesPerDay: number | null; crew: number | null; usualCrew: number | null;
  setBy: string; setAt: string; reason: string; review: string; overdue: boolean; history: { at: string; by: string; from: number | null; to: number; reason: string; review: string }[] };

export default function PlanningEfficiency() {
  const d = useLoad<{ today: string; lines: Row[] }>(() => rootApi("/robot/planning"), []);
  const [open, setOpen] = useState(""); const [eff, setEff] = useState(""); const [reason, setReason] = useState(""); const [review, setReview] = useState("");
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const rows = d.data ? d.data.lines : [];
  const start = (r: Row) => { setOpen(r.id); setEff(String(r.suggested ?? r.planned ?? "")); setReason(""); const t = new Date(Date.now() + 2 * 3600e3 + 90 * 86400e3); setReview(t.toISOString().slice(0, 10)); setErr(""); setMsg(""); };
  const save = async () => {
    setErr(""); setMsg("");
    try { await rootApi("/robot/planning/" + open, send("PUT", { efficiency: Number(eff), reason, review })); setMsg("Saved"); setOpen(""); d.reload(); } catch (e: any) { setErr(e.message || "Could not save"); }
  };
  return (
    <Card title="Planning efficiency per line">
      <p className="mb-3 text-xs text-gray-600">One number per line, read by costing, the order plan, the prediction and the line targets. The actual is efficiency on standard minutes over the last four weeks. Working minutes per day come from the shift timetable, not from here.</p>
      {err && <Notice>{err}</Notice>}{msg && <Notice kind="ok">{msg}</Notice>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="planning-efficiency">
          <thead><tr className="text-left text-xs text-gray-500"><th className="p-1">Line</th><th className="p-1">Planned %</th><th className="p-1">Actual, 4 weeks</th><th className="p-1">Minutes a day</th><th className="p-1">Usual crew</th><th className="p-1">Set by</th><th className="p-1" /></tr></thead>
          <tbody>
            {rows.map((r) => {
              const gap = r.planned !== null && r.actual !== null && r.actual < r.planned - 3;
              return (
                <tr key={r.id} className="border-t border-gray-100 align-top" data-testid="planning-eff-row">
                  <td className="p-1 font-medium">{r.name}</td>
                  <td className="p-1 tabular-nums">{r.planned ?? "-"}</td>
                  <td className={"p-1 tabular-nums " + (gap ? "text-red-700" : "")}>{r.actual ?? "-"}{gap && <div className="text-[11px]">Below plan{r.weeksBelow > 1 ? " for " + r.weeksBelow + " weeks" : ""}. Suggest {r.suggested}%</div>}</td>
                  <td className="p-1 tabular-nums">{r.minutesPerDay ?? "-"}</td>
                  <td className="p-1 tabular-nums">{r.usualCrew ?? r.crew ?? "-"}{r.usualCrew && r.crew && r.usualCrew !== r.crew ? <span className="text-[11px] text-gray-500"> (list says {r.crew})</span> : null}</td>
                  <td className="p-1 text-xs text-gray-600">{r.setBy ? <>{r.setBy}, {r.setAt.slice(0, 10)}<div>{r.reason}</div>{r.review && <div className={r.overdue ? "text-red-700" : ""}>Review by {r.review}{r.overdue ? " (overdue)" : ""}</div>}</> : "Not changed since it was first entered"}</td>
                  <td className="p-1"><Btn kind="plain" onClick={() => start(r)}>Change</Btn></td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td className="p-2 text-gray-500" colSpan={7}>No production lines yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {open && (
        <div className="mt-3 rounded border border-gray-200 bg-gray-50 p-3" data-testid="planning-eff-form">
          <div className="mb-2 text-sm font-medium">Change planning efficiency for {(rows.find((r) => r.id === open) || { name: "" }).name}</div>
          <div className="grid gap-2 md:grid-cols-3">
            <label className="text-xs text-gray-600">New planning efficiency (%)<input className={inputCls} type="number" value={eff} onChange={(e) => setEff(e.target.value)} aria-label="New planning efficiency" /></label>
            <label className="text-xs text-gray-600 md:col-span-2">Why<input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: new crew, simpler style, six weeks of actuals" aria-label="Reason for the change" /></label>
            <label className="text-xs text-gray-600">Review on<input className={inputCls} type="date" value={review} onChange={(e) => setReview(e.target.value)} aria-label="Review date" /></label>
          </div>
          <div className="mt-2 flex gap-2"><Btn onClick={save}>Save</Btn><Btn kind="plain" onClick={() => setOpen("")}>Cancel</Btn></div>
        </div>
      )}
    </Card>
  );
}
