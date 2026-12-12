import { useState } from "react";
import { Link } from "wouter";
import { Btn, Card, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send, fmtDateTime, fmtRand } from "../shared";
import { Advanced } from "../mode";
import { MachineSelect, isoOf, localNow, mins } from "./common";

export type Breakdown = { id: number; machine: string; failureMode: string; description: string; reportedBy: string; fixedBy: string; startedAt: string; endedAt: string | null; rootCause: string; action: string; cost: number | null; markedDown: boolean; status: "open" | "closed"; minutes: number; partsCost: number; parts: { id: number; name: string; qty: number }[] };
type Spare = { id: number; code: string; name: string; onHand: number; unitCost: number | null };
type Part = { spareId: string; qty: string };

/** Parts used on a repair: pick from the spares list (stock goes down) and say how many. */
function PartsEditor({ parts, onChange }: { parts: Part[]; onChange: (p: Part[]) => void }) {
  const { data: spares } = useLoad<Spare[]>(() => axApi("/care/spares"), []);
  return (
    <div className="sm:col-span-2">
      <div className="mb-0.5 text-xs font-medium text-gray-500">Parts used</div>
      {parts.map((p, i) => (
        <div key={i} className="mb-1 flex gap-2">
          <select aria-label="Spare part" className={inputCls} value={p.spareId} onChange={(e) => onChange(parts.map((x, j) => (j === i ? { ...x, spareId: e.target.value } : x)))}><option value="">Choose a spare</option>{(spares || []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.onHand} on hand)</option>)}</select>
          <input aria-label="Quantity" type="number" min="1" className={inputCls + " !w-24"} value={p.qty} onChange={(e) => onChange(parts.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
          <Btn kind="plain" type="button" onClick={() => onChange(parts.filter((_, j) => j !== i))}>Remove</Btn>
        </div>
      ))}
      <Btn kind="plain" type="button" onClick={() => onChange([...parts, { spareId: "", qty: "1" }])}>Add a part</Btn>
    </div>
  );
}
const partsOut = (parts: Part[]) => parts.filter((p) => p.spareId).map((p) => ({ spareId: Number(p.spareId), qty: Number(p.qty) }));

function LogForm({ onDone }: { onDone: () => void }) {
  const [machine, setMachine] = useState(""); const [mode, setMode] = useState(""); const [desc, setDesc] = useState(""); const [by, setBy] = useState(""); const [start, setStart] = useState(localNow()); const [end, setEnd] = useState(""); const [down, setDown] = useState(true);
  const [root, setRoot] = useState(""); const [cost, setCost] = useState(""); const [parts, setParts] = useState<Part[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const { data: modes } = useLoad<{ id: number; name: string }[]>(() => axApi("/care/failure-modes" + (machine ? "?machine=" + encodeURIComponent(machine) : "")), [machine]);
  const save = async () => {
    setBusy(true); setErr("");
    try {
      await axApi("/care/breakdowns", send("POST", { machine, failureMode: mode, description: desc, fixedBy: by, startedAt: isoOf(start), endedAt: isoOf(end), markDown: down && !end, rootCause: root, cost: cost === "" ? undefined : Number(cost), parts: partsOut(parts) }));
      setMachine(""); setMode(""); setDesc(""); setBy(""); setStart(localNow()); setEnd(""); setRoot(""); setCost(""); setParts([]); onDone();
    } catch (e: any) { setErr(e.message || "Could not save."); } finally { setBusy(false); }
  };
  return (
    <Card title="Log a breakdown">
      <Notice>{err}</Notice>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <MachineSelect id="bd-machine" value={machine} onChange={(v) => { setMachine(v); setMode(""); }} />
        <Field label="What failed"><select className={inputCls} value={mode} onChange={(e) => setMode(e.target.value)} required><option value="">{machine ? "Choose what failed" : "Choose a machine first"}</option>{(modes || []).map((m) => <option key={m.id} value={m.name}>{m.name}</option>)}</select></Field>
        <Field label="Fixed by (who)"><input className={inputCls} value={by} maxLength={80} onChange={(e) => setBy(e.target.value)} /></Field>
        <Field label="Started"><input type="datetime-local" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} required /></Field>
        <Field label="Ended (leave empty if still broken)"><input type="datetime-local" className={inputCls} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        <Field label="What happened"><input className={inputCls} value={desc} maxLength={400} onChange={(e) => setDesc(e.target.value)} /></Field>
        {!end && <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-3"><input type="checkbox" checked={down} onChange={(e) => setDown(e.target.checked)} />Mark the machine down, so the planner gives it no work until it is repaired</label>}
        <Advanced>
          <Field label="Root cause"><input className={inputCls} value={root} maxLength={300} onChange={(e) => setRoot(e.target.value)} /></Field>
          <Field label="Cost of labour or outside work (rand, optional)"><input type="number" min="0" step="0.01" className={inputCls} value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
          <PartsEditor parts={parts} onChange={setParts} />
        </Advanced>
        <div className="sm:col-span-2 lg:col-span-3"><Btn disabled={busy || !machine || !mode}>{busy ? "Saving..." : "Save breakdown"}</Btn></div>
      </form>
    </Card>
  );
}

function CloseForm({ b, onDone }: { b: Breakdown; onDone: () => void }) {
  const [by, setBy] = useState(""); const [root, setRoot] = useState(""); const [cost, setCost] = useState(""); const [parts, setParts] = useState<Part[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const close = async () => { setBusy(true); setErr(""); try { await axApi("/care/breakdowns/" + b.id + "/close", send("POST", { fixedBy: by, rootCause: root, cost: cost === "" ? undefined : Number(cost), parts: partsOut(parts) })); onDone(); } catch (e: any) { setErr(e.message || "Could not close it."); } finally { setBusy(false); } };
  return (
    <div className="mt-2 rounded border border-gray-200 bg-gray-50 p-3"><Notice>{err}</Notice>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Fixed by (who)"><input className={inputCls} value={by} maxLength={80} onChange={(e) => setBy(e.target.value)} /></Field>
        <Advanced><Field label="Root cause"><input className={inputCls} value={root} maxLength={300} onChange={(e) => setRoot(e.target.value)} /></Field><Field label="Cost (rand, optional)"><input type="number" min="0" step="0.01" className={inputCls} value={cost} onChange={(e) => setCost(e.target.value)} /></Field><PartsEditor parts={parts} onChange={setParts} /></Advanced>
      </div>
      <div className="mt-2"><Btn disabled={busy} onClick={() => void close()}>{busy ? "Saving..." : "Repaired: close it" + (b.markedDown ? " and mark the machine working" : "")}</Btn></div>
    </div>
  );
}

export function BreakdownTable({ rows, reload, showMachine = true }: { rows: Breakdown[]; reload: () => void; showMachine?: boolean }) {
  const [closing, setClosing] = useState<number | null>(null);
  return (
    <Table head={[...(showMachine ? ["Machine"] : []), "What failed", "Started", "Down for", "Status", "Fixed by", "Parts and cost", ""]} empty="No breakdowns logged.">
      {rows.map((b) => (
        <tr key={b.id} className="border-t border-gray-100 align-top">
          {showMachine && <td className="p-2 font-medium"><Link href={"/care/machine?machine=" + encodeURIComponent(b.machine)} className="text-primary underline">{b.machine}</Link></td>}
          <td className="p-2">{b.failureMode}{b.description && <div className="text-xs text-gray-500">{b.description}</div>}{b.rootCause && <div className="text-xs text-gray-500">Cause: {b.rootCause}</div>}</td>
          <td className="p-2 whitespace-nowrap">{fmtDateTime(b.startedAt)}</td>
          <td className="p-2 whitespace-nowrap">{mins(b.minutes)}</td>
          <td className="p-2">{b.status === "open" ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">▲ Open{b.markedDown ? ", machine down" : ""}</span> : <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">Closed</span>}</td>
          <td className="p-2">{b.fixedBy}</td>
          <td className="p-2 text-xs">{b.parts.map((p) => p.qty + " x " + p.name).join(", ")}{(b.partsCost > 0 || b.cost) ? <div>{fmtRand(b.partsCost + Number(b.cost || 0))}</div> : null}</td>
          <td className="p-2">{b.status === "open" && <Btn kind="plain" onClick={() => setClosing(closing === b.id ? null : b.id)}>{closing === b.id ? "Cancel" : "Close"}</Btn>}{closing === b.id && <CloseForm b={b} onDone={() => { setClosing(null); reload(); }} />}</td>
        </tr>
      ))}
    </Table>
  );
}

export default function Breakdowns() {
  const { data, err, reload } = useLoad<Breakdown[]>(() => axApi("/care/breakdowns?limit=100"), []);
  const open = (data || []).filter((b) => b.status === "open");
  return (
    <div className="space-y-4">
      <LogForm onDone={reload} />
      {open.length > 0 && <Card title={open.length + " open now"}><BreakdownTable rows={open} reload={reload} /></Card>}
      <Card title="History"><Notice>{err}</Notice>{!data && !err ? <div className="text-sm text-gray-500" role="status">Loading...</div> : <BreakdownTable rows={(data || []).filter((b) => b.status === "closed")} reload={reload} />}</Card>
    </div>
  );
}
