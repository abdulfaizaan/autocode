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
  app.use(cors());
  app.use(express.json());
  app.use("/auth", authRouter);
  app.use("/generation-jobs", requireAuth, generationRouter);
  app.use("/api/dashboard", requireAuth, dashboardRouter);
  app.use("/api/sites", requireAuth, sitesRouter);
  app.use("/sites", requireAuth, pagesRouter);
  app.use("/pages", requireAuth, pageVersionsRouter);
  app.use("/sites", requireAuth, seoRouter);
  app.use("/published", requireAuth, publishedRouter);
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createApp().listen(4000, () => console.log("Autosite API on http://localhost:4000"));
}
