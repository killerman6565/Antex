import { StartA3 } from "@/components/StartA3";
import { useEffect, useState } from "react";
import { qualityApi, omApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Card, inputCls, useLoad, fmtMoney } from "@/components/erp";

// Quality at a glance for a period: defects by reason (Pareto), DHU by line, reject % by style and customer, and the cost of poor quality.
const iso = (d: Date) => d.toISOString().slice(0, 10);
export default function Insights() {
  const [days, setDays] = useState(30);
  const from = iso(new Date(Date.now() - days * 86400000)), to = iso(new Date(Date.now() + 86400000));
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => { fetch("/api/costing/rate").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) { const x = Number(j.rate); setRate(x > 0 ? x : null); } }).catch(() => setRate(null)); }, []);
  const q = "from=" + from + "&to=" + to;
  const pareto = useLoad(() => qualityApi<any>("/reports/pareto?" + q), [days]);
  const ret = useLoad(() => qualityApi<any>("/reports/returns?" + q), [days]);
  const dhu = useLoad(() => qualityApi<any>("/reports/dhu?" + q), [days]);
  const rr = useLoad(() => qualityApi<any>("/reports/reject-rate?" + q), [days]);
  const copq = useLoad(() => qualityApi<any>("/reports/copq?" + q + (rate ? "&minuteRate=" + rate : "")), [days, rate]);
  const ncs = useLoad(() => omApi<any[]>("/quality/actions").catch(() => []));
  const aql = useLoad(() => qualityApi<any[]>("/aql"));
  const meas = useLoad(() => qualityApi<any>("/measurements"));
  const openNcs = (ncs.data || []).filter((n: any) => n.status !== "closed").length;
  const failedAql = (aql.data || []).filter((a) => a.result === "fail").length;
  const p = pareto.data, d = dhu.data, c = copq.data;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Quality insights" sub="Defects, DHU, reject rates and what poor quality costs.">
        <select aria-label="Period" className={inputCls + " !w-auto"} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90, 365].map((n) => <option key={n} value={n}>Last {n} days</option>)}</select>
      </PageHead>
      <Notice>{pareto.err || dhu.err || rr.err || copq.err}</Notice>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6" data-testid="quality-tiles">
        <Card><div className="text-xs  text-gray-500">DHU</div><div className="text-2xl font-semibold" data-testid="dhu-total">{d && d.dhu !== null ? d.dhu : "n/a"}</div><div className="text-xs text-gray-500">defects per 100 examined</div></Card>
        <Card><div className="text-xs  text-gray-500">Units examined</div><div className="text-2xl font-semibold">{d ? d.units.toLocaleString("en-ZA") : ""}</div></Card>
        <Card><div className="text-xs  text-gray-500">Defects logged</div><div className="text-2xl font-semibold">{p ? p.total : ""}</div></Card>
        <Card><div className="text-xs  text-gray-500">Open non-conformances</div><div className="text-2xl font-semibold">{openNcs}</div></Card>
        <Card><div className="text-xs  text-gray-500">AQL audits failed</div><div className={"text-2xl font-semibold " + (failedAql ? "text-red-700" : "")}>{failedAql}</div></Card>
        <Card><div className="text-xs  text-gray-500">Measurements out</div><div className="text-2xl font-semibold">{meas.data && meas.data.outPct !== null ? meas.data.outPct + "%" : "n/a"}</div></Card>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded border border-gray-200 bg-white p-3" data-testid="pareto">
          <div className="mb-2 text-sm font-semibold">Defects by reason</div>
          {p && p.rows.length === 0 && <div className="text-sm text-gray-500">No defects logged in this period.</div>}
          {p && p.rows.map((r: any) => (<div key={r.reason} className="mb-1.5 flex items-center gap-2 text-xs"><span className="w-48 truncate" title={r.reason}>{r.reason}</span><div className="h-3 flex-1 overflow-hidden rounded bg-gray-100"><div className="h-full bg-primary" style={{ width: (r.qty / p.rows[0].qty) * 100 + "%" }} /></div><span className="w-28 text-right tabular-nums">{r.qty} · {r.pct}% · {r.cumulativePct}%</span><StartA3 title={"Reduce " + r.reason + " defects"} source="pareto" sourceRef={"defect:" + r.reason} current={r.qty + " units, " + r.pct + "% of defects in the last " + days + " days"} /></div>))}
          <div className="mt-1 text-xs text-gray-500">Count, share, running share.</div>
        </div>
        <div>
          <div className="mb-1 text-sm font-semibold">DHU by line</div>
          <Table head={["Line", "Examined", "Defects", "DHU"]} empty="Nothing examined in this period.">
            {(d ? d.byLine : []).map((l: any) => <tr key={l.lineId} className="border-t border-gray-100" data-testid="dhu-line"><td className="p-2">{l.line}</td><td className="p-2 tabular-nums">{l.units}</td><td className="p-2 tabular-nums">{l.defects}</td><td className="p-2 tabular-nums font-semibold">{l.dhu === null ? "n/a" : l.dhu}</td></tr>)}
          </Table>
          <div className="mb-1 mt-3 text-sm font-semibold">Defects by operator</div>
          <Table head={["Operator", "Defects"]} empty="None recorded.">{(d ? d.defectsByOperator : []).map((o: any) => <tr key={o.name} className="border-t border-gray-100"><td className="p-2">{o.name}</td><td className="p-2 tabular-nums">{o.qty}</td></tr>)}</Table>
          <p className="mt-1 text-xs text-gray-500">DHU by examiner is not shown: examiners are recorded but a defect is logged against the operator who sewed it, not the examiner.</p>
        </div>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div><div className="mb-1 text-sm font-semibold">Reject % by style</div><Table head={["Style", "Examined", "Defects", "Rate"]} empty="Nothing examined.">{(rr.data ? rr.data.byStyle : []).slice(0, 10).map((r: any) => <tr key={r.name} className="border-t border-gray-100"><td className="p-2">{r.name}</td><td className="p-2 tabular-nums">{r.units}</td><td className="p-2 tabular-nums">{r.defects}</td><td className="p-2 tabular-nums">{r.ratePct === null ? "n/a" : r.ratePct + "%"}</td></tr>)}</Table></div>
        <div><div className="mb-1 text-sm font-semibold">Reject % by customer</div><Table head={["Customer", "Examined", "Defects", "Rate"]} empty="Nothing examined.">{(rr.data ? rr.data.byCustomer : []).map((r: any) => <tr key={r.name} className="border-t border-gray-100"><td className="p-2">{r.name}</td><td className="p-2 tabular-nums">{r.units}</td><td className="p-2 tabular-nums">{r.defects}</td><td className="p-2 tabular-nums">{r.ratePct === null ? "n/a" : r.ratePct + "%"}</td></tr>)}</Table></div>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div data-testid="returns-by-reason"><div className="mb-1 text-sm font-semibold">Customer returns by reason</div>
          <Table head={["Reason", "Returns", "Units", "Share"]} empty="No customer returns in this period.">{(ret.data ? ret.data.rows : []).map((r: any) => <tr key={r.reason} className="border-t border-gray-100"><td className="p-2">{r.reason}</td><td className="p-2 tabular-nums">{r.returns}</td><td className="p-2 tabular-nums">{r.qty}</td><td className="p-2 tabular-nums">{r.pct}%</td></tr>)}</Table></div>
        <div><div className="mb-1 text-sm font-semibold">Fabric quality by supplier</div><p className="rounded border border-gray-200 bg-white p-3 text-sm text-gray-700">Points per roll, shade and width checks and non-conformances are on one page: <a className="text-primary underline" href="/quality/suppliers">Supplier quality</a>.</p></div>
      </div>
      <div className="mt-4" data-testid="copq">
        <div className="mb-1 text-sm font-semibold">Cost of poor quality{c ? " · " + fmtMoney(c.total) : ""}</div>
        <Table head={["Cause", "Garments", "Minutes", "Value", "Note"]}>
          {(c ? c.lines : []).map((l: any) => <tr key={l.cause} className="border-t border-gray-100"><td className="p-2">{l.cause}</td><td className="p-2 tabular-nums">{l.qty}</td><td className="p-2 tabular-nums">{l.minutes ?? ""}</td><td className="p-2 tabular-nums">{fmtMoney(l.value)}</td><td className="p-2 text-xs text-gray-600">{l.note}</td></tr>)}
        </Table>
        <p className="mt-1 text-xs text-gray-500">Scrapped garments are valued at the job's selling price where it has one; rework at the Costing minute rate{rate ? " (R " + rate.toFixed(2) + ")" : " (none found, so minutes only)"}. {c && c.awaitingDecision ? c.awaitingDecision + " defective garment(s) are still waiting for a repair or scrap decision." : ""}</p>
      </div>
    </div>
  );
}
