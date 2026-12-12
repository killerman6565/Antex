import { useState } from "react";
import { Btn, Card, Notice, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

// Settings, Reason lists: every pick list of reasons in the app, one place. A reason is switched off, never deleted, so old records keep their words.
type Reason = { id: string; kind: string; code: string; name: string; flags: Record<string, boolean>; position: number; active: boolean };
const KINDS: { key: string; label: string; help: string; flags?: { key: string; label: string; help: string }[] }[] = [
  { key: "lost_time", label: "Lost time (stoppages)", help: "Why a line lost time. Tick 'outside the line's control' for reasons the line should not be blamed for (no cut work, power cut): those minutes come out of the efficiency on standard minutes.", flags: [{ key: "offStandard", label: "Outside the line's control", help: "Taken out of the line's minutes when efficiency on standard is worked out" }] },
  { key: "defect", label: "Defects found in sewing", help: "The defect types the checkers count at the end of the shift and on bundles." },
  { key: "late", label: "Late reasons", help: "Offered when a job or a critical-path step is late. 'Knock-on from an earlier step' stays first and 'Other' last in Order Management." },
  { key: "absence", label: "Absence reasons (roll call)", help: "Offered in the morning roll call. Keep them non-medical." },
  { key: "downtime", label: "Machine breakdown causes", help: "What a mechanic picks when closing a breakdown." },
  { key: "recut", label: "Recut reasons", help: "Why garment parts had to be cut again." },
  { key: "reject", label: "Reject reasons", help: "Why a unit was rejected." },
  { key: "return", label: "Return reasons", help: "Returns to a supplier and customer returns." },
  { key: "adjustment", label: "Stock adjustment reasons", help: "Why a stock quantity or cost was changed." },
  { key: "invoice_dispute", label: "Invoice dispute reasons", help: "Why a supplier bill is held." },
  { key: "lost_quote", label: "Lost quote reasons", help: "Why an enquiry or a proposal was lost." },
  { key: "date_change", label: "Date change reasons", help: "Why a delivery date moved." },
  { key: "ncr_cause", label: "Non-conformance causes", help: "The root cause groups for quality problems and corrective actions." },
  { key: "call_type", label: "Call types", help: "What can be raised from the floor: machine down, short of trims, quality hold, need the supervisor." },
];

export default function ReasonLists() {
  const [kind, setKind] = useState("lost_time");
  const d = useLoad<{ reasons: Reason[] }>(() => rootApi("/reasons?all=1"), []);
  const [err, setErr] = useState(""); const [msg, setMsg] = useState(""); const [name, setName] = useState("");
  const def = KINDS.find((k) => k.key === kind) || KINDS[0];
  const rows = (d.data ? d.data.reasons : []).filter((r) => r.kind === kind).sort((a, b) => a.position - b.position);
  const count = (k: string) => (d.data ? d.data.reasons.filter((r) => r.kind === k && r.active).length : 0);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setErr(""); setMsg(""); try { await fn(); setMsg(ok); d.reload(); } catch (e: any) { setErr(e.message || "Could not save"); } };
  const put = (r: Reason, patch: Partial<Reason>) => run(() => rootApi("/reasons/" + r.id, send("PUT", { name: r.name, flags: r.flags, position: r.position, active: r.active, ...patch })), "Saved");
  const move = async (i: number, dir: -1 | 1) => {
    const a = rows[i], b = rows[i + dir]; if (!a || !b) return;
    await run(async () => { await rootApi("/reasons/" + a.id, send("PUT", { name: a.name, flags: a.flags, position: b.position, active: a.active })); await rootApi("/reasons/" + b.id, send("PUT", { name: b.name, flags: b.flags, position: a.position, active: b.active })); }, "Order saved");
  };
  return (
    <div data-testid="reason-lists" className="grid gap-4 md:grid-cols-[16rem_1fr]">
      <nav className="space-y-1">
        {KINDS.map((k) => <button key={k.key} onClick={() => setKind(k.key)} data-testid={"reasons-kind-" + k.key} className={"flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm " + (kind === k.key ? "bg-primary text-primary-foreground" : "hover:bg-gray-100")}><span>{k.label}</span><span className="text-xs opacity-70">{count(k.key)}</span></button>)}
      </nav>
      <Card title={def.label}>
        <p className="mb-3 text-sm text-gray-600">{def.help}</p>
        {err && <Notice>{err}</Notice>}{msg && <Notice kind="ok">{msg}</Notice>}
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-gray-500"><th className="p-1">Reason</th>{(def.flags || []).map((f) => <th key={f.key} className="p-1" title={f.help}>{f.label}</th>)}<th className="p-1">In use</th><th className="p-1">Order</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className={"border-t border-gray-100 " + (r.active ? "" : "text-gray-400")} data-testid="reason-row">
                <td className="p-1"><input className={inputCls} defaultValue={r.name} aria-label={"Reason " + r.name} onBlur={(e) => { if (e.target.value.trim() && e.target.value !== r.name) put(r, { name: e.target.value }); }} /></td>
                {(def.flags || []).map((f) => <td key={f.key} className="p-1 text-center"><input type="checkbox" checked={!!r.flags[f.key]} onChange={(e) => put(r, { flags: { ...r.flags, [f.key]: e.target.checked } })} aria-label={f.label + " " + r.name} /></td>)}
                <td className="p-1"><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={r.active} onChange={(e) => put(r, { active: e.target.checked })} />{r.active ? "On" : "Off"}</label></td>
                <td className="p-1 whitespace-nowrap"><button className="px-1 disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button><button className="px-1 disabled:opacity-30" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className="p-2 text-gray-500" colSpan={4}>Nothing in this list yet.</td></tr>}
          </tbody>
        </table>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; run(async () => { await rootApi("/reasons", send("POST", { kind, name })); setName(""); }, "Added"); }}>
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a reason" aria-label="New reason" data-testid="reason-new" />
          <Btn type="submit">Add</Btn>
        </form>
      </Card>
    </div>
  );
}
