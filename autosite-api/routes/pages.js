import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";

export const pagesRouter = Router();
export const pageVersionsRouter = Router();
export const publishedRouter = Router();

pagesRouter.get("/:siteId/pages", (req, res) => {
  const site = store.getSite(req.params.siteId, req.workspaceId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(store.getPagesBySite(site.id, req.workspaceId));
});

pagesRouter.get("/:siteId/pages/:pageId", (req, res) => {
  const site = store.getSite(req.params.siteId, req.workspaceId);
  const page = store.getPage(req.params.pageId, req.workspaceId);
  if (!site || !page || page.siteId !== site.id) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(page);
});

pagesRouter.put("/:siteId/pages/:pageId", (req, res) => {
  const site = store.getSite(req.params.siteId, req.workspaceId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const { title, sections, seo, themeColor } = req.body || {};
  if (title !== undefined && (typeof title !== "string" || title.length > 200)) {
    return res.status(400).json(errorResponse("VALIDATION", "Invalid title"));
  }
  if (sections !== undefined && (!Array.isArray(sections) || sections.length > 50)) {
    return res.status(400).json(errorResponse("VALIDATION", "Invalid sections"));
  }
  if (seo !== undefined && (typeof seo !== "object" || seo === null || Array.isArray(seo))) {
    return res.status(400).json(errorResponse("VALIDATION", "Invalid seo"));
  }
  if (themeColor !== undefined && (typeof themeColor !== "string" || themeColor.length > 32)) {
    return res.status(400).json(errorResponse("VALIDATION", "Invalid themeColor"));
  }
  const saved = store.savePage(site.id, req.params.pageId, req.workspaceId, {
    ...(title !== undefined ? { title } : {}),
    ...(sections !== undefined ? { sections } : {}),
    ...(seo !== undefined ? { seo } : {}),
    ...(themeColor !== undefined ? { themeColor } : {}),
  });
  if (!saved) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(saved);
});

pagesRouter.post("/:siteId/pages/:pageId/restore/:version", (req, res) => {
  const result = store.restoreVersion(req.params.siteId, req.params.pageId, req.workspaceId, Number(req.params.version));
  if (result.error) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(result.page);
});

pagesRouter.post("/:siteId/publish", (req, res) => {
  const site = store.publishSite(req.params.siteId, req.workspaceId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json({ id: site.id, published: site.published, publishedAt: site.publishedAt });
});

pageVersionsRouter.get("/:pageId/versions", (req, res) => {
  const page = store.getPage(req.params.pageId, req.workspaceId);
  if (!page) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(store.getVersions(page.id, req.workspaceId));
});

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

publishedRouter.get("/:siteId", (req, res) => {
  const site = store.getPublishedSite(req.params.siteId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const pages = store.getPagesForSiteAny(site.id);
  const title = escapeHtml(pages[0]?.seo?.title || site.name);
  const sections = pages.flatMap((page) => page.sections || []).map((section) => `
      <section>
        <h2>${escapeHtml(section.title)}</h2>
        <p>${escapeHtml(section.body)}</p>
      </section>`).join("");
  res.type("html").send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>
  </head>
  <body>
    <h1>${escapeHtml(site.name)}</h1>${sections}
  </body>
</html>`);
});
