import express from "express";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { authRouter } from "./routes/auth.js";
import { requireAuth } from "./middleware/auth.js";
import { generationRouter } from "./routes/generation.js";
import { pagesRouter, pageVersionsRouter, publishedRouter } from "./routes/pages.js";
import { dashboardRouter, sitesRouter } from "./routes/dashboard.js";
import { seoRouter } from "./routes/seo.js";
import { leadsRouter, publicLeadsRouter } from "./routes/leads.js";
import { workflowsRouter } from "./routes/workflows.js";
import { config } from "./config.js";
import { ERRORS, errorResponse } from "./contracts.js";
import { createRateLimiter } from "./rateLimit.js";
import { store } from "./store.js";
import { resumeRunningJobs, stopAllJobWorkers } from "./generationWorker.js";

// ponytail: bounded in-memory global per-IP limiter for single-node MVP; replace with shared store when scaled horizontally.
const globalLimiter = createRateLimiter({ windowMs: 60_000, max: 600, maxKeys: 10_000 });
const globalRateLimit = (req, res, next) => {
  if (req.path === "/health") return next();
  return globalLimiter.middleware((r) => r.ip || "unknown", ERRORS.RATE_LIMITED)(req, res, next);
};

const MUTATIONS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const REQUEST_ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32})$/i;
const SESSION_PRUNE_INTERVAL_MS = 15 * 60 * 1000;
const noStore = (_req, res, next) => {
  res.setHeader("cache-control", "no-store");
  next();
};

export function createApp(appConfig = config) {
  const app = express();
  const startedAt = Date.now();
  const metrics = { requestsTotal: 0, errors5xx: 0, rateLimited429: 0 };

  app.locals.appConfig = appConfig;
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  // Request-ID, baseline security headers, and structured access logging run BEFORE rate limiting.
  app.use((req, res, next) => {
    const requested = req.get("x-request-id");
    const id = requested && requested.length <= 64 && REQUEST_ID.test(requested) ? requested : randomUUID();
    req.requestId = id;
    const started = Date.now();
    res.on("finish", () => {
      metrics.requestsTotal += 1;
      if (res.statusCode >= 500) metrics.errors5xx += 1;
      if (res.statusCode === 429) metrics.rateLimited429 += 1;
      console.log(JSON.stringify({
        requestId: id,
        method: req.method,
        path: req.originalUrl.split("?")[0],
        status: res.statusCode,
        ms: Date.now() - started,
      }));
    });
    res.setHeader("x-request-id", id);
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("content-security-policy", "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
    if (appConfig.isProduction) res.setHeader("strict-transport-security", "max-age=31536000; includeSubDomains");
    next();
  });

  app.use(globalRateLimit);

  app.use((req, res, next) => {
    if (MUTATIONS.has(req.method) && !req.originalUrl.startsWith("/public/")) {
      const origin = req.get("origin");
      if (origin && origin !== appConfig.publicOrigin) {
        return res.status(403).json(errorResponse("FORBIDDEN", ERRORS.FORBIDDEN));
      }
    }
    next();
  });

  app.use(express.json({ limit: "256kb" }));
  app.use("/public", express.urlencoded({ extended: false, limit: "32kb" }));

  app.get("/health", (_req, res) => {
    const dbOk = store.checkHealth();
    if (!dbOk) return res.status(503).json(errorResponse("SERVICE_UNAVAILABLE", ERRORS.SERVICE_UNAVAILABLE));
    res.json({ ok: true, db: "ok" });
  });

  app.get("/api/ops/metrics", requireAuth, (_req, res) => {
    res.json({
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      requestsTotal: metrics.requestsTotal,
      errors5xx: metrics.errors5xx,
      rateLimited429: metrics.rateLimited429,
      activeSessions: store.countActiveSessions(),
      dbOk: store.checkHealth(),
    });
  });

  app.use("/auth", noStore, authRouter);
  app.use("/public", publicLeadsRouter);
  app.use("/generation-jobs", noStore, requireAuth, generationRouter);
  app.use("/api/dashboard", noStore, requireAuth, dashboardRouter);
  app.use("/api/sites", noStore, requireAuth, sitesRouter);
  app.use("/api/leads", noStore, requireAuth, leadsRouter);
  app.use("/api/workflows", noStore, requireAuth, workflowsRouter);
  app.use("/sites", noStore, requireAuth, pagesRouter);
  app.use("/pages", noStore, requireAuth, pageVersionsRouter);
  app.use("/sites", noStore, requireAuth, seoRouter);
  app.use("/published", publishedRouter);

  app.use((_req, res) => {
    res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  });

  app.use((err, req, res, _next) => {
    if (err?.type === "entity.parse.failed") {
      return res.status(400).json(errorResponse("VALIDATION", ERRORS.VALIDATION));
    }
    if (err?.type === "entity.too.large") {
      return res.status(413).json(errorResponse("PAYLOAD_TOO_LARGE", ERRORS.PAYLOAD_TOO_LARGE));
    }
    console.error(JSON.stringify({
      level: "error",
      requestId: req?.requestId || null,
      message: err?.message || "Unhandled error",
      stack: appConfig.isProduction ? undefined : err?.stack,
    }));
    res.status(500).json(errorResponse("INTERNAL", ERRORS.INTERNAL));
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  store.pruneExpiredSessions();
  resumeRunningJobs();
  const pruneTimer = setInterval(() => store.pruneExpiredSessions(), SESSION_PRUNE_INTERVAL_MS);
  pruneTimer.unref();

  const server = createApp(config).listen(config.port, () => {
    console.log(JSON.stringify({ level: "info", message: `Autosite API listening on port ${config.port}`, nodeEnv: config.nodeEnv }));
  });

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(pruneTimer);
    stopAllJobWorkers();
    console.log(JSON.stringify({ level: "info", message: `Shutting down on ${signal}` }));
    const forceTimer = setTimeout(() => process.exit(1), 10_000);
    forceTimer.unref();
    server.close(() => {
      store.close();
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => {
    console.error(JSON.stringify({ level: "error", message: "Unhandled rejection", reason: String(reason) }));
  });
  process.on("uncaughtException", (err) => {
    console.error(JSON.stringify({ level: "fatal", message: err?.message || "Uncaught exception", stack: err?.stack }));
    shutdown("uncaughtException");
  });
}
