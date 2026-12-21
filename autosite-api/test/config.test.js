// autosite-api/test/config.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../config.js";

const prodEnv = (overrides = {}) => ({
  NODE_ENV: "production",
  PUBLIC_ORIGIN: "https://app.example.test",
  AUTOSITE_OWNER_PASSWORD: "a-strong-password-1234",
  ...overrides,
});

test("dev config uses safe localhost defaults", () => {
  const config = loadConfig({ NODE_ENV: "test" });
  assert.equal(config.isProduction, false);
  assert.equal(config.secureCookies, false);
  assert.equal(config.publicOrigin, "http://localhost:5173");
  assert.equal(config.ownerPassword, "demo");
  assert.equal(config.sessionMaxAgeMs, 604800000);
});

test("production config rejects missing origin, http origin, and weak password", () => {
  assert.throws(() => loadConfig(prodEnv({ PUBLIC_ORIGIN: undefined })), /PUBLIC_ORIGIN is required/);
  assert.throws(() => loadConfig(prodEnv({ PUBLIC_ORIGIN: "http://app.example.test" })), /must be an https origin/);
  assert.throws(() => loadConfig(prodEnv({ AUTOSITE_OWNER_PASSWORD: "demo" })), /at least 16 characters/);
  assert.throws(() => loadConfig(prodEnv({ PORT: "0" })), /PORT must be a positive integer/);
});

test("valid production config enables secure cookies", () => {
  const config = loadConfig(prodEnv());
  assert.equal(config.isProduction, true);
  assert.equal(config.secureCookies, true);
  assert.equal(config.publicOrigin, "https://app.example.test");
});
