import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { fmtDay, num, todayStr, type Config } from "../lib/calc";
import { calOf, shiftWorking } from "../lib/planCalendar";
import { daysToGo, planStats, type PlanRow } from "../lib/planStats";
import type { AttendanceData, SavedBalance } from "../lib/balanceData";
import type { ActionRow } from "./Actions";
import { DailyQualityLog } from "@/modules/om/components/qms/DailyQualityLog";
import { MeetingAgenda } from "@/modules/om/components/qms/MeetingAgenda";
import { QMS_ENABLED } from "@/lib/features";

const inp = "h-9 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const red = "#006600";
const printCss = "@page { size: A4 landscape; margin: 8mm; } @media print { .huddle-controls { display: none !important; } body { background: #fff; } }";

type DashRow = { day: string; lineId: string; total: number; hourlyTarget: number; slots: number; slotsFilled: number; operators: number; minutesWorked: number; smv: number; rostered: number; absent: number; onLeave: number };

function Tile(props: { label: string; value: string; sub?: string; colour?: string }) {
  return (
    <div className="rounded border border-gray-200 bg-white p-4">
      <div className="text-xs text-gray-500">{props.label}</div>
      <div className="text-3xl font-semibold" style={{ color: props.colour }}>{props.value}</div>
      {props.sub ? <div className="text-sm text-gray-500">{props.sub}</div> : null}
    </div>
  );
}

// The 10-minute stand-up at the board: how yesterday went, what is limiting the line today, what is on the line, what is due.
export default function Huddle() {
  const today = todayStr();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [lineId, setLineId] = useState("");
  const [yDash, setYDash] = useState<DashRow | null>(null);
  const [yFactory, setYFactory] = useState<DashRow | null>(null);
  const [att, setAtt] = useState<AttendanceData | null>(null);
  const [bal, setBal] = useState<SavedBalance | null>(null);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [actions, setActions] = useState<ActionRow[]>([]);
  const [form, setForm] = useState({ title: "", owner: "", due: today });
  const [err, setErr] = useState("");
  const [yQ, setYQ] = useState<{ rejects: number; reworks: number; shortage: number } | null>(null);
  const holidays = useMemo(() => calOf(cfg), [cfg]);
  const yesterday = shiftWorking(today, -1, holidays);

  // What this line scrapped, reworked and was short of yesterday (entered on Enter scores).
  useEffect(() => {
    if (!cfg || !lineId) return;
    let live = true;
    api<{ lineId: string; rejects: number; reworks: number; shortage: number }[]>("/quality?date=" + yesterday)
      .then((r) => { if (live) setYQ(r.find((x) => x.lineId === lineId) || null); })
      .catch(() => { if (live) setYQ(null); });
    return () => { live = false; };
  }, [cfg, lineId, yesterday]);

  useEffect(() => {
    api<Config>("/config").then((c) => {
      setCfg(c);
      setLineId((cur) => cur || (c.lines[0] ? c.lines[0].id : ""));
    }).catch((e) => setErr(e.message));
  }, []);

  const loadActions = () => api<{ actions: ActionRow[] }>("/ext/actions").then((r) => setActions(r.actions)).catch(() => undefined);

  useEffect(() => {
    if (!cfg || !lineId) return;
    let live = true;
    (async () => {
      try {
        const d = await api<{ rows: DashRow[] }>("/ext/dash?from=" + yesterday + "&to=" + yesterday);
        const a = await api<AttendanceData>("/ext/attendance?date=" + today);
        const b = await api<{ data: SavedBalance | null }>("/ext/balance?date=" + today + "&lineId=" + encodeURIComponent(lineId));
        const p = await api<{ plans: PlanRow[] }>("/ext/plan?lineId=" + encodeURIComponent(lineId));
        if (!live) return;
        setYDash(d.rows.find((r) => r.lineId === lineId) || null);
        setYFactory(d.rows.find((r) => r.lineId === "_factory") || null);
        setAtt(a);
        setBal(b.data);
        setPlans(p.plans);
        await loadActions();
      } catch (e: any) {
        if (live) setErr(e.message);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, lineId]);

  const add = async () => {
    setErr("");
    try {
      await api("/ext/actions", { method: "POST", body: JSON.stringify({ title: form.title, owner: form.owner, due: form.due, lineId, source: "huddle", kind: "action" }) });
      setForm({ ...form, title: "" });
      await loadActions();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const done = async (id: string) => {
    try {
      await api("/ext/actions/" + id, { method: "PUT", body: JSON.stringify({ status: "done" }) });
      await loadActions();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  const line = cfg.lines.find((l) => l.id === lineId);
  const goal = yDash ? yDash.hourlyTarget * (yDash.slots || cfg.slots.length) : 0;
  const pctGoal = yDash && goal > 0 ? (yDash.total / goal) * 100 : null;
  const eff = yDash && yDash.operators > 0 && yDash.smv > 0 && yDash.minutesWorked > 0 ? ((yDash.total * yDash.smv) / (yDash.operators * yDash.minutesWorked)) * 100 : null;
  const green = num(cfg.greenFrom) || 75;
  const redBelow = num(cfg.redBelow) || 50;
  const colourFor = (v: number | null) => (v === null ? "#6b7280" : v >= green ? "#15803d" : v < redBelow ? "#b91c1c" : "#d97706");
  // Absence is a factory figure: the roll call covers everybody and people are shared out to the lines each day.
  const yAbs = yFactory && yFactory.rostered > 0 ? (yFactory.absent / yFactory.rostered) * 100 : yDash && yDash.rostered > 0 ? (yDash.absent / yDash.rostered) * 100 : null;
  const tAbs = att ? (att.factory ? att.factory.absentPct : (att.lines.find((l) => l.lineId === lineId) || { absentPct: null }).absentPct) : null;
  const bn = bal && bal.result ? bal.result.stations.find((s) => s.id === bal.result.bottleneckId) : undefined;
  const onLine = plans
    .filter((p) => p.status === "planned" || p.status === "running")
    .map((p) => ({ p, st: planStats(p, holidays, today) }))
    .filter(({ st }) => st.plannedStart <= shiftWorking(today, 5, holidays) || st.actualStart)
    .sort((a, b) => (a.st.plannedStart < b.st.plannedStart ? -1 : 1));
  const due = actions.filter((a) => a.kind === "action" && a.status === "open" && (a.lineId === lineId || a.lineId === "") && a.due && a.due <= today).sort((a, b) => (a.due < b.due ? -1 : 1));
  const flagColour = (f: string) => (f === "red" ? "#b91c1c" : f === "amber" ? "#d97706" : f === "ok" ? "#15803d" : "#6b7280");

  return (
    <div className="max-w-6xl p-4 md:p-6">
      <style>{printCss}</style>
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <div className="mr-auto">
          <h1 className="text-3xl font-semibold" style={{ color: red }}>Huddle: {line ? line.name : ""}</h1>
          <div className="text-gray-600">{fmtDay(today)}. Yesterday is {fmtDay(yesterday)}.</div>
        </div>
        <label className="huddle-controls text-xs text-gray-600">Line
          <select className={inp + " block w-44"} value={lineId} onChange={(e) => setLineId(e.target.value)}>
            {cfg.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <button className="huddle-controls rounded border border-gray-300 bg-white px-3 py-2 text-sm" onClick={() => window.print()}>Print (A4)</button>
      </div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Yesterday's output" value={yDash ? Math.round(yDash.total).toLocaleString("en-ZA") : "--"} sub={yDash ? "Goal " + Math.round(goal).toLocaleString("en-ZA") + (pctGoal !== null ? " (" + Math.round(pctGoal) + "%)" : "") : "No scores entered"} colour={colourFor(pctGoal)} />
        <Tile label="Line efficiency yesterday" value={eff === null ? "--" : Math.round(eff) + "%"} sub={eff === null ? "Needs Line setup saved" : "Output x SMV / (operators x minutes)"} colour={colourFor(eff)} />
        <Tile label="Absenteeism" value={tAbs === null || tAbs === undefined ? "--" : tAbs + "% today"} sub={yAbs === null ? "Yesterday: no attendance" : "Yesterday " + Math.round(yAbs * 10) / 10 + "%"} colour={tAbs ? "#d97706" : undefined} />
        <Tile label="Bottleneck today" value={bn ? bn.name : "--"} sub={bn ? Math.round(bn.capacity * 10) / 10 + " units per hour. Balanced target " + bal!.result.balancedTarget + " per hour" : "No balance saved today"} colour={bn ? red : undefined} />
      </div>
      {!bal && (
        <div className="huddle-controls mb-4 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          No balance saved for today. <Link href="/setup" className="underline">Open Line setup</Link>.
        </div>
      )}

      <div className="mb-4 rounded border border-gray-200 bg-white p-4">
        <div className="mb-2 text-sm font-semibold text-gray-500">Orders on this line</div>
        {onLine.length === 0 ? (
          <div className="text-gray-500">No orders planned. Use the Order plan.</div>
        ) : (
          <table className="w-full text-base">
            <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Order</th><th>Customer</th><th>Sewn / quantity</th><th>Days to go</th><th>Planned end</th><th>Status</th></tr></thead>
            <tbody>
              {onLine.map(({ p, st }) => {
                const left = daysToGo(p, st, holidays, today);
                return (
                  <tr key={p.id} className="border-t border-gray-100">
                    <td className="py-1.5 font-medium">{p.orderNo || "No PO"}<span className="ml-2 text-sm font-normal text-gray-500">{p.style}</span></td>
                    <td>{p.customer}</td>
                    <td>{p.actual.sewn.toLocaleString("en-ZA")} / {p.qty.toLocaleString("en-ZA")} ({Math.round(st.pct)}%)</td>
                    <td className="font-semibold">{left === null ? "--" : left}</td>
                    <td>{fmtDay(st.projectedEnd || st.plannedEnd)}{st.projectedEnd ? " (projected)" : ""}</td>
                    <td style={{ color: flagColour(st.flag) }}>{st.flagText || (p.status === "running" ? "Running" : "Planned")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3">
        <Tile label="Rejects yesterday" value={yQ ? String(yQ.rejects) : "--"} sub={yQ ? "units scrapped on this line" : "Not entered. Use Enter scores."} colour={yQ && yQ.rejects > 0 ? "#b91c1c" : undefined} />
        <Tile label="Reworks yesterday" value={yQ ? String(yQ.reworks) : "--"} sub={yQ ? "units repaired" : "Not entered. Use Enter scores."} colour={yQ && yQ.reworks > 0 ? "#d97706" : undefined} />
      </div>

      {/* The agenda of the morning meeting, from Settings, Quality */}
      {QMS_ENABLED && <div className="mb-4"><MeetingAgenda match={/daily/i} title="Agenda for this meeting" /></div>}

      <div className="mb-4">
        {QMS_ENABLED && <DailyQualityLog date={today} lines={cfg.lines.map((l) => l.name)} defaultLine={line ? line.name : ""} />}
      </div>

      <div className="rounded border border-gray-200 bg-white p-4">
        <div className="mb-2 text-sm font-semibold text-gray-500">Actions due today or overdue</div>
        {due.length === 0 ? (
          <div className="text-gray-500">Nothing due.</div>
        ) : (
          <div className="space-y-1">
            {due.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-3 border-t border-gray-100 py-1.5 first:border-t-0">
                <span className="text-base font-medium">{a.title}</span>
                <span className="text-sm text-gray-500">{a.owner}</span>
                <span className="text-sm font-medium" style={{ color: a.due < today ? "#b91c1c" : "#d97706" }}>{a.due < today ? "Overdue, due " : "Due today "}{fmtDay(a.due)}</span>
                <button className="huddle-controls ml-auto rounded border border-gray-300 px-3 py-1 text-sm" onClick={() => done(a.id)}>Done</button>
              </div>
            ))}
          </div>
        )}
        <div className="huddle-controls mt-3 grid grid-cols-2 gap-2 border-t border-gray-100 pt-3 md:grid-cols-[1fr_160px_150px_auto]">
          <input className={inp} placeholder="New action" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} onKeyDown={(e) => e.key === "Enter" && form.title.trim() && add()} />
          <input className={inp} placeholder="Owner" value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} />
          <input className={inp} type="date" value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} />
          <button className="rounded px-4 py-2 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={!form.title.trim()} onClick={add}>Add action</button>
        </div>
      </div>
    </div>
  );
}
