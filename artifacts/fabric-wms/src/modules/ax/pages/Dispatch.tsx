import { useMemo, useRef, useState } from "react";
import { FileText, ScanLine } from "lucide-react";
import { ActionTile, Big } from "../floor/ui";
import { Link } from "wouter";
import { PageHead, Btn, Notice, Table, useLoad, inputCls , Field } from "@/components/erp";
import { axApi, send, fmtM, fmtNum, fmtRand, fmtDateTime } from "../shared";
import { printDeliveryNote, printPackingList, unitWeightG, weightText, type DispatchDoc } from "../labels";
import { Dialog } from "../packing/ui";
import { Advanced } from "../mode";
import OrderLoad from "../packing/OrderLoad";
import Sign from "../packing/Sign";
import type { Unit } from "../types";

type Past = { id: number; no: string; customer: string; courier: string; waybill: string; createdBy: string; createdAt: string; units: number; metres: number; cancelled?: boolean };
type Doc = DispatchDoc & { id: number; children: Unit[] };

export default function Dispatch({ id }: { id?: string }) {
  return id ? <OneNote id={id} /> : <NewNote />;
}

// ---------------------------------------------------------------- one delivery note
function OneNote({ id }: { id: string }) {
  const { data, err, reload } = useLoad<Doc>(() => axApi("/dispatch/" + encodeURIComponent(id)), [id]);
  const [msg, setMsg] = useState("");
  const out = (ok: boolean) => setMsg(ok ? "" : "It did not print: a pop-up was blocked. Allow pop-ups for this site and try again.");
  return (
    <div>
      <PageHead title={data ? "Delivery note " + data.no : "Delivery note"} sub={data ? data.customer + ", " + fmtDateTime(data.createdAt) : ""}>
        <Link href="/dispatch" className="rounded border border-gray-300 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50">&larr; All delivery notes</Link>
        {data && !data.cancelledAt ? <><Btn className="min-h-[44px] pointer-coarse:min-h-12" onClick={() => out(printDeliveryNote(data))}>Print delivery note</Btn><Btn kind="plain" className="min-h-[44px] pointer-coarse:min-h-12" onClick={() => out(printPackingList(data))}>Print packing list</Btn></> : null}
      </PageHead>
      <Notice>{err || msg}</Notice>
      {!data && !err ? <p className="text-gray-500">Loading...</p> : null}
      {data ? (
        <>
          <Advanced>{data.lines && data.lines.length ? <div className="mb-3"><h2 className="mb-1 font-semibold">Order {data.orderNo}: ordered, sent and still to come</h2><Table head={["Line", "Product", "Ordered", "Sent before", "On this note", "Still to send"]} empty="">{data.lines.map((l) => <tr key={l.lineNo} className="border-t border-gray-100"><td className="p-2">{l.lineNo}</td><td className="p-2">{l.productCode}{l.customerCode ? <span className="text-xs text-blue-800"> (their code {l.customerCode})</span> : null}</td><td className="p-2">{fmtM(l.orderedM)}</td><td className="p-2">{fmtM(l.earlierM)}</td><td className="p-2">{fmtM(l.loadedM)}</td><td className={"p-2 " + (l.shortM > 0 ? "font-medium text-amber-800" : "")}>{l.shortM > 0 ? fmtM(l.shortM) + (l.closedShort ? " will not be sent" : " short") : l.overM > 0 ? fmtM(l.overM) + " over" : "complete"}</td></tr>)}</Table></div> : null}
            <p className="mb-3 text-sm text-gray-600">{[data.mode === "collection" ? "Collection" : "Delivery", data.address && "To: " + data.address, data.vehicle && "Vehicle: " + data.vehicle, data.driver && "Driver: " + data.driver, data.signedBy && "Signed by " + data.signedBy].filter(Boolean).join(" · ")}{data.signedCopyName ? <> · <a className="text-primary underline" href={"/api/ax/dispatch/" + data.id + "/signed-copy"}>Signed copy: {data.signedCopyName}</a></> : null}</p></Advanced>
          <p className="mb-3 text-sm text-gray-600">{[data.courier && "Courier: " + data.courier, data.waybill && "Waybill: " + data.waybill, data.note && "Note: " + data.note, "Made by " + data.createdBy].filter(Boolean).join(" · ")}</p>
          {data.cancelledAt ? <div className="mb-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="status"><b>Cancelled</b> on {fmtDateTime(data.cancelledAt)}{data.cancelledBy ? " by " + data.cancelledBy : ""}: {data.cancelReason}. The number is kept and the packs listed here went back into stock.</div> : null}
          <Table head={["Label", "Product", "Order", "Packed as", "Metres", "Weight"]} empty="Nothing on this note.">
            {data.units.map((u) => <tr key={u.id} className="border-t border-gray-100"><td className="p-2 font-mono font-semibold">{u.label}{(u as { returned?: boolean }).returned ? <span className="ml-2 rounded bg-amber-100 px-1 font-sans text-xs text-amber-900">came back</span> : null}</td><td className="p-2">{u.productCode}<div className="text-xs text-gray-500">{u.productName}</div></td><td className="p-2">{u.orderNo}</td><td className="p-2">{u.kind === "box" ? "Box of " + data.children.filter((c) => c.parentId === u.id).length : u.packaging.replace(/_/g, " ")}</td><td className="p-2">{fmtM(u.metres)}</td><td className="p-2">{weightText(unitWeightG(u))}{u.grossG === null ? " est." : ""}</td></tr>)}
          </Table>
          {!data.cancelledAt ? <><Undo doc={data} onDone={reload} />
          <Advanced><div className="mt-4"><Sign dispatchId={data.id} already={data.signedBy} onSaved={reload} /></div></Advanced></> : null}
        </>
      ) : null}
    </div>
  );
}

// A note made by mistake is cancelled (the number is kept); goods that left and came back are booked as returned and go on quality hold.
function Undo({ doc, onDone }: { doc: Doc; onDone: () => void }) {
  const [mode, setMode] = useState<"" | "cancel" | "return">(""); const [why, setWhy] = useState(""); const [pick, setPick] = useState<number[]>([]); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const here = doc.units.filter((u) => !(u as { returned?: boolean }).returned);
  const signed = !!(doc.signedBy || doc.signedCopyName), anyBack = here.length < doc.units.length;
  const go = async () => {
    if (!why.trim()) { setErr("Say why."); return; }
    if (mode === "return" && !pick.length) { setErr("Tick what came back."); return; }
    setBusy(true); setErr("");
    try { await axApi("/dispatch/" + doc.id + "/" + mode, send("POST", mode === "cancel" ? { reason: why.trim() } : { reason: why.trim(), unitIds: pick })); setMode(""); setWhy(""); setPick([]); onDone(); }
    catch (e: any) { setErr(e.message || "Did not work"); } finally { setBusy(false); }
  };
  const open = (m: "cancel" | "return") => { setMode(m); setErr(""); setWhy(""); setPick([]); };
  if (!here.length) return null;
  return (
    <div className="mt-4 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
      {!mode ? <div className="flex flex-wrap items-center gap-2"><Btn kind="plain" type="button" className="min-h-[44px]" onClick={() => open("return")}>Goods came back</Btn>{!signed && !anyBack ? <Btn kind="plain" type="button" className="min-h-[44px]" onClick={() => open("cancel")}>Cancel this note</Btn> : null}<span className="text-xs text-gray-500">{signed ? "Signed as received, so it cannot be cancelled." : "Cancel only if it did not leave."}</span></div> : (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{mode === "cancel" ? "Cancel " + doc.no : "What came back from " + doc.no + "?"}</h3>
          <p className="text-xs text-gray-600">{mode === "cancel" ? "The packs go back into stock and the order is open again. The note keeps its number." : "They go back into stock on quality hold, and the order counts them as not sent."}</p>
          <Notice>{err}</Notice>
          {mode === "return" ? <div className="max-h-56 space-y-1 overflow-auto">{here.map((u) => <label key={u.id} className="flex min-h-[36px] items-center gap-2 text-sm"><input type="checkbox" checked={pick.includes(u.id)} onChange={(e) => setPick(e.target.checked ? [...pick, u.id] : pick.filter((x) => x !== u.id))} /><span className="font-mono font-semibold">{u.label}</span><span>{u.productCode}, {fmtM(u.metres)}</span></label>)}</div> : null}
          <Field label="Why?"><input className={inputCls} value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} /></Field>
          <div className="flex gap-2"><Btn kind={mode === "cancel" ? "danger" : "primary"} type="button" className="min-h-[44px]" disabled={busy} onClick={go}>{busy ? "Saving..." : mode === "cancel" ? "Cancel the note" : "Book as returned"}</Btn><Btn kind="plain" type="button" className="min-h-[44px]" onClick={() => setMode("")}>Leave it</Btn></div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- new note and the list of past notes
function NewNote() {
  const [customer, setCustomer] = useState(""); const [load, setLoad] = useState<Unit[]>([]); const [mixed, setMixed] = useState(false);
  const [courier, setCourier] = useState(""); const [waybill, setWaybill] = useState(""); const [note, setNote] = useState("");
  const [scan, setScan] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [ask, setAsk] = useState<Unit | null>(null);
  const scanRef = useRef<HTMLInputElement>(null); const [made, setMade] = useState<Doc | null>(null); const [pq, setPq] = useState("");
  const avail = useLoad<Unit[]>(() => axApi("/units?limit=500"), []);
  const sum = useLoad<{ byProduct: { code: string; price: number | null }[] }>(() => axApi("/finished/summary"), []);
  const past = useLoad<Past[]>(() => axApi("/dispatch?limit=100"), []);
  const price = useMemo(() => new Map((sum.data?.byProduct || []).map((p) => [p.code, p.price])), [sum.data]);

  const customers = useMemo(() => { const m = new Map<string, number>(); for (const u of avail.data || []) m.set(u.customer, (m.get(u.customer) || 0) + 1); return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])); }, [avail.data]);
  const inLoad = (u: Unit) => load.some((l) => l.id === u.id);
  const offer = (avail.data || []).filter((u) => (!customer || u.customer === customer) && !inLoad(u));

  const add = (u: Unit, force = false) => {
    if (u.status === "dispatched" || u.status === "void") { setErr(u.label + " is " + (u.status === "void" ? "voided" : "already dispatched") + "."); return; }
    if (u.parentId) { setErr(u.label + " is inside a box. Scan the box instead."); return; }
    if (inLoad(u)) { setErr(u.label + " is already on the load."); return; }
    const cust = customer || load[0]?.customer || "";
    if (cust && u.customer !== cust && !force) { setAsk(u); return; }
    if (force) setMixed(true);
    if (!customer) setCustomer(u.customer);
    setErr(""); setLoad((l) => [...l, u]);
  };
  const doScan = async () => {
    const code = scan.trim(); if (!code) return; setScan("");
    try { const r = await axApi<{ type: string; unit?: Unit }>("/units/scan/" + encodeURIComponent(code)); if (r.type === "unit" && r.unit) add(r.unit); else setErr(code + " is a raw material lot, not finished stock."); }
    catch (e: any) { setErr(e.message || "Label not found"); }
  };
  const remove = (u: Unit) => { const rest = load.filter((l) => l.id !== u.id); setLoad(rest); if (!rest.some((l) => l.customer !== customer)) setMixed(false); };

  const t = useMemo(() => ({ boxes: load.filter((u) => u.kind === "box").length, loose: load.filter((u) => u.kind === "unit").length, m: load.reduce((s, u) => s + u.metres, 0), g: load.reduce((s, u) => s + (unitWeightG(u) || 0), 0), v: load.reduce((s, u) => s + u.metres * (price.get(u.productCode) || 0), 0), est: load.some((u) => u.grossG === null), orders: [...new Set(load.map((u) => u.orderNo))] }), [load, price]);

  const create = async () => {
    setBusy(true); setErr("");
    try {
      const r = await axApi<{ id: number }>("/dispatch", send("POST", { unitIds: load.map((u) => u.id), courier, waybill, note, mixed }));
      const d = await axApi<Doc>("/dispatch/" + r.id);
      setMade(d); setLoad([]); setMixed(false); setCustomer(""); setCourier(""); setWaybill(""); setNote(""); avail.reload(); past.reload(); sum.reload();
      if (!printDeliveryNote(d)) setErr("The delivery note was saved but did not print (a pop-up was blocked). Press Print delivery note.");
    } catch (e: any) { setErr(e.message || "Could not create the delivery note"); } finally { setBusy(false); }
  };
  const reprint = async (p: Past, packing = false) => { try { const d = await axApi<Doc>("/dispatch/" + p.id); if (!(packing ? printPackingList(d) : printDeliveryNote(d))) setErr("It did not print (a pop-up was blocked)."); } catch (e: any) { setErr(e.message); } };
  const pastRows = (past.data || []).filter((p) => !pq || (p.no + " " + p.customer + " " + p.waybill + " " + p.courier).toLowerCase().includes(pq.toLowerCase()));

  return (
    <div>
      <PageHead title="Dispatch" sub="Scan boxes onto the truck, then print the delivery note." />
      <Advanced><OrderLoad onDone={() => { avail.reload(); past.reload(); sum.reload(); }} /></Advanced>
      <Notice>{err || avail.err || past.err}</Notice>
      {made ? (
        <div className="mb-3 rounded-lg border-2 border-green-300 bg-green-50 p-3" role="status">
          <div className="font-semibold text-green-900">Delivery note {made.no} made for {made.customer}.</div>
          <div className="mt-2 flex flex-wrap gap-2"><Btn className="min-h-[44px] pointer-coarse:min-h-12" onClick={() => printDeliveryNote(made)}>Print delivery note</Btn><Btn kind="plain" className="min-h-[44px] pointer-coarse:min-h-12" onClick={() => printPackingList(made)}>Print packing list</Btn><Link href={"/dispatch/" + made.id} className="inline-flex min-h-[44px] pointer-coarse:min-h-12 items-center rounded border border-gray-300 bg-white px-3 text-sm font-medium">Open it</Link></div>
        </div>
      ) : null}
      <div className="mb-6 rounded-2xl p-3" style={{ background: "#f4f6f4" }}>
        <h2 className="text-2xl font-bold">{customer ? "Customer: " + customer : "Choose a customer or scan a box"}</h2>
        <p className="mb-3 text-sm text-gray-600">Scan each box as it goes on the truck. {load.length} of {load.length + offer.length} scanned.</p>
        <div className="grid gap-3 xl:grid-cols-2">
          <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
            <label htmlFor="ds-cust" className="mb-1 block text-xs font-medium text-gray-500">Customer</label>
            <select id="ds-cust" className={inputCls + " mb-3 h-12 text-base"} value={customer} disabled={load.length > 0} onChange={(e) => setCustomer(e.target.value)}>
              <option value="">Choose a customer (or scan a label)</option>{customers.map(([c, n]) => <option key={c} value={c}>{c} ({n})</option>)}
            </select>
            <div className="mb-1 flex items-center justify-between"><span className="text-xs font-medium text-gray-500">Boxes and pieces</span>{offer.length ? <Btn kind="plain" onClick={() => offer.forEach((u) => add(u))}>Scan all {offer.length}</Btn> : null}</div>
            {!avail.data ? <p className="text-sm text-gray-500">Loading...</p> : null}
            <ul className="max-h-96 overflow-auto">
              {load.map((u) => <li key={u.id} className="flex min-h-[52px] items-center gap-3 border-t border-gray-100 px-1"><span className="flex-1"><b className="font-mono">{u.label}</b>{u.kind === "box" ? <span className="ml-1 rounded bg-gray-100 px-1 text-xs">Box</span> : null}<span className="ml-2 text-sm text-gray-600">{u.productCode}</span>{u.status === "stock" ? <span className="ml-1 text-xs text-amber-700">(not allocated)</span> : null}</span><span className="whitespace-nowrap tabular-nums">{fmtM(u.metres)}</span><span aria-label="Scanned" className="text-xl font-bold" style={{ color: "#2d7d32" }}>&#10003;</span><button type="button" className="min-h-[44px] pointer-coarse:min-h-12 rounded border border-gray-300 px-3 text-sm" aria-label={"Take " + u.label + " off the load"} onClick={() => remove(u)}>Remove</button></li>)}
              {offer.map((u) => <li key={u.id} className="border-t border-gray-100"><button type="button" className="flex min-h-[52px] w-full items-center gap-3 px-1 text-left text-gray-500 hover:bg-gray-50" onClick={() => add(u)}><span className="flex-1"><b className="font-mono">{u.label}</b>{u.kind === "box" ? <span className="ml-1 rounded bg-gray-100 px-1 text-xs">Box</span> : null}<span className="ml-2 text-sm">{u.productCode}{customer ? "" : " · " + u.customer} &middot; {u.orderNo}</span></span><span className="whitespace-nowrap tabular-nums">{fmtM(u.metres)}</span><span className="rounded-full bg-gray-200 px-3 py-1 text-xs font-bold text-gray-700">to scan</span></button></li>)}
              {avail.data && !load.length && !offer.length ? <li className="py-2 text-sm text-gray-500">Nothing in stock{customer ? " for this customer" : ""}.</li> : null}
            </ul>
          </div>
          <div className="space-y-3">
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
              <div className="text-xs text-gray-500">Scanned</div>
              <div className="text-5xl font-black tabular-nums">{fmtM(t.m)} <span className="text-base font-bold text-gray-600">of {fmtM(t.m + offer.reduce((s, u) => s + u.metres, 0))}</span></div>
              <div className="mt-1 text-sm text-gray-600">{t.boxes} boxes, {t.loose} loose{t.g ? " · " + weightText(t.g) + (t.est ? " (est.)" : "") : ""}</div>
              <Advanced><div className="text-sm text-gray-600">Value {fmtRand(t.v)}</div></Advanced>
            </div>
            {t.orders.length > 1 ? <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">This load covers {t.orders.length} orders: {t.orders.join(", ")}.</div> : null}
            {mixed ? <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">This load has items for more than one customer. One note will list them all.</div> : null}
            <div className="rounded-2xl border-2 bg-white p-3" style={{ borderColor: "#2d7d32" }}>
              <div className="grid gap-2 sm:grid-cols-2"><div><label htmlFor="ds-courier" className="mb-0.5 block text-xs text-gray-500">Courier</label><input id="ds-courier" className={inputCls + " h-11 font-semibold"} value={courier} onChange={(e) => setCourier(e.target.value)} /></div><div><label htmlFor="ds-way" className="mb-0.5 block text-xs text-gray-500">Waybill</label><input id="ds-way" className={inputCls + " h-11 font-semibold"} placeholder="To be entered" value={waybill} onChange={(e) => setWaybill(e.target.value)} /></div></div>
              <label htmlFor="ds-note" className="mb-0.5 mt-2 block text-xs text-gray-500">Note</label><input id="ds-note" className={inputCls + " h-11"} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div className="flex gap-2"><input id="ds-scan" ref={scanRef} aria-label="Scan or type a label" className={inputCls + " h-14 text-lg"} placeholder="Scan or type a label, e.g. AX-000123" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void doScan(); }} /><Big kind="primary" className="min-h-[56px]" onClick={() => void doScan()}>Add</Big></div>
            <div className="grid grid-cols-2 gap-3">
              <ActionTile icon={ScanLine} title="Scan box" sub="Scan or type a label" onClick={() => scanRef.current?.focus()} />
              <ActionTile tone="green" icon={FileText} title={busy ? "Making the note..." : "Print delivery note"} disabled={busy || !load.length} onClick={create} />
            </div>
          </div>
        </div>
      </div>

      <h2 className="mb-2 text-xl font-display font-semibold">Past delivery notes</h2>
      <div className="mb-2 max-w-sm"><label className="sr-only" htmlFor="ds-pq">Search delivery notes</label><input id="ds-pq" className={inputCls + " h-10"} placeholder="Search number, customer, waybill" value={pq} onChange={(e) => setPq(e.target.value)} /></div>
      <Table head={["Note", "Customer", "Date", "Items", "Metres", "Courier", ""]} empty={past.data ? "No delivery notes yet." : "Loading..."}>
        {pastRows.map((p) => <tr key={p.id} className="border-t border-gray-100"><td className="p-2"><Link href={"/dispatch/" + p.id} className="font-semibold text-primary underline">{p.no}</Link>{p.cancelled ? <span className="ml-2 rounded bg-red-100 px-1 text-xs font-semibold text-red-800">cancelled</span> : null}</td><td className="p-2">{p.customer}</td><td className="p-2">{fmtDateTime(p.createdAt)}</td><td className="p-2">{fmtNum(p.units)}</td><td className="p-2">{fmtM(p.metres)}</td><td className="p-2">{[p.courier, p.waybill].filter(Boolean).join(" ")}</td><td className="p-2">{p.cancelled ? null : <span className="flex gap-1"><Btn kind="plain" onClick={() => reprint(p)}>Reprint note</Btn><Btn kind="plain" onClick={() => reprint(p, true)}>Packing list</Btn></span>}</td></tr>)}
      </Table>
      {ask ? (
        <Dialog title="Different customer" onClose={() => setAsk(null)}>
          <p className="mb-4">{ask.label} is for <b>{ask.customer}</b> (order {ask.orderNo}), but this delivery is for <b>{customer || load[0]?.customer}</b>. Put it on this delivery anyway?</p>
          <div className="grid grid-cols-2 gap-2"><Btn kind="plain" className="min-h-[48px]" onClick={() => setAsk(null)}>No, leave it</Btn><Btn className="min-h-[48px]" onClick={() => { const u = ask; setAsk(null); add(u, true); }}>Add it anyway</Btn></div>
        </Dialog>
      ) : null}
    </div>
  );
}
