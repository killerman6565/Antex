import { getPool } from "../lib/pg";
import type { Pool } from "pg";
import { getRef, getRefMemo, newId, onRefWrite, setRef } from "./store";
import { pricingDb, settingsDb } from "../lib/stores/index.js";

// One source of truth. Settings holds the customers, garment types and production lines. The apps read them from here
// when they load. Nothing is copied by a person and nothing is pushed.
//
// The apps that keep rows keyed to these lists (Order Management's customer and line tables, the MMS customer list) are
// kept level with Settings every time they are read. The first time, anything those apps already held that Settings
// does not know is adopted into Settings, so no customer or line entered earlier is lost. After that Settings wins.

export const refPool = getPool();

const lc = (v: unknown) => String(v === undefined || v === null ? "" : v).trim().toLowerCase();
const clean = (v: unknown) => String(v === undefined || v === null ? "" : v).trim();

export type RefCustomerRow = { id: string; name: string; active: boolean };

// Once a list has been adopted it stays adopted, so the answer is remembered and the check costs nothing afterwards.
const adoptedKeys = new Set<string>();
async function adoptedOnce(key: string): Promise<boolean> {
  if (adoptedKeys.has(key)) return true;
  const done = (await getRef<any>(refPool, key, null)) !== null;
  if (done) adoptedKeys.add(key);
  return done;
}

// Order Management is brought level with Settings at most every 20 seconds, and straight away after Settings changes.
let lastReconcile = 0;
onRefWrite((key) => {
  if (key === "customers" || key === "lines") lastReconcile = 0;
});

// Settings customers, with the MMS list adopted the first time it is read.
export async function customersForMms(legacy: string[], defaults: string[]): Promise<string[]> {
  const list = await getRef<RefCustomerRow[]>(refPool, "customers", []);
  if (!(await adoptedOnce("mmsCustomersAdopted"))) {
    const names = legacy.length ? legacy : list.length ? [] : defaults;
    let changed = false;
    names.forEach((n) => {
      const name = clean(n);
      if (name && !list.some((c) => lc(c.name) === lc(name))) {
        list.push({ id: newId(), name, active: true });
        changed = true;
      }
    });
    if (changed) await setRef(refPool, "customers", list);
    // An empty MMS list next to a filled Settings list may be a failed read, so that case is tried again next time.
    if (legacy.length > 0 || list.length === 0 || changed) await setRef(refPool, "mmsCustomersAdopted", { at: new Date().toISOString() });
  }
  return list.filter((c) => c && clean(c.name) && c.active !== false).map((c) => clean(c.name)).sort((a, b) => a.localeCompare(b));
}

const MMS_DEFAULT_GARMENTS = ["Shirt", "Boxer", "Chino", "Dress", "Swimshort", "Golfer", "Jacket", "Short", "Other"];

// The MMS never had a list of garment types: it keeps them as text on each customer's products and on the fabric prices,
// plus a short fixed list. The first time they are needed, every distinct name is taken into Settings (once), so the
// robot, the time studies and the pickers all see the full set. After that Settings is the only list.
export async function adoptMmsGarments(): Promise<void> {
  if (await adoptedOnce("mmsGarmentsAdopted")) return;
  let products: any[] = [];
  let prices: any[] = [];
  try {
    const p = await settingsDb.get<any[]>("products");
    products = Array.isArray(p) ? p : [];
  } catch (_e) {
    /* nothing saved yet */
  }
  try {
    const p = await pricingDb.getAll();
    prices = Array.isArray(p) ? p : [];
  } catch (_e) {
    /* nothing saved yet */
  }
  // An empty answer may be a failed read, so it is tried again next time instead of being recorded as done.
  if (products.length + prices.length === 0) return;
  const names = [...MMS_DEFAULT_GARMENTS];
  products.forEach((p) => p && p.garmentType && names.push(String(p.garmentType)));
  prices.forEach((p) => p && p.garmentType && names.push(String(p.garmentType)));
  const list = await getRef<any[]>(refPool, "garments", []);
  let changed = false;
  names.map(clean).filter(Boolean).forEach((n) => {
    if (!list.some((g) => lc(g && g.name) === lc(n))) {
      list.push({ id: newId(), name: n, category: "", smv: "", smvSource: "manual", smvUpdated: "", hourlyTarget: "", price: "" });
      changed = true;
    }
  });
  if (changed) await setRef(refPool, "garments", list);
  await setRef(refPool, "mmsGarmentsAdopted", { at: new Date().toISOString() });
}

export async function garmentNames(): Promise<string[]> {
  await adoptMmsGarments().catch(() => undefined);
  const list = await getRefMemo<any[]>(refPool, "garments", []);
  return list.map((g) => clean(g && g.name)).filter(Boolean);
}

// Settings changes made from inside an app (for example an old client that still calls the add endpoint).
export async function refAddName(kind: "customers" | "lines", name: string): Promise<void> {
  const n = clean(name);
  if (!n) return;
  const list = await getRef<any[]>(refPool, kind, []);
  const hit = list.find((x) => lc(x && x.name) === lc(n));
  if (hit) {
    if (hit.active === false) {
      hit.active = true;
      await setRef(refPool, kind, list);
    }
    return;
  }
  list.push(kind === "customers" ? { id: newId(), name: n, active: true } : { id: newId(), name: n, operators: "", minutesPerDay: "540", efficiency: "80", active: true, omLineName: n });
  await setRef(refPool, kind, list);
}

export async function refSetActive(kind: "customers" | "lines", name: string, active: boolean): Promise<void> {
  const list = await getRef<any[]>(refPool, kind, []);
  const hit = list.find((x) => lc(x && (kind === "lines" && x.omLineName ? x.omLineName : x.name)) === lc(name) || lc(x && x.name) === lc(name));
  if (hit && (hit.active !== false) !== active) {
    hit.active = active;
    await setRef(refPool, kind, list);
  }
}

export async function refRemoveCustomer(name: string): Promise<void> {
  const list = await getRef<any[]>(refPool, "customers", []);
  const next = list.filter((x) => lc(x && x.name) !== lc(name));
  if (next.length !== list.length) await setRef(refPool, "customers", next);
}

// Keeps Order Management's customer and line tables level with Settings. Call before reading them.
export async function reconcileOm(): Promise<void> {
  if (Date.now() - lastReconcile < 20_000) return;
  lastReconcile = Date.now();
  const customers = await getRef<any[]>(refPool, "customers", []);
  const lines = await getRef<any[]>(refPool, "lines", []);
  const cpC = (await refPool.query("SELECT id, name, active FROM cp_customers")).rows as { id: number; name: string; active: boolean }[];
  const cpL = (await refPool.query("SELECT id, name, active FROM cp_lines")).rows as { id: number; name: string; active: boolean }[];

  if (!(await adoptedOnce("omAdopted"))) {
    let cChanged = false;
    let lChanged = false;
    cpC.forEach((c) => {
      if (!customers.some((x) => lc(x.name) === lc(c.name))) {
        customers.push({ id: newId(), name: c.name, active: c.active });
        cChanged = true;
      }
    });
    cpL.forEach((l) => {
      if (!lines.some((x) => lc(x.omLineName || x.name) === lc(l.name) || lc(x.name) === lc(l.name))) {
        lines.push({ id: newId(), name: l.name, operators: "", minutesPerDay: "540", efficiency: "80", active: l.active, omLineName: l.name });
        lChanged = true;
      }
    });
    if (cChanged) await setRef(refPool, "customers", customers);
    if (lChanged) await setRef(refPool, "lines", lines);
    await setRef(refPool, "omAdopted", { at: new Date().toISOString() });
  }

  for (const c of customers) {
    const name = clean(c && c.name);
    if (!name) continue;
    const active = c.active !== false;
    const hit = cpC.find((x) => lc(x.name) === lc(name));
    if (!hit) await refPool.query("INSERT INTO cp_customers (name, active) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING", [name, active]);
    else if (hit.active !== active) await refPool.query("UPDATE cp_customers SET active = $2 WHERE id = $1", [hit.id, active]);
  }
  for (const l of lines) {
    if (l && l.demo) continue; // the Production Robot demo lines are not Order Management lines
    const name = clean(l && (l.omLineName || l.name));
    if (!name) continue;
    const active = l.active !== false;
    const hit = cpL.find((x) => lc(x.name) === lc(name));
    if (!hit) await refPool.query("INSERT INTO cp_lines (name, active, position) VALUES ($1, $2, (SELECT COALESCE(MAX(position), 0) + 1 FROM cp_lines)) ON CONFLICT (name) DO NOTHING", [name, active]);
    else if (hit.active !== active) await refPool.query("UPDATE cp_lines SET active = $2 WHERE id = $1", [hit.id, active]);
  }
  // A name that Settings no longer has (renamed or removed there) is switched off here, never deleted, so the orders
  // that carry it keep working.
  const keepC = new Set(customers.map((c) => lc(c && c.name)));
  for (const x of cpC) if (x.active && !keepC.has(lc(x.name))) await refPool.query("UPDATE cp_customers SET active = FALSE WHERE id = $1", [x.id]);
  const keepL = new Set(lines.filter((l) => l && !l.demo).map((l) => lc(l.omLineName || l.name)));
  for (const x of cpL) if (x.active && !keepL.has(lc(x.name))) await refPool.query("UPDATE cp_lines SET active = FALSE WHERE id = $1", [x.id]);
}

// ---- Costing and the Production Robot read the garment types and lines directly ----

export async function costingGarments(): Promise<{ id: string; name: string; smv: string; price: string }[]> {
  const list = await getRefMemo<any[]>(refPool, "garments", []);
  return list
    .filter((g) => g && clean(g.name))
    .map((g) => ({ id: String(g.id), name: clean(g.name), smv: clean(g.smv), price: clean(g.price) }));
}

// The robot's own copy of the garment types and lines is retired once the ids are unified (see unify.ts): from then on its
// configuration reads them from Settings.
export async function idsUnified(): Promise<boolean> {
  return (await getRefMemo<any>(refPool, "idsUnified", null)) !== null;
}

export async function robotGarmentsFromRef(): Promise<any[]> {
  const list = await getRefMemo<any[]>(refPool, "garments", []);
  return list
    .filter((g) => g && clean(g.name))
    .map((g) => ({ id: String(g.id), name: clean(g.name), target: clean(g.hourlyTarget), ...(parseFloat(clean(g.smv)) > 0 ? { smv: clean(g.smv) } : {}), ...(g.smvSource === "time study" || g.smvSource === "Argento study" ? { fromTakt: true } : {}) }));
}

export async function robotLinesFromRef(): Promise<any[]> {
  const list = await getRefMemo<any[]>(refPool, "lines", []);
  // A line is a Production Robot line when its robot link is set (after unifying, the link is the line's own id).
  return list
    .filter((l) => l && clean(l.name) && l.active !== false && clean(l.robotLineId))
    .map((l) => ({ id: String(l.id), name: clean(l.name), garmentId: clean(l.robotGarmentId), target: clean(l.robotTarget) }));
}

// The crew and planning efficiency typed in Settings, Lines, keyed by the line's robot id (and its own id), for screens and predictions that need them.
export async function lineSetupByRobotId(): Promise<Map<string, { operators: number; efficiency: number }>> {
  const list = await getRefMemo<any[]>(refPool, "lines", []);
  const out = new Map<string, { operators: number; efficiency: number }>();
  for (const l of list) {
    if (!l) continue;
    const v = { operators: parseFloat(clean(l.operators)) || 0, efficiency: parseFloat(clean(l.efficiency)) || 0 };
    out.set(String(l.id), v);
    if (clean(l.robotLineId)) out.set(clean(l.robotLineId), v);
  }
  return out;
}
