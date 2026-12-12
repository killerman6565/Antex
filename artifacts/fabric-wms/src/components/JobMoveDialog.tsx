import { useEffect, useState } from "react";
import { rootApi, send } from "@/lib/erpApi";
import { openAndPrint } from "@/lib/orderForms";
import { Btn, Notice, inputCls } from "@/components/erp";
import { BRAND_NAME } from "@/lib/brand";

// Moving a card forward on the job flow board completes the critical path steps it passes. This asks for exactly what those steps need (a date, how an approval ended, why it is late, the quantity
// dispatched, a readiness override) and nothing else, then offers the handover slip for the next department.
type Step = { key: string; name: string; ownerRole: string; targetDate: string; projectedDate: string; late: boolean; daysLate: number; needsOutcome: boolean; needsLateReason: boolean; needsQty: boolean; gated: boolean; readinessOpen: string[]; defaultDate: string };
type Plan = { order: { id: number; orderNo: string; customer: string; style: string; units: number; deliveryDate: string }; from: { key: string; label: string }; to: { key: string; label: string }; steps: Step[]; lateReasons: string[]; handover: { to: string; items: string[] } };
const who = () => { try { return localStorage.getItem("bma-kiosk-name") || "Demo user"; } catch { return "Demo user"; } };

export function printHandover(plan: Plan, steps: { name: string; date: string }[], by: string) {
  const css = "body{font-family:Arial,sans-serif;padding:24px;color:#111}h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px 8px;font-size:13px;text-align:left}.box{display:inline-block;width:14px;height:14px;border:1.5px solid #111;margin-right:8px;vertical-align:middle}.sig{margin-top:30px;display:flex;gap:40px}.sig div{flex:1;border-top:1px solid #111;padding-top:4px;font-size:12px}";
  const html = "<h1>" + BRAND_NAME + " handover: " + plan.order.orderNo + "</h1><div>" + plan.order.customer + " · " + plan.order.style + " · " + plan.order.units.toLocaleString("en-ZA") + " garments · due " + plan.order.deliveryDate + "</div>" +
    "<h2>" + plan.from.label + " to " + plan.to.label + " (to: " + plan.handover.to + ")</h2><table><tr><th>Step done</th><th>Date</th></tr>" + steps.map((s) => "<tr><td>" + s.name + "</td><td>" + s.date + "</td></tr>").join("") + "</table>" +
    "<h2>Pass on</h2>" + plan.handover.items.map((i) => "<div style='margin:6px 0'><span class='box'></span>" + i + "</div>").join("") +
    "<div class='sig'><div>Handed over by " + by + "</div><div>Received by (name and signature)</div><div>Date and time</div></div>";
  return openAndPrint("Handover " + plan.order.orderNo, css, html);
}

export function JobMoveDialog({ orderId, to, onClose, onDone }: { orderId: number; to: string; onClose: () => void; onDone: (msg: string) => void }) {
  const [plan, setPlan] = useState<Plan | null>(null); const [err, setErr] = useState(""); const [vals, setVals] = useState<Record<string, any>>({}); const [qty, setQty] = useState(""); const [override, setOverride] = useState(""); const [print, setPrint] = useState(true); const [busy, setBusy] = useState(false);
  useEffect(() => { rootApi<Plan>("/chain/move-plan?orderId=" + orderId + "&to=" + to).then((p) => { setPlan(p); setVals(Object.fromEntries(p.steps.map((s) => [s.key, { date: s.defaultDate, outcome: s.needsOutcome ? "pass" : "", lateReason: "", failReason: "" }]))); }).catch((e) => setErr(e.message)); }, [orderId, to]);
  const set = (k: string, f: string, v: string) => setVals((x) => ({ ...x, [k]: { ...x[k], [f]: v } }));
  const go = async () => {
    if (!plan) return; setErr(""); setBusy(true);
    try {
      const body = { orderId, to, by: who(), dispatchedQty: qty ? Number(qty) : undefined, overrideReason: override || undefined, steps: plan.steps.map((s) => ({ key: s.key, date: vals[s.key].date, outcome: vals[s.key].outcome || undefined, failReason: vals[s.key].failReason || undefined, lateReason: vals[s.key].lateReason || undefined })) };
      const r: any = await rootApi("/chain/move", send("POST", body));
      if (print) printHandover(plan, plan.steps.map((s) => ({ name: s.name, date: vals[s.key].date })), who());
      onDone(plan.order.orderNo + " moved to " + r.to + (r.steps ? " (" + r.steps + " critical path step" + (r.steps === 1 ? "" : "s") + " dated)" : ""));
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" data-testid="move-dialog">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-5 shadow-lg">
        {!plan ? <div className="text-sm text-gray-600">{err || "Loading..."}{err && <div className="mt-3"><Btn kind="plain" onClick={onClose}>Close</Btn></div>}</div> : <>
          <h2 className="text-lg font-semibold">{plan.order.orderNo}: {plan.from.label} to {plan.to.label}</h2>
          <p className="mb-3 text-sm text-gray-600">{plan.order.customer} · {plan.order.style} · {plan.order.units.toLocaleString("en-ZA")} garments · due {plan.order.deliveryDate}</p>
          <Notice>{err}</Notice>
          {plan.steps.length === 0 ? <p className="mb-3 text-sm text-gray-600">Every step this move passes is already dated. Moving the card changes nothing on the critical path.</p> : <div className="mb-3 space-y-3" data-testid="move-steps">
            <div className="text-sm font-medium">This completes {plan.steps.length} step{plan.steps.length === 1 ? "" : "s"} on the critical path:</div>
            {plan.steps.map((s) => (
              <div key={s.key} className="rounded border border-gray-200 p-3" data-testid="move-step">
                <div className="flex flex-wrap items-baseline justify-between gap-2"><b>{s.name}</b><span className={"text-xs " + (s.late ? "font-medium text-red-700" : "text-gray-500")}>{s.targetDate ? "target " + s.targetDate : ""}{s.late ? ", " + s.daysLate + " days late" : ""}{s.ownerRole ? " · owner: " + s.ownerRole : ""}</span></div>
                <div className="mt-2 flex flex-wrap items-end gap-3">
                  <label className="text-xs">Done on<input type="date" aria-label={"Date for " + s.name} className={inputCls + " !w-40"} value={vals[s.key] ? vals[s.key].date : ""} max={s.defaultDate} onChange={(e) => set(s.key, "date", e.target.value)} /></label>
                  {s.needsOutcome && <label className="text-xs">How it ended<select aria-label={"Outcome for " + s.name} className={inputCls + " !w-40"} value={vals[s.key] ? vals[s.key].outcome : ""} onChange={(e) => set(s.key, "outcome", e.target.value)}><option value="pass">Passed</option><option value="fail">Failed</option><option value="resubmit">Resubmit</option><option value="cancel">Cancelled</option></select></label>}
                  {vals[s.key] && ["fail", "resubmit", "cancel"].includes(vals[s.key].outcome) && <label className="text-xs">Why<input aria-label={"Why for " + s.name} className={inputCls + " !w-56"} value={vals[s.key].failReason} onChange={(e) => set(s.key, "failReason", e.target.value)} /></label>}
                  {s.late && <label className="text-xs">Why late{s.needsLateReason ? " (needed)" : ""}<select aria-label={"Late reason for " + s.name} className={inputCls + " !w-52"} value={vals[s.key] ? vals[s.key].lateReason : ""} onChange={(e) => set(s.key, "lateReason", e.target.value)}><option value="">Choose</option>{plan.lateReasons.map((r) => <option key={r}>{r}</option>)}</select></label>}
                  {s.needsQty && <label className="text-xs">Quantity dispatched<input type="number" min={1} aria-label="Quantity dispatched" className={inputCls + " !w-32"} value={qty} onChange={(e) => setQty(e.target.value)} /></label>}
                </div>
                {s.gated && <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs"><b>Readiness check incomplete:</b> {s.readinessOpen.join(", ")}. Complete it on the Job steps page, or a manager can override with a reason:<input aria-label="Override reason" className={inputCls + " mt-1"} value={override} onChange={(e) => setOverride(e.target.value)} placeholder="Reason for the override" /></div>}
              </div>))}
          </div>}
          <div className="mb-3 rounded bg-gray-50 p-3 text-sm"><div className="mb-1 font-medium">Pass on to {plan.handover.to}</div><ul className="list-inside list-disc text-gray-700">{plan.handover.items.map((i) => <li key={i}>{i}</li>)}</ul>
            <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={print} onChange={(e) => setPrint(e.target.checked)} /> Print the handover slip when I confirm</label></div>
          <div className="flex justify-end gap-2"><Btn kind="plain" onClick={onClose}>Cancel</Btn><Btn onClick={go} disabled={busy} data-testid="move-confirm">Confirm the move</Btn></div>
        </>}
      </div>
    </div>
  );
}
