import { Link } from "wouter";
import { JobLink } from "@/components/JobLink";
import { cuttingApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, useLoad, fmtDate } from "@/components/erp";

// Open cut sheets in the order the jobs start sewing, with whether fabric and trims are ready.
const chip = (ok: boolean, yes: string, no: string) => <span className={"rounded-full px-2 py-0.5 text-xs font-medium " + (ok ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700")}>{ok ? yes : no}</span>;
export default function CuttingBoard() {
  const b = useLoad(() => cuttingApi<any>("/board"));
  const rows = b.data ? b.data.rows : [];
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Cutting board" sub="What to cut next, in the order the jobs start sewing. A sheet is ready when its fabric is issued and its trims are picked." />
      <Notice>{b.err}</Notice>
      <Table head={["Cut sheet", "Job", "Customer", "Style", "Units", "Sewing starts", "Delivery", "Fabric", "Trims", "Status"]} empty="Nothing waiting to be cut.">
        {rows.map((r: any) => (
          <tr key={r.id} className="border-t border-gray-100" data-testid="board-row">
            <td className="p-2 font-medium"><Link href={"/sheets/" + r.id} className="text-primary underline">{r.jobNo}</Link></td><td className="p-2"><JobLink id={r.orderId} no={r.orderNo} /></td><td className="p-2">{r.customer}</td><td className="p-2">{r.style}</td>
            <td className="p-2 tabular-nums">{r.units}</td><td className="p-2 tabular-nums">{fmtDate(r.startDay)}</td><td className="p-2 tabular-nums">{fmtDate(r.due)}</td>
            <td className="p-2">{chip(r.fabricReady, "Issued", "Not issued")}</td><td className="p-2">{chip(r.trimsReady, "Ready", r.trimsStatus === "no requisition" ? "No requisition" : r.trimsStatus)}</td><td className="p-2">{r.status === "DRAFT" ? "Draft" : "Issued"}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
