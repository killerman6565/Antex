import { useState } from "react";
import { Link } from "wouter";
import { salesApi, omApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";

// Sales orders: what customers have ordered by SKU. Made from a job (its sizes become the lines), or imported from a customer's file with their own codes.
// A customer's file is pasted as rows: PO, style, colour, size, quantity, price, ship-to code, required date (comma or tab separated).
export default function SalesOrders() {
  const [fl, setFl] = useState({ status: "", q: "" });
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(fl).filter(([, v]) => v))).toString();
  const list = useLoad(() => salesApi<any[]>("/sales-orders" + (qs ? "?" + qs : "")), [qs]);
  const jobs = useLoad(() => omApi<any[]>("/orders?scope=recent"));
  const custs = useLoad(() => salesApi<any[]>("/customers"));
  const [job, setJob] = useState(""); const [po, setPo] = useState(""); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [imp, setImp] = useState({ customerId: "", text: "" }); const [bad, setBad] = useState<any[]>([]); const [show, setShow] = useState<"" | "job" | "import">("");
  const fromJob = async () => { setErr(""); setOk(""); try { const s = await salesApi<any>("/sales-orders/from-job", send("POST", { orderId: Number(job), customerPo: po })); setOk(s.soNo + " made from the job."); setJob(""); setPo(""); list.reload(); } catch (e: any) { setErr(e.message); } };
  const doImport = async () => {
    setErr(""); setOk(""); setBad([]);
    const rows = imp.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => l.split(/\t|,/).map((x) => x.trim())).map((c) => ({ customerPo: c[0], theirStyle: c[1], theirColour: c[2], theirSize: c[3], qty: Number(c[4]), price: c[5] ? Number(c[5]) : null, shipToCode: c[6] || "", requiredBy: c[7] || "" }));
    try { const r = await salesApi<any>("/sales-orders/import", send("POST", { customerId: imp.customerId, rows })); setOk("Imported: " + r.created.map((c: any) => c.soNo).join(", ")); setImp({ ...imp, text: "" }); list.reload(); } catch (e: any) { setErr(e.message); if (e.body && e.body.rejected) setBad(e.body.rejected); }
  };
  const J = (jobs.data || []).filter((o) => !/cancel/i.test(o.status));
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Sales orders" sub="What each customer has ordered, by SKU, with how much is allocated and shipped.">
        <Btn onClick={() => setShow(show === "job" ? "" : "job")}>From a job</Btn><Btn kind="plain" onClick={() => setShow(show === "import" ? "" : "import")}>Import a customer file</Btn>
      </PageHead>
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      {bad.length > 0 && <ul className="mb-3 list-disc pl-6 text-sm text-red-800">{bad.slice(0, 12).map((b) => <li key={b.row}>Row {b.row}: {b.error}</li>)}</ul>}
      {show === "job" && <Card title="Make a sales order from a job" className="mb-4"><div className="flex flex-wrap items-end gap-3">
        <Field label="Job" className="w-96"><select aria-label="Job" className={inputCls} value={job} onChange={(e) => setJob(e.target.value)}><option value="">Choose</option>{J.map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.client} · {o.styleName}</option>)}</select></Field>
        <Field label="Customer PO"><input aria-label="Customer PO" className={inputCls} value={po} onChange={(e) => setPo(e.target.value)} /></Field><Btn onClick={fromJob} disabled={!job}>Make the order</Btn></div></Card>}
      {show === "import" && <Card title="Import a customer file" className="mb-4">
        <Field label="Customer"><select aria-label="Import customer" className={inputCls + " !w-72"} value={imp.customerId} onChange={(e) => setImp({ ...imp, customerId: e.target.value })}><option value="">Choose</option>{(custs.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Rows: PO, style, colour, size, qty, price, ship-to code, required date" className="mt-3"><textarea aria-label="Import rows" rows={6} className={inputCls + " font-mono text-xs"} value={imp.text} onChange={(e) => setImp({ ...imp, text: e.target.value })} /></Field>
        <div className="mt-2 text-xs text-gray-500">Their style, colour and size codes are turned into ours through the customer's codes. If any row has a problem, nothing is imported and each problem is listed.</div>
        <div className="mt-3"><Btn onClick={doImport} disabled={!imp.customerId || !imp.text.trim()}>Check and import</Btn></div></Card>}
      <div className="mb-3 flex gap-2">
        <select aria-label="Status filter" className={inputCls + " !w-auto"} value={fl.status} onChange={(e) => setFl({ ...fl, status: e.target.value })}><option value="">Any status</option>{["open", "part_allocated", "allocated", "part_shipped", "shipped", "invoiced", "closed", "cancelled"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select>
        <input aria-label="Search sales orders" placeholder="Order, PO or customer" className={inputCls + " !w-60"} value={fl.q} onChange={(e) => setFl({ ...fl, q: e.target.value })} />
      </div>
      <Table head={["Order", "Customer", "Customer PO", "Job", "Required", "Units", "Shipped", "Value", "Status"]} empty="No sales orders match.">
        {(list.data || []).map((o) => <tr key={o.id} className="border-t border-gray-100" data-testid="so-row"><td className="p-2 font-medium"><Link href={"/orders/" + o.id} className="text-primary underline">{o.soNo}</Link></td><td className="p-2">{o.customerName}</td><td className="p-2">{o.customerPo}</td><td className="p-2">{o.jobNo}</td><td className="p-2 text-xs">{fmtDate(o.requiredBy)}</td><td className="p-2 tabular-nums">{o.units}</td><td className="p-2 tabular-nums">{o.shipped}</td><td className="p-2 tabular-nums">{fmtMoney(o.value)}</td><td className="p-2"><Badge value={o.status} /></td></tr>)}
      </Table>
    </div>
  );
}
