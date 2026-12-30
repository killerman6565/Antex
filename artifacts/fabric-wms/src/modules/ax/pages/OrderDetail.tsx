import { poText } from "@workspace/production-calc/antex";
import { antexLogoSvg } from "../brand/logo";
import { useState } from "react";
import { useConfirm } from "@/components/confirm";
import { Link, useLocation } from "wouter";
import { PageHead, Btn, Card, Notice, Field, Table, useLoad, inputCls, fmtDate } from "@/components/erp";
import { openAndPrint } from "@/lib/printKit";
import { axApi, send, useLookups, RiskPill, RISK_COLOUR, fmtM, fmtDateTime, ago, fmtQty, pieceLen, fmtNum, fmtDay } from "../shared";
import { ProductBox, type Product } from "../orders/ProductBox";
import type { Risk } from "../types";
import { isoDue, daysFromToday } from "../orders/dates";
import { StepTracker, type Step } from "../orders/StepTracker";
import { FilesCard, StatusLinkCard } from "../orders/OrderExtras";
import { Advanced } from "../mode";

type LineV = { id: number; lineNo: number; productCode: string; productName: string; dept: string; qty: number; unit: string; pieceLenCm?: number | null; due: string | null; notes: string; cancelled: boolean; producedM: number; packedM: number; dispatchedM: number; rejectedM: number; stage: string; risk: Risk; predictedEnd: string | null; overM: number; groupTag?: string; customerCode?: string; closedShort?: boolean; closedReason?: string; notSentM?: number; cord?: { id: number; no: string; productCode: string; metres: number; madeM: number; status: string; due: string | null } | null; cordWhy?: string };
type JobV = { id: number; no: string; kind: "main" | "prep"; prepType: string; lineId: number | null; dept: string; machine: string; status: string; metres: number; producedM: number; plannedStart: string | null; plannedEnd: string | null };
type Detail = { id: number; no: string; customer: string; po: string; due: string | null; stockOrder: boolean; notes: string; createdBy: string; createdAt: string; status: string; stage: string; risk: Risk; lines: LineV[]; jobs: JobV[]; units: { id: number }[]; rejects: { stage: string; reason: string; kg: number; metres: number }[]; events: { at: string; kind: string; who: string; text: string }[]; daysToDue: number | null; steps?: Step[] };

const STAGE_WORD: Record<string, string> = { waiting: "Waiting", planned: "Planned", running: "Running", made: "Made", packed: "Packed", dispatched: "Despatched", cancelled: "Cancelled" };
const JOB_WORD: Record<string, string> = { draft: "Draft plan", queued: "Waiting for a machine", planned: "Planned", ready: "Ready", running: "Running", stopped: "Stopped", done: "Done", cancelled: "Cancelled" };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const pct = (a: number, b: number) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);

function Bar({ value, total, label, len }: { value: number; total: number; label: string; len?: number | null }) {
  const p = pct(value, total);
  return <div className="flex items-center gap-2"><span className="h-2 w-24 overflow-hidden rounded bg-gray-200" role="progressbar" aria-label={label} aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}><span className="block h-full bg-primary" style={{ width: p + "%" }} /></span><span className="text-xs tabular-nums">{fmtQty(value, len)} ({p}%)</span></div>;
}

export default function OrderDetail({ id }: { id: string }) {
  const [, go] = useLocation(); const { ask: sure, dialog } = useConfirm();
  const { deptName } = useLookups();
  const d = useLoad<Detail>(() => axApi("/orders/" + id), [id]);
  const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ po: string; due: string; notes: string } | null>(null);
  const [qtyEdit, setQtyEdit] = useState<{ id: number; qty: string } | null>(null);
  const [closing, setClosing] = useState<{ lineId: number; reason: string } | null>(null); // lineId 0 = the whole order
  const [adding, setAdding] = useState<{ code: string; product: Product | null; qty: string; note: string } | null>(null);

  const o = d.data;
  // Every write goes through here: shows the server's message on failure and reloads on success.
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setErr(""); setOk(""); setBusy(true);
    try { await fn(); d.reload(); setOk(done); return true; } catch (e: any) { setErr(e.message); return false; } finally { setBusy(false); }
  };
  const saveHeader = async () => { if (!edit || !o) return; if (await run(() => axApi("/orders/" + o.id, send("PUT", { po: edit.po.trim(), due: edit.due || null, notes: edit.notes.trim() })), "Order updated.")) setEdit(null); };
  const saveQty = async () => {
    if (!qtyEdit) return;
    const n = Number(qtyEdit.qty); if (!(n > 0)) { setErr("A quantity above zero is required."); return; }
    setErr(""); setOk(""); setBusy(true);
    try {
      await axApi("/orders/lines/" + qtyEdit.id, send("PUT", { qty: n }));
      // The server explains what happened to the job in the order history; show that line so the person sees the real outcome.
      const fresh = await axApi<Detail>("/orders/" + id); d.setData(fresh);
      setOk(fresh.events[0]?.text || "Quantity changed."); setQtyEdit(null);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const addLine = async () => {
    if (!adding || !o) return;
    if (!adding.product) { setErr("Pick a product from the list."); return; }
    if (!(Number(adding.qty) > 0)) { setErr("A quantity above zero is required."); return; }
    if (await run(() => axApi("/orders/" + o.id + "/lines", send("POST", { productCode: adding.product!.code, qty: Number(adding.qty), notes: adding.note.trim() })), "Line added. A job is waiting in its department's queue.")) setAdding(null);
  };
  // a job on the machine is never left open: the server asks, and the office chooses to stop it or keep it running for stock
  const [onMachine, setOnMachine] = useState<{ message: string; path: string; body: Record<string, unknown>; ok: string } | null>(null);
  const cancelAsking = (path: string, body: Record<string, unknown>, ok: string) => run(async () => {
    try { await axApi(path, send("PUT", body)); setOnMachine(null); }
    catch (e: any) { if (!e.body?.needsRunning) throw e; setOnMachine({ message: e.message, path, body, ok }); throw new Error("Choose what happens to the job on the machine, below."); }
  }, ok);
  const cancelLine = async (l: LineV) => { if (await sure({ title: "Cancel line " + l.lineNo + " (" + l.productCode + ")?", body: "Jobs that have not started are cancelled. This cannot be undone.", confirm: "Cancel line " + l.lineNo, cancel: "Keep line", danger: true })) void cancelAsking("/orders/lines/" + l.id, { cancelled: true }, "Line cancelled."); };
  const cancelOrder = async () => { if (o && await sure({ title: "Cancel order " + o.no + "?", body: "Every job that has not started is cancelled. This cannot be undone.", confirm: "Cancel order " + o.no, cancel: "Keep order", danger: true })) void cancelAsking("/orders/" + o.id, { cancel: true }, "Order cancelled."); };
  const onMachineBox = onMachine ? (
    <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3" role="alertdialog" aria-label="A job is on the machine">
      <p className="mb-2 text-sm font-medium">{onMachine.message}</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="danger" type="button" onClick={() => void cancelAsking(onMachine.path, { ...onMachine.body, running: "stop" }, onMachine.ok + " The job was stopped.")}>Stop the job</Btn>
        <Btn type="button" onClick={() => void cancelAsking(onMachine.path, { ...onMachine.body, running: "keep" }, onMachine.ok + " The job keeps running for stock.")}>Keep it running for stock</Btn>
        <Btn kind="plain" type="button" onClick={() => setOnMachine(null)}>Do not cancel</Btn>
      </div>
    </div>
  ) : null;

  const closeShort = async () => {
    if (!closing || !o) return;
    if (!closing.reason.trim()) { setErr("Say why the rest is not being sent."); return; }
    if (await run(() => axApi("/orders/" + o.id + "/close-short", send("POST", { lineId: closing.lineId || undefined, reason: closing.reason.trim() })), "Closed short.")) setClosing(null);
  };
  const reopenLine = (l: LineV) => void run(() => axApi("/orders/lines/" + l.id + "/reopen", send("POST", {})), "Line " + l.lineNo + " is open again.");
  const closeForm = closing ? (
    <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
      <Field label={closing.lineId ? "Why is the rest of this line not being sent?" : "Why is the rest of this order not being sent?"}><input className={inputCls} autoFocus maxLength={200} value={closing.reason} onChange={(e) => setClosing({ ...closing, reason: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") void closeShort(); if (e.key === "Escape") setClosing(null); }} /></Field>
      <p className="mt-1 text-xs text-gray-600">Work that has not started is cancelled. The customer sees how many metres will not be sent, not this reason.</p>
      <div className="mt-2 flex gap-2"><Btn disabled={busy} onClick={closeShort}>Close short</Btn><Btn kind="plain" onClick={() => setClosing(null)}>Keep it open</Btn></div>
    </div>
  ) : null;

  const stageWord = !o ? "" : o.stage === "dispatched" && o.lines.some((l) => l.closedShort) ? "Closed short" : STAGE_WORD[o.stage] || o.stage;
  const print = () => {
    if (!o) return;
    const rows = o.lines.map((l) => "<tr><td>" + l.lineNo + "</td><td>" + esc(l.productCode) + "<br>" + esc(l.productName) + "</td><td>" + esc(deptName(l.dept)) + "</td><td class=r>" + fmtQty(l.qty, l.pieceLenCm) + "</td><td class=r>" + fmtQty(l.producedM, l.pieceLenCm) + "</td><td class=r>" + fmtQty(l.packedM, l.pieceLenCm) + "</td><td class=r>" + fmtQty(l.dispatchedM, l.pieceLenCm) + "</td><td>" + (l.cancelled ? "Cancelled" : esc(STAGE_WORD[l.stage] || l.stage)) + "</td></tr>").join("");
    const ok2 = openAndPrint("Order " + o.no, "body{font:12px Arial,sans-serif;margin:12mm}h1{font-size:18px;margin:0 0 4px}table{border-collapse:collapse;width:100%;margin-top:10px}th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}.r{text-align:right}.m{color:#444;margin:2px 0}",
      antexLogoSvg("10mm") + "<h1>Order " + esc(o.no) + "</h1><p class=m>Customer: <b>" + esc(o.stockOrder ? "Stock order" : o.customer) + "</b>" + (o.po ? " &nbsp; <b>" + esc(poText(o.po)) + "</b>" : "") + "</p><p class=m>Due: <b>" + (isoDue(o.due) ? fmtDate(isoDue(o.due)) : "no date") + "</b> &nbsp; Status: " + esc(stageWord) + "</p>" + (o.notes ? "<p class=m>Note: " + esc(o.notes) + "</p>" : "") +
      "<table><thead><tr><th>Line</th><th>Product</th><th>Department</th><th>Ordered</th><th>Made</th><th>Packed</th><th>Despatched</th><th>Stage</th></tr></thead><tbody>" + rows + "</tbody></table><p class=m>Printed " + esc(new Date().toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })) + "</p>");
    if (!ok2) setErr("The print window was blocked. Allow pop-ups for this site and try again.");
  };

  if (d.err && !o) return <div className="p-4"><Notice>{d.err}</Notice><Btn kind="plain" onClick={() => go("/orders")}>Back to orders</Btn></div>;
  if (!o) return <div className="p-4 text-sm text-gray-500">Loading order...</div>;

  const live = o.lines.filter((l) => !l.cancelled);
  const tot = (f: (l: LineV) => number) => live.reduce((s, l) => s + f(l), 0);
  // metres and pieces are shown apart and never added together
  const both = (f: (l: LineV) => number) => {
    const m = live.filter((l) => !l.pieceLenCm).reduce((s, l) => s + f(l), 0), pc = live.filter((l) => l.pieceLenCm).reduce((s, l) => s + Math.round((f(l) * 100) / l.pieceLenCm!), 0);
    const anyM = live.some((l) => !l.pieceLenCm), anyPc = live.some((l) => l.pieceLenCm);
    return [anyM || !anyPc ? fmtM(m) : "", anyPc ? fmtNum(pc) + " pieces" : ""].filter(Boolean).join(" and ");
  };
  const cancelled = o.status === "cancelled"; const daysToDue = daysFromToday(isoDue(o.due));
  const jobsOf = (l: LineV) => o.jobs.filter((j) => j.lineId === l.id || j.id === l.cord?.id); // the cord job is shown with the line it is for

  return (
    <div className="p-4">
      {dialog}
      <PageHead title={"Order " + o.no} sub={(o.stockOrder ? "Stock order" : o.customer) + (o.po ? ", " + poText(o.po) : "") + ". Entered " + fmtDateTime(o.createdAt) + (o.createdBy ? " by " + o.createdBy : "") + "."}>
        <Btn kind="plain" onClick={() => go("/orders")}>All orders</Btn>
        <Btn kind="plain" onClick={print}>Print summary</Btn>
        {!cancelled && o.stage !== "dispatched" && !o.stockOrder ? <Btn kind="plain" onClick={() => go("/dispatch?order=" + o.id)}>Despatch this order</Btn> : null}
        {!cancelled && o.stage !== "dispatched" && o.lines.some((l) => !l.cancelled && l.dispatchedM > 0) ? <Btn kind="plain" onClick={() => setClosing({ lineId: 0, reason: "" })}>Close short</Btn> : null}
        {!cancelled && <Btn kind="danger" disabled={busy} onClick={cancelOrder}>Cancel order</Btn>}
      </PageHead>
      <Notice>{err}</Notice><Notice kind="ok">{ok}</Notice>
      {onMachineBox}
      {closing && !closing.lineId ? <div className="mb-3">{closeForm}</div> : null}

      <div className="mb-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[["Ordered", both((l) => l.qty)], ["Made", both((l) => l.producedM)], ["Packed", both((l) => l.packedM)], ["Despatched", both((l) => l.dispatchedM)], ["Over made", both((l) => l.overM)], ["Rejected", both((l) => l.rejectedM)]].map(([k, v]) => <div key={k} className="rounded-xl border border-gray-200 bg-white shadow-sm p-3"><div className="text-xs text-gray-500">{k}</div><div className="text-xl font-semibold">{v}</div></div>)}
      </div>

      <Card title="Order details" className="mb-3">
        {edit ? (
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Customer PO number"><input className={inputCls} value={edit.po} onChange={(e) => setEdit({ ...edit, po: e.target.value })} /></Field>
            <Field label="Due date"><input type="date" className={inputCls} value={edit.due} onChange={(e) => setEdit({ ...edit, due: e.target.value })} /></Field>
            <Field label="Note" className="md:col-span-2"><input className={inputCls} value={edit.notes} maxLength={500} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
            <div className="flex gap-2"><Btn disabled={busy} onClick={saveHeader}>{busy ? "Saving..." : "Save"}</Btn><Btn kind="plain" onClick={() => setEdit(null)}>Cancel</Btn></div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <span><span className="text-gray-500">Due </span><b>{isoDue(o.due) ? fmtDate(isoDue(o.due)) : "No date"}</b>{daysToDue !== null && !cancelled ? <span className="text-gray-500"> ({daysToDue < 0 ? -daysToDue + " days ago" : daysToDue === 0 ? "today" : "in " + daysToDue + " days"})</span> : null}</span>
            <span><span className="text-gray-500">Stage </span><b>{stageWord}</b></span>
            {cancelled ? <span className="font-medium text-red-700">Cancelled</span> : <RiskPill risk={o.risk} />}
            {o.notes && <span><span className="text-gray-500">Note </span>{o.notes}</span>}
            {!cancelled && <Btn kind="plain" className="ml-auto" onClick={() => setEdit({ po: o.po, due: isoDue(o.due) || "", notes: o.notes })}>Edit due date, PO and note</Btn>}
          </div>
        )}
      </Card>

      {o.steps && !cancelled ? <Card title="Where it is" className="mb-3"><StepTracker steps={o.steps} /></Card> : null}

      <h2 className="mb-2 text-base font-semibold">Lines and jobs</h2>
      <div className="space-y-3">
        {o.lines.map((l) => (
          <div key={l.id} className={"rounded-xl border border-gray-200 bg-white shadow-sm " + (l.cancelled ? "opacity-60" : "")}>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-gray-100 p-3 text-sm">
              <span className="font-semibold">Line {l.lineNo}</span>
              <span>{l.productCode} <span className="text-gray-500">{l.productName}</span></span>
              <Advanced>{l.customerCode ? <span className="text-xs text-blue-800">their code {l.customerCode}</span> : null}{l.groupTag ? <span className="rounded bg-gray-100 px-2 py-0.5 text-xs">group {l.groupTag}</span> : null}</Advanced>
              <span className="text-gray-500">{deptName(l.dept)}</span>
              <span className="rounded bg-gray-100 px-2 py-0.5 text-xs">{l.cancelled ? "Cancelled" : l.closedShort ? "Closed short" : STAGE_WORD[l.stage] || l.stage}</span>
              {!l.cancelled && <span className="inline-flex items-center gap-1 text-xs"><span className="inline-block h-2 w-2 rounded-full" style={{ background: RISK_COLOUR[l.risk] }} />{l.risk === "late" ? "Late" : l.risk === "at_risk" ? "At risk" : l.risk === "no_date" ? "No date" : "On track"}</span>}
              {l.predictedEnd && !l.cancelled && <span className="text-xs text-gray-500">Predicted finish {fmtDateTime(l.predictedEnd)}</span>}
            </div>
            <div className="grid gap-3 p-3 md:grid-cols-[16rem_minmax(0,1fr)]">
              <div className="space-y-1.5 text-sm">
                {qtyEdit?.id === l.id ? (
                  <div><Field label={"Ordered (" + (l.pieceLenCm ? "pieces" : l.unit) + ")"}><input type="number" min="0" step="any" className={inputCls} autoFocus value={qtyEdit.qty} onChange={(e) => setQtyEdit({ id: l.id, qty: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") void saveQty(); if (e.key === "Escape") setQtyEdit(null); }} /></Field>
                    <div className="mt-1 flex gap-2"><Btn disabled={busy} onClick={saveQty}>Save</Btn><Btn kind="plain" onClick={() => setQtyEdit(null)}>Cancel</Btn></div></div>
                ) : <div>Ordered <b>{fmtQty(l.qty, l.pieceLenCm)}</b>{l.pieceLenCm ? <span className="text-xs text-gray-500"> ({fmtM(l.qty)} of cord at {l.pieceLenCm} cm)</span> : null}</div>}
                <div className="text-xs text-gray-500">Made</div><Bar value={l.producedM} total={l.qty} len={l.pieceLenCm} label={"Line " + l.lineNo + " made"} />
                <div className="text-xs text-gray-500">Packed</div><Bar value={l.packedM} total={l.qty} len={l.pieceLenCm} label={"Line " + l.lineNo + " packed"} />
                <div className="text-xs text-gray-500">Despatched {fmtQty(l.dispatchedM, l.pieceLenCm)}{l.overM > 0 ? ", over made " + fmtQty(l.overM, l.pieceLenCm) : ""}{l.rejectedM > 0 ? ", rejected " + fmtQty(l.rejectedM, l.pieceLenCm) : ""}</div>
                {l.cord ? <div className={"rounded-lg border p-2 text-xs " + (l.cordWhy ? "border-amber-400 bg-amber-50 text-amber-900" : "border-gray-200 bg-gray-50 text-gray-700")}>Made from <b>{l.cord.productCode}</b>: {fmtM(l.cord.metres)} on {l.cord.no}{l.cord.status === "done" ? ", ready" : l.cord.due ? ", needed by " + fmtDay(l.cord.due) : ""}{l.cordWhy ? <div className="mt-1 font-semibold">{l.cordWhy}</div> : null}</div> : null}
                {l.closedShort ? <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs">Not being sent: <b>{fmtQty(l.notSentM || 0, l.pieceLenCm)}</b>. {l.closedReason}<div className="mt-1"><Btn kind="plain" disabled={busy} onClick={() => reopenLine(l)}>Reopen line</Btn></div></div> : null}
                {!l.cancelled && !cancelled && !l.closedShort && qtyEdit?.id !== l.id && <div className="flex flex-wrap gap-2 pt-1"><Btn kind="plain" onClick={() => setQtyEdit({ id: l.id, qty: String(l.pieceLenCm ? Math.round((l.qty * 100) / l.pieceLenCm) : l.qty) })}>Change quantity</Btn>{l.stage !== "dispatched" ? <Btn kind="plain" disabled={busy} onClick={() => setClosing({ lineId: l.id, reason: "" })}>Close short</Btn> : null}<Btn kind="danger" disabled={busy} onClick={() => cancelLine(l)}>Cancel line</Btn></div>}
                {closing && closing.lineId === l.id ? closeForm : null}
              </div>
              <div>
                <Table head={["Job", "Kind", "Department", "Machine", "Planned start", "Planned end", "Status", "Made"]} empty="No jobs yet.">
                  {jobsOf(l).map((j) => (
                    <tr key={j.id} className="border-t border-gray-100">
                      <td className="p-2"><Link href={"/planning/job/" + j.id} className="text-primary underline">{j.no}</Link></td>
                      <td className="p-2">{j.kind === "prep" ? "Prep" + (j.prepType ? " (" + j.prepType + ")" : "") : j.id === l.cord?.id ? "Cord" : "Run"}</td>
                      <td className="p-2">{deptName(j.dept)}</td>
                      <td className="p-2">{j.machine || "Not booked"}</td>
                      <td className="p-2 whitespace-nowrap">{fmtDateTime(j.plannedStart) || "-"}</td>
                      <td className="p-2 whitespace-nowrap">{fmtDateTime(j.plannedEnd) || "-"}</td>
                      <td className="p-2">{JOB_WORD[j.status] || j.status}</td>
                      <td className="p-2">{j.kind === "main" ? <Bar value={j.producedM} total={j.metres} label={j.no + " made"} /> : null}</td>
                    </tr>
                  ))}
                </Table>
              </div>
            </div>
          </div>
        ))}
      </div>

      {!cancelled && (adding ? (
        <Card title="Add a line" className="mt-3">
          <div className="grid items-end gap-3 md:grid-cols-[1fr_10rem_14rem_auto]">
            <Field label="Product"><ProductBox id={0} autoFocus code={adding.code} product={adding.product} onCode={(s) => setAdding({ ...adding, code: s, product: null })} onPick={(p) => setAdding({ ...adding, code: p.code, product: p })} /></Field>
            <Field label={"Quantity (" + (pieceLen(adding.product) ? "pieces" : "m") + ")"}><input type="number" min="0" step="any" className={inputCls} value={adding.qty} onChange={(e) => setAdding({ ...adding, qty: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") void addLine(); }} /></Field>
            <Field label="Note (optional)"><input className={inputCls} value={adding.note} onChange={(e) => setAdding({ ...adding, note: e.target.value })} /></Field>
            <div className="flex gap-2"><Btn disabled={busy} onClick={addLine}>{busy ? "Saving..." : "Add line"}</Btn><Btn kind="plain" onClick={() => setAdding(null)}>Cancel</Btn></div>
          </div>
        </Card>
      ) : <Btn kind="plain" className="mt-3" onClick={() => setAdding({ code: "", product: null, qty: "", note: "" })}>Add a line</Btn>)}

      <Advanced><FilesCard orderId={o.id} />{!o.stockOrder ? <StatusLinkCard customer={o.customer} /> : null}</Advanced>

      {o.rejects.length > 0 && (
        <Card title="Rejects" className="mt-3">
          <ul className="text-sm">{o.rejects.map((r, i) => <li key={i}>{r.stage}: {r.reason || "no reason"}, {fmtM(r.metres)}{r.kg ? ", " + r.kg.toFixed(1) + " kg" : ""}</li>)}</ul>
        </Card>
      )}

      <Card title="History" className="mt-3">
        {o.events.length === 0 ? <p className="text-sm text-gray-500">Nothing recorded yet.</p> : (
          <ol className="space-y-1 text-sm">{o.events.map((e, i) => <li key={i} className="flex gap-3"><span className="w-28 shrink-0 text-xs text-gray-500" title={fmtDateTime(e.at)}>{fmtDateTime(e.at)} <span className="hidden xl:inline">({ago(e.at)})</span></span><span>{e.text}{e.who ? <span className="text-gray-500"> ({e.who})</span> : null}</span></li>)}</ol>
        )}
      </Card>
    </div>
  );
}
