import { Router, type IRouter } from "express";
import { pricingDb } from "../lib/stores/index.js";
import { garmentNames } from "../ref/readthrough.js";

const router: IRouter = Router();

const GARMENT_TYPES = ["Shirt", "Boxer", "Chino", "Dress", "Swimshort", "Golfer", "Jacket", "Short", "Other"] as const;

// The garment types come from Settings. The fixed list is only used until Settings has any.
router.get("/pricing/garment-types", async (_req, res) => {
  try {
    const names = await garmentNames();
    res.json(names.length ? (names.some((n) => n.toLowerCase() === "other") ? names : [...names, "Other"]) : GARMENT_TYPES);
  } catch {
    res.json(GARMENT_TYPES);
  }
});

router.get("/pricing", async (_req, res) => {
  try {
    res.json(await pricingDb.getAll());
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/pricing", async (req, res) => {
  try {
    const incoming: Record<string, { price: number; garmentType: string }> = req.body;
    const toUpsert = Object.entries(incoming)
      .filter(([, v]) => v != null && !isNaN(Number(v.price)))
      .map(([fabricType, v]) => ({
        fabricType,
        pricePerMetre: Number(v.price),
        garmentType: v.garmentType ?? "Other",
      }));
    await pricingDb.upsertMany(toUpsert);
    res.json({ ok: true, saved: toUpsert.length });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
