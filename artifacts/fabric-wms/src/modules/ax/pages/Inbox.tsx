import { poText } from "@workspace/production-calc/antex";
import { useState } from "react";
import { Link } from "wouter";
import { useConfirm } from "@/components/confirm";
import { PageHead, Btn, Card, Notice, Field, inputCls, useLoad } from "@/components/erp";
import { axApi, send, ago, fmtDateTime, useQueryParam } from "../shared";
import { Advanced, useMode } from "../mode";

// One list for every order request (the 4 or 5 order mailboxes in one place). Nothing becomes an order until a person confirms the draft.
type Item = { id: number; receivedAt: string; mailbox: string; from: string; subject: string; source: string; status: "new" | "converted" | "dismissed"; orderId: number | null; orderNo: string; parsed: any; note: string; handledBy: string; duplicates?: { kind: "order" | "inbox"; id: number; no: string }[] };

export default function Inbox() {
  const [status, setStatus] = useQueryParam("status", "new");
  const { data, err, reload } = useLoad<{ rows: Item[]; counts: { new: number; old: number } }>(() => axApi("/inbox?status=" + status), [status]);
  const [adding, setAdding] = useState(false); const { mode } = useMode();
  return (
    <div className="space-y-4">
      <PageHead title="Order inbox" sub="Every order request in one list, so none is lost when someone is away.">
        <Btn onClick={() => setAdding((a) => !a)}>{adding ? "Close" : "Add a request"}</Btn>
      </PageHead>
      {err && <Notice>{err}</Notice>}
      {data && data.counts.old > 0 && status === "new" && <Notice kind="error">{data.counts.old} request{data.counts.old === 1 ? " has" : "s have"} waited more than a day. Make the order or dismiss it.</Notice>}
      {adding && <AddForm onDone={() => { setAdding(false); reload(); }} />}
      <div className="flex gap-1" role="tablist" aria-label="Status">
        {[["new", "To do" + (data ? " (" + data.counts.new + ")" : "")], ["converted", "Made into orders"], ...(mode === "advanced" || status === "dismissed" ? [["dismissed", "Dismissed"]] : [])].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={status === k} onClick={() => setStatus(k)} className={"rounded-md border px-3 py-1.5 text-sm font-medium " + (status === k ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}>{l}</button>
        ))}
      </div>
      {!data ? <p className="text-sm text-gray-500">Loading...</p> : data.rows.length === 0 ? <Card><p className="text-sm text-gray-600">{status === "new" ? "Nothing waiting. New requests appear here." : "Nothing here."}</p></Card> : (
        <ul className="space-y-3">{data.rows.map((i) => <Row key={i.id} i={i} onChange={reload} />)}</ul>
      )}
    </div>
  );
}

function Row({ i, onChange }: { i: Item; onChange: () => void }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [body, setBody] = useState<string | null>(null); const { ask: sure, dialog } = useConfirm();
  const p = i.parsed; const waiting = i.status === "new" && Date.now() - new Date(i.receivedAt).getTime() > 864e5;
  const dismiss = async () => { if (!(await sure({ title: "Dismiss this request?", body: "It stays in the Dismissed list.", confirm: "Dismiss request", cancel: "Keep request" }))) return; setBusy(true); try { await axApi("/inbox/" + i.id + "/dismiss", send("POST", {})); onChange(); } catch (e: any) { setMsg(e.message); } setBusy(false); };
  const show = async () => { if (body !== null) { setBody(null); return; } try { setBody((await axApi("/inbox/" + i.id)).body || ""); } catch (e: any) { setMsg(e.message); } };
  return (
    <li className={"rounded-lg border bg-white p-3 " + (waiting ? "border-amber-400" : "border-gray-200")}>
      {dialog}
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{i.subject || "(no subject)"}</div>
          <div className="text-xs text-gray-500">{[i.from, i.mailbox, fmtDateTime(i.receivedAt) + " (" + ago(i.receivedAt) + ")", i.source === "forwarded" ? "from the mailbox" : "pasted"].filter(Boolean).join(" · ")}</div>
        </div>
        {i.status === "new" && <div className="flex gap-2"><Link href={"/orders/new?inbox=" + i.id} className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-white">Make order</Link><Btn kind="plain" disabled={busy} onClick={dismiss}>Dismiss</Btn></div>}
        {i.status === "converted" && i.orderId && <Link href={"/orders/" + i.orderId} className="text-sm font-medium text-primary underline">{i.orderNo}</Link>}
      </div>
      {p && <p className="mt-2 text-sm text-gray-700">Looks like: {p.customer ? <b>{p.customer}</b> : "customer not recognised"}{p.po ? ", " + poText(p.po) : ""}{p.due ? ", due " + p.due : ""}, {p.lines.length} line{p.lines.length === 1 ? "" : "s"} recognised.</p>}
      <Advanced>{i.status === "new" && i.duplicates && i.duplicates.length > 0 && <p role="alert" className="mt-2 rounded border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900">Possible duplicate: the same customer and PO number as {i.duplicates.map((d, n) => <span key={n}>{n ? ", " : ""}{d.kind === "order" ? <Link href={"/orders/" + d.id} className="underline">order {d.no}</Link> : d.no}</span>)}. Check before making another order.</p>}</Advanced>
      {i.note && <p className="mt-1 text-xs text-gray-500">Note: {i.note} ({i.handledBy})</p>}
      <button className="mt-2 text-xs text-primary underline" onClick={show}>{body === null ? "Show the email text" : "Hide the email text"}</button>
      {body !== null && <pre className="mt-1 max-h-60 overflow-auto whitespace-pre-wrap rounded bg-gray-50 p-2 text-xs">{body}</pre>}
      {msg && <Notice>{msg}</Notice>}
    </li>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ mailbox: "", from: "", subject: "", body: "" }); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  const save = async () => { setBusy(true); setErr(""); try { await axApi("/inbox", send("POST", f)); onDone(); } catch (e: any) { setErr(e.message); } setBusy(false); };
  return (
    <Card title="Add a request">
      <div className="grid gap-3 sm:grid-cols-3">
        <Advanced>
          <Field label="Mailbox it came to"><input className={inputCls} value={f.mailbox} onChange={set("mailbox")} placeholder="for example orders@" /></Field>
          <Field label="From"><input className={inputCls} value={f.from} onChange={set("from")} /></Field>
          <Field label="Subject"><input className={inputCls} value={f.subject} onChange={set("subject")} /></Field>
        </Advanced>
        <Field label="Paste the email or order text" className="sm:col-span-3"><textarea className={inputCls + " h-40"} value={f.body} onChange={set("body")} /></Field>
      </div>
      {err && <Notice>{err}</Notice>}
      <div className="mt-3"><Btn disabled={busy || !f.body.trim()} onClick={save}>{busy ? "Saving..." : "Add to the inbox"}</Btn></div>
    </Card>
  );
}
