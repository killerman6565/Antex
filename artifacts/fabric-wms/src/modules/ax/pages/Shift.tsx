import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { PageHead, Btn, Card, Notice, Field, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send, useLookups, usePoll, Stat, fmtM, fmtRand, fmtNum, fmtKg, fmtDateTime, todaySA, dueDay } from "../shared";
import { Advanced, useMode } from "../mode";
import { Tip } from "../platform/Tip";

// Shift report (Basic: the day's numbers fill in by themselves, add a note, sign off) and the daily huddle board (Advanced: yesterday, today, blockers, actions with owners).
type Figures = { day: string; dept: string; shift?: string; from?: string; to?: string; failed?: string[]; outputM: number | null; uptimePct: number | null; target: number | null; stops: { reason: string; minutes: number; count: number }[]; stopMin: number | null; stopCost: number | null; rejectKg: number | null; reworkKg: number | null; rejectCount: number | null; wasteKg: number | null; finished: { no: string; product: string; metres: number }[]; carriedOver: { no: string; product: string; metres: number; producedM: number }[]; calls: number | null };
type Saved = { id: number; day: string; dept: string; note: string; data: Figures; signedBy: string; signedAt: string };

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" });
const read = (n: number | null | undefined, show: (n: number) => string) => (n === null || n === undefined ? "Could not be read" : show(n));
const TABS: [string, string][] = [["", "Shift report"], ["huddle", "Huddle board"], ["saved", "Saved reports"]];

export default function Shift({ tab = "" }: { tab?: string }) {
  const { mode } = useMode();
  const t = TABS.some((x) => x[0] === tab) ? tab : "";
  return (
    <div className="space-y-4">
      <PageHead title="Shift report and huddle" sub="End of shift in a few taps, and the numbers for the morning stand-up." />
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Shift">
        {TABS.filter((x) => mode === "advanced" || x[0] !== "huddle").map(([k, l]) => <Link key={k} href={"/shift" + (k ? "/" + k : "")} role="tab" aria-selected={t === k} className={"inline-flex min-h-[44px] pointer-coarse:min-h-12 items-center rounded-md border px-3 text-sm font-medium " + (t === k ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}>{l}</Link>)}
      </div>
      {t === "" && <Report />}
      {t === "saved" && <SavedList />}
      {t === "huddle" && <Advanced otherwise={<Notice>The huddle board is in Advanced mode. Use the Basic and Advanced switch in the top bar (or under More on a phone).</Notice>}><Huddle /></Advanced>}
    </div>
  );
}

function Report() {
  const { lookups } = useLookups(); const [dept, setDept] = useState(""); const [day, setDay] = useState(todaySA()); const [shift, setShift] = useState("day");
  const [note, setNote] = useState(""); const [who, setWho] = useState(() => localStorage.getItem("ax.supervisor") || ""); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [bad, setBad] = useState("");
  const d = dept || lookups?.departments[0]?.key || "";
  const { data, err, reload } = useLoad<Figures>(() => (d ? axApi("/shift/auto?dept=" + d + "&date=" + day + "&shift=" + shift) : Promise.reject(new Error("Loading..."))), [d, day, shift]);
  const sign = async () => {
    setBusy(true); setBad(""); setMsg("");
    try { localStorage.setItem("ax.supervisor", who); await axApi("/shift/reports", send("POST", { dept: d, day, shift, note, supervisor: who })); setMsg("Report signed off and saved."); setNote(""); }
    catch (e: any) { setBad(e.message || "The report was not saved."); } finally { setBusy(false); }
  };
  return (
    <>
      <Card>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Department"><select className={inputCls} value={d} onChange={(e) => setDept(e.target.value)}>{lookups?.departments.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></Field>
          <Field label="Day"><input type="date" className={inputCls} value={day} max={todaySA()} onChange={(e) => setDay(e.target.value || todaySA())} /></Field>
          <Field label="Shift"><select className={inputCls} value={shift} onChange={(e) => setShift(e.target.value)}><option value="day">Day</option><option value="night">Night</option></select></Field>
          <div className="flex items-end"><Btn kind="plain" onClick={reload}>Refresh the numbers</Btn></div>
        </div>
      </Card>
      {err && err !== "Loading..." && <Notice>{err}</Notice>}
      {!data ? <p className="text-sm text-gray-600" role="status">Loading...</p> : (
        <>
          {data.from && data.to && <p className="text-sm text-gray-600">{shift === "day" ? "Day" : "Night"} shift, {hhmm(data.from)} to {hhmm(data.to)}.</p>}
          {data.failed && data.failed.length > 0 && <Notice>Could not be read: {data.failed.join(", ")}. The report cannot be signed until the numbers come through.</Notice>}
          <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
            <Stat label="Output" value={read(data.outputM, fmtM)} />
            <Stat label={<>Uptime <Tip text="The share of planned time the machines ran. Target is shown underneath." /></>} value={data.uptimePct === null ? "Cannot say" : data.uptimePct + "%"} sub={data.target ? "target " + data.target + "%" : undefined} tone={data.uptimePct === null || !data.target ? undefined : data.uptimePct >= data.target ? "good" : data.uptimePct >= data.target - 10 ? "warn" : "bad"} />
            <Stat label="Time lost" value={read(data.stopMin, (n) => n + " min")} sub={data.stopCost === null ? undefined : fmtRand(data.stopCost)} />
            <Stat label="Rejects" value={read(data.rejectKg, fmtKg)} sub={data.reworkKg ? fmtKg(data.reworkKg) + " reworked" : undefined} />
            <Stat label="Waste" value={read(data.wasteKg, fmtKg)} />
            <Stat label="Calls raised" value={read(data.calls, String)} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Stops by reason"><Table head={["Reason", "Minutes", "Times"]} empty="No stops recorded.">{data.stops.map((s) => <tr key={s.reason}><td>{s.reason}</td><td>{fmtNum(s.minutes)}</td><td>{s.count}</td></tr>)}</Table></Card>
            <Card title="Jobs finished"><Table head={["Job", "Product", "Metres"]} empty="None finished.">{data.finished.map((j) => <tr key={j.no}><td>{j.no}</td><td>{j.product}</td><td>{fmtM(j.metres)}</td></tr>)}</Table></Card>
            <Card title="Carried over to the next shift"><Table head={["Job", "Product", "Made of"]} empty="Nothing carried over.">{data.carriedOver.map((j) => <tr key={j.no}><td>{j.no}</td><td>{j.product}</td><td>{fmtNum(j.producedM)} of {fmtM(j.metres)}</td></tr>)}</Table></Card>
          </div>
        </>
      )}
      <Card title="Supervisor note and sign-off">
        <Field label="Note for the next shift"><textarea className={inputCls + " h-24"} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What went wrong, what the next shift must know" /></Field>
        <div className="mt-3 grid gap-3 sm:grid-cols-3"><Field label="Your name"><input className={inputCls} value={who} onChange={(e) => setWho(e.target.value)} /></Field>
          <div className="flex items-end sm:col-span-2"><Btn disabled={busy || !who.trim() || !data || !!data.failed?.length} onClick={sign}>{busy ? "Saving..." : "Sign off and save"}</Btn></div></div>
        <p className="mt-2 text-xs text-gray-600">A signed report keeps the numbers as they are now and cannot be changed.</p>
        {msg && <Notice kind="ok">{msg}</Notice>}{bad && <Notice>{bad}</Notice>}
      </Card>
    </>
  );
}

function SavedList() {
  const { lookups } = useLookups(); const [dept, setDept] = useState("");
  const { data, err } = useLoad<Saved[]>(() => axApi("/shift/reports?dept=" + dept), [dept]);
  return (
    <div className="space-y-3">
      <Field label="Department"><select className={inputCls + " max-w-xs"} value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All</option>{lookups?.departments.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></Field>
      {err && <Notice>{err}</Notice>}
      {!data ? <p className="text-sm text-gray-600" role="status">Loading...</p> : data.length === 0 ? <Card><p className="text-sm text-gray-600">No signed reports yet.</p></Card> : (
        <ul className="space-y-2">{data.map((r) => (
          <li key={r.id} className="rounded-xl border border-gray-200 bg-white shadow-sm p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-medium">{dueDay(r.day)} {r.data.shift === "night" ? "night" : "day"} shift, {lookups?.departments.find((x) => x.key === r.dept)?.name || r.dept}</span><span className="text-xs text-gray-600">Signed by {r.signedBy}, {fmtDateTime(r.signedAt)}</span></div>
            <p className="mt-1 text-sm">{fmtM(r.data.outputM)} made, uptime {r.data.uptimePct ?? "-"}%, {r.data.stopMin} min lost, rejects {fmtKg(r.data.rejectKg)}, {r.data.finished.length} job{r.data.finished.length === 1 ? "" : "s"} finished, {r.data.carriedOver.length} carried over{r.data.calls !== null ? ", " + r.data.calls + " calls" : ""}.</p>
            {r.note && <p className="mt-1 whitespace-pre-wrap rounded bg-gray-50 p-2 text-sm">{r.note}</p>}
          </li>))}</ul>
      )}
    </div>
  );
}

type Huddle = { today: string; yesterdayDay: string; yesterday: { dept: string; name: string; outputM: number; uptimePct: number | null; target: number | null; rejectKg: number; topStop: string }[]; plan: { dept: string; name: string; jobs: number; metres: number }[]; blockers: { kind: string; text: string }[]; actions: { id: number; text: string; owner: string; dept: string; due: string | null; status: "open" | "done" }[] };

function Huddle() {
  const { data, err, reload } = usePoll<Huddle>(() => axApi("/shift/huddle"), 60000, []);
  const [big, setBig] = useState(false); const box = useRef<HTMLDivElement>(null);
  const [f, setF] = useState({ text: "", owner: "", due: "" }); const [bad, setBad] = useState(""); const [busy, setBusy] = useState(false);
  const full = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void box.current?.requestFullscreen?.().catch(() => undefined); setBig((b) => !b); };
  const add = async () => { setBusy(true); setBad(""); try { await axApi("/shift/actions", send("POST", f)); setF({ text: "", owner: "", due: "" }); reload(); } catch (e: any) { setBad(e.message); } finally { setBusy(false); } };
  const done = async (id: number, undo: boolean) => { try { await axApi("/shift/actions/" + id + "/done", send("POST", { undo })); reload(); } catch (e: any) { setBad(e.message); } };
  useEffect(() => { const f = () => { if (!document.fullscreenElement) setBig(false); }; document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); }, []); // Esc leaves full screen: the board follows
  const sz = big ? "text-2xl" : "text-sm";
  return (
    <div ref={box} className={"space-y-4 " + (big ? "h-screen overflow-y-auto bg-gray-50 p-6 [&_td]:!text-2xl [&_th]:!text-xl [&_div.border-b]:!text-2xl" : "")}>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-gray-600">Ten minutes: yesterday's numbers, today's plan, what is in the way. Refreshes every minute.</p><Btn kind="plain" onClick={full}>{big ? "Leave full screen" : "Full screen for the TV"}</Btn></div>
      {err && <Notice>{err}</Notice>}{bad && <Notice>{bad}</Notice>}
      {!data ? <p className="text-sm text-gray-600" role="status">Loading...</p> : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={"Yesterday (" + dueDay(data.yesterdayDay) + ")"}><div className={sz}><Table head={["Department", "Made", "Uptime", "Rejects", "Biggest stop"]}>{data.yesterday.map((y) => (
              <tr key={y.dept}><td>{y.name}</td><td>{fmtM(y.outputM)}</td><td className={y.uptimePct !== null && y.target ? (y.uptimePct >= y.target ? "text-green-700" : "text-red-700") : ""}>{y.uptimePct === null ? "-" : y.uptimePct + "%" + (y.target && y.uptimePct >= y.target ? " (on target)" : " (below target)")}</td><td>{fmtKg(y.rejectKg)}</td><td>{y.topStop || "-"}</td></tr>))}</Table></div></Card>
            <Card title={"Today's plan (" + dueDay(data.today) + ")"}><div className={sz}><Table head={["Department", "Jobs", "Metres"]}>{data.plan.map((p) => <tr key={p.dept}><td>{p.name}</td><td>{p.jobs}</td><td>{fmtM(p.metres)}</td></tr>)}</Table></div></Card>
          </div>
          <Card title="Blockers">{data.blockers.length === 0 ? <p className={sz + " text-green-800"}>Nothing in the way.</p> : <ul className={"space-y-1 " + sz}>{data.blockers.map((b, i) => <li key={i}><span className="mr-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">{b.kind}</span>{b.text}</li>)}</ul>}</Card>
          <Card title="Actions">
            <ul className={"divide-y divide-gray-100 " + sz}>{data.actions.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 py-1.5"><button type="button" onClick={() => done(a.id, a.status === "done")} className="min-h-[44px] pointer-coarse:min-h-12 min-w-[44px] rounded border border-gray-300 text-lg" aria-label={a.status === "done" ? "Mark as not done: " + a.text : "Mark as done: " + a.text}>{a.status === "done" ? "✓" : ""}</button>
                <span className={a.status === "done" ? "text-gray-500 line-through" : ""}>{a.text}</span><span className="text-gray-600">{a.owner ? "Owner: " + a.owner : "No owner"}{a.due ? ", due " + dueDay(a.due) : ""}</span></li>))}
              {data.actions.length === 0 && <li className="py-2 text-gray-600">No actions yet.</li>}</ul>
            {!big && (
              <div className="mt-3 grid gap-2 sm:grid-cols-4"><Field label="New action" className="sm:col-span-2"><input className={inputCls} value={f.text} maxLength={300} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
                <Field label="Owner"><input className={inputCls} value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} /></Field>
                <Field label="Due"><input type="date" className={inputCls} value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></Field>
                <div><Btn disabled={busy || !f.text.trim()} onClick={add}>Add action</Btn></div></div>)}
          </Card>
        </>
      )}
    </div>
  );
}
