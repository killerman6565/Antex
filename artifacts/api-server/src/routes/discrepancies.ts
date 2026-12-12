import { Router, type IRouter } from "express";
import { discrepanciesDb, historyDb } from "../lib/stores/index.js";
import { saNow } from "../lib/saTime.js";
import { nonNegativeNumber } from "../lib/stockNum.js";

const router: IRouter = Router();

router.get("/discrepancies", async (req, res): Promise<void> => {
  try {
    const { status } = req.query as Record<string, string>;
    res.json(await discrepanciesDb.getAll(status ? { status } : undefined));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/discrepancies", async (req, res): Promise<void> => {
  try {
    const { rollId, expected, actual, raisedBy, notes } = req.body;
    if (!rollId || expected == null || actual == null) { res.status(400).json({ error: "rollId, expected, actual are required" }); return; }
    const exp = nonNegativeNumber(expected);
    const act = nonNegativeNumber(actual);
    if (exp === null || act === null) { res.status(400).json({ error: "expected and actual must be numbers, 0 or more" }); return; }
    const variance = parseFloat((act - exp).toFixed(2));
    const now = saNow();
    const disc = await discrepanciesDb.create({ date: now, rollId, expected: exp, actual: act, variance, raisedBy: raisedBy || "—", status: "OPEN", notes: notes || "" });
    await historyDb.create({ date: now, rollId, type: "DISCREPANCY", qty: Math.abs(variance), balance: act, operator: raisedBy || "—", notes: `Variance: ${variance}m. ${notes || ""}` });
    res.status(201).json(disc);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/discrepancies/:id/resolve", async (req, res): Promise<void> => {
  try {
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(await discrepanciesDb.resolve(rawId));
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
