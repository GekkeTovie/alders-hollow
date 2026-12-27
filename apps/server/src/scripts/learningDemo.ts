import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findProjectRoot, loadConfig } from "../config";
import { AppDatabase } from "../db/Database";
import {
  LearningBrowserEngine,
  loadLearningBrowserConfig,
} from "../brain/LearningBrowserEngine";
import { fetchPageViaCdp } from "../brain/BrowserReader";
import { processApprovedOnce, type WorkerLogLine } from "./learningWorker";

/**
 * End-to-end evidence run for the Obscura learning loop.
 * It uses a TEMP database, never the live world database.
 * Usage: tsx src/scripts/learningDemo.ts --db=<temp.db> --cdp=http://127.0.0.1:9222 --topic="honey bees" --url=...
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const arg = (name: string, fallback = ""): string => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  const topic = arg("topic", "honey bees");
  const url = arg("url", "https://simple.wikipedia.org/wiki/Honey_bee");
  const cdp = arg("cdp", "http://127.0.0.1:9222");
  const outPath = arg("out", "");
  const dbPath = arg("db", path.join(os.tmpdir(), `alders-learning-demo-${Date.now()}.db`));
  const rootDir = findProjectRoot();
  const config = loadConfig({
    rootDir,
    doNotLoadEnvFile: true,
    env: { ...process.env, DB_PATH: dbPath, DATA_DIR: path.dirname(dbPath), LLM_ENABLED: "false", LOG_LEVEL: "silent" },
  });
  const learningConfig = loadLearningBrowserConfig(rootDir);
  learningConfig.cdp_url = cdp;
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  const engine = new LearningBrowserEngine(store, learningConfig);
  const logs: WorkerLogLine[] = [];
  try {
    const request = engine.requestTopic({ topic, source_url: url, reason: "Demo: Alder asks to read a new subject", requested_by: "alder" });
    if ("ok" in request && request.ok === false) throw new Error(`${request.error}: ${request.message}`);
    const req = request as Exclude<typeof request, { ok: false }>;
    const approved = engine.reviewRequest(req.id, "approved");
    if ("ok" in approved && approved.ok === false) throw new Error(approved.message);
    const log = (line: WorkerLogLine): void => {
      logs.push(line);
      console.log(JSON.stringify(line));
    };
    await processApprovedOnce({
      engine,
      log,
      fetchPage: (targetUrl, cfg) => fetchPageViaCdp(cfg.cdp_url, targetUrl, { timeoutMs: cfg.page_timeout_ms }),
    });
    const note = engine.listNotes(1)[0] ?? null;
    const speech = engine.consumeSpeechLine();
    const result = {
      at: new Date().toISOString(),
      cdp,
      db: dbPath,
      request: engine.getRequest(req.id),
      note,
      speech,
      prompt: engine.buildPromptView(),
      logs,
    };
    if (outPath) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`);
    }
    console.log(JSON.stringify({ summary: { status: result.request?.status, facts: note?.facts.length ?? 0, words: note?.words.length ?? 0, speech, prompt_chars: result.prompt.length } }));
    if (!note || note.facts.length < 5 || note.words.length < 3) process.exitCode = 1;
  } finally {
    store.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
