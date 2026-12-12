import { PageHead, Notice, useLoad } from "@/components/erp";
import { rootApi } from "@/lib/erpApi";
import { JobLink } from "@/components/JobLink";

// Load against capacity by week, per line: what the plan asks of each line in standard minutes against what the line can do (working minutes x crew x planning efficiency).
type W = { week: string; capacity: number; load: number; pct: number | null };
type D = { weeks: string[]; lines: { id: string; name: string; weeks: W[] }[]; total: W[]; unplanned: { jobs: number; minutes: number; rows: { id: number; orderNo: string; delivery: string; qty: number; minutes: number }[] } };
const tone = (p: number | null) => (p === null ? "bg-gray-50 text-gray-400" : p > 100 ? "bg-red-100 text-red-800" : p > 85 ? "bg-amber-100 text-amber-900" : p > 0 ? "bg-green-50 text-green-800" : "bg-gray-50 text-gray-500");
const dm = (s: string) => s.slice(8, 10) + "/" + s.slice(5, 7);
export default function Load() {
  const d = useLoad<D>(() => rootApi("/robot/planning/load?weeks=10"), []);
  const x = d.data;
  return (
    <div className="p-4 md:p-6" data-testid="plan-load">
      <PageHead title="Load against capacity" sub="Standard minutes the plan asks of each line each week, against what the line can do at its planning efficiency. Red is more work than the line can do." />
      <Notice>{d.err}</Notice>
      {x && (
        <>
          <div className="overflow-x-auto rounded border border-gray-200 bg-white"><table className="w-full text-sm"><thead className="bg-gray-50 text-xs text-gray-500"><tr><th className="p-2 text-left">Line</th>{x.weeks.map((w) => <th key={w} className="p-2 text-center">Week of {dm(w)}</th>)}</tr></thead><tbody>
            <tr className="border-t border-gray-100 font-medium" data-testid="load-total"><td className="p-2">Whole factory</td>{x.total.map((c) => <td key={c.week} className={"p-2 text-center tabular-nums " + tone(c.pct)} title={c.load.toLocaleString("en-ZA") + " of " + c.capacity.toLocaleString("en-ZA") + " minutes"}>{c.pct === null ? "" : c.pct + "%"}</td>)}</tr>
            {x.lines.map((l) => <tr key={l.id} className="border-t border-gray-100" data-testid="load-line"><td className="p-2">{l.name}</td>{l.weeks.map((c) => <td key={c.week} className={"p-2 text-center tabular-nums " + tone(c.pct)} title={c.load.toLocaleString("en-ZA") + " of " + c.capacity.toLocaleString("en-ZA") + " minutes"}>{c.pct === null ? "" : c.pct + "%"}</td>)}</tr>)}
          </tbody></table></div>
          <p className="mt-1 text-xs text-gray-500">Hover a cell for the minutes. Capacity is working minutes (from the shift timetable) x the line's crew x its planning efficiency.</p>
          <h3 className="mb-1 mt-5 text-sm font-semibold">Work not on the board yet: {x.unplanned.jobs} jobs, {x.unplanned.minutes.toLocaleString("en-ZA")} standard minutes</h3>
          <div className="overflow-x-auto rounded border border-gray-200 bg-white"><table className="w-full text-sm"><thead className="bg-gray-50 text-xs text-gray-500"><tr><th className="p-2 text-left">Job</th><th className="p-2 text-left">Delivery</th><th className="p-2 text-right">Units</th><th className="p-2 text-right">Minutes</th></tr></thead><tbody>
            {x.unplanned.rows.map((u) => <tr key={u.id} className="border-t border-gray-100"><td className="p-2"><JobLink id={u.id} no={u.orderNo} /></td><td className="p-2">{u.delivery}</td><td className="p-2 text-right tabular-nums">{u.qty}</td><td className="p-2 text-right tabular-nums">{u.minutes.toLocaleString("en-ZA")}</td></tr>)}
            {x.unplanned.rows.length === 0 && <tr><td className="p-3 text-gray-500" colSpan={4}>Every open job is on the board.</td></tr>}
          </tbody></table></div>
        </>
      )}
    </div>
  );
}
