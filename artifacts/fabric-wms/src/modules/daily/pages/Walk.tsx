import { useState } from "react";
import { PageHead, Notice, Btn, Table, inputCls, useLoad } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

// A floor walk: three things you saw, and one action. The action goes into the improvement register.
export default function Walk() {
  const list = useLoad<any[]>(() => rootApi("/improve/walks"), []);
  const cfg = useLoad<any>(() => rootApi("/robot/config"), []);
  const [f, setF] = useState({ area: "", lineId: "", obs1: "", obs2: "", obs3: "", action: "", owner: "", due: "" }); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => { setErr(""); setOk(""); try { await rootApi("/improve/walks", send("POST", { ...f, by: "" })); setOk("Saved. The action is in the improvement register."); setF({ area: "", lineId: "", obs1: "", obs2: "", obs3: "", action: "", owner: "", due: "" }); list.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6" data-testid="walk">
      <PageHead title="Floor walk" sub="Three things you saw and one thing to do. Nothing else." />
      {err && <Notice>{err}</Notice>}{ok && <Notice kind="ok">{ok}</Notice>}
      <div className="mb-5 grid gap-2 rounded border border-gray-200 bg-white p-3 md:grid-cols-2">
        <input className={inputCls} placeholder="Where (area)" value={f.area} onChange={(e) => set("area", e.target.value)} aria-label="Area" />
        <select className={inputCls} value={f.lineId} onChange={(e) => set("lineId", e.target.value)} aria-label="Line"><option value="">Which line?</option>{(cfg.data ? cfg.data.lines : []).map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        {["obs1", "obs2", "obs3"].map((k, i) => <input key={k} className={inputCls + " md:col-span-2"} placeholder={"I saw " + (i + 1)} value={(f as any)[k]} onChange={(e) => set(k, e.target.value)} aria-label={"Saw " + (i + 1)} />)}
        <input className={inputCls + " md:col-span-2"} placeholder="The action" value={f.action} onChange={(e) => set("action", e.target.value)} aria-label="Action" />
        <input className={inputCls} placeholder="Owner" value={f.owner} onChange={(e) => set("owner", e.target.value)} aria-label="Owner" /><input className={inputCls} type="date" value={f.due} onChange={(e) => set("due", e.target.value)} aria-label="Due" />
        <div><Btn onClick={save} disabled={!f.obs1} data-testid="walk-save">Save the walk</Btn></div>
      </div>
      <Table head={["Date", "By", "Where", "Saw", "Action"]} empty="No walks yet.">{(list.data || []).map((w) => <tr key={w.id} className="border-t border-gray-100" data-testid="walk-row"><td className="p-2 text-xs">{w.day}</td><td className="p-2 text-xs">{w.by}</td><td className="p-2 text-xs">{w.area}</td><td className="p-2 text-sm">{w.observations.join("; ")}</td><td className="p-2 text-sm">{w.action}</td></tr>)}</Table>
    </div>
  );
}
