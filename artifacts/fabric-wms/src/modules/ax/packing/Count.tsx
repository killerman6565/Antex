import { useRef, useState } from "react";
import { useConfirm } from "@/components/confirm";
import { Btn, Card, Notice, Table, useLoad, inputCls } from "@/components/erp";
import { axApi, send, useLookups, Stat, fmtM, fmtDateTime } from "../shared";

type Item = { id: number; label: string; kind: string; productCode: string; metres: number; customer: string; location: string; orderNo: string };
type Unexp = { label: string; why: string; productCode: string | null; metres: number | null };
type View = { session: { id: number; location: string; status: string; createdBy: string; createdAt: string; result: any }; expectedCount: number; foundCount: number; missing: Item[]; unexpected: Unexp[]; scanned: number };
type Row = { id: number; location: string; status: string; createdBy: string; createdAt: string; scanned: number };

// Finished-stock count by scanning (Advanced): scan every label you can see, check found, missing and unexpected, then a manager approves the adjustment.
export default function Count() {
  const { lookups } = useLookups(); const list = useLoad<Row[]>(() => axApi("/counts"), []);
  const [openId, setOpenId] = useState<number | null>(null); const [loc, setLoc] = useState(""); const [err, setErr] = useState("");
  const start = async () => { setErr(""); try { const r = await axApi<{ id: number }>("/counts", send("POST", { location: loc })); list.reload(); setOpenId(r.id); } catch (e: any) { setErr(e.message); } };
  return (
    <Card title="Count finished stock by scanning" className="mt-4">
      <Notice>{err || list.err}</Notice>
      {openId ? <Session id={openId} onClose={() => { setOpenId(null); list.reload(); }} /> : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">Where are you counting<select className={inputCls + " mt-0.5"} value={loc} onChange={(e) => setLoc(e.target.value)}><option value="">All finished stock</option>{(lookups?.settings.locations || []).map((l: string) => <option key={l}>{l}</option>)}</select></label>
            <Btn onClick={start}>Start a count</Btn>
          </div>
          <Table head={["Count", "Where", "Started", "By", "Scanned", "Status", ""]} empty={list.data ? "No counts yet." : "Loading..."}>
            {(list.data || []).map((c) => <tr key={c.id} className="border-t border-gray-100"><td className="p-2">#{c.id}</td><td className="p-2">{c.location || "All"}</td><td className="p-2">{fmtDateTime(c.createdAt)}</td><td className="p-2">{c.createdBy}</td><td className="p-2">{c.scanned}</td><td className="p-2">{c.status === "open" ? "Open" : c.status === "approved" ? "Approved" : "Cancelled"}</td><td className="p-2"><Btn kind="plain" onClick={() => setOpenId(c.id)}>{c.status === "open" ? "Continue" : "View"}</Btn></td></tr>)}
          </Table>
        </>
      )}
    </Card>
  );
}

function Session({ id, onClose }: { id: number; onClose: () => void }) {
  const v = useLoad<View>(() => axApi("/counts/" + id), [id]); const [scan, setScan] = useState(""); const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const ref = useRef<HTMLInputElement>(null); const { ask: sure, dialog } = useConfirm();
  const d = v.data; const open = d?.session.status === "open";
  const doScan = async () => {
    const label = scan.trim(); if (!label) return; setScan("");
    try { const r = await axApi<{ repeat: boolean; result: string; why: string }>("/counts/" + id + "/scan", send("POST", { label })); setFlash({ ok: r.result === "found" && !r.repeat, text: label.toUpperCase() + (r.repeat ? ": already scanned" : r.result === "found" ? ": found" : ": unexpected (" + r.why + ")") }); v.reload(); }
    catch (e: any) { setFlash({ ok: false, text: e.message }); }
    ref.current?.focus();
  };
  const approve = async () => {
    if (!d || !(await sure({ title: "Approve this count?", body: d.missing.length + " missing item" + (d.missing.length === 1 ? "" : "s") + " will be voided (taken off stock) and items found in the wrong place will be moved here. This cannot be undone.", confirm: "Approve count", cancel: "Not yet", danger: true }))) return;
    setBusy(true); setErr("");
    try { await axApi("/counts/" + id + "/approve", send("POST", { voidIds: "all" })); v.reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const cancel = async () => { if (!(await sure({ title: "Cancel this count?", body: "Nothing in stock changes.", confirm: "Cancel count", cancel: "Keep counting" }))) return; try { await axApi("/counts/" + id + "/cancel", send("POST", {})); onClose(); } catch (e: any) { setErr(e.message); } };
  return (
    <div>
      {dialog}
      <Notice>{err || v.err}</Notice>
      <div className="mb-2 flex items-center justify-between"><b>Count #{id}{d ? " for " + (d.session.location || "all finished stock") : ""}</b><Btn kind="plain" onClick={onClose}>Back to counts</Btn></div>
      {d ? (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4"><Stat label="Should be there" value={d.expectedCount} /><Stat label="Found" value={d.foundCount} tone="good" /><Stat label="Missing" value={d.missing.length} tone={d.missing.length ? "bad" : "good"} /><Stat label="Unexpected" value={d.unexpected.length} tone={d.unexpected.length ? "warn" : "good"} /></div>
          {open ? <div className="mb-3"><label htmlFor="cnt-scan" className="mb-1 block text-xs font-medium text-gray-500">Scan or type a label (boxes count with the pieces inside)</label>
            <div className="flex gap-2"><input id="cnt-scan" ref={ref} autoFocus className={inputCls + " h-12 max-w-sm text-lg"} placeholder="AX-000123" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void doScan(); }} /><Btn onClick={() => void doScan()}>Add</Btn></div>
            {flash ? <p role="status" className={"mt-1 text-sm font-medium " + (flash.ok ? "text-green-800" : "text-amber-800")}>{flash.text}</p> : null}</div> : <p className="mb-3 text-sm">This count is {d.session.status}{d.session.result ? ": " + d.session.result.found + " found, " + d.session.result.voided + " voided, " + d.session.result.moved + " moved." : "."}</p>}
          <h3 className="mt-2 text-sm font-semibold">Missing (not scanned)</h3>
          <Table head={["Label", "Product", "Customer", "Order", "Metres", "Location"]} empty="Nothing is missing.">{d.missing.map((m) => <tr key={m.id} className="border-t border-gray-100"><td className="p-2 font-mono">{m.label}{m.kind === "box" ? " (box)" : ""}</td><td className="p-2">{m.productCode}</td><td className="p-2">{m.customer}</td><td className="p-2">{m.orderNo}</td><td className="p-2">{fmtM(m.metres)}</td><td className="p-2">{m.location}</td></tr>)}</Table>
          <h3 className="mt-3 text-sm font-semibold">Unexpected (scanned but not on the list)</h3>
          <Table head={["Label", "Why", "Product", "Metres"]} empty="Nothing unexpected.">{d.unexpected.map((u) => <tr key={u.label} className="border-t border-gray-100"><td className="p-2 font-mono">{u.label}</td><td className="p-2">{u.why}</td><td className="p-2">{u.productCode || ""}</td><td className="p-2">{u.metres === null ? "" : fmtM(u.metres)}</td></tr>)}</Table>
          {open ? <div className="mt-3 flex flex-wrap gap-2"><Btn disabled={busy} onClick={approve}>Approve the adjustment</Btn><Btn kind="plain" onClick={cancel}>Cancel the count</Btn><span className="self-center text-xs text-gray-500">Approving needs the administrator permission.</span></div> : null}
        </>
      ) : <p className="text-sm text-gray-500">Loading...</p>}
    </div>
  );
}
