import { useState } from "react";
import { Btn, Notice, inputCls, useLoad, fmtDate } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

type Admin = { orderId: number; customer: string; portalOn: boolean; published: { status: string; expectedDate: string; reason: string; hidden: boolean; publishedAt: string; publishedBy: string } | null; internal: { daysLate: number; predicted: string | null } | null;
  approvals: { id: number; kind: string; neededBy: string; effect: string; status: string; comment: string }[]; messages: { id: number; direction: string; body: string; by: string; at: string }[]; reasons: string[] };
const STATUS = [["on_track", "On track"], ["at_risk", "At risk"], ["late", "Running late"]];
// The factory's side of the customer portal for one job: what the customer is shown, next to what the factory predicts. Nothing here is sent until Publish is pressed, and the customer only ever sees the status, the date and a reason from a short list.
export function PortalPublish({ orderId }: { orderId: number | string }) {
  const d = useLoad<Admin>(() => rootApi("/portal-admin/orders/" + orderId), [orderId]);
  const [status, setStatus] = useState(""); const [date, setDate] = useState(""); const [reason, setReason] = useState(""); const [hidden, setHidden] = useState(false);
  const [kind, setKind] = useState("sample"); const [needed, setNeeded] = useState(""); const [reply, setReply] = useState(""); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const a = d.data;
  if (!a || !a.portalOn) return null;
  const cur = { status: status || (a.published ? a.published.status : "on_track"), date: date || (a.published ? a.published.expectedDate : ""), reason: reason || (a.published ? a.published.reason : "") };
  const act = async (fn: () => Promise<unknown>, done: string) => { setErr(""); setOk(""); try { await fn(); setOk(done); d.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="mb-3 rounded border border-gray-200 bg-white p-3" data-testid="portal-publish">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div className="text-sm font-medium">Customer portal ({a.customer})</div>
        <a className="text-xs text-primary underline" href={"/portal?as=" + encodeURIComponent(String((a as any).customerId || ""))} target="_blank" rel="noreferrer" data-testid="portal-open-customer">Open as the customer</a></div>
      <Notice>{err}</Notice>{ok && <Notice kind="ok">{ok}</Notice>}
      <div className="mb-2 text-xs text-gray-600">The customer now sees: <b>{a.published ? (STATUS.find((s) => s[0] === a.published!.status) || ["", "On track"])[1] : "On track (nothing published)"}</b>{a.published && a.published.expectedDate ? ", expected " + fmtDate(a.published.expectedDate) : ""}{a.published && a.published.reason ? ", " + a.published.reason : ""}.
        {a.internal && <> Inside the factory this job is predicted {a.internal.daysLate > 0 ? a.internal.daysLate + " days late" : "on time"}{a.internal.predicted ? " (" + fmtDate(a.internal.predicted) + ")" : ""}. That is not shown to the customer.</>}</div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs">Status<select className={inputCls + " mt-1"} value={cur.status} onChange={(e) => setStatus(e.target.value)} data-testid="portal-status-select">{STATUS.map((s) => <option key={s[0]} value={s[0]}>{s[1]}</option>)}</select></label>
        <label className="text-xs">Expected date<input type="date" className={inputCls + " mt-1"} value={cur.date} onChange={(e) => setDate(e.target.value)} data-testid="portal-date" /></label>
        {cur.status !== "on_track" && <label className="text-xs">Reason shown<select className={inputCls + " mt-1"} value={cur.reason} onChange={(e) => setReason(e.target.value)} data-testid="portal-reason"><option value="">Choose</option>{a.reasons.map((r) => <option key={r}>{r}</option>)}</select></label>}
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />Hide this job</label>
        <Btn onClick={() => act(() => rootApi("/portal-admin/orders/" + orderId + "/publish", send("PUT", { status: cur.status, expectedDate: cur.date, reason: cur.reason, hidden })), "Published to the customer.")} data-testid="portal-publish-go">Publish</Btn>
      </div>
      <div className="mt-3 border-t border-gray-100 pt-2"><div className="mb-1 text-xs font-medium">Approvals asked for</div>
        {a.approvals.map((x) => <div key={x.id} className="text-xs text-gray-700">{x.kind}: {x.status === "waiting" ? "waiting for the customer" : x.status === "approved" ? "approved" : "customer asked for a change: " + x.comment}{x.neededBy ? ", needed by " + fmtDate(x.neededBy) : ""}</div>)}
        <div className="mt-1 flex flex-wrap items-end gap-2"><select className={inputCls + " !w-36"} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Approval type">{["sample", "lab dip", "size set", "artwork", "trims"].map((k) => <option key={k}>{k}</option>)}</select><input type="date" className={inputCls + " !w-40"} value={needed} onChange={(e) => setNeeded(e.target.value)} aria-label="Needed by" /><Btn kind="plain" onClick={() => act(() => rootApi("/portal-admin/orders/" + orderId + "/approvals", send("POST", { kind, neededBy: needed })), "Approval requested.")} data-testid="portal-ask-approval">Ask the customer to approve</Btn></div></div>
      <div className="mt-3 border-t border-gray-100 pt-2"><div className="mb-1 text-xs font-medium">Conversation</div>
        {a.messages.map((m) => <div key={m.id} className={"mb-1 rounded p-1.5 text-xs " + (m.direction === "in" ? "bg-gray-100" : "bg-green-50")}>{m.direction === "in" ? "Customer" : m.by || "Factory"}: {m.body}</div>)}
        <div className="flex gap-2"><input className={inputCls} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to the customer" aria-label="Reply to the customer" data-testid="portal-reply" /><Btn disabled={!reply.trim()} onClick={() => act(async () => { await rootApi("/portal-admin/orders/" + orderId + "/reply", send("POST", { body: reply })); setReply(""); }, "Reply sent.")}>Reply</Btn></div></div>
    </div>
  );
}
