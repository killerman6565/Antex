import { useState } from "react";
import { Link } from "wouter";
import { Btn, Card, Notice, PageHead, Table, inputCls, useLoad } from "@/components/erp";
import { usePermissions } from "@/lib/permissions";
import { RISK_COLOUR, Stat, axApi, dueDay, fmtDateTime, fmtKg, fmtNum, fmtM, saDayOf, send, useLookups, useQueryParam } from "../shared";
import { Modal, TabBar, useDebounced } from "../reports/kit";
import { CountDialog, IssueDialog, ReceiveDialog, ReturnDialog, type Lot } from "../materials/dialogs";
import { printLotLabels } from "../materials/label";
import { CoverTab, RecipesTab } from "../materials/planning";
import { Advanced, useMode } from "../mode";
import { IssuePanel } from "../materials/IssuePanel";
import { Big } from "../floor/ui";
import { PackagePlus } from "lucide-react";

// Raw materials: what is on hand against what planned jobs need, by lot, with receive, issue, return and count. Detail page at /materials/<code>.
const td = "p-2"; const tdn = "whitespace-nowrap p-2 text-right tabular-nums";
type Row = { code: string; name: string; kind: string; min: number | null; max: number | null; supplier: string; onHand: number; lots: number; needed: number; available: number; state: string; reorderKg: number; lastIssue: string | null; onOrder?: number };
const KINDS = ["yarn", "spandex", "rubber", "thread", "other"];

/** The state in words and one colour: over-allocated (short for the plan), out, low, ok, over the maximum, or no level set. */
function stateOf(r: Row): { word: string; colour: string } {
  if (r.available < 0) return { word: "Short for plan", colour: RISK_COLOUR.late };
  if (r.onHand <= 0 && (r.min || 0) > 0) return { word: "Out", colour: RISK_COLOUR.late };
  if (r.state === "below_min") return { word: "Low", colour: RISK_COLOUR.at_risk };
  if (r.state === "above_max") return { word: "Over maximum", colour: RISK_COLOUR.no_date };
  if (r.state === "ok") return { word: "OK", colour: RISK_COLOUR.on_track };
  return { word: "No level set", colour: RISK_COLOUR.no_date };
}
const StateTag = ({ r }: { r: Row }) => { const s = stateOf(r); return <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium" style={{ color: s.colour }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: s.colour }} />{s.word}</span>; };

/** Reorder level and maximum, editable by an administrator; saved when you leave the box. */
function Levels({ r, canEdit, onSaved }: { r: Row; canEdit: boolean; onSaved: () => void }) {
  const [min, setMin] = useState(r.min === null ? "" : String(r.min)); const [max, setMax] = useState(r.max === null ? "" : String(r.max)); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  if (!canEdit) return <span className="tabular-nums">{r.min === null ? "Not set" : fmtNum(r.min) + " kg"}</span>;
  const save = async () => {
    if ((r.min === null ? "" : String(r.min)) === min.trim() && (r.max === null ? "" : String(r.max)) === max.trim()) return;
    const a = min.trim() === "" ? null : Number(min.replace(",", ".")), b = max.trim() === "" ? null : Number(max.replace(",", "."));
    if ((a !== null && !(a >= 0)) || (b !== null && !(b >= 0))) { setErr("Numbers only"); return; }
    if (a !== null && b !== null && b < a) { setErr("Maximum is below the reorder level"); return; }
    setBusy(true); setErr("");
    try { await axApi("/materials/" + encodeURIComponent(r.code), send("PUT", { min: a, max: b })); onSaved(); } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  const key = (e: React.KeyboardEvent) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); };
  return (
    <div className="flex items-center gap-1">
      <input aria-label={"Reorder level in kg for " + r.code} className={inputCls + " !w-20"} inputMode="decimal" value={min} disabled={busy} onChange={(e) => setMin(e.target.value)} onBlur={save} onKeyDown={key} placeholder="Reorder at" />
      <input aria-label={"Maximum in kg for " + r.code} className={inputCls + " !w-20"} inputMode="decimal" value={max} disabled={busy} onChange={(e) => setMax(e.target.value)} onBlur={save} onKeyDown={key} placeholder="Up to" />
      {err && <span className="text-xs text-red-700" role="alert">{err}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- the list
function StockList({ canEdit, onReceive }: { canEdit: boolean; onReceive: () => void }) {
  const [q, setQ] = useState(""); const dq = useDebounced(q); const [kind, setKind] = useState(""); const [show, setShow] = useState("stocked"); const [more, setMore] = useState(100);
  const api = show === "short" ? "low" : show;
  const { data, err, reload } = useLoad<{ total: number; rows: Row[]; summary: { stocked: number; low: number; short: number; kg: number } }>(() => axApi("/materials?limit=500&show=" + api + (kind ? "&kind=" + kind : "") + (dq.trim() ? "&q=" + encodeURIComponent(dq.trim()) : "")), [api, kind, dq]);
  const rows = (data?.rows || []).filter((r) => show !== "short" || r.available < 0);
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Materials in stock" value={data ? data.summary.stocked : "..."} sub="With kilograms on hand" />
        <Stat label="Total on hand" value={data ? fmtKg(data.summary.kg, 0) : "..."} />
        <Stat label="Low" value={data ? data.summary.low : "..."} sub="Below the reorder level" tone={data && data.summary.low ? "warn" : undefined} />
        <Stat label="Short for the plan" value={data ? data.summary.short : "..."} sub="Planned jobs need more than is on hand" tone={data && data.summary.short ? "bad" : undefined} />
      </div>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <label className="block text-xs font-medium text-gray-500">Search<input className={inputCls + " mt-0.5 !w-56"} value={q} onChange={(e) => { setQ(e.target.value); setMore(100); }} placeholder="Code or name" /></label>
        <label className="block text-xs font-medium text-gray-500">Type<select className={inputCls + " mt-0.5 !w-36"} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option>{KINDS.map((k) => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}</select></label>
        <label className="block text-xs font-medium text-gray-500">Show<select className={inputCls + " mt-0.5 !w-56"} value={show} onChange={(e) => { setShow(e.target.value); setMore(100); }}><option value="stocked">In stock or needed</option><option value="all">All materials</option><option value="low">Low stock</option><option value="short">Short for the plan</option><option value="needed">Needed by planned jobs</option></select></label>
        <div className="ml-auto"><Btn type="button" onClick={onReceive}>Receive material</Btn></div>
      </div>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <>
          <Table head={["Material", "Type", "On hand", "Allocated to jobs", "Available", canEdit ? "Reorder at / up to (kg)" : "Reorder level", "State", "Reorder"]} empty="No material matches.">
            {rows.slice(0, more).map((r) => (
              <tr key={r.code} className="border-t border-gray-100 align-top">
                <td className={td}><Link href={"/materials/" + encodeURIComponent(r.code)} className="font-medium text-primary underline">{r.name}</Link><div className="text-xs text-gray-500">{r.code}</div></td>
                <td className={td}>{r.kind}</td><td className={tdn}>{fmtNum(r.onHand, 1)} kg</td><td className={tdn}>{r.needed ? fmtNum(r.needed, 1) + " kg" : ""}{r.onOrder ? <div className="text-xs text-gray-500">{fmtNum(r.onOrder, 0)} kg on order</div> : null}</td>
                <td className={tdn + (r.available < 0 ? " font-semibold text-red-700" : "")}>{fmtNum(r.available, 1)} kg</td>
                <td className={td}><Levels r={r} canEdit={canEdit} onSaved={reload} /></td><td className={td}><StateTag r={r} /></td>
                <td className={td + " text-xs"}>{r.reorderKg > 0 ? <span><strong>Order about {fmtNum(r.reorderKg)} kg</strong>{r.supplier ? <span className="text-gray-500"> from {r.supplier}</span> : null}</span> : ""}</td>
              </tr>
            ))}
          </Table>
          <div className="mt-2 flex items-center justify-between text-xs text-gray-500"><span>Showing {Math.min(more, rows.length)} of {rows.length}{data && data.total > rows.length && show !== "short" ? " (the first 500 of " + data.total + "; narrow the search)" : ""}.</span>{rows.length > more && <Btn kind="plain" type="button" onClick={() => setMore(more + 200)}>Show more</Btn>}</div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- shortages
function Shortages() {
  const { data, err } = useLoad<{ shortages: { code: string; name: string; kind: string; needed: number; onHand: number; short: number; jobs: { job: string; product: string; due: string | null; kg: number }[] | null }[]; unchecked: { code: string; jobs: number }[]; note: string }>(() => axApi("/materials/shortages"), []);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">Planned jobs whose raw material is not enough. The date is the earliest due date among the jobs that need it.</p>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : data && (
        <>
          <Table head={["Material", "Needed by jobs", "On hand", "Missing", "Needed by", "Jobs"]} empty="Nothing is short. Every planned job that can be checked has enough material.">
            {data.shortages.map((s) => { const jobs = s.jobs || []; const first = jobs.find((j) => j.due); return (
              <tr key={s.code} className="border-t border-gray-100 align-top">
                <td className={td}><Link href={"/materials/" + encodeURIComponent(s.code)} className="font-medium text-primary underline">{s.name}</Link><div className="text-xs text-gray-500">{s.code}</div></td>
                <td className={tdn}>{fmtKg(s.needed, 1)}</td><td className={tdn}>{fmtKg(s.onHand, 1)}</td><td className={tdn + " font-semibold text-red-700"}>{fmtKg(s.short, 1)}</td>
                <td className={td}>{first ? dueDay(first.due) : "No due date"}</td>
                <td className={td + " text-xs"}>{jobs.map((j) => <div key={j.job}>{j.job} ({j.product}), {fmtKg(j.kg, 1)}{j.due ? ", due " + dueDay(j.due) : ""}</div>)}</td>
              </tr>); })}
          </Table>
          {data.unchecked.length > 0 && (
            <Card title="Products that could not be checked" className="mt-4">
              <p className="mb-2 text-sm text-gray-600">{data.note}</p>
              <ul className="flex flex-wrap gap-2 text-sm">{data.unchecked.map((u) => <li key={u.code} className="rounded border border-gray-200 px-2 py-1">{u.code} <span className="text-gray-500">({u.jobs} job{u.jobs === 1 ? "" : "s"})</span></li>)}</ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- capacity
function Capacity() {
  const [q, setQ] = useState(""); const dq = useDebounced(q);
  const { data, err } = useLoad<{ code: string; name: string; metres: number; limitedBy: string; limitedByName: string }[]>(() => axApi("/materials/capacity?q=" + encodeURIComponent(dq.trim())), [dq]);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">How many metres of each product could be made from the material on hand, after what planned jobs already need. The material that runs out first is named. Only products with a bill of materials are listed; the 200 most limited show.</p>
      <label className="mb-3 block max-w-sm text-xs font-medium text-gray-500">Search products<input className={inputCls + " mt-0.5"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code or name" /></label>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Product", "Can make", "Limited by"]} empty="No product matches, or none has a bill of materials.">
          {(data || []).map((c) => <tr key={c.code} className="border-t border-gray-100"><td className={td}>{c.name}<div className="text-xs text-gray-500">{c.code}</div></td><td className={tdn + (c.metres <= 0 ? " font-semibold text-red-700" : "")}>{fmtM(c.metres)}</td><td className={td}><Link href={"/materials/" + encodeURIComponent(c.limitedBy)} className="text-primary underline">{c.limitedByName || c.limitedBy}</Link></td></tr>)}
        </Table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- one material
type Detail = { code: string; name: string; kind: string; min: number | null; max: number | null; supplier: string; onHand: number; lots: Lot[]; txns: { id: number; kind: string; qty: number; by: string; at: string; note: string; machine: string; jobNo: string | null; label: string | null }[]; uses: { code: string; name: string; kgPer100m: number }[] };
const TXN: Record<string, string> = { receive: "Received", issue: "Issued", return: "Returned", count: "Stock count" };
type BJob = { id: number; no: string; productCode: string; customer: string; metres: number; producedM: number; status: string; machine: string; due: string | null; orderNo: string; kind?: string };

function MaterialPage({ code, canEdit }: { code: string; canEdit: boolean }) {
  const { lookups } = useLookups(); const { data, err, reload } = useLoad<Detail>(() => axApi("/materials/" + encodeURIComponent(code)), [code]);
  const row = useLoad<{ rows: Row[] }>(() => axApi("/materials?show=all&limit=5&q=" + encodeURIComponent(code)), [code]);
  const board = useLoad<{ jobs: BJob[]; queue: BJob[] }>(() => axApi("/plan/board"), []);
  const [trace, setTrace] = useState<number | null>(null); const [dlg, setDlg] = useState<"receive" | "issue" | "return" | "count" | null>(null); const [msg, setMsg] = useState("");
  const refresh = () => { reload(); row.reload(); };
  if (err) return <div><BackLink /><Notice>{err}</Notice></div>;
  if (!data) return <div><BackLink /><p className="text-sm text-gray-500" role="status">Loading...</p></div>;
  const me = row.data?.rows.find((r) => r.code === code);
  const allow = Number(lookups?.settings.yarnAllowancePct ?? 5); const per = new Map(data.uses.map((u) => [u.code, u.kgPer100m]));
  const open = [...(board.data?.jobs || []), ...(board.data?.queue || [])].filter((j) => j.kind !== "prep" && !["done", "cancelled"].includes(j.status));
  const needing = open.filter((j) => per.has(j.productCode)).map((j) => ({ ...j, kg: (per.get(j.productCode)! * Math.max(0, j.metres - (j.status === "running" || j.status === "stopped" ? j.producedM : 0)) / 100) * (1 + allow / 100) }));
  const mat = { code: data.code, name: data.name, supplier: data.supplier };
  const lotsOpen = data.lots.filter((l) => l.qty > 0 && l.status !== "quarantine" && !l.heldReason);
  const locations: string[] = lookups?.settings.locations || ["Raw store"]; const size = String(lookups?.settings.labelSize || "100x150");
  const printLot = (l: Lot) => { setMsg(""); if (!printLotLabels({ label: l.label, code: data.code, name: data.name, lot: l.lot, dyeLot: l.dyeLot, kg: l.qty, supplier: l.supplier, location: l.location, receivedAt: l.receivedAt }, 1, size)) setMsg("The print window was blocked. Allow pop-ups for this site and try again."); };
  return (
    <div>
      <BackLink />
      <PageHead title={data.name} sub={data.code + " | " + data.kind + (data.supplier ? " | " + data.supplier : "")}>
        <Btn type="button" onClick={() => setDlg("receive")}>Receive</Btn>
        <Btn type="button" kind="plain" onClick={() => setDlg("issue")}>Issue to a job</Btn>
        <Btn type="button" kind="plain" onClick={() => setDlg("return")}>Return</Btn>
        <Btn type="button" kind="plain" onClick={() => setDlg("count")}>Stock count</Btn>
      </PageHead>
      <Notice>{msg}</Notice>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="On hand" value={fmtKg(data.onHand, 1)} sub={lotsOpen.length + " lot" + (lotsOpen.length === 1 ? "" : "s")} />
        <Stat label="Allocated to jobs" value={me ? fmtKg(me.needed, 1) : "..."} sub="Still needed by planned jobs" />
        <Stat label="Available" value={me ? fmtKg(me.available, 1) : "..."} tone={me && me.available < 0 ? "bad" : undefined} />
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-3"><div className="text-xs text-gray-500">Reorder level</div><div className="mt-1">{me ? <Levels r={me} canEdit={canEdit} onSaved={refresh} /> : "..."}</div></div>
        <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-3"><div className="text-xs text-gray-500">State</div><div className="mt-1 text-sm">{me ? <StateTag r={me} /> : "..."}</div>{me && me.reorderKg > 0 && <div className="mt-1 text-xs font-medium">Order about {fmtNum(me.reorderKg)} kg</div>}</div>
      </div>

      <h2 className="mb-2 text-xs font-semibold text-muted-foreground">Lots</h2>
      <Table head={["Lot", "Dye lot", "Label", "Kg now", "Kg received", "Location", "Received", "Supplier", "Status", ""]} empty="No lots yet. Use Receive when a delivery arrives.">
        {data.lots.map((l) => <tr key={l.id} className="border-t border-gray-100"><td className={td + " font-medium"}>{l.lot}{l.deliveryNote ? <div className="text-xs font-normal text-gray-500">DN {l.deliveryNote}</div> : null}</td><td className={td}>{l.dyeLot || ""}</td><td className={td}>{l.label}</td><td className={tdn}>{fmtNum(l.qty, 1)}</td><td className={tdn}>{fmtNum(l.qtyIn, 1)}</td><td className={td}>{l.location}</td><td className={td}>{saDayOf(l.receivedAt)}</td><td className={td}>{l.supplier}</td><td className={td}>{l.heldReason ? <span className="font-medium text-red-700" title={l.heldReason}>On quality hold</span> : l.status === "in_stock" ? "In stock" : l.status === "empty" ? "Empty" : l.status === "quarantine" ? <span className="font-medium text-red-700">Quarantine</span> : l.status}{l.heldReason ? <div className="text-xs text-gray-600">{l.heldReason}</div> : null}</td><td className={td}><Btn kind="plain" type="button" onClick={() => printLot(l)}>Print label</Btn><Advanced><button type="button" className="ml-2 text-xs text-primary underline" onClick={() => setTrace(l.id)}>Trace</button></Advanced></td></tr>)}
      </Table>

      <h2 className="mb-2 mt-6 text-xs font-semibold text-muted-foreground">Jobs that need it</h2>
      <Table head={["Job", "Order", "Product", "Machine", "Status", "Due", "Kg still needed"]} empty={board.err ? "The plan could not be loaded." : "No open job uses this material."}>
        {needing.map((j) => <tr key={j.id} className="border-t border-gray-100"><td className={td}><Link href={"/planning/job/" + j.id} className="text-primary underline">{j.no}</Link></td><td className={td}>{j.orderNo}</td><td className={td}>{j.productCode}</td><td className={td}>{j.machine || "Not planned"}</td><td className={td}>{j.status}</td><td className={td}>{j.due ? dueDay(j.due) : "No date"}</td><td className={tdn}>{fmtNum(j.kg, 1)}</td></tr>)}
      </Table>

      <h2 className="mb-2 mt-6 text-xs font-semibold text-muted-foreground">Products that use it</h2>
      <Table head={["Product", "Kg per 100 m"]} empty="No product lists this material in its bill of materials.">
        {data.uses.map((u) => <tr key={u.code} className="border-t border-gray-100"><td className={td}>{u.name}<div className="text-xs text-gray-500">{u.code}</div></td><td className={tdn}>{fmtNum(u.kgPer100m, 2)}</td></tr>)}
      </Table>

      <h2 className="mb-2 mt-6 text-xs font-semibold text-muted-foreground">Ledger (the last 100 movements)</h2>
      <Table head={["When", "What", "Kg", "Lot", "Job or machine", "By", "Note"]} empty="Nothing has moved yet.">
        {data.txns.map((t) => <tr key={t.id} className="border-t border-gray-100"><td className={td}>{fmtDateTime(t.at)}</td><td className={td}>{TXN[t.kind] || t.kind}</td><td className={tdn}>{t.qty > 0 ? "+" : ""}{fmtNum(t.qty, 2)}</td><td className={td}>{t.label || ""}</td><td className={td}>{t.jobNo || t.machine || ""}</td><td className={td}>{t.by}</td><td className={td + " text-xs text-gray-600"}>{t.note}</td></tr>)}
      </Table>

      {trace !== null && <TraceDialog id={trace} onClose={() => setTrace(null)} />}
      {dlg === "receive" && <ReceiveDialog preset={mat} locations={locations} labelSize={size} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg === "issue" && <IssueDialog mat={mat} lots={data.lots} jobs={[...needing, ...open.filter((j) => !per.has(j.productCode))]} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg === "return" && <ReturnDialog mat={mat} lots={data.lots} jobs={open} onClose={() => setDlg(null)} onDone={refresh} />}
      {dlg === "count" && <CountDialog mat={mat} lots={data.lots} onClose={() => setDlg(null)} onDone={refresh} />}
    </div>
  );
}
function TraceDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, err } = useLoad<any>(() => axApi("/materials/lot/" + id), [id]);
  return (
    <Modal title={"Where lot " + (data ? data.label : "") + " went"} onClose={onClose} wide>
      <Notice>{err}</Notice>
      {data && (
        <div className="text-sm">
          <p>{data.name}. Supplier lot {data.lot}{data.dyeLot ? ", dye lot " + data.dyeLot : ""}. Received {saDayOf(data.receivedAt)}{data.supplier ? " from " + data.supplier : ""}{data.po ? " on " + data.po : ""}{data.deliveryNote ? ", delivery note " + data.deliveryNote : ""}. {fmtKg(data.qtyIn, 1)} in, {fmtKg(data.qty, 1)} left.</p>
          {data.hold && <p className="mt-1 text-red-700">Quality hold: {data.hold.reason} ({data.hold.status})</p>}
          <Table head={["When", "What", "Kg", "Job", "Order", "Customer"]} empty="Nothing has been issued from this lot.">
            {data.uses.map((u: any, i: number) => <tr key={i} className="border-t border-gray-100"><td className={td}>{fmtDateTime(u.at)}</td><td className={td}>{u.kind === "issue" ? "Issued" : "Returned"}</td><td className={tdn}>{fmtNum(u.kg, 2)}</td><td className={td}>{u.jobNo || u.machine || ""}</td><td className={td}>{u.orderNo || ""}</td><td className={td}>{u.customer || ""}</td></tr>)}
          </Table>
        </div>
      )}
      <div className="mt-4 flex justify-end"><Btn kind="plain" type="button" onClick={onClose}>Close</Btn></div>
    </Modal>
  );
}
const BackLink = () => <p className="mb-2 text-sm"><Link href="/materials" className="text-primary underline">All raw materials</Link></p>;

// ---------------------------------------------------------------- the page
export default function Materials({ code }: { code?: string }) {
  const { isAdmin } = usePermissions(); const { lookups } = useLookups(); const { mode } = useMode();
  const [tab, setTab] = useQueryParam("tab", "stock"); const [receive, setReceive] = useState(false); const [stamp, setStamp] = useState(0);
  const head = useLoad<{ summary: { low: number; short: number } }>(() => (code ? Promise.resolve({ summary: { low: 0, short: 0 } }) : axApi("/materials?limit=1&show=stocked")), [code, stamp]);
  if (code) return <MaterialPage code={decodeURIComponent(code)} canEdit={isAdmin} />;
  return (
    <div>
      <PageHead title="Raw materials" sub="Yarn, spandex, rubber and thread in kilograms, by lot. Allocated is what planned jobs still need."
        answer={!head.data ? undefined : head.data.summary.short ? head.data.summary.short + (head.data.summary.short === 1 ? " material is" : " materials are") + " short for the jobs planned." : head.data.summary.low ? "Planned jobs have their material. " + head.data.summary.low + " below minimum." : "Planned jobs have their material and nothing is below its minimum."}
        tone={head.data?.summary.short ? "bad" : head.data?.summary.low ? "warn" : "good"} />
      <div className="mb-5 grid gap-4 xl:grid-cols-2">
        <section aria-label="Receive yarn" className="rounded-2xl border-2 border-gray-200 bg-white p-4 shadow-sm">
          <h2 className="flex items-center gap-2 text-2xl font-black"><PackagePlus size={26} aria-hidden />Receive yarn</h2>
          <p className="mb-3 mt-1 text-sm text-gray-600">Book a delivery in by lot and weight. Choose the material, enter the lot and kg, then print a label for each cone or beam.</p>
          <Big kind="primary" icon="+" className="w-full" onClick={() => setReceive(true)}>Receive yarn and print lot labels</Big>
          <p className="mt-3 text-xs text-gray-500">The label print comes up as soon as the delivery is saved. To reprint one later, open the material and use Print label on its lot.</p>
        </section>
        <section aria-label="Issue to machine" className="rounded-2xl border-2 border-gray-200 bg-white p-4 shadow-sm">
          <h2 className="mb-2 flex items-center gap-2 text-2xl font-black"><PackagePlus size={26} aria-hidden />Issue to machine</h2>
          <IssuePanel onDone={() => setStamp((s) => s + 1)} />
        </section>
      </div>
      <TabBar label="Raw materials" active={tab} onSelect={setTab} tabs={[{ key: "stock", label: "Stock" }, { key: "shortages", label: "Shortages" }, { key: "cover", label: "Cover and reorder" }, { key: "recipes", label: "Recipes" }, ...(mode === "advanced" ? [{ key: "capacity", label: "Capacity" }] : [])]} />
      {tab === "shortages" ? <Shortages /> : tab === "cover" ? <CoverTab /> : tab === "recipes" ? <RecipesTab /> : tab === "capacity" && mode === "advanced" ? <Capacity /> : <StockList key={stamp} canEdit={isAdmin} onReceive={() => setReceive(true)} />}
      {receive && <ReceiveDialog locations={lookups?.settings.locations || ["Raw store"]} labelSize={String(lookups?.settings.labelSize || "100x150")} onClose={() => setReceive(false)} onDone={() => setStamp((s) => s + 1)} />}
    </div>
  );
}
