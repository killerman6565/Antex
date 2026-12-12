import { useState } from "react";
import { rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Btn, Table, inputCls, useLoad } from "@/components/erp";

// Customer projections: a forecast by month that orders draw down. A purchase for no job and no forecast is listed so someone can ask why it was bought.
export default function Projections() {
  const d = useLoad<any[]>(() => rootApi("/sop/projections"), []); const c = useLoad<any[]>(() => rootApi("/sales/customers"), []); const s = useLoad<any[]>(() => rootApi("/plm/styles"), []);
  const u = useLoad<any>(() => rootApi("/sop/unsupported-purchases"), []);
  const [f, setF] = useState({ customerId: "", styleId: "", month: "", qty: "", note: "" }); const [err, setErr] = useState("");
  const add = async () => { setErr(""); try { await rootApi("/sop/projections", send("POST", { ...f, qty: Number(f.qty), by: "" })); setF({ ...f, qty: "", note: "" }); d.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6" data-testid="projections-page">
      <PageHead title="Customer projections" sub="What each customer says they will order, by month. Orders draw it down. The rule: nothing is bought without an order or a projection." />
      <Notice>{d.err || err}</Notice>
      <div className="mb-4 grid gap-2 rounded border border-gray-200 bg-white p-3 md:grid-cols-6"><select className={inputCls} value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value })} aria-label="Customer"><option value="">Customer</option>{(c.data || []).filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><select className={inputCls} value={f.styleId} onChange={(e) => setF({ ...f, styleId: e.target.value })} aria-label="Style"><option value="">Any style</option>{(s.data || []).map((x) => <option key={x.id} value={x.id}>{x.styleNo}</option>)}</select><input className={inputCls} placeholder="2027-02" value={f.month} onChange={(e) => setF({ ...f, month: e.target.value })} aria-label="Month" /><input className={inputCls} type="number" placeholder="Units" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} aria-label="Units" /><input className={inputCls} placeholder="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /><Btn disabled={!f.customerId || !f.month || !f.qty} onClick={add} data-testid="projection-add">Add</Btn></div>
      <Table head={["Month", "Customer", "Style", "Forecast", "Ordered", "Still to come", "Drawn down"]} empty="No projections yet.">{(d.data || []).map((p) => <tr key={p.id} className="border-t border-gray-100" data-testid="projection-row"><td className="p-2">{p.month}</td><td className="p-2">{p.customer}</td><td className="p-2 text-xs">{p.style}</td><td className="p-2 tabular-nums">{p.qty}</td><td className="p-2 tabular-nums">{p.ordered}</td><td className="p-2 tabular-nums">{p.remaining}</td><td className="p-2"><div className="h-2 w-24 overflow-hidden rounded bg-gray-100"><div className="h-full bg-primary" style={{ width: p.drawnPct + "%" }} /></div></td></tr>)}</Table>
      <h3 className="mb-1 mt-5 text-sm font-semibold">Bought for no job (last 90 days)</h3>
      <Table head={["Purchase order", "Kind", "Supplier", "Date"]} empty="Every purchase is for a job.">{(u.data ? u.data.rows : []).map((r: any) => <tr key={r.id} className="border-t border-gray-100"><td className="p-2">{r.poNo}</td><td className="p-2 text-xs">{r.kind}</td><td className="p-2">{r.vendor}</td><td className="p-2 text-xs">{String(r.date).slice(0, 10)}</td></tr>)}</Table>
    </div>
  );
}
