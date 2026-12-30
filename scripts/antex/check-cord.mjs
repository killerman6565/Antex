// Made from another product: ordering laces raises the braided cord job too, linked and due first; a late cord turns the lace order amber and says why.
// AX_API=http://127.0.0.1:PORT AX_THROWAWAY=1 node scripts/antex/check-cord.mjs   (a throwaway database)
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;
const enc = encodeURIComponent;
const day = (add) => new Date(Date.now() + add * 86400000).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
const before = (d, n) => new Date(Date.parse(d + "T12:00:00Z") - n * 86400000).toISOString().slice(0, 10);

const sug = await get("/products/made-from-suggestions");
check("laces that look like a cord on the list are offered", Array.isArray(sug) && sug.length > 200, String(sug.length));
const [a, other] = [sug.find((x) => /145 ?cm/i.test(x.code)) || sug[0], sug.find((x) => x.from !== (sug.find((y) => /145 ?cm/i.test(y.code)) || sug[0]).from)];
const lace = a.code, cord = a.from;
check("the editor suggests the cord too", (await get("/products/" + enc(lace))).madeFromSuggestion === cord, cord);
check("nothing is made from itself", (await call("PUT", "/products/" + enc(lace), { madeFrom: lace })).s === 400);
check("nothing is made from a product that is not on the list", (await call("PUT", "/products/" + enc(lace), { madeFrom: "NOPE-1" })).s === 400);
check("linking the lace to its cord", (await call("PUT", "/products/" + enc(lace), { unit: "each", pieceLenCm: 145, madeFrom: cord.toLowerCase() })).s === 200 && (await get("/products/" + enc(lace))).madeFrom === cord);
check("one step back only", (await call("PUT", "/products/" + enc(cord), { madeFrom: other.from })).s === 400);
const mat = (await get("/materials?limit=5")).rows[0].code;
await call("PUT", "/materials/recipes/" + enc(cord), { lines: [{ code: mat, kgPer100m: 1 }] });

const due = day(120);
const made = await call("POST", "/orders", { customer: "Sample customer C", po: "CORD-" + Date.now(), due, lines: [{ productCode: lace, qty: 1000 }] });
const order = async (id) => get("/orders/" + id);
let o = await order(made.j.id); let line = o.lines[0];
const cordJob = o.jobs.find((j) => j.id === line.cord?.id), laceJob = o.jobs.find((j) => j.lineId === line.id);
check("ordering 1 000 laces raises the cord job", made.s === 201 && !!cordJob && line.cord.productCode === cord && cordJob.metres === 1450 && cordJob.lineId === null, JSON.stringify(line.cord));
check("the cord is due before the lace", line.cord.due === before(due, 2), line.cord.due);
const card = await get("/plan/jobs/" + laceJob.id + "/card"), cordCard = await get("/plan/jobs/" + cordJob.id + "/card");
check("both job cards name the other", card.cord?.id === cordJob.id && cordCard.cordFor?.id === laceJob.id && card.prep.every((p) => p.id !== cordJob.id), JSON.stringify([card.cord?.no, cordCard.cordFor?.no]));
const need = (await get("/materials/job/" + cordJob.id)).lines?.find((l) => l.code === mat)?.needKg;
check("the yarn is counted on the cord job", Math.abs(need - 14.5 * 1.05) < 0.02, String(need));
check("the order shows a cord step", o.steps.length === 6 && o.steps[0].key === "cord" && !o.steps[0].late, o.steps.map((s) => s.key).join());
check("nothing is amber while the cord is in time", line.cordWhy === "" && line.risk !== "late", line.risk);
const planned = await call("POST", "/plan/draft", { dept: cordCard.job.dept });
o = await order(made.j.id);
const cj = o.jobs.find((j) => j.id === cordJob.id), lj = o.jobs.find((j) => j.id === laceJob.id);
check("the plan starts the lace after its cord", planned.s === 200 && !!cj.plannedEnd && !!lj.plannedStart && Date.parse(lj.plannedStart) >= Date.parse(cj.plannedEnd), JSON.stringify([planned.s, cj.machine, cj.plannedEnd, lj.machine, lj.plannedStart]));
await call("POST", "/plan/discard", { dept: cordCard.job.dept });
await call("PUT", "/orders/lines/" + line.id, { qty: 1200 });
o = await order(made.j.id); line = o.lines[0];
check("a changed quantity moves the cord job with it", line.qty === 1740 && line.cord.metres === 1740, line.qty + " and " + line.cord.metres);
await call("PUT", "/orders/" + made.j.id, { due: day(150) });
check("a moved due date moves the cord date", (await order(made.j.id)).lines[0].cord.due === before(day(150), 2));

// due tomorrow: the cord was needed yesterday, the lace date itself has not passed
const soon = await call("POST", "/orders", { customer: "Sample customer C", po: "CORD-LATE-" + Date.now(), due: day(1), lines: [{ productCode: lace, qty: 500 }] });
const s = await order(soon.j.id);
check("a late cord turns the lace order amber and says why", s.lines[0].risk === "at_risk" && s.risk === "at_risk" && s.lines[0].cordWhy.includes(s.lines[0].cord.no), s.risk + ": " + s.lines[0].cordWhy);
check("and the cord step says it is late", s.steps[0].key === "cord" && s.steps[0].late && /Needed by/.test(s.steps[0].why), JSON.stringify(s.steps[0]));
const listed = (await get("/orders?status=open&limit=500&lateStep=cord")).some?.((x) => x.id === soon.j.id);
check("the list can be filtered to orders held by their cord", listed === true, String(listed));

await call("PUT", "/orders/lines/" + s.lines[0].id, { cancelled: true });
const gone = await order(soon.j.id);
check("cancelling the lace cancels its cord", gone.jobs.length === 0 || gone.jobs.every((j) => j.status === "cancelled"), JSON.stringify(gone.jobs.map((j) => [j.no, j.status])));
await call("PUT", "/orders/" + made.j.id, { cancel: true });
check("cancelling the order cancels both", (await order(made.j.id)).jobs.length === 0);

const paste = await call("POST", "/imports/preview", { text: "code\tmade from\n" + other.code + "\t" + other.from });
check("a pasted list can link them too", paste.s === 200 && paste.j.changes.length === 1 && !paste.j.problems.length, JSON.stringify(paste.j).slice(0, 200));
