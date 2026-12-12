import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { trimsApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, useLoad, fmtDate, inputCls } from "@/components/erp";

// Jobs due soon whose trims are not covered by stock and what is on order.
export default function Shortages() {
  const [days, setDays] = useState(30);
  const s = useLoad(() => trimsApi<any>("/shortages?days=" + days), [days]);
  const rows = s.data ? s.data.rows : [];
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Trim shortages" sub="Trims the jobs need that are not in stock or on order.">
        <label className="text-sm text-gray-600">Jobs delivering within <select aria-label="Days" className={inputCls + " !w-auto"} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[14, 30, 60, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
      </PageHead>
      <Notice>{s.err}</Notice>
      <Table head={["Job", "Customer", "Delivery", "Trim", "Required", "On hand", "On order", "Short", "Next arrives"]} empty="Nothing is short for these jobs.">
        {rows.map((r: any, i: number) => (
          <tr key={i} className="border-t border-gray-100" data-testid="shortage-row">
            <td className="p-2 font-medium"><JobLink id={r.orderId} no={r.orderNo} /></td><td className="p-2">{r.customer}</td><td className="p-2 tabular-nums">{fmtDate(r.delivery)}</td><td className="p-2">{r.item}</td>
            <td className="p-2 tabular-nums">{r.required.toLocaleString("en-ZA")}</td><td className="p-2 tabular-nums">{r.onHand.toLocaleString("en-ZA")}</td><td className="p-2 tabular-nums">{r.onOrder.toLocaleString("en-ZA")}</td>
            <td className="p-2 tabular-nums font-semibold text-red-700">{r.short.toLocaleString("en-ZA")} {r.uom}</td><td className="p-2">{r.nextDue ? fmtDate(r.nextDue) + " (" + r.nextPo + ")" : <span className="text-red-700">Not on order</span>}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
