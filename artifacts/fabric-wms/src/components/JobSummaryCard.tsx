import { useEffect, useState } from "react";
import { omApi } from "@/lib/erpApi";
import { Badge, fmtDate } from "@/components/erp";
import { JobMoneyCard } from "@/components/JobMoneyCard";

// One card that says how a job is doing: customer, style, units by colour, delivery date, on track or not and why, current step, and
// progress from cut to dispatched. Used on the planning board hover and the Jobs page, and meant for every list that shows a job
// (Today, Management). It reads one endpoint: GET /api/om/jobs/:id/summary.

export type JobSummary = {
  id: string; orderNo: string; status: string; jobStatus: string;
  customer: { id: string; name: string; code: string }; style: { id: string; styleNo: string; name: string; image: string };
  customerPo: string; garmentType: string; lines: string[]; deliveryDate: string; dispatchedDate: string | null;
  colourways: { colour: string; units: Record<string, number> }[]; sized: boolean;
  units: Record<string, number>; progress: { stage: string; done: number; total: number }[];
  onTrack: boolean; state: string; daysLate: number; cause: string;
  aql?: { audited: boolean; latest: { auditNo: string; result: string } | null; blocksShipment: boolean } | null;
  prediction: { method: string; confidence: string; predicted: string | null; note: string; cause?: string; startsOn?: string | null };
  currentStep: { key: string; name: string } | null; lastCompletedStep: { key: string; name: string } | null; lastLateReason: string;
};

// Short memory so moving the mouse across bars does not ask for the same job again and again. A change made on this page forgets it.
const cache = new Map<string, { at: number; data: JobSummary }>();
const inflight = new Map<string, Promise<JobSummary>>();
const TTL = 20_000;

export function forgetJobSummary(id?: string) { if (id) cache.delete(id); else cache.clear(); }

export function useJobSummary(orderId: string | number) {
  const id = String(orderId);
  const [state, setState] = useState<{ data: JobSummary | null; err: string }>(() => ({ data: cache.get(id)?.data ?? null, err: "" }));
  useEffect(() => {
    let live = true;
    const hit = cache.get(id);
    if (hit && Date.now() - hit.at < TTL) { setState({ data: hit.data, err: "" }); return; }
    let p = inflight.get(id);
    if (!p) {
      p = omApi<JobSummary>("/jobs/" + encodeURIComponent(id) + "/summary").then((d) => { cache.set(id, { at: Date.now(), data: d }); return d; }).finally(() => inflight.delete(id));
      inflight.set(id, p);
    }
    p.then((d) => live && setState({ data: d, err: "" })).catch((e) => live && setState({ data: null, err: e.message || "Could not load the job." }));
    return () => { live = false; };
  }, [id]);
  return state;
}

const STAGE_LABEL: Record<string, string> = { cut: "Cut", online: "On line", offline: "Off line", examined: "Examined", packed: "Packed", dispatched: "Dispatched" };
const WHY: Record<string, string> = { none: "", "date passed": "The delivery date has passed", fabric: "Late because the fabric is late", trims: "Late because the trims are late", capacity: "Late because the line does not have the capacity", rate: "Late because the line is running below plan", quality: "Late because of quality rework" };
const BASIS: Record<string, string> = { smv_rate: "line pace", plan: "critical path", delivered: "dispatched", none: "not enough data" };

export function JobSummaryCard({ orderId, compact = false }: { orderId: string | number; compact?: boolean }) {
  const { data: j, err } = useJobSummary(orderId);
  if (err) return <div className="text-sm text-red-700">{err}</div>;
  if (!j) return <div className="text-sm text-gray-500">Loading the job...</div>;
  const sizes = Array.from(new Set(j.colourways.flatMap((c) => Object.keys(c.units))));
  const showSizes = j.sized && sizes.length > 0;
  const why = WHY[j.cause] !== undefined ? WHY[j.cause] : j.cause;
  return (
    <div className="text-sm" data-testid="job-summary-card">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-base font-semibold leading-tight">{j.orderNo || "No PO"}</div>
          <div className="text-gray-600">{j.customer.name}</div>
        </div>
        <Badge value={j.state} />
      </div>
      <div className="mt-2 flex items-center gap-2">
        {j.style.image && <img src={j.style.image} alt="" className="h-12 w-12 rounded border border-gray-200 object-cover" />}
        <div>
          <div className="font-medium">{j.style.styleNo}{j.style.name && j.style.name !== j.style.styleNo ? ": " + j.style.name : ""}</div>
          <div className="text-xs text-gray-500">{j.garmentType}{j.lines.length ? " · " + j.lines.join(", ") : ""}{j.customerPo ? " · PO " + j.customerPo : ""}</div>
        </div>
      </div>

      {j.aql && j.aql.blocksShipment && <div className="mt-2 rounded border border-red-300 bg-red-50 px-2 py-1 text-xs font-medium text-red-800" data-testid="aql-block">AQL audit {j.aql.latest ? j.aql.latest.auditNo : ""} failed: held from shipping until it passes.</div>}
      {j.aql && j.aql.audited && !j.aql.blocksShipment && !compact && <div className="mt-2 text-xs text-green-700">AQL audit {j.aql.latest ? j.aql.latest.auditNo : ""} passed.</div>}
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1">
        <div><dt className="text-xs  text-gray-500">Units</dt><dd className="font-medium">{j.units.ordered.toLocaleString("en-ZA")}</dd></div>
        <div><dt className="text-xs  text-gray-500">Delivery date</dt><dd className="font-medium">{fmtDate(j.deliveryDate) || "Not set"}</dd></div>
        <div className="col-span-2">
          <dt className="text-xs  text-gray-500">{j.state === "delivered" ? "Delivered" : "Expected"}</dt>
          <dd className="font-medium">
            {fmtDate(j.prediction.predicted) || "Not known"}
            {j.daysLate > 0 && <span className="ml-1 text-red-700">({j.daysLate} day{j.daysLate === 1 ? "" : "s"} late)</span>}
            {j.state === "on_track" && <span className="ml-1 text-green-700">(on track)</span>}
            {j.state === "at_risk" && <span className="ml-1 text-amber-700">(at risk)</span>}
          </dd>
          {why && <div className="text-xs text-gray-600">{why}</div>}
          {!compact && j.state !== "delivered" && <div className="text-xs text-gray-500" title={j.prediction.note} data-testid="prediction-basis">Based on {BASIS[j.prediction.method] || j.prediction.method}, {j.prediction.confidence} confidence</div>}
        </div>
        {!compact && j.currentStep && <div className="col-span-2"><dt className="text-xs  text-gray-500">Next step on the critical path</dt><dd>{j.currentStep.name}</dd></div>}
      </dl>

      {!compact && (
        <div className="mt-3 space-y-1">
          {j.progress.filter((p) => p.stage !== "dispatched" || p.done > 0).map((p) => {
            const pct = p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0;
            return (
              <div key={p.stage} className="flex items-center gap-2 text-xs">
                <span className="w-16 text-gray-600">{STAGE_LABEL[p.stage] || p.stage}</span>
                <div className="h-2 flex-1 overflow-hidden rounded bg-gray-100"><div className="h-full bg-primary" style={{ width: pct + "%" }} /></div>
                <span className="w-24 text-right tabular-nums text-gray-600">{p.done.toLocaleString("en-ZA")} / {p.total.toLocaleString("en-ZA")}</span>
              </div>
            );
          })}
        </div>
      )}

      {!compact && j.colourways.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-gray-500"><th className="pr-2 font-medium">Colour</th>{showSizes ? sizes.map((z) => <th key={z} className="px-1 text-right font-medium">{z}</th>) : <th className="px-1 text-right font-medium">Units</th>}</tr></thead>
            <tbody>
              {j.colourways.map((c) => (
                <tr key={c.colour} className="border-t border-gray-100">
                  <td className="pr-2">{c.colour || "(no colour)"}</td>
                  {showSizes ? sizes.map((z) => <td key={z} className="px-1 text-right tabular-nums">{c.units[z] ?? 0}</td>) : <td className="px-1 text-right tabular-nums">{Object.values(c.units).reduce((a, b) => a + b, 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!compact && <JobMoneyCard orderId={Number(orderId)} />}
      {!compact && j.lastLateReason && <div className="mt-2 text-xs text-gray-600">Last late reason: {j.lastLateReason}</div>}
    </div>
  );
}
