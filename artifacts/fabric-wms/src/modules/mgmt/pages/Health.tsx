import { Link } from "wouter";
import { mgmtApi } from "@/lib/erpApi";
import { PageHead, Notice, useLoad, fmtMoney, AsAt } from "@/components/erp";
import { TrendChart, TrendCallout } from "@/components/TrendChart";

// The health check: one card for each area of the business, coloured by its thresholds, with the headline, a 13-week trend and the top three exceptions.
const DOT: Record<string, string> = { green: "bg-green-600", amber: "bg-amber-500", red: "bg-red-600", none: "bg-gray-300" };
const BORDER: Record<string, string> = { green: "border-l-green-600", amber: "border-l-amber-500", red: "border-l-red-600", none: "border-l-gray-300" };
export const show = (v: number | null, unit: string) => (v === null || v === undefined ? "not measured" : unit === "R" ? fmtMoney(v) : v.toLocaleString("en-ZA", { maximumFractionDigits: 1 }) + (unit === "%" ? "%" : ""));
export function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values, 1), w = 150, h = 28;
  const pts = values.map((v, i) => (i * (w / Math.max(1, values.length - 1))).toFixed(1) + "," + (h - (v / max) * (h - 2) - 1).toFixed(1)).join(" ");
  return <svg width={w} height={h} role="img" aria-label="13 week trend"><polyline fill="none" stroke="currentColor" strokeWidth="1.5" points={pts} className="text-gray-600" /></svg>;
}
export function HealthGrid({ d, embedded = false }: { d: any; embedded?: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3" data-testid="health-grid">
      {d.areas.map((a: any) => (
        <div key={a.key} className={"rounded border border-gray-200 border-l-8 bg-white p-3 " + BORDER[a.rag] + (a.rag === "red" ? " pulse-red" : "")} data-testid={"card-" + a.key} data-rag={a.rag}>
          <div className="flex items-center justify-between"><div className="flex items-center gap-2 text-sm font-semibold"><span className={"inline-block h-3 w-3 rounded-full " + DOT[a.rag]} aria-label={a.rag} />{a.label}</div>
            <Link href={a.href} className="text-xs text-primary underline">Open {a.label}</Link></div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-3"><div className="text-2xl font-semibold tabular-nums" data-testid={"headline-" + a.key}>{show(a.headline.value, a.headline.unit)}</div><TrendCallout trend={a.trend} unit={a.headline.unit} /></div>
          <div className="text-xs text-gray-500">{a.headline.label}</div>
          {a.metrics.length > 0 && <div className="mt-1 flex flex-wrap gap-x-3 text-xs">{a.metrics.map((m: any) => <span key={m.key} data-testid={"metric-" + a.key + "-" + m.key}><span className={"mr-1 inline-block h-2 w-2 rounded-full " + DOT[m.rag]} />{m.label}: {show(m.value, m.unit)}</span>)}</div>}
          <div className="mt-2"><div className="mb-0.5 text-xs text-gray-500">{a.series.label}</div>
            <TrendChart weeks={a.series.weeks} values={a.series.values} unit={a.headline.unit === "R" ? "R" : ""} height={embedded ? 150 : 190} label={a.series.label} target={(() => { const m = a.metrics.find((x: any) => x.amber !== null && x.amber !== undefined); return m ? { amber: m.amber, red: m.red, direction: m.direction } : null; })()} /></div>
          <ul className="mt-2 space-y-0.5 text-xs">{a.exceptions.length === 0 ? <li className="text-gray-400">No exceptions.</li> : a.exceptions.map((e: any, i: number) => <li key={i}><Link href={e.href} className="hover:underline">{e.text}</Link></li>)}</ul>
        </div>
      ))}
    </div>
  );
}

export default function Health() {
  const h = useLoad(() => mgmtApi<any>("/health"));
  const d = h.data;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Health check" sub={d ? "As at " + d.asOf + ": " + d.counts.red + " red, " + d.counts.amber + " amber, " + d.counts.green + " green, " + d.counts.none + " with no threshold. Each number is the module's own. Red cards pulse so they are seen first." : ""} />
      <div className="-mt-2 mb-2"><AsAt at={d && d.computedAt} onDone={h.reload} /></div>
      <Notice>{h.err}</Notice>
      {d && <HealthGrid d={d} />}
    </div>
  );
}
