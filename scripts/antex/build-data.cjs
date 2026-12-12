// Builds data/antex/*.json from the Fusion exports (Export_Products, Export_ClientsContacts, Export_Checklists xlsx, Export_Workers text).
// One-off tool: the JSON it writes is committed, so the app never needs the exports. Contact names, phones and emails are NOT kept; only client names.
// Usage: node scripts/antex/build-data.cjs <folder with the xlsx files unzipped as x_<Name>/u> <workers.txt> <out folder, normally artifacts/api-server/src/ax/data>
const fs = require("fs");
const readSheet = require("./xl.cjs");
const [, , src, workersTxt, out] = process.argv;
const rows = readSheet(src + "/x_Products/u");
const hdr = rows[4]; const idx = Object.fromEntries(hdr.map((h, i) => [h, i]));
const data = rows.slice(5).filter((x) => x[0]);
const stepsOf = (x) => (x[idx.Operations] || "").split(/, (?=[A-Za-z0-9._\-]+\.)/).map((s) => { const m = s.match(/^[^.]*\.(.*?)(?: \(|$)/); return m ? m[1].trim().toLowerCase() : ""; }).filter(Boolean);
const prefix = (c) => c.replace(/[^A-Z]/g, "").slice(0, 2);
const kindOf = (n) => /spandex|lycra|elast(ane|an)|spx/i.test(n) ? "spandex" : /rubber|latex/i.test(n) ? "rubber" : /thread|sewing/i.test(n) ? "thread" : "yarn";
const products = [], materials = [];
const routeCount = {};
for (const x of data) {
  const code = x[0], name = (x[1] || "").replace(/\s+/g, " ").trim(), p = prefix(code), steps = stepsOf(x), has = (s) => steps.some((t) => t.includes(s));
  if (p === "RW" || (!steps.length && /^RW/.test(code))) { materials.push({ code, name, kind: kindOf(name), unit: /^M\b/i.test(x[idx["Standard UOM"]] || "") ? "m" : "kg" }); continue; }
  let route = "decor1";
  if (has("weaving")) route = "woven"; else if (has("knitting") || has("yarn warping") || has("spandex warping")) route = "knitted";
  else if (has("lipping") || (p === "BC" && has("braiding winding"))) route = "lip";
  else if (has("braiding")) route = "braided"; else if (has("tipping")) route = "tipped"; else if (has("hand work")) route = "hand";
  else if (has("twisting") || p === "SC" || p === "SB") route = "twisted"; else if (has("machine setup 2") || has("production 2")) route = "decor2"; else if (has("production")) route = "decor1";
  else if (["SH", "SM", "KT", "RH", "KC"].includes(p)) route = "knitted"; else if (p === "BC" || p === "BE") route = "braided"; else if (p === "WT" || p === "WE") route = "woven";
  const dept = { knitted: "knitting", woven: "weaving", braided: "braiding", lip: "braiding", tipped: "braiding", twisted: "school", hand: "decor", decor1: "decor", decor2: "decor" }[route];
  // school cord is twisted in the School cord section; decor items that run the twisting route are Decor
  const dept2 = route === "twisted" && p === "DE" ? "decor" : dept;
  const wm = /(\d+(?:\.\d+)?)\s*mm/i.exec(name); const width = wm ? Number(wm[1]) : null;
  const box = Number(x[idx["Box quantity"]]) || null;
  products.push({ code, name, dept: dept2, route, family: p, widthMm: width, boxQty: box });
  routeCount[route] = (routeCount[route] || 0) + 1;
}
console.log("products", products.length, "materials", materials.length, routeCount);
const byDept = {}; for (const p of products) byDept[p.dept] = (byDept[p.dept] || 0) + 1; console.log(byDept);

const clients = readSheet(src + "/x_ClientsContacts/u").slice(5).filter((r) => r[0]).map((r) => r[0].replace(/\s+/g, " ").trim());
const customers = [...new Set(clients)].sort((a, b) => a.localeCompare(b)).map((name) => ({ name }));
console.log("customers", customers.length);

const ck = readSheet(src + "/x_Checklists/u").slice(4).filter((r) => r[0]).map((r) => ({ code: r[0], text: (r[1] || "").replace(/&#xd;&#xa;/g, " ").replace(/\s+/g, " ").trim(), parameters: (r[2] || "").split(/,\s*/).filter(Boolean) }));

const people = [];
for (const line of fs.readFileSync(workersTxt, "utf8").split(/\r?\n/)) {
  const m = /^\s*(\d{1,4})\s+(\S.*?)\s{2,}(?:(\S[^\n]*?)\s{2,})?(DAY SHIFT [AB]|NIGHT SHIFT)?\s*(Yes|No)\b/.exec(line) || /^\s*(\d{1,4})\s+(\S+(?: \S+)?)\s+(DAY SHIFT [AB]|NIGHT SHIFT)\s+(Yes|No)\b/.exec(line);
  if (!m) continue;
  const shift = (line.match(/DAY SHIFT [AB]|NIGHT SHIFT/) || [""])[0]; const en = (line.match(/\b(Yes|No)\b/) || [""])[0];
  const name = line.replace(/^\s*\d+\s+/, "").replace(/\s{2,}.*$/, "").trim();
  people.push({ clock: m[1], name, shift: shift.replace("DAY SHIFT ", "Day ").replace("NIGHT SHIFT", "Night"), onFusion: en === "Yes" });
}
console.log("people", people.length);
fs.mkdirSync(out, { recursive: true });
const w = (n, v) => fs.writeFileSync(out + "/" + n, JSON.stringify(v));
w("products.json", products); w("materials.json", materials); w("customers.json", customers); w("checklists.json", ck); w("people.json", people);
