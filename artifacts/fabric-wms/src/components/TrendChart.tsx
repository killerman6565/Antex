import { Bar, BarChart, Line, LineChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// A weekly trend that is big enough to read: axis, grid, the value on hover, and (when the measure has them) the amber and red limits drawn as lines. 13 weeks by default.
export type TrendChartProps = { weeks: string[]; values: number[]; unit?: string; height?: number; target?: { amber: number | null; red: number | null; direction: string | null } | null; label?: string; kind?: "bar" | "line"; trim?: boolean };
const wk = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);
const fmt = (v: number, unit?: string) => (unit === "R" ? "R " + v.toLocaleString("en-ZA", { maximumFractionDigits: 0 }) : v.toLocaleString("en-ZA", { maximumFractionDigits: 1 }) + (unit === "%" ? "%" : ""));

/** Weeks before anything was measured are left out (never fewer than the last 6), so the chart has no empty stretch on its left. */
export function trimLeading(weeks: string[], values: number[], keep = 6): number {
  const first = values.findIndex((v) => v > 0);
  if (first < 0) return 0;
  return Math.min(first, Math.max(0, weeks.length - keep));
}

// Axis labels are short so they never wrap onto two lines: R 340 000 becomes R340k.
const axis = (v: number, unit?: string) => (unit === "R" ? (Math.abs(v) >= 1e6 ? "R" + (v / 1e6).toLocaleString("en-ZA", { maximumFractionDigits: 1 }) + "m" : Math.abs(v) >= 1e3 ? "R" + (v / 1e3).toLocaleString("en-ZA", { maximumFractionDigits: 0 }) + "k" : "R" + v) : fmt(v, unit));

export function TrendChart({ weeks, values, unit, height = 200, target, label, kind = "bar", trim = true }: TrendChartProps) {
  const from = trim ? trimLeading(weeks, values) : 0;
  const data = weeks.slice(from).map((w, i) => ({ w, v: values[from + i] ?? 0 }));
  const have = values.some((v) => v > 0);
  return (
    <div style={{ height }} role="img" aria-label={label || "Weekly trend"} data-testid="trend-chart">
      {!have ? <div className="flex h-full items-center justify-center text-xs text-gray-400">Nothing measured in these weeks yet.</div> : (
        <ResponsiveContainer width="100%" height="100%">
          {kind === "bar" ? <BarChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 0 }} barCategoryGap="18%">
            <CartesianGrid stroke="#eef0ee" vertical={false} />
            <XAxis dataKey="w" tickFormatter={wk} tick={{ fontSize: 10, fill: "#6b7a72" }} interval="preserveStartEnd" tickLine={false} axisLine={{ stroke: "#d9ddd9" }} />
            <YAxis width={44} tick={{ fontSize: 10, fill: "#6b7a72" }} tickLine={false} axisLine={false} tickFormatter={(v: number) => axis(v, unit)} />
            <Tooltip cursor={{ fill: "rgba(0,102,0,0.06)" }} formatter={(v: any) => [fmt(Number(v), unit), label || "This week"]} labelFormatter={(w: any) => "Week of " + wk(String(w))} contentStyle={{ fontSize: 12 }} />
            {target && target.amber !== null && target.amber > 0 && <ReferenceLine y={target.amber} stroke="#d97706" strokeDasharray="4 3" label={{ value: "amber", position: "insideTopRight", fontSize: 9, fill: "#d97706" }} />}
            {target && target.red !== null && target.red > 0 && <ReferenceLine y={target.red} stroke="#dc2626" strokeDasharray="4 3" label={{ value: "red", position: "insideTopRight", fontSize: 9, fill: "#dc2626" }} />}
            <Bar dataKey="v" fill="#006600" radius={[3, 3, 0, 0]} isAnimationActive={false} />
          </BarChart> : <LineChart data={data} margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#eef0ee" vertical={false} />
            <XAxis dataKey="w" tickFormatter={wk} tick={{ fontSize: 10, fill: "#6b7a72" }} interval="preserveStartEnd" tickLine={false} axisLine={{ stroke: "#d9ddd9" }} />
            <YAxis width={44} tick={{ fontSize: 10, fill: "#6b7a72" }} tickLine={false} axisLine={false} tickFormatter={(v: number) => axis(v, unit)} />
            <Tooltip formatter={(v: any) => [fmt(Number(v), unit), label || "This week"]} labelFormatter={(w: any) => "Week of " + wk(String(w))} contentStyle={{ fontSize: 12 }} />
            {target && target.amber !== null && target.amber > 0 && <ReferenceLine y={target.amber} stroke="#d97706" strokeDasharray="4 3" label={{ value: "amber", position: "insideTopRight", fontSize: 9, fill: "#d97706" }} />}
            {target && target.red !== null && target.red > 0 && <ReferenceLine y={target.red} stroke="#dc2626" strokeDasharray="4 3" label={{ value: "red", position: "insideTopRight", fontSize: 9, fill: "#dc2626" }} />}
            <Line type="monotone" dataKey="v" stroke="#006600" strokeWidth={2} dot={{ r: 2.5, fill: "#006600" }} activeDot={{ r: 4 }} isAnimationActive={false} />
          </LineChart>}
        </ResponsiveContainer>
      )}
    </div>
  );
}

/** "Up 12% on last week, better than the 4 week average" with an arrow, coloured by whether the change is good. */
export function TrendCallout({ trend, unit }: { trend: { delta: number; pct: number | null; dir: "up" | "down" | "flat"; good: boolean | null; vsAvg?: number | null } | null | undefined; unit?: string }) {
  if (!trend) return null;
  const tone = trend.good === null ? "text-gray-500" : trend.good ? "text-green-700" : "text-red-700";
  const arrow = trend.dir === "up" ? "▲" : trend.dir === "down" ? "▼" : "▬";
  const text = trend.dir === "flat" ? "No change on last week" : (trend.dir === "up" ? "Up " : "Down ") + (trend.pct !== null ? Math.abs(trend.pct) + "%" : fmt(Math.abs(trend.delta), unit)) + " on last week";
  return <span className={"inline-flex items-center gap-1 text-xs font-medium " + tone} data-testid="trend-callout"><span aria-hidden>{arrow}</span>{text}{trend.vsAvg !== null && trend.vsAvg !== undefined ? <span className="font-normal text-gray-500">, {trend.vsAvg >= 0 ? "+" : ""}{trend.vsAvg}% against the 4 week average</span> : null}</span>;
}
