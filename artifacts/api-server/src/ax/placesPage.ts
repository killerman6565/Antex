// Stock places. Mounted at /api/ax/places: the list kept under Settings, Stock places, and what each holds.
import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { allPlaces, balances } from "./places";
import { fail, bad, missing, text, bool, actor, event } from "./util";

const router: IRouter = Router();
const view = requirePerm("ax.view");
const admin = requirePerm("ax.admin");

router.get("/", view, async (_req, res) => {
  try {
    const [places, stock] = await Promise.all([allPlaces(), balances()]);
    res.json({ places, stock });
  } catch (e) { fail(res, e); }
});

router.post("/", admin, async (req, res) => {
  try {
    const name = text(req.body && req.body.name, 40).trim(); if (!name) throw bad("Give the place a name.");
    const key = name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20); if (!key) throw bad("Use letters or numbers in the name.");
    if ((await query("SELECT 1 FROM ax_warehouses WHERE key = $1 OR lower(name) = lower($2)", [key, name])).length) throw bad("There is already a place called " + name + ".");
    await query("INSERT INTO ax_warehouses (key, name, mode, sort) VALUES ($1,$2,'quantity', (SELECT coalesce(max(sort), 0) + 1 FROM ax_warehouses))", [key, name]);
    await event("settings", actor(req), "Stock place " + name + " added (kept by quantity)");
    res.status(201).json({ key });
  } catch (e) { fail(res, e); }
});

router.put("/:key", admin, async (req, res) => {
  try {
    const p = (await query("SELECT key, name, mode, active FROM ax_warehouses WHERE key = $1", [text(req.params.key, 20)]))[0]; if (!p) throw missing("Stock place");
    const name = req.body && "name" in req.body ? text(req.body.name, 40).trim() : p.name; if (!name) throw bad("Give the place a name.");
    const active = req.body && "active" in req.body ? bool(req.body.active) : p.active;
    if (name !== p.name && (await query("SELECT 1 FROM ax_warehouses WHERE lower(name) = lower($1) AND key <> $2", [name, p.key])).length) throw bad("There is already a place called " + name + ".");
    if (!active && p.mode === "scan") throw bad(p.name + " is where goods are packed and scanned, so it stays on.");
    if (!active && (await balances(p.key)).length) throw bad(p.name + " still shows stock. Send it back or count it to nothing first.");
    await query("UPDATE ax_warehouses SET name = $2, active = $3 WHERE key = $1", [p.key, name, active]);
    await event("settings", actor(req), "Stock place " + p.name + (name !== p.name ? " renamed " + name : "") + (active !== p.active ? (active ? " switched on" : " switched off") : ""));
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
