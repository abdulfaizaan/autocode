import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.js";

const app = createApp();
const base = "http://127.0.0.1:0";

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
