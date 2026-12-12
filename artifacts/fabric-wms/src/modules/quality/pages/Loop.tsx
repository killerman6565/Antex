import { qualityApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, useLoad } from "@/components/erp";

// Closing the loop: where problems come from (failed audits, customer returns, failed deliveries, calls, typed in), how long each takes to correct, and what is still open.
export default function Loop() {
  const d = useLoad<any>(() => qualityApi("/loop"), []); const x = d.data;
  return (
    <div className="p-4 md:p-6" data-testid="loop-page">
      <PageHead title="Closing the loop" sub="A failed audit, a customer return, a failed delivery or a quality hold opens a non-conformance by itself. It cannot be closed without an owner and a check by someone else that the fix worked." />
      <Notice>{d.err}</Notice>
      {x && <p className="mb-3 text-sm text-gray-700">{x.closedWithoutVerification} closed non-conformances have no one recorded as having checked them.</p>}
      <Table head={["Where it came from", "Raised", "Closed", "Days to correct", "Open over 30 days"]} empty="Nothing raised in this period.">
        {(x ? x.bySource : []).map((r: any) => <tr key={r.source} className="border-t border-gray-100" data-testid="loop-row"><td className="p-2">{r.source}</td><td className="p-2 tabular-nums">{r.raised}</td><td className="p-2 tabular-nums">{r.closed}</td><td className="p-2 tabular-nums">{r.daysToCorrect ?? ""}</td><td className={"p-2 tabular-nums " + (r.openOver30Days ? "font-medium text-red-700" : "")}>{r.openOver30Days}</td></tr>)}
      </Table>
    </div>
  );
}
