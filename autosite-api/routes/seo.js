import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { store, buildSeoReport } from "../store.js";
import { validateKeywordCreate } from "../validation.js";

export const seoRouter = Router();

seoRouter.get("/:siteId/seo/report", (req, res) => {
  const site = store.getSite(req.params.siteId, req.workspaceId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const pages = store.getPagesBySite(site.id, req.workspaceId);
  const live = buildSeoReport(site.id, req.workspaceId, pages);
  const saved = store.getSeoReport(site.id, req.workspaceId);
  res.json({
    id: saved?.id || null,
    ...live,
    createdAt: saved?.createdAt || new Date().toISOString(),
  });
});

seoRouter.post("/:siteId/seo/fix-all", (req, res) => {
  const report = store.fixAllSeoForSite(req.params.siteId, req.workspaceId);
  if (!report) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(report);
});

seoRouter.get("/:siteId/seo/keywords", (req, res) => {
  const site = store.getSite(req.params.siteId, req.workspaceId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(store.listSeoKeywords(site.id, req.workspaceId));
});

seoRouter.post("/:siteId/seo/keywords", (req, res) => {
  const site = store.getSite(req.params.siteId, req.workspaceId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const parsed = validateKeywordCreate(req.body);
  if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
  const result = store.addSeoKeyword(site.id, req.workspaceId, parsed.value.name);
  if (result.error === "CONFLICT") {
    return res.status(409).json(errorResponse("CONFLICT", "Keyword already exists for this site"));
  }
  res.status(201).json(result);
});

seoRouter.delete("/:siteId/seo/keywords/:keywordId", (req, res) => {
  const site = store.getSite(req.params.siteId, req.workspaceId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const ok = store.deleteSeoKeyword(req.params.keywordId, site.id, req.workspaceId);
  if (!ok) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json({ ok: true });
});
