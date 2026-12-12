import { Router, type IRouter } from "express";
import { rollsDb } from "../lib/stores/index.js";
const router: IRouter = Router();
// Operational names only; deliberately excludes counts, metres, values and history.
router.get("/reference/fabric-types", async (_req, res) => {
  try {
    const rolls = await rollsDb.getAll();
    res.json([...new Set(rolls.map(r => r.type).filter(Boolean))].sort());
  } catch { res.status(500).json({ error: "Unable to load fabric reference names." }); }
});
export default router;
