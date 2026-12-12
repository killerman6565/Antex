import { RaiseCall } from "@/components/RaiseCall";
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { BAND_CLASS, band, cfgForDay, lineStats, pct, todayStr, type Config, type DayData } from "../lib/calc";
import { useProductionDay } from "../lib/useProductionDay";
import { hourReasonsOf, lostReasonsOf, needsReason, type HourReason, type LossRow } from "../lib/losses";
import Stoppages from "../components/Stoppages";
import BundleScans from "../components/BundleScans";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Ask = { lineId: string; lineName: string; slotId: string; label: string; value: number; target: number };

export default function Entry() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [data, setData] = useState<DayData | null>(null);
  const qDate = new URLSearchParams(window.location.search).get("date") || "";
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : todayStr());
  useProductionDay(cfg, date, (d) => setDate(d), !qDate);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");
  // The reason given for each hour that came in under target, keyed "lineId|slotId", and which lines already have an End of shift today.
  const [why, setWhy] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Record<string, boolean>>({});
  // The hour a reason is being asked for right now (a prompt that stays until a reason is picked or it is put off)
  const [ask, setAsk] = useState<Ask | null>(null);
  // What each box held when it was last saved, so leaving a box without changing it does not save or ask again
  const lastSaved = useRef<Record<string, string>>({});

  const load = (d: string) => {
    Promise.all([
      api<Config>("/config"),
      api<DayData>("/day?date=" + d),
      api<{ rows: HourReason[] }>("/losses/hours?date=" + d).catch(() => ({ rows: [] as HourReason[] })),
      api<{ rows: LossRow[] }>("/losses?from=" + d + "&to=" + d).catch(() => ({ rows: [] as LossRow[] })),
    ])
      .then((r) => {
        setCfg(r[0]);
        setData(r[1]);
        lastSaved.current = Object.fromEntries(r[1].scores.map((s) => [s.lineId + "|" + s.slotId, String(s.value)]));
        setWhy(Object.fromEntries(r[2].rows.map((x) => [x.lineId + "|" + x.slotId, x.reason])));
        // End of shift counts as done only once someone has saved it (a row made by stoppages captured at the line is still to do)
        setDone(Object.fromEntries(r[3].rows.filter((x) => x.reviewed !== false).map((x) => [x.lineId, true])));
      })
      .catch((e) => setErr(e.message));
  };
  useEffect(() => load(date), [date]);

  if (!cfg || !data) return <div className="p-6 text-sm text-gray-500">{err || "Loading"}</div>;

  // The hours of the day from the shift calendar, each with its own length: a short Friday has fewer, a half-hour slot expects half the units.
  const dcfg = cfgForDay(cfg, date);
  const slotWeight = (slotId: string) => { const sl = dcfg.slots.find((x) => x.id === slotId); return sl && sl.minutes !== undefined ? sl.minutes / 60 : 1; };
  // The same list in the prompt and in the box under the hour: the reasons from Settings, then "Target or SMV too high"
  const reasons = hourReasonsOf(cfg);
  const stopReasons = lostReasonsOf(cfg).map((r) => r.reason);

  const setLocal = (lineId: string, slotId: string, v: string) => {
    setData((cur) => {
      if (!cur) return cur;
      const rest = cur.scores.filter((s) => !(s.lineId === lineId && s.slotId === slotId));
      return { ...cur, scores: v === "" ? rest : [...rest, { lineId, slotId, value: Number(v) }] };
    });
  };

  const saveWhy = async (lineId: string, slotId: string, reason: string) => {
    setErr("");
    setWhy((w) => ({ ...w, [lineId + "|" + slotId]: reason }));
    try {
      await api("/losses/hours", { method: "PUT", body: JSON.stringify({ date, lineId, slotId, reason }) });
    } catch (e: any) {
      setErr(e.message);
    }
  };

  // Saves one box. It does not reload the page's numbers, because that would overwrite what is being typed in the next box. It only
  // refreshes the targets (they can change when a score is saved), then asks for a reason if the hour is under target.
  const save = async (lineId: string, slotId: string, v: string) => {
    const key = lineId + "|" + slotId;
    if ((lastSaved.current[key] ?? "") === v) return;
    setErr("");
    try {
      await api("/score", { method: "PUT", body: JSON.stringify({ date, lineId, slotId, value: v === "" ? null : Number(v) }) });
      lastSaved.current[key] = v;
      setSaved(key);
      const fresh = await api<DayData>("/day?date=" + date);
      setData((cur) => (cur ? { ...cur, targets: fresh.targets } : cur));
      if (v === "") {
        if (why[key]) saveWhy(lineId, slotId, "");
        return;
      }
      // The hour's target is the line's hourly target for the length of that hour
      const target = fresh.targets[lineId] ? Math.round(fresh.targets[lineId].target * slotWeight(slotId) * 10) / 10 : 0;
      const e = target > 0 ? Number(v) / target : null;
      const short = needsReason(e, cfg);
      const have = why[key];
      if (short && !have) {
        const slot = dcfg.slots.find((s) => s.id === slotId);
        setAsk({ lineId, lineName: (cfg.lines.find((l) => l.id === lineId) || { name: lineId }).name, slotId, label: slot ? slot.label : slotId, value: Number(v), target });
      } else if (!short && have) {
        // The score moved back up to target, so the reason given for the lower one no longer applies
        saveWhy(lineId, slotId, "");
      }
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div className="p-4 md:p-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Enter hourly scores</h1>
        <input className="h-9 rounded border border-gray-300 px-2 text-sm" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <p className="mb-3 text-xs text-gray-500">
        When an hour comes in under target you are asked why. Pick the main reason; it stays under the hour and you can change it. If the target itself is wrong, say so: "Target or SMV too high". Lost minutes, rejects and reworks are entered once, at End of shift.
      </p>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      <div className="space-y-4">
        {cfg.lines.map((l) => {
          const st = lineStats(l.id, dcfg, data);
          const t = data.targets[l.id];
          return (
            <div key={l.id} className="rounded border border-gray-200 bg-white p-3">
              <div className="mb-2 flex items-center justify-between">
                <div className="font-semibold">
                  {l.name}
                  <span className="ml-2 text-xs font-normal text-gray-500">{t && t.garment ? t.garment + ", " : ""}{t ? t.target : 0} per hour</span>
                </div>
                <div className="flex items-center gap-3">
                  <Link href={"/end-of-shift?date=" + date + "&line=" + encodeURIComponent(l.id)} className={"rounded-full border px-2.5 py-1 text-xs " + (done[l.id] ? "border-green-300 bg-green-50 text-green-800" : "border-gray-300 text-gray-700 hover:bg-gray-50")}>
                    End of shift: {done[l.id] ? "done" : "to do"}
                  </Link>
                  <div className={"text-sm font-semibold " + BAND_CLASS[band(st.running, cfg)]}>{pct(st.running)}</div>
                </div>
              </div>
              <Stoppages lineId={l.id} date={date} reasons={stopReasons} />
              <div className="mt-2"><RaiseCall lineId={l.id} compact /></div>
              <BundleScans lineId={l.id} date={date} typedTotal={Object.values(st.vals).reduce((a: number, b: any) => a + (Number(b) || 0), 0)} />
              <div className="grid grid-cols-3 gap-2 md:grid-cols-5 lg:grid-cols-9">
                {dcfg.slots.map((s) => {
                  const v = st.vals[s.id];
                  const slotTarget = st.target * (s.minutes !== undefined ? s.minutes / 60 : 1);
                  const e = v !== undefined && st.target > 0 ? v / slotTarget : null;
                  const reason = why[l.id + "|" + s.id] || "";
                  const short = needsReason(e, cfg);
                  return (
                    <div key={s.id} className="text-xs text-gray-600">
                      <label className="block">
                        <span title={(s.start && s.end ? s.start + " to " + s.end : "")}>{s.label}</span>
                        {st.target > 0 && <span className="ml-1 text-gray-400">target {Math.round(slotTarget * 10) / 10}{s.minutes !== undefined && s.minutes !== 60 ? " (" + s.minutes + " min)" : ""}</span>}
                        <input
                          className="h-10 w-full rounded border border-gray-300 px-2 text-base"
                          type="number"
                          inputMode="numeric"
                          value={v === undefined ? "" : v}
                          onChange={(ev) => setLocal(l.id, s.id, ev.target.value)}
                          onBlur={(ev) => save(l.id, s.id, ev.target.value)}
                        />
                      </label>
                      <span className={BAND_CLASS[band(e, cfg)]}>{pct(e)}{saved === l.id + "|" + s.id ? " saved" : ""}</span>
                      {short && (
                        <select
                          className={"mt-1 h-8 w-full rounded border px-1 text-xs " + (reason ? "border-gray-300 bg-white text-gray-800" : "border-amber-400 bg-amber-50 text-amber-900")}
                          value={reasons.includes(reason) || !reason ? reason : ""}
                          aria-label={"Why was " + s.label + " below target?"}
                          onChange={(ev) => saveWhy(l.id, s.id, ev.target.value)}
                        >
                          <option value="">Why?</option>
                          {reasons.map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* The prompt: stays until a reason is picked or it is put off. Put off, the amber box under the hour is still there to fill in. It lists
          every reason the box under the hour does. */}
      <Dialog open={!!ask} onOpenChange={(o) => { if (!o) setAsk(null); }}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          {ask && (
            <>
              <DialogHeader>
                <DialogTitle>Why was {ask.label} below target?</DialogTitle>
                <DialogDescription>{ask.lineName}: {ask.value} made against a target of {ask.target} ({Math.round((ask.value / ask.target) * 100)}%). Tap the main reason.</DialogDescription>
              </DialogHeader>
              <div className="grid gap-2">
                {reasons.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className="rounded border border-gray-300 bg-white px-3 py-3 text-left text-sm hover:bg-gray-50 active:bg-gray-100"
                    onClick={() => { saveWhy(ask.lineId, ask.slotId, r); setAsk(null); }}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <div className="flex justify-end">
                <button type="button" className="rounded px-3 py-1.5 text-sm text-gray-600 underline" onClick={() => setAsk(null)}>Not now</button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
