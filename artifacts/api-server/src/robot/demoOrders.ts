import type { Pool } from "pg";
import { getRef, newId, setRef } from "../ref/store";
import { initExt } from "./ext";
import { shiftFor, type ShiftConfig } from "@workspace/production-calc";

type WorkCal = ShiftConfig | string[];

// Demo orders for showing the whole path: Order management orders at different points of their critical path, some on time, some late
// with reasons and owners, one overdue now, and production plan bars (the Gantt) for a few of them, one of which runs past its target
// date so it flashes red. Every record is listed in a manifest (ref_data "robotDemoOrders") so Remove takes out exactly those.
// Orders are called DEMO-ORD-n so they cannot be mistaken for real ones.

const MANIFEST = "robotDemoOrders";

const shiftDay = (day: string, n: number) => {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// Working days from the shift calendar (or Monday to Friday less the non-working dates when only a list is given), the same rule the plan page uses.
const isWorking = (d: string, hol: WorkCal) => {
  if (!Array.isArray(hol)) return shiftFor(hol, d).working;
  const w = new Date(d + "T00:00:00Z").getUTCDay();
  return w !== 0 && w !== 6 && hol.indexOf(d) < 0;
};
const nextWorking = (d: string, hol: WorkCal) => {
  let x = d;
  for (let i = 0; i < 400 && !isWorking(x, hol); i++) x = shiftDay(x, 1);
  return x;
};
const shiftWorking = (d: string, n: number, hol: WorkCal) => {
  let x = nextWorking(d, hol);
  for (let left = n; left > 0; ) {
    x = shiftDay(x, 1);
    if (isWorking(x, hol)) left--;
  }
  return x;
};
// The last day of an order that starts on a day and needs this many days of output.
const planEndOf = (start: string, days: number, hol: WorkCal) => shiftWorking(nextWorking(start, hol), Math.max(1, Math.ceil(days - 1e-9)) - 1, hol);
// Working days from a to b, both counted.
const workingBetween = (a: string, b: string, hol: WorkCal) => {
  let n = 0;
  for (let d = nextWorking(a, hol), i = 0; d <= b && i < 800; d = shiftDay(d, 1), i++) if (isWorking(d, hol)) n++;
  return n;
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

type Step = { key: string; stem: string; name: string; lead: number; critical: boolean; before: number; dispatch: boolean };

// The same rule as the critical path page: critical steps follow one another, the rest are fixed days before dispatch,
// and every target date is counted back from the delivery date.
function targetsFor(steps: Step[], delivery: string): { target: Record<string, string>; total: number } {
  const f: Record<string, number> = {};
  let prev: number | null = null;
  for (const s of steps) {
    if (!s.critical) continue;
    f[s.key] = (prev === null ? 0 : prev) + s.lead;
    prev = f[s.key];
  }
  const disp = steps.find((s) => s.dispatch && s.critical);
  const total = disp ? f[disp.key] : prev === null ? 0 : prev;
  for (const s of steps) if (!s.critical) f[s.key] = total - s.before;
  const target: Record<string, string> = {};
  for (const s of steps) target[s.key] = shiftDay(delivery, -(total - f[s.key]));
  return { target, total };
}

type Scenario = {
  client: number;
  style: string;
  garment: number;
  qty: number;
  status: string;
  // Days into the critical path today is, counted from the first step. The delivery date follows from it.
  elapsed: number;
  // Delay in days from a step on, and the reason given. Later late steps follow the same delay with the knock-on reason.
  delays: { stepName: string; days: number; reason: string; notes: string; action?: { owner: string; plan: string; due: number; closed?: boolean; result?: string } }[];
  // Leave out the actual date of steps whose target passed in the last few days, so they show as overdue now.
  overdueDays?: number;
  // A plan bar behind whatever is already on the line. fit says how it sits against the date the sewing must end: ok has room, tight has a day or
  // two, late runs past it, material starts before the fabric is due. startAfter holds it back this many days from today.
  plan?: { line: number; fit: "ok" | "tight" | "late" | "material"; startAfter?: number };
};

const SCENARIOS: Scenario[] = [
  { client: 0, style: "Order on track", garment: 0, qty: 1200, status: "On-Line", elapsed: 45, delays: [], plan: { line: 0, fit: "ok" } },
  {
    client: 1, style: "Customer approval delayed", garment: 1, qty: 900, status: "Prepping", elapsed: 36,
    delays: [{ stepName: "Approval and PO raised", days: 5, reason: "Customer approval late", notes: "Customer sat on the costing for a week", action: { owner: "Nomsa", plan: "Agree a fixed approval turnaround with the customer and diarise a reminder", due: 4 } }],
  },
  { client: 2, style: "Fit sample overdue", garment: 2, qty: 600, status: "Awaiting material", elapsed: 29, delays: [], overdueDays: 6 },
  { client: 3, style: "Plan runs past the target", garment: 3, qty: 2400, status: "Issued for cutting", elapsed: 43, delays: [], plan: { line: 1, fit: "late" } },
  { client: 0, style: "Plan fits with room", garment: 4, qty: 800, status: "Issued for cutting", elapsed: 43, delays: [], plan: { line: 2, fit: "ok" } },
  {
    client: 1, style: "Pattern rework", garment: 0, qty: 1500, status: "Prepping", elapsed: 48,
    delays: [
      { stepName: "Approval & final amendments to pattern", days: 3, reason: "Pattern rework", notes: "Grading error found at the PPS stage", action: { owner: "Jabu", plan: "Second check on grading before any pattern is released", due: -2, closed: true, result: "Checklist added to the pattern room; checked on the next two styles" } },
    ],
  },
  {
    client: 3, style: "Trims held up", garment: 2, qty: 1000, status: "Awaiting material", elapsed: 56,
    delays: [{ stepName: "PPS submission", days: 4, reason: "Trims late", notes: "Zips shipped a week behind", action: { owner: "Priya", plan: "Move zips to an earlier PO date and ask for a shipping update every Friday", due: 6 } }],
  },
  // On the plan with only a day or two to spare: amber.
  { client: 0, style: "Tight but possible", garment: 2, qty: 900, status: "Issued for cutting", elapsed: 44, delays: [], plan: { line: 2, fit: "tight" } },
  // Planned to start before its fabric is due: purple edge on the bar.
  { client: 1, style: "Fabric not in yet", garment: 3, qty: 1100, status: "Awaiting material", elapsed: 41, delays: [], plan: { line: 0, fit: "material" } },
  // Not on the plan on purpose, with a fairly close date: the Draft plan button has something to place.
  { client: 2, style: "New order to slot in", garment: 4, qty: 800, status: "Prepping", elapsed: 30, delays: [] },
  // Last, so its late start does not hold up the orders planned before it on the same line.
  { client: 2, style: "Early stage", garment: 1, qty: 700, status: "Awaiting material", elapsed: 9, delays: [], plan: { line: 0, fit: "ok", startAfter: 40 } },
];

const CLIENTS = ["Harbour Workwear", "Coastal Sportswear", "Summit Schoolwear", "Urban Apparel"];

export async function demoOrdersStatus(pool: Pool): Promise<{ loaded: boolean; orders: number }> {
  const m = await getRef<any>(pool, MANIFEST, null);
  return { loaded: m !== null, orders: m && Array.isArray(m.orderIds) ? m.orderIds.length : 0 };
}

const tableExists = async (pool: Pool, name: string) => !!(await pool.query("SELECT to_regclass($1) AS t", ["public." + name])).rows[0].t;

export async function buildDemoOrders(pool: Pool, getConfig: () => Promise<any>): Promise<{ orders: number; plans: number; lateSteps: number; actions: number }> {
  if ((await getRef<any>(pool, MANIFEST, null)) !== null) throw new Error("Demo orders are already loaded. Remove them first.");
  for (const t of ["orders", "cp_steps", "critical_path_actuals_v2", "cp_step_details", "quality_actions"]) {
    if (!(await tableExists(pool, t))) throw new Error("Open Order management once first, so its tables exist (" + t + ").");
  }
  await initExt(pool);

  const stepRows = (await pool.query("SELECT key, stem, name, lead_days, critical, days_before_dispatch, is_dispatch FROM cp_steps WHERE active = TRUE ORDER BY position")).rows;
  if (!stepRows.length) throw new Error("Order management has no critical path steps yet.");
  const steps: Step[] = stepRows.map((r: any) => ({ key: String(r.key), stem: String(r.stem || "Other"), name: String(r.name), lead: Number(r.lead_days) || 0, critical: !!r.critical, before: Number(r.days_before_dispatch) || 0, dispatch: !!r.is_dispatch }));

  // Garments: those that have a time study first, so every demo order can be taken through the Morning plan.
  const garments = await getRef<any[]>(pool, "garments", []);
  const takt = await pool.query("SELECT data FROM robot_takt WHERE key = 'main'");
  const docs: Record<string, any[]> = (takt.rows[0] && takt.rows[0].data && takt.rows[0].data.garments) || {};
  const studied = garments.filter((g) => g && g.id && g.name && (docs[String(g.id)] || []).some((o: any) => o && parseFloat(o.seconds) > 0));
  const pool2 = studied.length >= 3 ? studied : garments.filter((g) => g && g.name);
  if (!pool2.length) throw new Error("There are no garment types yet. Add them in Settings, or load the benchmark times first.");
  const garmentAt = (i: number) => pool2[i % pool2.length];
  const smvOf = (g: any) => {
    const ops = (docs[String(g.id)] || []).filter((o: any) => o && parseFloat(o.seconds) > 0);
    const smv = ops.reduce((a: number, o: any) => a + parseFloat(o.seconds), 0) / 60;
    return { smv: smv > 0 ? smv : parseFloat(g.smv) || 10, people: ops.length ? ops.length + 1 : 12 };
  };

  const customers = (await getRef<any[]>(pool, "customers", [])).filter((c) => c && c.name && c.active !== false).map((c) => String(c.name));
  const clientAt = (i: number) => (customers.length >= 4 ? customers[i % customers.length] : CLIENTS[i % CLIENTS.length]);

  const cfg: any = await getConfig();
  const lines: any[] = (cfg.lines || []).filter((l: any) => l && l.id);
  const demoFirst = [...lines.filter((l) => /^demo line/i.test(String(l.name))), ...lines.filter((l) => !/^demo line/i.test(String(l.name)))];

  const today = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
  const stamp = new Date().toISOString();
  // The first free day on each line: the day after the last order already planned there (the demo factory's running orders, for one).
  const holidays: WorkCal = cfg.shift ? cfg.shift : Array.isArray(cfg.holidays) ? cfg.holidays : [];
  const lineFree: Record<string, string> = {};
  for (const l of demoFirst) {
    const planned = await pool.query("SELECT start_day, planned_days FROM robot_order_plan WHERE line_id = $1 AND status <> 'cancelled'", [String(l.id)]);
    let free = nextWorking(today, holidays);
    for (const p of planned.rows) {
      const next = shiftWorking(planEndOf(String(p.start_day), Number(p.planned_days) || 1, holidays), 1, holidays);
      if (next > free) free = next;
    }
    lineFree[String(l.id)] = free;
  }
  const manifest: any = { at: stamp, orderIds: [] as number[], planIds: [] as string[], actionIds: [] as number[] };
  await setRef(pool, MANIFEST, manifest);

  let lateSteps = 0;
  let actions = 0;
  try {
    for (let i = 0; i < SCENARIOS.length; i++) {
      const sc = SCENARIOS[i];
      const g = garmentAt(sc.garment);
      const client = clientAt(sc.client);
      // The delivery date from how far into the path today is.
      const probe = targetsFor(steps, today);
      const delivery = shiftDay(today, probe.total - sc.elapsed);
      const { target } = targetsFor(steps, delivery);
      const orderNo = "DEMO-ORD-" + (1001 + i);
      const o = await pool.query(
        "INSERT INTO orders (client, delivery_date, order_no, style_name, description, colour, ordered_quantity, garment_type, order_type, status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'CMT',$9) RETURNING id",
        [client, delivery, orderNo, sc.style, g.name + " - " + sc.style, ["Navy", "Black", "Royal", "Charcoal"][i % 4], sc.qty, g.name, sc.status],
      );
      const orderId = String(o.rows[0].id);
      manifest.orderIds.push(Number(orderId));
      await setRef(pool, MANIFEST, manifest);

      // Actual dates: every step whose target has passed is done on its date, plus any delay; steps whose actual would fall in the future are left open.
      let carry = 0;
      let rootDone = false;
      for (const s of steps) {
        if (!s.critical) continue;
        const t = target[s.key];
        const delaySpec = sc.delays.find((d) => d.stepName.toLowerCase() === s.name.toLowerCase());
        if (delaySpec) carry = delaySpec.days;
        let actual = shiftDay(t, carry);
        if (carry === 0 && t < today && s.lead > 0) actual = shiftDay(t, i % 3 === 0 ? -1 : 0);
        if (t > today) continue; // not due yet
        if (sc.overdueDays && daysBetween(t, today) < sc.overdueDays) continue; // target passed recently: leave it overdue
        if (actual > today) continue; // the delayed step has not happened yet
        await pool.query("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date) VALUES ($1,$2,$3) ON CONFLICT (order_id, step_key) DO UPDATE SET actual_date = EXCLUDED.actual_date", [orderId, s.key, actual]);
        if (carry > 0) {
          const root = !rootDone && !!delaySpec;
          if (root) rootDone = true;
          const reason = root ? delaySpec!.reason : "Knock-on from an earlier step";
          const notes = root ? delaySpec!.notes : "";
          await pool.query(
            "INSERT INTO cp_step_details (order_id, step_key, skipped, late_reason, late_notes) VALUES ($1,$2,FALSE,$3,$4) ON CONFLICT (order_id, step_key) DO UPDATE SET late_reason = EXCLUDED.late_reason, late_notes = EXCLUDED.late_notes",
            [orderId, s.key, reason, notes || null],
          );
          lateSteps++;
          if (root && delaySpec!.action) {
            const a = delaySpec!.action!;
            const r = await pool.query(
              "INSERT INTO quality_actions (order_id, order_no, client, stage, step_key, source_date, problem, solution, owner, due, status, created_by, source, source_ref, result, closed_on, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Demo','late-step',$12,$13,$14,NOW()) RETURNING id",
              [orderId, orderNo, client, s.stem, s.key, t, ("Late: " + reason + " - " + notes).slice(0, 800), a.plan, a.owner, shiftDay(today, a.due), a.closed ? "closed" : "open", orderId + "|" + s.key, a.result || "", a.closed ? today : ""],
            );
            manifest.actionIds.push(Number(r.rows[0].id));
            actions++;
          }
        }
      }

      // The production plan bar for this order: behind whatever is already planned on the line, so bars never overlap, and as long as the
      // units need at the line's daily output. How it sits against the date sewing must end depends on the scenario's fit.
      if (sc.plan && demoFirst.length) {
        const line = demoFirst[sc.plan.line % demoFirst.length];
        const { smv, people } = smvOf(g);
        const hourly = Math.max(1, Math.round((people * 60 * 0.65) / smv));
        const goal = hourly * 8;
        let start = lineFree[line.id] || nextWorking(today, holidays);
        if (sc.plan.startAfter && shiftDay(today, sc.plan.startAfter) > start) start = nextWorking(shiftDay(today, sc.plan.startAfter), holidays);
        const mustEnd = shiftDay(delivery, -1);
        const wantEnd = sc.plan.fit === "late" ? shiftDay(mustEnd, 4) : sc.plan.fit === "tight" ? shiftDay(mustEnd, -1) : shiftDay(mustEnd, -5);
        const days = Math.max(1, workingBetween(start, wantEnd, holidays));
        const qty = goal * days; // the units fill exactly this many days of output
        const id = newId();
        manifest.planIds.push(id);
        await pool.query(
          "INSERT INTO robot_order_plan (id, order_id, order_no, customer, style, garment, line_id, start_day, qty, smv, daily_goal, planned_days, status, note, created, updated) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'planned','Demo data',$13,$13)",
          [id, orderId, orderNo, client, sc.style, g.name, line.id, start, qty, Math.round(smv * 100) / 100, goal, days, stamp],
        );
        await pool.query("UPDATE orders SET ordered_quantity = $1 WHERE id = $2", [qty, Number(orderId)]);
        if (sc.plan.fit === "material") await pool.query("UPDATE orders SET material_delivery_date = $1 WHERE id = $2", [shiftDay(start, 6), Number(orderId)]);
        lineFree[line.id] = shiftWorking(planEndOf(start, days, holidays), 1, holidays);
      }
    }
    await setRef(pool, MANIFEST, manifest);
    return { orders: manifest.orderIds.length, plans: manifest.planIds.length, lateSteps, actions };
  } catch (e) {
    await removeDemoOrders(pool).catch(() => undefined);
    throw e;
  }
}

export async function removeDemoOrders(pool: Pool): Promise<boolean> {
  const m = await getRef<any>(pool, MANIFEST, null);
  if (!m) return false;
  const ids: string[] = (m.orderIds || []).map((x: any) => String(x));
  const run = async (sql: string, p: any[]) => {
    try {
      await pool.query(sql, p);
    } catch (e: any) {
      if (!(e && e.code === "42P01")) throw e;
    }
  };
  if (ids.length) {
    await run("DELETE FROM critical_path_actuals_v2 WHERE order_id = ANY($1::text[])", [ids]);
    await run("DELETE FROM cp_step_details WHERE order_id = ANY($1::text[])", [ids]);
    await run("DELETE FROM cp_order_details WHERE order_id = ANY($1::text[])", [ids]);
    await run("DELETE FROM cp_readiness WHERE order_id = ANY($1::text[])", [ids]);
    await run("DELETE FROM quality_actions WHERE source = 'late-step' AND order_id = ANY($1::text[])", [ids]);
    await run("DELETE FROM robot_order_plan WHERE order_id = ANY($1::text[]) AND note = 'Demo data'", [ids]);
    await run("DELETE FROM orders WHERE id = ANY($1::int[])", [ids.map((x) => Number(x))]);
  }
  await pool.query("DELETE FROM ref_data WHERE key = $1", [MANIFEST]);
  return true;
}
