import { Router } from "express";
import { storage } from "./storage";
import { ensureSchema } from "./schemaInit";
import { registerRestore } from "./restore";
import { registerOmRoutes } from "./routes";

// Order Management API. Mounted at /api/om behind the platform Clerk guard.
const router = Router();

let ready: Promise<void> | null = null;
function init(): Promise<void> {
  if (!ready) {
    ready = ensureSchema().then(() => storage.initialize()).catch((e: any) => {
      ready = null; // retry on the next request
      throw e;
    });
  }
  return ready;
}

router.use(async (_req, res, next) => {
  if (!process.env.DATABASE_URL) {
    res.status(503).json({ message: "Order Management database is not configured (DATABASE_URL missing)." });
    return;
  }
  try {
    await init();
    next();
  } catch (e: any) {
    console.error("[om] init failed:", e.message);
    res.status(503).json({ message: "Order Management database is unavailable: " + e.message });
  }
});

registerOmRoutes(router);
registerRestore(router);

export default router;
