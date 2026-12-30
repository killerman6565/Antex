import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import healthRouter from "./health";
import usersRouter from "./users";
import { DEMO_MODE } from "../lib/demo";

const router: IRouter = Router();

// The health probe stays public.
router.use(healthRouter);
// Antex order inbox: a forwarding rule on the order mailboxes posts here with the key in AX_INBOX_KEY (checked in the handler; off when unset).
router.post("/ax/inbox/ingest", async (req, res, next) => { try { (await import("../ax/inbox")).ingest(req, res); } catch (e) { next(e); } });
// Antex customer status page: read only, one customer's open orders, behind a long random token the office makes and can revoke.
router.get("/ax/public/status/:token", async (req, res, next) => { try { (await import("../ax/orders")).publicStatus(req, res); } catch (e) { next(e); } });
// Everything below needs a sign-in (the demo has none).
router.use((req, res, next) => {
  if (DEMO_MODE || getAuth(req).userId) { next(); return; }
  res.status(401).json({ error: "Unauthorized" });
});
router.use(usersRouter);
// The whole-database backup (it holds sign-in roles and the audit trail as well as the Antex tables).
router.use("/backup", async (req, res, next) => {
  try { (await import("../backup/index")).default(req, res, next); } catch (e: any) { res.status(503).json({ message: "Backups are unavailable: " + e.message }); }
});
router.use("/ax", async (req, res, next) => {
  try {
    const mod = await import("../ax/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Antex is unavailable: " + e.message });
  }
});

export default router;
