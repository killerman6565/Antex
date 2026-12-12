import { useEffect, useState } from "react";
import { plmApi, send, rootApi } from "@/lib/erpApi";
import { Btn, Card, Notice, inputCls, useLoad } from "@/components/erp";

// The operation bulletin of a style: every operation with its standard seconds and the machine type it needs. The sum is the style's SMV; the same list tells a line which machines and skills it needs.
type Op = { id?: number; name: string; operationId: string; machineTypeId: string; seconds: number | string; skillLevel: number; instruction: string; photoPath: string; source?: string; operatorsAbleToDoIt?: number | null; onlyOne?: boolean };
type Bul = { style: { smv: number | null; smvSource: string }; operations: Op[]; totalSeconds: number; smvFromBulletin: number; machinesNeeded: { typeId: string; name: string; operations: number; minutes: number; usable: number; owned: number }[] };

export default function Bulletin({ styleId, onSaved }: { styleId: string; onSaved?: () => void }) {
  const d = useLoad<Bul>(() => plmApi("/styles/" + styleId + "/operations"), [styleId]);
  const lib = useLoad<any>(() => rootApi("/ref"), []);
  const [ops, setOps] = useState<Op[]>([]); const [dirty, setDirty] = useState(false); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  useEffect(() => { if (d.data) { setOps(d.data.operations.map((o) => ({ ...o }))); setDirty(false); } }, [d.data]);
  const types: { id: string; name: string }[] = lib.data ? lib.data.machineTypes : [];
  const library: { id: string; name: string; machineTypeId: string }[] = lib.data ? lib.data.operations : [];
  const set = (i: number, p: Partial<Op>) => { setOps((a) => a.map((o, j) => (j === i ? { ...o, ...p } : o))); setDirty(true); };
  const move = (i: number, dir: -1 | 1) => { setOps((a) => { const b = a.slice(); const t = b[i + dir]; if (!t) return a; b[i + dir] = b[i]; b[i] = t; return b; }); setDirty(true); };
  const total = ops.reduce((a, o) => a + (Number(o.seconds) || 0), 0);
  const run = async (fn: () => Promise<any>, ok: string) => { setErr(""); setMsg(""); try { await fn(); setMsg(ok); d.reload(); onSaved && onSaved(); } catch (e: any) { setErr(e.message || "Could not save"); } };
  const save = () => run(() => plmApi("/styles/" + styleId + "/operations", send("PUT", { operations: ops.map((o) => ({ ...o, seconds: Number(o.seconds) || 0 })) })), "Saved. The style's SMV is now the sum of these operations.");
  const addFromLibrary = (id: string) => { const l = library.find((x) => x.id === id); if (!l) return; setOps((a) => [...a, { name: l.name, operationId: l.id, machineTypeId: l.machineTypeId || "", seconds: 30, skillLevel: 3, instruction: "", photoPath: "" }]); setDirty(true); };
  return (
    <div data-testid="bulletin">
      <Card title="Operations of this style">
        <p className="mb-2 text-xs text-gray-600">Each operation with its standard time and the machine it needs. The total is the style's SMV, used by costing, line targets and efficiency. Line balancing, machines for the next style and the skills a line needs read this list.</p>
        {err && <Notice>{err}</Notice>}{msg && <Notice kind="ok">{msg}</Notice>}
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <span data-testid="bulletin-smv" className="rounded bg-gray-100 px-2 py-1">SMV from this list: <b>{(total / 60).toFixed(2)}</b> min</span>
          {d.data && d.data.style.smv !== null && <span className="text-xs text-gray-600">On the style now: {d.data.style.smv} ({d.data.style.smvSource || "typed"})</span>}
          {ops.length === 0 && <Btn kind="plain" onClick={() => run(() => plmApi("/styles/" + styleId + "/operations/from-benchmark", send("POST", {})), "Copied from the garment type's benchmark. Edit what is different about this style.")} data-testid="bulletin-copy">Start from the garment type's benchmark</Btn>}
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[56rem] text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="p-1 w-8">#</th><th className="p-1">Operation</th><th className="p-1">Machine</th><th className="p-1 w-24">Seconds</th><th className="p-1 w-24">Skill level</th><th className="p-1">Who can do it</th><th className="p-1">Work instruction</th><th /></tr></thead><tbody>
          {ops.map((o, i) => (
            <tr key={i} className="border-t border-gray-100 align-top" data-testid="bulletin-row">
              <td className="p-1 text-xs text-gray-500">{i + 1}</td>
              <td className="p-1"><input className={inputCls} value={o.name} onChange={(e) => set(i, { name: e.target.value })} aria-label={"Operation " + (i + 1)} /></td>
              <td className="p-1"><select className={inputCls} value={o.machineTypeId} onChange={(e) => set(i, { machineTypeId: e.target.value })} aria-label={"Machine " + (i + 1)}><option value="">By hand</option>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></td>
              <td className="p-1"><input className={inputCls} type="number" min={0} value={o.seconds} onChange={(e) => set(i, { seconds: e.target.value })} aria-label={"Seconds " + (i + 1)} /></td>
              <td className="p-1"><select className={inputCls} value={o.skillLevel} onChange={(e) => set(i, { skillLevel: Number(e.target.value) })} aria-label={"Skill " + (i + 1)}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></td>
              <td className={"p-1 text-xs " + (o.onlyOne ? "text-red-700" : "text-gray-600")}>{o.operatorsAbleToDoIt === null || o.operatorsAbleToDoIt === undefined ? (o.operationId ? "" : "Link to the library") : o.operatorsAbleToDoIt + " operator" + (o.operatorsAbleToDoIt === 1 ? "" : "s") + (o.onlyOne ? ": cover needed" : "")}</td>
              <td className="p-1"><input className={inputCls} value={o.instruction} onChange={(e) => set(i, { instruction: e.target.value })} placeholder="How to do it, in a line" aria-label={"Instruction " + (i + 1)} /></td>
              <td className="p-1 whitespace-nowrap"><button className="px-1 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button><button className="px-1 disabled:opacity-30" disabled={i === ops.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button><button className="px-1 text-red-700" onClick={() => { setOps((a) => a.filter((_, j) => j !== i)); setDirty(true); }} aria-label="Remove">x</button></td>
            </tr>
          ))}
          {ops.length === 0 && <tr><td className="p-3 text-gray-500" colSpan={8}>No operations yet.</td></tr>}
        </tbody></table></div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select className={inputCls + " !w-64"} value="" onChange={(e) => addFromLibrary(e.target.value)} aria-label="Add from the library" data-testid="bulletin-add"><option value="">Add an operation from the library...</option>{library.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <Btn kind="plain" onClick={() => { setOps((a) => [...a, { name: "", operationId: "", machineTypeId: "", seconds: 30, skillLevel: 3, instruction: "", photoPath: "" }]); setDirty(true); }}>Add a blank operation</Btn>
          <Btn disabled={!dirty} onClick={save} data-testid="bulletin-save">Save</Btn>
        </div>
      </Card>
      {d.data && d.data.machinesNeeded.length > 0 && (
        <Card title="Machines this style needs" className="mt-4"><table className="w-full text-sm" data-testid="bulletin-machines"><thead><tr className="text-left text-xs text-gray-500"><th className="p-1">Machine type</th><th className="p-1">Operations</th><th className="p-1">Minutes</th><th className="p-1">In service in the factory</th></tr></thead><tbody>
          {d.data.machinesNeeded.map((m) => <tr key={m.typeId} className="border-t border-gray-100"><td className="p-1">{m.name}</td><td className="p-1">{m.operations}</td><td className="p-1">{m.minutes}</td><td className={"p-1 " + (m.usable === 0 ? "text-red-700" : "")}>{m.usable} of {m.owned}{m.usable === 0 ? ": none usable" : ""}</td></tr>)}
        </tbody></table></Card>
      )}
    </div>
  );
}
