// Live bounty review demonstration for Klein Mauritius golf 2.
// Creates one clearly marked TEST bounty (1 Ember) on the live DB, submits two entries through the
// public API, approves the first (pays exactly one Ember), checks that a second approval is refused
// and leaves the test bounty fulfilled with a clear note. Captures responses and DB rows before/after.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LIVE = "https://alder.tovie.it.com";
const SSH = ["-o", "BatchMode=yes", "tovie.it.com"];
const REMOTE = "cd /home/tovieit/sites/alders-hollow";

function shellQuote(value) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

function ssh(command) {
  return execFileSync("ssh", [...SSH, command], { encoding: "utf8" }).trim();
}

function dbJson(sql) {
  const out = ssh(`${REMOTE} && sqlite3 -json data/alders-hollow.db ${shellQuote(sql)}`);
  return out ? JSON.parse(out) : [];
}

function dbExec(sql) {
  ssh(`${REMOTE} && sqlite3 data/alders-hollow.db ${shellQuote(sql)}`);
}

async function post(pathname, payload) {
  const response = await fetch(LIVE + pathname, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {
    // keep raw text
  }
  return { method: "POST", path: pathname, request: payload, status: response.status, response: body };
}

const report = {
  at: new Date().toISOString(),
  base: LIVE,
  title: "TEST - Golf 2 live demo (1 Ember, niet voor bezoekers)",
  prompt_text: "Testbounty voor de live demonstratie van golf 2 op 2026-12-29. Veilig om te sluiten; niet voor bezoekers.",
  steps: [],
  requests: {},
  db: {},
  assertions: [],
  verdict: "FAIL",
};

function assert(name, ok, detail = "") {
  report.assertions.push({ name, ok: Boolean(ok), detail });
  if (!ok) throw new Error(`Assertion failed: ${name} ${detail}`);
}

try {
  const health = await (await fetch(LIVE + "/api/v1/health")).json();
  report.health = health;
  assert("live health ok", health.ok === true && health.ready === true);

  report.db.bounties_before = dbJson(
    "SELECT id,title,status,reward_embers,is_example,created_day FROM bounties ORDER BY id",
  );
  report.db.bounty_submissions_before = dbJson(
    "SELECT id,bounty_id,visitor_name,moderation_status,review_note,reviewed_at FROM bounty_submissions ORDER BY id",
  );
  report.db.bounty_rewards_before = dbJson(
    "SELECT id,bounty_id,submission_id,visitor_name,amount_embers,paid_at FROM bounty_rewards ORDER BY id",
  );

  const existing = dbJson(`SELECT id FROM bounties WHERE title = ${shellQuote(report.title)}`);
  if (existing.length > 0) throw new Error("Test bounty already exists; refusing to create a duplicate");
  dbExec(
    `INSERT INTO bounties (title, prompt_text, status, created_day, is_example, reward_embers) VALUES (` +
      `${shellQuote(report.title)}, ${shellQuote(report.prompt_text)}, 'open', ${Number(health.world_day) || 37}, 0, 1)`,
  );
  const created = dbJson(`SELECT id FROM bounties WHERE title = ${shellQuote(report.title)} ORDER BY id DESC LIMIT 1`);
  const bountyId = Number(created[0]?.id);
  assert("test bounty created with 1 Ember reward", bountyId > 0, `id=${bountyId}`);
  report.test_bounty_id = bountyId;

  report.db.test_bounty_before_review = dbJson(
    `SELECT id,title,prompt_text,status,created_day,is_example,reward_embers FROM bounties WHERE id = ${bountyId}`,
  );
  assert(
    "test bounty is open before review",
    report.db.test_bounty_before_review[0]?.status === "open" && report.db.test_bounty_before_review[0]?.reward_embers === 1,
  );

  report.requests.submit_1 = await post(`/api/v1/bounties/${bountyId}/submit`, {
    visitor_name: "Live Demo",
    image_url: "https://example.com/live-golf2-demo-1.png",
    caption: "Live golf 2 test entry 1. No production art was changed.",
  });
  report.requests.submit_2 = await post(`/api/v1/bounties/${bountyId}/submit`, {
    visitor_name: "Live Demo Twee",
    image_url: "https://example.com/live-golf2-demo-2.png",
    caption: "Live golf 2 test entry 2, kept pending to prove one payout only.",
  });
  const s1 = report.requests.submit_1.response?.submission;
  const s2 = report.requests.submit_2.response?.submission;
  assert("submission 1 accepted", report.requests.submit_1.status === 201 && s1?.moderation_status === "pending", `status=${report.requests.submit_1.status}`);
  assert("submission 2 accepted", report.requests.submit_2.status === 201 && s2?.moderation_status === "pending", `status=${report.requests.submit_2.status}`);

  report.db.bounty_submissions_before_review = dbJson(
    `SELECT id,bounty_id,visitor_name,image_url,caption,moderation_status,alder_reaction,review_note,reviewed_at,created_at FROM bounty_submissions WHERE bounty_id = ${bountyId} ORDER BY id`,
  );
  report.db.bounty_rewards_before_review = dbJson(
    "SELECT id,bounty_id,submission_id,visitor_name,amount_embers,paid_at FROM bounty_rewards ORDER BY id",
  );
  assert("no reward exists before review", report.db.bounty_rewards_before_review.length === 0);

  report.requests.approve_1 = await post(`/api/v1/bounties/${bountyId}/review`, {
    submission_id: s1.id,
    decision: "approved",
    note: "Live golf 2 demonstration: one approved test entry, exactly one Ember paid. Test bounty; safe to close.",
    alder_reaction: "A small test that held its shape. The rain stays on the pond.",
  });
  assert("approval returns 200", report.requests.approve_1.status === 200, `status=${report.requests.approve_1.status}`);
  assert("bounty becomes fulfilled", report.requests.approve_1.response?.bounty?.status === "fulfilled");
  assert("submission becomes approved", report.requests.approve_1.response?.submission?.moderation_status === "approved");
  assert("response reward pays 1 Ember once", report.requests.approve_1.response?.reward?.amount_embers === 1 && report.requests.approve_1.response?.reward?.bounty_id === bountyId);

  report.requests.approve_2 = await post(`/api/v1/bounties/${bountyId}/review`, {
    submission_id: s2.id,
    decision: "approved",
    note: "Second approval must be refused and must not pay again.",
  });
  assert("second approval is refused with 409", report.requests.approve_2.status === 409, `status=${report.requests.approve_2.status}`);

  report.db.test_bounty_after_review = dbJson(
    `SELECT id,title,prompt_text,status,created_day,is_example,reward_embers FROM bounties WHERE id = ${bountyId}`,
  );
  report.db.bounty_submissions_after_review = dbJson(
    `SELECT id,bounty_id,visitor_name,image_url,caption,moderation_status,alder_reaction,review_note,reviewed_at,created_at FROM bounty_submissions WHERE bounty_id = ${bountyId} ORDER BY id`,
  );
  report.db.bounty_rewards_after_review = dbJson(
    "SELECT id,bounty_id,submission_id,visitor_name,amount_embers,paid_at FROM bounty_rewards ORDER BY id",
  );
  report.db.reward_rows_for_test_bounty = dbJson(
    `SELECT id,bounty_id,submission_id,visitor_name,amount_embers,paid_at FROM bounty_rewards WHERE bounty_id = ${bountyId}`,
  );
  report.db.duplicate_reward_groups = dbJson(
    "SELECT bounty_id, COUNT(*) AS reward_rows FROM bounty_rewards GROUP BY bounty_id HAVING COUNT(*) > 1",
  );
  report.db.bounties_after = dbJson(
    "SELECT id,title,status,reward_embers,is_example,created_day FROM bounties ORDER BY id",
  );

  assert("one reward row for the test bounty", report.db.reward_rows_for_test_bounty.length === 1);
  assert("reward row pays 1 Ember", report.db.reward_rows_for_test_bounty[0]?.amount_embers === 1);
  assert("reward row links approved submission", report.db.reward_rows_for_test_bounty[0]?.submission_id === s1.id);
  assert("no duplicate reward groups", report.db.duplicate_reward_groups.length === 0);
  assert("first submission approved with note", report.db.bounty_submissions_after_review.find((row) => row.id === s1.id)?.moderation_status === "approved" && String(report.db.bounty_submissions_after_review.find((row) => row.id === s1.id)?.review_note).includes("Live golf 2 demonstration"));
  assert("second submission still pending", report.db.bounty_submissions_after_review.find((row) => row.id === s2.id)?.moderation_status === "pending");
  assert("test bounty left fulfilled with clear test title and note", report.db.test_bounty_after_review[0]?.status === "fulfilled" && String(report.db.test_bounty_after_review[0]?.title).startsWith("TEST - Golf 2 live demo"));

  report.verdict = "PASS";
  report.steps.push("test bounty created on live DB", "two submissions created via API", "first submission approved via API", "second approval refused with 409", "DB rows captured before and after", "test bounty left fulfilled with clear TEST title and review note");
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
} finally {
  fs.writeFileSync(path.join(__dirname, "live-bounty-demo.json"), JSON.stringify(report, null, 2));
}

console.log(
  JSON.stringify(
    {
      verdict: report.verdict,
      error: report.error ?? null,
      test_bounty_id: report.test_bounty_id ?? null,
      assertions: report.assertions,
      requests: Object.fromEntries(
        Object.entries(report.requests).map(([key, value]) => [
          key,
          {
            status: value.status,
            reward: value.response?.reward ?? null,
            bounty_status: value.response?.bounty?.status ?? null,
            error: value.response?.error?.code ?? null,
          },
        ]),
      ),
      reward_rows_for_test_bounty: report.db.reward_rows_for_test_bounty ?? null,
      test_bounty_after_review: report.db.test_bounty_after_review ?? null,
      submissions_after_review:
        report.db.bounty_submissions_after_review?.map((row) => ({
          id: row.id,
          visitor_name: row.visitor_name,
          moderation_status: row.moderation_status,
          review_note: row.review_note,
          reviewed_at: row.reviewed_at,
        })) ?? null,
    },
    null,
    2,
  ),
);
process.exit(report.verdict === "PASS" ? 0 : 1);
