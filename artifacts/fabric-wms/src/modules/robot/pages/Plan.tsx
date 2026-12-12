import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { dayMinutes, fmtDay, num, todayStr, type Config } from "../lib/calc";
import { calKey, calOf, blockDays, dailyGoalFor, nextWorking, planEnd, plannedDays, shiftWorking, workingList, workingOffset } from "../lib/planCalendar";
import { planStats, type PlanRow } from "../lib/planStats";
import { draftSchedule, flagsFor, ripple, type Blk, type DraftLine, type DraftOrder, type DraftResult, type RippleResult } from "../lib/planRipple";
import { StyleInsightsCard, type StyleInsight } from "../components/StyleInsights";
import { buildOps, lc, refLineFor, taktOpsFor, type SavedBalance, type TaktDoc } from "../lib/balanceData";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";
import { JobSummaryCard } from "@/components/JobSummaryCard";
import { omApi } from "@/lib/erpApi";

type PlanIssue = { kind: "fabric" | "trims" | "approval" | "quality"; text: string; href: string };
// One colour per kind of problem, so a bar says at a glance what is wrong with it. Late and tight keep the red and amber the board always used.
const ISSUE_STYLE: Record<PlanIssue["kind"], { colour: string; label: string }> = { fabric: { colour: "#7c3aed", label: "Fabric short" }, trims: { colour: "#ea580c", label: "Trims short" }, approval: { colour: "#2563eb", label: "Approval waiting" }, quality: { colour: "#7f1d1d", label: "Quality hold" } };

const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
const btn = "rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40";
const red = "#006600";
const COL = 56;
const LANE = 30;
const LABEL = 150;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const FLAG_COLOUR: Record<string, string> = { ok: "#15803d", amber: "#d97706", red: "#b91c1c", none: "#6b7280" };

type Draft = {
  orderId: string;
  orderNo: string;
  customer: string;
  style: string;
  garment: string;
  lineId: string;
  startDay: string;
  qty: string;
  smv: string;
  dailyGoal: string;
  note: string;
  deliveryDate: string;
};

const wd = (d: string) => WEEKDAY[new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay()];
const isoLike = (s: unknown) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "");

export default function Plan() {
  const today = todayStr();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [takt, setTakt] = useState<TaktDoc>({ garments: {} });
  const [orders, setOrders] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [from, setFrom] = useState(today);
  const [showCancelled, setShowCancelled] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [balanceGoal, setBalanceGoal] = useState<{ perDay: number; garment: string; day: string } | null>(null);
  const [sewn, setSewn] = useState(0);
  const [sel, setSel] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState<{ id: string; dx: number } | null>(null);
  // Hovering a bar shows the whole job (customer, style, units by size, delivery, on track or not, progress), not just a line of text.
  const [hover, setHover] = useState<{ orderId: string; x: number; y: number } | null>(null);
  // The problems with each planned job (fabric or trims short, approvals outstanding, a failed audit), fetched together for every job on the board and shown as coloured markers on the bars.
  const [issues, setIssues] = useState<Record<string, PlanIssue[]>>({});
  const hoverTimer = useRef<number | null>(null);
  const hideHover = () => { if (hoverTimer.current !== null) { window.clearTimeout(hoverTimer.current); hoverTimer.current = null; } setHover(null); };
  const showHover = (e: React.PointerEvent, orderId: string) => {
    if (!orderId || drag) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (hoverTimer.current !== null) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setHover({ orderId, x: r.left, y: r.bottom }), 250);
  };
  const dragRef = useRef<{ id: string; x0: number; moved: boolean } | null>(null);

  // What a drop or a forecast would do to the rest of a line, shown first and applied only when the person agrees.
  const [pending, setPending] = useState<{ title: string; result: RippleResult; kind: "drag" | "forecast" } | null>(null);
  const [draftPlan, setDraftPlan] = useState<DraftResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [insights, setInsights] = useState<StyleInsight[]>([]);

  const holidays = useMemo(() => calOf(cfg), [cfg]);

  // The efficiency the lines are planned at, and what the hourly records say each garment really did.
  const planEff = useMemo(() => {
    const v = ref.lines.map((l) => num(l.efficiency)).filter((x) => x > 0);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 65;
  }, [ref]);
  useEffect(() => {
    api<{ styles: StyleInsight[] }>("/insights/styles?days=60&eff=" + Math.round(planEff))
      .then((r) => setInsights(r.styles || []))
      .catch(() => setInsights([]));
  }, [Math.round(planEff)]);

  const load = async () => {
    try {
      const r = await api<{ plans: PlanRow[] }>("/ext/plan");
      setPlans(r.plans);
      const ids = Array.from(new Set(r.plans.filter((p) => p.status !== "cancelled" && p.status !== "done").map((p) => String(p.orderId)).filter((x) => /^\d+$/.test(x))));
      if (ids.length) omApi<Record<string, PlanIssue[]>>("/plan-issues?orderIds=" + ids.join(",")).then(setIssues).catch(() => setIssues({}));
    } catch (e: any) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        setCfg(await api<Config>("/config"));
        setRef(await fetchRef().catch(() => emptyRef()));
        const t = await api<TaktDoc>("/takt");
        setTakt({ garments: (t && t.garments) || {} });
        const o = await fetch("/api/om/orders?scope=recent").then((x) => (x.ok ? x.json() : [])).catch(() => []);
        setOrders(Array.isArray(o) ? o : []);
        // MMS jobs: an order is ready to sew when its job has fabric issued.
        const jb = await fetch("/api/jobs").then((x) => (x.ok ? x.json() : [])).catch(() => []);
        setJobs(Array.isArray(jb) ? jb : []);
        await load();
      } catch (e: any) {
        setErr(e.message);
      }
    })();
  }, []);

  const days = useMemo(() => workingList(from, 20, holidays), [from, calKey(holidays)]);
  const lineName = (id: string) => (cfg ? (cfg.lines.find((l) => l.id === id) || { name: id }).name : id);
  const visible = plans.filter((p) => showCancelled || p.status !== "cancelled");

  // Lane layout per line: orders that overlap on a line are stacked and flagged.
  const layout = useMemo(() => {
    const out: Record<string, { lanes: Record<string, number>; count: number; overlap: boolean }> = {};
    (cfg ? cfg.lines : []).forEach((l) => {
      const mine = visible
        .filter((p) => p.lineId === l.id && p.status !== "cancelled")
        .map((p) => ({ p, s: nextWorking(p.startDay, holidays), e: planEnd(p.startDay, p.plannedDays, holidays) }))
        .sort((a, b) => (a.s < b.s ? -1 : a.s > b.s ? 1 : 0));
      const laneEnd: string[] = [];
      const lanes: Record<string, number> = {};
      let overlap = false;
      mine.forEach((x) => {
        let lane = laneEnd.findIndex((e) => e < x.s);
        if (lane < 0) {
          lane = laneEnd.length;
          laneEnd.push(x.e);
        } else {
          laneEnd[lane] = x.e;
        }
        if (lane > 0) overlap = true;
        lanes[x.p.id] = lane;
      });
      out[l.id] = { lanes, count: Math.max(1, laneEnd.length), overlap };
    });
    // Cancelled plans that are shown get lane 0.
    return out;
  }, [visible.map((p) => p.id + p.startDay + p.plannedDays + p.status + p.lineId).join("|"), cfg, calKey(holidays)]);

  const openOrders = useMemo(
    () =>
      orders.filter((o) => {
        const open = num(o.orderedQuantity) - num(o.dispatchedQuantity) > 0;
        return open && !/dispatched|complete|cancel/i.test(String(o.status || ""));
      }),
    [orders],
  );
  const plannedOrderIds = new Set(plans.filter((p) => p.status !== "cancelled").map((p) => p.orderId));

  // Date fabric was issued for an order: the earliest issue among its MMS jobs with metres issued.
  // Jobs made before orders were linked are matched by the order number.
  const issueOf = (orderId: string, orderNo: string): string => {
    const ds = jobs
      .filter((j) => (Number(j.issuedMetres) || 0) > 0 && ((j.orderId && String(j.orderId) === String(orderId)) || (!j.orderId && j.orderNo && j.orderNo === orderNo)))
      .map((j) => String(j.issuedAt || "").slice(0, 10))
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    return ds[0] || "";
  };
  const ready = openOrders
    .map((o) => ({ o, issued: issueOf(String(o.id), String(o.orderNo || "")) }))
    .filter((x) => x.issued && !plannedOrderIds.has(String(x.o.id)))
    .sort((a, b) => (a.issued < b.issued ? -1 : a.issued > b.issued ? 1 : 0));

  // ---- The plan as one line of work per line: no overlaps, a ripple when something moves ----
  const orderOf = (id: string) => orders.find((o) => String(o.id) === id);
  const deliveryOf = (id: string) => (orderOf(id) ? isoLike(orderOf(id).deliveryDate) : "");
  // The day the fabric is due, only while it has not been issued yet.
  const materialOf = (id: string) => {
    const o = orderOf(id);
    return o && !issueOf(id, String(o.orderNo || "")) ? isoLike(o.materialDeliveryDate) : "";
  };
  // An order with output but still marked planned counts as running, so it stays put when others move.
  const asBlk = (p: PlanRow): Blk => ({ id: p.id, lineId: p.lineId, startDay: p.startDay, plannedDays: p.plannedDays, status: p.status === "planned" && p.actual.sewn > 0 ? "running" : p.status });
  const blocks: Blk[] = plans.filter((p) => p.status !== "cancelled").map(asBlk);
  // Today and the next working day are fixed: orders that start then do not move.
  const frozenUntil = shiftWorking(today, 1, holidays);

  const applyMoves = async (res: RippleResult) => {
    setBusy(true);
    setErr("");
    setMsg("");
    try {
      for (const m of res.moves) await api("/ext/plan/" + m.id, { method: "PUT", body: JSON.stringify({ startDay: m.to }) });
      setPending(null);
      await load();
      setMsg(res.moves.length > 1 ? res.moves.length + " orders moved." : "Moved.");
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  // ---- Add to plan ----
  const lineGoal =(lineId: string, smv: number) => {
    if (!cfg) return 0;
    const rl = refLineFor(ref, cfg, lineId);
    // A line with no crew typed in Line setup is planned with the usual crew of the lines that have one, so one blank line does not stop it being planned.
    const crews = ref.lines.map((l) => num(l.operators)).filter((x) => x > 0);
    const ops = rl && num(rl.operators) > 0 ? num(rl.operators) : crews.length ? Math.round(crews.reduce((a, b) => a + b, 0) / crews.length) : 0;
    return dailyGoalFor(ops, dayMinutes(cfg, nextWorking(today, calOf(cfg)), lineId, rl && num(rl.minutesPerDay) > 0 ? num(rl.minutesPerDay) : 480), rl && num(rl.efficiency) > 0 ? num(rl.efficiency) : 65, smv);
  };

  // An order's garment type (Shirt, Short, T-shirts ...) finds the garment the lines really sew: the same name, then one name inside the other with plurals ignored.
  // Where several fit (Shirt fits every T-shirt), the one with an SMV wins, then the one that has run the most days.
  const squash = (s: string) => lc(s).replace(/[^a-z0-9]+/g, " ").replace(/\b(\w{3,})s\b/g, "$1").trim();
  const garmentHasSmv = (g: (typeof ref.garments)[number]) => (cfg ? buildOps(taktOpsFor(cfg, takt, g), ref).ops.reduce((a, o) => a + o.smv, 0) : 0) > 0 || num(g.smv) > 0;
  const resolveGarment = (name: string) => {
    const want = lc(name);
    if (!want) return undefined;
    const exact = ref.garments.find((x) => lc(x.name) === want);
    if (exact) return exact;
    const w = squash(name);
    const near = ref.garments.filter((x) => {
      const n = squash(x.name);
      return n !== "" && (n === w || (w.length >= 4 && n.indexOf(w) >= 0) || (n.length >= 4 && w.indexOf(n) >= 0));
    });
    const ran = (g: (typeof ref.garments)[number]) => (insights.find((i) => lc(i.garment) === lc(g.name)) || { days: 0 }).days;
    return near.sort((a, b) => Number(garmentHasSmv(b)) - Number(garmentHasSmv(a)) || ran(b) - ran(a))[0];
  };

  const smvFor = (garmentName: string) => {
    const g = resolveGarment(garmentName);
    if (!g) return { name: garmentName, smv: 0 };
    const ops = cfg ? buildOps(taktOpsFor(cfg, takt, g), ref).ops : [];
    const sum = ops.reduce((a, o) => a + o.smv, 0);
    return { name: g.name, smv: sum > 0 ? Math.round(sum * 100) / 100 : num(g.smv) };
  };

  const loadBalanceGoal = async (lineId: string, garmentName: string) => {
    setBalanceGoal(null);
    if (!lineId) return;
    try {
      const b = await api<{ day: string; data: SavedBalance | null }>("/ext/balance/previous?date=2999-12-31&lineId=" + encodeURIComponent(lineId));
      if (b.data && b.data.result && b.data.result.balancedTarget > 0) {
        const rl = cfg ? refLineFor(ref, cfg, lineId) : undefined;
        const hours = dayMinutes(cfg, nextWorking(today, calOf(cfg)), lineId, rl && num(rl.minutesPerDay) > 0 ? num(rl.minutesPerDay) : 480) / 60;
        setBalanceGoal({ perDay: Math.round(b.data.result.balancedTarget * hours), garment: (b.data.garment && b.data.garment.name) || "", day: b.day });
      }
    } catch (_e) {
      /* no balance yet */
    }
    void garmentName;
  };

  const blankDraft = (lineId: string): Draft => ({ orderId: "", orderNo: "", customer: "", style: "", garment: "", lineId, startDay: nextWorking(today, holidays), qty: "", smv: "", dailyGoal: "", note: "", deliveryDate: "" });

  // Fills a draft from an open order: customer, style, garment and SMV, quantity still to sew and the line goal.
  const fillFromOrder = async (base: Draft, id: string): Promise<Draft> => {
    const o = orders.find((x) => String(x.id) === id);
    if (!o) return { ...base, orderId: "", orderNo: "", customer: "", style: "", garment: "", qty: "" };
    const g = smvFor(String(o.garmentType || ""));
    let done = 0;
    try {
      const pr = await api<{ sewn: number }>("/ext/order-progress?orderId=" + encodeURIComponent(String(o.id)));
      done = pr.sewn || 0;
    } catch (_e) {
      /* none */
    }
    setSewn(done);
    const qty = Math.max(0, num(o.orderedQuantity) - done);
    const goal = lineGoal(base.lineId, g.smv);
    return {
      ...base,
      orderId: String(o.id),
      orderNo: String(o.orderNo || ""),
      customer: String(o.client || ""),
      style: String(o.styleName || ""),
      garment: g.name,
      smv: g.smv ? String(g.smv) : "",
      qty: String(qty),
      dailyGoal: goal > 0 ? String(goal) : "",
      deliveryDate: isoLike(o.deliveryDate),
    };
  };

  const startAdd = async (orderId?: string) => {
    setSel("");
    setMsg("");
    setSewn(0);
    const lineId = cfg && cfg.lines[0] ? cfg.lines[0].id : "";
    const base = blankDraft(lineId);
    setDraft(orderId ? await fillFromOrder(base, orderId) : base);
    loadBalanceGoal(lineId, "");
    if (orderId) window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const pickOrder = async (id: string) => {
    if (!draft) return;
    setDraft(await fillFromOrder(draft, id));
  };

  const setLine = (lineId: string) => {
    if (!draft) return;
    const goal = lineGoal(lineId, num(draft.smv));
    setDraft({ ...draft, lineId, dailyGoal: goal > 0 ? String(goal) : draft.dailyGoal });
    loadBalanceGoal(lineId, draft.garment);
  };

  const setSmv = (v: string) => {
    if (!draft) return;
    const goal = lineGoal(draft.lineId, num(v));
    setDraft({ ...draft, smv: v, dailyGoal: goal > 0 ? String(goal) : draft.dailyGoal });
  };

  const draftDays = draft ? plannedDays(num(draft.qty), num(draft.dailyGoal)) : 0;
  const draftEnd = draft && draftDays > 0 && draft.startDay ? planEnd(draft.startDay, draftDays, holidays) : "";
  const lateForDelivery = draft && draftEnd && draft.deliveryDate && draftEnd > draft.deliveryDate;

  const saveDraft = async () => {
    if (!draft) return;
    setErr("");
    setMsg("");
    try {
      await api("/ext/plan", { method: "POST", body: JSON.stringify({ ...draft, qty: num(draft.qty), smv: num(draft.smv), dailyGoal: num(draft.dailyGoal) }) });
      setDraft(null);
      await load();
      setMsg("Added to the plan.");
    } catch (e: any) {
      setErr(e.message);
    }
  };

  // ---- Edit and move ----
  const selected = plans.find((p) => p.id === sel);
  const update = async (id: string, body: any) => {
    setErr("");
    setMsg("");
    try {
      await api("/ext/plan/" + id, { method: "PUT", body: JSON.stringify(body) });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const onDown = (e: React.PointerEvent, p: PlanRow) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { id: p.id, x0: e.clientX, moved: false };
    setDrag({ id: p.id, dx: 0 });
  };
  const onMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x0;
    if (Math.abs(dx) > 5) d.moved = true;
    setDrag({ id: d.id, dx });
  };
  const onUp = (e: React.PointerEvent, p: PlanRow) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d) return;
    const dx = e.clientX - d.x0;
    const cols = Math.round(dx / COL);
    if (!d.moved || cols === 0) {
      setSel(p.id);
      return;
    }
    const res = ripple(blocks, p.lineId, holidays, { movedId: p.id, newStart: shiftWorking(p.startDay, cols, holidays), frozenUntil });
    if (res.blocked) {
      setErr(res.blocked);
      return;
    }
    // One order moves straight away. If others are pushed, show what happens to them first.
    if (res.moves.length <= 1) {
      applyMoves(res);
      return;
    }
    setPending({ title: (p.orderNo || "This order") + " to " + fmtDay(res.movedStart), result: res, kind: "drag" });
  };

  // ---- A first draft of the plan for every open order that is not on it ----
  const makeDraft = () => {
    setErr("");
    setMsg("");
    setPending(null);
    const hist = (garment: string) => insights.find((i) => lc(i.garment) === lc(garment));
    const dorders: DraftOrder[] = openOrders
      .filter((o) => !plannedOrderIds.has(String(o.id)))
      .map((o) => {
        const g = smvFor(String(o.garmentType || ""));
        return {
          orderId: String(o.id), orderNo: String(o.orderNo || ""), customer: String(o.client || ""), style: String(o.styleName || ""),
          garment: g.name || String(o.garmentType || ""), qty: Math.max(0, num(o.orderedQuantity) - num(o.dispatchedQuantity)),
          delivery: isoLike(o.deliveryDate), material: materialOf(String(o.id)),
        };
      })
      .filter((d) => d.qty > 0);
    const dlines: DraftLine[] = (cfg ? cfg.lines : []).map((l) => {
      const mine = plans
        .filter((p) => p.lineId === l.id && p.status !== "cancelled")
        .map((p) => ({ p, e: planEnd(p.startDay, p.plannedDays, holidays) }))
        .sort((a, b) => (a.e < b.e ? -1 : 1));
      const last = mine[mine.length - 1];
      return {
        id: l.id,
        name: l.name,
        lastGarment: last ? last.p.garment : "",
        freeFrom: last ? shiftWorking(last.e, 1, holidays) : "",
        // The goal from the line's people and the SMV, scaled by how this garment really performed when there is enough history.
        goalFor: (garment: string) => {
          const base = lineGoal(l.id, smvFor(garment).smv);
          const h = hist(garment);
          const factor = h && h.days >= 3 && h.efficiency > 0 ? Math.max(0.5, Math.min(1.2, h.efficiency / planEff)) : 1;
          return Math.round(base * factor);
        },
      };
    });
    const drafted = draftSchedule(dorders, dlines, today, holidays);
    // Say what is really missing: the garment has no SMV, or it has one and the lines have no crew to work a goal out from.
    drafted.unplaced = drafted.unplaced.map((u) => {
      const s = smvFor(u.order.garment);
      return { ...u, why: s.smv > 0 ? s.name + " has an SMV of " + s.smv + " but no line has a crew in Line setup, so no daily goal can be worked out." : "No SMV or time study for " + (u.order.garment || "this garment") + " yet (Settings, Garment types)." };
    });
    setDraftPlan(drafted);
  };

  const applyDraft = async () => {
    if (!draftPlan) return;
    setBusy(true);
    setErr("");
    try {
      for (const it of draftPlan.items) {
        await api("/ext/plan", {
          method: "POST",
          body: JSON.stringify({
            orderId: it.order.orderId, orderNo: it.order.orderNo, customer: it.order.customer, style: it.order.style, garment: it.order.garment,
            lineId: it.lineId, startDay: it.start, qty: it.order.qty, smv: smvFor(it.order.garment).smv, dailyGoal: it.dailyGoal, note: "Draft plan", deliveryDate: it.order.delivery,
          }),
        });
      }
      setDraftPlan(null);
      await load();
      setMsg(draftPlan.items.length + " orders added to the plan.");
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };

  if (!cfg) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;

  const stats = visible.map((p) => ({ p, st: planStats(p, holidays, today) }));
  const gridW = days.length * COL;

  // While a bar is dragged, where the others on its line would land.
  const dragged = drag ? plans.find((x) => x.id === drag.id) : undefined;
  const dragCols = drag ? Math.round(drag.dx / COL) : 0;
  const preview = dragged && dragCols !== 0 ? ripple(blocks, dragged.lineId, holidays, { movedId: dragged.id, newStart: shiftWorking(dragged.startDay, dragCols, holidays), frozenUntil }) : null;

  // Running orders that the hourly output says will finish later than planned: the rest of their line has to move. Judged only after two
  // days of output, because the first day is slow for every order.
  const forecasts = stats
    .filter(({ p, st }) => p.status !== "done" && p.status !== "cancelled" && p.actual.sewn > 0 && st.actualDays >= 2 && st.variance !== null && st.variance >= 1 && !!st.projectedEnd)
    .map(({ p, st }) => ({ p, st, result: ripple(blocks, p.lineId, holidays, { endOverride: { [p.id]: st.projectedEnd }, frozenUntil }) }));
  const flagText = (fl: ReturnType<typeof flagsFor>) => fl.map((f) => f.text).join(". ");

  return (
    <div className="p-4 md:p-6">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="mr-auto">
          <h1 className="text-xl font-semibold">Planning board</h1>
          <div className="text-sm text-gray-600">Plan each order onto a line for a number of working days. Drag a bar to move it, or click it to edit. Planned days = quantity / daily goal.</div>
        </div>
        <button className={btn} onClick={() => setFrom(shiftWorking(days[0], -5, holidays))}>← Earlier</button>
        <button className={btn} onClick={() => setFrom(today)}>Today</button>
        <button className={btn} onClick={() => setFrom(shiftWorking(days[0], 5, holidays))}>Later →</button>
        <label className="flex items-center gap-1 pb-1.5 text-xs text-gray-600"><input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Show cancelled</label>
        <button className={btn} onClick={makeDraft} title="Propose a plan for every open order that is not on it yet">Draft plan</button>
        <button className="rounded px-3 py-1.5 text-sm text-white" style={{ background: red }} onClick={() => startAdd()}>Add to plan</button>
      </div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600" data-testid="plan-legend"><span className="font-medium">Markers on a bar:</span>{Object.entries(ISSUE_STYLE).map(([k, v]) => <span key={k} className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: v.colour }} />{v.label}</span>)}<span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: FLAG_COLOUR.red }} />Late against delivery</span><span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: FLAG_COLOUR.amber }} />Tight</span></div>

      {forecasts.length > 0 && (
        <div className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-sm">
          <div className="mb-1 font-semibold text-red-800">Running behind plan</div>
          {forecasts.map(({ p, st, result }) => (
            <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1">
              <span className="font-medium">{p.orderNo || "No PO"}</span>
              <span>{lineName(p.lineId)}</span>
              <span className="text-gray-700">planned to finish {fmtDay(st.plannedEnd)}, forecast {fmtDay(st.projectedEnd)} at the pace so far ({st.variance} working day{st.variance === 1 ? "" : "s"} later)</span>
              {result.moves.length > 0 ? (
                <button className={btn} onClick={() => setPending({ title: "Push the rest of " + lineName(p.lineId) + " back for " + (p.orderNo || "the running order"), result, kind: "forecast" })}>
                  See the {result.moves.length} order{result.moves.length === 1 ? "" : "s"} behind it
                </button>
              ) : (
                <span className="text-xs text-gray-600">Nothing is planned behind it on this line.</span>
              )}
            </div>
          ))}
        </div>
      )}

      {pending && (
        <div className="mb-4 rounded border-2 border-amber-500 bg-amber-50 p-3">
          <div className="mb-1 text-sm font-semibold">
            {pending.kind === "drag" ? "Moving " + pending.title + " pushes " + Math.max(0, pending.result.moves.length - 1) + " other order" + (pending.result.moves.length - 1 === 1 ? "" : "s") + " back" : pending.title}
          </div>
          <div className="mb-2 text-xs text-gray-600">Nothing has changed yet. Orders that are running, and orders starting today or tomorrow, stay where they are.</div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Order</th><th>Customer</th><th>From</th><th>To</th><th>Ends</th><th>What it means</th></tr></thead>
              <tbody>
                {pending.result.moves.map((m) => {
                  const p = plans.find((x) => x.id === m.id);
                  const pl = pending.result.placed[m.id];
                  if (!p || !pl) return null;
                  const fl = flagsFor(pl.start, pl.end, { delivery: deliveryOf(p.orderId), material: materialOf(p.orderId) });
                  return (
                    <tr key={m.id} className="border-t border-amber-200">
                      <td className="py-1 font-medium">{p.orderNo || "No PO"}</td>
                      <td>{p.customer}</td>
                      <td>{fmtDay(nextWorking(m.from, holidays))}</td>
                      <td>{fmtDay(m.to)}</td>
                      <td>{fmtDay(pl.end)}</td>
                      <td className="text-xs">{fl.length === 0 ? <span className="text-green-700">Still on time</span> : fl.map((f) => <div key={f.kind} className={f.kind === "late" ? "font-medium text-red-700" : f.kind === "tight" ? "text-amber-700" : "text-slate-700"}>{f.text}</div>)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex gap-3">
            <button className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={busy} onClick={() => applyMoves(pending.result)}>{busy ? "Applying..." : "Apply"}</button>
            <button className={btn} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}

      {draftPlan && (
        <div className="mb-4 rounded border-2 bg-white p-3" style={{ borderColor: red }}>
          <div className="mb-1 text-sm font-semibold">Draft plan for {draftPlan.items.length} order{draftPlan.items.length === 1 ? "" : "s"}</div>
          <div className="mb-2 text-xs text-gray-500">
            Earliest delivery date first. Each order goes to the line that finishes it soonest, counting half a day for a change of garment, and not before its fabric is due. Daily goals use how each garment really performed where there is history. Nothing is saved until you apply it.
          </div>
          {draftPlan.items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Order</th><th>Customer</th><th>Garment</th><th className="text-right">Units</th><th>Line</th><th>Start</th><th>End</th><th className="text-right">Days</th><th>What it means</th></tr></thead>
                <tbody>
                  {draftPlan.items.map((it) => (
                    <tr key={it.order.orderId} className="border-t border-gray-100">
                      <td className="py-1 font-medium">{it.order.orderNo || "No PO"}</td>
                      <td>{it.order.customer}</td>
                      <td>{it.order.garment}{it.changeover ? <span className="ml-1 text-xs text-gray-500">(change of garment)</span> : null}</td>
                      <td className="text-right">{it.order.qty.toLocaleString("en-ZA")}</td>
                      <td>{it.lineName}</td>
                      <td>{fmtDay(it.start)}</td>
                      <td>{fmtDay(it.end)}</td>
                      <td className="text-right">{Math.round(it.days * 10) / 10}</td>
                      <td className="text-xs">{it.flags.length === 0 ? <span className="text-green-700">On time</span> : it.flags.map((f) => <div key={f.kind} className={f.kind === "late" ? "font-medium text-red-700" : f.kind === "tight" ? "text-amber-700" : "text-slate-700"}>{f.text}</div>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {draftPlan.unplaced.length > 0 && (
            <div className="mt-2 rounded bg-gray-50 p-2 text-xs text-gray-700">
              <div className="font-medium">Not placed</div>
              {draftPlan.unplaced.map((u) => <div key={u.order.orderId}>{(u.order.orderNo || "No PO") + ": " + u.why}</div>)}
            </div>
          )}
          {draftPlan.items.length === 0 && draftPlan.unplaced.length === 0 && <div className="text-sm text-gray-500">Every open order is already on the plan.</div>}
          <div className="mt-3 flex gap-3">
            <button className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={busy || draftPlan.items.length === 0} onClick={applyDraft}>{busy ? "Adding..." : "Add all to the plan"}</button>
            <button className={btn} onClick={() => setDraftPlan(null)}>Cancel</button>
          </div>
        </div>
      )}

      {draft && (
        <div className="mb-4 rounded border-2 bg-white p-4" style={{ borderColor: red }}>
          <div className="mb-2 text-sm font-semibold">Add an order to the plan</div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className="block text-xs text-gray-600 md:col-span-2">Open order
              <select className={inp} value={draft.orderId} onChange={(e) => pickOrder(e.target.value)}>
                <option value="">Select an order</option>
                {openOrders.map((o) => (
                  <option key={o.id} value={String(o.id)}>{(o.orderNo || "No PO") + " | " + (o.client || "") + " | " + (o.styleName || "") + " | " + num(o.orderedQuantity) + " units" + (plannedOrderIds.has(String(o.id)) ? " (already planned)" : "")}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-gray-600">Line
              <select className={inp} value={draft.lineId} onChange={(e) => setLine(e.target.value)}>
                {cfg.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <label className="block text-xs text-gray-600">Start day
              <input className={inp} type="date" value={draft.startDay} onChange={(e) => e.target.value && setDraft({ ...draft, startDay: e.target.value })} />
            </label>
            <label className="block text-xs text-gray-600">Quantity to sew (units){sewn > 0 ? " (" + sewn + " already sewn)" : ""}
              <input className={inp} type="number" value={draft.qty} onChange={(e) => setDraft({ ...draft, qty: e.target.value })} />
            </label>
            <label className="block text-xs text-gray-600">SMV (minutes per garment){draft.garment ? " for " + draft.garment : ""}
              <input className={inp} type="number" step="0.01" value={draft.smv} onChange={(e) => setSmv(e.target.value)} />
            </label>
            <label className="block text-xs text-gray-600">Daily goal (units per day)
              <input className={inp} type="number" value={draft.dailyGoal} onChange={(e) => setDraft({ ...draft, dailyGoal: e.target.value })} />
            </label>
            <div className="text-xs text-gray-600 md:col-span-2">
              <div className="mb-1">Daily goal from</div>
              <div className="flex flex-wrap gap-2">
                <button className={btn} disabled={lineGoal(draft.lineId, num(draft.smv)) <= 0} onClick={() => setDraft({ ...draft, dailyGoal: String(lineGoal(draft.lineId, num(draft.smv))) })}>
                  The line: {lineGoal(draft.lineId, num(draft.smv)) || "--"} per day
                </button>
                <button className={btn} disabled={!balanceGoal} onClick={() => balanceGoal && setDraft({ ...draft, dailyGoal: String(balanceGoal.perDay) })}>
                  Latest balance: {balanceGoal ? balanceGoal.perDay + " per day" : "none saved"}
                </button>
              </div>
              <div className="mt-1 text-gray-500">
                Line goal = operators x minutes x efficiency / SMV from Reference data. The balance is the balanced target x working hours{balanceGoal ? ", saved on " + fmtDay(balanceGoal.day) + (balanceGoal.garment ? " for " + balanceGoal.garment : "") : ""}.
              </div>
            </div>
          </div>
          <div className="mt-3 rounded bg-gray-50 p-2 text-sm">
            {draftDays > 0 ? (
              <>
                Planned days: <b>{Math.round(draftDays * 10) / 10}</b> ({num(draft.qty)} / {num(draft.dailyGoal)}). Blocks <b>{blockDays(draftDays)}</b> working days: {fmtDay(nextWorking(draft.startDay, holidays))} to <b>{fmtDay(draftEnd)}</b>.
                {lateForDelivery ? <span className="ml-2 font-medium text-amber-700">This ends after the delivery date {fmtDay(draft.deliveryDate)}.</span> : null}
              </>
            ) : (
              <span className="text-gray-500">Pick an order and enter the quantity and daily goal to see the planned days.</span>
            )}
          </div>
          <div className="mt-3 flex gap-3">
            <button className="rounded px-3 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={!draft.orderId || draftDays <= 0} onClick={saveDraft}>Add to plan</button>
            <button className={btn} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="mb-4 overflow-x-auto rounded border border-gray-200 bg-white">
        <div style={{ width: LABEL + gridW, minWidth: "100%" }}>
          <div className="flex border-b border-gray-200 bg-gray-50 text-center text-xs text-gray-600">
            <div style={{ width: LABEL }} className="shrink-0 px-2 py-1 text-left font-medium">Line</div>
            {days.map((d) => (
              <div key={d} style={{ width: COL }} className={"shrink-0 border-l border-gray-200 py-1 " + (d === today ? "font-semibold text-red-800" : "")}>
                <div>{wd(d)}</div>
                <div>{d.slice(8, 10)}/{d.slice(5, 7)}</div>
              </div>
            ))}
          </div>
          {cfg.lines.map((l) => {
            const lay = layout[l.id] || { lanes: {}, count: 1, overlap: false };
            const height = lay.count * LANE + 8;
            const mine = visible.filter((p) => p.lineId === l.id);
            return (
              <div key={l.id} className="flex border-b border-gray-100">
                <div style={{ width: LABEL }} className="shrink-0 px-2 py-2 text-sm font-medium">
                  {l.name}
                  {lay.overlap ? <div className="text-xs font-normal text-amber-700">Overlapping orders</div> : null}
                </div>
                <div className="relative shrink-0" style={{ width: gridW, height }}>
                  {days.map((d, i) => (
                    <div key={d} className="absolute top-0 h-full border-l border-gray-100" style={{ left: i * COL, width: COL, background: d === today ? "rgba(0,102,0,0.05)" : undefined }} />
                  ))}
                  {mine.map((p) => {
                    // While another bar is dragged, orders that would be pushed show where they would land.
                    const ghost = preview && dragged && drag && drag.id !== p.id && preview.placed[p.id] && preview.placed[p.id].start !== nextWorking(p.startDay, holidays) ? preview.placed[p.id].start : "";
                    const s = ghost || nextWorking(p.startDay, holidays);
                    const idx = workingOffset(days[0], s, holidays);
                    const span = blockDays(p.plannedDays);
                    let left = idx * COL;
                    let width = span * COL;
                    if (left + width <= 0 || left >= gridW) return null;
                    if (left < 0) {
                      width += left;
                      left = 0;
                    }
                    if (left + width > gridW) width = gridW - left;
                    const dx = drag && drag.id === p.id ? drag.dx : 0;
                    const st = planStats(p, holidays, today);
                    const lane = lay.lanes[p.id] || 0;
                    const running = p.status === "running";
                    const done = p.status === "done";
                    const cancelled = p.status === "cancelled";
                    // Late against the delivery date, close to it, or sewing before the fabric is due.
                    const fl = done || cancelled ? [] : flagsFor(s, planEnd(s, p.plannedDays, holidays), { delivery: deliveryOf(p.orderId), material: materialOf(p.orderId) });
                    const pastDue = fl.some((f) => f.kind === "late");
                    const tight = fl.some((f) => f.kind === "tight");
                    const noFabric = fl.some((f) => f.kind === "material");
                    return (
                      <div
                        key={p.id}
                        aria-label={p.orderNo + " | " + p.customer + " | " + p.style + " | " + p.qty + " units | " + Math.round(p.plannedDays * 10) / 10 + " days" + (fl.length ? " | " + flagText(fl) : "")}
                        data-testid={"plan-bar-" + p.id}
                        onPointerEnter={(e) => showHover(e, p.orderId)}
                        onPointerLeave={hideHover}
                        className={"absolute flex cursor-grab touch-none select-none items-center overflow-hidden rounded px-1.5 text-xs" + ((st.flag === "red" || pastDue) && !done && !cancelled && !ghost ? " alert-pulse" : "")}
                        style={{
                          left: left + dx,
                          width: width - 2,
                          top: 4 + lane * LANE,
                          height: LANE - 4,
                          background: cancelled ? "#f3f4f6" : done ? "#dcfce7" : running ? "#006600" : "#e5e7eb",
                          color: running ? "#fff" : "#111827",
                          border: "1px solid " + (sel === p.id ? "#111827" : cancelled ? "#d1d5db" : done ? "#15803d" : running ? "#006600" : "#9ca3af"),
                          textDecoration: cancelled ? "line-through" : undefined,
                          boxShadow: st.flag === "red" || pastDue ? "inset 0 -3px 0 " + FLAG_COLOUR.red : st.flag === "amber" || tight ? "inset 0 -3px 0 " + FLAG_COLOUR.amber : undefined,
                          borderLeft: noFabric ? "4px solid #7c3aed" : undefined,
                          opacity: ghost ? 0.7 : undefined,
                          outline: ghost ? "2px dashed #b45309" : undefined,
                        }}
                        onPointerDown={(e) => { hideHover(); onDown(e, p); }}
                        onPointerMove={onMove}
                        onPointerUp={(e) => onUp(e, p)}
                      >
                        <span className="truncate">{(p.orderNo || "No PO") + " · " + p.qty.toLocaleString("en-ZA")}</span>
                        {!done && !cancelled && (() => { const dots = [...(pastDue ? [{ c: FLAG_COLOUR.red, t: "Late against the delivery date" }] : tight ? [{ c: FLAG_COLOUR.amber, t: "Tight against the delivery date" }] : []), ...(issues[String(p.orderId)] || []).map((i) => ({ c: ISSUE_STYLE[i.kind].colour, t: i.text }))]; return dots.length ? <span className="ml-auto flex shrink-0 items-center gap-0.5 pl-1" data-testid={"plan-markers-" + p.id}>{dots.map((d, i) => <span key={i} title={d.t} className="inline-block h-2.5 w-2.5 rounded-full border border-white" style={{ background: d.c }} />)}</span> : null; })()}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {selected && (
        <div className="mb-4 rounded border border-gray-300 bg-white p-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-sm font-semibold">{selected.orderNo || "No PO"} | {selected.customer} | {selected.style}</div>
            <button className="text-xs underline" onClick={() => setSel("")}>Close</button>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <label className="block text-xs text-gray-600">Line
              <select className={inp} value={selected.lineId} onChange={(e) => update(selected.id, { lineId: e.target.value })}>
                {cfg.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <label className="block text-xs text-gray-600">Start day
              <input className={inp} type="date" defaultValue={selected.startDay} key={selected.id + selected.startDay} onBlur={(e) => e.target.value && e.target.value !== selected.startDay && update(selected.id, { startDay: e.target.value })} />
            </label>
            <label className="block text-xs text-gray-600">Quantity
              <input className={inp} type="number" defaultValue={selected.qty} key={selected.id + "q" + selected.qty} onBlur={(e) => num(e.target.value) > 0 && num(e.target.value) !== selected.qty && update(selected.id, { qty: num(e.target.value) })} />
            </label>
            <label className="block text-xs text-gray-600">Daily goal
              <input className={inp} type="number" defaultValue={selected.dailyGoal} key={selected.id + "g" + selected.dailyGoal} onBlur={(e) => num(e.target.value) > 0 && num(e.target.value) !== selected.dailyGoal && update(selected.id, { dailyGoal: num(e.target.value) })} />
            </label>
            <div className="text-xs text-gray-600">Planned days<div className="pt-1 text-sm font-semibold text-gray-900">{Math.round(selected.plannedDays * 10) / 10} (blocks {blockDays(selected.plannedDays)})</div></div>
          </div>
          {(() => {
            // What the hourly records say about this garment, next to the goal the plan uses.
            const h = insights.find((i) => lc(i.garment) === lc(selected.garment));
            if (!h || h.days < 3) return null;
            return (
              <div className={"mt-2 rounded px-2 py-1 text-xs " + (h.verdict === "smv-low" ? "bg-red-50 text-red-800" : h.verdict === "smv-high" ? "bg-amber-50 text-amber-800" : "bg-gray-50 text-gray-700")}>
                History for {selected.garment}: {h.unitsPerDay.toLocaleString("en-ZA")} units a day on {h.days} days at {Math.round(h.efficiency)}% efficiency (this plan uses {selected.dailyGoal.toLocaleString("en-ZA")} a day).
                {h.verdict === "smv-low" || h.verdict === "smv-high" ? " " + h.verdictText : ""}
                {h.unitsPerDay > 0 && Math.abs(h.unitsPerDay - selected.dailyGoal) / Math.max(1, selected.dailyGoal) > 0.15 ? (
                  <button className="ml-2 underline" onClick={() => update(selected.id, { dailyGoal: h.unitsPerDay })}>Use {h.unitsPerDay.toLocaleString("en-ZA")} a day</button>
                ) : null}
              </div>
            );
          })()}
          <label className="mt-2 block text-xs text-gray-600">Note
            <input className={inp} defaultValue={selected.note} key={selected.id + "n"} onBlur={(e) => e.target.value !== selected.note && update(selected.id, { note: e.target.value })} />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            {selected.status !== "done" && selected.status !== "cancelled" && <button className={btn} onClick={() => update(selected.id, { status: "done" })}>Mark done</button>}
            {selected.status !== "cancelled" && <button className={btn} onClick={() => update(selected.id, { status: "cancelled" })}>Cancel this plan</button>}
            {(selected.status === "done" || selected.status === "cancelled") && <button className={btn} onClick={() => update(selected.id, { status: "planned" })}>Reopen</button>}
          </div>
        </div>
      )}

      <div className="mb-4 rounded border border-gray-200 bg-white p-3">
        <div className="mb-1 text-sm font-semibold">Ready to sew ({ready.length})</div>
        <div className="mb-2 text-xs text-gray-500">Open orders whose fabric has been issued in the MMS and that are not on the plan yet, oldest issue first.</div>
        {ready.length === 0 ? (
          <div className="text-sm text-gray-500">Nothing waiting. Fabric issued against a job linked to an order shows up here.</div>
        ) : (
          <div className="space-y-1">
            {ready.map(({ o, issued }) => (
              <div key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded border border-gray-100 px-3 py-1.5 text-sm">
                <span className="font-medium">{o.orderNo || "No PO"}</span>
                <span>{o.client}</span>
                <span className="text-gray-500">{o.styleName}{o.garmentType ? " · " + o.garmentType : ""}</span>
                <span className="text-xs text-gray-500">{num(o.orderedQuantity).toLocaleString("en-ZA")} units · fabric issued {fmtDay(issued)}{isoLike(o.deliveryDate) ? " · due " + fmtDay(isoLike(o.deliveryDate)) : ""}</span>
                <button className={btn + " ml-auto"} onClick={() => startAdd(String(o.id))}>Plan onto a line</button>
              </div>
            ))}
          </div>
        )}
      </div>

      <StyleInsightsCard rows={insights} planEff={planEff} />

      <div className="rounded border border-gray-200 bg-white p-3">
        <div className="mb-1 text-sm font-semibold">Order performance: plan against actual</div>
        <div className="mb-2 text-xs text-gray-500">Actual days are days with output on the planned line. Projected end uses the average output per day so far. Amber is up to 2 working days late, red is more.</div>
        {stats.length === 0 ? (
          <div className="text-sm text-gray-500">No orders planned yet. Use Add to plan.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-500">
                  <th className="py-1">Order</th><th>Customer</th><th>Line</th><th>Fabric issued</th><th>Planned start</th><th>Planned end</th><th>Actual start</th><th>Actual end</th>
                  <th>Planned days</th><th>Actual days</th><th>Variance (days)</th><th>Output / quantity</th><th>Efficiency</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {stats.map(({ p, st }) => (
                  <tr key={p.id} className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => setSel(p.id)}>
                    <td className="py-1 font-medium">{p.orderNo || "No PO"}<div className="text-xs font-normal text-gray-500">{p.style}</div></td>
                    <td>{p.customer}</td>
                    <td>{lineName(p.lineId)}</td>
                    <td>{issueOf(p.orderId, p.orderNo) ? fmtDay(issueOf(p.orderId, p.orderNo)) : "--"}</td>
                    <td>{fmtDay(st.plannedStart)}</td>
                    <td>{fmtDay(st.plannedEnd)}</td>
                    <td>{st.actualStart ? fmtDay(st.actualStart) : "--"}</td>
                    <td>{st.actualEnd ? fmtDay(st.actualEnd) : st.projectedEnd ? <span className="text-gray-500">{fmtDay(st.projectedEnd)} (projected)</span> : "--"}</td>
                    <td>{Math.round(p.plannedDays * 10) / 10}</td>
                    <td>{st.actualDays}</td>
                    <td style={{ color: st.variance === null ? undefined : st.variance > 0 ? FLAG_COLOUR[st.flag === "red" ? "red" : "amber"] : "#15803d" }}>{st.variance === null ? "--" : (st.variance > 0 ? "+" : "") + st.variance}</td>
                    <td>{p.actual.sewn.toLocaleString("en-ZA")} / {p.qty.toLocaleString("en-ZA")} ({Math.round(st.pct)}%)</td>
                    <td>{p.actual.efficiency === null ? "--" : Math.round(p.actual.efficiency) + "%"}</td>
                    <td style={{ color: FLAG_COLOUR[st.flag] }}>
                      {st.flagText || (p.status === "planned" ? "Planned" : "")}
                      {p.status !== "done" && p.status !== "cancelled"
                        ? flagsFor(st.plannedStart, st.plannedEnd, { delivery: deliveryOf(p.orderId), material: materialOf(p.orderId) }).map((f) => (
                            <div key={f.kind} className={"text-xs " + (f.kind === "late" ? "font-medium text-red-700" : f.kind === "tight" ? "text-amber-700" : "text-slate-700")}>{f.text}</div>
                          ))
                        : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {hover && !drag && (
        <div
          className="pointer-events-none fixed z-50 w-80 rounded-lg border border-gray-300 bg-white p-3 shadow-lg"
          style={{ left: Math.max(8, Math.min(hover.x, window.innerWidth - 340)), top: Math.max(8, Math.min(hover.y + 6, window.innerHeight - 440)) }}
        >
          <JobSummaryCard orderId={hover.orderId} />
          {(issues[String(hover.orderId)] || []).length > 0 && <div className="mt-2 space-y-1 border-t border-gray-200 pt-2" data-testid="hover-issues">{(issues[String(hover.orderId)] || []).map((i, n) => <div key={n} className="flex items-start gap-1.5 text-xs"><span className="mt-1 inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: ISSUE_STYLE[i.kind].colour }} /><span>{i.text}</span></div>)}</div>}
        </div>
      )}
    </div>
  );
}

