import { useEffect, useState } from "react";
import { Link } from "wouter";

// The money thread of one job, on every screen that shows a job: what it was quoted at, what its minutes are worth against what a minute costs the factory, and what has been invoiced, paid and is still owed.
type M = { available: boolean; quotedValue: number; standardMinutes: number; factoryRate: number; valueAddedPerMinute: number | null; marginPerMinute: number | null; quotedMarginPct: number | null; invoiced: number; credited: number; paid: number; outstanding: number; penalties: number; stage: string; proposalId: string };
const R = (v: number) => "R " + Math.round(v).toLocaleString("en-ZA");
const STAGES = ["quoted", "ordered", "shipped", "invoiced", "paid"]; const WORD: Record<string, string> = { quoted: "Quoted", ordered: "Ordered", shipped: "Shipped", invoiced: "Invoiced", paid: "Paid" };
const cache = new Map<number, M>();
export function JobMoneyCard({ orderId, compact }: { orderId: number; compact?: boolean }) {
  const [m, setM] = useState<M | null>(cache.get(orderId) || null);
  useEffect(() => { let live = true; fetch("/api/finance/job-money/" + orderId).then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j && j.available) { cache.set(orderId, j); setM(j); } }).catch(() => undefined); return () => { live = false; }; }, [orderId]);
  if (!m) return null;
  const at = STAGES.indexOf(m.stage);
  return (
    <div className="mt-3 rounded border border-gray-200 bg-white p-3 text-xs" data-testid="job-money">
      <div className="mb-1 flex items-center justify-between"><span className="font-semibold  text-gray-500">Money</span><Link href={"~/finance/aftercost/" + orderId} className="text-primary underline">After-costing</Link></div>
      <div className="mb-2 flex items-center gap-1" aria-label={"Money stage: " + WORD[m.stage]}>{STAGES.map((s, i) => <span key={s} className={"flex-1 rounded px-1 py-0.5 text-center " + (i <= at ? "bg-green-100 font-medium text-green-900" : "bg-gray-100 text-gray-400")}>{WORD[s]}</span>)}</div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1">
        <div>Quoted value <b className="tabular-nums">{m.quotedValue ? R(m.quotedValue) : "none yet"}</b></div>
        <div>Invoiced <b className="tabular-nums">{R(m.invoiced - m.credited)}</b></div>
        <div>Paid <b className="tabular-nums">{R(m.paid)}</b></div>
        <div>Still owed <b className={"tabular-nums " + (m.outstanding > 0 ? "text-amber-700" : "")}>{R(m.outstanding)}</b></div>
        {m.penalties > 0 && <div className="col-span-2 text-red-700">Penalties <b className="tabular-nums">{R(m.penalties)}</b></div>}
      </div>
      {!compact && m.valueAddedPerMinute !== null && <div className="mt-2 rounded bg-gray-50 p-2" data-testid="job-minute-value">
        <div>This job earns <b className="tabular-nums">R {m.valueAddedPerMinute.toFixed(2)}</b> a standard minute after materials. A minute costs the factory <b className="tabular-nums">R {m.factoryRate.toFixed(2)}</b>.</div>
        <div className={m.marginPerMinute !== null && m.marginPerMinute < 0 ? "font-medium text-red-700" : "text-green-800"}>{m.marginPerMinute !== null && m.marginPerMinute < 0 ? "Below the factory's cost of a minute by R " + Math.abs(m.marginPerMinute).toFixed(2) : "Above the cost of a minute by R " + (m.marginPerMinute ?? 0).toFixed(2)} ({m.standardMinutes.toLocaleString("en-ZA")} standard minutes)</div>
      </div>}
    </div>
  );
}
