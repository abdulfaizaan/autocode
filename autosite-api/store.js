import {
  db,
  nowIso,
  uid,
  parseJson,
  withTransaction,
  hashPasswordAsync,
  verifyPasswordAsync,
  DUMMY_PASSWORD_HASH,
  createSessionToken,
  hashToken,
  pruneExpiredSessions,
  checkDbHealth,
  closeDb,
} from "./db.js";
export { resetDb, openDb } from "./db.js";
import { config } from "./config.js";

const rowToSite = (r) => r && ({ id: r.id, workspaceId: r.workspace_id, name: r.name, description: r.description, status: r.status, themeColor: r.theme_color, published: !!r.published, publishedAt: r.published_at });
const rowToSiteWithCount = (r) => r && ({ ...rowToSite(r), pageCount: Number(r.page_count || 0) });
const rowToPage = (r) => r && ({ id: r.id, siteId: r.site_id, workspaceId: r.workspace_id, slug: r.slug, title: r.title, themeColor: r.theme_color, sections: parseJson(r.sections_json, []), seo: parseJson(r.seo_json, {}) });
const rowToJob = (r) => r && ({ id: r.id, workspaceId: r.workspace_id, status: r.status, step: r.step, totalSteps: r.total_steps, prompt: r.prompt, pages: parseJson(r.pages_json, []), addOns: parseJson(r.add_ons_json, []), siteId: r.site_id, pageId: r.page_id, errorMessage: r.error_message || null });
const rowToVersion = (r) => r && ({ id: r.id, pageId: r.page_id, workspaceId: r.workspace_id, version: r.version, content: parseJson(r.content_json, null), createdAt: r.created_at });
const rowToReport = (r) => r && ({ id: r.id, workspaceId: r.workspace_id, siteId: r.site_id, score: r.score, issues: parseJson(r.issues_json, []), createdAt: r.created_at });
const rowToLead = (r) => r && ({ id: r.id, workspaceId: r.workspace_id, siteId: r.site_id, name: r.name, email: r.email, phone: r.phone || "", company: r.company || "", message: r.message || "", source: r.source, status: r.status, createdAt: r.created_at });
const rowToWorkflow = (r) => r && ({ id: r.id, workspaceId: r.workspace_id, name: r.name, description: r.description, category: r.category, triggerType: r.trigger_type, status: r.status, runs: Number(r.runs || 0), lastRunAt: r.last_run_at, createdAt: r.created_at });
const rowToKeyword = (r) => r && ({ id: r.id, workspaceId: r.workspace_id, siteId: r.site_id, name: r.name, status: r.status, createdAt: r.created_at });

export function computeSeoIssues(page) {
  const seo = page.seo || {};
  const issues = [];
  if (!seo.title) issues.push({ key: "titleMissing", message: "Meta title is missing", pageId: page.id });
  if (!seo.description) issues.push({ key: "descriptionMissing", message: "Meta description is missing", pageId: page.id });
  if (!seo.keywords) issues.push({ key: "keywordsMissing", message: "Keywords are missing", pageId: page.id });
  if (seo.altTextMissing) issues.push({ key: "altTextMissing", message: "Image ALT text is missing", pageId: page.id });
  return issues;
}

export function buildSeoReport(siteId, workspaceId, pages) {
  const issues = pages.flatMap(computeSeoIssues);
  return { siteId, workspaceId, score: Math.max(0, 100 - issues.length * 20), issues };
}

function triggerMatchingWorkflows(workspaceId, triggerType) {
  const ts = nowIso();
  const active = db.prepare("SELECT id FROM workflows WHERE workspace_id=? AND status='Active' AND trigger_type=?").all(workspaceId, triggerType);
  if (!active.length) return 0;
  const upd = db.prepare("UPDATE workflows SET runs=runs+1, last_run_at=? WHERE id=? AND workspace_id=?");
  const ev = db.prepare("INSERT INTO events (id,type,workspace_id,site_id,created_at) VALUES (?,?,?,?,?)");
  for (const wf of active) {
    upd.run(ts, wf.id, workspaceId);
    ev.run(uid("event"), "workflow.ran", workspaceId, null, ts);
  }
  return active.length;
}

export const store = {
  // health & maintenance
  checkHealth: () => checkDbHealth(),
  pruneExpiredSessions: () => pruneExpiredSessions(),
  countActiveSessions: () => db.prepare("SELECT COUNT(*) c FROM sessions WHERE expires_at > ?").get(nowIso()).c,
  close: () => closeDb(),

  // auth & account lifecycle
  findUserByEmail(email) {
    return db.prepare("SELECT id, email, workspace_id as workspaceId, password_hash as passwordHash, role FROM users WHERE email=?").get(String(email || "").toLowerCase().trim()) || null;
  },
  findUserById(userId) {
    return db.prepare("SELECT id, email, workspace_id as workspaceId, password_hash as passwordHash, role, created_at as createdAt FROM users WHERE id=?").get(userId) || null;
  },
  async verifyLoginAsync(email, password) {
    const user = this.findUserByEmail(email);
    const hash = user?.passwordHash || DUMMY_PASSWORD_HASH;
    const valid = await verifyPasswordAsync(password, hash);
    if (!user || !user.passwordHash || !valid) return null;
    return user;
  },
  async registerAccount({ email, password, workspaceName }) {
    const normalizedEmail = String(email).toLowerCase().trim();
    if (this.findUserByEmail(normalizedEmail)) return { error: "CONFLICT" };
    const passwordHash = await hashPasswordAsync(password);
    const ts = nowIso();
    const workspaceId = uid("ws");
    const userId = uid("u");
    try {
      withTransaction(() => {
        db.prepare("INSERT INTO workspaces (id,name,created_at) VALUES (?,?,?)").run(workspaceId, workspaceName, ts);
        db.prepare("INSERT INTO users (id,email,workspace_id,password_hash,role,created_at) VALUES (?,?,?,?,?,?)")
          .run(userId, normalizedEmail, workspaceId, passwordHash, "owner", ts);
        db.prepare("INSERT INTO events (id,type,workspace_id,site_id,created_at) VALUES (?,?,?,?,?)")
          .run(uid("event"), "workspace.created", workspaceId, null, ts);
      });
    } catch (error) {
      if (String(error?.message || "").includes("UNIQUE")) return { error: "CONFLICT" };
      throw error;
    }
    return {
      user: { id: userId, email: normalizedEmail, workspaceId, role: "owner" },
      workspace: { id: workspaceId, name: workspaceName },
    };
  },
  async changePassword(userId, currentPassword, newPassword, currentToken) {
    const user = this.findUserById(userId);
    if (!user || !user.passwordHash) return { error: "NOT_FOUND" };
    const valid = await verifyPasswordAsync(currentPassword, user.passwordHash);
    if (!valid) return { error: "INVALID_CREDENTIALS" };
    const nextHash = await hashPasswordAsync(newPassword);
    withTransaction(() => {
      db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(nextHash, userId);
      if (currentToken) {
        db.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").run(userId, hashToken(currentToken));
      } else {
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(userId);
      }
    });
    return { ok: true };
  },
  async deleteAccount(userId, workspaceId, password) {
    const user = this.findUserById(userId);
    if (!user || user.workspaceId !== workspaceId) return { error: "NOT_FOUND" };
    const valid = await verifyPasswordAsync(password, user.passwordHash);
    if (!valid) return { error: "INVALID_CREDENTIALS" };
    withTransaction(() => {
      db.prepare("DELETE FROM sessions WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM seo_keywords WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM workflows WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM leads WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM seo_reports WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM page_versions WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM generation_jobs WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM pages WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM sites WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM events WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM users WHERE workspace_id=?").run(workspaceId);
      db.prepare("DELETE FROM workspaces WHERE id=?").run(workspaceId);
    });
    return { ok: true };
  },
  exportWorkspaceData(workspaceId) {
    const workspace = this.getWorkspace(workspaceId);
    const sites = this.getSites(workspaceId);
    const pages = db.prepare("SELECT * FROM pages WHERE workspace_id=?").all(workspaceId).map(rowToPage);
    const pageVersions = db.prepare("SELECT * FROM page_versions WHERE workspace_id=? ORDER BY version DESC").all(workspaceId).map(rowToVersion);
    const leads = db.prepare("SELECT * FROM leads WHERE workspace_id=? ORDER BY rowid DESC").all(workspaceId).map(rowToLead);
    const workflows = this.listWorkflows(workspaceId);
    const keywords = db.prepare("SELECT * FROM seo_keywords WHERE workspace_id=?").all(workspaceId).map(rowToKeyword);
    const events = db.prepare("SELECT id,type,workspace_id as workspaceId, site_id as siteId, created_at as createdAt FROM events WHERE workspace_id=? ORDER BY rowid DESC").all(workspaceId);
    return { exportedAt: nowIso(), workspace, sites, pages, pageVersions, leads, workflows, keywords, events };
  },
  createSession(user, maxAgeMs = config.sessionMaxAgeMs) {
    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + maxAgeMs).toISOString();
    db.prepare("INSERT INTO sessions (token_hash,user_id,workspace_id,expires_at) VALUES (?,?,?,?)").run(hashToken(token), user.id, user.workspaceId, expiresAt);
    return { token, expiresAt };
  },
  getSession(token) {
    const row = db.prepare("SELECT s.token_hash, s.user_id as userId, s.workspace_id as workspaceId, s.expires_at as expiresAt, u.email, u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?").get(hashToken(token));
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
    return db.prepare("SELECT id, name, created_at as createdAt FROM workspaces WHERE id=?").get(id) || null;
  },

  // sites
  getSites(workspaceId) {
    return db.prepare("SELECT * FROM sites WHERE workspace_id=? ORDER BY rowid DESC").all(workspaceId).map(rowToSite);
  },
  getSitesWithPageCount(workspaceId, { limit = 100, offset = 0 } = {}) {
    return db.prepare(`
      SELECT s.*, COUNT(p.id) AS page_count
      FROM sites s
      LEFT JOIN pages p ON p.site_id = s.id AND p.workspace_id = s.workspace_id
      WHERE s.workspace_id = ?
      GROUP BY s.id
      ORDER BY s.rowid DESC
      LIMIT ? OFFSET ?
    `).all(workspaceId, limit, offset).map(rowToSiteWithCount);
  },
  getSite(siteId, workspaceId) {
    return rowToSite(db.prepare("SELECT * FROM sites WHERE id=? AND workspace_id=?").get(siteId, workspaceId));
  },
  getSiteAny(siteId) {
    return rowToSite(db.prepare("SELECT * FROM sites WHERE id=?").get(siteId));
  },
  createSite({ workspaceId, name, description, themeColor = "#7658ed" }) {
    const id = uid("site");
    db.prepare("INSERT INTO sites (id,workspace_id,name,description,status,theme_color,published,published_at) VALUES (?,?,?,?,?,?,0,NULL)").run(id, workspaceId, name, description || name, "draft", themeColor);
    return this.getSite(id, workspaceId);
  },
  createSiteWithDefaultPage({ workspaceId, name }) {
    return withTransaction(() => {
      const site = this.createSite({ workspaceId, name, description: name });
      const page = this.createPage({
        siteId: site.id,
        workspaceId,
        slug: "home",
        title: name,
        themeColor: "#7658ed",
        sections: [
          { type: "hero", title: name, body: `Welcome to ${name}.`, cta: "Get Started" },
          { type: "about", title: "About", body: `About ${name}.` },
          { type: "contact", title: "Contact", body: "Get in touch using the form below." },
        ],
        seo: { title: `${name} | Autosite`, description: `Welcome to ${name}.`, keywords: name.toLowerCase(), altTextMissing: true },
      });
      return { site, page };
    });
  },
  updateSite(siteId, workspaceId, patch) {
    return withTransaction(() => {
      const s = this.getSite(siteId, workspaceId);
      if (!s) return null;
      const name = typeof patch.name === "string" && patch.name.trim() ? patch.name.trim() : s.name;
      const published = typeof patch.published === "boolean" ? patch.published : s.published;
      const publishedAt = typeof patch.published === "boolean" ? (published ? nowIso() : null) : s.publishedAt;
      db.prepare("UPDATE sites SET name=?, published=?, published_at=? WHERE id=? AND workspace_id=?").run(name, published ? 1 : 0, publishedAt, siteId, workspaceId);
      return this.getSite(siteId, workspaceId);
    });
  },
  deleteSite(siteId, workspaceId) {
    return withTransaction(() => {
      const s = this.getSite(siteId, workspaceId);
      if (!s) return false;
      const pageIds = db.prepare("SELECT id FROM pages WHERE site_id=? AND workspace_id=?").all(siteId, workspaceId).map((r) => r.id);
      const delVersions = db.prepare("DELETE FROM page_versions WHERE page_id=? AND workspace_id=?");
      for (const pid of pageIds) delVersions.run(pid, workspaceId);
      db.prepare("DELETE FROM seo_keywords WHERE site_id=? AND workspace_id=?").run(siteId, workspaceId);
      db.prepare("DELETE FROM seo_reports WHERE site_id=? AND workspace_id=?").run(siteId, workspaceId);
      db.prepare("DELETE FROM pages WHERE site_id=? AND workspace_id=?").run(siteId, workspaceId);
      db.prepare("DELETE FROM events WHERE site_id=? AND workspace_id=?").run(siteId, workspaceId);
      db.prepare("DELETE FROM sites WHERE id=? AND workspace_id=?").run(siteId, workspaceId);
      return true;
    });
  },
  countSites(workspaceId) {
    return db.prepare("SELECT COUNT(*) c FROM sites WHERE workspace_id=?").get(workspaceId).c;
  },

  // pages & versions
  getPagesBySite(siteId, workspaceId) {
    return db.prepare("SELECT * FROM pages WHERE site_id=? AND workspace_id=? ORDER BY rowid ASC").all(siteId, workspaceId).map(rowToPage);
  },
  getPage(pageId, workspaceId) {
    return rowToPage(db.prepare("SELECT * FROM pages WHERE id=? AND workspace_id=?").get(pageId, workspaceId));
  },
  createPage(page) {
    const id = page.id || uid("page");
    db.prepare("INSERT INTO pages (id,site_id,workspace_id,slug,title,theme_color,sections_json,seo_json) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, page.siteId, page.workspaceId, page.slug, page.title, page.themeColor || "#7658ed", JSON.stringify(page.sections || []), JSON.stringify(page.seo || {}));
    return this.getPage(id, page.workspaceId);
  },
  savePage(siteId, pageId, workspaceId, patch) {
    return withTransaction(() => {
      const p = this.getPage(pageId, workspaceId);
      if (!p || p.siteId !== siteId) return null;
      this.addVersion(p);
      const next = {
        ...p,
        ...("title" in patch ? { title: patch.title } : {}),
        ...("sections" in patch ? { sections: patch.sections } : {}),
        ...("seo" in patch ? { seo: patch.seo } : {}),
        ...("themeColor" in patch ? { themeColor: patch.themeColor } : {}),
      };
      db.prepare("UPDATE pages SET title=?, sections_json=?, seo_json=?, theme_color=? WHERE id=? AND workspace_id=?")
        .run(next.title, JSON.stringify(next.sections || []), JSON.stringify(next.seo || {}), next.themeColor || "#7658ed", pageId, workspaceId);
      if (patch.themeColor) {
        db.prepare("UPDATE sites SET theme_color=? WHERE id=? AND workspace_id=?").run(patch.themeColor, siteId, workspaceId);
      }
      const pages = this.getPagesBySite(siteId, workspaceId);
      this.upsertSeoReport(buildSeoReport(siteId, workspaceId, pages));
      return this.getPage(pageId, workspaceId);
    });
  },
  addVersion(page) {
    const row = db.prepare("SELECT MAX(version) m FROM page_versions WHERE page_id=? AND workspace_id=?").get(page.id, page.workspaceId);
    const version = (row?.m || 0) + 1;
    db.prepare("INSERT INTO page_versions (id,page_id,workspace_id,version,content_json,created_at) VALUES (?,?,?,?,?,?)")
      .run(uid("version"), page.id, page.workspaceId, version, JSON.stringify(page), nowIso());
    return version;
  },
  getVersions(pageId, workspaceId, { limit = 50, offset = 0 } = {}) {
    return db.prepare("SELECT * FROM page_versions WHERE page_id=? AND workspace_id=? ORDER BY version DESC LIMIT ? OFFSET ?").all(pageId, workspaceId, limit, offset).map(rowToVersion);
  },
  getVersion(pageId, workspaceId, version) {
    return rowToVersion(db.prepare("SELECT * FROM page_versions WHERE page_id=? AND workspace_id=? AND version=?").get(pageId, workspaceId, version));
  },
  restoreVersion(siteId, pageId, workspaceId, version) {
    return withTransaction(() => {
      const p = this.getPage(pageId, workspaceId);
      if (!p || p.siteId !== siteId) return { error: "NOT_FOUND" };
      const snap = this.getVersion(pageId, workspaceId, version);
      if (!snap) return { error: "NOT_FOUND" };
      this.addVersion(p);
      const c = snap.content || p;
      db.prepare("UPDATE pages SET title=?, sections_json=?, seo_json=?, theme_color=? WHERE id=? AND workspace_id=?")
        .run(c.title, JSON.stringify(c.sections || []), JSON.stringify(c.seo || {}), c.themeColor || "#7658ed", pageId, workspaceId);
      return { page: { ...this.getPage(pageId, workspaceId), restoredFrom: version } };
    });
  },
  publishSite(siteId, workspaceId) {
    return withTransaction(() => {
      const s = this.getSite(siteId, workspaceId);
      if (!s) return null;
      const publishedAt = nowIso();
      db.prepare("UPDATE sites SET published=1, published_at=? WHERE id=? AND workspace_id=?").run(publishedAt, siteId, workspaceId);
      db.prepare("INSERT INTO events (id,type,workspace_id,site_id,created_at) VALUES (?,?,?,?,?)").run(uid("event"), "site.published", workspaceId, siteId, publishedAt);
      triggerMatchingWorkflows(workspaceId, "site.published");
      return this.getSite(siteId, workspaceId);
    });
  },
  getPublishedSite(siteId) {
    const s = this.getSiteAny(siteId);
    return s && s.published ? s : null;
  },
  getPagesForSiteAny(siteId) {
    return db.prepare("SELECT * FROM pages WHERE site_id=? ORDER BY rowid ASC").all(siteId).map(rowToPage);
  },

  // generation
  createJob({ workspaceId, prompt, pages, addOns }) {
    const job = { id: uid("job"), workspaceId, status: "running", step: 0, totalSteps: 9, prompt, pages: pages || [], addOns: addOns || [], siteId: null, pageId: null };
    db.prepare("INSERT INTO generation_jobs (id,workspace_id,status,step,total_steps,prompt,pages_json,add_ons_json,site_id,page_id) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(job.id, job.workspaceId, job.status, job.step, job.totalSteps, job.prompt, JSON.stringify(job.pages), JSON.stringify(job.addOns), null, null);
    return job;
  },
  getJob(id, workspaceId) {
    return rowToJob(db.prepare("SELECT * FROM generation_jobs WHERE id=? AND workspace_id=?").get(id, workspaceId));
  },
  listRunningJobs() {
    return db.prepare("SELECT * FROM generation_jobs WHERE status='running'").all().map(rowToJob);
  },
  failJob(id, workspaceId, errorMessage) {
    db.prepare("UPDATE generation_jobs SET status='failed', error_message=? WHERE id=? AND workspace_id=?").run(String(errorMessage || "Generation failed").slice(0, 500), id, workspaceId);
    return this.getJob(id, workspaceId);
  },
  retryJob(id, workspaceId) {
    const current = this.getJob(id, workspaceId);
    if (!current) return null;
    if (current.status === "done") return current;
    db.prepare("UPDATE generation_jobs SET status='running', error_message=NULL WHERE id=? AND workspace_id=?").run(id, workspaceId);
    return this.getJob(id, workspaceId);
  },
  advanceJob(id, workspaceId, buildGeneratedSite) {
    return withTransaction(() => {
      const current = this.getJob(id, workspaceId);
      if (!current || current.status === "done") return current;
      const step = current.step + 1;
      if (step >= current.totalSteps) {
        const site = buildGeneratedSite(current.prompt, current.pages);
        const siteId = uid("site");
        db.prepare("INSERT INTO sites (id,workspace_id,name,description,status,theme_color,published,published_at) VALUES (?,?,?,?,?,?,0,NULL)")
          .run(siteId, workspaceId, site.name, site.description, site.status || "draft", site.themeColor || "#7658ed");
        let firstPageId = null;
        for (let i = 0; i < site.pages.length; i++) {
          const p = site.pages[i];
          const pid = uid("page");
          if (i === 0) firstPageId = pid;
          db.prepare("INSERT INTO pages (id,site_id,workspace_id,slug,title,theme_color,sections_json,seo_json) VALUES (?,?,?,?,?,?,?,?)")
            .run(pid, siteId, workspaceId, p.slug, p.title, p.themeColor || site.themeColor || "#7658ed", JSON.stringify(p.sections || []), JSON.stringify(p.seo || {}));
        }
        db.prepare("INSERT INTO events (id,type,workspace_id,site_id,created_at) VALUES (?,?,?,?,?)").run(uid("event"), "site.generated", workspaceId, siteId, nowIso());
        db.prepare("UPDATE generation_jobs SET step=?, status='done', site_id=?, page_id=? WHERE id=? AND workspace_id=?").run(step, siteId, firstPageId, id, workspaceId);
      } else {
        db.prepare("UPDATE generation_jobs SET step=? WHERE id=? AND workspace_id=?").run(step, id, workspaceId);
      }
      return this.getJob(id, workspaceId);
    });
  },

  // leads
  listLeads(workspaceId, { search = "", status = "", limit = 100, offset = 0 } = {}) {
    const clauses = ["workspace_id = ?"];
    const params = [workspaceId];
    if (status && status !== "All") { clauses.push("status = ?"); params.push(status); }
    if (search.trim()) {
      const pattern = `%${search.trim().toLowerCase()}%`;
      clauses.push("(LOWER(name) LIKE ? OR LOWER(email) LIKE ? OR LOWER(company) LIKE ?)");
      params.push(pattern, pattern, pattern);
    }
    const where = clauses.join(" AND ");
    const total = db.prepare(`SELECT COUNT(*) c FROM leads WHERE ${where}`).get(...params).c;
    const items = db.prepare(`SELECT * FROM leads WHERE ${where} ORDER BY rowid DESC LIMIT ? OFFSET ?`).all(...params, limit, offset).map(rowToLead);
    const statusRows = db.prepare("SELECT status, COUNT(*) c FROM leads WHERE workspace_id=? GROUP BY status").all(workspaceId);
    const counts = { New: 0, Qualified: 0, Converted: 0 };
    for (const r of statusRows) counts[r.status] = Number(r.c || 0);
    const workspaceTotal = counts.New + counts.Qualified + counts.Converted;
    return { items, total, workspaceTotal, counts };
  },
  countLeads(workspaceId) {
    return db.prepare("SELECT COUNT(*) c FROM leads WHERE workspace_id=?").get(workspaceId).c;
  },
  createLead({ workspaceId, siteId = null, name, email, phone = "", company = "", message = "", source = "manual" }) {
    return withTransaction(() => {
      const id = uid("lead");
      const ts = nowIso();
      db.prepare("INSERT INTO leads (id,workspace_id,site_id,name,email,phone,company,message,source,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,'New',?)")
        .run(id, workspaceId, siteId, name, email, phone, company, message, source, ts);
      db.prepare("INSERT INTO events (id,type,workspace_id,site_id,created_at) VALUES (?,?,?,?,?)")
        .run(uid("event"), "lead.created", workspaceId, siteId, ts);
      triggerMatchingWorkflows(workspaceId, "lead.created");
      return rowToLead(db.prepare("SELECT * FROM leads WHERE id=? AND workspace_id=?").get(id, workspaceId));
    });
  },
  updateLead(leadId, workspaceId, patch) {
    const existing = rowToLead(db.prepare("SELECT * FROM leads WHERE id=? AND workspace_id=?").get(leadId, workspaceId));
    if (!existing) return null;
    db.prepare("UPDATE leads SET name=?, phone=?, company=?, status=? WHERE id=? AND workspace_id=?").run(
      patch.name ?? existing.name,
      patch.phone ?? existing.phone,
      patch.company ?? existing.company,
      patch.status ?? existing.status,
      leadId,
      workspaceId
    );
    return rowToLead(db.prepare("SELECT * FROM leads WHERE id=? AND workspace_id=?").get(leadId, workspaceId));
  },
  deleteLead(leadId, workspaceId) {
    return (db.prepare("DELETE FROM leads WHERE id=? AND workspace_id=?").run(leadId, workspaceId).changes || 0) > 0;
  },

  // workflows
  listWorkflows(workspaceId) {
    return db.prepare("SELECT * FROM workflows WHERE workspace_id=? ORDER BY rowid DESC").all(workspaceId).map(rowToWorkflow);
  },
  countActiveWorkflows(workspaceId) {
    return db.prepare("SELECT COUNT(*) c FROM workflows WHERE workspace_id=? AND status='Active'").get(workspaceId).c;
  },
  createWorkflow({ workspaceId, name, description, category = "Custom", triggerType = "manual" }) {
    const id = uid("wf");
    const ts = nowIso();
    db.prepare("INSERT INTO workflows (id,workspace_id,name,description,category,trigger_type,status,runs,last_run_at,created_at) VALUES (?,?,?,?,?,?,'Paused',0,NULL,?)")
      .run(id, workspaceId, name, description, category, triggerType, ts);
    return rowToWorkflow(db.prepare("SELECT * FROM workflows WHERE id=? AND workspace_id=?").get(id, workspaceId));
  },
  updateWorkflow(workflowId, workspaceId, patch) {
    const existing = rowToWorkflow(db.prepare("SELECT * FROM workflows WHERE id=? AND workspace_id=?").get(workflowId, workspaceId));
    if (!existing) return null;
    db.prepare("UPDATE workflows SET name=?, description=?, status=? WHERE id=? AND workspace_id=?").run(
      patch.name ?? existing.name,
      patch.description ?? existing.description,
      patch.status ?? existing.status,
      workflowId,
      workspaceId
    );
    return rowToWorkflow(db.prepare("SELECT * FROM workflows WHERE id=? AND workspace_id=?").get(workflowId, workspaceId));
  },
  runWorkflow(workflowId, workspaceId) {
    return withTransaction(() => {
      const existing = rowToWorkflow(db.prepare("SELECT * FROM workflows WHERE id=? AND workspace_id=?").get(workflowId, workspaceId));
      if (!existing) return null;
      const ts = nowIso();
      db.prepare("UPDATE workflows SET runs=runs+1, last_run_at=? WHERE id=? AND workspace_id=?").run(ts, workflowId, workspaceId);
      db.prepare("INSERT INTO events (id,type,workspace_id,site_id,created_at) VALUES (?,?,?,?,?)").run(uid("event"), "workflow.ran", workspaceId, null, ts);
      return rowToWorkflow(db.prepare("SELECT * FROM workflows WHERE id=? AND workspace_id=?").get(workflowId, workspaceId));
    });
  },
  deleteWorkflow(workflowId, workspaceId) {
    return (db.prepare("DELETE FROM workflows WHERE id=? AND workspace_id=?").run(workflowId, workspaceId).changes || 0) > 0;
  },

  // seo & events
  getSeoReport(siteId, workspaceId) {
    return rowToReport(db.prepare("SELECT * FROM seo_reports WHERE site_id=? AND workspace_id=?").get(siteId, workspaceId));
  },
  upsertSeoReport({ siteId, workspaceId, score, issues }) {
    const existing = this.getSeoReport(siteId, workspaceId);
    const report = { id: existing?.id || uid("seo"), workspaceId, siteId, score, issues, createdAt: nowIso() };
    if (existing) {
      db.prepare("UPDATE seo_reports SET score=?, issues_json=?, created_at=? WHERE id=? AND workspace_id=?").run(report.score, JSON.stringify(report.issues), report.createdAt, report.id, workspaceId);
    } else {
      db.prepare("INSERT INTO seo_reports (id,workspace_id,site_id,score,issues_json,created_at) VALUES (?,?,?,?,?,?)").run(report.id, report.workspaceId, report.siteId, report.score, JSON.stringify(report.issues), report.createdAt);
    }
    return report;
  },
  fixAllSeoForSite(siteId, workspaceId) {
    return withTransaction(() => {
      const site = this.getSite(siteId, workspaceId);
      if (!site) return null;
      const pages = this.getPagesBySite(siteId, workspaceId);
      const updateStmt = db.prepare("UPDATE pages SET seo_json=? WHERE id=? AND workspace_id=?");
      for (const page of pages) {
        this.addVersion(page);
        updateStmt.run(JSON.stringify({
          title: page.seo?.title || page.title,
          description: page.seo?.description || `${page.title} — built with Autosite`,
          keywords: page.seo?.keywords || page.title.toLowerCase().replace(/[^a-z0-9\s]/g, "").split(/\s+/).slice(0, 5).join(", ") || "website",
          altTextMissing: false,
        }), page.id, workspaceId);
      }
      const updatedPages = this.getPagesBySite(siteId, workspaceId);
      return this.upsertSeoReport(buildSeoReport(siteId, workspaceId, updatedPages));
    });
  },
  listSeoKeywords(siteId, workspaceId) {
    return db.prepare("SELECT * FROM seo_keywords WHERE site_id=? AND workspace_id=? ORDER BY rowid DESC").all(siteId, workspaceId).map(rowToKeyword);
  },
  addSeoKeyword(siteId, workspaceId, name) {
    const id = uid("kw");
    const ts = nowIso();
    try {
      db.prepare("INSERT INTO seo_keywords (id,workspace_id,site_id,name,status,created_at) VALUES (?,?,?,?,?,?)").run(id, workspaceId, siteId, name, "Tracked", ts);
    } catch (error) {
      if (String(error?.message || "").includes("UNIQUE")) return { error: "CONFLICT" };
      throw error;
    }
    return rowToKeyword(db.prepare("SELECT * FROM seo_keywords WHERE id=? AND workspace_id=?").get(id, workspaceId));
  },
  deleteSeoKeyword(keywordId, siteId, workspaceId) {
    return (db.prepare("DELETE FROM seo_keywords WHERE id=? AND site_id=? AND workspace_id=?").run(keywordId, siteId, workspaceId).changes || 0) > 0;
  },
  listEvents(workspaceId, { limit = 100 } = {}) {
    return db.prepare("SELECT id,type,workspace_id as workspaceId, site_id as siteId, created_at as createdAt FROM events WHERE workspace_id=? ORDER BY rowid DESC LIMIT ?").all(workspaceId, limit);
  },
  avgSeoScore(workspaceId) {
    const r = db.prepare("SELECT AVG(score) a FROM seo_reports WHERE workspace_id=?").get(workspaceId);
    return r?.a ? Math.round(r.a) : 0;
  },
};
