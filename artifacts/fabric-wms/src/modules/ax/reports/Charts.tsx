import { say } from "@/lib/words";
import type { ReactNode } from "react";
import { useReport } from "./kit";

// The three charts from the proposal (slide 11): efficiency by machine against its target, lost time by reason, rejects by day.
// Plain SVG, no gridlines and no value axis: labels sit on the marks and there is one thin baseline.
const G = "#006600", G2 = "#339933", RED = "#CC0000", GREY = "#B3B3B3", INK = "#333333", FONT = "system-ui, sans-serif";
const Panel = ({ title, children, note }: { title: string; children: ReactNode; note?: string }) => (
  <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
    <h2 className="mb-2 text-sm font-semibold text-gray-900">{say(title)}</h2>
    {note ? <p className="py-10 text-center text-sm text-gray-500">{note}</p> : children}
  </div>
);
const t = (x: number, y: number, s: string, anchor: "start" | "middle" | "end" = "middle", size = 11, fill = INK) => <text x={x} y={y} textAnchor={anchor} fontSize={size} fill={fill} fontFamily={FONT}>{s}</text>;

function Efficiency({ machines, target }: { machines: { machine: string; plannedMin: number; uptimePct: number; target: number | null }[]; target: number | null }) {
  // Eight machines spread evenly from the lowest to the highest uptime (the server sends them lowest first), so the chart shows both sides of the target
  const all = machines.filter((m) => m.plannedMin > 0); const rows = all.length <= 8 ? all : Array.from({ length: 8 }, (_, i) => all[Math.round((i * (all.length - 1)) / 7)]); const W = 400, H = 220, base = 190, top = 30, n = rows.length, slot = (W - 60) / Math.max(n, 1), bw = Math.min(40, slot * 0.6);
  const y = (v: number) => base - (Math.min(v, 100) / 100) * (base - top);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={"Efficiency by machine" + (target === null ? "" : " against the " + target + " percent target")}>
      {rows.map((m, i) => { const cx = 10 + slot * (i + 0.5), low = m.target !== null && m.uptimePct < m.target; return (
        <g key={m.machine}><rect x={cx - bw / 2} y={y(m.uptimePct)} width={bw} height={base - y(m.uptimePct)} fill={low ? RED : G} />
          {t(cx, y(m.uptimePct) - 4, m.uptimePct + "%")}{t(cx, base + 15, m.machine, "middle", 10)}</g>); })}
      <line x1={5} x2={W - 55} y1={base} y2={base} stroke={INK} strokeWidth={1} />
      {target !== null && <><line x1={5} x2={W - 55} y1={y(target)} y2={y(target)} stroke={INK} strokeWidth={1} strokeDasharray="4 3" />
      {t(W - 50, y(target) + 4, "Target " + target + "%", "start", 11)}</>}
    </svg>
  );
}

function Lost({ rows }: { rows: { reason: string; pct: number }[] }) {
  const top = rows.slice(0, 6), H = top.length * 32 + 8, lw = 130, bx = lw + 8, max = Math.max(1, ...top.map((r) => r.pct)), bw = 230;
  return (
    <svg viewBox={`0 0 400 ${H}`} className="w-full" role="img" aria-label="Lost time by reason, percent of total">
      {top.map((r, i) => { const y = 4 + i * 32, w = (r.pct / max) * bw; return (
        <g key={r.reason}>{t(lw, y + 19, r.reason.length > 20 ? r.reason.slice(0, 19) + "..." : r.reason, "end", 11)}<rect x={bx} y={y + 4} width={w} height={24} fill={G} />{t(bx + w + 5, y + 20, r.pct + "%", "start")}</g>); })}
      <line x1={bx} x2={bx} y1={0} y2={H} stroke={INK} strokeWidth={1} />
    </svg>
  );
}

function Rejects({ rows }: { rows: { day: string; kg: number }[] }) {
  const W = 400, H = 220, base = 190, top = 40, max = Math.max(1, ...rows.map((r) => r.kg)), n = rows.length, step = (W - 80) / Math.max(n - 1, 1);
  const px = (i: number) => 20 + (n === 1 ? (W - 80) / 2 : i * step), py = (v: number) => base - 20 - (v / max) * (base - 20 - top);
  const labelEvery = Math.ceil(n / 6);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Rejected kilograms by day">
      <line x1={5} x2={W - 55} y1={base} y2={base} stroke={INK} strokeWidth={1} />
      <polyline fill="none" stroke={G} strokeWidth={2} points={rows.map((r, i) => px(i) + "," + py(r.kg)).join(" ")} />
      {rows.map((r, i) => <g key={r.day}><circle cx={px(i)} cy={py(r.kg)} r={3} fill={G} />
        {(n <= 8 || i % labelEvery === 0) && t(px(i), py(r.kg) - 8, r.kg.toFixed(1) + " kg", "middle", 10)}
        {(n <= 8 || i % labelEvery === 0) && t(px(i), base + 15, r.day.slice(8) + "/" + r.day.slice(5, 7), "middle", 10)}</g>)}
      {t(W - 50, py(rows[n - 1]?.kg ?? 0) + 4, "Machine", "start", 11, G2)}
    </svg>
  );
}

export function ProposalCharts({ from, to, dept }: { from: string; to: string; dept: string }) {
  const q = "from=" + from + "&to=" + to + (dept ? "&dept=" + encodeURIComponent(dept) : "");
  const up = useReport<any>("/reports/uptime?" + q), lost = useReport<any>("/reports/lost-time?" + q), rej = useReport<any>("/reports/rejects?" + q);
  const wait = (r: { data: unknown; err: string }) => (r.err ? "Could not load this chart." : !r.data ? "Loading..." : "");
  const machines = up.data?.machines || [], pareto = lost.data?.pareto || [], daily = rej.data?.daily || [];
  return (
    <div className="mb-5 grid gap-3 lg:grid-cols-3">
      <Panel title="Efficiency by machine, % of planned time" note={wait(up) || (machines.some((m: any) => m.plannedMin > 0) ? "" : "No working time in this range yet.")}><Efficiency machines={machines} target={up.data?.total?.target ?? null} /></Panel>
      <Panel title="Lost time by reason, % of total" note={wait(lost) || (pareto.length ? "" : "No stops recorded in this range.")}><Lost rows={pareto} /></Panel>
      <Panel title="Rejects by day, kg" note={wait(rej) || (daily.length ? "" : "No rejects recorded in this range.")}><Rejects rows={daily} /></Panel>
    </div>
  );
}
