import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { Link } from "wouter";
import { omApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Card, useLoad, fmtDate } from "@/components/erp";

// Open jobs that are predicted to miss their delivery date (or come within a few days of it), worst first, with why and who should act.
// Under it, how right the predictions have been on jobs already dispatched.
const CAUSE_TEXT: Record<string, string> = { fabric: "Fabric", trims: "Trims", capacity: "Capacity", rate: "Line pace", quality: "Quality", none: "" };
const METHOD_TEXT: Record<string, string> = { smv_rate: "Line pace", plan: "Critical path", delivered: "Dispatched", none: "Not enough data" };

export default function JobsAtRisk() {
  const [margin, setMargin] = useState(3);
  const risk = useLoad(() => omApi<any>("/jobs-at-risk?margin=" + margin), [margin]);
  const acc = useLoad(() => omApi<any>("/predictions/accuracy/summary"));
  const d = risk.data;
  const a = acc.data;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Jobs at risk" sub="When each open job will really be dispatched, worked out from the line's own pace and the materials still to come.">
        <label className="text-sm text-gray-600">Count as at risk within
          <select aria-label="At risk margin" className="ml-1 rounded border border-gray-300 px-1 py-1 text-sm" value={margin} onChange={(e) => setMargin(Number(e.target.value))}>
            {[0, 2, 3, 5, 7, 10].map((n) => <option key={n} value={n}>{n} days</option>)}
          </select>
        </label>
      </PageHead>
      <Notice>{risk.err}</Notice>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="risk-tiles">
            <Card><div className="text-xs  text-gray-500">Late</div><div className="text-2xl font-semibold text-red-700">{d.late}</div></Card>
            <Card><div className="text-xs  text-gray-500">At risk</div><div className="text-2xl font-semibold text-amber-700">{d.atRisk}</div></Card>
            {Object.entries(d.byCause as Record<string, number>).slice(0, 2).map(([k, n]) => (
              <Card key={k}><div className="text-xs  text-gray-500">Late because of {CAUSE_TEXT[k] || k}</div><div className="text-2xl font-semibold">{n}</div></Card>
            ))}
          </div>
          <Table head={["Job", "Customer", "Style", "Delivery", "Predicted", "Days late", "Why", "Who acts", "Basis"]} empty="Nothing is late or close to it.">
            {d.rows.map((r: any) => (
              <tr key={r.orderId} className="border-t border-gray-100" title={r.note}>
                <td className="p-2"><JobLink id={r.orderId} no={r.orderNo} /></td><td className="p-2">{r.customer}</td><td className="p-2">{r.style}</td>
                <td className="p-2 tabular-nums">{fmtDate(r.delivery)}</td><td className="p-2 tabular-nums">{fmtDate(r.predicted)}</td>
                <td className={"p-2 tabular-nums font-semibold " + (r.risk === "late" ? "text-red-700" : "text-amber-700")}>{r.daysLate > 0 ? "+" + r.daysLate : r.daysLate}</td>
                <td className="p-2">{r.causeLabel === "On time" ? "Close to the date" : r.causeLabel}</td><td className="p-2">{r.owner || "Planner"}</td>
                <td className="p-2 text-xs text-gray-600">{METHOD_TEXT[r.method] || r.method}, {r.confidence} confidence</td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-gray-500">Hover a row for the working. Jobs not on a line yet use the critical path's projected dispatch date and show low confidence. <Link href="/production-plan" className="underline">Open the production plan</Link>.</p>
        </>
      )}
      <h2 className="mb-2 mt-6 text-sm font-semibold">How right the predictions have been</h2>
      <Notice>{acc.err}</Notice>
      {a && (
        <Card>
          <div className="text-sm" data-testid="accuracy">
            {a.scoredJobs > 0
              ? <>Scored on {a.scoredJobs} dispatched jobs: on average {a.meanAbsoluteErrorDays} days out, and {a.withinTwoDays}% within two days.</>
              : <span className="text-gray-600">{a.note}</span>}
          </div>
        </Card>
      )}
    </div>
  );
}
