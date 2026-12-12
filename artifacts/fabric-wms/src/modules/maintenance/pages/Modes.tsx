import { useState } from "react";
import { maintenanceApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Card, Btn, Notice, inputCls, useLoad } from "@/components/erp";

// The failure modes of each machine type: what goes wrong, why, how it is fixed, how bad and how hard to see coming. Frequency and downtime are not typed: they come from the breakdowns.
export default function Modes() {
  const d = useLoad<any[]>(() => maintenanceApi("/failure-modes"), []);
  const lib = useLoad<any>(() => rootApi("/ref"), []);
  const [f, setF] = useState({ machineTypeId: "", symptom: "", cause: "", fix: "", severity: "3", detectability: "3" });
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const add = async () => { setErr(""); setMsg(""); try { await maintenanceApi("/failure-modes", send("POST", { ...f, severity: Number(f.severity), detectability: Number(f.detectability) })); setMsg("Added"); setF({ ...f, symptom: "", cause: "", fix: "" }); d.reload(); } catch (e: any) { setErr(e.message); } };
  const upd = async (m: any, patch: any) => { setErr(""); try { await maintenanceApi("/failure-modes/" + m.id, send("PUT", { ...m, ...patch })); d.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6" data-testid="modes">
      <PageHead title="Failure modes" sub="What goes wrong on each kind of machine. Severity: 1 a nuisance to 5 stops the line or hurts someone. Hard to see: 1 obvious at once to 5 found only when it fails." />
      {err && <Notice>{err}</Notice>}{msg && <Notice kind="ok">{msg}</Notice>}
      <Card title="Add a failure mode"><div className="grid gap-2 md:grid-cols-6">
        <select className={inputCls} value={f.machineTypeId} onChange={(e) => setF({ ...f, machineTypeId: e.target.value })} aria-label="Machine type"><option value="">Machine type</option>{(lib.data ? lib.data.machineTypes : []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <input className={inputCls} placeholder="Symptom" value={f.symptom} onChange={(e) => setF({ ...f, symptom: e.target.value })} aria-label="Symptom" />
        <input className={inputCls} placeholder="Cause" value={f.cause} onChange={(e) => setF({ ...f, cause: e.target.value })} />
        <input className={inputCls} placeholder="Fix" value={f.fix} onChange={(e) => setF({ ...f, fix: e.target.value })} />
        <div className="flex gap-1"><input className={inputCls} type="number" min={1} max={5} value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })} aria-label="Severity" /><input className={inputCls} type="number" min={1} max={5} value={f.detectability} onChange={(e) => setF({ ...f, detectability: e.target.value })} aria-label="Hard to see" /></div>
        <Btn disabled={!f.machineTypeId || !f.symptom} onClick={add} data-testid="mode-add">Add</Btn>
      </div></Card>
      <div className="mt-4 overflow-x-auto rounded border border-gray-200 bg-white"><table className="w-full text-sm"><thead className="bg-gray-50 text-left text-xs text-gray-500"><tr><th className="p-2">Machine type</th><th className="p-2">Symptom</th><th className="p-2">Cause</th><th className="p-2">Fix</th><th className="p-2">Sev</th><th className="p-2">Hard</th><th className="p-2">Times</th><th className="p-2">Minutes down</th><th className="p-2">On</th></tr></thead><tbody>
        {(d.data || []).map((m) => <tr key={m.id} className="border-t border-gray-100" data-testid="mode-row"><td className="p-2 text-xs">{m.machineTypeName}</td><td className="p-2">{m.symptom}</td><td className="p-2 text-xs">{m.cause}</td><td className="p-2 text-xs">{m.fix}</td><td className="p-2"><input className={inputCls + " !w-14"} type="number" min={1} max={5} defaultValue={m.severity} onBlur={(e) => Number(e.target.value) !== m.severity && upd(m, { severity: Number(e.target.value) })} aria-label={"Severity " + m.symptom} /></td><td className="p-2"><input className={inputCls + " !w-14"} type="number" min={1} max={5} defaultValue={m.detectability} onBlur={(e) => Number(e.target.value) !== m.detectability && upd(m, { detectability: Number(e.target.value) })} /></td><td className="p-2 tabular-nums">{m.breakdowns}</td><td className="p-2 tabular-nums">{m.minutesDown}</td><td className="p-2"><input type="checkbox" checked={m.active} onChange={(e) => upd(m, { active: e.target.checked })} aria-label={"On " + m.symptom} /></td></tr>)}
      </tbody></table></div>
    </div>
  );
}
