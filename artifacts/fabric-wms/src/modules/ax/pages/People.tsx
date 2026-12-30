import { useState } from "react";
import { Link } from "wouter";
import { useConfirm } from "@/components/confirm";
import { PageHead, Btn, Card, Notice, Field, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send, useLookups, useQueryParam, todaySA, dueDay } from "../shared";
import { Advanced, useMode } from "../mode";
import { Tip } from "../platform/Tip";
import BadgeSheet from "../care/BadgeSheet";

// People. Basic: the list with clock numbers and PIN reset. Advanced: who is in today, skills by machine group, the shift roster.
const TABS: [string, string][] = [["", "People"], ["attendance", "Who is in"], ["skills", "Skills"], ["roster", "Roster"]];
type Person = { clock: string; name: string; dept: string; shift: string; role: string; active: boolean; hasPin: boolean };

export default function People({ tab = "" }: { tab?: string }) {
  const { mode } = useMode(); const t = TABS.some((x) => x[0] === tab) ? tab : "";
  return (
    <div className="space-y-4">
      <PageHead title="People" sub="Clock numbers and PINs, and in Advanced who is in, who can run what and who works which shift." />
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="People">
        {TABS.filter((x) => mode === "advanced" || x[0] === "").map(([k, l]) => <Link key={k} href={"/people" + (k ? "/" + k : "")} role="tab" aria-selected={t === k} className={"inline-flex min-h-[44px] pointer-coarse:min-h-12 items-center rounded-md border px-3 text-sm font-medium " + (t === k ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}>{l}</Link>)}
      </div>
      {t === "" && <List />}
      {t !== "" && <Advanced otherwise={<Notice>This part is in Advanced mode. Use the Basic and Advanced switch in the top bar (or under More on a phone).</Notice>}>
        {t === "attendance" && <Attendance />}{t === "skills" && <Skills />}{t === "roster" && <Roster />}
      </Advanced>}
    </div>
  );
}

function DeptSelect({ value, onChange, all = true }: { value: string; onChange: (v: string) => void; all?: boolean }) {
  const { lookups } = useLookups();
  return <Field label="Department"><select className={inputCls + " max-w-xs"} value={value} onChange={(e) => onChange(e.target.value)}>{all && <option value="">All departments</option>}{lookups?.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></Field>;
}

function List() {
  const [dept, setDept] = useQueryParam("dept"); const [q, setQ] = useQueryParam("q"); const [msg, setMsg] = useState(""); const [bad, setBad] = useState(""); const [busy, setBusy] = useState(""); const { ask: sure, dialog } = useConfirm();
  const { data, err, reload } = useLoad<Person[]>(() => axApi("/people?dept=" + dept), [dept]);
  const [badges, setBadges] = useState<string[] | null>(null);
  const rows = (data || []).filter((p) => p.active && (!q || (p.name + " " + p.clock).toLowerCase().includes(q.toLowerCase())));
  const reset = async (p: Person) => {
    if (!(await sure({ title: "Reset the PIN for " + p.name + "?", body: "They choose a new one the next time they log in on a tablet.", confirm: "Reset PIN", cancel: "Keep PIN" }))) return;
    setBusy(p.clock); setMsg(""); setBad("");
    try { await axApi("/people/" + encodeURIComponent(p.clock), send("PUT", { resetPin: true })); setMsg("PIN reset for " + p.name + "."); reload(); } catch (e: any) { setBad(e.message); } finally { setBusy(""); }
  };
  if (badges) return <BadgeSheet clocks={badges} onClose={() => setBadges(null)} />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">{dialog}<DeptSelect value={dept} onChange={setDept} /><Field label="Find by name or clock number"><input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Btn kind="plain" className="min-h-[44px] pointer-coarse:min-h-12" disabled={!rows.length || rows.length > 200} onClick={() => setBadges(rows.map((p) => p.clock))}>Sign-in badges ({rows.length})</Btn></div>
      {msg && <Notice kind="ok">{msg}</Notice>}{(bad || err) && <Notice>{bad || err}</Notice>}
      {!data ? <p className="text-sm text-gray-600" role="status">Loading...</p> : (
        <Table head={["Clock no.", "Name", "Department", "Shift", "PIN", ""]} empty="Nobody matches.">
          {rows.map((p) => <tr key={p.clock}><td className="font-mono">{p.clock}</td><td>{p.name}</td><td>{p.dept || "-"}</td><td>{p.shift || "-"}</td><td>{p.hasPin ? "Set" : "Not set yet"}</td>
            <td><Btn kind="plain" className="min-h-[44px] pointer-coarse:min-h-12" disabled={busy === p.clock || !p.hasPin} onClick={() => reset(p)}>Reset PIN</Btn></td></tr>)}
        </Table>
      )}
      <p className="text-xs text-gray-600">People with no department are set up under Settings, People.</p>
    </div>
  );
}

// ---------------------------------------------------------------- who is in
type Att = { day: string; calendar: { kind: string; note: string } | null; people: { clock: string; name: string; dept: string; rosterShift: string; off: boolean; status: string | null; note: string }[]; counts: Record<string, number>; statuses: string[] };
const WORD: Record<string, string> = { present: "In", late: "Late", absent: "Absent", sick: "Sick", leave: "Leave", training: "Training" };
function Attendance() {
  const [day, setDay] = useState(todaySA()); const [dept, setDept] = useState(""); const [bad, setBad] = useState("");
  const { data, err, reload } = useLoad<Att>(() => axApi("/hr/attendance?day=" + day + "&dept=" + dept), [day, dept]);
  const mark = async (clock: string, status: string) => { setBad(""); try { await axApi("/hr/attendance", send("PUT", { day, marks: [{ clock, status }] })); reload(); } catch (e: any) { setBad(e.message); } };
  const all = async () => { setBad(""); try { await axApi("/hr/attendance/all-present", send("POST", { day, dept })); reload(); } catch (e: any) { setBad(e.message); } };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3"><Field label="Day"><input type="date" className={inputCls} value={day} onChange={(e) => setDay(e.target.value || todaySA())} /></Field><DeptSelect value={dept} onChange={setDept} /><Btn onClick={all}>Everyone rostered is in</Btn></div>
      {(bad || err) && <Notice>{bad || err}</Notice>}
      {data?.calendar && <Notice kind="ok">{dueDay(day)} is marked {data.calendar.kind}{data.calendar.note ? ": " + data.calendar.note : ""}.</Notice>}
      {!data ? <p className="text-sm text-gray-600" role="status">Loading...</p> : (
        <>
          <p className="text-sm text-gray-700">{Object.entries(data.counts).filter(([, n]) => n).map(([k, n]) => (WORD[k] || k) + " " + n).join(", ") || "Nobody listed."}</p>
          <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white shadow-sm">
            {data.people.map((p) => (
              <li key={p.clock} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <div className="min-w-[12rem] flex-1"><div className="font-medium">{p.name}</div><div className="text-xs text-gray-600">{p.clock} {p.dept ? ", " + p.dept : ""}, {p.off ? "off today" : p.rosterShift || "no shift set"}</div></div>
                <div className="flex flex-wrap gap-1" role="group" aria-label={"Attendance for " + p.name}>
                  {data.statuses.map((s) => <button key={s} type="button" aria-pressed={p.status === s} onClick={() => mark(p.clock, p.status === s ? "" : s)} className={"min-h-[48px] min-w-[56px] rounded-md border px-2 text-sm font-medium " + (p.status === s ? (s === "present" ? "border-green-700 bg-green-700 text-white" : "border-amber-700 bg-amber-700 text-white") : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50")}>{WORD[s] || s}</button>)}
                </div>
              </li>))}
            {data.people.length === 0 && <li className="px-3 py-4 text-sm text-gray-600">Nobody in this department.</li>}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- skills
type SkillData = { skills: { id: number; name: string; dept: string }[]; people: { clock: string; name: string; dept: string; levels: Record<number, number>; dates: Record<number, string | null> }[]; coverage: { skillId: number; can: number; names: string[] }[]; levels: string[] };
function Skills() {
  const { lookups } = useLookups(); const [dept, setDept] = useState(""); const [bad, setBad] = useState(""); const [msg, setMsg] = useState("");
  const d = dept || lookups?.departments[0]?.key || "";
  const { data, err, reload } = useLoad<SkillData>(() => (d ? axApi("/hr/skills?dept=" + d) : Promise.reject(new Error("Loading..."))), [d]);
  const set = async (clock: string, skillId: number, level: number) => { setBad(""); try { await axApi("/hr/skills-level", send("PUT", { clock, skillId, level })); reload(); } catch (e: any) { setBad(e.message); } };
  const seed = async () => { setBad(""); setMsg(""); try { const r: any = await axApi("/hr/skills/from-machines", send("POST", { dept: d })); setMsg(r.added + " skills added from the machine groups."); reload(); } catch (e: any) { setBad(e.message); } };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3"><DeptSelect value={d} onChange={setDept} all={false} /><Btn kind="plain" onClick={seed}>Add skills from this department's machine groups</Btn></div>
      <p className="text-sm text-gray-700">Set how well each person can run each kind of machine. <Tip text="0 cannot do it, 1 learning, 2 works alone, 3 can set up, 4 can train others. When someone below 2 is put on a machine, the tablet warns the supervisor." /> Under two people at level 2 or more is a risk.</p>
      {msg && <Notice kind="ok">{msg}</Notice>}{(bad || (err && err !== "Loading...")) && <Notice>{bad || err}</Notice>}
      {!data ? <p className="text-sm text-gray-600" role="status">Loading...</p> : data.skills.length === 0 ? <Card><p className="text-sm text-gray-600">No skills yet for this department. Press the button above to start from its machine groups.</p></Card> : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full text-sm"><thead><tr className="bg-gray-50 text-left"><th className="p-2">Person</th>{data.skills.map((s) => <th key={s.id} className="p-2">{s.name}</th>)}</tr></thead>
            <tbody>{data.people.map((p) => <tr key={p.clock} className="border-t border-gray-100"><td className="p-2">{p.name}<div className="text-xs text-gray-600">{p.clock}</div></td>
              {data.skills.map((s) => <td key={s.id} className="p-1"><select aria-label={p.name + ": " + s.name} title={p.dates[s.id] ? "Last changed " + dueDay(p.dates[s.id]!) : ""} className="min-h-[44px] pointer-coarse:min-h-12 w-full rounded border border-gray-300 bg-white px-1" value={p.levels[s.id] || 0} onChange={(e) => set(p.clock, s.id, Number(e.target.value))}>{data.levels.map((l, i) => <option key={i} value={i}>{i} {l}</option>)}</select></td>)}</tr>)}
              <tr className="border-t-2 border-gray-200 bg-gray-50"><td className="p-2 font-medium">Can work alone</td>{data.coverage.map((c) => <td key={c.skillId} className={"p-2 " + (c.can < 2 ? "font-semibold text-red-700" : "")} title={c.names.join(", ")}>{c.can}{c.can < 2 ? " (risk)" : ""}</td>)}</tr></tbody></table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- roster
type Roster = { from: string; days: { day: string; calendar: { kind: string } | null }[]; shifts: string[]; people: { clock: string; name: string; dept: string; cells: { shift: string; own: boolean }[] }[] };
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
function Roster() {
  const [from, setFrom] = useState(todaySA()); const [dept, setDept] = useState(""); const [bad, setBad] = useState(""); const [msg, setMsg] = useState("");
  const { data, err, reload } = useLoad<Roster>(() => axApi("/hr/roster?from=" + from + "&dept=" + dept), [from, dept]);
  const set = async (clock: string, day: string, shift: string) => { setBad(""); try { await axApi("/hr/roster", send("PUT", { clock, day, shift })); reload(); } catch (e: any) { setBad(e.message); } };
  const copy = async () => { if (!data) return; setBad(""); setMsg(""); try { const r: any = await axApi("/hr/roster/copy", send("POST", { from: data.from, to: addDays(data.from, 7), dept })); setMsg(r.copied + " changes copied to next week."); } catch (e: any) { setBad(e.message); } };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3"><DeptSelect value={dept} onChange={setDept} />
        <Btn kind="plain" onClick={() => setFrom(addDays(data?.from || from, -7))}>Last week</Btn><Btn kind="plain" onClick={() => setFrom(addDays(data?.from || from, 7))}>Next week</Btn><Btn kind="plain" onClick={copy}>Copy changes to next week</Btn></div>
      <p className="text-sm text-gray-700">Week of {data ? dueDay(data.from) : ""}. Everyone follows the shift on their record unless you change a day here.</p>
      {msg && <Notice kind="ok">{msg}</Notice>}{(bad || err) && <Notice>{bad || err}</Notice>}
      {!data ? <p className="text-sm text-gray-600" role="status">Loading...</p> : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
          <table className="w-full text-sm"><thead><tr className="bg-gray-50 text-left"><th className="p-2">Person</th>{data.days.map((d) => <th key={d.day} className="p-2">{new Date(d.day + "T00:00:00Z").toLocaleDateString("en-ZA", { weekday: "short", day: "2-digit", timeZone: "UTC" })}{d.calendar ? " (" + d.calendar.kind + ")" : ""}</th>)}</tr></thead>
            <tbody>{data.people.map((p) => <tr key={p.clock} className="border-t border-gray-100"><td className="p-2">{p.name}<div className="text-xs text-gray-600">{p.clock}</div></td>
              {p.cells.map((c, i) => <td key={i} className="p-1"><select aria-label={p.name + " on " + data.days[i].day} className={"min-h-[44px] pointer-coarse:min-h-12 w-full rounded border px-1 " + (c.own ? "border-gray-200 text-gray-600" : "border-primary font-medium")} value={c.shift} onChange={(e) => set(p.clock, data.days[i].day, e.target.value === "" ? "" : e.target.value)}>{data.shifts.map((s) => <option key={s} value={s}>{s}</option>)}{!data.shifts.includes(c.shift) && <option value={c.shift}>{c.shift || "-"}</option>}</select></td>)}</tr>)}</tbody></table>
        </div>
      )}
    </div>
  );
}
