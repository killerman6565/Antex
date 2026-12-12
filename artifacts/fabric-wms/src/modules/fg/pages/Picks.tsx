import { useState } from "react";
import { Link } from "wouter";
import { fgApi, salesApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad } from "@/components/erp";

// Picks: the list of what is to be taken from the bins for a sales order. A pick is made from what is allocated to the order.
export default function Picks() {
  const list = useLoad(() => fgApi<any[]>("/picks"));
  const sos = useLoad(() => salesApi<any[]>("/sales-orders"));
  const [so, setSo] = useState(""); const [err, setErr] = useState("");
  const make = async () => { setErr(""); try { const p = await fgApi<any>("/picks", send("POST", { salesOrderId: Number(so) })); window.location.assign(window.location.pathname.replace(/\/picks\/?$/, "") + "/picks/" + p.id); } catch (e: any) { setErr(e.message); } };
  const open = (sos.data || []).filter((o) => ["part_allocated", "allocated", "part_shipped"].includes(o.status));
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Pick and pack" sub="Pick what is allocated, pack it into cartons by scanning, then ship." />
      <Notice>{err || list.err}</Notice>
      <Card title="Make a pick" className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Sales order" className="w-96"><select aria-label="Sales order" className={inputCls} value={so} onChange={(e) => setSo(e.target.value)}><option value="">Choose an order with stock allocated</option>{open.map((o) => <option key={o.id} value={o.id}>{o.soNo} · {o.customerName} · {o.customerPo}</option>)}</select></Field>
          <Btn onClick={make} disabled={!so}>Make the pick</Btn>
        </div>
      </Card>
      <Table head={["Pick", "Sales order", "Customer", "PO", "Units", "Picked", "Status", "Made"]} empty="No picks yet.">
        {(list.data || []).map((p) => <tr key={p.id} className="border-t border-gray-100" data-testid="pick-row"><td className="p-2 font-medium"><Link href={"/picks/" + p.id} className="text-primary underline">{p.pickNo}</Link></td><td className="p-2">{p.soNo}</td><td className="p-2">{p.customer}</td><td className="p-2">{p.customerPo}</td><td className="p-2 tabular-nums">{p.units}</td><td className="p-2 tabular-nums">{p.picked}</td><td className="p-2"><Badge value={p.status} /></td><td className="p-2 text-xs">{String(p.createdAt).slice(0, 10)}</td></tr>)}
      </Table>
    </div>
  );
}
