import { poText } from "@workspace/production-calc/antex";
import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { useConfirm } from "@/components/confirm";
import { Btn, Notice, Table, useLoad, inputCls } from "@/components/erp";
import { axApi, send, fmtM, useQueryParam } from "../shared";
import { printDeliveryNote, type DispatchDoc } from "../labels";
import Sign from "./Sign";

type Ord = { id: number; no: string; customer: string; po: string; due: string | null; orderedM: number; readyM: number; dispatchedM: number };
type Line = { lineId: number; lineNo: number; productCode: string; productName: string; customerCode: string; orderedM: number; readyM: number; dispatchedM: number; packedM: number; stillToLoadM: number; stillToMakeM: number; shortM: number };
type U = { id: number; label: string; kind: string; productCode: string; metres: number; lineId: number | null; status: string; location: string; held: string | null };
type Load = { order: { id: number; no: string; customer: string; po: string; due: string | null }; orderHold: string | null; lines: Line[]; units: U[] };

// Dispatch against an order (Advanced): the lines with ordered, sent, waiting to go and still to make; tick or scan what goes on the truck; part deliveries are fine.
export default function OrderLoad({ onDone }: { onDone: () => void }) {
  const [orderId, setOrderId] = useQueryParam("order"); const [cust, setCust] = useState("");
  const list = useLoad<Ord[]>(() => axApi("/dispatch/ready-orders?customer=" + encodeURIComponent(cust)), [cust]);
  const custs = useLoad<{ name: string }[]>(() => axApi("/customers?limit=300"), []);
  return (
    <div className="mb-6 rounded-lg border-2 border-primary/40 bg-white p-3">
      <h2 className="mb-1 text-xl font-display font-semibold">Despatch against an order</h2>
      {!orderId ? (
        <>
          <p className="mb-2 text-sm text-gray-600">Pick an order to see what is packed, what is still to make and what goes on the truck. Orders with packed stock are listed first.</p>
          <label className="text-sm">Customer (optional)<select className={inputCls + " mt-0.5 max-w-xs"} value={cust} onChange={(e) => setCust(e.target.value)}><option value="">All customers</option>{(Array.isArray(custs.data) ? custs.data : (custs.data as any)?.rows || []).map((c: any) => <option key={c.name}>{c.name}</option>)}</select></label>
          <Notice>{list.err}</Notice>
          <Table head={["Order", "Customer", "Due", "Ordered", "Packed, waiting", "Sent", ""]} empty={list.data ? "No orders with packed stock." : "Loading..."}>
            {(list.data || []).map((o) => <tr key={o.id} className="border-t border-gray-100"><td className="p-2 font-medium">{o.no}{o.po ? <div className="text-xs font-normal text-gray-500">{poText(o.po)}</div> : null}</td><td className="p-2">{o.customer}</td><td className="p-2">{o.due || ""}</td><td className="p-2">{fmtM(o.orderedM)}</td><td className="p-2">{fmtM(o.readyM)}</td><td className="p-2">{fmtM(o.dispatchedM)}</td><td className="p-2"><Btn kind="plain" onClick={() => setOrderId(String(o.id))}>Load this order</Btn></td></tr>)}
          </Table>
        </>
      ) : <Loader id={orderId} back={() => setOrderId("")} onDone={onDone} />}
    </div>
  );
}

function Loader({ id, back, onDone }: { id: string; back: () => void; onDone: () => void }) {
  const { ask: sure, dialog } = useConfirm();
  const d = useLoad<Load>(() => axApi("/dispatch/order/" + id), [id]);
  const [ticked, setTicked] = useState<Set<number>>(new Set()); const [scan, setScan] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ mode: "delivery", address: "", courier: "", vehicle: "", driver: "", waybill: "", note: "" });
  const [made, setMade] = useState<(DispatchDoc & { id: number }) | null>(null);
  useEffect(() => { setTicked(new Set()); }, [id]);
  const data = d.data;
  const chosen = useMemo(() => (data?.units || []).filter((u) => ticked.has(u.id)), [data, ticked]);
  const perLine = useMemo(() => { const m = new Map<number, number>(); for (const u of chosen) { /* a box counts for the first line of its product (its pieces are not listed one by one) */ const id = u.lineId || (u.kind === "box" ? data?.lines.find((l) => l.productCode === u.productCode)?.lineId : undefined); if (id) m.set(id, (m.get(id) || 0) + u.metres); } return m; }, [chosen, data]);
  const toggle = (u: U) => { if (u.held) { setErr(u.label + " is on quality hold: " + u.held); return; } setErr(""); setTicked((s) => { const n = new Set(s); if (n.has(u.id)) n.delete(u.id); else n.add(u.id); return n; }); };
  const doScan = () => {
    const code = scan.trim().toUpperCase(); setScan(""); if (!code || !data) return;
    const u = data.units.find((x) => x.label.toUpperCase() === code);
    if (!u) { setErr(code + " is not packed for this order (it may be for another order, inside a box, or already sent)."); return; }
    if (u.held) { setErr(u.label + " is on quality hold: " + u.held + ". It cannot be loaded."); return; }
    setErr(""); setTicked((s) => new Set(s).add(u.id));
  };
  const make = async (confirm = false) => {
    if (!data) return; setBusy(true); setErr("");
    try {
      const r = await axApi<{ id: number }>("/dispatch", send("POST", { orderId: data.order.id, unitIds: chosen.map((u) => u.id), ...f, confirm }));
      const doc = await axApi<DispatchDoc & { id: number }>("/dispatch/" + r.id); setMade(doc); setTicked(new Set()); d.reload(); onDone();
      if (!printDeliveryNote(doc)) setErr("The delivery note was saved but did not print (a pop-up was blocked). Press Print delivery note.");
    } catch (e: any) {
      if (e.body?.needsConfirm && await sure({ title: "Continue?", body: e.message, confirm: "Go ahead", cancel: "Stop" })) { setBusy(false); void make(true); return; }
      setErr(e.message);
    } finally { setBusy(false); }
  };
  if (d.err) return <div><Notice>{d.err}</Notice><Btn kind="plain" onClick={back}>Choose another order</Btn></div>;
  if (!data) return <p className="text-sm text-gray-500">Loading...</p>;
  return (
    <div>
      {dialog}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><div><b>{data.order.no}</b> for {data.order.customer}{data.order.po ? ", " + poText(data.order.po) : ""}{data.order.due ? ", due " + data.order.due : ""}</div><div className="flex gap-2"><Link href={"/orders/" + data.order.id} className="rounded border border-gray-300 px-3 py-2 text-sm">Open the order</Link><Btn kind="plain" onClick={back}>Choose another order</Btn></div></div>
      {data.orderHold ? <div role="alert" className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-900">This order is on quality hold: {data.orderHold}. Nothing can be loaded until a supervisor releases it.</div> : null}
      <Notice>{err}</Notice>
      <Table head={["Line", "Product", "Ordered", "Packed", "Already sent", "Waiting to go", "On this load", "Short after load", "Still to make"]} empty="No lines.">
        {data.lines.map((l) => {
          const load = perLine.get(l.lineId) || 0; const short = l.orderedM - l.dispatchedM - load; const over = short < -0.5 - l.orderedM * 0.02;
          return <tr key={l.lineId} className="border-t border-gray-100"><td className="p-2">{l.lineNo}</td><td className="p-2">{l.productCode}{l.customerCode ? <span className="text-xs text-blue-800"> (their code {l.customerCode})</span> : null}<div className="text-xs text-gray-500">{l.productName}</div></td><td className="p-2">{fmtM(l.orderedM)}</td><td className="p-2">{fmtM(l.packedM)}</td><td className="p-2">{fmtM(l.dispatchedM)}</td><td className="p-2">{fmtM(l.readyM)}</td><td className="p-2 font-medium">{fmtM(load)}</td>
            <td className={"p-2 " + (over ? "font-bold text-red-700" : short > 0.5 ? "font-medium text-amber-800" : "text-green-800")}>{over ? fmtM(-short) + " over" : short > 0.5 ? fmtM(short) + " short" : "complete"}</td><td className="p-2">{l.stillToMakeM > 0.5 ? fmtM(l.stillToMakeM) : "none"}</td></tr>;
        })}
      </Table>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div>
          <label htmlFor="ol-scan" className="mb-1 block text-xs font-medium text-gray-500">Scan or type a label to put it on the load</label>
          <div className="mb-2 flex gap-2"><input id="ol-scan" className={inputCls + " h-12 text-lg"} placeholder="AX-000123" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") doScan(); }} /><Btn className="min-h-[48px]" onClick={doScan}>Add</Btn></div>
          <div className="mb-1 flex items-center justify-between"><b className="text-sm">Packed and waiting ({data.units.length})</b>{data.units.some((u) => !u.held) ? <Btn kind="plain" onClick={() => setTicked(new Set(data.units.filter((u) => !u.held).map((u) => u.id)))}>Tick everything free</Btn> : null}</div>
          <ul className="max-h-72 space-y-1 overflow-auto">
            {data.units.map((u) => <li key={u.id}><label className={"flex min-h-[48px] cursor-pointer items-center gap-2 rounded border px-3 " + (u.held ? "border-red-300 bg-red-50" : ticked.has(u.id) ? "border-primary bg-green-50" : "border-gray-200")}><input type="checkbox" className="h-5 w-5" checked={ticked.has(u.id)} disabled={!!u.held} onChange={() => toggle(u)} /><span className="flex-1"><b className="font-mono">{u.label}</b>{u.kind === "box" ? <span className="ml-1 rounded bg-gray-100 px-1 text-xs">Box</span> : null} {u.productCode} <span className="text-gray-600">{fmtM(u.metres)}</span>{u.held ? <span className="block text-xs font-medium text-red-800">On quality hold: {u.held}</span> : null}</span></label></li>)}
            {!data.units.length ? <li className="text-sm text-gray-500">Nothing is packed for this order yet.</li> : null}
          </ul>
        </div>
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Collection or delivery">{[["delivery", "We deliver"], ["collection", "Customer collects"]].map(([k, n]) => <button key={k} type="button" aria-pressed={f.mode === k} className={"min-h-[44px] pointer-coarse:min-h-12 rounded border-2 px-3 text-sm font-semibold " + (f.mode === k ? "border-primary bg-primary text-white" : "border-gray-300")} onClick={() => setF({ ...f, mode: k })}>{n}</button>)}</div>
          {f.mode === "delivery" ? <div><label htmlFor="ol-addr" className="mb-0.5 block text-xs text-gray-500">Delivery address</label><input id="ol-addr" className={inputCls + " h-10"} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div> : null}
          <div className="grid gap-2 sm:grid-cols-2">{([["courier", "Courier"], ["waybill", "Waybill"], ["vehicle", f.mode === "collection" ? "Collecting vehicle" : "Vehicle"], ["driver", f.mode === "collection" ? "Collected by (name)" : "Driver"]] as [keyof typeof f, string][]).map(([k, n]) => <div key={k}><label htmlFor={"ol-" + k} className="mb-0.5 block text-xs text-gray-500">{n}</label><input id={"ol-" + k} className={inputCls + " h-10"} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}</div>
          <div><label htmlFor="ol-note" className="mb-0.5 block text-xs text-gray-500">Note</label><input id="ol-note" className={inputCls + " h-10"} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
          <Btn className="h-14 w-full text-lg" disabled={busy || !chosen.length || !!data.orderHold} onClick={() => void make()}>{busy ? "Making the note..." : "Make delivery note for " + chosen.length + " item" + (chosen.length === 1 ? "" : "s") + " and print"}</Btn>
          <p className="text-xs text-gray-500">Sending less than ordered is a part delivery: the rest stays on the order and the delivery note shows what is still short.</p>
        </div>
      </div>
      {made ? (
        <div className="mt-3 space-y-2"><div className="rounded-lg border-2 border-green-300 bg-green-50 p-3" role="status"><b>Delivery note {made.no} made.</b> <Btn kind="plain" onClick={() => printDeliveryNote(made)}>Print delivery note</Btn> <Link href={"/dispatch/" + made.id} className="text-sm text-primary underline">Open it</Link></div>
          <Sign dispatchId={made.id} onSaved={() => setMade(null)} /></div>
      ) : null}
    </div>
  );
}
