import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { RealtimeEvent } from "@alders-hollow/shared";
import { loadConfig } from "../src/config";
import { AppDatabase } from "../src/db/Database";
import { DecisionWorker } from "../src/brain/DecisionWorker";
import { WorldEngine } from "../src/sim/WorldEngine";
import { ResidentWants } from "../src/sim/ResidentWants";
import { V21Repository } from "../src/sim/v21/V21Repository";
import { buildServer } from "../src/api/app";
import { WsHub } from "../src/api/wsHub";

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

const TOKEN = "test-trellis-token";
const T0 = Date.UTC(2026, 11, 16, 17, 0, 0);

async function setup() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "alders-golf2-"));
  const publicWebDir = path.join(tmpDir, "public");
  fs.mkdirSync(publicWebDir, { recursive: true });
  const config = loadConfig({
    doNotLoadEnvFile: true,
    env: {
      ...process.env,
      DATA_DIR: tmpDir,
      DB_PATH: path.join(tmpDir, "golf2.db"),
      BACKUP_DIR: path.join(tmpDir, "backups"),
      PUBLIC_WEB_DIR: publicWebDir,
      TRELLIS_WORKER_TOKEN: TOKEN,
      LLM_ENABLED: "false",
      AMBIENT_PULSE_ENABLED: "false",
      LOG_LEVEL: "silent",
    },
  });
  const store = new AppDatabase(config);
  store.initLockedSheet(config.character.character_sheet_locked);
  let decisionCallbacks = 0;
  const engine = new WorldEngine(config, store, {
    nowMs: T0,
    tickMs: 1000,
    seed: 42,
    residentWants: true,
  });
  const hub = new WsHub();
  const emit = (event: RealtimeEvent): void => hub.broadcast(event);
  const worker = new DecisionWorker({ config, store, engine, onEvent: emit });
  const app = await buildServer({
    config,
    store,
    engine,
    worker,
    hub,
    rateLimit: { maxPerWindow: 100, maxPerDay: 1000 },
    now: () => new Date(T0 + engine.getTicks() * 1000).toISOString(),
  });
  engine.setCallbacks({
    onDecisionNeeded: () => {
      decisionCallbacks += 1;
    },
    onSleepBegan: () => undefined,
    onEvent: emit,
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  void (app.server.address() as AddressInfo).port;
  cleanups.push(async () => {
    await app.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
  const repo = new V21Repository(store);
  return { app, store, engine, config, repo, decisionCallbacks: () => decisionCallbacks };
}

function json(res: { json: () => unknown }): Record<string, any> {
  return res.json() as Record<string, any>;
}

const SUBMIT = {
  visitor_name: "Merlijn",
  image_url: "https://example.com/entry.png",
  caption: "A small test entry.",
};

describe("golf 2 — resident wants plan themselves without an LLM per step", () => {
  it("configures Tik and Echo with real town actions and unlocked-zone plans", async () => {
    const h = await setup();
    const rw = new ResidentWants(h.config, h.store, h.repo);
    expect(h.config.residents.residents.map((resident) => resident.id)).toEqual(["tik", "echo"]);
    for (const resident of h.config.residents.residents) {
      expect(resident.wants.length).toBeGreaterThanOrEqual(3);
      for (const want of resident.wants) {
        expect(rw.hasRealAction(want.action_id), `${resident.id}/${want.id} action`).toBe(true);
        expect(rw.actionLocation(want.action_id), `${resident.id}/${want.id} location`).toBe(want.location_id);
        expect(rw.configuredWantZone(want), `${resident.id}/${want.id} zone`).toBe("hearth_ring");
        expect(rw.isZoneOpen(want.zone_id)).toBe(true);
      }
    }
  });

  it("Alder builds a plan from his lowest need, runs it on the action queue as want_plan and fulfils it", async () => {
    const h = await setup();
    const rw = new ResidentWants(h.config, h.store, h.repo);
    for (let i = 0; i < 12 && !h.repo.activeResidentWant("alder"); i += 1) h.engine.advance(5);
    let want = h.repo.activeResidentWant("alder") ?? h.repo.lastResidentWant("alder");
    expect(want, "Alder should have planned a want").toBeTruthy();
    expect(want!.resident_id).toBe("alder");
    expect(want!.plan.length).toBeGreaterThan(0);
    for (const step of want!.plan) {
      expect(rw.hasRealAction(step.action_id)).toBe(true);
      expect(step.location_id).toBe(rw.actionLocation(step.action_id));
      expect(step.duration_sec).toBeGreaterThan(0);
    }
    const primaryAction = h.config.town.locations
      .flatMap((location) => location.actions)
      .find((action) => action.id === want!.action_id);
    expect(primaryAction?.need_deltas?.[want!.need_key] ?? 0).toBeGreaterThan(0);

    for (let i = 0; i < 120 && want!.status !== "fulfilled"; i += 1) {
      h.engine.advance(5);
      want = h.repo.getResidentWant(want!.id)!;
    }
    expect(want!.status).toBe("fulfilled");
    expect(want!.reason).toBe("need_met");
    expect(want!.resolved_at).toBeTruthy();
    expect(want!.reaction.length).toBeGreaterThan(10);

    const logs = h.store.listActionLogs({ limit: 1000 });
    const wantLog = logs.find((log) => log.action_type === want!.action_id && log.decision_source === "want_plan");
    expect(wantLog, "the first want step is logged with decision_source want_plan").toBeTruthy();
    if (want!.plan.length > 1) {
      const queuedLog = logs.find(
        (log) => log.action_type === want!.plan[1]!.action_id && log.decision_source === "queued",
      );
      expect(queuedLog).toBeTruthy();
    }
  });

  it("Tik and Echo tick their own needs and plans, and react to a locked zone without faking success", async () => {
    const h = await setup();
    const rw = new ResidentWants(h.config, h.store, h.repo);
    const created = rw.tickNpcResidents(1, 1000, new Date(T0).toISOString(), 1);
    expect(created.some((entry) => entry.want.resident_id === "tik" && entry.event === "created")).toBe(true);
    expect(created.some((entry) => entry.want.resident_id === "echo" && entry.event === "created")).toBe(true);
    const before = rw.summarizeResidents().find((resident) => resident.id === "tik")!.needs;
    const finished = rw.tickNpcResidents(1, 1001, new Date(T0 + 31_000).toISOString(), 40);
    expect(finished.some((entry) => entry.event === "fulfilled")).toBe(true);
    const after = rw.summarizeResidents().find((resident) => resident.id === "tik")!.needs;
    expect(after.curiosity ?? 0).toBeGreaterThan(before.curiosity ?? 0);
    const last = h.repo.lastResidentWant("tik")!;
    expect(last.status).toBe("fulfilled");
    expect(last.reaction).toContain("Tik");

    const cfg = structuredClone(h.config);
    const tik = cfg.residents.residents.find((resident) => resident.id === "tik")!;
    tik.needs = { curiosity: 0.4, social: 0.8, rest: 0.8 };
    tik.wants[0]!.zone_id = "sunken_orchard";
    cfg.town.zones!.find((zone) => zone.id === "sunken_orchard")!.unlocked = false;
    const h2 = await setup();
    h2.store.setKv(cfg.residents.state_key || "resident_wants_v1", "");
    const rw2 = new ResidentWants(cfg, h2.store, h2.repo);
    const blocked = rw2.tickNpcResidents(1, 10, new Date(T0).toISOString(), 1);
    const blockedUpdate = blocked.find((entry) => entry.want.resident_id === "tik");
    expect(blockedUpdate?.want.status).toBe("blocked");
    expect(blockedUpdate?.want.reason).toBe("zone_locked");
    expect(blockedUpdate?.want.reaction).toContain("still locked");
    cfg.town.zones!.find((zone) => zone.id === "sunken_orchard")!.unlocked = true;
    const unlocked = rw2.tickNpcResidents(1, 10 + 60, new Date(T0 + 60_000).toISOString(), 1);
    const activeUpdate = unlocked.find((entry) => entry.want.resident_id === "tik" && entry.event === "created");
    expect(activeUpdate?.want.status).toBe("active");
    expect(activeUpdate?.want.zone_id).toBe("sunken_orchard");
  });
});

describe("golf 2 — bounties reward fairly", () => {
  it("lists rewards, rejects without paying, approves once, pays once and closes fairly through the API", async () => {
    const h = await setup();
    h.store.seedExampleBounties();

    const listed = await h.app.inject({ method: "GET", url: "/api/v1/bounties" });
    expect(listed.statusCode).toBe(200);
    const listBody = json(listed);
    expect(listBody.items).toHaveLength(3);
    for (const item of listBody.items) {
      expect(item.reward_embers).toBeGreaterThan(0);
      expect(item.status).toBe("open");
    }
    const first = listBody.items.find((item: any) => item.title === "Rain on the pond");
    expect(first.reward_embers).toBe(18);

    const s1 = json(
      await h.app.inject({ method: "POST", url: `/api/v1/bounties/${first.id}/submit`, payload: SUBMIT }),
    ).submission;
    const s2 = json(
      await h.app.inject({
        method: "POST",
        url: `/api/v1/bounties/${first.id}/submit`,
        payload: { ...SUBMIT, visitor_name: "Tovie" },
      }),
    ).submission;
    const s3 = json(
      await h.app.inject({
        method: "POST",
        url: `/api/v1/bounties/${first.id}/submit`,
        payload: { ...SUBMIT, visitor_name: "Echo" },
      }),
    ).submission;
    expect(s1.moderation_status).toBe("pending");

    const rejected = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${first.id}/review`,
      payload: { submission_id: s1.id, decision: "rejected", note: "Too dark to read.", alder_reaction: "The rain is there, but I cannot see the pond." },
    });
    expect(rejected.statusCode).toBe(200);
    const rejectedBody = json(rejected);
    expect(rejectedBody.reward).toBeNull();
    expect(rejectedBody.bounty.status).toBe("open");
    expect(rejectedBody.submission.moderation_status).toBe("rejected");
    expect(rejectedBody.submission.review_note).toBe("Too dark to read.");
    expect(rejectedBody.submission.reviewed_at).toBeTruthy();
    expect(h.repo.listBountyRewards()).toHaveLength(0);
    const again = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${first.id}/review`,
      payload: { submission_id: s1.id, decision: "rejected", note: "Again." },
    });
    expect(again.statusCode).toBe(409);
    expect(json(again).error.code).toBe("ALREADY_REVIEWED");

    const approved = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${first.id}/review`,
      payload: { submission_id: s2.id, decision: "approved", note: "Clear and warm.", alder_reaction: "I can hear the rain on the reeds." },
    });
    expect(approved.statusCode).toBe(200);
    const approvedBody = json(approved);
    expect(approvedBody.bounty.status).toBe("fulfilled");
    expect(approvedBody.submission.moderation_status).toBe("approved");
    expect(approvedBody.reward).toMatchObject({
      bounty_id: first.id,
      submission_id: s2.id,
      visitor_name: "Tovie",
      amount_embers: 18,
    });
    expect(approvedBody.bounty.approved_submissions).toHaveLength(1);
    expect(h.repo.listBountyRewards()).toHaveLength(1);
    const secondApproval = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${first.id}/review`,
      payload: { submission_id: s3.id, decision: "approved", note: "Late." },
    });
    expect(secondApproval.statusCode).toBe(409);
    expect(["BOUNTY_CLOSED", "ALREADY_REVIEWED"]).toContain(json(secondApproval).error.code);
    expect(h.repo.listBountyRewards()).toHaveLength(1);
    const lateEntry = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${first.id}/submit`,
      payload: SUBMIT,
    });
    expect(lateEntry.statusCode).toBe(409);
    expect(json(lateEntry).error.code).toBe("BOUNTY_CLOSED");

    const closeFulfilled = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${first.id}/close`,
      payload: { note: "Testbounty closed after review; reward stays as proof." },
    });
    expect(closeFulfilled.statusCode).toBe(200);
    const closeFulfilledBody = json(closeFulfilled);
    expect(closeFulfilledBody.bounty.status).toBe("closed");
    expect(closeFulfilledBody.rejected_entries).toBe(1);
    expect(h.repo.listBountyRewards()).toHaveLength(1);
    expect(h.repo.listBountyRewards()[0]).toMatchObject({
      bounty_id: first.id,
      submission_id: s2.id,
      amount_embers: 18,
    });
    expect(h.repo.getBountySubmission(s2.id)).toMatchObject({ moderation_status: "approved" });
    expect(h.repo.getBountySubmission(s3.id)).toMatchObject({
      moderation_status: "rejected",
      review_note: "Testbounty closed after review; reward stays as proof.",
    });
    const closeFulfilledAgain = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${first.id}/close`,
      payload: {},
    });
    expect(closeFulfilledAgain.statusCode).toBe(409);
    expect(json(closeFulfilledAgain).error.code).toBe("BOUNTY_NOT_OPEN");

    const closeMe = h.store.raw
      .prepare("INSERT INTO bounties (title, prompt_text, status, created_day, reward_embers) VALUES (?, ?, 'open', 2, 30)")
      .run("A brittle test bounty", "Bring a small brittle thing to the board.");
    const closeId = Number(closeMe.lastInsertRowid);
    const pending = json(
      await h.app.inject({ method: "POST", url: `/api/v1/bounties/${closeId}/submit`, payload: SUBMIT }),
    ).submission;
    const closed = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${closeId}/close`,
      payload: { note: "Season ended before review." },
    });
    expect(closed.statusCode).toBe(200);
    const closedBody = json(closed);
    expect(closedBody.bounty.status).toBe("closed");
    expect(closedBody.rejected_entries).toBe(1);
    expect(h.repo.getBountySubmission(pending.id)).toMatchObject({
      moderation_status: "rejected",
      review_note: "Season ended before review.",
    });
    expect(h.repo.listBountyRewards()).toHaveLength(1);
    const closeAgain = await h.app.inject({ method: "POST", url: `/api/v1/bounties/${closeId}/close`, payload: {} });
    expect(closeAgain.statusCode).toBe(409);
    expect(json(closeAgain).error.code).toBe("BOUNTY_NOT_OPEN");
    const closedSubmit = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${closeId}/submit`,
      payload: SUBMIT,
    });
    expect(closedSubmit.statusCode).toBe(409);

    const badDecision = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${first.id}/review`,
      payload: { submission_id: s2.id, decision: "maybe" },
    });
    expect(badDecision.statusCode).toBe(400);
    const unknownSubmission = await h.app.inject({
      method: "POST",
      url: `/api/v1/bounties/${first.id}/review`,
      payload: { submission_id: 99999, decision: "rejected" },
    });
    expect(unknownSubmission.statusCode).toBe(404);
    const unknownBountyClose = await h.app.inject({ method: "POST", url: "/api/v1/bounties/99999/close", payload: {} });
    expect(unknownBountyClose.statusCode).toBe(404);
  });

  it("exposes resident wants on /api/v1/wants and /api/v1/wants/residents", async () => {
    const h = await setup();
    for (let i = 0; i < 12 && !h.repo.lastResidentWant("alder"); i += 1) h.engine.advance(5);
    const wants = await h.app.inject({ method: "GET", url: "/api/v1/wants" });
    expect(wants.statusCode).toBe(200);
    const wantsBody = json(wants);
    expect(Array.isArray(wantsBody.requests)).toBe(true);
    expect(wantsBody.residents.map((resident: any) => resident.id)).toEqual(["alder", "tik", "echo"]);
    expect(Array.isArray(wantsBody.resident_wants)).toBe(true);
    expect(wantsBody.resident_wants.some((want: any) => want.resident_id === "alder")).toBe(true);

    const residents = await h.app.inject({ method: "GET", url: "/api/v1/wants/residents" });
    expect(residents.statusCode).toBe(200);
    const residentsBody = json(residents);
    expect(residentsBody.residents).toHaveLength(3);
    expect(residentsBody.wants.length).toBeGreaterThan(0);
    expect(typeof residentsBody.active_count).toBe("number");
    expect(typeof residentsBody.fulfilled_count).toBe("number");
    const alderWant = residentsBody.wants.find((want: any) => want.resident_id === "alder");
    expect(alderWant.plan.length).toBeGreaterThan(0);
    const step = alderWant.plan[0];
    expect(h.config.town.locations.some((location) => location.id === step.location_id)).toBe(true);
    expect(h.config.town.locations.some((location) => location.actions.some((action) => action.id === step.action_id))).toBe(true);
  });
});
