import express from "express";
import cors from "cors";
import { pathToFileURL } from "node:url";
import { authRouter } from "./routes/auth.js";
import { requireAuth } from "./middleware/auth.js";
import { generationRouter } from "./routes/generation.js";

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use("/auth", authRouter);
  app.use("/generation-jobs", requireAuth, generationRouter);
  app.get("/api/dashboard/summary", requireAuth, (req, res) => {
    res.json({ websites: 0, leads: 0, whatsapp: 0, chatbot: 0, seoScore: 0, blog: 0, uptime: 99.9, events: [] });
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createApp().listen(4000, () => console.log("Autosite API on http://localhost:4000"));
}
