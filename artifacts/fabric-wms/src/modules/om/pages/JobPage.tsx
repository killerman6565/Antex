import { RaiseCall } from "@/components/RaiseCall";
import { PortalPublish } from "@/components/PortalPublish";
import { Link } from "wouter";
import { omApi } from "@/lib/erpApi";
import { PageHead, Card, Badge, useLoad, fmtDate } from "@/components/erp";
import { JobSummaryCard, useJobSummary } from "@/components/JobSummaryCard";
import { JobProgress } from "@/components/JobProgress";

// One job, everything about it: how far it has got (the bar), the critical path with who is holding it, and every document from every department that belongs to it.
// This is the page every order number in the system links to.
type Step = { name: string; target: string; projected: string; actual: string | null; owner: string; daysOverdue: number };
type Group = { kind: string; label: string; items: { id: string; no: string; status: string; href: string }[] };

export default function JobPage({ id }: { id: string }) {
  const { data: job, err } = useJobSummary(id);
  const steps = useLoad(() => omApi<{ steps: Step[] }>("/job-steps/" + id), [id]);
  const tl = useLoad(() => omApi<{ events: { key: string; name: string; dept: string; at: string | null; by: string }[]; handovers: { name: string; days: number | null; fromDept: string; toDept: string }[] }>("/jobs/" + id + "/timeline"), [id]);
  const thread = useLoad(() => omApi<{ groups: Group[]; recuts: { count: number; cost: number }; aftercost: string }>("/jobs/" + id + "/thread"), [id]);
  if (err) return <div className="p-6 text-sm text-red-700">{err}</div>;
  if (!job) return <div className="p-6 text-sm text-gray-500">Loading the job...</div>;
  const st = steps.data ? steps.data.steps : [];
  return (
    <div className="p-4 md:p-6" data-testid="job-page">
      <PageHead title={job.orderNo + " · " + job.customer.name} sub={job.style.styleNo + (job.style.name && job.style.name !== job.style.styleNo ? " " + job.style.name : "") + (job.customerPo ? " · PO " + job.customerPo : "")}>
        <Badge value={job.status || job.jobStatus} />
        <Link href={"/critical-path?order=" + id} className="text-sm text-primary underline">On the critical path board</Link>
        <Link href="/orders" className="text-sm text-primary underline">All jobs</Link>
      </PageHead>
      <PortalPublish orderId={job.id} />
      <div className="mb-3" data-testid="job-call"><RaiseCall orderId={job.id} link={"/om/jobs/" + job.id} types={["short_trims", "materials_late", "approval_waiting", "quality_hold"]} /></div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="How it is progressing" className="lg:col-span-2"><JobProgress job={job} /></Card>
        <Card title="The job"><JobSummaryCard orderId={id} compact /></Card>
      </div>
      <Card title={"Critical path (" + st.filter((s) => s.actual).length + " of " + st.length + " steps done)"} className="mt-4">
        <div className="overflow-x-auto"><table className="w-full text-sm" data-testid="job-steps"><thead><tr className="text-left text-xs text-gray-500"><th className="p-1.5">Step</th><th className="p-1.5">Owner</th><th className="p-1.5">Target</th><th className="p-1.5">Expected</th><th className="p-1.5">Done</th></tr></thead>
          <tbody>{st.map((s, i) => (
            <tr key={i} className="border-t border-gray-100"><td className="p-1.5">{s.name}</td><td className="p-1.5 text-xs text-gray-600">{s.owner}</td><td className="p-1.5 text-xs">{fmtDate(s.target)}</td><td className="p-1.5 text-xs">{s.actual ? "" : fmtDate(s.projected)}</td>
              <td className={"p-1.5 text-xs " + (s.actual ? "text-green-700" : s.daysOverdue > 0 ? "font-semibold text-red-700" : "text-gray-400")}>{s.actual ? fmtDate(s.actual) : s.daysOverdue > 0 ? s.daysOverdue + " day(s) overdue" : "to do"}</td></tr>))}
            {!st.length && <tr><td colSpan={5} className="p-2 text-gray-500">{steps.err || "This job has no critical path steps (it needs a delivery date)."}</td></tr>}</tbody></table></div>
      </Card>
      <Card title="The thread: who did their part, and when" className="mt-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <ol className="space-y-1" data-testid="job-timeline">{(tl.data ? tl.data.events : []).map((e) => (
            <li key={e.key} className="flex items-baseline gap-2 text-sm" data-testid={"event-" + e.key}><span className={"inline-block h-2.5 w-2.5 shrink-0 rounded-full " + (e.at ? "bg-green-600" : "bg-gray-300")} />
              <span className={e.at ? "" : "text-gray-400"}>{e.name}</span><span className="text-xs text-gray-500">{e.dept}</span><span className="ml-auto whitespace-nowrap text-xs tabular-nums text-gray-600">{e.at ? new Date(e.at).toLocaleString("en-ZA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + (e.by ? " " + e.by : "") : "not yet"}</span></li>))}</ol>
          <div><div className="mb-1 text-xs font-semibold text-gray-500">Waiting between departments</div>
            <ul className="space-y-1" data-testid="job-handovers">{(tl.data ? tl.data.handovers : []).filter((h) => h.days !== null).map((h, i) => <li key={i} className="flex justify-between gap-3 text-sm"><span>{h.name}<span className="ml-1 text-xs text-gray-500">{h.fromDept} to {h.toDept}</span></span><span className="font-semibold tabular-nums">{h.days} days</span></li>)}
              {tl.data && tl.data.handovers.every((h) => h.days === null) && <li className="text-sm text-gray-400">No handover has both ends recorded yet.</li>}</ul>
            <div className="mt-2 text-xs text-gray-500">These steps are measured, not deadlines: a job is never late because of one of them. The critical path above has the dated steps.</div></div>
        </div>
      </Card>
      <Card title="Everything that belongs to this job" className="mt-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="job-thread">
          {(thread.data ? thread.data.groups : []).map((g) => (
            <div key={g.kind} className="rounded border border-gray-200 p-2" data-testid={"thread-" + g.kind}>
              <div className="mb-1 text-xs font-semibold text-gray-500">{g.label}</div>
              <div className="flex flex-wrap gap-1.5">{g.items.map((it) => <Link key={g.kind + it.id} href={"~" + it.href} className="rounded border border-gray-200 px-2 py-0.5 text-sm text-primary hover:bg-gray-50">{it.no}{it.status ? <span className="ml-1 text-xs text-gray-500">{it.status}</span> : null}</Link>)}</div>
            </div>
          ))}
          {thread.data && thread.data.groups.length === 0 && <div className="text-sm text-gray-500">Nothing else has been made for this job yet.</div>}
        </div>
        {thread.data && <div className="mt-3 flex flex-wrap gap-4 text-sm"><Link href={"~" + thread.data.aftercost} className="text-primary underline">After-costing for this job</Link>{thread.data.recuts.count > 0 && <span className="text-gray-600">{thread.data.recuts.count} recut(s) costing R {Math.round(thread.data.recuts.cost).toLocaleString("en-ZA")}</span>}</div>}
        {thread.err && <div className="text-sm text-red-700">{thread.err}</div>}
      </Card>
    </div>
  );
}
