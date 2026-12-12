import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../lib/api";
import { num, type Config } from "../lib/calc";
import { explain } from "@/lib/glossary";
import { TARGET_REASON, addMinutes, emptyMinutes, lostReasonsOf, minutesFor, pct, ratesOf, type HourReason, type LossRow, type Minutes } from "../lib/losses";

// Dashboard section: lost-time drivers, quality and OEE per line, from the End of shift records joined to the
// daily line records (output, operators, minutes, SMV). OEE, availability and performance use only line days that
// have an End of shift record; quality uses only line days with a quality check. Without a record, lost time would
// count as zero and availability would look like 100%.

type DashRow = { day: string; lineId: string; total: number; operators: number; minutesWorked: number; smv: number; slotsFilled: number; hourlyTarget?: number; garment?: string };

// A line whose hourly target looks wrong: it has missed it by a similar margin on most days (made less than 90% of target on at least 60% of
// at least three days), or people have put "Target or SMV too high" under at least three hours. Before blaming the line, check the SMV and
// the units per hour (Settings, Garment types).
const MISS_BELOW = 0.9;
const MISS_SHARE = 0.6;
const MIN_DAYS = 3;
const MIN_SAID = 3;

// Colours checked for colour-blind separation on white: brand green, slate blue; deep red for rejects only.
const BRAND = "hsl(var(--primary))";
const BLUE = "#2b5c9e";
const RED = "#b42318";
const GRID = "#e5e7eb";
const AXIS = { fontSize: 11, fill: "#6b7280" };
const TICK = { fontSize: 12, fill: "#374151" };

const short = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);
const round1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
const hasEff = (r: DashRow) => r.operators > 0 && r.smv > 0 && r.minutesWorked > 0;

/** Rounds shares so they add to exactly 100. */
function shares(values: number[]) {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100);
  const out = exact.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  exact
    .map((e, i) => ({ i, rem: e - Math.floor(e) }))
    .sort((a, b) => b.rem - a.rem)
    .forEach(({ i }) => {
      if (left > 0) {
        out[i] += 1;
        left -= 1;
      }
    });
  return out;
}

function Tile(props: { label: string; value: string; sub?: string; colour?: string; hint?: string }) {
  return (
    <div className="rounded border border-gray-200 bg-white p-3">
      <div className={"text-xs  text-gray-500" + (props.hint ? " cursor-help" : "")} title={props.hint}>{props.label}{props.hint ? <span aria-hidden className="ml-1 text-gray-400">?</span> : null}</div>
      <div className="text-2xl font-semibold" style={{ color: props.colour }}>{props.value}</div>
      {props.sub ? <div className="text-xs text-gray-500">{props.sub}</div> : null}
    </div>
  );
}

function Swatch({ colour, label }: { colour: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colour }} />
      {label}
    </span>
  );
}

export function LossesSection({ cfg, rows, from, to, lineName }: { cfg: Config; rows: DashRow[]; from: string; to: string; lineName: (id: string) => string }) {
  const [losses, setLosses] = useState<LossRow[]>([]);
  const [hours, setHours] = useState<HourReason[]>([]);
  const [err, setErr] = useState("");
  // What a minute of an operator costs the factory (Costing, Settings): monthly costs over the productive minutes. Gives lost time a rand value.
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    fetch("/api/costing/rate")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j) { const x = Number(j.rate); setRate(x > 0 ? x : null); } })
      .catch(() => setRate(null));
  }, []);

  useEffect(() => {
    if (!from || !to) return;
    api<{ rows: HourReason[] }>("/losses/hours?from=" + from + "&to=" + to)
      .then((d) => setHours(d.rows))
      .catch(() => setHours([]));
  }, [from, to]);

  useEffect(() => {
    if (!from || !to) return;
    setErr("");
    api<{ rows: LossRow[] }>("/losses?from=" + from + "&to=" + to)
      .then((d) => setLosses(d.rows))
      .catch((e) => setErr(e.message));
  }, [from, to]);

  const reasons = lostReasonsOf(cfg);
  const oeeTarget = num(cfg.oeeTarget ?? "60") || 60;

  const model = useMemo(() => {
    const byKey = new Map(losses.map((l) => [l.day + "|" + l.lineId, l]));
    const effRows = rows.filter((r) => r.lineId !== "_factory" && hasEff(r));
    const recorded = effRows.filter((r) => byKey.has(r.day + "|" + r.lineId));
    const withQuality = recorded.filter((r) => {
      const q = byKey.get(r.day + "|" + r.lineId)!.quality;
      return !!q && q.checked > 0;
    });

    // Factory: availability and performance over recorded line days; quality over line days with a check
    let rec = emptyMinutes();
    for (const r of recorded) rec = addMinutes(rec, minutesFor(r, byKey.get(r.day + "|" + r.lineId)!, reasons));
    const recRates = ratesOf(rec);
    const factoryOee = recRates.oee;

    // Lost time by reason (all End of shift records in the range, also lines without Line setup)
    const lostMap: Record<string, number> = {};
    for (const l of losses) for (const [k, v] of Object.entries(l.lost || {})) lostMap[k] = (lostMap[k] || 0) + (Number(v) || 0);
    const lostEntries = Object.entries(lostMap).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const lostTotal = lostEntries.reduce((a, [, v]) => a + v, 0);
    const lostShares = shares(lostEntries.map(([, v]) => v));
    const off = new Set(reasons.filter((r) => r.offStandard).map((r) => r.reason));
    const lostRows = lostEntries.map(([reason, minutes], i) => ({ reason, minutes, share: lostShares[i], off: off.has(reason) }));
    const lostBars = lostEntries.slice(0, 8).map(([reason, minutes], i) => ({ reason, hours: Math.round((minutes / 60) * 10) / 10, minutes, share: lostShares[i], off: off.has(reason) }));

    // OEE per line
    const lineIds = Array.from(new Set(recorded.map((r) => r.lineId)));
    const perLine = lineIds
      .map((id) => {
        let m: Minutes = emptyMinutes();
        for (const r of recorded.filter((x) => x.lineId === id)) m = addMinutes(m, minutesFor(r, byKey.get(r.day + "|" + r.lineId)!, reasons));
        const rt = ratesOf(m);
        return { id, name: lineName(id), days: recorded.filter((x) => x.lineId === id).length, lostHours: m.lost / 60, ...rt, oeeBar: round1(rt.oee) };
      })
      .sort((a, b) => (b.oee ?? -1) - (a.oee ?? -1));

    // Quality by day and top defects
    const days = Array.from(new Set(withQuality.map((r) => r.day))).sort();
    const qualityTrend = days.map((d) => {
      let m = emptyMinutes();
      for (const r of withQuality.filter((x) => x.day === d)) m = addMinutes(m, minutesFor(r, byKey.get(r.day + "|" + r.lineId)!, reasons));
      const rt = ratesOf(m);
      return { day: short(d), reject: round1(rt.rejectRate), rework: round1(rt.reworkRate) };
    });
    const defectMap: Record<string, number> = {};
    for (const l of losses) if (l.quality) for (const [k, v] of Object.entries(l.quality.defects || {})) defectMap[k] = (defectMap[k] || 0) + (Number(v) || 0);
    const defectEntries = Object.entries(defectMap).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const defectShares = shares(defectEntries.map(([, v]) => v));
    const defectTotal = defectEntries.reduce((a, [, v]) => a + v, 0);
    const defectBars = defectEntries.slice(0, 8).map(([type, units], i) => ({ type, units, share: defectShares[i] }));

    // Targets worth checking: by line and garment, how far the hourly target was missed and whether people said the target was the problem
    const withTarget = rows.filter((r) => r.lineId !== "_factory" && (r.hourlyTarget || 0) > 0 && r.slotsFilled > 0);
    const groups = new Map<string, DashRow[]>();
    for (const r of withTarget) {
      const key = r.lineId + "|" + (r.garment || "");
      groups.set(key, [...(groups.get(key) || []), r]);
    }
    const targetFlags = Array.from(groups.values())
      .map((g) => {
        const lineId = g[0].lineId;
        const days = new Set(g.map((r) => r.day));
        const goal = g.reduce((a, r) => a + (r.hourlyTarget || 0) * r.slotsFilled, 0);
        const made = g.reduce((a, r) => a + r.total, 0);
        const hoursN = g.reduce((a, r) => a + r.slotsFilled, 0);
        const daysBelow = g.filter((r) => r.total < (r.hourlyTarget || 0) * r.slotsFilled * MISS_BELOW).length;
        const said = hours.filter((h) => h.lineId === lineId && days.has(h.day) && h.reason === TARGET_REASON).length;
        return { key: lineId + "|" + (g[0].garment || ""), name: lineName(lineId), garment: g[0].garment || "", days: g.length, daysBelow, targetPerHour: goal / hoursN, madePerHour: made / hoursN, share: goal > 0 ? (made / goal) * 100 : null as number | null, said };
      })
      .filter((f) => (f.days >= MIN_DAYS && f.share !== null && f.share < MISS_BELOW * 100 && f.daysBelow / f.days >= MISS_SHARE) || f.said >= MIN_SAID)
      .sort((a, b) => (a.share ?? 0) - (b.share ?? 0));

    return { effDays: effRows.length, recorded: recorded.length, withQuality: withQuality.length, rec, recRates, factoryOee, lostBars, lostRows, lostTotal, perLine, qualityTrend, defectBars, defectTotal, targetFlags };
  }, [losses, rows, reasons, lineName, hours]);

  const oeeColour = (v: number | null) => (v === null ? "#6b7280" : v >= oeeTarget ? "#15803d" : v >= oeeTarget - 5 ? "#d97706" : "#b91c1c");
  const noRecords = losses.length === 0;

  return (
    <section className="mb-4" aria-labelledby="losses-heading">
      <div className="mb-2 mt-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="losses-heading" className="text-lg font-semibold">Losses, quality and OEE</h2>
        <Link href="/end-of-shift" className="text-sm underline" style={{ color: BRAND }}>Record End of shift</Link>
      </div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {model.targetFlags.length > 0 && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-3">
          <div className="text-sm font-semibold text-amber-900">Targets worth checking</div>
          <div className="mb-2 text-xs text-amber-900">
            These lines keep missing their hourly target by a similar margin, or people have said the target is the problem. Before blaming the line, check the garment's SMV and units per hour (Settings, Garment types). A line that is always short of an unreachable target teaches nobody anything.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-amber-200 text-left text-xs  text-amber-900">
                  <th className="py-1 pr-3">Line</th><th className="py-1 pr-3">Garment</th><th className="py-1 pr-3 text-right">Days</th><th className="py-1 pr-3 text-right">Target per hour</th><th className="py-1 pr-3 text-right">Made per hour</th><th className="py-1 pr-3 text-right">Of target</th><th className="py-1 text-right">"Target too high" said</th>
                </tr>
              </thead>
              <tbody>
                {model.targetFlags.map((f) => (
                  <tr key={f.key} className="border-b border-amber-100 last:border-0">
                    <td className="py-1 pr-3 font-medium">{f.name}</td>
                    <td className="py-1 pr-3">{f.garment || "-"}</td>
                    <td className="py-1 pr-3 text-right">{f.daysBelow} of {f.days} short</td>
                    <td className="py-1 pr-3 text-right">{Math.round(f.targetPerHour)}</td>
                    <td className="py-1 pr-3 text-right">{Math.round(f.madePerHour)}</td>
                    <td className="py-1 pr-3 text-right font-semibold">{f.share === null ? "-" : Math.round(f.share) + "%"}</td>
                    <td className="py-1 text-right">{f.said ? f.said + " hour" + (f.said === 1 ? "" : "s") : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {noRecords ? (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          No End of shift records in this period. Record each line's lost time and quality check at the end of the shift, and OEE and the loss charts appear here.
        </div>
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile
              label="OEE"
              value={model.factoryOee === null ? "--" : pct(model.factoryOee)}
              sub={"(Output - rejects - reworks) x SMV / minutes at work · target " + oeeTarget + "%"}
              colour={oeeColour(model.factoryOee)}
              hint={explain("oee")}
            />
            <Tile label="Availability" value={pct(model.recRates.availability)} sub="Time not lost to recorded downtime" hint={explain("availability")} />
            <Tile label="Performance" value={pct(model.recRates.performance)} sub="Earned minutes / minutes not lost" hint={explain("performance")} />
            <Tile
              label="Quality (first time right)"
              value={pct(model.recRates.quality)}
              sub={"Rejects " + pct(model.recRates.rejectRate) + " of output · reworks " + pct(model.recRates.reworkRate) + " of output"}
              hint={explain("quality")}
            />
            <Tile label="Lost time" value={Math.round(model.lostTotal / 60).toLocaleString("en-US") + " h"} sub={Math.round(model.lostTotal).toLocaleString("en-US") + " operator minutes recorded"} />
          </div>
          <div className="mb-3 text-xs text-gray-500">
            Based on {model.recorded} of {model.effDays} line days with Line setup that also have an End of shift record ({model.withQuality} with a quality check). OEE here is labour-based for sewing lines: it uses operator minutes, not machine time.
          </div>

          <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded border border-gray-200 bg-white p-3">
              <div className="text-sm font-semibold">Top lost-time drivers</div>
              <div className="mb-1 text-xs text-gray-500">Hours of operator time lost by reason, with each reason's share</div>
              <div className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                <Swatch colour={BRAND} label="Within the line's control" />
                <Swatch colour={BLUE} label="Outside the line's control" />
              </div>
              {model.lostBars.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500">No lost time recorded in this period.</div>
              ) : (
                <div style={{ height: model.lostBars.length * 38 + 16 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={model.lostBars} layout="vertical" margin={{ top: 4, right: 44, bottom: 4, left: 4 }} barCategoryGap={8}>
                      <XAxis type="number" hide domain={[0, "dataMax"]} />
                      <YAxis type="category" dataKey="reason" width={150} tickLine={false} axisLine={false} tick={TICK} />
                      <Tooltip formatter={(_v: any, _n: any, p: any) => [p.payload.hours + " h (" + Math.round(p.payload.minutes).toLocaleString("en-US") + " operator min) · " + p.payload.share + "%", p.payload.off ? "Outside the line's control" : "Within the line's control"]} />
                      <Bar dataKey="hours" radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false}>
                        {model.lostBars.map((b) => <Cell key={b.reason} fill={b.off ? BLUE : BRAND} />)}
                        <LabelList dataKey="share" position="right" formatter={(v: any) => v + "%"} style={{ fontSize: 12, fontWeight: 600, fill: "#1f2937" }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded border border-gray-200 bg-white p-3" data-testid="loss-tree">
              <div className="text-sm font-semibold">What lost time cost</div>
              <div className="mb-2 text-xs text-gray-500">
                Operator minutes lost by reason{rate !== null ? ", at the factory's minute rate of R " + rate.toFixed(2) + " (Costing, Settings)" : ". Set the factory costs in Costing to see rand values"}.
              </div>
              {model.lostRows.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500">No lost time recorded in this period.</div>
              ) : (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs  text-gray-500"><tr><th className="py-1">Reason</th><th className="py-1 text-right">Operator min</th><th className="py-1 text-right">Share</th><th className="py-1 text-right">Value</th></tr></thead>
                  <tbody>
                    {model.lostRows.map((r) => (
                      <tr key={r.reason} className="border-t border-gray-100">
                        <td className="py-1"><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ background: r.off ? BLUE : BRAND }} />{r.reason}{r.off ? <span className="ml-1 text-[11px] text-gray-500">(outside the line's control)</span> : null}</td>
                        <td className="py-1 text-right tabular-nums">{Math.round(r.minutes).toLocaleString("en-ZA")}</td>
                        <td className="py-1 text-right tabular-nums">{r.share}%</td>
                        <td className="py-1 text-right tabular-nums">{rate !== null ? "R " + Math.round(r.minutes * rate).toLocaleString("en-ZA") : "--"}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-gray-300 font-semibold">
                      <td className="py-1">Total</td>
                      <td className="py-1 text-right tabular-nums">{Math.round(model.lostTotal).toLocaleString("en-ZA")}</td>
                      <td className="py-1 text-right">100%</td>
                      <td className="py-1 text-right tabular-nums">{rate !== null ? "R " + Math.round(model.lostTotal * rate).toLocaleString("en-ZA") : "--"}</td>
                    </tr>
                  </tbody>
                </table>
              )}
            </div>

            <div className="rounded border border-gray-200 bg-white p-3">
              <div className="text-sm font-semibold">OEE by line</div>
              <div className="mb-1 text-xs text-gray-500">Dashed line = {oeeTarget}% OEE target · availability, performance and quality in the table below</div>
              {model.perLine.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500">No line days with both Line setup and an End of shift record.</div>
              ) : (
                <div style={{ height: model.perLine.length * 38 + 16 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={model.perLine} layout="vertical" margin={{ top: 4, right: 44, bottom: 4, left: 4 }} barCategoryGap={8}>
                      <XAxis type="number" hide domain={[0, 100]} />
                      <YAxis type="category" dataKey="name" width={120} tickLine={false} axisLine={false} tick={TICK} />
                      <Tooltip formatter={(_v: any, _n: any, p: any) => ["OEE " + pct(p.payload.oee) + " · availability " + pct(p.payload.availability) + " · performance " + pct(p.payload.performance) + " · quality " + (p.payload.quality === null ? "no data" : pct(p.payload.quality)), p.payload.name]} />
                      <ReferenceLine x={oeeTarget} stroke="#111827" strokeDasharray="5 4" strokeWidth={1.5} />
                      <Bar dataKey="oeeBar" radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false}>
                        {model.perLine.map((l) => <Cell key={l.id} fill={oeeColour(l.oee)} />)}
                        <LabelList dataKey="oeeBar" position="right" formatter={(v: any) => (v === null || v === undefined ? "no quality data" : v + "%")} style={{ fontSize: 12, fontWeight: 600, fill: "#1f2937" }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded border border-gray-200 bg-white p-3">
              <div className="text-sm font-semibold">Reject and rework rate by day (%)</div>
              <div className="mb-1 text-xs text-gray-500">Rejects and reworks as a share of the line's total output, all lines</div>
              {model.qualityTrend.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500">No quality checks recorded in this period.</div>
              ) : (
                <div style={{ height: 240 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={model.qualityTrend} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
                      <CartesianGrid vertical={false} stroke={GRID} />
                      <XAxis dataKey="day" tick={AXIS} tickLine={false} axisLine={false} />
                      <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => v + "%"} />
                      <Tooltip formatter={(v: any, n: any) => [v === null ? "--" : v + "%", n]} />
                      <Legend />
                      <Line type="monotone" dataKey="rework" name="Rework %" stroke={BLUE} strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
                      <Line type="monotone" dataKey="reject" name="Reject %" stroke={RED} strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded border border-gray-200 bg-white p-3">
              <div className="text-sm font-semibold">Top quality issues</div>
              <div className="mb-1 text-xs text-gray-500">Share of defective units by defect type · {model.defectTotal.toLocaleString("en-US")} defective units</div>
              {model.defectBars.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500">No defects recorded in this period.</div>
              ) : (
                <div style={{ height: model.defectBars.length * 38 + 16 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={model.defectBars} layout="vertical" margin={{ top: 4, right: 44, bottom: 4, left: 4 }} barCategoryGap={8}>
                      <XAxis type="number" hide domain={[0, "dataMax"]} />
                      <YAxis type="category" dataKey="type" width={190} tickLine={false} axisLine={false} tick={TICK} />
                      <Tooltip formatter={(_v: any, _n: any, p: any) => [p.payload.units.toLocaleString("en-US") + " units · " + p.payload.share + "%", "Defective"]} />
                      <Bar dataKey="units" fill={BRAND} radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false}>
                        <LabelList dataKey="share" position="right" formatter={(v: any) => v + "%"} style={{ fontSize: 12, fontWeight: 600, fill: "#1f2937" }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {model.perLine.length > 0 && (
            <div className="mb-4 overflow-x-auto rounded border border-gray-200 bg-white p-3">
              <div className="mb-2 text-sm font-semibold">OEE by line: the three parts</div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs  text-gray-500">
                    <th className="py-1.5 pr-3">Line</th>
                    <th className="py-1.5 pr-3 text-right">Line days</th>
                    <th className="py-1.5 pr-3 text-right">Lost time</th>
                    <th className="py-1.5 pr-3 text-right">Availability</th>
                    <th className="py-1.5 pr-3 text-right">Performance</th>
                    <th className="py-1.5 pr-3 text-right">Quality</th>
                    <th className="py-1.5 pr-3 text-right">Efficiency</th>
                    <th className="py-1.5 text-right">OEE</th>
                  </tr>
                </thead>
                <tbody>
                  {model.perLine.map((l) => (
                    <tr key={l.id} className="border-b last:border-0">
                      <td className="py-1.5 pr-3 font-medium">{l.name}</td>
                      <td className="py-1.5 pr-3 text-right">{l.days}</td>
                      <td className="py-1.5 pr-3 text-right">{Math.round(l.lostHours).toLocaleString("en-US")} h</td>
                      <td className="py-1.5 pr-3 text-right">{pct(l.availability)}</td>
                      <td className="py-1.5 pr-3 text-right">{pct(l.performance)}</td>
                      <td className="py-1.5 pr-3 text-right">{l.quality === null ? "no data" : pct(l.quality)}</td>
                      <td className="py-1.5 pr-3 text-right">{pct(l.efficiency)}</td>
                      <td className="py-1.5 text-right font-semibold" style={{ color: oeeColour(l.oee) }}>{l.oee === null ? "no quality data" : pct(l.oee)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 font-semibold">
                    <td className="py-1.5 pr-3">Factory</td>
                    <td className="py-1.5 pr-3 text-right">{model.recorded}</td>
                    <td className="py-1.5 pr-3 text-right">{Math.round(model.rec.lost / 60).toLocaleString("en-US")} h</td>
                    <td className="py-1.5 pr-3 text-right">{pct(model.recRates.availability)}</td>
                    <td className="py-1.5 pr-3 text-right">{pct(model.recRates.performance)}</td>
                    <td className="py-1.5 pr-3 text-right">{model.recRates.quality === null ? "no data" : pct(model.recRates.quality)}</td>
                    <td className="py-1.5 pr-3 text-right">{pct(model.recRates.efficiency)}</td>
                    <td className="py-1.5 text-right" style={{ color: oeeColour(model.factoryOee) }}>{model.factoryOee === null ? "--" : pct(model.factoryOee)}</td>
                  </tr>
                </tbody>
              </table>
              <div className="mt-2 text-xs text-gray-500">
                OEE = (output - rejects - reworks) x SMV / minutes at work, which equals efficiency x quality (and availability x performance x quality). Quality = good units / output; reject rate = rejects / output; rework rate = reworks / output. Factory figures add up the minutes and units first, then divide. If downtime is not fully recorded, availability looks high and the unrecorded loss shows up as low performance.
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
