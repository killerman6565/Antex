import { useState } from "react";
import { Link } from "wouter";
import { financeApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";

// Invoices out. A shipped shipment becomes a tax invoice in one click (VAT by the customer's treatment, due date from their terms). A charge with no goods behind it
// (a sample, a set-up fee, freight) is entered by hand.
export default function Invoices() {
  const [fl, setFl] = useState({ status: "", q: "" });
  const qs = new URLSearchParams({ direction: "out", ...Object.fromEntries(Object.entries(fl).filter(([, v]) => v)) }).toString();
  const list = useLoad(() => financeApi<any[]>("/invoices?" + qs), [qs]);
  const todo = useLoad(() => financeApi<any[]>("/shipments-to-invoice"));
  const lk = useLoad(() => financeApi<any>("/lookups"));
  const [open, setOpen] = useState(false); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [f, setF] = useState({ customerId: "", reference: "", description: "", qty: "1", unitPrice: "", vatCode: "S15", currency: "" });
  const [mode, setMode] = useState("");
  const opts = lk.data ? lk.data.options : null;
  const startAs = mode || (opts ? opts.defaultInvoiceStatus : "issued");
  const invoice = async (id: number) => { setErr(""); setOk(""); try { const i = await financeApi<any>("/invoices/from-shipment", send("POST", { shipmentId: id, status: startAs })); setOk(i.invNo + (i.status === "draft" ? " saved as a draft: " : " issued: ") + fmtMoney(i.total) + " including VAT" + (i.status === "draft" ? ". Issue it from the invoice page when it is checked." : ".")); list.reload(); todo.reload(); } catch (e: any) { setErr(e.message); } };
  const manual = async () => { setErr(""); setOk(""); try { const i = await financeApi<any>("/invoices", send("POST", { customerId: f.customerId, reference: f.reference, status: startAs, currency: f.currency || undefined, lines: [{ description: f.description, qty: Number(f.qty), unitPrice: Number(f.unitPrice), vatCode: f.vatCode }] })); setOk(i.invNo + (i.status === "draft" ? " saved as a draft." : " issued.")); setF({ ...f, description: "", unitPrice: "" }); list.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Invoices out" sub="Tax invoices and credit notes to customers."><Btn kind="plain" onClick={() => setOpen(!open)}>{open ? "Close" : "New invoice with no goods"}</Btn></PageHead>
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <div className="mb-3 flex items-center gap-2 text-sm"><span className="text-gray-600">New invoices are</span><select aria-label="Start new invoices as" className={inputCls + " !w-auto"} value={startAs} onChange={(e) => setMode(e.target.value)}><option value="issued">issued straight away</option><option value="draft">saved as drafts to check first</option></select><span className="text-xs text-gray-400">The default is set in Settings, Business rules.</span></div>
      <Card title={"Shipments waiting to be invoiced (" + (todo.data || []).length + ")"} className="mb-4">
        <Table head={["Shipment", "Customer", "Shipped", "Units", "Goods value", ""]} empty="Every shipment that has gone out is invoiced.">
          {(todo.data || []).map((s) => <tr key={s.id} className="border-t border-gray-100" data-testid="to-invoice"><td className="p-2 font-medium">{s.shipNo}</td><td className="p-2">{s.customer}</td><td className="p-2 text-xs">{fmtDate(s.shippedAt)}</td><td className="p-2 tabular-nums">{s.units}</td><td className="p-2 tabular-nums">{fmtMoney(s.goods)}</td><td className="p-2"><Btn onClick={() => invoice(s.id)}>Invoice it</Btn></td></tr>)}
        </Table>
      </Card>
      {open && <Card title="New invoice with no goods" className="mb-4"><div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Field label="Customer" className="md:col-span-2"><select aria-label="Customer" className={inputCls} value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value })}><option value="">Choose</option>{(lk.data ? lk.data.customers : []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Description" className="md:col-span-2"><input aria-label="Description" className={inputCls} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Quantity"><input aria-label="Quantity" type="number" min={1} className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="Price"><input aria-label="Price" type="number" min={0} className={inputCls} value={f.unitPrice} onChange={(e) => setF({ ...f, unitPrice: e.target.value })} /></Field>
        <Field label="VAT"><select aria-label="VAT code" className={inputCls} value={f.vatCode} onChange={(e) => setF({ ...f, vatCode: e.target.value })}><option value="S15">Standard 15%</option><option value="Z0">Zero rated</option><option value="EX">Exempt</option></select></Field>
        <Field label="Currency"><select aria-label="Currency" className={inputCls} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}><option value="">{opts ? opts.baseCurrency : "ZAR"} (base)</option>{(opts ? opts.currencies : []).map((c: any) => <option key={c.currency} value={c.currency}>{c.currency}</option>)}</select></Field>
        <Field label="Reference" className="md:col-span-2"><input aria-label="Reference" className={inputCls} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
        <div className="flex items-end"><Btn onClick={manual} disabled={!f.customerId || !f.description || !f.unitPrice}>{startAs === "draft" ? "Save as a draft" : "Issue the invoice"}</Btn></div></div></Card>}
      <div className="mb-3 flex gap-2">
        <select aria-label="Status filter" className={inputCls + " !w-auto"} value={fl.status} onChange={(e) => setFl({ ...fl, status: e.target.value })}><option value="">Any status</option>{["draft", "issued", "part_paid", "paid", "void"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>
        <input aria-label="Search invoices" placeholder="Invoice, PO or customer" className={inputCls + " !w-60"} value={fl.q} onChange={(e) => setFl({ ...fl, q: e.target.value })} />
      </div>
      <Table head={["Invoice", "Customer", "Reference", "Date", "Due", "Total", "Balance", "Status"]} empty="No invoices match.">
        {(list.data || []).map((i) => <tr key={i.id} className="border-t border-gray-100" data-testid="invoice-row"><td className="p-2 font-medium"><Link href={"/invoices/" + i.id} className="text-primary underline">{i.invNo}</Link></td><td className="p-2">{i.counterparty}</td><td className="p-2 text-xs">{i.reference}</td><td className="p-2 text-xs">{fmtDate(i.date)}</td><td className="p-2 text-xs">{fmtDate(i.dueDate)}</td><td className="p-2 tabular-nums">{fmtMoney(i.total)}</td><td className="p-2 tabular-nums">{i.kind === "customer_credit" ? "" : fmtMoney(i.balance)}</td><td className="p-2"><Badge value={i.kind === "customer_credit" ? "issued" : i.status} />{i.kind === "customer_credit" && <span className="ml-1 text-xs text-gray-500">credit note</span>}</td></tr>)}
      </Table>
    </div>
  );
}
