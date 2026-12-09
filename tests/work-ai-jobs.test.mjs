// 단계 4 AI 작업 API (가) 시험: 계약서 한 번 읽기 작업 만들기·조회·취소·목록, 1분 예약이 가져가 Claude를 부르기, 한도, 켜기 값(설계서 14.3 ~ 14.5절).
// 2026-12-09 OpenAI에서 Claude로 옮김(사용자 결정 "1분 예약이 바로 부름"): 만들기는 한도를 예약하고 queued 행만 넣고(R2·Claude 0번),
// 1분 예약(runClaudeCron)이 행을 가져가 사진을 읽어 Claude를 1번 부른다. 예약 되돌리기 기준은 "스트림이 시작됐는가"다(대장 확정판).
// 2026-11-24 전에 만든 두 번 읽기 묶음(행 2개, OpenAI resp_ ID)은 D1에 직접 넣어 조회·목록·닫기를 본다.
// 실제 Claude·R2·D1은 부르지 않는다(가짜 fetch·가짜 R2·node:sqlite). 전역 fetch는 덫으로 바꿔 실제 외부 요청 0번을 확인한다.
import assert from "node:assert/strict";
import test from "node:test";
import { contractInstructions, contractResultSchema } from "../src/lib/work/contract-extract.mjs";
import { CLAUDE_IMAGE_RAW_MAX_BYTES, IMAGE_TOKENS_PER_PHOTO, estimateCostMicroUsd } from "../worker/work-ai-config.mjs";
import { runClaudeCron } from "../worker/work-ai-cron.mjs";
import { AI_CLAIM_LEASE_MS, AI_MAX_FILES, AI_MAX_TOTAL_BYTES, AI_QUEUE_MAX_MS, estimateContractInputTokens, runContractJob } from "../worker/work-ai-jobs.mjs";
import {
  FAKE_CLAUDE_KEY,
  FAKE_FALLBACK_MODEL,
  FALLBACK_BETA,
  completed,
  hangBeforeHeaders,
  httpError,
  installNetworkTrap,
  maxTokens,
  networkError,
  noClaude,
  refusal,
  scriptedClaude,
  stallAfterStart,
  streamBreak,
  streamErrorEvent,
} from "./claude-fixtures.mjs";
import { AI_MAX_OUTPUT, AI_PRICES, MARK, MODEL_A, MODEL_B, fakeImage, sampleContract, seedCopy, seedDeal, setupAi } from "./work-ai-test-kit.mjs";
import { handleAdminApi } from "../worker/admin-api.mjs";
import { NOW, ORIGIN, authenticate, nextUuid, rows, signToken, work } from "./work-test-kit.mjs";

const DAY = "2026-11-17"; // NOW의 한국 날짜
const MINUTE = 60_000;
const usageRows = (database) => rows(database, "SELECT day, create_requests, estimated_cost_micro_usd, input_tokens, output_tokens FROM ai_usage_daily ORDER BY day");
const jobRows = (database) => rows(database, "SELECT * FROM ai_jobs ORDER BY created_at, group_id, run_index");
const audits = (database, action) => rows(database, "SELECT action, target_type, target_id, outcome, reason FROM audit_events WHERE action = ? ORDER BY seq", action);
const count = (database, table) => rows(database, `SELECT count(*) AS n FROM ${table}`)[0].n;
// 한 번 읽기의 예약 비용·입력 토큰(모델 A, 1회째 지시문·스키마).
const reservedTokens = (pages) => estimateContractInputTokens(1, pages);
const reservedFor = (pages, model = MODEL_A) => estimateCostMicroUsd(AI_PRICES[model], reservedTokens(pages), AI_MAX_OUTPUT);
const post = (ctx, options = {}) => work(ctx.env, "/ai/jobs", { method: "POST", body: ctx.body, ...options });
const getGroup = (ctx, groupId, options = {}) => work(ctx.env, `/ai/jobs/${groupId}`, options);
const cancel = (ctx, groupId, options = {}) => work(ctx.env, `/ai/jobs/${groupId}/cancel`, { method: "POST", body: {}, ...options });
// 1분 예약 한 번(기본: 만든 지 1분 뒤).
const runCron = (ctx, ai, { now = NOW + MINUTE, log = () => {}, timeoutMs } = {}) =>
  runClaudeCron(ctx.env, { now: () => now, claudeFetch: (ai ?? noClaude()).fetcher, log, randomUUID: nextUuid, claudeTimeoutMs: timeoutMs });
const USAGE = { input_tokens: 9_000, output_tokens: 3_000 };
const ACTUAL = estimateCostMicroUsd(AI_PRICES[MODEL_A], 9_000, 3_000);
// 계약서 모델 이름으로 답하는 가짜 응답(가짜 기본 모델 이름은 글 초안용이라 단가표에 없음).
const done = (result = sampleContract(), options = {}) => completed(result, { model: MODEL_A, usage: USAGE, ...options });
const noTokens = (value) => assert.equal(/token/iu.test(JSON.stringify(value)), false, "응답에 토큰 수를 내보내지 않음");
const usageOnly = (database) => usageRows(database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]);

// 만들어 둔 queued 묶음 하나. 돌려주는 값: ctx + groupId.
async function queuedGroup(options = {}) {
  const ctx = await setupAi(options);
  const made = await post(ctx);
  assert.equal(made.status, 201);
  return { ...ctx, groupId: made.json.data.groupId };
}

// 2026-11-24 전에 만든 두 번 읽기 묶음(행 2개, pair_mode 있음, OpenAI resp_ ID)을 D1에 직접 넣는다. 열린 행의 토큰 칸은 예약값, 예약 비용은 사용량 행에 더해 둔다.
const LEGACY_INPUT = 1_000;
const LEGACY_RESERVED = [MODEL_A, MODEL_B].map((model) => estimateCostMicroUsd(AI_PRICES[model], LEGACY_INPUT, AI_MAX_OUTPUT));
function seedLegacyGroup(ctx, { pairMode = "cross", responseIds = ["resp_old_a", "resp_old_b"], at = NOW, status = "in_progress" } = {}) {
  const groupId = nextUuid();
  const iso = new Date(at).toISOString();
  [MODEL_A, MODEL_B].forEach((model, index) => {
    ctx.database.prepare(`INSERT INTO ai_jobs (id, group_id, run_index, pair_mode, kind, status, openai_response_id, lease_until, model, reasoning_effort, input_file_ids,
      input_tokens, output_tokens, created_at, updated_at) VALUES (?, ?, ?, ?, 'contract_schedule', ?, ?, ?, ?, 'max', ?, ?, ?, ?, ?)`).run(
      nextUuid(), groupId, index + 1, pairMode, status, responseIds[index], new Date(at + 60 * MINUTE).toISOString(), model, JSON.stringify(ctx.fileIds), LEGACY_INPUT, AI_MAX_OUTPUT, iso, iso,
    );
  });
  ctx.database.prepare(`INSERT INTO ai_usage_daily (day, create_requests, estimated_cost_micro_usd) VALUES (?, 2, ?)
    ON CONFLICT(day) DO UPDATE SET create_requests = create_requests + 2, estimated_cost_micro_usd = estimated_cost_micro_usd + excluded.estimated_cost_micro_usd`).run(DAY, LEGACY_RESERVED[0] + LEGACY_RESERVED[1]);
  return groupId;
}

// ── 켜기 값·설정 ──

test("AI 켜기 값·키·파일 기능·모델·생각 깊이·출력 상한 가운데 하나라도 없거나 틀리면 /ai/*는 503 AI_DISABLED이고 D1 쓰기·R2가 0번이다", async (t) => {
  installNetworkTrap(t);
  const variants = {
    "켜기 값 없음": { WORK_AI_ENABLED: undefined },
    "켜기 값 false": { WORK_AI_ENABLED: "false" },
    "켜기 값 TRUE(대문자)": { WORK_AI_ENABLED: "TRUE" },
    "키 없음": { ANTHROPIC_API_KEY: undefined },
    "파일 기능 꺼짐": { WORK_FILES_ENABLED: undefined },
    "모델 없음": { ANTHROPIC_MODEL: undefined },
    "생각 깊이 없음": { ANTHROPIC_EFFORT: undefined },
    "생각 깊이 틀림": { ANTHROPIC_EFFORT: "ultra" },
    "출력 상한 없음": { ANTHROPIC_MAX_OUTPUT_TOKENS: undefined },
    "출력 상한 너무 작음": { ANTHROPIC_MAX_OUTPUT_TOKENS: "999" },
    "출력 상한 너무 큼": { ANTHROPIC_MAX_OUTPUT_TOKENS: "128001" },
  };
  for (const [label, extra] of Object.entries(variants)) {
    const ctx = await setupAi({ env: extra });
    const groupId = nextUuid();
    const calls = [
      await post(ctx),
      await work(ctx.env, `/ai/jobs?dealId=${ctx.dealId}`),
      await getGroup(ctx, groupId),
      await cancel(ctx, groupId),
    ];
    for (const { status, json } of calls) {
      assert.equal(status, 503, label);
      assert.equal(json.error.code, "AI_DISABLED", label);
    }
    assert.equal(count(ctx.database, "ai_jobs") + count(ctx.database, "audit_events") + count(ctx.database, "ai_usage_daily"), 0, `${label}: D1 쓰기 0`);
    assert.deepEqual(ctx.r2.calls, [], `${label}: R2 0번`);
    const session = await work(ctx.env, "/session");
    assert.equal(session.json.data.aiEnabled, false, label);
    assert.deepEqual(session.json.data.aiWarnings, [], label);
  }
});

test("설정 모델이 단가표에 없으면 503 AI_CONFIG_INVALID이고 세션 aiEnabled는 거짓이다(비용을 계산하지 못한 채 보내지 않음)", async (t) => {
  installNetworkTrap(t);
  for (const extra of [{ ANTHROPIC_MODEL_CONTRACT: "claude-test-missing" }, { ANTHROPIC_MODEL: "claude-test-missing" }, { ANTHROPIC_PRICES_JSON: "{" }]) {
    const ctx = await setupAi({ env: extra });
    const { status, json } = await post(ctx);
    assert.equal(status, 503);
    assert.equal(json.error.code, "AI_CONFIG_INVALID");
    assert.equal(count(ctx.database, "ai_jobs") + count(ctx.database, "audit_events"), 0);
    assert.equal((await work(ctx.env, "/session")).json.data.aiEnabled, false);
  }
});

test("세션: 모두 설정되면 aiEnabled가 참이고, 한 번 읽기라 aiWarnings는 늘 비어 있다. OpenAI 설정은 계약서 AI에 쓰지 않는다", async () => {
  const ctx = await setupAi();
  const { json } = await work(ctx.env, "/session");
  assert.equal(json.data.aiEnabled, true);
  assert.deepEqual(json.data.aiWarnings, []);
  assert.deepEqual(Object.keys(json.data), ["enabled", "filesEnabled", "notePhotosEnabled", "aiEnabled", "intakeEnabled", "administrator", "csrfToken", "schemaVersion", "aiWarnings"]);
  // 옛 OpenAI 이름만 있으면 꺼진 것과 같다(ANTHROPIC_*만 읽음).
  const old = await setupAi({ env: { ANTHROPIC_API_KEY: undefined, OPENAI_API_KEY: "ZZOPENAI-0000000000000000", OPENAI_MODEL: MODEL_A, OPENAI_IMAGE_DETAIL: "high" } });
  assert.equal((await work(old.env, "/session")).json.data.aiEnabled, false);
});

// ── 만들기(한도 예약 + queued 행만) ──

test("만들기: 201 queued이고 Claude·R2는 0번이다. 작업 1행(pair_mode 없음, 기다리는 끝 30분, 토큰 칸은 예약값)과 ai.create 감사, 한도 1회 몫이 적힌다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  const { status, json } = await post(ctx);
  assert.equal(status, 201);
  const jobs = jobRows(ctx.database);
  assert.deepEqual(json.data, { groupId: jobs[0].group_id, pairMode: null, jobs: [{ id: jobs[0].id, runIndex: 1, model: MODEL_A, status: "queued", errorCode: null }] });
  noTokens(json.data);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].pair_mode, null);
  assert.equal(jobs[0].openai_response_id, null, "아직 가져가지 않음");
  assert.equal(jobs[0].result_json, null);
  assert.equal(jobs[0].lease_until, new Date(NOW + AI_QUEUE_MAX_MS).toISOString());
  assert.equal(jobs[0].reasoning_effort, "max");
  assert.deepEqual(JSON.parse(jobs[0].input_file_ids), ctx.fileIds);
  assert.deepEqual([jobs[0].input_tokens, jobs[0].output_tokens], [reservedTokens(2), AI_MAX_OUTPUT], "열린 행의 토큰 칸 = 예약값(출력은 64,000 상한)");
  assert.equal(reservedTokens(2) > 2 * IMAGE_TOKENS_PER_PHOTO, true, "사진 장당 4,784토큰 이상을 잡음");
  assert.deepEqual(usageRows(ctx.database), [{ day: DAY, create_requests: 1, estimated_cost_micro_usd: reservedFor(2), input_tokens: 0, output_tokens: 0 }]);
  assert.deepEqual(audits(ctx.database, "ai.create").map((row) => [row.target_id, row.reason]), [[jobs[0].group_id, "kind=contract_schedule;files=2;reads=1"]]);
  assert.deepEqual(ctx.r2.calls, [], "만들기는 R2를 읽지 않음");
  const view = await getGroup(ctx, jobs[0].group_id);
  assert.equal(view.json.data.group.status, "running");
  assert.deepEqual(view.json.data.group.fileIds, ctx.fileIds);
});

test("만들기: 가림 확인 없는 파일·다른 종류·다른 거래 파일·없는 파일·없는 거래는 모두 같은 404이고 R2·한도에 손대지 않는다", async (t) => {
  installNetworkTrap(t);
  const cases = {
    "가림 확인 없음": async (ctx) => ({ ...ctx.body, fileIds: [ctx.fileIds[0], await seedCopy(ctx.database, ctx.r2, { dealId: ctx.dealId, rrnMasked: 0 })] }),
    "계약서 사본이 아닌 종류": async (ctx) => ({ ...ctx.body, fileIds: [await seedCopy(ctx.database, ctx.r2, { dealId: ctx.dealId, kind: "other" })] }),
    "사진이 아닌 mime": async (ctx) => ({ ...ctx.body, fileIds: [await seedCopy(ctx.database, ctx.r2, { dealId: ctx.dealId, mime: "image/png" })] }),
    "다른 거래의 파일": async (ctx) => ({ ...ctx.body, fileIds: [ctx.fileIds[0], await seedCopy(ctx.database, ctx.r2, { dealId: seedDeal(ctx.database) })] }),
    "없는 파일(휴지통에 간 파일도 행이 없어 같음)": async (ctx) => ({ ...ctx.body, fileIds: [ctx.fileIds[0], nextUuid()] }),
    "없는 거래": async (ctx) => ({ ...ctx.body, dealId: nextUuid() }),
    "거래는 있지만 파일이 그 거래 것이 아님": async (ctx) => ({ ...ctx.body, dealId: seedDeal(ctx.database) }),
  };
  const bodies = [];
  for (const [label, makeBody] of Object.entries(cases)) {
    const ctx = await setupAi();
    const { status, json } = await work(ctx.env, "/ai/jobs", { method: "POST", body: await makeBody(ctx) });
    assert.equal(status, 404, label);
    assert.equal(json.error.code, "NOT_FOUND", label);
    bodies.push(JSON.stringify({ ...json, requestId: null }));
    assert.deepEqual(ctx.r2.calls, [], `${label}: R2 0번`);
    assert.equal(count(ctx.database, "ai_jobs") + count(ctx.database, "ai_usage_daily") + count(ctx.database, "audit_events"), 0, label);
  }
  assert.equal(new Set(bodies).size, 1, "어느 조건인지 응답으로 구분할 수 없음");
});

test("만들기: 6장이거나 합계 12MB를 넘으면 413 AI_INPUT_TOO_LARGE, 한 장이 7,500,000바이트를 넘으면 413 AI_IMAGE_TOO_LARGE이고 한도·작업은 0이다", async (t) => {
  installNetworkTrap(t);
  assert.equal(CLAUDE_IMAGE_RAW_MAX_BYTES, 7_500_000);
  const many = await setupAi({ pages: AI_MAX_FILES + 1 });
  const sixth = await post(many);
  assert.equal(sixth.status, 413);
  assert.equal(sixth.json.error.code, "AI_INPUT_TOO_LARGE");

  const heavy = await setupAi({ pages: 0 });
  const half = AI_MAX_TOTAL_BYTES / 2;
  heavy.body.fileIds.push(await seedCopy(heavy.database, heavy.r2, { dealId: heavy.dealId, byteSize: half }), await seedCopy(heavy.database, heavy.r2, { dealId: heavy.dealId, byteSize: half + 1 }));
  const over = await post(heavy);
  assert.equal(over.status, 413);
  assert.equal(over.json.error.code, "AI_INPUT_TOO_LARGE");
  assert.equal(count(heavy.database, "ai_jobs") + count(heavy.database, "ai_usage_daily"), 0);

  const big = await setupAi({ pages: 0 });
  big.body.fileIds.push(await seedCopy(big.database, big.r2, { dealId: big.dealId, byteSize: CLAUDE_IMAGE_RAW_MAX_BYTES + 1 }));
  const tooBig = await post(big);
  assert.equal(tooBig.status, 413);
  assert.equal(tooBig.json.error.code, "AI_IMAGE_TOO_LARGE");
  assert.equal(count(big.database, "ai_jobs") + count(big.database, "ai_usage_daily") + count(big.database, "audit_events"), 0);

  const edge = await setupAi({ pages: 0 });
  edge.body.fileIds.push(await seedCopy(edge.database, edge.r2, { dealId: edge.dealId, byteSize: CLAUDE_IMAGE_RAW_MAX_BYTES }));
  assert.equal((await post(edge)).status, 201, "딱 7,500,000바이트는 받음");
  const five = await setupAi({ pages: AI_MAX_FILES });
  assert.equal((await post(five)).status, 201, "5장은 받음");
  for (const ctx of [many, heavy, big, edge, five]) assert.deepEqual(ctx.r2.calls, []);
});

test("만들기: 본문 꼴이 틀리면 400이고 D1·R2를 부르지 않는다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  const bad = {
    kind: { ...ctx.body, kind: "registry_message" },
    fileIds: { ...ctx.body, fileIds: [] },
    "fileIds ": { ...ctx.body, fileIds: [ctx.fileIds[0], ctx.fileIds[0]] },
    "fileIds  ": { ...ctx.body, fileIds: ["not-a-uuid"] },
    "fileIds   ": { ...ctx.body, fileIds: ctx.fileIds[0] },
    dealId: { kind: ctx.body.kind, fileIds: ctx.fileIds },
    body: { ...ctx.body, options: { detail: "low" } },
  };
  for (const [field, body] of Object.entries(bad)) {
    const { status, json } = await work(ctx.env, "/ai/jobs", { method: "POST", body });
    assert.equal(status, 400, field);
    assert.equal(json.error.code, "VALIDATION_FAILED");
    assert.deepEqual(json.error.details, [field.trim()]);
  }
  assert.deepEqual(ctx.r2.calls, []);
  assert.equal(count(ctx.database, "ai_jobs") + count(ctx.database, "ai_usage_daily"), 0);
});

test("만들기: 같은 거래에 진행 중 묶음(새 묶음·옛 두 번 읽기 묶음)이 있으면 409 AI_JOB_ACTIVE(details에 그 묶음)이고 한도에 손대지 않는다", async (t) => {
  installNetworkTrap(t);
  const ctx = await queuedGroup();
  const usage = usageRows(ctx.database);
  const second = await post(ctx);
  assert.equal(second.status, 409);
  assert.equal(second.json.error.code, "AI_JOB_ACTIVE");
  assert.deepEqual(second.json.error.details, [ctx.groupId]);
  assert.deepEqual(usageRows(ctx.database), usage);
  assert.equal(count(ctx.database, "ai_jobs"), 1);
  // 다른 거래는 막지 않는다.
  const otherDeal = seedDeal(ctx.database);
  const otherFile = await seedCopy(ctx.database, ctx.r2, { dealId: otherDeal });
  assert.equal((await work(ctx.env, "/ai/jobs", { method: "POST", body: { kind: "contract_schedule", fileIds: [otherFile], dealId: otherDeal } })).status, 201);

  const legacyCtx = await setupAi();
  const legacy = seedLegacyGroup(legacyCtx);
  const blocked = await post(legacyCtx);
  assert.equal(blocked.status, 409);
  assert.deepEqual(blocked.json.error.details, [legacy]);
});

test("만들기 경합: 미리 확인을 둘 다 지난 동시 2건 가운데 1건만 201이고, 진 쪽은 한도를 되돌린 뒤 409다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  let winner;
  // 첫 요청이 작업 행을 넣기(batch) 직전에 둘째 요청이 끝까지 지나간다(둘 다 "진행 중 없음"을 본 뒤).
  ctx.db.beforeNextBatch = async () => {
    winner = await post(ctx);
  };
  const loser = await post(ctx);
  assert.equal(winner.status, 201);
  assert.equal(loser.status, 409);
  assert.equal(loser.json.error.code, "AI_JOB_ACTIVE");
  assert.deepEqual(loser.json.error.details, [winner.json.data.groupId]);
  const jobs = jobRows(ctx.database);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].group_id, winner.json.data.groupId);
  assert.deepEqual(usageRows(ctx.database), [{ day: DAY, create_requests: 1, estimated_cost_micro_usd: reservedFor(2), input_tokens: 0, output_tokens: 0 }], "사용량은 한 묶음 몫만");
  assert.equal(audits(ctx.database, "ai.create").length, 1, "진 쪽은 감사도 남지 않음");
});

test("만들기 경합: 미리 확인한 뒤 파일이 지워지면 행을 넣지 않고 한도를 되돌린 뒤 404다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  ctx.db.beforeNextBatch = () => ctx.database.prepare("DELETE FROM files WHERE id = ?").run(ctx.fileIds[1]);
  const { status, json } = await post(ctx);
  assert.equal(status, 404);
  assert.equal(json.error.code, "NOT_FOUND");
  assert.equal(count(ctx.database, "ai_jobs") + count(ctx.database, "audit_events"), 0);
  assert.deepEqual(usageRows(ctx.database), [{ day: DAY, create_requests: 0, estimated_cost_micro_usd: 0, input_tokens: 0, output_tokens: 0 }]);
});

// ── 한도 ──

test("한도: 한도 행이 없으면 409 AI_LIMITS_MISSING이고 작업 0행이다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi({ limits: null });
  const { status, json } = await post(ctx);
  assert.equal(status, 409);
  assert.equal(json.error.code, "AI_LIMITS_MISSING");
  assert.equal(count(ctx.database, "ai_jobs") + count(ctx.database, "ai_usage_daily"), 0);
});

test("한도: 하루 한도 1에서 1건은 되고 1건 더는 429 daily, 이번 달 비용 + 1회 최대 예상 비용이 월 한도를 넘으면 429 monthly다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi({ limits: { daily: 1 } });
  assert.equal((await post(ctx)).status, 201);
  const usage = usageRows(ctx.database);
  const otherDeal = seedDeal(ctx.database);
  const otherFile = await seedCopy(ctx.database, ctx.r2, { dealId: otherDeal });
  const second = await work(ctx.env, "/ai/jobs", { method: "POST", body: { kind: "contract_schedule", fileIds: [otherFile], dealId: otherDeal } });
  assert.equal(second.status, 429);
  assert.equal(second.json.error.code, "AI_BUDGET_EXCEEDED");
  assert.deepEqual(second.json.error.details, ["daily"]);
  assert.deepEqual(usageRows(ctx.database), usage);

  const reserved = reservedFor(2);
  const poor = await setupAi({ limits: { monthly: reserved - 1 } });
  const monthly = await post(poor);
  assert.equal(monthly.status, 429);
  assert.deepEqual(monthly.json.error.details, ["monthly"]);
  assert.deepEqual(usageRows(poor.database), []);
  assert.equal((await post(await setupAi({ limits: { monthly: reserved } }))).status, 201, "딱 맞으면 통과");
});

test("한도: 글 초안과 같은 행에 쌓이고(1편 + 계약서 1건 = 2회), 한국 날짜 23:59와 00:00은 다른 날로 센다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  ctx.database.prepare("INSERT INTO ai_usage_daily (day, create_requests, estimated_cost_micro_usd) VALUES (?, 1, 500000)").run(DAY);
  assert.equal((await post(ctx)).status, 201);
  assert.deepEqual(usageRows(ctx.database), [{ day: DAY, create_requests: 2, estimated_cost_micro_usd: 500_000 + reservedFor(2), input_tokens: 0, output_tokens: 0 }]);

  const edge = await setupAi();
  const beforeMidnight = Date.parse("2026-11-17T14:59:59.000Z"); // 한국 23:59:59
  const afterMidnight = Date.parse("2026-11-17T15:00:00.000Z"); // 한국 다음 날 00:00:00
  assert.equal((await post(edge, { now: beforeMidnight })).status, 201);
  const otherDeal = seedDeal(edge.database);
  const otherFile = await seedCopy(edge.database, edge.r2, { dealId: otherDeal });
  const next = await work(edge.env, "/ai/jobs", { method: "POST", body: { kind: "contract_schedule", fileIds: [otherFile], dealId: otherDeal }, now: afterMidnight });
  assert.equal(next.status, 201);
  assert.deepEqual(usageRows(edge.database).map((row) => [row.day, row.create_requests]), [["2026-11-17", 1], ["2026-11-18", 1]]);
});

// ── 1분 예약이 가져가 Claude 부르기 ──

test("1분 예약: 가져가 사진을 base64 그림 블록('n쪽' 글 + 그림)으로 1번 보내고, 요청에는 생각·temperature 없이 effort·JSON 스키마·대신 모델 설정이 있다", async (t) => {
  installNetworkTrap(t);
  const ctx = await queuedGroup();
  let seenDuringCall;
  const ai = scriptedClaude([async (call) => {
    // 부르는 동안의 행: in_progress, claim 표시, 가져간 시각 + 14분.
    seenDuringCall = jobRows(ctx.database)[0];
    return done()(call);
  }]);
  const result = await runCron(ctx, ai);
  assert.deepEqual(ai.violations, []);
  assert.equal(ai.calls.length, 1, "재시도 0회");
  assert.equal(result.outcome, "ok");
  assert.equal(result.completed, 1);
  assert.equal(seenDuringCall.status, "in_progress");
  assert.match(seenDuringCall.openai_response_id, /^claim:[0-9a-f-]{36}$/u);
  assert.equal(seenDuringCall.lease_until, new Date(NOW + MINUTE + AI_CLAIM_LEASE_MS).toISOString());

  const [call] = ai.calls;
  assert.equal(call.apiKeyIsFake, true);
  assert.equal(call.beta, FALLBACK_BETA);
  assert.equal(call.body.model, MODEL_A);
  assert.equal(call.body.max_tokens, AI_MAX_OUTPUT);
  assert.equal(call.body.stream, true);
  assert.equal(call.body.fallbacks, "default");
  assert.equal(call.body.system, contractInstructions(1));
  assert.deepEqual(call.body.output_config, { effort: "max", format: { type: "json_schema", schema: contractResultSchema(1) } });
  for (const key of ["thinking", "temperature", "top_p", "top_k", "betas"]) assert.equal(Object.hasOwn(call.body, key), false, `${key} 없음`);
  assert.deepEqual(call.body.messages.map((message) => message.role), ["user"]);
  const content = call.body.messages[0].content;
  assert.deepEqual(content.map((block) => block.type), ["text", "image", "text", "image"]);
  assert.deepEqual([content[0].text, content[2].text], ["1쪽", "2쪽"]);
  ctx.images.forEach((bytes, index) => {
    assert.deepEqual(content[index * 2 + 1].source, { type: "base64", media_type: "image/jpeg", data: Buffer.from(bytes).toString("base64") }, `${index + 1}쪽 사진`);
  });
  assert.deepEqual(ctx.r2.calls.map(([action]) => action), ["get", "get"], "가져간 뒤에만 R2를 읽음");
});

test("1분 예약: 끝까지 받으면 completed로 결과를 적고 실제 사용량으로 한 번만 정산한다. 결과는 묶음이 끝난 뒤에만 주고 그때 ai.view 감사를 남긴다", async (t) => {
  installNetworkTrap(t);
  const ctx = await queuedGroup();
  // 부르는 동안 조회해도 결과가 없다.
  let duringView;
  const ai = scriptedClaude([async (call) => {
    duringView = (await getGroup(ctx, ctx.groupId)).json.data;
    return done()(call);
  }]);
  await runCron(ctx, ai);
  assert.equal(duringView.group.status, "running");
  assert.deepEqual(duringView.jobs.map((job) => [job.status, job.result]), [["in_progress", null]]);
  const job = jobRows(ctx.database)[0];
  assert.equal(job.status, "completed");
  assert.match(job.openai_response_id, /^msg_fake\d{6}$/u, "끝나면 메시지 ID로 덮어씀");
  assert.deepEqual([job.input_tokens, job.output_tokens], [9_000, 3_000], "닫힌 행의 토큰 칸 = 실제 사용량");
  assert.deepEqual(usageRows(ctx.database), [{ day: DAY, create_requests: 1, estimated_cost_micro_usd: ACTUAL, input_tokens: 9_000, output_tokens: 3_000 }]);
  assert.deepEqual(audits(ctx.database, "ai.view"), [], "부르는 동안 조회는 열람 감사 없음");

  const view = await getGroup(ctx, ctx.groupId);
  assert.equal(view.json.data.group.status, "ready");
  assert.deepEqual(view.json.data.jobs.map((item) => [item.status, item.errorCode, item.maskedCount, item.result]), [["completed", null, 0, sampleContract()]]);
  noTokens(view.json.data);
  assert.deepEqual(audits(ctx.database, "ai.view").map((row) => row.reason), ["kind=contract_schedule;results=1"]);
  // 다음 예약은 다시 가져가지 않는다(Claude 0번, 정산 그대로).
  const again = await runCron(ctx, noClaude(), { now: NOW + 2 * MINUTE });
  assert.equal(again.outcome, "idle");
  assert.equal(usageRows(ctx.database)[0].estimated_cost_micro_usd, ACTUAL);
});

test("1분 예약 되돌리기 세 갈래(대장 확정판 '스트림이 시작됐는가'): 시작 전 HTTP 오류·연결 실패는 전부 되돌림, 시작 뒤 끊김·시간 초과는 안 돌려줌, 끝까지 받으면 실제 사용량", async (t) => {
  installNetworkTrap(t);
  const reserved = reservedFor(2);
  const cases = [
    // [이름, 응답, 기대 상태, 기대 코드, 기대 비용, 시간 제한(ms)]
    // 1) 스트림 시작 전: 모든 4xx·5xx·529·연결 실패 → failed + 예약 전부 되돌림(하루 횟수도 0으로)
    ["시작 전 400", httpError(400, "invalid_request_error"), "failed", "AI_REQUEST_INVALID", null],
    ["시작 전 401", httpError(401, "authentication_error"), "failed", "AI_CONFIG_INVALID", null],
    ["시작 전 404", httpError(404, "not_found_error"), "failed", "AI_NOT_FOUND", null],
    ["시작 전 429", httpError(429, "rate_limit_error"), "failed", "AI_RATE_LIMITED", null],
    ["시작 전 500", httpError(500), "failed", "AI_UPSTREAM_DOWN", null],
    ["시작 전 529", httpError(529, "overloaded_error"), "failed", "AI_UPSTREAM_DOWN", null],
    ["시작 전 연결 실패", networkError(), "failed", "AI_UPSTREAM_DOWN", null],
    // 2) 스트림 시작 뒤 끊김 → 되돌리지 않음(예약값 그대로)
    ["시작 뒤 스트림 안 오류 이벤트", streamErrorEvent(), "failed", "AI_UPSTREAM_FAILED", reserved],
    ["시작 뒤 연결 끊김", streamBreak(), "unknown", "AI_STATE_UNKNOWN", reserved],
    ["시작 뒤 멈춤 → 시간 초과", stallAfterStart(), "unknown", "AI_STATE_UNKNOWN", reserved, 50],
    // 시간 초과는 첫 이벤트 전이어도 '시작 뒤'로 센다(서버가 처리 중이었을 수 있어 예산을 적게 세지 않는 쪽, 날개-2 판단)
    ["머리줄 전 시간 초과", hangBeforeHeaders(), "unknown", "AI_STATE_UNKNOWN", reserved, 50],
    // 끝 신호 없이 끝난 스트림: 서버가 다 처리했는지 알 수 없어 unknown, 예약값 그대로
    ["끝 신호(message_stop) 없이 끝남", done(undefined, { stop: false }), "unknown", "AI_STATE_UNKNOWN", reserved],
    ["끝 이유(stop_reason) 없이 끝남", done(undefined, { stopReason: null }), "unknown", "AI_STATE_UNKNOWN", reserved],
    // 3) 끝까지 받음 → usage 실제값(거절·출력 상한도)
    ["정상", done(), "completed", null, ACTUAL],
    ["거절(refusal)", refusal({ model: MODEL_A }), "failed", "AI_RESULT_INVALID", estimateCostMicroUsd(AI_PRICES[MODEL_A], 4_000, 10)],
    ["출력 상한(max_tokens)", maxTokens({ model: MODEL_A }), "failed", "AI_RESULT_INCOMPLETE", estimateCostMicroUsd(AI_PRICES[MODEL_A], 4_000, AI_MAX_OUTPUT)],
  ];
  for (const [label, respond, status, code, cost, timeoutMs] of cases) {
    const ctx = await queuedGroup();
    const ai = scriptedClaude([respond]);
    await runCron(ctx, ai, { timeoutMs });
    assert.deepEqual(ai.violations, [], label);
    assert.equal(ai.calls.length, 1, `${label}: 재시도 0회`);
    const job = jobRows(ctx.database)[0];
    assert.deepEqual([job.status, job.error_code], [status, code], label);
    if (cost === null) {
      assert.deepEqual(usageOnly(ctx.database), [[0, 0]], `${label}: 예약 전부 되돌림`);
      assert.deepEqual([job.input_tokens, job.output_tokens, job.openai_response_id], [null, null, null], label);
    } else {
      assert.deepEqual(usageOnly(ctx.database), [[1, cost]], `${label}: 비용`);
    }
    if (status !== "completed") assert.equal(job.result_json, null, `${label}: 결과 없음`);
    // 닫힌 행은 다시 가져가지 않는다.
    await runCron(ctx, noClaude(), { now: NOW + 2 * MINUTE });
    assert.deepEqual([jobRows(ctx.database)[0].status, usageOnly(ctx.database)], [status, cost === null ? [[0, 0]] : [[1, cost]]], `${label}: 두 번째 예약에서 그대로`);
  }
});

test("1분 예약: 대신 모델(server-side fallback)이 답하면 그 모델 단가로 정산한다. 단가표에 없는 모델이 답하면 예약값을 그대로 둔다", async (t) => {
  installNetworkTrap(t);
  const fallback = await queuedGroup();
  await runCron(fallback, scriptedClaude([done(sampleContract(), { model: FAKE_FALLBACK_MODEL })]));
  assert.equal(jobRows(fallback.database)[0].status, "completed");
  assert.deepEqual(usageOnly(fallback.database), [[1, estimateCostMicroUsd(AI_PRICES[FAKE_FALLBACK_MODEL], 9_000, 3_000)]]);
  assert.notEqual(estimateCostMicroUsd(AI_PRICES[FAKE_FALLBACK_MODEL], 9_000, 3_000), ACTUAL);

  const unknownModel = await queuedGroup();
  await runCron(unknownModel, scriptedClaude([done(sampleContract(), { model: "claude-test-unpriced" })]));
  assert.deepEqual(usageOnly(unknownModel.database), [[1, reservedFor(2)]], "모르는 단가는 적게 세지 않음");
});

test("1분 예약: 도중에 거절하고 대신 모델이 이어 쓰거나 다시 쓰면 결과를 읽어 내고, 비용은 usage.iterations 시도마다 그 모델 단가로 더한다", async (t) => {
  installNetworkTrap(t);
  const whole = JSON.stringify(sampleContract());
  const tried = [
    { type: "message", model: MODEL_A, input_tokens: 9_000, output_tokens: 1_200 },
    { type: "fallback_message", model: FAKE_FALLBACK_MODEL, input_tokens: 9_500, output_tokens: 3_000 },
  ];
  const summed = estimateCostMicroUsd(AI_PRICES[MODEL_A], 9_000, 1_200) + estimateCostMicroUsd(AI_PRICES[FAKE_FALLBACK_MODEL], 9_500, 3_000);
  const fallbackDone = (text, before, iterations = tried) => completed(text, { model: FAKE_FALLBACK_MODEL, usage: { input_tokens: 9_500, output_tokens: 3_000 }, before, iterations });
  const cases = [
    // [이름, 응답, 기대 상태, 기대 코드, 기대 비용]
    ["앞 글을 이어 씀(전체를 이으면 JSON)", fallbackDone(whole.slice(40), whole.slice(0, 40)), "completed", null, summed],
    ["처음부터 다시 씀(fallback 뒤 글만 JSON)", fallbackDone(whole, whole.slice(0, 40)), "completed", null, summed],
    ["둘 다 깨짐", fallbackDone("깨진 글", whole.slice(0, 40)), "failed", "AI_RESULT_INVALID", summed],
    // 모델이 빈 시도는 답한 모델(message.model) 단가로 셈
    ["모델이 빈 시도", fallbackDone(whole, null, [{ ...tried[0], model: null }, tried[1]]), "completed", null,
      estimateCostMicroUsd(AI_PRICES[FAKE_FALLBACK_MODEL], 9_000, 1_200) + estimateCostMicroUsd(AI_PRICES[FAKE_FALLBACK_MODEL], 9_500, 3_000)],
    // 단가표에 없는 모델이 끼면 max(예약, 아는 몫): 아는 몫이 예약보다 작아 예약값
    ["단가표에 없는 모델 시도", fallbackDone(whole, null, [{ ...tried[0], model: "claude-test-unpriced" }, tried[1]]), "completed", null,
      Math.max(reservedFor(2), estimateCostMicroUsd(AI_PRICES[FAKE_FALLBACK_MODEL], 9_500, 3_000))],
  ];
  for (const [label, respond, status, code, cost] of cases) {
    const ctx = await queuedGroup();
    await runCron(ctx, scriptedClaude([respond]));
    const job = jobRows(ctx.database)[0];
    assert.deepEqual([job.status, job.error_code], [status, code], label);
    assert.deepEqual(usageOnly(ctx.database), [[1, cost]], `${label}: 비용`);
    if (status === "completed") assert.equal(JSON.parse(job.result_json).result.price_won.value, 350_000_000, label);
    else assert.equal(job.result_json, null, label);
  }
  assert.ok(reservedFor(2) > estimateCostMicroUsd(AI_PRICES[FAKE_FALLBACK_MODEL], 9_500, 3_000), "마지막 줄이 예약값을 고르는 경우인지");
});

test("1분 예약: 결과 검사(칸 누락·추가 칸·없는 날짜·음수 금액·JSON 아님)에 걸리면 AI_RESULT_INVALID로 failed이고 원문을 저장하지 않으며 실제 사용량으로 정산한다", async (t) => {
  installNetworkTrap(t);
  const { balance: _balance, ...missing } = sampleContract();
  const bad = {
    "칸 누락": missing,
    "추가 칸": { ...sampleContract(), buyer_name: "ZZNAME" },
    "없는 날짜": sampleContract({ contract_date: { value: "2026-02-30", evidence: { page: 1, quote: "", box: null } } }),
    "음수 금액": sampleContract({ price_won: { value: -1, evidence: { page: 1, quote: "", box: null } } }),
    "JSON 아님": "ZZRAW 계약서 원문처럼 보이는 글",
  };
  for (const [label, result] of Object.entries(bad)) {
    const ctx = await queuedGroup();
    await runCron(ctx, scriptedClaude([done(result)]));
    const { json } = await getGroup(ctx, ctx.groupId);
    assert.equal(json.data.group.status, "failed", label);
    assert.deepEqual(json.data.jobs.map((job) => [job.status, job.errorCode, job.result === null]), [["failed", "AI_RESULT_INVALID", true]], label);
    const jobs = jobRows(ctx.database);
    assert.equal(jobs[0].result_json, null, `${label}: 원문 저장 없음`);
    assert.equal(JSON.stringify(jobs).includes("ZZRAW") || JSON.stringify(jobs).includes("ZZNAME"), false, label);
    assert.deepEqual(usageOnly(ctx.database), [[1, ACTUAL]], `${label}: 실패한 결과도 실제 비용`);
    assert.deepEqual(audits(ctx.database, "ai.view"), [], `${label}: 결과가 없어 열람 감사 없음`);
  }
});

test("1분 예약: 주민번호 꼴은 가려서 저장하고 maskedCount로 알린다", async (t) => {
  installNetworkTrap(t);
  const ctx = await queuedGroup();
  const leaked = sampleContract({ contract_date: { value: "2026-11-02", evidence: { page: 1, quote: "가상 900101-1234567 작성", box: null } }, warnings: ["가상 8002022345678"] });
  await runCron(ctx, scriptedClaude([done(leaked)]));
  const { json } = await getGroup(ctx, ctx.groupId);
  assert.deepEqual(json.data.jobs.map((job) => job.maskedCount), [2]);
  const stored = JSON.stringify(jobRows(ctx.database)) + JSON.stringify(json);
  for (const raw of ["900101-1234567", "8002022345678"]) assert.equal(stored.includes(raw), false, raw);
});

test("1분 예약: 가져간 뒤 사본이 휴지통에 갔거나 R2 객체가 없거나 R2가 실패하거나 실제 바이트가 한도를 넘으면 Claude를 부르지 않고 failed + 예약 전부 되돌림이다", async (t) => {
  installNetworkTrap(t);
  const cases = {
    "사본이 휴지통에 감": { code: "AI_INPUT_MISSING", prepare: (ctx) => ctx.database.prepare("DELETE FROM files WHERE id = ?").run(ctx.fileIds[1]) },
    "R2 객체 없음": { code: "AI_INPUT_MISSING", prepare: (ctx) => ctx.r2.objects.clear() },
    "R2 실패": { code: "FILE_STORAGE_FAILED", prepare: (ctx) => { ctx.r2.fail.get = true; } },
    "실제 한 장이 7.5MB 넘음": { code: "AI_IMAGE_TOO_LARGE", prepare: async (ctx) => {
      const key = rows(ctx.database, "SELECT r2_key FROM files WHERE id = ?", ctx.fileIds[0])[0].r2_key;
      await ctx.r2.put(key, fakeImage(CLAUDE_IMAGE_RAW_MAX_BYTES + 1));
    } },
  };
  for (const [label, { code, prepare }] of Object.entries(cases)) {
    const ctx = await queuedGroup();
    await prepare(ctx);
    const logs = [];
    await runCron(ctx, noClaude(), { log: (entry) => logs.push(entry) });
    const job = jobRows(ctx.database)[0];
    assert.deepEqual([job.status, job.error_code, job.openai_response_id], ["failed", code, null], label);
    assert.deepEqual(usageOnly(ctx.database), [[0, 0]], `${label}: 되돌림`);
    assert.equal(JSON.stringify(logs).includes(MARK.key), false, `${label}: 로그에 R2 키 없음`);
    if (label === "R2 객체 없음") {
      const warn = logs.filter((entry) => entry.code === "FILE_OBJECT_MISSING");
      assert.equal(warn.length, 1);
      assert.deepEqual(Object.keys(warn[0]).sort(), ["code", "event", "level", "requestId"], "키·파일 번호 없이 고정 코드만");
    }
  }
});

test("1분 예약: 같은 행을 두 실행이 동시에 가져가려 해도 한쪽만 가져가고 다른 쪽은 skipped(Claude 1번, 정산 1번)다", async (t) => {
  installNetworkTrap(t);
  const ctx = await queuedGroup();
  const row = jobRows(ctx.database)[0];
  const ai = scriptedClaude([done()]);
  const context = { db: ctx.db, env: ctx.env, now: NOW + MINUTE, log: () => {}, files: ctx.r2, claudeFetch: ai.fetcher, randomUUID: nextUuid };
  const outcomes = await Promise.all([runContractJob(context, row), runContractJob(context, row)]);
  assert.deepEqual(outcomes.sort(), ["completed", "skipped"]);
  assert.equal(ai.calls.length, 1);
  assert.deepEqual(usageOnly(ctx.database), [[1, ACTUAL]]);
});

// ── 기다리는 끝·임대 만료·옛 행 ──

test("기다리는 끝: 만든 지 30분 안에 가져가지 못하면 보내지 않고 failed AI_QUEUE_TIMEOUT + 예약 전부 되돌림이다(조회로도, 1분 예약으로도)", async (t) => {
  installNetworkTrap(t);
  const viaCron = await queuedGroup();
  const late = NOW + AI_QUEUE_MAX_MS + 1;
  const result = await runCron(viaCron, noClaude(), { now: late });
  assert.equal(result.changed, 1);
  assert.equal(result.ran, 0, "Claude 0번");
  assert.deepEqual(jobRows(viaCron.database).map((row) => [row.status, row.error_code, row.input_tokens]), [["failed", "AI_QUEUE_TIMEOUT", null]]);
  assert.deepEqual(usageOnly(viaCron.database), [[0, 0]]);

  const viaView = await queuedGroup();
  const inTime = await getGroup(viaView, viaView.groupId, { now: NOW + AI_QUEUE_MAX_MS });
  assert.equal(inTime.json.data.group.status, "running", "딱 30분은 아직 기다림");
  const view = await getGroup(viaView, viaView.groupId, { now: late });
  assert.deepEqual(view.json.data.jobs.map((job) => [job.status, job.errorCode]), [["failed", "AI_QUEUE_TIMEOUT"]]);
  assert.deepEqual(usageOnly(viaView.database), [[0, 0]]);
});

test("임대 만료: 가져간 뒤 14분이 지나도 닫히지 않은 행(예약 실행이 끊김)은 unknown AI_STATE_UNKNOWN이고 되돌리지 않으며 다시 보내지 않는다", async (t) => {
  installNetworkTrap(t);
  const ctx = await queuedGroup();
  const claimedAt = NOW + MINUTE;
  ctx.database.prepare("UPDATE ai_jobs SET status = 'in_progress', openai_response_id = 'claim:00000000-0000-4000-8000-000000000001', lease_until = ?").run(new Date(claimedAt + AI_CLAIM_LEASE_MS).toISOString());
  const still = await runCron(ctx, noClaude(), { now: claimedAt + AI_CLAIM_LEASE_MS });
  assert.equal(still.changed, 0, "딱 14분은 그대로");
  await runCron(ctx, noClaude(), { now: claimedAt + AI_CLAIM_LEASE_MS + 1 });
  assert.deepEqual(jobRows(ctx.database).map((row) => [row.status, row.error_code, row.input_tokens]), [["unknown", "AI_STATE_UNKNOWN", null]]);
  assert.deepEqual(usageOnly(ctx.database), [[1, reservedFor(2)]], "비용이 들었을 수 있어 되돌리지 않음");
  const view = await getGroup(ctx, ctx.groupId, { now: claimedAt + AI_CLAIM_LEASE_MS + 2 });
  assert.equal(view.json.data.group.status, "failed");
});

test("옛 OpenAI 행: 열린 채 남은 resp_ 행(두 번 읽기 묶음 포함)은 조회·1분 예약에서 failed AI_UPSTREAM_FAILED로 닫고 예약을 돌려준다(OpenAI·Claude 0번)", async (t) => {
  installNetworkTrap(t);
  const viaCron = await setupAi();
  const groupId = seedLegacyGroup(viaCron);
  assert.deepEqual(usageOnly(viaCron.database), [[2, LEGACY_RESERVED[0] + LEGACY_RESERVED[1]]]);
  const result = await runCron(viaCron, noClaude());
  assert.equal(result.changed, 2);
  assert.deepEqual(jobRows(viaCron.database).map((row) => [row.run_index, row.pair_mode, row.status, row.error_code, row.input_tokens]), [
    [1, "cross", "failed", "AI_UPSTREAM_FAILED", null], [2, "cross", "failed", "AI_UPSTREAM_FAILED", null],
  ]);
  assert.deepEqual(usageOnly(viaCron.database), [[0, 0]], "두 행 몫 모두 되돌림");
  assert.equal((await getGroup(viaCron, groupId)).json.data.group.status, "failed");
  // 같은 거래로 새 묶음을 만들 수 있다.
  assert.equal((await post(viaCron)).json.data.pairMode, null);

  const viaView = await setupAi();
  const queuedOld = seedLegacyGroup(viaView, { status: "queued", responseIds: ["resp_old_q1", "resp_old_q2"] });
  const view = await getGroup(viaView, queuedOld);
  assert.deepEqual(view.json.data.jobs.map((job) => [job.status, job.errorCode]), [["failed", "AI_UPSTREAM_FAILED"], ["failed", "AI_UPSTREAM_FAILED"]]);
  assert.deepEqual(usageOnly(viaView.database), [[0, 0]]);
  // 한 번 더 조회해도 두 번 돌려주지 않는다.
  await getGroup(viaView, queuedOld);
  assert.deepEqual(usageOnly(viaView.database), [[0, 0]]);
});

test("옛 두 번 읽기 묶음: 끝난 묶음은 조회·목록에서 pair_mode·행 2개 그대로 보이고 한쪽 결과만 있어도 ready다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  const groupId = seedLegacyGroup(ctx, { status: "completed" });
  const stored = JSON.stringify({ maskedCount: 0, result: sampleContract() });
  ctx.database.prepare("UPDATE ai_jobs SET result_json = ?, openai_response_id = 'resp_old_a' WHERE group_id = ? AND run_index = 1").run(stored, groupId);
  ctx.database.prepare("UPDATE ai_jobs SET status = 'failed', error_code = 'AI_RESULT_INCOMPLETE' WHERE group_id = ? AND run_index = 2").run(groupId);
  const view = await getGroup(ctx, groupId);
  assert.equal(view.json.data.group.status, "ready");
  assert.equal(view.json.data.group.pairMode, "cross");
  assert.deepEqual(view.json.data.jobs.map((job) => [job.runIndex, job.model, job.status, job.result === null]), [[1, MODEL_A, "completed", false], [2, MODEL_B, "failed", true]]);
  assert.equal(audits(ctx.database, "ai.view")[0].reason, "kind=contract_schedule;results=1");
  const listed = await work(ctx.env, `/ai/jobs?dealId=${ctx.dealId}`);
  assert.deepEqual(listed.json.data.items.map((item) => [item.groupId, item.status, item.pairMode, item.jobs.length]), [[groupId, "ready", "cross", 2]]);
});

// ── 취소 ──

test("취소: 아직 가져가지 않은 묶음은 Claude를 부르지 않고 cancelled + 예약 되돌림이다. 두 번 눌러도 200이고 1분 예약은 가져가지 않는다", async (t) => {
  installNetworkTrap(t);
  const ctx = await queuedGroup();
  const first = await cancel(ctx, ctx.groupId);
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.data, { status: "cancelled" });
  assert.deepEqual(jobRows(ctx.database).map((row) => [row.status, row.input_tokens, row.output_tokens]), [["cancelled", null, null]]);
  assert.deepEqual(usageOnly(ctx.database), [[0, 0]]);
  assert.deepEqual(audits(ctx.database, "ai.cancel").map((row) => row.reason), ["kind=contract_schedule;open=1"]);
  assert.equal((await cancel(ctx, ctx.groupId)).status, 200);
  assert.deepEqual(usageOnly(ctx.database), [[0, 0]], "두 번 되돌리지 않음");
  assert.equal(audits(ctx.database, "ai.cancel").length, 1);
  const cron = await runCron(ctx, noClaude());
  assert.equal(cron.outcome, "idle");
  // 취소한 뒤에는 같은 거래로 새 묶음을 만들 수 있다.
  assert.equal((await post(ctx)).status, 201);
});

test("취소: Claude가 읽는 중에 취소하면 cancelled로 남고 받은 결과는 버리되 실제 비용은 정산한다(시작 전 오류였으면 되돌림)", async (t) => {
  installNetworkTrap(t);
  for (const [label, respond, cost] of [["끝까지 받음", done(), ACTUAL], ["시작 전 529", httpError(529, "overloaded_error"), null], ["시작 뒤 끊김", streamBreak(), reservedFor(2)]]) {
    const ctx = await queuedGroup();
    const ai = scriptedClaude([async (call) => {
      const stopped = await cancel(ctx, ctx.groupId);
      assert.equal(stopped.status, 200, label);
      return respond(call);
    }]);
    await runCron(ctx, ai);
    const job = jobRows(ctx.database)[0];
    assert.equal(job.status, "cancelled", label);
    assert.equal(job.result_json, null, `${label}: 결과 버림`);
    assert.deepEqual(usageOnly(ctx.database), cost === null ? [[0, 0]] : [[1, cost]], `${label}: 비용`);
    if (label === "끝까지 받음") assert.deepEqual([job.input_tokens, job.output_tokens], [9_000, 3_000], "실제 사용량은 남김");
    const view = await getGroup(ctx, ctx.groupId);
    assert.equal(view.json.data.group.status, "cancelled", label);
    assert.deepEqual(view.json.data.jobs.map((item) => item.result), [null], label);
    assert.deepEqual(audits(ctx.database, "ai.view"), [], label);
  }
});

test("취소: 끝났지만 확정 전인 묶음은 결과를 지우고(실제 토큰 칸은 그대로), 확정된 묶음은 409 AI_JOB_STATE_CONFLICT, 본문이 {}가 아니면 400이다", async (t) => {
  installNetworkTrap(t);
  const ctx = await queuedGroup();
  await runCron(ctx, scriptedClaude([done()]));
  const usage = usageRows(ctx.database);
  assert.equal((await cancel(ctx, ctx.groupId, { body: { reason: "x" } })).status, 400);
  assert.equal((await cancel(ctx, ctx.groupId)).status, 200);
  assert.deepEqual(jobRows(ctx.database).map((row) => [row.status, row.result_json, row.input_tokens]), [["cancelled", null, 9_000]]);
  assert.deepEqual(usageRows(ctx.database), usage);

  const confirmed = await queuedGroup();
  await runCron(confirmed, scriptedClaude([done()]));
  confirmed.database.prepare("UPDATE ai_jobs SET confirmed_at = ?").run(new Date(NOW).toISOString());
  const refused = await cancel(confirmed, confirmed.groupId);
  assert.equal(refused.status, 409);
  assert.equal(refused.json.error.code, "AI_JOB_STATE_CONFLICT");
  assert.ok(jobRows(confirmed.database).every((row) => row.result_json !== null), "확정된 결과는 그대로");
});

// ── 목록·경로·쓰기 보호 ──

test("목록: 그 거래의 최근 묶음 5개를 결과·토큰 없이 주고 감사를 쓰지 않는다(한 번 읽기 묶음은 작업 1개)", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi({ limits: { daily: 20 } });
  const groupIds = [];
  for (let index = 0; index < 6; index += 1) {
    const now = NOW + index * MINUTE;
    const { groupId } = (await post(ctx, { now })).json.data;
    groupIds.push(groupId);
    if (index < 5) await cancel(ctx, groupId, { now });
  }
  const auditsBefore = count(ctx.database, "audit_events");
  const { status, json } = await work(ctx.env, `/ai/jobs?dealId=${ctx.dealId}`);
  assert.equal(status, 200);
  assert.deepEqual(json.data.items.map((item) => [item.groupId, item.status, item.pairMode, item.jobs.length]), groupIds.slice(1).reverse().map((id, index) => [id, index === 0 ? "running" : "cancelled", null, 1]));
  assert.deepEqual(Object.keys(json.data.items[0]), ["groupId", "status", "pairMode", "createdAt", "confirmedAt", "jobs"]);
  assert.deepEqual(Object.keys(json.data.items[0].jobs[0]), ["id", "runIndex", "model", "status", "errorCode"]);
  noTokens(json.data);
  assert.equal(count(ctx.database, "audit_events"), auditsBefore, "목록은 감사를 남기지 않음");

  assert.equal((await work(ctx.env, "/ai/jobs")).status, 400);
  assert.equal((await work(ctx.env, "/ai/jobs?dealId=abc")).status, 400);
  assert.equal((await work(ctx.env, `/ai/jobs?dealId=${ctx.dealId}&x=1`)).status, 400);
  assert.equal((await work(ctx.env, `/ai/jobs?dealId=${nextUuid()}`)).status, 404);
  assert.deepEqual((await work(ctx.env, `/ai/jobs?dealId=${seedDeal(ctx.database)}`)).json.data, { items: [] });
});

test("경로: 없는 묶음·UUID가 아닌 값은 404(확정 경로 /confirm도), 허용하지 않는 방식은 405다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  assert.equal((await getGroup(ctx, nextUuid())).status, 404);
  assert.equal((await getGroup(ctx, "not-a-uuid")).status, 404);
  assert.equal((await cancel(ctx, nextUuid())).status, 404);
  const confirm = await work(ctx.env, `/ai/jobs/${nextUuid()}/confirm`, { method: "POST", body: { dealVersion: 1, apply: {}, keep: [] } });
  assert.equal(confirm.status, 404);
  assert.equal((await work(ctx.env, "/ai/transcriptions", { method: "POST", body: {} })).status, 404);
  const put = await work(ctx.env, "/ai/jobs", { method: "PUT", body: {} });
  assert.equal(put.status, 405);
  assert.equal(put.response.headers.get("Allow"), "GET, POST");
  assert.equal((await work(ctx.env, `/ai/jobs/${nextUuid()}`, { method: "DELETE" })).status, 405);
  assert.equal((await work(ctx.env, `/ai/jobs/${nextUuid()}/cancel`)).status, 405);
  assert.equal(count(ctx.database, "ai_jobs"), 0);
});

test("쓰기 보호: 업무 CSRF 토큰이 없거나 출처가 다르면 만들기·취소가 403이고 작업·한도·R2에 손대지 않는다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  const send = async (path, headers) => {
    const request = new Request(`${ORIGIN}/api/admin/v1/work${path}`, {
      method: "POST",
      headers: { "Cf-Access-Jwt-Assertion": await signToken(), "Content-Type": "application/json", ...headers },
      body: JSON.stringify(path.endsWith("/cancel") ? {} : ctx.body),
    });
    const response = await handleAdminApi(request, ctx.env, { authenticate, work: { now: () => NOW, auditLog: () => {}, randomUUID: nextUuid } });
    return { status: response.status, json: await response.json() };
  };
  for (const path of ["/ai/jobs", `/ai/jobs/${nextUuid()}/cancel`]) {
    const noCsrf = await send(path, { Origin: ORIGIN });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.json.error.code, "CSRF_INVALID");
    const otherOrigin = await send(path, { Origin: "https://example.com" });
    assert.equal(otherOrigin.status, 403);
    assert.equal(otherOrigin.json.error.code, "ORIGIN_DENIED");
  }
  assert.equal(count(ctx.database, "ai_jobs") + count(ctx.database, "ai_usage_daily"), 0);
  assert.deepEqual(ctx.r2.calls, []);
});

// ── 감사·로그에 내용 없음 ──

test("감사·로그: 계약서 표식 글자·거래 제목·R2 키·거래 번호·파일 번호·키·사진·응답 본문이 없고, 로그 칸은 정해진 것뿐이다", async (t) => {
  installNetworkTrap(t);
  const ctx = await setupAi();
  const logs = [];
  const log = (entry) => logs.push(entry);
  const { groupId } = (await post(ctx, { auditLog: log })).json.data;
  // 실패 1번(다른 묶음, 시작 전 오류) + 성공 1번
  const failing = await queuedGroup();
  await runCron(failing, scriptedClaude([httpError(500)]), { log });
  await runCron(ctx, scriptedClaude([done(sampleContract({ warnings: ["가상 900101-1234567"] }))]), { log });
  const ready = await getGroup(ctx, groupId, { auditLog: log });
  assert.equal(ready.json.data.group.status, "ready");
  await cancel(ctx, groupId, { auditLog: log });

  const auditText = JSON.stringify(rows(ctx.database, "SELECT at, actor_email, action, target_type, target_id, request_id, outcome, reason FROM audit_events"));
  const logText = JSON.stringify(logs);
  const messageId = jobRows(ctx.database)[0].openai_response_id;
  const photo = Buffer.from(ctx.images[0]).toString("base64").slice(0, 40);
  const secrets = [MARK.title, MARK.key, MARK.property, MARK.quote, FAKE_CLAUDE_KEY, "900101-1234567", "삼억오천만원", ctx.dealId, ...ctx.fileIds, "350000000", "2026-12-30", photo, "fake upstream error", "claim:"];
  for (const secret of secrets) {
    assert.equal(auditText.includes(secret), false, `감사에 없음: ${secret}`);
    assert.equal(logText.includes(secret), false, `로그에 없음: ${secret}`);
  }
  assert.equal(auditText.includes(messageId), false, "감사에 메시지 ID 없음");
  const claudeLogs = logs.filter((entry) => entry.event === "ai_claude");
  assert.equal(claudeLogs.length, 2, "부른 횟수만큼 1줄");
  const allowed = new Set(["event", "requestId", "run", "upstreamRequestId", "model", "effort", "status", "code", "stopReason", "inputTokens", "outputTokens", "ms", "level"]);
  for (const entry of claudeLogs) assert.deepEqual(Object.keys(entry).filter((key) => !allowed.has(key)), []);
  assert.deepEqual(claudeLogs.map((entry) => entry.code ?? entry.stopReason), ["AI_UPSTREAM_FAILED", "end_turn"]);
  for (const { reason } of rows(ctx.database, "SELECT reason FROM audit_events")) assert.match(reason, /^kind=contract_schedule;(files=2;reads=1|results=1|open=0)$/u);
});

test("조회: 결과 열람 감사(ai.view)를 남기지 못하면 결과를 주지 않고 503 AUDIT_UNAVAILABLE이다(감사가 다시 되면 Claude를 더 부르지 않고 준다)", async (t) => {
  installNetworkTrap(t);
  const ctx = await queuedGroup();
  await runCron(ctx, scriptedClaude([done()]));
  // ai.view 감사 넣기만 실패하게 한다(다른 감사·정산은 그대로).
  ctx.database.exec("CREATE TRIGGER zz_block_ai_view BEFORE INSERT ON audit_events WHEN NEW.action = 'ai.view' BEGIN SELECT RAISE(ABORT, 'ZZAUDIT 막힘'); END");
  const blocked = await getGroup(ctx, ctx.groupId);
  assert.equal(blocked.status, 503);
  assert.equal(blocked.json.error.code, "AUDIT_UNAVAILABLE");
  assert.equal(blocked.json.error.retryable, true);
  assert.equal(blocked.json.data, undefined, "결과가 담긴 본문을 주지 않음");
  const text = JSON.stringify(blocked.json);
  for (const leaked of [MARK.property, MARK.quote, "ZZAUDIT", "contract_date", "price_won"]) assert.equal(text.includes(leaked), false, leaked);
  assert.deepEqual(audits(ctx.database, "ai.view"), []);
  assert.deepEqual(usageOnly(ctx.database), [[1, ACTUAL]]);
  ctx.database.exec("DROP TRIGGER zz_block_ai_view");
  const ok = await getGroup(ctx, ctx.groupId);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.data.jobs.map((job) => job.result), [sampleContract()]);
  assert.equal(audits(ctx.database, "ai.view").length, 1);
});
