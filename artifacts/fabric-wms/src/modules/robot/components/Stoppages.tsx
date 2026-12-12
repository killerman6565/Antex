import { visibleInterval } from "@/lib/visibleInterval";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";

// Stoppages captured at the line: tap a reason to start the clock, tap Stop when work resumes. The minutes go into the day's lost time, so End of
// shift arrives filled in. A stoppage forgotten afterwards can be typed in (the paper path): reason, minutes, operators affected.
export type Stoppage = { id: number; day: string; lineId: string; reason: string; startedAt: string; endedAt: string | null; minutes: number; operators: number; open: boolean; note: string };

const mmss = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60000)); return m + " min"; };

export default function Stoppages({ lineId, date, reasons, onChange }: { lineId: string; date: string; reasons: string[]; onChange?: () => void }) {
  const [rows, setRows] = useState<Stoppage[]>([]);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(Date.now());
  const [manual, setManual] = useState(false);
  const [mReason, setMReason] = useState("");
  const [mMinutes, setMMinutes] = useState("");
  const [mOps, setMOps] = useState("");
  const live = date === new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);

  const load = () => api<{ rows: Stoppage[] }>("/downtime?date=" + date + "&lineId=" + encodeURIComponent(lineId)).then((r) => setRows(r.rows)).catch((e) => setErr(e.message));
  useEffect(() => { load(); const t = visibleInterval(load, 20000); return () => window.clearInterval(t); }, [lineId, date]);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 15000); return () => window.clearInterval(t); }, []);

  const run = async (fn: () => Promise<unknown>) => { setErr(""); try { await fn(); await load(); onChange && onChange(); } catch (e: any) { setErr(e.message); } };
  const open = rows.filter((x) => x.open);
  const closed = rows.filter((x) => !x.open && x.day === date);
  const total = closed.reduce((a, x) => a + x.minutes, 0);

  return (
    <div className="mb-3 rounded border border-gray-200 bg-gray-50 p-2" data-testid={"stoppages-" + lineId}>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-semibold  text-gray-500">Stoppages</span>
        <Link href={"~/maintenance/breakdowns?report=1&line=" + encodeURIComponent(lineId)} className="rounded border border-amber-400 bg-amber-50 px-2 py-0.5 font-medium text-amber-900" data-testid={"report-breakdown-" + lineId}>Machine broke down</Link>
        <span className="text-gray-500">{closed.length ? closed.length + " today, " + total + " min" : "none today"}</span>
      </div>
      {err && <div className="mb-1 text-xs text-red-700">{err}</div>}
      {open.map((x) => (
        <div key={x.id} className="mb-1 flex items-center justify-between rounded border border-amber-300 bg-amber-50 px-2 py-1.5 text-sm">
          <span><b>{x.reason}</b> running for {mmss(now - new Date(x.startedAt).getTime())} <span className="text-xs text-gray-600">({x.operators} operators)</span></span>
          <button className="rounded bg-primary px-3 py-1 text-sm font-medium text-primary-foreground" onClick={() => run(() => api("/downtime/" + x.id + "/stop", { method: "POST" }))}>Stop</button>
        </div>
      ))}
      {live && (
        <div className="flex flex-wrap gap-1.5">
          {reasons.filter((r) => !open.some((x) => x.reason === r)).slice(0, 8).map((r) => (
            <button key={r} className="rounded border border-gray-300 bg-white px-2.5 py-1.5 text-xs hover:bg-gray-100 active:bg-gray-200" onClick={() => run(() => api("/downtime/start", { method: "POST", body: JSON.stringify({ lineId, reason: r, date }) }))}>
              Start: {r}
            </button>
          ))}
        </div>
      )}
      {closed.length > 0 && (
        <ul className="mt-1 text-xs text-gray-700">
          {closed.map((x) => (
            <li key={x.id} className="flex items-center justify-between border-t border-gray-100 py-0.5">
              <span>{x.reason}: {x.minutes} min x {x.operators} operators</span>
              <button className="text-gray-400 hover:text-red-700" aria-label="Remove this stoppage" onClick={() => { if (window.confirm("Remove this stoppage?")) run(() => api("/downtime/" + x.id, { method: "DELETE" })); }}>remove</button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-1">
        <button className="text-xs text-gray-500 underline" onClick={() => setManual(!manual)}>{manual ? "Close" : "Add one that was not timed"}</button>
        {manual && (
          <div className="mt-1 flex flex-wrap items-end gap-1.5 text-xs">
            <select className="h-8 rounded border border-gray-300 px-1" value={mReason} onChange={(e) => setMReason(e.target.value)} aria-label="Reason"><option value="">Reason</option>{reasons.map((r) => <option key={r}>{r}</option>)}</select>
            <input className="h-8 w-20 rounded border border-gray-300 px-1" type="number" min={1} placeholder="Minutes" value={mMinutes} onChange={(e) => setMMinutes(e.target.value)} />
            <input className="h-8 w-24 rounded border border-gray-300 px-1" type="number" min={1} placeholder="Operators" value={mOps} onChange={(e) => setMOps(e.target.value)} />
            <button className="h-8 rounded bg-primary px-3 text-primary-foreground disabled:opacity-40" disabled={!mReason || !Number(mMinutes)} onClick={() => run(async () => { await api("/downtime", { method: "POST", body: JSON.stringify({ date, lineId, reason: mReason, minutes: Number(mMinutes), operators: mOps === "" ? undefined : Number(mOps) }) }); setMMinutes(""); setMOps(""); setManual(false); })}>Add</button>
          </div>
        )}
      </div>
    </div>
  );
}
