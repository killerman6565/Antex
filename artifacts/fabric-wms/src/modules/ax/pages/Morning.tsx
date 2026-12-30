import { useState } from "react";
import { Link, useLocation } from "wouter";
import { PageHead, Btn, Notice } from "@/components/erp";
import { usePerms } from "@/lib/permissions";
import { axApi, send, useLookups, usePoll, useQueryParam, DeptButtons, dueDay, fmtDateTime } from "../shared";
import DraftPreview from "../planning/DraftPreview";
import { Line, Question, LINE_BTN } from "./parts";

// The supervisor's morning, one department at a time: what is late and why, which machines have nothing next, who is not here,
// what broke or is on hold, and what changes over today. Every line has one button that takes you to where it is fixed.
type Data = { dept: string; day: string; lateCount: number; riskCount: number; queued: number; marked: boolean; rostered: number; wholeFactory: boolean;
  late: { id: number; no: string; customer: string; due: string | null; machine: string; late: boolean; why: string; fix: string; href: string }[];
  idleNext: { machine: string; name: string; job: string | null; ends: string | null; drafted: boolean; href: string }[];
  away: { clock: string; name: string; status: string | null }[];
  broken: { id: number; machine: string; what: string; since: string }[]; downNoRecord: string[];
  holds: { id: number; kind: string; what: string; reason: string }[]; calls: { id: number; kind: string; machine: string; raisedAt: string; answered: boolean }[];
  changeovers: { machine: string; id: number; no: string; product: string; from: string; start: string; minutes: number | null; going: boolean }[] };
const WORD: Record<string, string> = { absent: "Absent", sick: "Sick", leave: "Leave", training: "Training" };
const BTN = LINE_BTN;
const plural = (n: number, one: string, many = one + "s") => n + " " + (n === 1 ? one : many);

export default function Morning() {
  const { lookups, deptName } = useLookups(); const { can } = usePerms(); const [, go] = useLocation();
  const [param, setParam] = useQueryParam("dept");
  const dept = param || (() => { try { return localStorage.getItem("ax.morning.dept") || ""; } catch { return ""; } })() || lookups?.departments[0]?.key || "";
  const setDept = (d: string) => { try { localStorage.setItem("ax.morning.dept", d); } catch { /* private mode */ } setParam(d); };
  const { data, err, reload } = usePoll<Data | null>(() => (dept ? axApi<Data>("/shift/morning?dept=" + encodeURIComponent(dept)) : Promise.resolve(null)), 60000, [dept]);
  const [preview, setPreview] = useState(false); const [all, setAll] = useState(false); const [bad, setBad] = useState("");
  const d = data && data.dept === dept ? data : null;
  const act = async (f: () => Promise<unknown>) => { setBad(""); try { await f(); reload(); } catch (e: any) { setBad(e.message || "That did not save."); } };
  const present = (clock: string) => act(() => axApi("/hr/attendance", send("PUT", { day: d!.day, marks: [{ clock, status: "present" }] })));
  const idle = d ? (all ? d.idleNext : d.idleNext.slice(0, 6)) : [];
  return (
    <div className="space-y-4">
      <PageHead title="Morning check" sub="What to sort out before the day gets going.">
        {d && can("ax.plan") && <Btn disabled={!d.queued} onClick={() => setPreview(true)} title={d.queued ? "See what it would do first" : "Every job is already on a machine"}>Draft the plan{d.queued ? " (" + d.queued + ")" : ""}</Btn>}
      </PageHead>
      {lookups && <DeptButtons allLabel="" value={dept} onChange={(x) => { setDept(x); setAll(false); }} departments={lookups.departments} />}
      {(err || bad) && <Notice>{bad || err}</Notice>}
      {preview && <DraftPreview dept={dept} deptName={deptName(dept)} onClose={() => setPreview(false)} onMake={async () => { await axApi("/plan/draft", send("POST", { dept })); go("/planning?dept=" + encodeURIComponent(dept)); }} />}
      {!d ? <p className="text-sm text-gray-600" role="status">Loading...</p> : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Question title="1. Late and why" tone={d.lateCount ? "bad" : d.riskCount ? "warn" : "good"} answer={d.lateCount || d.riskCount ? [d.lateCount && plural(d.lateCount, "job") + " late", d.riskCount && d.riskCount + " at risk"].filter(Boolean).join(", ") + "." : "Nothing is late."} lines={<>
            {d.late.map((j) => <Line key={j.id} action={<Link href={j.href} className={BTN}>{j.fix}</Link>}><b>{j.no}</b> {j.customer}{j.due ? ", due " + dueDay(j.due) : ""}{!j.late && " (at risk)"}<div className={j.late ? "text-red-700" : "text-amber-800"}>{j.why}</div></Line>)}
          </>} />
          <Question title="2. Machines with nothing next" tone={d.idleNext.length ? "warn" : "good"} answer={d.idleNext.length ? plural(d.idleNext.length, "machine has", "machines have") + " nothing lined up." : "Every machine has its next job."} lines={<>
            {idle.map((m) => <Line key={m.machine} action={<Link href={m.href} className={BTN}>Give it a job</Link>}><b>{m.machine}</b> {m.job ? "finishes " + (m.ends ? fmtDateTime(m.ends) : "soon") : "is idle now"}{m.drafted ? " (a job is drafted, not approved)" : ""}</Line>)}
            {d.idleNext.length > 6 && <li className="py-2"><Btn kind="plain" onClick={() => setAll(!all)}>{all ? "Show fewer" : "Show all " + d.idleNext.length}</Btn></li>}
          </>} />
          <Question title="3. Who is not here" tone={!d.marked ? "warn" : d.away.length ? "warn" : "good"} answer={!d.marked ? "Attendance is not marked yet today." : d.away.length ? plural(d.away.length, "person", "people") + " of " + d.rostered + " not in." : "Everyone is in."} lines={<>
            {d.wholeFactory && <li className="py-2 text-xs text-gray-600">Nobody has a department yet (Settings, People), so this is the whole factory.</li>}
            {!d.marked && can("ax.plan") && <Line action={<button type="button" className={BTN} onClick={() => act(() => axApi("/hr/attendance/all-present", send("POST", { day: d.day, dept: d.wholeFactory ? "" : dept })))}>Everyone rostered is in</button>}>Mark everyone in, then change the ones who are not.</Line>}
            {d.marked && d.away.map((p) => <Line key={p.clock} action={can("ax.plan") ? <button type="button" className={BTN} onClick={() => present(p.clock)}>Is in</button> : null}><b>{p.name}</b> {p.status ? WORD[p.status] || p.status : "not marked"}</Line>)}
          </>} />
          <Question title="4. Broken or on hold" tone={d.broken.length || d.downNoRecord.length ? "bad" : d.holds.length || d.calls.length ? "warn" : "good"} answer={d.broken.length + d.downNoRecord.length + d.holds.length + d.calls.length ? [d.broken.length + d.downNoRecord.length && plural(d.broken.length + d.downNoRecord.length, "machine") + " down", d.holds.length && plural(d.holds.length, "hold"), d.calls.length && plural(d.calls.length, "call") + " open"].filter(Boolean).join(", ") + "." : "Nothing is broken or held."} lines={<>
            {d.broken.map((b) => <Line key={"b" + b.id} action={<Link href="/care" className={BTN}>Open the breakdown</Link>}><b>{b.machine}</b> {b.what}, since {fmtDateTime(b.since)}</Line>)}
            {d.downNoRecord.map((c) => <Line key={"d" + c} action={<Link href="/care" className={BTN}>Open care</Link>}><b>{c}</b> is marked down</Line>)}
            {d.holds.map((h) => <Line key={"h" + h.id} action={<Link href="/quality" className={BTN}>Open quality</Link>}><b>{h.kind === "job" ? h.what : "A " + h.kind}</b> on hold: {h.reason}</Line>)}
            {d.calls.map((c) => <Line key={"c" + c.id} action={<Link href="/care/calls" className={BTN}>Open calls</Link>}><b>{c.machine || "Floor"}</b> {c.kind} call, {fmtDateTime(c.raisedAt)}{c.answered ? ", answered" : ", nobody has answered"}</Line>)}
          </>} />
          <Question title="5. Changes over today" tone={d.changeovers.length ? "warn" : "good"} answer={d.changeovers.length ? plural(d.changeovers.length, "changeover") + " to get ready for." : "No machine changes over today."} lines={<>
            {d.changeovers.map((c) => <Line key={c.machine} action={<Link href={"/planning/job/" + c.id} className={BTN}>Set-up sheet</Link>}><b>{c.machine}</b> {c.going ? "is being changed now to " + c.product : c.from + " to " + c.product}<div className="text-gray-600">{c.no}{c.minutes ? ", about " + c.minutes + " min" : ""}{c.going ? "" : ", " + fmtDateTime(c.start)}</div></Line>)}
          </>} />
        </div>
      )}
    </div>
  );
}
