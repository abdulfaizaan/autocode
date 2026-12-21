import { test } from "node:test";
import assert from "node:assert/strict";

function installLocalStorageSpy() {
  const touched = [];
  globalThis.localStorage = {
    getItem(key) { touched.push(key); return null; },
    setItem(key) { touched.push(key); },
    removeItem(key) { touched.push(key); },
  };
  return touched;
}

test("api client uses cookies and never touches localStorage", async () => {
  const touched = installLocalStorageSpy();
  globalThis.fetch = async (path, options) => {
    assert.equal(path, "/auth/me");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.headers?.Authorization, undefined);
    assert.equal(options.headers?.authorization, undefined);
    return new Response(JSON.stringify({ userId: "u_1" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const { api } = await import("../src/lib/api.js?cookies=1");
  await api.me();
  assert.deepEqual(touched, []);
});

test("401 invokes the registered unauthorized handler", async () => {
  installLocalStorageSpy();
  globalThis.fetch = async () => new Response(
    JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Session required" } }),
    { status: 401, headers: { "content-type": "application/json" } },
  );
  const { api } = await import("../src/lib/api.js?cookies=2");
  let calls = 0;
  api.onUnauthorized(() => { calls += 1; });
  await assert.rejects(() => api.me());
  assert.equal(calls, 1);
});

test("401 on login, register, change-password, and delete account does not force session reset", async () => {
  installLocalStorageSpy();
  globalThis.fetch = async () => new Response(
    JSON.stringify({ error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } }),
    { status: 401, headers: { "content-type": "application/json" } },
  );
  const { api } = await import("../src/lib/api.js?cookies=3");
  let calls = 0;
  api.onUnauthorized(() => { calls += 1; });
  await assert.rejects(() => api.login({ email: "a@b.com", password: "bad" }));
  await assert.rejects(() => api.changePassword({ currentPassword: "bad", newPassword: "new-password-1" }));
  await assert.rejects(() => api.deleteAccount("bad"));
  assert.equal(calls, 0);
});

test("request timeout aborts slow fetches cleanly with TIMEOUT code", async () => {
  installLocalStorageSpy();
  globalThis.fetch = (_path, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener("abort", () => {
      const err = new Error("Aborted");
      err.name = "AbortError";
      reject(err);
    });
  });
  const { api } = await import("../src/lib/api.js?cookies=4");
  await assert.rejects(
    () => api.getJob("job_slow", { timeoutMs: 25 }),
    (err) => err?.code === "TIMEOUT",
  );
});
