import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), "data", "store.json");

export function readStore() {
  return JSON.parse(readFileSync(file, "utf8"));
}

export function writeStore(data) {
  // ponytail: single-process JSON store only; upgrade to Postgres when concurrent writers or durability are required.
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

export function scoped(collection, workspaceId) {
  return readStore()[collection].filter((item) => item.workspaceId === workspaceId);
}
