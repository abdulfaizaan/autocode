import { Router } from "express";
import { readStore, writeStore, scoped } from "../store.js";
import { ERRORS, errorResponse } from "../contracts.js";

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

function siteRow(store, site, workspaceId) {
  return {
    id: site.id,
    name: site.name,
    description: site.description,
    status: site.published ? "Published" : "Draft",
    published: site.published,
    pageCount: store.pages.filter((page) => page.siteId === site.id && page.workspaceId === workspaceId).length,
  };
}

sitesRouter.get("/", (req, res) => {
  const store = readStore();
  const sites = scoped("sites", req.workspaceId);
  res.json(sites.map((site) => siteRow(store, site, req.workspaceId)));
});

sitesRouter.post("/", (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json(errorResponse("VALIDATION", "Name is required"));
  const store = readStore();
  const now = Date.now();
  const site = { id: `site_${now}`, workspaceId: req.workspaceId, name, description: name, status: "draft", themeColor: "#7658ed", published: false };
  const page = {
    id: `page_${now}_0`, siteId: site.id, workspaceId: req.workspaceId, slug: "home", title: name, themeColor: "#7658ed",
    sections: [
      { type: "hero", title: name, body: `Welcome to ${name}.`, cta: "Get Started" },
      { type: "about", title: "About", body: `About ${name}.` },
      { type: "contact", title: "Contact", body: "Get in touch." },
    ],
    seo: { title: `${name} | Autosite`, description: `Welcome to ${name}.`, keywords: name.toLowerCase(), altTextMissing: true },
  };
  store.sites.push(site);
  store.pages.push(page);
  writeStore(store);
  res.status(201).json({ ...siteRow(store, site, req.workspaceId), pageId: page.id });
});

sitesRouter.patch("/:siteId", (req, res) => {
  const store = readStore();
  const site = store.sites.find((item) => item.id === req.params.siteId && item.workspaceId === req.workspaceId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  if (typeof req.body?.name === "string" && req.body.name.trim()) site.name = req.body.name.trim();
  if (typeof req.body?.published === "boolean") { site.published = req.body.published; site.publishedAt = site.published ? new Date().toISOString() : null; }
  writeStore(store);
  res.json(siteRow(store, site, req.workspaceId));
});

sitesRouter.delete("/:siteId", (req, res) => {
  const store = readStore();
  const site = store.sites.find((item) => item.id === req.params.siteId && item.workspaceId === req.workspaceId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const pageIds = new Set(store.pages.filter((p) => p.siteId === site.id).map((p) => p.id));
  store.pages = store.pages.filter((p) => p.siteId !== site.id);
  store.pageVersions = store.pageVersions.filter((v) => !pageIds.has(v.pageId));
  store.seoReports = (store.seoReports || []).filter((r) => r.siteId !== site.id);
  store.sites = store.sites.filter((s) => s.id !== site.id);
  writeStore(store);
  res.json({ ok: true });
});
