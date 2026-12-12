import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import type { Config } from "../lib/calc";
import { minuteRate, type CostSettings } from "@/modules/costing/lib/calc";

// What lost time cost, in rand, for the period chosen at the top of the dashboard.
//   cost = minutes lost x operators affected x the factory minute rate
// The minute rate is the one in the Costing settings (the factory's monthly cost over its productive minutes), the same rate that prices a proposal.
// Everything entered on a line tablet is already in the day records, and what is typed on End of shift is too, so the totals here are the same figures
// End of shift shows. The list underneath is each stop, with who entered it.

type LossRow = { day: string; lineId: string; lost: Record<string, number> };
type LogRow = { id: string; day: string; lineId: string; reason: string; minutes: number; operators: number; operatorMinutes: number; source: string; at: string; by: string };

const BRAND = "hsl(var(--primary))";
const rand = (v: number) => "R " + Math.round(v).toLocaleString("en-ZA");
const rand2 = (v: number) => "R " + v.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n0 = (v: number) => Math.round(v).toLocaleString("en-ZA");
const dmy = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4);

export function LostTimeCost({ cfg, from, to, lineName }: { cfg: Config; from: string; to: string; lineName: (id: string) => string }) {
  const [losses, setLosses] = useState<LossRow[]>([]);
  const [log, setLog] = useState<LogRow[]>([]);
  const [rate, setRate] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    fetch("/api/costing/settings", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: CostSettings | null) => setRate(s && Array.isArray(s.costLines) ? minuteRate(s) : 0))
      .catch(() => setRate(0));
  }, []);
  useEffect(() => {
    if (!from || !to) return;
    setErr("");
    Promise.all([api<{ rows: LossRow[] }>("/losses?from=" + from + "&to=" + to), api<{ rows: LogRow[] }>("/losses/log?from=" + from + "&to=" + to)])
      .then(([a, b]) => { setLosses(a.rows); setLog(b.rows); })
      .catch((e) => setErr(e.message));
  }, [from, to]);

  const m = useMemo(() => {
    const byReason: Record<string, number> = {};
    const byLine: Record<string, number> = {};
    for (const l of losses) for (const [reason, om] of Object.entries(l.lost || {})) {
      const v = Number(om) || 0;
      byReason[reason] = (byReason[reason] || 0) + v;
      byLine[l.lineId] = (byLine[l.lineId] || 0) + v;
    }
    const total = Object.values(byReason).reduce((a, b) => a + b, 0);
    return {
      total,
      reasons: Object.entries(byReason).sort((a, b) => b[1] - a[1]),
      lines: Object.entries(byLine).sort((a, b) => b[1] - a[1]),
    };
  }, [losses]);

  const r = rate || 0;
  const shown = showAll ? log : log.slice(0, 12);
  const top = m.reasons[0];

  return (
    <div className="mb-4 rounded border border-gray-200 bg-white p-4" data-testid="lost-cost">
      <div className="mb-1 text-sm font-semibold">What lost time cost</div>
      <div className="mb-3 text-xs text-gray-500">
        Minutes lost x operators affected x the factory minute rate{r > 0 ? " (" + rand2(r) + " a minute, from the Costing settings)" : ""}. Everything entered on the line tablets and on End of shift is included.
      </div>
      {err && <div className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {rate !== null && r === 0 && (
        <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          There is no factory minute rate yet, so no rand values can be shown. Fill in the cost lines under Costing, Settings. The minutes below are still correct.
        </div>
      )}
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded border border-gray-200 p-3"><div className="text-xs  text-gray-500">Cost of lost time</div><div className="text-2xl font-semibold" style={{ color: BRAND }} data-testid="lost-cost-total">{r > 0 ? rand(m.total * r) : "--"}</div></div>
        <div className="rounded border border-gray-200 p-3"><div className="text-xs  text-gray-500">Operator minutes lost</div><div className="text-2xl font-semibold">{n0(m.total)}</div><div className="text-xs text-gray-500">{(m.total / 60).toFixed(1)} operator hours</div></div>
        <div className="rounded border border-gray-200 p-3"><div className="text-xs  text-gray-500">Biggest cause</div><div className="text-lg font-semibold">{top ? top[0] : "--"}</div><div className="text-xs text-gray-500">{top && r > 0 ? rand(top[1] * r) : ""}</div></div>
        <div className="rounded border border-gray-200 p-3"><div className="text-xs  text-gray-500">Stops logged</div><div className="text-2xl font-semibold">{log.length}</div><div className="text-xs text-gray-500">{log.filter((x) => x.source === "tablet").length} from tablets</div></div>
      </div>

      {m.total === 0 ? (
        <div className="rounded border border-dashed border-gray-300 p-4 text-center text-sm text-gray-500">No lost time was recorded in this period.</div>
      ) : (
        <div className="mb-3 grid gap-3 lg:grid-cols-2">
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2">By reason</th><th className="pr-2 text-right">Operator min</th><th className="text-right">Cost</th></tr></thead>
            <tbody>
              {m.reasons.map(([reason, om]) => (
                <tr key={reason} className="border-t border-gray-100" data-testid={"cost-reason-" + reason}>
                  <td className="py-1 pr-2">{reason}</td><td className="pr-2 text-right">{n0(om)}</td><td className="text-right font-medium">{r > 0 ? rand(om * r) : "--"}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2">By line</th><th className="pr-2 text-right">Operator min</th><th className="text-right">Cost</th></tr></thead>
            <tbody>
              {m.lines.map(([id, om]) => (
                <tr key={id} className="border-t border-gray-100"><td className="py-1 pr-2">{lineName(id)}</td><td className="pr-2 text-right">{n0(om)}</td><td className="text-right font-medium">{r > 0 ? rand(om * r) : "--"}</td></tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}

      {log.length > 0 && (
        <>
          <div className="mb-1 text-sm font-semibold">Every stop</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="lost-log">
              <thead><tr className="text-left text-xs text-gray-500"><th className="py-1 pr-2">When</th><th className="pr-2">Line</th><th className="pr-2">Reason</th><th className="pr-2 text-right">Minutes</th><th className="pr-2 text-right">Operators</th><th className="pr-2 text-right">Cost</th><th>Entered</th></tr></thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.id} className="border-t border-gray-100">
                    <td className="py-1 pr-2 whitespace-nowrap">{dmy(e.day)}{e.source === "tablet" && e.at ? " " + new Date(e.at).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" }) : ""}</td>
                    <td className="pr-2">{lineName(e.lineId)}</td>
                    <td className="pr-2">{e.reason}</td>
                    <td className="pr-2 text-right">{e.minutes}</td>
                    <td className="pr-2 text-right">{e.operators}</td>
                    <td className="pr-2 text-right font-medium">{r > 0 ? rand(e.operatorMinutes * r) : "--"}</td>
                    <td className="text-xs text-gray-500">{e.source === "tablet" ? "Tablet" + (e.by ? ", " + e.by : "") : "End of shift"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {log.length > 12 && <button className="mt-2 text-xs underline" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : "Show all " + log.length}</button>}
        </>
      )}
    </div>
  );
}
