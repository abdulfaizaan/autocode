import { Router } from "express";
import { store } from "../store.js";
import { ERRORS, errorResponse } from "../contracts.js";

export const dashboardRouter = Router();
export const sitesRouter = Router();

dashboardRouter.get("/summary", (req, res) => {
  const sites = store.getSites(req.workspaceId);
  res.json({
    websites: sites.length,
    leads: 0,
    whatsapp: 0,
    chatbot: 0,
    seoScore: store.avgSeoScore(req.workspaceId),
    blog: 0,
    uptime: 99.9,
    events: store.listEvents(req.workspaceId),
  });
});

function siteRow(site, workspaceId) {
  const pages = store.getPagesBySite(site.id, workspaceId);
  return { id: site.id, name: site.name, description: site.description, status: site.published ? "Published" : "Draft", published: site.published, pageCount: pages.length };
}

sitesRouter.get("/", (req, res) => {
  res.json(store.getSites(req.workspaceId).map((s) => siteRow(s, req.workspaceId)));
});

sitesRouter.post("/", (req, res) => {
  const name = String(req.body?.name || "").trim();
  if (!name || name.length > 120) return res.status(400).json(errorResponse("VALIDATION", "Name is required"));
  const site = store.createSite({ workspaceId: req.workspaceId, name, description: name });
  const page = store.createPage({
    siteId: site.id, workspaceId: req.workspaceId, slug: "home", title: name, themeColor: "#7658ed",
    sections: [
      { type: "hero", title: name, body: `Welcome to ${name}.`, cta: "Get Started" },
      { type: "about", title: "About", body: `About ${name}.` },
      { type: "contact", title: "Contact", body: "Get in touch." },
    ],
    seo: { title: `${name} | Autosite`, description: `Welcome to ${name}.`, keywords: name.toLowerCase(), altTextMissing: true },
  });
  res.status(201).json({ ...siteRow(site, req.workspaceId), pageId: page.id });
});

sitesRouter.patch("/:siteId", (req, res) => {
  if (req.body?.name !== undefined && (typeof req.body.name !== "string" || !req.body.name.trim() || req.body.name.trim().length > 120)) {
    return res.status(400).json(errorResponse("VALIDATION", "Name is invalid"));
  }
  const site = store.updateSite(req.params.siteId, req.workspaceId, req.body || {});
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(siteRow(site, req.workspaceId));
});

sitesRouter.delete("/:siteId", (req, res) => {
  const ok = store.deleteSite(req.params.siteId, req.workspaceId);
  if (!ok) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json({ ok: true });
});
