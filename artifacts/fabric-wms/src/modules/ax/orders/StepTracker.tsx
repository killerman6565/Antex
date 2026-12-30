import { fmtDay } from "../shared";

export type Step = { key: string; name: string; state: "na" | "waiting" | "running" | "done"; plannedStart: string | null; plannedEnd: string | null; actualStart: string | null; actualEnd: string | null; late: boolean; why: string };
export const STEP_KEYS: [string, string][] = [["cord", "Cord"], ["prep", "Prep"], ["main", "Main run"], ["finishing", "Finishing"], ["packing", "Packing"], ["dispatch", "Despatch"]];
const STATE_WORD = { na: "Not needed", waiting: "Waiting", running: "In progress", done: "Done" } as const;

// The steps of an order in a row (five, and the cord first where something is made from another product). The late step has a red border and the word LATE, so the stuck step is obvious without reading colour.
export function StepTracker({ steps }: { steps: Step[] }) {
  return (
    <ol className={"grid gap-2 " + (steps.length > 5 ? "sm:grid-cols-6" : "sm:grid-cols-5")} aria-label="Order steps">
      {steps.map((s) => {
        const late = s.late && s.state !== "done";
        return (
          <li key={s.key} className={"rounded border p-2 text-xs " + (late ? "border-2 border-red-600 bg-red-50" : s.state === "done" ? "border-green-300 bg-green-50" : s.state === "na" ? "border-gray-200 bg-gray-50 text-gray-500" : "border-gray-200 bg-white")}>
            <div className="flex items-center justify-between gap-1"><b className="text-sm">{s.name}</b>{late || s.late ? <span className="rounded bg-red-600 px-1.5 py-0.5 font-bold text-white">LATE</span> : null}</div>
            <div>{s.state === "done" ? <span aria-hidden>&#10003; </span> : null}{STATE_WORD[s.state]}</div>
            {s.state !== "na" ? <div className="mt-1 text-gray-600">
              <div>Planned: {s.plannedEnd ? fmtDay(s.plannedEnd) : "no date"}</div>
              <div>Actual: {s.actualEnd ? fmtDay(s.actualEnd) + " (done)" : s.actualStart ? "started " + fmtDay(s.actualStart) : "not started"}</div>
            </div> : null}
            {s.why ? <div className="mt-1 font-medium text-red-700">{s.why}</div> : null}
          </li>
        );
      })}
    </ol>
  );
}
