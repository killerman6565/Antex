import { absenceReasonList } from "../lib/reasons";
import { Router, type IRouter } from "express";
import type { Pool } from "pg";
import { requireAdmin } from "../lib/authorization";
import { findOrCreateOperation, getRef } from "../ref/store";
import { shiftFor, scoredMinutes, lineDay, DEFAULT_LOST_REASONS, type Slot, type OperatorDay } from "@workspace/production-calc";
import { initLosses } from "./losses";
import { withTx } from "../lib/pg";

let ready: Promise<void> | null = null;

export function initExt(pool: Pool): Promise<void> {
  if (!ready) {
    const stmts = [
      "CREATE TABLE IF NOT EXISTS robot_run (day TEXT NOT NULL, line_id TEXT NOT NULL, order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', customer TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT '', garment_id TEXT NOT NULL DEFAULT '', garment TEXT NOT NULL DEFAULT '', smv NUMERIC NOT NULL DEFAULT 0, operators NUMERIC NOT NULL DEFAULT 0, minutes NUMERIC NOT NULL DEFAULT 0, efficiency NUMERIC NOT NULL DEFAULT 100, PRIMARY KEY (day, line_id))",
      "CREATE TABLE IF NOT EXISTS robot_dash_daily (day TEXT NOT NULL, line_id TEXT NOT NULL, total NUMERIC NOT NULL DEFAULT 0, hourly_target NUMERIC NOT NULL DEFAULT 0, slots_filled INTEGER NOT NULL DEFAULT 0, slots INTEGER NOT NULL DEFAULT 0, operators NUMERIC NOT NULL DEFAULT 0, minutes_worked NUMERIC NOT NULL DEFAULT 0, smv NUMERIC NOT NULL DEFAULT 0, earned_minutes NUMERIC NOT NULL DEFAULT 0, garment TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', customer TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, line_id))",
      // Round 5: attendance, saved balances and absence counts on the permanent daily record.
      "ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS rostered INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS absent INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS on_leave INTEGER NOT NULL DEFAULT 0",
      "CREATE TABLE IF NOT EXISTS robot_attendance (day TEXT NOT NULL, operator_id TEXT NOT NULL, line_id TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'present', reason TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, operator_id))",
      "CREATE TABLE IF NOT EXISTS actions (id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'action', source TEXT NOT NULL DEFAULT '', line_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created TEXT NOT NULL DEFAULT '', closed TEXT NOT NULL DEFAULT '')",
      "CREATE TABLE IF NOT EXISTS robot_order_plan (id TEXT PRIMARY KEY, order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', customer TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT '', garment TEXT NOT NULL DEFAULT '', line_id TEXT NOT NULL DEFAULT '', start_day TEXT NOT NULL DEFAULT '', qty NUMERIC NOT NULL DEFAULT 0, smv NUMERIC NOT NULL DEFAULT 0, daily_goal NUMERIC NOT NULL DEFAULT 0, planned_days NUMERIC NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'planned', actual_start TEXT NOT NULL DEFAULT '', actual_end TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '')",
      "CREATE TABLE IF NOT EXISTS robot_balance (day TEXT NOT NULL, line_id TEXT NOT NULL, data JSONB NOT NULL, updated TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, line_id))",
      "CREATE TABLE IF NOT EXISTS a3_reports (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', owner TEXT NOT NULL DEFAULT '', data JSONB NOT NULL, created TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '')",
      "CREATE TABLE IF NOT EXISTS s5_audits (id TEXT PRIMARY KEY, area TEXT NOT NULL DEFAULT '', day TEXT NOT NULL DEFAULT '', auditor TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL DEFAULT 0, complete BOOLEAN NOT NULL DEFAULT false, data JSONB NOT NULL, created TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '')",
    ];
    ready = stmts.reduce((p: Promise<any>, q) => p.then(() => pool.query(q)), Promise.resolve()).then(() => undefined);
    ready.catch(() => {
      ready = null;
    });
  }
  return ready as Promise<void>;
}

function isDay(s: unknown): s is string {
  return typeof s === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s);
}

function shiftDay(day: string, delta: number): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

const nn = (v: unknown) => {
  const x = parseFloat(String(v === undefined || v === null ? "" : v));
  return isFinite(x) && x >= 0 ? x : 0;
};

const a3Id = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

// The 5S audit sheet has five sections (sort, set in order, shine, standardise, sustain) of five questions, each
// scored 0 to 4. The question text lives in the page; the server only needs the shape, and works the totals out
// itself so a stored total can never disagree with the scores.
const S5_QUESTIONS = 5;
const S5_SECTIONS = 5;

function cleanS5(b: any) {
  const src = b && typeof b === "object" ? b : {};
  const s = (v: unknown, n: number) => String(v === undefined || v === null ? "" : v).slice(0, n);
  const rawScores: any[] = Array.isArray(src.scores) ? src.scores : [];
  const scores: (number | null)[][] = [];
  const comments: string[] = [];
  const subtotals: number[] = [];
  let answered = 0;
  for (let i = 0; i < S5_SECTIONS; i++) {
    const row = Array.isArray(rawScores[i]) ? rawScores[i] : [];
    const out: (number | null)[] = [];
    let sub = 0;
    for (let j = 0; j < S5_QUESTIONS; j++) {
      const v = row[j];
      const n = typeof v === "number" ? v : v === null || v === undefined || v === "" ? NaN : Number(v);
      if (Number.isInteger(n) && n >= 0 && n <= 4) {
        out.push(n);
        sub += n;
        answered++;
      } else out.push(null);
    }
    scores.push(out);
    subtotals.push(sub);
    comments.push(s(Array.isArray(src.comments) ? src.comments[i] : "", 600));
  }
  return {
    area: s(src.area, 120).trim(),
    day: isDay(src.day) ? String(src.day) : "",
    auditor: s(src.auditor, 80).trim(),
    who: s(src.who, 120),
    company: s(src.company, 80),
    scores,
    comments,
    subtotals,
    total: subtotals.reduce((a, c) => a + c, 0),
    complete: answered === S5_SECTIONS * S5_QUESTIONS,
  };
}

// An A3 report is the seven-section problem-solving sheet. Everything the page shows lives in one JSON document;
// this keeps lengths bounded and drops malformed rows so the page can trust what it reads back.
function cleanA3(b: any) {
  const src = b && typeof b === "object" ? b : {};
  const s = (v: unknown, n: number) => String(v === undefined || v === null ? "" : v).slice(0, n);
  const day = (v: unknown) => (isDay(v) ? String(v) : "");
  const plan = (Array.isArray(src.plan) ? src.plan : [])
    .slice(0, 40)
    .map((p: any) => ({ id: s(p && p.id, 24) || a3Id(), what: s(p && p.what, 300), who: s(p && p.who, 80), when: day(p && p.when), done: !!(p && p.done) }))
    .filter((p: any) => p.what.trim() || p.who.trim());
  const readings = (Array.isArray(src.readings) ? src.readings : [])
    .slice(0, 120)
    .map((x: any) => ({ id: s(x && x.id, 24) || a3Id(), date: day(x && x.date), value: s(x && x.value, 30), note: s(x && x.note, 200) }))
    .filter((x: any) => x.date && x.value.trim());
  return {
    title: s(src.title, 160).trim(),
    owner: s(src.owner, 80),
    coach: s(src.coach, 80),
    team: s(src.team, 200),
    stakeholders: s(src.stakeholders, 200),
    startDate: day(src.startDate),
    problem: s(src.problem, 600),
    current: s(src.current, 6000),
    goal: s(src.goal, 1000),
    analysis: s(src.analysis, 8000),
    countermeasures: s(src.countermeasures, 6000),
    plan,
    kpiName: s(src.kpiName, 80),
    kpiUnit: s(src.kpiUnit, 20),
    kpiBaseline: s(src.kpiBaseline, 30),
    kpiTarget: s(src.kpiTarget, 30),
    readings,
    followUp: s(src.followUp, 4000),
  };
}

// The hourly slots a line has on a day, from the shift calendar. A day the factory is closed (someone worked a Saturday) uses the first pattern, so
// the hours that were scored still have a length.
export function daySlots(cfg: any, day: string, lineId: string): Slot[] {
  const shift = cfg && cfg.shift;
  if (!shift) return ((cfg && cfg.slots) || []).map((s: any) => ({ id: s.id, label: s.label, start: "", end: "", minutes: 60 }));
  const r = shiftFor(shift, day, lineId);
  if (r.working) return r.slots;
  return shift.patterns[0] ? shift.patterns[0].slots : [];
}

// Permanent daily record for a line: output, goal, headcount, SMV, earned minutes, and the minutes behind the efficiency (see
// @workspace/production-calc efficiency.ts): present, off-standard, the shift minutes of the hours scored, and where "present" came from.
// roster: pass the day's roster when it has already been loaded (snapshotDay does, once for all the lines), so it is not read again for every line.
export async function snapshotLine(pool: Pool, cfg: any, day: string, lineId: string, roster?: Awaited<ReturnType<typeof loadRoster>>): Promise<void> {
  await initExt(pool);
  await initLosses(pool);
  const sc = await pool.query("SELECT slot_id, value FROM robot_scores WHERE day = $1 AND line_id = $2", [day, lineId]);
  const tg = await pool.query("SELECT target, garment FROM robot_targets WHERE day = $1 AND line_id = $2", [day, lineId]);
  const run = await pool.query("SELECT * FROM robot_run WHERE day = $1 AND line_id = $2", [day, lineId]);
  const r = run.rows[0];
  const line = (cfg.lines || []).find((l: any) => l.id === lineId);
  const g = line && line.garmentId ? (cfg.garments || []).find((x: any) => x.id === line.garmentId) : null;
  const slots = daySlots(cfg, day, lineId);
  const total = sc.rows.reduce((a: number, x: any) => a + Number(x.value), 0);
  const n = sc.rows.length;
  const hourlyTarget = tg.rows[0] ? Number(tg.rows[0].target) : nn(g ? g.target : line ? line.target : 0);
  const runOperators = r ? Number(r.operators) : 0;
  const smv = r ? Number(r.smv) : 0;
  const garment = r && r.garment ? r.garment : tg.rows[0] ? tg.rows[0].garment : "";
  const shiftMinutes = slots.reduce((a, x) => a + x.minutes, 0);
  const scored = scoredMinutes(slots, sc.rows.map((x: any) => String(x.slot_id)));

  // People at work: from the roll call when it places anyone on this line, otherwise the headcount in Line setup (and the row says so).
  let operators: OperatorDay[] | null = null;
  const call = await pool.query("SELECT 1 FROM robot_attendance WHERE day = $1 LIMIT 1", [day]);
  if (call.rows.length) {
    const ros = roster || (await loadRoster(pool, cfg, day));
    const mine = ros.operators.filter((o) => o.workLineId === lineId && o.status !== "");
    if (mine.some((o) => WORKING.indexOf(o.status) >= 0)) operators = mine.map((o) => ({ status: o.status, minutesMissed: o.minutesMissed }));
  }
  const lossRow = await pool.query("SELECT lost FROM robot_losses WHERE day = $1 AND line_id = $2", [day, lineId]);
  const reasons = Array.isArray(cfg.lostReasons) && cfg.lostReasons.length ? cfg.lostReasons : DEFAULT_LOST_REASONS;
  const d = lineDay({ units: total, smv, scoredMinutes: scored, operators, fallbackOperators: runOperators, lost: lossRow.rows[0] ? lossRow.rows[0].lost : null, reasons });

  await pool.query(
    "INSERT INTO robot_dash_daily (day, line_id, total, hourly_target, slots_filled, slots, operators, minutes_worked, smv, earned_minutes, garment, order_no, customer, present_minutes, off_standard_minutes, shift_minutes, scored_minutes, present_source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) ON CONFLICT (day, line_id) DO UPDATE SET total = EXCLUDED.total, hourly_target = EXCLUDED.hourly_target, slots_filled = EXCLUDED.slots_filled, slots = EXCLUDED.slots, operators = EXCLUDED.operators, minutes_worked = EXCLUDED.minutes_worked, smv = EXCLUDED.smv, earned_minutes = EXCLUDED.earned_minutes, garment = EXCLUDED.garment, order_no = EXCLUDED.order_no, customer = EXCLUDED.customer, present_minutes = EXCLUDED.present_minutes, off_standard_minutes = EXCLUDED.off_standard_minutes, shift_minutes = EXCLUDED.shift_minutes, scored_minutes = EXCLUDED.scored_minutes, present_source = EXCLUDED.present_source",
    [day, lineId, total, hourlyTarget, n, slots.length, runOperators, scored, smv, d.earned, garment || "", r ? r.order_no : "", r ? r.customer : "", d.present, d.offStandard, shiftMinutes, scored, d.presentSource],
  );
}

// Writes the daily record again for every line that has one on a day (after the roll call or the lost time changes).
export async function snapshotDay(pool: Pool, cfg: any, day: string): Promise<number> {
  await initExt(pool);
  const rows = await pool.query("SELECT DISTINCT line_id FROM (SELECT line_id FROM robot_scores WHERE day = $1 UNION SELECT line_id FROM robot_run WHERE day = $1) x WHERE line_id <> $2", [day, "_factory"]);
  // The roll call is read once for the day and handed to every line.
  let roster: Awaited<ReturnType<typeof loadRoster>> | undefined;
  if (rows.rows.length) {
    const call = await pool.query("SELECT 1 FROM robot_attendance WHERE day = $1 LIMIT 1", [day]);
    if (call.rows.length) roster = await loadRoster(pool, cfg, day);
  }
  for (const x of rows.rows) await snapshotLine(pool, cfg, day, x.line_id, roster);
  return rows.rows.length;
}

export const ATT_STATUSES = ["present", "absent", "late", "leave", "training", "moved"];
// Statuses where the operator is at work on the line they are placed on.
const WORKING = ["present", "late", "moved"];

type RosterOperator = { id: string; name: string; homeLineId: string; status: string; workLineId: string; reason: string; note: string; minutesMissed: number };

// Operators have a home line in the shared reference data. Attendance, balance and plan use the Production Robot line id,
// reached through the robotLineId link on the reference line.
export async function loadRoster(pool: Pool, cfg: any, day: string) {
  await initExt(pool);
  const operators = await getRef<any[]>(pool, "operators", []);
  const refLines = await getRef<any[]>(pool, "lines", []);
  const toRobot = new Map<string, string>();
  const byName = new Map<string, string>();
  (cfg.lines || []).forEach((l: any) => byName.set(String(l.name || "").trim().toLowerCase(), String(l.id)));
  refLines.forEach((l: any) => {
    if (!l) return;
    // Linked by robotLineId when set, otherwise by matching name (as Line setup always did).
    const hit = l.robotLineId || byName.get(String(l.name || "").trim().toLowerCase());
    if (hit) toRobot.set(String(l.id), String(hit));
  });
  const rows = await pool.query("SELECT * FROM robot_attendance WHERE day = $1", [day]);
  const byOp = new Map<string, any>();
  rows.rows.forEach((x: any) => byOp.set(x.operator_id, x));
  const roster: RosterOperator[] = operators
    .filter((o: any) => o && o.active !== false)
    .map((o: any) => {
      const home = toRobot.get(String(o.homeLineId || "")) || "";
      const row = byOp.get(String(o.id));
      return {
        id: String(o.id),
        name: String(o.name || ""),
        homeLineId: home,
        status: row ? row.status : "present",
        workLineId: row && row.line_id ? row.line_id : home,
        reason: row ? row.reason : "",
        note: row ? row.note : "",
        minutesMissed: row ? Number(row.minutes_missed) || 0 : 0,
      };
    });
  const lines = (cfg.lines || []).map((l: any) => {
    const mine = roster.filter((o) => o.homeLineId === l.id);
    const absent = mine.filter((o) => o.status === "absent").length;
    const onLeave = mine.filter((o) => o.status === "leave").length;
    const present = roster.filter((o) => o.workLineId === l.id && WORKING.indexOf(o.status) >= 0).length;
    return {
      lineId: l.id,
      name: l.name,
      rostered: mine.length,
      present,
      absent,
      onLeave,
      absentPct: mine.length > 0 ? Math.round((absent / mine.length) * 1000) / 10 : null,
    };
  });
  // The roll call is for the whole factory: everybody active is in the pool, and the pool is shared out to the lines
  // each day. Absenteeism is therefore a factory figure: unplanned absent / everybody on the roll.
  const count = (s: string) => roster.filter((o) => o.status === s).length;
  const factory = {
    rostered: roster.length,
    present: roster.filter((o) => WORKING.indexOf(o.status) >= 0).length,
    assigned: roster.filter((o) => o.workLineId && WORKING.indexOf(o.status) >= 0).length,
    absent: count("absent"),
    late: count("late"),
    onLeave: count("leave"),
    training: count("training"),
    absentPct: roster.length > 0 ? Math.round((count("absent") / roster.length) * 1000) / 10 : null,
  };
  return { operators: roster, lines, factory };
}

// The pseudo line that carries the factory-wide roll call in the permanent daily record.
export const FACTORY_ROW = "_factory";

// Writes the factory roll call (everybody on the roll, absent, on planned leave) into the permanent daily record.
export async function syncAttendanceToDash(pool: Pool, cfg: any, day: string): Promise<void> {
  const r = await loadRoster(pool, cfg, day);
  if (r.factory.rostered <= 0) return;
  // Earlier versions wrote one row per home line. Zero them so a day is never counted twice.
  await pool.query("UPDATE robot_dash_daily SET rostered = 0, absent = 0, on_leave = 0 WHERE day = $1 AND line_id <> $2", [day, FACTORY_ROW]);
  await pool.query(
    "INSERT INTO robot_dash_daily (day, line_id, rostered, absent, on_leave) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (day, line_id) DO UPDATE SET rostered = EXCLUDED.rostered, absent = EXCLUDED.absent, on_leave = EXCLUDED.on_leave",
    [day, FACTORY_ROW, r.factory.rostered, r.factory.absent, r.factory.onLeave],
  );
}

export function extRouter(pool: Pool, getConfig: () => Promise<any>): IRouter {
  const r: IRouter = Router();

  // Floor users can add an operation to the shared library while doing a time study.
  r.post("/library/operation", async (req, res) => {
    const name = String((req.body && req.body.name) || "").trim();
    if (!name) {
      res.status(400).json({ message: "name is required" });
      return;
    }
    const out = await findOrCreateOperation(pool, name, String((req.body && req.body.machineTypeId) || ""));
    res.json({ operation: out.op, created: out.created });
  });

  // Order plan: an order planned onto a line from a start day. Days are working days (Monday to Friday, less the
  // non-working dates in the robot settings), worked out by the page. Actuals come from the daily scores.
  const planOut = (x: any, actual: any) => ({
    id: x.id,
    orderId: x.order_id,
    orderNo: x.order_no,
    customer: x.customer,
    style: x.style,
    garment: x.garment,
    lineId: x.line_id,
    startDay: x.start_day,
    qty: Number(x.qty),
    smv: Number(x.smv),
    dailyGoal: Number(x.daily_goal),
    plannedDays: Number(x.planned_days),
    status: x.status,
    actualStart: x.actual_start,
    actualEnd: x.actual_end,
    note: x.note,
    created: x.created,
    updated: x.updated,
    actual: actual || { sewn: 0, firstDay: "", lastDay: "", days: 0, efficiency: null },
  });

  r.get("/plan", async (req, res) => {
    await initExt(pool);
    const lineId = String(req.query.lineId || "");
    const q = lineId
      ? await pool.query("SELECT * FROM robot_order_plan WHERE line_id = $1 ORDER BY start_day, created", [lineId])
      : await pool.query("SELECT * FROM robot_order_plan ORDER BY start_day, created");
    const ids = Array.from(new Set(q.rows.map((x: any) => String(x.order_id)).filter((x: string) => !!x)));
    const act = ids.length
      ? await pool.query(
          "SELECT r.order_id, r.line_id, d.day, d.total, d.operators, d.minutes_worked, d.smv FROM robot_dash_daily d JOIN robot_run r ON r.day = d.day AND r.line_id = d.line_id WHERE r.order_id = ANY($1::text[]) AND d.total > 0 ORDER BY d.day",
          [ids],
        )
      : { rows: [] as any[] };
    const plans = [];
    for (const x of q.rows) {
      const mine = act.rows.filter((a: any) => a.order_id === x.order_id && a.line_id === x.line_id);
      const sewn = mine.reduce((a: number, y: any) => a + Number(y.total), 0);
      const earned = mine.reduce((a: number, y: any) => a + Number(y.total) * Number(y.smv), 0);
      const avail = mine.reduce((a: number, y: any) => a + Number(y.operators) * Number(y.minutes_worked), 0);
      const actual = {
        sewn,
        firstDay: mine.length ? mine[0].day : "",
        lastDay: mine.length ? mine[mine.length - 1].day : "",
        days: new Set(mine.map((y: any) => y.day)).size,
        efficiency: avail > 0 ? (earned / avail) * 100 : null,
      };
      // Keep status and actual dates in step with what the floor has scored. Cancelled and marked-done plans are left alone.
      let status = x.status;
      let aStart = x.actual_start;
      let aEnd = x.actual_end;
      if (x.status !== "cancelled" && x.status !== "done") {
        if (actual.sewn > 0) {
          status = actual.sewn >= Number(x.qty) && Number(x.qty) > 0 ? "done" : "running";
          aStart = actual.firstDay;
          aEnd = status === "done" ? actual.lastDay : "";
        }
      } else if (x.status === "done" && !aStart && actual.firstDay) {
        aStart = actual.firstDay;
      }
      if (status !== x.status || aStart !== x.actual_start || aEnd !== x.actual_end) {
        await pool.query("UPDATE robot_order_plan SET status = $2, actual_start = $3, actual_end = $4 WHERE id = $1", [x.id, status, aStart, aEnd]);
        x.status = status;
        x.actual_start = aStart;
        x.actual_end = aEnd;
      }
      plans.push(planOut(x, actual));
    }
    res.json({ plans });
  });

  const planValues = async (b: any, cur?: any) => {
    const cfg = await getConfig();
    const pick = (k: string, ck: string, fallback: any) => (b[k] !== undefined ? b[k] : cur ? cur[ck] : fallback);
    const lineId = String(pick("lineId", "line_id", ""));
    const startDay = String(pick("startDay", "start_day", ""));
    const qty = nn(pick("qty", "qty", 0));
    const goal = nn(pick("dailyGoal", "daily_goal", 0));
    if (!(cfg.lines || []).some((l: any) => l.id === lineId)) return { error: "Pick a production line" };
    if (!isDay(startDay)) return { error: "Pick a start day" };
    if (qty <= 0) return { error: "Quantity must be more than zero" };
    if (goal <= 0) return { error: "Daily goal must be more than zero" };
    return {
      v: {
        orderId: String(pick("orderId", "order_id", "")),
        orderNo: String(pick("orderNo", "order_no", "")),
        customer: String(pick("customer", "customer", "")),
        style: String(pick("style", "style", "")),
        garment: String(pick("garment", "garment", "")),
        lineId,
        startDay,
        qty,
        smv: nn(pick("smv", "smv", 0)),
        dailyGoal: goal,
        plannedDays: Math.round((qty / goal) * 100) / 100,
        note: String(pick("note", "note", "")).slice(0, 300),
      },
    };
  };

  r.post("/plan", async (req, res) => {
    await initExt(pool);
    const out: any = await planValues(req.body || {});
    if (out.error) {
      res.status(400).json({ message: out.error });
      return;
    }
    const v = out.v;
    const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    const now = new Date().toISOString();
    await pool.query(
      "INSERT INTO robot_order_plan (id, order_id, order_no, customer, style, garment, line_id, start_day, qty, smv, daily_goal, planned_days, status, note, created, updated) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'planned',$13,$14,$14)",
      [id, v.orderId, v.orderNo, v.customer, v.style, v.garment, v.lineId, v.startDay, v.qty, v.smv, v.dailyGoal, v.plannedDays, v.note, now],
    );
    res.json({ ok: true, id });
  });

  r.put("/plan/:id", async (req, res) => {
    await initExt(pool);
    const cur = await pool.query("SELECT * FROM robot_order_plan WHERE id = $1", [req.params.id]);
    if (!cur.rows[0]) {
      res.status(404).json({ message: "Plan not found" });
      return;
    }
    const b = req.body || {};
    const out: any = await planValues(b, cur.rows[0]);
    if (out.error) {
      res.status(400).json({ message: out.error });
      return;
    }
    const v = out.v;
    let status = cur.rows[0].status;
    let aEnd = cur.rows[0].actual_end;
    if (b.status !== undefined) {
      if (["planned", "running", "done", "cancelled"].indexOf(String(b.status)) < 0) {
        res.status(400).json({ message: "Unknown status" });
        return;
      }
      status = String(b.status);
      if (status === "done" && !aEnd) aEnd = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
      if (status !== "done") aEnd = "";
    }
    await pool.query(
      "UPDATE robot_order_plan SET order_id=$2, order_no=$3, customer=$4, style=$5, garment=$6, line_id=$7, start_day=$8, qty=$9, smv=$10, daily_goal=$11, planned_days=$12, note=$13, status=$14, actual_end=$15, updated=$16 WHERE id = $1",
      [req.params.id, v.orderId, v.orderNo, v.customer, v.style, v.garment, v.lineId, v.startDay, v.qty, v.smv, v.dailyGoal, v.plannedDays, v.note, status, aEnd, new Date().toISOString()],
    );
    res.json({ ok: true });
  });

  // Actions and ideas from the huddle. Floor users add and close them; only admins delete.
  const ACTION_STATUS: Record<string, string[]> = { action: ["open", "done", "dropped"], idea: ["new", "trying", "adopted", "dropped"] };
  const actionOut = (x: any) => ({ id: x.id, kind: x.kind, source: x.source, lineId: x.line_id, title: x.title, detail: x.detail, owner: x.owner, due: x.due, status: x.status, created: x.created, closed: x.closed });
  const isOpenStatus = (kind: string, status: string) => (kind === "idea" ? status === "new" || status === "trying" : status === "open");

  r.get("/actions", async (req, res) => {
    await initExt(pool);
    const q = await pool.query("SELECT * FROM actions ORDER BY created DESC");
    let list = q.rows.map(actionOut);
    const lineId = String(req.query.lineId || "");
    if (lineId) list = list.filter((x: any) => x.lineId === lineId || x.lineId === "");
    if (req.query.kind) list = list.filter((x: any) => x.kind === String(req.query.kind));
    if (req.query.status) list = list.filter((x: any) => x.status === String(req.query.status));
    if (req.query.owner) list = list.filter((x: any) => String(x.owner).trim().toLowerCase() === String(req.query.owner).trim().toLowerCase());
    if (req.query.overdue === "1") {
      const today = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
      list = list.filter((x: any) => x.kind === "action" && x.status === "open" && x.due && x.due < today);
    }
    res.json({ actions: list });
  });

  r.post("/actions", async (req, res) => {
    await initExt(pool);
    const b = req.body || {};
    const kind = b.kind === "idea" ? "idea" : "action";
    const title = String(b.title || "").trim().slice(0, 160);
    if (!title) {
      res.status(400).json({ message: "Enter a title" });
      return;
    }
    const due = b.due ? String(b.due) : "";
    if (due && !isDay(due)) {
      res.status(400).json({ message: "Due date must be YYYY-MM-DD" });
      return;
    }
    const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    await pool.query(
      "INSERT INTO actions (id, kind, source, line_id, title, detail, owner, due, status, created, closed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'')",
      [id, kind, String(b.source || "manual").slice(0, 40), String(b.lineId || ""), title, String(b.detail || "").slice(0, 600), String(b.owner || "").trim().slice(0, 80), due, kind === "idea" ? "new" : "open", new Date().toISOString()],
    );
    res.json({ ok: true, id });
  });

  r.put("/actions/:id", async (req, res) => {
    await initExt(pool);
    const cur = await pool.query("SELECT * FROM actions WHERE id = $1", [req.params.id]);
    const x = cur.rows[0];
    if (!x) {
      res.status(404).json({ message: "Not found" });
      return;
    }
    const b = req.body || {};
    const status = b.status !== undefined ? String(b.status) : x.status;
    if (ACTION_STATUS[x.kind].indexOf(status) < 0) {
      res.status(400).json({ message: "Status " + status + " is not valid for an " + x.kind });
      return;
    }
    const due = b.due !== undefined ? String(b.due || "") : x.due;
    if (due && !isDay(due)) {
      res.status(400).json({ message: "Due date must be YYYY-MM-DD" });
      return;
    }
    const closed = isOpenStatus(x.kind, status) ? "" : x.closed || new Date().toISOString();
    await pool.query(
      "UPDATE actions SET title=$2, detail=$3, owner=$4, due=$5, line_id=$6, status=$7, closed=$8 WHERE id = $1",
      [
        x.id,
        b.title !== undefined ? String(b.title).trim().slice(0, 160) || x.title : x.title,
        b.detail !== undefined ? String(b.detail).slice(0, 600) : x.detail,
        b.owner !== undefined ? String(b.owner).trim().slice(0, 80) : x.owner,
        due,
        b.lineId !== undefined ? String(b.lineId) : x.line_id,
        status,
        closed,
      ],
    );
    res.json({ ok: true });
  });

  r.delete("/actions/:id", requireAdmin, async (req, res) => {
    await initExt(pool);
    await pool.query("DELETE FROM actions WHERE id = $1", [req.params.id]);
    res.json({ ok: true });
  });

  // A3 problem-solving reports. Floor users create and edit them; only admins delete.
  const a3Out = (x: any) => ({ id: x.id, title: x.title, status: x.status, owner: x.owner, created: x.created, updated: x.updated, data: x.data });

  r.get("/a3", async (_req, res) => {
    await initExt(pool);
    const q = await pool.query("SELECT id, title, status, owner, created, updated, data->>'startDate' AS start_date FROM a3_reports ORDER BY updated DESC");
    res.json({
      reports: q.rows.map((x: any) => ({ id: x.id, title: x.title, status: x.status, owner: x.owner, startDate: x.start_date || "", created: x.created, updated: x.updated })),
    });
  });

  r.get("/a3/:id", async (req, res) => {
    await initExt(pool);
    const q = await pool.query("SELECT * FROM a3_reports WHERE id = $1", [req.params.id]);
    if (!q.rows[0]) {
      res.status(404).json({ message: "A3 not found" });
      return;
    }
    res.json(a3Out(q.rows[0]));
  });

  r.post("/a3", async (req, res) => {
    await initExt(pool);
    const data = cleanA3(req.body && req.body.data ? req.body.data : { title: req.body && req.body.title });
    if (!data.title) {
      res.status(400).json({ message: "Enter a title for the A3" });
      return;
    }
    const id = a3Id();
    const now = new Date().toISOString();
    await pool.query("INSERT INTO a3_reports (id, title, status, owner, data, created, updated) VALUES ($1,$2,'open',$3,$4,$5,$5)", [id, data.title, data.owner, JSON.stringify(data), now]);
    res.json({ ok: true, id });
  });

  r.put("/a3/:id", async (req, res) => {
    await initExt(pool);
    const cur = await pool.query("SELECT * FROM a3_reports WHERE id = $1", [req.params.id]);
    if (!cur.rows[0]) {
      res.status(404).json({ message: "A3 not found" });
      return;
    }
    const b = req.body || {};
    const data = cleanA3(b.data);
    if (!data.title) {
      res.status(400).json({ message: "Enter a title for the A3" });
      return;
    }
    const status = b.status === undefined ? cur.rows[0].status : String(b.status);
    if (["open", "closed"].indexOf(status) < 0) {
      res.status(400).json({ message: "Status must be open or closed" });
      return;
    }
    const now = new Date().toISOString();
    await pool.query("UPDATE a3_reports SET title=$2, status=$3, owner=$4, data=$5, updated=$6 WHERE id = $1", [req.params.id, data.title, status, data.owner, JSON.stringify(data), now]);
    res.json({ ok: true, updated: now });
  });

  r.delete("/a3/:id", requireAdmin, async (req, res) => {
    await initExt(pool);
    await pool.query("DELETE FROM a3_reports WHERE id = $1", [req.params.id]);
    res.json({ ok: true });
  });

  // 5S audits. Anyone on the floor can run and edit one; only admins delete. The previous score for the same area
  // (matched ignoring case) is looked up here so the sheet can show last score and difference.
  const s5Prev = async (area: string, day: string, selfId: string) => {
    const q = await pool.query(
      "SELECT id, day, total, complete FROM s5_audits WHERE lower(area) = lower($1) AND id <> $3 AND day < $2 AND day <> '' ORDER BY day DESC, created DESC LIMIT 1",
      [area, day, selfId],
    );
    return q.rows[0] ? { id: q.rows[0].id, day: q.rows[0].day, total: q.rows[0].total, complete: q.rows[0].complete } : null;
  };

  r.get("/s5", async (_req, res) => {
    await initExt(pool);
    const q = await pool.query("SELECT id, area, day, auditor, total, complete, updated FROM s5_audits ORDER BY day DESC, created DESC");
    res.json({ audits: q.rows });
  });

  r.get("/s5/:id", async (req, res) => {
    await initExt(pool);
    const q = await pool.query("SELECT * FROM s5_audits WHERE id = $1", [req.params.id]);
    const x = q.rows[0];
    if (!x) {
      res.status(404).json({ message: "Audit not found" });
      return;
    }
    res.json({ id: x.id, created: x.created, updated: x.updated, data: x.data, prev: await s5Prev(x.area, x.day, x.id) });
  });

  r.post("/s5", async (req, res) => {
    await initExt(pool);
    const data = cleanS5(req.body);
    if (!data.area) {
      res.status(400).json({ message: "Enter the area being audited" });
      return;
    }
    if (!data.day) {
      res.status(400).json({ message: "Enter the audit date" });
      return;
    }
    const id = a3Id();
    const now = new Date().toISOString();
    await pool.query("INSERT INTO s5_audits (id, area, day, auditor, total, complete, data, created, updated) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)", [id, data.area, data.day, data.auditor, data.total, data.complete, JSON.stringify(data), now]);
    res.json({ ok: true, id });
  });

  r.put("/s5/:id", async (req, res) => {
    await initExt(pool);
    const cur = await pool.query("SELECT id FROM s5_audits WHERE id = $1", [req.params.id]);
    if (!cur.rows[0]) {
      res.status(404).json({ message: "Audit not found" });
      return;
    }
    const data = cleanS5(req.body && req.body.data);
    if (!data.area) {
      res.status(400).json({ message: "Enter the area being audited" });
      return;
    }
    if (!data.day) {
      res.status(400).json({ message: "Enter the audit date" });
      return;
    }
    const now = new Date().toISOString();
    await pool.query("UPDATE s5_audits SET area=$2, day=$3, auditor=$4, total=$5, complete=$6, data=$7, updated=$8 WHERE id = $1", [req.params.id, data.area, data.day, data.auditor, data.total, data.complete, JSON.stringify(data), now]);
    res.json({ ok: true, updated: now, total: data.total, complete: data.complete, prev: await s5Prev(data.area, data.day, req.params.id) });
  });

  r.delete("/s5/:id", requireAdmin, async (req, res) => {
    await initExt(pool);
    await pool.query("DELETE FROM s5_audits WHERE id = $1", [req.params.id]);
    res.json({ ok: true });
  });

  // Which order, garment, SMV and headcount each line is running on a day.
  r.get("/run", async (req, res) => {
    const day = req.query.date;
    if (!isDay(day)) {
      res.status(400).json({ message: "date must be YYYY-MM-DD" });
      return;
    }
    await initExt(pool);
    const q = await pool.query("SELECT * FROM robot_run WHERE day = $1", [day]);
    const runs: Record<string, any> = {};
    q.rows.forEach((x: any) => {
      runs[x.line_id] = {
        orderId: x.order_id,
        orderNo: x.order_no,
        customer: x.customer,
        style: x.style,
        garmentId: x.garment_id,
        garment: x.garment,
        smv: Number(x.smv),
        operators: Number(x.operators),
        minutes: Number(x.minutes),
        efficiency: Number(x.efficiency),
      };
    });
    res.json({ runs });
  });

  r.put("/run", async (req, res) => {
    const b = req.body || {};
    if (!isDay(b.date) || !b.lineId) {
      res.status(400).json({ message: "date and lineId are required" });
      return;
    }
    await initExt(pool);
    const cfg = await getConfig();
    if (!(cfg.lines || []).some((l: any) => l.id === b.lineId)) {
      res.status(400).json({ message: "Unknown line" });
      return;
    }
    // A field that is left out keeps the stored value (null goes to COALESCE below); a new row starts at zero.
    const given = (v: unknown) => (v === undefined || v === null || v === "" ? null : nn(v));
    const smvIn = given(b.smv), operatorsIn = given(b.operators), minutesIn = given(b.minutes);
    const smv = smvIn ?? 0, operators = operatorsIn ?? 0, minutes = minutesIn ?? 0;
    const eff = nn(b.efficiency) || 100;
    await pool.query(
      "INSERT INTO robot_run (day, line_id, order_id, order_no, customer, style, garment_id, garment, smv, operators, minutes, efficiency) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (day, line_id) DO UPDATE SET order_id = EXCLUDED.order_id, order_no = EXCLUDED.order_no, customer = EXCLUDED.customer, style = EXCLUDED.style, garment_id = EXCLUDED.garment_id, garment = EXCLUDED.garment, smv = COALESCE($13::numeric, robot_run.smv), operators = COALESCE($14::numeric, robot_run.operators), minutes = COALESCE($15::numeric, robot_run.minutes), efficiency = EXCLUDED.efficiency",
      [b.date, b.lineId, String(b.orderId || ""), String(b.orderNo || ""), String(b.customer || ""), String(b.style || ""), String(b.garmentId || ""), String(b.garment || ""), smv, operators, minutes, eff, smvIn, operatorsIn, minutesIn],
    );
    let hourly: number | null = null;
    const override = nn(b.targetOverride);
    if (b.applyTarget && (override > 0 || (smv > 0 && operators > 0))) {
      // A balanced target from Line balancing is written as given; otherwise the simple goal is worked out here.
      hourly = override > 0 ? Math.round(override) : Math.round((operators * 60 * (eff / 100)) / smv);
      await pool.query(
        "INSERT INTO robot_targets (day, line_id, target, garment) VALUES ($1,$2,$3,$4) ON CONFLICT (day, line_id) DO UPDATE SET target = EXCLUDED.target, garment = EXCLUDED.garment",
        [b.date, b.lineId, hourly, String(b.garment || "")],
      );
    }
    await snapshotLine(pool, cfg, b.date, b.lineId);
    res.json({ ok: true, hourlyTarget: hourly });
  });

  // A line that is not running a day after all. Only a run with no scores entered can be taken off.
  r.delete("/run", async (req, res) => {
    const day = req.query.date;
    const lineId = String(req.query.lineId || "");
    if (!isDay(day) || !lineId) {
      res.status(400).json({ message: "date and lineId are required" });
      return;
    }
    await initExt(pool);
    const sc = await pool.query("SELECT 1 FROM robot_scores WHERE day = $1 AND line_id = $2 LIMIT 1", [day, lineId]);
    if (sc.rows.length) {
      res.status(409).json({ message: "Scores have already been entered for this line today, so it cannot be taken off." });
      return;
    }
    await pool.query("DELETE FROM robot_run WHERE day = $1 AND line_id = $2", [day, lineId]);
    res.json({ ok: true });
  });

  // Morning roll call. Floor users (supervisors) can write it.
  r.get("/attendance", async (req, res) => {
    const day = req.query.date;
    if (!isDay(day)) {
      res.status(400).json({ message: "date must be YYYY-MM-DD" });
      return;
    }
    const cfg = await getConfig();
    const out = await loadRoster(pool, cfg, day);
    const reasons = (await absenceReasonList()) || (await getRef<any[]>(pool, "absenceReasons", []));
    res.json({ date: day, operators: out.operators, lines: out.lines, factory: out.factory, reasons });
  });

  r.put("/attendance", async (req, res) => {
    const b = req.body || {};
    if (!isDay(b.date) || !Array.isArray(b.changes)) {
      res.status(400).json({ message: "date and a list of changes are required" });
      return;
    }
    await initExt(pool);
    const cfg = await getConfig();
    const before = await loadRoster(pool, cfg, b.date);
    const home = new Map(before.operators.map((o) => [o.id, o.homeLineId] as [string, string]));
    // Every change is checked first and nothing is written until the whole list is good, then all of it is written in one transaction.
    const writes: { id: string; line: string; status: string; reason: string; note: string; missed: number }[] = [];
    for (const c of b.changes) {
      const id = String(c && c.operatorId ? c.operatorId : "");
      let status = String(c && c.status ? c.status : "present");
      if (!id || !home.has(id) || ATT_STATUSES.indexOf(status) < 0) {
        res.status(400).json({ message: "Unknown operator or status" });
        return;
      }
      let line = String(c.lineId || home.get(id) || "");
      if (line && line !== home.get(id) && (status === "present" || status === "late")) status = "moved";
      if (status === "moved" && (!line || line === home.get(id))) {
        res.status(400).json({ message: "Pick the line the operator is moved to" });
        return;
      }
      if (status !== "moved") line = home.get(id) || "";
      const reason = String(c.reason || "").slice(0, 80);
      const note = String(c.note || "").slice(0, 200);
      // Minutes missed only means something for someone who is at work for part of the day.
      const missed = status === "late" || status === "moved" ? Math.min(1440, Math.max(0, Math.round(Number(c.minutesMissed) || 0))) : 0;
      writes.push({ id, line, status, reason, note, missed });
    }
    const stamp = new Date().toISOString();
    await withTx(async (q) => {
      for (const w of writes) {
        if (w.status === "present" && !w.reason && !w.note) {
          await q("DELETE FROM robot_attendance WHERE day = $1 AND operator_id = $2", [b.date, w.id]);
        } else {
          await q(
            "INSERT INTO robot_attendance (day, operator_id, line_id, status, reason, note, updated, minutes_missed) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (day, operator_id) DO UPDATE SET line_id = EXCLUDED.line_id, status = EXCLUDED.status, reason = EXCLUDED.reason, note = EXCLUDED.note, updated = EXCLUDED.updated, minutes_missed = EXCLUDED.minutes_missed",
            [b.date, w.id, w.line, w.status, w.reason, w.note, stamp, w.missed],
          );
        }
      }
    });
    await syncAttendanceToDash(pool, cfg, b.date);
    await snapshotDay(pool, cfg, b.date); // who is at work changes every line's efficiency for the day
    const out = await loadRoster(pool, cfg, b.date);
    res.json({ ok: true, operators: out.operators, lines: out.lines, factory: out.factory });
  });

  // Clock file import: who clocked in and out, from the clocking system's CSV (employee, date, in, out; a name or a clock number identifies the person). For each day in the file,
  // someone with no clock record is absent, someone who clocked in after the shift started is late by that many minutes, and everyone else is present. It is written exactly as
  // the roll call is, so the day's efficiency is worked out again. Nothing is written if any row is wrong.
  r.post("/attendance/clock-import", async (req, res) => {
    try {
      const b = req.body || {};
      let rows: Record<string, string>[] = [];
      const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (typeof b.csv === "string" && b.csv.trim()) {
        const { parseCsv } = await import("../om/syncImport");
        const g = parseCsv(b.csv);
        if (g.length < 2) { res.status(400).json({ error: "The file has no rows." }); return; }
        const head = g[0].map(norm);
        rows = g.slice(1).map((x) => Object.fromEntries(head.map((h, i) => [h, String(x[i] ?? "").trim()])));
      } else if (Array.isArray(b.rows)) rows = b.rows.map((x: any) => Object.fromEntries(Object.entries(x || {}).map(([k, v]) => [norm(k), String(v ?? "").trim()])));
      else { res.status(400).json({ error: "Send the file as csv (text) or rows (a list)." }); return; }
      if (!rows.length) { res.status(400).json({ error: "There are no rows to import." }); return; }
      await initExt(pool);
      const cfg = await getConfig();
      const operators = (await getRef<any[]>(pool, "operators", [])).filter((o: any) => o && o.active !== false);
      const byName = new Map(operators.map((o: any) => [String(o.name || "").trim().toLowerCase(), o]));
      const byClock = new Map(operators.filter((o: any) => o.clockNo).map((o: any) => [String(o.clockNo).trim().toLowerCase(), o]));
      const problems: { row: number; error: string }[] = [];
      const real = (d: string | null): string | null => { if (!d) return null; const t = new Date(d + "T00:00:00Z"); return isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d ? null : d; };
      const toDay = (v: string): string | null => real(toDay0(v));
      const toDay0 = (v: string): string | null => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v) || null; if (m) return m[1] + "-" + m[2] + "-" + m[3]; const d = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(v); return d ? d[3] + "-" + d[2].padStart(2, "0") + "-" + d[1].padStart(2, "0") : null; };
      const toMin = (v: string): number | null => { const m = /^(\d{1,2})[:.h](\d{2})/.exec(v); if (!m) return null; const h = +m[1], mi = +m[2]; return h > 23 || mi > 59 ? null : h * 60 + mi; };
      type Clock = { op: any; day: string; inM: number | null };
      const clocks: Clock[] = [];
      rows.forEach((x, i) => {
        const row = i + 2;
        const who = x.employee || x.name || x.operator || x.employeename || "", clock = x.clockno || x.clocknumber || x.badge || x.employeeno || "";
        const op = (clock && byClock.get(clock.toLowerCase())) || byName.get(who.toLowerCase());
        if (!op) { problems.push({ row, error: "No operator called \"" + (who || clock) + "\"." }); return; }
        const day = toDay(x.date || x.day || "");
        if (!day || !isDay(day)) { problems.push({ row, error: "The date \"" + (x.date || x.day || "") + "\" is not a date (use 2026-11-16 or 16/11/2026)." }); return; }
        const inT = x.in || x.timein || x.clockin || "", outT = x.out || x.timeout || x.clockout || "";
        const inM = inT ? toMin(inT) : null, outM = outT ? toMin(outT) : null;
        if (inT && inM === null) { problems.push({ row, error: "The in time \"" + inT + "\" is not a time (use 07:05)." }); return; }
        if (outT && outM === null) { problems.push({ row, error: "The out time \"" + outT + "\" is not a time (use 16:02)." }); return; }
        if (inM !== null && outM !== null && outM <= inM) { problems.push({ row, error: "The out time is not after the in time." }); return; }
        clocks.push({ op, day, inM });
      });
      if (problems.length) { res.status(400).json({ error: problems.length + " row" + (problems.length === 1 ? " has a problem" : "s have problems") + ". Nothing was imported.", rejected: problems.slice(0, 100) }); return; }
      const days = Array.from(new Set(clocks.map((c) => c.day))).sort();
      const summary: { day: string; present: number; late: number; absent: number }[] = [];
      for (const day of days) {
        const before = await loadRoster(pool, cfg, day);
        const home = new Map(before.operators.map((o) => [o.id, o.homeLineId] as [string, string]));
        const seen = new Map(clocks.filter((c) => c.day === day).map((c) => [String(c.op.id), c]));
        // Someone who already has a status for the day (leave, training, moved, absent with a reason) keeps it: only people with no status yet are marked absent for having no clock record.
        // A row this import made itself earlier (absent, No clock record) does not count, so loading the same file twice gives the same result.
        const hasStatus = new Set((await pool.query("SELECT operator_id FROM robot_attendance WHERE day = $1 AND NOT (status = 'absent' AND reason = 'No clock record')", [day])).rows.map((x: any) => String(x.operator_id)));
        const changes: any[] = []; let late = 0, absent = 0, present = 0;
        for (const o of operators) {
          const id = String(o.id); if (!home.has(id)) continue;
          const c = seen.get(id);
          if (!c) { if (hasStatus.has(id)) continue; changes.push({ operatorId: id, status: "absent", reason: "No clock record" }); absent += 1; continue; }
          const start = toMin(String((daySlots(cfg, day, home.get(id) || "")[0] || {}).start || "")) ?? 7 * 60;
          const missed = c.inM !== null && c.inM > start + 2 ? c.inM - start : 0;
          if (missed > 0) { changes.push({ operatorId: id, status: "late", minutesMissed: missed, reason: "Clocked in late" }); late += 1; } else { changes.push({ operatorId: id, status: "present" }); present += 1; }
        }
        for (const c of changes) {
          const lineId = home.get(c.operatorId) || "";
          if (c.status === "present") await pool.query("DELETE FROM robot_attendance WHERE day = $1 AND operator_id = $2", [day, c.operatorId]);
          else await pool.query("INSERT INTO robot_attendance (day, operator_id, line_id, status, reason, note, updated, minutes_missed) VALUES ($1,$2,$3,$4,$5,'Clock file',$6,$7) ON CONFLICT (day, operator_id) DO UPDATE SET line_id = EXCLUDED.line_id, status = EXCLUDED.status, reason = EXCLUDED.reason, note = EXCLUDED.note, updated = EXCLUDED.updated, minutes_missed = EXCLUDED.minutes_missed", [day, c.operatorId, lineId, c.status, c.reason, new Date().toISOString(), c.minutesMissed || 0]);
        }
        await syncAttendanceToDash(pool, cfg, day);
        await snapshotDay(pool, cfg, day);
        summary.push({ day, present, late, absent });
      }
      res.status(201).json({ rows: rows.length, days: summary });
    } catch (e: any) { res.status(500).json({ error: e && e.message ? e.message : "Server error" }); }
  });

  // Per-person absence history is people data, so only admins can read it.
  r.get("/attendance/history", requireAdmin, async (req, res) => {
    await initExt(pool);
    const id = String(req.query.operatorId || "");
    const days = Math.min(365, Math.max(1, parseInt(String(req.query.days || "90"), 10) || 90));
    const from = shiftDay(new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10), -days);
    const q = await pool.query("SELECT day, status, reason, note, line_id FROM robot_attendance WHERE operator_id = $1 AND day >= $2 AND status <> 'present' ORDER BY day DESC", [id, from]);
    res.json({ operatorId: id, days, rows: q.rows.map((x: any) => ({ day: x.day, status: x.status, reason: x.reason, note: x.note, lineId: x.line_id })) });
  });

  // Saved line balances. One per line per day.
  r.get("/balance", async (req, res) => {
    await initExt(pool);
    const day = req.query.date;
    const lineId = String(req.query.lineId || "");
    if (!isDay(day) || !lineId) {
      res.status(400).json({ message: "date and lineId are required" });
      return;
    }
    const q = await pool.query("SELECT data, updated FROM robot_balance WHERE day = $1 AND line_id = $2", [day, lineId]);
    res.json(q.rows[0] ? { data: q.rows[0].data, updated: q.rows[0].updated } : { data: null, updated: "" });
  });

  // The most recent balance saved before a date, for "Start from yesterday's balance".
  r.get("/balance/previous", async (req, res) => {
    await initExt(pool);
    const day = req.query.date;
    const lineId = String(req.query.lineId || "");
    if (!isDay(day) || !lineId) {
      res.status(400).json({ message: "date and lineId are required" });
      return;
    }
    const q = await pool.query("SELECT day, data FROM robot_balance WHERE line_id = $1 AND day < $2 ORDER BY day DESC LIMIT 1", [lineId, day]);
    res.json(q.rows[0] ? { day: q.rows[0].day, data: q.rows[0].data } : { day: "", data: null });
  });

  r.put("/balance", async (req, res) => {
    await initExt(pool);
    const b = req.body || {};
    if (!isDay(b.date) || !b.lineId || !b.data || typeof b.data !== "object") {
      res.status(400).json({ message: "date, lineId and data are required" });
      return;
    }
    await pool.query(
      "INSERT INTO robot_balance (day, line_id, data, updated) VALUES ($1,$2,$3,$4) ON CONFLICT (day, line_id) DO UPDATE SET data = EXCLUDED.data, updated = EXCLUDED.updated",
      [b.date, String(b.lineId), JSON.stringify(b.data), new Date().toISOString()],
    );
    res.json({ ok: true });
  });

  // Average minutes of work per unit for each operator, per garment, from the saved balances.
  r.get("/operator-loads", async (req, res) => {
    await initExt(pool);
    const from = req.query.from;
    const to = req.query.to;
    if (!isDay(from) || !isDay(to)) {
      res.status(400).json({ message: "from and to must be YYYY-MM-DD" });
      return;
    }
    const q = await pool.query("SELECT day, line_id, data FROM robot_balance WHERE day >= $1 AND day <= $2", [from, to]);
    const agg = new Map<string, { garment: string; operatorId: string; name: string; days: number; load: number; ops: Set<string> }>();
    q.rows.forEach((row: any) => {
      const d = row.data || {};
      const garment = String((d.garment && d.garment.name) || "Not set");
      const stations: any[] = (d.result && d.result.stations) || [];
      ((d.result && d.result.operators) || []).forEach((o: any) => {
        const key = garment + "|" + o.id;
        const a = agg.get(key) || { garment, operatorId: o.id, name: o.name, days: 0, load: 0, ops: new Set<string>() };
        a.days += 1;
        a.load += Number(o.loadMin) || 0;
        (o.stationIds || []).forEach((sid: string) => {
          const st = stations.find((x) => x.id === sid);
          if (st) a.ops.add(st.name);
        });
        agg.set(key, a);
      });
    });
    res.json({
      rows: Array.from(agg.values()).map((a) => ({ garment: a.garment, operatorId: a.operatorId, name: a.name, days: a.days, avgLoadMin: a.days ? a.load / a.days : 0, operations: Array.from(a.ops).sort() })),
    });
  });

  // How much of an order has been sewn: the sum of the daily output on lines that ran this order.
  r.get("/order-progress", async (req, res) => {
    await initExt(pool);
    const orderId = String(req.query.orderId || "");
    if (!orderId) {
      res.status(400).json({ message: "orderId is required" });
      return;
    }
    const q = await pool.query(
      "SELECT d.day, d.line_id, d.total, d.operators, d.minutes_worked, d.smv FROM robot_dash_daily d JOIN robot_run r ON r.day = d.day AND r.line_id = d.line_id WHERE r.order_id = $1 ORDER BY d.day",
      [orderId],
    );
    const rows = q.rows.filter((x: any) => Number(x.total) > 0);
    const sewn = rows.reduce((a: number, x: any) => a + Number(x.total), 0);
    const earned = rows.reduce((a: number, x: any) => a + Number(x.total) * Number(x.smv), 0);
    // The first day the running total reaches the quantity asked about (the order quantity), if it ever does.
    const wanted = Number(req.query.qty);
    let reachedDay = "";
    if (wanted > 0) {
      const perDay = new Map<string, number>();
      rows.forEach((x: any) => perDay.set(String(x.day), (perDay.get(String(x.day)) || 0) + Number(x.total)));
      let run = 0;
      for (const day of Array.from(perDay.keys()).sort()) {
        run += perDay.get(day) || 0;
        if (run >= wanted) {
          reachedDay = day;
          break;
        }
      }
    }
    const avail = rows.reduce((a: number, x: any) => a + Number(x.operators) * Number(x.minutes_worked), 0);
    res.json({
      orderId,
      sewn,
      firstDay: rows.length ? rows[0].day : "",
      lastDay: rows.length ? rows[rows.length - 1].day : "",
      reachedDay,
      days: new Set(rows.map((x: any) => x.day)).size,
      efficiency: avail > 0 ? (earned / avail) * 100 : null,
      lineIds: Array.from(new Set(rows.map((x: any) => x.line_id))),
    });
  });

  // Works every day's record out again from the scores, the roll call, the runs and the lost time, with the current shift calendar.
  // Use it after the shift pattern changes, or to bring older days onto the one efficiency formula. It changes only the daily record
  // (robot_dash_daily and the day's target in robot_daily); the scores, roll call, runs and lost time themselves are not touched.
  r.post("/rebuild", requireAdmin, async (req, res) => {
    const b = req.body || {};
    if (!isDay(b.from) || !isDay(b.to) || b.to < b.from) {
      res.status(400).json({ message: "from and to must be YYYY-MM-DD, from first" });
      return;
    }
    if (new Date(b.to).getTime() - new Date(b.from).getTime() > 400 * 86400000) {
      res.status(400).json({ message: "Rebuild at most a year at a time." });
      return;
    }
    await initExt(pool);
    const cfg = await getConfig();
    const days = await pool.query("SELECT DISTINCT day FROM (SELECT day FROM robot_scores UNION SELECT day FROM robot_run UNION SELECT day FROM robot_dash_daily WHERE line_id <> '_factory') x WHERE day >= $1 AND day <= $2 ORDER BY day", [b.from, b.to]);
    let lineDays = 0;
    for (const d of days.rows) lineDays += await snapshotDay(pool, cfg, d.day);
    // The day's target follows the day's hourly slots: hourly target x minutes of the day's slots / 60.
    const t = await pool.query("SELECT d.day, d.line_id, d.hourly FROM robot_daily d WHERE d.day >= $1 AND d.day <= $2", [b.from, b.to]);
    for (const x of t.rows) {
      const slots = daySlots(cfg, x.day, x.line_id);
      const target = slots.reduce((a, sl) => a + (Number(x.hourly) * sl.minutes) / 60, 0);
      await pool.query("UPDATE robot_daily SET target = $3 WHERE day = $1 AND line_id = $2", [x.day, x.line_id, target]);
    }
    res.json({ ok: true, days: days.rows.length, lineDays });
  });

  // Dashboard data: one row per line per day, plus the average output by time slot.
  r.get("/dash", async (req, res) => {
    const from = req.query.from;
    const to = req.query.to;
    if (!isDay(from) || !isDay(to)) {
      res.status(400).json({ message: "from and to must be YYYY-MM-DD" });
      return;
    }
    await initExt(pool);
    const cfg = await getConfig();
    const recent = shiftDay(new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10), -8);
    const lo = from > recent ? from : recent;
    // The daily record is written whenever a score or a run is saved, so it is only rebuilt for a day and line where it
    // is missing or no longer agrees with the scores (older rows, or a score changed some other way).
    const live = await pool.query(
      "SELECT s.day, s.line_id FROM (SELECT day, line_id, COUNT(*) AS n, COALESCE(SUM(value), 0) AS t FROM robot_scores WHERE day >= $1 AND day <= $2 GROUP BY day, line_id) s LEFT JOIN robot_dash_daily d ON d.day = s.day AND d.line_id = s.line_id WHERE d.day IS NULL OR d.slots_filled <> s.n OR d.total <> s.t",
      [lo, to],
    );
    for (const x of live.rows) await snapshotLine(pool, cfg, x.day, x.line_id);
    await pool.query(
      "INSERT INTO robot_dash_daily (day, line_id, total, hourly_target, slots_filled, slots) SELECT day, line_id, total, hourly, slots_filled, $3::int FROM robot_daily WHERE day >= $1 AND day <= $2 ON CONFLICT (day, line_id) DO NOTHING",
      [from, to, (cfg.slots || []).length],
    );
    const d = await pool.query("SELECT * FROM robot_dash_daily WHERE day >= $1 AND day <= $2 ORDER BY day, line_id", [from, to]);
    const bal = await pool.query("SELECT day, line_id, data FROM robot_balance WHERE day >= $1 AND day <= $2", [from, to]);
    const planned: Record<string, { efficiency: number; output: number; target: number }> = {};
    bal.rows.forEach((x: any) => {
      const res0 = x.data && x.data.result;
      if (res0) planned[x.day + "|" + x.line_id] = { efficiency: Number(res0.balanceEfficiency) || 0, output: Number(res0.outputPerHour) || 0, target: Number(res0.balancedTarget) || 0 };
    });
    const p = await pool.query(
      "SELECT line_id, slot_id, AVG(value) AS avg FROM robot_scores WHERE day >= $1 AND day <= $2 GROUP BY line_id, slot_id",
      [from, to],
    );
    res.json({
      rows: d.rows.map((x: any) => ({
        day: x.day,
        lineId: x.line_id,
        total: Number(x.total),
        hourlyTarget: Number(x.hourly_target),
        slotsFilled: Number(x.slots_filled),
        slots: Number(x.slots),
        operators: Number(x.operators),
        minutesWorked: Number(x.minutes_worked),
        smv: Number(x.smv),
        earnedMinutes: Number(x.earned_minutes),
        garment: x.garment,
        orderNo: x.order_no,
        customer: x.customer,
        rostered: Number(x.rostered || 0),
        absent: Number(x.absent || 0),
        onLeave: Number(x.on_leave || 0),
        presentMinutes: Number(x.present_minutes || 0),
        offStandardMinutes: Number(x.off_standard_minutes || 0),
        shiftMinutes: Number(x.shift_minutes || 0),
        scoredMinutes: Number(x.scored_minutes || 0),
        presentSource: x.present_source || "",
        planned: planned[x.day + "|" + x.line_id] || null,
      })),
      profile: p.rows.map((x: any) => ({ lineId: x.line_id, slotId: x.slot_id, avg: Number(x.avg) })),
    });
  });

  return r;
}
