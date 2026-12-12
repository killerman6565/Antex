import { Field, inputCls, useLoad } from "@/components/erp";
import { omApi, purchasingApi } from "@/lib/erpApi";

// The receiving check: the count against the delivery note, a quick inspection of a sample, who it is for (a job or a customer), and when the delivery reached the gate.
// How well receiving is done (accuracy, failed checks, time to book in) is worked out from these, by supplier and by receiver.
export type CheckValues = { supplier: string; dnQty: string; sampleSize: string; defects: string; defectNote: string; orderId: string; customer: string; arrivedAt: string; receivedBy: string; poRef: string };
export const emptyCheck = (): CheckValues => ({ supplier: "", dnQty: "", sampleSize: "", defects: "", defectNote: "", orderId: "", customer: "", arrivedAt: "", receivedBy: "", poRef: "" });
export const hasCheck = (c: CheckValues) => !!(c.dnQty || c.sampleSize || c.orderId || c.customer || c.arrivedAt);

export function ReceivingCheckFields({ v, set, showSupplier = false }: { v: CheckValues; set: (p: Partial<CheckValues>) => void; showSupplier?: boolean }) {
  const jobs = useLoad<any[]>(() => omApi("/orders?scope=open"), []);
  const vendors = useLoad<any[]>(() => purchasingApi("/vendors"), []);
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="receiving-check">
      {showSupplier && <Field label="Supplier"><input className={inputCls} list="rc-vendors" value={v.supplier} onChange={(e) => set({ supplier: e.target.value })} aria-label="Supplier" /><datalist id="rc-vendors">{(Array.isArray(vendors.data) ? vendors.data : []).map((x: any) => <option key={x.id} value={x.name} />)}</datalist></Field>}
      <Field label="Quantity on the delivery note"><input className={inputCls} type="number" min={0} value={v.dnQty} onChange={(e) => set({ dnQty: e.target.value })} aria-label="Delivery note quantity" /></Field>
      <Field label="Sample checked"><input className={inputCls} type="number" min={0} value={v.sampleSize} onChange={(e) => set({ sampleSize: e.target.value })} aria-label="Sample size" /></Field>
      <Field label="Defects in the sample"><input className={inputCls} type="number" min={0} value={v.defects} onChange={(e) => set({ defects: e.target.value })} aria-label="Defects in the sample" /></Field>
      <Field label="Arrived at the gate"><input className={inputCls} type="datetime-local" value={v.arrivedAt} onChange={(e) => set({ arrivedAt: e.target.value })} aria-label="Arrived at" /></Field>
      <Field label="For which job"><select className={inputCls} value={v.orderId} onChange={(e) => set({ orderId: e.target.value })} aria-label="For which job"><option value="">Not for one job</option>{(jobs.data || []).map((o: any) => <option key={o.id} value={o.id}>{o.orderNo} {o.client}</option>)}</select></Field>
      <Field label="Or for a customer"><input className={inputCls} value={v.customer} onChange={(e) => set({ customer: e.target.value })} aria-label="Customer" /></Field>
      <Field label="Received by"><input className={inputCls} value={v.receivedBy} onChange={(e) => set({ receivedBy: e.target.value })} aria-label="Received by" /></Field>
      <Field label="What was wrong (if anything)" className="md:col-span-4"><input className={inputCls} value={v.defectNote} onChange={(e) => set({ defectNote: e.target.value })} aria-label="What was wrong" /></Field>
    </div>
  );
}
