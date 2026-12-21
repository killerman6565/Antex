import { monthOfDateText } from "../lib/saTime.js";
import { Router, type IRouter } from "express";
import { rollsDb, historyDb, pricingDb } from "../lib/stores/index.js";
import { query } from "../lib/pg.js";

const router: IRouter = Router();

// The top bar badge and the stores dashboard read this on every module switch, so it is worked out by the database (one pass over the roll columns, three small queries) and never by reading every roll
// into the server. The conditions are the ones statusOf() and the old per-roll loop used: low or depleted is remain <= 0 or under 20% of the roll length.
router.get("/dashboard/metrics", async (req, res): Promise<void> => {
  try {
    const rawThreshold = (req.query as Record<string, string>).lowThreshold;
    const asked = rawThreshold ? parseFloat(rawThreshold) : 500;
    const lowThreshold = Number.isFinite(asked) ? asked : null; // a threshold that is not a number matches nothing, as before
    const [[t], [d], [x]] = await Promise.all([
      query(
        `SELECT count(*) AS total, count(*) FILTER (WHERE remain > 0) AS active, COALESCE(sum(remain), 0) AS metres,
                count(*) FILTER (WHERE cat = 'CMT' AND remain > 0) AS cmt, count(*) FILTER (WHERE cat = 'STOCK' AND remain > 0) AS stock, count(*) FILTER (WHERE cat = 'REMNANT' AND remain > 0) AS remnant,
                count(*) FILTER (WHERE remain <= 0 OR (len > 0 AND remain / len < 0.2)) AS low_or_depleted, count(*) FILTER (WHERE remain <= 0) AS depleted,
                count(*) FILTER (WHERE remain > 0 AND remain < $1::float8) AS low,
                COALESCE(sum(remain * CASE WHEN data->>'cost' ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN (data->>'cost')::float8 ELSE 0 END), 0) AS value
           FROM rolls`,
        [lowThreshold],
      ),
      query("SELECT count(*) AS n FROM discrepancies WHERE status = 'OPEN'"),
      query("SELECT count(*) AS n FROM transfers"),
    ]);
    res.json({ totalRolls: Number(t.total), activeRolls: Number(t.active), totalMetres: parseFloat(Number(t.metres).toFixed(1)), cmtRolls: Number(t.cmt), stockRolls: Number(t.stock), remnantRolls: Number(t.remnant), lowOrDepletedRolls: Number(t.low_or_depleted), depletedRolls: Number(t.depleted), lowRolls: Number(t.low), openDiscrepancies: Number(d.n), stockValue: parseFloat(Number(t.value).toFixed(2)), totalTransfers: Number(x.n) });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/dashboard/activity", async (req, res): Promise<void> => {
  try {
    const limit = parseInt((req.query as Record<string, string>).limit || "20", 10);
    res.json(await historyDb.getAll({ limit }));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/dashboard/by-location", async (_req, res): Promise<void> => {
  try {
    const allRolls = await rollsDb.getAll();
    const locationMap = new Map<string, { rollCount: number; totalMetres: number; activeMetres: number }>();
    for (const r of allRolls) {
      const loc = r.loc || "Unknown";
      if (!locationMap.has(loc)) locationMap.set(loc, { rollCount: 0, totalMetres: 0, activeMetres: 0 });
      const entry = locationMap.get(loc)!;
      entry.rollCount++; entry.totalMetres += r.len; entry.activeMetres += r.remain;
    }
    res.json(Array.from(locationMap.entries()).map(([location, data]) => ({ location, rollCount: data.rollCount, totalMetres: parseFloat(data.totalMetres.toFixed(1)), activeMetres: parseFloat(data.activeMetres.toFixed(1)) })));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/dashboard/by-fabric", async (_req, res): Promise<void> => {
  try {
    const allRolls = await rollsDb.getAll();
    const fabricMap = new Map<string, { fabricCat: string; rollCount: number; totalMetres: number; remainMetres: number }>();
    for (const r of allRolls) {
      if (!fabricMap.has(r.type)) fabricMap.set(r.type, { fabricCat: r.fabricCat || "other", rollCount: 0, totalMetres: 0, remainMetres: 0 });
      const entry = fabricMap.get(r.type)!;
      entry.rollCount++; entry.totalMetres += r.len; entry.remainMetres += r.remain;
    }
    res.json(Array.from(fabricMap.entries()).map(([type, data]) => ({ type, fabricCat: data.fabricCat, rollCount: data.rollCount, totalMetres: parseFloat(data.totalMetres.toFixed(1)), remainMetres: parseFloat(data.remainMetres.toFixed(1)) })).sort((a, b) => b.remainMetres - a.remainMetres));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/dashboard/quality-issues", async (_req, res): Promise<void> => {
  try {
    const [qualityRows, allRolls] = await Promise.all([historyDb.getAllByType("QUALITY"), rollsDb.getAll()]);
    const rollMap = new Map(allRolls.map(r => [r.rollId, r]));
    function parseMonthKey(dateStr: string): string {
      // Reads the day-first text we write now and the year-first text older lines may carry.
      const m = monthOfDateText(dateStr);
      if (!m) return "Unknown";
      return new Date(m.year, m.month - 1, 1).toLocaleString("en-ZA", { month: "short", year: "numeric" });
    }
    const TRACKED_REASONS = ["Shading Issue", "Fabric Flaw", "Remnant"] as const;
    type TrackedReason = typeof TRACKED_REASONS[number];
    type MonthEntry = { [K in TrackedReason]: number } & { metresByTypeByReason: { [K in TrackedReason]: Record<string, number> } };
    const monthMap = new Map<string, MonthEntry>();
    for (const row of qualityRows) {
      const month = parseMonthKey(row.date);
      const qty = row.qty;
      const match = (row.notes || "").match(/^\[([^\]]+)\]/);
      const reason = match ? match[1] : "Other";
      const roll = rollMap.get(row.rollId);
      const fabricType = roll?.type || "Unknown";
      if (!monthMap.has(month)) monthMap.set(month, { "Shading Issue": 0, "Fabric Flaw": 0, Remnant: 0, metresByTypeByReason: { "Shading Issue": {}, "Fabric Flaw": {}, Remnant: {} } });
      const entry = monthMap.get(month)!;
      if (reason === "Shading Issue" || reason === "Fabric Flaw" || reason === "Remnant") {
        (entry as any)[reason] += qty;
        const byType = (entry.metresByTypeByReason as any)[reason] as Record<string, number>;
        (byType as any)[fabricType] = ((byType as any)[fabricType] || 0) + qty;
      }
    }
    const sorted = Array.from(monthMap.entries()).map(([month, data]) => ({ month, "Shading Issue": data["Shading Issue"], "Fabric Flaw": data["Fabric Flaw"], Remnant: data.Remnant, metresByTypeByReason: data.metresByTypeByReason })).sort((a, b) => { const parse = (s: string) => new Date(s.replace(/(\w+)\s(\d{4})/, "$1 1 $2")).getTime(); return parse(a.month) - parse(b.month); });
    res.json(sorted);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/dashboard/low-fabrics", async (req, res): Promise<void> => {
  try {
    const allRolls = await rollsDb.getAll();
    let thresholds: Record<string, number> = {};
    try { const raw = (req.query as Record<string, string>).thresholds; if (raw) thresholds = JSON.parse(raw); } catch { thresholds = {}; }
    const typeMap = new Map<string, { remain: number; locs: Set<string> }>();
    for (const r of allRolls) {
      if (r.remain <= 0) continue;
      if (!typeMap.has(r.type)) typeMap.set(r.type, { remain: 0, locs: new Set() });
      const entry = typeMap.get(r.type)!;
      entry.remain += r.remain;
      if (r.loc) entry.locs.add(r.loc);
    }
    const lowTypes = Array.from(typeMap.entries())
      .filter(([type]) => { const min = thresholds[type]; return min != null && min > 0 && typeMap.get(type)!.remain < min; })
      .map(([type, data]) => ({ type, remain: parseFloat(data.remain.toFixed(1)), minThreshold: thresholds[type], locs: Array.from(data.locs).join(", ") }))
      .sort((a, b) => (a.remain / a.minThreshold) - (b.remain / b.minThreshold));
    res.json({ count: lowTypes.length, types: lowTypes });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/dashboard/by-location-type", async (_req, res): Promise<void> => {
  try {
    const allRolls = await rollsDb.getAll();
    const map = new Map<string, number>();
    for (const r of allRolls) { if (r.remain <= 0) continue; const key = `${r.loc || "Unknown"}|||${r.type || "Unknown"}`; map.set(key, (map.get(key) || 0) + r.remain); }
    res.json(Array.from(map.entries()).map(([key, metres]) => { const [location, type] = key.split("|||"); return { location, type, metres: parseFloat(metres.toFixed(2)) }; }));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/dashboard/by-garment-type", async (req, res): Promise<void> => {
  try {
    const [allRolls, priceMap] = await Promise.all([rollsDb.getAll(), pricingDb.getAll()]);
    const rawPrices = (req.query as Record<string, string>).prices;
    let clientPrices: Record<string, number> = {};
    try { if (rawPrices) clientPrices = JSON.parse(rawPrices); } catch { clientPrices = {}; }
    const map = new Map<string, { metres: number; value: number }>();
    let totalMetres = 0;
    for (const r of allRolls) {
      if (r.remain <= 0) continue;
      const info = priceMap[r.type];
      const key = info?.garmentType || "General";
      if (!map.has(key)) map.set(key, { metres: 0, value: 0 });
      const entry = map.get(key)!;
      const price = clientPrices[r.type] ?? info?.price ?? r.cost ?? 0;
      entry.metres += r.remain;
      entry.value += r.remain * price;
      totalMetres += r.remain;
    }
    res.json(Array.from(map.entries()).map(([garmentType, data]) => ({ garmentType, metres: parseFloat(data.metres.toFixed(1)), value: parseFloat(data.value.toFixed(2)), pct: totalMetres > 0 ? parseFloat(((data.metres / totalMetres) * 100).toFixed(1)) : 0 })).sort((a, b) => b.metres - a.metres));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/dashboard/fabric-types", async (_req, res): Promise<void> => {
  try {
    const allRolls = await rollsDb.getAll();
    const types = new Set<string>();
    for (const r of allRolls) { if (r.type) types.add(r.type); }
    res.json(Array.from(types).sort());
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Rolls with stock on hand that were received more than ?days ago (default 90).
// Roll age comes from the roll date (DD/MM/YYYY). Value uses the fabric price per metre.
router.get("/dashboard/aged-stock", async (req, res): Promise<void> => {
  try {
    const days = parseInt(String((req.query as Record<string, string>).days || "90"), 10) || 90;
    const [allRolls, priceMap] = await Promise.all([rollsDb.getAll(), pricingDb.getAll()]);
    const now = Date.now();
    const parse = (s: string): number | null => {
      const m = String(s || "").match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (!m) return null;
      return new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10)).getTime();
    };
    const map = new Map<string, { rolls: number; metres: number; value: number; oldestDays: number }>();
    let rolls = 0, metres = 0, value = 0;
    for (const r of allRolls) {
      if (!(r.remain > 0)) continue;
      const t = parse(r.date);
      if (t === null) continue;
      const age = Math.floor((now - t) / 86400000);
      if (age <= days) continue;
      const price = priceMap[r.type]?.price ?? r.cost ?? 0;
      if (!map.has(r.type)) map.set(r.type, { rolls: 0, metres: 0, value: 0, oldestDays: 0 });
      const e = map.get(r.type)!;
      e.rolls++; e.metres += r.remain; e.value += r.remain * price; e.oldestDays = Math.max(e.oldestDays, age);
      rolls++; metres += r.remain; value += r.remain * price;
    }
    const types = Array.from(map.entries())
      .map(([type, e]) => ({ type, rolls: e.rolls, metres: parseFloat(e.metres.toFixed(1)), value: parseFloat(e.value.toFixed(2)), oldestDays: e.oldestDays }))
      .sort((a, b) => b.value - a.value);
    res.json({ days, rolls, metres: parseFloat(metres.toFixed(1)), value: parseFloat(value.toFixed(2)), types });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
