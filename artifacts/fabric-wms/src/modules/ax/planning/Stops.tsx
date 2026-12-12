import { useState } from "react";
import { Btn, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send, fmtDateTime } from "../shared";
import { isoOf, localNow } from "../care/common";
import type { BMachine } from "./axis";

// Planned stops: a service, a shutdown or any time a machine is not available. The board draws them as grey tiles and the planner works around them.
type Block = { id: number; machine: string; startsAt: string; endsAt: string; kind: string; note: string; dept: string };
const KIND: Record<string, string> = { service: "Service", shutdown: "Shutdown", other: "Other" };

export default function Stops({ machines, dept, canEdit, onChange }: { machines: BMachine[]; dept: string; canEdit: boolean; onChange: () => void }) {
  const { data, err, reload } = useLoad<Block[]>(() => axApi("/care/blocks"), []);
  const [machine, setMachine] = useState(""); const [from, setFrom] = useState(localNow(24 * 60)); const [to, setTo] = useState(localNow(24 * 60 + 120)); const [kind, setKind] = useState("service"); const [note, setNote] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setMsg(""); try { await fn(); reload(); onChange(); } catch (e: any) { setMsg(e.message || "Could not save."); } finally { setBusy(false); } };
  const rows = (data || []).filter((b) => !dept || b.dept === dept);
  return (
    <div>
      <Notice>{err || msg}</Notice>
      {canEdit && <form className="mb-3 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void act(async () => { await axApi("/care/blocks", send("POST", { machine, startsAt: isoOf(from), endsAt: isoOf(to), kind, note })); setNote(""); }); }}>
        <Field label="Machine"><select className={inputCls} value={machine} onChange={(e) => setMachine(e.target.value)} required><option value="">Choose a machine</option>{machines.filter((m) => m.kind !== "packing").map((m) => <option key={m.code} value={m.code}>{m.code}</option>)}</select></Field>
        <Field label="Not available from"><input type="datetime-local" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} required /></Field>
        <Field label="Until"><input type="datetime-local" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} required /></Field>
        <Field label="Kind"><select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Note"><input className={inputCls} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
        <Btn disabled={busy || !machine}>Add planned stop</Btn>
      </form>}
      <Table head={["Machine", "Kind", "From", "Until", "Note", ""]} empty={data ? "No planned stops coming up." : "Loading..."}>
        {rows.map((b) => <tr key={b.id} className="border-t border-gray-100"><td className="p-2 font-medium">{b.machine}</td><td className="p-2">{KIND[b.kind] || b.kind}</td><td className="p-2 whitespace-nowrap">{fmtDateTime(b.startsAt)}</td><td className="p-2 whitespace-nowrap">{fmtDateTime(b.endsAt)}</td><td className="p-2">{b.note}</td><td className="p-2">{canEdit && <Btn kind="plain" disabled={busy} onClick={() => void act(() => axApi("/care/blocks/" + b.id, send("DELETE")))}>Remove</Btn>}</td></tr>)}
      </Table>
    </div>
  );
}
