import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../lib/api";
import { num, todayStr, type Config } from "../lib/calc";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";
import { LossesSection } from "../components/LossesSection";
import { LostTimeCost } from "../components/LostTimeCost";

type Row = {
  day: string;
  lineId: string;
  total: number;
  hourlyTarget: number;
  slotsFilled: number;
  slots: number;
  operators: number;
  minutesWorked: number;
  smv: number;
  earnedMinutes: number;
  garment: string;
  orderNo: string;
  customer: string;
  rostered: number;
  absent: number;
  onLeave: number;
  /** minutes behind the efficiency (see the shift calendar): at work, lost outside the line's control, the shift's minutes for the hours scored */
  presentMinutes?: number;
  offStandardMinutes?: number;
  shiftMinutes?: number;
  scoredMinutes?: number;
  presentSource?: string;
  planned: { efficiency: number; output: number; target: number } | null;
};

// The minutes a line-day is judged on: minutes at work less lost time outside the line's control. Days from before the shift calendar
// only have the headcount and minutes worked, and use those.
const availOf = (r: Row) => (r.presentSource && (r.presentMinutes || 0) > 0 ? Math.max(0, r.presentMinutes! - (r.offStandardMinutes || 0)) : r.operators * r.minutesWorked);
type LoadRow = { garment: string; operatorId: string; name: string; days: number; avgLoadMin: number; operations: string[] };
type Profile = { lineId: string; slotId: string; avg: number };

// The period every graph and table on this page covers. This week runs from Monday, this month from the 1st; custom takes any two dates.
const RANGES = [
  { key: "week", label: "This week", days: 0 },
  { key: "month", label: "This month", days: 0 },
  { key: "7", label: "Last 7 days", days: 7 },
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 3 months", days: 90 },
  { key: "custom", label: "Pick the dates", days: 0 },
];
const mondayOf = (d: string) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
};
const windowFor = (key: string, custom: { from: string; to: string }): { from: string; to: string } => {
  const to = todayStr();
  if (key === "week") return { from: mondayOf(to), to };
  if (key === "month") return { from: to.slice(0, 8) + "01", to };
  if (key === "custom") return custom.from && custom.to && custom.from <= custom.to ? custom : { from: shift(to, -29), to };
  const days = (RANGES.find((r) => r.key === key) || RANGES[2]).days || 7;
  return { from: shift(to, -(days - 1)), to };
};

const shift = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const short = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);
const isRun = (r: Row) => r.slotsFilled > 0 || r.total > 0;
const hasEff = (r: Row) => r.operators > 0 && r.smv > 0 && r.minutesWorked > 0;
const round1 = (v: number) => Math.round(v * 10) / 10;

function Tile(props: { label: string; value: string; sub?: string; colour?: string }) {
  return (
    <div className="rounded border border-gray-200 bg-white p-3">
      <div className="text-xs  text-gray-500">{props.label}</div>
      <div className="text-2xl font-semibold" style={{ color: props.colour }}>{props.value}</div>
      {props.sub ? <div className="text-xs text-gray-500">{props.sub}</div> : null}
    </div>
  );
}

export default function Dashboard() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [allRows, setRows] = useState<Row[]>([]);
  const [profile, setProfile] = useState<Profile[]>([]);
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [loads, setLoads] = useState<LoadRow[]>([]);
  const [range, setRange] = useState("7");
  const [custom, setCustom] = useState({ from: shift(todayStr(), -29), to: todayStr() });
  const [win, setWin] = useState({ from: "", to: "" });
  const [err, setErr] = useState("");

  useEffect(() => {
    setErr("");
    const { from, to } = windowFor(range, custom);
    setWin({ from, to });
    (async () => {
      try {
        const c = await api<Config>("/config");
        setCfg(c);
        const d = await api<{ rows: Row[]; profile: Profile[] }>("/ext/dash?from=" + from + "&to=" + to);
        setRows(d.rows);
        setProfile(d.profile);
        setRef(await fetchRef().catch(() => emptyRef()));
        const l = await api<{ rows: LoadRow[] }>("/ext/operator-loads?from=" + from + "&to=" + to).catch(() => ({ rows: [] as LoadRow[] }));
        setLoads(l.rows);
      } catch (e: any) {
        setErr(e.message);
      }
    })();
  }, [range, custom.from, custom.to]);

  // Rows with only attendance (no scores yet) must not count as a production day.
  const rows = useMemo(() => allRows.filter(isRun), [allRows]);
  const green = cfg ? num(cfg.greenFrom) : 75;
  const redBelow = cfg ? num(cfg.redBelow) : 50;
  const colourFor = (v: number | null) => (v === null ? "#6b7280" : v >= green ? "#15803d" : v < redBelow ? "#b91c1c" : "#d97706");
  const lineName = (id: string) => (id === "_factory" ? "Whole factory (roll call)" : ((cfg && cfg.lines.find((l) => l.id === id)) || { name: id }).name);

  const model = useMemo(() => {
    const slotCount = cfg ? cfg.slots.length : 0;
    // The day's goal is the hourly target for the minutes of the day's shift (a short Friday has a smaller goal)
    const goalOf = (r: Row) => (r.shiftMinutes && r.shiftMinutes > 0 ? (r.hourlyTarget * r.shiftMinutes) / 60 : r.hourlyTarget * (r.slots || slotCount));
    const effRows = rows.filter(hasEff);
    const earned = effRows.reduce((a, r) => a + r.total * r.smv, 0);
    const avail = effRows.reduce((a, r) => a + availOf(r), 0);
    const factoryEff = avail > 0 ? (earned / avail) * 100 : null;
    const output = rows.reduce((a, r) => a + r.total, 0);
    const goal = rows.reduce((a, r) => a + goalOf(r), 0);

    const days = Array.from(new Set(rows.map((r) => r.day))).sort();
    const trend = days.map((d) => {
      const rs = rows.filter((r) => r.day === d && hasEff(r));
      const e = rs.reduce((a, r) => a + r.total * r.smv, 0);
      const v = rs.reduce((a, r) => a + availOf(r), 0);
      return { day: short(d), efficiency: v > 0 ? round1((e / v) * 100) : null, output: rows.filter((r) => r.day === d).reduce((a, r) => a + r.total, 0) };
    });

    const lineIds = Array.from(new Set(rows.map((r) => r.lineId)));
    const perLine = lineIds.map((id) => {
      const rs = rows.filter((r) => r.lineId === id);
      const er = rs.filter(hasEff);
      const e = er.reduce((a, r) => a + r.total * r.smv, 0);
      const v = er.reduce((a, r) => a + availOf(r), 0);
      const out = rs.reduce((a, r) => a + r.total, 0);
      const g = rs.reduce((a, r) => a + goalOf(r), 0);
      return { id, name: lineName(id), output: out, goal: g, pctGoal: g > 0 ? (out / g) * 100 : null, efficiency: v > 0 ? (e / v) * 100 : null, days: rs.length };
    });

    const garmentNames = Array.from(new Set(rows.map((r) => r.garment || "Not set")));
    const perGarment = garmentNames.map((name) => {
      const rs = rows.filter((r) => (r.garment || "Not set") === name);
      const er = rs.filter(hasEff);
      const e = er.reduce((a, r) => a + r.total * r.smv, 0);
      const v = er.reduce((a, r) => a + availOf(r), 0);
      const out = rs.reduce((a, r) => a + r.total, 0);
      const filled = rs.reduce((a, r) => a + r.slotsFilled, 0);
      return { name, output: out, perHour: filled > 0 ? out / filled : null, efficiency: v > 0 ? (e / v) * 100 : null, days: rs.length };
    });

    const hourly = (cfg ? cfg.slots : []).map((s) => {
      const ps = profile.filter((p) => p.slotId === s.id);
      const avg = ps.length ? ps.reduce((a, p) => a + p.avg, 0) / ps.length : 0;
      return { slot: s.label, average: round1(avg) };
    });

    // Absenteeism: unplanned absent / rostered. Planned leave is counted separately.
    const attRows = allRows.filter((r) => r.rostered > 0);
    const rostered = attRows.reduce((a, r) => a + r.rostered, 0);
    const absent = attRows.reduce((a, r) => a + r.absent, 0);
    const leave = attRows.reduce((a, r) => a + r.onLeave, 0);
    const absentPct = rostered > 0 ? (absent / rostered) * 100 : null;
    const attDays = Array.from(new Set(attRows.map((r) => r.day))).sort();
    const absTrend = attDays.map((d) => {
      const rs = attRows.filter((r) => r.day === d);
      const ro = rs.reduce((a, r) => a + r.rostered, 0);
      return { day: short(d), absenteeism: ro > 0 ? round1((rs.reduce((a, r) => a + r.absent, 0) / ro) * 100) : null };
    });
    const attLines = Array.from(new Set(attRows.map((r) => r.lineId))).map((id) => {
      const rs = attRows.filter((r) => r.lineId === id);
      const ro = rs.reduce((a, r) => a + r.rostered, 0);
      const ab = rs.reduce((a, r) => a + r.absent, 0);
      const lv = rs.reduce((a, r) => a + r.onLeave, 0);
      return { id, name: lineName(id), rostered: ro, absent: ab, leave: lv, pct: ro > 0 ? (ab / ro) * 100 : null, days: rs.length };
    });
    // Planned balance efficiency next to the efficiency actually achieved on the same days.
    const planRows = allRows.filter((r) => r.planned && r.planned.efficiency > 0);
    const plannedEff = planRows.length ? (planRows.reduce((a, r) => a + (r.planned ? r.planned.efficiency : 0), 0) / planRows.length) * 100 : null;
    const trendPlanned = days.map((d) => {
      const ps = planRows.filter((r) => r.day === d);
      return ps.length ? round1((ps.reduce((a, r) => a + (r.planned ? r.planned.efficiency : 0), 0) / ps.length) * 100) : null;
    });
    perLine.forEach((l: any) => {
      const ps = planRows.filter((r) => r.lineId === l.id);
      l.planned = ps.length ? (ps.reduce((a, r) => a + (r.planned ? r.planned.efficiency : 0), 0) / ps.length) * 100 : null;
    });
    const trendWithPlan = trend.map((t, i) => ({ ...t, planned: trendPlanned[i] }));

    return { factoryEff, output, goal, trend: trendWithPlan, perLine, perGarment, hourly, effDays: effRows.length, absentPct, rostered, absent, leave, absTrend, attLines, plannedEff };
  }, [rows, allRows, profile, cfg]);

  // Skills coverage: operations that fewer than two active operators can do at level 3 or more.
  const coverage = useMemo(() => {
    const active = ref.operators.filter((o) => o.active);
    const thin = ref.operations.filter((op) => active.filter((o) => ((ref.skills.levels[o.id] || {})[op.id] || 0) >= 3).length < 2);
    return { total: ref.operations.length, thin };
  }, [ref]);

  const loadsByGarment = useMemo(() => {
    const names = Array.from(new Set(loads.map((l) => l.garment))).sort();
    return names.map((g) => ({ garment: g, rows: loads.filter((l) => l.garment === g).sort((a, b) => b.avgLoadMin - a.avgLoadMin) }));
  }, [loads]);

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  const pctGoal = model.goal > 0 ? (model.output / model.goal) * 100 : null;

  return (
    <div className="max-w-6xl p-4 md:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Production dashboard</h1>
        <div className="flex flex-wrap items-center gap-2">
          <select className="h-8 rounded border border-gray-300 bg-white px-2 text-sm" value={range} onChange={(e) => setRange(e.target.value)} data-testid="dash-range">
            {RANGES.map((r) => (
              <option key={r.key} value={r.key}>{r.label}</option>
            ))}
          </select>
          {range === "custom" && (
            <>
              <input type="date" className="h-8 rounded border border-gray-300 bg-white px-2 text-sm" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} data-testid="dash-from" />
              <span className="text-xs text-gray-500">to</span>
              <input type="date" className="h-8 rounded border border-gray-300 bg-white px-2 text-sm" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} data-testid="dash-to" />
            </>
          )}
          <span className="text-xs text-gray-500">{win.from && win.to ? win.from.slice(8, 10) + "/" + win.from.slice(5, 7) + " to " + win.to.slice(8, 10) + "/" + win.to.slice(5, 7) : ""}</span>
        </div>
      </div>
      {err ? <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div> : null}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-4">
        <Tile
          label="Line efficiency"
          value={model.factoryEff === null ? "--" : Math.round(model.factoryEff) + "%"}
          sub="Output x SMV / (operators x minutes worked)"
          colour={colourFor(model.factoryEff)}
        />
        <Tile label="Output" value={Math.round(model.output).toLocaleString("en-US")} sub={"Goal " + Math.round(model.goal).toLocaleString("en-US")} />
        <Tile label="Output against goal" value={pctGoal === null ? "--" : Math.round(pctGoal) + "%"} colour={colourFor(pctGoal)} />
        <Tile label="Line days with efficiency" value={String(model.effDays)} sub="Needs Line setup saved for the day" />
        <Tile
          label="Absenteeism"
          value={model.absentPct === null ? "--" : round1(model.absentPct) + "%"}
          sub={model.rostered > 0 ? model.absent + " unplanned absent of " + model.rostered + " rostered days. Leave: " + model.leave : "Do the Roll call under Planning"}
          colour={model.absentPct === null ? undefined : model.absentPct > 10 ? "#b91c1c" : model.absentPct > 5 ? "#d97706" : "#15803d"}
        />
        <Tile label="Planned balance efficiency" value={model.plannedEff === null ? "--" : Math.round(model.plannedEff) + "%"} sub={model.factoryEff === null ? "Actual line efficiency is next to it in the table" : "Actual " + Math.round(model.factoryEff) + "%"} />
        <Tile
          label="Skills coverage"
          value={coverage.total === 0 ? "--" : coverage.thin.length + " of " + coverage.total}
          sub={coverage.total === 0 ? "Add operations in Takt times" : "operations with fewer than 2 operators at level 3 or more"}
          colour={coverage.thin.length > 0 ? "#b91c1c" : coverage.total > 0 ? "#15803d" : undefined}
        />
      </div>
      {coverage.thin.length > 0 && (
        <div className="mb-4 rounded border border-gray-200 bg-white p-3 text-xs text-gray-700">
          <b>Thin skills:</b> {coverage.thin.slice(0, 12).map((o) => o.name).join(", ")}{coverage.thin.length > 12 ? " and " + (coverage.thin.length - 12) + " more" : ""}. See the Skills matrix.
        </div>
      )}

      {model.effDays === 0 ? (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          No efficiency yet. Save Line setup (order, SMV, operators) each morning and enter scores. Efficiency then appears here.
        </div>
      ) : null}

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded border border-gray-200 bg-white p-3">
          <div className="mb-2 text-sm font-semibold">Efficiency by day (%)</div>
          <div style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={model.trend}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="day" />
                <YAxis />
                <Tooltip />
                <Line type="monotone" dataKey="efficiency" name="Actual line efficiency" stroke="#006600" strokeWidth={2} connectNulls />
                <Line type="monotone" dataKey="planned" name="Planned (balance)" stroke="#6b7280" strokeDasharray="5 4" strokeWidth={2} connectNulls />
                <Legend />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="rounded border border-gray-200 bg-white p-3">
          <div className="mb-2 text-sm font-semibold">Average output by time slot</div>
          <div style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={model.hourly}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="slot" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="average" fill="#006600" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="rounded border border-gray-200 bg-white p-3 lg:col-span-2">
          <div className="mb-2 text-sm font-semibold">Output against goal by line</div>
          <div style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={model.perLine}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip />
                <Legend />
                <Bar dataKey="output" name="Output" fill="#006600" />
                <Bar dataKey="goal" name="Goal" fill="#9ca3af" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* What lost time cost in rand, and every stop */}
      <LostTimeCost cfg={cfg} from={win.from} to={win.to} lineName={lineName} />

      {/* Lost time, quality and OEE from the End of shift records */}
      <LossesSection cfg={cfg} rows={rows} from={win.from} to={win.to} lineName={lineName} />

      <div className="mb-4 rounded border border-gray-200 bg-white p-3">
        <div className="mb-2 text-sm font-semibold">By line</div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="py-1">Line</th><th>Output</th><th>Goal</th><th>% of goal</th><th>Efficiency</th><th>Planned (balance)</th><th>Days</th>
            </tr>
          </thead>
          <tbody>
            {model.perLine.map((l) => (
              <tr key={l.id} className="border-t border-gray-100">
                <td className="py-1 font-medium">{l.name}</td>
                <td>{Math.round(l.output).toLocaleString("en-US")}</td>
                <td>{Math.round(l.goal).toLocaleString("en-US")}</td>
                <td style={{ color: colourFor(l.pctGoal) }}>{l.pctGoal === null ? "--" : Math.round(l.pctGoal) + "%"}</td>
                <td style={{ color: colourFor(l.efficiency) }}>{l.efficiency === null ? "--" : Math.round(l.efficiency) + "%"}</td>
                <td>{(l as any).planned === null || (l as any).planned === undefined ? "--" : Math.round((l as any).planned) + "%"}</td>
                <td>{l.days}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="rounded border border-gray-200 bg-white p-3">
        <div className="mb-2 text-sm font-semibold">By garment</div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="py-1">Garment</th><th>Output</th><th>Per hour</th><th>Efficiency</th><th>Line days</th>
            </tr>
          </thead>
          <tbody>
            {model.perGarment.map((g) => (
              <tr key={g.name} className="border-t border-gray-100">
                <td className="py-1 font-medium">{g.name}</td>
                <td>{Math.round(g.output).toLocaleString("en-US")}</td>
                <td>{g.perHour === null ? "--" : round1(g.perHour)}</td>
                <td style={{ color: colourFor(g.efficiency) }}>{g.efficiency === null ? "--" : Math.round(g.efficiency) + "%"}</td>
                <td>{g.days}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded border border-gray-200 bg-white p-3">
          <div className="mb-2 text-sm font-semibold">Absenteeism by day (% of rostered operators absent, unplanned)</div>
          {model.absTrend.length === 0 ? (
            <div className="text-sm text-gray-500">No attendance taken in this period. Do step 3 of Line setup each morning.</div>
          ) : (
            <div style={{ height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={model.absTrend}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="day" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="absenteeism" name="Absenteeism %" fill="#006600" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
        <div className="rounded border border-gray-200 bg-white p-3">
          <div className="mb-2 text-sm font-semibold">Absenteeism by line</div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-500"><th className="py-1">Line</th><th>Rostered days</th><th>Absent</th><th>Planned leave</th><th>Absenteeism</th></tr>
            </thead>
            <tbody>
              {model.attLines.map((l) => (
                <tr key={l.id} className="border-t border-gray-100">
                  <td className="py-1 font-medium">{l.name}</td>
                  <td>{l.rostered}</td>
                  <td>{l.absent}</td>
                  <td>{l.leave}</td>
                  <td>{l.pct === null ? "--" : round1(l.pct) + "%"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-4 rounded border border-gray-200 bg-white p-3">
        <div className="mb-1 text-sm font-semibold">Operator load per garment</div>
        <div className="mb-2 text-xs text-gray-500">Average minutes of work each operator carried per garment on saved balances, and the operations they worked.</div>
        {loadsByGarment.length === 0 ? (
          <div className="text-sm text-gray-500">No saved balances in this period.</div>
        ) : (
          loadsByGarment.map((g) => (
            <div key={g.garment} className="mb-3">
              <div className="text-sm font-medium">{g.garment}</div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500"><th className="py-1">Operator</th><th>Days balanced</th><th>Average load (min per garment)</th><th>Operations</th></tr>
                </thead>
                <tbody>
                  {g.rows.map((r) => (
                    <tr key={r.operatorId} className="border-t border-gray-100">
                      <td className="py-1">{r.name}</td>
                      <td>{r.days}</td>
                      <td>{Math.round(r.avgLoadMin * 100) / 100}</td>
                      <td className="text-xs text-gray-600">{r.operations.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
