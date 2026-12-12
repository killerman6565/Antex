import { api } from "../lib/api";
import { PageHead, Notice, useLoad } from "@/components/erp";
import { JobLink } from "@/components/JobLink";
import { Check, X } from "lucide-react";

// Is the line ready for tomorrow's style change? Machines, people, materials, approvals and standards, with a light for each line. Red means something that stops the line from starting.
type Chg = { lineId: string; lineName: string; orderId: string; orderNo: string; style: string; startDay: string; light: string; checks: { key: string; ok: boolean; level: string; text: string }[] };
const LIGHT: Record<string, string> = { green: "bg-green-500", amber: "bg-amber-400", red: "bg-red-600" };
export default function Changeover() {
  const d = useLoad<{ today: string; horizon: string; changes: Chg[] }>(() => api("/flow/changeover?days=3"), []);
  return (
    <div className="p-4 md:p-6" data-testid="changeover-page">
      <PageHead title="Changeover readiness" sub="Lines that change to a different style in the next three working days, and whether each is ready. A red light raises a call for the planner the day before." />
      <Notice>{d.err}</Notice>
      <div className="space-y-3">
        {(d.data ? d.data.changes : []).map((c) => (
          <div key={c.lineId + c.startDay} className="rounded border border-gray-200 bg-white p-3" data-testid="changeover-line">
            <div className="mb-2 flex items-center gap-3"><span className={"inline-block h-5 w-5 rounded-full " + LIGHT[c.light]} aria-label={c.light} data-testid={"light-" + c.light} /><div className="font-semibold">{c.lineName}</div><div className="text-sm text-gray-600">changes to <JobLink id={c.orderId} no={c.orderNo} /> {c.style ? "(" + c.style + ")" : ""} on {c.startDay}</div></div>
            <ul className="space-y-0.5 text-sm">{c.checks.map((k) => <li key={k.key} className={k.ok ? "text-gray-600" : k.level === "red" ? "font-medium text-red-700" : "text-amber-800"}>{k.ok ? <Check className="inline h-4 w-4 align-[-3px]" strokeWidth={1.75} aria-hidden /> : k.level === "red" ? <X className="inline h-4 w-4 align-[-3px]" strokeWidth={1.75} aria-hidden /> : "!"} {k.text}</li>)}</ul>
          </div>
        ))}
        {d.data && d.data.changes.length === 0 && <div className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-500">No line changes style before {d.data.horizon}.</div>}
      </div>
    </div>
  );
}
