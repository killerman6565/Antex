import { useState } from "react";
import { Btn, Card, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send, fmtDateTime, fmtDay } from "../shared";
import { Advanced, useMode } from "../mode";
import { MachineSelect, isoOf, localNow } from "./common";

export type Service = { id: number; machine: string; name: string; basis: "days" | "hours"; every: number; lastDoneAt: string | null; used: number; left: number; dueOn: string | null; state: "ok" | "soon" | "overdue" };
const STATE = { ok: ["bg-green-100 text-green-800", "OK"], soon: ["bg-amber-100 text-amber-900", "▲ Due soon"], overdue: ["bg-red-100 text-red-800", "■ Overdue"] } as const;

function AddService({ onDone }: { onDone: () => void }) {
  const { mode } = useMode(); const { data: lookups } = useLoad<{ machines: { code: string; grp: string; dept: string; kind: string }[] }>(() => axApi("/lookups"), []);
  const [machine, setMachine] = useState(""); const [group, setGroup] = useState(""); const [name, setName] = useState(""); const [basis, setBasis] = useState("days"); const [every, setEvery] = useState("30"); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const groups = [...new Set((lookups?.machines || []).filter((m) => m.kind !== "packing").map((m) => m.grp))].sort();
  const save = async () => {
    setBusy(true); setErr("");
    try {
      const machines = group ? (lookups?.machines || []).filter((m) => m.grp === group && m.kind !== "packing").map((m) => m.code) : undefined;
      await axApi("/care/services", send("POST", { ...(machines ? { machines } : { machine }), name, basis: mode === "advanced" ? basis : "days", every: Number(every) }));
      setName(""); onDone();
    } catch (e: any) { setErr(e.message || "Could not save."); } finally { setBusy(false); }
  };
  return (
    <Card title="Add a planned service">
      <Notice>{err}</Notice>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <MachineSelect id="sv-machine" value={machine} onChange={(v) => { setMachine(v); setGroup(""); }} />
        <Advanced><Field label="Or every machine of one type"><select className={inputCls} value={group} onChange={(e) => { setGroup(e.target.value); setMachine(""); }}><option value="">One machine only</option>{groups.map((g) => <option key={g} value={g}>{g}</option>)}</select></Field></Advanced>
        <Field label="Service"><input className={inputCls} value={name} maxLength={80} placeholder="Grease and check" onChange={(e) => setName(e.target.value)} required /></Field>
        <Advanced><Field label="Counted in"><select className={inputCls} value={basis} onChange={(e) => setBasis(e.target.value)}><option value="days">Calendar days</option><option value="hours">Running hours</option></select></Field></Advanced>
        <Field label={mode === "advanced" && basis === "hours" ? "Every (running hours)" : "Every (days)"}><input type="number" min="1" className={inputCls} value={every} onChange={(e) => setEvery(e.target.value)} required /></Field>
        <div className="sm:col-span-2 lg:col-span-5"><Btn disabled={busy || (!machine && !group) || !name}>{busy ? "Saving..." : "Add service"}</Btn></div>
      </form>
    </Card>
  );
}

function PlanIt({ s, onDone }: { s: Service; onDone: () => void }) {
  const [from, setFrom] = useState(localNow(24 * 60)); const [to, setTo] = useState(localNow(24 * 60 + 120)); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setErr(""); try { await axApi("/care/blocks", send("POST", { machine: s.machine, startsAt: isoOf(from), endsAt: isoOf(to), kind: "service", serviceId: s.id, note: s.name })); onDone(); } catch (e: any) { setErr(e.message || "Could not plan it."); } finally { setBusy(false); } };
  return (
    <div className="mt-1 rounded border border-gray-200 bg-gray-50 p-2 text-xs"><Notice>{err}</Notice>
      <div className="flex flex-wrap items-end gap-2"><Field label="Machine unavailable from"><input type="datetime-local" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="Until"><input type="datetime-local" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></Field><Btn disabled={busy} onClick={() => void go()}>Put on the planning board</Btn></div></div>
  );
}

export default function Services() {
  const { data, err, reload } = useLoad<Service[]>(() => axApi("/care/services"), []);
  const [signing, setSigning] = useState<number | null>(null); const [planning, setPlanning] = useState<number | null>(null); const [by, setBy] = useState(""); const [note, setNote] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const log = useLoad<{ id: number; machine: string; name: string; doneAt: string; doneBy: string; note: string }[]>(() => axApi("/care/services/log"), []);
  const done = async (s: Service) => { setBusy(true); setMsg(""); try { await axApi("/care/services/" + s.id + "/done", send("POST", { by, note })); setSigning(null); setBy(""); setNote(""); reload(); log.reload(); } catch (e: any) { setMsg(e.message || "Could not save."); } finally { setBusy(false); } };
  const rows = [...(data || [])].sort((a, b) => ["overdue", "soon", "ok"].indexOf(a.state) - ["overdue", "soon", "ok"].indexOf(b.state) || a.machine.localeCompare(b.machine));
  return (
    <div className="space-y-4">
      <AddService onDone={reload} />
      <Card title="Planned services"><Notice>{err || msg}</Notice>
        <Table head={["Machine", "Service", "Every", "Used", "Next due", "State", ""]} empty={data ? "No services set up yet. Add one above." : "Loading..."}>
          {rows.map((s) => (
            <tr key={s.id} className="border-t border-gray-100 align-top">
              <td className="p-2 font-medium">{s.machine}</td><td className="p-2">{s.name}</td>
              <td className="p-2">{s.every} {s.basis === "hours" ? "running hours" : "days"}</td>
              <td className="p-2 whitespace-nowrap">{s.used} {s.basis === "hours" ? "h" : "days"}{s.lastDoneAt && <div className="text-xs text-gray-500">last done {fmtDay(s.lastDoneAt)}</div>}</td>
              <td className="p-2 whitespace-nowrap">{s.basis === "days" ? (s.dueOn ? fmtDay(s.dueOn + "T12:00:00+02:00") : "") : s.left > 0 ? "in " + s.left + " running h" : "now"}</td>
              <td className="p-2"><span className={"rounded-full px-2 py-0.5 text-xs font-medium " + STATE[s.state][0]}>{STATE[s.state][1]}</span></td>
              <td className="p-2">
                {signing === s.id ? (
                  <div className="flex flex-wrap items-end gap-2"><Field label="Done by (sign with your name)"><input autoFocus className={inputCls} value={by} maxLength={80} onChange={(e) => setBy(e.target.value)} /></Field><Field label="Note"><input className={inputCls} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field><Btn disabled={busy || !by.trim()} onClick={() => void done(s)}>Sign off</Btn><Btn kind="plain" onClick={() => setSigning(null)}>Cancel</Btn></div>
                ) : <div className="flex gap-2"><Btn kind={s.state === "ok" ? "plain" : "primary"} onClick={() => { setSigning(s.id); setMsg(""); }}>Done and sign</Btn><Advanced><Btn kind="plain" onClick={() => setPlanning(planning === s.id ? null : s.id)}>Plan it</Btn></Advanced></div>}
                {planning === s.id && <PlanIt s={s} onDone={() => { setPlanning(null); setMsg(""); }} />}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="Done recently"><Table head={["Machine", "Service", "Done", "Signed by", "Note"]} empty="Nothing signed off yet.">{(log.data || []).slice(0, 15).map((l) => <tr key={l.id} className="border-t border-gray-100"><td className="p-2 font-medium">{l.machine}</td><td className="p-2">{l.name}</td><td className="p-2 whitespace-nowrap">{fmtDateTime(l.doneAt)}</td><td className="p-2">{l.doneBy}</td><td className="p-2 text-gray-600">{l.note}</td></tr>)}</Table></Card>
    </div>
  );
}
