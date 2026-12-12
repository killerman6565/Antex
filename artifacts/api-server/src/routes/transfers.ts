import { Router, type IRouter } from "express";
import { rollsDb, historyDb, transfersDb } from "../lib/stores/index.js";
import { saNow } from "../lib/saTime.js";

const router: IRouter = Router();


router.get("/transfers", async (_req, res): Promise<void> => {
  try { res.json(await transfersDb.getAll()); }
  catch (e: any) { res.status(500).json({ error: e.message }); }
});

router.post("/transfers", async (req, res): Promise<void> => {
  try {
    const { rollId, to, reason, operator, notes } = req.body;
    if (!rollId || !to) { res.status(400).json({ error: "rollId and to are required" }); return; }
    const roll = await rollsDb.getById(rollId);
    if (!roll) { res.status(404).json({ error: "Roll not found" }); return; }
    const from = roll.loc;
    await rollsDb.update(roll.id, { loc: to });
    const now = saNow();
    const transfer = await transfersDb.create({ date: now, rollId, from, to, reason: reason || "", operator: operator || "—", notes: notes || "" });
    await historyDb.create({ date: now, rollId, type: "TRANSFER", qty: roll.remain, balance: roll.remain, operator: operator || "—", notes: `${from} → ${to} | ${reason || ""}` });
    res.status(201).json(transfer);
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
