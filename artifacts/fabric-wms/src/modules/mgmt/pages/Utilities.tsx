import { useState } from "react";
import { Link } from "wouter";
import { PageHead, Table, Notice, Card, useLoad, fmtMoney } from "@/components/erp";
import { rootApi } from "@/lib/erpApi";

const n0 = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("en-ZA", { maximumFractionDigits: 0 }));
const mon = (m: string) => new Date(m + "-15T00:00:00Z").toLocaleDateString("en-ZA", { month: "short", year: "2-digit", timeZone: "UTC" });
// Usage and cost by month against the same month last year, per unit made, by area, and a simple carbon figure from the utilities only.
export default function Utilities() {
  const d = useLoad<any>(() => rootApi("/utilities/summary?months=13"), []); const w = useLoad<any>(() => rootApi("/utilities/waste?months=12"), []);
  const [u, setU] = useState("electricity"); const x = d.data;
  const util = x && x.utilities.includes(u) ? u : x ? x.utilities[0] : u;
  const rows = x ? x.months.map((m: any) => ({ ...m, c: m.byUtility.find((b: any) => b.utility === util) })).filter((m: any) => m.c && (m.c.usage > 0 || m.c.cost > 0)) : [];
  const max = Math.max(1, ...rows.map((r: any) => r.c.usage));
  return (
    <div className="p-4 md:p-6" data-testid="utilities-page">
      <PageHead title="Utilities, waste and carbon" sub="Power, water and fuel by month, what each unit made costs, and a simple carbon figure from the utilities only.">
        <Link href="/utilities/capture" className="text-sm text-primary underline" data-testid="util-capture-link">Enter readings and waste</Link>
      </PageHead>
      <Notice>{d.err}</Notice>
      {x && x.factorsNote && <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm" role="note" data-testid="factors-warning">{x.factorsNote} <Link href="/utilities/capture" className="underline">Check the factors</Link></div>}
      {x && x.utilities.length === 0 && <Card><p className="text-sm">No meters yet. <Link href="/utilities/capture" className="text-primary underline">Add a meter</Link> and the first reading.</p></Card>}
      {x && x.utilities.length > 0 && <>
        <div className="mb-3 flex flex-wrap gap-2">{x.utilities.map((k: string) => <button key={k} onClick={() => setU(k)} className={"min-h-[40px] rounded-full border px-4 text-sm " + (util === k ? "border-primary bg-primary text-primary-foreground" : "border-gray-300 bg-white")} data-testid={"util-tab-" + k}>{k[0].toUpperCase() + k.slice(1)}</button>)}</div>
        <Card title={util[0].toUpperCase() + util.slice(1) + " by month"} className="mb-4">
          <div className="space-y-1" data-testid="util-bars">{rows.map((r: any) => <div key={r.month} className="flex items-center gap-2 text-xs"><span className="w-14 text-gray-600">{mon(r.month)}</span><span className="h-4 rounded bg-primary" style={{ width: Math.max(1, (r.c.usage / max) * 60) + "%" }} /><span className="tabular-nums">{n0(r.c.usage)} {r.c.unit}</span></div>)}</div>
        </Card>
        <Table head={["Month", "Usage", "Same month last year", "Change", "Cost", "Carbon (kg)", "Units made", "Cost per unit", "Outage days"]}>
          {[...rows].reverse().map((r: any) => <tr key={r.month} className="border-t border-gray-100" data-testid="util-row"><td className="p-2">{mon(r.month)}</td><td className="p-2">{n0(r.c.usage)} {r.c.unit}</td><td className="p-2">{r.c.lastYearUsage === null ? "" : n0(r.c.lastYearUsage)}</td><td className={"p-2 " + (r.c.changePct > 5 ? "text-red-700" : r.c.changePct < -5 ? "text-green-700" : "")}>{r.c.changePct === null ? "" : (r.c.changePct > 0 ? "+" : "") + r.c.changePct + "%"}</td><td className="p-2">{fmtMoney(r.c.cost)}</td><td className="p-2">{n0(r.c.carbonKg)}</td><td className="p-2">{r.units ? n0(r.units) : ""}</td><td className="p-2">{r.costPerUnit === null ? "" : fmtMoney(r.costPerUnit)}</td><td className="p-2">{r.outageDays || ""}</td></tr>)}
        </Table>
        <p className="mt-2 text-xs text-gray-600" data-testid="carbon-label">{x.carbonLabel}</p>
        {x.byArea.some((a: any) => a.utility === util) && <Card title={"By area, " + mon(x.latest)} className="mt-4"><Table head={["Area", "Usage", "Share"]}>{x.byArea.filter((a: any) => a.utility === util).map((a: any) => <tr key={a.area} className="border-t border-gray-100"><td className="p-2">{a.area}</td><td className="p-2">{n0(a.usage)} {a.unit}</td><td className="p-2">{a.sharePct === null ? "" : a.sharePct + "%"}</td></tr>)}</Table></Card>}
      </>}
      {w.data && w.data.streams.length > 0 && <Card title="Waste, last 12 months" className="mt-4" >
        <p className="mb-2 text-sm">{n0(w.data.totalKg)} kg in total, {w.data.divertedPct}% sold or recycled instead of dumped. Net {fmtMoney(w.data.netRand)}.</p>
        <Table head={["Stream", "Weight (kg)", "Sold", "Recycled", "Dumped", "Money in or out"]}>{w.data.streams.map((s: any) => <tr key={s.stream} className="border-t border-gray-100" data-testid="waste-stream"><td className="p-2">{s.stream}</td><td className="p-2">{n0(s.kg)}</td><td className="p-2">{n0(s.sold)}</td><td className="p-2">{n0(s.recycled)}</td><td className="p-2">{n0(s.dumped)}</td><td className="p-2">{fmtMoney(s.amount)}</td></tr>)}</Table></Card>}
    </div>
  );
}
