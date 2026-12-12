import { AsAt } from "@/components/erp";
import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { mgmtApi } from "@/lib/erpApi";
import { TrendChart, TrendCallout } from "@/components/TrendChart";

// The dashboard at the top of a module's first page and under each role on Today: the numbers that matter with the change on last week, a readable chart, and the exceptions that
// need action. It reads GET /api/mgmt/dash/:key, which is kept for 60 seconds on the server, so opening a module does not run the calculation again.
type Kpi = { key: string; label: string; value: number | null; unit: string; rag?: string; trend?: any };
type Dash = { key: string; label: string; href: string; asOf: string; kpis: Kpi[]; charts: { key: string; title: string; unit: string; weeks: string[]; values: number[]; target?: any }[]; exceptions: { text: string; href: string }[] };
const DOT: Record<string, string> = { green: "bg-green-600", amber: "bg-amber-500", red: "bg-red-600", none: "bg-gray-300" };
const show = (v: number | null, unit: string) => (v === null || v === undefined ? "not measured" : unit === "R" ? "R " + v.toLocaleString("en-ZA", { maximumFractionDigits: 0 }) : v.toLocaleString("en-ZA", { maximumFractionDigits: 1 }) + (unit === "%" ? "%" : ""));

export function useDash(key: string) {
  return useQuery<Dash>({ queryKey: ["dash", key], queryFn: () => mgmtApi<Dash>("/dash/" + key), staleTime: 60_000, retry: 1 });
}

// The body is laid out so nothing is left empty: call-out tiles share the full row whatever their number, the one chart that has data is a bar chart of the weeks that were measured,
// and "Needs attention" takes the space beside it (or the whole row when there is no chart, or the chart takes the whole row when nothing needs attention).
export function DashBody({ d, chartHeight = 180, maxCharts = 1, tiles = true }: { d: Dash; chartHeight?: number; maxCharts?: number; tiles?: boolean }) {
  const kpis = tiles ? d.kpis.slice(0, 8) : [];
  const charts = d.charts.filter((c) => c.values.some((v) => v > 0)).slice(0, maxCharts);
  const panels = charts.length + (d.exceptions.length ? 1 : 0);
  return (
    <div data-testid={"dash-" + d.key}>
      {kpis.length > 0 && <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
        {kpis.map((k, i) => (
          <div key={k.key} className={"rounded border bg-white p-2.5 " + (i === 0 ? "border-green-700/40 bg-green-50/40" : "border-gray-200")} data-testid="dash-kpi">
            <div className="flex items-center gap-1.5 text-[11px] text-gray-500">{k.rag && k.rag !== "none" && <span className={"inline-block h-2 w-2 rounded-full " + DOT[k.rag]} aria-label={k.rag} />}<span className="line-clamp-2">{k.label}</span></div>
            <div className={"mt-0.5 font-semibold tabular-nums " + (i === 0 ? "text-2xl" : "text-xl")}>{show(k.value, k.unit)}</div>
            {k.trend && <TrendCallout trend={k.trend} unit={k.unit} />}
          </div>
        ))}
      </div>}
      {panels > 0 && <div className={(kpis.length > 0 ? "mt-3 " : "") + "grid gap-3"} style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
        {charts.map((c) => (
          <div key={c.key} className="rounded border border-gray-200 bg-white p-2.5" style={charts.length === 1 && d.exceptions.length ? { gridColumn: "span 2" } : undefined}>
            <div className="mb-1 text-xs font-medium text-gray-600">{c.title}</div>
            <TrendChart weeks={c.weeks} values={c.values} unit={c.unit} target={c.target} height={chartHeight} label={c.title} />
          </div>
        ))}
        {d.exceptions.length > 0 && <div className="rounded border border-gray-200 bg-white p-2.5">
          <div className="mb-1 text-xs font-medium text-gray-600">Needs attention</div>
          <ul className="space-y-1 text-sm">{d.exceptions.slice(0, 6).map((e, i) => <li key={i}><Link href={"~" + e.href} className="hover:underline">{e.text}</Link></li>)}</ul>
        </div>}
      </div>}
    </div>
  );
}

/** The collapsible dashboard on a module's first page. Whether it is open is remembered per module on this device. */
export function ModuleDashboard({ moduleKey, tiles = true }: { moduleKey: string; tiles?: boolean }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem("bma-dash-" + moduleKey) !== "closed"; } catch { return true; } });
  const q = useDash(moduleKey);
  const toggle = () => { const n = !open; setOpen(n); try { localStorage.setItem("bma-dash-" + moduleKey, n ? "open" : "closed"); } catch { /* not remembered */ } };
  if (q.isError) return null; // a module with no dashboard (or the server is busy) simply opens on its page
  return (
    <section className="border-b border-gray-200 bg-gray-50/60 px-4 py-3 md:px-6" data-testid="module-dashboard">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold">{q.data ? q.data.label + " at a glance" : "Dashboard"}{q.data && <span className="ml-2 text-xs font-normal text-gray-500">as at {q.data.asOf} <AsAt at={(q.data as any).computedAt} onDone={() => q.refetch && q.refetch()} /></span>}</h2>
        <button type="button" onClick={toggle} className="text-xs text-primary underline" data-testid="dash-toggle">{open ? "Hide" : "Show"}</button>
      </div>
      {open && (q.data ? <DashBody d={q.data} tiles={tiles} /> : <div className="text-xs text-gray-400">Loading...</div>)}
    </section>
  );
}
