import { rootApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, useLoad } from "@/components/erp";

// Runners, repeaters and strangers: styles ranked by volume over the last year, with the changeover minutes each one costs. The long tail costs more than it earns.
const K: Record<string, string> = { Runner: "bg-green-50 text-green-800", Repeater: "bg-blue-50 text-blue-800", Stranger: "bg-amber-100 text-amber-900" };
export default function StyleMix() {
  const d = useLoad<any>(() => rootApi("/sop/styles"), []); const x = d.data;
  return (
    <div className="p-4 md:p-6" data-testid="style-mix">
      <PageHead title="Runners, repeaters and strangers" sub="The styles that make up the first 80% of volume are runners; three or more jobs makes a repeater; one or two is a stranger. Strangers pay for the most changeovers per unit." />
      <Notice>{d.err}</Notice>
      {x && <div className="mb-4 grid gap-3 md:grid-cols-3">{x.classes.map((c: any) => <div key={c.class} className={"rounded border border-gray-200 p-3 " + K[c.class]}><div className="text-xs">{c.class}s</div><div className="text-2xl font-semibold tabular-nums">{c.styles} styles</div><div className="text-xs">{c.units.toLocaleString("en-ZA")} units, {c.changeoverMinutes} changeover minutes</div></div>)}</div>}
      <Table head={["Style", "Customer", "Jobs", "Units", "Share", "Class", "Changeovers", "Changeover minutes"]} empty="No jobs in the last year.">{(x ? x.rows : []).map((r: any, i: number) => <tr key={i} className="border-t border-gray-100" data-testid="mix-row"><td className="p-2">{r.styleNo || r.name}</td><td className="p-2 text-xs">{r.customer}</td><td className="p-2 tabular-nums">{r.jobs}</td><td className="p-2 tabular-nums">{r.units.toLocaleString("en-ZA")}</td><td className="p-2 tabular-nums">{r.sharePct}%</td><td className="p-2"><span className={"rounded px-2 py-0.5 text-xs " + K[r.class]}>{r.class}</span></td><td className="p-2 tabular-nums">{r.changeovers}</td><td className="p-2 tabular-nums">{r.changeoverMinutes}</td></tr>)}</Table>
    </div>
  );
}
