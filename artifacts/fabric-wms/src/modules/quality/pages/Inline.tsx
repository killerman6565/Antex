import { qualityApi } from "@/lib/erpApi";
import { PageHead, Notice, useLoad } from "@/components/erp";

// The in-line traffic light: defects found at the line check against the limit, hour by hour for each line today. The limits are in Settings, Business rules.
const C: Record<string, string> = { green: "bg-green-500", amber: "bg-amber-400", red: "bg-red-600", none: "bg-gray-200" };
export default function Inline() {
  const d = useLoad<any>(() => qualityApi("/inline"), []); const x = d.data;
  return (
    <div className="p-4 md:p-6" data-testid="inline-page">
      <PageHead title="In-line defects" sub={x ? "Today. Amber from " + x.amberPct + "% and red from " + x.redPct + "% of units checked in an hour. A line that is red raises a call for quality." : ""} />
      <Notice>{d.err}</Notice>
      <div className="space-y-2">
        {(x ? x.lines : []).map((l: any) => <div key={l.lineId} className="flex flex-wrap items-center gap-3 rounded border border-gray-200 bg-white p-3" data-testid="inline-line"><span className={"inline-block h-5 w-5 rounded-full " + C[l.light]} aria-label={l.light} /><div className="w-40 font-medium">{l.name}</div><div className="text-sm text-gray-600">{l.rejects} of {l.units} units ({l.pct ?? "-"}%)</div><div className="flex gap-1">{l.hours.map((h: any) => <div key={h.hr} className="text-center text-[11px]"><div className={"h-6 w-9 rounded " + C[h.light]} title={h.units + " units, " + h.rejects + " defects"} /><div className="text-gray-500">{h.hr}:00</div></div>)}</div></div>)}
        {x && x.lines.length === 0 && <div className="rounded border border-gray-200 bg-white p-4 text-sm text-gray-500">No bundles have come off a line today.</div>}
      </div>
    </div>
  );
}
