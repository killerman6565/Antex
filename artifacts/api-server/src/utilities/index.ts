import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm, requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { text, num, fail, bad, missing, saToday, isDay } from "../purchasing/util";

// Utilities, waste and a simple carbon figure. Mounted at /api/utilities. Optional and simple:
//   meters     electricity, water, gas, diesel, coal, steam; a sub-meter sits under a main meter and is used for the by-area view
//   readings   either a meter reading (usage is the difference from the last one) or the usage for a period, with the cost from the bill
//   summary    usage and cost by month against the same month last year, per unit made and per standard minute, by area, outage days, and carbon from utilities only
//   waste      streams by weight with sold, recycled or dumped, and the money in or out
// The carbon figure is usage times a factor per utility. The factors are settings with a source note; they start as placeholders and are marked "not checked" until someone confirms them against a published figure.
const router: IRouter = Router();
const view = requirePerm("mgmt.view");
const edit = requirePerm("calls.work");
const UTILITIES = ["electricity", "water", "gas", "diesel", "coal", "steam", "other"];
const by = (req: any) => text(req.body && req.body.by, 80) || "Demo user";
const day = (s: string) => new Date(s + "T00:00:00Z").getTime();
const monthOf = (s: string) => s.slice(0, 7);
const thisMonth = () => saToday().slice(0, 7);
const monthsBack = (n: number) => { const out: string[] = []; const d = new Date(thisMonth() + "-01T00:00:00Z"); for (let i = n - 1; i >= 0; i--) { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)); out.push(t.toISOString().slice(0, 7)); } return out; };

// ---------------------------------------------------------------- meters
const meterOut = (m: any) => ({ id: Number(m.id), name: m.name, utility: m.utility, unit: m.unit, area: m.area, parentId: m.parent_id === null ? null : Number(m.parent_id), main: m.parent_id === null, active: m.active });
router.get("/meters", view, async (_req, res) => { try { res.json((await query("SELECT * FROM meters ORDER BY utility, parent_id NULLS FIRST, name")).map(meterOut)); } catch (e) { fail(res, e); } });
router.post("/meters", edit, async (req, res) => {
  try {
    const b = req.body || {}; const name = text(b.name, 80), util = text(b.utility, 12), unit = text(b.unit, 12);
    if (!name) throw bad("Name the meter."); if (!UTILITIES.includes(util)) throw bad("Choose the utility: " + UTILITIES.join(", ") + "."); if (!unit) throw bad("Say the unit (kWh, kl, litres, kg).");
    let parent: number | null = null; if (b.parentId) { const p = (await query("SELECT * FROM meters WHERE id = $1", [Number(b.parentId)]))[0]; if (!p || p.parent_id !== null) throw bad("A sub-meter goes under a main meter."); if (p.utility !== util) throw bad("A sub-meter measures the same utility as its main meter."); parent = Number(p.id); }
    const r = await query("INSERT INTO meters (name, utility, unit, area, parent_id) VALUES ($1,$2,$3,$4,$5) RETURNING *", [name, util, unit, text(b.area, 80), parent]);
    await audit(req, "create", "meters", String(r[0].id)); res.status(201).json(meterOut(r[0]));
  } catch (e) { fail(res, e); }
});
router.put("/meters/:id", edit, async (req, res) => {
  try { const b = req.body || {}; const r = await query("UPDATE meters SET name = COALESCE($2, name), area = COALESCE($3, area), active = COALESCE($4, active) WHERE id = $1 RETURNING *", [Number(req.params.id), b.name ? text(b.name, 80) : null, b.area !== undefined ? text(b.area, 80) : null, typeof b.active === "boolean" ? b.active : null]); if (!r.length) throw missing("Meter"); res.json(meterOut(r[0])); } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- readings
router.post("/readings", edit, async (req, res) => {
  try {
    const b = req.body || {}; const m = (await query("SELECT * FROM meters WHERE id = $1", [Number(b.meterId)]))[0]; if (!m) throw bad("Choose the meter.");
    const end = isDay(b.periodEnd) ? String(b.periodEnd) : saToday(); const start = isDay(b.periodStart) ? String(b.periodStart) : "";
    const reading = num(b.reading), given = num(b.usage), cost = num(b.cost); if (cost !== null && cost < 0) throw bad("The cost cannot be negative.");
    if (end > saToday()) throw bad("The date cannot be in the future.");
    let usage: number, from = start, replaced = b.replaced === true, note = text(b.note, 200);
    if (reading !== null && given === null) {
      if (reading < 0) throw bad("A reading cannot be negative.");
      // Usage is the difference from the reading before, so a reading dated before one already entered would leave that later reading wrong.
      const later = (await query("SELECT period_end FROM meter_readings WHERE meter_id = $1 AND reading IS NOT NULL AND period_end > $2 ORDER BY period_end LIMIT 1", [m.id, end]))[0];
      if (later) throw bad("There is already a reading for this meter dated " + later.period_end + ", after " + end + ". Enter readings in date order, or delete the later one first.");
      const prev = (await query("SELECT reading, period_end FROM meter_readings WHERE meter_id = $1 AND reading IS NOT NULL AND period_end <= $2 ORDER BY period_end DESC, id DESC LIMIT 1", [m.id, end]))[0];
      if (!prev) { usage = 0; from = from || end; note = note || "Opening reading"; }
      else { usage = reading - Number(prev.reading); if (usage < 0) { if (!replaced) throw bad("That reading is lower than the last one (" + Number(prev.reading) + "). If the meter was replaced, tick Meter replaced and enter the new meter's reading."); usage = reading; } from = from || String(prev.period_end); }
    } else if (given !== null) { if (given < 0) throw bad("Usage cannot be negative."); usage = given; if (!from) throw bad("Give the start of the period."); }
    else throw bad("Enter a meter reading or the usage for the period.");
    if (from > end) throw bad("The period ends before it starts.");
    const clash = await query("SELECT 1 FROM meter_readings WHERE meter_id = $1 AND usage > 0 AND period_start < $3 AND period_end > $2 AND $4::numeric > 0", [m.id, from, end, usage]);
    if (clash.length && given !== null) throw bad("This overlaps a period already entered for this meter.");
    const r = await query("INSERT INTO meter_readings (meter_id, period_start, period_end, reading, usage, cost, replaced, note, entered_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id", [m.id, from, end, reading, usage, cost, replaced, note, by(req)]);
    await audit(req, "create", "meter_readings", String(r[0].id)); res.status(201).json({ id: Number(r[0].id), usage, from, to: end });
  } catch (e) { fail(res, e); }
});
// Removes a reading entered by mistake. A reading that came from a bill is removed by voiding the bill, and a meter reading that has a later one after it stays, because that later usage is worked out from it.
router.delete("/readings/:id", edit, async (req, res) => {
  try {
    const id = Number(req.params.id); if (!Number.isInteger(id)) throw missing("Reading");
    const cur = (await query("SELECT * FROM meter_readings WHERE id = $1", [id]))[0]; if (!cur) throw missing("Reading");
    if ((await query("SELECT 1 FROM invoice_lines WHERE reading_id = $1 LIMIT 1", [id])).length) throw bad("This reading came from a bill. Void the bill to remove it.");
    if (cur.reading !== null && (await query("SELECT 1 FROM meter_readings WHERE meter_id = $1 AND reading IS NOT NULL AND (period_end > $2 OR (period_end = $2 AND id > $3)) LIMIT 1", [cur.meter_id, cur.period_end, id])).length) throw bad("Only the latest reading of a meter can be deleted, because the readings after it are worked out from it.");
    await query("DELETE FROM meter_readings WHERE id = $1", [id]);
    await audit(req, "delete", "meter_readings", String(id)); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.get("/readings", view, async (req, res) => {
  try {
    const mid = Number(req.query.meterId) || 0;
    res.json((await query("SELECT r.*, m.name, m.unit FROM meter_readings r JOIN meters m ON m.id = r.meter_id WHERE ($1 = 0 OR r.meter_id = $1) ORDER BY r.period_end DESC, r.id DESC LIMIT 200", [mid])).map((r: any) => ({ id: Number(r.id), meter: r.name, meterId: Number(r.meter_id), unit: r.unit, from: r.period_start, to: r.period_end, reading: r.reading === null ? null : Number(r.reading), usage: Number(r.usage), cost: r.cost === null ? null : Number(r.cost), replaced: r.replaced, note: r.note, by: r.entered_by })));
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- factors
router.get("/factors", view, async (_req, res) => { try { res.json((await query("SELECT * FROM emission_factors ORDER BY utility")).map((f: any) => ({ utility: f.utility, kgPerUnit: Number(f.kg_per_unit), unit: f.unit, source: f.source, asOf: f.as_of, checked: f.checked }))); } catch (e) { fail(res, e); } });
router.put("/factors/:utility", requireAdmin, async (req, res) => {
  try {
    const u = text(req.params.utility, 12); if (!UTILITIES.includes(u)) throw bad("Unknown utility."); const b = req.body || {}; const k = num(b.kgPerUnit); if (k === null || k < 0) throw bad("Enter the kilograms of carbon dioxide equivalent per unit.");
    const source = text(b.source, 300); if (b.checked === true && !source) throw bad("Say where the figure comes from before marking it checked."); if (b.checked === true && !isDay(b.asOf)) throw bad("Give the date of the published figure.");
    await query("INSERT INTO emission_factors (utility, kg_per_unit, unit, source, as_of, checked) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (utility) DO UPDATE SET kg_per_unit = EXCLUDED.kg_per_unit, unit = COALESCE(NULLIF(EXCLUDED.unit,''), emission_factors.unit), source = EXCLUDED.source, as_of = EXCLUDED.as_of, checked = EXCLUDED.checked", [u, k, text(b.unit, 12), source, text(b.asOf, 10), b.checked === true]);
    await audit(req, "update", "emission_factors", u); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- summary
// A reading covers a period; its usage and cost are spread over the days of the period so a bill that runs over two months lands in both.
function spread(r: any, into: (m: string, usage: number, cost: number) => void) {
  const a = day(r.period_start), z = day(r.period_end); const n = Math.max(1, Math.round((z - a) / 864e5)); const u = Number(r.usage), c = r.cost === null ? 0 : Number(r.cost);
  if (z <= a) { into(monthOf(r.period_end), u, c); return; }
  const counts = new Map<string, number>(); for (let i = 1; i <= n; i++) { const m = new Date(a + i * 864e5).toISOString().slice(0, 7); counts.set(m, (counts.get(m) || 0) + 1); }
  for (const [m, k] of counts) into(m, (u * k) / n, (c * k) / n);
}
router.get("/summary", view, async (req, res) => {
  try {
    const months = Math.max(2, Math.min(36, Math.round(Number(req.query.months) || 13))); const list = monthsBack(months); const first = list[0] + "-01";
    const meters = await query("SELECT * FROM meters ORDER BY id"); const factors = new Map((await query("SELECT * FROM emission_factors")).map((f: any) => [f.utility, f]));
    const readings = await query("SELECT * FROM meter_readings WHERE period_end >= $1", [new Date(day(first) - 400 * 864e5).toISOString().slice(0, 10)]);
    const mm = new Map<number, any>(meters.map((m: any) => [Number(m.id), m]));
    type Cell = { usage: number; cost: number }; const main = new Map<string, Cell>(); const area = new Map<string, Cell>(); const subSum = new Map<string, Cell>();
    const bump = (mp: Map<string, Cell>, k: string, u: number, c: number) => { const x = mp.get(k) || { usage: 0, cost: 0 }; x.usage += u; x.cost += c; mp.set(k, x); };
    for (const r of readings) { const m = mm.get(Number(r.meter_id)); if (!m) continue; spread(r, (mon, u, c) => {
      if (m.parent_id === null) bump(main, m.utility + "|" + mon, u, c);
      else { bump(area, m.utility + "|" + (m.area || m.name) + "|" + mon, u, c); bump(subSum, m.utility + "|" + mon, u, c); }
    }); }
    const prod = await query("SELECT substr(day,1,7) AS m, sum(total)::numeric AS units, sum(earned_minutes)::numeric AS earned FROM robot_dash_daily WHERE day >= $1 GROUP BY 1", [new Date(day(first) - 400 * 864e5).toISOString().slice(0, 10)]);
    const pm = new Map(prod.map((p: any) => [p.m, { units: Number(p.units), earned: Number(p.earned) }]));
    const out = await query("SELECT substr(day,1,7) AS m, count(DISTINCT day)::int AS n FROM robot_losses l WHERE day >= $1 AND EXISTS (SELECT 1 FROM jsonb_each_text(l.lost) v WHERE v.key ~* 'power|water|electric|outage|load.?shedding' AND v.value ~ '^[0-9.]+$' AND v.value::numeric > 0) GROUP BY 1", [first]);
    const outage = new Map(out.map((o: any) => [o.m, o.n]));
    const used = [...new Set(meters.filter((m: any) => m.parent_id === null).map((m: any) => m.utility))];
    const unitOf = Object.fromEntries(meters.map((m: any) => [m.utility, m.unit]));
    const norm = (u: string) => String(u || "").toLowerCase().replace(/s$/, "");
    const lastYear = (m: string) => (Number(m.slice(0, 4)) - 1) + m.slice(4);
    const rows = list.map((m) => {
      const byUtil = used.map((u) => { const c = main.get(u + "|" + m) || { usage: 0, cost: 0 }; const ly = main.get(u + "|" + lastYear(m)); const f: any = factors.get(u); const same = f && norm(f.unit) === norm(unitOf[u]); const kg = f && same ? c.usage * Number(f.kg_per_unit) : null;
        return { utility: u, unit: unitOf[u], usage: Math.round(c.usage * 100) / 100, cost: Math.round(c.cost), lastYearUsage: ly ? Math.round(ly.usage * 100) / 100 : null, changePct: ly && ly.usage > 0 ? Math.round(((c.usage - ly.usage) / ly.usage) * 1000) / 10 : null, carbonKg: kg === null ? null : Math.round(kg) }; });
      const p = pm.get(m); const carbon = byUtil.reduce((a, x) => a + (x.carbonKg || 0), 0); const elec = byUtil.find((x) => x.utility === "electricity");
      return { month: m, byUtility: byUtil, cost: byUtil.reduce((a, x) => a + x.cost, 0), carbonKg: carbon, units: p ? Math.round(p.units) : 0, earnedMinutes: p ? Math.round(p.earned) : 0,
        costPerUnit: p && p.units > 0 ? Math.round((byUtil.reduce((a, x) => a + x.cost, 0) / p.units) * 100) / 100 : null, carbonKgPerUnit: p && p.units > 0 && carbon > 0 ? Math.round((carbon / p.units) * 1000) / 1000 : null, electricityPerMinute: p && p.earned > 0 && elec && elec.usage > 0 ? Math.round((elec.usage / p.earned) * 1000) / 1000 : null, outageDays: outage.get(m) || 0 };
    });
    const latest = [...list].reverse().find((m) => used.some((u) => (main.get(u + "|" + m) || { usage: 0 }).usage > 0)) || list[list.length - 1]; const areas: any[] = [];
    for (const u of used) { const total = main.get(u + "|" + latest); const names = new Set<string>(); for (const k of area.keys()) { const [ku, ka, km] = k.split("|"); if (ku === u && km === latest) names.add(ka); }
      for (const a of names) { const c = area.get(u + "|" + a + "|" + latest)!; areas.push({ utility: u, unit: unitOf[u], area: a, usage: Math.round(c.usage * 100) / 100, sharePct: total && total.usage > 0 ? Math.round((c.usage / total.usage) * 1000) / 10 : null }); }
      if (names.size && total) { const sub = subSum.get(u + "|" + latest); const rest = total.usage - (sub ? sub.usage : 0); areas.push({ utility: u, unit: unitOf[u], area: "Not metered separately", usage: Math.round(Math.max(0, rest) * 100) / 100, sharePct: total.usage > 0 ? Math.round((Math.max(0, rest) / total.usage) * 1000) / 10 : null }); } }
    const mismatch = [...factors.values()].filter((f: any) => used.includes(f.utility) && norm(f.unit) !== norm(unitOf[f.utility])).map((f: any) => f.utility + " (meter in " + unitOf[f.utility] + ", factor per " + f.unit + ")");
    const unchecked = [...factors.values()].filter((f: any) => !f.checked && used.includes(f.utility)).map((f: any) => f.utility);
    res.json({ months: rows, latest, byArea: areas, utilities: used, meters: meters.length, factorsUnchecked: unchecked, carbonLabel: "Carbon from utilities only. Not a full footprint: no suppliers, transport or products.",
      factorsMismatch: mismatch, factorsNote: mismatch.length ? "No carbon figure for: " + mismatch.join(", ") + ". Change the factor so it is per the meter's unit." : unchecked.length ? "These factors are placeholders and have not been checked against a published figure: " + unchecked.join(", ") + ". Do not quote the carbon figure until they are." : "" });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- waste
router.post("/waste", edit, async (req, res) => {
  try {
    const b = req.body || {}; const month = text(b.month, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad("Give the month as YYYY-MM.");
    const stream = text(b.stream, 40); if (!stream) throw bad("Name the waste stream."); const kg = num(b.kg); if (kg === null || kg <= 0) throw bad("Enter the weight in kg.");
    const disposal = ["sold", "recycled", "dumped"].includes(text(b.disposal, 10)) ? text(b.disposal, 10) : "dumped"; const amount = num(b.amount) || 0;
    const r = await query("INSERT INTO waste_entries (month, stream, kg, disposal, amount, note, entered_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [month, stream, kg, disposal, disposal === "dumped" ? -Math.abs(amount) : Math.abs(amount), text(b.note, 200), by(req)]);
    res.status(201).json({ id: Number(r[0].id) });
  } catch (e) { fail(res, e); }
});
router.get("/waste", view, async (req, res) => {
  try {
    const months = Math.max(1, Math.min(36, Math.round(Number(req.query.months) || 12))); const from = monthsBack(months)[0];
    const rows = await query("SELECT * FROM waste_entries WHERE month >= $1 ORDER BY month DESC, id DESC LIMIT 500", [from]);
    const byStream = new Map<string, { stream: string; kg: number; sold: number; recycled: number; dumped: number; amount: number }>();
    for (const r of rows) { const s = byStream.get(r.stream) || { stream: r.stream, kg: 0, sold: 0, recycled: 0, dumped: 0, amount: 0 }; s.kg += Number(r.kg); (s as any)[r.disposal] += Number(r.kg); s.amount += Number(r.amount); byStream.set(r.stream, s); }
    const total = [...byStream.values()].reduce((a, s) => ({ kg: a.kg + s.kg, kept: a.kept + s.sold + s.recycled, amount: a.amount + s.amount }), { kg: 0, kept: 0, amount: 0 });
    const byMonth = new Map<string, number>(); for (const r of rows) byMonth.set(r.month, (byMonth.get(r.month) || 0) + Number(r.kg));
    res.json({ from, streams: [...byStream.values()].map((s) => ({ ...s, kg: Math.round(s.kg), sold: Math.round(s.sold), recycled: Math.round(s.recycled), dumped: Math.round(s.dumped), amount: Math.round(s.amount) })).sort((a, b2) => b2.kg - a.kg), totalKg: Math.round(total.kg), divertedPct: total.kg > 0 ? Math.round((total.kept / total.kg) * 1000) / 10 : null, netRand: Math.round(total.amount), byMonth: monthsBack(months).map((m) => ({ month: m, kg: Math.round(byMonth.get(m) || 0) })),
      rows: rows.slice(0, 100).map((r: any) => ({ id: Number(r.id), month: r.month, stream: r.stream, kg: Number(r.kg), disposal: r.disposal, amount: Number(r.amount), note: r.note })) });
  } catch (e) { fail(res, e); }
});

export default router;
