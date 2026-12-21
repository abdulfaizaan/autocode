import express from "express";
import cors from "cors";
import { pathToFileURL } from "node:url";
import { authRouter } from "./routes/auth.js";
import { requireAuth } from "./middleware/auth.js";
import { generationRouter } from "./routes/generation.js";
import { pagesRouter, pageVersionsRouter, publishedRouter } from "./routes/pages.js";
import { dashboardRouter, sitesRouter } from "./routes/dashboard.js";
import { seoRouter } from "./routes/seo.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(cors({ origin: process.env.CORS_ORIGIN || true }));
  app.use(express.json({ limit: "256kb" }));
  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/auth", authRouter);
  app.use("/generation-jobs", requireAuth, generationRouter);
  app.use("/api/dashboard", requireAuth, dashboardRouter);
  app.use("/api/sites", requireAuth, sitesRouter);
  app.use("/sites", requireAuth, pagesRouter);
  app.use("/pages", requireAuth, pageVersionsRouter);
  app.use("/sites", requireAuth, seoRouter);
  app.use("/published", publishedRouter);
  app.use((_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
  });
  app.use((err, _req, res, _next) => {
    if (err?.type === "entity.parse.failed") {
      return res.status(400).json({ error: { code: "VALIDATION", message: "Invalid JSON" } });
    }
    console.error(err);
    res.status(500).json({ error: { code: "INTERNAL", message: "Internal server error" } });
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4000);
  createApp().listen(port, () => console.log(`Autosite API on http://localhost:${port}`));
}
