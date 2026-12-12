import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { dayMinutes, fmtDay, num, todayStr, type Config } from "../lib/calc";
import { buildOps, lc, presentFor, refLineFor, taktOpsFor, WORKING, type AttendanceData, type TaktDoc } from "../lib/balanceData";
import { allocateAndImprove, summarise, type FactoryResult } from "../lib/factoryBalance";
import { balanceLine, buildFactoryInput, shareWithNoOps, type Change, type RunRow } from "../lib/morning";
import { calOf, nextWorking, planEnd } from "../lib/planCalendar";
import type { PlanRow } from "../lib/planStats";
import RollCall from "./RollCall";
import { StationChart } from "../components/BalancePanel";
import { LinesNotice } from "../components/LinesNotice";
import { SeatingPlan } from "../components/SeatingPlan";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";
import { Check } from "lucide-react";

const red = "#006600";
const sel = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const btn = "rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40";
const primary = "rounded px-4 py-2 text-sm text-white disabled:opacity-40";
const pct = (v: number) => Math.round(v * 100) + "%";
const r1 = (n: number) => Math.round(n * 10) / 10;

// What each line is making today.
// smv is typed by hand for a garment that has no operation breakdown yet; it then sets the line target from people and time.
type Draft = { orderId: string; orderNo: string; customer: string; style: string; garmentId: string; off: boolean; fromPlan: string; smv: string };
const blankDraft: Draft = { orderId: "", orderNo: "", customer: "", style: "", garmentId: "", off: false, fromPlan: "", smv: "" };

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

function Tile(props: { label: string; value: string; sub?: string; colour?: string }) {
  return (
    <div className="rounded border border-gray-200 bg-white p-3">
      <div className="text-xs text-gray-500">{props.label}</div>
      <div className="mt-1 text-2xl font-semibold" style={props.colour ? { color: props.colour } : undefined}>{props.value}</div>
      {props.sub ? <div className="mt-0.5 text-xs text-gray-500">{props.sub}</div> : null}
    </div>
  );
}

// The whole morning in one place: who is in, what each line makes, who works where, and the balance and target for
// every line. Each step fills in what the next one needs, so nothing has to be done twice or in a particular page.
// kiosk: opened full screen from the line tablet (the Start your lines button at the top). It has no links to other pages and a big way back to the tablet.
export default function Morning({ kiosk, onBack }: { kiosk?: boolean; onBack?: () => void } = {}) {
  const Lnk = (p: any) => (kiosk ? <span>{p.children}</span> : <Link {...p} />);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [takt, setTakt] = useState<TaktDoc>({ garments: {} });
  const [orders, setOrders] = useState<any[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [date, setDate] = useState(todayStr());
  const [att, setAtt] = useState<AttendanceData | null>(null);
  const [runs, setRuns] = useState<Record<string, RunRow>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [step, setStep] = useState(1);
  const [result, setResult] = useState<FactoryResult | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  // Where a supervisor moved a person to by hand in step 3 (a line id, or empty for not on a line). It wins over the suggestion.
  const [moveTo, setMoveTo] = useState<Record<string, string>>({});
  const [showChart, setShowChart] = useState("");
  const [showSeats, setShowSeats] = useState("");
  const [working, setWorking] = useState(false);
  const [placed, setPlaced] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const alive = useRef(true);
  const autoFor = useRef("");

  useEffect(() => {
    alive.current = true;
    (async () => {
      try {
        const [c, r, t, p] = await Promise.all([
          api<Config>("/config"),
          fetchRef().catch(() => emptyRef()),
          api<TaktDoc>("/takt"),
          api<{ plans: PlanRow[] }>("/ext/plan").catch(() => ({ plans: [] as PlanRow[] })),
        ]);
        const o = await fetch("/api/om/orders?scope=recent").then((x) => (x.ok ? x.json() : [])).catch(() => []);
        if (!alive.current) return;
        setCfg(c);
        setRef(r);
        setTakt({ garments: (t && t.garments) || {} });
        setPlans(p.plans || []);
        setOrders(Array.isArray(o) ? o : []);
      } catch (e: any) {
        setErr(e.message);
      }
    })();
    return () => {
      alive.current = false;
    };
  }, []);

  const loadDay = async () => {
    const [a, r] = await Promise.all([api<AttendanceData>("/ext/attendance?date=" + date), api<{ runs: Record<string, RunRow> }>("/ext/run?date=" + date)]);
    setAtt(a);
    setRuns(r.runs || {});
    return { att: a, runs: r.runs || {} };
  };

  // A new day starts again at the roll call.
  useEffect(() => {
    setStep(1);
    setResult(null);
    setPlaced(false);
    setSaved(false);
    setMsg("");
    setErr("");
    autoFor.current = "";
    loadDay().catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  const openOrders = useMemo(
    () =>
      orders.filter((o) => {
        const open = num(o.orderedQuantity) - num(o.dispatchedQuantity) > 0;
        return open && !/dispatched|complete|cancel/i.test(String(o.status || ""));
      }),
    [orders],
  );

  const garmentFor = (name: string) => ref.garments.find((x) => lc(x.name) === lc(name)) || ref.garments.find((x) => lc(x.name) !== "" && lc(name).indexOf(lc(x.name)) >= 0);

  // What each line makes: the saved run for the day, else the order planned onto it for that day, else nothing.
  useEffect(() => {
    if (!cfg) return;
    const hol = calOf(cfg);
    const next: Record<string, Draft> = {};
    cfg.lines.forEach((l) => {
      const s = runs[l.id];
      if (s && s.garmentId) {
        next[l.id] = { ...blankDraft, orderId: String(s.orderId || ""), orderNo: String(s.orderNo || ""), customer: String(s.customer || ""), style: String(s.style || ""), garmentId: String(s.garmentId) };
        return;
      }
      const planned = plans
        .filter((p) => p.lineId === l.id && (p.status === "planned" || p.status === "running") && nextWorking(p.startDay, hol) <= date && date <= planEnd(p.startDay, p.plannedDays, hol))
        .sort((a, b) => (a.startDay < b.startDay ? -1 : 1))[0];
      if (planned) {
        const g = garmentFor(planned.garment);
        next[l.id] = { ...blankDraft, orderId: planned.orderId || "", orderNo: planned.orderNo || "", customer: planned.customer || "", style: planned.style || "", garmentId: g ? g.id : "", fromPlan: planned.orderNo || planned.style || "the order plan" };
        return;
      }
      next[l.id] = { ...blankDraft };
    });
    setDrafts(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, runs, plans, date, ref.garments.length]);

  const patch = (lineId: string, p: Partial<Draft>) => setDrafts((d) => ({ ...d, [lineId]: { ...(d[lineId] || blankDraft), ...p } }));

  const pickOrder = (lineId: string, orderId: string) => {
    const o = orders.find((x) => String(x.id) === orderId);
    if (!o) {
      patch(lineId, { orderId: "", orderNo: "", customer: "", style: "", fromPlan: "" });
      return;
    }
    const g = garmentFor(String(o.garmentType || ""));
    patch(lineId, { orderId: String(o.id), orderNo: String(o.orderNo || ""), customer: String(o.client || ""), style: String(o.styleName || ""), fromPlan: "", ...(g ? { garmentId: g.id } : {}), off: false });
  };

  const garmentInfo = (id: string) => {
    const g = ref.garments.find((x) => x.id === id);
    if (!g || !cfg) return { ops: 0, smv: 0 };
    const ops = buildOps(taktOpsFor(cfg, takt, g), ref).ops;
    return { ops: ops.length, smv: ops.reduce((a, o) => a + o.smv, 0) };
  };

  const runBody = (lineId: string, d: Draft) => {
    const g = ref.garments.find((x) => x.id === d.garmentId);
    const info = garmentInfo(d.garmentId);
    const rl = cfg ? refLineFor(ref, cfg, lineId) : undefined;
    // A typed SMV wins when the garment has no operations. Otherwise the garment SMV, the time study, and last of all what was saved for this line.
    const typed = info.ops === 0 ? num(d.smv) : 0;
    const prev = runs[lineId] ? num(runs[lineId].smv) : 0;
    const smv = typed > 0 ? typed : g && num(g.smv) > 0 ? num(g.smv) : info.smv > 0 ? info.smv : prev;
    return {
      date,
      lineId,
      orderId: d.orderId,
      orderNo: d.orderNo,
      customer: d.customer,
      style: d.style,
      garmentId: d.garmentId,
      garment: g ? g.name : "",
      smv: Math.round(smv * 100) / 100,
      minutes: dayMinutes(cfg, date, lineId, rl && num(rl.minutesPerDay) > 0 ? num(rl.minutesPerDay) : 480),
      efficiency: rl && num(rl.efficiency) > 0 ? num(rl.efficiency) : 65,
    };
  };

  // Step 2 -> 3: save what every line makes today.
  const saveLines = async () => {
    if (!cfg) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      for (const l of cfg.lines) {
        const d = drafts[l.id] || blankDraft;
        if (d.garmentId && !d.off) {
          const keep = runs[l.id];
          await api("/ext/run", { method: "PUT", body: JSON.stringify({ ...runBody(l.id, d), operators: keep && keep.operators ? keep.operators : 0, applyTarget: false }) });
        } else if (runs[l.id] && runs[l.id].garmentId) {
          await api("/ext/run?date=" + date + "&lineId=" + encodeURIComponent(l.id), { method: "DELETE" });
        }
      }
      await loadDay();
      setResult(null);
      setPlaced(false);
      autoFor.current = "";
      setStep(3);
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const built = useMemo(() => (cfg && att ? buildFactoryInput(cfg, ref, takt, att, runs, []) : null), [cfg, ref, takt, att, runs]);
  const now = useMemo(() => (built && built.input.lines.length ? summarise(built.input, built.input.assignment) : null), [built]);

  // Step 3: share everybody who is in across the lines, when the supervisor presses the button.
  const work = async () => {
    if (!built || !built.input.lines.length) return;
    setWorking(true);
    setErr("");
    setMsg("");
    try {
      const res = await allocateAndImprove(built.input, { tick: () => new Promise<void>((r) => setTimeout(r, 0)) });
      if (!alive.current) return;
      setResult(res);
      setMoveTo({});
      setChosen(res.moves.map((m) => m.operatorId));
    } catch (e: any) {
      setErr(e.message);
    }
    setWorking(false);
  };

  // The lines running today, with their seats from Settings and whether their garment has an operation breakdown.
  const runningLines = () => (cfg ? cfg.lines.filter((l) => runs[l.id] && runs[l.id].garmentId && !(drafts[l.id] && drafts[l.id].off)).map((l) => {
    const rl = refLineFor(ref, cfg, l.id);
    return { lineId: l.id, seats: rl ? parseInt(rl.operators, 10) || 0 : 0, hasOps: garmentInfo(runs[l.id].garmentId || "").ops > 0 };
  }) : []);
  const skillSum = (): Record<string, number> => Object.fromEntries(Object.entries(ref.skills.levels).map(([id, v]) => [id, Object.values(v || {}).reduce((a, b) => a + (Number(b) || 0), 0)]));
  const withShares = (base: Change[]): Change[] => (att ? shareWithNoOps(att, base, runningLines(), skillSum()) : base);
  const baseOf = (): Change[] => {
    if (!result) return [];
    const dest = (m: { operatorId: string; toLineId: string }) => (moveTo[m.operatorId] !== undefined ? moveTo[m.operatorId] : m.toLineId);
    return result.moves
      .filter((m) => chosen.indexOf(m.operatorId) >= 0)
      .map((m) => (!dest(m) ? { operatorId: m.operatorId, status: "present" } : { operatorId: m.operatorId, status: "moved", lineId: dest(m) }));
  };

  const place = async () => {
    if (!result || !att) return;
    setBusy(true);
    setErr("");
    try {
      const base = baseOf();
      // Lines with no operation breakdown get their share of the people (by seats), because skills cannot place people on them.
      const changes = withShares(base);
      if (changes.length) await api("/ext/attendance", { method: "PUT", body: JSON.stringify({ date, changes }) });
      await loadDay();
      setPlaced(true);
      setResult(null);
      setSaved(false);
      setMsg(changes.length ? changes.length + (changes.length === 1 ? " person is" : " people are") + " now on their lines." : "");
      setStep(4);
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  // Step 4: the balance for each line, for the people who are on it now.
  // Both views are worked out for the same people: realistic (each person at the speed their skill level gives) and standard (the time study as it is).
  // The choice below decides which one sets today's targets.
  // Starts from the factory setting (Settings, Production robot; standard speed unless changed) and can be switched for today only.
  const [basisPick, setBasisPick] = useState<"skills" | "standard" | null>(null);
  const basis: "skills" | "standard" = basisPick || (cfg && cfg.targetBasis === "skills" ? "skills" : "standard");
  const setBasis = (b: "skills" | "standard") => { setBasisPick(b); setSaved(false); };
  const balancesBy = useMemo(() => {
    const make = (standard: boolean) => {
      const out: Record<string, ReturnType<typeof balanceLine>> = {};
      if (!cfg || !att) return out;
      cfg.lines.forEach((l) => {
        const run = runs[l.id];
        if (run && run.garmentId) out[l.id] = balanceLine(cfg, ref, takt, att, l.id, run, { standard });
      });
      return out;
    };
    return { skills: make(false), standard: make(true) };
  }, [cfg, ref, takt, att, runs]);
  const balances = balancesBy[basis];

  const saveBalances = async () => {
    if (!cfg) return;
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      let n = 0;
      for (const l of cfg.lines) {
        const b = balances[l.id];
        const run = runs[l.id];
        if (!b || !run) continue;
        if (!b.ok) {
          // A line that cannot be balanced (no operation breakdown, or nobody on it) still gets its order and garment saved, so the board and End of shift
          // know it is running today. With an SMV and people on it the target comes from people and time; otherwise it is left alone.
          const crew = presentFor(att, l.id).length;
          const simple = num(run.smv) > 0 && crew > 0;
          await api("/ext/run", {
            method: "PUT",
            body: JSON.stringify({
              date, lineId: l.id, orderId: run.orderId || "", orderNo: run.orderNo || "", customer: run.customer || "", style: run.style || "",
              garmentId: run.garmentId || "", garment: run.garment || "", smv: run.smv || 0, minutes: run.minutes || 480, efficiency: run.efficiency || 65, operators: simple ? crew : 0, applyTarget: simple,
            }),
          });
          continue;
        }
        await api("/ext/balance", { method: "PUT", body: JSON.stringify({ date, lineId: l.id, data: b.doc }) });
        await api("/ext/run", {
          method: "PUT",
          body: JSON.stringify({
            date,
            lineId: l.id,
            orderId: run.orderId || "",
            orderNo: run.orderNo || "",
            customer: run.customer || "",
            style: run.style || "",
            garmentId: run.garmentId || "",
            garment: run.garment || "",
            smv: run.smv || 0,
            minutes: run.minutes || 480,
            efficiency: run.efficiency || 65,
            operators: b.people,
            applyTarget: true,
            targetOverride: b.result.balancedTarget,
          }),
        });
        n++;
      }
      await loadDay();
      setSaved(true);
      setMsg(n + (n === 1 ? " line is" : " lines are") + " balanced and the hourly targets are set for " + fmtDay(date) + ".");
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  const lineName = (id: string) => (id ? (cfg.lines.find((l) => l.id === id) || { name: id }).name : "");
  const lineCount = cfg.lines.filter((l) => (drafts[l.id] || blankDraft).garmentId && !(drafts[l.id] || blankDraft).off).length;
  const inToday = att && att.factory ? att.factory.present : 0;
  const step2Done = cfg.lines.some((l) => runs[l.id] && runs[l.id].garmentId);
  const missingStudy = cfg.lines.filter((l) => {
    const d = drafts[l.id];
    return d && d.garmentId && !d.off && garmentInfo(d.garmentId).ops === 0;
  });
  const okBalances = cfg.lines.filter((l) => balances[l.id] && balances[l.id].ok);

  return (
    <div className={kiosk ? "p-4" : "max-w-5xl p-4 md:p-6"} data-testid="start-lines">
      {kiosk && <button className="mb-3 h-14 rounded-2xl border-4 border-gray-300 bg-white px-6 text-xl font-semibold active:bg-gray-100" onClick={onBack} data-testid="start-back">Back to the line tablet</button>}
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <h1 className="mr-auto text-xl font-semibold">Start your lines</h1>
        <label className="text-xs text-gray-600">Day
          <input className={sel + " block w-40"} type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        {!kiosk && <Link href="/plan" className="pb-1 text-sm underline">Order plan</Link>}
      </div>
      <p className="mb-3 max-w-3xl text-sm text-gray-600">
        One walk through for {fmtDay(date)}: who is in, what each line makes, who works where, and the balance and target for every line. Each step prepares the next. Lines are filled in from the order plan where an order is planned for the day.
      </p>
      {!kiosk && <LinesNotice robotLines={cfg.lines.length} />}
      {err ? <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div> : null}
      {msg ? <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div> : null}

      <Step n={1} title="Who is in" done={step > 1} open={step === 1} onToggle={() => setStep(1)} summary={att ? inToday + " in of " + (att.factory ? att.factory.rostered : att.operators.length) : undefined}>
        <RollCall embedded date={date} onChange={setAtt} />
        <div className="mt-3"><button className={primary} style={{ background: red }} onClick={() => setStep(2)}>Everyone is marked, next: what each line makes</button></div>
      </Step>

      <Step n={2} title="What each line makes" done={step > 2 && step2Done} open={step === 2} onToggle={() => setStep(2)} summary={lineCount + " of " + cfg.lines.length + " lines running"}>
        {cfg.lines.length === 0 ? (
          <div className="text-sm text-amber-800">There are no production lines yet. An admin adds them in Settings, Lines.</div>
        ) : (
          <>
            <div className="mb-2 text-xs text-gray-500">Pick the order a line is sewing. The garment follows the order, or pick the garment on its own. A line with nothing chosen is not running, and its people are free for other lines.</div>
            <div className="space-y-2">
              {cfg.lines.map((l) => {
                const d = drafts[l.id] || blankDraft;
                const info = garmentInfo(d.garmentId);
                return (
                  <div key={l.id} className={"grid items-center gap-2 rounded border px-2 py-2 md:grid-cols-[130px_1fr_1fr_110px] " + (d.off ? "border-gray-100 bg-gray-50" : "border-gray-200")}>
                    <div className="text-sm font-medium">
                      {l.name}
                      {d.fromPlan ? <div className="text-[11px] font-normal text-gray-500">From the plan: {d.fromPlan}</div> : null}
                    </div>
                    <select className={sel} disabled={d.off} value={d.orderId} onChange={(e) => pickOrder(l.id, e.target.value)}>
                      <option value="">{d.orderNo ? d.orderNo + " | " + d.customer + " | " + d.style : "No order"}</option>
                      {openOrders.map((o) => (
                        <option key={o.id} value={String(o.id)}>{(o.orderNo || "No PO") + " | " + (o.client || "") + " | " + (o.styleName || "") + " | " + (o.garmentType || "")}</option>
                      ))}
                    </select>
                    <div>
                      <select className={sel} disabled={d.off} value={d.garmentId} onChange={(e) => patch(l.id, { garmentId: e.target.value })}>
                        <option value="">Garment type</option>
                        {ref.garments.map((g) => {
                          const gi = garmentInfo(g.id);
                          return <option key={g.id} value={g.id}>{g.name + (gi.ops > 0 ? " (" + gi.ops + " operations, " + r1(gi.smv) + " min)" : " (no time study)")}</option>;
                        })}
                      </select>
                      {d.garmentId && info.ops === 0 ? (
                        <div className="mt-1 text-[11px] text-amber-800">
                          No operation breakdown yet, so the target will come from people and time only (skills are not used). Type the SMV in minutes, or <Lnk href="/takt" className="underline">add the operations in Takt times</Lnk>.
                          <input className={sel + " mt-1 w-32"} type="number" min="0" step="0.01" placeholder={runs[l.id] && num(runs[l.id].smv) > 0 ? String(runs[l.id].smv) : "SMV minutes"} value={d.smv} disabled={d.off} onChange={(e) => patch(l.id, { smv: e.target.value })} data-testid={"line-smv-" + l.id} />
                        </div>
                      ) : null}
                    </div>
                    <label className="flex items-center gap-1 text-xs text-gray-600">
                      <input type="checkbox" checked={d.off} onChange={(e) => patch(l.id, { off: e.target.checked })} />
                      Not running
                    </label>
                  </div>
                );
              })}
            </div>
            {missingStudy.length > 0 && <div className="mt-2 text-xs text-amber-800">{missingStudy.map((l) => l.name).join(", ")} cannot be balanced until its garment has a time study.</div>}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button className={primary} style={{ background: red }} disabled={busy || lineCount === 0} onClick={saveLines}>{busy ? "Saving..." : "Save, next: share the people out"}</button>
              {lineCount === 0 && <span className="text-xs text-gray-500">Choose a garment for at least one line.</span>}
            </div>
          </>
        )}
      </Step>

      <Step n={3} title="Who works where" done={placed} open={step === 3} onToggle={() => setStep(3)} summary={now ? now.people + " people across " + (built ? built.input.lines.length : 0) + " lines" : undefined}>
        {!built || built.input.lines.length === 0 ? (
          <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            No line is ready yet. Choose a garment that has a time study for at least one line in step 2. {" "}
            <button className="underline" onClick={() => setStep(2)}>Back to step 2</button>
          </div>
        ) : (
          <>
            <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Tile label="People in" value={String(built.input.operators.length)} sub="Available to place" />
              <Tile label="Efficiency now" value={now ? pct(now.efficiency) : "-"} sub={now ? now.idle + " not on a line" : ""} />
              <Tile label="Best mix" value={result ? pct(result.after.efficiency) : working ? "..." : "-"} sub={result ? Math.round(result.after.earned) + " earned minutes an hour" : working ? "Working it out" : ""} colour={result && now && result.after.efficiency > now.efficiency + 0.001 ? "#15803d" : undefined} />
              <Tile label="Left over" value={result ? String(result.after.idle) : "-"} sub="Nobody needs them" />
            </div>
            {working && <div className="mb-3 text-sm text-gray-600">Working out who should go where, using everybody's skills and the garment times...</div>}
            {!working && !result && <button className={primary + " mb-3"} style={{ background: red }} onClick={work}>Work out who goes where</button>}
            {result && (
              <>
                <div className="mb-3 space-y-2">
                  {result.after.lines.map((ln) => {
                    const mine = result.moves.filter((m) => m.toLineId === ln.lineId);
                    return (
                      <div key={ln.lineId} className="rounded border border-gray-100">
                        <div className="flex flex-wrap items-center gap-x-4 bg-gray-50 px-2 py-1.5 text-sm">
                          <span className="font-medium">{ln.name}</span>
                          <span className="text-gray-600">{ln.garment}</span>
                          <span className="text-gray-600">{ln.people} people</span>
                          <span className={ln.complete ? "text-gray-700" : "text-red-700"}>{ln.complete ? r1(ln.output) + " an hour, efficiency " + pct(ln.efficiency) : "cannot run: " + (ln.bottleneck ? "nobody who can do " + ln.bottleneck : "not enough skilled people")}</span>
                        </div>
                        {mine.length > 0 && (
                          <div className="grid gap-x-4 px-2 py-1 text-sm md:grid-cols-3">
                            {mine.map((m) => (
                              <label key={m.operatorId} className="flex items-center gap-2 py-0.5">
                                <input type="checkbox" checked={chosen.indexOf(m.operatorId) >= 0} onChange={(e) => setChosen((c) => (e.target.checked ? c.concat(m.operatorId) : c.filter((x) => x !== m.operatorId)))} />
                                <span className="min-w-0 flex-1 truncate">{m.name}</span>
                                <select className="h-7 w-28 rounded border border-gray-300 bg-white px-1 text-xs" value={moveTo[m.operatorId] !== undefined ? moveTo[m.operatorId] : m.toLineId} onChange={(e) => { setMoveTo((x) => ({ ...x, [m.operatorId]: e.target.value })); setChosen((c) => (c.indexOf(m.operatorId) >= 0 ? c : c.concat(m.operatorId))); }} aria-label={"Move " + m.name} data-testid={"move-" + m.operatorId}>
                                  {cfg.lines.filter((x) => runningLines().some((rl) => rl.lineId === x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                                  <option value="">Not on a line</option>
                                </select>
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {result.moves.filter((m) => !m.toLineId).length > 0 && (
                    <div className="rounded border border-gray-100 px-2 py-1.5 text-sm text-gray-600">
                      Taken off their line (not needed): {result.moves.filter((m) => !m.toLineId).map((m) => m.name).join(", ")}
                    </div>
                  )}
                </div>
                {(() => {
                  const none = runningLines().filter((l) => !l.hasOps);
                  if (!none.length || !att) return null;
                  const after = withShares(baseOf());
                  const count = (id: string) => att.operators.filter((o) => WORKING.indexOf(o.status) >= 0).filter((o) => { const c = after.find((x) => x.operatorId === o.id); return c ? (c.status === "moved" ? c.lineId : "") === id : o.workLineId === id; }).length;
                  return (
                    <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900" data-testid="no-ops-share">
                      {none.map((l) => lineName(l.lineId) + " gets " + count(l.lineId) + " people").join(", ")}: no operation breakdown yet, so it is given its share of the people by its seats and skills are not used for it. The other lines keep their best people.
                    </div>
                  );
                })()}
                <div className="flex flex-wrap items-center gap-3">
                  <button className={primary} style={{ background: red }} disabled={busy || chosen.length === 0} onClick={place}>{busy ? "Placing..." : "Place " + chosen.length + " people, next: balance the lines"}</button>
                  <button className={btn} disabled={working} onClick={work}>Work it out again</button>
                  {result.moves.length === 0 && <button className={btn} onClick={() => { setPlaced(true); setStep(4); }}>Everyone is already placed, next</button>}
                </div>
              </>
            )}
          </>
        )}
      </Step>

      <Step n={4} title="Balance and targets" done={saved} open={step === 4} onToggle={() => setStep(4)} summary={okBalances.length + " of " + cfg.lines.filter((l) => runs[l.id] && runs[l.id].garmentId).length + " lines ready"}>
        {Object.keys(balances).length === 0 ? (
          <div className="text-sm text-amber-800">No lines to balance yet. Finish step 2 first.</div>
        ) : (
          <>
            <div className="mb-2 text-xs text-gray-500">Each line is balanced for the people on it, with an operator on every operation. The hourly target for the whole line is worked out from that balance: each person works at the speed their skill level gives on each operation (level 2 is slower than level 4), the slowest operation sets the pace, and the allowance is taken off. So the target changes with who is on the line. Press Chart to see the balance, or Open line to adjust it by hand.</div>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-sm" data-testid="basis">
              <span className="text-xs text-gray-600">Set today's targets from</span>
              <div className="inline-flex overflow-hidden rounded border border-gray-300">
                {([["skills", "Skill levels"], ["standard", "Standard speed"]] as const).map(([k, label]) => (
                  <button key={k} className={"px-3 py-1.5 text-sm " + (basis === k ? "text-white" : "bg-white text-gray-800 hover:bg-gray-50")} style={basis === k ? { background: red } : undefined} onClick={() => setBasis(k)} data-testid={"basis-" + k}>{label}</button>
                ))}
              </div>
              <span className="text-xs text-gray-500">{basis === "skills" ? "Each person works at the speed their skill level gives, so the target is what this team can really do." : "Everyone works at the time study speed, so the target is the same whoever is on the line (the OEE base)."}</span>
            </div>
            <div className="overflow-x-auto rounded border border-gray-200">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-xs  text-gray-500">
                  <tr><th className="p-2">Line</th><th className="p-2">Garment</th><th className="p-2 text-right">People</th><th className="p-2 text-right">Output an hour</th><th className="p-2 text-right">Efficiency</th><th className="p-2 text-right">Target</th><th className="p-2 text-right">{basis === "skills" ? "At standard speed" : "With skill levels"}</th><th className="p-2">Target based on</th><th className="p-2">Held back by</th><th className="p-2 text-right">Detail</th></tr>
                </thead>
                <tbody>
                  {cfg.lines.filter((l) => balances[l.id]).map((l) => {
                    const b = balances[l.id];
                    const run = runs[l.id];
                    if (!b.ok) {
                      const crew = att ? presentFor(att, l.id).length : 0;
                      const smvHere = run ? num(run.smv) : 0;
                      const simple = smvHere > 0 && crew > 0 ? Math.round((crew * 60 * ((run && num(run.efficiency) > 0 ? num(run.efficiency) : 65) / 100)) / smvHere) : 0;
                      return (
                        <tr key={l.id} className="border-t"><td className="p-2 font-medium">{l.name}</td><td className="p-2">{run ? run.garment : ""}</td><td className="p-2 text-amber-800" colSpan={7}>{b.why + ". "}{simple > 0 ? "The target is worked out from " + crew + " people and " + smvHere + " minutes: " + simple + " an hour. Skills are not used for this line." : "No target is set for this line yet. Give it an operation breakdown or an SMV, and put people on it."}</td><td className="p-2 text-right">{!kiosk && <Link href={"/setup?line=" + encodeURIComponent(l.id) + "&date=" + date + "&from=morning"} className={btn}>Open line</Link>}</td></tr>
                      );
                    }
                    const bn = b.result.stations.find((s) => s.id === b.result.bottleneckId);
                    const bars = b.result.stations.map((x) => ({ name: x.name.length > 22 ? x.name.slice(0, 21) + "…" : x.name, capacity: r1(x.capacity), bottleneck: x.id === b.result.bottleneckId }));
                    return (
                      <Fragment key={l.id}>
                      <tr className="border-t">
                        <td className="p-2 font-medium">{lineName(l.id)}</td>
                        <td className="p-2">{run ? run.garment : ""}</td>
                        <td className="p-2 text-right">{b.people}</td>
                        <td className="p-2 text-right">{b.result.complete ? r1(b.result.outputPerHour) : "Cannot run"}</td>
                        <td className="p-2 text-right">{b.result.complete ? pct(b.result.balanceEfficiency) : "-"}</td>
                        <td className="p-2 text-right">{b.result.complete ? b.result.balancedTarget : "-"}</td>
                        <td className="p-2 text-right text-gray-600" data-testid={"other-view-" + l.id}>{(() => { const o = balancesBy[basis === "skills" ? "standard" : "skills"][l.id]; return o && o.ok && o.result.complete ? o.result.balancedTarget : "-"; })()}</td>
                        <td className="p-2 text-xs text-gray-600">{b.result.complete ? (basis === "skills" ? "Skill levels of the " : "Standard speed, ") + b.people + " people on it" : "-"}</td>
                        <td className="p-2 text-xs text-gray-600">{b.result.complete ? (bn ? bn.name : "") : "Some operations have nobody who can do them"}</td>
                        <td className="p-2 text-right"><button className={btn + " mr-1"} onClick={() => setShowChart(showChart === l.id ? "" : l.id)} data-testid={"chart-" + l.id}>{showChart === l.id ? "Hide chart" : "Chart"}</button><button className={btn + " mr-1"} onClick={() => setShowSeats(showSeats === l.id ? "" : l.id)} data-testid={"seats-" + l.id}>{showSeats === l.id ? "Hide seating" : "Seating"}</button>{!kiosk && <Link href={"/setup?line=" + encodeURIComponent(l.id) + "&date=" + date + "&from=morning"} className={btn}>Open line</Link>}</td>
                      </tr>
                      {showChart === l.id && (
                        <tr className="border-t bg-gray-50"><td colSpan={10} className="p-3"><div className="mb-1 text-xs text-gray-600">Capacity of each operation for the people on {lineName(l.id)} today. The red bar is the bottleneck: the line cannot go faster than it.</div><StationChart data={bars} target={0} output={b.result.complete ? b.result.outputPerHour : 0} height={300} /></td></tr>
                      )}
                      {showSeats === l.id && (
                        <tr className="border-t bg-gray-50"><td colSpan={10} className="p-3" data-testid={"seating-" + l.id}><SeatingPlan title={"Where the people on " + lineName(l.id) + " sit"} stations={b.result.stations.filter((x) => x.operators.length > 0).map((x) => ({ name: x.name, people: x.operators.map((p) => p.name) }))} /></td></tr>
                      )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button className={primary} style={{ background: red }} disabled={busy || Object.keys(balances).length === 0} onClick={saveBalances}>{busy ? "Saving..." : saved ? "Save again" : "Save the balances and set today's targets"}</button>
              {saved && (kiosk ? <button className={primary} style={{ background: "#15803d" }} onClick={onBack} data-testid="start-done">Done: back to the line tablet</button> : <Link href="/" className={btn}>Go to the Board</Link>)}
            </div>
          </>
        )}
      </Step>
    </div>
  );
}
