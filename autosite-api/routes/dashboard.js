import { Router } from "express";
import { store } from "../store.js";
import { ERRORS, errorResponse } from "../contracts.js";
import { parsePagination, validateSiteCreate, validateSitePatch } from "../validation.js";

export const dashboardRouter = Router();
export const sitesRouter = Router();

dashboardRouter.get("/summary", (req, res) => {
  res.json({
    websites: store.countSites(req.workspaceId),
    leads: store.countLeads(req.workspaceId),
    activeWorkflows: store.countActiveWorkflows(req.workspaceId),
    whatsapp: 0,
    chatbot: 0,
    seoScore: store.avgSeoScore(req.workspaceId),
    blog: 0,
    uptime: null,
    events: store.listEvents(req.workspaceId),
  });
});

function siteRow(site) {
  return {
    id: site.id,
    name: site.name,
    description: site.description,
    status: site.published ? "Published" : "Draft",
    published: site.published,
    pageCount: site.pageCount ?? 0,
  };
}

sitesRouter.get("/", (req, res) => {
  const { limit, offset } = parsePagination(req.query, 100, 100);
  res.json(store.getSitesWithPageCount(req.workspaceId, { limit, offset }).map(siteRow));
});

sitesRouter.post("/", (req, res) => {
  const parsed = validateSiteCreate(req.body);
  if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
  const { site, page } = store.createSiteWithDefaultPage({
    workspaceId: req.workspaceId,
    name: parsed.value.name,
  });
  res.status(201).json({ ...siteRow({ ...site, pageCount: 1 }), pageId: page.id });
});

sitesRouter.patch("/:siteId", (req, res) => {
  const parsed = validateSitePatch(req.body);
  if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
  const site = store.updateSite(req.params.siteId, req.workspaceId, parsed.value);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const pages = store.getPagesBySite(site.id, req.workspaceId);
  res.json(siteRow({ ...site, pageCount: pages.length }));
});

sitesRouter.delete("/:siteId", (req, res) => {
  const ok = store.deleteSite(req.params.siteId, req.workspaceId);
  if (!ok) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json({ ok: true });
});
