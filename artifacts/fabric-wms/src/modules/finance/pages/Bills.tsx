import { useState } from "react";
import { Link } from "wouter";
import { financeApi, purchasingApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";

// Bills in. Capture the supplier's invoice; the screen checks each line against what was received and the price on the order (or, for a contractor, against the
// garments returned and the agreed rate). Within tolerance it is matched; outside it is held as disputed with the reason.
type L = { description: string; poLineId: number | null; cmtOpId: number | null; qty: string; unitPrice: string; vatCode: string; hint: string; allocKind?: string; meterId?: string; usage?: string; periodStart?: string; periodEnd?: string; stream?: string };

export default function Bills() {
  const [fl, setFl] = useState({ status: "", q: "" });
  const qs = new URLSearchParams({ direction: "in", ...Object.fromEntries(Object.entries(fl).filter(([, v]) => v)) }).toString();
  const list = useLoad(() => financeApi<any[]>("/invoices?" + qs), [qs]);
  const lk = useLoad(() => financeApi<any>("/lookups"));
  const meters = useLoad(() => rootApi<any[]>("/utilities/meters"), []);
  const kinds = useLoad<any[]>(() => financeApi("/allocation-kinds"), []);
  const spend = useLoad(() => financeApi<any>("/allocations?months=6"), []);
  const [kind, setKind] = useState("vendor"); const [vendorId, setVendorId] = useState(""); const [ref, setRef] = useState(""); const [date, setDate] = useState(""); const [terms, setTerms] = useState("30");
  const pos = useLoad(() => (kind === "vendor" && vendorId ? purchasingApi<any[]>("/pos") : Promise.resolve([])), [kind, vendorId]);
  const ops = useLoad(() => (kind === "contractor" && vendorId ? financeApi<any[]>("/cmt/operations?vendorId=" + vendorId) : Promise.resolve([])), [kind, vendorId]);
  const [poId, setPoId] = useState(""); const po = useLoad(() => (poId ? purchasingApi<any>("/pos/" + poId) : Promise.resolve(null)), [poId]);
  const [lines, setLines] = useState<L[]>([]); const [open, setOpen] = useState(false); const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [last, setLast] = useState<any>(null);
  const vendors = (lk.data ? lk.data.vendors : []).filter((v: any) => (kind === "contractor" ? ["CMT", "outwork", "service"].includes(v.kind) : !["CMT"].includes(v.kind)));
  const set = (n: number, k: string, v: string) => setLines(lines.map((l, i) => (i === n ? { ...l, [k]: v } : l)));
  const save = async () => {
    setErr(""); setOk(""); setLast(null);
    try {
      const b = await financeApi<any>("/bills", send("POST", { kind, vendorId, supplierInvoiceNo: ref, date: date || undefined, termsDays: Number(terms), lines: lines.map((l) => ({ description: l.description, poLineId: l.poLineId, cmtOpId: l.cmtOpId, qty: Number(l.qty), unitPrice: Number(l.unitPrice), vatCode: l.vatCode, allocKind: l.allocKind || undefined, meterId: l.meterId ? Number(l.meterId) : undefined, usage: l.usage === undefined || l.usage === "" ? undefined : Number(l.usage), periodStart: l.periodStart || undefined, periodEnd: l.periodEnd || undefined, stream: l.stream || undefined })) }));
      setLast(b); setOk(b.invNo + " captured: " + (b.status === "matched" ? "matched, ready to approve." : "held as disputed.")); setLines([]); setRef(""); list.reload();
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Bills in" sub="Supplier and contractor invoices, checked against the order."><Btn onClick={() => setOpen(!open)}>{open ? "Close" : "Capture a bill"}</Btn></PageHead>
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      {last && last.status === "disputed" && <Notice>{last.disputeReason + ": " + last.disputeNote}</Notice>}
      {open && <Card title="Capture a bill" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <Field label="Kind"><select aria-label="Kind" className={inputCls} value={kind} onChange={(e) => { setKind(e.target.value); setVendorId(""); setLines([]); setPoId(""); }}><option value="vendor">Supplier (goods)</option><option value="contractor">Contractor (CMT)</option></select></Field>
          <Field label="Supplier" className="md:col-span-2"><select aria-label="Supplier" className={inputCls} value={vendorId} onChange={(e) => { setVendorId(e.target.value); setLines([]); setPoId(""); }}><option value="">Choose</option>{vendors.map((v: any) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
          <Field label="Their invoice number"><input aria-label="Supplier invoice number" className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
          <Field label="Invoice date"><input aria-label="Invoice date" type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Terms (days)"><input aria-label="Terms" type="number" min={0} className={inputCls} value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
        </div>
        {vendorId && <div className="mt-3 flex flex-wrap items-end gap-3">
          {kind === "vendor" && <><Field label="Add a line from an order" className="w-72"><select aria-label="Order" className={inputCls} value={poId} onChange={(e) => setPoId(e.target.value)}><option value="">Choose an order</option>{(pos.data || []).filter((p) => p.vendorId === vendorId && p.kind !== "product").map((p) => <option key={p.id} value={p.id}>{p.poNo} · {p.status}</option>)}</select></Field>
            {po.data && <Field label="Line" className="w-80"><select aria-label="Order line" className={inputCls} value="" onChange={(e) => { const l = po.data.lines.find((x: any) => String(x.id) === e.target.value); if (l) setLines([...lines, { description: l.description || "Goods", poLineId: l.id, cmtOpId: null, qty: String(l.qtyReceived), unitPrice: String(l.unitPrice), vatCode: "S15", hint: "received " + l.qtyReceived }]); }}><option value="">Choose a line</option>{po.data.lines.map((l: any) => <option key={l.id} value={l.id}>{l.description} (received {l.qtyReceived} at {l.unitPrice})</option>)}</select></Field>}</>}
          {kind === "contractor" && <Field label="Add a line from an operation" className="w-96"><select aria-label="Operation" className={inputCls} value="" onChange={(e) => { const o = (ops.data || []).find((x) => String(x.id) === e.target.value); if (o) setLines([...lines, { description: "CMT " + o.opNo + " " + o.orderNo, poLineId: null, cmtOpId: o.id, qty: String(o.toInvoice), unitPrice: String(o.ratePerUnit), vatCode: "S15", hint: o.toInvoice + " perfects to invoice at " + o.ratePerUnit }]); }}><option value="">Choose an operation</option>{(ops.data || []).map((o) => <option key={o.id} value={o.id}>{o.opNo} · {o.orderNo} · {o.toInvoice} to invoice</option>)}</select></Field>}
          <Btn kind="plain" onClick={() => setLines([...lines, { description: "", poLineId: null, cmtOpId: null, qty: "1", unitPrice: "", vatCode: "S15", hint: "no order: will be held unless allocated" }])}>Add a line with no order</Btn>
          <Btn kind="plain" onClick={() => setLines([...lines, { description: "", poLineId: null, cmtOpId: null, qty: "1", unitPrice: "", vatCode: "S15", hint: "", allocKind: "utility" }])}>Add a utility or overhead line</Btn>
        </div>}
        {lines.length > 0 && <div className="mt-3"><Table head={["Description", "Qty", "Price (before VAT)", "VAT", "Allocated to", ""]}>
          {lines.map((l, n) => [<tr key={n} className="border-t border-gray-100" data-testid="bill-input-line"><td className="p-2"><input aria-label={"Description " + (n + 1)} className={inputCls} value={l.description} onChange={(e) => set(n, "description", e.target.value)} /></td><td className="p-2"><input aria-label={"Qty " + (n + 1)} type="number" className={inputCls + " !w-24"} value={l.qty} onChange={(e) => set(n, "qty", e.target.value)} /></td><td className="p-2"><input aria-label={"Price " + (n + 1)} type="number" step="0.0001" className={inputCls + " !w-28"} value={l.unitPrice} onChange={(e) => set(n, "unitPrice", e.target.value)} /></td><td className="p-2"><select aria-label={"VAT " + (n + 1)} className={inputCls + " !w-24"} value={l.vatCode} onChange={(e) => set(n, "vatCode", e.target.value)}><option>S15</option><option>Z0</option><option>EX</option></select></td><td className="p-2 text-xs text-gray-500">{l.poLineId !== null || l.cmtOpId !== null ? l.hint : <select aria-label={"Allocated to " + (n + 1)} className={inputCls + " !w-56"} value={l.allocKind || ""} onChange={(e) => set(n, "allocKind", e.target.value)}><option value="">Not allocated (will be held)</option>{["Writes a meter reading", "Writes a waste entry"].map((g) => (kinds.data || []).filter((k) => k.group === g).map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>))}{["Rental", "Utilities", "Overheads"].map((g) => <optgroup key={g} label={g + " (in the minute rate)"}>{(kinds.data || []).filter((k) => k.group === g).map((k) => <option key={k.kind} value={k.kind}>{k.label}{k.inRate === false ? " (not in the rate)" : ""}</option>)}</optgroup>)}</select>}</td><td className="p-2"><button className="text-xs text-primary underline" onClick={() => setLines(lines.filter((_, i) => i !== n))}>Remove</button></td></tr>, l.allocKind === "utility" ? <tr key={n + "u"} className="bg-green-50/50" data-testid="bill-utility-row"><td colSpan={6} className="p-2"><div className="flex flex-wrap items-end gap-3">
            <Field label="Meter" className="w-64"><select aria-label={"Meter " + (n + 1)} className={inputCls} value={l.meterId || ""} onChange={(e) => set(n, "meterId", e.target.value)}><option value="">Choose a meter</option>{(meters.data || []).filter((m) => m.active).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>)}</select></Field>
            <Field label="Usage on the bill" className="w-36"><input aria-label={"Usage " + (n + 1)} type="number" min={0} className={inputCls} value={l.usage || ""} onChange={(e) => set(n, "usage", e.target.value)} /></Field>
            <Field label="Period from" className="w-40"><input aria-label={"Period from " + (n + 1)} type="date" className={inputCls} value={l.periodStart || ""} onChange={(e) => set(n, "periodStart", e.target.value)} /></Field>
            <Field label="Period to" className="w-40"><input aria-label={"Period to " + (n + 1)} type="date" className={inputCls} value={l.periodEnd || ""} onChange={(e) => set(n, "periodEnd", e.target.value)} /></Field>
            <span className="pb-2 text-xs text-gray-500">This also records the usage and cost against the meter. Nothing to capture twice.</span></div></td></tr> : l.allocKind === "waste" ? <tr key={n + "w"} className="bg-green-50/50" data-testid="bill-waste-row"><td colSpan={6} className="p-2"><div className="flex flex-wrap items-end gap-3">
            <Field label="Waste stream" className="w-56"><input aria-label={"Stream " + (n + 1)} className={inputCls} placeholder="General, fabric off-cuts..." value={l.stream || ""} onChange={(e) => set(n, "stream", e.target.value)} /></Field>
            <Field label="Weight removed (kg)" className="w-44"><input aria-label={"Waste kg " + (n + 1)} type="number" min={0} className={inputCls} value={l.usage || ""} onChange={(e) => set(n, "usage", e.target.value)} /></Field>
            <span className="pb-2 text-xs text-gray-500">This also records the waste and its cost. Nothing to capture twice.</span></div></td></tr> : null])}
        </Table><div className="mt-3"><Btn onClick={save} disabled={!ref || lines.some((l) => !l.description || !(Number(l.qty) > 0) || l.unitPrice === "" || (l.allocKind === "waste" && (!l.stream || !l.usage)) || (l.allocKind === "utility" && (!l.meterId || l.usage === undefined || l.usage === "" || !l.periodStart || !l.periodEnd)))}>Capture and match</Btn></div></div>}
      </Card>}
      {spend.data && spend.data.kinds.some((k: any) => k.total > 0) && <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="alloc-tiles">{spend.data.kinds.filter((k: any) => k.total > 0).map((k: any) => <div key={k.kind} className="rounded-md border border-gray-200 bg-white p-3"><div className="text-xs text-gray-500">{k.label}, last 6 months</div><div className="text-lg font-semibold tabular-nums">{fmtMoney(k.total)}</div></div>)}</div>}
      <div className="mb-3 flex gap-2">
        <select aria-label="Status filter" className={inputCls + " !w-auto"} value={fl.status} onChange={(e) => setFl({ ...fl, status: e.target.value })}><option value="">Any status</option>{["matched", "disputed", "approved", "part_paid", "paid", "void"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>
        <input aria-label="Search bills" placeholder="Bill, their invoice or supplier" className={inputCls + " !w-64"} value={fl.q} onChange={(e) => setFl({ ...fl, q: e.target.value })} />
      </div>
      <Table head={["Bill", "Supplier", "Their invoice", "Kind", "Date", "Due", "Total", "Balance", "Status"]} empty="No bills match.">
        {(list.data || []).map((i) => <tr key={i.id} className="border-t border-gray-100" data-testid="bill-row"><td className="p-2 font-medium"><Link href={"/invoices/" + i.id} className="text-primary underline">{i.invNo}</Link></td><td className="p-2">{i.counterparty}</td><td className="p-2 text-xs">{i.reference}</td><td className="p-2 text-xs">{i.kind.replace("_", " ")}</td><td className="p-2 text-xs">{fmtDate(i.date)}</td><td className="p-2 text-xs">{fmtDate(i.dueDate)}</td><td className="p-2 tabular-nums">{fmtMoney(i.total)}</td><td className="p-2 tabular-nums">{i.kind === "vendor_credit" ? "" : fmtMoney(i.balance)}</td><td className="p-2"><Badge value={i.status} /></td></tr>)}
      </Table>
    </div>
  );
}
