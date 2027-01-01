// Finds the PostgreSQL programs. Used by db.mjs and backup.ts.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const OLDEST_VERSION = 18; // uuidv7() is new in PostgreSQL 18

/** @param {string} message @returns {never} */
export function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Looks in PG_BIN, then the usual Windows folder, then PATH. @param {string} name */
export function postgresProgram(name) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const folders = process.env.PG_BIN ? [process.env.PG_BIN] : [];
  const installed = path.join(process.env.ProgramFiles ?? "", "PostgreSQL");
  if (process.platform === "win32" && existsSync(installed)) {
    const versions = readdirSync(installed).filter((v) => Number(v) >= OLDEST_VERSION).sort((a, b) => Number(b) - Number(a));
    folders.push(...versions.map((v) => path.join(installed, v, "bin")));
  }
  const found = folders.map((folder) => path.join(folder, exe)).find((file) => existsSync(file)) ?? exe;
  const version = spawnSync(found, ["--version"], { encoding: "utf8" });
  const major = Number(/(\d+)/.exec(version.stdout ?? "")?.[1]);
  if (!(major >= OLDEST_VERSION)) {
    fail(`PostgreSQL ${OLDEST_VERSION} or newer was not found. Install it, or set PG_BIN to its bin folder.`);
  }
  return found;
}
