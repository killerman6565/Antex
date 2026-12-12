import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { dayMinutes, fmtDay, num, todayStr, type Config } from "../lib/calc";
import { buildOps, lc, refLineFor, STATUS_LABEL, taktOpsFor, WORKING, type AttendanceData, type AttendanceOperator, type SavedBalance, type TaktDoc } from "../lib/balanceData";
import { calOf, nextWorking, planEnd } from "../lib/planCalendar";
import type { PlanRow } from "../lib/planStats";
import type { BalanceResult } from "../lib/balance";
import BalancePanel from "../components/BalancePanel";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";
import { usePermissions } from "@/lib/permissions";
import { printHourlySheet } from "@/lib/orderForms";
import { shiftFor } from "@workspace/production-calc";
import { Check } from "lucide-react";

type Run = {
  orderId: string;
  orderNo: string;
  customer: string;
  style: string;
  garmentId: string;
  garment: string;
  smv: string;
  operators: string;
  minutes: string;
  efficiency: string;
};
type Progress = { sewn: number; firstDay: string; days: number };

const blank: Run = { orderId: "", orderNo: "", customer: "", style: "", garmentId: "", garment: "", smv: "", operators: "", minutes: "540", efficiency: "80" };
const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const red = "#006600";
const btn = "rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40";
const STATUS_BUTTONS = ["present", "absent", "late", "leave", "training"];

function Step(props: { n: number; title: string; done: boolean; open: boolean; onToggle: () => void; summary?: string; children: any }) {
  return (
    <section className="mb-3 rounded border border-gray-200 bg-white">
      <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={props.onToggle}>
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm font-semibold"
          style={props.done ? { background: "#15803d", borderColor: "#15803d", color: "#fff" } : { borderColor: "#9ca3af", color: "#4b5563" }}
        >
          {props.done ? <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden /> : props.n}
        </span>
        <span className="font-semibold">{props.title}</span>
        {props.summary ? <span className="truncate text-sm text-gray-500">{props.summary}</span> : null}
        <span className="ml-auto text-gray-400">{props.open ? "▾" : "▸"}</span>
      </button>
      {props.open && <div className="border-t border-gray-100 p-4">{props.children}</div>}
    </section>
  );
}

export default function Setup() {
  const { isAdmin } = usePermissions();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [takt, setTakt] = useState<TaktDoc>({ garments: {} });
  const [orders, setOrders] = useState<any[]>([]);
  // The Morning plan and End of shift open one line on one day with ?line=...&date=...
  const query = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const fromMorning = query.get("from") === "morning";
  const [lineId, setLineId] = useState(query.get("line") || "");
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(query.get("date") || "") ? String(query.get("date")) : todayStr());
  const [run, setRun] = useState<Run>(blank);
  const [att, setAtt] = useState<AttendanceData | null>(null);
  const [attDone, setAttDone] = useState(false);
  const [attVersion, setAttVersion] = useState(0);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [balance, setBalance] = useState<BalanceResult | null>(null);
  const [balanceSaved, setBalanceSaved] = useState(false);
  const [targetSaved, setTargetSaved] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({ 1: true });
  const [history, setHistory] = useState<{ id: string; rows: { day: string; status: string; reason: string }[] } | null>(null);
  const [fromPlan, setFromPlan] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const toggle = (n: number) => setOpen((o) => ({ ...o, [n]: !o[n] }));
  const openOnly = (n: number) => setOpen({ [n]: true });

  // Settings, reference data, the time study and open orders do not depend on the day.
  useEffect(() => {
    (async () => {
      try {
        const c = await api<Config>("/config");
        setCfg(c);
        setLineId((cur) => cur || (c.lines[0] ? c.lines[0].id : ""));
        setRef(await fetchRef().catch(() => emptyRef()));
        const t = await api<TaktDoc>("/takt");
        setTakt({ garments: (t && t.garments) || {} });
        const o = await fetch("/api/om/orders?scope=recent").then((x) => (x.ok ? x.json() : [])).catch(() => []);
        setOrders(Array.isArray(o) ? o : []);
      } catch (e: any) {
        setErr(e.message);
      }
    })();
  }, []);

  // The saved run, attendance and balance for this line and day.
  useEffect(() => {
    if (!cfg || !lineId) return;
    let live = true;
    setMsg("");
    setErr("");
    setTargetSaved("");
    setBalance(null);
    setAttDone(false);
    (async () => {
      try {
        const [saved, a, b] = await Promise.all([
          api<{ runs: Record<string, any> }>("/ext/run?date=" + date),
          api<AttendanceData>("/ext/attendance?date=" + date),
          api<{ data: SavedBalance | null }>("/ext/balance?date=" + date + "&lineId=" + encodeURIComponent(lineId)),
        ]);
        if (!live) return;
        const rl = refLineFor(ref, cfg, lineId);
        const s = saved.runs[lineId];
        // No saved setup for this day: look for the order planned onto this line for today.
        let planned: PlanRow | undefined;
        if (!s) {
          const pl = await api<{ plans: PlanRow[] }>("/ext/plan?lineId=" + encodeURIComponent(lineId)).catch(() => ({ plans: [] as PlanRow[] }));
          const hol = calOf(cfg);
          planned = pl.plans
            .filter((p) => (p.status === "planned" || p.status === "running") && nextWorking(p.startDay, hol) <= date && date <= planEnd(p.startDay, p.plannedDays, hol))
            .sort((a, b) => (a.startDay < b.startDay ? -1 : 1))[0];
        }
        setFromPlan(planned ? planned.orderNo || planned.style || "the plan" : "");
        const pg = planned ? ref.garments.find((g) => lc(g.name) === lc(planned!.garment)) : undefined;
        setRun(
          s
            ? {
                orderId: s.orderId || "",
                orderNo: s.orderNo || "",
                customer: s.customer || "",
                style: s.style || "",
                garmentId: s.garmentId || "",
                garment: s.garment || "",
                smv: s.smv ? String(s.smv) : "",
                operators: s.operators ? String(s.operators) : "",
                minutes: s.minutes ? String(s.minutes) : "540",
                efficiency: s.efficiency ? String(s.efficiency) : "80",
              }
            : {
                ...blank,
                minutes: String(dayMinutes(cfg, date, lineId, rl && num(rl.minutesPerDay) > 0 ? num(rl.minutesPerDay) : 540)),
                efficiency: rl && rl.efficiency ? rl.efficiency : "80",
                ...(planned ? { orderId: planned.orderId, orderNo: planned.orderNo, customer: planned.customer, style: planned.style, garmentId: pg ? pg.id : "", garment: pg ? pg.name : planned.garment, smv: planned.smv ? String(planned.smv) : pg ? pg.smv : "" } : {}),
              },
        );
        setAtt(a);
        setBalanceSaved(!!b.data);
        setBalance(b.data ? b.data.result : null);
        setAttDone(a.operators.some((o) => o.status !== "present"));
        setProgress(null);
      } catch (e: any) {
        if (live) setErr(e.message);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, lineId, date, ref.lines.length]);

  useEffect(() => {
    if (!run.orderId) {
      setProgress(null);
      return;
    }
    api<Progress>("/ext/order-progress?orderId=" + encodeURIComponent(run.orderId)).then(setProgress).catch(() => setProgress(null));
  }, [run.orderId]);

  const openOrders = useMemo(
    () =>
      orders.filter((o) => {
        const open = num(o.orderedQuantity) - num(o.dispatchedQuantity) > 0;
        return open && !/dispatched|complete|cancel/i.test(String(o.status || ""));
      }),
    [orders],
  );
  const order = orders.find((o) => String(o.id) === run.orderId);
  const patch = (p: Partial<Run>) => setRun((s) => ({ ...s, ...p }));

  const refLine = cfg ? refLineFor(ref, cfg, lineId) : undefined;
  const refGarment = ref.garments.find((g) => g.id === run.garmentId);
  const taktOps = cfg ? taktOpsFor(cfg, takt, refGarment) : [];
  const taktBuilt = useMemo(() => buildOps(taktOps, ref), [taktOps, ref]);
  const taktSmv = taktBuilt.ops.reduce((a, o) => a + o.smv, 0);

  const pickGarment = (id: string) => {
    const g = ref.garments.find((x) => x.id === id);
    if (!g) {
      patch({ garmentId: "", garment: "", smv: "" });
      return;
    }
    const ops = cfg ? buildOps(taktOpsFor(cfg, takt, g), ref).ops : [];
    const sum = ops.reduce((a, o) => a + o.smv, 0);
    patch({ garmentId: g.id, garment: g.name, smv: sum > 0 ? String(Math.round(sum * 100) / 100) : g.smv });
  };

  const pickOrder = (id: string) => {
    const o = orders.find((x) => String(x.id) === id);
    if (!o) {
      patch({ orderId: "", orderNo: "", customer: "", style: "" });
      return;
    }
    const g =
      ref.garments.find((x) => lc(x.name) === lc(o.garmentType)) ||
      ref.garments.find((x) => lc(x.name) !== "" && lc(o.garmentType).indexOf(lc(x.name)) >= 0);
    patch({ orderId: String(o.id), orderNo: String(o.orderNo || ""), customer: String(o.client || ""), style: String(o.styleName || "") });
    if (g) pickGarment(g.id);
  };

  // ---- Attendance ----
  const rostered = att ? att.operators.filter((o) => o.homeLineId === lineId) : [];
  const borrowedIn = att ? att.operators.filter((o) => o.workLineId === lineId && o.homeLineId !== lineId && o.status === "moved") : [];
  const canBorrow = att ? att.operators.filter((o) => o.homeLineId !== lineId && o.workLineId !== lineId && WORKING.indexOf(o.status) >= 0 && o.status !== "moved") : [];
  // The factory's paper hourly sheet for this line and day, with the targets the plan gives for each period.
  const printSheet = () => {
    const ops = presentCount > 0 ? presentCount : parseInt(run.operators, 10) || 0;
    const smv = parseFloat(run.smv) || 0;
    const eff = parseFloat(run.efficiency) || 0;
    const perHour = balance ? balance.outputPerHour : smv > 0 && ops > 0 ? (ops * 60 * (eff / 100)) / smv : 0;
    // The day's own hours from the shift calendar (a Friday has fewer than a Monday), each as long as the shift says.
    const day = cfg && cfg.shift ? shiftFor(cfg.shift, date, lineId) : null;
    const slots = day && day.working ? day.slots : undefined;
    const periods = slots ? slots.map((x) => x.minutes) : [60, 60, 45, 60, 60, 30, 60, 60, 60, 45];
    const ht = perHour > 0 ? periods.map((m) => Math.round((perHour * m) / 60)) : undefined;
    const d = date.split("-");
    printHourlySheet({
      date: d.length === 3 ? d[2] + "/" + d[1] + "/" + d[0] : date,
      line: lineName(lineId),
      style: run.garment || run.style,
      operators: ops || "",
      dailyTarget: ht ? ht.reduce((a, b) => a + b, 0) : "",
      taktSeconds: perHour > 0 ? Math.round((3600 / perHour) * 10) / 10 : "",
      hourlyTargets: ht,
      slots: slots ? slots.map((x) => ({ start: x.start, end: x.end, minutes: x.minutes })) : undefined,
      breaks: day && day.working ? day.breaks : undefined,
      patternName: day && day.working && day.pattern ? day.pattern.name : undefined,
    });
  };

  const lineName = (id: string) => (cfg ? (cfg.lines.find((l) => l.id === id) || { name: id || "No line" }).name : id);

  const saveAtt = async (changes: { operatorId: string; status: string; lineId?: string; reason?: string }[]) => {
    setErr("");
    try {
      const r = await api<{ operators: AttendanceOperator[]; lines: AttendanceData["lines"] }>("/ext/attendance", { method: "PUT", body: JSON.stringify({ date, changes }) });
      setAtt((a) => (a ? { ...a, operators: r.operators, lines: r.lines } : a));
      setAttVersion((v) => v + 1);
      const present = r.operators.filter((o) => o.workLineId === lineId && WORKING.indexOf(o.status) >= 0).length;
      patch({ operators: String(present) });
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const showHistory = async (o: AttendanceOperator) => {
    setErr("");
    try {
      const r = await api<{ rows: { day: string; status: string; reason: string }[] }>("/ext/attendance/history?operatorId=" + encodeURIComponent(o.id) + "&days=90");
      setHistory({ id: o.id, rows: r.rows });
    } catch (e: any) {
      setErr(e.message);
    }
  };

  // ---- Target ----
  const presentCount = att ? att.operators.filter((o) => o.workLineId === lineId && WORKING.indexOf(o.status) >= 0).length : 0;
  const operatorsToday = presentCount > 0 ? presentCount : num(run.operators);
  const smv = num(run.smv);
  const minutes = num(run.minutes);
  const eff = num(run.efficiency);
  const simple = smv > 0 && operatorsToday > 0 && minutes > 0 ? { hourly: Math.round((operatorsToday * 60 * (eff / 100)) / smv), daily: Math.round((operatorsToday * minutes * (eff / 100)) / smv) } : null;
  const manual = (() => {
    if (!cfg) return 0;
    const l = cfg.lines.find((x) => x.id === lineId);
    const g = l && l.garmentId ? cfg.garments.find((x) => x.id === l.garmentId) : null;
    return num(g ? g.target : l ? l.target : 0);
  })();
  const hoursDay = minutes / 60;

  const saveRun = async (apply: boolean, override?: number) => {
    setMsg("");
    setErr("");
    try {
      const res = await api<{ hourlyTarget: number | null }>("/ext/run", {
        method: "PUT",
        body: JSON.stringify({ date, lineId, ...run, operators: operatorsToday, applyTarget: apply, targetOverride: override }),
      });
      const t = res.hourlyTarget !== null && res.hourlyTarget !== undefined ? res.hourlyTarget : null;
      setTargetSaved(t !== null ? "Target for " + fmtDay(date) + " set to " + t + " per hour." : "Saved. The target was not changed.");
      setMsg(t !== null ? "Target for " + lineName(lineId) + " set to " + t + " per hour." : "Saved.");
    } catch (e: any) {
      setErr(e.message);
    }
  };

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  const step1Done = !!run.orderId;
  const step2Done = !!run.garmentId && smv > 0 && taktBuilt.ops.length > 0;
  const qtyToSew = order ? Math.max(0, num(order.orderedQuantity) - (progress ? progress.sewn : 0)) : 0;

  return (
    <div className="max-w-5xl p-4 md:p-6">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-xl font-semibold">Line setup</h1>
          {fromMorning && <Link href={"/morning"} className="text-xs underline">Back to Start your lines</Link>}
        </div>
        <label className="text-xs text-gray-600">Line
          <select className={inp + " block w-44"} value={lineId} onChange={(e) => setLineId(e.target.value)}>
            {cfg.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">Date
          <input className={inp + " block w-40"} type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <Link href="/setup/quick" className="pb-1 text-sm underline">Quick setup</Link>
      </div>
      <p className="mb-3 text-sm text-gray-600">
        Five steps each morning: the order, the garment, who is in, the balance and the target. Open any step to change it. Quick setup is the old single form, for days without a balance.
      </p>
      {err ? <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div> : null}
      {msg ? <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div> : null}
      {!refLine && ref.lines.length > 0 ? (
        <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          {lineName(lineId)} is not linked to a line in Reference data, so its operators, allowance and machines are not known. Link it under Line details.
        </div>
      ) : null}

      <Step n={1} title="Order" done={step1Done} open={!!open[1]} onToggle={() => toggle(1)} summary={run.orderNo ? run.orderNo + " | " + run.customer + " | " + run.style : "No order selected"}>
        {fromPlan && <div className="mb-2 text-xs text-gray-600">Filled from the order plan ({fromPlan}). Change it below if the floor is running something else.</div>}
        <label className="block text-xs text-gray-600">
          Order on this line
          <select className={inp} value={run.orderId} onChange={(e) => pickOrder(e.target.value)}>
            <option value="">No order selected</option>
            {openOrders.map((o) => (
              <option key={o.id} value={String(o.id)}>{(o.orderNo || "No PO") + " | " + (o.client || "") + " | " + (o.styleName || "") + " | " + (o.garmentType || "")}</option>
            ))}
            {run.orderId && !openOrders.some((o) => String(o.id) === run.orderId) ? <option value={run.orderId}>{run.orderNo + " | " + run.customer}</option> : null}
          </select>
        </label>
        {run.orderId && (
          <div className="mt-3 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
            <div><div className="text-xs text-gray-500">Customer</div><b>{run.customer || "--"}</b></div>
            <div><div className="text-xs text-gray-500">Style</div><b>{run.style || "--"}</b></div>
            <div><div className="text-xs text-gray-500">Order quantity</div><b>{order ? num(order.orderedQuantity).toLocaleString("en-ZA") : "--"}</b></div>
            <div><div className="text-xs text-gray-500">Sewn to date</div><b>{progress ? progress.sewn.toLocaleString("en-ZA") : 0}</b>{order ? <span className="text-xs text-gray-500"> ({qtyToSew.toLocaleString("en-ZA")} left)</span> : null}</div>
          </div>
        )}
        <div className="mt-3"><button className={btn} onClick={() => openOnly(2)}>Next: garment</button></div>
      </Step>

      <Step n={2} title="Garment and SMV" done={step2Done} open={!!open[2]} onToggle={() => toggle(2)} summary={run.garment ? run.garment + " | SMV " + (smv > 0 ? smv : "--") : "No garment selected"}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="block text-xs text-gray-600">
            Garment type
            <select className={inp} value={run.garmentId} onChange={(e) => pickGarment(e.target.value)}>
              <option value="">Select garment type</option>
              {ref.garments.map((g) => <option key={g.id} value={g.id}>{g.name + (g.smv ? " (" + g.smv + " min)" : " (no SMV)")}</option>)}
            </select>
          </label>
          <label className="block text-xs text-gray-600">
            SMV (minutes per garment)
            <input className={inp} type="number" step="0.01" value={run.smv} onChange={(e) => patch({ smv: e.target.value })} />
          </label>
        </div>
        {ref.garments.length === 0 && <div className="mt-2 text-sm text-amber-800">No garment types yet. An admin adds them in Reference data.</div>}
        {run.garmentId && taktBuilt.ops.length === 0 && (
          <div className="mt-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
            Balance needs a time study. Go to <Link href="/takt" className="underline">Takt times</Link>.
          </div>
        )}
        {taktBuilt.ops.length > 0 && (
          <div className="mt-3">
            <div className="mb-1 text-xs text-gray-500">Time study: {taktBuilt.ops.length} operations, total {Math.round(taktSmv * 100) / 100} minutes per garment (= SMV)</div>
            <div className="flex flex-wrap gap-1">
              {taktBuilt.ops.map((o) => (
                <span key={o.operationId} className="rounded-full border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs">{o.seq}. {o.name} <span className="text-gray-500">{Math.round(o.smv * 60)} s</span></span>
              ))}
            </div>
            {taktBuilt.skipped.length > 0 && <div className="mt-1 text-xs text-amber-800">Left out of the balance (no library link or no time): {taktBuilt.skipped.join(", ")}.</div>}
          </div>
        )}
        <div className="mt-3"><button className={btn} onClick={() => openOnly(3)}>Next: attendance</button></div>
      </Step>

      <Step
        n={3}
        title="Who is on this line"
        done={attDone}
        open={!!open[3]}
        onToggle={() => toggle(3)}
        summary={att ? presentCount + " on " + lineName(lineId) + (att.factory ? " | " + att.factory.present + " in today across the factory" : "") : undefined}
      >
        <div className="mb-2 text-xs text-gray-600">
          <Link href="/morning" className="underline">Start your lines</Link> does the roll call and shares the people out to the lines for you. This step shows who ended up on {lineName(lineId)} and lets you add or release someone by hand.
        </div>
        {rostered.length === 0 && borrowedIn.length === 0 ? (
          <div className="text-sm text-amber-800">
            Nobody is on {lineName(lineId)} yet. <Link href="/morning" className="underline">Start your lines</Link> shares the people out for every line at once, or add someone below.
          </div>
        ) : (
          <div className="space-y-1">
            {rostered.map((o) => {
              const movedAway = o.status === "moved";
              return (
                <div key={o.id} className={"flex flex-wrap items-center gap-2 rounded border px-2 py-1 " + (o.status === "present" ? "border-gray-100" : "border-amber-200 bg-amber-50")}>
                  <span className="w-40 truncate text-sm font-medium">{o.name}</span>
                  {movedAway ? (
                    <>
                      <span className="text-sm text-gray-600">Working on {lineName(o.workLineId)}</span>
                      <button className="text-xs underline" onClick={() => saveAtt([{ operatorId: o.id, status: "present" }])}>Bring back</button>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex overflow-hidden rounded border border-gray-300">
                        {STATUS_BUTTONS.map((s) => (
                          <button key={s} className={"px-2.5 py-1 text-xs " + (o.status === s ? "text-white" : "bg-white hover:bg-gray-50")} style={o.status === s ? { background: s === "present" ? "#15803d" : s === "absent" ? "#b91c1c" : "#d97706" } : undefined} onClick={() => saveAtt([{ operatorId: o.id, status: s, reason: s === o.status ? o.reason : "" }])}>
                            {STATUS_LABEL[s]}
                          </button>
                        ))}
                      </span>
                      {o.status !== "present" && att && (
                        <select className="h-7 rounded border border-gray-300 bg-white px-1 text-xs" value={o.reason} onChange={(e) => saveAtt([{ operatorId: o.id, status: o.status, reason: e.target.value }])}>
                          <option value="">Reason</option>
                          {att.reasons.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                        </select>
                      )}
                    </>
                  )}
                  {isAdmin && <button className="ml-auto text-xs text-gray-400 underline" onClick={() => showHistory(o)}>History</button>}
                </div>
              );
            })}
            {borrowedIn.map((o) => (
              <div key={o.id} className="flex flex-wrap items-center gap-2 rounded border border-blue-200 bg-blue-50 px-2 py-1">
                <span className="w-40 truncate text-sm font-medium">{o.name}</span>
                <span className="text-sm text-gray-600">{o.homeLineId ? "Borrowed from " + lineName(o.homeLineId) : "Shared out from the pool"}</span>
                <button className="text-xs underline" onClick={() => saveAtt([{ operatorId: o.id, status: "present" }])}>{o.homeLineId ? "Send back" : "Release"}</button>
              </div>
            ))}
          </div>
        )}
        {history && (
          <div className="mt-3 rounded border border-gray-200 bg-gray-50 p-2 text-xs">
            <div className="mb-1 font-semibold">Absence history, last 90 days (admins only)</div>
            {history.rows.length === 0 ? <div>No absences recorded.</div> : history.rows.map((r, i) => <div key={i}>{fmtDay(r.day)}: {STATUS_LABEL[r.status] || r.status}{r.reason ? " (" + r.reason + ")" : ""}</div>)}
            <button className="mt-1 underline" onClick={() => setHistory(null)}>Close</button>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {canBorrow.length > 0 && (
            <select className="h-8 rounded border border-gray-300 bg-white px-2 text-sm" value="" onChange={(e) => e.target.value && saveAtt([{ operatorId: e.target.value, status: "moved", lineId }])}>
              <option value="">Add a person to this line...</option>
              {canBorrow.map((o) => <option key={o.id} value={o.id}>{o.name + (o.homeLineId ? " (" + lineName(o.homeLineId) + ")" : "")}</option>)}
            </select>
          )}
          {att && att.factory && (
            <span className="text-sm">
              <b>{presentCount}</b> on this line. Whole factory: <b>{att.factory.present}</b> in of <b>{att.factory.rostered}</b>, absenteeism <b>{att.factory.absentPct === null ? "--" : att.factory.absentPct + "%"}</b> ({att.factory.absent} absent{att.factory.onLeave ? ", " + att.factory.onLeave + " on planned leave" : ""}).
            </span>
          )}
        </div>
        <div className="mt-3 flex gap-3">
          <button className={btn} style={{ background: red, color: "#fff", borderColor: red }} onClick={() => { setAttDone(true); openOnly(4); }}>Attendance is correct, next: balance</button>
        </div>
      </Step>

      <Step n={4} title="Balance" done={balanceSaved} open={!!open[4]} onToggle={() => toggle(4)} summary={balance ? Math.round(balance.outputPerHour) + " per hour | balanced target " + balance.balancedTarget + " | efficiency " + Math.round(balance.balanceEfficiency * 100) + "%" : "Not saved for this day"}>
        {open[4] && (
          <BalancePanel
            lineId={lineId}
            date={date}
            garmentRefId={run.garmentId || undefined}
            qty={qtyToSew || undefined}
            orderNo={run.orderNo || undefined}
            orderId={run.orderId || undefined}
            reloadKey={attVersion}
            onSaved={(r) => {
              setBalance(r);
              setBalanceSaved(true);
            }}
          />
        )}
        <div className="mt-3"><button className={btn} onClick={() => openOnly(5)}>Next: target</button></div>
      </Step>

      {lineId && (
        <div className="my-2 flex flex-wrap items-center gap-3">
          <button className={btn} onClick={printSheet}>Print hourly sheet</button>
          <span className="text-xs text-gray-500">The paper sheet for this line and day, with the style, operators and the target for each hour filled in.</span>
        </div>
      )}

      <Step n={5} title="Target" done={!!targetSaved} open={!!open[5]} onToggle={() => toggle(5)} summary={targetSaved || undefined}>
        <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-3">
          <label className="block text-xs text-gray-600">
            Minutes in the working day
            <input className={inp} type="number" value={run.minutes} onChange={(e) => patch({ minutes: e.target.value })} />
          </label>
          <label className="block text-xs text-gray-600">
            Planned efficiency %
            <input className={inp} type="number" value={run.efficiency} onChange={(e) => patch({ efficiency: e.target.value })} />
          </label>
          <label className="block text-xs text-gray-600">
            Operators today {presentCount > 0 ? "(from attendance)" : ""}
            <input className={inp} type="number" value={presentCount > 0 ? String(presentCount) : run.operators} readOnly={presentCount > 0} onChange={(e) => patch({ operators: e.target.value })} />
          </label>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded border border-gray-200 p-3">
            <div className="text-xs  text-gray-500">Simple goal</div>
            {simple ? (
              <>
                <div className="text-2xl font-semibold">{simple.hourly} <span className="text-sm font-normal text-gray-500">units per hour</span></div>
                <div className="text-sm text-gray-600">{simple.daily} units for the day</div>
                <div className="mt-1 text-xs text-gray-500">{operatorsToday} operators x 60 x {eff}% / {smv} SMV = {simple.hourly} per hour. Day: {operatorsToday} x {minutes} min x {eff}% / {smv} = {simple.daily}.</div>
              </>
            ) : (
              <div className="text-sm text-gray-500">Enter SMV, operators and minutes to see the simple goal.</div>
            )}
          </div>
          <div className="rounded border p-3" style={{ borderColor: balance ? "#006600" : "#e5e7eb" }}>
            <div className="text-xs  text-gray-500">Balanced target</div>
            {balance ? (
              <>
                <div className="text-2xl font-semibold">{balance.balancedTarget} <span className="text-sm font-normal text-gray-500">units per hour</span></div>
                <div className="text-sm text-gray-600">{hoursDay > 0 ? Math.round(balance.balancedTarget * hoursDay) + " units for the day" : ""}</div>
                <div className="mt-1 text-xs text-gray-500">
                  Line output {Math.round(balance.outputPerHour * 10) / 10} per hour less the allowance = {balance.balancedTarget}.
                  {balance.mode === "flow" && balance.bottleneckId ? " Set by " + ((balance.stations.find((s) => s.id === balance.bottleneckId) || { name: "the bottleneck" }).name) + "." : ""}
                </div>
              </>
            ) : (
              <div className="text-sm text-gray-500">No balance for this day. Do step 4 first, or use the simple goal.</div>
            )}
          </div>
        </div>
        <div className="mt-2 text-xs text-gray-500">Current target for this line: <b>{manual}</b> per hour. Targets already used on a scored day are not changed.</div>
        <div className="mt-3 flex flex-wrap gap-3">
          <button className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={!balance || balance.balancedTarget <= 0} onClick={() => balance && saveRun(true, balance.balancedTarget)}>Use balanced target</button>
          <button className={btn} disabled={!simple} onClick={() => saveRun(true)}>Use simple goal</button>
          <button className={btn} onClick={() => saveRun(false)}>Save without changing the target</button>
        </div>
        {targetSaved && <div className="mt-2 text-sm text-green-800">{targetSaved}</div>}
      </Step>
    </div>
  );
}
