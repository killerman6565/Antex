import { Router, type IRouter } from "express";
import masters from "./masters";
import orders from "./orders";
import plan from "./plan";
import floor from "./floor";
import packing from "./packing";
import materials from "./materials";
import reports from "./reports";
import owner from "./owner";
import admin from "./admin";
import sample from "./sample";
import ready from "./readiness";
import imports from "./imports";
import inbox from "./inbox";
import hr from "./hr";
import shift from "./shift";
import costing from "./costing";
import purchasing from "./purchasing";
import calls from "./calls";
import care from "./care";
import quality from "./quality";
import targets from "./targetsPage";
import places from "./placesPage";
import sage from "./sage";
import batch from "./batch";
import { readsFrom } from "./batch";
import { hideMoney } from "./money";

// Antex production system, mounted at /api/ax. One router per area; see docs/ANTEX_APP.md for what each does.
const router: IRouter = Router();
router.use(hideMoney);              // prices and costs only for people with ax.money
router.use("/", masters);          // /lookups /products /machines /departments /routes /packaging /reasons /people /customers /checklists /settings
router.use("/orders", orders);
router.use("/inbox", inbox);
router.use("/hr", hr);
router.use("/shift", shift);
router.use("/costing", costing);
router.use("/purchasing", purchasing);
router.use("/calls", calls);
router.use("/care", care);
router.use("/quality", quality);
router.use("/plan", plan);
router.use("/floor", floor);
router.use("/", packing);          // /packing/* /units/* /finished/* /dispatch/*
router.use("/materials", materials);
router.use("/reports", reports);
router.use("/owner", owner);
router.use("/admin", admin);
router.use("/sage", sage);
router.use("/batch", batch);
readsFrom(router);
router.use("/admin/sample", sample);
router.use("/targets", targets);
router.use("/places", places);
router.use("/ready", ready);
router.use("/imports", imports);      // one paste box for facts from Excel, with an undo          // how much the app knows
// the floor screens and home sit under reports.ts too
router.use("/", (req, res, next) => (req.path === "/tv" || req.path === "/home" ? reports(req, res, next) : next()));

export default router;
