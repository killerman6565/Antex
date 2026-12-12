// Settings (shared reference data): customers, garment types, lines, operators, then "make Settings the only source".
// Machine types and absence reasons are seeded by the API itself the first time Settings is read.
// The operations library is filled by the robot section (the benchmark time study adds the operations).
import { get, put, post, step, log, iso, dayOffset } from "./lib.mjs";
import { CUSTOMERS, GARMENTS, LINES, PEOPLE } from "./cast.mjs";

// The robot's demo factory needs about 40 people to staff three lines (see robot/demo.ts: 90% of the pool, one per
// operation), so ten more fictional machinists join the cast's thirty.
const EXTRA_PEOPLE = [
  "Lerato Phiri", "Yolanda Kunene", "Busi Ngema", "Nosipho Dube", "Aaliyah Khan",
  "Charlene Pieterse", "Mpho Sebola", "Tumi Letsoalo", "Shanice Moodley", "Anele Cebekhulu",
];
// Garment type added beyond the cast so the robot demo has three garments it can staff (Golfers, Skirts, Boxer).
const EXTRA_GARMENTS = [{ name: "Skirts", customer: "Pinnacle Retail" }];

// Set true to make Line 1 to 4 Production Robot lines as well. Left false: the robot then shows only its demo lines.
const LINES_ON_ROBOT = false;

const CATEGORY = { Golfers: "Tops", "Workwear shirt": "Tops", "Workwear jacket": "Outerwear", "Workwear pants": "Bottoms", Chino: "Bottoms", "Girls hot shorts": "Bottoms", Skirts: "Bottoms", Dress: "Dresses", Boxer: "Underwear" };
// Costing price per garment (R), shown in Settings and used by Costing.
const PRICE = { Golfers: "95", "Workwear shirt": "140", "Workwear jacket": "320", "Workwear pants": "185", Chino: "165", "Girls hot shorts": "75", Skirts: "110", Dress: "210", Boxer: "55" };

const lc = (s) => String(s || "").trim().toLowerCase();
const slug = (s) => lc(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export async function seed() {
  // Reading Settings also seeds the machine types and absence reasons.
  const cur = await get("/ref");
  const unified = (await get("/ref/unify")).unified === true;
  if ((cur.operators || []).length > 0 && unified) { log("ref", "reference data already seeded, skipping"); return; }

  await step("ref", "customers", async () => {
    const list = cur.customers || [];
    CUSTOMERS.forEach((n) => { if (!list.some((c) => lc(c.name) === lc(n))) list.push({ id: "cu-" + slug(n), name: n, active: true }); });
    await put("/ref/customers", list);
  });

  await step("ref", "garment types", async () => {
    const list = cur.garments || [];
    [...GARMENTS, ...EXTRA_GARMENTS].forEach((g) => {
      const hit = list.find((x) => lc(x.name) === lc(g.name));
      if (hit) { hit.category = hit.category || CATEGORY[g.name] || ""; hit.price = hit.price || PRICE[g.name] || ""; return; }
      list.push({ id: "gt-" + slug(g.name), name: g.name, category: CATEGORY[g.name] || "", smv: "", smvSource: "manual", smvUpdated: "", hourlyTarget: "", price: PRICE[g.name] || "" });
    });
    await put("/ref/garments", list);
  });

  await step("ref", "production lines", async () => {
    const list = cur.lines || [];
    LINES.forEach((n, i) => {
      if (list.some((l) => lc(l.name) === lc(n))) return;
      const id = "ln-" + (i + 1);
      list.push({ id, name: n, operators: "8", minutesPerDay: "480", efficiency: "65", active: true, ...(LINES_ON_ROBOT ? { robotLineId: id } : { omLineName: n }) });
    });
    await put("/ref/lines", list);
  });

  await step("ref", "operators", async () => {
    const list = cur.operators || [];
    [...PEOPLE, ...EXTRA_PEOPLE].forEach((n, i) => {
      if (list.some((o) => lc(o.name) === lc(n))) return;
      // No home line: the robot shares the whole pool out to the lines each morning.
      list.push({ id: "op-" + String(i + 1).padStart(2, "0"), name: n, employeeNo: "E" + String(1001 + i), homeLineId: "", active: true, startDate: iso(dayOffset(-(120 + ((i * 97) % 2400)))) });
    });
    await put("/ref/operators", list);
  });

  // Make Settings the only list of customers, garment types and lines (the robot adopts the ids). Must come after the lists
  // above, and before the robot's demo factory (robot/demo.ts refuses to build otherwise).
  await step("ref", "make Settings the only source (unify)", async () => {
    if ((await get("/ref/unify")).unified) return;
    const r = await post("/ref/unify");
    if (r.warnings && r.warnings.length) log("ref", "unify warnings: " + r.warnings.join(" | "));
  });
}
