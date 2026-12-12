import { Router, type IRouter } from "express";
import { historyDb } from "../lib/stores/index.js";

const router: IRouter = Router();

// The newest lines first. Without ?limit= the newest 2000 come back; the most that can be asked for is 5000.
const DEFAULT_LIMIT = 2000;
const MAX_LIMIT = 5000;

router.get("/history", async (req, res): Promise<void> => {
  try {
    const { rollId, type, search } = req.query as Record<string, string>;
    const asked = Math.floor(Number((req.query as any).limit));
    const limit = Number.isFinite(asked) && asked > 0 ? Math.min(asked, MAX_LIMIT) : DEFAULT_LIMIT;
    res.json(await historyDb.getAll({ rollId, type, search, limit }));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
