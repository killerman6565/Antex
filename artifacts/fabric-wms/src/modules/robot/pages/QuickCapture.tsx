import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { cfgForDay, todayStr, type Config, type DayData } from "../lib/calc";
import { lostReasonsOf, type LossRow } from "../lib/losses";
import { useDefectTypes } from "../lib/defectTypes";

// Capture from a paper sheet without retyping the whole sheet. Pick the day and the line, then fill in only the block the paper has: the units for each hour,
// the rejects, or the lost time. Each block saves on its own and leaves the rest of the day's record as it was. Blank boxes are left alone.
const box = "h-10 rounded border border-gray-300 bg-white px-2 text-base";
const btn = "rounded bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-40";
const n = (v: string) => { const x = parseFloat(v); return Number.isFinite(x) && x > 0 ? x : 0; };

export default function QuickCapture() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [date, setDate] = useState(todayStr());
  const [lineId, setLineId] = useState("");
  const [day, setDay] = useState<DayData | null>(null);
  const [loss, setLoss] = useState<LossRow | null>(null);
  const [units, setUnits] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(""); const [rejected, setRejected] = useState(""); const [reworked, setReworked] = useState("");
  const [defects, setDefects] = useState<Record<string, string>>({}); const [pickDefect, setPickDefect] = useState("");
  const [lost, setLost] = useState<{ reason: string; min: string; ops: string }[]>([]);
  const [msg, setMsg] = useState<Record<string, string>>({}); const [err, setErr] = useState("");
  const defectTypes = useDefectTypes(cfg);

  useEffect(() => { api<Config>("/config").then((c) => { setCfg(c); if (c.lines.length) setLineId((x) => x || c.lines[0].id); }).catch((e) => setErr(e.message)); }, []);
  const load = async () => {
    if (!lineId) return;
    try {
      const [d, l] = await Promise.all([api<DayData>("/day?date=" + date), api<{ rows: LossRow[] }>("/losses?from=" + date + "&to=" + date)]);
      setDay(d);
      const row = l.rows.find((r) => r.lineId === lineId) || null;
      setLoss(row);
      setUnits(Object.fromEntries(d.scores.filter((s) => s.lineId === lineId).map((s) => [s.slotId, String(s.value)])));
      const q = row && row.quality;
      setChecked(q ? String(q.checked) : ""); setRejected(q ? String(q.rejected) : ""); setReworked(q ? String(q.reworked) : "");
      setDefects(q ? Object.fromEntries(Object.entries(q.defects || {}).map(([k, v]) => [k, String(v)])) : {});
      setLost(row ? Object.entries(row.lost || {}).map(([reason, v]) => { const dt = row.detail && row.detail[reason]; return { reason, min: String(dt ? dt.minutes : v), ops: String(dt ? dt.operators : 1) }; }) : []);
    } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { load(); setMsg({}); }, [lineId, date]);
  if (!cfg) return <div className="p-6 text-sm">{err || "Loading..."}</div>;
  const slots = cfgForDay(cfg, date).slots;
  const reasons = lostReasonsOf(cfg).map((r) => r.reason);
  const say = (k: string, m: string) => setMsg((x) => ({ ...x, [k]: m }));

  const saveHours = async () => {
    setErr("");
    try {
      let saved = 0;
      for (const s of slots) {
        const v = (units[s.id] ?? "").trim();
        const had = day ? day.scores.find((x) => x.lineId === lineId && x.slotId === s.id) : undefined;
        if (v === "" && !had) continue;
        if (v !== "" && !(Number(v) >= 0)) throw new Error("The units for " + s.label + " must be a number.");
        if (had && String(had.value) === v) continue;
        await api("/score", { method: "PUT", body: JSON.stringify({ date, lineId, slotId: s.id, value: v === "" ? null : Number(v) }) });
        saved++;
      }
      say("hours", saved ? saved + " hour(s) saved." : "Nothing changed."); await load();
    } catch (e: any) { setErr(e.message); }
  };
  // The end-of-shift record holds lost time, quality and notes together, so a block saves by sending the other blocks as they already are.
  const putLoss = async (patch: { lost?: Record<string, number>; detail?: Record<string, { minutes: number; operators: number }>; quality?: any }) => {
    await api("/losses", { method: "PUT", body: JSON.stringify({ day: date, lineId, lost: patch.lost ?? (loss ? loss.lost : {}), detail: patch.detail ?? (loss ? loss.detail || {} : {}), quality: patch.quality !== undefined ? patch.quality : loss ? loss.quality : null, notes: loss ? loss.notes : "" }) });
    await load();
  };
  const saveRejects = async () => {
    setErr("");
    try {
      const c = n(checked), r = n(rejected), w = n(reworked);
      if (c === 0 && r + w === 0) { await putLoss({ quality: null }); say("rejects", "Quality cleared."); return; }
      if (c === 0) throw new Error("Say how many units were checked.");
      if (r + w > c) throw new Error("Rejected plus reworked cannot be more than the units checked.");
      const d: Record<string, number> = {};
      for (const [k, v] of Object.entries(defects)) if (n(v) > 0) d[k] = n(v);
      const dsum = Object.values(d).reduce((a, b) => a + b, 0);
      if (dsum > r + w) throw new Error("The defects add up to " + dsum + ", more than the " + (r + w) + " rejected and reworked.");
      await putLoss({ quality: { checked: c, rejected: r, reworked: w, defects: d } });
      say("rejects", "Rejects saved.");
    } catch (e: any) { setErr(e.message); }
  };
  const saveLost = async () => {
    setErr("");
    try {
      const lostNum: Record<string, number> = {}, detail: Record<string, { minutes: number; operators: number }> = {};
      for (const l of lost) { const m = n(l.min), o = n(l.ops) || 1; if (!l.reason || m <= 0) continue; lostNum[l.reason] = (lostNum[l.reason] || 0) + m * o; detail[l.reason] = { minutes: ((detail[l.reason] && detail[l.reason].minutes) || 0) + m, operators: o }; }
      await putLoss({ lost: lostNum, detail });
      say("lost", Object.keys(lostNum).length ? "Lost time saved." : "Lost time cleared.");
    } catch (e: any) { setErr(e.message); }
  };

  const line = cfg.lines.find((l) => l.id === lineId);
  return (
    <div className="p-4 md:p-6" data-testid="quick-capture">
      <h1 className="mb-1 text-xl font-semibold">Capture from paper</h1>
      <p className="mb-3 max-w-3xl text-sm text-gray-600">Fill in only the block the sheet in front of you has. Each block saves by itself and leaves the rest of the day as it was. The full End of shift page is still there for the whole record.</p>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">Day<input type="date" className={box + " ml-2"} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Day" /></label>
        <label className="text-sm">Line<select className={box + " ml-2"} value={lineId} onChange={(e) => setLineId(e.target.value)} aria-label="Line">{cfg.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      </div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800" data-testid="qc-error">{err}</div>}

      <section className="mb-4 rounded border border-gray-200 bg-white p-4" data-testid="qc-hours">
        <h2 className="mb-2 text-sm font-semibold">1. Units for each hour{line ? " on " + line.name : ""}</h2>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {slots.map((s) => <label key={s.id} className="text-xs text-gray-600">{s.label}<input inputMode="numeric" className={box + " w-full"} value={units[s.id] ?? ""} onChange={(e) => setUnits({ ...units, [s.id]: e.target.value.replace(/[^0-9]/g, "") })} aria-label={"Units at " + s.label} /></label>)}
        </div>
        <div className="mt-3 flex items-center gap-3"><button className={btn} onClick={saveHours}>Save the hours</button>{msg.hours && <span className="text-sm text-green-700" data-testid="qc-hours-ok">{msg.hours}</span>}</div>
      </section>

      <section className="mb-4 rounded border border-gray-200 bg-white p-4" data-testid="qc-rejects">
        <h2 className="mb-2 text-sm font-semibold">2. Rejects</h2>
        <div className="mb-2 grid grid-cols-3 gap-2 md:w-96">
          <label className="text-xs text-gray-600">Units checked<input inputMode="numeric" className={box + " w-full"} value={checked} onChange={(e) => setChecked(e.target.value.replace(/[^0-9]/g, ""))} aria-label="Units checked" /></label>
          <label className="text-xs text-gray-600">Rejected<input inputMode="numeric" className={box + " w-full"} value={rejected} onChange={(e) => setRejected(e.target.value.replace(/[^0-9]/g, ""))} aria-label="Rejected" /></label>
          <label className="text-xs text-gray-600">Reworked<input inputMode="numeric" className={box + " w-full"} value={reworked} onChange={(e) => setReworked(e.target.value.replace(/[^0-9]/g, ""))} aria-label="Reworked" /></label>
        </div>
        {Object.keys(defects).map((k) => <div key={k} className="mb-1 flex items-center gap-2 text-sm"><span className="w-56">{k}</span><input inputMode="numeric" className={box + " w-20"} value={defects[k]} onChange={(e) => setDefects({ ...defects, [k]: e.target.value.replace(/[^0-9]/g, "") })} aria-label={"Count for " + k} /><button className="text-xs text-gray-400 hover:text-red-700" onClick={() => { const { [k]: _, ...rest } = defects; setDefects(rest); }}>remove</button></div>)}
        <select className={box + " mb-2"} value={pickDefect} onChange={(e) => { if (e.target.value) setDefects({ ...defects, [e.target.value]: "" }); setPickDefect(""); }} aria-label="Add a defect"><option value="">+ Add a defect type</option>{defectTypes.filter((d) => !(d in defects)).map((d) => <option key={d} value={d}>{d}</option>)}</select>
        <div className="flex items-center gap-3"><button className={btn} onClick={saveRejects}>Save the rejects</button>{msg.rejects && <span className="text-sm text-green-700" data-testid="qc-rejects-ok">{msg.rejects}</span>}</div>
      </section>

      <section className="mb-4 rounded border border-gray-200 bg-white p-4" data-testid="qc-lost">
        <h2 className="mb-2 text-sm font-semibold">3. Lost time</h2>
        {lost.map((l, i) => <div key={i} className="mb-1 flex flex-wrap items-center gap-2">
          <select className={box} value={l.reason} onChange={(e) => setLost(lost.map((x, j) => (j === i ? { ...x, reason: e.target.value } : x)))} aria-label="Reason">{[l.reason, ...reasons.filter((r) => r !== l.reason)].filter(Boolean).map((r) => <option key={r} value={r}>{r}</option>)}</select>
          <input inputMode="numeric" className={box + " w-20"} value={l.min} onChange={(e) => setLost(lost.map((x, j) => (j === i ? { ...x, min: e.target.value.replace(/[^0-9.]/g, "") } : x)))} aria-label="Minutes" /><span className="text-xs text-gray-500">minutes,</span>
          <input inputMode="numeric" className={box + " w-16"} value={l.ops} onChange={(e) => setLost(lost.map((x, j) => (j === i ? { ...x, ops: e.target.value.replace(/[^0-9]/g, "") } : x)))} aria-label="Operators affected" /><span className="text-xs text-gray-500">operators affected</span>
          <button className="text-xs text-gray-400 hover:text-red-700" onClick={() => setLost(lost.filter((_, j) => j !== i))}>remove</button></div>)}
        <button className="mb-2 text-xs text-primary underline" onClick={() => setLost([...lost, { reason: reasons.find((r) => !lost.some((l) => l.reason === r)) || reasons[0] || "", min: "", ops: "1" }])}>+ Add a reason</button>
        <div className="flex items-center gap-3"><button className={btn} onClick={saveLost}>Save the lost time</button>{msg.lost && <span className="text-sm text-green-700" data-testid="qc-lost-ok">{msg.lost}</span>}</div>
      </section>
    </div>
  );
}
