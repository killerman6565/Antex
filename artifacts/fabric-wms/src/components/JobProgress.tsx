import { fmtDate } from "@/components/erp";
import type { JobSummary } from "@/components/JobSummaryCard";

// How a job is progressing from cut to dispatched, as a bar, with the date it is expected to be done. Made for the merchandiser, and simple enough to show a customer later.
// Each stage fills as units are scanned (bundles on and off the line, examining, packing, dispatch). The expected date is the system's own prediction (the line's recent pace),
// with the delivery date beside it; the colour says whether the two agree.
const LABEL: Record<string, string> = { cut: "Cut", online: "On the line", offline: "Sewn", examined: "Examined", packed: "Packed", dispatched: "Dispatched" };
const TONE: Record<string, { bg: string; text: string; word: string }> = {
  on_track: { bg: "bg-green-50 border-green-300", text: "text-green-800", word: "On track" },
  delivered: { bg: "bg-green-50 border-green-300", text: "text-green-800", word: "Delivered" },
  at_risk: { bg: "bg-amber-50 border-amber-300", text: "text-amber-900", word: "At risk" },
  late: { bg: "bg-red-50 border-red-300", text: "text-red-800", word: "Late" },
  no_date: { bg: "bg-gray-50 border-gray-300", text: "text-gray-700", word: "No delivery date" },
};

export function JobProgress({ job }: { job: JobSummary }) {
  const tone = TONE[job.state] || TONE.on_track;
  const total = Math.max(1, job.units.ordered || job.progress[0]?.total || 1);
  const pred = job.prediction;
  return (
    <div data-testid="job-progress">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className={"rounded border px-2 py-0.5 text-xs font-semibold " + tone.bg + " " + tone.text} data-testid="job-progress-state">{tone.word}{job.state === "late" && job.daysLate > 0 ? ", " + job.daysLate + " day" + (job.daysLate === 1 ? "" : "s") : ""}</span>
        <span className="text-sm text-gray-700">Delivery date <b>{job.deliveryDate ? fmtDate(job.deliveryDate) : "not set"}</b></span>
        {pred && pred.predicted && job.state !== "delivered" && <span className="text-sm text-gray-700" data-testid="job-progress-expected">Expected off the line <b>{fmtDate(pred.predicted)}</b>{pred.confidence ? " (" + pred.confidence + " confidence)" : ""}</span>}
        {job.state === "delivered" && job.dispatchedDate && <span className="text-sm text-gray-700">Dispatched <b>{fmtDate(job.dispatchedDate)}</b></span>}
      </div>
      <div className="space-y-1.5">
        {job.progress.map((p) => {
          const pct = Math.max(0, Math.min(100, Math.round((p.done / total) * 100)));
          return (
            <div key={p.stage} className="flex items-center gap-2" data-testid={"progress-" + p.stage}>
              <div className="w-24 shrink-0 text-xs text-gray-600">{LABEL[p.stage] || p.stage}</div>
              <div className="h-4 flex-1 overflow-hidden rounded bg-gray-100"><div className="h-full rounded bg-primary" style={{ width: pct + "%" }} /></div>
              <div className="w-28 shrink-0 text-right text-xs tabular-nums text-gray-600">{p.done} of {job.units.ordered} ({pct}%)</div>
            </div>
          );
        })}
      </div>
      {pred && pred.note && <div className="mt-2 text-xs text-gray-500">{pred.note}</div>}
      {job.currentStep && <div className="mt-1 text-xs text-gray-500">Next step on the critical path: <b>{job.currentStep.name}</b></div>}
    </div>
  );
}
