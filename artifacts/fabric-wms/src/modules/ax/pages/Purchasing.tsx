import { antexLogoSvg } from "../brand/logo";
import { useState } from "react";
import { useConfirm } from "@/components/confirm";
import { Link } from "wouter";
import { Btn, Field, Notice, PageHead, Table, inputCls, useLoad } from "@/components/erp";
import { openAndPrint } from "@/lib/orderForms";
import { PAGE_CSS } from "@/lib/printKit";
import { Stat, axApi, dueDay, fmtDateTime, fmtKg, fmtNum, fmtRand, saDayOf, send, useLookups } from "../shared";
import { Modal, TabBar, useDebounced } from "../reports/kit";
import { Advanced, useMode } from "../mode";

// Purchasing: purchase orders and goods received, suppliers, the supplier scorecard and price history (advanced), raw material stock take with approval, and quarantine.
const td = "p-2"; const tdn = "whitespace-nowrap p-2 text-right tabular-nums";
const money = (n: number | null | undefined) => (n === null || n === undefined ? "" : "R " + n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const kgNum = (s: string) => { const n = Number(String(s).replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };
const STATUS: Record<string, string> = { draft: "Draft", sent: "Sent", part: "Part received", received: "Received", cancelled: "Cancelled" };
const COLOUR: Record<string, string> = { draft: "#6b7280", sent: "#2563eb", part: "#d97706", received: "#15803d", cancelled: "#9ca3af" };
const Tag = ({ s }: { s: string }) => <span className="whitespace-nowrap text-xs font-medium" style={{ color: COLOUR[s] || "#374151" }}>{STATUS[s] || s}</span>;

/** Runs a write; a 409 that carries a question is put to the person, and the request is sent again with confirm when they agree. Render `dialog` in the page. */
function useAsk() {
  const { ask: sure, dialog } = useConfirm();
  const ask = async <T = any>(path: string, body: any, method = "POST"): Promise<T> => {
    try { return await axApi<T>(path, send(method as "POST", body)); } catch (e: any) {
      if (e?.body?.needsConfirm) { if (await sure({ title: "Continue?", body: e.message, confirm: "Go ahead", cancel: "Stop" })) return await axApi<T>(path, send(method as "POST", { ...body, confirm: true })); throw new Error("Not done."); }
      throw e;
    }
  };
  return { ask, dialog };
}

// ---------------------------------------------------------------- purchase orders
type PoRow = { id: number; no: string; supplier: string; status: string; expected: string | null; createdAt: string; lines: number; orderedKg: number; receivedKg: number; value: number; unpriced: number };
type PoLine = { id: number; code: string; name: string; kg: number; price: number | null; receivedKg: number };
type PoDetail = PoRow & { notes: string; sentAt: string | null; lineList: PoLine[]; receipts: { id: number; lineId: number; kg: number; receivedAt: string; by: string; label: string; lot: string; dyeLot: string; lotInsp: string }[]; supplierInfo: { contact: string; phone: string; terms: string; leadDays: number } | null };

function printPo(p: PoDetail) {
  const e = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const rows = p.lineList.map((l) => "<tr><td>" + e(l.code) + "</td><td>" + e(l.name) + "</td><td style='text-align:right'>" + fmtNum(l.kg, 1) + "</td><td style='text-align:right'>" + (l.price === null ? "" : money(l.price)) + "</td><td style='text-align:right'>" + (l.price === null ? "" : money(l.kg * l.price)) + "</td></tr>").join("");
  const body = antexLogoSvg("10mm") + "<h1>Purchase order " + e(p.no) + "</h1><p><strong>To:</strong> " + e(p.supplier) + (p.supplierInfo ? " | " + e(p.supplierInfo.contact) + " " + e(p.supplierInfo.phone) + " | Terms: " + e(p.supplierInfo.terms) : "") + "<br><strong>Date:</strong> " + saDayOf(p.sentAt || p.createdAt) + (p.expected ? " | <strong>Delivery wanted by:</strong> " + dueDay(p.expected) : "") + "</p>"
    + "<table><thead><tr><th>Code</th><th>Material</th><th>Kg</th><th>Price per kg</th><th>Amount</th></tr></thead><tbody>" + rows + "</tbody></table><p style='text-align:right'><strong>Total " + money(p.value) + "</strong> (excluding VAT)" + (p.unpriced ? "<br>" + p.unpriced + " line(s) have no price yet." : "") + "</p>" + (p.notes ? "<p>" + e(p.notes) + "</p>" : "") + "<p style='margin-top:20mm'>Authorised by ____________________</p>";
  if (!openAndPrint("Purchase order " + p.no, PAGE_CSS.a4 + "body{font:12px Arial,sans-serif}h1{font-size:18px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left}", body)) alert("The print window was blocked. Allow pop-ups for this site and try again.");
}

function PoForm({ onClose, onDone, suppliers }: { onClose: () => void; onDone: (id: number) => void; suppliers: string[] }) {
  const [supplier, setSupplier] = useState(""); const [notes, setNotes] = useState(""); const [rows, setRows] = useState<{ code: string; name: string; kg: string; price: string }[]>([]);
  const [q, setQ] = useState(""); const dq = useDebounced(q); const found = useLoad<{ rows: { code: string; name: string; supplier: string }[] }>(() => dq.trim().length >= 2 ? axApi("/materials?show=all&limit=8&q=" + encodeURIComponent(dq.trim())) : Promise.resolve({ rows: [] }), [dq]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const save = async () => {
    setErr(""); if (!supplier.trim()) return setErr("Write the supplier."); if (!rows.length) return setErr("Add at least one material.");
    const lines = rows.map((r) => ({ code: r.code, kg: kgNum(r.kg), price: r.price.trim() ? kgNum(r.price) : null })); if (lines.some((l) => l.kg === null)) return setErr("Every line needs kg above zero."); if (rows.some((r, i) => r.price.trim() && lines[i].price === null)) return setErr("A price must be a number, or leave it empty.");
    setBusy(true); try { const r = await axApi<any>("/purchasing/pos", send("POST", { supplier: supplier.trim(), notes, lines })); onDone(r.id); } catch (x: any) { setErr(x.message); } setBusy(false);
  };
  return (
    <Modal title="New purchase order" onClose={onClose} wide>
      <Notice>{err}</Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Supplier"><input className={inputCls} list="po-suppliers" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>
        <Field label="Note (optional)"><input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <datalist id="po-suppliers">{suppliers.map((s) => <option key={s} value={s} />)}</datalist>
      <div className="mt-3"><Table head={["Material", "Kg", "Price per kg (optional)", ""]} empty="No lines yet. Search for a material below.">
        {rows.map((r, i) => <tr key={r.code} className="border-t border-gray-100"><td className={td}>{r.name}<div className="text-xs text-gray-500">{r.code}</div></td>
          <td className={td}><input aria-label={"Kg of " + r.code} className={inputCls + " !w-24"} inputMode="decimal" value={r.kg} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, kg: e.target.value } : x)))} /></td>
          <td className={td}><input aria-label={"Price per kg of " + r.code} className={inputCls + " !w-28"} inputMode="decimal" value={r.price} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} /></td>
          <td className={td}><Btn kind="plain" type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Btn></td></tr>)}
      </Table></div>
      <div className="mt-2 max-w-md"><label className="block text-xs font-medium text-gray-500">Add a material<input className={inputCls + " mt-0.5"} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" placeholder="Two letters of the code or name" /></label>
        {(found.data?.rows || []).length > 0 && <ul className="mt-1 max-h-40 overflow-auto rounded-xl border border-gray-200 bg-white shadow-sm">{found.data!.rows.filter((m) => !rows.some((r) => r.code === m.code)).map((m) => <li key={m.code}><button type="button" className="block w-full px-2 py-1.5 text-left text-sm hover:bg-gray-50" onClick={() => { setRows([...rows, { code: m.code, name: m.name, kg: "", price: "" }]); if (!supplier && m.supplier) setSupplier(m.supplier); setQ(""); }}>{m.name}</button></li>)}</ul>}</div>
      <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save as draft"}</Btn></div>
    </Modal>
  );
}

function ReceiveForm({ po, line, onClose, onDone }: { po: PoDetail; line: PoLine; onClose: () => void; onDone: () => void }) {
  const { ask, dialog } = useAsk();
  const { mode } = useMode(); const { lookups } = useLookups(); const locs: string[] = lookups?.settings.locations || ["Raw store"];
  const left = Math.max(0, line.kg - line.receivedKg);
  const [kg, setKg] = useState(String(left)); const [lot, setLot] = useState(""); const [dye, setDye] = useState(""); const [dn, setDn] = useState(""); const [loc, setLoc] = useState(locs[0]);
  const [insp, setInsp] = useState(false); const [visual, setVisual] = useState("pass"); const [count, setCount] = useState("pass"); const [dnKg, setDnKg] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [res, setRes] = useState<any>(null);
  const go = async () => {
    setErr(""); const q = kgNum(kg); if (q === null) return setErr("Enter the kg received."); const dk = dnKg.trim() ? kgNum(dnKg) : null; if (insp && dnKg.trim() && dk === null) return setErr("The delivery note kg must be a number.");
    setBusy(true);
    try { setRes(await ask("/purchasing/pos/" + po.id + "/receive", { lineId: line.id, qty: q, lot: lot.trim(), location: loc, ...(mode === "advanced" ? { dyeLot: dye.trim(), deliveryNote: dn.trim(), inspection: insp ? { visual, count, deliveryKg: dk ?? undefined } : undefined } : {}) })); onDone(); } catch (x: any) { if (x.message !== "Not done.") setErr(x.message); }
    setBusy(false);
  };
  if (res) return <Modal title="Received" onClose={onClose}><p className="text-sm">{fmtKg(Number(kg.replace(",", ".")), 1)} of {line.name} is {res.quarantine ? "in quarantine" : "in stock"} as lot {res.label}. The order is now <strong>{(STATUS[res.poStatus] || res.poStatus).toLowerCase()}</strong>.</p>
    {res.quarantine && <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900"><strong>Incoming inspection failed.</strong> A supervisor decides under Quarantine.{(res.problems || []).map((x: string) => <div key={x}>{x}</div>)}</div>}
    <div className="mt-4 flex justify-end"><Btn kind="plain" type="button" onClick={onClose}>Done</Btn></div></Modal>;
  return (
    <Modal title={"Receive " + line.name} onClose={onClose}>
      {dialog}
      <Notice>{err}</Notice>
      <p className="mb-2 text-sm text-gray-600">{po.no}: {fmtKg(line.kg, 1)} ordered, {fmtKg(line.receivedKg, 1)} received, {fmtKg(left, 1)} to come.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kg received now"><input className={inputCls} inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} /></Field>
        <Field label="Supplier lot (blank uses the label number)"><input className={inputCls} value={lot} onChange={(e) => setLot(e.target.value)} /></Field>
        <Field label="Location"><select className={inputCls} value={loc} onChange={(e) => setLoc(e.target.value)}>{locs.map((l) => <option key={l}>{l}</option>)}</select></Field>
        <Advanced><Field label="Dye lot (optional)"><input className={inputCls} value={dye} onChange={(e) => setDye(e.target.value)} /></Field><Field label="Delivery note number"><input className={inputCls} value={dn} onChange={(e) => setDn(e.target.value)} /></Field></Advanced>
      </div>
      <Advanced>
        <div className="mt-3 rounded border border-gray-200 p-2"><label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={insp} onChange={(e) => setInsp(e.target.checked)} /> Check this delivery now (incoming inspection)</label>
          {insp && <div className="mt-2 grid gap-3 sm:grid-cols-3"><Field label="Looks right"><select className={inputCls} value={visual} onChange={(e) => setVisual(e.target.value)}><option value="pass">Pass</option><option value="fail">Fail</option></select></Field><Field label="Cartons counted"><select className={inputCls} value={count} onChange={(e) => setCount(e.target.value)}><option value="pass">Matches</option><option value="fail">Does not match</option></select></Field><Field label="Kg on the delivery note"><input className={inputCls} inputMode="decimal" value={dnKg} onChange={(e) => setDnKg(e.target.value)} /></Field></div>}</div>
      </Advanced>
      <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={busy} onClick={go}>{busy ? "Saving..." : "Receive"}</Btn></div>
    </Modal>
  );
}

function PoPage({ id, onBack }: { id: number; onBack: () => void }) {
  const { ask, dialog } = useAsk();
  const { data, err, reload } = useLoad<PoDetail>(() => axApi("/purchasing/pos/" + id), [id]); const [rec, setRec] = useState<PoLine | null>(null); const [e2, setE2] = useState(""); const [busy, setBusy] = useState(false);
  const act = async (path: string, body: any = {}) => { setE2(""); setBusy(true); try { await ask("/purchasing/pos/" + id + "/" + path, body); reload(); } catch (x: any) { if (x.message !== "Not done.") setE2(x.message); } setBusy(false); };
  if (err) return <div><button className="mb-2 text-sm text-primary underline" onClick={onBack}>All purchase orders</button><Notice>{err}</Notice></div>;
  if (!data) return <p className="text-sm text-gray-500" role="status">Loading...</p>;
  const open = data.status === "sent" || data.status === "part";
  return (
    <div>
      {dialog}
      <button className="mb-2 text-sm text-primary underline" onClick={onBack}>All purchase orders</button>
      <PageHead title={data.no} sub={data.supplier + " | " + STATUS[data.status] + (data.expected ? " | expected " + dueDay(data.expected) : "")}>
        <Btn kind="plain" type="button" onClick={() => printPo(data)}>Print</Btn>
        {data.status === "draft" && <Btn type="button" disabled={busy} onClick={() => act("send")}>Mark as sent</Btn>}
        {open && <Btn kind="plain" type="button" disabled={busy} onClick={() => act("close")}>Close short</Btn>}
        {(data.status === "draft" || open) && <Btn kind="danger" type="button" disabled={busy} onClick={() => act("cancel")}>Cancel order</Btn>}
      </PageHead>
      <Notice>{e2}</Notice>
      {data.status === "draft" && <p className="mb-3 text-sm text-gray-600">This is a draft. Print it for the supplier, then mark it as sent so the kg show as on order and receiving opens.</p>}
      <Table head={["Material", "Ordered", "Received", "Price per kg", "Amount", ""]} empty="No lines.">
        {data.lineList.map((l) => <tr key={l.id} className="border-t border-gray-100"><td className={td}><Link href={"/materials/" + encodeURIComponent(l.code)} className="text-primary underline">{l.name}</Link><div className="text-xs text-gray-500">{l.code}</div></td><td className={tdn}>{fmtNum(l.kg, 1)} kg</td><td className={tdn}>{fmtNum(l.receivedKg, 1)} kg</td><td className={tdn}>{l.price === null ? "Not set" : money(l.price)}</td><td className={tdn}>{l.price === null ? "" : money(l.kg * l.price)}</td><td className={td}>{open && l.receivedKg < l.kg ? <Btn type="button" onClick={() => setRec(l)}>Receive</Btn> : null}</td></tr>)}
      </Table>
      <p className="mt-2 text-right text-sm"><strong>Total {money(data.value)}</strong>{data.unpriced ? <span className="text-gray-500"> ({data.unpriced} line{data.unpriced === 1 ? "" : "s"} without a price)</span> : null}</p>
      {data.receipts.length > 0 && <><h2 className="mb-2 mt-5 text-xs font-semibold text-muted-foreground">Goods received</h2>
        <Table head={["When", "Kg", "Lot", "Dye lot", "By", "Inspection"]} empty="">{data.receipts.map((r) => <tr key={r.id} className="border-t border-gray-100"><td className={td}>{fmtDateTime(r.receivedAt)}</td><td className={tdn}>{fmtNum(r.kg, 1)}</td><td className={td}>{r.label}</td><td className={td}>{r.dyeLot}</td><td className={td}>{r.by}</td><td className={td}>{r.lotInsp === "fail" ? <span className="font-medium text-red-700">Failed</span> : r.lotInsp === "pass" ? "Passed" : "Not checked"}</td></tr>)}</Table></>}
      {rec && <ReceiveForm po={data} line={rec} onClose={() => setRec(null)} onDone={reload} />}
    </div>
  );
}

function Orders({ suppliers }: { suppliers: string[] }) {
  const [status, setStatus] = useState("open"); const [open, setOpen] = useState<number | null>(null); const [form, setForm] = useState(false);
  const { data, err, reload } = useLoad<PoRow[]>(() => axApi("/purchasing/pos?status=" + status), [status]);
  if (open !== null) return <PoPage id={open} onBack={() => { setOpen(null); reload(); }} />;
  const openKg = (data || []).filter((p) => p.status === "sent" || p.status === "part").reduce((s, p) => s + p.orderedKg - p.receivedKg, 0);
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3"><Stat label="Orders shown" value={data ? data.length : "..."} /><Stat label="Still to arrive" value={data ? fmtKg(openKg, 0) : "..."} sub="On sent orders" /><Stat label="Value shown" value={data ? fmtRand(data.reduce((s, p) => s + p.value, 0)) : "..."} sub="Excluding VAT" /></div>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <label className="block text-xs font-medium text-gray-500">Show<select className={inputCls + " mt-0.5 !w-48"} value={status} onChange={(e) => setStatus(e.target.value)}><option value="open">Open (draft, sent, part)</option><option value="all">All</option><option value="received">Received</option><option value="cancelled">Cancelled</option></select></label>
        <div className="ml-auto"><Btn type="button" onClick={() => setForm(true)}>New purchase order</Btn></div>
      </div>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Order", "Supplier", "Status", "Expected", "Ordered", "Received", "Value"]} empty="No purchase orders. Make one from Raw materials, Cover and reorder, or use New purchase order.">
          {(data || []).map((p) => <tr key={p.id} className="border-t border-gray-100"><td className={td}><button className="font-medium text-primary underline" onClick={() => setOpen(p.id)}>{p.no}</button><div className="text-xs text-gray-500">{saDayOf(p.createdAt)}</div></td><td className={td}>{p.supplier}</td><td className={td}><Tag s={p.status} /></td><td className={td}>{p.expected ? dueDay(p.expected) : ""}</td><td className={tdn}>{fmtNum(p.orderedKg, 0)} kg</td><td className={tdn}>{fmtNum(p.receivedKg, 0)} kg</td><td className={tdn}>{money(p.value)}</td></tr>)}
        </Table>
      )}
      {form && <PoForm suppliers={suppliers} onClose={() => setForm(false)} onDone={(id) => { setForm(false); setOpen(id); }} />}
    </div>
  );
}

// ---------------------------------------------------------------- suppliers
type Sup = { id: number; name: string; contact: string; phone: string; terms: string; leadDays: number | null; rating: number | null; notes: string; active: boolean; materials: number; openPos: number };
function SupplierForm({ s, onClose, onDone }: { s: Sup | null; onClose: () => void; onDone: () => void }) {
  const { mode } = useMode(); const [f, setF] = useState({ name: s?.name || "", contact: s?.contact || "", phone: s?.phone || "", terms: s?.terms || "", leadDays: s?.leadDays === null || s?.leadDays === undefined ? "" : String(s.leadDays), rating: s?.rating ? String(s.rating) : "" });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const set = (k: string, v: string) => setF({ ...f, [k]: v });
  const save = async () => {
    setErr(""); if (!f.name.trim()) return setErr("Write the supplier's name.");
    setBusy(true); try { const body = { ...f, name: f.name.trim(), leadDays: f.leadDays.trim() === "" ? null : Number(f.leadDays), rating: f.rating ? Number(f.rating) : null }; await axApi(s ? "/purchasing/suppliers/" + s.id : "/purchasing/suppliers", send(s ? "PUT" : "POST", body)); onDone(); } catch (x: any) { setErr(x.message); } setBusy(false);
  };
  return (
    <Modal title={s ? "Edit " + s.name : "New supplier"} onClose={onClose}>
      <Notice>{err}</Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><input className={inputCls} value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Contact name (optional)"><input className={inputCls} value={f.contact} onChange={(e) => set("contact", e.target.value)} /></Field>
        <Field label="Phone (optional)"><input className={inputCls} value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
        <Field label="Payment terms"><input className={inputCls} value={f.terms} onChange={(e) => set("terms", e.target.value)} placeholder="30 days" /></Field>
        <Field label="Lead time (days)"><input className={inputCls} inputMode="numeric" value={f.leadDays} onChange={(e) => set("leadDays", e.target.value)} /></Field>
        {mode === "advanced" && <Field label="Rating (1 to 5)"><select className={inputCls} value={f.rating} onChange={(e) => set("rating", e.target.value)}><option value="">Not rated</option>{[1, 2, 3, 4, 5].map((n) => <option key={n}>{n}</option>)}</select></Field>}
      </div>
      <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save"}</Btn></div>
    </Modal>
  );
}
function Suppliers({ onChanged }: { onChanged: () => void }) {
  const { data, err, reload } = useLoad<Sup[]>(() => axApi("/purchasing/suppliers"), []); const [edit, setEdit] = useState<Sup | null | "new">(null); const { mode } = useMode();
  return (
    <div>
      <div className="mb-3 flex justify-end"><Btn type="button" onClick={() => setEdit("new")}>New supplier</Btn></div>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Supplier", "Contact", "Terms", "Lead time", ...(mode === "advanced" ? ["Rating"] : []), "Materials", "Open orders", ""]} empty="No suppliers yet. A supplier is made when you write one on a purchase order.">
          {(data || []).map((s) => <tr key={s.id} className="border-t border-gray-100"><td className={td + " font-medium"}>{s.name}</td><td className={td}>{s.contact}{s.phone ? <div className="text-xs text-gray-500">{s.phone}</div> : null}</td><td className={td}>{s.terms}</td><td className={tdn}>{s.leadDays === null ? "" : s.leadDays + " days"}</td>{mode === "advanced" && <td className={td}>{s.rating ? s.rating + " of 5" : ""}</td>}<td className={tdn}>{s.materials || ""}</td><td className={tdn}>{s.openPos || ""}</td><td className={td}><Btn kind="plain" type="button" onClick={() => setEdit(s)}>Edit</Btn></td></tr>)}
        </Table>
      )}
      {edit && <SupplierForm s={edit === "new" ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); onChanged(); }} />}
    </div>
  );
}

// ---------------------------------------------------------------- scorecard and price history (advanced)
function Scorecard() {
  const { data, err } = useLoad<{ from: string; to: string; rows: any[]; note: string }>(() => axApi("/purchasing/scorecard"), []);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">{data ? data.note : "Loading..."} Orders from the last six months.</p>
      <Notice>{err}</Notice>
      {data && <Table head={["Supplier", "Orders", "Delivered", "On time", "Right quantity", "Days late (avg)", "Failed inspections", "Lead time set / measured"]} empty="No delivered orders in the period yet.">
        {data.rows.map((r) => <tr key={r.supplier} className="border-t border-gray-100"><td className={td + " font-medium"}>{r.supplier}</td><td className={tdn}>{r.pos}</td><td className={tdn}>{r.delivered}</td><td className={tdn}>{r.onTimePct === null ? "" : r.onTimePct + "%"}</td><td className={tdn}>{r.quantityAccuracyPct === null ? "" : r.quantityAccuracyPct + "%"}</td><td className={tdn}>{r.avgDaysLate ?? ""}</td><td className={tdn + (r.inspectionFails ? " font-semibold text-red-700" : "")}>{r.inspectionFails} of {r.receipts}</td><td className={tdn}>{r.leadDaysSet ?? "-"} / {r.leadDaysMeasured ?? "-"} days</td></tr>)}
      </Table>}
    </div>
  );
}
function PriceHistory() {
  const [q, setQ] = useState(""); const dq = useDebounced(q); const [code, setCode] = useState("");
  const found = useLoad<{ rows: { code: string; name: string }[] }>(() => dq.trim().length >= 2 ? axApi("/materials?show=all&limit=8&q=" + encodeURIComponent(dq.trim())) : Promise.resolve({ rows: [] }), [dq]);
  const h = useLoad<{ code: string; prices: any[] } | null>(() => code ? axApi("/purchasing/price-history?code=" + encodeURIComponent(code)) : Promise.resolve(null), [code]);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">Every price recorded for a yarn: set by an administrator, on a purchase order, or on a delivery.</p>
      <div className="mb-3 max-w-md"><label className="block text-xs font-medium text-gray-500">Material<input className={inputCls + " mt-0.5"} value={q} onChange={(e) => { setQ(e.target.value); setCode(""); }} placeholder="Two letters of the code or name" /></label>
        {!code && (found.data?.rows || []).length > 0 && <ul className="mt-1 rounded-xl border border-gray-200 bg-white shadow-sm">{found.data!.rows.map((m) => <li key={m.code}><button type="button" className="block w-full px-2 py-1.5 text-left text-sm hover:bg-gray-50" onClick={() => { setCode(m.code); setQ(m.name); }}>{m.name}</button></li>)}</ul>}</div>
      <Notice>{h.err}</Notice>
      {h.data && <Table head={["Effective", "Price per kg", "Source", "By", "Note"]} empty="No price recorded yet.">{h.data.prices.map((p, i) => <tr key={i} className="border-t border-gray-100"><td className={td}>{p.effectiveFrom}</td><td className={tdn}>{money(p.price)}</td><td className={td}>{p.source === "po" ? "Purchase order" : p.source === "receipt" ? "Delivery" : "Set by administrator"}</td><td className={td}>{p.by}</td><td className={td + " text-xs"}>{p.note}</td></tr>)}</Table>}
    </div>
  );
}

// ---------------------------------------------------------------- stock take with approval
type Take = { id: number; no: string; status: string; scope: string; note: string; createdBy: string; createdAt: string; submittedBy: string | null; decidedBy: string | null; decisionNote: string; lines: number; counted: number; differences: number };
type TLine = { id: number; lotId: number; code: string; name: string; label: string; lot: string; dyeLot: string; location: string; expected: number; counted: number | null; nowKg: number; variance: number | null; price: number | null };
const TSTAT: Record<string, string> = { open: "Counting", submitted: "Waiting for approval", approved: "Approved and posted", cancelled: "Cancelled" };

function TakePage({ id, onBack }: { id: number; onBack: () => void }) {
  const { ask, dialog } = useAsk();
  const { data, err, reload } = useLoad<Take & { lineList: TLine[] }>(() => axApi("/purchasing/stocktakes/" + id), [id]); const [vals, setVals] = useState<Record<number, string>>({}); const [e2, setE2] = useState(""); const [busy, setBusy] = useState(false); const [note, setNote] = useState(""); const { mode } = useMode();
  if (err) return <div><button className="mb-2 text-sm text-primary underline" onClick={onBack}>All stock takes</button><Notice>{err}</Notice></div>;
  if (!data) return <p className="text-sm text-gray-500" role="status">Loading...</p>;
  const editable = data.status === "open";
  const run = async (path: string, body: any = {}, method = "POST") => { setE2(""); setBusy(true); try { await ask("/purchasing/stocktakes/" + id + "/" + path, body, method); setVals({}); reload(); } catch (x: any) { if (x.message !== "Not done.") setE2(x.message); } setBusy(false); };
  const save = () => { const counts = Object.entries(vals).filter(([, v]) => v.trim() !== "").map(([lineId, v]) => ({ lineId: Number(lineId), countedKg: Number(v.replace(",", ".")) })); if (counts.some((c) => !Number.isFinite(c.countedKg) || c.countedKg < 0)) return setE2("A count must be a number, zero or more."); return run("counts", { counts }, "PUT"); };
  const shown = (l: TLine) => vals[l.id] ?? (l.counted === null ? "" : String(l.counted));
  const net = data.lineList.reduce((s, l) => s + (l.variance || 0) * (l.price || 0), 0);
  const adv = mode === "advanced";
  return (
    <div>
      {dialog}
      <button className="mb-2 text-sm text-primary underline" onClick={onBack}>All stock takes</button>
      <PageHead title={data.no} sub={data.scope + " | " + TSTAT[data.status]}>
        {editable && <><Btn kind="plain" type="button" disabled={busy || !Object.keys(vals).length} onClick={save}>Save counts</Btn><Btn type="button" disabled={busy || !!Object.keys(vals).length} onClick={() => run("submit")}>Send for approval</Btn></>}
        {data.status === "submitted" && <Btn type="button" disabled={busy} onClick={() => run("approve")}>Approve and post</Btn>}
        {(editable || data.status === "submitted") && <Btn kind="danger" type="button" disabled={busy} onClick={() => run("cancel")}>Cancel</Btn>}
      </PageHead>
      <Notice>{e2}</Notice>
      <p className="mb-3 text-sm text-gray-600">{editable ? "Count each lot and type the kg. Save the counts, then send the sheet for approval. Nothing changes in stock until a supervisor approves." : data.status === "submitted" ? "Counted by " + data.submittedBy + ". A supervisor checks the differences and approves, or sends it back." : data.status === "approved" ? "Approved by " + data.decidedBy + ". The differences were posted to stock." : ""}</p>
      <Table head={["Lot", "Material", "Location", "System kg", "Counted kg", "Difference", ...(adv ? ["Value of difference"] : [])]} empty="No lots on this sheet.">
        {data.lineList.map((l) => <tr key={l.id} className="border-t border-gray-100"><td className={td}>{l.label}<div className="text-xs text-gray-500">{l.lot}{l.dyeLot ? " | dye lot " + l.dyeLot : ""}</div></td><td className={td}>{l.name}</td><td className={td}>{l.location}</td><td className={tdn}>{fmtNum(l.expected, 1)}</td>
          <td className={td}>{editable ? <input aria-label={"Counted kg for " + l.label} className={inputCls + " !w-28"} inputMode="decimal" value={shown(l)} onChange={(e) => setVals({ ...vals, [l.id]: e.target.value })} /> : l.counted === null ? "Not counted" : fmtNum(l.counted, 1)}</td>
          <td className={tdn + (l.variance ? " font-semibold " + (l.variance < 0 ? "text-red-700" : "text-amber-700") : "")}>{l.variance === null ? "" : (l.variance > 0 ? "+" : "") + fmtNum(l.variance, 1)}</td>{adv && <td className={tdn}>{l.variance && l.price ? money(l.variance * l.price) : ""}</td>}</tr>)}
      </Table>
      {adv && net !== 0 && <p className="mt-2 text-right text-sm">Net value of differences: <strong>{money(net)}</strong> (at the lot price)</p>}
      {data.status === "submitted" && <div className="mt-4 flex flex-wrap items-end gap-2"><Field label="Reason for sending it back" className="w-72"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field><Btn kind="plain" type="button" disabled={busy || !note.trim()} onClick={() => run("reject", { note: note.trim() })}>Send back for a recount</Btn></div>}
    </div>
  );
}
function StockTake() {
  const { data, err, reload } = useLoad<Take[]>(() => axApi("/purchasing/stocktakes"), []); const { lookups } = useLookups(); const locs: string[] = lookups?.settings.locations || ["Raw store"];
  const [open, setOpen] = useState<number | null>(null); const [loc, setLoc] = useState(""); const [code, setCode] = useState(""); const [e2, setE2] = useState(""); const [busy, setBusy] = useState(false);
  if (open !== null) return <TakePage id={open} onBack={() => { setOpen(null); reload(); }} />;
  const start = async () => { setE2(""); setBusy(true); try { const r = await axApi<any>("/purchasing/stocktakes", send("POST", { location: loc || locs[0], code: code.trim() || undefined })); setOpen(r.id); } catch (x: any) { setE2(x.message); } setBusy(false); };
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <label className="block text-xs font-medium text-gray-500">Location<select className={inputCls + " mt-0.5 !w-48"} value={loc || locs[0]} onChange={(e) => setLoc(e.target.value)}>{locs.map((l) => <option key={l}>{l}</option>)}</select></label>
        <label className="block text-xs font-medium text-gray-500">Only one material (code, optional)<input className={inputCls + " mt-0.5 !w-56"} value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <div className="ml-auto"><Btn type="button" disabled={busy} onClick={start}>Start a count sheet</Btn></div>
      </div>
      <Notice>{err}</Notice><Notice>{e2}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Sheet", "Scope", "Status", "Lots", "Counted", "Differences", "Started"]} empty="No stock takes yet.">
          {(data || []).map((t) => <tr key={t.id} className="border-t border-gray-100"><td className={td}><button className="font-medium text-primary underline" onClick={() => setOpen(t.id)}>{t.no}</button></td><td className={td}>{t.scope}</td><td className={td}>{TSTAT[t.status] || t.status}</td><td className={tdn}>{t.lines}</td><td className={tdn}>{t.counted}</td><td className={tdn}>{t.differences || ""}</td><td className={td}>{saDayOf(t.createdAt)} {t.createdBy}</td></tr>)}
        </Table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- quarantine
function Quarantine() {
  const { ask, dialog } = useAsk();
  const { data, err, reload } = useLoad<any[]>(() => axApi("/purchasing/quarantine"), []); const [note, setNote] = useState<Record<number, string>>({}); const [e2, setE2] = useState(""); const [busy, setBusy] = useState(false);
  const decide = async (id: number, decision: string) => { setE2(""); const n = (note[id] || "").trim(); if (!n) return setE2("Write a short note first: why it is released or sent back."); setBusy(true); try { await ask("/purchasing/quarantine/" + id, { decision, note: n }); reload(); } catch (x: any) { if (x.message !== "Not done.") setE2(x.message); } setBusy(false); };
  return (
    <div>
      {dialog}
      <p className="mb-3 text-sm text-gray-600">Lots that failed the incoming inspection. They cannot be issued. A supervisor releases a lot into stock or sends it back to the supplier (its kg go to zero).</p>
      <Notice>{err}</Notice><Notice>{e2}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Lot", "Material", "Kg", "Supplier", "Why", "Decision"]} empty="Nothing is in quarantine.">
          {(data || []).map((l) => <tr key={l.id} className="border-t border-gray-100 align-top"><td className={td}>{l.label}<div className="text-xs text-gray-500">{l.lot}{l.dyeLot ? " | dye lot " + l.dyeLot : ""}</div></td><td className={td}>{l.name}</td><td className={tdn}>{fmtNum(l.qty, 1)}</td><td className={td}>{l.supplier}{l.po ? <div className="text-xs text-gray-500">{l.po}</div> : null}</td><td className={td + " text-xs"}>{l.reason}</td>
            <td className={td}><input aria-label={"Note for " + l.label} className={inputCls + " mb-1"} placeholder="Note" value={note[l.id] || ""} onChange={(e) => setNote({ ...note, [l.id]: e.target.value })} /><div className="flex gap-2"><Btn type="button" disabled={busy} onClick={() => decide(l.id, "release")}>Release to stock</Btn><Btn kind="danger" type="button" disabled={busy} onClick={() => decide(l.id, "return")}>Send back</Btn></div></td></tr>)}
        </Table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the page
export default function Purchasing({ tab }: { tab?: string }) {
  const { mode } = useMode(); const [stamp, setStamp] = useState(0);
  const sup = useLoad<Sup[]>(() => axApi("/purchasing/suppliers"), [stamp]); const names = (sup.data || []).map((s) => s.name);
  const t = tab || "orders"; const adv = mode === "advanced";
  const tabs = [{ key: "orders", label: "Orders", href: "/purchasing/orders" }, { key: "suppliers", label: "Suppliers", href: "/purchasing/suppliers" }, { key: "stocktake", label: "Stock take", href: "/purchasing/stocktake" }, { key: "quarantine", label: "Quarantine", href: "/purchasing/quarantine" }, ...(adv ? [{ key: "scorecard", label: "Scorecard", href: "/purchasing/scorecard" }, { key: "prices", label: "Price history", href: "/purchasing/prices" }] : [])];
  const active = tabs.some((x) => x.key === t) ? t : "orders";
  return (
    <div>
      <PageHead title="Purchasing" sub="Order yarn from suppliers, receive it against the order, count the raw store and deal with deliveries that failed inspection." />
      <TabBar label="Purchasing" active={active} tabs={tabs} />
      {active === "orders" ? <Orders suppliers={names} /> : active === "suppliers" ? <Suppliers onChanged={() => setStamp((s) => s + 1)} /> : active === "stocktake" ? <StockTake /> : active === "quarantine" ? <Quarantine /> : active === "scorecard" ? <Scorecard /> : <PriceHistory />}
    </div>
  );
}
