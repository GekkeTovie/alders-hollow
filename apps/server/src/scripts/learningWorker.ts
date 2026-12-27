import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig, findProjectRoot } from "../config";
import { AppDatabase } from "../db/Database";
import {
  LearningBrowserEngine,
  loadLearningBrowserConfig,
  type FetchedPage,
  type LearningBrowserConfig,
  type LearningNote,
} from "../brain/LearningBrowserEngine";
import { fetchPageViaCdp } from "../brain/BrowserReader";

export interface WorkerLogLine {
  at: string;
  event: string;
  request_id?: number;
  topic?: string;
  url?: string;
  status?: string;
  facts?: number;
  words?: number;
  note_id?: number;
  error?: string;
  domain?: string;
}

export interface ProcessOnceDeps {
  engine: LearningBrowserEngine;
  fetchPage?: (url: string, config: LearningBrowserConfig) => Promise<FetchedPage>;
  log?: (line: WorkerLogLine) => void;
  nowMs?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

function defaultLog(line: WorkerLogLine): void {
  console.log(JSON.stringify(line));
}

function timestamp(nowMs: () => number): string {
  const ms = nowMs();
  return new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString();
}

/**
 * Process at most one approved request. Returns true when a request was attempted.
 * The worker only reads approved, allowlisted URLs through Obscura's CDP endpoint.
 */
export async function processApprovedOnce(deps: ProcessOnceDeps): Promise<boolean> {
  const engine = deps.engine;
  const config = engine.config;
  const log = deps.log ?? defaultLog;
  const nowMs = deps.nowMs ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const fetchPage =
    deps.fetchPage ??
    ((url: string, cfg: LearningBrowserConfig) => fetchPageViaCdp(cfg.cdp_url, url, { timeoutMs: cfg.page_timeout_ms }));

  const pending = engine.approvedForWorker(1);
  const request = pending[0];
  if (!request) return false;

  const latestNotes = engine.listNotes(1);
  if (latestNotes.length > 0) {
    const lastAt = Date.parse(latestNotes[0]!.fetched_at);
    const waitMs = (config.min_interval_sec * 1000) - (Date.now() - (Number.isFinite(lastAt) ? lastAt : 0));
    if (waitMs > 0 && waitMs < config.min_interval_sec * 1000) {
      log({ at: timestamp(nowMs), event: "rate_wait", request_id: request.id, topic: request.topic, url: request.source_url, status: "approved" });
      if (deps.sleep) await sleep(waitMs);
      else if (!deps.fetchPage) await sleep(waitMs);
    }
  }

  log({
    at: timestamp(nowMs),
    event: "request_picked",
    request_id: request.id,
    topic: request.topic,
    url: request.source_url,
    domain: request.domain,
    status: request.status,
  });
  try {
    const page = await fetchPage(request.source_url, config);
    log({
      at: timestamp(nowMs),
      event: "page_fetched",
      request_id: request.id,
      topic: request.topic,
      url: page.url || request.source_url,
      status: "ok",
    });
    const result = engine.ingestPage(request.id, page);
    if ("ok" in result && result.ok === false) {
      engine.markFailed(request.id, result.message);
      log({
        at: timestamp(nowMs),
        event: "request_failed",
        request_id: request.id,
        topic: request.topic,
        url: request.source_url,
        status: "failed",
        error: result.message,
      });
      return true;
    }
    const note = result as LearningNote;
    log({
      at: timestamp(nowMs),
      event: "note_stored",
      request_id: request.id,
      note_id: note.id,
      topic: request.topic,
      url: note.url,
      domain: note.domain,
      status: "learned",
      facts: note.facts.length,
      words: note.words.length,
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    engine.markFailed(request.id, message);
    log({
      at: timestamp(nowMs),
      event: "request_failed",
      request_id: request.id,
      topic: request.topic,
      url: request.source_url,
      status: "failed",
      error: message.slice(0, 300),
    });
    return true;
  }
}

export async function runWorker(options: { once?: boolean; dbPath?: string; logPath?: string } = {}): Promise<number> {
  const rootDir = findProjectRoot();
  const config = loadConfig({ rootDir, env: options.dbPath ? { ...process.env, DB_PATH: options.dbPath } : process.env });
  const learningConfig = loadLearningBrowserConfig(rootDir);
  if (process.env.LEARNING_CDP_URL) learningConfig.cdp_url = process.env.LEARNING_CDP_URL;
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new LearningBrowserEngine(store, learningConfig);
  const logPath = options.logPath ?? process.env.LEARNING_WORKER_LOG ?? path.join(rootDir, "logs", "learning-worker.log");
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  let closed = false;
  const log = (line: WorkerLogLine): void => {
    const text = JSON.stringify(line);
    console.log(text);
    try {
      fs.appendFileSync(logPath, `${text}\n`);
    } catch {
      // console logging still works
    }
  };
  try {
    if (options.once) {
      log({ at: new Date().toISOString(), event: "worker_once_start", status: "started" });
      const didWork = await processApprovedOnce({ engine, log });
      log({ at: new Date().toISOString(), event: "worker_once_done", status: didWork ? "processed" : "idle" });
      return 0;
    }
    log({ at: new Date().toISOString(), event: "worker_start", status: "started", url: learningConfig.cdp_url });
    process.once("SIGINT", () => {
      closed = true;
    });
    process.once("SIGTERM", () => {
      closed = true;
    });
    while (!closed) {
      const didWork = await processApprovedOnce({ engine, log });
      if (!didWork) await new Promise<void>((resolve) => setTimeout(resolve, learningConfig.worker_poll_ms));
    }
    return 0;
  } finally {
    store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const once = args.includes("--once");
  const dbArg = args.find((arg) => arg.startsWith("--db="))?.slice(5);
  const logArg = args.find((arg) => arg.startsWith("--log="))?.slice(6);
  runWorker({ once, dbPath: dbArg, logPath: logArg })
    .then((code) => process.exit(code))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    });
}
