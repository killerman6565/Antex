import { useState } from "react";
import { Link } from "wouter";
import { financeApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Card, inputCls, useLoad, fmtMoney } from "@/components/erp";

// After-costing across jobs: what each job was costed at against what it cost, and where the difference came from. A bucket with no actual yet is left out, not counted as a saving.
export default function AfterCost() {
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const d = useLoad(() => financeApi<any>("/aftercost/variance" + (from || to ? "?" + new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) }).toString() : "")), [from, to]);
  const x = d.data;
  const cell = (v: number | null | undefined) => (v === null || v === undefined ? <span className="text-gray-400">no actual</span> : <span className={v < 0 ? "text-red-700" : "text-green-700"}>{fmtMoney(v)}</span>);
  return (
    <div className="p-4 md:p-6">
      <PageHead title="After-costing" sub="Costed less actual, by job and by bucket. Negative is over cost.">
        <label className="text-sm">From <input aria-label="From" type="date" className={inputCls + " !w-40"} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm">To <input aria-label="To" type="date" className={inputCls + " !w-40"} value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </PageHead>
      <Notice>{d.err}</Notice>
      {x && <>
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Card title="Jobs with actuals"><div className="text-2xl font-semibold" data-testid="ac-jobs">{x.jobs.length}</div></Card>
          <Card title="Costed (where there is an actual)"><div className="text-2xl font-semibold tabular-nums">{fmtMoney(x.totals.costed)}</div></Card>
          <Card title="Actual"><div className="text-2xl font-semibold tabular-nums">{fmtMoney(x.totals.actual)}</div></Card>
          <Card title="Variance"><div className={"text-2xl font-semibold tabular-nums " + (x.totals.variance < 0 ? "text-red-700" : "text-green-700")} data-testid="ac-variance">{fmtMoney(x.totals.variance)}</div></Card>
        </div>
        <h2 className="mb-1 text-sm font-semibold">By job</h2>
        <Table head={["Job", "Customer", "Style", "Costed from", "Costed", "Actual", "Variance", "Fabric", "Trims", "CMT", "Other", "Rejects", "Margin"]} empty="No job has any actual cost yet.">
          {x.jobs.map((j: any) => <tr key={j.orderId} className="border-t border-gray-100" data-testid="ac-row"><td className="p-2 font-medium"><Link href={"/aftercost/" + j.orderId} className="text-primary underline">{j.orderNo}</Link></td><td className="p-2">{j.customer}</td><td className="p-2">{j.style}</td><td className="p-2 text-xs">{j.source}{j.complete ? "" : ", part"}</td><td className="p-2 tabular-nums">{fmtMoney(j.costed)}</td><td className="p-2 tabular-nums">{fmtMoney(j.actual)}</td><td className="p-2 tabular-nums">{cell(j.variance)}</td>{["fabric", "trims", "cmt", "other", "rejects"].map((b) => <td key={b} className="p-2 tabular-nums text-xs">{cell(j.buckets[b])}</td>)}<td className="p-2 tabular-nums text-xs">{j.marginPct === null ? "" : j.marginPct + "%"}</td></tr>)}
        </Table>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div><h2 className="mb-1 text-sm font-semibold">By bucket</h2><Table head={["Bucket", "Jobs", "Costed", "Actual", "Variance"]} empty="Nothing yet.">{x.byBucket.map((b: any) => <tr key={b.bucket} className="border-t border-gray-100" data-testid="ac-bucket"><td className="p-2">{b.label}</td><td className="p-2">{b.jobs}</td><td className="p-2 tabular-nums">{fmtMoney(b.costed)}</td><td className="p-2 tabular-nums">{fmtMoney(b.actual)}</td><td className="p-2 tabular-nums">{cell(b.variance)}</td></tr>)}</Table></div>
          <div><h2 className="mb-1 text-sm font-semibold">By cause</h2><Table head={["Cause", "Jobs", "Variance"]} empty="Nothing yet.">{x.byCause.map((c: any, i: number) => <tr key={i} className="border-t border-gray-100" data-testid="ac-cause"><td className="p-2">{c.cause}</td><td className="p-2">{c.jobs}</td><td className="p-2 tabular-nums">{cell(c.amount)}</td></tr>)}</Table></div>
        </div>
      </>}
    </div>
  );
}
