import { useState } from "react";
import { PageHead, Table, Notice, inputCls, useLoad } from "@/components/erp";
import { rootApi } from "@/lib/erpApi";

type Row = { type: string; label: string; forRoleLabel: string; calls: number; closed: number; ackAvg: number | null; ackMedian: number | null; resolveAvg: number | null; resolveMedian: number | null; ackLimit: number; resolveLimit: number };
type Dept = { role: string; label: string; calls: number; closed: number; ackAvg: number | null; resolveAvg: number | null };
const m = (v: number | null) => (v === null ? "" : v < 60 ? v + " min" : Math.round((v / 60) * 10) / 10 + " h");
export default function Report() {
  const [days, setDays] = useState(30);
  const d = useLoad<{ byType: Row[]; byDepartment: Dept[] }>(() => rootApi("/calls/report?days=" + days), [days]);
  return (
    <div className="p-4 md:p-6" data-testid="calls-report">
      <PageHead title="Response times" sub="How long departments take to answer and to fix what other departments raise. Nobody fills in a form: the times come from the calls."><select className={inputCls + " !w-36"} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period"><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></PageHead>
      <Notice>{d.err}</Notice>
      <h3 className="mb-1 mt-2 text-sm font-semibold">By department</h3>
      <Table head={["Department", "Calls", "Closed", "Average time to answer", "Average time to fix"]}>
        {(d.data ? d.data.byDepartment : []).map((x) => <tr key={x.role} className="border-t border-gray-100" data-testid="dept-row"><td className="p-2 font-medium">{x.label}</td><td className="p-2 tabular-nums">{x.calls}</td><td className="p-2 tabular-nums">{x.closed}</td><td className="p-2">{m(x.ackAvg)}</td><td className="p-2">{m(x.resolveAvg)}</td></tr>)}
      </Table>
      <h3 className="mb-1 mt-5 text-sm font-semibold">By type of call</h3>
      <Table head={["Call", "For", "Calls", "Closed", "Answer: typical (limit)", "Fix: typical (limit)"]}>
        {(d.data ? d.data.byType : []).map((x) => <tr key={x.type + x.forRoleLabel} className="border-t border-gray-100"><td className="p-2">{x.label}</td><td className="p-2 text-xs">{x.forRoleLabel}</td><td className="p-2 tabular-nums">{x.calls}</td><td className="p-2 tabular-nums">{x.closed}</td><td className={"p-2 " + (x.ackMedian !== null && x.ackMedian > x.ackLimit ? "text-red-700" : "")}>{m(x.ackMedian)} ({m(x.ackLimit)})</td><td className={"p-2 " + (x.resolveMedian !== null && x.resolveMedian > x.resolveLimit ? "text-red-700" : "")}>{m(x.resolveMedian)} ({m(x.resolveLimit)})</td></tr>)}
      </Table>
    </div>
  );
}
