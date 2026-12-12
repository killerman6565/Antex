import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { isReady, startupFailure, startedAt } from "../lib/readiness";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  // Always 200 so a cold start passes the host's health check; "ready" says whether start-up work has finished.
  res.json({ ...data, ready: isReady(), startupError: startupFailure(), uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) });
});

export default router;
