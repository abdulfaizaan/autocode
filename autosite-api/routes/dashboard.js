import { Router } from "express";
import { readStore, scoped } from "../store.js";

export const dashboardRouter = Router();
export const sitesRouter = Router();

dashboardRouter.get("/summary", (req, res) => {
  const store = readStore();
  const sites = scoped("sites", req.workspaceId);
  const reports = scoped("seoReports", req.workspaceId);
  const seoScore = reports.length
    ? Math.round(reports.reduce((sum, report) => sum + report.score, 0) / reports.length)
    : 0;
  res.json({
    websites: sites.length,
    leads: 0,
    whatsapp: 0,
    chatbot: 0,
    seoScore,
    blog: 0,
    uptime: 99.9,
    events: scoped("events", req.workspaceId),
  });
});

sitesRouter.get("/", (req, res) => {
  const store = readStore();
  const sites = scoped("sites", req.workspaceId);
  res.json(sites.map((site) => ({
    id: site.id,
    name: site.name,
    description: site.description,
    status: site.published ? "Published" : "Draft",
    published: site.published,
    pageCount: store.pages.filter((page) => page.siteId === site.id && page.workspaceId === req.workspaceId).length,
  })));
});
