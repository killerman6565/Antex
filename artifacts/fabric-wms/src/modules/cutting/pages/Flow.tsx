import { useState } from "react";
import { cuttingApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Card, Table, Badge, inputCls, useLoad } from "@/components/erp";

// How the cutting room is flowing. Nobody is asked to log every step: a cutter starts a job on the tablet, and that start ends the job that was running at the table. From the starts come the
// numbers below. A job that ran well over the expected time is asked about once, either when it was stopped by hand or here by the supervisor.
export default function Flow() {
  const [days, setDays] = useState(14); const d = useLoad<any>(() => cuttingApi("/flow?days=" + days), [days]);
  const [err, setErr] = useState(""); const x = d.data;
  const why = async (id: number, reason: string) => { setErr(""); try { await cuttingApi("/sheets/" + id + "/reason", send("POST", { reason })); d.reload(); } catch (e: any) { setErr(e.message); } };
  const max = x ? Math.max(1, ...x.perDay.map((p: any) => p.started)) : 1;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Cutting flow" sub="Jobs started a day, how long they really took, and what ran long. The end of a job is the start of the next, so nobody has to remember to stop it.">
        <select aria-label="Days" className={inputCls + " !w-auto"} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 14, 30, 60].map((n) => <option key={n} value={n}>Last {n} days</option>)}</select></PageHead>
      <Notice>{err || d.err}</Notice>
      {x && <>
        <div className="mb-4 grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }} data-testid="flow-tiles">
          {[["Jobs started", x.summary.started], ["Running now", x.summary.running], ["Average time", x.summary.avgMinutes === null ? "none yet" : x.summary.avgMinutes + " min"], ["Ended by the next start", x.summary.impliedEnds], ["Ran well over", x.summary.overExpected], ["Over, no reason yet", x.summary.overNoReason]].map(([l, v]) => <div key={String(l)} className={"rounded border bg-white p-3 " + (l === "Over, no reason yet" && Number(v) > 0 ? "border-amber-400 bg-amber-50" : "border-gray-200")}><div className="text-[11px]  text-gray-500">{l}</div><div className="text-2xl font-semibold tabular-nums">{v}</div></div>)}
        </div>
        <Card title="Jobs started each day" className="mb-4"><div className="flex h-32 items-end gap-2" data-testid="flow-days">{x.perDay.length === 0 ? <span className="text-sm text-gray-400">No cutting started in these days.</span> : x.perDay.map((p: any) => <div key={p.day} className="flex flex-1 flex-col items-center justify-end" title={p.day + ": " + p.started + " started" + (p.avgMinutes !== null ? ", about " + p.avgMinutes + " min each" : "")}><div className="text-xs text-gray-600">{p.started}</div><div className="w-full rounded-t bg-[#006600]" style={{ height: Math.max(6, (p.started / max) * 90) + "px" }} /><div className="mt-1 text-[11px] text-gray-500">{p.day.slice(8, 10) + "/" + p.day.slice(5, 7)}</div></div>)}</div></Card>
        <Table head={["Job", "Order", "Style", "Cutter", "Day", "Started", "Ended", "Took", "Expected", "Why it ran long"]} empty="No cutting in these days.">
          {x.jobs.map((j: any) => <tr key={j.id} className="border-t border-gray-100" data-testid="flow-row"><td className="p-2 font-medium">{j.jobNo}</td><td className="p-2">{j.orderNo}</td><td className="p-2 text-xs">{j.style}</td><td className="p-2 text-xs">{j.cutter}</td><td className="p-2 text-xs">{j.day}</td><td className="p-2 text-xs">{j.start}</td>
            <td className="p-2 text-xs">{j.finished ? j.finish : <Badge value="running" />}{j.finishKind === "implied" && <span className="ml-1 text-gray-400" title="Ended by the next job being started">(next start)</span>}</td>
            <td className="p-2 tabular-nums">{j.minutes} min</td><td className="p-2 tabular-nums text-xs">{j.expectedMinutes === null ? "" : j.expectedMinutes + " min"}</td>
            <td className="p-2">{j.over ? (j.overrunReason ? <span className="text-xs">{j.overrunReason}</span> : j.finished ? <select aria-label={"Why " + j.jobNo + " ran long"} className={inputCls + " !w-48"} value="" onChange={(e) => e.target.value && why(j.id, e.target.value)}><option value="">Choose why</option>{x.reasons.map((r: string) => <option key={r}>{r}</option>)}</select> : null) : <span className="text-xs text-gray-300">on time</span>}</td></tr>)}
        </Table>
        <p className="mt-3 text-xs text-gray-500">Expected time is {x.expectedPerUnit} minutes a garment, and a job is only asked about when it runs {x.overrunPct}% over. Both are set in Settings, Business rules, Job flow.</p>
      </>}
    </div>
  );
}
