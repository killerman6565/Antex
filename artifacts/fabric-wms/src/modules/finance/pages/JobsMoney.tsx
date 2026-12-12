import { useState } from "react";
import { rootApi } from "@/lib/erpApi";
import { JobLink } from "@/components/JobLink";
import { PageHead, Notice, Table, Badge, inputCls, useLoad, fmtMoney } from "@/components/erp";
import { MinuteRateChip } from "@/components/MinuteRateChip";

// The money thread of every job in one list, for the people who chase it: what was quoted, what is invoiced, paid and owed, and whether the job earns more per standard minute than a minute costs.
// It is the same card that sits on every job; this is the list view of it, filtered and sorted. There is no second record.
const STAGE: Record<string, string> = { quoted: "Quoted", ordered: "Ordered", shipped: "Shipped", invoiced: "Invoiced", paid: "Paid" };
export default function JobsMoney() {
  const d = useLoad<any[]>(() => rootApi("/finance/job-money-list"), []); const [q, setQ] = useState(""); const [f, setF] = useState("all"); const [sort, setSort] = useState("owed");
  let rows = (d.data || []).filter((r) => (!q || (r.orderNo + " " + r.customer).toLowerCase().includes(q.toLowerCase())) && (f === "all" || (f === "owed" && r.outstanding > 0) || (f === "uninvoiced" && r.stage === "shipped") || (f === "below" && r.marginPerMinute !== null && r.marginPerMinute < 0) || (f === "penalties" && r.penalties > 0)));
  rows = [...rows].sort((a, b) => (sort === "owed" ? b.outstanding - a.outstanding : sort === "margin" ? (a.marginPerMinute ?? 1e9) - (b.marginPerMinute ?? 1e9) : sort === "value" ? b.quotedValue - a.quotedValue : String(a.orderNo).localeCompare(String(b.orderNo))));
  const tot = rows.reduce((a, r) => ({ owed: a.owed + r.outstanding, quoted: a.quoted + r.quotedValue, invoiced: a.invoiced + r.invoiced - r.credited }), { owed: 0, quoted: 0, invoiced: 0 });
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Jobs and money" sub="Every job with what it was quoted at, what is invoiced, paid and owed, and what it earns a standard minute against what a minute costs."><MinuteRateChip /></PageHead>
      <Notice>{d.err}</Notice>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input aria-label="Search jobs" className={inputCls + " !w-60"} placeholder="Order number or customer" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Show" className={inputCls + " !w-auto"} value={f} onChange={(e) => setF(e.target.value)}><option value="all">All jobs</option><option value="owed">Money still owed</option><option value="uninvoiced">Shipped, not invoiced</option><option value="below">Below the cost of a minute</option><option value="penalties">With penalties</option></select>
        <select aria-label="Sort by" className={inputCls + " !w-auto"} value={sort} onChange={(e) => setSort(e.target.value)}><option value="owed">Most owed first</option><option value="margin">Worst per minute first</option><option value="value">Biggest first</option><option value="no">Order number</option></select>
        <span className="text-sm text-gray-600" data-testid="jm-totals">{rows.length} jobs, quoted {fmtMoney(tot.quoted)}, invoiced {fmtMoney(tot.invoiced)}, owed <b>{fmtMoney(tot.owed)}</b></span>
      </div>
      <Table head={["Job", "Customer", "Stage", "Quoted", "Invoiced", "Paid", "Owed", "Earns a minute", "Cost of a minute", "Penalties"]} empty="No jobs match.">
        {rows.map((r) => <tr key={r.orderId} className="border-t border-gray-100" data-testid="jm-row"><td className="p-2 font-medium"><JobLink id={r.orderId} no={r.orderNo} /></td><td className="p-2 text-xs">{r.customer}</td><td className="p-2"><Badge value={STAGE[r.stage] || r.stage} /></td>
          <td className="p-2 tabular-nums">{r.quotedValue ? fmtMoney(r.quotedValue) : ""}</td><td className="p-2 tabular-nums">{fmtMoney(r.invoiced - r.credited)}</td><td className="p-2 tabular-nums">{fmtMoney(r.paid)}</td><td className={"p-2 tabular-nums " + (r.outstanding > 0 ? "font-medium text-amber-700" : "")}>{fmtMoney(r.outstanding)}</td>
          <td className={"p-2 tabular-nums " + (r.marginPerMinute !== null && r.marginPerMinute < 0 ? "font-medium text-red-700" : "")}>{r.valueAddedPerMinute === null ? "" : "R " + r.valueAddedPerMinute.toFixed(2)}</td><td className="p-2 tabular-nums text-xs text-gray-500">R {r.factoryRate.toFixed(2)}</td><td className="p-2 tabular-nums">{r.penalties ? fmtMoney(r.penalties) : ""}</td></tr>)}
      </Table>
    </div>
  );
}
