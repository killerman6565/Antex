import { Link } from "wouter";
import { omApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, useLoad } from "@/components/erp";
import { TrendChart } from "@/components/TrendChart";

// How smoothly work moves between departments: for each handover (fabric received to fabric issued, cut work waiting for a line, shipped to invoiced and so on) the average and the longest wait
// across recent jobs, and the average by week. The times are worked out from the records each department already makes; nobody types them in.
export default function Handovers() {
  const h = useLoad(() => omApi<any>("/handovers"));
  const role = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("role") || "" : "";
  const q = useLoad(() => omApi<any>("/handover-queue" + (role ? "?role=" + role : "")), [role]);
  const d = h.data;
  const weeks = (a: any) => a.weekly.map((w: any) => w.week); const vals = (a: any) => a.weekly.map((w: any) => w.avgDays);
  return (
    <div className="p-4 md:p-6" data-testid="handovers-page">
      <PageHead title="Handover times" sub={d ? "From " + d.from + ", " + d.jobs + " jobs. Days of waiting between one department finishing and the next starting." : ""} />
      <Notice>{h.err}</Notice>
      <h3 className="mb-1 text-sm font-semibold">Waiting now{role ? " for " + role : ""}</h3>
      <p className="mb-2 text-xs text-gray-600">The department before has finished and the next has not started. This is how the next owner is told: it also shows on their Today as "Jobs ready for you".</p>
      <div className="mb-5" data-testid="handover-queue"><Table head={["Job", "Customer", "Waiting for", "Department", "Days waiting"]} empty="Nothing is waiting between departments.">
        {(q.data ? q.data.rows : []).map((x: any, i: number) => <tr key={i} className="border-t border-gray-100" data-testid="queue-row"><td className="p-2"><Link href={"/jobs/" + x.orderId} className="text-primary underline">{x.orderNo}</Link></td><td className="p-2 text-xs">{x.customer}</td><td className="p-2">{x.handover}</td><td className="p-2 text-xs">{x.toDept}</td><td className="p-2 tabular-nums">{x.waitingDays}</td></tr>)}
      </Table></div>
      <h3 className="mb-1 text-sm font-semibold">How long work has waited, from recent jobs</h3>
      {d && <Table head={["Handover", "From", "To", "Jobs", "Average days", "Longest", "Longest job"]} empty="No job has both ends of a handover recorded yet.">
        {d.handovers.map((x: any) => <tr key={x.key} className="border-t border-gray-100" data-testid="handover-row"><td className="p-2 font-medium">{x.name}</td><td className="p-2 text-xs">{x.fromDept}</td><td className="p-2 text-xs">{x.toDept}</td><td className="p-2 tabular-nums">{x.count}</td><td className="p-2 tabular-nums font-semibold">{x.avgDays}</td><td className="p-2 tabular-nums">{x.maxDays}</td><td className="p-2 text-xs">{x.worst ? <Link href={"/jobs/" + x.worst.id} className="text-primary underline">{x.worst.orderNo}</Link> : ""}</td></tr>)}
      </Table>}
      {d && <div className="mt-4 grid gap-3 lg:grid-cols-2">{d.handovers.filter((x: any) => x.weekly.length > 1).slice(0, 4).map((x: any) => <div key={x.key} className="rounded border border-gray-200 bg-white p-2.5"><div className="mb-1 text-xs font-medium text-gray-600">{x.name}, average days by week</div><TrendChart weeks={weeks(x)} values={vals(x)} height={160} label={x.name} kind="line" trim={false} /></div>)}</div>}
    </div>
  );
}
