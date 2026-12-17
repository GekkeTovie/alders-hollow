#!/usr/bin/env node
/**
 * Herstel een SQLite-backup van Alder's Hollow.
 *
 * STOP EERST DE SERVER (scripts/stop-local.ps1, systemctl stop alders-hollow-server, of docker compose stop server).
 *
 * Gebruik:
 *   node scripts/restore-sqlite.mjs backups/alders-hollow-20261217-041500.db
 *   node scripts/restore-sqlite.mjs backups/alders-hollow-20261217-041500.db --yes
 *   node scripts/restore-sqlite.mjs <backup> --yes --db ./data/alders-hollow.db
 *
 * Zonder --yes weigert het script een bestaande database te overschrijven.
 * Met --yes wordt de huidige database eerst hernoemd naar een .before-restore-*.bak-bestand.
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

function resolveBackupArg(value) {
  if (!value) return undefined;
  if (fs.existsSync(value)) return path.resolve(value);
  return resolveFromRoot(value);
}

function main() {
  loadDotEnv();
  const args = process.argv.slice(2);
  const positional = args.find((arg, index) => {
    if (arg.startsWith("--")) return false;
    const prev = args[index - 1];
    return !["--db", "--backup"].includes(prev ?? "");
  });
  const backupPath = resolveBackupArg(getArg(args, "--backup") ?? getArg(args, "--from") ?? positional);
  const dbPath = resolveFromRoot(getArg(args, "--db") ?? process.env.DB_PATH ?? "./data/alders-hollow.db");
  const confirmed = args.includes("--yes") || args.includes("-y");

  if (!backupPath || !fs.existsSync(backupPath)) {
    throw new Error(
      "Geef een bestaand backupbestand op: node scripts/restore-sqlite.mjs backups/alders-hollow-....db [--yes]",
    );
  }
  if (path.resolve(backupPath) === path.resolve(dbPath)) {
    throw new Error("Backup en doeldatabase zijn hetzelfde bestand.");
  }
  if (!dbPath) throw new Error("DB_PATH ontbreekt.");

  const Database = loadBetterSqlite3();
  const backupCheck = checkIntegrity(Database, backupPath);
  if (!backupCheck.ok) {
    throw new Error(`Backup is niet intact: ${backupCheck.messages.join("; ")}`);
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  if (fs.existsSync(dbPath)) {
    if (!confirmed) {
      throw new Error(
        `Doeldatabase bestaat al: ${dbPath}. Stop de server en gebruik --yes om deze te vervangen (de huidige wordt apart bewaard).`,
      );
    }
    const safetyCopy = `${dbPath}.before-restore-${stampUtc()}.bak`;
    fs.renameSync(dbPath, safetyCopy);
    console.log(`[restore] huidige database bewaard als: ${safetyCopy}`);
  }

  for (const sidecar of [`${dbPath}-wal`, `${dbPath}-shm`]) {
    if (fs.existsSync(sidecar)) fs.rmSync(sidecar, { force: true });
  }

  fs.copyFileSync(backupPath, dbPath);
  const restoredCheck = checkIntegrity(Database, dbPath);
  if (!restoredCheck.ok) {
    throw new Error(`Herstelde database faalt op integrity_check: ${restoredCheck.messages.join("; ")}`);
  }

  console.log(`[restore] backup: ${backupPath}`);
  console.log(`[restore] hersteld naar: ${dbPath} (integrity_check=ok)`);
  console.log("[restore] klaar. Start de server opnieuw. Projectroot:", ROOT_DIR);
}

try {
  main();
} catch (error) {
  console.error(`[restore] fout: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
