// What the tablet books: real times for saves that waited with no signal, head figures, impossible amounts and tapes across.
// Run against a throwaway API with sample data: AX_API=http://127.0.0.1:PORT node scripts/antex/check-tablet.mjs
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;
const op = "T Tester", run = Date.now().toString(36); let n = 0;

const [pa, pb] = (await get("/products?dept=knitting&limit=40")).rows.map((p) => p.code);
const freeMachine = async () => { const b = await get("/plan/board?dept=knitting"); const busy = new Set(b.jobs.filter((j) => j.status !== "done").map((j) => j.machine)); return b.machines.find((m) => m.kind === "production" && !busy.has(m.code) && m.status !== "down").code; };
async function job(product, qty) {
  const o = (await call("POST", "/orders", { customer: "Sample customer E", po: "TB" + run + ++n, due: "2027-06-30", lines: [{ productCode: product, qty }] })).j;
  const j = (await get("/orders/" + o.id)).jobs.find((x) => x.kind === "main"); const machine = await freeMachine();
  await call("POST", "/plan/jobs/" + j.id + "/assign", { machine });
  return { id: j.id, order: o.id, machine };
}
const produced = async (j) => (await get("/orders/" + j.order)).jobs.find((x) => x.id === j.id).producedM;
// a save that waited on the tablet: pressed `ago` minutes ago, sent now. The tablet's clock may be years out; only the gap counts.
const waited = (ago) => { const clock = Date.parse("2020-01-01T08:00:00Z"); return { at: clock - ago * 60000, deviceNow: clock }; };

const a = await job(pa, 5000);
await call("POST", "/floor/jobs/" + a.id + "/start", { operator: op, machine: a.machine, ...waited(120) });
const stop = await call("POST", "/floor/machines/" + a.machine + "/stop", { operator: op, reason: "Other", ...waited(40) });
const back = await call("POST", "/floor/stops/" + stop.j.id + "/resume", { operator: op, ...waited(10) });
check("a stop saved with no signal is as long as it really was", back.s === 200 && Math.abs(back.j.minutes - 30) <= 1, back.j.minutes + " min");
check("something saved two days ago is refused", (await call("POST", "/floor/jobs/" + a.id + "/output", { operator: op, metres: 10, ...waited(48 * 60) })).s === 400);
check("something from the future is refused", (await call("POST", "/floor/jobs/" + a.id + "/output", { operator: op, metres: 10, at: Date.now() + 3600000, deviceNow: Date.now() })).s === 400);

const heads = await call("POST", "/floor/jobs/" + a.id + "/output", { operator: op, heads: [{ lane: 1, metres: 30 }, { lane: 2, metres: 20 }] });
check("each head's metres are booked and add up", heads.s === 200 && (await produced(a)) === 50, (await produced(a)) + " m");
const silly = await call("POST", "/floor/jobs/" + a.id + "/output", { operator: op, metres: 999999 });
check("an impossible number is refused", silly.s === 400, silly.j.error);
const big = await call("POST", "/floor/jobs/" + a.id + "/output", { operator: op, metres: 1500 });
if (big.s === 409) check("a large number is asked about, and taken when confirmed", (await call("POST", "/floor/jobs/" + a.id + "/output", { operator: op, metres: 1500, confirm: true })).s === 200, big.j.message);
else check("a large number is asked about, and taken when confirmed", false, "answered " + big.s);

await call("PUT", "/products/" + pb, { tapesAcross: 8, pieceWeightGpm: 10 });
const t = await job(pb, 8000);
await call("POST", "/floor/jobs/" + t.id + "/start", { operator: op, machine: t.machine });
await call("POST", "/floor/jobs/" + t.id + "/output", { operator: op, metres: 100, machineMetres: true });
check("8 tapes across: 100 m of machine is 800 m made", (await produced(t)) === 800, (await produced(t)) + " m");
await call("POST", "/floor/jobs/" + t.id + "/finish", { operator: op, total: 200, machineMetres: true, confirm: true });
check("and the final reading is multiplied too", (await produced(t)) === 1600, (await produced(t)) + " m");
