import { Router, type IRouter } from "express";
import { settingsDb } from "../lib/stores/index.js";
import { getCatalogue, flatTypes, cleanCode } from "../lib/fabricCatalogue.js";
import { customersForMms } from "../ref/readthrough.js";

const router: IRouter = Router();

router.get("/settings/yields", async (_req, res): Promise<void> => {
  try { res.json(await settingsDb.get("garment-yields")); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

// A setting that is a map (name to value) must arrive as a plain object; one that is a list must arrive as an array.
const isMap = (v: any) => !!v && typeof v === "object" && !Array.isArray(v);

router.post("/settings/yields", async (req, res): Promise<void> => {
  try { if (!req.body || typeof req.body !== "object") { res.status(400).json({ error: "Expected an object of yields" }); return; } await settingsDb.set("garment-yields", req.body); res.json({ ok: true }); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/settings/thresholds", async (_req, res): Promise<void> => {
  try { res.json(await settingsDb.get("min-thresholds")); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/settings/thresholds", async (req, res): Promise<void> => {
  try { if (!isMap(req.body)) { res.status(400).json({ error: "Expected an object of thresholds" }); return; } await settingsDb.set("min-thresholds", req.body); res.json({ ok: true }); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/settings/kanban", async (_req, res): Promise<void> => {
  try { res.json(await settingsDb.get("kanban-defaults")); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/settings/kanban", async (req, res): Promise<void> => {
  try { if (!isMap(req.body)) { res.status(400).json({ error: "Expected an object of kanban settings" }); return; } await settingsDb.set("kanban-defaults", req.body); res.json({ ok: true }); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Customers that have a kanban bay on the Dispatch page. Savanna Sportswear only until more are added.
router.get("/settings/kanban-customers", async (_req, res): Promise<void> => {
  try {
    const list = await settingsDb.get<string[]>("kanban-customers");
    res.json(Array.isArray(list) ? list : ["Savanna Sportswear"]);
  }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/settings/kanban-customers", async (req, res): Promise<void> => {
  try {
    if (!Array.isArray(req.body)) { res.status(400).json({ error: "Expected an array of customer names" }); return; }
    const clean = req.body.map((c: any) => String(c).trim()).filter(Boolean);
    await settingsDb.set("kanban-customers", clean);
    res.json({ ok: true });
  }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

const DEFAULT_CUSTOMERS = ["Karoo Outfitters", "Savanna Sportswear", "Harbour Workwear"];

// Customers live in the central Settings page. The first read adopts anything this list held that Settings did not know,
// after that Settings is the only list (names on existing rolls, jobs and products are plain text and are not touched).
router.get("/settings/customers", async (_req, res): Promise<void> => {
  try {
    let legacy: string[] = [];
    try {
      const list = await settingsDb.get<string[]>("customers");
      legacy = Array.isArray(list) ? list.map((x) => String(x)) : [];
    } catch { /* nothing saved yet */ }
    res.json(await customersForMms(legacy, DEFAULT_CUSTOMERS));
  }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/settings/customers", async (_req, res): Promise<void> => {
  res.status(409).json({ error: "Customers are added in Settings (Settings, Customers).", message: "Customers are added in Settings (Settings, Customers)." });
});

router.get("/settings/products", async (_req, res): Promise<void> => {
  try {
    const list = await settingsDb.get<any[]>("products");
    res.json(Array.isArray(list) ? list : []);
  }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/settings/products", async (req, res): Promise<void> => {
  try { if (!Array.isArray(req.body)) { res.status(400).json({ error: "Expected a list of products" }); return; } await settingsDb.set("products", req.body); res.json({ ok: true }); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Fabric types are now derived from the fabric catalogue (quality + colour).
// Archived qualities/colours are left out of the list used by dropdowns.
router.get("/settings/fabric-types", async (req, res): Promise<void> => {
  try {
    const includeArchived = String((req.query as any).all || "") === "1";
    res.json(flatTypes(await getCatalogue(), includeArchived));
  }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

// Legacy endpoint, kept so older clients don't error. The catalogue is the source of truth.
router.post("/settings/fabric-types", async (_req, res): Promise<void> => {
  res.json({ ok: true, ignored: true, note: "Fabric types are managed through /settings/fabric-catalogue" });
});

router.get("/settings/fabric-catalogue", async (_req, res): Promise<void> => {
  try { res.json(await getCatalogue()); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/settings/fabric-catalogue", async (req, res): Promise<void> => {
  try {
    const body = req.body;
    if (!Array.isArray(body)) { res.status(400).json({ error: "Expected an array of fabric qualities" }); return; }
    const cleaned = body
      .filter((q: any) => q && String(q.quality || "").trim())
      .map((q: any) => ({
        id: String(q.id || ("q_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6))),
        quality: String(q.quality).trim(),
        code: cleanCode(q.code),
        cat: String(q.cat || "knit"),
        customer: String(q.customer || ""),
        composition: String(q.composition || ""),
        supplier: String(q.supplier || ""),
        archived: !!q.archived,
        colours: (Array.isArray(q.colours) ? q.colours : [])
          .filter((c: any) => c && String(c.colour || "").trim())
          .map((c: any) => ({ colour: String(c.colour).trim(), code: cleanCode(c.code), archived: !!c.archived })),
      }));
    await settingsDb.set("fabric-catalogue", cleaned);
    res.json(cleaned);
  }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.get("/settings/dispatch-log", async (_req, res): Promise<void> => {
  try {
    const list = await settingsDb.get<any[]>("dispatch-log");
    res.json(Array.isArray(list) ? list : []);
  }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/settings/dispatch-log", async (req, res): Promise<void> => {
  try { if (!Array.isArray(req.body)) { res.status(400).json({ error: "Expected a list" }); return; } await settingsDb.set("dispatch-log", req.body); res.json({ ok: true }); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
