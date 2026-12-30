// The changeover clock: it starts when a job is finished and the next one is planned on that machine, splits into waiting and
// setting up, asks why when it runs long, links a "Changeover" stop, and adds nothing to lost time.
// AX_THROWAWAY=1 AX_API=http://127.0.0.1:PORT DATABASE_URL=... node scripts/antex/check-changeover.mjs
import { createRequire } from "node:module";
if (process.env.AX_THROWAWAY !== "1") { console.error("Set AX_THROWAWAY=1 to say this database may be written to."); process.exit(2); }
const pg = createRequire(new URL("../../artifacts/api-server/package.json", import.meta.url))("pg");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;
const run = Date.now().toString(36), op = "T Tester", now = Date.now();
const ago = (min) => ({ at: now - min * 60e3, deviceNow: now });
const near = (a, b) => a !== null && Math.abs(a - b) <= 1;

// working time round the clock for this run, so minutes are the same at any hour
await call("PUT", "/departments/knitting", { shifts: [{ start: "00:00", end: "23:59", breakMin: 0, days: [1, 2, 3, 4, 5, 6, 7] }] });
// a machine with nothing planned on it, with its sample history taken away (this is a throwaway database)
const m = (await db.query("SELECT code FROM ax_machines m WHERE dept = 'knitting' AND kind = 'production' AND active AND status <> 'down' AND NOT EXISTS (SELECT 1 FROM ax_jobs j WHERE j.machine = m.code AND j.status NOT IN ('done','cancelled')) ORDER BY sort LIMIT 1")).rows[0].code;
await db.query("DELETE FROM ax_runs WHERE machine = $1", [m]); await db.query("DELETE FROM ax_changeovers WHERE machine = $1", [m]); await db.query("DELETE FROM ax_stops WHERE machine = $1", [m]);
const codes = (await get("/products?dept=knitting&limit=60")).rows.map((p) => p.code);
const [p1, p2] = [codes.at(-7), codes.at(-8)];
const job = async (code) => {
  const o = (await call("POST", "/orders", { customer: "Sample customer E", po: "CH" + run + Math.random().toString(36).slice(2, 6), due: "2027-06-30", lines: [{ productCode: code, qty: 1000 }] })).j;
  const id = (await get("/orders/" + o.id)).jobs.find((j) => j.kind === "main").id;
  return id;
};
const place = (id) => call("POST", "/plan/jobs/" + id + "/assign", { machine: m });
const mine = async () => (await get("/reports/changeovers")).list.filter((x) => x.machine === m);
const tile = async () => (await get("/floor/machines/" + m)).changeover;
const lost = async () => (await get("/reports/lost-time")).totalMin;

await call("PUT", "/targets", { kind: "changeover_min", scope: "dept", key: "knitting", value: 40 });
const a = await job(p1); await place(a);
await call("POST", "/floor/jobs/" + a + "/start", { operator: op, machine: m, ...ago(200) });
await call("POST", "/floor/jobs/" + a + "/output", { operator: op, metres: 100, ...ago(150) });
check("the first job on a machine is not a changeover", !(await tile()), JSON.stringify(await tile()));

const b = await job(p2); await place(b);
const reasons = (await get("/lookups")).reasons;
const stopReason = reasons.find((r) => r.kind === "stop" && r.name === "Changeover");
const stopped = await call("POST", "/floor/machines/" + m + "/stop", { operator: op, reasonId: stopReason.id, ...ago(75) });
await call("POST", "/floor/stops/" + stopped.j.id + "/resume", { operator: op, ...ago(70) });
const fin = await call("POST", "/floor/jobs/" + a + "/finish", { operator: op, ...ago(65) });
check("the job is finished", fin.s === 200, JSON.stringify(fin.j));
const t1 = await tile();
check("the clock is running towards the next job", t1 && t1.going && t1.toJob === b, JSON.stringify(t1));
check("it started at the Changeover stop, not twice", t1 && near(t1.minutes, 75), String(t1 && t1.minutes));
check("running long asks why", t1 && t1.late && t1.target === 40, JSON.stringify(t1));
const wall = async () => (await get("/tv?dept=knitting")).machines.find((x) => x.code === m);
let w1 = await wall();
check("the wall screen shows it running over, in red", w1.changeover && w1.changeover.over && w1.changeover.target === 40 && near(w1.changeover.minutes, 75) && w1.colour === "red", JSON.stringify([w1.colour, w1.why, w1.changeover]));
await call("PUT", "/targets", { kind: "changeover_min", scope: "dept", key: "knitting", value: 70 });
w1 = await wall();
check("its limit comes from Targets: 75 against 70 is amber, not yet half as long again", w1.changeover?.over && w1.colour === "amber", JSON.stringify([w1.colour, w1.changeover]));
await call("PUT", "/targets", { kind: "changeover_min", scope: "dept", key: "knitting", value: 90 });
w1 = await wall();
check("inside the target it is not called over", w1.changeover && !w1.changeover.over && w1.colour === "amber", JSON.stringify([w1.colour, w1.changeover]));
await call("PUT", "/targets", { kind: "changeover_min", scope: "dept", key: "knitting", value: 40 });
const why = reasons.filter((r) => r.kind === "changeover");
check("there are five reasons to choose from", why.length === 5, String(why.length));
check("a reason is kept", (await call("POST", "/floor/changeovers/" + t1.id + "/reason", { reasonId: why[0].id })).s === 200);

const lostBefore = await lost();
await call("POST", "/floor/jobs/" + b + "/setup-start", { operator: op, ...ago(45) });
await call("POST", "/floor/jobs/" + b + "/start", { operator: op, machine: m, ...ago(20) });
await call("POST", "/floor/jobs/" + b + "/output", { operator: op, metres: 50, ...ago(0) });
const list = await mine(), one = list[0];
check("it closed at the first metres", list.length === 1 && one.to === p2 && !(await tile()), JSON.stringify(list));
check("waiting 30 and setting up 45 minutes", one && near(one.waiting, 30) && near(one.setup, 45) && near(one.total, 75), one && one.waiting + " + " + one.setup + " = " + one.total);
check("lost time did not go up", (await lost()) === lostBefore, lostBefore + " and " + (await lost()));
check("the reason is on the report", one && one.reason === why[0].name, one && one.reason);
await call("POST", "/floor/jobs/" + b + "/output", { operator: op, metres: 50, ...ago(0) });
check("booking again does not time a second one", (await mine()).length === 1);

// with nothing planned next there is no changeover, until there is something to change to
await call("POST", "/floor/jobs/" + b + "/finish", { operator: op });
check("no next job: no clock", !(await tile()));
const c = await job(p2); await place(c);
await call("POST", "/floor/jobs/" + c + "/setup-start", { operator: op });
const t2 = await tile();
check("the same product again is a restart, and only timed from when it could start", t2 && t2.restart && t2.minutes <= 2 && !t2.late, JSON.stringify(t2));
await call("POST", "/floor/jobs/" + c + "/setup", { operator: op, values: {} });
const rep = await get("/reports/changeovers");
check("signing the set-up closes it", !(await tile()) && rep.list.filter((x) => x.machine === m).length === 2);
check("restarts are left out of the averages", rep.total.restarts >= 1 && rep.byMachine.find((x) => x.key === m).n === 1, JSON.stringify(rep.byMachine.find((x) => x.key === m)));
check("Home has this week's figure", (await get("/reports/home")).changeovers.n >= 1);
check("the board draws it", (await get("/plan/board?dept=knitting")).changeovers.some((x) => x.machine === m));

// after three of a size that really took 40 minutes, the next one like it is planned with 40
await db.query("DELETE FROM ax_changeovers");
const [fam] = (await db.query("SELECT family, width_mm FROM ax_products WHERE code = $1", [p1])).rows;
const like = (await db.query("SELECT code FROM ax_products WHERE dept = 'knitting' AND code <> $1 AND family IS DISTINCT FROM $2 ORDER BY code LIMIT 1", [p1, fam.family])).rows[0].code; // a big change from p1
await call("POST", "/floor/jobs/" + c + "/finish", { operator: op });
const d1 = await job(p1), d2 = await job(like); await place(d1); await place(d2);
const planned = async () => (await get("/plan/jobs/" + d2 + "/changeover"));
const before = await planned();
check("with no history the usual figure is used", before && before.from === "usual" && before.size === "big", JSON.stringify(before));
for (const min of [40, 40, 40]) await db.query("INSERT INTO ax_changeovers (machine, dept, size, ended_at, first_good_at, total_min) VALUES ($1, 'knitting', 'big', now() - interval '2 days', now() - interval '2 days', $2)", [m, min]);
const after = await planned();
check("after three of 40 minutes the next is planned with 40", after && after.from === "history" && after.minutes === 40 && after.n === 3, JSON.stringify(after));
await call("POST", "/plan/jobs/" + d2 + "/move", { dir: "up" }); await call("POST", "/plan/jobs/" + d2 + "/move", { dir: "down" });
const jobs = (await get("/plan/board?dept=knitting")).jobs; const [x1, x2] = [d1, d2].map((id) => jobs.find((j) => j.id === id));
const gap = Math.round((new Date(x2.plannedStart) - new Date(x1.plannedEnd)) / 60000);
check("and the board leaves that gap between the two jobs", Math.abs(gap - 40) <= 1, gap + " min"); // a minute can be the midnight gap of the test shift

// "run this one first": the same product twice with another between is one changeover too many
const spare = async () => (await db.query("SELECT code FROM ax_machines m WHERE dept = 'knitting' AND kind = 'production' AND active AND status <> 'down' AND NOT EXISTS (SELECT 1 FROM ax_jobs j WHERE j.machine = m.code AND j.status NOT IN ('done','cancelled')) ORDER BY code LIMIT 1")).rows[0].code;
const queueUp = async (machine, list) => { const ids = []; for (const [code, metres] of list) { const o = (await call("POST", "/orders", { customer: "Sample customer E", po: "SW" + run + Math.random().toString(36).slice(2, 6), due: "2027-06-30", lines: [{ productCode: code, qty: metres }] })).j; const id = (await get("/orders/" + o.id)).jobs.find((j) => j.kind === "main").id; await call("POST", "/plan/jobs/" + id + "/assign", { machine }); ids.push(id); } return ids; };
const hintFor = async (machine) => (await get("/plan/swaps?dept=knitting")).hints.find((h) => h.machine === machine);
const m1 = await spare(), q1 = await queueUp(m1, [[p1, 1000], [p2, 1000], [p1, 1000]]);
const h1 = await hintFor(m1);
check("two runs of one product with another between: swap the last two", h1 && h1.first.id === q1[1] && h1.second.id === q1[2] && h1.savedMin >= 30, JSON.stringify(h1));
const seqs = (await get("/plan/board?dept=knitting")).jobs.filter((j) => q1.includes(j.id)).map((j) => j.id + ":" + j.seq).sort().join();
await hintFor(m1);
check("and asking moves nothing", seqs === (await get("/plan/board?dept=knitting")).jobs.filter((j) => q1.includes(j.id)).map((j) => j.id + ":" + j.seq).sort().join(), seqs);
// the same, but every job has to leave on the day it now would, and the last two are long, so whatever jumps the queue makes something late
const m2 = await spare(), q2 = await queueUp(m2, [[p1, 1000], [p2, 900000], [p1, 900000]]);
await db.query("UPDATE ax_jobs SET due = ((planned_end AT TIME ZONE 'Africa/Johannesburg')::date + 1) WHERE id = ANY($1::int[])", [q2]);
check("no suggestion when it would make a job late", !(await hintFor(m2)), JSON.stringify(await hintFor(m2)));
await db.end();
