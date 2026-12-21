// autosite-api/config.js
import path from "node:path";
import { fileURLToPath } from "node:url";

const defaultDbPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "data", "autosite.db");

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || "development";
  const isProduction = nodeEnv === "production";
  const errors = [];

  const port = Number(env.PORT || "4000");
  if (!Number.isInteger(port) || port <= 0) errors.push("PORT must be a positive integer");

  const publicOrigin = env.PUBLIC_ORIGIN || "http://localhost:5173";
  if (isProduction) {
    if (!env.PUBLIC_ORIGIN) errors.push("PUBLIC_ORIGIN is required in production");
    else if (!/^https:\/\/[^\s/]+$/.test(publicOrigin)) errors.push("PUBLIC_ORIGIN must be an https origin without path in production");
  }

  const ownerPassword = env.AUTOSITE_OWNER_PASSWORD || "demo";
  if (isProduction) {
    if (!env.AUTOSITE_OWNER_PASSWORD) errors.push("AUTOSITE_OWNER_PASSWORD is required in production");
    else if (ownerPassword.length < 16 || ownerPassword === "demo") errors.push("AUTOSITE_OWNER_PASSWORD must be at least 16 characters and not 'demo'");
  }

  if (errors.length) throw new Error(`Invalid configuration:\n- ${errors.join("\n- ")}`);

  return Object.freeze({
    nodeEnv,
    isProduction,
    port,
    dbPath: env.AUTOSITE_DB_PATH || defaultDbPath,
    publicOrigin,
    ownerPassword,
    secureCookies: isProduction,
    sessionMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
  });
}

export const config = loadConfig();
