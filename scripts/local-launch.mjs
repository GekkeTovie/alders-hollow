#!/usr/bin/env node
/**
 * Start een achtergrondproces losgekoppeld (detached), met logs en een PID-bestand.
 * Wordt gebruikt door scripts/start-local.ps1 zodat de server en webapp het terminal-pipe-handle
 * niet erven en de start-call direct terugkeert.
 *
 * Gebruik:
 *   node scripts/local-launch.mjs --cwd <map> --out <log> --err <log> --pid <pidfile> --cmd <programma> [args...]
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

function fail(message) {
  console.error(`[local-launch] ${message}`);
  process.exit(1);
}

const argv = process.argv.slice(2);
function takeOption(name) {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  if (value === undefined) fail(`optie ${name} mist een waarde`);
  argv.splice(index, 2);
  return value;
}

const cwd = path.resolve(takeOption("--cwd") ?? process.cwd());
const outFile = path.resolve(takeOption("--out") ?? fail("--out ontbreekt"));
const errFile = path.resolve(takeOption("--err") ?? fail("--err ontbreekt"));
const pidFile = path.resolve(takeOption("--pid") ?? fail("--pid ontbreekt"));
const cmdIndex = argv.indexOf("--cmd");
if (cmdIndex === -1 || argv.length <= cmdIndex + 1) {
  fail("gebruik: local-launch.mjs --cwd <map> --out <log> --err <log> --pid <pidfile> --cmd <programma> [args...]");
}
const command = argv[cmdIndex + 1];
const commandArgs = argv.slice(cmdIndex + 2);

fs.mkdirSync(cwd, { recursive: true });
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.mkdirSync(path.dirname(errFile), { recursive: true });
fs.mkdirSync(path.dirname(pidFile), { recursive: true });

const outFd = fs.openSync(outFile, "w");
const errFd = fs.openSync(errFile, "w");

try {
  const child = spawn(command, commandArgs, {
    cwd,
    env: process.env,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", outFd, errFd],
  });

  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });

  if (!child.pid) fail("geen PID ontvangen van het gestarte proces");
  fs.writeFileSync(pidFile, String(child.pid), "ascii");
  child.unref();
  console.log(`[local-launch] gestart: PID ${child.pid} (${path.basename(command)} ${commandArgs.slice(0, 2).join(" ")})`);
} catch (error) {
  console.error(`[local-launch] starten mislukt: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  try {
    fs.closeSync(outFd);
  } catch {
    // niets
  }
  try {
    fs.closeSync(errFd);
  } catch {
    // niets
  }
}
if (!process.exitCode) process.exit(0);
