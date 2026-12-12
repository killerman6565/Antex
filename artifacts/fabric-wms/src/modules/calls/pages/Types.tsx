import { useState } from "react";
import { PageHead, Btn, Notice, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

type T = { key: string; label: string; forRole: string; ackMinutes: number; resolveMinutes: number; escalateRole: string; source: string; chain: string; active: boolean };
const ROLES = ["supervisor", "mechanic", "cutting", "trims", "quality", "buyer", "planner", "merchandiser", "finance", "management", "stores", "warehouse"];
const CHAIN: Record<string, string> = { breakdown: "Opens and closes a breakdown", shortage: "Shows on the job and the buyer's Today", non_conformance: "Opens a non-conformance", "": "" };
export default function Types() {
  const d = useLoad<T[]>(() => rootApi("/calls/types"), []);
  const [edit, setEdit] = useState<Record<string, Partial<T>>>({}); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const val = <K extends keyof T>(t: T, k: K): T[K] => (edit[t.key] && edit[t.key][k] !== undefined ? (edit[t.key][k] as T[K]) : t[k]);
  const set = (t: T, p: Partial<T>) => setEdit((e) => ({ ...e, [t.key]: { ...(e[t.key] || {}), ...p } }));
  const save = async (t: T) => { setErr(""); setMsg(""); try { await rootApi("/calls/types/" + t.key, send("PUT", edit[t.key])); setEdit((e) => { const n = { ...e }; delete n[t.key]; return n; }); setMsg("Saved " + t.label); d.reload(); } catch (e: any) { setErr(e.message || "Could not save (administrators only)"); } };
  return (
    <div className="p-4 md:p-6" data-testid="call-types">
      <PageHead title="Call types" sub="What can be raised, who it is for, how long before it counts as late, and who it then goes to. 'From the data' calls are raised by the system, not by a person." />
      {err && <Notice>{err}</Notice>}{msg && <Notice kind="ok">{msg}</Notice>}
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="p-1">Call</th><th className="p-1">For</th><th className="p-1">Answer within (min)</th><th className="p-1">Fix within (min)</th><th className="p-1">Then goes to</th><th className="p-1">How raised</th><th className="p-1">On</th><th /></tr></thead><tbody>
        {(d.data || []).map((t) => (
          <tr key={t.key} className="border-t border-gray-100" data-testid="type-row">
            <td className="p-1"><input className={inputCls} value={val(t, "label")} onChange={(e) => set(t, { label: e.target.value })} aria-label={"Label " + t.key} /></td>
            <td className="p-1"><select className={inputCls} value={val(t, "forRole")} onChange={(e) => set(t, { forRole: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></td>
            <td className="p-1"><input className={inputCls + " !w-20"} type="number" value={val(t, "ackMinutes")} onChange={(e) => set(t, { ackMinutes: Number(e.target.value) })} aria-label={"Answer within " + t.key} /></td>
            <td className="p-1"><input className={inputCls + " !w-24"} type="number" value={val(t, "resolveMinutes")} onChange={(e) => set(t, { resolveMinutes: Number(e.target.value) })} aria-label={"Fix within " + t.key} /></td>
            <td className="p-1"><select className={inputCls} value={val(t, "escalateRole")} onChange={(e) => set(t, { escalateRole: e.target.value })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></td>
            <td className="p-1 text-xs">{t.source === "rule" ? "From the data" : "From a screen"}{CHAIN[t.chain] ? <div className="text-gray-500">{CHAIN[t.chain]}</div> : null}</td>
            <td className="p-1"><input type="checkbox" checked={val(t, "active")} onChange={(e) => set(t, { active: e.target.checked })} aria-label={"On " + t.key} /></td>
            <td className="p-1">{edit[t.key] && <Btn onClick={() => save(t)}>Save</Btn>}</td>
          </tr>
        ))}
      </tbody></table></div>
    </div>
  );
}
