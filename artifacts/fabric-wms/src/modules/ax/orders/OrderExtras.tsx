import { useState } from "react";
import { useConfirm } from "@/components/confirm";
import { Btn, Card, Notice, useLoad } from "@/components/erp";
import { axApi, send, fmtDateTime } from "../shared";

type FileRow = { id: number; name: string; size: number; createdBy: string; createdAt: string };
const b64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error("Could not read " + f.name)); r.readAsDataURL(f); });

// PO files and other attachments kept with the order (Advanced).
export function FilesCard({ orderId }: { orderId: number }) {
  const { ask: sure, dialog } = useConfirm();
  const files = useLoad<FileRow[]>(() => axApi("/orders/" + orderId + "/files"), [orderId]); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const add = async (fl: FileList | null) => {
    const f = fl && fl[0]; if (!f) return; if (f.size > 1_500_000) { setErr(f.name + " is too big (1.5 MB at most)."); return; }
    setErr(""); setBusy(true);
    try { await axApi("/orders/" + orderId + "/files", send("POST", { name: f.name, mime: f.type, data: await b64(f) })); files.reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Card title="PO and other files" className="mt-3">
      {dialog}
      <Notice>{err || files.err}</Notice>
      <ul className="mb-2 text-sm">{(files.data || []).map((f) => <li key={f.id} className="flex items-center gap-3"><a className="text-primary underline" href={"/api/ax/orders/files/" + f.id}>{f.name}</a><span className="text-xs text-gray-500">{Math.round(f.size / 1024)} KB, {f.createdBy} {fmtDateTime(f.createdAt)}</span>
        <button type="button" className="text-xs text-red-700 underline" onClick={async () => { if (!(await sure({ title: "Remove " + f.name + "?", body: "The file is deleted from this order.", confirm: "Remove file", cancel: "Keep file", danger: true }))) return; try { await axApi("/orders/files/" + f.id, send("DELETE")); files.reload(); } catch (e: any) { setErr(e.message); } }}>Remove</button></li>)}
        {files.data && !files.data.length ? <li className="text-gray-500">No files yet.</li> : null}</ul>
      <label className="text-sm">Add a file (1.5 MB at most)<input type="file" disabled={busy} className="mt-1 block text-sm" onChange={(e) => { void add(e.target.files); e.target.value = ""; }} /></label>
    </Card>
  );
}

type LinkRow = { id: number; label: string; revoked: boolean; expiresAt: string; createdBy: string; createdAt: string; lastSeen: string | null };
// The customer status link: make it, copy it, revoke it. The address is shown once, when it is made (only a fingerprint is stored).
export function StatusLinkCard({ customer }: { customer: string }) {
  const { ask: sure, dialog } = useConfirm();
  const links = useLoad<LinkRow[]>(() => axApi("/orders/links?customer=" + encodeURIComponent(customer)), [customer]);
  const [err, setErr] = useState(""); const [fresh, setFresh] = useState(""); const [copied, setCopied] = useState(false);
  const make = async () => {
    setErr(""); setCopied(false);
    try { const r = await axApi<{ path: string }>("/orders/links", send("POST", { customer, days: 90 })); setFresh(window.location.origin + r.path); links.reload(); } catch (e: any) { setErr(e.message); }
  };
  const revoke = async (l: LinkRow) => { if (!(await sure({ title: "Revoke this link?", body: "The customer's page stops working at once.", confirm: "Revoke link", cancel: "Keep link", danger: true }))) return; try { await axApi("/orders/links/" + l.id + "/revoke", send("POST", {})); links.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <Card title={"Status link for " + customer} className="mt-3">
      {dialog}
      <p className="mb-2 text-xs text-gray-600">A private page that shows this customer's open orders, stage, expected date and metres packed and sent. It shows nothing else and cannot change anything. Links last 90 days and can be revoked.</p>
      <Notice>{err || links.err}</Notice>
      {fresh ? <div className="mb-2 rounded border border-green-300 bg-green-50 p-2 text-sm"><div className="break-all font-mono text-xs">{fresh}</div><div className="mt-1 flex gap-2"><Btn kind="plain" onClick={async () => { try { await navigator.clipboard.writeText(fresh); setCopied(true); } catch { setErr("Copy did not work: select the address and copy it by hand."); } }}>{copied ? "Copied" : "Copy the link"}</Btn></div><div className="mt-1 text-xs text-gray-600">Copy it now: it is not shown again.</div></div> : null}
      <Btn onClick={make}>Make a new link</Btn>
      <ul className="mt-2 text-sm">{(links.data || []).map((l) => <li key={l.id} className="flex flex-wrap items-center gap-3 border-t border-gray-100 py-1"><span>Made {fmtDateTime(l.createdAt)} by {l.createdBy}</span><span className="text-xs text-gray-500">{l.revoked ? "Revoked" : "Expires " + fmtDateTime(l.expiresAt)}{l.lastSeen ? ", last opened " + fmtDateTime(l.lastSeen) : ", not opened yet"}</span>{!l.revoked ? <button type="button" className="text-xs text-red-700 underline" onClick={() => void revoke(l)}>Revoke</button> : null}</li>)}</ul>
    </Card>
  );
}
