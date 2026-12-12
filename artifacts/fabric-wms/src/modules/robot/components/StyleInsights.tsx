export type StyleInsight = {
  garment: string;
  days: number;
  lines: number;
  units: number;
  unitsPerDay: number;
  avgPeople: number;
  smv: number;
  efficiency: number;
  impliedSmv: number;
  verdict: "few-days" | "ok" | "smv-low" | "smv-high";
  verdictText: string;
  topLosses: { reason: string; minutes: number }[];
};

const VERDICT: Record<StyleInsight["verdict"], { label: string; cls: string }> = {
  "few-days": { label: "Too early to say", cls: "bg-gray-100 text-gray-700" },
  ok: { label: "SMV looks right", cls: "bg-green-50 text-green-800" },
  "smv-low": { label: "SMV may be too low", cls: "bg-red-50 text-red-800" },
  "smv-high": { label: "SMV may be generous", cls: "bg-amber-50 text-amber-800" },
};

// What the hourly records say about each garment type. The plan is only as good as its SMV, so this shows where the numbers the plan
// is built on do not match what the floor really did. It suggests; it never changes an SMV.
export function StyleInsightsCard({ rows, planEff }: { rows: StyleInsight[]; planEff: number }) {
  const flagged = rows.filter((r) => r.verdict === "smv-low" || r.verdict === "smv-high").length;
  return (
    <div className="mb-4 rounded border border-gray-200 bg-white p-3">
      <div className="mb-1 text-sm font-semibold">Style performance: is the SMV right?{flagged > 0 ? " (" + flagged + " to look at)" : ""}</div>
      <div className="mb-2 text-xs text-gray-500">
        From the hourly records of the last 60 days. Efficiency is the minutes earned (units x SMV) over the minutes people were there, against the planning efficiency of {Math.round(planEff)}%. Judged only with 3 or more days of output.
      </div>
      {rows.length === 0 ? (
        <div className="text-sm text-gray-500">No hourly output recorded yet.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500">
                <th className="py-1">Garment</th><th className="text-right">Days</th><th className="text-right">Units a day</th><th className="text-right">Efficiency</th><th className="text-right">SMV in use</th><th className="pl-3">What it says</th><th>Biggest losses (operator minutes)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.garment} className="border-t border-gray-100 align-top">
                  <td className="py-1 font-medium">{r.garment}<div className="text-xs font-normal text-gray-500">{r.lines} line{r.lines === 1 ? "" : "s"}, about {r.avgPeople} people</div></td>
                  <td className="text-right">{r.days}</td>
                  <td className="text-right">{r.unitsPerDay.toLocaleString("en-ZA")}</td>
                  <td className="text-right">{Math.round(r.efficiency)}%</td>
                  <td className="text-right">{r.smv}{r.impliedSmv > 0 ? <div className="text-xs text-gray-500">fits {r.impliedSmv}</div> : null}</td>
                  <td className="pl-3">
                    <span className={"inline-block rounded px-2 py-0.5 text-xs font-medium " + VERDICT[r.verdict].cls}>{VERDICT[r.verdict].label}</span>
                    {r.verdict === "smv-low" || r.verdict === "smv-high" ? <div className="mt-1 max-w-md text-xs text-gray-600">{r.verdictText}</div> : null}
                  </td>
                  <td className="text-xs text-gray-600">{r.topLosses.length === 0 ? "--" : r.topLosses.map((l) => l.reason + " " + l.minutes).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
