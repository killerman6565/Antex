import { useMemo, useState } from "react";
import { omApi, send } from "@/lib/erpApi";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { useConfig, orderConfigSteps } from "@/modules/om/hooks/use-config";
import { toSteps, withoutRepeatSteps, buildPlan, type CpActuals } from "@/modules/om/lib/criticalPath";
import { PageHead, Notice, Field, inputCls, useLoad, fmtDate } from "@/components/erp";

// The steps of one job in the order Sync shows them: step, duration, variance, target, projected, assigned to, manager, completed, completed by,
// comments, delivery, critical, fixed. Assigned to, manager, completed by and comments can be typed here; the completed date is the critical path's own date.
type Assign = { orderId: string; stepKey: string; assignedTo: string; manager: string; completedBy: string; comments: string };

export default function JobSteps() {
  const { data: orders = [] } = useOrders();
  const { data: cfg } = useConfig();
  const [orderId, setOrderId] = useState(() => new URLSearchParams(window.location.search).get("order") || "");
  const [msg, setMsg] = useState("");
  // This page only offers open jobs, so only their rows are asked for (a closed job could not be picked anyway).
  const actuals = useLoad(() => omApi<{ orderId: string; stepKey: string; actualDate: string }[]>("/critical-path?open=1"));
  const details = useLoad(() => omApi<{ steps: any[]; orders: any[] }>("/cp-details?open=1"));
  const assigns = useLoad(() => omApi<Assign[]>("/cp-assign?open=1"));
  const open = (orders as any[]).filter((o) => o.status !== "Dispatched" && o.status !== "Cancelled").sort((a, b) => String(a.orderNo).localeCompare(String(b.orderNo)));
  const order = open.find((o) => String(o.id) === orderId) || null;

  const rows = useMemo(() => {
    if (!order || !cfg || !order.deliveryDate) return [];
    const id = String(order.id);
    const skipped = new Set((details.data?.steps || []).filter((s) => s.orderId === id && s.skipped).map((s) => s.stepKey));
    const isRepeat = !!(details.data?.orders || []).find((o) => o.orderId === id)?.isRepeat;
    const steps = toSteps(withoutRepeatSteps(orderConfigSteps(cfg, id) || cfg.steps, isRepeat).filter((s) => !skipped.has(s.key)));
    const a: CpActuals = {};
    for (const r of actuals.data || []) if (r.orderId === id) a[r.stepKey] = r.actualDate;
    return buildPlan(order.deliveryDate, a, steps);
  }, [order, cfg, details.data, actuals.data]);

  const assignOf = (key: string): Assign => (assigns.data || []).find((x) => x.orderId === orderId && x.stepKey === key) || { orderId, stepKey: key, assignedTo: "", manager: "", completedBy: "", comments: "" };
  const saveAssign = async (key: string, patch: Partial<Assign>) => {
    setMsg("");
    try { await omApi("/cp-assign/" + orderId + "/" + key, send("PUT", patch)); assigns.reload(); } catch (e: any) { setMsg(e.message); }
  };
  const saveDate = async (key: string, actualDate: string) => {
    setMsg("");
    try { await omApi("/critical-path/" + orderId + "/" + key, send("PUT", { actualDate: actualDate || null })); actuals.reload(); } catch (e: any) { setMsg(e.message); }
  };
  const cell = "w-full rounded border border-gray-200 bg-white px-1.5 py-1 text-xs";
  const tick = (v?: boolean) => (v ? "Yes" : "");

  return (
    <div className="p-4 md:p-6">
      <PageHead title="Job steps" sub="Every step of a job on the critical path, with who has it and when it is due. Late steps are the ones past their target date with no completed date." />
      <Notice>{msg || actuals.err}</Notice>
      <div className="mb-3 max-w-md">
        <Field label="Job">
          <select className={inputCls} value={orderId} onChange={(e) => setOrderId(e.target.value)} data-testid="job-select">
            <option value="">Choose a job</option>
            {open.map((o) => <option key={o.id} value={String(o.id)}>{o.orderNo} · {o.client} · {o.styleName}</option>)}
          </select>
        </Field>
      </div>
      {order && !order.deliveryDate && <Notice>This job has no delivery date, so its steps cannot be dated.</Notice>}
      {rows.length > 0 && (
        <div className="overflow-x-auto rounded border border-gray-200 bg-white">
          <table className="w-full min-w-[78rem] text-sm" data-testid="steps-table">
            <thead className="bg-gray-50 text-left text-xs  text-gray-500">
              <tr><th className="p-2">No</th><th className="p-2">Step</th><th className="p-2">Duration</th><th className="p-2">Variance</th><th className="p-2">Target</th><th className="p-2">Projected</th><th className="p-2">Assigned to</th><th className="p-2">Manager</th><th className="p-2">Completed</th><th className="p-2">Completed by</th><th className="p-2">Comments</th><th className="p-2">Delivery</th><th className="p-2">Critical</th><th className="p-2">Fixed</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const a = assignOf(r.key);
                const late = !r.actualDate && r.targetDate && r.targetDate < new Date().toISOString().slice(0, 10);
                return (
                  <tr key={r.key} className={"border-t border-gray-100 " + (late ? "bg-red-50" : "")}>
                    <td className="p-2 tabular-nums">{r.no}</td>
                    <td className="p-2 font-medium">{r.name}<div className="text-[11px] font-normal text-gray-500">{r.stem}{r.ownerRole ? " · " + r.ownerRole : ""}</div></td>
                    <td className="p-2 tabular-nums">{r.daysBeforeDispatch !== undefined ? r.daysBeforeDispatch + " before dispatch" : r.leadDays + (r.workingDays ? " working" : "")}</td>
                    <td className={"p-2 tabular-nums " + (r.varianceDays && r.varianceDays > 0 ? "text-red-700" : r.varianceDays && r.varianceDays < 0 ? "text-green-700" : "")}>{r.varianceDays === null ? "" : (r.varianceDays > 0 ? "+" : "") + r.varianceDays}</td>
                    <td className="p-2 tabular-nums">{fmtDate(r.targetDate)}</td>
                    <td className={"p-2 tabular-nums " + (!r.actualDate && r.projectedDate > r.targetDate ? "text-amber-700" : "")}>{fmtDate(r.projectedDate)}</td>
                    <td className="p-2"><input className={cell} defaultValue={a.assignedTo} key={"a" + r.key + a.assignedTo} aria-label={"Assigned to " + r.name} onBlur={(e) => e.target.value !== a.assignedTo && saveAssign(r.key, { assignedTo: e.target.value })} /></td>
                    <td className="p-2"><input className={cell} defaultValue={a.manager} key={"m" + r.key + a.manager} aria-label={"Manager of " + r.name} onBlur={(e) => e.target.value !== a.manager && saveAssign(r.key, { manager: e.target.value })} /></td>
                    <td className="p-2"><input className={cell} type="date" defaultValue={r.actualDate || ""} key={"d" + r.key + (r.actualDate || "")} aria-label={"Completed date of " + r.name} onBlur={(e) => e.target.value !== (r.actualDate || "") && saveDate(r.key, e.target.value)} /></td>
                    <td className="p-2"><input className={cell} defaultValue={a.completedBy} key={"c" + r.key + a.completedBy} aria-label={"Completed by on " + r.name} onBlur={(e) => e.target.value !== a.completedBy && saveAssign(r.key, { completedBy: e.target.value })} /></td>
                    <td className="p-2"><input className={cell} defaultValue={a.comments} key={"n" + r.key + a.comments} aria-label={"Comments on " + r.name} onBlur={(e) => e.target.value !== a.comments && saveAssign(r.key, { comments: e.target.value })} /></td>
                    <td className="p-2 text-xs">{tick(r.isDispatch)}</td>
                    <td className="p-2 text-xs">{tick(r.critical)}</td>
                    <td className="p-2 text-xs">{tick(r.isFixed)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!order && <p className="text-sm text-gray-500">Choose a job to see its steps.</p>}
    </div>
  );
}
