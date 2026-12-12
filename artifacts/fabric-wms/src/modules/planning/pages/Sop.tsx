import { useState } from "react";
import { Link } from "wouter";
import { rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Card, Btn, inputCls, fmtMoney, useLoad } from "@/components/erp";

// The monthly sales and operations page: demand (orders plus what customers forecast) against capacity in standard minutes, materials cover, cash tied up in stock, and the decisions taken.
const tone = (p: number | null) => (p === null ? "text-gray-400" : p > 100 ? "bg-red-100 text-red-800" : p > 85 ? "bg-amber-100 text-amber-900" : "bg-green-50 text-green-800");
export default function Sop() {
  const d = useLoad<any>(() => rootApi("/sop/month?months=6"), []); const x = d.data;
  const [t, setT] = useState({ month: "", text: "", owner: "" }); const [err, setErr] = useState("");
  const add = async () => { setErr(""); try { await rootApi("/sop/decisions", send("POST", { ...t, month: t.month || (x ? x.months[0].month : ""), by: "" })); setT({ ...t, text: "" }); d.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6" data-testid="sop-page">
      <PageHead title="Sales and operations" sub="Each month: what we are asked to make (orders and customer forecasts), what we can make, whether the materials are there, how much cash is in stock, and what we decided." />
      <Notice>{d.err || err}</Notice>
      {x && <>
        <div className="overflow-x-auto rounded border border-gray-200 bg-white"><table className="w-full text-sm"><thead className="bg-gray-50 text-left text-xs text-gray-500"><tr><th className="p-2">Month</th><th className="p-2 text-right">Units on order</th><th className="p-2 text-right">Forecast not yet ordered</th><th className="p-2 text-right">Demand (minutes)</th><th className="p-2 text-right">Capacity (minutes)</th><th className="p-2 text-center">Load</th><th className="p-2 text-right">Jobs short of materials</th></tr></thead><tbody>
          {x.months.map((m: any) => <tr key={m.month} className="border-t border-gray-100" data-testid="sop-month"><td className="p-2 font-medium">{m.month}</td><td className="p-2 text-right tabular-nums">{m.orderUnits.toLocaleString("en-ZA")}</td><td className="p-2 text-right tabular-nums">{m.projectionUnits.toLocaleString("en-ZA")}</td><td className="p-2 text-right tabular-nums">{m.demandMinutes.toLocaleString("en-ZA")}</td><td className="p-2 text-right tabular-nums">{m.capacityMinutes ? m.capacityMinutes.toLocaleString("en-ZA") : "not planned that far"}</td><td className={"p-2 text-center font-semibold tabular-nums " + tone(m.loadPct)}>{m.loadPct === null ? "" : m.loadPct + "%"}</td><td className="p-2 text-right tabular-nums">{m.jobsShortOfMaterial}</td></tr>)}
        </tbody></table></div>
        <p className="mt-1 text-xs text-gray-500">Capacity is the shift timetable's minutes x each line's crew x its planning efficiency. Over 100% means more work than the lines can do. Demand uses each style's SMV.</p>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card title="Cash tied up in stock"><div className="text-2xl font-semibold tabular-nums">{fmtMoney(x.cashInStock)}</div><Link href="~/valuation" className="text-xs text-primary underline">Stock valuation</Link></Card>
          <Card title="Decisions">
            <ul className="mb-2 text-sm" data-testid="sop-decisions">{x.months.flatMap((m: any) => m.decisions.map((dd: any) => <li key={dd.id}><b>{m.month}</b>: {dd.text} <span className="text-xs text-gray-500">{dd.owner}</span></li>))}{x.months.every((m: any) => m.decisions.length === 0) && <li className="text-gray-500">None recorded.</li>}</ul>
            <div className="flex flex-wrap gap-2"><select className={inputCls + " !w-32"} value={t.month} onChange={(e) => setT({ ...t, month: e.target.value })} aria-label="Month">{x.months.map((m: any) => <option key={m.month}>{m.month}</option>)}</select><input className={inputCls + " flex-1"} placeholder="What was decided" value={t.text} onChange={(e) => setT({ ...t, text: e.target.value })} aria-label="Decision" /><input className={inputCls + " !w-32"} placeholder="Owner" value={t.owner} onChange={(e) => setT({ ...t, owner: e.target.value })} /><Btn disabled={!t.text} onClick={add} data-testid="sop-add">Record</Btn></div>
          </Card>
        </div>
      </>}
    </div>
  );
}
