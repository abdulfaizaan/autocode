import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.js";
import { readStore, writeStore } from "../store.js";

const app = createApp();
const base = "http://127.0.0.1:0";
const emptyStore = () => ({
  workspaces: [{ id: "ws_1", name: "Demo Studio" }],
  users: [{ id: "u_1", email: "owner@autosite.test", workspaceId: "ws_1" }],
  sites: [],
  pages: [],
  pageVersions: [],
  generationJobs: [],
  seoReports: [],
  events: [],
});

beforeEach(() => writeStore(emptyStore()));
after(() => writeStore(emptyStore()));

test("protected dashboard rejects missing token", async () => {
  const server = app.listen(0);
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/api/dashboard/summary`);
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), {
    error: { code: "UNAUTHORIZED", message: "Bearer token required" },
  });
  server.close();
});

test("login returns workspace token", async () => {
  const server = app.listen(0);
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "owner@autosite.test", password: "demo" }),
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.token, "demo-token-workspace-1");
  assert.equal(body.workspace.id, "ws_1");
  server.close();
});

test("generation job advances nine steps and creates a site", async () => {
  const server = createApp().listen(0);
  const port = server.address().port;
  const headers = { "content-type": "application/json", authorization: "Bearer demo-token-workspace-1" };

  const created = await fetch(`http://127.0.0.1:${port}/generation-jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt: "A modern bakery in Lahore", pages: ["home", "about", "contact"], addOns: [] }),
  });
  const job = await created.json();
  assert.equal(created.status, 201);
  assert.equal(job.totalSteps, 9);

  let latest = job;
  while (latest.status !== "done") {
    const polled = await fetch(`http://127.0.0.1:${port}/generation-jobs/${job.id}`, { headers });
    latest = await polled.json();
  }

  assert.equal(latest.step, 9);
  assert.equal(latest.status, "done");
  assert.ok(latest.siteId);
  server.close();
});

async function createDoneSite(port) {
  const headers = { "content-type": "application/json", authorization: "Bearer demo-token-workspace-1" };
  const created = await fetch(`http://127.0.0.1:${port}/generation-jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt: "Bakery site", pages: ["home"], addOns: [] }),
  });
  let job = await created.json();
  while (job.status !== "done") {
    job = await (await fetch(`http://127.0.0.1:${port}/generation-jobs/${job.id}`, { headers })).json();
  }
  return { headers, siteId: job.siteId, pageId: job.pageId };
}

test("page save creates a version and restore returns old content", async () => {
  const server = createApp().listen(0);
  const port = server.address().port;
  const { headers, siteId, pageId } = await createDoneSite(port);

  const updated = await fetch(`http://127.0.0.1:${port}/sites/${siteId}/pages/${pageId}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ title: "Changed", sections: [], seo: { title: "Changed", description: "Changed", keywords: "" } }),
  });
  assert.equal(updated.status, 200);

  const versions = await (await fetch(`http://127.0.0.1:${port}/pages/${pageId}/versions`, { headers })).json();
  assert.ok(versions.length >= 1);
  assert.equal(versions.find((item) => item.version === 1)?.content.title, "Bakery site");

  const restored = await (await fetch(`http://127.0.0.1:${port}/sites/${siteId}/pages/${pageId}/restore/1`, { method: "POST", headers })).json();
  assert.equal(restored.title, "Bakery site");

  const versionsAfterRestore = await (await fetch(`http://127.0.0.1:${port}/pages/${pageId}/versions`, { headers })).json();
  assert.ok(versionsAfterRestore.length >= 2);
  server.close();
});

test("publish creates static HTML", async () => {
  const server = createApp().listen(0);
  const port = server.address().port;
  const { headers, siteId } = await createDoneSite(port);

  const published = await (await fetch(`http://127.0.0.1:${port}/sites/${siteId}/publish`, { method: "POST", headers })).json();
  assert.equal(published.published, true);

  const html = await (await fetch(`http://127.0.0.1:${port}/published/${siteId}`, { headers })).text();
  assert.match(html, /<!doctype html>/i);
  assert.match(html, /Bakery site/);
  server.close();
});

test("SEO report lists issues and fix-all resolves them", async () => {
  const server = createApp().listen(0);
  const port = server.address().port;
  const { headers, siteId, pageId } = await createDoneSite(port);

  const before = await (await fetch(`http://127.0.0.1:${port}/sites/${siteId}/seo/report`, { headers })).json();
  assert.ok(before.issues.some((issue) => issue.key === "altTextMissing"));

  const fixed = await (await fetch(`http://127.0.0.1:${port}/sites/${siteId}/seo/fix-all`, { method: "POST", headers })).json();
  assert.equal(fixed.score, 100);
  assert.equal(fixed.issues.length, 0);

  const page = await (await fetch(`http://127.0.0.1:${port}/sites/${siteId}/pages/${pageId}`, { headers })).json();
  assert.equal(page.seo.altTextMissing, false);
  server.close();
});

test("protected routes reject an invalid token", async () => {
  const server = createApp().listen(0);
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/api/dashboard/summary`, {
    headers: { authorization: "Bearer wrong-token" },
  });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), {
    error: { code: "INVALID_TOKEN", message: "Invalid bearer token" },
  });
  server.close();
});

test("valid token cannot read or mutate another workspace", async () => {
  const store = emptyStore();
  store.workspaces.push({ id: "ws_2", name: "Other Studio" });
  store.sites.push({ id: "site_ws2", name: "Other site", description: "secret", status: "Draft", published: false, pages: [], workspaceId: "ws_2" });
  store.pages.push({ id: "page_ws2", siteId: "site_ws2", title: "Secret page", sections: [], seo: { altTextMissing: true }, workspaceId: "ws_2" });
  store.pageVersions.push({ id: "version_ws2", pageId: "page_ws2", version: 1, content: { title: "Secret original" }, createdAt: new Date().toISOString(), workspaceId: "ws_2" });
  store.seoReports.push({ id: "seo_ws2", siteId: "site_ws2", score: 0, issues: [], createdAt: new Date().toISOString(), workspaceId: "ws_2" });
  writeStore(store);

  const server = createApp().listen(0);
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const headers = { "content-type": "application/json", authorization: "Bearer demo-token-workspace-1" };

  const read = await fetch(`${origin}/sites/site_ws2/pages/page_ws2`, { headers });
  assert.equal(read.status, 404);
  const write = await fetch(`${origin}/sites/site_ws2/pages/page_ws2`, {
    method: "PUT", headers, body: JSON.stringify({ title: "Hacked" }),
  });
  assert.equal(write.status, 404);
  const versions = await fetch(`${origin}/pages/page_ws2/versions`, { headers });
  assert.equal(versions.status, 404);
  const restore = await fetch(`${origin}/sites/site_ws2/pages/page_ws2/restore/1`, { method: "POST", headers });
  assert.equal(restore.status, 404);
  const publish = await fetch(`${origin}/sites/site_ws2/publish`, { method: "POST", headers });
  assert.equal(publish.status, 404);
  const report = await fetch(`${origin}/sites/site_ws2/seo/report`, { headers });
  assert.equal(report.status, 404);
  const fix = await fetch(`${origin}/sites/site_ws2/seo/fix-all`, { method: "POST", headers });
  assert.equal(fix.status, 404);

  const sites = await (await fetch(`${origin}/api/sites`, { headers })).json();
  assert.deepEqual(sites, []);
  const summary = await (await fetch(`${origin}/api/dashboard/summary`, { headers })).json();
  assert.equal(summary.websites, 0);
  assert.deepEqual(summary.events, []);

  const after = readStore();
  assert.equal(after.sites[0].published, false);
  assert.equal(after.pages[0].title, "Secret page");
  assert.equal(after.seoReports.length, 1);
  server.close();
});

test("SEO report reads keep one report per site and dashboard score current", async (t) => {
  const server = createApp().listen(0);
  t.after(() => server.close());
  const port = server.address().port;
  const origin = `http://127.0.0.1:${port}`;
  const { headers, siteId } = await createDoneSite(port);

  const reportPath = `${origin}/sites/${siteId}/seo/report`;
  const first = await (await fetch(reportPath, { headers })).json();
  const second = await (await fetch(reportPath, { headers })).json();
  assert.equal(first.siteId, siteId);
  assert.equal(second.siteId, siteId);
  assert.equal(readStore().seoReports.length, 1);

  const fixed = await (await fetch(`${origin}/sites/${siteId}/seo/fix-all`, { method: "POST", headers })).json();
  assert.equal(fixed.score, 100);
  assert.equal(readStore().seoReports.length, 1);

  const summary = await (await fetch(`${origin}/api/dashboard/summary`, { headers })).json();
  assert.equal(summary.seoScore, 100);
});
