import { fmtM, fmtDateTime, dueDay, RiskPill } from "../shared";
import type { Board, PJob } from "./axis";

// The board as plain tables, one per machine: for keyboard and screen readers, and for anyone who prefers a list.
export default function ListView({ board, jobs, hideIdle, onSelect }: { board: Board; jobs: PJob[]; hideIdle: boolean; onSelect: (j: PJob) => void }) {
  const rows = board.machines.filter((m) => !hideIdle || m.status === "down" || jobs.some((j) => j.machine === m.code));
  if (!rows.length) return <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-6 text-center text-sm text-gray-600">Nothing is planned here yet.</div>;
  return (
    <div className="space-y-3" data-testid="list-view">
      {rows.map((m) => {
        const mj = jobs.filter((j) => j.machine === m.code).sort((a, b) => (Date.parse(a.plannedStart || "") || 0) - (Date.parse(b.plannedStart || "") || 0));
        return (
          <div key={m.code} className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
            <table className="w-full min-w-[900px] table-fixed text-sm">
              <caption className="border-b border-gray-200 bg-gray-50 px-3 py-1.5 text-left text-sm font-semibold">{m.code} <span className="font-normal text-gray-500">{m.name}</span>{m.status === "down" && <span className="ml-2 rounded bg-red-600 px-1.5 py-0.5 text-xs font-medium text-white">Down</span>}</caption>
              {mj.length > 0 && <thead><tr className="text-left text-xs text-gray-500"><th scope="col" className="px-3 py-1 w-[9%]">Job</th><th scope="col" className="px-2 w-[16%]">Customer</th><th scope="col" className="px-2 w-[17%]">Product</th><th scope="col" className="px-2 text-right w-[9%]">Metres</th><th scope="col" className="px-2 w-[6%]">Heads</th><th scope="col" className="px-2 w-[11%]">Starts</th><th scope="col" className="px-2 w-[11%]">Finishes</th><th scope="col" className="px-2 w-[7%]">Due</th><th scope="col" className="px-2 w-[14%]">Status</th></tr></thead>}
              <tbody>
                {mj.length === 0 ? <tr><td className="px-3 py-2 text-xs text-gray-500">{m.status === "down" ? "Marked down: no work planned." : "No jobs planned."}</td></tr> : mj.map((j) => (
                  <tr key={j.id} className="border-t border-gray-100">
                    <td className="px-3 py-1"><button type="button" className="font-semibold text-primary hover:underline" onClick={() => onSelect(j)}>{j.no}</button>{j.draft && <span className="ml-1 rounded border border-dotted border-gray-500 px-1 text-[10px]">draft</span>}{j.kind === "prep" && <span className="ml-1 rounded bg-gray-200 px-1 text-[10px]">{j.prepType || "prep"}</span>}</td>
                    <td className="px-2">{j.customer}</td><td className="px-2">{j.productCode}</td><td className="px-2 text-right">{fmtM(j.metres)}{j.producedM > 0 ? <span className="block text-xs text-gray-500">made {fmtM(j.producedM)}</span> : null}</td><td className="px-2">{j.heads}</td>
                    <td className="px-2">{fmtDateTime(j.plannedStart)}</td><td className="px-2">{fmtDateTime(j.plannedEnd)}</td><td className="px-2">{j.dueIso ? dueDay(j.dueIso) : "None"}</td>
                    <td className="px-2"><RiskPill risk={j.risk} />{j.status !== "planned" && <span className="ml-1 text-xs capitalize text-gray-600">{j.status}</span>}</td>
                  </tr>))}
              </tbody>
            </table>
          </div>);
      })}
    </div>
  );
}
