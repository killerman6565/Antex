import { randomBytes } from "node:crypto";
import { loadTargets, targetsFor } from "./targets";
import { Router, type IRouter } from "express";
import { tracked, added } from "./history";
import { query } from "../lib/pg";
import { requirePerm } from "./perm";
import { hashPin, isValidPin } from "../lib/tabletPin";
import { text, num, fail, bad, missing, int, bool, dayStr, settings, setSetting, checkSetting, scopeOf, actor, event } from "./util";
import { shiftOf, daysBetween, saToday, pieceLenFromText, cordCodeFromLace } from "@workspace/production-calc/antex";
import { freshen } from "./engine";
import { SETUP_FIELDS, SETUP_RESULT_FIELDS, SETTINGS } from "./defaults";

// Masters: what back office owns so that four departments never keep four versions of the truth. Mounted at /api/ax.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const admin = requirePerm("ax.admin");
const edit = requirePerm("ax.edit");

// Everything the screens need once, at the start: departments, machines, routes, packaging, reasons, settings.
router.get("/lookups", view, async (req, res) => {
  try {
    const [departments, machines, routes, packaging, reasons, st, scope, targets] = await Promise.all([
      query("SELECT * FROM ax_departments ORDER BY sort"),
      query("SELECT code, name, dept, grp, kind, make, heads, active, status, sort, notes, in_rate AS \"inRate\", (est AND dept = 'weaving' AND heads > 1) AS est FROM ax_machines WHERE active ORDER BY sort, code"),
      query("SELECT * FROM ax_routes ORDER BY key"),
      query("SELECT * FROM ax_packaging ORDER BY sort"),
      query("SELECT id, kind, dept, name, off_standard AS \"offStandard\", (SELECT coalesce(array_agg(t.dept ORDER BY t.dept), '{}') FROM ax_reason_tags t WHERE t.name = ax_reasons.name AND ax_reasons.kind = 'reject') AS depts FROM ax_reasons WHERE active ORDER BY kind, sort, name"),
      settings(), scopeOf(req), loadTargets(),
    ]);
    res.json({
      departments: departments.map((d: any) => ({ key: d.key, name: d.name, lanes: d.lanes, minutesPerDay: d.minutes_per_day, workDays: d.work_days, dayStart: d.day_start, shifts: d.shifts || null, changeoverMin: d.changeover_min, defaultRate: d.default_rate, colour: d.colour, yearlyCost: d.yearly_cost === null ? null : Number(d.yearly_cost) })),
      // empty notes and makes are left out: there are 124 machines in this one answer
      machines: machines.map(({ sort: _sort, make, notes, ...m }: any) => ({ ...m, ...(make ? { make } : {}), ...(notes ? { notes } : {}) })), routes, reasons, settings: st, scope,
      targets: targetsFor(targets, saToday(), departments.map((d: any) => d.key)), // what applies today (Settings, Targets)
      packaging: packaging.map((p: any) => ({ key: p.key, name: p.name, tareG: p.tare_g, defaultM: p.default_m, canHold: p.can_hold, est: p.est })),
      setupFields: SETUP_FIELDS, setupResultFields: SETUP_RESULT_FIELDS,
    });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- products
const productOut = (p: any) => ({ code: p.code, name: p.name, dept: p.dept, route: p.route, family: p.family, sageCode: p.sage_code || "", widthMm: p.width_mm, unit: p.unit, pieceLenCm: p.piece_len_cm === null || p.piece_len_cm === undefined ? null : Number(p.piece_len_cm), madeFrom: p.made_from || "", madeFromPerM: Number(p.made_from_per_m ?? 1), packaging: p.packaging, pieceWeightGpm: p.piece_weight_gpm, tapesAcross: p.tapes_across, runRateMpm: p.run_rate_mpm, rateSource: p.rate_source, boxQty: p.box_qty, minStockM: p.min_stock_m, maxStockM: p.max_stock_m, pricePerM: p.price_per_m, setup: p.setup || {}, parentCode: p.parent_code, makeToStock: p.make_to_stock, live: p.live, notes: p.notes });

// Search by code, name, width and colour words. Each word must appear in the code or the name. A customer's remembered codes are found too.
router.get("/products", view, async (req, res) => {
  try {
    const where: string[] = ["live"]; const v: unknown[] = [];
    const q = text(req.query.q, 80);
    if (q) for (const w of q.split(/\s+/).filter(Boolean).slice(0, 5)) { v.push("%" + w.replace(/[%_]/g, "") + "%"); where.push("(code ILIKE $" + v.length + " OR name ILIKE $" + v.length + ")"); }
    for (const [k, col] of [["dept", "dept"], ["route", "route"], ["family", "family"]]) if (text(req.query[k])) { v.push(text(req.query[k], 30)); where.push(col + " = $" + v.length); }
    if (text(req.query.missing) === "rate") where.push("run_rate_mpm IS NULL");
    if (text(req.query.missing) === "weight") where.push("piece_weight_gpm IS NULL");
    if (text(req.query.stock) === "1") where.push("make_to_stock");
    const limit = Math.min(200, int(req.query.limit, 40)), offset = int(req.query.offset, 0);
    const w = where.join(" AND ");
    const [rows, tot] = await Promise.all([
      query("SELECT * FROM ax_products WHERE " + w + " ORDER BY (code ILIKE $" + (v.length + 1) + ") DESC, code LIMIT " + limit + " OFFSET " + offset, [...v, q + "%"]),
      query("SELECT count(*)::int AS n FROM ax_products WHERE " + w, v),
    ]);
    res.json({ rows: rows.map(productOut), total: tot[0].n });
  } catch (e) { fail(res, e); }
});
// Products whose code or name carries a cut length ("140CM") and are still in metres: a person looks and accepts.
router.get("/products/piece-suggestions", view, async (_req, res) => {
  try {
    const rows = await query("SELECT code, name, route FROM ax_products WHERE live AND unit <> 'each' AND (code ~* '[0-9]{2} ?cm' OR name ~* '[0-9]{2} ?cm') ORDER BY code LIMIT 1000");
    res.json(rows.map((p: any) => ({ code: p.code, name: p.name, lenCm: pieceLenFromText(p.code) ?? pieceLenFromText(p.name) })).filter((p: any) => p.lenCm));
  } catch (e) { fail(res, e); }
});
/** "Sold by the piece" only makes sense with the length of one piece; the figures would be wrong without it. */
async function checkUnit(codes: string[], b: any) {
  if ("unit" in b && !["m", "each"].includes(text(b.unit, 8))) throw bad("Sold by must be metres or pieces.");
  if (!("unit" in b) && !("pieceLenCm" in b)) return;
  const rows = await query("SELECT code, unit, piece_len_cm FROM ax_products WHERE code = ANY($1::text[])", [codes]);
  for (const code of codes) {
    const was = rows.find((r: any) => r.code === code) || { unit: "m", piece_len_cm: null };
    const unit = "unit" in b ? text(b.unit, 8) : was.unit; const len = "pieceLenCm" in b ? num(b.pieceLenCm) : num(was.piece_len_cm);
    if (unit === "each" && !(len && len > 0)) throw bad(code + " is sold by the piece, so it needs the length of one piece.");
  }
}
/** Laces whose code is a cut length of a cord we already have: offered for a person to accept. */
router.get("/products/made-from-suggestions", view, async (_req, res) => {
  try {
    const rows = await query("SELECT code FROM ax_products WHERE live AND made_from = '' AND code ~* '[0-9]{2,3} ?cm$' ORDER BY code");
    const cords = new Map((await query("SELECT code FROM ax_products WHERE made_from = '' AND upper(code) = ANY($1::text[])", [rows.map((r: any) => cordCodeFromLace(r.code).toUpperCase()).filter(Boolean)])).map((r: any) => [r.code.toUpperCase(), r.code]));
    res.json(rows.map((r: any) => ({ code: r.code, from: cords.get(cordCodeFromLace(r.code).toUpperCase()) })).filter((x: any) => x.from && x.from !== x.code));
  } catch (e) { fail(res, e); }
});
/** "Made from" goes one step back only, to a product that exists, so an order can never raise a chain of jobs or go round in a circle. Returns the cord's code as it is on the list. */
export async function checkMadeFrom(code: string, typed: string): Promise<string> {
  if (!typed.trim()) return "";
  const cord = (await query("SELECT code, made_from FROM ax_products WHERE upper(code) = upper($1)", [typed.trim()]))[0];
  if (!cord) throw bad(typed.trim() + " is not on the product list.");
  if (cord.code === code) throw bad(code + " cannot be made from itself.");
  if (cord.made_from) throw bad(cord.code + " is itself made from " + cord.made_from + ". One step back only.");
  const used = (await query("SELECT code FROM ax_products WHERE made_from = $1 LIMIT 1", [code]))[0];
  if (used) throw bad(code + " is used to make " + used.code + ", so it cannot itself be made from something.");
  return cord.code;
}
router.get("/products/:code", view, async (req, res) => {
  try {
    const r = (await query("SELECT * FROM ax_products WHERE code = $1", [req.params.code]))[0];
    if (!r) throw missing("Product");
    const bom = await query("SELECT b.material_code AS code, m.name, b.kg_per_100m AS \"kgPer100m\" FROM ax_bom b LEFT JOIN ax_materials m ON m.code = b.material_code WHERE b.product_code = $1 ORDER BY 1", [req.params.code]);
    const meas = (await query("SELECT runs, metres::float AS m, m_per_min::float AS rate FROM ax_speeds WHERE product_code = $1", [req.params.code]))[0];
    const guess = r.made_from ? "" : cordCodeFromLace(r.code);
    const likely = guess && guess !== r.code ? (await query("SELECT code FROM ax_products WHERE upper(code) = upper($1) AND made_from = ''", [guess]))[0]?.code || "" : "";
    res.json({ ...productOut(r), madeFromSuggestion: likely, bom, measured: { runs: meas ? meas.runs : 0, metres: meas ? meas.m : 0, ratePerHead: meas && meas.rate ? Math.round(meas.rate * 100) / 100 : null } });
  } catch (e) { fail(res, e); }
});

const PRODUCT_COLS: Record<string, string> = { madeFrom: "made_from", madeFromPerM: "made_from_per_m", name: "name", dept: "dept", route: "route", family: "family", widthMm: "width_mm", unit: "unit", pieceLenCm: "piece_len_cm", packaging: "packaging", pieceWeightGpm: "piece_weight_gpm", tapesAcross: "tapes_across", runRateMpm: "run_rate_mpm", rateSource: "rate_source", boxQty: "box_qty", minStockM: "min_stock_m", maxStockM: "max_stock_m", pricePerM: "price_per_m", parentCode: "parent_code", makeToStock: "make_to_stock", live: "live", notes: "notes", sageCode: "sage_code" };
const NUMERIC = new Set(["madeFromPerM", "widthMm", "pieceLenCm", "pieceWeightGpm", "runRateMpm", "boxQty", "minStockM", "maxStockM", "pricePerM"]);
function productSets(b: any, v: unknown[]) {
  const sets: string[] = [];
  for (const [k, col] of Object.entries(PRODUCT_COLS)) {
    if (!(k in b)) continue;
    let val: unknown = b[k];
    if (k === "madeFromPerM") { const n = num(val) ?? 1; if (!(n > 0 && n <= 10)) throw bad("Cord for each metre must be above 0 and at most 10."); val = n; }
    else if (k === "tapesAcross") val = Math.min(64, Math.max(1, int(val, 1))); else if (NUMERIC.has(k)) val = num(val); else if (k === "makeToStock" || k === "live") val = bool(val); else val = text(val, 300);
    v.push(val); sets.push(col + " = $" + v.length);
    // a figure somebody changed is theirs, no longer our estimate (the editor sends every field, so only a change counts)
    if (k === "tapesAcross") sets.push("tapes_checked = tapes_checked OR tapes_across IS DISTINCT FROM $" + v.length + "::int");
    if (k === "runRateMpm" && !("rateSource" in b)) sets.push("rate_source = CASE WHEN run_rate_mpm IS DISTINCT FROM $" + v.length + "::numeric THEN 'confirmed' ELSE rate_source END");
  }
  if (b.tapesChecked === true && !("tapesAcross" in b)) sets.push("tapes_checked = TRUE"); // "1 is right"
  if (b.setup && typeof b.setup === "object") { v.push(JSON.stringify(b.setup)); sets.push("setup = $" + v.length + "::jsonb"); }
  return sets;
}
router.post("/products", edit, async (req, res) => {
  try {
    const b = req.body || {}; const code = text(b.code, 60);
    if (!code) throw bad("A product code is required.");
    if (!text(b.name)) throw bad("A name is required.");
    if (!text(b.route)) throw bad("Choose a route.");
    const route = (await query("SELECT key FROM ax_routes WHERE key = $1", [text(b.route, 30)]))[0]; if (!route) throw bad("That route does not exist.");
    await checkUnit([code], b);
    if ("madeFrom" in b) b.madeFrom = await checkMadeFrom(code, text(b.madeFrom, 60));
    await query("INSERT INTO ax_products (code, name, route, dept) VALUES ($1,$2,$3,$4)", [code, text(b.name, 300), text(b.route, 30), text(b.dept, 30)]);
    const v: unknown[] = [code]; const sets = productSets(b, v);
    if (sets.length) await query("UPDATE ax_products SET " + sets.join(", ") + ", updated_at = now() WHERE code = $1", v);
    await event("product", actor(req), "Product " + code + " added");
    res.status(201).json({ code });
  } catch (e) { fail(res, e); }
});
router.put("/products/:code", edit, tracked("Product", "ax_products", "code", (req) => req.params.code), async (req, res) => {
  try {
    if (req.body && "madeFrom" in req.body) req.body.madeFrom = await checkMadeFrom(String(req.params.code), text(req.body.madeFrom, 60));
    const v: unknown[] = [req.params.code]; const sets = productSets(req.body || {}, v);
    if (!sets.length) throw bad("Nothing to change.");
    await checkUnit([String(req.params.code)], req.body || {});
    const r = await query("UPDATE ax_products SET " + sets.join(", ") + ", updated_at = now() WHERE code = $1 RETURNING *", v);
    if (!r.length) throw missing("Product");
    res.json(productOut(r[0]));
  } catch (e) { fail(res, e); }
});
// The stopwatch: the time for the first 10 metres gives the speed. It becomes the product's speed until enough measured runs replace it.
router.post("/products/:code/rate", edit, tracked("Product", "ax_products", "code", (req) => req.params.code), async (req, res) => {
  try {
    const rate = num(req.body && req.body.ratePerHead); if (!rate || rate <= 0) throw bad("A speed in metres per minute is required.");
    const r = await query("UPDATE ax_products SET run_rate_mpm = $2, rate_source = 'stopwatch', updated_at = now() WHERE code = $1 RETURNING code", [req.params.code, rate]);
    if (!r.length) throw missing("Product");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Which raw materials a product uses (kg per 100 m). Optional; it lets a plan be checked against stock.
// Set one value on many products in one go (a run speed for every 25 mm twill, say).
router.post("/products/bulk", edit, async (req, res) => {
  try {
    const codes: string[] = (Array.isArray(req.body && req.body.codes) ? req.body.codes : []).map((c: unknown) => text(c, 60)).filter(Boolean).slice(0, 2000);
    const field = text(req.body && req.body.field, 30); const col = PRODUCT_COLS[field];
    if (!codes.length || !col || field === "name") throw bad("Choose products and a field.");
    if (field === "madeFrom" || field === "madeFromPerM") throw bad("Set what a product is made from one at a time, or paste a list.");
    const val = NUMERIC.has(field) ? num(req.body.value) : field === "makeToStock" || field === "live" ? bool(req.body.value) : text(req.body.value, 300);
    if (field === "unit" || field === "pieceLenCm") await checkUnit(codes, { [field]: req.body.value });
    const theirs = field === "runRateMpm" ? ", rate_source = 'confirmed'" : field === "tapesAcross" ? ", tapes_checked = TRUE" : "";
    const r = await query("UPDATE ax_products SET " + col + " = $2" + theirs + ", updated_at = now() WHERE code = ANY($1::text[]) RETURNING code", [codes, val]);
    if (r.length) await event("settings", actor(req), r.length + " product" + (r.length === 1 ? "" : "s") + ": " + col.replace(/_/g, " ") + " set to " + (val === null || val === "" ? "nothing" : String(val).slice(0, 60)));
    res.json({ updated: r.length, asked: codes.length });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- machines, departments, routes, packaging
router.get("/machines", view, async (_req, res) => { try { res.json(await query("SELECT code, name, dept, grp, kind, make, heads, active, status, sort, notes, in_rate AS \"inRate\", (est AND dept = 'weaving' AND heads > 1) AS est FROM ax_machines ORDER BY sort, code")); } catch (e) { fail(res, e); } });
router.post("/machines", admin, async (req, res) => {
  try {
    const b = req.body || {}; const code = text(b.code, 40); if (!code || !text(b.dept)) throw bad("A code and a department are required.");
    await query("INSERT INTO ax_machines (code, name, dept, grp, kind, make, heads, notes, sort, in_rate) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,(SELECT coalesce(max(sort),0)+1 FROM ax_machines),$9)", [code, text(b.name, 120) || code, text(b.dept, 30), text(b.grp, 30), text(b.kind, 20) || "production", text(b.make, 80), Math.max(1, int(b.heads, 1)), text(b.notes, 300), bool(b.inRate)]);
    await added(req, "Machine", code);
    res.status(201).json({ code });
  } catch (e) { fail(res, e); }
});
router.put("/machines/:code", admin, tracked("Machine", "ax_machines", "code", (req) => req.params.code), async (req, res) => {
  try {
    const b = req.body || {}; const sets: string[] = []; const v: unknown[] = [req.params.code];
    const put = (col: string, val: unknown) => { v.push(val); sets.push(col + " = $" + v.length); };
    if ("name" in b) put("name", text(b.name, 120)); if ("dept" in b) put("dept", text(b.dept, 30)); if ("grp" in b) put("grp", text(b.grp, 30)); if ("kind" in b) put("kind", text(b.kind, 20)); if ("make" in b) put("make", text(b.make, 80));
    if ("heads" in b) put("heads", Math.max(1, int(b.heads, 1))); if ("active" in b) put("active", bool(b.active)); if ("status" in b) put("status", text(b.status, 10) === "down" ? "down" : "ok"); if ("notes" in b) put("notes", text(b.notes, 300));
    if ("inRate" in b) put("in_rate", bool(b.inRate));
    if ("sort" in b) put("sort", int(b.sort, 0)); if ("est" in b) put("est", bool(b.est)); // est: false once someone has confirmed the head count on site
    if (!sets.length) throw bad("Nothing to change.");
    const r = await query("UPDATE ax_machines SET " + sets.join(", ") + " WHERE code = $1 RETURNING code", v);
    if (!r.length) throw missing("Machine");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
/** After working time changes, every department's plan is worked out again straight away. */
async function replan() { await query("DELETE FROM ax_plan_runs"); await freshen(); }
function cleanShifts(v: unknown): string | null {
  if (v === null || (Array.isArray(v) && !v.length)) return null; // back to the single shift
  if (!Array.isArray(v) || v.length > 4) throw bad("Give up to four shifts.");
  const time = (x: unknown) => { const t = text(x, 5); if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(t)) throw bad("A shift needs a start and an end time, like 07:00."); return t; };
  return JSON.stringify(v.map((s: any) => {
    const days: number[] = [...new Set<number>((Array.isArray(s.days) ? s.days : []).map((d: unknown) => int(d)).filter((d: number) => d >= 1 && d <= 7))].sort();
    if (!days.length) throw bad("Tick the days each shift works.");
    const out = { start: time(s.start), end: time(s.end), breakMin: Math.min(600, Math.max(0, int(s.breakMin, 0))), days };
    if (!(shiftOf(out).minutes >= 30)) throw bad("A shift needs at least 30 minutes of work after the break.");
    return out;
  }));
}

// ---------------------------------------------------------------- closed, short and extra days (holidays, the shutdown, a worked Saturday)
router.get("/calendar", view, async (req, res) => {
  try {
    const year = int(req.query.year, Number(saToday().slice(0, 4)));
    res.json(await query("SELECT day::text AS day, CASE WHEN kind IN ('short','extra') THEN kind ELSE 'closed' END AS kind, minutes, note FROM ax_calendar WHERE day >= make_date($1, 1, 1) AND day <= make_date($1, 12, 31) ORDER BY day", [year]));
  } catch (e) { fail(res, e); }
});
router.put("/calendar", admin, async (req, res) => {
  try {
    const b = req.body || {}; const from = dayStr(b.from), to = dayStr(b.to) || from;
    if (!from || !to || to < from) throw bad("Choose the first and last day.");
    if (daysBetween(from, to) > 120) throw bad("Choose at most 120 days at a time.");
    const kind = ["closed", "short", "extra"].includes(text(b.kind, 10)) ? text(b.kind, 10) : "closed";
    const minutes = kind === "closed" ? null : num(b.minutes);
    if (kind === "short" && !(minutes! > 0)) throw bad("Say how many minutes are worked on a short day.");
    await query("INSERT INTO ax_calendar (day, kind, minutes, note, by) SELECT d::date, $3, $4, $5, $6 FROM generate_series($1::date, $2::date, '1 day') d ON CONFLICT (day) DO UPDATE SET kind = excluded.kind, minutes = excluded.minutes, note = excluded.note, by = excluded.by",
      [from, to, kind, minutes, text(b.note, 120), actor(req)]);
    await event("plan", actor(req), "Working days: " + from + (to === from ? "" : " to " + to) + " marked " + kind);
    await replan();
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.delete("/calendar", admin, async (req, res) => {
  try {
    const from = dayStr(req.query.from), to = dayStr(req.query.to) || from; if (!from || !to) throw bad("Choose the day.");
    await query("DELETE FROM ax_calendar WHERE day BETWEEN $1::date AND $2::date", [from, to]);
    await event("plan", actor(req), "Working days: " + from + (to === from ? "" : " to " + to) + " back to normal");
    await replan();
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.put("/departments/:key", admin, tracked("Department", "ax_departments", "key", (req) => req.params.key), async (req, res) => {
  try {
    const b = req.body || {}; const sets: string[] = []; const v: unknown[] = [req.params.key];
    const put = (col: string, val: unknown) => { v.push(val); sets.push(col + " = $" + v.length); };
    if ("lanes" in b) put("lanes", bool(b.lanes)); if ("minutesPerDay" in b) put("minutes_per_day", Math.max(60, int(b.minutesPerDay, 552))); if ("workDays" in b) put("work_days", Math.min(7, Math.max(1, int(b.workDays, 5))));
    if ("dayStart" in b && /^\d{1,2}:\d{2}$/.test(text(b.dayStart))) put("day_start", text(b.dayStart)); if ("changeoverMin" in b) put("changeover_min", num(b.changeoverMin) || 0); if ("defaultRate" in b) put("default_rate", num(b.defaultRate) || 1);
    if ("shifts" in b) put("shifts", cleanShifts(b.shifts));
    if ("yearlyCost" in b) put("yearly_cost", b.yearlyCost === null || b.yearlyCost === "" ? null : (num(b.yearlyCost) ?? 0) > 0 ? num(b.yearlyCost) : (() => { throw bad("A yearly cost is more than zero, or left empty."); })());
    const ticks = "inRate" in b; // tick or untick all the department's machines for the minute rate
    if (!sets.length && !ticks) throw bad("Nothing to change.");
    const r = sets.length ? await query("UPDATE ax_departments SET " + sets.join(", ") + " WHERE key = $1 RETURNING key", v) : await query("SELECT key FROM ax_departments WHERE key = $1", [req.params.key]);
    if (!r.length) throw missing("Department");
    if (ticks) await query("UPDATE ax_machines SET in_rate = $2 WHERE dept = $1 AND kind = 'production' AND active", [req.params.key, bool(b.inRate)]);
    if (sets.length) await replan();
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.put("/routes/:key", admin, tracked("Route", "ax_routes", "key", (req) => req.params.key), async (req, res) => {
  try {
    const steps = req.body && req.body.steps; if (!Array.isArray(steps) || !steps.length) throw bad("A route needs at least one step.");
    const clean = steps.map((s: any) => ({ key: text(s.key, 30), name: text(s.name, 80), group: text(s.group, 30), kind: ["prep", "main", "post", "pack"].includes(s.kind) ? s.kind : "post", optional: !!s.optional }));
    if (clean.filter((s) => s.kind === "main").length !== 1) throw bad("A route has exactly one main (machine) step.");
    const r = await query("UPDATE ax_routes SET steps = $2, name = coalesce(nullif($3,''), name) WHERE key = $1 RETURNING key", [req.params.key, JSON.stringify(clean), text(req.body.name, 80)]);
    if (!r.length) throw missing("Route");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/packaging", admin, async (req, res) => {
  try {
    const b = req.body || {}; const key = text(b.key, 30).toLowerCase().replace(/\s+/g, "_"); if (!key || !text(b.name)) throw bad("A key and a name are required.");
    await query("INSERT INTO ax_packaging (key, name, tare_g, default_m, can_hold, sort) VALUES ($1,$2,$3,$4,$5,(SELECT coalesce(max(sort),0)+1 FROM ax_packaging))", [key, text(b.name, 60), num(b.tareG) || 0, num(b.defaultM) || 0, bool(b.canHold)]);
    await added(req, "Packaging", key);
    res.status(201).json({ key });
  } catch (e) { fail(res, e); }
});
router.put("/packaging/:key", admin, tracked("Packaging", "ax_packaging", "key", (req) => req.params.key), async (req, res) => {
  try {
    const b = req.body || {};
    const r = await query("UPDATE ax_packaging SET name = coalesce(nullif($2,''), name), tare_g = coalesce($3, tare_g), default_m = coalesce($4, default_m), can_hold = coalesce($5, can_hold), est = coalesce($6, est) WHERE key = $1 RETURNING key", [req.params.key, text(b.name, 60), num(b.tareG), num(b.defaultM), "canHold" in b ? bool(b.canHold) : null, "est" in b ? bool(b.est) : null]);
    if (!r.length) throw missing("Packaging type");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- reasons
router.get("/reasons", view, async (_req, res) => { try { res.json(await query("SELECT id, kind, dept, name, off_standard AS \"offStandard\", planned, active, sort, (SELECT coalesce(array_agg(t.dept ORDER BY t.dept), '{}') FROM ax_reason_tags t WHERE t.name = ax_reasons.name AND ax_reasons.kind = 'reject') AS depts FROM ax_reasons ORDER BY kind, sort, name")); } catch (e) { fail(res, e); } });
router.post("/reasons", admin, async (req, res) => {
  try {
    const b = req.body || {}; const kind = text(b.kind, 10); if (!["stop", "reject", "waste", "changeover"].includes(kind) || !text(b.name)) throw bad("A kind (stop, reject, waste or changeover) and a name are required.");
    const r = await query("INSERT INTO ax_reasons (kind, dept, name, off_standard, planned, sort) VALUES ($1,$2,$3,$4,$5,(SELECT coalesce(max(sort),0)+1 FROM ax_reasons)) RETURNING id", [kind, text(b.dept, 30), text(b.name, 80), bool(b.offStandard), kind === "stop" && bool(b.planned)]);
    await added(req, "Reason", kind + ", " + text(b.name, 80));
    res.status(201).json({ id: r[0].id });
  } catch (e) { fail(res, e); }
});
router.put("/reasons/:id", admin, tracked("Reason", "ax_reasons", "id", (req) => req.params.id), async (req, res) => {
  try {
    const b = req.body || {};
    const r = await query("UPDATE ax_reasons SET name = coalesce(nullif($2,''), name), dept = coalesce($3, dept), off_standard = coalesce($4, off_standard), active = coalesce($5, active), planned = CASE WHEN kind = 'stop' THEN coalesce($6, planned) ELSE planned END WHERE id = $1 RETURNING id", [int(req.params.id), text(b.name, 80), "dept" in b ? text(b.dept, 30) : null, "offStandard" in b ? bool(b.offStandard) : null, "active" in b ? bool(b.active) : null, "planned" in b ? bool(b.planned) : null]);
    if (!r.length) throw missing("Reason");
    if (Array.isArray(b.depts)) { // department tags for a reject reason: which departments see it on the tablet
      const name = (await query("SELECT name, kind FROM ax_reasons WHERE id = $1", [int(req.params.id)]))[0];
      if (name && name.kind === "reject") {
        const was = (await query("SELECT dept FROM ax_reason_tags WHERE name = $1 ORDER BY dept", [name.name])).map((r: any) => r.dept).join(", ");
        const now = [...new Set<string>(b.depts.map((x: unknown) => text(x, 30)).filter(Boolean))].sort();
        await query("DELETE FROM ax_reason_tags WHERE name = $1", [name.name]); for (const d of now) await query("INSERT INTO ax_reason_tags (name, dept) VALUES ($1,$2) ON CONFLICT DO NOTHING", [name.name, d]);
        if (was !== now.join(", ")) await event("settings", actor(req), "Reject reason " + name.name + " shown in: " + (was || "everywhere") + " to " + (now.join(", ") || "everywhere"));
      }
    }
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- people (clock number, name, department, shift, PIN)
router.get("/people", view, async (req, res) => {
  try {
    const rows = await query("SELECT clock, name, dept, shift, role, lang, active, on_fusion AS \"onFusion\", pin_hash <> '' AS \"hasPin\" FROM ax_people WHERE ($1::text = '' OR dept = $1) ORDER BY name", [text(req.query.dept, 30)]);
    res.json(rows);
  } catch (e) { fail(res, e); }
});
router.post("/people", admin, async (req, res) => {
  try {
    const b = req.body || {}; const clock = text(b.clock, 12); if (!clock || !text(b.name)) throw bad("A clock number and a name are required.");
    await query("INSERT INTO ax_people (clock, name, dept, shift, role) VALUES ($1,$2,$3,$4,$5)", [clock, text(b.name, 80), text(b.dept, 30), text(b.shift, 20), text(b.role, 20) || "operator"]);
    await added(req, "Person", clock);
    res.status(201).json({ clock });
  } catch (e) { fail(res, e); }
});
router.put("/people/:clock", edit, tracked("Person", "ax_people", "clock", (req) => req.params.clock), async (req, res) => {
  try {
    const b = req.body || {};
    const r = await query("UPDATE ax_people SET name = coalesce(nullif($2,''), name), dept = coalesce($3, dept), shift = coalesce($4, shift), role = coalesce(nullif($5,''), role), lang = coalesce(nullif($6,''), lang), active = coalesce($7, active), pin_hash = CASE WHEN $8::boolean THEN '' ELSE pin_hash END WHERE clock = $1 RETURNING clock",
      [req.params.clock, text(b.name, 80), "dept" in b ? text(b.dept, 30) : null, "shift" in b ? text(b.shift, 20) : null, text(b.role, 20), text(b.lang, 3), "active" in b ? bool(b.active) : null, bool(b.resetPin)]);
    if (!r.length) throw missing("Person");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Sign-in badges to print. A person who has none gets one; renew=true replaces them (a lost badge stops working). The badge is only ever returned here.
router.post("/people/badges", edit, async (req, res) => {
  try {
    const clocks = Array.isArray(req.body?.clocks) ? req.body.clocks.map((c: unknown) => text(c, 12)).filter(Boolean).slice(0, 200) : [];
    if (!clocks.length) throw bad("Choose who needs a badge.");
    const renew = bool(req.body.renew);
    for (const c of clocks) await query("UPDATE ax_people SET badge = $2 WHERE clock = $1 AND active AND ($3::boolean OR badge = '')", [c, "AXB" + randomBytes(6).toString("hex").toUpperCase(), renew]);
    if (renew) await event("settings", actor(req), "New sign-in badges for " + clocks.length + (clocks.length === 1 ? " person" : " people"));
    res.json(await query("SELECT clock, name, dept, badge FROM ax_people WHERE clock = ANY($1::text[]) AND active AND badge <> '' ORDER BY name", [clocks]));
  } catch (e) { fail(res, e); }
});
// A supervisor or admin can set a PIN for someone; people set their own on the tablet the first time (see floor.ts).
router.post("/people/:clock/pin", edit, async (req, res) => {
  try {
    const pin = text(req.body && req.body.pin, 4); if (!isValidPin(pin)) throw bad("A PIN is exactly four digits.");
    const r = await query("UPDATE ax_people SET pin_hash = $2 WHERE clock = $1 RETURNING clock", [req.params.clock, hashPin(pin)]);
    if (!r.length) throw missing("Person");
    await event("settings", actor(req), "Person " + req.params.clock + ": PIN set");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- customers
router.get("/customers", view, async (req, res) => {
  try {
    const q = text(req.query.q, 60);
    res.json(await query("SELECT id, name, codes, active, sage_code AS \"sageCode\", over_pct::float AS \"overPct\" FROM ax_customers WHERE active AND ($1 = '' OR name ILIKE '%' || $1 || '%') ORDER BY name LIMIT $2", [q, Math.min(500, int(req.query.limit, 60))]));
  } catch (e) { fail(res, e); }
});
router.post("/customers", edit, async (req, res) => {
  try {
    const name = text(req.body && req.body.name, 120); if (!name) throw bad("A name is required.");
    const r = await query("INSERT INTO ax_customers (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET active = TRUE RETURNING id", [name]);
    await added(req, "Customer", name);
    res.status(201).json({ id: r[0].id, name });
  } catch (e) { fail(res, e); }
});
router.put("/customers/:id", edit, tracked("Customer", "ax_customers", "id", (req) => req.params.id), async (req, res) => {
  try {
    const b = req.body || {};
    // how much over an order they take; empty means no rule
    const over = b.overPct === null || b.overPct === undefined || b.overPct === "" ? null : num(b.overPct);
    if ("overPct" in b && b.overPct !== null && b.overPct !== "" && (over === null || over < 0 || over > 100)) throw bad("The most over an order is a percent from 0 to 100, or left empty.");
    const r = await query("UPDATE ax_customers SET name = coalesce(nullif($2,''), name), active = coalesce($3, active), codes = coalesce($4::jsonb, codes), sage_code = coalesce($5, sage_code), over_pct = CASE WHEN $6::boolean THEN $7::numeric ELSE over_pct END WHERE id = $1 RETURNING id", [int(req.params.id), text(b.name, 120), "active" in b ? bool(b.active) : null, b.codes && typeof b.codes === "object" ? JSON.stringify(b.codes) : null, "sageCode" in b ? text(b.sageCode, 40) : null, "overPct" in b, over]);
    if (!r.length) throw missing("Customer");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- checklists and settings
router.get("/checklists", view, async (_req, res) => { try { res.json(await query("SELECT code, text, dept, scope, trigger, times, parameters FROM ax_checklist_defs ORDER BY dept, code")); } catch (e) { fail(res, e); } });
router.put("/checklists/:code", admin, tracked("Checklist", "ax_checklist_defs", "code", (req) => req.params.code), async (req, res) => {
  try {
    const b = req.body || {};
    const r = await query("UPDATE ax_checklist_defs SET dept = coalesce($2, dept), scope = coalesce(nullif($3,''), scope), trigger = coalesce(nullif($4,''), trigger), times = coalesce($5::jsonb, times), parameters = coalesce($6::jsonb, parameters), text = coalesce(nullif($7,''), text) WHERE code = $1 RETURNING code",
      [req.params.code, "dept" in b ? text(b.dept, 30) : null, text(b.scope, 10), text(b.trigger, 10), Array.isArray(b.times) ? JSON.stringify(b.times.map((t: unknown) => text(t, 5))) : null, Array.isArray(b.parameters) ? JSON.stringify(b.parameters.map((t: unknown) => text(t, 80))) : null, text(b.text, 300)]);
    if (!r.length) throw missing("Checklist");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.get("/settings", view, async (_req, res) => { try { res.json(await settings()); } catch (e) { fail(res, e); } });
router.put("/settings/:key", admin, tracked("Setting", "ax_settings", "key", (req) => req.params.key), async (req, res) => {
  try {
    const key = text(req.params.key, 40); const known = await settings();
    if (!(key in known)) throw bad("Unknown setting.");
    await setSetting(key, checkSetting(key, SETTINGS[key], req.body && req.body.value));
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
