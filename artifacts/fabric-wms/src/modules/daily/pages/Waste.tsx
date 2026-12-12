import { PageHead, Notice, Table, useLoad } from "@/components/erp";
import { rootApi } from "@/lib/erpApi";

// One waste view: each kind of waste in rand where the system can say, from figures it already has, last 30 days.
export default function Waste() {
  const d = useLoad<any>(() => rootApi("/improve/waste"), []);
  return (
    <div className="p-4 md:p-6" data-testid="waste">
      <PageHead title="Waste in rand" sub={d.data ? "Last " + d.data.days + " days. Minutes are valued at the factory's minute rate (R " + Number(d.data.minuteRate).toFixed(2) + ")." : ""} />
      <Notice>{d.err}</Notice>
      <Table head={["Kind of waste", "Rand", "How it is worked out"]}>
        {(d.data ? d.data.rows : []).map((r: any) => <tr key={r.label} className="border-t border-gray-100" data-testid="waste-row"><td className="p-2 font-medium">{r.label}</td><td className="p-2 tabular-nums">{r.rand === null ? "" : "R " + r.rand.toLocaleString("en-ZA")}</td><td className="p-2 text-xs text-gray-600">{r.basis}</td></tr>)}
      </Table>
    </div>
  );
}
