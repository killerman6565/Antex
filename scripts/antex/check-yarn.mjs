// Yarn balance: issued less returned = good product packed + rejects + waste + not explained, through the real screens' routes.
// Run against a throwaway API with sample data: AX_API=http://127.0.0.1:PORT node scripts/antex/check-yarn.mjs
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;
const op = "T Tester", run = Date.now().toString(36); let n = 0;

const pk = (await get("/lookups")).packaging.find((x) => !x.canHold).key;
const product = (await get("/products?dept=knitting&limit=60")).rows.map((p) => p.code).at(-1);
await call("PUT", "/products/" + encodeURIComponent(product), { pieceWeightGpm: 10 });
const code = "CHECK-" + run;
await call("POST", "/materials", { code, name: "Sample yarn " + run });
await call("POST", "/materials/receive", { code, qty: 500, pricePerKg: 50 });

async function job(metres) {
  const o = (await call("POST", "/orders", { customer: "Sample customer E", po: "YB" + run + ++n, due: "2027-06-30", lines: [{ productCode: product, qty: metres }] })).j;
  const d = await get("/orders/" + o.id); const line = d.lines[0]; const j = d.jobs.find((x) => x.kind === "main");
  const board = await get("/plan/board?dept=knitting"); const busy = new Set(board.jobs.filter((x) => x.status !== "done").map((x) => x.machine));
  const machine = board.machines.find((m) => m.kind === "production" && !busy.has(m.code) && m.status !== "down").code;
  await call("POST", "/plan/jobs/" + j.id + "/assign", { machine }); await call("POST", "/floor/jobs/" + j.id + "/start", { operator: op, machine });
  return { order: o, line: line.id, id: j.id, machine };
}

const a = await job(8700);
const issued = await call("POST", "/materials/issue", { code, qty: 100, jobId: a.id });
check("100 kg is issued to the job", issued.s === 200, JSON.stringify(issued.j).slice(0, 120));
await call("POST", "/floor/jobs/" + a.id + "/output", { operator: op, metres: 8700, confirm: true });
const packed = await call("POST", "/packing/units", { lineId: a.line, packaging: pk, metres: 8500, packer: op, force: true, confirm: true });
check("8 500 m (85 kg) is packed", packed.s === 200 || packed.s === 201, JSON.stringify(packed.j).slice(0, 120));
await call("POST", "/floor/rejects", { operator: op, jobId: a.id, kg: 2, reason: "Holes" });
await call("POST", "/floor/waste", { operator: op, jobId: a.id, dept: "knitting", category: "Yarn", kg: 1 });
const lots = (await get("/floor/jobs/" + a.id + "/yarn")).lots;
check("the tablet lists what was issued to the job", lots.length === 1 && lots[0].issuedKg === 100, JSON.stringify(lots));
const tooMuch = await call("POST", "/floor/jobs/" + a.id + "/finish", { operator: op, total: 8700, confirm: true, returns: [{ lotId: lots[0].lotId, kg: 101 }] });
check("more cannot come back than was issued", tooMuch.s === 400, JSON.stringify(tooMuch.j));
check("and the job is still open after the refusal", (await get("/floor/jobs/" + a.id + "/yarn")).lots[0].issuedKg === 100 && (await get("/orders/" + a.order.id)).jobs.find((x) => x.id === a.id).status !== "done");
const fin = await call("POST", "/floor/jobs/" + a.id + "/finish", { operator: op, total: 8700, confirm: true, returns: [{ lotId: lots[0].lotId, kg: 10 }] });
check("the job finishes and 10 kg comes back", fin.s === 200, JSON.stringify(fin.j));

const report = await get("/reports/waste");
const line = report.lines.find((x) => x.lineId === a.line);
check("the line is judged", !!line, "lines " + report.lines.length + ", waiting " + report.waiting.length);
check("90 kg net issued, 85 good, 2 rejected, 1 waste", line && line.netKg === 90 && line.goodKg === 85 && line.rejectKg === 2 && line.wasteKg === 1, JSON.stringify(line));
check("2 kg not explained and 5.6% waste", line && line.unexplainedKg === 2 && line.pct === 5.6, line && line.unexplainedKg + " kg, " + line.pct + "%");
check("in rand: 5 kg at R50", line && line.cost === 250, line && String(line.cost));
check("the material table shows the yarn", report.materials.some((m) => m.code === code && m.netKg === 90 && m.unexplainedKg === 2));
check("by department adds up", report.byDept.some((d) => d.dept === "knitting" && d.netKg >= 90));
check("no percent below nought anywhere", [report.pct, ...report.byDept.map((d) => d.pct), ...report.lines.map((x) => x.pct)].every((x) => x === null || x >= 0));

const b = await job(1000);
await call("POST", "/materials/issue", { code, qty: 12, jobId: b.id });
await call("POST", "/floor/jobs/" + b.id + "/output", { operator: op, metres: 1000, confirm: true });
await call("POST", "/floor/jobs/" + b.id + "/finish", { operator: op, total: 1000, confirm: true });
const after = await get("/reports/waste");
check("a finished line that is not packed yet is listed apart, not counted as lost yarn", !after.lines.some((x) => x.lineId === b.line) && after.waiting.some((x) => x.orderNo === b.order.no));
await call("POST", "/packing/units", { lineId: b.line, packaging: pk, metres: 1000, packer: op, force: true, confirm: true });
const c = (await get("/reports/waste")).lines.find((x) => x.lineId === b.line);
check("once packed it is judged: 12 kg issued, 10 kg packed, 2 kg not explained", c && c.unexplainedKg === 2 && c.pct === 16.7, JSON.stringify(c && [c.unexplainedKg, c.pct]));

// one lot to a job: a second shade on the same job is asked about first
const dye = "CHECK-DYE-" + run;
await call("POST", "/materials", { code: dye, name: "Sample shade yarn " + run });
await call("POST", "/materials/receive", { code: dye, qty: 20, dyeLot: "S1", pricePerKg: 50 });
await call("POST", "/materials/receive", { code: dye, qty: 20, dyeLot: "S2", pricePerKg: 50 });
const d = await job(500);
const first = await call("POST", "/materials/issue", { code: dye, qty: 15, jobId: d.id });
check("one dye lot to a job asks nothing", first.s === 200, JSON.stringify(first.j));
const same = await call("POST", "/materials/issue", { code: dye, qty: 3, jobId: d.id });
check("more of the same dye lot asks nothing", same.s === 200, JSON.stringify(same.j));
const second = await call("POST", "/materials/issue", { code: dye, qty: 6, jobId: d.id });
check("a second dye lot is asked about, and nothing is taken", second.s === 409 && second.j.needsConfirm && /already has dye lot S1.*adds dye lot S2/.test(second.j.message), JSON.stringify(second.j));
const left = (await get("/materials/" + dye)).lots.reduce((s, l) => s + l.qty, 0);
check("the stock is as it was before the question", left === 22, String(left));
const anyway = await call("POST", "/materials/issue", { code: dye, qty: 6, jobId: d.id, confirm: true });
check("issued once the person says yes", anyway.s === 200, JSON.stringify(anyway.j));
