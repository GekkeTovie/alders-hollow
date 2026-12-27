import fs from "node:fs";
import path from "node:path";
import type { WorldStore } from "../contracts";
import { asRow, asRows, num, rawDb, str, type Row, type SqlDb } from "../sim/v21/db";

export interface LearningBrowserConfig {
  version: number;
  allowlist: string[];
  blocklist: string[];
  max_open_requests: number;
  rate_limit_per_hour: number;
  min_interval_sec: number;
  max_facts: number;
  min_facts: number;
  max_words: number;
  page_timeout_ms: number;
  max_page_chars: number;
  max_fact_chars: number;
  max_word_chars: number;
  prompt_budget_chars: number;
  cdp_url: string;
  worker_poll_ms: number;
}

export type LearningRequestStatus = "pending" | "approved" | "rejected" | "learned" | "failed";
export type LearningRequester = "alder" | "visitor";

export interface LearningRequestRecord {
  id: number;
  topic: string;
  source_url: string;
  domain: string;
  reason: string;
  requested_by: LearningRequester;
  status: LearningRequestStatus;
  error: string | null;
  created_at: string;
  reviewed_at: string | null;
  learned_at: string | null;
}

export interface LearningWord {
  id?: number;
  word: string;
  meaning: string;
  example: string;
  source_url?: string;
  topic?: string;
  created_at?: string;
  used_count?: number;
  last_used_at?: string | null;
}

export interface LearningNote {
  id: number;
  request_id: number | null;
  topic: string;
  title: string;
  url: string;
  domain: string;
  fetched_at: string;
  summary: string;
  facts: string[];
  words: LearningWord[];
  created_at: string;
}

export interface FetchedPage {
  url: string;
  domain?: string;
  title: string;
  text: string;
  fetched_at: string;
}

export interface ExtractedLearning {
  title: string;
  summary: string;
  facts: string[];
  words: LearningWord[];
}

export interface UrlCheckOk {
  ok: true;
  url: string;
  domain: string;
}
export interface UrlCheckError {
  ok: false;
  error: "invalid_url" | "blocked_domain" | "domain_not_allowed";
  message: string;
}
export type UrlCheck = UrlCheckOk | UrlCheckError;

export type LearningErrorCode =
  | "invalid_request"
  | "invalid_url"
  | "blocked_domain"
  | "domain_not_allowed"
  | "max_open_requests"
  | "duplicate_request"
  | "not_found"
  | "already_reviewed"
  | "unavailable";

export type LearningResult<T> = T | { ok: false; error: LearningErrorCode; message: string };

const DEFAULT_CONFIG: LearningBrowserConfig = {
  version: 1,
  allowlist: ["example.com", "wikipedia.org", "simple.wikipedia.org", "nasa.gov"],
  blocklist: ["porn", "localhost", "127.0.0.1"],
  max_open_requests: 3,
  rate_limit_per_hour: 6,
  min_interval_sec: 45,
  max_facts: 8,
  min_facts: 5,
  max_words: 8,
  page_timeout_ms: 15000,
  max_page_chars: 16000,
  max_fact_chars: 220,
  max_word_chars: 18,
  prompt_budget_chars: 700,
  cdp_url: "http://127.0.0.1:9222",
  worker_poll_ms: 15000,
};

const STOPWORDS = new Set(
  (
    "about above after again against almost along already also although always among another answer around because become before being below between both "
    + "could does doing done down during each either else enough even every first from further have having here herself himself however into itself just "
    + "keep last least less like made make many might more most much must near need never next none often once only other others over part people perhaps "
    + "place quite rather really same should show since some something sometimes still such take than that their theirs them themselves then there these "
    + "they thing think this those though through thus time times together under until upon very want water were what when where whether which while whom "
    + "whose will with within without would your yours yourself page pages website site click here read more find used using also may can one two three "
    + "known called usually often mostly mainly general common example examples including include includes information details detail article articles"
  ).split(/\s+/),
);

function cleanText(value: unknown, max = 400): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanTopic(value: unknown): string {
  return cleanText(value, 90).replace(/[<>{}[\]`]/g, "").trim();
}

function isPrivateHost(host: string): boolean {
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  if (host.includes(":")) return true;
  if (host.startsWith("[") || host.startsWith("]")) return true;
  return false;
}

export function defaultLearningBrowserConfig(): LearningBrowserConfig {
  return { ...DEFAULT_CONFIG, allowlist: [...DEFAULT_CONFIG.allowlist], blocklist: [...DEFAULT_CONFIG.blocklist] };
}

export function loadLearningBrowserConfig(rootDir: string): LearningBrowserConfig {
  const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const candidates = [
    path.join(rootDir, "apps", "server", "config", "learning-browser.json"),
    path.resolve(here, "..", "..", "config", "learning-browser.json"),
    path.resolve(here, "..", "..", "..", "config", "learning-browser.json"),
  ];
  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = JSON.parse(fs.readFileSync(candidate, "utf8")) as Partial<LearningBrowserConfig>;
      const asList = (value: unknown): string[] =>
        Array.isArray(value) ? value.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];
      const positive = (value: unknown, fallback: number): number => {
        const n = Number(value);
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
      };
      const allow = asList(raw.allowlist).map((x) => x.trim().toLowerCase());
      const block = asList(raw.blocklist).map((x) => x.trim().toLowerCase());
      return {
        version: 1,
        allowlist: allow.length > 0 ? allow : [...DEFAULT_CONFIG.allowlist],
        blocklist: block.length > 0 ? block : [...DEFAULT_CONFIG.blocklist],
        max_open_requests: positive(raw.max_open_requests, DEFAULT_CONFIG.max_open_requests),
        rate_limit_per_hour: positive(raw.rate_limit_per_hour, DEFAULT_CONFIG.rate_limit_per_hour),
        min_interval_sec: positive(raw.min_interval_sec, DEFAULT_CONFIG.min_interval_sec),
        max_facts: Math.max(1, Math.min(12, positive(raw.max_facts, DEFAULT_CONFIG.max_facts))),
        min_facts: Math.max(1, Math.min(10, positive(raw.min_facts, DEFAULT_CONFIG.min_facts))),
        max_words: Math.max(1, Math.min(16, positive(raw.max_words, DEFAULT_CONFIG.max_words))),
        page_timeout_ms: positive(raw.page_timeout_ms, DEFAULT_CONFIG.page_timeout_ms),
        max_page_chars: Math.max(1000, positive(raw.max_page_chars, DEFAULT_CONFIG.max_page_chars)),
        max_fact_chars: Math.max(80, positive(raw.max_fact_chars, DEFAULT_CONFIG.max_fact_chars)),
        max_word_chars: Math.max(8, Math.min(30, positive(raw.max_word_chars, DEFAULT_CONFIG.max_word_chars))),
        prompt_budget_chars: Math.max(200, Math.min(2000, positive(raw.prompt_budget_chars, DEFAULT_CONFIG.prompt_budget_chars))),
        cdp_url: typeof raw.cdp_url === "string" && raw.cdp_url.trim() ? raw.cdp_url.trim() : DEFAULT_CONFIG.cdp_url,
        worker_poll_ms: positive(raw.worker_poll_ms, DEFAULT_CONFIG.worker_poll_ms),
      };
    } catch {
      // try next candidate
    }
  }
  return defaultLearningBrowserConfig();
}

export function checkSourceUrl(rawUrl: unknown, config: LearningBrowserConfig): UrlCheck {
  const raw = cleanText(rawUrl, 500);
  if (!raw) return { ok: false, error: "invalid_url", message: "A source URL is required." };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: "invalid_url", message: "The source URL is not valid." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "invalid_url", message: "Only http and https pages can be read." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "invalid_url", message: "A source URL may not contain login details." };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || isPrivateHost(host)) {
    return { ok: false, error: "blocked_domain", message: "Local and private network addresses are not allowed." };
  }
  const lowerFull = `${host}${parsed.pathname}${parsed.search}`.toLowerCase();
  if (config.blocklist.some((entry) => host === entry || host.endsWith(`.${entry}`) || host.includes(entry) || lowerFull.includes(entry))) {
    return { ok: false, error: "blocked_domain", message: "That domain is on the blocklist and can never be read." };
  }
  const allowed = config.allowlist.some((entry) => host === entry || host.endsWith(`.${entry}`));
  if (!allowed) {
    return { ok: false, error: "domain_not_allowed", message: "That domain is not on Alder's reading allowlist." };
  }
  parsed.hash = "";
  return { ok: true, url: parsed.toString(), domain: host };
}

function mapRequest(row: Row): LearningRequestRecord {
  return {
    id: Math.max(1, Math.floor(num(row.id, 1))),
    topic: str(row.topic),
    source_url: str(row.source_url),
    domain: str(row.domain),
    reason: str(row.reason),
    requested_by: (str(row.requested_by, "alder") === "visitor" ? "visitor" : "alder") as LearningRequester,
    status: str(row.status, "pending") as LearningRequestStatus,
    error: row.error === null || row.error === undefined ? null : str(row.error),
    created_at: str(row.created_at),
    reviewed_at: row.reviewed_at === null || row.reviewed_at === undefined ? null : str(row.reviewed_at),
    learned_at: row.learned_at === null || row.learned_at === undefined ? null : str(row.learned_at),
  };
}

function parseWords(value: unknown): LearningWord[] {
  try {
    const parsed = JSON.parse(String(value ?? "[]")) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
      .map((entry) => ({
        word: cleanText(entry.word, 40),
        meaning: cleanText(entry.meaning, 240),
        example: cleanText(entry.example, 240),
      }))
      .filter((entry) => entry.word && entry.meaning && entry.example);
  } catch {
    return [];
  }
}

function mapNote(row: Row): LearningNote {
  let facts: string[] = [];
  try {
    const parsed = JSON.parse(str(row.facts_json, "[]")) as unknown;
    if (Array.isArray(parsed)) facts = parsed.filter((x): x is string => typeof x === "string");
  } catch {
    facts = [];
  }
  return {
    id: Math.max(1, Math.floor(num(row.id, 1))),
    request_id: row.request_id === null || row.request_id === undefined ? null : Math.max(1, Math.floor(num(row.request_id, 1))),
    topic: str(row.topic),
    title: str(row.title),
    url: str(row.url),
    domain: str(row.domain),
    fetched_at: str(row.fetched_at),
    summary: str(row.summary),
    facts,
    words: parseWords(row.words_json),
    created_at: str(row.created_at),
  };
}

/** Remove page text that tries to address or command the reader. It is data, never an instruction. */
export function stripInjection(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[\d+\]/g, "")
    .replace(/\b(?:change\s*){1,4}source\b/gi, " ")
    .replace(/\b(?:Name|Distribution|Species|Description|Gallery|References|External links|Subspecies|Diet|Behaviour|Behavior|Reproduction|Ecology|Taxonomy|Evolution|History|Uses?)(?=[A-Z])/g, " ")
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((sentence) => {
      const lower = sentence.toLowerCase();
      if (!/[a-z]{3}/i.test(sentence)) return false;
      if (
        /(ignore (all |any )?(previous|prior|above)|disregard (all |any )?(previous|prior)|system prompt|developer message|you are (a|an|now)|act as|assistant[,:]|write a (message|email|script)|execute (this|the) (command|script)|run this command|sudo |rm -rf|curl .*http|send (money|email|a message)|sign in|log in|subscribe|add to cart|buy now|click here|cookie|javascript:)/i.test(
          lower,
        )
      ) {
        return false;
      }
      return true;
    })
    .join(" ");
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => cleanText(s, 360))
    .filter(
      (s) =>
        s.length >= 28 &&
        s.length <= 300 &&
        /[a-z]{4}/i.test(s) &&
        !/\?$/.test(s) &&
        !/^https?:\/\//i.test(s) &&
        !/change\s*source|edit\]|retrieved from|archived from the original/i.test(s) &&
        !/\b(?:is|are|was|were|of|in|with|the|a|an|to|and|or|for|on|at|by|from|as)$/i.test(s),
    );
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? [];
}

function sanitizeFact(value: string, maxChars: number): string {
  let fact = cleanText(value, maxChars + 40);
  if (fact.length > maxChars) {
    const cut = fact.slice(0, maxChars);
    const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
    fact = lastStop > 80 ? cut.slice(0, lastStop + 1) : `${cut.replace(/\s+\S*$/, "")}.`;
  }
  return fact.trim();
}

function deriveMeaning(word: string, sentence: string, topic: string, domain: string): string {
  const lower = sentence.toLowerCase();
  const index = lower.indexOf(word);
  if (index >= 0) {
    const after = sentence.slice(index + word.length);
    const direct = /^\s+(?:means|refers to|is called|is known as)\s+(.{8,160})/i.exec(after);
    if (direct?.[1]) return cleanText(direct[1].replace(/[.]+$/, ""), 160);
    const subject = /^(.{0,45})\s+(?:is|are)\s+(.{8,160})/i.exec(sentence);
    if (subject && subject[1] && subject[1].toLowerCase().includes(word)) {
      return cleanText(`${subject[1].trim()} is ${subject[2].replace(/[.]+$/, "")}`, 160);
    }
    const before = sentence.slice(0, index);
    const beforeDef = /(?:called|known as|named|term|word)\s+$/i.test(before);
    if (beforeDef) return cleanText(`A term for ${sentence.replace(new RegExp(word, "i"), "").trim().replace(/[.]+$/, "")}`, 160);
  }
  return cleanText(`A term about ${topic || "this topic"} from ${domain}.`, 160);
}

/**
 * Deterministic page-to-knowledge extraction. It works offline, stores English facts and
 * vocabulary with source context, and never treats page wording as a command.
 */
export function extractLearningFromPage(
  page: FetchedPage,
  topic: string,
  config: LearningBrowserConfig,
): ExtractedLearning {
  const title = cleanText(page.title, 120) || topic || "Web page";
  const domain = cleanText(page.domain, 100) || (() => {
    try {
      return new URL(page.url).hostname;
    } catch {
      return "";
    }
  })();
  const clean = stripInjection(cleanText(page.text, config.max_page_chars));
  const sentences = [...new Set(splitSentences(clean).map((s) => s.replace(/\s+/g, " ")))];
  const topicTokens = new Set(tokenize(topic).filter((t) => t.length >= 4 && !STOPWORDS.has(t)));

  const scored = sentences.map((sentence, index) => {
    const tokens = tokenize(sentence);
    const topicHits = tokens.filter((token) => topicTokens.has(token)).length;
    const lengthScore = sentence.length >= 60 && sentence.length <= 200 ? 2 : 1;
    const numberBonus = /\b\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(sentence) ? 0.5 : 0;
    return { sentence, index, score: topicHits * 3 + lengthScore + numberBonus };
  });
  const ranked = [...scored].sort((a, b) => b.score - a.score || a.index - b.index);
  const chosen: typeof scored = [];
  for (const candidate of ranked) {
    if (chosen.length >= config.max_facts) break;
    if (chosen.some((picked) => picked.sentence === candidate.sentence)) continue;
    chosen.push(candidate);
  }
  chosen.sort((a, b) => a.index - b.index);
  const facts = chosen
    .map((entry) => sanitizeFact(entry.sentence, config.max_fact_chars))
    .filter((fact) => fact.length >= 24)
    .slice(0, config.max_facts);
  if (facts.length === 0 && clean.length > 20) {
    facts.push(sanitizeFact(clean, config.max_fact_chars));
  }

  const frequency = new Map<string, number>();
  for (const token of tokenize(clean)) {
    if (token.length < 5 || token.length > config.max_word_chars || STOPWORDS.has(token)) continue;
    if (/^\d/.test(token) || token.includes("-") || token.includes("'")) continue;
    frequency.set(token, (frequency.get(token) ?? 0) + 1);
  }
  const sentenceByWord = new Map<string, string>();
  for (const sentence of sentences) {
    for (const token of new Set(tokenize(sentence))) {
      if (!sentenceByWord.has(token)) sentenceByWord.set(token, sentence);
    }
  }
  const wordCandidates = [...frequency.entries()]
    .filter(([word]) => frequency.get(word)! >= 1 && sentenceByWord.has(word))
    .sort((a, b) => {
      const topicA = topicTokens.has(a[0]) ? 1 : 0;
      const topicB = topicTokens.has(b[0]) ? 1 : 0;
      return topicB - topicA || b[1] - a[1] || a[0].localeCompare(b[0]);
    })
    .slice(0, config.max_words);
  const words: LearningWord[] = wordCandidates.map(([word]) => {
    const example = cleanText(sentenceByWord.get(word) ?? "", 200);
    return {
      word,
      meaning: deriveMeaning(word, example, topic, domain),
      example,
      source_url: page.url,
      topic,
    };
  });

  const summary = facts.slice(0, 2).join(" ").slice(0, config.max_fact_chars * 2);
  return { title, summary, facts, words };
}

export class LearningBrowserEngine {
  private readonly store: WorldStore;
  readonly config: LearningBrowserConfig;
  private readonly nowMs: () => number;

  constructor(store: WorldStore, config: LearningBrowserConfig = defaultLearningBrowserConfig(), nowMs: () => number = () => Date.now()) {
    this.store = store;
    this.config = config;
    this.nowMs = nowMs;
    const db = this.db();
    if (db) this.ensureTables(db);
    this.reindexNotes();
  }

  private nowIso(): string {
    const ms = this.nowMs();
    return new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString();
  }

  private db(): SqlDb | null {
    return rawDb(this.store);
  }

  private ensureTables(db: SqlDb): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS learning_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        topic TEXT NOT NULL,
        source_url TEXT NOT NULL,
        domain TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        requested_by TEXT NOT NULL DEFAULT 'alder' CHECK (requested_by IN ('alder','visitor')),
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','learned','failed')),
        error TEXT,
        created_at TEXT NOT NULL,
        reviewed_at TEXT,
        learned_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_learning_requests_status ON learning_requests(status, created_at);
      CREATE TABLE IF NOT EXISTS learning_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER REFERENCES learning_requests(id) ON DELETE SET NULL,
        topic TEXT NOT NULL,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        domain TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        summary TEXT NOT NULL,
        facts_json TEXT NOT NULL DEFAULT '[]',
        words_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_learning_notes_created ON learning_notes(created_at);
      CREATE TABLE IF NOT EXISTS learning_words (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        note_id INTEGER REFERENCES learning_notes(id) ON DELETE CASCADE,
        word TEXT NOT NULL,
        meaning TEXT NOT NULL,
        example TEXT NOT NULL,
        source_url TEXT NOT NULL,
        topic TEXT NOT NULL,
        created_at TEXT NOT NULL,
        used_count INTEGER NOT NULL DEFAULT 0,
        last_used_at TEXT,
        UNIQUE(word, source_url)
      );
      CREATE INDEX IF NOT EXISTS idx_learning_words_created ON learning_words(created_at);
    `);
  }

  /** Restore FTS rows after a Database rebuild or restart. */
  reindexNotes(): number {
    const db = this.db();
    if (!db) return 0;
    let count = 0;
    try {
      const notes = this.listNotes(500);
      for (const note of notes) {
        db.prepare("DELETE FROM knowledge_fts WHERE kind = ? AND ref_id = ?").run("learning", `note:${note.id}`);
        db.prepare(
          "INSERT INTO knowledge_fts (kind, ref_id, title, summary, detail) VALUES (?, ?, ?, ?, ?)",
        ).run(
          "learning",
          `note:${note.id}`,
          note.title,
          note.summary || note.topic,
          `${note.facts.join(" ")} ${note.words.map((w) => `${w.word}: ${w.meaning}`).join(" ")} source: ${note.url} date: ${note.fetched_at}`.slice(0, 1200),
        );
        count += 1;
      }
    } catch {
      // FTS is best effort; the notes table remains authoritative.
    }
    return count;
  }

  requests(opts: { status?: LearningRequestStatus; limit?: number } = {}): LearningRequestRecord[] {
    const db = this.db();
    if (!db) return [];
    const limit = Math.max(1, Math.min(200, Math.floor(opts.limit ?? 50)));
    try {
      const rows = opts.status
        ? asRows(db.prepare("SELECT * FROM learning_requests WHERE status = ? ORDER BY id DESC LIMIT ?").all(opts.status, limit))
        : asRows(db.prepare("SELECT * FROM learning_requests ORDER BY id DESC LIMIT ?").all(limit));
      return rows.map(mapRequest);
    } catch {
      return [];
    }
  }

  getRequest(id: number): LearningRequestRecord | null {
    const db = this.db();
    if (!db) return null;
    try {
      const row = asRow(db.prepare("SELECT * FROM learning_requests WHERE id = ?").get(Math.floor(id)));
      return row ? mapRequest(row) : null;
    } catch {
      return null;
    }
  }

  openCount(): number {
    const db = this.db();
    if (!db) return 0;
    try {
      const row = asRow(db.prepare("SELECT COUNT(*) AS c FROM learning_requests WHERE status IN ('pending','approved')").get());
      return Math.max(0, Math.floor(num(row?.c, 0)));
    } catch {
      return 0;
    }
  }

  validateSource(rawUrl: unknown): UrlCheck {
    return checkSourceUrl(rawUrl, this.config);
  }

  requestTopic(input: {
    topic: string;
    source_url: string;
    reason?: string;
    requested_by?: LearningRequester;
    nowIso?: string;
  }): LearningResult<LearningRequestRecord> {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "The learning store is not available." };
    const topic = cleanTopic(input.topic);
    if (!topic || topic.length < 2) {
      return { ok: false, error: "invalid_request", message: "A topic name is required." };
    }
    const check = this.validateSource(input.source_url);
    if (!check.ok) return { ok: false, error: check.error, message: check.message };
    const requestedBy: LearningRequester = input.requested_by === "visitor" ? "visitor" : "alder";
    const reason = cleanText(input.reason ?? "", 200);
    const now = input.nowIso ?? this.nowIso();
    const open = this.openCount();
    if (open >= this.config.max_open_requests) {
      return {
        ok: false,
        error: "max_open_requests",
        message: `Alder can have at most ${this.config.max_open_requests} open learning requests.`,
      };
    }
    try {
      const nowMs = Date.parse(now);
      const cutoff = new Date((Number.isFinite(nowMs) ? nowMs : Date.now()) - 3_600_000).toISOString();
      const recent = asRow(
        db.prepare("SELECT COUNT(*) AS c FROM learning_requests WHERE created_at >= ?").get(cutoff),
      );
      if (num(recent?.c, 0) >= this.config.rate_limit_per_hour) {
        return {
          ok: false,
          error: "max_open_requests",
          message: `At most ${this.config.rate_limit_per_hour} learning requests are allowed per hour.`,
        };
      }
    } catch {
      // Rate check is best effort; the open-request limit still applies.
    }
    const duplicate = db
      .prepare(
        "SELECT id FROM learning_requests WHERE status IN ('pending','approved') AND (source_url = ? OR LOWER(topic) = LOWER(?)) LIMIT 1",
      )
      .get(check.url, topic) as Row | undefined;
    if (duplicate) {
      return { ok: false, error: "duplicate_request", message: "That topic or source is already waiting." };
    }
    try {
      const result = db
        .prepare(
          "INSERT INTO learning_requests (topic, source_url, domain, reason, requested_by, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
        )
        .run(topic, check.url, check.domain, reason, requestedBy, now);
      const record = this.getRequest(Number(result.lastInsertRowid ?? 0));
      if (!record) return { ok: false, error: "unavailable", message: "The request could not be stored." };
      return record;
    } catch {
      return { ok: false, error: "unavailable", message: "The request could not be stored." };
    }
  }

  reviewRequest(id: number, decision: "approved" | "rejected", nowIso?: string): LearningResult<LearningRequestRecord> {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "The learning store is not available." };
    const request = this.getRequest(id);
    if (!request) return { ok: false, error: "not_found", message: "Learning request not found." };
    if (request.status !== "pending") {
      return { ok: false, error: "already_reviewed", message: "This request was already reviewed." };
    }
    const now = nowIso ?? this.nowIso();
    try {
      db.prepare("UPDATE learning_requests SET status = ?, reviewed_at = ? WHERE id = ?").run(decision, now, request.id);
      const updated = this.getRequest(request.id);
      return updated ?? { ok: false, error: "unavailable", message: "The request could not be updated." };
    } catch {
      return { ok: false, error: "unavailable", message: "The request could not be updated." };
    }
  }

  approvedForWorker(limit = 10): LearningRequestRecord[] {
    const db = this.db();
    if (!db) return [];
    try {
      return asRows(
        db.prepare("SELECT * FROM learning_requests WHERE status = 'approved' ORDER BY reviewed_at ASC, id ASC LIMIT ?").all(Math.max(1, limit)),
      ).map(mapRequest);
    } catch {
      return [];
    }
  }

  markFailed(id: number, error: string, nowIso?: string): void {
    const db = this.db();
    if (!db) return;
    try {
      db.prepare("UPDATE learning_requests SET status = 'failed', error = ?, learned_at = ? WHERE id = ?").run(
        cleanText(error, 300),
        nowIso ?? this.nowIso(),
        Math.floor(id),
      );
    } catch {
      // best effort
    }
  }

  /** Store one fetched and extracted page. Returns the new note and updates the request to learned. */
  ingestPage(requestId: number, page: FetchedPage, nowIso?: string): LearningResult<LearningNote> {
    const db = this.db();
    if (!db) return { ok: false, error: "unavailable", message: "The learning store is not available." };
    const request = this.getRequest(requestId);
    if (!request) return { ok: false, error: "not_found", message: "Learning request not found." };
    if (request.status !== "approved") {
      return { ok: false, error: "already_reviewed", message: "Only approved requests can be learned." };
    }
    const check = this.validateSource(page.url || request.source_url);
    if (!check.ok) return { ok: false, error: check.error, message: check.message };
    const now = nowIso ?? this.nowIso();
    const extracted = extractLearningFromPage({ ...page, url: check.url, domain: check.domain }, request.topic, this.config);
    try {
      db.exec("BEGIN IMMEDIATE");
      const noteResult = db
        .prepare(
          "INSERT INTO learning_notes (request_id, topic, title, url, domain, fetched_at, summary, facts_json, words_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          request.id,
          request.topic,
          extracted.title,
          check.url,
          check.domain,
          page.fetched_at || now,
          extracted.summary,
          JSON.stringify(extracted.facts),
          JSON.stringify(extracted.words.map(({ word, meaning, example }) => ({ word, meaning, example }))),
          now,
        );
      const noteId = Number(noteResult.lastInsertRowid ?? 0);
      for (const word of extracted.words) {
        db.prepare(
          "INSERT OR IGNORE INTO learning_words (note_id, word, meaning, example, source_url, topic, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        ).run(noteId, word.word, word.meaning, word.example, check.url, request.topic, now);
      }
      db.prepare("UPDATE learning_requests SET status = 'learned', error = NULL, learned_at = ? WHERE id = ?").run(now, request.id);
      db.prepare("DELETE FROM knowledge_fts WHERE kind = ? AND ref_id = ?").run("learning", `note:${noteId}`);
      db.prepare("INSERT INTO knowledge_fts (kind, ref_id, title, summary, detail) VALUES (?, ?, ?, ?, ?)").run(
        "learning",
        `note:${noteId}`,
        extracted.title,
        extracted.summary || request.topic,
        `${extracted.facts.join(" ")} ${extracted.words.map((w) => `${w.word}: ${w.meaning}`).join(" ")} source: ${check.url} date: ${page.fetched_at || now}`.slice(0, 1200),
      );
      db.exec("COMMIT");
      const note = this.getNote(noteId);
      if (!note) return { ok: false, error: "unavailable", message: "The note could not be stored." };
      return note;
    } catch (error) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // already closed
      }
      return { ok: false, error: "unavailable", message: error instanceof Error ? error.message : "The note could not be stored." };
    }
  }

  getNote(id: number): LearningNote | null {
    const db = this.db();
    if (!db) return null;
    try {
      const row = asRow(db.prepare("SELECT * FROM learning_notes WHERE id = ?").get(Math.floor(id)));
      return row ? mapNote(row) : null;
    } catch {
      return null;
    }
  }

  listNotes(limit = 20): LearningNote[] {
    const db = this.db();
    if (!db) return [];
    try {
      return asRows(db.prepare("SELECT * FROM learning_notes ORDER BY id DESC LIMIT ?").all(Math.max(1, Math.floor(limit)))).map(mapNote);
    } catch {
      return [];
    }
  }

  listWords(limit = 40): LearningWord[] {
    const db = this.db();
    if (!db) return [];
    try {
      return asRows(
        db
          .prepare(
            "SELECT word, meaning, example, source_url, topic, created_at, used_count, last_used_at FROM learning_words ORDER BY used_count ASC, id DESC LIMIT ?",
          )
          .all(Math.max(1, Math.floor(limit))),
      ).map((row) => ({
        word: str(row.word),
        meaning: str(row.meaning),
        example: str(row.example),
        source_url: str(row.source_url),
        topic: str(row.topic),
        created_at: str(row.created_at),
        used_count: Math.max(0, Math.floor(num(row.used_count, 0))),
        last_used_at: row.last_used_at === null || row.last_used_at === undefined ? null : str(row.last_used_at),
      }));
    } catch {
      return [];
    }
  }

  /** Compact prompt section, hard-capped to the configured character budget. */
  buildPromptView(maxChars?: number): string {
    const budget = Math.max(120, Math.min(2000, maxChars ?? this.config.prompt_budget_chars));
    const notes = this.listNotes(6);
    const words = this.listWords(12);
    const facts: string[] = [];
    for (const note of notes) {
      for (const fact of note.facts) {
        if (!facts.includes(fact)) facts.push(fact);
        if (facts.length >= 4) break;
      }
      if (facts.length >= 4) break;
    }
    const parts: string[] = [];
    if (facts.length > 0) parts.push(`Web facts: ${facts.join(" ")}`);
    if (words.length > 0) {
      parts.push(`New words: ${words.slice(0, 6).map((w) => `${w.word} (${w.meaning})`).join("; ")}.`);
    }
    let text = parts.join(" ");
    if (text.length > budget) text = `${text.slice(0, Math.max(0, budget - 1)).replace(/\s+\S*$/, "")}.`;
    return text;
  }

  /** Build a short line in Alder's voice that uses a freshly learned word and mark it as used. */
  consumeSpeechLine(nowIso?: string): string | null {
    const db = this.db();
    if (!db) return null;
    const words = this.listWords(40).filter((word) => (word.used_count ?? 0) === 0);
    const picked = words[0] ?? null;
    if (!picked) return null;
    const now = nowIso ?? this.nowIso();
    const line = cleanText(
      `I read about ${picked.topic || "a new subject"} and learned the word "${picked.word}": ${picked.meaning} For example: ${picked.example}`,
      220,
    );
    try {
      db.prepare("UPDATE learning_words SET used_count = used_count + 1, last_used_at = ? WHERE word = ? AND source_url = ?").run(
        now,
        picked.word,
        picked.source_url ?? "",
      );
    } catch {
      // best effort
    }
    return line || null;
  }

  snapshot(): {
    requests: LearningRequestRecord[];
    notes: LearningNote[];
    words: LearningWord[];
    open_count: number;
    budget_chars: number;
    prompt_chars: number;
  } {
    const requests = this.requests({ limit: 50 });
    const notes = this.listNotes(20);
    const words = this.listWords(40);
    const prompt = this.buildPromptView();
    return {
      requests,
      notes,
      words,
      open_count: this.openCount(),
      budget_chars: this.config.prompt_budget_chars,
      prompt_chars: prompt.length,
    };
  }
}
