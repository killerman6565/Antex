import { useState } from "react";
import { Btn, Field, Notice, Table, useLoad, inputCls, fmtDate } from "@/components/erp";
import { axApi, send, useLookups, todaySA } from "../shared";
import { Advanced, useMode } from "../mode";
import { Dialog } from "../packing/ui";
import { NCR_STATUS, ROOT_CAUSES, limitText, type Complaint, type Ncr, type Spec } from "./api";

const sel = inputCls;
const statusCls: Record<string, string> = { open: "bg-red-100 text-red-800", action: "bg-amber-100 text-amber-900", closed: "bg-green-100 text-green-800" };

function NcrForm({ ncr, onClose, onDone }: { ncr?: Ncr; onClose: () => void; onDone: () => void }) {
  const { mode } = useMode(); const adv = mode === "advanced"; const { lookups } = useLookups();
  const [f, setF] = useState({ description: ncr?.description || "", where: ncr?.where || "", dept: ncr?.dept || "", productCode: ncr?.productCode || "", orderNo: ncr?.orderNo || "", rootCause: ncr?.rootCause || "", action: ncr?.action || "", preventive: ncr?.preventive || "", owner: ncr?.owner || "", due: ncr?.due ? ncr.due.slice(0, 10) : "", status: ncr?.status || "open", closeNote: ncr?.closeNote || "" });
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false); const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { setBusy(true); setErr(""); try { if (ncr) await axApi("/quality/ncrs/" + ncr.id, send("PUT", { ...f, due: f.due || null })); else await axApi("/quality/ncrs", send("POST", { ...f, due: f.due || undefined })); onDone(); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  const closed = ncr?.status === "closed";
  return (
    <Dialog title={ncr ? ncr.no : "Something went wrong"} onClose={onClose}>
      <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1">
        <Notice>{err}</Notice>
        <Field label={adv ? "What went wrong" : "Tell us what went wrong"}><textarea className={sel} rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={500} disabled={closed} autoFocus /></Field>
        {(adv || ncr) && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Where (machine or area)"><input className={sel} value={f.where} onChange={(e) => set("where", e.target.value)} disabled={closed} /></Field>
            <Field label="Department"><select className={sel} value={f.dept} onChange={(e) => set("dept", e.target.value)} disabled={closed}><option value="">Not sure</option>{lookups?.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></Field>
            <Field label="Product code"><input className={sel} value={f.productCode} onChange={(e) => set("productCode", e.target.value)} disabled={closed} /></Field>
            <Field label="Order number"><input className={sel} value={f.orderNo} onChange={(e) => set("orderNo", e.target.value)} disabled={closed} /></Field>
          </div>
          <Field label="Root cause"><select className={sel} value={f.rootCause} onChange={(e) => set("rootCause", e.target.value)} disabled={closed}><option value="">Not known yet</option>{ROOT_CAUSES.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
          <Field label="Corrective action (fix this one)"><input className={sel} value={f.action} onChange={(e) => set("action", e.target.value)} maxLength={500} disabled={closed} /></Field>
          <Field label="Preventive action (stop it happening again)"><input className={sel} value={f.preventive} onChange={(e) => set("preventive", e.target.value)} maxLength={500} disabled={closed} /></Field>
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Owner"><input className={sel} value={f.owner} onChange={(e) => set("owner", e.target.value)} disabled={closed} /></Field><Field label="Due date"><input type="date" className={sel} value={f.due} onChange={(e) => set("due", e.target.value)} disabled={closed} /></Field></div>
          {ncr && !closed && <><Field label="Status"><select className={sel} value={f.status} onChange={(e) => set("status", e.target.value)}>{Object.entries(NCR_STATUS).map(([v, w]) => <option key={v} value={v}>{w}</option>)}</select></Field>
            {f.status === "closed" && <Field label="Verification note (how do you know the fix worked?)"><input className={sel} value={f.closeNote} onChange={(e) => set("closeNote", e.target.value)} maxLength={300} /></Field>}</>}
          {closed && <p className="text-sm text-gray-600">Closed: {ncr?.closeNote}</p>}
        </>}
        <div className="flex justify-end gap-2"><Btn kind="plain" onClick={onClose}>{closed ? "Close" : "Cancel"}</Btn>{!closed && <Btn disabled={busy || !f.description.trim()} onClick={save}>{busy ? "Saving..." : "Save"}</Btn>}</div>
      </div>
    </Dialog>
  );
}

export function NcrTab() {
  const [show, setShow] = useState("open"), [dept, setDept] = useState(""), [only, setOnly] = useState(false), [form, setForm] = useState<Ncr | "new" | null>(null); const { lookups } = useLookups();
  const { data, err, reload } = useLoad<Ncr[]>(() => axApi("/quality/ncrs?status=" + (["all", "open", "open_only"].includes(show) ? "" : show) + (show === "all" ? "&all=1" : "")), [show]);
  const rows = (data || []).filter((n) => (!dept || n.dept === dept) && (!only || n.overdue));
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-2"><Btn onClick={() => setForm("new")}>Something went wrong</Btn>
        <select aria-label="Status" className={sel + " !w-auto"} value={show} onChange={(e) => setShow(e.target.value)}><option value="open">Not closed</option><option value="open_only">Open</option><option value="action">In progress</option><option value="closed">Closed</option><option value="all">All</option></select>
        <Advanced><select aria-label="Department" className={sel + " !w-auto"} value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All departments</option>{lookups?.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select>
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Overdue only</label></Advanced></div>
      <Notice>{err}</Notice>
      <Table head={["Number", "What", "Where", "Root cause", "Owner", "Due", "Status"]} empty={data ? "Nothing here." : "Loading..."}>
        {rows.filter((n) => show !== "open_only" || n.status === "open").map((n) => <tr key={n.id} className="cursor-pointer border-t hover:bg-gray-50" onClick={() => setForm(n)}><td className="px-3 py-1.5 font-medium">{n.no}</td><td className="max-w-md">{n.description}</td><td>{n.where || n.targetLabel}</td><td>{n.rootCause}</td><td>{n.owner}</td><td>{n.due ? fmtDate(n.due) : ""}{n.overdue && <span className="ml-1 rounded bg-red-600 px-1.5 py-0.5 text-xs font-semibold text-white">▲ Overdue</span>}</td><td><span className={"rounded-full px-2 py-0.5 text-xs font-medium " + statusCls[n.status]}>{NCR_STATUS[n.status]}</span></td></tr>)}
      </Table>
      {form && <NcrForm ncr={form === "new" ? undefined : form} onClose={() => setForm(null)} onDone={reload} />}
    </div>
  );
}

export function ComplaintsTab() {
  const { data, err, reload } = useLoad<Complaint[]>(() => axApi("/quality/complaints?all=1"), []);
  const [add, setAdd] = useState(false), [edit, setEdit] = useState<Complaint | null>(null);
  return (
    <div>
      <div className="mb-3"><Btn onClick={() => setAdd(true)}>Log a complaint</Btn></div>
      <Notice>{err}</Notice>
      <Table head={["Number", "Received", "Customer", "Order or label", "Issue", "Non-conformance", "Outcome", "Status"]} empty={data ? "No complaints logged." : "Loading..."}>
        {(data || []).map((c) => <tr key={c.id} className="cursor-pointer border-t hover:bg-gray-50" onClick={() => setEdit(c)}><td className="px-3 py-1.5 font-medium">{c.no}</td><td>{fmtDate(c.receivedAt)}</td><td>{c.customer}</td><td>{c.unitLabel || c.orderNo}</td><td className="max-w-sm">{c.description}</td><td>{c.ncrNo}</td><td>{c.outcome}</td><td>{c.status === "closed" ? "Closed" : "Open"}</td></tr>)}
      </Table>
      {add && <ComplaintForm onClose={() => setAdd(false)} onDone={reload} />}
      {edit && <ComplaintEdit c={edit} onClose={() => setEdit(null)} onDone={reload} />}
    </div>
  );
}
function ComplaintForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const adv = useMode().mode === "advanced"; const { data: customers } = useLoad<{ name: string }[]>(() => axApi("/customers"), []);
  const [f, setF] = useState({ customer: "", unitLabel: "", orderNo: "", description: "", receivedAt: todaySA(), raiseNcr: true }); const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); setErr(""); try { const r = await axApi<{ id: number; ncrId?: number }>("/quality/complaints", send("POST", { ...f })); if (f.raiseNcr && adv) await axApi("/quality/complaints/" + r.id + "/ncr", send("POST", {})); onDone(); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return (
    <Dialog title="Log a complaint" onClose={onClose}>
      <div className="space-y-3"><Notice>{err}</Notice>
        <Field label="Spool or box label (fills in the customer and order)"><input className={sel} value={f.unitLabel} onChange={(e) => setF({ ...f, unitLabel: e.target.value })} autoFocus /></Field>
        <Field label="Customer"><input className={sel} list="qc-customers" value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} /><datalist id="qc-customers">{(customers || []).slice(0, 500).map((c) => <option key={c.name} value={c.name} />)}</datalist></Field>
        <Field label="What is the complaint"><textarea className={sel} rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={500} /></Field>
        <Advanced><div className="grid gap-3 sm:grid-cols-2"><Field label="Order number"><input className={sel} value={f.orderNo} onChange={(e) => setF({ ...f, orderNo: e.target.value })} /></Field><Field label="Received"><input type="date" className={sel} value={f.receivedAt} onChange={(e) => setF({ ...f, receivedAt: e.target.value })} /></Field></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.raiseNcr} onChange={(e) => setF({ ...f, raiseNcr: e.target.checked })} /> Also open a non-conformance linked to this complaint</label></Advanced>
        <div className="flex justify-end gap-2"><Btn kind="plain" onClick={onClose}>Cancel</Btn><Btn disabled={busy || !f.description.trim() || (!f.customer.trim() && !f.unitLabel.trim())} onClick={save}>{busy ? "Saving..." : "Save"}</Btn></div></div>
    </Dialog>
  );
}
function ComplaintEdit({ c, onClose, onDone }: { c: Complaint; onClose: () => void; onDone: () => void }) {
  const [outcome, setOutcome] = useState(c.outcome), [res, setRes] = useState(c.resolution), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const save = async (close: boolean) => { setBusy(true); setErr(""); try { await axApi("/quality/complaints/" + c.id, send("PUT", { outcome, resolution: res, status: close ? "closed" : "investigating" })); onDone(); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return (
    <Dialog title={c.no + " from " + c.customer} onClose={onClose}>
      <div className="space-y-3"><Notice>{err}</Notice><p className="text-sm">{c.description}</p>
        <Field label="Outcome"><select className={sel} value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value="">Not decided</option><option value="credit">Credit</option><option value="replace">Replace</option><option value="reject claim">Reject claim</option></select></Field>
        <Field label="Note"><input className={sel} value={res} onChange={(e) => setRes(e.target.value)} maxLength={500} /></Field>
        <div className="flex justify-end gap-2"><Btn kind="plain" onClick={onClose}>Cancel</Btn>{c.status !== "closed" && <><Btn kind="plain" disabled={busy} onClick={() => save(false)}>Save</Btn><Btn disabled={busy} onClick={() => save(true)}>Close complaint</Btn></>}</div></div>
    </Dialog>
  );
}

export function PlansTab() {
  const { data, err, reload } = useLoad<Spec[]>(() => axApi("/quality/specs"), []); const { lookups } = useLookups();
  const [form, setForm] = useState<Spec | "new" | null>(null);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">Numeric checks the tablet asks for in Advanced mode. A check on a product replaces the department check with the same name. Starter limits marked est. are placeholders until Antex sets real ones.</p>
      <div className="mb-3"><Btn onClick={() => setForm("new")}>Add a check</Btn></div>
      <Notice>{err}</Notice>
      <Table head={["Department", "Product", "Check", "Aim", "Limits", "How often"]} empty={data ? "No checks on the plan." : "Loading..."}>
        {(data || []).map((s) => <tr key={s.id} className="cursor-pointer border-t hover:bg-gray-50" onClick={() => setForm(s)}><td className="px-3 py-1.5">{lookups?.departments.find((d) => d.key === s.dept)?.name || s.dept || "All"}</td><td>{s.productCode || "Whole department"}</td><td className="font-medium">{s.name}</td><td>{s.target ?? ""} {s.unit}{s.est ? " (est.)" : ""}</td><td>{limitText(s)}</td><td>{s.freqMin ? "every " + s.freqMin + " min" : "once per run"}</td></tr>)}
      </Table>
      {form && <SpecForm spec={form === "new" ? undefined : form} onClose={() => setForm(null)} onDone={reload} />}
    </div>
  );
}
function SpecForm({ spec, onClose, onDone }: { spec?: Spec; onClose: () => void; onDone: () => void }) {
  const { lookups } = useLookups(); const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));
  const [f, setF] = useState({ name: spec?.name || "", unit: spec?.unit || "", target: s(spec?.target), min: s(spec?.min), max: s(spec?.max), freqMin: s(spec?.freqMin), est: spec?.est ?? false, dept: spec?.dept || "", productCode: spec?.productCode || "" });
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const save = async (active = true) => { setBusy(true); setErr(""); try { const body = { ...f, active }; if (spec) await axApi("/quality/specs/" + spec.id, send("PUT", body)); else await axApi("/quality/specs", send("POST", body)); onDone(); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return (
    <Dialog title={spec ? "Change check" : "Add a check"} onClose={onClose}>
      <div className="max-h-[70vh] space-y-3 overflow-y-auto pr-1"><Notice>{err}</Notice>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Name (Width, Weight per metre, Stretch)"><input className={sel} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field><Field label="Unit"><input className={sel} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="mm, g/m, %" /></Field>
          <Field label="Department"><select className={sel} value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value })}><option value="">All</option>{lookups?.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></Field><Field label="Product code (blank = whole department)"><input className={sel} value={f.productCode} onChange={(e) => setF({ ...f, productCode: e.target.value })} /></Field>
          <Field label="Aim"><input className={sel} inputMode="decimal" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} /></Field><Field label="How often (minutes, blank = once per run)"><input className={sel} inputMode="numeric" value={f.freqMin} onChange={(e) => setF({ ...f, freqMin: e.target.value })} /></Field>
          <Field label="Lowest allowed"><input className={sel} inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field><Field label="Highest allowed"><input className={sel} inputMode="decimal" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></Field></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.est} onChange={(e) => setF({ ...f, est: e.target.checked })} /> These limits are an estimate (est.)</label>
        <div className="flex justify-between gap-2"><div>{spec && <Btn kind="danger" disabled={busy} onClick={() => save(false)}>Remove</Btn>}</div><div className="flex gap-2"><Btn kind="plain" onClick={onClose}>Cancel</Btn><Btn disabled={busy || !f.name.trim()} onClick={() => save()}>{busy ? "Saving..." : "Save"}</Btn></div></div></div>
    </Dialog>
  );
}
