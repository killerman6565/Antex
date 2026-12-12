import { cuttingApi } from "@/lib/erpApi";
import { JobLink } from "@/components/JobLink";
import { PageHead, Notice, Table, Card, useLoad, fmtMoney } from "@/components/erp";

// Metres used per garment against the rating, for closed cut sheets, with the rand value of any over-use.
export default function Utilisation() {
  const u = useLoad(() => cuttingApi<any>("/reports/utilisation"));
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Fabric utilisation" sub="Metres used per garment against what the bill of materials allowed, on closed cut sheets." />
      <Notice>{u.err}</Notice>
      {u.data && <div className="mb-4 max-w-xs"><Card><div className="text-xs  text-gray-500">Over-use value (negative is a saving)</div><div className="text-2xl font-semibold" data-testid="over-use">{fmtMoney(u.data.totalOverUseValue)}</div></Card></div>}
      <Table head={["Cut sheet", "Job", "Customer", "Style", "Units cut", "Planned m", "Used m", "Per garment: planned", "Per garment: used", "Over or under", "Value", "Unaccounted m"]} empty="No closed cut sheets yet.">
        {(u.data ? u.data.rows : []).map((r: any) => (
          <tr key={r.id} className="border-t border-gray-100"><td className="p-2 font-medium">{r.jobNo}</td><td className="p-2"><JobLink id={r.orderId} no={r.orderNo} /></td><td className="p-2">{r.customer}</td><td className="p-2">{r.style}</td><td className="p-2 tabular-nums">{r.unitsCut}</td>
            <td className="p-2 tabular-nums">{r.plannedMetres}</td><td className="p-2 tabular-nums">{r.usedMetres}</td><td className="p-2 tabular-nums">{r.perGarmentPlanned ?? ""}</td><td className="p-2 tabular-nums">{r.perGarmentActual ?? ""}</td>
            <td className={"p-2 tabular-nums " + (r.overUsePct > 0 ? "font-semibold text-red-700" : "text-green-700")}>{r.overUsePct === null ? "" : (r.overUsePct > 0 ? "+" : "") + r.overUsePct + "%"}</td><td className="p-2 tabular-nums">{r.overUseValue === null ? "" : fmtMoney(r.overUseValue)}</td><td className="p-2 tabular-nums">{r.unaccounted ?? ""}</td></tr>
        ))}
      </Table>
    </div>
  );
}
