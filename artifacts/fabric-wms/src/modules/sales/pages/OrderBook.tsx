import { salesApi } from "@/lib/erpApi";
import { MinuteRateChip } from "@/components/MinuteRateChip";
import { PageHead, Notice, Table, useLoad, fmtMoney } from "@/components/erp";

// What is still to be made and sent, by customer.
export default function OrderBook() {
  const book = useLoad(() => salesApi("/order-book"));
  const rows = book.data || [];
  const units = rows.reduce((a: number, r: any) => a + r.unitsOpen, 0);
  const jobs = rows.reduce((a: number, r: any) => a + r.jobs, 0);
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Order book" sub="What is still to be made and sent, by customer. Value shows where the job's sizes carry a selling price."><MinuteRateChip /></PageHead>
      <Notice>{book.err}</Notice>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {[["Open jobs", jobs], ["Units to make and send", units.toLocaleString("en-ZA")], ["Customers with open jobs", rows.length]].map(([k, v]) => (
          <div key={String(k)} className="rounded border border-gray-200 bg-white p-3"><div className="text-xs  text-gray-500">{k}</div><div className="text-2xl font-semibold">{v}</div></div>
        ))}
      </div>
      <Table head={["Customer", "Open jobs", "Units open", "Value open"]} empty={book.data ? "Nothing open." : "Loading"}>
        {rows.map((r: any) => (
          <tr key={r.customer} className="border-t border-gray-100">
            <td className="p-2 font-medium">{r.customer}</td><td className="p-2">{r.jobs}</td><td className="p-2">{r.unitsOpen.toLocaleString("en-ZA")}</td>
            <td className="p-2">{r.valueOpen === null ? <span className="text-gray-400">No prices yet</span> : fmtMoney(r.valueOpen) + (r.allPriced ? "" : " (part)")}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
