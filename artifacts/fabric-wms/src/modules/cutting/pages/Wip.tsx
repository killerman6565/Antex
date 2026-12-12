import { cuttingApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Card, useLoad } from "@/components/erp";
import { Link } from "wouter";

// Bundles that have been cut and ticketed but have not gone on a line yet, with how long they have waited.
export default function Wip() {
  const w = useLoad(() => cuttingApi<any>("/wip"));
  const rows = w.data ? w.data.rows : [];
  const band = (b: string) => rows.filter((r: any) => r.band === b).reduce((a: number, r: any) => a + r.waitingUnits, 0);
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Bundles waiting for a line" sub="Cut work that has not started sewing yet." />
      <Notice>{w.err}</Notice>
      {w.data && <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="wip-tiles"><Card><div className="text-xs  text-gray-500">Units waiting</div><div className="text-2xl font-semibold">{w.data.totalUnits.toLocaleString("en-ZA")}</div></Card>{["0-2 days", "3-5 days", "over 5 days"].map((b) => <Card key={b}><div className="text-xs  text-gray-500">{b}</div><div className="text-xl font-semibold">{band(b).toLocaleString("en-ZA")}</div></Card>)}</div>}
      <Table head={["Bundle run", "Cut sheet", "Job", "Customer", "Style", "Colour", "Bundles", "Units", "Waiting"]} empty="Nothing is waiting.">
        {rows.map((r: any) => <tr key={r.runId} className="border-t border-gray-100"><td className="p-2"><Link href={"~/robot/bundles/" + r.runId} className="text-primary underline">Run {r.runId}</Link></td><td className="p-2">{r.cutSheet}</td><td className="p-2">{r.orderNo}</td><td className="p-2">{r.customer}</td><td className="p-2">{r.style}</td><td className="p-2">{r.colour}</td><td className="p-2 tabular-nums">{r.waitingBundles}</td><td className="p-2 tabular-nums">{r.waitingUnits.toLocaleString("en-ZA")}</td><td className={"p-2 " + (r.band === "over 5 days" ? "font-semibold text-red-700" : "")}>{r.ageDays} days</td></tr>)}
      </Table>
    </div>
  );
}
