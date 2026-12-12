import { Router, type IRouter } from "express";
import { rollsDb, settingsDb } from "../lib/stores/index.js";
import { deliveriesDb } from "../lib/deliveriesDb.js";

const router: IRouter = Router();

// Bin names follow row-rack-level, e.g. A-3-2 = row A, rack 3, level 2. Level 1 is the floor.
// Receiving and Cutting are virtual locations: a roll always has a place, but they hold no capacity.
export type BinLayout = { rows: string[]; racks: number; levels: number; capacity: number; racksByRow?: Record<string, number>; depths?: Record<string, number> };

export const DEFAULT_LAYOUT: BinLayout = { rows: ["A", "B"], racks: 5, levels: 3, capacity: 10 };
export const VIRTUAL_LOCATIONS = ["RECEIVING", "CUTTING", "QUARANTINE"];

export async function getLayout(): Promise<BinLayout> {
  const saved: any = await settingsDb.get("bin-layout");
  if (saved && Array.isArray(saved.rows) && saved.rows.length && saved.racks > 0 && saved.levels > 0 && saved.capacity > 0) {
    return { rows: saved.rows.map(String), racks: Number(saved.racks), levels: Number(saved.levels), capacity: Number(saved.capacity), racksByRow: saved.racksByRow && typeof saved.racksByRow === "object" ? saved.racksByRow : undefined, depths: saved.depths && typeof saved.depths === "object" ? saved.depths : undefined };
  }
  return DEFAULT_LAYOUT;
}

export function binNamesOf(l: BinLayout): { name: string; row: string; rack: number; level: number }[] {
  const out: { name: string; row: string; rack: number; level: number }[] = [];
  for (const row of l.rows) for (let rack = 1; rack <= ((l.racksByRow && l.racksByRow[row]) || l.racks); rack++) for (let level = 1; level <= l.levels; level++) out.push({ name: row + "-" + rack + "-" + level, row, rack, level });
  return out;
}

function r1(n: number) { return Math.round(n * 10) / 10; }

router.get("/bins", async (_req, res): Promise<void> => {
  try {
    const oldMap: any = (await settingsDb.get("bin-old-stock")) || {};
    const layout = await getLayout();
    const bins = binNamesOf(layout);
    const lc = new Map(bins.map((b) => [b.name.toLowerCase(), b.name]));
    const vc = new Map(VIRTUAL_LOCATIONS.map((v) => [v.toLowerCase(), v]));
    const occ = new Map<string, { rolls: number; metres: number }>();
    const virt = new Map<string, { rolls: number; metres: number }>();
    const unassigned = { rolls: 0, metres: 0 };
    const unknownNames = new Set<string>();

    const rolls = (await rollsDb.getAll()).filter((r: any) => r.remain > 0);
    for (const r of rolls) {
      const raw = String(r.storageLoc || "").trim();
      const k = raw.toLowerCase();
      const inBin = lc.get(k);
      const inVirt = vc.get(k);
      if (inBin) {
        const e = occ.get(inBin) || { rolls: 0, metres: 0 };
        e.rolls++; e.metres += r.remain; occ.set(inBin, e);
      } else if (inVirt) {
        const e = virt.get(inVirt) || { rolls: 0, metres: 0 };
        e.rolls++; e.metres += r.remain; virt.set(inVirt, e);
      } else {
        unassigned.rolls++; unassigned.metres += r.remain;
        if (raw) unknownNames.add(raw);
      }
    }

    const outBins = bins.map((b) => {
      const o = occ.get(b.name) || { rolls: 0, metres: 0 };
      return { ...b, oldStock: Array.isArray(oldMap[b.name]) ? oldMap[b.name] : [], depth: layout.depths ? (layout.depths[b.row + "-" + b.rack] || null) : null, width: 1.5, rolls: o.rolls, metres: r1(o.metres), capacity: layout.capacity, pct: Math.round((o.rolls / layout.capacity) * 100) };
    });
    const capacity = bins.length * layout.capacity;
    const inBins = outBins.reduce((a, b) => a + b.rolls, 0);

    const deliveries = (await deliveriesDb.getAll()).filter((d: any) => d.status === "EXPECTED");
    const incomingRolls = deliveries.reduce((a: number, d: any) => a + (d.rolls || []).length, 0);
    const toPlace = unassigned.rolls + Array.from(virt.values()).reduce((a, v) => a + v.rolls, 0);
    const projectedRolls = inBins + toPlace + incomingRolls;

    res.json({
      layout,
      bins: outBins,
      virtual: VIRTUAL_LOCATIONS.map((n) => ({ name: n, rolls: (virt.get(n) || { rolls: 0 }).rolls, metres: r1((virt.get(n) || { metres: 0 }).metres) })),
      unassigned: { rolls: unassigned.rolls, metres: r1(unassigned.metres), locations: Array.from(unknownNames).slice(0, 12) },
      totals: {
        bins: bins.length,
        capacity,
        rolls: inBins,
        pct: capacity > 0 ? Math.round((inBins / capacity) * 100) : 0,
        overBins: outBins.filter((b) => b.rolls > b.capacity).length,
        fullBins: outBins.filter((b) => b.rolls >= b.capacity).length,
      },
      incoming: { rolls: incomingRolls, deliveries: deliveries.length },
      projected: { rolls: projectedRolls, pct: capacity > 0 ? Math.round((projectedRolls / capacity) * 100) : 0, overBy: Math.max(0, projectedRolls - capacity) },
    });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/bins/layout", async (req, res): Promise<void> => {
  try {
    const b = req.body || {};
    const rowsIn: string[] = Array.isArray(b.rows) ? b.rows : String(b.rows || "").split(/[,\s;]+/);
    const rows = rowsIn.map((x) => String(x).trim().toUpperCase()).filter((x) => x);
    const racks = parseInt(b.racks, 10);
    const levels = parseInt(b.levels, 10);
    const capacity = parseInt(b.capacity, 10);
    if (!rows.length || rows.length > 12) { res.status(400).json({ error: "Enter between 1 and 12 row letters, e.g. A, B" }); return; }
    if (rows.some((x) => !/^[A-Z0-9]{1,3}$/.test(x))) { res.status(400).json({ error: "Row names must be 1 to 3 letters or numbers" }); return; }
    if (new Set(rows).size !== rows.length) { res.status(400).json({ error: "Row names must be different" }); return; }
    if (!(racks >= 1 && racks <= 40)) { res.status(400).json({ error: "Racks per row must be between 1 and 40" }); return; }
    if (!(levels >= 1 && levels <= 8)) { res.status(400).json({ error: "Levels must be between 1 and 8" }); return; }
    if (!(capacity >= 1 && capacity <= 500)) { res.status(400).json({ error: "Capacity per bin must be between 1 and 500 rolls" }); return; }

    const prev = await getLayout();
    const layout: BinLayout = { rows, racks, levels, capacity, racksByRow: b.racksByRow && typeof b.racksByRow === "object" ? b.racksByRow : prev.racksByRow, depths: b.depths && typeof b.depths === "object" ? b.depths : prev.depths };
    await settingsDb.set("bin-layout", layout);

    const valid = new Set(binNamesOf(layout).map((x) => x.name.toLowerCase()));
    VIRTUAL_LOCATIONS.forEach((v) => valid.add(v.toLowerCase()));
    const orphaned = (await rollsDb.getAll()).filter((r: any) => r.remain > 0 && !valid.has(String(r.storageLoc || "").trim().toLowerCase())).length;
    res.json({ layout, bins: binNamesOf(layout).length, capacity: binNamesOf(layout).length * capacity, rollsWithoutValidBin: orphaned });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Old stock and rolls from cancelled orders that sit in a bin but are not in the stores book.
// Kept apart from the roll register so book totals, allocation and reports are not affected.
router.post("/bins/old-stock", async (req, res): Promise<void> => {
  try {
    const body = req.body || {};
    const out: Record<string, any[]> = {};
    Object.keys(body).forEach((bin) => {
      const list = Array.isArray(body[bin]) ? body[bin] : [];
      const clean = list
        .map((x: any) => ({ fabric: String((x && x.fabric) || "").trim(), rolls: Math.max(0, Math.round(Number(x && x.rolls) || 0)), note: String((x && x.note) || "").trim() }))
        .filter((x: any) => x.fabric);
      if (clean.length) out[String(bin)] = clean;
    });
    await settingsDb.set("bin-old-stock", out);
    res.json({ ok: true, bins: Object.keys(out).length });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
