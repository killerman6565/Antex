import { useState } from "react";
import { maintenanceApi, rootApi, send } from "@/lib/erpApi";
import { Btn, Card, Notice, inputCls, useLoad } from "@/components/erp";
import { printMachineLabels } from "@/lib/maintenanceForms";

// On a machine's page (the page a QR label opens): report a fault, close it with the failure mode and the parts used, and print the machine's label.
export default function MachineActions({ m, onChanged }: { m: any; onChanged: () => void }) {
  const open = (m.breakdownList || []).find((b: any) => b.status === "open");
  const reasons = useLoad<{ reasons: any[] }>(() => rootApi("/reasons?kind=downtime"), []);
  const modes = useLoad<any[]>(() => maintenanceApi("/failure-modes?typeId=" + (m.machineTypeId || "")), [m.machineTypeId]);
  const ops = useLoad<any>(() => rootApi("/ref"), []);
  const spares = useLoad<any[]>(() => maintenanceApi("/spares"), []);
  const parts = useLoad<any[]>(() => (open ? maintenanceApi("/breakdowns/" + open.id + "/parts") : Promise.resolve([])), [open ? open.id : 0]);
  const [f, setF] = useState({ reasonId: "", operatorId: "", comment: "", mechanic: "", failureModeId: "", partId: "", qty: "1" });
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const run = async (fn: () => Promise<any>, ok: string) => { setErr(""); setMsg(""); try { await fn(); setMsg(ok); onChanged(); parts.reload(); } catch (e: any) { setErr(e.message || "Could not save"); } };
  const operators = (ops.data ? ops.data.operators : []).filter((o: any) => o.active !== false);
  return (
    <Card title={open ? "Fault open on this machine" : "Report a fault"} className="mb-4">
      {err && <Notice>{err}</Notice>}{msg && <Notice kind="ok">{msg}</Notice>}
      {!open ? (
        <div className="grid gap-2 md:grid-cols-4" data-testid="report-fault">
          <label className="text-xs text-gray-600">What is wrong<select className={inputCls} value={f.reasonId} onChange={(e) => set("reasonId", e.target.value)} aria-label="What is wrong"><option value="">Choose</option>{(reasons.data ? reasons.data.reasons : []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label className="text-xs text-gray-600">Operator<select className={inputCls} value={f.operatorId} onChange={(e) => set("operatorId", e.target.value)} aria-label="Operator"><option value="">Choose from the list</option>{operators.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <label className="text-xs text-gray-600 md:col-span-2">Comment<input className={inputCls} value={f.comment} onChange={(e) => set("comment", e.target.value)} aria-label="Comment" /></label>
          <div><Btn disabled={!f.reasonId} data-testid="report-fault-send" onClick={() => run(() => maintenanceApi("/breakdowns", send("POST", { machineId: m.id, reasonId: f.reasonId, operatorId: f.operatorId, comment: f.comment, lineId: m.lineId })), "Reported. The mechanic has been called.")}>Report the fault</Btn></div>
        </div>
      ) : (
        <div data-testid="close-fault">
          <div className="mb-2 text-sm">{open.brNo}: {open.reason}. Open since {String(open.reportedAt).slice(0, 16).replace("T", " ")}.</div>
          <div className="mb-2 text-sm font-medium">Parts used</div>
          <ul className="mb-2 text-sm">{(parts.data || []).map((p: any) => <li key={p.id}>{p.qty} x {p.name} (R {p.value.toFixed(2)})</li>)}{(parts.data || []).length === 0 && <li className="text-gray-500">None yet.</li>}</ul>
          <div className="mb-3 flex flex-wrap gap-2"><select className={inputCls + " !w-56"} value={f.partId} onChange={(e) => set("partId", e.target.value)} aria-label="Part"><option value="">Choose a spare</option>{(spares.data || []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.onHand} in stock)</option>)}</select><input className={inputCls + " !w-20"} type="number" value={f.qty} onChange={(e) => set("qty", e.target.value)} aria-label="Quantity" /><Btn kind="plain" disabled={!f.partId} onClick={() => run(() => maintenanceApi("/breakdowns/" + open.id + "/parts", send("POST", { itemId: f.partId, qty: Number(f.qty), by: f.mechanic })), "Part added to this fault.")}>Add part</Btn></div>
          <div className="grid gap-2 md:grid-cols-4">
            <label className="text-xs text-gray-600">Failure mode<select className={inputCls} value={f.failureModeId} onChange={(e) => set("failureModeId", e.target.value)} aria-label="Failure mode"><option value="">Choose</option>{(modes.data || []).filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.symptom}</option>)}</select></label>
            <label className="text-xs text-gray-600">Mechanic<input className={inputCls} value={f.mechanic} onChange={(e) => set("mechanic", e.target.value)} aria-label="Mechanic" /></label>
            <label className="text-xs text-gray-600 md:col-span-2">What was done<input className={inputCls} value={f.comment} onChange={(e) => set("comment", e.target.value)} aria-label="What was done" /></label>
          </div>
          <div className="mt-2"><Btn disabled={!f.mechanic || !f.comment || !f.failureModeId} data-testid="close-fault-send" onClick={() => run(() => maintenanceApi("/breakdowns/" + open.id + "/close", send("POST", { mechanic: f.mechanic, comment: f.comment, signature: f.mechanic, failureModeId: f.failureModeId })), "Closed. The minutes are in the line's lost time.")}>Close the fault</Btn></div>
        </div>
      )}
      <div className="mt-3"><Btn kind="plain" onClick={() => printMachineLabels([{ assetNo: m.assetNo, typeName: m.typeName, lineName: m.lineName }])}>Print this machine's label</Btn></div>
    </Card>
  );
}
