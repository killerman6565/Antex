// Sage codes: their list is matched to ours, a person accepts, nothing is guessed, the rest are listed. Prints counts only, never a customer name.
// AX_API=http://127.0.0.1:PORT AX_THROWAWAY=1 node scripts/antex/check-sage.mjs   (a throwaway database)
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;

const all = (await call("GET", "/sage/unmatched?kind=customers")).j;
check("every customer starts without a Sage code", all.length > 400, String(all.length));
// their list as Sage might hold it: capitals, legal endings, a slip of the finger in some, and a few of ours missing altogether
const theirs = all.map((c, i) => {
  if (i % 50 === 49) return null; // not in Sage
  let n = c.name.toUpperCase();
  if (i % 3 === 0) n += " (PTY) LTD";
  if (i % 10 === 7 && n.length > 10) n = n.slice(0, 4) + n.slice(5); // one letter left out
  return { code: "S" + String(i).padStart(4, "0"), name: n };
}).filter(Boolean);
const text = "Code\tName\n" + theirs.map((t) => t.code + "\t" + t.name).join("\n") + "\nZZ999\tA company we do not have";
const t0 = Date.now();
const look = (await call("POST", "/sage/match", { kind: "customers", text })).j;
const ms = Date.now() - t0;
const by = (how) => look.matches.filter((m) => m.how === how).length;
check("most are matched by name, and the slips are offered for a person to check", by("exact") > all.length * 0.8 && by("close") > 10, "exact " + by("exact") + ", alike " + by("close") + " of " + all.length + " in " + ms + " ms");
const right = look.matches.filter((m) => theirs.find((t) => t.code === m.sageCode) && Number(m.sageCode.slice(1)) === all.findIndex((c) => c.key === m.key)).length;
check("the suggestions point at the right line", right >= look.matches.length * 0.98, right + " of " + look.matches.length);
check("those with no match are listed", look.unmatched.length > 0 && look.unmatched.length < all.length * 0.1, String(look.unmatched.length));
check("their lines we did not use are listed", look.unused.some((u) => u.code === "ZZ999"), String(look.unusedCount));
check("looking saves nothing", (await get("/sage/unmatched?kind=customers")).length === all.length);
const accept = look.matches.map((m) => ({ key: m.key, sageCode: m.sageCode }));
const saved = await call("POST", "/sage/accept", { kind: "customers", pairs: accept });
check("a person accepts them in one go", saved.s === 200 && saved.j.saved === accept.length, JSON.stringify(saved.j));
check("the list left to chase is what did not match", (await get("/sage/unmatched?kind=customers")).length === all.length - accept.length);
const again = (await call("POST", "/sage/match", { kind: "customers", text })).j;
check("matching again offers only what is left", again.already === accept.length && again.matches.every((m) => !accept.some((a) => a.key === m.key)), String(again.matches.length));
const two = (await get("/sage/unmatched?kind=customers")).slice(0, 2);
check("one Sage code cannot go on two customers", (await call("POST", "/sage/accept", { kind: "customers", pairs: [{ key: two[0].key, sageCode: "X1" }, { key: two[1].key, sageCode: "x1" }] })).s === 400);
check("nor take one already in use", (await call("POST", "/sage/accept", { kind: "customers", pairs: [{ key: two[0].key, sageCode: accept[0].sageCode }] })).s === 400);
const prods = await get("/sage/unmatched?kind=products");
const p = prods.slice(0, 40);
const plook = (await call("POST", "/sage/match", { kind: "products", text: "Item Code,Description\n" + p.map((x) => x.key + ',"' + String(x.name).replace(/"/g, '""') + '"').join("\n") })).j;
check("products match by their code", plook.matches.length === p.length && plook.matches.every((m) => m.how === "code"), plook.matches.length + " of " + p.length);
check("saved on the product", (await call("POST", "/sage/accept", { kind: "products", pairs: plook.matches.slice(0, 1).map((m) => ({ key: m.key, sageCode: m.sageCode })) })).s === 200 && (await get("/products/" + encodeURIComponent(plook.matches[0].key))).sageCode === plook.matches[0].sageCode);
const log = (await get("/admin/audit?kind=settings")).rows || [];
check("and recorded in the history", log.some((r) => /^Sage codes: \d+ customers matched/.test(r.text)));
