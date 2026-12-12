// MMS (fabric stores) demo data. Everything goes through the real API, so roll IDs, history and registers fill in the way
// they do when people use the screens. Fictional throughout; names come from cast.mjs.
//
// What gets created, and where to see it:
//   Settings (Fabrics, Products, Stores layout)  fabric catalogue, prices, minimum levels, products with yields, bin layout
//   Receive / Receiving register                 13 deliveries over about 15 weeks, with dye lots, shades and QC results
//   Expected deliveries                          4 due in the coming days, 1 received today (a missing roll, a short roll
//                                                and an extra roll), 1 cancelled
//   Stock, Bin cards, Stock take                 about 50 rolls in bins, some issued, some with remnants, a stock take
//   Jobs                                         9 job cards: 2 not issued, 3 with cutting, 4 closed (with remnants and write-offs)
//   Quarantine                                   rolls with a flaw, a shade problem and storage damage
//   Discrepancies                                some resolved, some open
//   Scorecard, Claims                            four suppliers with different results, two claims logged
//   Dashboard                                    stock value, low fabrics, cut capacity per product, quality write-offs
//   Dispatch (eKanban)                           products per customer bay with a dispatch history for the Glenday sieve
import { get, post, patch, step, log, iso, dmy, dayOffset, workday, between } from "./lib.mjs";
import { COMPANY, CUSTOMERS, SUPPLIERS, GARMENTS, STAFF } from "./cast.mjs";

const nm = (list, name, i) => (list.includes(name) ? name : list[i % list.length]);
const KAROO = nm(CUSTOMERS, "Karoo Outfitters", 0);
const SAVANNA = nm(CUSTOMERS, "Savanna Sportswear", 1);
const HARBOUR = nm(CUSTOMERS, "Harbour Workwear", 2);
const PINNACLE = nm(CUSTOMERS, "Pinnacle Retail", 3);
const CKM = nm(SUPPLIERS, "Cape Knit Mills", 0);
const NATAL = nm(SUPPLIERS, "Natal Textiles", 1);
const ECF = nm(SUPPLIERS, "Eastern Cape Fabrics", 2);
const GDW = nm(SUPPLIERS, "Gauteng Dye Works", 3);

// Stores people (the cast STAFF names are reused; they are fictional).
const RECEIVER = STAFF[2] || "Stores clerk";
const MANAGER = STAFF[3] || "Stores manager";
const PLANNER = STAFF[1] || "Planner";

const r2 = (n) => Math.round(n * 100) / 100;
const enc = encodeURIComponent;
// Next working day on or after today + n days (for expected deliveries).
function workdayAhead(n) { const d = dayOffset(n); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1); return d; }
// 1x1 PNG, stands in for the guard and manager signatures.
const SIGNATURE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

// ---------- Fabric catalogue: a quality has colours; a fabric type is "<quality> <colour>" ----------
const CATALOGUE = [
  { id: "q_demo_twill", quality: "Cotton Twill", code: "CT", cat: "woven", customer: HARBOUR, supplier: NATAL, composition: "100% cotton twill, 240gsm", colours: [{ colour: "Navy", code: "NV" }, { colour: "Khaki", code: "KH" }] },
  { id: "q_demo_drill", quality: "Drill", code: "DR", cat: "woven", customer: KAROO, supplier: ECF, composition: "65% polyester 35% cotton drill, 220gsm", colours: [{ colour: "Stone", code: "ST" }, { colour: "Olive", code: "OL" }] },
  { id: "q_demo_pique", quality: "Pique", code: "PQ", cat: "knit", customer: SAVANNA, supplier: CKM, composition: "100% cotton pique knit, 200gsm", colours: [{ colour: "White", code: "WH" }, { colour: "Navy", code: "NV" }, { colour: "Charcoal", code: "CH" }] },
  { id: "q_demo_sj", quality: "Single Jersey", code: "SJ", cat: "knit", customer: SAVANNA, supplier: CKM, composition: "95% cotton 5% elastane single jersey, 180gsm", colours: [{ colour: "Black", code: "BK" }, { colour: "Grey Melange", code: "GM" }] },
  { id: "q_demo_denim", quality: "Stretch Denim", code: "SD", cat: "woven", customer: PINNACLE, supplier: ECF, composition: "98% cotton 2% elastane denim, 280gsm", colours: [{ colour: "Indigo", code: "IN" }] },
  { id: "q_demo_viscose", quality: "Viscose Crepe", code: "VC", cat: "woven", customer: PINNACLE, supplier: GDW, composition: "100% viscose crepe, 130gsm", colours: [{ colour: "Dusty Rose", code: "RS" }, { colour: "Black", code: "BK" }] },
  { id: "q_demo_polycot", quality: "Poly Cotton", code: "PC", cat: "woven", customer: HARBOUR, supplier: NATAL, composition: "65% polyester 35% cotton, 200gsm", colours: [{ colour: "Navy", code: "NV" }] },
];

// Price per metre (rand), width (cm), weight (gsm), the garment the fabric is mainly used for, and the minimum stock (metres).
// Minimums are set so the dashboard shows a spread: healthy, low, one critical, one out.
const FABRICS = {
  "Cotton Twill Navy": { price: 78, width: "150", gsm: "240", garment: "Workwear pants", min: 300 },
  "Cotton Twill Khaki": { price: 78, width: "150", gsm: "240", garment: "Workwear shirt", min: 250 },
  "Drill Stone": { price: 64, width: "150", gsm: "220", garment: "Chino", min: 200 },
  "Drill Olive": { price: 64, width: "150", gsm: "220", garment: "Chino", min: 150 },
  "Pique White": { price: 92, width: "170", gsm: "200", garment: "Golfers", min: 120 },
  "Pique Navy": { price: 92, width: "170", gsm: "200", garment: "Golfers", min: 150 },
  "Pique Charcoal": { price: 96, width: "170", gsm: "200", garment: "Golfers", min: 200 },
  "Single Jersey Black": { price: 58, width: "180", gsm: "180", garment: "Boxer", min: 120 },
  "Single Jersey Grey Melange": { price: 62, width: "180", gsm: "180", garment: "Boxer", min: 200 },
  "Stretch Denim Indigo": { price: 118, width: "145", gsm: "280", garment: "Girls hot shorts", min: 150 },
  "Viscose Crepe Dusty Rose": { price: 85, width: "145", gsm: "130", garment: "Dress", min: 150 },
  "Viscose Crepe Black": { price: 85, width: "145", gsm: "130", garment: "Dress", min: 100 },
  "Poly Cotton Navy": { price: 52, width: "150", gsm: "200", garment: "Workwear jacket", min: 300 },
};

// ---------- Stores layout: one store, rows A and B, 4 racks, 3 levels, 4 rolls per bin ----------
const BIN_CAP = 4;
const ALL_BINS = [];
for (const row of ["A", "B"]) for (let rack = 1; rack <= 4; rack++) for (let level = 1; level <= 3; level++) ALL_BINS.push(`${row}-${rack}-${level}`);
const FABRIC_BINS = ALL_BINS.slice(0, 21); // B-4-1 to B-4-3 stay free for remnants and old stock
const REMNANT_BIN = "B-4-1";
const binState = new Map();
let nextBin = 0;
// Each fabric type fills one bin (4 rolls), then moves to the next free bin.
function binFor(type) {
  let s = binState.get(type);
  if (!s || s.n >= BIN_CAP) { s = { bin: FABRIC_BINS[nextBin % FABRIC_BINS.length], n: 0 }; nextBin++; binState.set(type, s); }
  s.n++;
  return s.bin;
}

// ---------- Products (customer garments): which fabric quality, how many metres a garment takes, kanban levels ----------
const PRODUCTS = [
  { garment: "Golfers", cat: "Golfer / polo", fabric: "Pique White", quality: "Pique", yieldM: 1.1, min: 100, reorder: 200, box: 50, qty: 180, incoming: false },
  { garment: "Boxer", cat: "Underwear", fabric: "Single Jersey Black", quality: "Single Jersey", yieldM: 0.55, min: 150, reorder: 300, box: 100, qty: 90, incoming: false },
  { garment: "Workwear pants", cat: "Workwear pants", fabric: "Cotton Twill Navy", quality: "Cotton Twill", yieldM: 1.7, min: 120, reorder: 240, box: 60, qty: 400, incoming: false },
  { garment: "Workwear jacket", cat: "Workwear jacket", fabric: "Poly Cotton Navy", quality: "Poly Cotton", yieldM: 2.4, min: 60, reorder: 120, box: 20, qty: 100, incoming: false },
  { garment: "Workwear shirt", cat: "Workwear shirt", fabric: "Cotton Twill Khaki", quality: "Cotton Twill", yieldM: 1.6, min: 80, reorder: 160, box: 40, qty: 40, incoming: false },
  { garment: "Chino", cat: "Trousers", fabric: "Drill Stone", quality: "Drill", yieldM: 1.5, min: 60, reorder: 120, box: 30, qty: 120, incoming: true },
  { garment: "Dress", cat: "Dress", fabric: "Viscose Crepe Dusty Rose", quality: "Viscose Crepe", yieldM: 2.2, min: 40, reorder: 80, box: 20, qty: 70, incoming: false },
  { garment: "Girls hot shorts", cat: "Shorts", fabric: "Stretch Denim Indigo", quality: "Stretch Denim", yieldM: 0.45, min: 100, reorder: 200, box: 50, qty: 250, incoming: false },
];
const productId = (garment) => "p_demo_" + garment.toLowerCase().replace(/[^a-z0-9]+/g, "_");
const customerOfGarment = (garment) => (GARMENTS.find((g) => g.name === garment) || {}).customer || KAROO;

// ---------- Deliveries received over the last weeks (oldest first) ----------
// A line is [fabric type, supplier dye lot, metres counted, metres on the packing list (optional), shade group (optional)].
// Where the counted and listed lengths differ by half a metre or more the server raises a discrepancy by itself.
const RECEIVINGS = [
  { ago: 105, supplier: ECF, dn: "ECF-3104", po: "PO-7402", customer: KAROO, lines: [["Drill Stone", "ECF-0211", 88.0], ["Drill Stone", "ECF-0211", 91.5]] },
  { ago: 98, supplier: NATAL, dn: "NT-5120", po: "PO-7409", customer: KAROO, lines: [["Cotton Twill Khaki", "NT-8702", 62.0]] },
  { ago: 54, supplier: NATAL, dn: "NT-5188", po: "PO-7461", customer: HARBOUR, lines: [["Cotton Twill Navy", "NT-8801", 112.4], ["Cotton Twill Navy", "NT-8801", 108.0], ["Cotton Twill Navy", "NT-8801", 115.6]] },
  { ago: 51, supplier: CKM, dn: "CKM-7716", po: "PO-7466", customer: SAVANNA, lines: [["Pique White", "CKM-2210", 68.2], ["Pique White", "CKM-2210", 70.5], ["Pique White", "CKM-2210", 66.8], ["Pique Navy", "CKM-2214", 71.0], ["Pique Navy", "CKM-2214", 69.4]] },
  { ago: 46, supplier: ECF, dn: "ECF-3166", po: "PO-7478", customer: KAROO, lines: [["Drill Stone", "ECF-0244", 95.0], ["Drill Stone", "ECF-0244", 92.3], ["Drill Stone", "ECF-0244", 97.1, 99.0], ["Drill Olive", "ECF-0251", 84.0], ["Drill Olive", "ECF-0251", 86.5], ["Drill Olive", "ECF-0251", 83.2]] },
  { ago: 41, supplier: GDW, dn: "GDW-1190", po: "PO-7485", customer: PINNACLE, qc: { shade: "FAIL", notes: "Two shade bands in this lot (A and B). Supplier informed." }, lines: [["Viscose Crepe Dusty Rose", "GDW-7712", 58.0, 58.0, "A"], ["Viscose Crepe Dusty Rose", "GDW-7712", 61.5, 61.5, "A"], ["Viscose Crepe Dusty Rose", "GDW-7712", 57.2, 57.2, "B"]] },
  { ago: 36, supplier: NATAL, dn: "NT-5231", po: "PO-7491", customer: HARBOUR, lines: [["Poly Cotton Navy", "NT-9004", 130.0], ["Poly Cotton Navy", "NT-9004", 128.5], ["Poly Cotton Navy", "NT-9004", 126.0], ["Cotton Twill Navy", "NT-8827", 110.0, 112.0], ["Cotton Twill Navy", "NT-8827", 114.2], ["Cotton Twill Navy", "NT-8827", 109.5]] },
  { ago: 30, supplier: CKM, dn: "CKM-7790", po: "PO-7503", customer: SAVANNA, lines: [["Single Jersey Black", "CKM-3302", 82.0], ["Single Jersey Black", "CKM-3302", 80.5], ["Single Jersey Black", "CKM-3302", 84.2], ["Single Jersey Black", "CKM-3302", 79.8], ["Single Jersey Grey Melange", "CKM-3307", 75.5, 76.5], ["Single Jersey Grey Melange", "CKM-3307", 77.0], ["Pique Charcoal", "CKM-2231", 40.0], ["Pique Charcoal", "CKM-2231", 38.5]] },
  { ago: 24, supplier: ECF, dn: "ECF-3201", po: "PO-7512", customer: PINNACLE, qc: { width: "FAIL", notes: "Width measured 143 cm against 150 cm ordered on two rolls." }, lines: [["Stretch Denim Indigo", "ECF-0302", 72.0, 72.0], ["Stretch Denim Indigo", "ECF-0302", 70.8, 72.0], ["Stretch Denim Indigo", "ECF-0302", 69.5, 72.0]] },
  { ago: 18, supplier: GDW, dn: "GDW-1233", po: "PO-7520", customer: PINNACLE, qc: { colour: "FAIL", shade: "FAIL", notes: "Visibly greener than the approved lab dip." }, lines: [["Viscose Crepe Dusty Rose", "GDW-7745", 60.2, 60.2, "B"], ["Viscose Crepe Dusty Rose", "GDW-7745", 59.0, 59.0, "C"]] },
  { ago: 12, supplier: NATAL, dn: "NT-5266", po: "PO-7531", customer: HARBOUR, lines: [["Cotton Twill Navy", "NT-8841", 111.0], ["Cotton Twill Navy", "NT-8841", 112.5]] },
  { ago: 12, supplier: NATAL, dn: "NT-5267", po: "PO-7532", customer: KAROO, lines: [["Cotton Twill Khaki", "NT-8870", 88.0], ["Cotton Twill Khaki", "NT-8870", 86.4]] },
  { ago: 7, supplier: CKM, dn: "CKM-7844", po: "PO-7540", customer: SAVANNA, lines: [["Pique White", "CKM-2263", 69.8], ["Pique White", "CKM-2263", 70.2], ["Pique Navy", "CKM-2266", 68.5]] },
  { ago: 3, supplier: ECF, dn: "ECF-3240", po: "PO-7549", customer: KAROO, lines: [["Drill Stone", "ECF-0288", 96.0], ["Drill Stone", "ECF-0288", 94.8]] },
];

// ---------- Jobs (cutting / issue jobs) ----------
// stage: "closed" (issued, cut and closed out), "issued" (with the cutters), "draft" (job card made, fabric not issued yet).
// req = metres needed. markers = [[metres, lays]] when a marker plan is used (then it replaces req).
// q = a quality write-off taken back from the first roll when the job is closed.
const JOBS = [
  { orderNo: "PO-26-4418", garment: "Workwear pants", type: "Cotton Twill Navy", units: 120, rating: 1.7, req: 208, due: -12, stage: "closed" },
  { orderNo: "PO-26-4425", garment: "Golfers", type: "Pique White", units: 180, rating: 1.1, req: 200, due: -9, stage: "closed", q: { reason: "Shading Issue", metres: 2.6, note: "End of roll visibly darker, kept apart from the cut" } },
  { orderNo: "PO-26-4431", garment: "Chino", type: "Drill Stone", units: 124, rating: 1.5, req: 186, due: -6, stage: "closed", q: { reason: "Fabric Flaw", metres: 4.2, note: "Slub and pulled threads across 4 m" } },
  { orderNo: "PO-26-4440", garment: "Dress", type: "Viscose Crepe Dusty Rose", units: 76, rating: 2.2, req: 168, due: -4, stage: "closed", q: { reason: "Shading Issue", metres: 3.4, note: "Band B did not match band A at the table" } },
  { orderNo: "PO-26-4452", garment: "Workwear jacket", type: "Poly Cotton Navy", units: 100, rating: 2.4, markers: [[242, 100]], due: 6, stage: "issued" },
  { orderNo: "PO-26-4458", garment: "Boxer", type: "Single Jersey Black", units: 250, rating: 0.55, req: 139, due: 9, stage: "issued", cutExtra: true },
  { orderNo: "PO-26-4463", garment: "Chino", type: "Drill Olive", units: 168, rating: 1.5, req: 252, due: 7, stage: "issued" },
  { orderNo: "PO-26-4471", garment: "Workwear shirt", type: "Cotton Twill Khaki", units: 100, rating: 1.6, req: 162, due: 12, stage: "draft" },
  { orderNo: "PO-26-4476", garment: "Girls hot shorts", type: "Stretch Denim Indigo", units: 200, rating: 0.45, req: 92, due: 14, stage: "draft" },
];

// ---------- Quarantine tag, the same text format the Quarantine page writes into a roll's notes ----------
const cleanTag = (s) => String(s || "").replace(/[|\[\]]/g, " ").trim();
const qTag = (q) => "[Q|" + [q.reason, q.since, q.from, q.decision || "", q.decidedOn || "", q.note || ""].map(cleanTag).join("|") + "]";

// Rolls sorted by roll ID, optionally for one fabric type.
async function rollList(type) {
  const rolls = await get("/rolls" + (type ? "?type=" + enc(type) : ""));
  return rolls.sort((a, b) => String(a.rollId).localeCompare(String(b.rollId)));
}

export async function seed() {
  // Already seeded? Rolls are the cheap, reliable sign.
  const existing = await get("/rolls");
  if (Array.isArray(existing) && existing.length > 0) { log("mms", "mms already seeded, skipping"); return; }

  await step("mms", "fabric catalogue (7 qualities, 13 fabric types)", async () => { await post("/settings/fabric-catalogue", CATALOGUE); });

  await step("mms", "stores layout, minimum levels and fabric prices", async () => {
    await post("/bins/layout", { rows: ["A", "B"], racks: 4, levels: 3, capacity: BIN_CAP });
    const thresholds = {}; const prices = {};
    for (const [type, f] of Object.entries(FABRICS)) { thresholds[type] = f.min; prices[type] = { price: f.price, garmentType: f.garment }; }
    await post("/settings/thresholds", thresholds);
    await post("/pricing", prices);
  });

  await step("mms", "products with yields and kanban levels, kanban bays", async () => {
    const products = PRODUCTS.map((p) => ({
      id: productId(p.garment), customer: customerOfGarment(p.garment), garmentType: p.garment, garmentCategory: p.cat, fabricType: p.fabric, quality: p.quality,
      yieldMetres: p.yieldM, minStock: p.min, reorderQty: p.reorder, qtyPerKanban: p.box, currentQty: p.qty, incoming: p.incoming,
    }));
    await post("/settings/products", products);
    await post("/settings/kanban", { defaultQty: 50 });
    await post("/settings/kanban-customers", [SAVANNA, HARBOUR, KAROO]);
    // Dispatch history for the Glenday sieve: eight weeks of box dispatches, weighted so each bay has green, yellow and red garments.
    const weight = { Golfers: 14, Boxer: 9, "Workwear pants": 15, "Workwear jacket": 4, "Workwear shirt": 8, Chino: 3 };
    const log2 = []; let n = 0;
    for (const p of PRODUCTS.filter((x) => weight[x.garment])) {
      for (let i = 0; i < weight[p.garment]; i++) {
        log2.push({ id: "d_demo_" + (++n), productId: productId(p.garment), customer: customerOfGarment(p.garment), garmentType: p.garment, qty: p.box * between(1, 2), date: dayOffset(-between(1, 56)).toISOString() });
      }
    }
    await post("/settings/dispatch-log", log2);
  });

  await step("mms", "supplier contacts and claim wording", async () => {
    const contacts = [[CKM, "Anele Pretorius", "capeknitmills"], [NATAL, "Dev Moodley", "nataltextiles"], [ECF, "Lungile Jacobs", "ecfabrics"], [GDW, "Marius Venter", "gautengdyeworks"]];
    for (const [supplier, contact, host] of contacts) await post("/settings/supplier-contacts", { supplier, contact, email: `orders@${host}.example`, whatsapp: "+27 82 555 01" + between(10, 99) });
    await post("/settings/claim-settings", { cc: "stores@democlothing.example", signature: `Fabric Stores, ${COMPANY}` });
  });

  await step("mms", `${RECEIVINGS.length} past deliveries received (rolls, dye lots, shades, bins)`, async () => {
    for (const r of RECEIVINGS) {
      const qc = r.qc || {};
      await post("/receivings", {
        supplier: r.supplier, dn: r.dn, po: r.po, date: dmy(workday(-r.ago)), receivedBy: RECEIVER, mode: "STOCK", customer: r.customer, location: "Main",
        lines: r.lines.map(([type, lot, actual, pl, shade]) => ({ type, colour: lot, actual, pl: pl ?? actual, shade: shade || "", storageLoc: binFor(type) })),
        qcColour: qc.colour || "PASS", qcShade: qc.shade || "PASS", qcWidth: qc.width || "PASS", qcPackaging: qc.packaging || "PASS",
        qcNotes: qc.notes || "", qcInspector: RECEIVER, qcSupervisor: MANAGER,
      });
    }
  });

  // Expected deliveries: first one is imported and received today (with problems), then four due soon, one that gets cancelled.
  await step("mms", "expected deliveries: one received today with a missing, a short and an extra roll", async () => {
    const base = { supplier: NATAL, dn: "NT-5290", po: "PO-7552", customer: HARBOUR, expectedDate: dmy(workday(0)) };
    const rows = [1, 2, 3].map((i) => ({ ...base, rowNo: i, type: "Poly Cotton Navy", supplierRollNo: "NT-R-310" + i, lot: "NT-9031", metres: 110, kg: "27", width: "150", gsm: "200", price: 52 }));
    const out = await post("/deliveries/import", { rows, createdBy: PLANNER });
    const d = out.created[0];
    await post(`/deliveries/${d.id}/receive`, {
      receivedBy: RECEIVER, guardSignature: SIGNATURE, managerSignature: SIGNATURE,
      qcColour: "PASS", qcShade: "PASS", qcWidth: "PASS", qcPackaging: "PASS", qcNotes: "Roll 3 did not arrive. Roll 2 is short. One extra roll came with the load.",
      items: [
        { idx: 1, arrived: true, actualMetres: 110.0, storageLoc: binFor("Poly Cotton Navy"), shade: "" },
        { idx: 2, arrived: true, actualMetres: 107.4, storageLoc: binFor("Poly Cotton Navy"), shade: "" },
        { idx: 3, arrived: false, actualMetres: 0, storageLoc: "", shade: "" },
      ],
      extras: [{ type: "Cotton Twill Navy", lot: "NT-8899", metres: 62.0, supplierRollNo: "NT-R-0877", storageLoc: binFor("Cotton Twill Navy"), shade: "" }],
    });
  });

  await step("mms", "expected deliveries: four due in the coming days, one cancelled", async () => {
    const mk = (supplier, dn, po, customer, aheadDays, lines) => lines.map(([type, lot, metres], i) => ({
      rowNo: i + 1, supplier, dn, po, customer, expectedDate: dmy(workdayAhead(aheadDays)), type, supplierRollNo: dn + "-R" + (i + 1), lot, metres, kg: String(Math.round(metres * 0.25)), width: "150", gsm: "200", price: (FABRICS[type] || {}).price || 0,
    }));
    const plans = [
      mk(NATAL, "NT-5301", "PO-7560", HARBOUR, 2, [["Cotton Twill Khaki", "NT-8902", 90], ["Cotton Twill Khaki", "NT-8902", 92], ["Cotton Twill Khaki", "NT-8902", 88], ["Cotton Twill Navy", "NT-8903", 112], ["Cotton Twill Navy", "NT-8903", 110]]),
      mk(CKM, "CKM-7901", "PO-7563", SAVANNA, 3, [["Pique Charcoal", "CKM-2290", 72], ["Pique Charcoal", "CKM-2290", 70], ["Pique Charcoal", "CKM-2290", 71], ["Pique Charcoal", "CKM-2290", 69], ["Single Jersey Grey Melange", "CKM-3320", 78], ["Single Jersey Grey Melange", "CKM-3320", 80]]),
      mk(ECF, "ECF-3270", "PO-7570", KAROO, 5, [["Drill Olive", "ECF-0301", 85], ["Drill Olive", "ECF-0301", 86], ["Drill Olive", "ECF-0301", 84], ["Drill Olive", "ECF-0301", 87]]),
      mk(GDW, "GDW-1260", "PO-7574", PINNACLE, 8, [["Viscose Crepe Black", "GDW-7790", 60], ["Viscose Crepe Black", "GDW-7790", 61], ["Viscose Crepe Black", "GDW-7790", 59]]),
    ];
    for (const rows of plans) await post("/deliveries/import", { rows, createdBy: PLANNER });
    // One that was ordered and then called off.
    const cancelRows = mk(GDW, "GDW-1255", "PO-7566", PINNACLE, 4, [["Viscose Crepe Dusty Rose", "GDW-7760", 58], ["Viscose Crepe Dusty Rose", "GDW-7760", 60]]);
    const out = await post("/deliveries/import", { rows: cancelRows, createdBy: PLANNER });
    await post(`/deliveries/${out.created[0].id}/cancel`, { reason: "Customer moved the dress order to next month" });
  });

  await step("mms", "roll cost, width and weight on every roll", async () => {
    const rolls = await rollList();
    for (const r of rolls) {
      const f = FABRICS[r.type];
      if (f) await patch("/rolls/" + enc(r.rollId), { cost: f.price, width: f.width, gsm: f.gsm });
    }
  });

  await step("mms", "dye lot cards (no photos)", async () => {
    const seen = new Set(); const cards = [];
    const add = (supplier, type, lot, dn, failed, notes) => {
      const k = [supplier, type, lot].join("|");
      if (seen.has(k)) return; seen.add(k);
      cards.push({ supplier, type, lot, deliveryRef: dn, by: RECEIVER, note: failed ? (notes || "Shade bands differ within the lot. Swatch kept as evidence.") : "Matches the approved swatch." });
    };
    for (const r of RECEIVINGS) for (const [type, lot] of r.lines) add(r.supplier, type, lot, r.dn, !!(r.qc && (r.qc.shade === "FAIL" || r.qc.colour === "FAIL")), r.qc && r.qc.notes);
    add(NATAL, "Poly Cotton Navy", "NT-9031", "NT-5290", false);
    add(NATAL, "Cotton Twill Navy", "NT-8899", "NT-5290", false);
    await post("/lot-cards", { cards });
  });

  // Rolls cut by hand off the issue screen (not through a job), so the history shows plain issues and a return.
  await step("mms", "direct issues and a return (issue screen)", async () => {
    const charcoal = await rollList("Pique Charcoal");
    await post(`/rolls/${enc(charcoal[0].rollId)}/issue`, { qty: 12.0, operator: RECEIVER, cutOrder: "CO-2610-014" });
    await post(`/rolls/${enc(charcoal[1].rollId)}/issue`, { qty: 31.0, operator: RECEIVER, cutOrder: "CO-2610-015" });
    const khaki = (await rollList("Cotton Twill Khaki"))[0];
    await post(`/rolls/${enc(khaki.rollId)}/issue`, { qty: 41.0, operator: RECEIVER, cutOrder: "CO-2610-016" });
    await post(`/rolls/${enc(khaki.rollId)}/return`, { qty: 6.0, operator: RECEIVER, reason: "Unused", notes: "Cut order was reduced, fabric folded back onto the roll" });
  });

  // Jobs: create each job card, then issue and close as far as its stage says.
  const relocateLater = [];
  await step("mms", `${JOBS.length} job cards (not issued, with cutting, closed with remnants and write-offs)`, async () => {
    for (const spec of JOBS) {
      try {
        const markers = (spec.markers || []).map(([metres, lays], k) => ({ label: "ABC"[k], metres, lays }));
        const job = await post("/jobs", {
          orderNo: spec.orderNo, customer: customerOfGarment(spec.garment), productId: productId(spec.garment), patternStyle: spec.garment,
          deliveryDate: iso(dayOffset(spec.due)), unitsRequired: spec.units, createdBy: PLANNER,
          lines: [{ type: spec.type, role: "Body", rating: spec.rating, requiredMetres: spec.req || 0, markers }],
        });
        if (spec.stage === "draft") continue;

        const line = job.lines[0];
        const alloc = await post("/jobs/allocate", { type: spec.type, requiredMetres: line.requiredMetres, markerMetres: line.markerLength || 0 });
        if (!alloc.feasible) { log("mms", `FAIL job ${job.jobNo}: not enough ${spec.type} to issue (${alloc.shortBy} m short)`); continue; }
        const issued = await post(`/jobs/${job.id}/issue`, {
          operator: RECEIVER,
          lines: [{ lineIndex: 0, rollIds: alloc.rolls.map((x) => x.rollId) }],
          shadingApprovalBy: alloc.mixed ? MANAGER : "",
          excess: spec.cutExtra
            ? { decision: "CUT_EXTRA", approvedBy: MANAGER, extraUnits: 40, customerApproval: `${customerOfGarment(spec.garment)} buyer, email ref ${spec.orderNo}-X`, note: "Customer asked for 40 extra units" }
            : { decision: "REMNANT", approvedBy: MANAGER, note: "Excess goes back as a remnant" },
        });
        if (spec.stage !== "closed") continue;

        // Close out: 97% of the metres used, a quality write-off off the first roll if the job has one, the rest back as a remnant.
        const items = issued.lines[0].issued;
        const left = new Map(items.map((i) => [i.rollId, i.metres]));
        const returns = [];
        const take = (item, reason, metres, note) => {
          const m = r2(Math.min(metres, left.get(item.rollId)));
          if (m < 0.5) return 0;
          left.set(item.rollId, left.get(item.rollId) - m);
          returns.push({ rollId: item.rollId, metres: m, reason, note });
          return m;
        };
        const used = r2(issued.lines[0].requiredMetres * 0.97);
        const qMetres = spec.q ? take(items[0], spec.q.reason, spec.q.metres, spec.q.note) : 0;
        take(items[items.length - 1], "Remnant", r2(issued.issuedMetres - used - 1.4 - qMetres), "Left on the cutting table, folded and labelled");
        const closed = await post(`/jobs/${job.id}/close`, {
          operator: RECEIVER, actualUnitsCut: spec.units, note: "Cut and bundled for the line.",
          lines: [{ lineIndex: 0, actualMetres: used }], returns,
        });
        for (const x of closed.returns || []) if (x.reason === "Remnant" && x.newRollId) relocateLater.push(x.newRollId);
      } catch (e) { log("mms", `FAIL job ${spec.orderNo}: ${e.message}`); }
    }
  });

  await step("mms", "remnants put away in the remnant bin", async () => {
    for (const id of relocateLater) await patch(`/rolls/${enc(id)}/relocate`, { storageLoc: REMNANT_BIN, operator: RECEIVER });
  });

  // Quarantine: two rolls placed by hand with a reason, on top of the ones the closed jobs sent there.
  await step("mms", "quarantine: shade problem (overdue, no decision) and storage damage (decision made)", async () => {
    const rose = (await rollList("Viscose Crepe Dusty Rose")).find((r) => r.colour === "GDW-7745" && r.shade === "C" && r.remain > 0);
    if (rose) {
      await patch(`/rolls/${enc(rose.rollId)}/relocate`, { storageLoc: "QUARANTINE", operator: RECEIVER });
      await patch(`/rolls/${enc(rose.rollId)}`, { notes: `${rose.notes} ${qTag({ reason: "Shade variation", since: iso(dayOffset(-20)), from: rose.storageLoc, note: "Much greener than lot GDW-7712 under the light box" })}` });
    }
    const drill = (await rollList("Drill Stone")).find((r) => r.colour === "ECF-0211" && r.remain > 0);
    if (drill) {
      await patch(`/rolls/${enc(drill.rollId)}/relocate`, { storageLoc: "QUARANTINE", operator: RECEIVER });
      await patch(`/rolls/${enc(drill.rollId)}`, { notes: `${drill.notes} ${qTag({ reason: "Damaged in storage", since: iso(dayOffset(-9)), from: drill.storageLoc, decision: "Cut up for binding", decidedOn: iso(dayOffset(-3)), note: "Water mark along one edge after the roof leak" })}` });
    }
  });

  await step("mms", "stock take: eight rolls counted, three with a variance", async () => {
    const rolls = (await rollList()).filter((r) => r.remain > 0 && !r.isRemnant && String(r.storageLoc).toUpperCase() !== "QUARANTINE");
    const picks = rolls.filter((_, i) => i % 5 === 0).slice(0, 8);
    const variance = [0, -1.2, 0, 0.8, 0, -0.6, 0, 0];
    for (let i = 0; i < picks.length; i++) {
      await patch(`/rolls/${enc(picks[i].rollId)}/stocktake`, { actual: r2(picks[i].remain + variance[i]), operator: RECEIVER, notes: variance[i] ? "Recounted twice" : "" });
    }
  });

  // Discrepancies: the server raised them while receiving. Close the older ones, leave the recent ones open.
  await step("mms", "discrepancies: older ones resolved, recent ones left open", async () => {
    const all = await get("/discrepancies");
    let resolved = 0;
    for (const d of all) {
      const n = String(d.notes || "");
      const old = n.includes("ECF-3166") || n.includes("NT-5231") || n.includes("CKM-7790") || (n.includes("ECF-3201") && d.variance > -2)
        || (n.includes("NT-5290") && d.variance < 0 && !String(d.rollId).startsWith("MISSING"));
      if (old && d.status === "OPEN") { await post(`/discrepancies/${d.id}/resolve`); resolved++; }
    }
    log("mms", `     ${all.length} discrepancies, ${resolved} resolved`);
  });

  // Claims: one logged to Natal Textiles for the missing roll (the claim dialog can still be demoed on the others).
  await step("mms", "claims: Natal Textiles roll claim and a Cape Knit Mills monthly report", async () => {
    const cand = await get("/claims/candidates?supplier=" + enc(NATAL));
    const keys = cand.items.filter((i) => !i.claimed).map((i) => i.key);
    if (keys.length) await post("/claims", { supplier: NATAL, kind: "CLAIM", channel: "whatsapp", subject: "Roll missing from delivery note NT-5290", note: "Sent to the Natal Textiles contact on WhatsApp, credit note requested.", keys, createdBy: MANAGER });
    await post("/claims", { supplier: CKM, kind: "MONTHLY", channel: "email", subject: "Monthly supplier performance report", note: "Clean month: all rolls on length, one shade remark.", keys: [], createdBy: MANAGER });
  });

  await step("mms", "old stock sitting in bins (bin cards)", async () => {
    await post("/bins/old-stock", {
      "B-4-3": [{ fabric: "Poly Cotton Royal (old stock)", rolls: 2, note: "Cancelled order, waiting for a decision" }],
      "B-4-2": [{ fabric: "Drill Sand (old stock)", rolls: 1, note: "Sample roll from the supplier" }],
    });
  });

  // Quick summary so the person running the seed can see the shape of the data.
  await step("mms", "summary", async () => {
    const rolls = await get("/rolls");
    const jobs = await get("/jobs");
    const deliveries = await get("/deliveries");
    const discs = await get("/discrepancies");
    log("mms", `     ${rolls.length} rolls (${rolls.filter((r) => r.remain > 0).length} with stock), ${jobs.length} jobs, ${deliveries.length} expected deliveries, ${discs.length} discrepancies (${discs.filter((d) => d.status === "OPEN").length} open)`);
  });
}
