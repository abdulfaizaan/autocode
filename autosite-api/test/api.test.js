import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "autosite-test-"));
process.env.AUTOSITE_DB_PATH = path.join(tmp, "test.db");

const { createApp } = await import("../server.js");
const { resetDb } = await import("../store.js");
const { loadConfig } = await import("../config.js");
const { createRateLimiter } = await import("../rateLimit.js");
const { resetAuthRateLimits } = await import("../routes/auth.js");
const { stopAllJobWorkers } = await import("../generationWorker.js");

function listen(app) {
  const server = app.listen(0);
  const port = server.address().port;
  return { server, origin: `http://127.0.0.1:${port}` };
}

async function login(origin, creds = { email: "owner@autosite.test", password: "demo" }, extraHeaders = {}) {
  const res = await fetch(`${origin}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5173", ...extraHeaders },
    body: JSON.stringify(creds),
  });
  const body = await res.json();
  const setCookie = res.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  return {
    status: res.status,
    body,
    setCookie,
    cookie,
    headers: { "content-type": "application/json", cookie, origin: "http://localhost:5173" },
  };
}

async function createDoneSite(origin, headers, pages = ["home"]) {
  const created = await fetch(`${origin}/generation-jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt: "Bakery site", pages, addOns: [], manualAdvance: true }),
  });
  assert.equal(created.status, 201, "expected job creation to return 201");
  let job = await created.json();
  let guard = 0;
  while (job.status !== "done") {
    assert.ok(++guard <= 12, "generation job did not finish within 12 steps");
    const stepRes = await fetch(`${origin}/generation-jobs/${job.id}/advance`, { method: "POST", headers });
    assert.equal(stepRes.status, 200, "expected advance to return 200");
    job = await stepRes.json();
  }
  return { siteId: job.siteId, pageId: job.pageId };
}

beforeEach(() => {
  stopAllJobWorkers();
  resetDb();
  resetAuthRateLimits();
});
after(() => {
  stopAllJobWorkers();
  resetDb();
  resetAuthRateLimits();
});

test("health endpoint checks DB connectivity and ops metrics require auth", async () => {
  const { server, origin } = listen(createApp());
  const health = await fetch(`${origin}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, db: "ok" });

  const unauthMetrics = await fetch(`${origin}/api/ops/metrics`);
  assert.equal(unauthMetrics.status, 401);
  const { headers } = await login(origin);
  const metrics = await (await fetch(`${origin}/api/ops/metrics`, { headers })).json();
  assert.equal(metrics.dbOk, true);
  assert.ok(metrics.requestsTotal >= 2);
  server.close();
});

test("protected dashboard rejects missing session cookie", async () => {
  const { server, origin } = listen(createApp());
  const res = await fetch(`${origin}/api/dashboard/summary`);
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: { code: "UNAUTHORIZED", message: "Session required" } });
  server.close();
});

test("register, duplicate conflict, change password, export, and delete account lifecycle", async () => {
  const { server, origin } = listen(createApp());
  const reg = await fetch(`${origin}/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5173" },
    body: JSON.stringify({ email: "alice@example.test", password: "strong-password-1", workspaceName: "Alice Studio" }),
  });
  assert.equal(reg.status, 201);
  const regBody = await reg.json();
  assert.equal(regBody.workspace.name, "Alice Studio");
  const cookie1 = (reg.headers.get("set-cookie") || "").split(";")[0];
  const h1 = { "content-type": "application/json", cookie: cookie1, origin: "http://localhost:5173" };

  const dup = await fetch(`${origin}/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5173" },
    body: JSON.stringify({ email: "alice@example.test", password: "strong-password-2", workspaceName: "Dup" }),
  });
  assert.equal(dup.status, 409);

  // Create second session before password change.
  const second = await login(origin, { email: "alice@example.test", password: "strong-password-1" });
  assert.equal(second.status, 200);

  // Change password via session 1 -> session 2 should be invalidated.
  const chg = await fetch(`${origin}/auth/change-password`, {
    method: "POST",
    headers: h1,
    body: JSON.stringify({ currentPassword: "strong-password-1", newPassword: "newer-password-99" }),
  });
  assert.equal(chg.status, 200);
  const staleCheck = await fetch(`${origin}/auth/me`, { headers: second.headers });
  assert.equal(staleCheck.status, 401);

  // Export excludes secrets.
  const exported = await fetch(`${origin}/auth/export`, { headers: h1 });
  assert.equal(exported.status, 200);
  const exportText = await exported.text();
  assert.ok(!exportText.includes("passwordHash"));
  assert.ok(!exportText.includes("password_hash"));

  // Delete account wipes workspace.
  const del = await fetch(`${origin}/auth/account`, {
    method: "DELETE",
    headers: h1,
    body: JSON.stringify({ password: "newer-password-99" }),
  });
  assert.equal(del.status, 200);
  const afterDel = await fetch(`${origin}/auth/me`, { headers: h1 });
  assert.equal(afterDel.status, 401);
  server.close();
});

test("failed login throttling does not lock out legitimate logins from another IP", async () => {
  const { server, origin } = listen(createApp());
  for (let i = 0; i < 8; i++) {
    const res = await login(origin, { email: "owner@autosite.test", password: "wrong" }, { "x-forwarded-for": "10.0.0.1" });
    assert.equal(res.status, 401);
  }
  const locked = await login(origin, { email: "owner@autosite.test", password: "wrong" }, { "x-forwarded-for": "10.0.0.1" });
  assert.equal(locked.status, 429);

  // Subsequent attempt while blocked short-circuits fast without calling scrypt.
  const t0 = Date.now();
  const stillLocked = await login(origin, { email: "owner@autosite.test", password: "wrong" }, { "x-forwarded-for": "10.0.0.1" });
  assert.equal(stillLocked.status, 429);
  assert.ok(Date.now() - t0 < 25, "expected locked login to short-circuit before scrypt");

  // Legitimate owner from another IP still logs in cleanly!
  const ok = await login(origin, { email: "owner@autosite.test", password: "demo" }, { "x-forwarded-for": "10.0.0.2" });
  assert.equal(ok.status, 200);
  server.close();
});

test("private API routes emit Cache-Control: no-store and accept 32-hex Nginx request IDs", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const nginxReqId = "0123456789abcdef0123456789abcdef";
  for (const url of [`${origin}/auth/me`, `${origin}/api/sites`, `${origin}/api/dashboard/summary`]) {
    const res = await fetch(url, { headers: { ...headers, "x-request-id": nginxReqId } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store", url);
    assert.equal(res.headers.get("x-request-id"), nginxReqId, url);
  }
  server.close();
});

test("export includes pageVersions and published contact page renders exactly one form with honeypot", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const { siteId, pageId } = await createDoneSite(origin, headers, ["home", "contact"]);
  await fetch(`${origin}/sites/${siteId}/pages/${pageId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ title: "Updated Home" }),
  });
  const exported = await (await fetch(`${origin}/auth/export`, { headers })).json();
  assert.ok(Array.isArray(exported.pageVersions));
  assert.ok(exported.pageVersions.length >= 1);

  await fetch(`${origin}/sites/${siteId}/publish`, { method: "POST", headers });
  const contactHtml = await (await fetch(`${origin}/published/${siteId}/contact`)).text();
  const formMatches = contactHtml.match(/<form\b/gi) || [];
  assert.equal(formMatches.length, 1, "contact page must render exactly one form");
  assert.match(contactHtml, /name="website"/);

  // Bot filling honeypot is silently accepted without inserting a lead.
  const botRes = await fetch(`${origin}/public/sites/${siteId}/leads`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Bot", email: "bot@spam.test", website: "http://spam.example" }),
  });
  assert.equal(botRes.status, 201);
  const leadsAfterBot = await (await fetch(`${origin}/api/leads`, { headers })).json();
  assert.equal(leadsAfterBot.total, 0);

  // HTML form validation error returns HTML 400.
  const badForm = await fetch(`${origin}/public/sites/${siteId}/leads`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "text/html" },
    body: "name=&email=bad",
  });
  assert.equal(badForm.status, 400);
  assert.match(badForm.headers.get("content-type"), /text\/html/);
  server.close();
});

test("leads status counts remain workspace-wide when filtered, and failed jobs can retry", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  await fetch(`${origin}/api/leads`, { method: "POST", headers, body: JSON.stringify({ name: "New One", email: "n@test.com" }) });
  const convRes = await (await fetch(`${origin}/api/leads`, { method: "POST", headers, body: JSON.stringify({ name: "Conv One", email: "c@test.com" }) })).json();
  await fetch(`${origin}/api/leads/${convRes.id}`, { method: "PATCH", headers, body: JSON.stringify({ status: "Converted" }) });

  const filtered = await (await fetch(`${origin}/api/leads?status=Converted`, { headers })).json();
  assert.equal(filtered.items.length, 1);
  assert.equal(filtered.workspaceTotal, 2);
  assert.equal(filtered.counts.New, 1);
  assert.equal(filtered.counts.Converted, 1);

  // Fail + retry job endpoint.
  const { store } = await import("../store.js");
  const created = await (await fetch(`${origin}/generation-jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt: "Retry site", pages: ["home"], manualAdvance: true }),
  })).json();
  const failed = store.failJob(created.id, "ws_1", "Simulated error");
  assert.equal(failed.status, "failed");
  const retried = await (await fetch(`${origin}/generation-jobs/${created.id}/retry`, { method: "POST", headers })).json();
  assert.equal(retried.status, "running");
  assert.equal(retried.errorMessage, null);
  server.close();
});

test("background generation worker auto-completes without manual advance calls", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const created = await (await fetch(`${origin}/generation-jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt: "Auto worker site", pages: ["home"] }),
  })).json();
  let job = created;
  const deadline = Date.now() + 8000;
  while (job.status !== "done" && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    job = await (await fetch(`${origin}/generation-jobs/${created.id}`, { headers })).json();
  }
  assert.equal(job.status, "done");
  assert.ok(job.siteId);
  server.close();
});

test("login sets HttpOnly SameSite=Strict cookie with uniform 401 on wrong/unknown creds", async () => {
  const { server, origin } = listen(createApp());
  const { status, body, setCookie, cookie } = await login(origin);
  assert.equal(status, 200);
  assert.equal(body.token, undefined);
  assert.match(cookie, /^autosite_session=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);

  const wrong = await login(origin, { email: "owner@autosite.test", password: "wrong" });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } });

  const unknown = await login(origin, { email: "nobody@example.test", password: "demo" });
  assert.equal(unknown.status, 401);
  assert.deepEqual(unknown.body, { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } });
  server.close();
});

test("foreign Origin rejected, invalid x-request-id regenerated, and 413 handled cleanly", async () => {
  const { server, origin } = listen(createApp());
  const blocked = await fetch(`${origin}/generation-jobs`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://evil.example" },
    body: JSON.stringify({ prompt: "x" }),
  });
  assert.equal(blocked.status, 403);

  const reqIdRes = await fetch(`${origin}/health`, { headers: { "x-request-id": "not-a-valid-uuid-at-all" } });
  assert.match(reqIdRes.headers.get("x-request-id"), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

  const { headers } = await login(origin);
  const big = await fetch(`${origin}/generation-jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt: "x".repeat(300_000) }),
  });
  assert.equal(big.status, 413);
  assert.equal((await big.json()).error.code, "PAYLOAD_TOO_LARGE");
  server.close();
});

test("production config sets HSTS, CSP, Permissions-Policy and Secure cookie", async () => {
  const prod = loadConfig({
    NODE_ENV: "production",
    PUBLIC_ORIGIN: "https://app.example.test",
    AUTOSITE_OWNER_PASSWORD: "a-strong-password-1234",
  });
  const { server, origin } = listen(createApp(prod));
  const health = await fetch(`${origin}/health`);
  assert.equal(health.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
  assert.equal(health.headers.get("content-security-policy"), "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  const loginRes = await fetch(`${origin}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://app.example.test" },
    body: JSON.stringify({ email: "owner@autosite.test", password: "demo" }),
  });
  assert.match(loginRes.headers.get("set-cookie"), /Secure/);
  server.close();
});

test("leads, public contact form capture, workflows, and event triggers work end-to-end", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const { siteId } = await createDoneSite(origin, headers, ["home", "contact"]);

  // Create and activate lead.created workflow.
  const wfRes = await fetch(`${origin}/api/workflows`, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "Auto notify", description: "Notify on new lead", triggerType: "lead.created" }),
  });
  assert.equal(wfRes.status, 201);
  const wf = await wfRes.json();
  const actRes = await fetch(`${origin}/api/workflows/${wf.id}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ status: "Active" }),
  });
  assert.equal(actRes.status, 200);

  // Publish site and submit public contact form.
  await fetch(`${origin}/sites/${siteId}/publish`, { method: "POST", headers });
  const pubLead = await fetch(`${origin}/public/sites/${siteId}/leads`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Visitor Jane", email: "jane@visitor.test", message: "Hi!" }),
  });
  assert.equal(pubLead.status, 201);

  // Verify lead saved AND workflow triggered!
  const leads = await (await fetch(`${origin}/api/leads`, { headers })).json();
  assert.equal(leads.total, 1);
  assert.equal(leads.items[0].email, "jane@visitor.test");
  assert.equal(leads.items[0].source, "form");

  const wfs = await (await fetch(`${origin}/api/workflows`, { headers })).json();
  assert.equal(wfs[0].runs, 1);

  // Manual run increments again.
  const ran = await (await fetch(`${origin}/api/workflows/${wf.id}/run`, { method: "POST", headers })).json();
  assert.equal(ran.runs, 2);

  // Dashboard summary reflects real counts.
  const summary = await (await fetch(`${origin}/api/dashboard/summary`, { headers })).json();
  assert.equal(summary.leads, 1);
  assert.equal(summary.activeWorkflows, 1);
  server.close();
});

test("styled published site serves CSS, multi-page routes, sitemap.xml, and robots.txt", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const { siteId } = await createDoneSite(origin, headers, ["home", "about", "contact"]);
  assert.equal((await fetch(`${origin}/published/${siteId}`)).status, 404);

  await fetch(`${origin}/sites/${siteId}/publish`, { method: "POST", headers });
  const home = await fetch(`${origin}/published/${siteId}`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get("content-security-policy"), /style-src 'self'/);
  const html = await home.text();
  assert.match(html, /styles\.css/);
  assert.match(html, /\/published\/.*\/about/);
  assert.match(html, /<meta name="description"/i);

  const about = await fetch(`${origin}/published/${siteId}/about`);
  assert.equal(about.status, 200);

  const css = await fetch(`${origin}/published/${siteId}/styles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get("content-type"), /text\/css/);

  const sitemap = await fetch(`${origin}/published/${siteId}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  assert.match(await sitemap.text(), /<urlset/);

  const robots = await fetch(`${origin}/published/${siteId}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(await robots.text(), /Sitemap:/);
  server.close();
});

test("SEO keywords persist per site and prevent duplicates; GET report is read-only", async () => {
  const { db } = await import("../db.js");
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const { siteId } = await createDoneSite(origin, headers);

  const before = await (await fetch(`${origin}/sites/${siteId}/seo/report`, { headers })).json();
  assert.ok(before.issues.some((i) => i.key === "altTextMissing"));
  assert.equal(db.prepare("SELECT COUNT(*) c FROM seo_reports WHERE site_id=?").get(siteId).c, 0);

  const kw = await fetch(`${origin}/sites/${siteId}/seo/keywords`, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "bakery lahore" }),
  });
  assert.equal(kw.status, 201);
  const kwBody = await kw.json();

  const dup = await fetch(`${origin}/sites/${siteId}/seo/keywords`, {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "bakery lahore" }),
  });
  assert.equal(dup.status, 409);

  const list = await (await fetch(`${origin}/sites/${siteId}/seo/keywords`, { headers })).json();
  assert.equal(list.length, 1);

  const del = await fetch(`${origin}/sites/${siteId}/seo/keywords/${kwBody.id}`, { method: "DELETE", headers });
  assert.equal(del.status, 200);
  server.close();
});

test("page save validates strictly, creates versions, restores, and simultaneous jobs do not collide", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const [a, b] = await Promise.all([createDoneSite(origin, headers), createDoneSite(origin, headers)]);
  assert.notEqual(a.siteId, b.siteId);

  assert.equal((await fetch(`${origin}/sites/${a.siteId}/pages/${a.pageId}`, { method: "PUT", headers, body: JSON.stringify({ sections: [null] }) })).status, 400);
  assert.equal((await fetch(`${origin}/sites/${a.siteId}/pages/${a.pageId}`, { method: "PUT", headers, body: JSON.stringify({ themeColor: "red;bad" }) })).status, 400);
  assert.equal((await fetch(`${origin}/sites/${a.siteId}/pages/${a.pageId}/restore/abc`, { method: "POST", headers })).status, 400);

  const updated = await fetch(`${origin}/sites/${a.siteId}/pages/${a.pageId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ title: "Changed", sections: [], seo: { title: "Changed", description: "Changed", keywords: "" } }),
  });
  assert.equal(updated.status, 200);
  const restored = await (await fetch(`${origin}/sites/${a.siteId}/pages/${a.pageId}/restore/1`, { method: "POST", headers })).json();
  assert.equal(restored.title, "Bakery site");
  server.close();
});

test("cross-workspace isolation covers sites, pages, versions, SEO, leads, and workflows", async () => {
  const { db } = await import("../db.js");
  db.prepare("INSERT OR IGNORE INTO workspaces (id,name) VALUES ('ws_2','Other')").run();
  db.prepare("INSERT INTO sites (id,workspace_id,name,description,status,theme_color,published) VALUES ('site_ws2','ws_2','Other site','secret','draft','#000',0)").run();
  db.prepare("INSERT INTO pages (id,site_id,workspace_id,slug,title,theme_color,sections_json,seo_json) VALUES ('page_ws2','site_ws2','ws_2','home','Secret page','#000','[]','{\"altTextMissing\":true}')").run();
  db.prepare("INSERT INTO page_versions (id,page_id,workspace_id,version,content_json,created_at) VALUES ('version_ws2','page_ws2','ws_2',1,'{\"title\":\"Secret original\"}','2026-01-01T00:00:00Z')").run();
  db.prepare("INSERT INTO leads (id,workspace_id,name,email,status,created_at) VALUES ('lead_ws2','ws_2','Secret Lead','s@ws2.test','New','2026-01-01T00:00:00Z')").run();
  db.prepare("INSERT INTO workflows (id,workspace_id,name,description,status,runs,created_at) VALUES ('wf_ws2','ws_2','Secret WF','x','Active',0,'2026-01-01T00:00:00Z')").run();

  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  for (const [url, options] of [
    [`${origin}/sites/site_ws2/pages/page_ws2`, { headers }],
    [`${origin}/sites/site_ws2/pages/page_ws2`, { method: "PUT", headers, body: JSON.stringify({ title: "Hacked" }) }],
    [`${origin}/pages/page_ws2/versions`, { headers }],
    [`${origin}/sites/site_ws2/pages/page_ws2/restore/1`, { method: "POST", headers }],
    [`${origin}/sites/site_ws2/publish`, { method: "POST", headers }],
    [`${origin}/sites/site_ws2/seo/report`, { headers }],
    [`${origin}/sites/site_ws2/seo/fix-all`, { method: "POST", headers }],
    [`${origin}/sites/site_ws2/seo/keywords`, { headers }],
    [`${origin}/api/leads/lead_ws2`, { method: "DELETE", headers }],
    [`${origin}/api/workflows/wf_ws2`, { method: "DELETE", headers }],
    [`${origin}/api/workflows/wf_ws2/run`, { method: "POST", headers }],
  ]) {
    const res = await fetch(url, options);
    assert.equal(res.status, 404, `${options.method || "GET"} ${url}`);
  }
  assert.deepEqual(await (await fetch(`${origin}/api/sites`, { headers })).json(), []);
  assert.equal((await (await fetch(`${origin}/api/leads`, { headers })).json()).total, 0);
  assert.deepEqual(await (await fetch(`${origin}/api/workflows`, { headers })).json(), []);
  server.close();
});

test("bounded rate limiter enforces max, isBlocked peek, resetKey, and caps stored keys", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2, maxKeys: 3 });
  assert.equal(limiter.isBlocked("a").blocked, false);
  assert.equal(limiter.check("a").allowed, true);
  assert.equal(limiter.isBlocked("a").blocked, false);
  assert.equal(limiter.check("a").allowed, true);
  assert.equal(limiter.isBlocked("a").blocked, true);
  assert.equal(limiter.check("a").allowed, false);
  limiter.resetKey("a");
  assert.equal(limiter.isBlocked("a").blocked, false);
  limiter.check("b");
  limiter.check("c");
  limiter.check("d");
  assert.equal(limiter.size(), 3);
});
