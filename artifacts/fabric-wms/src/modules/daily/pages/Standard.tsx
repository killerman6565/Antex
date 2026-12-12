import { useState } from "react";
import { PageHead, Notice, Btn, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

// Standard work for leaders: the daily, weekly and monthly checklist for a role, with ticks and the last four weeks.
const ROLES = ["supervisor", "planner", "buyer", "quality", "mechanic", "cutting", "stores", "trims", "warehouse", "finance", "management"];
const FREQ: Record<string, string> = { daily: "Every day", weekly: "Every week", monthly: "Every month" };
export default function Standard() {
  const [role, setRole] = useState("supervisor");
  const d = useLoad<any>(() => rootApi("/improve/standard?role=" + role), [role]);
  const h = useLoad<any>(() => rootApi("/improve/standard/history?role=" + role), [role]);
  const [err, setErr] = useState("");
  const tick = async (it: any) => { setErr(""); try { await rootApi("/improve/standard/" + it.id + "/tick", send("POST", { undo: it.done, by: "" })); d.reload(); h.reload(); } catch (e: any) { setErr(e.message); } };
  const items = d.data ? d.data.items : [];
  return (
    <div className="p-4 md:p-6" data-testid="standard-work">
      <PageHead title="Standard work for leaders" sub="What a leader does every day, week and month, ticked off. The point is the habit, not the paperwork." />
      <Notice>{d.err || err}</Notice>
      <div className="mb-3 flex items-center gap-3"><select className={inputCls + " !w-52"} value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role">{ROLES.map((r) => <option key={r}>{r}</option>)}</select>{h.data && h.data.adherence !== null && <span className="text-sm text-gray-600">Daily checklist done on {h.data.adherence}% of the last four weeks' days</span>}</div>
      {["daily", "weekly", "monthly"].map((f) => { const list = items.filter((i: any) => i.frequency === f); if (!list.length) return null; return (
        <div key={f} className="mb-4"><h3 className="mb-1 text-sm font-semibold">{FREQ[f]}</h3><div className="space-y-1">{list.map((i: any) => <label key={i.id} className="flex items-center gap-2 rounded border border-gray-200 bg-white p-2 text-sm" data-testid="standard-item"><input type="checkbox" className="h-5 w-5" checked={i.done} onChange={() => tick(i)} aria-label={i.text} />{i.text}{i.done && <span className="ml-auto text-xs text-gray-500">{i.by}</span>}</label>)}</div></div>); })}
      {items.length === 0 && d.data && <div className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-500">No checklist for this role yet.</div>}
    </div>
  );
}
