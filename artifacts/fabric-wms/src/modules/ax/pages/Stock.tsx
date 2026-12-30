import { useEffect, useMemo, useState } from "react";
import { Package, Layers } from "lucide-react";
import { Link } from "wouter";
import { PageHead, Btn, Notice, Table, useLoad, inputCls } from "@/components/erp";
import { axApi, send, useLookups, Stat, fmtM, fmtNum, fmtRand, fmtDateTime, fmtQty } from "../shared";
import { printUnitLabels, asLabelSize, weightText, type LabelUnit } from "../labels";
import { Dialog } from "../packing/ui";
import { Advanced } from "../mode";
import Count from "../packing/Count";
import type { Unit } from "../types";

type CustRow = { customer: string; boxes: number; loose: number; units: number; metres: number | null; value: number | null; unpricedM: number | null; oldest: string | null };
type ProdRow = { away?: Record<string, number>; pieceLenCm?: number | null; code: string; name: string; onHandM: number | null; freeM: number | null; allocatedM: number | null; units: number; price: number | null; min: number | null; max: number | null; state: string; ageDays: number; slow: boolean };
type PlaceRow = { key: string; name: string; metres: number; value: number | null; unpricedM: number; below: number };
type Summary = { places: PlaceRow[]; slowDays: number; byCustomer: CustRow[]; byProduct: ProdRow[]; totals: { boxes: number; units: number; metres: number; value: number; belowMin: number; slow: number } };

type CoverRow = { code: string; name: string; kind: string; onHand: number; coverDays: number | null; state: string };
const COVER_CHIP: Record<string, [string, string]> = { ok: ["OK", "bg-green-100 text-green-800"], on_order: ["OK", "bg-green-100 text-green-800"], no_use: ["No use", "bg-gray-100 text-gray-600"], soon: ["Order soon", "bg-amber-100 text-amber-800"], order_now: ["Low", "bg-red-100 text-red-800"], out: ["Low", "bg-red-100 text-red-800"] };
const card = "rounded-xl border border-gray-200 bg-white p-4 shadow-sm";
const th = "p-2 text-xs font-semibold text-gray-500";

const STATUS_WORD: Record<string, string> = { stock: "In stock", allocated: "Allocated", dispatched: "Despatched", transferred: "Sent to another place" };
const STATUS_CLS: Record<string, string> = { stock: "bg-green-100 text-green-800", allocated: "bg-blue-100 text-blue-800", dispatched: "bg-gray-200 text-gray-700", transferred: "bg-blue-100 text-blue-800" };
const ageDays = (u: Unit) => Math.floor((Date.now() - new Date(u.packedAt).getTime()) / 86400000);
const clickRow = "cursor-pointer hover:bg-gray-50";

export default function Stock(_p: any) {
  const { lookups } = useLookups();
  const size = asLabelSize(lookups?.settings.labelSize);
  const locations: string[] = lookups?.settings.locations || [];
  const [view, setView] = useState<"customer" | "product" | "location">("customer");
  const [q, setQ] = useState(""); const [qd, setQd] = useState(""); const [status, setStatus] = useState(""); const [loc, setLoc] = useState(""); const [dept, setDept] = useState("");
  const [customer, setCustomer] = useState(""); const [product, setProduct] = useState(""); const [slowOnly, setSlowOnly] = useState(false);
  const [scan, setScan] = useState(""); const [scanMsg, setScanMsg] = useState("");
  const [open, setOpen] = useState<Unit | null>(null);
  useEffect(() => { const t = setTimeout(() => setQd(q), 300); return () => clearTimeout(t); }, [q]);
  // /stock?find=AX-000123 (from the scan box) opens that unit
  useEffect(() => { const f = new URLSearchParams(window.location.search).get("find"); if (!f) return; axApi<{ type: string; unit?: Unit }>("/units/scan/" + encodeURIComponent(f)).then((r) => { if (r.unit) setOpen(r.unit); }).catch((e) => setScanMsg(e.message)); }, []);

  const sum = useLoad<Summary>(() => axApi("/finished/summary"), []);
  // shortcut: the list holds the newest 500 boxes and loose pieces; the tiles above come from the whole stock
  const list = useLoad<Unit[]>(() => axApi("/units?limit=500&status=" + status + "&q=" + encodeURIComponent(qd)), [status, qd]);
  const cover = useLoad<{ rows: CoverRow[] }>(() => axApi("/materials/cover"), []);
  const yarn = (cover.data?.rows || []).filter((r) => r.kind === "yarn");
  const reloadAll = () => { sum.reload(); list.reload(); cover.reload(); };
  const slowDays = sum.data?.slowDays || Number(lookups?.settings.slowDays) || 60;
  const short = (sum.data?.byProduct || []).filter((p: any) => p.state === "below_min").length;
  const stockAnswer = !sum.data ? undefined : [short ? short + (short === 1 ? " product is" : " products are") + " below the minimum." : "Nothing is below its minimum.", fmtM(sum.data.totals.metres) + " on hand" + (sum.data.places.filter((p: any) => p.metres > 0).map((p: any) => ", " + fmtM(p.metres) + " of it at " + p.name).join("")) + "."].join(" ");
  const price = useMemo(() => new Map((sum.data?.byProduct || []).map((p) => [p.code, p.price])), [sum.data]);
  const valueOf = (u: Unit) => { const p = price.get(u.productCode); return p ? u.metres * p : null; };

  const deptName = lookups?.departments.find((d) => d.key === dept)?.name;
  // units carry no department, so the department is taken from the packing location ("Weaving packing")
  const rows = (list.data || []).filter((u) => (!loc || u.location === loc) && (!deptName || u.location.startsWith(deptName)) && (!customer || u.customer === customer) && (!product || u.productCode === product) && (!slowOnly || (u.status !== "dispatched" && u.status !== "transferred" && ageDays(u) >= slowDays)));
  const shown = { n: rows.length, m: rows.reduce((s, u) => s + u.metres, 0), v: rows.reduce((s, u) => s + (valueOf(u) || 0), 0) };
  const byLoc = useMemo(() => { const m = new Map<string, { n: number; m: number; v: number }>(); for (const u of list.data || []) { if (u.status === "dispatched" || u.status === "transferred") continue; const k = u.location || "No location"; const r = m.get(k) || { n: 0, m: 0, v: 0 }; r.n++; r.m += u.metres; r.v += valueOf(u) || 0; m.set(k, r); } return [...m.entries()].sort((a, b) => b[1].m - a[1].m); }, [list.data, price]); // eslint-disable-line react-hooks/exhaustive-deps

  const doScan = async () => {
    const code = scan.trim(); if (!code) return; setScan(""); setScanMsg("");
    try {
      const r = await axApi<{ type: string; unit?: Unit; lot?: { code: string; name: string } }>("/units/scan/" + encodeURIComponent(code));
      if (r.type === "unit" && r.unit) setOpen(r.unit); else setScanMsg(code.toUpperCase() + " is a raw material lot (" + (r.lot?.name || r.lot?.code) + "), not finished stock. Look for it under Materials.");
    } catch (e: any) { setScanMsg(e.message || "Label not found"); }
  };

  const csv = () => {
    const cell = (s: unknown) => '"' + String(s ?? "").replace(/"/g, '""') + '"';
    const head = ["Label", "Type", "Product code", "Product", "Customer", "Order", "Metres", "Packed as", "Location", "Status", "Packed", "Age (days)", "Value (R)"];
    const body = rows.map((u) => [u.label, u.kind, u.productCode, u.productName, u.customer, u.orderNo, u.metres, u.packaging, u.location, STATUS_WORD[u.status] || u.status, u.packedAt, ageDays(u), valueOf(u) === null ? "" : Math.round(valueOf(u)!)]);
    const blob = new Blob(["﻿" + [head, ...body].map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "finished-stock.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const toList = () => document.getElementById("stock-list")?.scrollIntoView({ behavior: "smooth" });
  const pick = (setter: (v: string) => void, v: string) => { setter(v); toList(); };
  const t = sum.data?.totals;

  return (
    <div>
      <PageHead title="Finished stock" sub="Everything packed and labelled that no customer has had yet, in Durban and at any other stock place." answer={stockAnswer} tone={short ? "warn" : "good"}>
        {(sum.data?.places || []).map((w) => <Link key={w.key} href={"/stock/count/" + w.key} className="inline-flex min-h-[44px] items-center rounded-md border border-gray-300 bg-white px-3 text-sm font-semibold hover:bg-gray-50">Count {w.name}</Link>)}
        <Btn kind="plain" className="min-h-[44px] pointer-coarse:min-h-12" onClick={reloadAll}>Refresh</Btn>
      </PageHead>
      <Notice>{sum.err || list.err || cover.err}</Notice>

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <section className={card}>
          <h2 className="flex items-center gap-2 text-lg font-bold"><Package size={20} />Finished goods by customer</h2>
          <p className="mb-2 text-xs text-gray-500">{sum.data?.places.length ? "Boxes and pieces in Durban by customer, then what each other place holds" : "Boxes and pieces in the store now"}</p>
          <table className="w-full text-sm">
            <thead><tr className="border-b-2 border-gray-200 text-left"><th className={th}>Customer</th><th className={th + " text-right"}>Boxes</th><th className={th + " text-right"}>Metres</th><th className={th + " text-right"}>Value</th></tr></thead>
            <tbody>
              {(sum.data?.byCustomer || []).map((c) => <tr key={c.customer} className={"border-t border-gray-100 " + clickRow} onClick={() => pick(setCustomer, c.customer)}><td className="p-2 font-semibold">{c.customer}</td><td className="p-2 text-right">{fmtNum(c.boxes)}</td><td className="p-2 text-right">{fmtM(c.metres)}</td><td className="p-2 text-right">{fmtRand(c.value)}</td></tr>)}
              {sum.data && !sum.data.byCustomer.length ? <tr><td className="p-2 text-gray-500" colSpan={4}>No finished stock.</td></tr> : null}
              {(sum.data?.places || []).filter((w) => w.metres !== 0).map((w) => <tr key={w.key} className="border-t border-gray-100 bg-blue-50/50"><td className="p-2 font-semibold">{w.name}{w.below ? <span className="ml-2 rounded bg-red-100 px-1 text-xs text-red-800">below nothing on {w.below}</span> : null}</td><td className="p-2 text-right text-gray-400">by quantity</td><td className="p-2 text-right">{fmtM(w.metres)}</td><td className="p-2 text-right">{fmtRand(w.value)}</td></tr>)}
              {t ? <tr className="border-t-2 border-gray-200 font-bold"><td className="p-2">Total</td><td className="p-2 text-right">{fmtNum(t.boxes)}</td><td className="p-2 text-right">{fmtM(t.metres)}</td><td className="p-2 text-right">{fmtRand(t.value)}</td></tr> : null}
            </tbody>
          </table>
        </section>
        <section className={card}>
          <h2 className="flex items-center gap-2 text-lg font-bold"><Layers size={20} />Yarn on hand</h2>
          <p className="mb-2 text-xs text-gray-500">Cover is days at the current rate of use</p>
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b-2 border-gray-200 text-left"><th className={th}>Material</th><th className={th + " text-right"}>kg</th><th className={th + " text-right"}>Cover</th><th className={th}>Status</th></tr></thead>
              <tbody>
                {yarn.map((r) => { const [word, cls] = COVER_CHIP[r.state] || COVER_CHIP.ok; return <tr key={r.code} className="border-t border-gray-100"><td className="p-2 font-semibold">{r.name}</td><td className="p-2 text-right">{fmtNum(r.onHand)}</td><td className="p-2 text-right">{r.coverDays === null ? "n/a" : (r.coverDays > 365 ? "Over 365" : Math.round(r.coverDays)) + " days"}</td><td className="p-2"><span className={"whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold " + cls}>{word}</span></td></tr>; })}
                {cover.data && !yarn.length ? <tr><td className="p-2 text-gray-500" colSpan={4}>No yarn on hand.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <Advanced>
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-5">
        <Stat label="Boxes" value={t ? fmtNum(t.boxes) : "..."} />
        <Stat label="Pieces" value={t ? fmtNum(t.units) : "..."} />
        <Stat label="Metres" value={t ? fmtM(t.metres) : "..."} />
        <Stat label="Value" value={t ? fmtRand(t.value) : "..."} sub="At the product price a metre" />
        <button type="button" className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 text-left hover:border-amber-400" onClick={() => { setSlowOnly(true); setStatus(""); toList(); }}>
          <div className="text-xs text-gray-500">Stock older than {slowDays} days</div><div className={"text-2xl font-semibold " + (t?.slow ? "text-amber-700" : "text-gray-900")}>{t ? t.slow + (t.slow === 1 ? " product" : " products") : "..."}</div><div className="text-xs text-gray-500">Show the pieces</div>
        </button>
      </div>

      <div className="mb-2 inline-flex gap-1" role="group" aria-label="Summary by">
        {(["customer", "product", "location"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={"min-h-[44px] pointer-coarse:min-h-12 rounded-md border px-3 text-sm font-medium " + (view === v ? "border-primary bg-primary text-white" : "border-gray-300 bg-white")}>By {v}</button>)}
      </div>
      <div className="mb-5 max-h-80 overflow-auto">
        {view === "customer" ? (
          <Table head={["Customer", "Boxes", "Pieces", "Metres", "Value", "Oldest"]} empty="No finished stock.">
            {(sum.data?.byCustomer || []).map((c) => <tr key={c.customer} className={"border-t border-gray-100 " + clickRow} onClick={() => pick(setCustomer, c.customer)}><td className="p-2 font-medium">{c.customer}</td><td className="p-2">{c.boxes}</td><td className="p-2">{c.units}</td><td className="p-2">{fmtM(c.metres)}</td><td className="p-2">{fmtRand(c.value)}{c.unpricedM ? <span className="ml-1 text-xs text-amber-700">({fmtM(c.unpricedM)} has no price)</span> : null}</td><td className="p-2">{fmtDateTime(c.oldest)}</td></tr>)}
          </Table>
        ) : view === "product" ? (
          <Table head={["Product", (sum.data?.places || []).length ? "Durban" : "On hand", "Free", "Allocated", ...(sum.data?.places || []).map((w) => w.name), "Pieces", "Level", "Age"]} empty="No finished stock.">
            {(sum.data?.byProduct || []).map((p) => <tr key={p.code} className={"border-t border-gray-100 " + clickRow} onClick={() => pick(setProduct, p.code)}><td className="p-2"><div className="font-medium">{p.code}</div><div className="max-w-xs truncate text-xs text-gray-500">{p.name}</div></td><td className="p-2">{fmtQty(p.onHandM, p.pieceLenCm)}</td><td className="p-2">{fmtQty(p.freeM, p.pieceLenCm)}</td><td className="p-2">{fmtQty(p.allocatedM, p.pieceLenCm)}</td>{(sum.data?.places || []).map((w) => <td key={w.key} className={"p-2 " + ((p.away?.[w.key] || 0) < 0 ? "font-semibold text-red-700" : "")}>{p.away?.[w.key] ? fmtQty(p.away[w.key], p.pieceLenCm) : ""}</td>)}<td className="p-2">{p.units}</td><td className="p-2">{p.state === "below_min" ? <span className="font-medium text-red-700">Below minimum ({fmtQty(p.min, p.pieceLenCm)})</span> : p.state === "above_max" ? <span className="text-amber-700">Above maximum</span> : p.min || p.max ? "Within levels" : ""}</td><td className="p-2">{p.slow ? <span className="font-medium text-amber-700">Slow: {p.ageDays} days</span> : p.ageDays + " days"}</td></tr>)}
          </Table>
        ) : (
          <Table head={["Location", "Items", "Metres", "Value"]} empty="No finished stock.">
            {byLoc.map(([l, r]) => <tr key={l} className={"border-t border-gray-100 " + clickRow} onClick={() => pick(setLoc, l === "No location" ? "" : l)}><td className="p-2 font-medium">{l}</td><td className="p-2">{r.n}</td><td className="p-2">{fmtM(r.m)}</td><td className="p-2">{fmtRand(r.v)}</td></tr>)}
          </Table>
        )}
      </div>
      </Advanced>

      <div id="stock-list" className="scroll-mt-4">
        <div className="mb-2 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
          <label htmlFor="st-scan" className="mb-1 block text-xs font-medium text-gray-500">Scan a label to find it</label>
          <div className="flex gap-2"><input id="st-scan" className={inputCls + " h-11 max-w-sm text-base"} placeholder="AX-000123" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void doScan(); }} /><Btn className="min-h-[44px] pointer-coarse:min-h-12" onClick={() => void doScan()}>Find</Btn></div>
          {scanMsg ? <div className="mt-2"><Notice>{scanMsg}</Notice></div> : null}
        </div>
        <div className="mb-2 flex flex-wrap items-end gap-2">
          <div className="min-w-[200px] flex-1 sm:max-w-xs"><label className="mb-0.5 block text-xs text-gray-500" htmlFor="st-q">Search</label><input id="st-q" className={inputCls + " h-10"} placeholder="Label, product, customer, order" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Sel id="st-status" label="Status" value={status} onChange={setStatus} options={[["", "In stock and allocated"], ["stock", "In stock (free)"], ["allocated", "Allocated"], ["dispatched", "Despatched"], ["transferred", "Sent to another place"]]} />
          <Sel id="st-dept" label="Department" value={dept} onChange={setDept} options={[["", "All"], ...(lookups?.departments || []).map((d) => [d.key, d.name] as [string, string])]} />
          <Sel id="st-loc" label="Location" value={loc} onChange={setLoc} options={[["", "All"], ...locations.map((l) => [l, l] as [string, string])]} />
          <label className="flex min-h-[44px] pointer-coarse:min-h-12 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={slowOnly} onChange={(e) => setSlowOnly(e.target.checked)} />Older than {slowDays} days</label>
          {customer || product ? <Btn kind="plain" onClick={() => { setCustomer(""); setProduct(""); }}>Clear {customer || product} &times;</Btn> : null}
          <Btn kind="plain" className="ml-auto min-h-[44px] pointer-coarse:min-h-12" onClick={csv} disabled={!rows.length}>Export to CSV</Btn>
        </div>
        <div className="mb-2 text-sm text-gray-600">{list.data ? `${fmtNum(shown.n)} items, ${fmtM(shown.m)}, ${fmtRand(shown.v)}` : "Loading..."}</div>
        <Table head={["Label", "Product", "Customer and order", "Metres", "Packed as", "Location", "Status", "Age", "Value"]} empty={list.data ? "Nothing matches. Clear a filter or change the search." : "Loading..."}>
          {rows.map((u) => {
            const age = ageDays(u); const slow = u.status !== "dispatched" && u.status !== "transferred" && age >= slowDays; const v = valueOf(u);
            return (
              <tr key={u.id} className="border-t border-gray-100">
                <td className="p-2"><button type="button" className="min-h-[36px] font-mono font-semibold text-primary underline" onClick={() => setOpen(u)}>{u.label}</button>{u.kind === "box" ? <span className="ml-1 rounded bg-gray-100 px-1 text-xs">Box</span> : null}</td>
                <td className="p-2"><div>{u.productCode}</div><div className="max-w-xs truncate text-xs text-gray-500">{u.productName}</div></td>
                <td className="p-2"><div>{u.customer}</div><div className="text-xs text-gray-500">{u.orderNo}</div></td>
                <td className="whitespace-nowrap p-2">{fmtM(u.metres)}</td><td className="p-2">{u.packaging.replace(/_/g, " ")}</td><td className="p-2">{u.location}</td>
                <td className="p-2"><span className={"rounded-full px-2 py-0.5 text-xs font-medium " + STATUS_CLS[u.status]}>{STATUS_WORD[u.status] || u.status}</span></td>
                <td className="whitespace-nowrap p-2">{age} d{slow ? <span className="ml-1 rounded-full border border-amber-500 px-1.5 text-xs font-medium text-amber-700">Slow</span> : null}</td>
                <td className="whitespace-nowrap p-2">{v === null ? <span className="text-xs text-muted-foreground">no price</span> : fmtRand(v)}</td>
              </tr>
            );
          })}
        </Table>
      </div>
      <Advanced><Count /></Advanced>
      {open ? <UnitDialog unit={open} locations={locations} size={size} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reloadAll(); }} /> : null}
    </div>
  );
}

function Sel({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return <div><label className="mb-0.5 block text-xs text-gray-500" htmlFor={id}>{label}</label><select id={id} className={inputCls + " h-10"} value={value} onChange={(e) => onChange(e.target.value)}>{options.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div>;
}

// ---------------------------------------------------------------- one unit or box: details, move, allocate, void, reprint
type OrderLite = { id: number; no: string; customer: string };
type OrderLine = { id: number; lineNo: number; productCode: string; qty: number; cancelled: boolean };

function UnitDialog({ unit, locations, size, onClose, onChanged }: { unit: Unit; locations: string[]; size: ReturnType<typeof asLabelSize>; onClose: () => void; onChanged: () => void }) {
  const [step, setStep] = useState<"view" | "move" | "allocate" | "void">("view");
  const [kids, setKids] = useState<Unit[] | null>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [loc, setLoc] = useState(unit.location); const [why, setWhy] = useState(""); const [outcome, setOutcome] = useState(""); const [sub, setSub] = useState(false);
  const [oq, setOq] = useState(""); const [orders, setOrders] = useState<OrderLite[]>([]); const [lines, setLines] = useState<{ o: OrderLite; lines: OrderLine[] } | null>(null);
  useEffect(() => { if (unit.kind === "box") axApi<{ children: Unit[] }>("/units/scan/" + encodeURIComponent(unit.label)).then((r) => setKids(r.children)).catch(() => setKids([])); }, [unit]);
  const act = async (path: string, body?: unknown) => { setBusy(true); setErr(""); try { await axApi("/units/" + unit.id + path, send("POST", body)); onChanged(); } catch (e: any) { setErr(e.message || "Did not work"); } finally { setBusy(false); } };
  const findOrders = async () => { setErr(""); try { setOrders(await axApi<OrderLite[]>("/orders?q=" + encodeURIComponent(oq))); } catch (e: any) { setErr(e.message); } };
  const chooseOrder = async (o: OrderLite) => { try { const d = await axApi<{ lines: OrderLine[] }>("/orders/" + o.id); setLines({ o, lines: d.lines.filter((l) => !l.cancelled && (sub || l.productCode === unit.productCode)) }); } catch (e: any) { setErr(e.message); } };
  const print = () => { setErr(printUnitLabels([{ ...unit, children: kids || [] } as LabelUnit], size) ? "" : "The label did not print (a pop-up was blocked or the sticker size was not confirmed)."); };
  const row = (k: string, v: string) => <div className="flex justify-between gap-3 border-b border-gray-100 py-1 text-sm"><dt className="text-gray-500">{k}</dt><dd className="text-right font-medium">{v}</dd></div>;
  const closed = unit.status === "dispatched" || unit.status === "transferred";
  const b = "min-h-[48px] rounded-lg border-2 border-gray-300 bg-white px-4 font-semibold hover:bg-gray-50 disabled:opacity-50";

  return (
    <Dialog title={(unit.kind === "box" ? "Box " : "Piece ") + unit.label} onClose={onClose}>
      <Notice>{err}</Notice>
      {step === "view" ? (
        <>
          <dl className="mb-3">
            {row("Product", unit.productCode)}{row("Customer", unit.customer)}{row("Order", unit.orderNo)}{row("Metres", fmtM(unit.metres))}{row("Packed as", unit.packaging.replace(/_/g, " "))}
            {row("Gross / net weight", (unit.grossG !== null ? weightText(unit.grossG) : "not weighed") + " / " + (weightText(unit.netG) || "unknown"))}{row("Location", unit.location)}{row("Status", STATUS_WORD[unit.status] || unit.status)}{row("Packed", fmtDateTime(unit.packedAt) + " by " + unit.packer)}
            {unit.note ? row("Note", unit.note) : null}
          </dl>
          {unit.kind === "box" ? <div className="mb-3 text-sm"><b>In the box:</b> {kids ? (kids.length ? kids.map((k) => k.label + " (" + fmtM(k.metres) + ")").join(", ") : "nothing") : "loading..."}</div> : null}
          {unit.parentId ? <p className="mb-3 text-sm text-amber-800">This piece is inside a box, so it moves and ships with the box.</p> : null}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={b} onClick={print}>Reprint label</button>
            <button type="button" className={b} disabled={closed} onClick={() => setStep("move")}>Move location</button>
            {unit.status === "stock" ? <button type="button" className={b} onClick={() => setStep("allocate")}>Give to an order</button> : unit.status === "allocated" ? <button type="button" className={b} disabled={busy} onClick={() => act("/unallocate")}>Return to free stock</button> : <span />}
            <button type="button" className={b + " border-red-300 text-red-700"} disabled={closed} onClick={() => setStep("void")}>Void</button>
          </div>
          <button type="button" className="mt-3 min-h-[44px] pointer-coarse:min-h-12 w-full text-sm text-gray-600 underline" onClick={onClose}>Close</button>
        </>
      ) : step === "move" ? (
        <div className="space-y-3">
          <label className="block text-sm font-medium text-gray-600" htmlFor="mv-loc">New location{unit.kind === "box" ? " (the pieces inside move too)" : ""}</label>
          <select id="mv-loc" className={inputCls + " h-12 text-base"} value={loc} onChange={(e) => setLoc(e.target.value)}>{[...new Set([unit.location, ...locations])].filter(Boolean).map((l) => <option key={l}>{l}</option>)}</select>
          <div className="grid grid-cols-2 gap-2"><Btn className="min-h-[48px]" disabled={busy || !loc || loc === unit.location} onClick={() => act("/move", { location: loc })}>{busy ? "Moving..." : "Move"}</Btn><Btn kind="plain" className="min-h-[48px]" onClick={() => setStep("view")}>Back</Btn></div>
        </div>
      ) : step === "allocate" ? (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">Find the order. {sub ? "All its lines are offered: a supervisor is sending " + unit.productCode + " as a substitute." : "Only lines for " + unit.productCode + " are offered."}</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sub} onChange={(e) => { setSub(e.target.checked); setLines(null); }} />Send as a substitute for a different product (supervisor)</label>
          {sub ? <div><label htmlFor="sub-why" className="mb-1 block text-sm font-medium text-gray-600">Why is a different product being sent?</label><input id="sub-why" className={inputCls + " h-11"} value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} /></div> : null}
          <div className="flex gap-2"><input aria-label="Order number or customer" className={inputCls + " h-11"} placeholder="Order number or customer" value={oq} onChange={(e) => setOq(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void findOrders(); }} /><Btn onClick={findOrders}>Find</Btn></div>
          {!lines ? <ul className="max-h-48 space-y-1 overflow-auto">{orders.map((o) => <li key={o.id}><button type="button" className="min-h-[44px] pointer-coarse:min-h-12 w-full rounded border border-gray-200 px-3 text-left hover:border-primary" onClick={() => chooseOrder(o)}>{o.no} &middot; {o.customer}</button></li>)}</ul>
            : lines.lines.length ? <ul className="space-y-1">{lines.lines.map((l) => <li key={l.id}><button type="button" disabled={busy} className="min-h-[44px] pointer-coarse:min-h-12 w-full rounded border-2 border-primary px-3 text-left font-medium hover:bg-green-50" onClick={() => act("/allocate", { orderId: lines.o.id, lineId: l.id, ...(l.productCode !== unit.productCode ? { substitute: true, reason: why.trim() } : {}) })}>Give to {lines.o.no} line {l.lineNo} ({l.productCode !== unit.productCode ? l.productCode + ", " : ""}{lines.o.customer}, {fmtM(l.qty)} ordered)</button></li>)}</ul>
            : <p className="text-sm text-amber-800">{lines.o.no} has no line for this product.</p>}
          <Btn kind="plain" className="min-h-[44px] pointer-coarse:min-h-12" onClick={() => { if (lines) setLines(null); else setStep("view"); }}>Back</Btn>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-red-800">Voiding takes {unit.kind === "box" ? "the box and every piece in it" : "this piece"} out of stock. It cannot be undone.</p>
          <fieldset className="space-y-1"><legend className="mb-1 text-sm font-medium text-gray-600">What happened?</legend>
            {[["wrong_label", "Wrong label", "The metres are fine: pack them again."], ["unpacked", "Unpacked", "Taken apart: pack them again."], ["scrapped", "Scrapped", "Thrown away: booked as a packing reject."]].map(([k, l, d]) => <label key={k} className={"flex min-h-[48px] cursor-pointer items-center gap-3 rounded-lg border-2 px-3 " + (outcome === k ? "border-primary bg-green-50" : "border-gray-200")}><input type="radio" name="outcome" checked={outcome === k} onChange={() => setOutcome(k)} /><span><span className="block text-sm font-semibold">{l}</span><span className="block text-xs text-gray-600">{d}</span></span></label>)}
          </fieldset>
          <div><label htmlFor="vd-why" className="mb-1 block text-sm font-medium text-gray-600">Why is it being voided?</label><input id="vd-why" className={inputCls + " h-12 text-base"} value={why} onChange={(e) => setWhy(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-2"><Btn kind="danger" className="min-h-[48px]" disabled={busy || !why.trim() || !outcome} onClick={() => act("/void", { reason: why.trim(), outcome })}>{busy ? "Voiding..." : "Void it"}</Btn><Btn kind="plain" className="min-h-[48px]" onClick={() => setStep("view")}>Keep it</Btn></div>
        </div>
      )}
    </Dialog>
  );
}
