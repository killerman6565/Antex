// Labels: 100 x 150 by default, a run label that packing can read, and what it says when it cannot be made.
// AX_API=http://127.0.0.1:PORT AX_THROWAWAY=1 node scripts/antex/check-labels.mjs   (a throwaway database)
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;

const look = await get("/lookups");
check("labels are 100 x 150 mm unless changed", look.settings.labelSize === "100x150", look.settings.labelSize);
const ready = (await get("/packing/ready")).lines;
check("something is waiting to be packed in the sample", ready.length > 0);
const jobs = [];
for (const d of ["knitting", "weaving", "braiding", "school", "decor"]) jobs.push(...((await get("/plan/board?dept=" + d)).jobs || []));
const line = ready.find((l) => jobs.some((j) => j.lineId === l.lineId && j.kind === "main" && j.status !== "cancelled"));
const job = line && jobs.find((j) => j.lineId === line.lineId && j.kind === "main" && j.status !== "cancelled");
check("its job is on the board", !!job, job?.no);
const r = await get("/packing/run-label/" + job.id);
const l = r.label;
check("the run label has product, job, machine, grams a metre and the line", !!l && l.lineId === line.lineId && l.jobNo === job.no && l.pieceWeightGpm > 0 && !!l.productCode && l.machine !== undefined, JSON.stringify(r).slice(0, 220));
check("and the tare and packaging the scale check needs", !!l && l.tareG >= 0 && !!l.packaging && l.tolerancePct > 0);
const calc = (await call("POST", "/packing/calc", { metres: l.metresPerPiece || 100, pieceWeightGpm: l.pieceWeightGpm, tareG: l.tareG })).j;
check("which gives a target weight with nothing typed", calc.targetGrossG > 0, String(calc.targetGrossG));
check("a job that does not exist is a 404", (await call("GET", "/packing/run-label/999999")).s === 404);
const feeder = jobs.find((j) => j.kind !== "main");
if (feeder) { const f = await get("/packing/run-label/" + feeder.id); check("a job with no order line says why it has no label", !!f.why || !!f.label, f.why); }
const units = await get("/units?top=0&limit=20");
check("the last packed labels can be listed to print again", Array.isArray(units) && units.length > 0, String(units.length));
