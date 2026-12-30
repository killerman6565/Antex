import { useLoad } from "@/components/erp";
import { axApi } from "../shared";

type J = { id: number; no: string; product: string };
type Hints = { hints: { machine: string; savedMin: number; first: J; second: J }[]; total: number };

/** Machines where running two waiting jobs the other way round would save changeover time. A suggestion only: the person opens the job and moves it. */
export default function Swaps({ dept, planAt, onOpen }: { dept: string; planAt?: string | null; onOpen: (id: number) => void }) {
  const { data } = useLoad<Hints>(() => axApi("/plan/swaps" + (dept ? "?dept=" + encodeURIComponent(dept) : "")), [dept, planAt]);
  if (!data || !data.hints.length) return null;
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm" aria-label="Changeover time to save">
      <div className="text-sm font-medium">Changeover time you could save</div>
      <ul className="mt-1 divide-y divide-gray-100">
        {data.hints.map((h) => (
          <li key={h.machine} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
            <span><b>{h.machine}</b>: run {h.second.no} ({h.second.product}) before {h.first.no} ({h.first.product}). About {h.savedMin} min less changeover, and nothing is made late.</span>
            <button type="button" className="min-h-[40px] rounded-lg border border-gray-300 px-3 text-sm font-medium" onClick={() => onOpen(h.second.id)}>Open {h.second.no}</button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-gray-500">Press Earlier on the job to do it. Nothing has been changed. The minutes are what the planner allows between those products (est. until enough changeovers are recorded).{data.total > data.hints.length ? " The " + data.hints.length + " biggest of " + data.total + " are shown." : ""}</p>
    </div>
  );
}
