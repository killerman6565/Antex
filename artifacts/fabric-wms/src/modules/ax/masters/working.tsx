import { useState } from "react";
import { addDays, daysBetween, saToday, shiftOf } from "@workspace/production-calc/antex";
import { Btn, Field, Notice, inputCls, useLoad } from "@/components/erp";
import { axApi, send } from "../shared";
import type { Lookups } from "../types";
import { Est, useSaver } from "./common";

// Working time: the hours each department works, and the days the factory is closed, short or open extra. Planning, uptime, speeds and job cost all use it.
type Day = { day: string; kind: "closed" | "short" | "extra"; minutes: number | null; note: string };
type ShiftRow = { start: string; end: string; breakMin: number; days: number[] };
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const box = "rounded-xl border border-gray-200 bg-white p-3 shadow-sm";
const nice = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-ZA", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
const hhmm = (m: number) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(Math.round(m % 60)).padStart(2, "0");

export default function WorkingTime({ lk, reloadLk }: { lk: Lookups; reloadLk: () => void }) {
  const [year, setYear] = useState(Number(saToday().slice(0, 4)));
  const { data, err, reload } = useLoad<Day[]>(() => axApi("/calendar?year=" + year), [year]);
  const [f, setF] = useState({ from: "", to: "", kind: "closed", minutes: "", note: "" });
  const s = useSaver();
  const save = () => s.run(async () => {
    if (!f.from) throw new Error("Choose the first day.");
    await axApi("/calendar", send("PUT", { from: f.from, to: f.to || f.from, kind: f.kind, minutes: f.minutes === "" ? null : Number(f.minutes), note: f.note.trim() }));
    setF({ from: "", to: "", kind: "closed", minutes: "", note: "" }); reload();
  });
  const remove = (from: string, to: string) => s.run(async () => { await axApi("/calendar?from=" + from + "&to=" + to, send("DELETE")); reload(); });
  // consecutive days of the same sort show as one line, so a shutdown is one row and not thirty
  const groups: (Day & { to: string })[] = [];
  for (const d of data || []) { const g = groups[groups.length - 1]; if (g && g.kind === d.kind && g.note === d.note && g.minutes === d.minutes && addDays(g.to, 1) === d.day) g.to = d.day; else groups.push({ ...d, to: d.day }); }
  const special = new Map((data || []).map((d) => [d.day, d]));
  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">Planning, promised dates, uptime, speeds and job cost only count time that is worked. Change it here once and every screen follows.</p>
      <section aria-label="Shifts">
        <h2 className="mb-2 text-sm font-semibold">Shifts for each department</h2>
        <div className="grid gap-3 lg:grid-cols-2">{lk.departments.map((d) => <DeptShifts key={d.key + JSON.stringify(d)} d={d} onSaved={reloadLk} />)}</div>
      </section>
      <section aria-label="Closed days" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-2 text-sm font-semibold">Holidays, shutdown and other days</h2>
          <Btn kind="plain" type="button" aria-label="Year before" onClick={() => setYear(year - 1)}>‹</Btn><span className="text-sm font-semibold tabular-nums">{year}</span><Btn kind="plain" type="button" aria-label="Next year" onClick={() => setYear(year + 1)}>›</Btn>
        </div>
        <Notice>{err || s.err}</Notice>
        <div className={box + " grid gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto] lg:items-end"}>
          <Field label="First day"><input type="date" className={inputCls} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="Last day (for a shutdown)"><input type="date" className={inputCls} value={f.to} min={f.from} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          <Field label="What"><select className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="closed">Closed</option><option value="short">Short day</option><option value="extra">Worked (a holiday or weekend)</option></select></Field>
          <Field label="Minutes worked"><input className={inputCls} inputMode="numeric" disabled={f.kind === "closed"} placeholder={f.kind === "extra" ? "Normal day" : f.kind === "short" ? "e.g. 300" : ""} value={f.kind === "closed" ? "" : f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></Field>
          <Field label="Note"><input className={inputCls} placeholder="Shutdown, stocktake..." value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <Btn type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn>
        </div>
        {!data ? <p className="text-sm text-gray-500" role="status">Loading...</p> : groups.length === 0 ? <p className="text-sm text-gray-500">No special days in {year} yet. Add the public holidays and the shutdown.</p> : (
          <ul className={box + " divide-y divide-gray-100 !p-0"}>{groups.map((g) => (
            <li key={g.day} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5 text-sm">
              <span className="w-56 tabular-nums">{g.to === g.day ? nice(g.day) : nice(g.day) + " to " + nice(g.to) + " (" + (daysBetween(g.day, g.to) + 1) + " days)"}</span>
              <span className={"rounded px-1.5 py-0.5 text-xs font-semibold " + (g.kind === "closed" ? "bg-gray-200 text-gray-800" : g.kind === "short" ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900")}>{g.kind === "closed" ? "Closed" : g.kind === "short" ? "Short, " + g.minutes + " min" : "Worked"}</span>
              <span className="text-gray-600">{g.note}</span>
              <Btn kind="plain" type="button" className="ml-auto" disabled={s.busy} onClick={() => remove(g.day, g.to)} aria-label={"Remove " + nice(g.day)}>Remove</Btn>
            </li>))}
          </ul>
        )}
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
          {MONTHS.map((name, m) => {
            const first = year + "-" + String(m + 1).padStart(2, "0") + "-01", lead = (new Date(first + "T00:00:00Z").getUTCDay() + 6) % 7;
            const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
            return (
              <div key={name} className={box}>
                <div className="mb-1 text-xs font-semibold">{name}</div>
                <div className="grid grid-cols-7 gap-px text-center text-[11px]">
                  {WEEK.map((w) => <span key={w} className="text-gray-400">{w[0]}</span>)}
                  {Array.from({ length: lead }, (_, i) => <span key={"x" + i} />)}
                  {Array.from({ length: days }, (_, i) => {
                    const day = addDays(first, i), sp = special.get(day), weekend = (lead + i) % 7 > 4;
                    const cls = sp ? (sp.kind === "closed" ? "bg-gray-700 text-white" : sp.kind === "short" ? "bg-amber-300 text-amber-950" : "bg-emerald-300 text-emerald-950") : weekend ? "text-gray-400" : "text-gray-800";
                    return <button key={day} type="button" title={nice(day) + (sp ? ": " + sp.kind + (sp.note ? ", " + sp.note : "") : "")} aria-label={nice(day) + (sp ? ", " + sp.kind : "")} className={"rounded py-0.5 hover:ring-1 hover:ring-primary " + cls} onClick={() => setF({ ...f, from: day, to: day })}>{i + 1}</button>;
                  })}
                </div>
              </div>);
          })}
        </div>
        <p className="text-xs text-gray-500">Dark is closed, amber is a short day, green is a day worked that is normally off. Click a day to fill in the form above. Public holidays for 2027 are already loaded; change one to Worked if the factory runs that day.</p>
      </section>
    </div>
  );
}

function DeptShifts({ d, onSaved }: { d: Lookups["departments"][number]; onSaved: () => void }) {
  const set = d.shifts && d.shifts.length ? d.shifts : null;
  const [rows, setRows] = useState<ShiftRow[] | null>(set ? set.map((x) => ({ start: x.start, end: x.end, breakMin: x.breakMin || 0, days: x.days })) : null);
  const s = useSaver(); const [ok, setOk] = useState(false);
  const change = (i: number, p: Partial<ShiftRow>) => { setOk(false); setRows(rows!.map((r, k) => (k === i ? { ...r, ...p } : r))); };
  const start = () => { // begin from what is worked out now, so saving without changes changes nothing
    const a = d.dayStart || "07:00", [h, m] = a.split(":").map(Number);
    setRows([{ start: a, end: hhmm(h * 60 + m + d.minutesPerDay), breakMin: 0, days: Array.from({ length: d.workDays }, (_, i) => i + 1) }]); setOk(false);
  };
  const save = (value: ShiftRow[] | null) => s.run(async () => { await axApi("/departments/" + d.key, send("PUT", { shifts: value })); setOk(true); onSaved(); });
  return (
    <div className={box}>
      <div className="mb-2 flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{d.name}</h3>
        {!set && <span className="text-xs text-gray-600">{d.minutesPerDay} min from {d.dayStart}, {d.workDays} days a week<Est title="Worked out from a cost sheet, not from shift times. Set the real shifts." /></span>}
      </div>
      <Notice>{s.err}</Notice>
      {rows === null ? <Btn kind="plain" type="button" onClick={start}>Set the shift times</Btn> : (
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="rounded border border-gray-200 p-2">
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-xs text-gray-500">Starts<input type="time" className={inputCls + " !w-28"} value={r.start} onChange={(e) => change(i, { start: e.target.value })} /></label>
                <label className="text-xs text-gray-500">Ends<input type="time" className={inputCls + " !w-28"} value={r.end} onChange={(e) => change(i, { end: e.target.value })} /></label>
                <label className="text-xs text-gray-500">Unpaid break (min)<input className={inputCls + " !w-20"} inputMode="numeric" value={r.breakMin} onChange={(e) => change(i, { breakMin: Number(e.target.value) || 0 })} /></label>
                <span className="pb-2 text-xs text-gray-600">{Math.round(shiftOf(r).minutes)} min worked{r.end <= r.start ? ", ends the next morning" : ""}</span>
                <Btn kind="plain" type="button" className="ml-auto" onClick={() => { setOk(false); setRows(rows.filter((_, k) => k !== i)); }} aria-label={"Remove shift " + (i + 1) + " of " + d.name}>Remove</Btn>
              </div>
              <div className="mt-1 flex flex-wrap gap-2 text-xs">{WEEK.map((w, k) => <label key={w} className="flex items-center gap-1"><input type="checkbox" checked={r.days.includes(k + 1)} onChange={(e) => change(i, { days: e.target.checked ? [...r.days, k + 1].sort() : r.days.filter((x) => x !== k + 1) })} />{w}</label>)}</div>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {rows.length < 4 && <Btn kind="plain" type="button" onClick={() => { setOk(false); setRows([...rows, { start: rows[rows.length - 1]?.end || "14:00", end: "22:00", breakMin: 0, days: [1, 2, 3, 4, 5] }]); }}>Add a shift</Btn>}
            <Btn type="button" disabled={s.busy} onClick={() => save(rows.length ? rows : null)}>{s.busy ? "Saving..." : ok ? "Saved" : "Save shifts"}</Btn>
          </div>
        </div>
      )}
    </div>
  );
}
