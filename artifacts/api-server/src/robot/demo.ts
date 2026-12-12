import { absenceReasonList } from "../lib/reasons";
import type { Pool } from "pg";
import { getRef, newId, setRef } from "../ref/store";
import { idsUnified } from "../ref/readthrough";
import { initExt, snapshotLine, syncAttendanceToDash, daySlots } from "./ext";
import { shiftFor } from "@workspace/production-calc";
import { seedDemoLosses } from "./demoLosses";

// A demo factory for trying the Production Robot before real data is in it: its own lines, a plan and a run for each,
// fifteen working days of hourly scores, a daily roll call with absences, and today ready to be shared out.
// It never touches a real line: everything is on its own "Demo line" lines, and every record it adds is listed in a
// manifest (ref_data "robotDemo") so Remove demo data takes out exactly those and nothing else.

const MANIFEST = "robotDemo";

const lc = (v: unknown) => String(v === undefined || v === null ? "" : v).trim().toLowerCase();

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

const shiftDay = (day: string, n: number) => {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Garment types a small sewing room makes, in the order they are tried. Each is used only when it has a time study.
const PREFERRED = ["Golfers", "Basil boys tee", "Skirts", "Girls long leggings (assumed)", "Boxer", "Lauren girls top", "Contipants", "Girls mid-thigh shorts (assumed)", "Kiki ladies top", "Chino"];
// How well each demo line does against its target: some green, some amber, one red, and one far above target (its SMV looks generous, which
// the style performance card picks up, as it does the ones well under target).
const PERFORMANCE = [0.92, 0.8, 0.62, 0.45, 1.45, 0.7];
// Output through the day as a share of the average hour: a slow start, a dip after lunch, a slow last hour.
const SLOT_SHAPE = [0.8, 1.0, 1.02, 0.96, 0.85, 0.95, 1.02, 0.96, 0.85];

export type DemoSummary = {
  lines: { name: string; garment: string; people: number }[];
  days: number;
  scoreRows: number;
  absences: number;
  plans: number;
  actions: number;
};

export async function demoStatus(pool: Pool): Promise<{ loaded: boolean; unified: boolean }> {
  return { loaded: (await getRef<any>(pool, MANIFEST, null)) !== null, unified: await idsUnified() };
}

export async function buildDemo(pool: Pool, getConfig: () => Promise<any>): Promise<DemoSummary> {
  if (!(await idsUnified())) throw new Error("Make Settings the only list of garment types and lines first (the banner at the top of Settings).");
  if ((await getRef<any>(pool, MANIFEST, null)) !== null) throw new Error("Demo data is already loaded. Remove it first.");
  await initExt(pool);

  const garments = await getRef<any[]>(pool, "garments", []);
  const lines = await getRef<any[]>(pool, "lines", []);
  const operators = (await getRef<any[]>(pool, "operators", [])).filter((o) => o && o.id && o.active !== false);
  const customers = (await getRef<any[]>(pool, "customers", [])).filter((c) => c && c.name && c.active !== false).map((c) => String(c.name));
  const reasons = (await absenceReasonList()) || (await getRef<any[]>(pool, "absenceReasons", []));
  const reasonName = (needle: string) => String((reasons.find((r) => lc(r.name).indexOf(needle) >= 0) || { name: "" }).name);
  const takt = await pool.query("SELECT data FROM robot_takt WHERE key = 'main'");
  const docs: Record<string, any[]> = (takt.rows[0] && takt.rows[0].data && takt.rows[0].data.garments) || {};
  const cfg0: any = await getConfig();
  const holidays: string[] = cfg0.holidays || [];
  const slots: { id: string; label: string }[] = cfg0.slots || [];
  if (!slots.length) throw new Error("The robot has no time slots set up yet.");
  if (operators.length < 10) throw new Error("There are fewer than 10 active operators. Add operators (or import the skills matrix) first.");

  // 1. Choose the garments: those with a time study, as many lines as the people can staff (one person per operation).
  const budget = Math.floor(operators.length * 0.9);
  type Pick = { garment: any; ops: any[]; people: number };
  const picks: Pick[] = [];
  let used = 0;
  for (const name of PREFERRED) {
    if (picks.length >= 6) break;
    const g = garments.find((x) => lc(x.name) === lc(name));
    if (!g) continue;
    const ops = (docs[String(g.id)] || []).filter((o) => o && o.operationId && parseFloat(o.seconds) > 0);
    const smv = ops.reduce((a, o) => a + parseFloat(o.seconds), 0) / 60;
    if (!ops.length || smv <= 0) continue;
    if (used + ops.length > budget) continue;
    used += ops.length;
    picks.push({ garment: g, ops, people: ops.length + 1 });
  }
  if (picks.length < 3) throw new Error("Fewer than three garment types have a time study the people can staff. Load the benchmark times first (Takt times).");

  // 2. The demo lines.
  const demoLines = picks.map((p, i) => {
    const id = newId();
    const machines: Record<string, string> = {};
    p.ops.forEach((o) => {
      if (o.machineTypeId) machines[o.machineTypeId] = String((parseInt(machines[o.machineTypeId] || "0", 10) || 0) + 1);
    });
    Object.keys(machines).forEach((k) => (machines[k] = String(parseInt(machines[k], 10) + 1)));
    return {
      id,
      name: "Demo line " + (i + 1),
      operators: String(p.people),
      minutesPerDay: "480",
      efficiency: "65",
      allowance: "10",
      active: true,
      robotLineId: id,
      robotGarmentId: String(p.garment.id),
      robotTarget: "",
      machines,
      demo: true,
    };
  });
  const stamp = new Date().toISOString();
  // The manifest is written before anything else is added, and kept up to date, so a failure part-way can always be undone.
  const manifest: any = { at: stamp, lineIds: demoLines.map((l) => l.id), days: [] as string[], factoryDays: [] as string[], planIds: [] as string[], actionIds: [] as string[] };
  await setRef(pool, MANIFEST, manifest);
  await setRef(pool, "lines", [...lines, ...demoLines]);
  try {
    return await fill(pool, getConfig, { garments, operators, customers, reasonName, slots, holidays, picks, demoLines, manifest, stamp });
  } catch (e) {
    await removeDemo(pool, getConfig).catch(() => undefined);
    throw e;
  }
}

async function fill(
  pool: Pool,
  getConfig: () => Promise<any>,
  c: { garments: any[]; operators: any[]; customers: string[]; reasonName: (n: string) => string; slots: { id: string; label: string }[]; holidays: string[]; picks: { garment: any; ops: any[]; people: number }[]; demoLines: any[]; manifest: any; stamp: string },
): Promise<DemoSummary> {
  const { operators, customers, reasonName, slots, holidays, picks, demoLines, manifest, stamp } = c;
  const cfg: any = await getConfig(); // now includes the demo lines

  // 3. The days: the last fifteen working days and today.
  const today = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
  const days: string[] = [];
  for (let d = shiftDay(today, -1); days.length < 15 && d > shiftDay(today, -60); d = shiftDay(d, -1)) {
    // A working day is one the shift calendar says the factory works (so a closed Saturday, a holiday, or a day off is skipped).
    if (cfg.shift ? !shiftFor(cfg.shift, d).working : new Date(d + "T00:00:00Z").getUTCDay() % 6 === 0 || holidays.indexOf(d) >= 0) continue;
    days.unshift(d);
  }
  const allDays = [...days, today];
  const firstDay = days[0] || today;
  manifest.days = allDays;
  await setRef(pool, MANIFEST, manifest);

  // 4. Roll call: only on days that have none yet.
  const have = await pool.query("SELECT DISTINCT day FROM robot_dash_daily WHERE line_id = '_factory' AND day = ANY($1::text[])", [allDays]);
  const haveDays = new Set(have.rows.map((r: any) => String(r.day)));
  const haveAtt = await pool.query("SELECT DISTINCT day FROM robot_attendance WHERE day = ANY($1::text[])", [allDays]);
  haveAtt.rows.forEach((r: any) => haveDays.add(String(r.day)));
  const factoryDays: string[] = allDays.filter((d) => !haveDays.has(d));
  manifest.factoryDays = factoryDays;
  await setRef(pool, MANIFEST, manifest);
  let absences = 0;
  for (const day of factoryDays) {
    for (const o of operators) {
      const r = hash(String(o.id) + day);
      const status = r < 0.05 ? "absent" : r < 0.07 ? "late" : r < 0.08 ? "leave" : r < 0.085 ? "training" : "";
      if (!status) continue;
      const reason = status === "absent" ? reasonName("absent") : status === "late" ? reasonName("late") : status === "leave" ? reasonName("leave") : reasonName("training");
      await pool.query("INSERT INTO robot_attendance (day, operator_id, line_id, status, reason, note, updated) VALUES ($1,$2,'',$3,$4,'',$5) ON CONFLICT (day, operator_id) DO NOTHING", [day, String(o.id), status, reason, stamp]);
      if (status === "absent") absences++;
    }
  }
  for (const day of factoryDays) await syncAttendanceToDash(pool, cfg, day);

  // 5. A run for every line every day, with hourly scores on the days that are over.
  let scoreRows = 0;
  for (let li = 0; li < demoLines.length; li++) {
    const line = demoLines[li];
    const pick = picks[li];
    const smv = pick.ops.reduce((a, o) => a + parseFloat(o.seconds), 0) / 60;
    const customer = customers.length ? customers[li % customers.length] : "Demo customer";
    for (const day of allDays) {
      const isToday = day === today;
      const lost = !isToday && hash(line.id + day + "o") < 0.25 ? 1 : 0;
      const people = Math.max(pick.ops.length - 1, pick.people - lost);
      const target = Math.max(1, Math.round((people * 60 * 0.65) / smv));
      const daySl = daySlots(cfg, day, line.id); // the hourly slots the shift calendar gives this day (a short Friday has fewer)
      const shiftMin = daySl.reduce((a, x) => a + x.minutes, 0);
      await pool.query(
        "INSERT INTO robot_run (day, line_id, order_id, order_no, customer, style, garment_id, garment, smv, operators, minutes, efficiency) VALUES ($1,$2,'',$3,$4,$5,$6,$7,$8,$9,$10,65) ON CONFLICT (day, line_id) DO NOTHING",
        [day, line.id, "DEMO-" + (101 + li), customer, pick.garment.name + " style", String(pick.garment.id), pick.garment.name, Math.round(smv * 100) / 100, isToday ? 0 : people, shiftMin],
      );
      await pool.query("INSERT INTO robot_targets (day, line_id, target, garment) VALUES ($1,$2,$3,$4) ON CONFLICT (day, line_id) DO NOTHING", [day, line.id, target, pick.garment.name]);
      if (isToday) continue;
      const base = PERFORMANCE[li % PERFORMANCE.length];
      const dayFactor = hash(line.id + day + "d") < 0.1 ? 0.6 : 1;
      let total = 0;
      for (let si = 0; si < daySl.length; si++) {
        const noise = (hash(line.id + day + daySl[si].id) - 0.5) * 0.24;
        // A slot expects units in proportion to its length (a half-hour slot expects half an hour's units).
        const value = Math.max(0, Math.round(((target * daySl[si].minutes) / 60) * base * dayFactor * SLOT_SHAPE[si % SLOT_SHAPE.length] * (1 + noise)));
        await pool.query("INSERT INTO robot_scores (day, line_id, slot_id, value) VALUES ($1,$2,$3,$4) ON CONFLICT (day, line_id, slot_id) DO NOTHING", [day, line.id, daySl[si].id, value]);
        total += value;
        scoreRows++;
      }
      await pool.query(
        "INSERT INTO robot_daily (day, line_id, total, hourly, target, slots_filled) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (day, line_id) DO NOTHING",
        [day, line.id, total, target, daySl.reduce((a, x) => a + (target * x.minutes) / 60, 0), daySl.length],
      );
      await snapshotLine(pool, cfg, day, line.id);
    }
  }

  // 6. An order plan for each line and a few actions on the lines that struggle.
  const planIds: string[] = [];
  for (let li = 0; li < demoLines.length; li++) {
    const line = demoLines[li];
    const pick = picks[li];
    const smv = pick.ops.reduce((a, o) => a + parseFloat(o.seconds), 0) / 60;
    const target = Math.max(1, Math.round((pick.people * 60 * 0.65) / smv));
    const goal = target * 8;
    const qty = goal * 20;
    const id = newId();
    planIds.push(id);
    await pool.query(
      "INSERT INTO robot_order_plan (id, order_id, order_no, customer, style, garment, line_id, start_day, qty, smv, daily_goal, planned_days, status, note, created, updated) VALUES ($1,'',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'running','Demo data',$12,$12)",
      [id, "DEMO-" + (101 + li), customers.length ? customers[li % customers.length] : "Demo customer", pick.garment.name + " style", pick.garment.name, line.id, firstDay, qty, Math.round(smv * 100) / 100, goal, Math.round((qty / goal) * 100) / 100, stamp],
    );
  }
  const actionIds: string[] = [];
  const weak = demoLines.map((l, i) => ({ l, i, p: PERFORMANCE[i % PERFORMANCE.length] })).sort((a, b) => a.p - b.p).slice(0, 2);
  const acts = [
    ["Check the bottleneck operation", "The line is below target most hours. Look at the slowest operation and who is on it."],
    ["Retrain two operators on the key machine", "Output drops when the strongest operator is away. Cross-train a second person."],
  ];
  for (let k = 0; k < weak.length; k++) {
    const id = newId();
    actionIds.push(id);
    await pool.query(
      "INSERT INTO actions (id, kind, source, line_id, title, detail, owner, due, status, created, closed) VALUES ($1,'action','demo',$2,$3,$4,'Supervisor',$5,'open',$6,'')",
      [id, weak[k].l.id, acts[k][0], acts[k][1], shiftDay(today, 3 + k), stamp],
    );
  }

  manifest.planIds = planIds;
  manifest.actionIds = actionIds;
  await setRef(pool, MANIFEST, manifest);
  // Lost time and quality for the same days (End of shift), so the OEE section of the dashboard is not empty
  await seedDemoLosses(pool).catch((e) => console.error("[robot] demo losses:", e.message));
  return {
    lines: demoLines.map((l, i) => ({ name: l.name, garment: picks[i].garment.name, people: picks[i].people })),
    days: days.length,
    scoreRows,
    absences,
    plans: planIds.length,
    actions: actionIds.length,
  };
}

// A table that does not exist yet has nothing to delete. Any other failure must stop the removal.
const ignoreMissingTable = (e: any) => {
  if (e && e.code === "42P01") return;
  throw e;
};

// Takes out exactly what the demo added, including anybody placed on a demo line while testing. Roll call rows are
// recognised by the exact time the demo wrote them, so a roll call edited since is left alone.
export async function removeDemo(pool: Pool, getConfig?: () => Promise<any>): Promise<boolean> {
  const m = await getRef<any>(pool, MANIFEST, null);
  if (!m) return false;
  await initExt(pool);
  const ids: string[] = m.lineIds || [];
  if (ids.length) {
    for (const t of ["robot_scores", "robot_targets", "robot_daily", "robot_run", "robot_dash_daily", "robot_balance", "robot_attendance", "actions", "robot_order_plan", "robot_losses", "robot_hour_reasons"]) {
      await pool.query("DELETE FROM " + t + " WHERE line_id = ANY($1::text[])", [ids]).catch(ignoreMissingTable);
    }
  }
  const factoryDays: string[] = m.factoryDays || [];
  if (factoryDays.length) {
    await pool.query("DELETE FROM robot_attendance WHERE updated = $1 AND day = ANY($2::text[])", [m.at, factoryDays]);
    // A day nobody has touched since goes back to having no roll call. A day that has real entries is recounted.
    const cfg: any = getConfig ? await getConfig() : null;
    for (const day of factoryDays) {
      const left = await pool.query("SELECT COUNT(*) AS n FROM robot_attendance WHERE day = $1", [day]);
      if (Number(left.rows[0].n) > 0 && cfg) await syncAttendanceToDash(pool, cfg, day);
      else await pool.query("DELETE FROM robot_dash_daily WHERE line_id = '_factory' AND day = $1", [day]);
    }
  }
  const lines = await getRef<any[]>(pool, "lines", []);
  await setRef(pool, "lines", lines.filter((l) => ids.indexOf(String(l.id)) < 0));
  await pool.query("DELETE FROM ref_data WHERE key = $1", [MANIFEST]);
  return true;
}
