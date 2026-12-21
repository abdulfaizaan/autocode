import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

const scryptAsync = promisify(scrypt);
const SCRYPT_KEY_LEN = 64;
const MAX_PASSWORD_LEN = 1024;

let dbPath = config.dbPath;
export let db;

const MIGRATIONS = [
  {
    version: 1,
    up(conn) {
      conn.exec(`
        CREATE TABLE IF NOT EXISTS workspaces (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          workspace_id TEXT NOT NULL,
          password_hash TEXT,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS sites (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT,
          status TEXT,
          theme_color TEXT,
          published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
          published_at TEXT,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS pages (
          id TEXT PRIMARY KEY,
          site_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          slug TEXT,
          title TEXT,
          theme_color TEXT,
          sections_json TEXT,
          seo_json TEXT,
          FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS page_versions (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL,
          workspace_id TEXT NOT NULL,
          version INTEGER NOT NULL CHECK (version >= 1),
          content_json TEXT NOT NULL,
          created_at TEXT,
          FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS generation_jobs (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          status TEXT,
          step INTEGER NOT NULL DEFAULT 0 CHECK (step >= 0),
          total_steps INTEGER NOT NULL DEFAULT 9 CHECK (total_steps >= 1),
          prompt TEXT,
          pages_json TEXT,
          add_ons_json TEXT,
          site_id TEXT,
          page_id TEXT,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS seo_reports (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          site_id TEXT NOT NULL,
          score INTEGER NOT NULL DEFAULT 0 CHECK (score >= 0 AND score <= 100),
          issues_json TEXT,
          created_at TEXT,
          FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS events (
          id TEXT PRIMARY KEY,
          type TEXT,
          workspace_id TEXT NOT NULL,
          site_id TEXT,
          created_at TEXT,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
        );
      `);
    },
  },
  {
    version: 2,
    up(conn) {
      const cols = conn.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
      if (!cols.includes("password_hash")) {
        conn.exec("ALTER TABLE users ADD COLUMN password_hash TEXT");
      }
      // Deduplicate legacy duplicate emails/versions safely before creating unique indexes.
      conn.exec(`
        DELETE FROM users WHERE rowid NOT IN (SELECT MIN(rowid) FROM users GROUP BY email);
        DELETE FROM page_versions WHERE rowid NOT IN (SELECT MIN(rowid) FROM page_versions GROUP BY page_id, version);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_versions_page_num ON page_versions(page_id, version);
        CREATE INDEX IF NOT EXISTS idx_sites_ws ON sites(workspace_id);
        CREATE INDEX IF NOT EXISTS idx_pages_site_ws ON pages(site_id, workspace_id);
        CREATE INDEX IF NOT EXISTS idx_versions_page_ws ON page_versions(page_id, workspace_id);
        CREATE INDEX IF NOT EXISTS idx_jobs_ws ON generation_jobs(workspace_id);
        CREATE INDEX IF NOT EXISTS idx_reports_site_ws ON seo_reports(site_id, workspace_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
        CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
        CREATE INDEX IF NOT EXISTS idx_events_ws ON events(workspace_id);
      `);
    },
  },
  {
    version: 3,
    up(conn) {
      // Identity roles, timestamps, and real backend persistence for Leads, Workflows, and SEO Keywords.
      const userCols = conn.prepare("PRAGMA table_info(users)").all().map((c) => c.name);
      if (!userCols.includes("role")) conn.exec("ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'owner'");
      if (!userCols.includes("created_at")) conn.exec("ALTER TABLE users ADD COLUMN created_at TEXT");

      const wsCols = conn.prepare("PRAGMA table_info(workspaces)").all().map((c) => c.name);
      if (!wsCols.includes("created_at")) conn.exec("ALTER TABLE workspaces ADD COLUMN created_at TEXT");

      conn.exec(`
        CREATE TABLE IF NOT EXISTS leads (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          site_id TEXT,
          name TEXT NOT NULL,
          email TEXT NOT NULL,
          phone TEXT DEFAULT '',
          company TEXT DEFAULT '',
          message TEXT DEFAULT '',
          source TEXT NOT NULL DEFAULT 'manual',
          status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'Qualified', 'Converted')),
          created_at TEXT NOT NULL,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
          FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE SET NULL
        );
        CREATE TABLE IF NOT EXISTS workflows (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT 'Custom',
          trigger_type TEXT NOT NULL DEFAULT 'manual',
          status TEXT NOT NULL DEFAULT 'Paused' CHECK (status IN ('Active', 'Paused')),
          runs INTEGER NOT NULL DEFAULT 0 CHECK (runs >= 0),
          last_run_at TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS seo_keywords (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL,
          site_id TEXT NOT NULL,
          name TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Tracked',
          created_at TEXT NOT NULL,
          FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
          FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_seo_keywords_unique ON seo_keywords(site_id, name);
        CREATE INDEX IF NOT EXISTS idx_leads_ws ON leads(workspace_id);
        CREATE INDEX IF NOT EXISTS idx_leads_site_ws ON leads(site_id, workspace_id);
        CREATE INDEX IF NOT EXISTS idx_workflows_ws ON workflows(workspace_id);
        CREATE INDEX IF NOT EXISTS idx_seo_keywords_site_ws ON seo_keywords(site_id, workspace_id);
        CREATE INDEX IF NOT EXISTS idx_jobs_status ON generation_jobs(status);
      `);
    },
  },
  {
    version: 4,
    up(conn) {
      const jobCols = conn.prepare("PRAGMA table_info(generation_jobs)").all().map((c) => c.name);
      if (!jobCols.includes("error_message")) {
        conn.exec("ALTER TABLE generation_jobs ADD COLUMN error_message TEXT");
      }
    },
  },
];

function runMigrations(conn) {
  conn.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  conn.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);");
  const applied = new Set(conn.prepare("SELECT version FROM schema_migrations").all().map((r) => r.version));
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    conn.exec("BEGIN IMMEDIATE");
    try {
      migration.up(conn);
      conn.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)").run(migration.version, nowIso());
      conn.exec("COMMIT");
    } catch (error) {
      try { conn.exec("ROLLBACK"); } catch {}
      throw error;
    }
  }
}

function seedOwner(conn) {
  const seed = conn.prepare("SELECT 1 FROM workspaces WHERE id=?").get("ws_1");
  if (!seed) {
    const ts = nowIso();
    conn.prepare("INSERT INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("ws_1", "Demo Studio", ts);
    conn.prepare("INSERT INTO users (id,email,workspace_id,password_hash,role,created_at) VALUES (?,?,?,?,?,?)")
      .run("u_1", "owner@autosite.test", "ws_1", hashPassword(config.ownerPassword), "owner", ts);
  }
  const demo = conn.prepare("SELECT id, password_hash FROM users WHERE email=?").get("owner@autosite.test");
  if (demo && !demo.password_hash) {
    conn.prepare("UPDATE users SET password_hash=? WHERE id=?").run(hashPassword(config.ownerPassword), demo.id);
  }
}

export function withTransaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch {}
    throw error;
  }
}

export function hashPassword(password) {
  const normalized = String(password).slice(0, MAX_PASSWORD_LEN);
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(normalized, salt, SCRYPT_KEY_LEN).toString("hex");
  return `${salt}:${hash}`;
}

export async function hashPasswordAsync(password) {
  const normalized = String(password).slice(0, MAX_PASSWORD_LEN);
  const salt = randomBytes(16).toString("hex");
  const hash = (await scryptAsync(normalized, salt, SCRYPT_KEY_LEN)).toString("hex");
  return `${salt}:${hash}`;
}

export async function verifyPasswordAsync(password, stored) {
  if (typeof password !== "string" || password.length > MAX_PASSWORD_LEN) return false;
  if (!stored || typeof stored !== "string" || !stored.includes(":")) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const actual = Buffer.from(hash, "hex");
  const expected = await scryptAsync(password, salt, SCRYPT_KEY_LEN);
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

// Precomputed dummy hash so login always runs scrypt even for unknown emails.
export const DUMMY_PASSWORD_HASH = hashPassword(randomBytes(16).toString("hex"));

export function createSessionToken() { return randomBytes(32).toString("hex"); }
export function hashToken(token) { return createHash("sha256").update(String(token)).digest("hex"); }

export function pruneExpiredSessions() {
  if (!db) return 0;
  return db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(nowIso()).changes || 0;
}

export function checkDbHealth() {
  try {
    db.prepare("SELECT 1 AS ok").get();
    return true;
  } catch {
    return false;
  }
}

export function closeDb() {
  if (!db) return;
  try { db.close(); } catch {}
  db = undefined;
}

export function openDb(pathname = dbPath) {
  dbPath = pathname;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  closeDb();
  db = new DatabaseSync(dbPath);
  runMigrations(db);
  seedOwner(db);
  return db;
}

export function resetDb() {
  withTransaction(() => {
    db.exec(`
      DELETE FROM seo_keywords;
      DELETE FROM workflows;
      DELETE FROM leads;
      DELETE FROM sessions;
      DELETE FROM events;
      DELETE FROM seo_reports;
      DELETE FROM page_versions;
      DELETE FROM generation_jobs;
      DELETE FROM pages;
      DELETE FROM sites;
      DELETE FROM users;
      DELETE FROM workspaces;
    `);
    const ts = nowIso();
    db.prepare("INSERT INTO workspaces (id,name,created_at) VALUES (?,?,?)").run("ws_1", "Demo Studio", ts);
    db.prepare("INSERT INTO users (id,email,workspace_id,password_hash,role,created_at) VALUES (?,?,?,?,?,?)")
      .run("u_1", "owner@autosite.test", "ws_1", hashPassword(config.ownerPassword), "owner", ts);
  });
}

openDb();

export function nowIso() { return new Date().toISOString(); }
export function uid(prefix) { return `${prefix}_${randomUUID()}`; }
export function parseJson(value, fallback) { try { return JSON.parse(value ?? ""); } catch { return fallback; } }
