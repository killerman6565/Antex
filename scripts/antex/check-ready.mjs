// "The app knows N% of what it needs": real products on a new order, none of their facts typed yet, then filled in one by one.
// AX_API=http://127.0.0.1:PORT node scripts/antex/check-ready.mjs   (a throwaway database: it clears the sample data)
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;

await call("POST", "/admin/sample/clear");
const empty = await get("/ready");
check("with nothing on order it cannot say", empty.pct === null && empty.products === 0, JSON.stringify([empty.pct, empty.products]));

const codes = (await get("/products?dept=knitting&limit=4")).rows.map((p) => p.code);
const made = await call("POST", "/orders", { customer: "Sample customer E", po: "READY-1", due: "2027-06-30", lines: codes.map((c, i) => ({ productCode: c, qty: 1000 * (i + 1) })) });
check("an order for real products is saved", made.s === 201, JSON.stringify(made.j).slice(0, 200));
const fact = (r, k) => r.facts.find((f) => f.key === k);
const a = await get("/ready");
check("it lists those products and nothing else", a.products === 4 && fact(a, "weight").missing.length === 4, a.products + " products");
check("it reads close to 0%", a.pct !== null && a.pct <= 10, a.pct + "%");
check("the busiest is first", fact(a, "weight").missing[0].code === codes[3], fact(a, "weight").missing.map((m) => m.code).join(", "));

const [p] = codes;
await call("PUT", "/products/" + encodeURIComponent(p), { pieceWeightGpm: 8.5 });
const b = await get("/ready");
check("a weight typed in moves it", b.pct > a.pct && fact(b, "weight").have === 1, a.pct + "% to " + b.pct + "%");
const sheet = await get("/products/" + encodeURIComponent(p));
await call("PUT", "/products/" + encodeURIComponent(p), { name: sheet.name, tapesAcross: 1, runRateMpm: null });
check("saving the whole product without changing tapes does not count as looked at", fact(await get("/ready"), "tapes").have === 0);
await call("PUT", "/products/" + encodeURIComponent(p), { tapesChecked: true });
check("\"1 is right\" counts", fact(await get("/ready"), "tapes").have === 1);
await call("PUT", "/products/" + encodeURIComponent(p), { runRateMpm: 4 });
check("a speed somebody typed counts and is no longer est.", fact(await get("/ready"), "speed").have === 1 && (await get("/products/" + encodeURIComponent(p))).rateSource === "confirmed");

const mat = (await get("/materials?limit=5")).rows?.[0]?.code;
const bom = await call("PUT", "/materials/recipes/" + encodeURIComponent(p), { lines: [{ code: mat, kgPer100m: 0.85 }] });
const c = await get("/ready");
check("a recipe counts, and the yarn with no price is listed once", bom.s === 200 && fact(c, "recipe").have === 1 && c.materials.length === 1 && c.materials[0].code === mat, JSON.stringify([bom.s, bom.j, c.materials]));
await call("PUT", "/costing/prices/" + encodeURIComponent(mat), { pricePerKg: 80 });
const d = await get("/ready");
check("a yarn price counts", fact(d, "yarnPrice").have === 1 && d.materials.length === 0 && d.pct > c.pct, c.pct + "% to " + d.pct + "%");

const home = await get("/home");
check("Home shows the same figure", home.ready.pct === d.pct && home.ready.products === 4, JSON.stringify(home.ready));
