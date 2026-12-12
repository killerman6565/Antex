import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { purchasingApi, stockApi, omApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Btn, Card, Field, Badge, Table, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";
import { printPo } from "@/lib/purchasingForms";

// One purchase order: the header and lines (editable until it is received), approve, issue, receive goods (a GRV), book an ASN, print, close or cancel.
type Line = { id?: number; description: string; itemKind: string; colour: string; qtyOrdered: string; uom: string; unitPrice: string; landedExtraPerUnit: string; due: string; orderId: string };
const blank = (kind: string): Line => ({ description: "", itemKind: kind === "trim" ? "trim" : "fabric", colour: "", qtyOrdered: "", uom: kind === "trim" ? "each" : "m", unitPrice: "", landedExtraPerUnit: "", due: "", orderId: "" });

export default function PoPage({ id }: { id: string }) {
  const [, go] = useLocation();
  const isNew = id === "new";
  const po = useLoad(() => (isNew ? Promise.resolve(null) : purchasingApi<any>("/pos/" + id)), [id]);
  const vendors = useLoad(() => purchasingApi<any[]>("/vendors"));
  const items = useLoad(() => stockApi<any[]>("/items?active=true"));
  const jobs = useLoad(() => omApi<any[]>("/orders?scope=recent"));
  const [h, setH] = useState({ kind: "material", vendorId: "", due: "", extDue: "", ship: "", terms: "", notes: "", warehouseId: "MAIN", orderId: "" });
  const [lines, setLines] = useState<Line[]>([blank("material")]);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const p = po.data;
  useEffect(() => {
    if (!p) return;
    setH({ kind: p.kind, vendorId: p.vendorId, due: p.due || "", extDue: p.extDue || "", ship: p.ship || "", terms: p.terms || "", notes: p.notes || "", warehouseId: p.warehouseId, orderId: p.orderId ? String(p.orderId) : "" });
    setLines(p.lines.map((l: any) => ({ id: l.id, description: l.description, itemKind: l.itemKind, colour: l.colour, qtyOrdered: String(l.qtyOrdered), uom: l.uom, unitPrice: String(l.unitPrice), landedExtraPerUnit: l.landedExtraPerUnit ? String(l.landedExtraPerUnit) : "", due: l.due || "", orderId: l.orderId ? String(l.orderId) : "" })));
  }, [p && p.id, p && p.revision, p && p.status]);
  const status = p ? p.status : "new";
  const editable = isNew || ["not_approved", "issued", "part_received"].includes(status);
  const locked = !editable;
  const num = (s: string) => (s === "" ? 0 : Number(s));
  const totals = useMemo(() => {
    const goods = lines.reduce((a, l) => a + num(l.qtyOrdered) * num(l.unitPrice), 0), landed = lines.reduce((a, l) => a + num(l.qtyOrdered) * num(l.landedExtraPerUnit), 0);
    const vat = (goods + landed) * 0.15; return { goods, landed, vat, total: goods + landed + vat };
  }, [lines]);
  const setL = (i: number, k: keyof Line, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const body = () => ({
    ...h, orderId: h.orderId ? Number(h.orderId) : null, due: h.due || "", extDue: h.extDue || "", ship: h.ship || "",
    lines: lines.filter((l) => l.description.trim()).map((l) => ({ id: l.id, description: l.description, itemKind: l.itemKind, colour: l.colour, qtyOrdered: Number(l.qtyOrdered), uom: l.uom, unitPrice: Number(l.unitPrice || 0), landedExtraPerUnit: Number(l.landedExtraPerUnit || 0), due: l.due || "", orderId: l.orderId ? Number(l.orderId) : null })),
  });
  const act = async (fn: () => Promise<any>, msg: string, after?: (r: any) => void) => {
    setErr(""); setOk("");
    try { const r = await fn(); setOk(msg); if (after) after(r); else po.reload(); } catch (e: any) { setErr(e.message); }
  };
  const save = () => act(() => (isNew ? purchasingApi("/pos", send("POST", body())) : purchasingApi("/pos/" + id, send("PUT", { ...body(), revisionReason: reason }))), "Saved.", (r) => { if (isNew) go("/pos/" + r.id); else po.reload(); });
  const [reason, setReason] = useState("");

  // receiving
  const [rc, setRc] = useState<Record<string, { qty: string; rolls: string; lot: string }>>({}); const [dn, setDn] = useState(""); const [by, setBy] = useState(""); const [showRc, setShowRc] = useState(false);
  const setRcf = (id: number, k: "qty" | "rolls" | "lot", v: string) => setRc((cur) => ({ ...cur, [id]: { ...(cur[id] || { qty: "", rolls: "", lot: "" }), [k]: v } }));
  const outstanding = (l: any) => Math.max(0, Math.round((l.qtyOrdered - l.qtyReceived) * 1000) / 1000);
  const receive = () => act(async () => {
    const ls = p.lines.map((l: any) => ({ lineId: l.id, qty: Number((rc[l.id] || { qty: "" }).qty || 0), rolls: Number((rc[l.id] || {}).rolls || 1), lot: (rc[l.id] || {}).lot || "" })).filter((x: any) => x.qty > 0);
    return purchasingApi("/pos/" + id + "/receive", send("POST", { dn, receivedBy: by, lines: ls }));
  }, "Goods received.", (r) => { setOk("Goods received on " + r.grvNo + ". " + r.received.map((m: any) => m.itemName + " " + m.qty + (m.rolls ? " (" + m.rolls.length + " roll" + (m.rolls.length > 1 ? "s" : "") + ")" : "")).join("; ")); setShowRc(false); setRc({}); po.reload(); });
  // ASN
  const [asn, setAsn] = useState({ eta: "", etd: "", vessel: "", bay: "", open: false });

  if (!isNew && po.err) return <div className="p-6"><Notice>{po.err}</Notice><Link href="/" className="text-primary underline">Back to purchase orders</Link></div>;
  if (!isNew && !p) return <div className="p-6 text-sm text-gray-500">Loading...</div>;
  const itemNames = (items.data || []).map((i: any) => i.name);
  return (
    <div className="p-4 md:p-6">
      <PageHead title={isNew ? "New purchase order" : p.poNo + (p.revision ? " (revision " + p.revision + ")" : "")} sub={isNew ? "Choose a vendor and add the lines." : p.vendorName + " · " + (p.kind === "product" ? "production order" : p.kind)}>
        {!isNew && <Badge value={p.status} />}
        {!isNew && <Btn kind="plain" onClick={() => printPo(p)}>Print</Btn>}
      </PageHead>
      <Notice>{err}</Notice><Notice kind="ok">{ok}</Notice>
      {!isNew && (
        <div className="mb-3 flex flex-wrap gap-2" data-testid="po-actions">
          {status === "not_approved" && !p.approvedAt && <Btn onClick={() => act(() => purchasingApi("/pos/" + id + "/approve", send("POST", {})), "Approved.")}>Approve</Btn>}
          {status === "not_approved" && p.approvedAt && <Btn onClick={() => act(() => purchasingApi("/pos/" + id + "/issue", send("POST", {})), "Issued to the vendor.", (r: any) => { if (r && r.warnings && r.warnings.length) setOk("Issued to the vendor. Note: " + r.warnings.join(" ")); po.reload(); })}>Issue to vendor</Btn>}
          {["issued", "part_received"].includes(status) && <Btn onClick={() => setShowRc(!showRc)}>Receive goods</Btn>}
          {["issued", "part_received"].includes(status) && p.lines.some((l: any) => l.itemKind === "fabric" && outstanding(l) > 0) && <Btn kind="plain" onClick={() => setAsn({ ...asn, open: !asn.open })}>Book delivery (ASN)</Btn>}
          {["issued", "part_received", "received"].includes(status) && <Btn kind="plain" onClick={() => act(() => purchasingApi("/pos/" + id + "/close", send("POST", {})), "Closed.")}>Close</Btn>}
          {!["received", "closed", "cancelled"].includes(status) && !p.lines.some((l: any) => l.qtyReceived > 0) && <Btn kind="danger" onClick={() => { const r = window.prompt("Why is this order cancelled?"); if (r !== null) act(() => purchasingApi("/pos/" + id + "/cancel", send("POST", { reason: r })), "Cancelled."); }}>Cancel order</Btn>}
          {status === "not_approved" && <Btn kind="danger" onClick={() => { if (window.confirm("Delete this purchase order?")) act(() => purchasingApi("/pos/" + id, send("DELETE")), "Deleted.", () => go("/")); }}>Delete</Btn>}
          {p.approvedBy && <span className="self-center text-xs text-gray-500">Approved by {p.approvedBy}</span>}
        </div>
      )}
      {asn.open && (
        <Card title="Book a delivery against this order" className="mb-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Field label="ETA"><input aria-label="ETA" type="date" className={inputCls} value={asn.eta} onChange={(e) => setAsn({ ...asn, eta: e.target.value })} /></Field>
            <Field label="ETD"><input aria-label="ETD" type="date" className={inputCls} value={asn.etd} onChange={(e) => setAsn({ ...asn, etd: e.target.value })} /></Field>
            <Field label="Vessel or carrier"><input aria-label="Vessel" className={inputCls} value={asn.vessel} onChange={(e) => setAsn({ ...asn, vessel: e.target.value })} /></Field>
            <Field label="Bay"><input aria-label="Bay" className={inputCls} value={asn.bay} onChange={(e) => setAsn({ ...asn, bay: e.target.value })} /></Field>
          </div>
          <div className="mt-3"><Btn onClick={() => act(() => purchasingApi("/pos/" + id + "/asn", send("POST", asn)), "Delivery booked.", () => { setAsn({ eta: "", etd: "", vessel: "", bay: "", open: false }); po.reload(); })}>Book</Btn></div>
        </Card>
      )}
      {showRc && p && (
        <Card title="Receive goods (GRV)" className="mb-3">
          <div className="mb-2 grid grid-cols-2 gap-3 md:grid-cols-4"><Field label="Delivery note"><input aria-label="Delivery note" className={inputCls} value={dn} onChange={(e) => setDn(e.target.value)} /></Field><Field label="Received by"><input aria-label="Received by" className={inputCls} value={by} onChange={(e) => setBy(e.target.value)} /></Field></div>
          <Table head={["Item", "Ordered", "Received", "Outstanding", "Receive now", "Rolls", "Lot or batch"]}>
            {p.lines.filter((l: any) => outstanding(l) > 0).map((l: any) => (
              <tr key={l.id} className="border-t border-gray-100">
                <td className="p-2">{l.description}</td><td className="p-2 tabular-nums">{l.qtyOrdered}</td><td className="p-2 tabular-nums">{l.qtyReceived}</td><td className="p-2 tabular-nums">{outstanding(l)}</td>
                <td className="p-2"><input aria-label={"Receive " + l.description} type="number" min={0} className={inputCls + " !w-24"} value={(rc[l.id] || {}).qty || ""} onChange={(e) => setRcf(l.id, "qty", e.target.value)} /></td>
                <td className="p-2">{l.itemKind === "fabric" && <input aria-label={"Rolls " + l.description} type="number" min={1} className={inputCls + " !w-20"} value={(rc[l.id] || {}).rolls || ""} onChange={(e) => setRcf(l.id, "rolls", e.target.value)} />}</td>
                <td className="p-2"><input aria-label={"Lot " + l.description} className={inputCls + " !w-32"} value={(rc[l.id] || {}).lot || ""} onChange={(e) => setRcf(l.id, "lot", e.target.value)} /></td>
              </tr>
            ))}
          </Table>
          <div className="mt-3 flex items-center gap-2"><Btn onClick={receive}>Save goods received</Btn><span className="text-xs text-gray-500">Fabric becomes rolls with their own roll IDs; trims become a lot with a barcode. Both are priced at the order price plus landed extras.</span></div>
        </Card>
      )}
      <Card title="Order details" className="mb-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Vendor"><select aria-label="Vendor" disabled={!isNew} className={inputCls} value={h.vendorId} onChange={(e) => setH({ ...h, vendorId: e.target.value })}><option value="">Choose</option>{(vendors.data || []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
          <Field label="Kind"><select aria-label="Kind" disabled={!isNew} className={inputCls} value={h.kind} onChange={(e) => { const k = e.target.value; setH({ ...h, kind: k, warehouseId: k === "trim" ? "TRIM" : "MAIN" }); setLines((ls) => ls.map((l) => (l.description || l.id ? l : blank(k)))); }}><option value="material">Fabric and materials</option><option value="trim">Trims</option><option value="product">Production (PPO)</option><option value="service">Service</option></select></Field>
          <Field label="Job (optional)"><select aria-label="Job" disabled={locked} className={inputCls} value={h.orderId} onChange={(e) => setH({ ...h, orderId: e.target.value })}><option value="">None</option>{(jobs.data || []).filter((o: any) => o.status !== "Dispatched" && o.status !== "Cancelled").map((o: any) => <option key={o.id} value={o.id}>{o.orderNo} · {o.client}</option>)}</select></Field>
          <Field label="Delivery due"><input aria-label="Due" type="date" disabled={locked} className={inputCls} value={h.due} onChange={(e) => setH({ ...h, due: e.target.value })} /></Field>
          <Field label="Extended due"><input type="date" disabled={locked} className={inputCls} value={h.extDue} onChange={(e) => setH({ ...h, extDue: e.target.value })} /></Field>
          <Field label="Ship date"><input type="date" disabled={locked} className={inputCls} value={h.ship} onChange={(e) => setH({ ...h, ship: e.target.value })} /></Field>
          <Field label="Terms"><input disabled={locked} className={inputCls} value={h.terms} onChange={(e) => setH({ ...h, terms: e.target.value })} /></Field>
          <Field label="Notes"><input disabled={locked} className={inputCls} value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} /></Field>
        </div>
      </Card>
      <datalist id="item-names">{itemNames.map((n: string) => <option key={n} value={n} />)}</datalist>
      <Table head={["#", "Item or description", "Kind", "Colour", "Quantity", "Unit", "Price", "Landed extra", "Due", "Received", ""]}>
        {lines.map((l, i) => {
          const rec = p && l.id ? (p.lines.find((x: any) => x.id === l.id) || {}).qtyReceived || 0 : 0;
          return (
            <tr key={i} className="border-t border-gray-100" data-testid="po-line">
              <td className="p-1 text-center">{i + 1}</td>
              <td className="p-1"><input aria-label={"Description " + (i + 1)} list="item-names" disabled={locked || rec > 0} className={inputCls} value={l.description} onChange={(e) => setL(i, "description", e.target.value)} /></td>
              <td className="p-1"><select aria-label={"Item kind " + (i + 1)} disabled={locked || !!l.id} className={inputCls + " !w-24"} value={l.itemKind} onChange={(e) => setL(i, "itemKind", e.target.value)}>{["fabric", "trim", "packaging", "service", "spare"].map((k) => <option key={k}>{k}</option>)}</select></td>
              <td className="p-1"><input disabled={locked} className={inputCls + " !w-24"} value={l.colour} onChange={(e) => setL(i, "colour", e.target.value)} /></td>
              <td className="p-1"><input aria-label={"Quantity " + (i + 1)} type="number" min={0} disabled={locked} className={inputCls + " !w-24"} value={l.qtyOrdered} onChange={(e) => setL(i, "qtyOrdered", e.target.value)} /></td>
              <td className="p-1"><input disabled={locked} className={inputCls + " !w-16"} value={l.uom} onChange={(e) => setL(i, "uom", e.target.value)} /></td>
              <td className="p-1"><input aria-label={"Price " + (i + 1)} type="number" min={0} step="0.01" disabled={locked} className={inputCls + " !w-24"} value={l.unitPrice} onChange={(e) => setL(i, "unitPrice", e.target.value)} /></td>
              <td className="p-1"><input type="number" min={0} step="0.01" disabled={locked} className={inputCls + " !w-24"} value={l.landedExtraPerUnit} onChange={(e) => setL(i, "landedExtraPerUnit", e.target.value)} /></td>
              <td className="p-1"><input type="date" disabled={locked} className={inputCls + " !w-36"} value={l.due} onChange={(e) => setL(i, "due", e.target.value)} /></td>
              <td className="p-1 text-center tabular-nums">{rec || ""}</td>
              <td className="p-1">{!locked && rec === 0 && lines.length > 1 && <button className="text-xs text-red-700 underline" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button>}</td>
            </tr>
          );
        })}
      </Table>
      {!locked && <div className="mt-2"><Btn kind="plain" onClick={() => setLines([...lines, blank(h.kind)])}>Add a line</Btn></div>}
      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="text-sm">
          {!locked && !isNew && ["issued", "part_received"].includes(status) && <Field label="Reason for this change (kept as a revision)"><input aria-label="Revision reason" className={inputCls + " !w-80"} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
          {!locked && <div className="mt-2"><Btn onClick={save} disabled={!h.vendorId && isNew}>{isNew ? "Create purchase order" : "Save changes"}</Btn></div>}
        </div>
        <table className="text-sm" data-testid="po-totals"><tbody>
          <tr><td className="pr-6 text-gray-500">Goods</td><td className="text-right tabular-nums">{fmtMoney(totals.goods)}</td></tr>
          <tr><td className="pr-6 text-gray-500">Landed extras</td><td className="text-right tabular-nums">{fmtMoney(totals.landed)}</td></tr>
          <tr><td className="pr-6 text-gray-500">VAT 15%</td><td className="text-right tabular-nums">{fmtMoney(totals.vat)}</td></tr>
          <tr className="font-semibold"><td className="pr-6">Total</td><td className="text-right tabular-nums">{fmtMoney(totals.total)}</td></tr>
        </tbody></table>
      </div>
      {!isNew && p.receipts.length > 0 && <div className="mt-5"><h2 className="mb-1 text-sm font-semibold">Goods received</h2><Table head={["GRV", "Date", "Delivery note", "Received by", "Kind"]}>{p.receipts.map((r: any) => <tr key={r.id} className="border-t border-gray-100"><td className="p-2 font-medium">{r.grv_no}</td><td className="p-2">{r.date_text}</td><td className="p-2">{r.dn}</td><td className="p-2">{r.received_by}</td><td className="p-2">{r.kind}</td></tr>)}</Table></div>}
      {!isNew && p.asns.length > 0 && <div className="mt-5"><h2 className="mb-1 text-sm font-semibold">Deliveries booked</h2><Table head={["Ref", "Booked for", "Bay", "Vessel", "ETA", "Status"]}>{p.asns.map((a: any) => <tr key={a.id} className="border-t border-gray-100"><td className="p-2 font-medium">{a.ref}</td><td className="p-2">{fmtDate(a.booked_for)}</td><td className="p-2">{a.bay}</td><td className="p-2">{a.vessel}</td><td className="p-2">{fmtDate(a.eta)}</td><td className="p-2">{a.status}</td></tr>)}</Table></div>}
      {!isNew && p.revisions.length > 0 && <div className="mt-5"><h2 className="mb-1 text-sm font-semibold">Revisions</h2><Table head={["Revision", "When", "By", "Reason", "Due before"]}>{p.revisions.map((r: any) => <tr key={r.revision} className="border-t border-gray-100"><td className="p-2">{r.revision}</td><td className="p-2">{String(r.at).slice(0, 10)}</td><td className="p-2">{r.by}</td><td className="p-2">{r.reason}</td><td className="p-2">{fmtDate(r.due)}</td></tr>)}</Table></div>}
    </div>
  );
}
