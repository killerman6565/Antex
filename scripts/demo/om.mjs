// Order Management demo data: orders at every stage and health state, critical path dates, quality records.
// Everything goes through the HTTP API (/api/om/...) so the server's own validation and derived fields run.
// All names come from cast.mjs; dates are relative to the day the seed runs.
import { get, post, put, patch, step, log, isoOffset } from "./lib.mjs";
import { CUSTOMERS, GARMENTS, LINES, STAFF, SUPPLIERS } from "./cast.mjs";

const S = "om";

// ---------- date helpers (plain yyyy-mm-dd strings, UTC arithmetic so nothing shifts with the time zone) ----------
const TODAY = isoOffset(0);
const toD = (s) => new Date(s + "T00:00:00Z");
export const addD = (s, n) => { const d = toD(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = (s) => toD(s).getUTCDay();
const bizBefore = (s) => { while (dow(s) === 0 || dow(s) === 6) s = addD(s, -1); return s; };
const bizAfter = (s) => { while (dow(s) === 0 || dow(s) === 6) s = addD(s, 1); return s; };
const off = (n) => bizBefore(addD(TODAY, n));          // a working day on or before today + n
const gap = (a, b) => Math.round((toD(b) - toD(a)) / 86400000);
const minD = (a, b) => (a < b ? a : b);
const monday = (s) => addD(s, -((dow(s) + 6) % 7));
const LW = addD(monday(TODAY), -7);                      // Monday of the last full week (the Quality meeting opens on it)

// ---------- critical path template, as seeded by the server (controlPanel.ts SEED_STEPS) ----------
// [key, lead days]. Dispatch (s21) is the end. s20 (Book DC) runs in parallel, 14 days before dispatch.
const CHAIN = [["s1", 0], ["s2", 3], ["s3", 7], ["labdip", 0], ["s4", 7], ["s5", 7], ["s6", 3], ["s11", 3], ["s12", 7], ["s13", 14], ["s14", 3], ["s15", 7], ["s16", 0], ["s17a", 0], ["s17", 0], ["s18", 0], ["s19", 1], ["s21", 0]];
const REPEAT_OFF = ["s4", "s5", "s6", "s11", "s12", "s15"]; // left off a repeat style (Fit steps, final amendments, seal)
const RESUB_LEAD = { s6: 12, s14: 14 };                     // resubmission lead days: Fit 12, PPS 14

// Same forward pass the front end uses (lib/criticalPath.ts finishDays/buildPlan).
export function buildPlan({ repeat = false, pd = 0, resub = [] }) {
  const keys = [];
  const finish = {};
  let f = 0;
  const add = (k, lead) => { f += lead; keys.push(k); finish[k] = f; };
  for (const [k, lead] of CHAIN) {
    if (repeat && REPEAT_OFF.includes(k)) continue;
    add(k, k === "s17" ? pd : lead);
    if (resub.includes(k)) add(k + "~r1", RESUB_LEAD[k]);
  }
  const targets = (D) => { const t = {}; for (const k of keys) t[k] = addD(D, finish[k] - f); t.s20 = addD(D, -14); return t; };
  return { keys, finish, total: f, targets };
}

// Actual dates for an open order: every step up to doneKey. Slip is how many days behind target the latest step ran
// (it ramps up over the earlier steps); a negative slip means ahead of target on every step.
function openActs(plan, T, doneKey, slip) {
  const upto = plan.keys.slice(0, plan.keys.indexOf(doneKey) + 1);
  const acts = {};
  upto.forEach((k, i) => {
    const v = slip > 0 ? Math.round((slip * (i + 1)) / upto.length) : slip;
    acts[k] = minD(TODAY, addD(T[k], v));
  });
  if (upto.includes("s16") && T.s20 < addD(TODAY, -1)) acts.s20 = minD(TODAY, addD(T.s20, Math.max(0, Math.round(slip / 2))));
  return { acts, upto };
}

// Actual dates for a dispatched order: the approval and production steps plus the dispatch itself.
function histActs(plan, T, dispDate, D) {
  const s = gap(D, dispDate); // + = late
  const keys = ["s6", "s6~r1", "s14", "s14~r1", "s16", "s17a", "s17", "s18", "s19"].filter((k) => plan.keys.includes(k));
  const acts = {};
  keys.forEach((k, i) => { acts[k] = addD(T[k], s > 0 ? Math.round((s * (i + 1)) / (keys.length + 1)) : s); });
  acts.s21 = dispDate;
  return { acts, upto: [...keys, "s21"] };
}

// ---------- catalogue ----------
const CLIENT_OF = Object.fromEntries(GARMENTS.map((g) => [g.name, g.customer]));
const initials = (c) => c.split(/\s+/).map((w) => w[0]).join("").toUpperCase();
const STYLES = {
  "Golfers": [["Pro Pique Golfer", "Cotton-poly pique, embroidered chest logo"], ["Club Stripe Golfer", "Yarn-dyed stripe jersey, 3-button placket"]],
  "Workwear pants": [["Utility Cargo Pant", "Cotton drill, six pockets, triple stitched"], ["Heavy Duty Work Trouser", "Poly-cotton twill, knee pad pockets"]],
  "Workwear jacket": [["Storm Work Jacket", "Water-resistant shell, quilted lining"], ["Hi-Vis Bomber", "Reflective tape, zip front"]],
  "Workwear shirt": [["Drill Work Shirt", "Cotton drill, chest pockets, logo embroidery"], ["Ranger Bush Shirt", "Lightweight poplin, roll-up sleeves"]],
  "Chino": [["Slim Stretch Chino", "Cotton elastane twill, slim leg"], ["Classic Fit Chino", "Cotton twill, regular leg"]],
  "Dress": [["A-line Summer Dress", "Printed viscose, lined bodice"], ["Wrap Day Dress", "Crepe, tie waist"]],
  "Girls hot shorts": [["Girls Denim Hot Short", "Stretch denim, frayed hem"], ["Girls Cotton Hot Short", "Cotton twill, elastic waist"]],
  "Boxer": [["Everyday Boxer 3-pack", "Combed cotton, covered elastic"], ["Sport Boxer Brief", "Cotton elastane, flat seams"]],
};
const COLOURS = ["Navy", "Charcoal", "Forest green", "Stone", "Black", "Sky blue", "Burgundy", "Khaki", "White", "Safety orange"];
const [CAPE, NATAL, EASTERN, DYE] = SUPPLIERS;
const [SIPHO, MEGAN, KABELO, YUSUF] = STAFF;

// ---------- the orders ----------
// Open orders say where they are (done = last critical path step recorded, slip = days behind target, a = days since).
// Their delivery date is worked back from that, so status, steps and dates always agree.
// Dispatched ones give D (days from today, negative) and disp (days after delivery date the goods left).
const OPEN = [
  // late or at risk
  { key: "O1", g: "Workwear pants", qty: 3000, pd: 8, type: "CMT", status: "Part Delivered", done: "s19", slip: 3, a: 6, lines: ["Line 3"], cutAll: true, partDisp: 1800, prio: "High", late: "Quality failure or rework", variances: -1200,
    comments: "1,800 delivered. Balance of 1,200 held back for rework of waistband topstitching. Customer informed.", lateStep: ["Quality failure or rework", "Waistband topstitching failed final inspection on 1,200 pairs."] },
  { key: "O2", g: "Boxer", qty: 6000, pd: 15, type: "Full Supply", status: "Packing", done: "s17", slip: 4, a: 1, lines: ["Line 1", "Line 2"], cutAll: true, prio: "High",
    moved: { back: 14, reason: "Customer moved the date out", cause: "customer", notes: "Customer pushed the DC slot by two weeks." }, lateStep: ["Line capacity full", "Two lines shared with the golfer order for a week."],
    comments: "Packing in progress. QC inspection booked for Monday." },
  { key: "O3", g: "Chino", qty: 2500, pd: 6, type: "Stitch", status: "On-Line", done: "s17a", slip: 9, a: 1, lines: ["Line 4"], cutAll: true, prio: "High", late: "Material late from supplier", trims: false,
    comments: `Fabric from ${NATAL} arrived 9 days late. Sewing started on a partial cut.`, lateStep: ["Material late from supplier", `${NATAL} delivered nine days after the confirmed date.`] },
  { key: "O5", g: "Golfers", qty: 3200, pd: 8, type: "Full Supply", status: "On-Line", done: "s17a", slip: 3, a: 1, lines: ["Line 2"], cutAll: true, prio: "High",
    moved: { back: 7, reason: "Our material or trims were late", cause: "internal", notes: `Re-dyed ribs from ${DYE} arrived three days late.` }, lateStep: ["Trims late", "Neck labels short at the line; topped up from stores."],
    comments: "On Line 2. Date moved by us, so OTIF is still judged on the first date." },
  { key: "O19", g: "Workwear jacket", qty: 2600, pd: 7, type: "CMT", status: "Outwork", done: "s16", slip: 0, a: 1, lines: ["Line 3"], cutAll: true, prio: "Medium",
    comments: "Logos out for embroidery; due back in three days." },
  // close to dispatch
  { key: "O4", g: "Dress", qty: 1800, pd: 5, type: "Full Supply", status: "Production Complete", done: "s18", slip: -2, a: 0, lines: ["Line 2"], cutAll: true, prio: "Medium", comments: "Packed. Waiting for the QC (RBA) inspection booking." },
  { key: "O6", g: "Workwear jacket", qty: 1400, pd: 4, type: "CMT", status: "Ready to Go", done: "s19", slip: -5, a: 1, lines: ["Line 4"], cutAll: true, prio: "Medium", comments: "Cartons labelled. Collection booked for Monday." },
  { key: "O7", g: "Workwear shirt", qty: 4200, pd: 10, type: "Stitch", status: "On-Line", done: "s17a", slip: -1, a: 2, lines: ["Line 1"], cutAll: true, prio: "Medium" },
  { key: "O18", g: "Girls hot shorts", qty: 2800, pd: 7, type: "CMT", status: "Prepping", done: "s16", slip: 1, a: 1, lines: ["Line 4"], cutAll: true, repeat: true, prio: "Medium",
    comments: "Repeat of last season's style. Pattern and fit carried over, no seal needed." },
  // cutting and material
  { key: "O8", g: "Boxer", qty: 5000, pd: 12, type: "Full Supply", status: "Cut", done: "s16", slip: 0, a: 1, lines: ["Line 3"], cutAll: true, prio: "Medium" },
  { key: "O10", g: "Workwear pants", qty: 3800, pd: 10, type: "CMT", status: "Material received", done: "s14", slip: 0, a: 1, matOff: -1, prio: "Medium",
    ready: { ok: ["Material", "Cotton", "Buttons", "Elastic", "Neck labels", "Tapes", "Fusing"], no: ["Cutting", "Washcare labels", "Vinyl stickers"] },
    comments: `Fabric received from ${CAPE}. Waiting for the seal sample before cutting.` },
  { key: "O9", g: "Girls hot shorts", qty: 2500, pd: 6, type: "CMT", status: "Issued for cutting", done: "s13", slip: 0, a: 1, matOff: -2, prio: "Medium",
    ready: { ok: ["Material"], no: ["Cutting"] }, comments: `Denim from ${EASTERN} received and issued to the cutting room. Cutting starts once the PPS is approved.` },
  // on hold
  { key: "O11", g: "Workwear shirt", qty: 2200, pd: 6, type: "Stitch", status: "Paused", done: "s12", slip: 7, a: 2, matOff: 10, prio: "High",
    ready: { ok: [], no: ["Material", "Cutting"] }, lateStep: ["Customer approval late", "Shade change requested after PPS comments; waiting for a new lab dip."],
    comments: "ON HOLD: customer wants a shade change after PPS comments. No cutting until the new lab dip is approved." },
  // pre-production
  { key: "O12", g: "Golfers", qty: 4500, pd: 11, type: "Full Supply", status: "Material received", done: "s11", slip: 1, a: 1, matOff: -3, resub: ["s6"], prio: "Medium",
    pin: { s6: () => minD(addD(LW, 3), addD(TODAY, -3)), "s6~r1": () => minD(addD(LW, 9), addD(TODAY, -1)) },
    ready: { ok: ["Material"], no: [] }, comments: `Fit resubmitted once (armhole). Pique from ${CAPE} arrived early and is in stores.` },
  { key: "O13", g: "Chino", qty: 2500, pd: 6, type: "Stitch", status: "Awaiting material", done: "s5", slip: 0, a: 2, skipLab: true, prio: "Medium", comments: "Fit sample made. No lab dip needed on this colour." },
  { key: "O14", g: "Workwear jacket", qty: 2000, pd: 5, type: "CMT", status: "Awaiting material", done: "s3", slip: 1, a: 1, prio: "Medium" },
  { key: "O15", g: "Boxer", qty: 6000, pd: 15, type: "Full Supply", status: "Awaiting material", done: "s2", slip: 0, a: 1, prio: "Medium", comments: "Costing submitted. Waiting for the PO." },
  // booked, nothing started
  { key: "O16", g: "Dress", qty: 3000, pd: 8, type: "Full Supply", status: "Awaiting material", D: 105, prio: "Low" },
  { key: "O17", g: "Workwear jacket", qty: 1800, pd: 5, type: "CMT", status: "Awaiting material", D: 140, prio: "Low" },
  { key: "N5", g: "Workwear shirt", qty: 3000, pd: 8, type: "Stitch", status: "Awaiting material", D: 62, prio: "Low" },
  { key: "N6", g: "Golfers", qty: 4000, pd: 10, type: "Full Supply", status: "Awaiting material", D: 80, prio: "Low" },
  { key: "N7", g: "Workwear pants", qty: 3500, pd: 9, type: "CMT", status: "Awaiting material", D: 95, prio: "Low" },
  { key: "N8", g: "Chino", qty: 2500, pd: 6, type: "Stitch", status: "Awaiting material", D: 120, prio: "Low" },
  // cancelled
  { key: "C1", g: "Chino", qty: 2000, pd: 6, type: "Stitch", status: "Cancelled", done: "s14", slip: 0, a: 9, prio: "Medium", cancel: true, pin: { s14: () => addD(LW, 2) },
    comments: "Cancelled by the customer after the PPS was rejected (shade variation against the approved lab dip)." },
  { key: "C2", g: "Golfers", qty: 1500, pd: 5, type: "Full Supply", status: "Cancelled", D: -42, prio: "Low", comments: "Customer dropped the style before cutting." },
];

const HIST = [
  // October
  { key: "H1", g: "Workwear jacket", qty: 1800, pd: 5, type: "CMT", D: -27, disp: -1, lines: ["Line 4"] },
  { key: "H2", g: "Workwear pants", qty: 4000, pd: 10, type: "CMT", D: -21, disp: 4, late: "Material late from supplier", lines: ["Line 3"], comments: `Fabric from ${NATAL} was four days late.` },
  { key: "H3", g: "Chino", qty: 2800, pd: 7, type: "Stitch", D: -15, disp: -2, lines: ["Line 1"], moved: { back: 7, reason: "Customer moved the date out", cause: "customer", notes: "Store opening pushed back." } },
  { key: "H4", g: "Dress", qty: 2000, pd: 5, type: "Full Supply", D: -8, disp: -1, trims: false, lines: ["Line 2"], comments: "Swing tags arrived late but the order still left on time." },
  { key: "H5", g: "Boxer", qty: 5000, pd: 12, type: "Full Supply", D: -1, disp: 0, lines: ["Line 1", "Line 2"] },
  // September
  { key: "H6", g: "Chino", qty: 3000, pd: 8, type: "Stitch", D: -58, disp: -3, lines: ["Line 1"] },
  { key: "H7", g: "Workwear jacket", qty: 1500, pd: 5, type: "CMT", D: -45, disp: 6, late: "Trims late", trims: false, lines: ["Line 4"], comments: "Zips and reflective tape arrived a week late." },
  { key: "H8", g: "Girls hot shorts", qty: 3500, pd: 9, type: "CMT", D: -38, disp: -1, resub: ["s6"], lines: ["Line 2"] },
  { key: "H9", g: "Golfers", qty: 4200, pd: 10, type: "Full Supply", D: -35, disp: 0, lines: ["Line 2", "Line 3"] },
  // August
  { key: "H10", g: "Workwear pants", qty: 3200, pd: 8, type: "CMT", D: -70, disp: -1, lines: ["Line 3"] },
  { key: "H11", g: "Workwear shirt", qty: 2600, pd: 7, type: "Stitch", D: -80, disp: -2, short: 2540, variances: -60, lines: ["Line 1"], comments: "60 units short on the final count." },
  { key: "H12", g: "Boxer", qty: 5500, pd: 13, type: "Full Supply", D: -88, disp: -1, lines: ["Line 1", "Line 2"] },
  // July
  { key: "H13", g: "Dress", qty: 2400, pd: 6, type: "Full Supply", D: -100, disp: 5, late: "Customer approval late", resub: ["s14"], lines: ["Line 2"], comments: "PPS resubmitted once; delivery date missed by five days." },
  { key: "H14", g: "Chino", qty: 3300, pd: 8, type: "Stitch", D: -112, disp: -1, lines: ["Line 1"] },
  { key: "H15", g: "Workwear jacket", qty: 1200, pd: 4, type: "CMT", D: -120, disp: -2, lines: ["Line 4"] },
  // June
  { key: "H16", g: "Golfers", qty: 3000, pd: 8, type: "Full Supply", D: -137, disp: -1, lines: ["Line 2"] },
  { key: "H17", g: "Girls hot shorts", qty: 2000, pd: 5, type: "CMT", D: -128, disp: 3, late: "Machine breakdown", lines: ["Line 4"] },
  // May
  { key: "H18", g: "Workwear pants", qty: 3600, pd: 9, type: "CMT", D: -160, disp: -1, lines: ["Line 3"] },
  { key: "H19", g: "Boxer", qty: 6000, pd: 14, type: "Full Supply", D: -165, disp: 7, late: "Material late from supplier", lines: ["Line 1", "Line 2"], comments: `${CAPE} short-shipped the elastic.` },
];

const R = {}; // key -> { id, no, client, decisions: [{ stepKey, date, outcome, stage }] }
let seq = 0;

// ---------- one order, with its critical path ----------
async function makeOrder(s) {
  seq++;
  const client = CLIENT_OF[s.g];
  const [style, description] = STYLES[s.g][seq % STYLES[s.g].length];
  const hist = !s.status; // history rows are dispatched
  const plan = buildPlan({ repeat: !!s.repeat, pd: s.pd, resub: s.resub || [] });

  const D = s.done ? off(-(s.a ?? 1) - (s.slip ?? 0) + (plan.total - plan.finish[s.done])) : off(s.D);
  const T = plan.targets(D);
  let acts = {};
  let upto = [];
  let dispDate = null;
  if (hist) {
    dispDate = s.disp > 0 ? bizAfter(addD(D, s.disp)) : bizBefore(addD(D, s.disp));
    ({ acts, upto } = histActs(plan, T, dispDate, D));
  } else if (s.done) {
    ({ acts, upto } = openActs(plan, T, s.done, s.slip ?? 0));
  }
  if (s.skipLab) delete acts.labdip;
  for (const [k, fn] of Object.entries(s.pin || {})) if (acts[k]) acts[k] = fn();

  const past16 = upto.includes("s16");
  const mat = s.matOff !== undefined ? addD(TODAY, s.matOff) : past16 ? addD(acts.s16, -5) : "";
  const started = acts.s17a || null;
  const ended = acts.s17 || null;
  if (s.partDisp) dispDate = minD(TODAY, addD(acts.s19, 1));

  const body = {
    client, deliveryDate: D, orderNo: `${initials(client)}-26-${String(1000 + seq * 7).padStart(4, "0")}`, styleName: style, description,
    colour: COLOURS[(seq * 3) % COLOURS.length], orderedQuantity: s.qty, materialDeliveryDate: mat,
    cutQuantity: hist || s.cutAll ? s.qty : 0, dispatchedQuantity: hist ? (s.short ?? s.qty) : (s.partDisp ?? 0), variances: s.variances ?? 0,
    garmentType: s.g, orderType: s.type, status: hist ? "Dispatched" : s.status, comments: s.comments ?? null,
    dispatchedDate: dispDate, lateReason: s.late ?? null, noDeliveryDate: false, trimsOnTime: s.trims ?? (hist ? true : null),
    productionStartDate: started, productionEndDate: ended, productionLines: s.lines || [], priority: s.prio || "Medium",
  };
  const created = await post("/om/orders", body);
  const id = String(created.id);
  const rec = (R[s.key] = { id, no: body.orderNo, client, D, dispDate, decisions: [] });

  // expected production days and repeat style (a repeat style leaves off the Fit steps and the seal)
  await put(`/om/cp-details/order/${id}`, { isRepeat: !!s.repeat, productionDays: s.pd });
  if (s.skipLab) await put(`/om/cp-details/step/${id}/labdip`, { skipped: true });

  // production readiness: everything ready once cutting has happened, else as described
  if (past16) await put(`/om/cp-readiness/${id}/all`, { status: "ready" });
  else if (s.ready) {
    for (const item of s.ready.ok) await put(`/om/cp-readiness/${id}`, { item, status: "ready" });
    for (const item of s.ready.no) await put(`/om/cp-readiness/${id}`, { item, status: "not_ready" });
  }

  // approval outcomes (Fit = s6, PPS = s14), then every actual date in template order
  const outcome = async (base, stage) => {
    if (!acts[base]) return;
    if ((s.resub || []).includes(base)) {
      const why = stage === "Fit" ? "Armhole too tight on size M; measurement 1 cm under spec." : "Shade variation between bulk and the approved lab dip.";
      await put(`/om/cp-details/step/${id}/${base}`, { outcome: "resubmit", failReason: why });
      rec.decisions.push({ stepKey: base, date: acts[base], outcome: "resubmit", stage, notes: why });
      if (acts[base + "~r1"]) {
        await put(`/om/cp-details/step/${id}/${base}~r1`, { outcome: "pass" });
        rec.decisions.push({ stepKey: base + "~r1", date: acts[base + "~r1"], outcome: "pass", stage });
      }
    } else if (s.cancel && base === "s14") {
      const why = "Customer rejected the PPS: shade variation against the approved lab dip. Order cancelled.";
      await put(`/om/cp-details/step/${id}/${base}`, { outcome: "cancel", failReason: why });
      rec.decisions.push({ stepKey: base, date: acts[base], outcome: "cancel", stage, notes: why });
    } else {
      await put(`/om/cp-details/step/${id}/${base}`, { outcome: "pass" });
      rec.decisions.push({ stepKey: base, date: acts[base], outcome: "pass", stage });
    }
  };
  await outcome("s6", "Fit");
  await outcome("s14", "PPS");

  if (s.lateStep && s.done) {
    const lastKey = upto[upto.length - 1];
    await put(`/om/cp-details/step/${id}/${lastKey}`, { lateReason: s.lateStep[0], lateNotes: s.lateStep[1] });
  }
  for (const k of plan.keys.concat("s20")) {
    if (acts[k]) await put(`/om/critical-path/${id}/${encodeURIComponent(k)}`, { actualDate: acts[k] });
  }

  // a delivery date that moved after booking, with who caused it (decides which date OTIF uses)
  if (s.moved) {
    await post("/om/order-date-changes", { orderId: id, oldDate: addD(D, -s.moved.back), newDate: D, reason: s.moved.reason, notes: s.moved.notes, cause: s.moved.cause });
  }
  return `${body.orderNo} ${s.g} ${D}`;
}

// ---------- the seed ----------
export async function seed() {
  let existing;
  try { existing = await get("/om/orders"); } catch (e) { log(S, `cannot reach Order Management: ${e.message}`); return; }
  if (Array.isArray(existing) && existing.length) { log(S, "om already seeded, skipping"); return; }

  // 1. Settings: customers and lines come from Settings (ref section). Make sure the cast is there and active,
  //    and switch off the starter customers and lines the Order Management tables are created with.
  await step(S, "customers and lines level with the cast", async () => {
    let cfg = await get("/om/config");
    const has = (list, n) => list.find((x) => x.name.toLowerCase() === n.toLowerCase());
    for (const c of CUSTOMERS) if (!has(cfg.customers, c)) await post("/om/config/customers", { name: c });
    for (const l of LINES) if (!has(cfg.lines, l)) await post("/om/config/lines", { name: l });
    cfg = await get("/om/config");
    for (const c of CUSTOMERS) { const x = has(cfg.customers, c); if (x && !x.active) await patch(`/om/config/customers/${x.id}`, { active: true }); }
    for (const l of LINES) { const x = has(cfg.lines, l); if (x && !x.active) await patch(`/om/config/lines/${x.id}`, { active: true }); }
    for (const n of ["Northwind Apparel", "Bluecrest Workwear", "Summit Uniforms"]) { const x = has(cfg.customers, n); if (x && x.active) await patch(`/om/config/customers/${x.id}`, { active: false }); }
    for (const n of ["Line 5", "Model Line 1", "Model Line 2"]) { const x = has(cfg.lines, n); if (x && x.active) await patch(`/om/config/lines/${x.id}`, { active: false }); }
    const missing = GARMENTS.filter((g) => !(cfg.garments || []).includes(g.name)).map((g) => g.name);
    if (missing.length) log(S, `WARNING garment types not in Settings yet (run the ref section): ${missing.join(", ")}`);
  });

  // 2. The critical path template. On a brand-new database the approval, seal, readiness and production-days
  //    flags are not set (the server sets them before it seeds the steps), so set them here if they are missing.
  await step(S, "critical path template flags", async () => {
    const cfg = await get("/om/config");
    const want = { s6: { needsOutcome: true }, s14: { needsOutcome: true }, s15: { needsLateReason: true }, s16: { needsReadiness: true }, s17: { usesProductionDays: true } };
    const wrong = cfg.steps.some((s) => want[s.key] && Object.entries(want[s.key]).some(([k, v]) => !!s[k] !== v));
    if (!wrong) return;
    await put("/om/config/steps", { steps: cfg.steps.map((s) => ({ ...s, ...(want[s.key] || {}) })) });
  });

  // 3. Orders: open ones first (nearest delivery date last), then dispatched history.
  for (const s of OPEN) await step(S, `order ${s.key}`, () => makeOrder(s));
  for (const s of HIST) await step(S, `history ${s.key}`, () => makeOrder(s));
  log(S, `${Object.keys(R).length} orders created`);

  // 4. Factory capacity: monthly capacity and each customer's share (Factory Capacity View).
  await step(S, "factory capacity and allocations", async () => {
    const shares = [22, 28, 25, 25]; // adds to 100, in CUSTOMERS order
    const allocations = {};
    CUSTOMERS.forEach((c, i) => { allocations[c] = shares[i] ?? 0; });
    await put("/om/factory-capacity", { monthlyCapacity: 32000, allocations });
  });

  await seedQuality();
  log(S, "done");
}

// ---------- quality: DC rejects, corrective actions, audit findings ----------
async function seedQuality() {
  const dc = {};
  const reject = async (name, key, day, qty, reason, notes) => {
    const o = R[key];
    if (!o) return;
    const r = await post("/om/quality/dc-rejects", { orderId: o.id, orderNo: o.no, client: o.client, day: minD(TODAY, day), qty, reason, notes });
    dc[name] = { id: r.id, day: minD(TODAY, day), key };
  };
  const sent = (k) => R[k]?.dispDate || TODAY;
  await step(S, "DC rejects", async () => {
    await reject("R1", "H2", addD(sent("H2"), 3), 120, "Quality defect", "Open side seams found at DC inspection on 120 pairs.");
    await reject("R2", "H4", addD(LW, 3), 85, "Wrong or missing labels or swing tags", "Swing tags missing on 85 dresses from two cartons.");
    await reject("R3", "H7", addD(sent("H7"), 2), 200, "Packing or carton issue", "Crushed cartons; 200 jackets repacked at the DC.");
    await reject("R4", "H11", addD(sent("H11"), 2), 150, "Short quantity", "Carton count short against the ASN.");
    await reject("R5", "H5", addD(sent("H5"), 1), 60, "Documents or ASN error", "ASN quantity did not match the delivery note.");
    await reject("R6", "H1", addD(sent("H1"), 2), 40, "Quality defect", "Zip puckering on 40 jackets.");
  });

  const dec = (key, stepKey) => (R[key]?.decisions || []).find((d) => d.stepKey === stepKey);
  const action = (key, over) => {
    const o = R[key];
    return post("/om/quality/actions", { orderId: o ? o.id : "", orderNo: o ? o.no : "", client: o ? o.client : "", ...over });
  };
  const closed = (src, owner, signer) => ({ owner, due: addD(src, 14), signedBy: signer, signedOn: minD(TODAY, addD(src, 12)), status: "closed" });

  await step(S, "corrective actions", async () => {
    const h8 = dec("H8", "s6");
    if (h8) await action("H8", {
      stage: "Fit", stepKey: "s6", sourceDate: h8.date, problem: "Fit approval failed (resubmit): armhole too tight on size M, measurement 1 cm under spec.", value: "1 cm under spec",
      whys: ["Armhole graded from the wrong base size", "Grade rules not updated after the last block change", "Pattern room works from printed grade sheets", "No second check of graded sizes before the fit sample is cut", "The fit checklist has no grading step"],
      rootCause: "Out-of-date grade sheet and no second check before the fit sample is cut.", solution: "Grade rules locked in the pattern system. A second person checks the size set before any fit sample is cut.",
      result: "The next three fit submissions passed first time.", ...closed(h8.date, MEGAN, SIPHO),
    });
    const h13 = dec("H13", "s14");
    if (h13) await action("H13", {
      stage: "PPS", stepKey: "s14", sourceDate: h13.date, problem: "PPS approval failed (resubmit): shade variation between the bulk fabric and the approved lab dip.", value: "Delta E above limit",
      whys: ["Bulk dyed in a different batch from the lab dip", "Dye house matched by eye", "No shade band agreed before bulk dyeing", "Lab dip approved on a different fibre blend", "Process did not require a bulk-to-lab-dip check"],
      rootCause: "No agreed shade tolerance and no bulk-to-lab-dip check before cutting.", solution: `Shade band agreed with ${DYE} and a bulk shade check added before fabric is released to cutting.`,
      result: "Four bulk lots since checked in; none rejected.", ...closed(h13.date, KABELO, SIPHO),
    });
    if (dc.R1) await action("H2", {
      stage: "DC", stepKey: "dc:" + dc.R1.id, sourceDate: dc.R1.day, problem: "DC rejected 120 units: open side seams found at the DC inspection.", value: "120 units",
      whys: ["Side seam stitch length too long on one machine", "Machine setting changed after a needle change", "No setting check after needle changes", "Line checker only samples hems and zips", "Inspection plan has no side seam check"],
      rootCause: "Stitch length drifted after a needle change and the inline check did not cover side seams.", solution: "Stitch length recorded at every needle change. Side seam added to the inline check plan.",
      result: "No side seam rejects on the next six deliveries.", ...closed(dc.R1.day, YUSUF, MEGAN),
    });
    if (dc.R3) await action("H7", {
      stage: "DC", stepKey: "dc:" + dc.R3.id, sourceDate: dc.R3.day, problem: "DC rejected 200 units: crushed cartons, jackets repacked at the DC.", value: "200 units",
      whys: ["Cartons collapsed in the truck", "Too many cartons stacked on the pallet", "Pallet plan not followed", "Carton board grade lower than the spec", "Packaging supplier changed without notice"],
      rootCause: "Lower-grade carton board and no pallet stacking limit.", solution: "Carton spec fixed with the supplier and a stacking limit of four high added to the packing instruction.",
      result: "No carton damage on the last five loads.", ...closed(dc.R3.day, KABELO, SIPHO),
    });
    const c1 = dec("C1", "s14");
    if (c1) await action("C1", {
      stage: "PPS", stepKey: "s14", sourceDate: c1.date, problem: "PPS approval failed and the order was cancelled: shade variation against the approved lab dip.", value: "2,000 units lost",
      whys: ["Bulk shade outside the lab dip", "Dye lot not checked before cutting", "", "", ""], rootCause: "", solution: "", owner: MEGAN, due: addD(TODAY, 5), status: "open",
    });
    await action(null, {
      stage: "Other", problem: "Recurring loose threads found in the RBA audits on Lines 1 and 2 for six weeks running.", value: "Top defect",
      whys: ["Thread trimming left to the end of line", "Trimmers are short in the afternoon", "Absenteeism on Mondays and Fridays", "", ""], rootCause: "", solution: "", owner: YUSUF, due: addD(TODAY, 7), status: "open",
    });
    await action(null, {
      stage: "Other", problem: "Pressing marks on dark colours after steaming on Line 3.", value: "Shine on 3 styles",
      whys: ["Press temperature too high", "Gauge not checked at start of shift", "", "", ""], rootCause: "", solution: "", owner: KABELO, due: addD(TODAY, -6), status: "open", // overdue: shows in red
    });
  });

  // Eight weeks of audit findings, falling over time: loose threads down from the 40s to the teens.
  await step(S, "audit findings", async () => {
    const TREND = {
      "Loose or untrimmed threads": [46, 40, 42, 33, 28, 24, 19, 15],
      "Open seam": [12, 14, 10, 9, 11, 6, 5, 4],
      "Skipped stitch": [10, 7, 8, 6, 7, 5, 4, 4],
      "Pressing or finish": [9, 8, 6, 7, 5, 5, 3, 2],
      "Stain or dirt": [8, 6, 9, 5, 4, 5, 3, 3],
      "Measurement out of spec": [5, 4, 6, 3, 2, 3, 2, 1],
      "Label or swing tag": [0, 3, 0, 4, 0, 2, 0, 2],
    };
    const WEEK_ORDERS = [["H11", "H12"], ["H9", "H10"], ["H8", "H9"], ["H6", "H7"], ["H3", "H4"], ["H1", "H2"], ["O7", "H5"], ["O2", "O3", "O5"]];
    const mon = monday(TODAY);
    for (let w = 0; w < 8; w++) {
      let j = 0;
      for (const [defect, qs] of Object.entries(TREND)) {
        const qty = qs[w];
        if (!qty) continue;
        const o = R[WEEK_ORDERS[w][j++ % WEEK_ORDERS[w].length]];
        await post("/om/quality/audit-findings", {
          day: minD(TODAY, addD(mon, -7 * (7 - w) + 2)), source: w % 3 === 2 ? "Internal audit" : "RBA report",
          orderId: o ? o.id : "", orderNo: o ? o.no : "", client: o ? o.client : "", defect, qty, notes: "",
        });
      }
    }
  });
}
