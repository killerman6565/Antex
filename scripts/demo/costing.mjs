// Costing: factory settings (minute rate inputs) and six proposals for the cast customers and garments in different states.
// Garment types, SMVs and prices are not seeded here: Costing reads them from Settings (ref and robot sections).
import { get, put, post, step, log, isoOffset } from "./lib.mjs";

const n = (v) => { const x = parseFloat(String(v ?? "")); return isFinite(x) ? x : 0; };
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
let seq = 0;
const rid = (p) => `${p}${++seq}`;

// Monthly factory costs in rand. Names and groups match the app's default lines (modules/costing/lib/calc.ts DEFAULT_LINES).
const COST_LINES = [
  ["l1", "Direct labour wages", "Salaries and wages", 190000],
  ["l2", "Indirect labour and supervision", "Salaries and wages", 62000],
  ["l3", "Rent and rates", "Rental", 48000],
  ["l4", "Utilities", "Utilities", 38000],
  ["l5", "Maintenance and spares", "Overheads", 9500],
  ["l6", "Admin and other overheads", "Overheads", 14000],
  ["o1", "Accounting fees", "Overheads", 3500],
  ["o2", "Bank charges", "Overheads", 1800],
  ["o3", "Advertising and marketing", "Overheads", 1500],
  ["o4", "Depreciation", "Overheads", 8000],
  ["o5", "Courier services", "Overheads", 2200],
  ["o6", "Insurance", "Overheads", 4500],
  ["o7", "Entertainment", "Overheads", 800],
  ["o8", "Health and safety", "Overheads", 1500],
  ["o9", "Motor vehicle expenses", "Overheads", 6000],
  ["o10", "Printing and stationery", "Overheads", 1200],
  ["o11", "Office expenses", "Overheads", 2000],
  ["o12", "Security services", "Overheads", 7500],
  ["o13", "Dues and subscriptions", "Overheads", 1000],
  ["o14", "Telephone and IT", "Overheads", 4200],
  ["o15", "Travel and subsistence", "Overheads", 2500],
].map(([id, name, group, amount]) => ({ id, name, group, amount: String(amount), period: "monthly" }));

const SETTINGS = {
  operators: "36", daysPerMonth: "21", hoursPerDay: "8", efficiency: "60",
  costLines: COST_LINES,
  fyLabel: "FY ending Feb 2027", hoursPerWeek: "40", weekdaysInYear: "260", publicHolidays: "12", shutdownDays: "16", shortTimeDays: "0",
  rejectRate: "2", markup: "12", merchandiser: "0.60", financePct: "1.5", validityDays: "30",
  terms: "Prices are in ZAR, excluding VAT. Quoted for the quantity shown. Fabric price subject to exchange rate at order.",
};

// A port of calc() in modules/costing/lib/calc.ts, so the saved price and order value match what the page shows.
function minuteRate(s) {
  const productive = n(s.operators) * Math.max(0, n(s.daysPerMonth) - n(s.shortTimeDays)) * n(s.hoursPerDay) * 60 * (n(s.efficiency) / 100);
  const monthly = s.costLines.reduce((a, l) => a + (l.period === "annual" ? n(l.amount) / 12 : n(l.amount)), 0);
  return productive > 0 ? monthly / productive : 0;
}
function calc(p, s) {
  const b = p.blocks;
  const units = Math.max(1, n(p.units));
  const sumRows = (rows) => rows.reduce((a, r) => a + n(r.cost) * (r.qty === "" ? 1 : n(r.qty)), 0);
  const fabBase = b.fabric ? p.fabricRows.reduce((a, r) => a + n(r.costPerM) * n(r.rating), 0) : 0;
  const fabric = fabBase + fabBase * (n(p.shrinkage) / 100) + (b.fabric ? (n(p.freightUSD) * n(p.exchangeRate)) / units + n(p.duty) / units : 0);
  const smv = p.cmtRows.reduce((a, r) => a + n(r.smv), 0);
  const rate = p.rateOverride !== "" ? n(p.rateOverride) : minuteRate(s);
  const subtotal = fabric + (b.trims ? sumRows(p.trimRows) : 0) + (b.outwork ? sumRows(p.outworkRows) : 0) + (b.packaging ? sumRows(p.packRows) : 0)
    + (b.pattern ? n(p.patternTotal) / units : 0) + (b.cmt ? smv * rate : 0) + (b.transport ? n(p.transportTotal) / units : 0);
  const totalCost = subtotal + subtotal * (n(p.rejectRate) / 100) + subtotal * (n(p.markup) / 100);
  const finalCost = totalCost + (b.finance ? n(p.merchandiser) : 0) + (b.finance ? totalCost * (n(p.financePct) / 100) : 0);
  return { finalCost, orderValue: finalCost * units };
}

export async function seed() {
  const existing = await get("/costing/proposals");
  if (existing.length > 0) { log("costing", "proposals already seeded, skipping"); return; }

  let settings = await get("/costing/settings");
  await step("costing", "factory settings", async () => {
    // Only settings the client saved count: the operators, hours and efficiency come back worked out from the lines even on an empty database, so they say nothing about whether cost lines were entered.
    if (settings.costLines && settings.costLines.length > 0) return; // the client already entered their own
    await put("/costing/settings", SETTINGS);
    settings = await get("/costing/settings");
  });
  const s = { ...SETTINGS, ...settings, costLines: (settings.costLines && settings.costLines.length ? settings.costLines : COST_LINES) };
  log("costing", `     minute rate R ${minuteRate(s).toFixed(2)}`);

  // SMV per garment from Settings (set by the benchmark time study). Fallbacks keep the proposal usable if there is none.
  const smvOf = (name, fallback) => {
    const g = (settings.garments || []).find((x) => String(x.name).toLowerCase() === name.toLowerCase());
    return g && n(g.smv) > 0 ? g.smv : String(fallback);
  };

  const ALL = { fabric: true, trims: true, outwork: true, packaging: true, pattern: true, cmt: true, transport: true, finance: true };
  const day = (k) => new Date(Date.now() - k * 86400000).toISOString();
  // Each spec: customer, garment (exact Settings name), style, colour, size range, units, status, due in days, fabric, trims, extras.
  const specs = [
    { customer: "Savanna Sportswear", garment: "Golfers", style: "Club pique golfer", colour: "Navy, white, bottle green", sizes: "S to 3XL", units: 3000, status: "Approved", due: 42, age: 16, smv: 9,
      fabric: [["Cotton pique body", 78, 0.68], ["Rib collar and cuff", 95, 0.06]], shr: 4, freight: 0, fx: 0, duty: 0,
      trims: [["Buttons x3", 0.45, 3], ["Neck label and care label", 0.55, 1]], pack: [["Polybag and size sticker", 0.9, 1]], out: [["Embroidered club badge", 6.5, 1]], pattern: 3500, transport: 4200, notes: "Approved on the 3000 unit price. Badge supplied by customer." },
    { customer: "Harbour Workwear", garment: "Workwear pants", style: "Cargo work pants", colour: "Navy", sizes: "30 to 44", units: 3500, status: "Approved", due: 56, age: 25, smv: 14,
      fabric: [["Polycotton drill 245gsm", 64, 1.45]], shr: 3, freight: 0, fx: 0, duty: 0,
      trims: [["Zip 18cm", 3.2, 1], ["Buttons and rivets", 1.8, 1], ["Reflective tape 2m", 4.5, 2], ["Pocket bag", 2.2, 1]], pack: [["Polybag and hangtag", 1.4, 1]], out: [], pattern: 4800, transport: 6500, notes: "Repeat order. Reflective tape to SANS standard." },
    { customer: "Karoo Outfitters", garment: "Workwear shirt", style: "Safari work shirt", colour: "Khaki", sizes: "S to 4XL", units: 2400, status: "Sent", due: 35, age: 6, smv: 11,
      fabric: [["Poly-cotton poplin", 52, 1.55]], shr: 3, freight: 0, fx: 0, duty: 0,
      trims: [["Buttons x8", 0.35, 8], ["Interlining", 1.2, 1], ["Labels", 0.7, 1]], pack: [["Polybag and folding board", 1.6, 1]], out: [], pattern: 2200, transport: 3600, notes: "Sent to the buyer. Awaiting their sign-off." },
    { customer: "Harbour Workwear", garment: "Workwear jacket", style: "Site jacket, reflective", colour: "Orange and navy", sizes: "S to 3XL", units: 1200, status: "Costed", due: 60, age: 3, smv: 26,
      fabric: [["Polycotton drill 285gsm", 72, 2.1], ["Lining mesh", 38, 1.2]], shr: 3, freight: 0, fx: 0, duty: 0,
      trims: [["Front zip 70cm", 8.5, 1], ["Reflective tape 3m", 4.5, 3], ["Buttons and press studs", 3.2, 1], ["Labels", 0.7, 1]], pack: [["Polybag", 1.8, 1]], out: [], pattern: 3000, transport: 3800, notes: "Costed on the sample. Fabric quote valid 14 days." },
    { customer: "Pinnacle Retail", garment: "Dress", style: "Summer wrap dress", colour: "Print A, Print B", sizes: "6 to 18", units: 1800, status: "Draft", due: 75, age: 1, smv: 17,
      fabric: [["Printed viscose (imported)", 0, 0]], shr: 5, freight: 0, fx: 0, duty: 0, usdFabric: { desc: "Printed viscose", usdPerM: 3.1, m: 1.9 },
      trims: [["Invisible zip", 2.4, 1], ["Labels and hangtag", 1.5, 1]], pack: [["Hanger and polybag", 4.5, 1]], out: [], pattern: 3500, transport: 4800, notes: "Draft: waiting on the final fabric price from the importer." },
    { customer: "Karoo Outfitters", garment: "Chino", style: "Stretch chino", colour: "Stone, navy", sizes: "30 to 42", units: 2000, status: "Rejected", due: 50, age: 30, smv: 15,
      fabric: [["Stretch cotton twill", 88, 1.35]], shr: 4, freight: 0, fx: 0, duty: 0,
      trims: [["Zip", 2.6, 1], ["Button and rivets", 1.4, 1], ["Pocketing", 3.1, 1], ["Labels", 0.7, 1]], pack: [["Polybag and hangtag", 1.5, 1]], out: [], pattern: 3000, transport: 4000, notes: "Customer went with an imported price about 8% lower." },
  ];

  const made = [];
  for (const sp of specs) {
    await step("costing", `proposal: ${sp.customer} ${sp.style} (${sp.status})`, async () => {
      const fabricRows = sp.usdFabric
        ? [{ id: rid("f"), desc: sp.usdFabric.desc, costPerM: String(Math.round(sp.usdFabric.usdPerM * 18.2 * 100) / 100), rating: String(sp.usdFabric.m) }]
        : sp.fabric.map(([desc, cost, m]) => ({ id: rid("f"), desc, costPerM: String(cost), rating: String(m) }));
      const rows = (list) => list.map(([item, cost, qty]) => ({ id: rid("r"), item, cost: String(cost), qty: String(qty) }));
      const p = {
        id: uid(), customer: sp.customer, style: sp.style, garmentType: sp.garment, colour: sp.colour, sizeRange: sp.sizes,
        units: String(sp.units), dueDate: isoOffset(sp.due), status: sp.status, paymentTerms: "30 days", validityDays: "30",
        blocks: ALL, fabricRows, shrinkage: String(sp.shr), freightUSD: sp.usdFabric ? "850" : "0", exchangeRate: sp.usdFabric ? "18.2" : "0", duty: sp.usdFabric ? "9500" : "0",
        trimRows: rows(sp.trims), outworkRows: rows(sp.out), packRows: rows(sp.pack), patternTotal: String(sp.pattern),
        cmtRows: [{ id: rid("c"), op: sp.garment + " (takt study)", smv: smvOf(sp.garment, sp.smv) }],
        rateOverride: "", transportTotal: String(sp.transport), rejectRate: s.rejectRate, markup: s.markup, merchandiser: s.merchandiser, financePct: s.financePct,
        notes: sp.notes, showInternal: false, createdAt: day(sp.age), updatedAt: day(sp.age),
      };
      const c = calc(p, s);
      p.finalCost = Math.round(c.finalCost * 100) / 100;
      p.totalValue = Math.round(c.orderValue * 100) / 100;
      await put("/costing/proposals/" + p.id, p);
      made.push(p);
    });
  }

  // One approved proposal pushed to Order Management, so the "Pushed" column shows. It creates an order awaiting a PO.
  await step("costing", "push one approved proposal to Order Management", async () => {
    const p = made.find((x) => x.status === "Approved" && x.garmentType === "Workwear pants");
    if (p) await post("/costing/proposals/" + p.id + "/push");
  });
}
