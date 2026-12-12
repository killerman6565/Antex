import { useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { PageHead, Notice, Table, Btn, inputCls, useLoad } from "@/components/erp";
import { omApi } from "@/lib/erpApi";

// Where the work is: units in each stage for every line and job, the days of cut work waiting in front of each line, and the minimum and maximum that raise a call to cutting.
type L = { lineId: string; name: string; waiting: number; online: number; sewn: number; examined: number; packed: number; lost: number; dailyUnits: number; daysWaiting: number | null; min: number; max: number; limitsSet: boolean; signal: string };
const SIG: Record<string, { word: string; cls: string }> = { low: { word: "Short of cut work", cls: "bg-red-100 text-red-800" }, high: { word: "Too much waiting: stop feeding", cls: "bg-amber-100 text-amber-900" }, ok: { word: "In range", cls: "bg-green-50 text-green-800" } };
export default function Flow() {
  const d = useLoad<{ lines: L[]; jobs: any[]; signals: { low: string[]; high: string[] } }>(() => api("/flow"), []);
  const ho = useLoad<any>(() => omApi("/handovers"), []);
  const [edit, setEdit] = useState<Record<string, { min: string; max: string }>>({}); const [err, setErr] = useState("");
  const save = async (l: L) => { setErr(""); const e = edit[l.lineId]; try { await api("/flow/limits/" + l.lineId, { method: "PUT", body: JSON.stringify({ min: Number(e.min), max: Number(e.max) }) }); setEdit((p) => { const n = { ...p }; delete n[l.lineId]; return n; }); d.reload(); } catch (x: any) { setErr(x.message); } };
  const lines = d.data ? d.data.lines : [];
  return (
    <div className="p-4 md:p-6" data-testid="flow-page">
      <PageHead title="Work in progress" sub="Units in each stage, from the bundle scans. A line below its minimum of cut work calls cutting; above its maximum, cutting stops feeding it." />
      <Notice>{d.err || err}</Notice>
      <div className="overflow-x-auto rounded border border-gray-200 bg-white"><table className="w-full text-sm"><thead className="bg-gray-50 text-left text-xs  text-gray-500"><tr><th className="p-2">Line</th><th className="p-2">Waiting for the line</th><th className="p-2">On the line</th><th className="p-2">Sewn, not examined</th><th className="p-2">Examined</th><th className="p-2">Packed</th><th className="p-2">Days of work waiting</th><th className="p-2">Minimum / maximum</th><th className="p-2">Signal</th></tr></thead><tbody>
        {lines.map((l) => { const e = edit[l.lineId]; return (
          <tr key={l.lineId} className="border-t border-gray-100" data-testid="flow-line"><td className="p-2 font-medium">{l.name}{l.lost > 0 && <div className="text-xs text-red-700">{l.lost} units lost</div>}</td><td className="p-2 tabular-nums">{l.waiting}</td><td className="p-2 tabular-nums">{l.online}</td><td className="p-2 tabular-nums">{l.sewn}</td><td className="p-2 tabular-nums">{l.examined}</td><td className="p-2 tabular-nums">{l.packed}</td><td className="p-2 tabular-nums">{l.daysWaiting === null ? "" : l.daysWaiting}</td>
            <td className="p-2 whitespace-nowrap"><input className={inputCls + " !w-16 inline-block"} type="number" value={e ? e.min : l.min} onChange={(x) => setEdit((p) => ({ ...p, [l.lineId]: { min: x.target.value, max: e ? e.max : String(l.max) } }))} aria-label={"Minimum " + l.name} /> / <input className={inputCls + " !w-16 inline-block"} type="number" value={e ? e.max : l.max} onChange={(x) => setEdit((p) => ({ ...p, [l.lineId]: { min: e ? e.min : String(l.min), max: x.target.value } }))} aria-label={"Maximum " + l.name} />{e && <Btn className="ml-1" onClick={() => save(l)}>Save</Btn>}{!l.limitsSet && !e && <div className="text-[11px] text-gray-500">From the pace: 1 and 3 days</div>}</td>
            <td className="p-2"><span className={"rounded px-2 py-0.5 text-xs " + SIG[l.signal].cls}>{SIG[l.signal].word}</span></td></tr>); })}
        {lines.length === 0 && <tr><td className="p-3 text-gray-500" colSpan={9}>No lines yet.</td></tr>}
      </tbody></table></div>
      <h3 className="mb-1 mt-5 text-sm font-semibold">By job</h3>
      <Table head={["Job", "Waiting", "On the line", "Sewn, not examined", "Examined", "Packed"]} empty="No bundles on open jobs.">
        {(d.data ? d.data.jobs : []).map((j: any) => <tr key={j.orderNo} className="border-t border-gray-100"><td className="p-2">{j.orderNo}</td><td className="p-2 tabular-nums">{j.waiting}</td><td className="p-2 tabular-nums">{j.online}</td><td className="p-2 tabular-nums">{j.sewn}</td><td className="p-2 tabular-nums">{j.examined}</td><td className="p-2 tabular-nums">{j.packed}</td></tr>)}
      </Table>
      <h3 className="mb-1 mt-5 text-sm font-semibold">How long work takes between departments (average days)</h3>
      <div className="flex flex-wrap items-stretch gap-2" data-testid="lead-map">
        {(ho.data ? ho.data.handovers : []).map((h: any, i: number) => <div key={h.key} className="flex items-center gap-2"><div className="rounded border border-gray-200 bg-white p-2 text-sm"><div className="text-xs text-gray-500">{h.name}</div><div className="text-xl font-semibold tabular-nums">{h.avgDays} days</div><div className="text-[11px] text-gray-500">longest {h.maxDays}</div></div>{i < ho.data.handovers.length - 1 && <span className="text-gray-400">→</span>}</div>)}
        {ho.data && ho.data.handovers.length === 0 && <div className="text-sm text-gray-500">No handover has both ends recorded yet.</div>}
      </div>
      <p className="mt-2 text-xs text-gray-500">The full list with the longest jobs is in <Link href="~/om/handovers" className="underline">Order Management, Handover times</Link>.</p>
    </div>
  );
}
