import { db, nowIso, uid, parseJson, hashPassword, verifyPassword, createSessionToken, hashToken } from "./db.js";
export { resetDb, openDb } from "./db.js";

const rowToSite = (r) => r && ({ id:r.id, workspaceId:r.workspace_id, name:r.name, description:r.description, status:r.status, themeColor:r.theme_color, published:!!r.published, publishedAt:r.published_at });
const rowToPage = (r) => r && ({ id:r.id, siteId:r.site_id, workspaceId:r.workspace_id, slug:r.slug, title:r.title, themeColor:r.theme_color, sections:parseJson(r.sections_json,[]), seo:parseJson(r.seo_json,{}) });
const rowToJob = (r) => r && ({ id:r.id, workspaceId:r.workspace_id, status:r.status, step:r.step, totalSteps:r.total_steps, prompt:r.prompt, pages:parseJson(r.pages_json,[]), addOns:parseJson(r.add_ons_json,[]), siteId:r.site_id, pageId:r.page_id });
const rowToVersion = (r) => r && ({ id:r.id, pageId:r.page_id, workspaceId:r.workspace_id, version:r.version, content:parseJson(r.content_json,null), createdAt:r.created_at });
const rowToReport = (r) => r && ({ id:r.id, workspaceId:r.workspace_id, siteId:r.site_id, score:r.score, issues:parseJson(r.issues_json,[]), createdAt:r.created_at });

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const store = {
  // auth
  findUserByEmail(email) {
    return db.prepare("SELECT id, email, workspace_id as workspaceId, password_hash as passwordHash FROM users WHERE email=?").get(String(email || "").toLowerCase().trim()) || null;
  },
  verifyLogin(email, password) {
    const user = this.findUserByEmail(email);
    if (!user || !verifyPassword(password, user.passwordHash)) return null;
    return user;
  },
  createSession(user) {
    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    db.prepare("INSERT INTO sessions (token_hash,user_id,workspace_id,expires_at) VALUES (?,?,?,?)").run(hashToken(token), user.id, user.workspaceId, expiresAt);
    return { token, expiresAt };
  },
  getSession(token) {
    const row = db.prepare("SELECT s.token_hash, s.user_id as userId, s.workspace_id as workspaceId, s.expires_at as expiresAt, u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?").get(hashToken(token));
    if (!row) return null;
    if (new Date(row.expiresAt).getTime() <= Date.now()) {
      db.prepare("DELETE FROM sessions WHERE token_hash=?").run(row.token_hash);
      return null;
    }
    return row;
  },
  deleteSession(token) {
    db.prepare("DELETE FROM sessions WHERE token_hash=?").run(hashToken(token));
  },
  getWorkspace(id) {
    const row = db.prepare("SELECT id, name FROM workspaces WHERE id=?").get(id);
    return row || null;
  },

  getSites(workspaceId) { return db.prepare("SELECT * FROM sites WHERE workspace_id=? ORDER BY rowid DESC").all(workspaceId).map(rowToSite); },
  getSite(siteId, workspaceId) { return rowToSite(db.prepare("SELECT * FROM sites WHERE id=? AND workspace_id=?").get(siteId, workspaceId)); },
  getSiteAny(siteId) { return rowToSite(db.prepare("SELECT * FROM sites WHERE id=?").get(siteId)); },
  createSite({ workspaceId, name, description, themeColor = "#7658ed" }) {
    const id = uid("site");
    db.prepare("INSERT INTO sites (id,workspace_id,name,description,status,theme_color,published,published_at) VALUES (?,?,?,?,?,?,0,NULL)").run(id, workspaceId, name, description || name, "draft", themeColor);
    return this.getSite(id, workspaceId);
  },
  updateSite(siteId, workspaceId, patch) {
    const s = this.getSite(siteId, workspaceId); if (!s) return null;
    const name = typeof patch.name === "string" && patch.name.trim() ? patch.name.trim() : s.name;
    const published = typeof patch.published === "boolean" ? patch.published : s.published;
    const publishedAt = typeof patch.published === "boolean" ? (published ? nowIso() : null) : s.publishedAt;
    db.prepare("UPDATE sites SET name=?, published=?, published_at=? WHERE id=? AND workspace_id=?").run(name, published ? 1 : 0, publishedAt, siteId, workspaceId);
    return this.getSite(siteId, workspaceId);
  },
  deleteSite(siteId, workspaceId) {
    const s = this.getSite(siteId, workspaceId); if (!s) return false;
    const pageIds = db.prepare("SELECT id FROM pages WHERE site_id=? AND workspace_id=?").all(siteId, workspaceId).map(r=>r.id);
    const delVersions = db.prepare("DELETE FROM page_versions WHERE page_id=?");
    for (const pid of pageIds) delVersions.run(pid);
    db.prepare("DELETE FROM seo_reports WHERE site_id=? AND workspace_id=?").run(siteId, workspaceId);
    db.prepare("DELETE FROM pages WHERE site_id=? AND workspace_id=?").run(siteId, workspaceId);
    db.prepare("DELETE FROM events WHERE site_id=? AND workspace_id=?").run(siteId, workspaceId);
    db.prepare("DELETE FROM sites WHERE id=? AND workspace_id=?").run(siteId, workspaceId);
    return true;
  },
  countSites(workspaceId) { return db.prepare("SELECT COUNT(*) c FROM sites WHERE workspace_id=?").get(workspaceId).c; },
  getPagesBySite(siteId, workspaceId) { return db.prepare("SELECT * FROM pages WHERE site_id=? AND workspace_id=? ORDER BY rowid ASC").all(siteId, workspaceId).map(rowToPage); },
  getPage(pageId, workspaceId) { return rowToPage(db.prepare("SELECT * FROM pages WHERE id=? AND workspace_id=?").get(pageId, workspaceId)); },
  getPageAny(pageId) { return rowToPage(db.prepare("SELECT * FROM pages WHERE id=?").get(pageId)); },
  createPage(page) {
    const id = page.id || uid("page");
    db.prepare("INSERT INTO pages (id,site_id,workspace_id,slug,title,theme_color,sections_json,seo_json) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, page.siteId, page.workspaceId, page.slug, page.title, page.themeColor || "#7658ed", JSON.stringify(page.sections||[]), JSON.stringify(page.seo||{}));
    return this.getPage(id, page.workspaceId);
  },
  savePage(siteId, pageId, workspaceId, patch) {
    const p = this.getPage(pageId, workspaceId); if (!p || p.siteId !== siteId) return null;
    this.addVersion(p);
    const next = { ...p, ...("title" in patch ? {title:patch.title} : {}), ...("sections" in patch ? {sections:patch.sections} : {}), ...("seo" in patch ? {seo:patch.seo} : {}), ...("themeColor" in patch ? {themeColor:patch.themeColor} : {}) };
    db.prepare("UPDATE pages SET title=?, sections_json=?, seo_json=?, theme_color=? WHERE id=? AND workspace_id=?")
      .run(next.title, JSON.stringify(next.sections||[]), JSON.stringify(next.seo||{}), next.themeColor || "#7658ed", pageId, workspaceId);
    return this.getPage(pageId, workspaceId);
  },
  addVersion(page) {
    const row = db.prepare("SELECT MAX(version) m FROM page_versions WHERE page_id=?").get(page.id);
    const version = (row?.m || 0) + 1;
    db.prepare("INSERT INTO page_versions (id,page_id,workspace_id,version,content_json,created_at) VALUES (?,?,?,?,?,?)")
      .run(uid("version"), page.id, page.workspaceId, version, JSON.stringify(page), nowIso());
    return version;
  },
  getVersions(pageId, workspaceId) { return db.prepare("SELECT * FROM page_versions WHERE page_id=? AND workspace_id=? ORDER BY version DESC").all(pageId, workspaceId).map(rowToVersion); },
  getVersion(pageId, workspaceId, version) { return rowToVersion(db.prepare("SELECT * FROM page_versions WHERE page_id=? AND workspace_id=? AND version=?").get(pageId, workspaceId, version)); },
  restoreVersion(siteId, pageId, workspaceId, version) {
    const p = this.getPage(pageId, workspaceId); if (!p || p.siteId !== siteId) return { error:"NOT_FOUND" };
    const snap = this.getVersion(pageId, workspaceId, version); if (!snap) return { error:"NOT_FOUND" };
    this.addVersion(p);
    const c = snap.content || p;
    db.prepare("UPDATE pages SET title=?, sections_json=?, seo_json=?, theme_color=? WHERE id=? AND workspace_id=?")
      .run(c.title, JSON.stringify(c.sections||[]), JSON.stringify(c.seo||{}), c.themeColor || "#7658ed", pageId, workspaceId);
    return { page: { ...this.getPage(pageId, workspaceId), restoredFrom: version } };
  },
  publishSite(siteId, workspaceId) {
    const s = this.getSite(siteId, workspaceId); if (!s) return null;
    const publishedAt = nowIso();
    db.prepare("UPDATE sites SET published=1, published_at=? WHERE id=? AND workspace_id=?").run(publishedAt, siteId, workspaceId);
    return this.getSite(siteId, workspaceId);
  },
  getPublishedSite(siteId) { const s = this.getSiteAny(siteId); return s && s.published ? s : null; },
  getPagesForSiteAny(siteId) { return db.prepare("SELECT * FROM pages WHERE site_id=? ORDER BY rowid ASC").all(siteId).map(rowToPage); },
  createJob({ workspaceId, prompt, pages, addOns }) {
    const job = { id: uid("job"), workspaceId, status:"running", step:0, totalSteps:9, prompt, pages:pages||[], addOns:addOns||[], siteId:null, pageId:null };
    db.prepare("INSERT INTO generation_jobs (id,workspace_id,status,step,total_steps,prompt,pages_json,add_ons_json,site_id,page_id) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(job.id, job.workspaceId, job.status, job.step, job.totalSteps, job.prompt, JSON.stringify(job.pages), JSON.stringify(job.addOns), null, null);
    return job;
  },
  getJob(id, workspaceId) { return rowToJob(db.prepare("SELECT * FROM generation_jobs WHERE id=? AND workspace_id=?").get(id, workspaceId)); },
  advanceJob(id, workspaceId, buildGeneratedSite) {
    const job = this.getJob(id, workspaceId); if (!job) return null;
    if (job.status === "done") return job;
    // ponytail: synchronous single-process step advance; move to a real worker/queue when jobs must survive restarts or run concurrently.
    db.exec("BEGIN IMMEDIATE");
    try {
      const current = this.getJob(id, workspaceId); if (!current || current.status === "done") { db.exec("COMMIT"); return current; }
      const step = current.step + 1;
      if (step >= current.totalSteps) {
        const site = buildGeneratedSite(current.prompt, current.pages);
        site.id = site.id || uid("site");
        db.prepare("INSERT INTO sites (id,workspace_id,name,description,status,theme_color,published,published_at) VALUES (?,?,?,?,?,?,0,NULL)")
          .run(site.id, workspaceId, site.name, site.description, site.status || "draft", site.themeColor || "#7658ed");
        let firstPageId = null;
        for (let i=0;i<site.pages.length;i++) {
          const p = site.pages[i]; const pid = p.id || uid("page"); if (i===0) firstPageId = pid;
          db.prepare("INSERT INTO pages (id,site_id,workspace_id,slug,title,theme_color,sections_json,seo_json) VALUES (?,?,?,?,?,?,?,?)")
            .run(pid, site.id, workspaceId, p.slug, p.title, p.themeColor || site.themeColor || "#7658ed", JSON.stringify(p.sections||[]), JSON.stringify(p.seo||{}));
        }
        db.prepare("INSERT INTO events (id,type,workspace_id,site_id,created_at) VALUES (?,?,?,?,?)").run(uid("event"), "site.generated", workspaceId, site.id, nowIso());
        db.prepare("UPDATE generation_jobs SET step=?, status='done', site_id=?, page_id=? WHERE id=? AND workspace_id=?").run(step, site.id, firstPageId, id, workspaceId);
      } else {
        db.prepare("UPDATE generation_jobs SET step=? WHERE id=? AND workspace_id=?").run(step, id, workspaceId);
      }
      const result = this.getJob(id, workspaceId);
      db.exec("COMMIT");
      return result;
    } catch (e) {
      try { db.exec("ROLLBACK"); } catch {}
      throw e;
    }
  },
  getSeoReport(siteId, workspaceId) { return rowToReport(db.prepare("SELECT * FROM seo_reports WHERE site_id=? AND workspace_id=?").get(siteId, workspaceId)); },
  upsertSeoReport({ siteId, workspaceId, score, issues }) {
    const existing = this.getSeoReport(siteId, workspaceId);
    const report = { id: existing?.id || uid("seo"), workspaceId, siteId, score, issues, createdAt: nowIso() };
    if (existing) db.prepare("UPDATE seo_reports SET score=?, issues_json=?, created_at=? WHERE id=?").run(report.score, JSON.stringify(report.issues), report.createdAt, report.id);
    else db.prepare("INSERT INTO seo_reports (id,workspace_id,site_id,score,issues_json,created_at) VALUES (?,?,?,?,?,?)").run(report.id, report.workspaceId, report.siteId, report.score, JSON.stringify(report.issues), report.createdAt);
    return report;
  },
  updatePageSeo(pageId, seo) { db.prepare("UPDATE pages SET seo_json=? WHERE id=?").run(JSON.stringify(seo||{}), pageId); },
  listEvents(workspaceId) { return db.prepare("SELECT id,type,workspace_id as workspaceId, site_id as siteId, created_at as createdAt FROM events WHERE workspace_id=? ORDER BY rowid DESC LIMIT 100").all(workspaceId); },
  avgSeoScore(workspaceId) { const r = db.prepare("SELECT AVG(score) a FROM seo_reports WHERE workspace_id=?").get(workspaceId); return r?.a ? Math.round(r.a) : 0; },
};
