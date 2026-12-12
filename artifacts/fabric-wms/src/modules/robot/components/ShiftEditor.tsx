import { useEffect, useMemo, useState } from "react";
import { cyclePreset, normalisePattern, shiftFor, validateShift, toMinutes, fromMinutes, WEEKDAYS, type Cycle, type LineOverride, type Pattern, type ShiftConfig, type Slot, type Weekday } from "@workspace/production-calc";
import { api } from "../lib/api";

// Shift timetable: the hours each kind of day works (a pattern), and which pattern each day gets. It has to fit any factory: weekends,
// two or three shifts in a day, a night shift that runs past midnight, a short Friday, or crews on a rotation such as four days on and
// four days off. A pattern is a list of slots (usually one hour each) with breaks between; the minutes a slot counts for are worked out
// from its start, end and the breaks. The week gives each weekday a pattern; a rotation can replace the week for the whole factory or for
// one line; one-off days and holidays beat both. Everything on the Board, Enter scores, the plan, targets and efficiency reads this.
const DAY_LABEL: Record<Weekday, string> = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
const SHORT: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const cell = "h-8 rounded border border-gray-300 bg-white px-2 text-sm";
const link = "text-xs text-primary underline";
const todayStr = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
const addD = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);

type Line = { id: string; name: string };

const summary = (p: Pattern | undefined) => {
  if (!p || !p.slots.length) return "";
  const first = p.slots[0], last = p.slots[p.slots.length - 1];
  const total = p.slots.reduce((a, s) => a + s.minutes, 0);
  return first.start + " to " + last.end + (toMinutes(last.end) <= toMinutes(first.start) ? " (next day)" : "") + ", " + total + " min";
};

/** The pattern options for a select: "Closed" first. */
function PatternSelect({ patterns, value, onChange, inherit, label }: { patterns: Pattern[]; value: string; onChange: (v: string) => void; inherit?: string; label: string }) {
  return (
    <select className={cell + " w-full"} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
      {inherit !== undefined && <option value="__inherit">{inherit}</option>}
      <option value="">Closed</option>
      {patterns.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

/** One schedule: a weekly pattern per weekday, or a rotation. Used for the whole factory and for a line's own timetable. */
function ScheduleEditor({ patterns, week, cycle, onWeek, onCycle, inheritLabel }: {
  patterns: Pattern[]; week: Partial<Record<Weekday, string>>; cycle: Cycle | null | undefined;
  onWeek: (w: Partial<Record<Weekday, string>>) => void; onCycle: (c: Cycle | null) => void; inheritLabel?: string;
}) {
  const rotating = !!cycle;
  const firstId = patterns[0] ? patterns[0].id : "";
  return (
    <div>
      <div className="mb-2 flex items-center gap-3 text-xs">
        <label className="flex items-center gap-1"><input type="radio" checked={!rotating} onChange={() => onCycle(null)} /> Same every week</label>
        <label className="flex items-center gap-1"><input type="radio" checked={rotating} onChange={() => onCycle(cycle || cyclePreset(4, 4, firstId, todayStr()))} /> Rotation (for example 4 days on, 4 days off)</label>
      </div>
      {!rotating && (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-7">
          {WEEKDAYS.map((d) => {
            const v = week[d] === undefined ? (inheritLabel !== undefined ? "__inherit" : "") : week[d] || "";
            const p = patterns.find((x) => x.id === v);
            return (
              <div key={d} className="text-xs text-gray-600">
                <div className="mb-0.5">{DAY_LABEL[d]}</div>
                <PatternSelect patterns={patterns} value={v} inherit={inheritLabel} label={DAY_LABEL[d] + " pattern"} onChange={(x) => {
                  const next = { ...week };
                  if (x === "__inherit") delete next[d]; else next[d] = x;
                  onWeek(next);
                }} />
                <div className="mt-0.5 min-h-[1rem] text-[11px] text-gray-500">{p ? summary(p) : ""}</div>
              </div>
            );
          })}
        </div>
      )}
      {rotating && cycle && (
        <div className="rounded border border-gray-200 p-3 text-xs">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label>Name <input className={cell + " w-36"} value={cycle.name || ""} placeholder="Crew A" onChange={(e) => onCycle({ ...cycle, name: e.target.value })} /></label>
            <label>First day of the cycle <input className={cell} type="date" value={cycle.anchor} onChange={(e) => onCycle({ ...cycle, anchor: e.target.value })} /></label>
            <span className="text-gray-500">Starting points:</span>
            {[[2, 2], [4, 4], [5, 2], [7, 7], [3, 4]].map(([on, off]) => (
              <button key={on + "-" + off} className={link} onClick={() => onCycle(cyclePreset(on, off, (cycle.days.find((d) => d) || firstId), cycle.anchor, cycle.name))}>{on} on {off} off</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {cycle.days.map((d, i) => (
              <div key={i} className="w-32">
                <div className="mb-0.5 text-gray-500">Day {i + 1}</div>
                <PatternSelect patterns={patterns} value={d} label={"Rotation day " + (i + 1)} onChange={(x) => onCycle({ ...cycle, days: cycle.days.map((y, j) => (j === i ? x : y)) })} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex gap-3">
            <button className={link} onClick={() => cycle.days.length < 56 && onCycle({ ...cycle, days: [...cycle.days, ""] })}>+ Add a day</button>
            <button className={link} onClick={() => cycle.days.length > 2 && onCycle({ ...cycle, days: cycle.days.slice(0, -1) })}>Remove the last day</button>
          </div>
          <div className="mt-1 text-gray-500">The cycle starts on the date above and repeats for ever. To run two crews, give one line or one factory a start date a few days later than the other.</div>
        </div>
      )}
    </div>
  );
}

/** The next four weeks as a strip: which pattern, and how many minutes, for the factory or one line. */
function Preview({ shift, lineId, from }: { shift: ShiftConfig; lineId: string; from: string }) {
  const days = useMemo(() => Array.from({ length: 28 }, (_, i) => addD(from, i)), [from]);
  return (
    <div className="grid grid-cols-7 gap-1 text-[11px]" data-testid="shift-preview">
      {days.map((d) => {
        const r = shiftFor(shift, d, lineId);
        return (
          <div key={d} className={"rounded border p-1 " + (r.working ? "border-green-200 bg-green-50" : "border-gray-200 bg-gray-50 text-gray-400")} title={d}>
            <div className="font-medium">{d.slice(8, 10)}/{d.slice(5, 7)} <span className="text-gray-400">{SHORT[WEEKDAYS[(new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7]]}</span></div>
            <div>{r.working ? (r.pattern ? r.pattern.name : "") : r.reason === "holiday" ? "Holiday" : "Off"}</div>
            {r.working && <div className="text-gray-500">{r.shiftMinutes} min{r.endMinute > 1440 ? ", to " + fromMinutes(r.endMinute - 1440) : ""}</div>}
          </div>
        );
      })}
    </div>
  );
}

export default function ShiftEditor() {
  const [shift, setShift] = useState<ShiftConfig | null>(null);
  const [starting, setStarting] = useState<ShiftConfig | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [previewLine, setPreviewLine] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [gen, setGen] = useState({ start: "06:00", end: "14:00", name: "" });

  const load = () => api<{ shift: ShiftConfig; starting: ShiftConfig }>("/shift").then((r) => { setShift(r.shift); setStarting(r.starting); setDirty(false); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); api<{ lines: Line[] }>("/config").then((c) => setLines((c.lines || []).map((l) => ({ id: l.id, name: l.name })))).catch(() => undefined); }, []);
  if (!shift) return <div className="text-sm text-gray-500">{err || "Loading"}</div>;

  const change = (next: ShiftConfig) => { setShift(next); setDirty(true); setSaved(false); setMsg(""); };
  const setPattern = (i: number, p: Pattern) => change({ ...shift, patterns: shift.patterns.map((x, j) => (j === i ? normalisePattern(p) : x)) });
  const problems = validateShift({ ...shift, patterns: shift.patterns.map(normalisePattern) });
  const used = (id: string) =>
    Object.values(shift.week).includes(id) || (shift.cycle && shift.cycle.days.includes(id)) || Object.values(shift.dayOverrides).includes(id) ||
    Object.values(shift.lineOverrides).some((lo) => (lo.week && Object.values(lo.week).includes(id)) || (lo.cycle && lo.cycle.days.includes(id)) || (lo.dayOverrides && Object.values(lo.dayOverrides).includes(id)));
  const freeId = (p: Pattern, extra: string[] = []) => { for (let n = 1; n <= 24; n++) { const id = "s" + n; if (!p.slots.some((s) => s.id === id) && !extra.includes(id)) return id; } return ""; };

  const save = async () => {
    setErr(""); setMsg("");
    try {
      await api("/shift", { method: "PUT", body: JSON.stringify({ shift }) });
      setDirty(false); setSaved(true); setMsg("Shift calendar saved. Days already recorded keep their old figures until you apply it to past days.");
      load();
    } catch (e: any) { setErr(e.message); }
  };
  const applyToPast = async () => {
    if (!window.confirm("Work the last 90 days out again with this shift calendar? Scores, roll calls and lost time are not changed; only each day's targets and efficiency figures are.")) return;
    setErr(""); setMsg("");
    try {
      const to = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
      const from = new Date(Date.now() + 2 * 3600 * 1000 - 90 * 86400000).toISOString().slice(0, 10);
      const r = await api<{ days: number; lineDays: number }>("/ext/rebuild", { method: "POST", body: JSON.stringify({ from, to }) });
      setMsg("Worked out again: " + r.lineDays + " line-days over " + r.days + " days.");
    } catch (e: any) { setErr(e.message); }
  };

  const addSlots = (i: number) => {
    const p = shift.patterns[i];
    const a = toMinutes(gen.start), b0 = toMinutes(gen.end);
    if (!Number.isFinite(a) || !Number.isFinite(b0) || a === b0) { setErr("Give the shift a start and an end time."); return; }
    setErr("");
    const b = b0 < a ? b0 + 1440 : b0;
    const slots: Slot[] = [...p.slots];
    const made: string[] = [];
    for (let t = a; t < b; t += 60) {
      const id = freeId({ ...p, slots }, made);
      if (!id) { setErr("A pattern holds at most 24 slots."); break; }
      made.push(id);
      const end = Math.min(t + 60, b);
      slots.push({ id, label: fromMinutes(t), start: fromMinutes(t), end: fromMinutes(end), minutes: end - t, shift: gen.name || undefined });
    }
    setPattern(i, { ...p, slots });
  };

  const lineName = (id: string) => (lines.find((l) => l.id === id) || { name: id }).name;
  const overrideLines = Object.keys(shift.lineOverrides);
  const setLineOverride = (id: string, lo: LineOverride | null) => {
    const next = { ...shift.lineOverrides };
    if (lo) next[id] = lo; else delete next[id];
    change({ ...shift, lineOverrides: next });
  };
  const dayRows = Object.entries(shift.dayOverrides).sort((a, b) => (a[0] < b[0] ? -1 : 1));

  return (
    <div className="mb-4 rounded border border-gray-200 bg-white p-4" data-testid="shift-editor">
      <div className="mb-1 text-sm font-semibold">Shift timetable</div>
      <div className="mb-3 text-xs text-gray-500">
        Set the hours your factory works. Build a pattern for each kind of day (a normal day, a short Friday, a Saturday, a night shift), then say which pattern each day of the week gets, or run a rotation. A slot counts for the minutes between its start and end, less any break inside it, so a half-hour slot expects half an hour's units. An end time earlier than the start means the slot runs past midnight, and a night shift belongs to the day it started. Slots keep their ids (s1 to s24) because the scores are stored against them.
      </div>
      {err && <div className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-2 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}
      {problems.length > 0 && <div className="mb-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{problems.slice(0, 3).map((p) => <div key={p}>{p}</div>)}</div>}

      <div className="mb-1 text-sm font-semibold">1. Patterns</div>
      {shift.patterns.map((p, i) => {
        const total = p.slots.reduce((a, s) => a + s.minutes, 0);
        return (
          <div key={p.id} className="mb-4 rounded border border-gray-200 p-3" data-testid={"pattern-" + p.id}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <input className={cell + " w-56 font-medium"} value={p.name} onChange={(e) => setPattern(i, { ...p, name: e.target.value })} aria-label="Pattern name" />
              <span className="text-sm text-gray-600">{total} minutes at work in {p.slots.length} slots{p.slots.length ? " (" + summary(p).split(",")[0] + ")" : ""}</span>
              <button className="ml-auto text-xs text-gray-500 hover:text-primary" onClick={() => {
                const n = shift.patterns.length + 1;
                change({ ...shift, patterns: [...shift.patterns, normalisePattern({ ...JSON.parse(JSON.stringify(p)), id: "p" + n + "-" + Math.random().toString(36).slice(2, 5), name: p.name + " copy" })] });
              }}>Copy</button>
              {shift.patterns.length > 1 && !used(p.id) && (
                <button className="text-xs text-gray-500 hover:text-red-700" onClick={() => change({ ...shift, patterns: shift.patterns.filter((_, j) => j !== i) })}>Delete pattern</button>
              )}
            </div>
            <div className="grid grid-cols-[44px_110px_110px_110px_60px_1fr] items-center gap-x-2 gap-y-1 text-xs">
              <div className="text-gray-500">Slot</div><div className="text-gray-500">Starts</div><div className="text-gray-500">Ends</div><div className="text-gray-500">Shift</div><div className="text-right text-gray-500">Minutes</div><div />
              {p.slots.map((s, k) => (
                <div key={s.id} className="contents">
                  <div className="font-medium">{s.id}</div>
                  <input className={cell} type="time" value={s.start} onChange={(e) => setPattern(i, { ...p, slots: p.slots.map((x, j) => (j === k ? { ...x, start: e.target.value, label: e.target.value } : x)) })} aria-label={s.id + " starts"} />
                  <input className={cell} type="time" value={s.end} onChange={(e) => setPattern(i, { ...p, slots: p.slots.map((x, j) => (j === k ? { ...x, end: e.target.value } : x)) })} aria-label={s.id + " ends"} />
                  <input className={cell} value={s.shift || ""} placeholder="Day" onChange={(e) => setPattern(i, { ...p, slots: p.slots.map((x, j) => (j === k ? { ...x, shift: e.target.value || undefined } : x)) })} aria-label={s.id + " shift name"} />
                  <div className="text-right tabular-nums">{s.minutes}</div>
                  <div className="text-gray-500">{toMinutes(s.end) < toMinutes(s.start) ? "ends after midnight" : ""}{k === p.slots.length - 1 && p.slots.length > 1 && <button className="ml-2 text-gray-400 hover:text-red-700" onClick={() => setPattern(i, { ...p, slots: p.slots.slice(0, -1) })}>remove last slot</button>}</div>
                </div>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-gray-600">Add hourly slots from</span>
              <input className={cell} type="time" value={gen.start} onChange={(e) => setGen({ ...gen, start: e.target.value })} aria-label="Generate from" />
              <span>to</span>
              <input className={cell} type="time" value={gen.end} onChange={(e) => setGen({ ...gen, end: e.target.value })} aria-label="Generate to" />
              <input className={cell + " w-28"} value={gen.name} placeholder="Shift name" onChange={(e) => setGen({ ...gen, name: e.target.value })} aria-label="Generate shift name" />
              <button className="rounded border border-gray-300 bg-white px-2 py-1 hover:bg-gray-50" onClick={() => addSlots(i)}>Add slots</button>
              <span className="text-gray-400">An end before the start runs past midnight (22:00 to 06:00 is a night shift).</span>
            </div>
            <div className="mt-3 text-xs font-medium text-gray-600">Breaks</div>
            {p.breaks.map((b, k) => (
              <div key={k} className="mt-1 flex items-center gap-2 text-xs">
                <input className={cell + " w-32"} value={b.label} onChange={(e) => setPattern(i, { ...p, breaks: p.breaks.map((x, j) => (j === k ? { ...x, label: e.target.value } : x)) })} aria-label="Break name" />
                <input className={cell} type="time" value={b.start} onChange={(e) => setPattern(i, { ...p, breaks: p.breaks.map((x, j) => (j === k ? { ...x, start: e.target.value } : x)) })} aria-label="Break starts" />
                <span>to</span>
                <input className={cell} type="time" value={b.end} onChange={(e) => setPattern(i, { ...p, breaks: p.breaks.map((x, j) => (j === k ? { ...x, end: e.target.value } : x)) })} aria-label="Break ends" />
                <button className="text-gray-400 hover:text-red-700" onClick={() => setPattern(i, { ...p, breaks: p.breaks.filter((_, j) => j !== k) })}>remove</button>
              </div>
            ))}
            <button className="mt-1 text-xs text-primary underline" onClick={() => setPattern(i, { ...p, breaks: [...p.breaks, { label: "Break", start: "10:00", end: "10:15" }] })}>+ Add break</button>
          </div>
        );
      })}
      <div className="mb-5 flex gap-4">
        <button className={link} onClick={() => {
          const n = shift.patterns.length + 1;
          const base = shift.patterns[0];
          change({ ...shift, patterns: [...shift.patterns, normalisePattern({ ...JSON.parse(JSON.stringify(base)), id: "p" + n + "-" + Math.random().toString(36).slice(2, 5), name: "Pattern " + n })] });
        }}>+ Add a pattern (copy of the first)</button>
        <button className={link} onClick={() => {
          const n = shift.patterns.length + 1;
          change({ ...shift, patterns: [...shift.patterns, normalisePattern({ id: "p" + n + "-" + Math.random().toString(36).slice(2, 5), name: "Night shift " + n, breaks: [{ label: "Meal", start: "01:00", end: "01:30" }], slots: [] })] });
        }}>+ Add an empty pattern</button>
      </div>

      <div className="mb-1 text-sm font-semibold">2. When the factory works</div>
      <div className="mb-5">
        <ScheduleEditor patterns={shift.patterns} week={shift.week} cycle={shift.cycle} onWeek={(w) => change({ ...shift, week: { mon: "", tue: "", wed: "", thu: "", fri: "", sat: "", sun: "", ...w } })} onCycle={(c) => change({ ...shift, cycle: c })} />
      </div>

      <div className="mb-1 text-sm font-semibold">3. Lines with their own timetable</div>
      <div className="mb-2 text-xs text-gray-500">A line that works different hours (a night line, a crew on a rotation, a Saturday line) gets its own timetable. Lines you do not list follow the factory.</div>
      {overrideLines.map((id) => {
        const lo = shift.lineOverrides[id] || {};
        return (
          <div key={id} className="mb-3 rounded border border-gray-200 p-3" data-testid={"line-override-" + id}>
            <div className="mb-2 flex items-center gap-2 text-sm font-medium">{lineName(id)}<button className="ml-auto text-xs font-normal text-gray-500 hover:text-red-700" onClick={() => setLineOverride(id, null)}>Back to the factory timetable</button></div>
            <ScheduleEditor patterns={shift.patterns} week={lo.week || {}} cycle={lo.cycle} inheritLabel="Same as the factory"
              onWeek={(w) => setLineOverride(id, { ...lo, week: w, cycle: null })}
              onCycle={(c) => setLineOverride(id, { ...lo, cycle: c })} />
          </div>
        );
      })}
      <div className="mb-5 flex items-center gap-2 text-xs">
        <select className={cell} value="" onChange={(e) => { if (e.target.value) setLineOverride(e.target.value, { week: {}, cycle: null }); }} aria-label="Add a line timetable">
          <option value="">+ Give a line its own timetable</option>
          {lines.filter((l) => !shift.lineOverrides[l.id]).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </div>

      <div className="mb-1 text-sm font-semibold">4. One-off days</div>
      <div className="mb-2 text-xs text-gray-500">Work a Saturday, take a bridge day off, or run a short day. These beat the week and the holidays. Public holidays and shutdowns are listed further down under non-working dates.</div>
      {dayRows.map(([day, id]) => (
        <div key={day} className="mb-1 flex items-center gap-2 text-xs">
          <input className={cell} type="date" value={day} onChange={(e) => { const next = { ...shift.dayOverrides }; delete next[day]; if (e.target.value) next[e.target.value] = id; change({ ...shift, dayOverrides: next }); }} aria-label="One-off day" />
          <div className="w-56"><PatternSelect patterns={shift.patterns} value={id} label="One-off pattern" onChange={(v) => change({ ...shift, dayOverrides: { ...shift.dayOverrides, [day]: v } })} /></div>
          <button className="text-gray-400 hover:text-red-700" onClick={() => { const next = { ...shift.dayOverrides }; delete next[day]; change({ ...shift, dayOverrides: next }); }}>remove</button>
        </div>
      ))}
      <button className="mb-5 text-xs text-primary underline" onClick={() => { const d = addD(todayStr(), 7); change({ ...shift, dayOverrides: { ...shift.dayOverrides, [d]: shift.patterns[0] ? shift.patterns[0].id : "" } }); }}>+ Add a one-off day</button>

      <div className="mb-1 text-sm font-semibold">5. Check: the next four weeks</div>
      <div className="mb-2 flex items-center gap-2 text-xs">
        <select className={cell} value={previewLine} onChange={(e) => setPreviewLine(e.target.value)} aria-label="Preview for">
          <option value="">The factory</option>
          {lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        <span className="text-gray-500">Shows what the saved and unsaved settings above give for each day.</span>
      </div>
      <div className="mb-5"><Preview shift={shift} lineId={previewLine} from={todayStr()} /></div>

      <div className="flex flex-wrap items-center gap-2">
        <button className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-40" disabled={!dirty || problems.length > 0} onClick={save}>Save shift calendar</button>
        <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50" disabled={!starting} onClick={() => { if (starting && window.confirm("Replace the patterns and the week with the starting timetable (Monday to Thursday 510 minutes, Friday 345)? Holidays are kept.")) change({ ...starting, holidays: shift.holidays }); }}>Reset to the starting pattern</button>
        <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40" disabled={dirty} onClick={applyToPast} title={dirty ? "Save first" : ""}>Apply to the last 90 days</button>
        {saved && <span className="text-xs text-green-700">Saved</span>}
      </div>
    </div>
  );
}
