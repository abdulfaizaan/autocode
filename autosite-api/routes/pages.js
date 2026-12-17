import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { readStore, writeStore } from "../store.js";

export const pagesRouter = Router();
export const pageVersionsRouter = Router();
export const publishedRouter = Router();

function findPage(store, req) {
  return store.pages.find((page) => page.id === req.params.pageId && page.workspaceId === req.workspaceId);
}

function findSite(store, req) {
  return store.sites.find((site) => site.id === req.params.siteId && site.workspaceId === req.workspaceId);
}

function nextVersion(store, page) {
  return store.pageVersions.filter((item) => item.pageId === page.id).reduce((max, item) => Math.max(max, item.version), 0) + 1;
}

function addVersion(store, page) {
  store.pageVersions.push({
    id: `version_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    pageId: page.id,
    workspaceId: page.workspaceId,
    version: nextVersion(store, page),
    content: structuredClone(page),
    createdAt: new Date().toISOString(),
  });
}

pagesRouter.get("/:siteId/pages", (req, res) => {
  const store = readStore();
  if (!findSite(store, req)) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(store.pages.filter((page) => page.siteId === req.params.siteId && page.workspaceId === req.workspaceId));
});

pagesRouter.get("/:siteId/pages/:pageId", (req, res) => {
  const store = readStore();
  const site = findSite(store, req);
  const page = findPage(store, req);
  if (!site || !page || page.siteId !== site.id) {
    return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  }
  res.json(page);
});

pagesRouter.put("/:siteId/pages/:pageId", (req, res) => {
  const store = readStore();
  const site = findSite(store, req);
  const index = store.pages.findIndex((page) => page.id === req.params.pageId && page.workspaceId === req.workspaceId);
  if (!site || index < 0 || store.pages[index].siteId !== site.id) {
    return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  }
  const { title, sections, seo, themeColor } = req.body || {};
  addVersion(store, store.pages[index]);
  store.pages[index] = {
    ...store.pages[index],
    ...(title !== undefined ? { title } : {}),
    ...(sections !== undefined ? { sections } : {}),
    ...(seo !== undefined ? { seo } : {}),
    ...(themeColor !== undefined ? { themeColor } : {}),
  };
  writeStore(store);
  res.json(store.pages[index]);
});

pagesRouter.post("/:siteId/pages/:pageId/restore/:version", (req, res) => {
  const store = readStore();
  const site = findSite(store, req);
  const page = findPage(store, req);
  if (!site || !page || page.siteId !== site.id) {
    return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  }
  const version = Number(req.params.version);
  const snapshot = store.pageVersions.find((item) => item.pageId === page.id && item.workspaceId === req.workspaceId && item.version === version);
  if (!snapshot) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));

  addVersion(store, page);
  const index = store.pages.findIndex((item) => item.id === page.id);
  store.pages[index] = { ...structuredClone(snapshot.content), restoredFrom: version };
  writeStore(store);
  res.json(store.pages[index]);
});

pagesRouter.post("/:siteId/publish", (req, res) => {
  const store = readStore();
  const site = findSite(store, req);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  site.published = true;
  site.publishedAt = new Date().toISOString();
  writeStore(store);
  res.json({ id: site.id, published: site.published, publishedAt: site.publishedAt });
});

pageVersionsRouter.get("/:pageId/versions", (req, res) => {
  const store = readStore();
  const page = findPage(store, req);
  if (!page) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const versions = store.pageVersions
    .filter((item) => item.pageId === page.id && item.workspaceId === req.workspaceId)
    .sort((a, b) => b.version - a.version);
  res.json(versions);
});

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

publishedRouter.get("/:siteId", (req, res) => {
  const store = readStore();
  const site = findSite(store, req);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const pages = store.pages.filter((page) => page.siteId === site.id && page.workspaceId === req.workspaceId);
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
