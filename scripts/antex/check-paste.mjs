// Paste from Excel: 200 lines with 3 bad ones named, look before saving, decimal commas and spaces, and undo puts everything back.
// AX_API=http://127.0.0.1:PORT AX_THROWAWAY=1 node scripts/antex/check-paste.mjs   (a throwaway database)
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;
const enc = encodeURIComponent;

const rows = (await get("/products?dept=weaving&limit=197")).rows;
const codes = rows.map((p) => p.code);
check("there are 197 real products to paste", codes.length === 197, String(codes.length));
const mat = (await get("/materials?limit=5")).rows[0].code;
const heads = "Code\tGrams a metre\tSpeed\tTapes\tPrice\tColour";
const good = codes.map((c, i) => c + "\t7,8\t" + (i % 2 ? "3.5" : "1 000") + "\t1\t2,5\tred");
const text = [heads, ...good, "NOPE-1\t7\t\t\t\t", codes[0] + "\tabout seven\t\t\t\t", codes[1] + "\t\t\t900\t\t"].join("\n");

const before = await get("/products/" + enc(codes[0]));
const look = (await call("POST", "/imports/preview", { text })).j;
check("preview names the 3 bad lines", look.problemCount === 3 && look.problems.map((p) => p.line).join() === "199,200,201", JSON.stringify(look.problems?.map((p) => p.line)));
check("preview counts the good changes and what it did not use", look.total === 197 * 4 && look.lines === 200 && look.ignored.join() === "Colour", JSON.stringify([look.total, look.lines, look.ignored]));
check("nothing is saved by looking", (await get("/products/" + enc(codes[0]))).pieceWeightGpm === before.pieceWeightGpm);

const saved = (await call("POST", "/imports", { text })).j;
const after = await get("/products/" + enc(codes[0])), second = await get("/products/" + enc(codes[1]));
check("saved, decimal commas and spaced thousands read right", saved.changed === 197 * 4 && saved.leftOut === 3 && after.pieceWeightGpm === 7.8 && after.runRateMpm === 1000 && second.runRateMpm === 3.5 && after.pricePerM === 2.5, JSON.stringify([saved, after.pieceWeightGpm, after.runRateMpm]));
check("a pasted speed is theirs, not est.", after.rateSource === "confirmed", after.rateSource);
check("the same paste again has nothing to change", (await call("POST", "/imports", { text })).s === 400);

// one value changed by hand afterwards is left alone by the undo
await call("PUT", "/products/" + enc(codes[2]), { pieceWeightGpm: 9 });
const last = (await get("/imports/last"));
const back = (await call("POST", "/imports/" + last.id + "/undo", {})).j;
const u = await get("/products/" + enc(codes[0])), kept = await get("/products/" + enc(codes[2]));
check("undo puts everything back", u.pieceWeightGpm === before.pieceWeightGpm && u.runRateMpm === before.runRateMpm && u.pricePerM === before.pricePerM && u.rateSource === before.rateSource, JSON.stringify([u.pieceWeightGpm, u.runRateMpm, u.rateSource]));
check("but leaves what was changed since", kept.pieceWeightGpm === 9 && back.kept.length === 1 && back.back === 197 * 4 - 1, JSON.stringify([back.back, back.kept]));
check("nothing left to undo", (await get("/imports/last")) === null && (await call("POST", "/imports/" + last.id + "/undo", {})).s === 400);

// recipes and yarn prices go the same way
const yarn = "code\tmaterial\tkg per 100 m\n" + codes[3] + "\t" + mat + "\t0,85";
const p = (await call("POST", "/imports", { text: yarn })).j;
await call("POST", "/imports", { text: "material\tprice per kg\n" + mat + "\tR 80,00" });
const price = async () => (await get("/materials/recipes/" + enc(codes[3]))).lines[0]?.pricePerKg ?? null;
check("a recipe line and a yarn price are pasted", p.changed === 1 && (await price()) === 80, String(await price()));
await call("POST", "/imports/" + (await get("/imports/last")).id + "/undo", {});
const lines = (await get("/materials/recipes/" + enc(codes[3]))).lines;
check("undo takes the price back, then the recipe", lines.length === 1 && lines[0].pricePerKg !== 80);
await call("POST", "/imports/" + (await get("/imports/last")).id + "/undo", {});
check("and the recipe line is gone", (await get("/materials/recipes/" + enc(codes[3]))).lines.length === 0);

const bulk = (await call("POST", "/products/bulk", { codes: [codes[0], "NOPE-2"], field: "boxQty", value: 100 })).j;
check("a bulk change reports what really changed", bulk.updated === 1 && bulk.asked === 2, JSON.stringify(bulk));
