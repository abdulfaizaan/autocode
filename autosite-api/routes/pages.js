import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";
import { isPositiveInt, parsePagination, validatePageSave } from "../validation.js";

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
  const parsed = validatePageSave(req.body);
  if (parsed.error) return res.status(400).json(errorResponse("VALIDATION", parsed.error));
  const saved = store.savePage(site.id, req.params.pageId, req.workspaceId, parsed.value);
  if (!saved) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  res.json(saved);
});

pagesRouter.post("/:siteId/pages/:pageId/restore/:version", (req, res) => {
  const version = isPositiveInt(req.params.version);
  if (!version) return res.status(400).json(errorResponse("VALIDATION", "Version must be a positive integer"));
  const result = store.restoreVersion(req.params.siteId, req.params.pageId, req.workspaceId, version);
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
  const { limit, offset } = parsePagination(req.query, 50, 100);
  res.json(store.getVersions(page.id, req.workspaceId, { limit, offset }));
});

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

const safeHex = (color) => /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(color || "")) ? color : "#7658ed";

function setPublishedHtmlCsp(res) {
  res.setHeader("content-security-policy", "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader("cache-control", "public, max-age=60");
}

function renderPublishedPage(req, res, slug = null) {
  const site = store.getPublishedSite(req.params.siteId);
  if (!site) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  const pages = store.getPagesForSiteAny(site.id);
  const currentPage = slug
    ? pages.find((p) => (p.slug || "home") === slug)
    : pages[0];
  if (!currentPage) return res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));

  const seo = currentPage.seo || {};
  const title = escapeHtml(seo.title || `${currentPage.title || site.name} | ${site.name}`);
  const desc = seo.description ? `\n    <meta name="description" content="${escapeHtml(seo.description)}">` : "";
  const keywords = seo.keywords ? `\n    <meta name="keywords" content="${escapeHtml(seo.keywords)}">` : "";
  const appOrigin = req.app?.locals?.appConfig?.publicOrigin || "";
  const pagePath = slug ? `/published/${encodeURIComponent(site.id)}/${encodeURIComponent(slug)}` : `/published/${encodeURIComponent(site.id)}`;
  const canonical = appOrigin ? `\n    <link rel="canonical" href="${escapeHtml(appOrigin + pagePath)}">` : "";

  const navLinks = pages.map((p, idx) => {
    const s = p.slug || "home";
    const href = idx === 0 ? `/published/${encodeURIComponent(site.id)}` : `/published/${encodeURIComponent(site.id)}/${encodeURIComponent(s)}`;
    const active = p.id === currentPage.id ? ' class="active"' : "";
    const label = escapeHtml(s.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase()));
    return `<a href="${href}"${active}>${label}</a>`;
  }).join("");

  const rawSections = Array.isArray(currentPage.sections) ? currentPage.sections.filter((s) => s && typeof s === "object") : [];
  const hero = rawSections.find((s) => s.type === "hero");
  const contactFormMarkup = `
      <form class="contact-form" method="post" action="/public/sites/${encodeURIComponent(site.id)}/leads">
        <label>Name <input name="name" type="text" required maxlength="120"></label>
        <label>Email <input name="email" type="email" required maxlength="254"></label>
        <label>Phone <input name="phone" type="tel" maxlength="40"></label>
        <label>Message <textarea name="message" rows="3" maxlength="2000"></textarea></label>
        <div class="hp-field" aria-hidden="true"><label>Leave blank <input name="website" type="text" tabindex="-1" autocomplete="off"></label></div>
        <button class="btn" type="submit">Send message</button>
      </form>`;
  const nonHeroSections = rawSections.filter((s) => s.type !== "hero");
  const hasExplicitContactSection = nonHeroSections.some((s) => s.type === "contact");
  const needsFallbackContactForm = !hasExplicitContactSection && (currentPage.slug || "") === "contact";
  const bodySections = nonHeroSections.map((section) => `
      <section class="card"${section.type === "contact" ? ' id="contact"' : ""}>
        <h2>${escapeHtml(section.title)}</h2>
        <p>${escapeHtml(section.body)}</p>${section.type === "contact" ? contactFormMarkup : ""}
      </section>`).join("") + (needsFallbackContactForm ? `
      <section class="card" id="contact">
        <h2>Contact</h2>
        <p>Send us a message and we will get back to you soon.</p>${contactFormMarkup}
      </section>` : "");

  const contactPage = pages.find((p) => (p.slug || "") === "contact");
  const ctaHref = (hasExplicitContactSection || needsFallbackContactForm)
    ? "#contact"
    : contactPage
      ? `/published/${encodeURIComponent(site.id)}/${encodeURIComponent(contactPage.slug)}`
      : "#content";
  const heroHtml = hero ? `
      <section class="hero">
        <div class="container hero-inner">
          <span class="eyebrow">${escapeHtml(site.name)}</span>
          <h1>${escapeHtml(hero.title || site.name)}</h1>
          <p>${escapeHtml(hero.body || site.description || "")}</p>
          <a class="btn" href="${ctaHref}">${escapeHtml(hero.cta || "Get Started")}</a>
        </div>
      </section>` : `<div class="container page-title"><h1>${escapeHtml(currentPage.title || site.name)}</h1></div>`;

  setPublishedHtmlCsp(res);
  res.type("html").send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title}</title>${desc}${keywords}${canonical}
    <meta property="og:title" content="${title}">
    <meta property="og:type" content="website">
    ${seo.description ? `<meta property="og:description" content="${escapeHtml(seo.description)}">` : ""}
    <link rel="stylesheet" href="/published/${encodeURIComponent(site.id)}/styles.css">
  </head>
  <body>
    <header class="site-header">
      <div class="container header-inner">
        <a class="brand" href="/published/${encodeURIComponent(site.id)}">${escapeHtml(site.name)}</a>
        <nav class="nav" aria-label="Site navigation">${navLinks}</nav>
      </div>
    </header>
    <main>
      ${heroHtml}
      <div id="content" class="container sections">${bodySections}</div>
    </main>
    <footer class="site-footer">
      <div class="container">© ${new Date().getUTCFullYear()} ${escapeHtml(site.name)}. Powered by Autosite.</div>
    </footer>
  </body>
</html>`);
}

publishedRouter.get("/:siteId/styles.css", (req, res) => {
  const site = store.getPublishedSite(req.params.siteId);
  if (!site) return res.status(404).send("/* Not found */");
  const accent = safeHex(site.themeColor);
  res.setHeader("cache-control", "public, max-age=300");
  res.type("text/css").send(`
:root { --accent: ${accent}; --bg: #0f111a; --surface: #181c2b; --text: #f3f5fa; --muted: #a9b2c7; --border: #2a3148; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); line-height: 1.6; min-height: 100vh; display: flex; flex-direction: column; }
.container { width: 100%; max-width: 1040px; margin: 0 auto; padding: 0 24px; }
.site-header { border-bottom: 1px solid var(--border); background: rgba(15,17,26,.92); position: sticky; top: 0; }
.header-inner { display: flex; align-items: center; justify-content: space-between; min-height: 68px; gap: 16px; flex-wrap: wrap; }
.brand { color: var(--text); text-decoration: none; font-weight: 800; font-size: 1.15rem; }
.nav { display: flex; gap: 18px; flex-wrap: wrap; }
.nav a { color: var(--muted); text-decoration: none; font-weight: 500; }
.nav a:hover, .nav a.active { color: var(--text); }
main { flex: 1; }
.hero { padding: 84px 0 68px; background: linear-gradient(135deg, var(--accent), #17152d 70%); }
.hero-inner { max-width: 720px; }
.eyebrow { display: inline-block; font-size: .75rem; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; opacity: .85; margin-bottom: 12px; }
.hero h1, .page-title h1 { font-size: clamp(2rem, 5vw, 3.25rem); line-height: 1.12; margin-bottom: 16px; }
.hero p { font-size: 1.1rem; color: #e6e9f2; margin-bottom: 28px; }
.btn { display: inline-block; padding: 12px 24px; background: #fff; color: #121422; border: 0; border-radius: 10px; font-weight: 700; text-decoration: none; cursor: pointer; font-size: .95rem; }
.btn:hover { opacity: .92; }
.page-title { padding: 48px 0 12px; }
.sections { padding: 40px 0 64px; display: grid; gap: 20px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 28px; }
.card h2 { font-size: 1.4rem; margin-bottom: 10px; }
.card p { color: var(--muted); }
.contact-form { display: grid; gap: 12px; margin-top: 20px; max-width: 480px; }
.contact-form label { display: grid; gap: 6px; font-size: .88rem; color: var(--muted); }
.contact-form input, .contact-form textarea { width: 100%; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font: inherit; }
.contact-form .btn { background: var(--accent); color: #fff; width: fit-content; }
.hp-field { position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden; }
.site-footer { border-top: 1px solid var(--border); padding: 24px 0; color: var(--muted); font-size: .85rem; text-align: center; }
`);
});

publishedRouter.get("/:siteId/sitemap.xml", (req, res) => {
  const site = store.getPublishedSite(req.params.siteId);
  if (!site) return res.status(404).send("Not found");
  const pages = store.getPagesForSiteAny(site.id);
  const origin = req.app?.locals?.appConfig?.publicOrigin || "";
  const urls = pages.map((p, idx) => {
    const loc = idx === 0
      ? `${origin}/published/${encodeURIComponent(site.id)}`
      : `${origin}/published/${encodeURIComponent(site.id)}/${encodeURIComponent(p.slug || "home")}`;
    return `  <url><loc>${escapeHtml(loc)}</loc></url>`;
  }).join("\n");
  res.setHeader("cache-control", "public, max-age=300");
  res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`);
});

publishedRouter.get("/:siteId/robots.txt", (req, res) => {
  const site = store.getPublishedSite(req.params.siteId);
  if (!site) return res.status(404).send("Not found");
  const origin = req.app?.locals?.appConfig?.publicOrigin || "";
  res.setHeader("cache-control", "public, max-age=300");
  res.type("text/plain").send(`User-agent: *\nAllow: /published/${site.id}\nSitemap: ${origin}/published/${site.id}/sitemap.xml\n`);
});

publishedRouter.get("/:siteId", (req, res) => renderPublishedPage(req, res, null));
publishedRouter.get("/:siteId/:slug", (req, res) => renderPublishedPage(req, res, req.params.slug));
