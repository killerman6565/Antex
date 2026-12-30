import { poText } from "@workspace/production-calc/antex";
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { PageHead, Btn, Notice, Field, inputCls, useLoad } from "@/components/erp";
import { useConfirm } from "@/components/confirm";
import { axApi, send, fmtNum } from "../shared";
import { printDeliveryNote, type DispatchDoc } from "../labels";
import type { PlacesData } from "../masters/places";

// The agent's own despatch note, typed from their paper: customer, their number, the day it left, then product and quantity.
// Tab moves along a line; Enter on a quantity starts the next line. Saving takes the quantity off that place's balance.
type Row = { productCode: string; qty: string };
type Order = { id: number; no: string; po: string; orderedM: number; dispatchedM: number };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
const blank = (): Row => ({ productCode: "", qty: "" });
const num = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

export default function AgentNote() {
  const { ask, dialog } = useConfirm();
  const places = useLoad<PlacesData>(() => axApi("/places"), []);
  const others = (places.data?.places || []).filter((p) => p.mode === "quantity" && p.active);
  const [place, setPlace] = useState("");
  const key = place || others[0]?.key || "";
  const name = others.find((p) => p.key === key)?.name || "the agent";
  const [customer, setCustomer] = useState(""); const [theirRef, setRef] = useState(""); const [leftOn, setLeftOn] = useState(today());
  const [orderId, setOrderId] = useState(""); const [note, setNote] = useState("");
  const [rows, setRows] = useState<Row[]>([blank()]);
  const [custs, setCusts] = useState<string[]>([]); const [orders, setOrders] = useState<Order[]>([]);
  const [err, setErr] = useState(""); const [dupe, setDupe] = useState<number | null>(null); const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<(DispatchDoc & { id: number }) | null>(null);
  const codeRefs = useRef<(HTMLInputElement | null)[]>([]); const custRef = useRef<HTMLInputElement>(null);
  const focusRow = useRef<number | null>(null);

  useEffect(() => { const t = setTimeout(() => axApi<{ name: string }[]>("/customers?limit=12&q=" + encodeURIComponent(customer.trim())).then((r) => setCusts(r.map((c) => c.name))).catch(() => {}), 200); return () => clearTimeout(t); }, [customer]);
  useEffect(() => {
    setOrders([]); setOrderId("");
    if (!customer.trim()) return;
    let live = true;
    const t = setTimeout(() => axApi<Order[]>("/dispatch/ready-orders?customer=" + encodeURIComponent(customer.trim())).then((r) => { if (live) setOrders(r.filter((o) => o.dispatchedM < o.orderedM)); }).catch(() => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [customer]);
  useEffect(() => { if (focusRow.current !== null) { codeRefs.current[focusRow.current]?.focus(); focusRow.current = null; } }, [rows.length]);

  const held = new Map((places.data?.stock || []).filter((s) => s.warehouse === key).map((s) => [s.productCode.toUpperCase(), s]));
  const set = (i: number, patch: Partial<Row>) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const next = (i: number) => { focusRow.current = i + 1; setRows((r) => (r.length > i + 1 ? r : [...r, blank()])); codeRefs.current[i + 1]?.focus(); };
  const filled = rows.filter((r) => r.productCode.trim() || r.qty.trim());

  const save = async (confirm = false): Promise<void> => {
    setBusy(true); setErr(""); setDupe(null); setSaved(null);
    try {
      const r = await axApi<{ id: number }>("/places/" + key + "/notes", send("POST", { customer: customer.trim(), theirRef: theirRef.trim(), leftOn, orderId: orderId || undefined, note, confirm, lines: filled.map((x) => ({ productCode: x.productCode.trim(), qty: num(x.qty) })) }));
      const d = await axApi<DispatchDoc & { id: number }>("/dispatch/" + r.id);
      setSaved(d); setRef(""); setNote(""); setRows([blank()]); setOrderId(""); setCustomer(""); places.reload(); custRef.current?.focus();
      if (!printDeliveryNote(d)) setErr("The note was saved but did not print (a pop-up was blocked). Press Print below.");
    } catch (e: any) {
      if (e.body?.needsConfirm) {
        setBusy(false);
        if (await ask({ title: "Save it anyway?", body: e.message, confirm: "Save it", cancel: "Let me check" })) await save(true);
        return;
      }
      setErr(e.message || "Could not save"); setDupe(e.body?.existingId || null);
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHead title="Agent note" sub={"Type " + name + "'s despatch note. It takes the quantity off " + name + "'s balance."}>
        <Link href="/dispatch" className="inline-flex min-h-[40px] pointer-coarse:min-h-12 items-center rounded border border-gray-300 bg-white px-3 text-sm font-medium hover:bg-gray-50">&larr; All notes</Link>
      </PageHead>
      {dialog}
      <Notice>{err || places.err}</Notice>
      {dupe ? <p className="mb-3 text-sm"><Link href={"/dispatch/" + dupe} className="font-semibold text-primary underline">Open the note already typed</Link></p> : null}
      {saved ? (
        <div className="mb-3 rounded-lg border-2 border-green-300 bg-green-50 p-3" role="status">
          <div className="font-semibold text-green-900">Saved as {saved.no} for {saved.customer}.</div>
          <div className="mt-2 flex flex-wrap gap-2"><Btn className="min-h-[44px]" onClick={() => printDeliveryNote(saved)}>Print</Btn><Link href={"/dispatch/" + saved.id} className="inline-flex min-h-[44px] items-center rounded-md border border-gray-300 bg-white px-3 text-sm font-medium">Open it</Link></div>
        </div>
      ) : null}
      {places.data && !others.length ? <p className="text-sm text-gray-600">No stock place is kept by quantity. Add one under Settings, Stock places.</p> : null}
      {others.length ? (
        <form className="max-w-3xl space-y-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {others.length > 1 ? <Field label="Stock place"><select className={inputCls} value={key} onChange={(e) => setPlace(e.target.value)}>{others.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select></Field> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Customer"><input ref={custRef} className={inputCls} list="an-customers" value={customer} autoFocus autoComplete="off" onChange={(e) => setCustomer(e.target.value)} /></Field>
            <Field label="Their note number"><input className={inputCls} value={theirRef} maxLength={40} autoComplete="off" onChange={(e) => setRef(e.target.value)} /></Field>
            <Field label="Day it left"><input type="date" className={inputCls} value={leftOn} max={today()} onChange={(e) => setLeftOn(e.target.value)} /></Field>
          </div>
          <datalist id="an-customers">{custs.map((c) => <option key={c} value={c} />)}</datalist>
          {orders.length ? <Field label="For an order (leave empty if it came off the shelf)"><select className={inputCls} value={orderId} onChange={(e) => setOrderId(e.target.value)}><option value="">Not for an order</option>{orders.map((o) => <option key={o.id} value={o.id}>{o.no}{o.po ? ", " + poText(o.po) : ""}: {fmtNum(o.orderedM - o.dispatchedM)} m still to send</option>)}</select></Field> : null}
          <datalist id="an-products">{[...held.values()].map((s) => <option key={s.productCode} value={s.productCode}>{fmtNum(s.pieceLenCm ? Math.round((s.qty * 100) / s.pieceLenCm) : s.qty)} {s.pieceLenCm ? "pieces" : s.unit}</option>)}</datalist>
          <div>
            <div className="mb-1 text-xs font-medium text-gray-500">Products and quantities (Enter on a quantity starts the next line)</div>
            {rows.map((r, i) => {
              const there = held.get(r.productCode.trim().toUpperCase());
              return (
                <div key={i} className="mb-2 flex flex-wrap items-center gap-2">
                  <input ref={(el) => { codeRefs.current[i] = el; }} aria-label={"Product on line " + (i + 1)} className={inputCls + " !w-full sm:!w-72"} list="an-products" placeholder="Product code" autoComplete="off" value={r.productCode} onChange={(e) => set(i, { productCode: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
                  <input aria-label={"Quantity on line " + (i + 1)} className={inputCls + " !w-28 text-right"} inputMode="decimal" placeholder="Quantity" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); next(i); } }} />
                  <span className="w-40 text-xs text-gray-500">{there ? fmtNum(there.pieceLenCm ? Math.round((there.qty * 100) / there.pieceLenCm) : there.qty) + " " + (there.pieceLenCm ? "pieces" : there.unit) + " at " + name : r.productCode.trim() ? "none at " + name : ""}</span>
                  {rows.length > 1 ? <button type="button" tabIndex={-1} aria-label={"Remove line " + (i + 1)} className="min-h-[36px] rounded border border-gray-300 px-2 text-sm text-gray-600" onClick={() => setRows((x) => x.filter((_, k) => k !== i))}>Remove</button> : null}
                </div>
              );
            })}
            <Btn type="button" kind="plain" onClick={() => next(rows.length - 1)}>Add a line</Btn>
          </div>
          <Field label="Note (optional)"><input className={inputCls} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
          <Btn type="submit" className="min-h-[44px]" disabled={busy || !customer.trim() || !theirRef.trim() || !filled.length || filled.some((x) => !x.productCode.trim() || !(num(x.qty) > 0))}>{busy ? "Saving..." : "Save the note"}</Btn>
        </form>
      ) : null}
    </div>
  );
}
