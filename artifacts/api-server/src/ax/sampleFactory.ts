import { addDays, saDay, saToday, workingWindows, workingMinutesBetween, addWorkingMinutes, runMinutes, changeoverSplit, changeoverLate, type Cal } from "@workspace/production-calc/antex";
import { nextDocNo } from "../lib/docNumbers";
import { setSetting, type Q } from "./util";
import { mainStep, type Ctx } from "./engine";
import { sides, targetFor } from "./changeovers";
import { writeDispatchLines } from "./sent";
import { addMove } from "./places";

// The sample factory: every figure is worked out from the machines up, so it agrees with itself.
//   working minutes less stops = run time      run time x speed x heads = metres made      metres x weight = kg
// Orders, packs, delivery notes, yarn issued, rejects, waste, changeovers and breakdowns all hang off those runs.
// The history is the last 20 days each department worked, so it is right the day after a shutdown. Every row is labelled "sample".

type Rng = () => number;
export type Factory = { out: Record<string, number>; productCodes: string[]; shortage: string };

const HISTORY_DAYS = 20;
const CUSTOMERS = ["A", "B", "C", "D", "E", "F"].map((x) => "Sample customer " + x);
const MARK = "sample";
const STOPS: Record<string, [string, number][]> = {
  knitting: [["Yarn beam run out", 4], ["Spandex beam run out", 3], ["Yarn shortage", 2], ["Break down", 2], ["Cleaning", 1], ["No operator", 1], ["Waiting for set-up", 1]],
  weaving: [["Break down", 3], ["Yarn shortage", 2], ["Balance", 1], ["Cleaning", 2], ["No operator", 1], ["Waiting for set-up", 1]],
  braiding: [["Cord shortage", 3], ["Break down", 3], ["Yarn shortage", 1], ["Cleaning", 2], ["No operator", 1]],
  "": [["Break down", 2], ["Yarn shortage", 1], ["Balance", 1], ["Cleaning", 2], ["No operator", 1], ["Waiting for set-up", 2]],
};
const REJECTS = ["Broken end", "Wavey", "Double yarn", "Missing rubber", "Dirty", "Wrong width", "Weight out", "Colour fault"];
const WASTE: Record<string, string[]> = { knitting: ["Warping", "Spandex tail", "Yarn ends"], weaving: ["Beam row", "Weft", "Warping"], braiding: ["Bobbins", "Yarn ends"], "": ["Yarn ends", "Bobbins"] };
const LATE_WHY = ["Waiting for a setter", "Waiting for yarn or a beam", "Set-up trouble, adjusting"];
// how many working days one job runs on a machine, so orders are the size a customer would place and machines change over as they do
const JOB_DAYS: Record<string, [number, number]> = { knit: [7, 12], weave: [3, 6], braid: [4, 8], tip: [4, 8], decor: [5, 10], twist: [4, 8] };
// machines with nothing planned: the last few of each group, and the gluing and knotting machines (they only take a second step)
const IDLE: Record<string, number> = { knit: 4, weave: 1, decor: 1, glue: 9, knot: 9 };

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const to50 = (n: number) => Math.round(n / 50) * 50;

/** Many rows in few statements. Returns the ids in the order given. */
async function bulk(q: Q, table: string, cols: string[], rows: unknown[][]): Promise<number[]> {
  const ids: number[] = [];
  for (let i = 0; i < rows.length; i += 400) {
    const args: unknown[] = [];
    const values = rows.slice(i, i + 400).map((r) => "(" + r.map((v) => "$" + args.push(v)).join(",") + ")").join(",");
    ids.push(...(await q(`INSERT INTO ${table} (${cols.map((c) => '"' + c + '"').join(",")}) VALUES ${values} RETURNING id`, args)).map((x: any) => x.id));
  }
  return ids;
}

type Prod = { code: string; name: string; dept: string; route: string; w: number; gpm: number; rate: number; packaging: string };
type Stop = { reason: string; from: Date; to: Date | null; off?: boolean };
type Run = { job: Job; from: Date; to: Date | null; metres: number; heads: number; operator: string; end: Date };
type Job = { machine: string; dept: string; heads: number; product: Prod; status: "done" | "running" | "stopped" | "planned"; runs: Run[]; stops: Stop[]; produced: number; seq: number; no?: string; id?: number; orderId?: number; lineId?: number; orderNo?: string; customer?: string; stock?: boolean; startAt?: Date; endAt?: Date | null; metres?: number };
type Switch = { machine: string; dept: string; heads: number; from: Job; to: Job; ended: Date; setup: Date | null; good: Date | null };

export async function buildFactory(q: Q, R: Rng, ctx: Ctx): Promise<Factory> {
  const now = new Date(), today = saToday();
  const between = (a: number, b: number) => a + R() * (b - a);
  const int = (a: number, b: number) => Math.floor(between(a, b + 1));
  const pick = <T,>(a: T[]): T => a[Math.floor(R() * a.length)];
  const weighted = (list: [string, number][]) => { let x = R() * list.reduce((s, l) => s + l[1], 0); for (const [w, n] of list) { x -= n; if (x <= 0) return w; } return list[0][0]; };
  const d0 = (day: string) => Date.parse(day + "T00:00:00+02:00");
  const out: Record<string, number> = {};
  for (const c of CUSTOMERS) await q("INSERT INTO ax_customers (name) VALUES ($1) ON CONFLICT DO NOTHING", [c]);

  // ---------------------------------------------------------------- products: a few for each machine group, with a weight and a speed where there is none
  const groupOf = (route: string) => (mainStep(ctx, route) as any)?.group || "";
  const machines: any[] = [...ctx.machines.values()].filter((m: any) => m.kind === "production" && m.active !== false).sort((a: any, b: any) => a.dept.localeCompare(b.dept) || Number(a.sort) - Number(b.sort));
  const catalog: any[] = await q("SELECT code, name, dept, route, width_mm, piece_weight_gpm, run_rate_mpm, price_per_m, rate_source, packaging, make_to_stock, min_stock_m, max_stock_m FROM ax_products WHERE live AND coalesce(tapes_across, 1) <= 1 AND coalesce(unit, 'm') = 'm' ORDER BY md5(code || 'ax')");
  const before: any[] = [];
  const products = new Map<string, Prod[]>();
  for (const grp of [...new Set(machines.map((m) => m.grp))]) {
    const dept = machines.find((m) => m.grp === grp).dept, d: any = ctx.depts.get(dept);
    const mine = catalog.filter((p) => p.dept === dept && groupOf(p.route) === grp).slice(0, grp === "knit" || grp === "weave" ? 5 : 3);
    const list: Prod[] = [];
    for (const p of mine) {
      const w = Number(p.width_mm) || 20;
      const gpm = p.piece_weight_gpm ? Number(p.piece_weight_gpm) : r2(0.6 + w * 0.09);
      const rate = p.run_rate_mpm ? Number(p.run_rate_mpm) : r2((Number(d?.default_rate) || 3) * between(0.85, 1.15));
      if (!p.piece_weight_gpm || !p.run_rate_mpm || !p.price_per_m) {
        before.push({ code: p.code, gpm: p.piece_weight_gpm, rate: p.run_rate_mpm, price: p.price_per_m, source: p.rate_source, mts: p.make_to_stock, min: p.min_stock_m, max: p.max_stock_m });
        await q("UPDATE ax_products SET piece_weight_gpm = $2, run_rate_mpm = $3, rate_source = CASE WHEN run_rate_mpm IS NULL THEN 'default' ELSE rate_source END, price_per_m = coalesce(price_per_m, $4) WHERE code = $1", [p.code, gpm, rate, r2(0.4 + w * 0.12)]);
      }
      list.push({ code: p.code, name: p.name, dept, route: p.route, w, gpm, rate, packaging: p.packaging || "roll" });
    }
    if (list.length) products.set(grp, list);
  }

  // ---------------------------------------------------------------- the machines that are in the sample, and what each is doing now
  const inGroup = new Map<string, any[]>();
  for (const m of machines) (inGroup.get(m.grp) || inGroup.set(m.grp, []).get(m.grp)!).push(m);
  const busy = [...inGroup].flatMap(([grp, list]) => (products.has(grp) ? list.slice(0, Math.max(0, list.length - (IDLE[grp] || 0))) : []));
  const at = (dept: string, grp: string, i: number) => { const l = busy.filter((m) => m.dept === dept && m.grp === grp); return l.length ? l[i % l.length].code : ""; };
  const down = at("weaving", "weave", 2), shortageMachine = at("knitting", "knit", 6), cordMachine = at("braiding", "braid", 1), noOperator = at("decor", "decor", 2);
  const stoppedNow: Record<string, string> = { [shortageMachine]: "Yarn shortage", [cordMachine]: "Cord shortage", [noOperator]: "No operator" };
  delete stoppedNow[""];
  const changingNow = new Set([at("knitting", "knit", 9), at("braiding", "tip", 0)].filter(Boolean));
  const bad = new Set([at("knitting", "knit", 2), at("knitting", "knit", 10), at("weaving", "weave", 4), at("decor", "decor", 0)].filter(Boolean));
  const health = new Map(busy.map((m) => [m.code, bad.has(m.code) ? between(0.6, 0.7) : between(0.81, 0.92)]));

  // operators: each department's people share its machines, so the tablet shows a person with several machines
  const people: any[] = await q("SELECT clock, name, dept, shift FROM ax_people WHERE active ORDER BY clock");
  const operatorOf = new Map<string, any>();
  const turn: Record<string, number> = {};
  for (const m of busy) { const pool = people.filter((p) => p.dept === m.dept); const l = pool.length ? pool : people; if (l.length) operatorOf.set(m.code, l[(turn[m.dept] = (turn[m.dept] ?? -1) + 1) % l.length]); }

  // ---------------------------------------------------------------- the days each department worked, and each machine's runs and stops on them
  const daysOf = new Map<string, { day: string; from: number; to: number; planned: number }[]>();
  for (const dept of new Set(busy.map((m) => m.dept as string))) {
    const cal = ctx.cal(dept), list: { day: string; from: number; to: number; planned: number }[] = [];
    for (let back = 0; back < 90 && list.length < HISTORY_DAYS; back++) {
      const day = addDays(today, -back), w = workingWindows(day, cal); if (!w.length) continue;
      const from = d0(day) + w[0][0] * 60000, end = d0(day) + w[w.length - 1][1] * 60000; if (from > now.getTime() - 20 * 60000) continue;
      const to = Math.min(end, now.getTime() - 5 * 60000);
      list.push({ day, from, to, planned: workingMinutesBetween(new Date(from), new Date(to), cal) });
    }
    daysOf.set(dept, list.reverse());
  }
  // a working-minute offset from the start of a day, as a time
  const clock = (from: number, minutes: number, cal: Cal) => (minutes <= 0 ? new Date(from) : addWorkingMinutes(new Date(from), minutes, cal));

  /** The stops of one stretch of a day: `lost` minutes in a few pieces, never on top of each other. */
  const stopsIn = (dept: string, from: number, planned: number, uptime: number, cal: Cal): Stop[] => {
    const lost = Math.round(planned * (1 - uptime)); if (lost < 8 || planned < 30) return [];
    const k = Math.min(Math.floor(lost / 8), dept === "knitting" ? int(3, 5) : int(1, 3)) || 1;
    const parts = Array.from({ length: k }, () => between(0.4, 1)), sum = parts.reduce((a, b) => a + b, 0);
    const lens = parts.map((p) => Math.max(5, Math.round((p / sum) * lost)));
    const free = Math.max(0, planned - lens.reduce((a, b) => a + b, 0));
    const gaps = Array.from({ length: k + 1 }, () => R()), gsum = gaps.reduce((a, b) => a + b, 0);
    let o = 0;
    return lens.map((len, i) => { o += (gaps[i] / gsum) * free; const a = clock(from, o, cal), b = clock(from, o + len, cal); o += len; return { reason: weighted(STOPS[dept] || STOPS[""]), from: a, to: b }; });
  };

  const jobs: Job[] = [], switches: Switch[] = [], runs: Run[] = [];
  let seq = 100;
  const newJob = (m: any, product: Prod, status: Job["status"]): Job => { const j: Job = { machine: m.code, dept: m.dept, heads: Math.max(1, Number(m.heads) || 1), product, status, runs: [], stops: [], produced: 0, seq: ++seq }; jobs.push(j); return j; };
  const run = (j: Job, from: Date, to: Date, stops: Stop[], open: boolean) => {
    const cal = ctx.cal(j.dept);
    const minutes = runMinutes({ start: from, end: to }, stops.map((s) => ({ start: s.from, end: s.to })), cal, "ignore");
    const metres = r1(minutes * j.product.rate * j.heads);
    const op = operatorOf.get(j.machine);
    const x: Run = { job: j, from, to: open ? null : to, end: to, metres, heads: j.heads, operator: op ? op.clock + " " + op.name : MARK };
    j.runs.push(x); runs.push(x); j.stops.push(...stops); j.produced = r1(j.produced + metres);
  };
  // one day when the power was off for two hours, for the machines of the departments working that afternoon: not counted against anyone
  const cutDay = addDays(today, -int(5, 12));
  const cut = { from: new Date(d0(cutDay) + 10 * 3600e3), to: new Date(d0(cutDay) + 12 * 3600e3) };

  for (const m of busy) {
    const cal = ctx.cal(m.dept), days = daysOf.get(m.dept)!; if (!days.length) continue;
    const list = products.get(m.grp)!;
    const length = () => int(...(JOB_DAYS[m.grp] || [4, 8]));
    const another = (j: Job) => { const l = list.filter((p) => p.code !== j.product.code); return l.length ? pick(l) : j.product; };
    let cur = newJob(m, list[Math.floor(R() * list.length)], "running");
    let left = int(1, length()); // the first job was already under way when the four weeks begin
    const upTo = health.get(m.code)!;
    for (const [i, day] of days.entries()) {
      const planned = day.planned; if (planned < 40) continue;
      const u = Math.min(0.96, Math.max(0.45, upTo + between(-0.06, 0.05)));
      const power = day.day === cutDay && cut.from.getTime() >= day.from && cut.to.getTime() <= day.to;
      const addCut = (s: Stop[]) => (power ? [...s.filter((x) => x.to! <= cut.from || x.from >= cut.to), { reason: "Power cut", from: cut.from, to: cut.to, off: true }] : s);
      const last = i === days.length - 1;
      // the job is finished: the old one runs out, the changeover follows, then the new one (not on the last day worked)
      if (left <= 0 && !last) {
        const endAt = clock(day.from, planned * between(0.2, 0.55), cal);
        run(cur, new Date(day.from), endAt, stopsIn(m.dept, day.from, workingMinutesBetween(new Date(day.from), endAt, cal), u, cal), false);
        cur.status = "done";
        const next = newJob(m, another(cur), "running"); left = length() - 1;
        const target = (await targetFor(q, m.code, m.dept, day.day)) || Number((ctx.depts.get(m.dept) as any)?.changeover_min) || 30;
        const total = target * (R() < 0.15 ? between(1.6, 2.3) : between(0.7, 1.3));
        const setup = clock(endAt.getTime(), total * between(0.15, 0.4), cal), good = clock(endAt.getTime(), total, cal);
        switches.push({ machine: m.code, dept: m.dept, heads: cur.heads, from: cur, to: next, ended: endAt, setup, good });
        cur = next;
        if (good.getTime() < day.to - 30 * 60000) run(cur, good, new Date(day.to), addCut(stopsIn(m.dept, good.getTime(), workingMinutesBetween(good, new Date(day.to), cal), u, cal)), false);
        continue;
      }
      left--;
      const open = last && !changingNow.has(m.code);
      // on the last day worked: a down or stopped machine does not run to the end
      if (last && m.code === down) { const stoppedAt = Math.max(day.from + 30 * 60000, day.to - 90 * 60000); run(cur, new Date(day.from), new Date(day.to), [...stopsIn(m.dept, day.from, workingMinutesBetween(new Date(day.from), new Date(stoppedAt), cal), u, cal), { reason: "Break down", from: new Date(stoppedAt), to: null }], open); continue; }
      let stops = addCut(stopsIn(m.dept, day.from, planned, u, cal));
      if (last && stoppedNow[m.code]) { const since = Math.max(day.from + 10 * 60000, day.to - between(20, 50) * 60000); stops = [...stops.filter((x) => x.to!.getTime() <= since), { reason: stoppedNow[m.code], from: new Date(since), to: null }]; }
      run(cur, new Date(day.from), new Date(day.to), stops, open);
    }
    if (changingNow.has(m.code)) {
      // finished a while ago, the next job is waiting: the changeover is still open
      const final = cur.runs[cur.runs.length - 1]; if (final) {
        const stopAt = new Date(Math.min(final.end.getTime(), now.getTime() - 45 * 60000));
        if (stopAt > final.from) { cur.stops = cur.stops.filter((x) => x.from < stopAt); final.end = stopAt; final.to = stopAt; final.metres = r1(runMinutes({ start: final.from, end: stopAt }, cur.stops.map((s) => ({ start: s.from, end: s.to })), cal, "ignore") * cur.product.rate * cur.heads); cur.produced = r1(cur.runs.reduce((s, x) => s + x.metres, 0)); }
        cur.status = "done";
        const next = newJob(m, another(cur), "planned");
        switches.push({ machine: m.code, dept: m.dept, heads: cur.heads, from: cur, to: next, ended: final.end, setup: null, good: null });
      }
    }
    if (stoppedNow[m.code] || m.code === down) { const live = cur.runs[cur.runs.length - 1]; if (live && live.to === null) cur.status = "stopped"; }
  }
  // drop jobs that never ran (a change too late in the day), keeping those planned next
  const real = jobs.filter((j) => j.runs.length || j.status === "planned");
  // most running machines have their next job lined up; about a third have nothing next, which is what a supervisor looks for in the morning
  const running = real.filter((j) => j.status === "running");
  for (const j of running) { if (R() >= 0.66) continue; const m = busy.find((x) => x.code === j.machine); const list = products.get(m.grp)!.filter((p) => p.code !== j.product.code); const p = list.length ? pick(list) : j.product; real.push({ machine: j.machine, dept: j.dept, heads: j.heads, product: p, status: "planned", runs: [], stops: [], produced: 0, seq: ++seq }); }

  // ---------------------------------------------------------------- orders, lines and jobs
  const stockCustomer = "STOCK";
  const done = real.filter((j) => j.status === "done");
  const endOfJob = (j: Job) => j.runs[j.runs.length - 1]?.end.getTime() ?? now.getTime();
  const stockJobs = new Set(done.filter((j) => endOfJob(j) < now.getTime() - 11 * 86400e3 && j.dept === "weaving").slice(0, 3)); // made for stock, to have something to send to Cape Town
  const toDispatch = new Set(done.filter((j) => !stockJobs.has(j) && endOfJob(j) < now.getTime() - 36 * 3600e3));
  const startOf = (j: Job) => j.runs[0]?.from ?? null, endOf = (j: Job) => j.runs[j.runs.length - 1]?.end ?? null;
  let orderNo = 0;
  for (const j of real) {
    const p = j.product, start = startOf(j), end = endOf(j);
    const rateDay = j.product.rate * j.heads * ctx.cal(j.dept).minutesPerDay * 0.85;
    const remaining = j.status === "running" || j.status === "stopped" ? rateDay * between(1, 4) : 0;
    // a finished job was ordered at a round figure it actually reached, so its order closes
    j.metres = j.status === "planned" ? to50(rateDay * between(1, 3)) : j.status === "done" ? Math.max(10, Math.floor(j.produced / 10) * 10) : Math.max(50, to50(j.produced + remaining));
    j.stock = stockJobs.has(j);
    j.customer = j.stock ? stockCustomer : pick(CUSTOMERS);
    if (j.stock) await q("INSERT INTO ax_customers (name) VALUES ($1) ON CONFLICT DO NOTHING", [stockCustomer]);
    const created = new Date((start ? start.getTime() : now.getTime()) - between(2, 8) * 86400e3);
    const no = await nextDocNo("ORD", q, 5);
    const o = (await q("INSERT INTO ax_orders (no, customer, po, due, source, stock_order, created_by, created_at) VALUES ($1,$2,$3,$4,'back_office',$5,'sample',$6) RETURNING id", [no, j.customer, j.stock ? "" : "PO" + int(10000, 99999), j.stock ? null : addDays(today, int(5, 20)), j.stock, created]))[0];
    const l = (await q("INSERT INTO ax_order_lines (order_id, line_no, product_code, product_name, dept, qty, unit) VALUES ($1,1,$2,$3,$4,$5,'m') RETURNING id", [o.id, p.code, p.name, p.dept, j.metres]))[0];
    const jno = await nextDocNo("JC", q, 4); orderNo++;
    const jr = (await q(`INSERT INTO ax_jobs (no, kind, order_id, line_id, product_code, product_name, customer, dept, machine, lane, heads, metres, produced_m, rate_mpm, rate_source, status, seq, piece_weight_gpm, actual_start, actual_end, created_by)
      VALUES ($1,'main',$2,$3,$4,$5,$6,$7,$8,1,$9,$10,$11,$12,'default',$13,$14,$15,$16,$17,'sample') RETURNING id`, [jno, o.id, l.id, p.code, p.name, j.customer, p.dept, j.machine, j.heads, j.metres, j.produced, p.rate, j.status, j.seq, p.gpm, start, j.status === "done" ? end : null]))[0];
    Object.assign(j, { no: jno, id: jr.id, orderId: o.id, lineId: l.id, orderNo: no, startAt: start, endAt: j.status === "done" ? end : null });
    await q("INSERT INTO ax_events (kind, order_id, job_id, who, text) VALUES ('order',$1,$2,'sample',$3)", [o.id, jr.id, "Sample order " + no + " entered"]);
  }
  out.orders = orderNo; out.jobs = real.length;

  // unplanned orders, waiting to be drafted
  for (let i = 0; i < 6; i++) {
    const list = products.get(pick([...products.keys()]))!; const p = pick(list), metres = to50(between(800, 6000)), customer = pick(CUSTOMERS);
    const no = await nextDocNo("ORD", q, 5), due = addDays(today, int(5, 18));
    const o = (await q("INSERT INTO ax_orders (no, customer, po, due, source, created_by, created_at) VALUES ($1,$2,$3,$4,'back_office','sample',now() - interval '1 day') RETURNING id", [no, customer, "PO" + int(10000, 99999), due]))[0];
    const l = (await q("INSERT INTO ax_order_lines (order_id, line_no, product_code, product_name, dept, qty, unit) VALUES ($1,1,$2,$3,$4,$5,'m') RETURNING id", [o.id, p.code, p.name, p.dept, metres]))[0];
    const jno = await nextDocNo("JC", q, 4);
    await q("INSERT INTO ax_jobs (no, kind, order_id, line_id, product_code, product_name, customer, dept, machine, lane, heads, metres, produced_m, rate_mpm, rate_source, status, seq, due, piece_weight_gpm, created_by) VALUES ($1,'main',$2,$3,$4,$5,$6,$7,'',1,1,$8,0,$9,'default','queued',$10,$11,$12,'sample')", [jno, o.id, l.id, p.code, p.name, customer, p.dept, metres, p.rate, ++seq, due, p.gpm]);
    out.orders++; out.jobs++;
  }

  // ---------------------------------------------------------------- runs, output and stops
  const ran = real.filter((j) => j.runs.length);
  const liveStop = (j: Job) => j.stops.some((s) => s.to === null);
  await bulk(q, "ax_runs", ["job_id", "machine", "lane", "heads", "operator", "started_at", "ended_at", "metres", "end_kind"],
    runs.filter((r) => r.job.id).map((r) => [r.job.id, r.job.machine, 1, r.heads, r.operator, r.from, r.to, r.metres, r.to ? "finished" : ""]));
  const outputs = runs.filter((r) => r.job.id && r.metres > 0).map((r) => [r.job.id, r.job.machine, "metres", r.metres, r.operator, r.to ?? r.end]);
  await bulk(q, "ax_output", ["job_id", "machine", "kind", "metres", "operator", "at"], outputs);
  const reasonRows: any[] = await q("SELECT id, name, dept, off_standard FROM ax_reasons WHERE kind = 'stop' AND active ORDER BY dept DESC");
  const reasonFor = (name: string, dept: string) => reasonRows.find((x) => x.name === name && x.dept === dept) || reasonRows.find((x) => x.name === name && x.dept === "");
  const stopRows = ran.flatMap((j) => j.stops.map((s) => { const r = reasonFor(s.reason, j.dept); return { j, s, row: [j.machine, j.id, "machine", j.dept, r?.id ?? null, s.reason, !!(s.off || r?.off_standard), j.runs[0].operator, s.from, s.to] }; }));
  const stopIds = await bulk(q, "ax_stops", ["machine", "job_id", "scope", "dept", "reason_id", "reason", "off_standard", "operator", "started_at", "ended_at"], stopRows.map((x) => x.row));
  out.historyRuns = runs.length; out.stops = stopRows.length;

  // assignments for today: who is on which machine
  for (const m of busy) { const p = operatorOf.get(m.code); if (p) await q("INSERT INTO ax_assignments (day, shift, machine, operator, by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [today, "day", m.code, p.clock, MARK]); }

  // ---------------------------------------------------------------- breakdowns: every longer "Break down" stop, with its fault, plus the one still open
  const modes: any[] = await q("SELECT grp, name FROM ax_failure_modes WHERE active ORDER BY grp, sort");
  const grpOf = new Map(busy.map((m) => [m.code, m.grp]));
  const faultFor = (code: string) => { const g = modes.filter((x) => x.grp === grpOf.get(code)); const all = g.length ? g : modes.filter((x) => x.grp === ""); return bad.has(code) ? all[0]?.name || "Other" : pick(all)?.name || "Other"; };
  const broke: number[] = [];
  for (const [i, x] of stopRows.entries()) {
    if (x.s.reason !== "Break down") continue;
    const mins = x.s.to ? (x.s.to.getTime() - x.s.from.getTime()) / 60000 : 999; if (x.s.to && mins < (bad.has(x.j.machine) ? 45 : 110)) continue; // a short stop is not written up as a breakdown
    const open = !x.s.to, p = operatorOf.get(x.j.machine);
    const [b] = await q("INSERT INTO ax_breakdowns (machine, dept, stop_id, failure_mode, description, reported_by, fixed_by, started_at, ended_at, root_cause, action, cost, marked_down) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",
      [x.j.machine, x.j.dept, stopIds[i], open ? "Weft carrier fault" : faultFor(x.j.machine), open ? "Carrier broke, waiting for a part" : "", p?.name || MARK, open ? "" : "Workshop", x.s.from, x.s.to, open ? "" : pick(["Wear", "Dirt build-up", "Loose fitting", "Old part"]), open ? "" : "Replaced and tested", open ? null : int(0, 18) * 100, open]);
    broke.push(b.id);
  }
  if (down) await q("UPDATE ax_machines SET status = 'down' WHERE code = $1", [down]);
  out.breakdowns = broke.length;

  // ---------------------------------------------------------------- rejects and waste, as a believable share of what was made
  const rejects: unknown[][] = [], waste: unknown[][] = [];
  const share = new Map<number, { rejectKg: number; wasteKg: number }>();
  for (const j of ran) {
    const kg = (j.produced * j.product.gpm) / 1000; if (!(kg > 0.5)) continue;
    const rk = kg * (j.dept === "knitting" ? between(0.0025, 0.0065) : between(0.004, 0.011)), wk = kg * between(0.008, 0.016);
    let rsum = 0, wsum = 0;
    for (let k = 0, n = int(1, 4); k < n; k++) { const r = j.runs[int(0, j.runs.length - 1)], v = r1(rk / n); if (v < 0.1) continue; const at = new Date(r.from.getTime() + between(0.15, 0.85) * (r.end.getTime() - r.from.getTime())); rsum += v; rejects.push([j.id, j.orderId, j.lineId, j.product.code, j.machine, j.dept, "machine", v, Math.round((v * 1000) / j.product.gpm), pick(REJECTS), r.operator, at]); }
    for (let k = 0, n = int(1, 2); k < n; k++) { const r = j.runs[int(0, j.runs.length - 1)], v = r1(wk / n); if (v < 0.1) continue; const at = new Date(r.from.getTime() + between(0.1, 0.9) * (r.end.getTime() - r.from.getTime())); wsum += v; waste.push([j.dept, j.machine, j.id, pick(WASTE[j.dept] || WASTE[""]), v, r.operator, at, MARK]); }
    share.set(j.id!, { rejectKg: rsum, wasteKg: wsum });
  }
  await bulk(q, "ax_rejects", ["job_id", "order_id", "line_id", "product_code", "machine", "dept", "stage", "kg", "metres", "reason", "operator", "at"], rejects);
  const wasteIds = await bulk(q, "ax_waste", ["dept", "machine", "job_id", "category", "kg", "operator", "at", "note"], waste);
  out.rejects = rejects.length;

  // ---------------------------------------------------------------- raw material: a recipe for each product, then yarn issued to match what was made
  const all = [...products.values()].flat();
  const mats: any[] = await q("SELECT code, kind, min_qty, max_qty FROM ax_materials WHERE kind IN ('yarn','spandex','rubber') AND active ORDER BY md5(code || 'rm') LIMIT 14");
  const bomMade: string[] = [];
  const recipe = new Map<string, { code: string; per100: number }[]>();
  for (const [n, p] of all.entries()) {
    const k = 1 + Math.floor(R() * 2);
    const use = n === 0 ? [mats[0]] : [...mats].sort(() => R() - 0.5).slice(0, k);
    for (const m of use) { if ((await q("SELECT 1 FROM ax_bom WHERE product_code = $1 AND material_code = $2", [p.code, m.code])).length) continue; await q("INSERT INTO ax_bom (product_code, material_code, kg_per_100m) VALUES ($1,$2,$3)", [p.code, m.code, Math.round((p.gpm / 10 / use.length) * 1000) / 1000]); bomMade.push(p.code + "|" + m.code); }
    recipe.set(p.code, (await q("SELECT material_code AS code, kg_per_100m::float AS per100 FROM ax_bom WHERE product_code = $1", [p.code])) as any);
  }
  await setSetting("sampleBom", bomMade);
  // the yarn the machine waiting for it needs, and the job planned on it, run short
  const shortJob = ran.find((j) => j.machine === shortageMachine && j.status === "stopped") || ran.find((j) => j.machine === shortageMachine);
  const shortage: string = (shortJob && recipe.get(shortJob.product.code)?.[0]?.code) || mats[0]?.code || "";
  const issues: unknown[][] = [];
  const used = new Map<string, number>();
  const issue = (code: string, kg: number, j: Job, at: Date) => { const k = r2(kg); if (!(k > 0)) return; used.set(code, r2((used.get(code) || 0) + k)); issues.push([code, "issue", -k, j.id, j.orderId, j.machine, MARK, at, MARK]); };
  for (const j of ran) {
    const good = (j.produced * j.product.gpm) / 1000, s = share.get(j.id!) || { rejectKg: 0, wasteKg: 0 };
    const total = (good + s.rejectKg + s.wasteKg) * (1 + between(0.003, 0.011));
    const parts = recipe.get(j.product.code) || [], sum = parts.reduce((a, b) => a + b.per100, 0); if (!(sum > 0)) continue;
    const at = j.runs[0].from;
    for (const part of parts) issue(part.code, (total * part.per100) / sum, j, at);
  }
  // each material was received as one older lot that covers everything issued, and a newer one on the shelf
  const prices: Record<string, number> = {};
  const lotIds = new Map<string, number>();
  const spent = [...new Set([...used.keys(), shortage, ...mats.map((m) => m.code)])].filter(Boolean);
  const minBefore: any[] = [];
  for (const code of spent) {
    const total = used.get(code) || 0, daily = total / HISTORY_DAYS, short = code === shortage;
    const onHand = short ? 25 : Math.max(200, Math.round(daily * between(8, 20)));
    const receivedAt = new Date(now.getTime() - between(38, 55) * 86400e3);
    const lot = async (qtyIn: number, qty: number, when: Date) => { const label = await nextDocNo("RM", q, 6); const [l] = await q("INSERT INTO ax_mat_lots (material_code, lot, label, qty_in, qty, location, supplier, received_at, received_by) VALUES ($1,$2,$3,$4,$5,'Raw store','Sample supplier',$6,'sample') RETURNING id", [code, "L" + int(1000, 9999), label, qtyIn, qty, when]); await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, by, at, note) VALUES ($1,$2,'receive',$3,'sample',$4,'sample')", [code, l.id, qtyIn, when]); return l.id as number; };
    const first = r2(total + (short ? onHand : Math.round(onHand * 0.6)));
    const id = await lot(first || onHand, first ? r2(first - total) : onHand, receivedAt); lotIds.set(code, id);
    if (!short && first) await lot(Math.round(onHand * 0.4), Math.round(onHand * 0.4), new Date(now.getTime() - between(3, 15) * 86400e3));
    prices[code] = r2(between(48, 150));
  }
  for (const r of issues) r.splice(1, 0, lotIds.get(r[0] as string) ?? null);
  await bulk(q, "ax_mat_txns", ["material_code", "lot_id", "kind", "qty", "job_id", "order_id", "machine", "by", "at", "note"], issues);
  // minimum and maximum levels where none are set (put back when the sample is cleared)
  for (const [i, m] of mats.entries()) {
    const short = m.code === shortage; if (!(short || i % 2 === 0) || m.min_qty !== null) continue;
    minBefore.push({ code: m.code, max: m.max_qty });
    const daily = (used.get(m.code) || 0) / HISTORY_DAYS; const min = short ? Math.max(300, Math.round(daily * 4)) : Math.max(100, Math.round(daily * 3));
    await q("UPDATE ax_materials SET min_qty = $2, max_qty = $3 WHERE code = $1 AND min_qty IS NULL", [m.code, min, min * 5]);
  }
  await setSetting("sampleMin", minBefore);

  // ---------------------------------------------------------------- packing and despatch: every finished job is packed in full
  const units: unknown[][] = [];
  const unitOfJob: { j: Job; first: number; count: number }[] = [];
  const pack = async (j: Job, metres: number, packs: number, when: Date, status: string) => {
    const p = j.product, first = units.length;
    let left = metres; const size = Math.max(50, Math.round(metres / packs / 10) * 10);
    while (left > 0.05) { const mm = r1(left - size < size / 2 ? left : size); left = r1(left - mm); const label = await nextDocNo("AX", q, 6); units.push([label, "unit", p.code, p.name, p.packaging, mm, Math.round(mm * p.gpm + 45), 45, Math.round(mm * p.gpm), p.gpm, j.id, j.no, j.orderId, j.lineId, j.stock ? "STOCK" : j.orderNo, j.customer, j.machine, MARK, ctx.depts.get(p.dept)?.name + " packing", status, when]); }
    unitOfJob.push({ j, first, count: units.length - first });
  };
  const after = (d: Date | null, ms: number) => new Date(Math.min(now.getTime() - 10 * 60000, (d ?? now).getTime() + ms));
  const finished = done.filter((j) => j.id && j.produced > 0);
  for (const j of finished) await pack(j, j.produced, int(6, 12), after(j.endAt ?? null, 3 * 3600e3), j.stock ? "stock" : toDispatch.has(j) ? "dispatched" : "allocated");
  // some of the jobs still running have packs already, a few of them today
  for (const [i, j] of running.filter((x) => x.produced > 1000).slice(0, 8).entries()) await pack(j, r1(j.produced * between(0.2, 0.4)), int(3, 6), i < 3 ? after(now, -40 * 60000) : after(now, -30 * 3600e3), "allocated");
  const unitIds = await bulk(q, "ax_units", ["label", "kind", "product_code", "product_name", "packaging", "metres", "gross_g", "tare_g", "net_g", "piece_weight_gpm", "job_id", "job_no", "order_id", "line_id", "order_no", "customer", "machine", "packer", "location", "status", "packed_at"], units);
  out.units = unitIds.length;
  // one pack in the store waiting for its order (the quality sample puts a hold on it)
  const held = unitOfJob.find((x) => x.j.status === "done" && !x.j.stock && !toDispatch.has(x.j));
  if (held) await q("UPDATE ax_units SET status = 'stock' WHERE id = $1", [unitIds[held.first]]);
  let notes = 0;
  for (const x of unitOfJob) {
    const j = x.j; if (j.status !== "done" || !toDispatch.has(j)) continue;
    const ids = unitIds.slice(x.first, x.first + x.count);
    const left = after(j.endAt ?? null, between(16, 30) * 3600e3), dn = await nextDocNo("DN", q, 5); notes++;
    // due a few days after it left, except about one in twelve that left after its date
    const due = addDays(saDay(left), R() < 0.08 ? -int(1, 2) : int(1, 4));
    await q("UPDATE ax_orders SET due = $2 WHERE id = $1", [j.orderId, due]); await q("UPDATE ax_jobs SET due = $2 WHERE id = $1", [j.id, due]);
    const [d] = await q("INSERT INTO ax_dispatches (no, customer, order_id, courier, waybill, created_by, created_at) VALUES ($1,$2,$3,'Sample courier',$4,'sample',$5) RETURNING id", [dn, j.customer, j.orderId, "WB" + int(10000, 99999), left]);
    await q("UPDATE ax_units SET dispatch_id = $2 WHERE id = ANY($1::int[])", [ids, d.id]); await writeDispatchLines(q, d.id);
  }
  // Cape Town: a transfer from Durban stock, then two of the agent's own notes against it
  const stock = unitOfJob.filter((x) => x.j.stock);
  const sent: { code: string; m: number }[] = [];
  if (stock.length) {
    const ids = stock.flatMap((x) => unitIds.slice(x.first, x.first + Math.max(1, Math.ceil(x.count * 0.3))));
    const dn = await nextDocNo("DN", q, 5), when = new Date(now.getTime() - 9 * 86400e3);
    const [d] = await q("INSERT INTO ax_dispatches (no, customer, courier, created_by, created_at, kind, to_warehouse) VALUES ($1,'Cape Town','Sample courier','sample',$2,'transfer','capetown') RETURNING id", [dn, when]); notes++;
    await q("UPDATE ax_units SET status = 'transferred', dispatch_id = $2 WHERE id = ANY($1::int[])", [ids, d.id]); await writeDispatchLines(q, d.id);
    for (const l of await q("SELECT product_code, unit, sum(qty)::float AS qty FROM ax_dispatch_lines WHERE dispatch_id = $1 GROUP BY product_code, unit", [d.id])) {
      await addMove(q, { warehouse: "capetown", productCode: l.product_code, qty: l.qty, unit: l.unit, kind: "transfer_in", dispatchId: d.id, day: saDay(when), who: MARK });
      sent.push({ code: l.product_code, m: l.qty });
    }
    for (const [i, s] of sent.slice(0, 2).entries()) {
      const no = await nextDocNo("DN", q, 5), leftOn = addDays(today, -(6 - i * 3)), qty = to50(s.m * between(0.4, 0.6)) || 50, customer = CUSTOMERS[i * 2];
      const [a] = await q("INSERT INTO ax_dispatches (no, customer, note, created_by, created_at, mode, kind, warehouse, their_ref, left_on) VALUES ($1,$2,'Sample agent note','sample',$3,'delivery','agent','capetown',$4,$5) RETURNING id", [no, customer, new Date(d0(leftOn) + 11 * 3600e3), "CT-0" + (412 + i * 5), leftOn]); notes++;
      const p = all.find((x) => x.code === s.code)!;
      await q("INSERT INTO ax_dispatch_lines (dispatch_id, product_code, product_name, qty, unit) VALUES ($1,$2,$3,$4,'m')", [a.id, s.code, p.name, qty]);
      await addMove(q, { warehouse: "capetown", productCode: s.code, qty: -qty, unit: "m", kind: "despatch", dispatchId: a.id, day: leftOn, who: MARK });
    }
  }
  out.dispatches = notes;

  // make to stock for the products kept in stock, so the stock page has something to say
  const stockCodes = [...new Set(stock.map((x) => x.j.product.code))];
  for (const code of stockCodes) {
    const row = catalog.find((x) => x.code === code); if (!row) continue;
    if (!before.some((b) => b.code === code)) before.push({ code, gpm: row.piece_weight_gpm, rate: row.run_rate_mpm, price: row.price_per_m, source: row.rate_source, mts: row.make_to_stock, min: row.min_stock_m, max: row.max_stock_m });
    await q("UPDATE ax_products SET make_to_stock = TRUE, min_stock_m = 2000, max_stock_m = 20000 WHERE code = $1 AND NOT make_to_stock", [code]);
  }
  await setSetting("sampleProducts", before);

  // the set-up sheet of every job that has run was signed: at the changeover where there was one, else as it started
  await q("UPDATE ax_jobs SET setup_at = actual_start WHERE created_by = 'sample' AND actual_start IS NOT NULL", []);
  for (const s of switches) if (s.setup && s.to.id) await q("UPDATE ax_jobs SET setup_at = $2 WHERE id = $1", [s.to.id, s.setup]);
  for (const [code, person] of operatorOf) await q("UPDATE ax_jobs SET setup_by = $2 WHERE created_by = 'sample' AND machine = $1 AND setup_at IS NOT NULL", [code, person.clock]);

  // ---------------------------------------------------------------- changeovers
  let n = 0;
  for (const s of switches) {
    const cal = ctx.cal(s.dept), day = saDay(s.good ?? now), target = await targetFor(q, s.machine, s.dept, day);
    const split = s.good ? changeoverSplit({ from: s.ended, setupAt: s.setup, firstGoodAt: s.good }, cal) : null;
    const size = await sides(q, s.from.product.code, s.to.product.code);
    await q(`INSERT INTO ax_changeovers (machine, lane, heads, dept, from_job, to_job, from_product, to_product, size, ended_at, setup_at, first_good_at, waiting_min, setup_min, total_min, target_min, setter, reason, source)
      VALUES ($1,1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'sample')`, [s.machine, s.heads, s.dept, s.from.id, s.to.id, s.from.product.code, s.to.product.code, size, s.ended, s.setup, s.good,
      split?.waitingMin ?? null, split?.setupMin ?? null, split?.totalMin ?? null, target, s.good ? "Sample setter " + (1 + (n % 2)) : "", split && changeoverLate(split.totalMin, target) ? LATE_WHY[n % LATE_WHY.length] : ""]);
    n++;
  }
  out.changeovers = n;

  // who to look at for dates: the loader sets due dates once the plan has been worked out
  await setSetting("sampleDue", { down: real.find((j) => j.machine === down && j.status === "stopped")?.id ?? null, risk: running.filter((j) => j.dept !== "weaving").slice(3, 5).map((j) => j.id) });
  await setSetting("sampleFactory", { breakdowns: broke, waste: wasteIds, down });
  return { out, productCodes: all.map((p) => p.code), shortage };
}

/**
 * Due dates, set once the plan has been worked out from the sample jobs: most finish with days to spare, two are tight,
 * and one is late for a plain reason (its machine is down).
 */
export async function sampleDueDates(q: Q, R: Rng, down: number | null, risk: number[]): Promise<void> {
  const today = saToday();
  const rows = await q("SELECT j.id, j.order_id, j.status, j.planned_end FROM ax_jobs j JOIN ax_orders o ON o.id = j.order_id WHERE o.created_by = 'sample' AND NOT o.stock_order AND j.kind = 'main' AND j.status IN ('running','stopped','planned') AND j.planned_end IS NOT NULL");
  for (const r of rows) {
    const end = saDay(new Date(r.planned_end));
    let due = addDays(end, 4 + Math.floor(R() * 6));
    if (r.id === down) due = addDays(today, -1); else if (risk.includes(r.id)) due = addDays(end, 1);
    await q("UPDATE ax_jobs SET due = $2 WHERE id = $1", [r.id, due]);
    await q("UPDATE ax_orders SET due = $2 WHERE id = $1", [r.order_id, due]);
  }
}
