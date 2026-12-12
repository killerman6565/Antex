import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { cfgForDay, lineStats, todayStr, type Config, type DayData } from "../lib/calc";
import { useProductionDay } from "../lib/useProductionDay";
import { useDefectTypes } from "../lib/defectTypes";
import BundleScans from "../components/BundleScans";
import { explain } from "@/lib/glossary";
import { TARGET_REASON, lostReasonsOf, minutesFor, needsReason, pct, ratesOf, sumValues, type HourReason, type LossRow } from "../lib/losses";

// End of shift, one line at a time: where the time went and how the quality check came out.
// Output, operators, minutes and SMV come from Line setup and the hourly scores, so they are shown, not typed again.
// An hour that came in under target was already given a reason on Enter scores; those reasons are shown beside the lost-time rows.
// Rejects and reworks entered here also feed the QMS reject and rework rates, so quality is typed once.

type DashRow = { day: string; lineId: string; total: number; operators: number; minutesWorked: number; smv: number; garment: string; orderNo: string; slotsFilled: number; slots: number; presentMinutes?: number; offStandardMinutes?: number; shiftMinutes?: number; presentSource?: string };
type LostIn = Record<string, { min: string; ops: string }>;
type LogRow = { id: string; day: string; lineId: string; reason: string; minutes: number; operators: number; operatorMinutes: number; source: string; at: string; by: string };

const inp = "h-9 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const BRAND = "hsl(var(--primary))";
const n0 = (v: number) => Math.round(v).toLocaleString("en-ZA");
const asNum = (v: string) => (v === "" ? 0 : Math.max(0, Math.round(Number(v) || 0)));

export default function EndOfShift() {
  const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(q.get("date") || "") ? (q.get("date") as string) : todayStr());
  useProductionDay(cfg, date, (d) => setDate(d), !q.get("date"));
  const [dash, setDash] = useState<DashRow[]>([]);
  const [day, setDay] = useState<DayData | null>(null);
  const [losses, setLosses] = useState<LossRow[]>([]);
  const [hours, setHours] = useState<HourReason[]>([]);
  const [events, setEvents] = useState<LogRow[]>([]);
  const [lineId, setLineId] = useState(q.get("line") || "");
  const [lostIn, setLostIn] = useState<LostIn>({});
  const [checked, setChecked] = useState("");
  const [rejected, setRejected] = useState("");
  const [reworked, setReworked] = useState("");
  const [defects, setDefects] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async (d: string) => {
    setErr("");
    try {
      const [c, ds, ls, hs, dy, lg] = await Promise.all([
        api<Config>("/config"),
        api<{ rows: DashRow[] }>("/ext/dash?from=" + d + "&to=" + d),
        api<{ rows: LossRow[] }>("/losses?from=" + d + "&to=" + d),
        api<{ rows: HourReason[] }>("/losses/hours?date=" + d).catch(() => ({ rows: [] as HourReason[] })),
        api<DayData>("/day?date=" + d),
        api<{ rows: LogRow[] }>("/losses/log?from=" + d + "&to=" + d).catch(() => ({ rows: [] as LogRow[] })),
      ]);
      setCfg(c);
      setDash(ds.rows.filter((r) => r.lineId !== "_factory"));
      setLosses(ls.rows);
      setHours(hs.rows);
      setDay(dy);
      setEvents(lg.rows);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    load(date);
  }, [date]);

  // A new line or day clears the "Saved" note (a reload after saving does not)
  useEffect(() => setMsg(""), [lineId, date]);

  const lines = cfg ? cfg.lines : [];
  useEffect(() => {
    if (!lineId && lines.length) setLineId(lines[0].id);
  }, [lines, lineId]);

  const dashRow = dash.find((r) => r.lineId === lineId) || null;
  const existing = losses.find((r) => r.lineId === lineId) || null;
  const lineOps = dashRow && dashRow.operators > 0 ? dashRow.operators : 0;

  // The saved record for this line and day as the form shows it (or a blank form).
  const formOf = (ex: LossRow | null) => {
    const qu = ex && ex.quality;
    const next: LostIn = {};
    if (ex) {
      for (const [k, v] of Object.entries(ex.lost || {})) {
        const d = ex.detail && ex.detail[k];
        next[k] = d ? { min: String(d.minutes), ops: String(d.operators) } : { min: String(v), ops: "1" };
      }
    }
    return {
      lostIn: next,
      checked: qu ? String(qu.checked) : "",
      rejected: qu ? String(qu.rejected) : "",
      reworked: qu ? String(qu.reworked) : "",
      defects: qu ? Object.fromEntries(Object.entries(qu.defects || {}).map(([k, v]) => [k, String(v)])) : ({} as Record<string, string>),
      notes: ex ? ex.notes : "",
    };
  };
  // Load the saved record for this line and day, or start blank
  useEffect(() => {
    const f = formOf(existing);
    setLostIn(f.lostIn);
    setChecked(f.checked);
    setRejected(f.rejected);
    setReworked(f.reworked);
    setDefects(f.defects);
    setNotes(f.notes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineId, date, existing && existing.updated]);

  // What the tablets enter shows here by itself: the page looks again every 30 seconds, but never while someone has typed something that is not saved yet.
  const unsaved = JSON.stringify({ lostIn, checked, rejected, reworked, defects, notes }) !== JSON.stringify(formOf(existing));
  const unsavedRef = useRef(false);
  unsavedRef.current = unsaved;
  useEffect(() => {
    const t = window.setInterval(() => { if (!unsavedRef.current && !document.hidden) void load(date); }, 30_000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);
  const tabletStops = events.filter((e) => e.lineId === lineId && e.source === "tablet");

  const reasons = lostReasonsOf(cfg);
  const allDefectTypes = useDefectTypes(cfg);
  // The ones with a count already (or typed) are shown as rows; the rest are picked from a list, so a long list does not fill the page.
  const defectRows = Array.from(new Set([...allDefectTypes.filter((d) => defects[d] !== undefined), ...Object.keys(defects)]));
  const defectsLeft = allDefectTypes.filter((d) => !defectRows.includes(d));
  // Reasons already in this line's record that are no longer in Settings still show, so nothing typed is hidden.
  const reasonNames = [...reasons.map((r) => r.reason), ...Object.keys(lostIn).filter((k) => !reasons.some((r) => r.reason === k))];
  const offOf = (name: string) => !!reasons.find((r) => r.reason === name && r.offStandard);

  const output = dashRow ? Math.round(dashRow.total) : 0;
  const checkedNum = checked === "" ? output : asNum(checked);
  const rejectedNum = asNum(rejected);
  const reworkedNum = asNum(reworked);
  const opsFor = (name: string) => (lostIn[name] && lostIn[name].ops !== "" ? asNum(lostIn[name].ops) : lineOps || 1);
  const lostNum: Record<string, number> = {};
  const detail: Record<string, { minutes: number; operators: number }> = {};
  for (const name of reasonNames) {
    const m = lostIn[name] ? asNum(lostIn[name].min) : 0;
    if (m > 0) {
      lostNum[name] = m * opsFor(name);
      detail[name] = { minutes: m, operators: opsFor(name) };
    }
  }
  const defectsNum = Object.fromEntries(Object.entries(defects).map(([k, v]) => [k, asNum(v)]));
  const hasQuality = checked !== "" || rejectedNum + reworkedNum > 0;
  const quality = hasQuality && checkedNum > 0 ? { checked: checkedNum, rejected: rejectedNum, reworked: reworkedNum, defects: rejectedNum + reworkedNum > 0 ? defectsNum : {} } : null;

  const rates = useMemo(() => ratesOf(minutesFor(dashRow, { lost: lostNum, quality }, reasons)), [dashRow, JSON.stringify(lostNum), JSON.stringify(quality), reasons]);
  // Minutes at work: the roll call (or the headcount in Line setup) over the hours scored, from the shift calendar; older rows use operators x minutes worked.
  const atWork = dashRow ? (dashRow.presentSource && (dashRow.presentMinutes || 0) > 0 ? dashRow.presentMinutes! : dashRow.operators * dashRow.minutesWorked) : 0;
  const workSource = dashRow && dashRow.presentSource === "attendance" ? "from the roll call" : dashRow && dashRow.presentSource === "run" ? "operators in Line setup x hours scored" : "";
  const lostTotal = sumValues(lostNum);
  const defectTotal = sumValues(defectsNum);
  // Two different gaps: the line has no setup (order, SMV, operators), or it has a setup but no hourly score yet.
  const setupMissing = !dashRow || !(dashRow.operators > 0 && dashRow.smv > 0);
  const noScores = !setupMissing && !(dashRow!.minutesWorked > 0);
  const noSetup = setupMissing || noScores;
  // Reject and rework rates are over the line's total output (the units checked stand in only when no scores are in).
  const rateBase = output > 0 ? output : checkedNum;
  const qRate = (n: number) => (rateBase > 0 ? ((n / rateBase) * 100).toFixed(1) + "%" : "--");

  // Hours of this line that came in below the green line, with the reason given on Enter scores (if any)
  const flagged = useMemo(() => {
    if (!cfg || !day || !lineId) return [] as { slotId: string; label: string; reason: string }[];
    const dcfg = cfgForDay(cfg, date);
    const st = lineStats(lineId, dcfg, day);
    return dcfg.slots
      .filter((s) => {
        const v = st.vals[s.id];
        return v !== undefined && st.target > 0 && needsReason(v / (st.target * (s.minutes !== undefined ? s.minutes / 60 : 1)), cfg);
      })
      .map((s) => ({ slotId: s.id, label: s.label, reason: (hours.find((h) => h.lineId === lineId && h.slotId === s.id) || { reason: "" }).reason }));
  }, [cfg, day, lineId, hours, date]);
  const unexplained = flagged.filter((f) => !f.reason);
  // Hours put down to the target itself being wrong: two or more in a shift is worth telling the planner
  const targetHours = flagged.filter((f) => f.reason === TARGET_REASON);
  const hoursFor = (name: string) => flagged.filter((f) => f.reason === name).map((f) => f.label);

  const save = async () => {
    setErr("");
    setMsg("");
    if (hasQuality && rejectedNum + reworkedNum > checkedNum) {
      setErr("Rejected plus reworked can't be more than units checked.");
      return;
    }
    setBusy(true);
    try {
      await api("/losses", { method: "PUT", body: JSON.stringify({ day: date, lineId, lost: lostNum, detail, quality, notes }) });
      await load(date);
      // On to the next line that is still to do, so a supervisor with several lines is taken through them in turn
      const doneIds = new Set([...losses.filter((r) => r.reviewed !== false).map((r) => r.lineId), lineId]);
      const next = lines.find((l) => !doneIds.has(l.id));
      if (next) {
        setLineId(next.id);
        setMsg("Saved. On to " + next.name + ".");
      } else setMsg("Saved. Every line is done for this day.");
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  return (
    <div className="max-w-5xl p-4 md:p-6">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">End of shift</h1>
        <input className="h-9 rounded border border-gray-300 bg-white px-2 text-sm" type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} />
      </div>
      <p className="mb-4 text-sm text-gray-600">
        For each line: where the time went and how the quality check came out. Output, operators and SMV come from Line setup and the hourly scores. The reasons given on Enter scores are shown beside the rows.
      </p>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

      {/* Lines for the day, with whether they are done */}
      <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Line">
        {lines.map((l) => {
          const isDone = losses.some((r) => r.lineId === l.id && r.reviewed !== false);
          const active = l.id === lineId;
          return (
            <button
              key={l.id}
              role="tab"
              aria-selected={active}
              onClick={() => setLineId(l.id)}
              className={"rounded-full border px-3 py-1.5 text-sm " + (active ? "border-transparent text-white" : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50")}
              style={active ? { background: BRAND } : undefined}
            >
              {l.name}
              <span className={"ml-1.5 text-xs " + (active ? "text-white/80" : isDone ? "text-green-700" : "text-gray-400")}>{isDone ? "done" : "to do"}</span>
            </button>
          );
        })}
      </div>

      {existing && existing.reviewed === false && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="prefilled-banner">
          The lost time below was filled in from stoppages captured at the line today. Check it, add anything that was missed and the quality check, then save.
        </div>
      )}

      <div className="mb-4 rounded border border-gray-200 bg-white p-3 text-sm">
        {noSetup ? (
          <div className="text-amber-800">
            {setupMissing
              ? "This line has no setup for this day yet (the order, the SMV and the people on it), so efficiency and OEE can't be worked out. You can still record lost time and quality."
              : "The setup is done, but no hourly scores have been entered for this line on this day yet, so efficiency and OEE can't be worked out. You can still record lost time and quality."}{" "}
            {setupMissing ? (
              <Link href={"/setup?line=" + encodeURIComponent(lineId) + "&date=" + date} className="underline">Open this line's setup</Link>
            ) : (
              <Link href="/entry" className="underline">Enter the hourly scores</Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <div><div className="text-xs text-gray-500">Order / garment</div><div className="font-medium">{dashRow!.orderNo || "--"} · {dashRow!.garment || "--"}</div></div>
            <div><div className="text-xs text-gray-500">Output</div><div className="font-medium">{n0(output)} units</div></div>
            <div><div className="text-xs text-gray-500">SMV</div><div className="font-medium">{dashRow!.smv}</div></div>
            <div><div className="text-xs text-gray-500">Operators</div><div className="font-medium">{dashRow!.operators}</div></div>
            <div><div className="text-xs text-gray-500">Minutes at work</div><div className="font-medium">{n0(atWork)} ({dashRow!.slotsFilled} of {dashRow!.slots} hours entered)</div>{workSource && <div className="text-[11px] text-gray-500">{workSource}</div>}</div>
          </div>
        )}
      </div>

      {flagged.length > 0 && (
        <div className={"mb-4 rounded border p-3 text-sm " + (unexplained.length ? "border-amber-300 bg-amber-50 text-amber-900" : "border-gray-200 bg-white text-gray-700")}>
          <div className="font-medium">{flagged.length} hour{flagged.length === 1 ? "" : "s"} below the green line</div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {flagged.map((f) => (
              <span key={f.slotId}><b>{f.label}</b> {f.reason ? f.reason : <span className="underline decoration-dotted">no reason given</span>}</span>
            ))}
          </div>
          {unexplained.length > 0 && <div className="mt-1 text-xs">Add the lost time below for what you remember, or go back to <Link href={"/entry"} className="underline">Enter scores</Link> to give a reason for each hour.</div>}
        </div>
      )}

      {targetHours.length >= 2 && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {targetHours.length} hours today were put down to the target being too high ({targetHours.map((f) => f.label).join(", ")}). If the line makes the same
          shortfall every day, the garment's SMV or units per hour need another look: Settings, Garment types. The dashboard lists the lines whose targets look wrong.
        </div>
      )}

      {tabletStops.length > 0 && (
        <div className="mb-4 rounded border border-green-300 bg-green-50 p-3 text-sm text-green-900" data-testid="eos-tablet">
          <div className="font-medium">{tabletStops.length} {tabletStops.length === 1 ? "stop was" : "stops were"} entered on the line tablet today. They are already in the lost time below, so there is nothing to type again.</div>
          <ul className="mt-1 text-xs">
            {tabletStops.map((e) => (
              <li key={e.id}>{e.at ? new Date(e.at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" }) + " " : ""}{e.reason}: {e.minutes} min, {e.operators} {e.operators === 1 ? "operator" : "operators"}{e.by ? " (" + e.by + ")" : ""}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-4 rounded border border-gray-200 bg-white p-4">
        <div className="mb-1 text-sm font-semibold">Lost time</div>
        <div className="mb-3 text-xs text-gray-500">
          For each reason enter the minutes lost and how many operators it affected. Leave operators blank for the whole line{lineOps ? " (" + lineOps + ")" : ""}. Example: 10 operators idle for 30 minutes is 30 minutes, 10 operators = 300 operator minutes.
        </div>
        <div className="grid grid-cols-[1fr_88px_88px_88px] items-center gap-x-2 gap-y-2 text-xs">
          <div className="text-gray-500">Reason</div><div className="text-gray-500">Minutes</div><div className="text-gray-500">Operators</div><div className="text-right text-gray-500">Operator min</div>
          {reasonNames.map((name) => {
            const h = hoursFor(name);
            const row = lostIn[name] || { min: "", ops: "" };
            const om = lostNum[name] || 0;
            return (
              <div key={name} className="contents">
                <div>
                  <div className="text-sm text-gray-800">{name}{offOf(name) ? <span className="text-xs text-gray-500"> (outside the line's control)</span> : null}</div>
                  {h.length > 0 && <div className="text-xs text-amber-800">Given for: {h.join(", ")}</div>}
                </div>
                <input className={inp} type="number" min={0} inputMode="numeric" placeholder="0" aria-label={name + " minutes"} value={row.min} onChange={(e) => setLostIn({ ...lostIn, [name]: { ...row, min: e.target.value } })} />
                <input className={inp} type="number" min={0} inputMode="numeric" placeholder={lineOps ? String(lineOps) : "1"} aria-label={name + " operators affected"} value={row.ops} onChange={(e) => setLostIn({ ...lostIn, [name]: { ...row, ops: e.target.value } })} />
                <div className="text-right text-sm text-gray-700">{om ? n0(om) : "-"}</div>
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex justify-between border-t border-gray-100 pt-2 text-sm">
          <span className="text-gray-600">Total lost</span>
          <span className="font-semibold">{n0(lostTotal)} operator minutes{lostTotal >= 60 ? " (" + (lostTotal / 60).toFixed(1) + " hours)" : ""}</span>
        </div>
        {atWork > 0 && lostTotal > atWork && <div className="mt-2 text-xs text-amber-800">Lost time is more than the minutes at work so far ({n0(atWork)}). Check the figures or enter the remaining hourly scores.</div>}
      </div>

      <div className="mb-4 rounded border border-gray-200 bg-white p-4">
        <div className="mb-1 text-sm font-semibold">Quality (end-of-line check)</div>
        <BundleScans lineId={lineId} date={date} onUse={(b) => { setChecked(String(b.checked)); setRejected(String(b.rejected)); }} />
        <div className="mb-3 text-xs text-gray-500">Units checked starts at the line's output. Reject and rework rates are worked out over the line's total output. Leave everything blank if no check was done; OEE then shows as "no quality data".</div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block text-xs text-gray-600">
            Units checked
            <input className={inp} type="number" min={0} inputMode="numeric" placeholder={String(output)} value={checked} onChange={(e) => setChecked(e.target.value)} />
          </label>
          <label className="block text-xs text-gray-600">
            Units rejected (scrapped) · {qRate(rejectedNum)}
            <input className={inp} type="number" min={0} inputMode="numeric" placeholder="0" value={rejected} onChange={(e) => setRejected(e.target.value)} />
          </label>
          <label className="block text-xs text-gray-600">
            Units reworked · {qRate(reworkedNum)}
            <input className={inp} type="number" min={0} inputMode="numeric" placeholder="0" value={reworked} onChange={(e) => setReworked(e.target.value)} />
          </label>
        </div>
        {rejectedNum + reworkedNum > 0 && (
          <>
            <div className="mb-2 mt-4 text-xs font-medium text-gray-600">What was wrong with them (defective units by defect type)</div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {defectRows.map((d) => (
                <label key={d} className="block text-xs text-gray-600">
                  <span className="flex items-center justify-between">
                    {d}
                    <button type="button" className="text-gray-400 hover:text-red-700" aria-label={"Remove " + d} onClick={() => setDefects(Object.fromEntries(Object.entries(defects).filter(([k]) => k !== d)))}>x</button>
                  </span>
                  <input className={inp} type="number" min={0} inputMode="numeric" placeholder="0" value={defects[d] ?? ""} onChange={(e) => setDefects({ ...defects, [d]: e.target.value })} />
                </label>
              ))}
              {defectsLeft.length > 0 && (
                <label className="block text-xs text-gray-600">
                  Add a defect type
                  <select className={inp} value="" onChange={(e) => e.target.value && setDefects({ ...defects, [e.target.value]: "" })}>
                    <option value="">Choose...</option>
                    {defectsLeft.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </label>
              )}
            </div>
            <div className={"mt-2 text-xs " + (defectTotal && defectTotal !== rejectedNum + reworkedNum ? "text-amber-800" : "text-gray-500")}>
              Defect types should add up to rejected plus reworked ({rejectedNum + reworkedNum}){defectTotal ? "; currently " + defectTotal : ""}.
            </div>
          </>
        )}
      </div>

      <label className="mb-4 block text-xs text-gray-600">
        Notes (optional)
        <textarea className="mt-1 w-full rounded border border-gray-300 bg-white p-2 text-sm" rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Overlocker on op 6 down 10:15 to 11:00" />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-gray-200 bg-gray-50 p-3">
        <div className="grid grid-cols-3 gap-x-5 gap-y-1 text-sm md:grid-cols-6">
          <div><div className="text-xs text-gray-500" title="Standard minutes earned over minutes at work">Gross efficiency</div><div className="font-semibold">{pct(rates.efficiency)}</div></div>
          <div><div className="text-xs text-gray-500" title="Standard minutes earned over minutes at work, less lost time outside the line's control">Efficiency on standard</div><div className="font-semibold" style={{ color: BRAND }}>{pct(rates.onStandard)}</div></div>
          <div><div className="cursor-help text-xs text-gray-500" title={explain("availability")}>Availability</div><div className="font-semibold">{pct(rates.availability)}</div></div>
          <div><div className="cursor-help text-xs text-gray-500" title={explain("performance")}>Performance</div><div className="font-semibold">{pct(rates.performance)}</div></div>
          <div><div className="cursor-help text-xs text-gray-500" title={explain("quality")}>Quality</div><div className="font-semibold">{rates.quality === null ? "no data" : pct(rates.quality)}</div></div>
          <div><div className="cursor-help text-xs text-gray-500" title={explain("oee")}>OEE</div><div className="font-semibold" style={{ color: BRAND }}>{rates.oee === null ? (rates.efficiency === null ? "--" : "no quality data") : pct(rates.oee)}</div></div>
        </div>
        <div className="flex items-center gap-3">
          {existing && <span className="text-xs text-gray-500">Saving replaces this line's record for the day.</span>}
          <button className="rounded px-4 py-2 text-sm text-white disabled:opacity-40" style={{ background: BRAND }} disabled={busy || !lineId} onClick={save} data-testid="button-save-end-of-shift">
            {busy ? "Saving..." : existing ? "Update" : "Save and next line"}
          </button>
        </div>
      </div>
    </div>
  );
}
