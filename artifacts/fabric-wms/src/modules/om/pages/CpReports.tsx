import { StartA3 } from "@/components/StartA3";
import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { omApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, useLoad, fmtDate } from "@/components/erp";

// Two reports on the critical path: steps that are past their target date by who they belong to, and the reasons given for late steps.
type Count = { name: string; count: number };

function Pareto({ title, rows, total, a3 = false }: { title: string; rows: Count[]; total: number; a3?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="rounded border border-gray-200 bg-white p-3">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      {rows.length === 0 && <div className="text-sm text-gray-500">Nothing recorded.</div>}
      {rows.map((r) => (
        <div key={r.name} className="mb-1.5 flex items-center gap-2 text-xs">
          <span className="w-40 truncate" title={r.name}>{r.name}</span>
          <div className="h-3 flex-1 overflow-hidden rounded bg-gray-100"><div className="h-full bg-primary" style={{ width: (r.count / max) * 100 + "%" }} /></div>
          <span className="w-16 text-right tabular-nums">{r.count} · {total ? Math.round((r.count / total) * 100) : 0}%</span>
          {a3 && r.count >= 2 && <StartA3 title={"Late because: " + r.name} source="late" sourceRef={"late:" + r.name} current={r.count + " steps were late for this reason (" + (total ? Math.round((r.count / total) * 100) : 0) + "% of all late steps)."} />}
        </div>
      ))}
    </div>
  );
}

export default function CpReports() {
  const [tab, setTab] = useState<"overdue" | "late">("overdue");
  const [who, setWho] = useState("");
  const overdue = useLoad(() => omApi<any>("/cp-reports/overdue" + (who ? "?assignee=" + encodeURIComponent(who) : "")), [who]);
  const late = useLoad(() => omApi<any>("/cp-reports/late-reasons"));
  const o = overdue.data;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Critical path reports" sub="Who is behind, and why steps run late." />
      <div className="mb-4 flex gap-1 border-b border-gray-200">
        {([["overdue", "Overdue tasks"], ["late", "Late reasons"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={"-mb-px border-b-2 px-3 py-2 text-sm " + (tab === k ? "border-primary font-semibold text-primary" : "border-transparent text-gray-600")}>{l}</button>
        ))}
      </div>
      {tab === "overdue" && (
        <>
          <Notice>{overdue.err}</Notice>
          {o && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="assignee-chips">
                <button onClick={() => setWho("")} className={"rounded-full border px-3 py-1 text-sm " + (!who ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")}>Everyone ({o.total})</button>
                {(who ? [{ name: who, count: o.rows.length }] : o.assignees).map((g: Count) => (
                  <button key={g.name} onClick={() => setWho(who === g.name ? "" : g.name)} className={"rounded-full border px-3 py-1 text-sm " + (who === g.name ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")}>{g.name} ({g.count})</button>
                ))}
              </div>
              <Table head={["Job", "Customer", "Style", "Step", "Assigned to", "Target", "Projected", "Days overdue", "Delivery"]} empty="Nothing is overdue.">
                {o.rows.slice(0, 200).map((r: any) => (
                  <tr key={r.orderId + r.stepKey} className="border-t border-gray-100">
                    <td className="p-2"><JobLink id={r.orderId} no={r.orderNo} /></td><td className="p-2">{r.client}</td><td className="p-2">{r.style}</td><td className="p-2">{r.stepName}</td>
                    <td className="p-2">{r.assignee}</td><td className="p-2 tabular-nums">{fmtDate(r.targetDate)}</td><td className="p-2 tabular-nums">{fmtDate(r.projectedDate)}</td>
                    <td className="p-2 tabular-nums font-semibold text-red-700">{r.daysOverdue}</td><td className="p-2 tabular-nums">{fmtDate(r.deliveryDate)}</td>
                  </tr>
                ))}
              </Table>
              {o.rows.length > 200 && <p className="mt-1 text-xs text-gray-500">Showing the 200 most overdue of {o.rows.length}.</p>}
            </>
          )}
        </>
      )}
      {tab === "late" && late.data && (
        <>
          <p className="mb-3 text-sm text-gray-600">{late.data.total} steps have a late reason. Each chart adds up to the same total.</p>
          <div className="grid gap-4 lg:grid-cols-2" data-testid="late-charts">
            <Pareto title="By reason" rows={late.data.byReason} total={late.data.total} a3 />
            <Pareto title="By who it belongs to" rows={late.data.byOwner} total={late.data.total} />
            <Pareto title="By step" rows={late.data.byStep} total={late.data.total} />
            <Pareto title="By customer" rows={late.data.byCustomer} total={late.data.total} />
            <Pareto title="By month" rows={late.data.byMonth} total={late.data.total} />
          </div>
        </>
      )}
      <Notice>{late.err}</Notice>
    </div>
  );
}
