import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/** Gedeelde helpers voor de SQLite-backup- en restore-scripts. */
export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Lees KEY=WAARDE-regels uit een .env-bestand zonder bestaande env-variabelen te overschrijven. */
export function loadDotEnv(filePath = path.join(ROOT_DIR, ".env")) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const withoutExport = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = withoutExport.indexOf("=");
    if (eq < 1) continue;
    const key = withoutExport.slice(0, eq).trim();
    let value = withoutExport.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/** Lees `--naam waarde` uit argv. */
export function getArg(argv, name) {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) return undefined;
  return value;
}

/** Zet een relatief pad om naar een pad vanaf de projectroot. */
export function resolveFromRoot(value) {
  if (!value) return undefined;
  return path.isAbsolute(value) ? value : path.resolve(ROOT_DIR, value);
}

/** Laad better-sqlite3 vanuit de server-workspace (pnpm strict node_modules). */
export function loadBetterSqlite3() {
  const serverRequire = createRequire(path.join(ROOT_DIR, "apps", "server", "package.json"));
  return serverRequire("better-sqlite3");
}

/** UTC-stempel voor bestandsnamen: YYYYMMDD-HHmmss. */
export function stampUtc(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

/** Controleer een SQLite-bestand met PRAGMA integrity_check. */
export function checkIntegrity(Database, filePath) {
  const db = new Database(filePath, { readonly: true, fileMustExist: true });
  try {
    const rows = db.pragma("integrity_check");
    const messages = rows.map((row) => String(row.integrity_check ?? Object.values(row)[0] ?? ""));
    return { ok: messages.length === 1 && messages[0] === "ok", messages };
  } finally {
    db.close();
  }
}
