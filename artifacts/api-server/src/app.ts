import express, { type Express } from "express";
import cors from "cors";
import { clerkMiddleware } from "@clerk/express";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { gzipJson } from "./lib/gzipJson";
import { DEMO_MODE } from "./lib/demo";
import { withDbStats, dbStats } from "./lib/pg";
import { noteWrite } from "./lib/snapshot";
import { idempotency } from "./middlewares/idempotency";
import { waitUntilReady, isReady } from "./lib/readiness";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(gzipJson);
if (!DEMO_MODE) app.use(clerkMiddleware());
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true, limit: "5mb" }));

// Count the database queries and their time for each request. The numbers go in response headers outside production (or when DB_STATS=1), which is how the budget checks
// find a screen that runs too many queries.
app.use("/api", (req, res, next) => {
  withDbStats(() => {
    if (process.env.NODE_ENV !== "production" || process.env.DB_STATS === "1") {
      const origEnd = res.end.bind(res) as any;
      (res as any).end = (...args: any[]) => { const s = dbStats(); if (s && !res.headersSent) { res.setHeader("X-DB-Queries", String(s.queries)); res.setHeader("X-DB-Ms", String(Math.round(s.ms))); } return origEnd(...args); };
    }
    next();
  });
});

// Reads may be kept by the browser only if it checks back first (the ETag then answers 304 with no body). Routes that must never be kept set no-store themselves, after this.
app.use("/api", (req, res, next) => { if (req.method === "GET") res.setHeader("Cache-Control", "private, no-cache"); next(); });
app.use("/api", idempotency);
// A text value containing a NUL character (%00, or \u0000 in JSON) cannot be stored and used to crash database calls: refuse it plainly.
app.use("/api", (req, res, next) => {
  const bad = /%00/i.test(req.originalUrl) || (req.body && typeof req.body === "object" && Number(req.headers["content-length"] || 0) < 200000 && JSON.stringify(req.body).includes("\\u0000"));
  if (bad) { res.status(400).json({ error: "The request contains a character that is not allowed." }); return; }
  next();
});

// Note every successful write, so a stored answer worked out before it is worked out again once the page is read (lib/snapshot.ts).
app.use("/api", (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") res.on("finish", () => { if (res.statusCode < 400) noteWrite(); });
  next();
});

// Hold a request until start-up has finished (see lib/readiness.ts). The health check is exempt so the host sees the server as up straight away.
const READY_WAIT_MS = Number(process.env.READY_WAIT_MS) > 0 ? Number(process.env.READY_WAIT_MS) : 25000;
app.use("/api", async (req, res, next) => {
  if (isReady() || req.path === "/healthz") return next();
  if (await waitUntilReady(READY_WAIT_MS)) return next();
  res.setHeader("Retry-After", "3");
  res.status(503).json({ message: "The server is still starting up. Try again in a few seconds." });
});

app.use("/api", router);

// The last stop for anything that goes wrong in a request. Bad input (malformed JSON, a body that is too large) answers with a short JSON message and the right status; anything else is logged in full here
// and answered with a plain message, so a stack trace or a file path never reaches the browser.
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) { next(err); return; }
  const status = Number(err && (err.status || err.statusCode)) || 500;
  if (status >= 500) logger.error({ err, url: req.originalUrl, method: req.method }, "Request failed");
  const message = err && err.type === "entity.parse.failed" ? "The request was not valid JSON." : err && err.type === "entity.too.large" ? "The request is too large." : status >= 500 ? "Something went wrong on the server. Try again, and tell an administrator if it keeps happening." : (err && err.expose && err.message) || "The request could not be read.";
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: message, message });
});

export default app;
