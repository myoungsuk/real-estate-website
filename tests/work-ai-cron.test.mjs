// Claude 부르기 예약(1분 예약 `* * * * *`) 시험: 계약서 AI 작업(단계 4)과 글 초안(P3)을 한 곳에서 가져가 부른다.
// 2026-12-09 OpenAI에서 Claude로 옮김(사용자 결정 "1분 예약이 바로 부름"). 실제 Claude·R2·D1은 부르지 않는다(가짜 fetch·가짜 R2·node:sqlite).
// 한 번 깰 때 최대 3행(계약서는 1행까지)을 함께(Promise.allSettled) 부르는지, 켜기 값·설정·구조 번호·내부 예외에서 멈추는지를 본다.
// 계약서 작업 하나하나의 되돌리기·정산은 work-ai-jobs.test.mjs, 글 초안 하나하나는 글 초안 시험이 본다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { contractInstructions } from "../src/lib/work/contract-extract.mjs";
import { AI_POLL_CRON, AI_POLL_MAX_ROWS, CLAUDE_RUNS_PER_WAKE, CONTRACT_RUNS_PER_WAKE, runClaudeCron } from "../worker/work-ai-cron.mjs";
import { REALPRICE_CRON, handleScheduled } from "../worker/work-scheduled.mjs";
import { completed, httpError, installNetworkTrap, noClaude, sampleResult, scriptedClaude } from "./claude-fixtures.mjs";
import { AI_MAX_OUTPUT, AI_PRICES, MARK, MODEL_A, sampleContract, seedCopy, seedDeal, setupAi } from "./work-ai-test-kit.mjs";
import { estimateCostMicroUsd } from "../worker/work-ai-config.mjs";
import { NOW, nextUuid, rows, work } from "./work-test-kit.mjs";

const MINUTE = 60_000;
const AT_0300_KST = Date.parse("2026-11-17T18:00:00.000Z"); // 한국 시각 03:00 정각(매시 정각 차례)
const AT_1407_KST = Date.parse("2026-11-17T05:07:00.000Z");
const COMPLEX = { type: "complex", id: "leaders-city-5" };
const jobRows = (database) => rows(database, "SELECT * FROM ai_jobs ORDER BY created_at, group_id, run_index");
const draftRows = (database) => rows(database, "SELECT * FROM blog_drafts ORDER BY created_at, id");
const usageRows = (database) => rows(database, "SELECT day, create_requests, estimated_cost_micro_usd, input_tokens, output_tokens FROM ai_usage_daily ORDER BY day");
const collect = () => {
  const entries = [];
  return { entries, log: (entry) => entries.push(entry) };
};
const USAGE = { input_tokens: 9_000, output_tokens: 3_000 };
const isContractCall = (call) => call.body?.system === contractInstructions(1);
// 계약서 요청이면 계약서 결과, 아니면 글 초안 결과로 답한다(가져가는 순서와 상관없이).
const answer = (call) => (isContractCall(call) ? completed(sampleContract(), { model: MODEL_A, usage: USAGE }) : completed(sampleResult(), { model: MODEL_A, usage: USAGE }))(call);
const createJob = async (ctx, now = NOW) => {
  const made = await work(ctx.env, "/ai/jobs", { method: "POST", body: ctx.body, now });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  return made.json.data.groupId;
};
// 다른 거래에 계약서 사본 1장을 붙여 묶음을 하나 더 만든다(거래마다 진행 중 묶음은 하나뿐).
async function createOtherJob(ctx, now = NOW) {
  const dealId = seedDeal(ctx.database);
  const fileIds = [await seedCopy(ctx.database, ctx.r2, { dealId })];
  const made = await work(ctx.env, "/ai/jobs", { method: "POST", body: { kind: "contract_schedule", fileIds, dealId }, now });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  return made.json.data.groupId;
}
async function createDraft(ctx, now = NOW) {
  const made = await work(ctx.env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" }, now });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  return made.json.data.draft.id;
}
// 계약서 AI와 글 초안을 모두 켠 준비.
const setupBoth = (options = {}) => setupAi({ ...options, env: { WORK_BLOG_ENABLED: "true", ...options.env }, limits: { daily: 20, monthly: 100_000_000 } });

test("wrangler.jsonc의 예약 문자열은 코드 상수와 글자까지 같다(controller.cron은 설정 문자열 그대로 온다)", async () => {
  const raw = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const config = JSON.parse(raw.replace(/^\s*\/\/.*$/gmu, ""));
  assert.deepEqual(config.triggers.crons, [REALPRICE_CRON, AI_POLL_CRON]);
  assert.equal(AI_POLL_CRON, "* * * * *");
  assert.notEqual(AI_POLL_CRON, REALPRICE_CRON);
  assert.deepEqual([CLAUDE_RUNS_PER_WAKE, CONTRACT_RUNS_PER_WAKE, AI_POLL_MAX_ROWS], [3, 1, 10]);
});

test("켜기 값이 둘 다 없으면 env.WORK_DB에 손도 대지 않고 끝난다(03:00 정각에도 D1 0번·외부 요청 0번·로그 0줄)", async (t) => {
  installNetworkTrap(t);
  for (const flag of [undefined, "false", "TRUE", "1", ""]) {
    let touched = 0;
    const trap = { prepare() { touched += 1; throw new Error("D1에 손댐"); }, batch() { touched += 1; throw new Error("D1에 손댐"); } };
    const env = {
      WORK_TOOLS_ENABLED: "true",
      WORK_AI_ENABLED: flag,
      WORK_BLOG_ENABLED: flag,
      get WORK_DB() { touched += 1; return trap; },
      get WORK_FILES() { touched += 1; return null; },
    };
    const { entries, log } = collect();
    for (const scheduledTime of [AT_0300_KST, AT_1407_KST]) {
      assert.deepEqual(await handleScheduled({ cron: AI_POLL_CRON, scheduledTime }, env, {}, { log }), { outcome: "disabled" });
    }
    assert.deepEqual(await runClaudeCron(env, { log }), { outcome: "disabled" });
    assert.equal(touched, 0, `켜기 값 ${String(flag)}: WORK_DB·WORK_FILES 접근 0번`);
    assert.deepEqual(entries, []);
  }
});

test("켜져 있고 열린 행이 없으면 표마다 D1 조회 1번으로 끝난다(03:00 정각에도 정리 코드는 이 예약에서 돌지 않음)", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  // 3년 넘은 감사 기록: `*/10` 예약의 03:00 차례라면 지워질 행이다.
  ctx.database.prepare("INSERT INTO audit_events (at, actor_email, action, request_id, outcome) VALUES ('2020-01-01T00:00:00.000Z', 'owner@example.com', 'customer.view', 'old', 'ok')").run();
  const { entries, log } = collect();
  const before = ctx.db.stats.statements;
  const result = await handleScheduled({ cron: AI_POLL_CRON, scheduledTime: AT_0300_KST }, ctx.env, {}, { log, now: () => AT_0300_KST });
  assert.deepEqual(result, { outcome: "idle", polled: 0 }, "글 초안이 꺼져 있으면 blog 칸 없음");
  assert.equal(ctx.db.stats.statements - before, 1, "열린 행 조회 1번뿐(구조 번호·정리 문장 없음)");
  assert.deepEqual(ctx.db.stats.batches, [], "쓰기 0");
  assert.equal(rows(ctx.database, "SELECT count(*) AS n FROM audit_events WHERE request_id = 'old'")[0].n, 1, "감사 3년 삭제는 이 예약의 몫이 아님");
  assert.deepEqual(entries, [], "할 일이 없으면 로그도 없음");

  const both = await setupBoth();
  const beforeBoth = both.db.stats.statements;
  const idle = await runClaudeCron(both.env, { now: () => NOW, log, claudeFetch: noClaude().fetcher });
  assert.deepEqual(idle, { outcome: "idle", polled: 0, blog: { outcome: "idle", polled: 0 } });
  assert.equal(both.db.stats.statements - beforeBoth, 2, "표마다 1번");
  assert.deepEqual(entries, []);
});

test("화면을 닫아도 1분 예약이 queued 작업을 가져가 Claude를 부르고 결과를 D1에 적는다. 로그는 개수뿐이다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  const groupId = await createJob(ctx);
  const { entries, log } = collect();
  const ai = scriptedClaude([answer]);
  const run = (now, fetcher) => handleScheduled({ cron: AI_POLL_CRON, scheduledTime: now }, ctx.env, {}, { log, now: () => now, claudeFetch: fetcher, randomUUID: nextUuid });

  const result = await run(NOW + MINUTE, ai.fetcher);
  assert.deepEqual(result, { outcome: "ok", polled: 1, changed: 0, failed: 0, ran: 1, completed: 1, failedRuns: 0, unknown: 0, skipped: 0, errors: 0 });
  assert.equal(ai.calls.length, 1);
  assert.deepEqual(ai.violations, []);
  const jobs = jobRows(ctx.database);
  assert.deepEqual(jobs.map((row) => [row.status, row.input_tokens, row.output_tokens]), [["completed", 9_000, 3_000]]);
  const actual = estimateCostMicroUsd(AI_PRICES[MODEL_A], 9_000, 3_000);
  const settled = [{ day: "2026-11-17", create_requests: 1, estimated_cost_micro_usd: actual, input_tokens: 9_000, output_tokens: 3_000 }];
  assert.deepEqual(usageRows(ctx.database), settled);
  assert.equal(rows(ctx.database, "SELECT count(*) AS n FROM audit_events WHERE action = 'ai.view'")[0].n, 0, "예약은 열람이 아니라 감사를 남기지 않음");

  assert.deepEqual(await run(NOW + 2 * MINUTE, noClaude().fetcher), { outcome: "idle", polled: 0 });
  assert.deepEqual(usageRows(ctx.database), settled);

  const summary = entries.filter((entry) => entry.event === "ai_poll_cron");
  assert.deepEqual(summary, [{ event: "ai_poll_cron", polled: 1, changed: 0, failed: 0, ran: 1 }]);
  const logText = JSON.stringify(entries);
  for (const secret of [MARK.title, MARK.key, MARK.property, MARK.quote, jobs[0].openai_response_id, ctx.dealId, groupId, ...ctx.fileIds]) assert.equal(logText.includes(secret), false, secret);

  // 그 뒤 화면을 열면 Claude를 다시 부르지 않고 저장된 결과를 받는다.
  const view = await work(ctx.env, `/ai/jobs/${groupId}`, { now: NOW + 30 * MINUTE });
  assert.equal(view.json.data.group.status, "ready");
  assert.deepEqual(view.json.data.jobs.map((job) => job.result), [sampleContract()]);
});

test("한 번 깰 때 최대 3행을 가져가고 계약서는 1행까지다(나머지는 오래된 글 초안). 남은 행은 다음 분에 가져간다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupBoth();
  const firstJob = await createJob(ctx, NOW);
  const secondJob = await createOtherJob(ctx, NOW + 1);
  const drafts = [];
  for (let index = 0; index < 3; index += 1) drafts.push(await createDraft(ctx, NOW + 2 + index));

  const ai = scriptedClaude(Array.from({ length: 5 }, () => answer));
  const first = await runClaudeCron(ctx.env, { now: () => NOW + MINUTE, claudeFetch: ai.fetcher, randomUUID: nextUuid, log: () => {} });
  assert.equal(ai.calls.length, CLAUDE_RUNS_PER_WAKE);
  assert.equal(ai.calls.filter(isContractCall).length, CONTRACT_RUNS_PER_WAKE, "계약서는 1행까지");
  assert.deepEqual([first.ran, first.completed, first.blog.ran], [1, 1, 2]);
  const statusOf = () => [
    jobRows(ctx.database).map((row) => [row.group_id, row.status]),
    draftRows(ctx.database).map((row) => [row.id, row.status]),
  ];
  assert.deepEqual(statusOf(), [
    [[firstJob, "completed"], [secondJob, "queued"]],
    [[drafts[0], "completed"], [drafts[1], "completed"], [drafts[2], "queued"]],
  ], "오래된 것부터");

  const second = await runClaudeCron(ctx.env, { now: () => NOW + 2 * MINUTE, claudeFetch: ai.fetcher, randomUUID: nextUuid, log: () => {} });
  assert.deepEqual([second.ran, second.blog.ran], [1, 1]);
  assert.equal(ai.calls.length, 5);
  assert.equal(ai.remaining(), 0);
  assert.deepEqual(statusOf()[0].map(([, status]) => status), ["completed", "completed"]);
  assert.deepEqual(statusOf()[1].map(([, status]) => status), ["completed", "completed", "completed"]);
});

test("3행은 차례로가 아니라 함께 부른다(셋이 모두 시작한 뒤에야 답이 옴): 차례로 부르면 첫 요청이 2초 뒤 실패해 시험이 떨어진다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupBoth();
  await createJob(ctx, NOW);
  await createDraft(ctx, NOW + 1);
  await createDraft(ctx, NOW + 2);
  let started = 0;
  let release;
  const allStarted = new Promise((resolve) => {
    release = resolve;
  });
  const barrier = async (call) => {
    started += 1;
    if (started === CLAUDE_RUNS_PER_WAKE) release();
    let timer;
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new TypeError("fetch failed")), 2_000);
    });
    try {
      await Promise.race([allStarted, late]);
    } finally {
      clearTimeout(timer);
    }
    return answer(call);
  };
  const ai = scriptedClaude([barrier, barrier, barrier]);
  const result = await runClaudeCron(ctx.env, { now: () => NOW + MINUTE, claudeFetch: ai.fetcher, randomUUID: nextUuid, log: () => {} });
  assert.equal(started, 3);
  assert.deepEqual([result.completed, result.blog.completed], [1, 2], "셋 다 끝까지 받음");
  assert.deepEqual(jobRows(ctx.database).map((row) => row.status), ["completed"]);
  assert.deepEqual(draftRows(ctx.database).map((row) => row.status), ["completed", "completed"]);
});

test("한 행의 실패·예외가 같은 차례의 다른 행을 막지 않는다(allSettled)", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupBoth();
  await createJob(ctx, NOW);
  await createDraft(ctx, NOW + 1);
  await createDraft(ctx, NOW + 2);
  // 계약서는 시작 전 500(되돌림), 글 초안 둘은 정상.
  const ai = scriptedClaude(Array.from({ length: 3 }, () => (call) => (isContractCall(call) ? httpError(500)()(call) : answer(call))));
  const result = await runClaudeCron(ctx.env, { now: () => NOW + MINUTE, claudeFetch: ai.fetcher, randomUUID: nextUuid, log: () => {} });
  assert.deepEqual([result.failed, result.ran, result.failedRuns, result.blog.completed], [0, 1, 1, 2], "실패로 닫힌 행(failedRuns)과 예외 수(failed)는 따로 셈");
  assert.deepEqual(jobRows(ctx.database).map((row) => [row.status, row.error_code]), [["failed", "AI_UPSTREAM_DOWN"]]);
  assert.deepEqual(draftRows(ctx.database).map((row) => row.status), ["completed", "completed"]);
});

test("한 표를 읽다 예외가 나도 다른 표는 그 차례에 그대로 돈다(작업 행이 깨지면 글 초안은 완료, 글 초안이 깨지면 계약서는 완료)", async (t) => {
  installNetworkTrap(t);
  for (const [table, brokenSide, okSide] of [["ai_jobs", "ai", "blog"], ["blog_drafts", "blog", "ai"]]) {
    const ctx = await setupBoth();
    await createJob(ctx, NOW);
    await createDraft(ctx, NOW + 1);
    const pattern = new RegExp(`FROM ${table}\\b`, "u");
    const broken = { ...ctx.db, prepare: (sql) => {
      if (pattern.test(sql)) throw new Error(`ZZSECRET ${MARK.title}`);
      return ctx.db.prepare(sql);
    } };
    const ai = scriptedClaude([answer]);
    const { entries, log } = collect();
    const result = await runClaudeCron({ ...ctx.env, WORK_DB: broken }, { now: () => NOW + MINUTE, claudeFetch: ai.fetcher, randomUUID: nextUuid, log });
    const sides = { ai: { ...result, blog: undefined }, blog: result.blog };
    delete sides.ai.blog;
    const code = brokenSide === "ai" ? "AI_CRON_INTERNAL" : "BLOG_CRON_INTERNAL";
    assert.deepEqual(sides[brokenSide], { outcome: "internal_error", code }, table);
    assert.deepEqual([sides[okSide].outcome, sides[okSide].completed, sides[okSide].ran], ["ok", 1, 1], `${table}: 다른 표는 완료`);
    assert.equal(ai.calls.length, 1, `${table}: 깨지지 않은 표의 한 행만 부름`);
    assert.deepEqual(entries.filter((entry) => entry.level === "warn"), [{ event: brokenSide === "ai" ? "ai_poll_cron" : "blog_poll_cron", level: "warn", code }]);
    assert.equal(JSON.stringify(entries).includes("ZZSECRET"), false);
    const okStatus = okSide === "ai" ? jobRows(ctx.database)[0].status : draftRows(ctx.database)[0].status;
    assert.equal(okStatus, "completed", table);
  }
});

test("켜기 값은 표마다 따로 본다: 글 초안만 켜면 계약서 작업 행은 그대로이고, 계약서만 켜면 글 초안은 그대로다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupBoth();
  await createJob(ctx, NOW);
  await createDraft(ctx, NOW + 1);
  const blogOnly = { ...ctx.env, WORK_AI_ENABLED: undefined };
  const ai = scriptedClaude([answer]);
  const onlyBlog = await runClaudeCron(blogOnly, { now: () => NOW + MINUTE, claudeFetch: ai.fetcher, randomUUID: nextUuid, log: () => {} });
  assert.equal(onlyBlog.outcome, "disabled");
  assert.equal(onlyBlog.blog.completed, 1);
  assert.equal(ai.calls.filter(isContractCall).length, 0);
  assert.deepEqual(jobRows(ctx.database).map((row) => row.status), ["queued"]);

  const contractOnly = { ...ctx.env, WORK_BLOG_ENABLED: undefined };
  await createDraft(ctx, NOW + 2);
  const ai2 = scriptedClaude([answer]);
  const onlyAi = await runClaudeCron(contractOnly, { now: () => NOW + MINUTE, claudeFetch: ai2.fetcher, randomUUID: nextUuid, log: () => {} });
  assert.equal(onlyAi.completed, 1);
  assert.equal(Object.hasOwn(onlyAi, "blog"), false);
  assert.equal(ai2.calls.length, 1);
  assert.deepEqual(draftRows(ctx.database).map((row) => row.status), ["completed", "queued"]);
});

test("`*/10` 예약은 AI 작업을 건드리지 않고, 1분 예약은 실거래가 받기를 부르지 않는다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  await createJob(ctx);
  const before = jobRows(ctx.database);
  const { entries, log } = collect();
  assert.deepEqual(await handleScheduled({ cron: REALPRICE_CRON, scheduledTime: AT_1407_KST }, ctx.env, {}, { log, now: () => NOW + MINUTE, claudeFetch: noClaude().fetcher }), { outcome: "disabled" });
  assert.deepEqual(jobRows(ctx.database), before);

  // 실거래가를 켜 둔 env로 1분 예약을 돌려도 rt_* 표·실행 기록에 손대지 않는다.
  const realpriceEnv = { ...ctx.env, WORK_REALPRICE_ENABLED: "true", MOLIT_RT_SERVICE_KEY: "ZZMOLIT-0000000000000000" };
  const ai = scriptedClaude([answer]);
  const result = await handleScheduled({ cron: AI_POLL_CRON, scheduledTime: AT_1407_KST }, realpriceEnv, {}, { log, now: () => NOW + MINUTE, claudeFetch: ai.fetcher, randomUUID: nextUuid });
  assert.equal(result.completed, 1);
  assert.equal(rows(ctx.database, "SELECT count(*) AS n FROM rt_fetch_runs")[0].n, 0);
  assert.equal(rows(ctx.database, "SELECT count(*) AS n FROM rt_fetch_months")[0].n, 0);
  assert.equal(entries.some((entry) => entry.event === "realprice_cron"), false);
  assert.deepEqual(await handleScheduled({ cron: "*/1 * * * *", scheduledTime: AT_1407_KST }, ctx.env, {}, { log }), { outcome: "unknown_cron" }, "글자가 다른 예약은 모르는 예약");
});

test("켰지만 다른 설정이 빠지면 D1 문장 없이 끝나고, 경고는 매시 정각 차례에만 1줄 남긴다", async (t) => {
  installNetworkTrap(t);
  for (const extra of [{ ANTHROPIC_API_KEY: undefined }, { ANTHROPIC_EFFORT: undefined }, { WORK_FILES_ENABLED: undefined }, { WORK_TOOLS_ENABLED: undefined }, { ANTHROPIC_PRICES_JSON: "{}" }]) {
    const ctx = await setupAi({ env: extra });
    const { entries, log } = collect();
    const before = ctx.db.stats.statements;
    assert.deepEqual(await handleScheduled({ cron: AI_POLL_CRON, scheduledTime: AT_1407_KST }, ctx.env, {}, { log }), { outcome: "config" });
    assert.deepEqual(entries, []);
    assert.deepEqual(await handleScheduled({ cron: AI_POLL_CRON, scheduledTime: AT_0300_KST }, ctx.env, {}, { log }), { outcome: "config" });
    assert.deepEqual(entries, [{ event: "ai_poll_cron", level: "warn", code: "AI_CRON_CONFIG" }]);
    assert.equal(ctx.db.stats.statements, before, "D1 문장 0");
  }
});

test("구조 번호가 코드와 다르면 열린 행이 있어도 Claude를 부르지 않고 행을 고치지 않는다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupBoth();
  await createJob(ctx);
  await createDraft(ctx, NOW + 1);
  const before = [jobRows(ctx.database), draftRows(ctx.database)];
  ctx.database.prepare("UPDATE settings SET value_json = '99' WHERE key = 'schema_version'").run();
  const { entries, log } = collect();
  const ai = noClaude();
  assert.deepEqual(await runClaudeCron(ctx.env, { now: () => NOW + MINUTE, claudeFetch: ai.fetcher, log }), { outcome: "schema", polled: 0, blog: { outcome: "schema", polled: 0 } });
  assert.deepEqual([jobRows(ctx.database), draftRows(ctx.database)], before);
  assert.equal(ai.calls.length, 0);
  assert.deepEqual(entries, [{ event: "ai_poll_cron", level: "warn", code: "AI_CRON_SCHEMA" }, { event: "blog_poll_cron", level: "warn", code: "BLOG_CRON_SCHEMA" }]);
});

test("한 차례에 열린 행을 10개까지만 정리하고(오래 손대지 않은 것부터), 한 행의 적기 실패가 다른 행을 막지 않는다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  const at = new Date(NOW).toISOString();
  const insert = ctx.database.prepare(`INSERT INTO ai_jobs (id, group_id, run_index, pair_mode, kind, status, openai_response_id, lease_until, model, reasoning_effort, input_file_ids,
    input_tokens, output_tokens, created_at, updated_at) VALUES (?, ?, 1, 'cross', 'contract_schedule', 'in_progress', ?, ?, ?, 'max', '[]', 1000, ?, ?, ?)`);
  for (let index = 0; index < AI_POLL_MAX_ROWS + 2; index += 1) {
    insert.run(nextUuid(), nextUuid(), `resp_x${index}`, new Date(NOW + 60 * MINUTE).toISOString(), MODEL_A, AI_MAX_OUTPUT, at, new Date(NOW + index).toISOString());
  }
  let batches = 0;
  const flaky = { ...ctx.db, batch: async (statements) => { batches += 1; if (batches === 1) throw new Error("ZZSECRET D1 실패"); return ctx.db.batch(statements); } };
  const { entries, log } = collect();
  const result = await runClaudeCron({ ...ctx.env, WORK_DB: flaky }, { now: () => NOW + MINUTE, claudeFetch: noClaude().fetcher, log });
  assert.deepEqual([result.outcome, result.polled, result.changed, result.failed, result.ran], ["ok", AI_POLL_MAX_ROWS, AI_POLL_MAX_ROWS - 1, 1, 0]);
  const open = rows(ctx.database, "SELECT openai_response_id AS id FROM ai_jobs WHERE status = 'in_progress' ORDER BY updated_at").map((row) => row.id);
  assert.deepEqual(open, ["resp_x0", "resp_x10", "resp_x11"], "적기 실패 1행 + 이번 차례에 보지 않은 2행");
  assert.equal(JSON.stringify(entries).includes("ZZSECRET"), false);
});

test("내부 예외는 밖으로 나가지 않고 고정 코드만 남긴다(오류 글·D1 내용 없음)", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  const broken = { ...ctx.db, prepare() { throw new Error(`ZZSECRET ${MARK.title}`); } };
  const { entries, log } = collect();
  const result = await handleScheduled({ cron: AI_POLL_CRON, scheduledTime: AT_1407_KST }, { ...ctx.env, WORK_DB: broken }, {}, { log });
  assert.deepEqual(result, { outcome: "internal_error", code: "AI_CRON_INTERNAL" });
  assert.deepEqual(entries, [{ event: "ai_poll_cron", level: "warn", code: "AI_CRON_INTERNAL" }]);
});
