import { Router, type IRouter } from "express";
import masters from "./masters";
import orders from "./orders";
import plan from "./plan";
import floor from "./floor";
import packing from "./packing";
import materials from "./materials";
import reports from "./reports";
import admin from "./admin";
import sample from "./sample";
import inbox from "./inbox";

// Antex production system, mounted at /api/ax. One router per area; see docs/ANTEX_APP.md for what each does.
const router: IRouter = Router();
router.use("/", masters);          // /lookups /products /machines /departments /routes /packaging /reasons /people /customers /checklists /settings
router.use("/orders", orders);
router.use("/inbox", inbox);
router.use("/plan", plan);
router.use("/floor", floor);
router.use("/", packing);          // /packing/* /units/* /finished/* /dispatch/*
router.use("/materials", materials);
router.use("/reports", reports);
router.use("/admin", admin);
router.use("/admin/sample", sample);
// the floor screens and home sit under reports.ts too
router.use("/", (req, res, next) => (req.path === "/tv" || req.path === "/home" ? reports(req, res, next) : next()));

export default router;
