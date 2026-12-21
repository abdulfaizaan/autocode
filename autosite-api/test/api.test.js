import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "autosite-test-"));
process.env.AUTOSITE_DB_PATH = path.join(tmp, "test.db");

const { createApp } = await import("../server.js");
const { resetDb } = await import("../store.js");

function listen(app) {
  const server = app.listen(0);
  const port = server.address().port;
  return { server, origin: `http://127.0.0.1:${port}` };
}

async function login(origin, creds = { email: "owner@autosite.test", password: "demo" }) {
  const res = await fetch(`${origin}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(creds) });
  const body = await res.json();
  return { status: res.status, body, headers: { "content-type": "application/json", authorization: `Bearer ${body.token}` } };
}

beforeEach(() => resetDb());
after(() => resetDb());

test("protected dashboard rejects missing token", async () => {
  const { server, origin } = listen(createApp());
  const res = await fetch(`${origin}/api/dashboard/summary`);
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: { code: "UNAUTHORIZED", message: "Session required" } });
  server.close();
});

test("error contract defines every code this suite asserts", async () => {
  const { ERRORS } = await import("../contracts.js");
  assert.equal(ERRORS.INVALID_CREDENTIALS, "Invalid email or password");
  assert.equal(ERRORS.FORBIDDEN, "Origin not allowed");
  assert.equal(ERRORS.RATE_LIMITED, "Too many requests");
  assert.equal(ERRORS.INTERNAL, "Internal server error");
});

test("login returns workspace token", async () => {
  const { server, origin } = listen(createApp());
  const { status, body } = await login(origin);
  assert.equal(status, 200);
  assert.equal(typeof body.token, "string");
  assert.ok(body.token.length > 20);
  assert.equal(body.workspace.id, "ws_1");
  server.close();
});

test("login rejects wrong password", async () => {
  const { server, origin } = listen(createApp());
  const { status } = await login(origin, { email: "owner@autosite.test", password: "wrong" });
  assert.equal(status, 401);
  server.close();
});

test("me returns authenticated workspace", async () => {
  const { server, origin } = listen(createApp());
  const { status, headers } = await login(origin);
  assert.equal(status, 200);
  const res = await fetch(`${origin}/auth/me`, { headers });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.workspaceId, "ws_1");
  server.close();
});

test("logout invalidates session", async () => {
  const { server, origin } = listen(createApp());
  const { body, headers } = await login(origin);
  const out = await fetch(`${origin}/auth/logout`, { method: "POST", headers: { authorization: `Bearer ${body.token}` } });
  assert.equal(out.status, 200);
  const res = await fetch(`${origin}/api/dashboard/summary`, { headers });
  assert.equal(res.status, 401);
  server.close();
});

test("generation job advances nine steps and creates a site", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const created = await fetch(`${origin}/generation-jobs`, { method: "POST", headers, body: JSON.stringify({ prompt: "A modern bakery in Lahore", pages: ["home", "about", "contact"], addOns: [] }) });
  const job = await created.json();
  assert.equal(created.status, 201);
  assert.equal(job.totalSteps, 9);
  const before = await (await fetch(`${origin}/generation-jobs/${job.id}`, { headers })).json();
  assert.equal(before.step, 0); // GET is read-only
  let latest = job;
  while (latest.status !== "done") {
    latest = await (await fetch(`${origin}/generation-jobs/${job.id}/advance`, { method: "POST", headers })).json();
  }
  // GET is read-only
  const read = await (await fetch(`${origin}/generation-jobs/${job.id}`, { headers })).json();
  assert.equal(read.status, "done");
  assert.equal(read.step, 9);
  assert.equal(latest.step, 9);
  assert.equal(latest.status, "done");
  assert.ok(latest.siteId);
  server.close();
});

async function createDoneSite(origin, headers) {
  const created = await fetch(`${origin}/generation-jobs`, { method: "POST", headers, body: JSON.stringify({ prompt: "Bakery site", pages: ["home"], addOns: [] }) });
  let job = await created.json();
  while (job.status !== "done") job = await (await fetch(`${origin}/generation-jobs/${job.id}/advance`, { method: "POST", headers })).json();
  return { siteId: job.siteId, pageId: job.pageId };
}

test("page save creates a version and restore returns old content", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const { siteId, pageId } = await createDoneSite(origin, headers);
  const updated = await fetch(`${origin}/sites/${siteId}/pages/${pageId}`, { method: "PUT", headers, body: JSON.stringify({ title: "Changed", sections: [], seo: { title: "Changed", description: "Changed", keywords: "" } }) });
  assert.equal(updated.status, 200);
  const versions = await (await fetch(`${origin}/pages/${pageId}/versions`, { headers })).json();
  assert.ok(versions.length >= 1);
  assert.equal(versions.find((item) => item.version === 1)?.content.title, "Bakery site");
  const restored = await (await fetch(`${origin}/sites/${siteId}/pages/${pageId}/restore/1`, { method: "POST", headers })).json();
  assert.equal(restored.title, "Bakery site");
  const versionsAfterRestore = await (await fetch(`${origin}/pages/${pageId}/versions`, { headers })).json();
  assert.ok(versionsAfterRestore.length >= 2);
  server.close();
});

test("publish creates static HTML and unpublished site is not public", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const { siteId } = await createDoneSite(origin, headers);
  const before = await fetch(`${origin}/published/${siteId}`);
  assert.equal(before.status, 404);
  const published = await (await fetch(`${origin}/sites/${siteId}/publish`, { method: "POST", headers })).json();
  assert.equal(published.published, true);
  const html = await (await fetch(`${origin}/published/${siteId}`)).text();
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /Bakery site/);
  server.close();
});

test("SEO report lists issues and fix-all resolves them", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const { siteId, pageId } = await createDoneSite(origin, headers);
  const before = await (await fetch(`${origin}/sites/${siteId}/seo/report`, { headers })).json();
  assert.ok(before.issues.some((issue) => issue.key === "altTextMissing"));
  const fixed = await (await fetch(`${origin}/sites/${siteId}/seo/fix-all`, { method: "POST", headers })).json();
  assert.equal(fixed.score, 100);
  assert.equal(fixed.issues.length, 0);
  const page = await (await fetch(`${origin}/sites/${siteId}/pages/${pageId}`, { headers })).json();
  assert.equal(page.seo.altTextMissing, false);
  server.close();
});

test("protected routes reject an invalid token", async () => {
  const { server, origin } = listen(createApp());
  const res = await fetch(`${origin}/api/dashboard/summary`, { headers: { authorization: "Bearer wrong-token" } });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: { code: "INVALID_TOKEN", message: "Invalid session" } });
  server.close();
});

test("valid token cannot read or mutate another workspace", async () => {
  const { db } = await import("../db.js");
  db.prepare("INSERT OR IGNORE INTO workspaces (id,name) VALUES ('ws_2','Other')").run();
  db.prepare("INSERT INTO sites (id,workspace_id,name,description,status,theme_color,published) VALUES ('site_ws2','ws_2','Other site','secret','draft','#000',0)").run();
  db.prepare("INSERT INTO pages (id,site_id,workspace_id,slug,title,theme_color,sections_json,seo_json) VALUES ('page_ws2','site_ws2','ws_2','home','Secret page','#000','[]','{\"altTextMissing\":true}')").run();
  db.prepare("INSERT INTO page_versions (id,page_id,workspace_id,version,content_json,created_at) VALUES ('version_ws2','page_ws2','ws_2',1,'{\"title\":\"Secret original\"}','2026-01-01T00:00:00Z')").run();
  db.prepare("INSERT INTO seo_reports (id,workspace_id,site_id,score,issues_json,created_at) VALUES ('seo_ws2','ws_2','site_ws2',0,'[]','2026-01-01T00:00:00Z')").run();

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
  ]) {
    const res = await fetch(url, options);
    assert.equal(res.status, 404, `${options.method || "GET"} ${url}`);
  }
  const sites = await (await fetch(`${origin}/api/sites`, { headers })).json();
  assert.deepEqual(sites, []);
  const summary = await (await fetch(`${origin}/api/dashboard/summary`, { headers })).json();
  assert.equal(summary.websites, 0);
  const row = db.prepare("SELECT title FROM pages WHERE id='page_ws2'").get();
  assert.equal(row.title, "Secret page");
  server.close();
});

test("site CRUD is workspace scoped", async () => {
  const { server, origin } = listen(createApp());
  const { headers } = await login(origin);
  const created = await (await fetch(`${origin}/api/sites`, { method: "POST", headers, body: JSON.stringify({ name: "My Site" }) })).json();
  assert.equal(created.name, "My Site");
  assert.ok(created.id);
  const renamed = await (await fetch(`${origin}/api/sites/${created.id}`, { method: "PATCH", headers, body: JSON.stringify({ name: "Renamed" }) })).json();
  assert.equal(renamed.name, "Renamed");
  const del = await fetch(`${origin}/api/sites/${created.id}`, { method: "DELETE", headers });
  assert.equal(del.status, 200);
  const list = await (await fetch(`${origin}/api/sites`, { headers })).json();
  assert.equal(list.length, 0);
  server.close();
});
