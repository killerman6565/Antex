import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import healthRouter from "./health";
import rollsRouter from "./rolls";
import historyRouter from "./history";
import transfersRouter from "./transfers";
import discrepanciesRouter from "./discrepancies";
import receivingsRouter from "./receivings";
import dashboardRouter from "./dashboard";
import scorecardRouter from "./scorecard";
import storageRouter from "./storage";
import pricingRouter from "./pricing";
import yieldsRouter from "./yields";
import jobsRouter from "./jobs";
import deliveriesRouter from "./deliveries";
import binsRouter from "./bins";
import claimsRouter from "./claims";
import reportsRouter from "./reports";
import dataExportRouter from "./dataExport";
import usersRouter from "./users";
import { requireAdmin } from "../lib/authorization";
import { DEMO_MODE } from "../lib/demo";
import referenceRouter from "./reference";
import attachmentsRouter from "./attachments";
import reasonsRouter from "./reasons";

const router: IRouter = Router();

// Health probes stay public. Public object delivery is also intentionally
// unauthenticated; uploads and private object paths remain protected.
router.use(healthRouter);
// Read-only production board feed for the factory TV. Guarded by a secret key, not by sign-in.
router.use("/robot-public", async (req, res, next) => {
  try {
    const mod = await import("../robot/public");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Unavailable: " + e.message });
  }
});
// Read-only AI endpoint: a bearer token in AI_API_TOKEN, not sign-in. Off when the token is not set.
router.use("/ai", async (req, res, next) => {
  try {
    const mod = await import("../ai/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "The AI endpoint is unavailable: " + e.message });
  }
});
// Antex order inbox: a forwarding rule on the order mailboxes posts here with the key in AX_INBOX_KEY (checked in the handler; off when unset).
router.post("/ax/inbox/ingest", async (req, res, next) => { try { (await import("../ax/inbox")).ingest(req, res); } catch (e) { next(e); } });
// Antex customer status page: read only, one customer's open orders, behind a long random token the office makes and can revoke.
router.get("/ax/public/status/:token", async (req, res, next) => { try { (await import("../ax/orders")).publicStatus(req, res); } catch (e) { next(e); } });
router.use((req, res, next) => {
  if (
    req.path === "/storage/public-objects" ||
    req.path.startsWith("/storage/public-objects/")
  ) {
    next();
    return;
  }

  if (DEMO_MODE) { next(); return; }
  // A portal share link carries its own long random token and is checked by the portal itself (read only, expiring, revocable).
  if (req.path.startsWith("/portal/shared/")) { next(); return; }
  const { userId } = getAuth(req);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  // A customer who signs in to the portal is held to the portal: everything outside /portal answers 403 for an account that is in portal_users and has no staff role.
  if (req.path.startsWith("/portal") || req.path === "/auth/permissions") { next(); return; }
  import("../portal/lock").then((m) => m.isPortalOnly(userId)).then((only) => {
    if (only) res.status(403).json({ error: "This sign-in is for the customer portal only." }); else next();
  }).catch(() => {
    // Cannot tell whether this is a portal-only customer (Clerk or the database did not answer): hold the request rather than let it through.
    res.status(503).json({ error: "We could not check this sign-in just now. Please try again in a moment." });
  });
});
router.use(storageRouter);
router.use(usersRouter);
router.use(referenceRouter);
router.use(attachmentsRouter);
router.use(reasonsRouter);
// Guard namespaces before mounting their routers. No protected handler runs first.
router.use(["/dashboard", "/supplier-scorecard", "/history", "/export"], requireAdmin);
// Production robot module. Loaded on demand like the other modules.
router.use("/robot", async (req, res, next) => {
  try {
    const mod = await import("../robot/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Production robot is unavailable: " + e.message });
  }
});
// Shared reference data (customers, garment types, production lines). Loaded on demand.
router.use("/ref", async (req, res, next) => {
  try {
    const mod = await import("../ref/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Reference data is unavailable: " + e.message });
  }
});
// Styles (product development) and Sales. Loaded on demand like the other modules.
router.use("/plm", async (req, res, next) => {
  try {
    const mod = await import("../plm/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Styles is unavailable: " + e.message });
  }
});
router.use("/purchasing", async (req, res, next) => {
  try {
    const mod = await import("../purchasing/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Purchasing is unavailable: " + e.message });
  }
});
router.use("/fg", async (req, res, next) => {
  try {
    const mod = await import("../fg/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Product stock is unavailable: " + e.message });
  }
});
router.use("/app-settings", async (req, res, next) => {
  try {
    const mod = await import("../appSettings");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Settings are unavailable: " + e.message });
  }
});
router.use("/kiosk", async (req, res, next) => {
  try {
    const mod = await import("../kiosk/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Kiosk is unavailable: " + e.message });
  }
});
// People: the clock file import is a roll call written from the clocking system (the roll call code is in the Production robot).
router.post("/people/clock-import", async (req, res, next) => {
  try {
    const mod = await import("../robot/index");
    req.url = "/ext/attendance/clock-import";
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "People is unavailable: " + e.message });
  }
});
router.use("/mgmt", async (req, res, next) => {
  try {
    const mod = await import("../mgmt/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Management is unavailable: " + e.message });
  }
});
router.use("/reports", async (req, res, next) => {
  try {
    const mod = await import("../reports/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Reports are unavailable: " + e.message });
  }
});
router.use("/finance", async (req, res, next) => {
  try {
    const mod = await import("../finance/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Invoicing is unavailable: " + e.message });
  }
});
router.use("/calls", async (req, res, next) => {
  try {
    const mod = await import("../calls/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Calls are unavailable: " + e.message });
  }
});
router.use("/chain", async (req, res, next) => {
  try { (await import("../chain/index")).default(req, res, next); } catch (e: any) { res.status(503).json({ message: "The value chain is unavailable: " + e.message }); }
});
router.use("/assistant", async (req, res, next) => {
  try { (await import("../assistant/index")).default(req, res, next); } catch (e: any) { res.status(503).json({ message: "The assistant is unavailable: " + e.message }); }
});
router.use("/backup", async (req, res, next) => {
  try { (await import("../backup/index")).default(req, res, next); } catch (e: any) { res.status(503).json({ message: "Backups are unavailable: " + e.message }); }
});
router.use("/workforce", async (req, res, next) => {
  try { (await import("../workforce/index")).default(req, res, next); } catch (e: any) { res.status(503).json({ message: "Workforce is unavailable: " + e.message }); }
});
router.use("/safety", async (req, res, next) => {
  try { (await import("../safety/index")).default(req, res, next); } catch (e: any) { res.status(503).json({ message: "Safety is unavailable: " + e.message }); }
});
router.use("/utilities", async (req, res, next) => {
  try { (await import("../utilities/index")).default(req, res, next); } catch (e: any) { res.status(503).json({ message: "Utilities is unavailable: " + e.message }); }
});
router.use("/portal-admin", async (req, res, next) => {
  try { (await import("../portal/admin")).default(req, res, next); } catch (e: any) { res.status(503).json({ message: "Portal admin is unavailable: " + e.message }); }
});
router.use("/portal", async (req, res, next) => {
  try { (await import("../portal/index")).default(req, res, next); } catch (e: any) { res.status(503).json({ message: "The portal is unavailable." }); }
});
router.use("/sop", async (req, res, next) => {
  try {
    const mod = await import("../sop/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Planning and cash are unavailable: " + e.message });
  }
});
router.use("/improve", async (req, res, next) => {
  try {
    const mod = await import("../improve/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Daily management is unavailable: " + e.message });
  }
});
router.use("/ax", async (req, res, next) => {
  try {
    const mod = await import("../ax/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Antex is unavailable: " + e.message });
  }
});
router.use("/maintenance", async (req, res, next) => {
  try {
    const mod = await import("../maintenance/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Maintenance is unavailable: " + e.message });
  }
});
router.use("/quality", async (req, res, next) => {
  try {
    const mod = await import("../quality/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Quality is unavailable: " + e.message });
  }
});
router.use("/cutting", async (req, res, next) => {
  try {
    const mod = await import("../cutting/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Cutting is unavailable: " + e.message });
  }
});
router.use("/trims", async (req, res, next) => {
  try {
    const mod = await import("../trims/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Trims is unavailable: " + e.message });
  }
});
router.use("/stock", async (req, res, next) => {
  try {
    const mod = await import("../stock/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Stock is unavailable: " + e.message });
  }
});
router.use("/sales", async (req, res, next) => {
  try {
    const mod = await import("../sales/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Sales is unavailable: " + e.message });
  }
});
// Costing proposals module. Loaded on demand like Order Management.
router.use("/costing", async (req, res, next) => {
  try {
    const mod = await import("../costing/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Costing is unavailable: " + e.message });
  }
});
// Order Management module (own Postgres database). Loaded on demand so a missing
// dependency or database cannot take the rest of the API down.
router.use("/om", async (req, res, next) => {
  try {
    const mod = await import("../om/index");
    mod.default(req, res, next);
  } catch (e: any) {
    res.status(503).json({ message: "Order Management is unavailable: " + e.message });
  }
});
router.use(rollsRouter);
router.use(historyRouter);
router.use(transfersRouter);
router.use(discrepanciesRouter);
router.use(receivingsRouter);
router.use(dashboardRouter);
router.use(scorecardRouter);
router.use(pricingRouter);
router.use(yieldsRouter);
router.use(jobsRouter);
router.use(deliveriesRouter);
router.use(binsRouter);
router.use(claimsRouter);
router.use(reportsRouter);
router.use(dataExportRouter);

export default router;
