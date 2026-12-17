#!/usr/bin/env node
/**
 * Online SQLite-backup voor Alder's Hollow.
 *
 * Gebruik:
 *   node scripts/backup-sqlite.mjs
 *   node scripts/backup-sqlite.mjs --db ./data/alders-hollow.db --out ./backups --retention-days 14
 *
 * Instellingen komen uit .env (DB_PATH, BACKUP_DIR, BACKUP_RETENTION_DAYS) of env-variabelen.
 * De backup gebruikt better-sqlite3's online backup-API en controleert daarna PRAGMA integrity_check.
 */
import fs from "node:fs";
import path from "node:path";
import {
  ROOT_DIR,
  checkIntegrity,
  getArg,
  loadBetterSqlite3,
  loadDotEnv,
  resolveFromRoot,
  stampUtc,
} from "./sqlite-common.mjs";

function parseRetention(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

async function main() {
  loadDotEnv();
  const args = process.argv.slice(2);
  const dbPath = resolveFromRoot(getArg(args, "--db") ?? process.env.DB_PATH ?? "./data/alders-hollow.db");
  const backupDir = resolveFromRoot(getArg(args, "--out") ?? process.env.BACKUP_DIR ?? "./backups");
  const retentionDays = parseRetention(
    getArg(args, "--retention-days") ?? process.env.BACKUP_RETENTION_DAYS,
    14,
  );
  const noPrune = args.includes("--no-prune") || retentionDays === 0;

  if (!fs.existsSync(dbPath)) {
    throw new Error(
      `Database niet gevonden: ${dbPath}. Start eerst de server of zet DB_PATH in .env.`,
    );
  }

  const Database = loadBetterSqlite3();
  fs.mkdirSync(backupDir, { recursive: true });

  const baseName = `alders-hollow-${stampUtc()}`;
  let destination = path.join(backupDir, `${baseName}.db`);
  let suffix = 1;
  while (fs.existsSync(destination)) {
    destination = path.join(backupDir, `${baseName}-${suffix}.db`);
    suffix += 1;
  }

  const source = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    // better-sqlite3 backup() werkt online, ook met WAL en gelijktijdige schrijvers.
    await source.backup(destination);
  } finally {
    source.close();
  }

  // De bron staat in WAL-modus; maak de backup zelfstandig zonder -wal/-shm-sidecars.
  const destinationDb = new Database(destination);
  try {
    destinationDb.pragma("wal_checkpoint(TRUNCATE)");
    destinationDb.pragma("journal_mode = DELETE");
  } finally {
    destinationDb.close();
  }

  const integrity = checkIntegrity(Database, destination);
  if (!integrity.ok) {
    try {
      fs.rmSync(destination, { force: true });
    } catch {
      // niets
    }
    throw new Error(`Integriteitscontrole mislukt: ${integrity.messages.join("; ")}`);
  }

  const sizeKb = (fs.statSync(destination).size / 1024).toFixed(1);
  console.log(`[backup] bron: ${dbPath}`);
  console.log(`[backup] geschreven: ${destination} (${sizeKb} kB, integrity_check=ok)`);

  if (!noPrune) {
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    let pruned = 0;
    for (const name of fs.readdirSync(backupDir)) {
      if (!/^alders-hollow-.*\.db$/.test(name)) continue;
      const full = path.join(backupDir, name);
      if (path.resolve(full) === path.resolve(destination)) continue;
      const stat = fs.statSync(full);
      if (stat.isFile() && stat.mtimeMs < cutoff) {
        fs.unlinkSync(full);
        for (const sidecar of [`${full}-wal`, `${full}-shm`]) {
          if (fs.existsSync(sidecar)) fs.rmSync(sidecar, { force: true });
        }
        pruned += 1;
        console.log(`[backup] opgeruimd (ouder dan ${retentionDays} dagen): ${name}`);
      }
    }
    console.log(`[backup] retentie: ${retentionDays} dagen, ${pruned} oude backup(s) verwijderd.`);
  } else {
    console.log("[backup] retentie opgeschoond overgeslagen.");
  }
  console.log(`[backup] klaar. Projectroot: ${ROOT_DIR}`);
}

main().catch((error) => {
  console.error(`[backup] fout: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
