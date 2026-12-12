import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requireAdmin, accountFailure } from "../lib/authorization";
import { accounts } from "../lib/account-service";
import { DEMO_MODE } from "../lib/demo";
import { DEPARTMENTS, departmentByKey, demoPeople, DEMO_PIN } from "../lib/departments";
import { isValidPin, verifyPin, pinLimiter } from "../lib/tabletPin";
import { audit } from "../lib/audit";
import { newId } from "../ref/store";
import { text, fail, bad, missing } from "../purchasing/util";

// Kiosk stations: a tablet at a sewing line, the cutting table, the examining table, the packing station or the gate. A shared sign-in with the operator role and a station can
// only use that station's screens (the app locks to /kiosk). Mounted at /api/kiosk. The station screens themselves call the ordinary line, bundle, cutting and despatch endpoints.
const router: IRouter = Router();
export const KINDS = ["line", "cutting", "examining", "packing", "gate", "store", "trims", "quality", "workshop"];

// One tablet of each kind exists from the start, so a department can open its tablet without an administrator setting it up first. Only a kind that has no station at all gets one;
// sewing lines are left to the administrator (a line station needs its line). Called at start-up.
const DEFAULT_STATIONS: [string, string][] = [["store", "Fabric store"], ["trims", "Trims store"], ["cutting", "Cutting table"], ["quality", "Quality inspector"], ["examining", "Examining table"], ["packing", "Packing station"], ["gate", "Gate"], ["workshop", "Workshop"]];
export async function ensureDefaultStations(): Promise<number> {
  let made = 0;
  for (const [kind, name] of DEFAULT_STATIONS) {
    if ((await query("SELECT 1 FROM stations WHERE kind = $1 LIMIT 1", [kind])).length) continue;
    if ((await query("SELECT 1 FROM stations WHERE lower(name) = lower($1)", [name])).length) continue;
    await query("INSERT INTO stations (id, name, kind, line_id, warehouse_id) VALUES ($1,$2,$3,'','')", [newId(), name, kind]);
    made += 1;
  }
  return made;
}
const out = (s: any) => ({ id: s.id, name: s.name, kind: s.kind, lineId: s.line_id, warehouseId: s.warehouse_id, active: s.active });

router.get("/stations", async (req, res) => {
  try { res.json((await query("SELECT * FROM stations" + (req.query.all === "1" ? "" : " WHERE active") + " ORDER BY kind, name")).map(out)); } catch (e) { fail(res, e); }
});

// Switch department on a shared tablet. Reading needs only the ordinary sign-in the tablet already has (the guard in routes/index.ts), as for /stations.
// The PIN is NOT a login: the tablet stays signed in with its shared account and a right PIN only tells the tablet whose name to record on what it saves.
// Our own errors (bad input) keep their plain message; anything from Clerk goes through accountFailure, which never forwards Clerk's text.
const tabletFail = (res: any, e: any) => { if (e && e.status && !e.errors) fail(res, e); else accountFailure(res, e); };
router.get("/departments", async (_req, res) => {
  try {
    const st = await query("SELECT id, kind FROM stations WHERE active ORDER BY kind, name");
    res.json(DEPARTMENTS.map((d) => {
      const mine = st.filter((s: any) => d.kinds.includes(s.kind));
      return { key: d.key, label: d.label, kind: mine.length ? mine[0].kind : d.kinds[0], kinds: d.kinds, stationIds: mine.map((s: any) => String(s.id)) };
    }).filter((d) => d.stationIds.length));
  } catch (e) { fail(res, e); }
});

router.get("/people", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const dep = departmentByKey(String(req.query.department || ""));
    if (!dep) throw bad("Choose a department.");
    // DEMO ONLY: no real accounts, so the fictional cast stands in (lib/departments.ts).
    if (DEMO_MODE) { res.json(demoPeople(dep.key)); return; }
    if (!process.env.DATABASE_URL) { res.json([]); return; }
    const rows = await query("SELECT clerk_user_id FROM user_roles WHERE roles && $1::text[]", [dep.roles]);
    res.json(await accounts.people(rows.map((r: any) => String(r.clerk_user_id))));
  } catch (e) { tabletFail(res, e); }
});

router.post("/pin/verify", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const userId = text(req.body && req.body.userId, 120), pin = String((req.body && req.body.pin) ?? "");
    if (!userId || !isValidPin(pin)) throw bad("Enter the four-digit PIN.");
    const wait = pinLimiter.lockedMinutes(userId);
    if (wait) { res.status(429).json({ error: "Too many wrong tries. Try again in " + wait + (wait === 1 ? " minute." : " minutes."), minutes: wait }); return; }
    let name = "", right = false;
    if (DEMO_MODE) {
      // DEMO ONLY: the fixed PIN 1234 for the sample people. Never reached when DEMO_MODE=0 (real sign-in on).
      for (const d of DEPARTMENTS) { const p = demoPeople(d.key).find((x) => x.userId === userId); if (p) name = p.name; }
      right = !!name && pin === DEMO_PIN;
    } else {
      const p = await accounts.pinOf(userId);
      name = p.name;
      if (!p.hash || !p.usable) { res.status(401).json({ error: "This person has no PIN yet. Ask an administrator to set one." }); return; }
      right = verifyPin(pin, p.hash);
    }
    if (!right) {
      const locked = pinLimiter.fail(userId);
      if (locked) { res.status(429).json({ error: "Too many wrong tries. Try again in " + locked + " minutes.", minutes: locked }); return; }
      res.status(401).json({ error: "That PIN is not right." }); return;
    }
    pinLimiter.ok(userId);
    res.json({ ok: true, name });
  } catch (e) { tabletFail(res, e); }
});

async function check(b: any, id?: string) {
  const name = text(b.name, 80), kind = text(b.kind, 12) || "line", lineId = text(b.lineId, 60), warehouseId = text(b.warehouseId, 40);
  if (!name) throw bad("Name the station.");
  if (!KINDS.includes(kind)) throw bad("The kind must be one of " + KINDS.join(", ") + ".");
  if (kind === "line" && !lineId) throw bad("A line station needs its line.");
  if ((await query("SELECT 1 FROM stations WHERE lower(name) = lower($1) AND ($2 = '' OR id <> $2)", [name, id || ""])).length) throw bad("There is already a station called " + name + ".");
  return { name, kind, lineId: kind === "line" ? lineId : "", warehouseId };
}
router.post("/stations", requireAdmin, async (req, res) => {
  try {
    const v = await check(req.body || {});
    const id = newId();
    await query("INSERT INTO stations (id, name, kind, line_id, warehouse_id) VALUES ($1,$2,$3,$4,$5)", [id, v.name, v.kind, v.lineId, v.warehouseId]);
    await audit(req, "create", "station", id);
    res.status(201).json(out((await query("SELECT * FROM stations WHERE id = $1", [id]))[0]));
  } catch (e) { fail(res, e); }
});
router.put("/stations/:id", requireAdmin, async (req, res) => {
  try {
    const id = String(req.params.id);
    if (!(await query("SELECT 1 FROM stations WHERE id = $1", [id])).length) throw missing("Station");
    const v = await check(req.body || {}, id);
    // A save that leaves active out keeps the stored value.
    const stored = (await query("SELECT active FROM stations WHERE id = $1", [id]))[0];
    const active = req.body && typeof req.body.active === "boolean" ? req.body.active : stored ? !!stored.active : true;
    if (!active && (await query("SELECT 1 FROM user_roles WHERE station_id = $1", [id])).length) throw bad("A tablet sign-in is assigned to this station. Move it to another station first.");
    await query("UPDATE stations SET name = $2, kind = $3, line_id = $4, warehouse_id = $5, active = $6 WHERE id = $1", [id, v.name, v.kind, v.lineId, v.warehouseId, active]);
    await audit(req, "update", "station", id);
    res.json(out((await query("SELECT * FROM stations WHERE id = $1", [id]))[0]));
  } catch (e) { fail(res, e); }
});
router.delete("/stations/:id", requireAdmin, async (req, res) => {
  try {
    const id = String(req.params.id);
    if ((await query("SELECT 1 FROM user_roles WHERE station_id = $1", [id])).length) throw bad("A tablet sign-in is assigned to this station. Move it to another station first.");
    const r = await query("DELETE FROM stations WHERE id = $1 RETURNING id", [id]);
    if (!r.length) throw missing("Station");
    await audit(req, "delete", "station", id);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
