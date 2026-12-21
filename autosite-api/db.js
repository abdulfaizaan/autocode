import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";

const dir = path.dirname(fileURLToPath(import.meta.url));
const defaultPath = path.join(dir, "data", "autosite.db");
// ponytail: single strong-password owner is a bridge until sub-project #2 adds real provisioning; remove the seed then.
let dbPath = config.dbPath;
export let db;

function schema() {
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;");
  db.exec(`
  CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL, workspace_id TEXT NOT NULL, password_hash TEXT);
  CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, workspace_id TEXT NOT NULL, expires_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sites (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT, status TEXT, theme_color TEXT, published INTEGER DEFAULT 0, published_at TEXT);
  CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, site_id TEXT NOT NULL, workspace_id TEXT NOT NULL, slug TEXT, title TEXT, theme_color TEXT, sections_json TEXT, seo_json TEXT);
  CREATE TABLE IF NOT EXISTS page_versions (id TEXT PRIMARY KEY, page_id TEXT NOT NULL, workspace_id TEXT NOT NULL, version INTEGER NOT NULL, content_json TEXT NOT NULL, created_at TEXT);
  CREATE TABLE IF NOT EXISTS generation_jobs (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, status TEXT, step INTEGER, total_steps INTEGER, prompt TEXT, pages_json TEXT, add_ons_json TEXT, site_id TEXT, page_id TEXT);
  CREATE TABLE IF NOT EXISTS seo_reports (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, site_id TEXT NOT NULL, score INTEGER, issues_json TEXT, created_at TEXT);
  CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, type TEXT, workspace_id TEXT NOT NULL, site_id TEXT, created_at TEXT);
  CREATE INDEX IF NOT EXISTS idx_sites_ws ON sites(workspace_id);
  CREATE INDEX IF NOT EXISTS idx_pages_site_ws ON pages(site_id, workspace_id);
  CREATE INDEX IF NOT EXISTS idx_versions_page_ws ON page_versions(page_id, workspace_id);
  CREATE INDEX IF NOT EXISTS idx_jobs_ws ON generation_jobs(workspace_id);
  CREATE INDEX IF NOT EXISTS idx_reports_site_ws ON seo_reports(site_id, workspace_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  `);
  try { db.exec("ALTER TABLE users ADD COLUMN password_hash TEXT"); } catch {}
  const seed = db.prepare("SELECT 1 FROM workspaces WHERE id=?").get("ws_1");
  if (!seed) {
    db.prepare("INSERT INTO workspaces (id,name) VALUES (?,?)").run("ws_1", "Demo Studio");
    db.prepare("INSERT INTO users (id,email,workspace_id,password_hash) VALUES (?,?,?,?)").run("u_1", "owner@autosite.test", "ws_1", hashPassword(config.ownerPassword));
  }
  const demo = db.prepare("SELECT id, password_hash FROM users WHERE email=?").get("owner@autosite.test");
  if (demo && !demo.password_hash) {
    db.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hashPassword(config.ownerPassword), demo.id);
  }
}

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(":")) return false;
  const [salt, hash] = stored.split(":");
  const actual = Buffer.from(hash, "hex");
  const expected = scryptSync(String(password), salt, 64);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function createSessionToken() {
  return randomBytes(32).toString("hex");
}

export function hashToken(token) {
  return createHash("sha256").update(String(token)).digest("hex");
}

export function openDb(pathname = dbPath) {
  dbPath = pathname;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  if (db) try { db.close(); } catch {}
  db = new DatabaseSync(dbPath);
  schema();
  return db;
}

export function resetDb() {
  db.exec("DELETE FROM sessions; DELETE FROM events; DELETE FROM seo_reports; DELETE FROM page_versions; DELETE FROM generation_jobs; DELETE FROM pages; DELETE FROM sites; DELETE FROM users; DELETE FROM workspaces;");
  db.prepare("INSERT INTO workspaces (id,name) VALUES (?,?)").run("ws_1", "Demo Studio");
  db.prepare("INSERT INTO users (id,email,workspace_id,password_hash) VALUES (?,?,?,?)").run("u_1", "owner@autosite.test", "ws_1", hashPassword(config.ownerPassword));
}

openDb();

export function nowIso() { return new Date().toISOString(); }
export function uid(prefix) { return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`; }
export function parseJson(value, fallback) { try { return JSON.parse(value ?? ""); } catch { return fallback; } }
