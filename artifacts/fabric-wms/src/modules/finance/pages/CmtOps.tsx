import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { Link } from "wouter";
import { financeApi, omApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";

// CMT operations: a job sent to a contractor for sewing (or another operation) at an agreed rate. What is out at each contractor is listed at the bottom.
const OPS: Record<string, string> = { full_cmt: "Full CMT", sew: "Sew", embroidery: "Embroidery", print: "Print", wash: "Wash" };
export default function CmtOps() {
  const list = useLoad(() => financeApi<any[]>("/cmt/operations"));
  const stock = useLoad(() => financeApi<any>("/cmt/stock"));
  const lk = useLoad(() => financeApi<any>("/lookups"));
  const jobs = useLoad(() => omApi<any[]>("/orders?scope=recent"));
  const [open, setOpen] = useState(false); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [f, setF] = useState({ orderId: "", vendorId: "", operation: "full_cmt", ratePerUnit: "", agreedQty: "", dueDay: "" });
  const make = async () => { setErr(""); setOk(""); try { const o = await financeApi<any>("/cmt/operations", send("POST", { orderId: Number(f.orderId), vendorId: f.vendorId, operation: f.operation, ratePerUnit: Number(f.ratePerUnit), agreedQty: f.agreedQty ? Number(f.agreedQty) : undefined, dueDay: f.dueDay || undefined })); setOk(o.opNo + " made. Issue the cut work from its page."); setF({ ...f, orderId: "", ratePerUnit: "", agreedQty: "" }); list.reload(); } catch (e: any) { setErr(e.message); } };
  const V = (lk.data ? lk.data.vendors : []).filter((v: any) => ["CMT", "outwork", "service"].includes(v.kind));
  return (
    <div className="p-4 md:p-6">
      <PageHead title="CMT contractors" sub="Cut work and trims out to a contractor, made garments back, paid at the agreed rate for the perfects."><Btn onClick={() => setOpen(!open)}>{open ? "Close" : "New operation"}</Btn></PageHead>
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      {open && <Card title="New operation" className="mb-4"><div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Field label="Job" className="md:col-span-2"><select aria-label="Job" className={inputCls} value={f.orderId} onChange={(e) => setF({ ...f, orderId: e.target.value })}><option value="">Choose</option>{(jobs.data || []).filter((o) => !/cancel|dispatched/i.test(o.status)).map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.client} · {o.styleName}</option>)}</select></Field>
        <Field label="Contractor"><select aria-label="Contractor" className={inputCls} value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}><option value="">Choose</option>{V.map((v: any) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
        <Field label="Operation"><select aria-label="Operation" className={inputCls} value={f.operation} onChange={(e) => setF({ ...f, operation: e.target.value })}>{Object.entries(OPS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Rate per unit"><input aria-label="Rate per unit" type="number" min={0} step="0.01" className={inputCls} value={f.ratePerUnit} onChange={(e) => setF({ ...f, ratePerUnit: e.target.value })} /></Field>
        <Field label="Agreed quantity"><input aria-label="Agreed quantity" type="number" min={1} className={inputCls} value={f.agreedQty} onChange={(e) => setF({ ...f, agreedQty: e.target.value })} /></Field>
        <Field label="Due"><input aria-label="Due" type="date" className={inputCls} value={f.dueDay} onChange={(e) => setF({ ...f, dueDay: e.target.value })} /></Field>
        <div className="flex items-end"><Btn onClick={make} disabled={!f.orderId || !f.vendorId || f.ratePerUnit === ""}>Make the operation</Btn></div></div></Card>}
      <Table head={["Operation", "Job", "Contractor", "Type", "Rate", "Agreed", "Sent", "Back (perfects)", "Rejects", "At contractor", "To invoice", "Due", "Status"]} empty="No operations yet.">
        {(list.data || []).map((o) => <tr key={o.id} className="border-t border-gray-100" data-testid="cmt-row"><td className="p-2 font-medium"><Link href={"/cmt/" + o.id} className="text-primary underline">{o.opNo}</Link></td><td className="p-2"><JobLink id={o.orderId} no={o.orderNo} /></td><td className="p-2">{o.vendorName}</td><td className="p-2 text-xs">{OPS[o.operation] || o.operation}</td><td className="p-2 tabular-nums">{fmtMoney(o.ratePerUnit)}</td><td className="p-2 tabular-nums">{o.agreedQty}</td><td className="p-2 tabular-nums">{o.issued}</td><td className="p-2 tabular-nums">{o.perfects}</td><td className="p-2 tabular-nums">{o.rejects}</td><td className="p-2 tabular-nums font-semibold">{o.outstanding}</td><td className="p-2 tabular-nums">{o.toInvoice}</td><td className="p-2 text-xs">{fmtDate(o.dueDay)}</td><td className="p-2"><Badge value={o.status === "part_returned" ? "part_received" : o.status} /></td></tr>)}
      </Table>
      <h2 className="mb-1 mt-6 text-sm font-semibold">Stock at contractors</h2>
      <Table head={["Contractor", "Operation", "Job", "Units out", "By size"]} empty="Nothing is out at a contractor.">
        {((stock.data && stock.data.units) || []).map((u: any) => <tr key={u.opId} className="border-t border-gray-100" data-testid="cmt-stock-unit"><td className="p-2">{u.vendorName}</td><td className="p-2">{u.opNo}</td><td className="p-2"><JobLink id={u.orderId} no={u.orderNo} /></td><td className="p-2 tabular-nums font-semibold">{u.outstanding}</td><td className="p-2 text-xs">{u.bySize.map((s: any) => s.size + " " + s.qty).join(", ")}</td></tr>)}
      </Table>
      {stock.data && stock.data.materials.length > 0 && <div className="mt-3"><Table head={["Contractor", "Operation", "Material", "Lot", "Quantity out"]}>
        {stock.data.materials.map((m: any, i: number) => <tr key={i} className="border-t border-gray-100" data-testid="cmt-stock-material"><td className="p-2">{m.vendorName}</td><td className="p-2">{m.opNo}</td><td className="p-2">{m.name}</td><td className="p-2 text-xs">{m.lotNo}</td><td className="p-2 tabular-nums">{m.qty} {m.uom}</td></tr>)}
      </Table></div>}
    </div>
  );
}
