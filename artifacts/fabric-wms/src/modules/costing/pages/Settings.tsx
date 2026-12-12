import { useEffect, useState } from "react";
import { api } from "../lib/api";
import {
  COST_GROUPS,
  avgDaysPerMonth,
  dailyCost,
  fmtR,
  groupMonthly,
  groupOf,
  inp,
  lineMonthly,
  minuteRate,
  monthlyCost,
  productiveMinutes,
  uid,
  upgradeSettings,
  workDaysPerYear,
  type CostLine,
  type CostSettings,
} from "../lib/calc";

type StrKey = Exclude<keyof CostSettings, "costLines" | "garments">;

const card = "mb-4 rounded border border-gray-200 bg-white p-4";
const num = (v: unknown) => {
  const x = parseFloat(String(v ?? ""));
  return isFinite(x) ? x : 0;
};
const rate3 = (v: number) => "R " + (isFinite(v) ? v : 0).toFixed(3);

export default function Settings({ embedded }: { embedded?: boolean }) {
  const [s, setS] = useState<CostSettings>(upgradeSettings({}));
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api<Partial<CostSettings>>("/settings")
      .then((r) => setS(upgradeSettings(r)))
      .catch((e) => setErr(e.message));
  }, []);

  const set = (k: StrKey, v: string) => setS((p) => ({ ...p, [k]: v }));
  const setLine = (id: string, k: keyof CostLine, v: string) =>
    setS((p) => ({ ...p, costLines: p.costLines.map((l) => (l.id === id ? { ...l, [k]: v } : l)) }));
  const addLine = (group: string) =>
    setS((p) => ({ ...p, costLines: [...p.costLines, { id: uid(), name: "", amount: "", group, period: "monthly" }] }));
  const delLine = (id: string) => setS((p) => ({ ...p, costLines: p.costLines.filter((x) => x.id !== id) }));
  const allPeriod = (period: "monthly" | "annual") =>
    setS((p) => ({ ...p, costLines: p.costLines.map((l) => ({ ...l, period })) }));
  const save = async () => {
    setMsg("");
    setErr("");
    try {
      // Garment types and prices are edited in Settings > Garment types, so keep whatever is stored there now.
      const latest = upgradeSettings(await api<Partial<CostSettings>>("/settings"));
      await api("/settings", { method: "PUT", body: JSON.stringify({ ...s, garments: latest.garments }) });
      setMsg("Saved");
    } catch (e: any) {
      setErr(e.message);
    }
  };

  // Working time, operators and efficiency come from the shift timetable, the operators list and the lines' planning efficiency (see Settings). Tick "Type my own" to use a typed number instead.
  const x = s as any;
  const derived: string[] = Array.isArray(x.derivedKeys) ? x.derivedKeys : [];
  const manual: string[] = Array.isArray(x.manualKeys) ? x.manualKeys : [];
  const SOURCE: Record<string, string> = { operators: "the operators list", hoursPerWeek: "the shift timetable", hoursPerDay: "the shift timetable", daysPerMonth: "the shift timetable", weekdaysInYear: "the calendar", publicHolidays: "the shift timetable's holidays", efficiency: "the lines' planning efficiency" };
  const field = (label: string, k: StrKey, hint?: string) => {
    const fromSource = derived.indexOf(k) >= 0 && manual.indexOf(k) < 0;
    const canToggle = derived.indexOf(k) >= 0;
    return (
      <label className="block text-xs text-gray-600" data-testid={"cost-field-" + k}>
        {label}
        <input className={inp + (fromSource ? " bg-gray-50 text-gray-600" : "")} type="number" readOnly={fromSource} value={String(s[k])} onChange={(e) => set(k, e.target.value)} />
        {fromSource ? <span className="text-[11px] text-gray-500">From {SOURCE[k]}. </span> : hint ? <span className="text-[11px] text-gray-400">{hint}</span> : null}
        {canToggle && (
          <span className="mt-0.5 flex items-center gap-1 text-[11px] text-gray-500">
            <input type="checkbox" checked={!fromSource} onChange={(e) => {
              const on = e.target.checked;
              setS((p) => { const q = p as any; const dv = (q.derivedValues || {})[k]; return { ...q, manualKeys: on ? [...manual, k] : manual.filter((m) => m !== k), [k]: on ? q[k] : (dv !== undefined ? dv : q[k]) } as CostSettings; });
            }} /> Type my own
          </span>
        )}
      </label>
    );
  };

  const minutes = productiveMinutes(s);
  const rate = minuteRate(s);
  const perMin = (v: number) => (minutes > 0 ? v / minutes : 0);
  const calcDays = avgDaysPerMonth(s);

  return (
    <div className={embedded ? "max-w-4xl" : "max-w-4xl p-4 md:p-6"}>
      {!embedded && <h1 className="mb-1 text-xl font-semibold">Factory settings</h1>}
      <p className="mb-4 text-sm text-gray-600">
        The minute rate is monthly salaries, rental, utilities and overheads divided by productive minutes. Material is not
        part of it. The rate itself, what the bills say each category costs and the measured rate live in{" "}
        <a href="/finance/minute-rate" className="text-primary underline" data-testid="rate-home-link">Invoicing, Costs and cash, Factory minute rate</a>.
      </p>
      {err ? <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div> : null}
      {msg ? <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div> : null}

      <div className={card}>
        <div className="mb-2 text-sm font-semibold">Capacity</div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="block text-xs text-gray-600">
            Financial year
            <input className={inp} value={s.fyLabel} placeholder="FY ending Feb 2027" onChange={(e) => set("fyLabel", e.target.value)} />
          </label>
          {field("Direct operators", "operators")}
          {field("Hours per week", "hoursPerWeek")}
          {field("Hours per day", "hoursPerDay")}
          {field("Efficiency %", "efficiency", "Use 100 to match a plain minute rate")}
          {field("Working days per month", "daysPerMonth")}
          {field("Short-time days per month", "shortTimeDays", "Subtracted from working days")}
        </div>
        <div className="mt-2 text-xs text-gray-600">
          Minutes per operator per day: {Math.round(num(s.hoursPerDay) * 60)}. Productive minutes per month:{" "}
          {Math.round(minutes).toLocaleString("en-US")}.
        </div>
      </div>

      <div className={card}>
        <div className="mb-2 text-sm font-semibold">Working days calculator</div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {field("Weekdays in the year", "weekdaysInYear", "Usually 260 or 261")}
          {field("Public holidays on a weekday", "publicHolidays")}
          {field("Shutdown days (December and January)", "shutdownDays")}
          <div className="text-xs text-gray-600">
            Working days per year
            <div className="mt-1 text-lg font-semibold">{workDaysPerYear(s)}</div>
            <div>Monthly average {calcDays.toFixed(1)}</div>
            <button
              className="mt-1 text-xs"
              style={{ color: "#006600" }}
              onClick={() => set("daysPerMonth", String(Math.round(calcDays * 10) / 10))}
            >
              Use calculated days per month
            </button>
          </div>
        </div>
      </div>

      <div className={card}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">Factory costs (R)</div>
          <div className="text-xs text-gray-600">
            Set every line to{" "}
            <button className="underline" onClick={() => allPeriod("annual")}>annual</button> or{" "}
            <button className="underline" onClick={() => allPeriod("monthly")}>monthly</button>. Annual amounts are divided by 12.
          </div>
        </div>
        {COST_GROUPS.map((g) => (
          <div key={g} className="mb-3">
            <div className="mb-1 flex items-center justify-between rounded bg-gray-50 px-2 py-1 text-xs font-semibold text-gray-700">
              <span>{g}</span>
              <span>{fmtR(groupMonthly(s, g))} per month</span>
            </div>
            <div className="space-y-1">
              {s.costLines
                .filter((l) => groupOf(l) === g)
                .map((l) => (
                  <div key={l.id} className="grid grid-cols-[1fr_130px_96px_90px_28px] items-center gap-1">
                    <input className={inp} value={l.name} onChange={(e) => setLine(l.id, "name", e.target.value)} />
                    <input className={inp} type="number" value={l.amount} onChange={(e) => setLine(l.id, "amount", e.target.value)} />
                    <select className={inp} value={l.period || "monthly"} onChange={(e) => setLine(l.id, "period", e.target.value)}>
                      <option value="monthly">per month</option>
                      <option value="annual">per year</option>
                    </select>
                    <span className="text-right text-xs text-gray-500">{fmtR(lineMonthly(l))}</span>
                    <button className="text-gray-400 hover:text-red-700" onClick={() => delLine(l.id)}>x</button>
                  </div>
                ))}
            </div>
            <button className="mt-1 text-xs" style={{ color: "#006600" }} onClick={() => addLine(g)}>
              + Add line to {g.toLowerCase()}
            </button>
          </div>
        ))}
        <div className="text-right text-sm font-semibold">Total per month {fmtR(monthlyCost(s))}</div>
      </div>

      <div className="mb-4 rounded border-2 bg-white p-4" style={{ borderColor: "#006600" }}>
        <div className="text-xs  text-gray-500">Minute rate (live)</div>
        <div className="text-3xl font-semibold">{fmtR(rate)} per minute</div>
        <div className="mt-2 text-xs text-gray-600">
          {fmtR(monthlyCost(s))} divided by {Math.round(minutes).toLocaleString("en-US")} productive minutes (operators x working
          days x hours x 60 x efficiency). Daily cost {fmtR(dailyCost(s))}.
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
          {COST_GROUPS.map((g) => (
            <div key={g} className="rounded bg-gray-50 p-2 text-xs">
              <div className="text-gray-500">{g}</div>
              <div className="text-base font-semibold">{rate3(perMin(groupMonthly(s, g)))}</div>
              <div className="text-gray-500">per minute</div>
            </div>
          ))}
        </div>
      </div>

      <div className={card}>
        <div className="mb-1 text-sm font-semibold">Garment minute costs</div>
        <div className="mb-2 text-xs text-gray-500">The SMV and price of each garment type are edited on the Garment types tab of Settings and copied here when you save there. The cost and margin are worked out from the minute rate above.</div>
        <div className="mb-1 grid grid-cols-[1fr_80px_100px_100px_100px] gap-1 text-xs text-gray-500">
          <span>Garment</span><span>SMV</span><span>Price (R)</span><span>CMT cost</span><span>Margin</span>
        </div>
        <div className="space-y-1">
          {s.garments.map((g) => {
            const cost = num(g.smv) * rate;
            const margin = num(g.price) - cost;
            return (
              <div key={g.id} className="grid grid-cols-[1fr_80px_100px_100px_100px] items-center gap-1 text-sm">
                <span className="truncate">{g.name}</span>
                <span className="text-gray-600">{g.smv || "--"}</span>
                <span className="text-gray-600">{g.price || "--"}</span>
                <span className="text-xs">{fmtR(cost)}</span>
                <span className="text-xs" style={{ color: margin < 0 ? "#b91c1c" : "#15803d" }}>
                  {num(g.price) > 0 ? fmtR(margin) + " (" + ((margin / num(g.price)) * 100).toFixed(0) + "%)" : ""}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className={card}>
        <div className="mb-2 text-sm font-semibold">Proposal defaults</div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {field("Reject allowance %", "rejectRate")}
          {field("Margin %", "markup")}
          {field("Merchandiser per unit (R)", "merchandiser")}
          {field("Finance %", "financePct")}
          {field("Proposal validity (days)", "validityDays")}
        </div>
        <label className="mt-3 block text-xs text-gray-600">
          Terms printed on the proposal
          <textarea className="w-full rounded border border-gray-300 p-2 text-sm" rows={3} value={s.terms} onChange={(e) => set("terms", e.target.value)} />
        </label>
      </div>

      <button className="rounded px-4 py-2 text-sm text-white" style={{ background: "#006600" }} onClick={save}>
        Save settings
      </button>
    </div>
  );
}
