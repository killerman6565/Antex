import { rootApi } from "@/lib/erpApi";
import { PageHead, Notice, useLoad } from "@/components/erp";

// Plan against actual by week: units the plan asked of each line and the units it made.
const dm = (s: string) => s.slice(8, 10) + "/" + s.slice(5, 7);
const tone = (p: number | null) => (p === null ? "text-gray-400" : p < 80 ? "bg-red-100 text-red-800" : p < 95 ? "bg-amber-100 text-amber-900" : "bg-green-50 text-green-800");
export default function PlanVsActual() {
  const d = useLoad<any>(() => rootApi("/sop/plan-vs-actual?weeks=8"), []); const x = d.data;
  return (
    <div className="p-4 md:p-6" data-testid="plan-actual">
      <PageHead title="Plan against actual" sub="Units each line was planned to make each week, and what it made." />
      <Notice>{d.err}</Notice>
      {x && <div className="overflow-x-auto rounded border border-gray-200 bg-white"><table className="w-full text-sm"><thead className="bg-gray-50 text-xs text-gray-500"><tr><th className="p-2 text-left">Line</th>{x.weeks.map((w: string) => <th key={w} className="p-2 text-center">Week of {dm(w)}</th>)}</tr></thead><tbody>
        <tr className="border-t border-gray-100 font-medium"><td className="p-2">Whole factory</td>{x.total.map((c: any) => <td key={c.week} className={"p-2 text-center tabular-nums " + tone(c.pct)} title={c.actual + " made of " + c.planned + " planned"}>{c.pct === null ? "" : c.pct + "%"}</td>)}</tr>
        {x.lines.map((l: any) => <tr key={l.lineId} className="border-t border-gray-100" data-testid="pva-line"><td className="p-2">{l.name}</td>{l.weeks.map((c: any) => <td key={c.week} className={"p-2 text-center tabular-nums " + tone(c.pct)} title={c.actual + " made of " + c.planned + " planned"}>{c.pct === null ? (c.actual ? c.actual : "") : c.pct + "%"}</td>)}</tr>)}
      </tbody></table></div>}
    </div>
  );
}
