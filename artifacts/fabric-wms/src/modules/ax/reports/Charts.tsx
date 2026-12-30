import { say } from "@/lib/words";
import type { ReactNode } from "react";
import { useReport, HBars, Columns } from "./kit";

// The three charts from the proposal (slide 11): efficiency by machine against its target, lost time by reason, rejects by day.
// Drawn with the shared HTML bars, not scaled pictures, so the words stay the same size on a phone as on a desktop.
const G = "#006600", RED = "#CC0000";
const Panel = ({ title, children, note }: { title: string; children: ReactNode; note?: string }) => (
  <div className="min-w-0 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
    <h2 className="mb-2 text-sm font-semibold text-gray-900">{say(title)}</h2>
    {note ? <p className="py-10 text-center text-sm text-gray-500">{note}</p> : children}
  </div>
);

function Efficiency({ machines, target }: { machines: { machine: string; plannedMin: number; uptimePct: number; target: number | null }[]; target: number | null }) {
  // Eight machines spread evenly from the lowest to the highest uptime (the server sends them lowest first), so the chart shows both sides of the target
  const all = machines.filter((m) => m.plannedMin > 0); const rows = all.length <= 8 ? all : Array.from({ length: 8 }, (_, i) => all[Math.round((i * (all.length - 1)) / 7)]);
  return <HBars labelW={64} valueW={56} max={100} marker={target ?? undefined} markerLabel={target === null ? undefined : "Target " + target + "%"}
    rows={rows.map((m) => ({ label: m.machine, value: Math.min(m.uptimePct, 100), text: m.uptimePct + "%", colour: m.target !== null && m.uptimePct < m.target ? RED : G }))} />;
}
const Lost = ({ rows }: { rows: { reason: string; pct: number }[] }) => <HBars labelW={130} valueW={48} rows={rows.slice(0, 6).map((r) => ({ label: r.reason, value: r.pct, text: r.pct + "%" }))} />;
const Rejects = ({ rows }: { rows: { day: string; kg: number }[] }) => <Columns rows={rows.map((r) => ({ label: r.day.slice(8) + "/" + r.day.slice(5, 7), value: r.kg, text: r.kg.toFixed(1) }))} />;

/** The three reports behind the charts, loaded once for the charts and for the answer at the top of the page. */
export function useProposalData(from: string, to: string, dept: string) {
  const q = "from=" + from + "&to=" + to + (dept ? "&dept=" + encodeURIComponent(dept) : "");
  return { up: useReport<any>("/reports/uptime?" + q), lost: useReport<any>("/reports/lost-time?" + q), rej: useReport<any>("/reports/rejects?" + q) };
}

export function ProposalCharts({ up, lost, rej }: ReturnType<typeof useProposalData>) {
  const wait = (r: { data: unknown; err: string }) => (r.err ? "Could not load this chart." : !r.data ? "Loading..." : "");
  const machines = up.data?.machines || [], pareto = lost.data?.pareto || [], daily = rej.data?.daily || [];
  return (
    <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      <Panel title="Efficiency by machine, % of planned time" note={wait(up) || (machines.some((m: any) => m.plannedMin > 0) ? "" : "No working time in this range yet.")}><Efficiency machines={machines} target={up.data?.total?.target ?? null} /></Panel>
      <Panel title="Lost time by reason, % of total" note={wait(lost) || (pareto.length ? "" : "No stops recorded in this range.")}><Lost rows={pareto} /></Panel>
      <Panel title="Rejects by day, kg" note={wait(rej) || (daily.length ? "" : "No rejects recorded in this range.")}><Rejects rows={daily} /></Panel>
    </div>
  );
}
