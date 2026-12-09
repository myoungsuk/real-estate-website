// 글 초안(P3) 쪽 1분 예약 시험(설계서 22.11절, 2026-12-09 OpenAI에서 Claude로 옮김, 사용자 결정 "1분 예약이 바로 부름").
// 화면 요청(POST /blog/drafts)은 한도를 예약하고 queued 행만 넣는다. 1분 예약(`* * * * *`, worker/work-ai-cron.mjs runClaudeCron)이
// 행을 가져가(claim) Claude를 부른 뒤 결과·실제 비용을 D1에 적는지 본다. 계약서 AI 쪽은 tests/work-ai-*.test.mjs가 본다.
// 진짜 SQLite(node:sqlite)에 migrations/work 전부를 적용하고, Claude는 tests/claude-fixtures.mjs의 가짜 fetch로만 부른다(실제 호출 0번).
import test from "node:test";
import assert from "node:assert/strict";
import { AI_POLL_CRON, CLAUDE_RUNS_PER_WAKE, runClaudeCron } from "../worker/work-ai-cron.mjs";
import { BLOG_CLAIM_LEASE_MS, BLOG_POLL_LOOKBACK_MS, BLOG_POLL_MAX_ROWS, BLOG_SET_LINES, BLOG_WAIT_MAX_MS, OPEN_DRAFTS_SQL, cleanupBlogDrafts } from "../worker/work-blog.mjs";
import { REALPRICE_CRON, handleScheduled } from "../worker/work-scheduled.mjs";
import {
  FAKE_FALLBACK_MODEL,
  FAKE_MAX_OUTPUT,
  FAKE_MODEL,
  FAKE_PRICES,
  FALLBACK_BETA,
  blogEnv,
  completed,
  httpError,
  installNetworkTrap,
  sampleResult,
  scriptedClaude,
  stallAfterStart,
  streamBreak,
} from "./claude-fixtures.mjs";
import { AI_PRICES, aiEnv } from "./work-ai-test-kit.mjs";
import { NOW, createR2, freshDb, rows, work } from "./work-test-kit.mjs";

const MINUTE = 60_000;
const COMPLEX = { type: "complex", id: "leaders-city-5" };
// 가짜 단가표(입력 100만 토큰당 4달러·출력 20달러)로 4,000·5,000 토큰을 받은 값.
const ACTUAL_4000_5000 = Math.ceil((4000 * 4_000_000 + 5000 * 20_000_000) / 1_000_000); // 116,000 마이크로달러
const AT_0500_UTC = Date.parse("2026-11-17T05:00:00.000Z"); // 매시 정각(설정 경고를 남기는 차례)
const AT_0507_UTC = Date.parse("2026-11-17T05:07:00.000Z");

const usageRows = (database) => rows(database, "SELECT day, create_requests, estimated_cost_micro_usd, input_tokens, output_tokens FROM ai_usage_daily ORDER BY day");
const usageOf = (database) => usageRows(database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]);
const draftRows = (database) => rows(database, "SELECT * FROM blog_drafts ORDER BY created_at, id");
const statusOf = (database) => draftRows(database).map((row) => [row.status, row.error_code]);
// 글 초안이 끝까지 하나 받아졌을 때의 blog 결과. failedRuns는 실패로 닫힌 행 수, failed는 정리·실행 중 예외 수(errors 포함)다.
const BLOG_ONE_DONE = { outcome: "ok", polled: 1, changed: 0, failed: 0, ran: 1, completed: 1, failedRuns: 0, unknown: 0, skipped: 0, errors: 0 };

function collect() {
  const entries = [];
  return { entries, log: (entry) => entries.push(entry) };
}

async function setLimits(env, { daily = 20, monthly = 50_000_000 } = {}) {
  const result = await work(env, "/blog/limits", { method: "PUT", body: { version: 0, dailyCreateLimit: daily, monthlyCostLimitMicroUsd: monthly } });
  assert.equal(result.status, 200, JSON.stringify(result.json));
}

// 글 초안만 켠 D1과 env. 초안을 만든 뒤(queued, Claude 0번) ID와 미리 더한 비용을 돌려준다. 만든 시각은 NOW + 편 번호(ms).
async function blogSetup({ drafts = 1, body = { source: COMPLEX, style: "plain" } } = {}) {
  const { database, db } = freshDb();
  const env = blogEnv(db);
  await setLimits(env);
  const ids = [];
  for (let index = 0; index < drafts; index += 1) {
    const made = await work(env, "/blog/drafts", { method: "POST", body, now: NOW + index });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    ids.push(...(made.json.data.drafts ?? [made.json.data.draft]).map((draft) => draft.id));
  }
  const reserved = draftRows(database)[0]?.reserved_cost_micro_usd ?? 0;
  return { database, db, env, ids, id: ids[0], reserved };
}

// 1분 예약 1번(work-scheduled.mjs가 예약 글자로 나눠 runClaudeCron을 부르는 길 그대로).
const cron = (env, now, claude, { log = () => {}, claudeTimeoutMs } = {}) =>
  handleScheduled({ cron: AI_POLL_CRON, scheduledTime: now }, env, {}, { log, now: () => now, claudeFetch: claude.fetcher, claudeTimeoutMs });

const bothEnv = (db) => aiEnv(db, createR2(), {
  WORK_BLOG_ENABLED: "true",
  ANTHROPIC_MODEL_BLOG: FAKE_MODEL,
  ANTHROPIC_EFFORT: "xhigh",
  ANTHROPIC_PRICES_JSON: JSON.stringify({ ...AI_PRICES, ...FAKE_PRICES }),
});

test("TK-155 1분 예약의 켜기 값 조합 4가지: 둘 다 꺼짐은 D1·외부 요청·로그 0, 글 초안만 켜면 글 초안만, 계약서 AI만 켜면 글 초안은 보지 않음, 둘 다 켜면 둘 다", async (t) => {
  installNetworkTrap(t);
  // ① 둘 다 꺼짐: env.WORK_DB에 손도 대지 않는다.
  for (const flag of [undefined, "false", "TRUE", "1", ""]) {
    let touched = 0;
    const trap = { prepare() { touched += 1; throw new Error("D1에 손댐"); }, batch() { touched += 1; throw new Error("D1에 손댐"); } };
    const env = { WORK_TOOLS_ENABLED: "true", WORK_AI_ENABLED: undefined, WORK_BLOG_ENABLED: flag, get WORK_DB() { touched += 1; return trap; }, get WORK_FILES() { touched += 1; return null; } };
    const { entries, log } = collect();
    const none = scriptedClaude();
    assert.deepEqual(await handleScheduled({ cron: AI_POLL_CRON, scheduledTime: AT_0500_UTC }, env, {}, { log, claudeFetch: none.fetcher }), { outcome: "disabled" });
    assert.deepEqual(await runClaudeCron(env, { log, claudeFetch: none.fetcher }), { outcome: "disabled" });
    assert.equal(touched, 0, `켜기 값 ${String(flag)}: WORK_DB·WORK_FILES 접근 0번`);
    assert.deepEqual([entries, none.calls.length], [[], 0]);
  }

  // ② 글 초안만 켬: 계약서 AI 쪽은 disabled 그대로, 글 초안만 가져간다(R2 파일 저장소는 부르지 않음).
  // 합친 예약은 바인딩을 미리 읽어 두므로(work-ai-cron.mjs runInner) 읽기가 아니라 R2 메서드 호출 수를 센다.
  const only = await blogSetup();
  let filesTouched = 0;
  const filesTrap = new Proxy({}, { get: () => () => { filesTouched += 1; throw new Error("R2에 손댐"); } });
  const blogOnlyEnv = { ...only.env, WORK_FILES: filesTrap };
  const first = scriptedClaude([completed(sampleResult())]);
  assert.deepEqual(await cron(blogOnlyEnv, NOW + MINUTE, first), { outcome: "disabled", blog: BLOG_ONE_DONE });
  assert.equal(filesTouched, 0);
  assert.deepEqual(statusOf(only.database), [["completed", null]]);
  assert.deepEqual([first.calls.length, first.violations], [1, []]);

  // ③ 계약서 AI만 켬: 열린 글 초안이 있어도 보지 않는다.
  const aiOnly = await blogSetup();
  const none = scriptedClaude();
  assert.deepEqual(await cron(aiEnv(aiOnly.db, createR2()), NOW + MINUTE, none), { outcome: "idle", polled: 0 });
  assert.equal(none.calls.length, 0);
  assert.deepEqual(statusOf(aiOnly.database), [["queued", null]]);

  // ④ 둘 다 켬: 계약서 AI는 열린 작업이 없어 idle, 글 초안은 받는다. 실거래가 예약(*/10)에서는 글 초안을 보지 않는다.
  const both = await blogSetup();
  const env = bothEnv(both.db);
  const untouched = scriptedClaude();
  await handleScheduled({ cron: REALPRICE_CRON, scheduledTime: AT_0507_UTC }, env, {}, { log: () => {}, now: () => AT_0507_UTC, claudeFetch: untouched.fetcher });
  assert.equal(untouched.calls.length, 0, "*/10 예약은 글 초안을 가져가지 않음");
  assert.deepEqual(statusOf(both.database), [["queued", null]]);
  const second = scriptedClaude([completed(sampleResult())]);
  assert.deepEqual(await cron(env, NOW + MINUTE, second), { outcome: "idle", polled: 0, blog: BLOG_ONE_DONE });
  assert.deepEqual(statusOf(both.database), [["completed", null]]);
  assert.deepEqual(usageOf(both.database), [[1, ACTUAL_4000_5000]]);
});

test("TK-156 가져가기 → 부르기 → 정산: 가져가는 순간 보낼 내용(result_json)을 지우고 in_progress로 바꾸며, 본문은 생각 깊이·구조화 출력·대신 모델만 쓰고, 끝나면 실제 비용으로 한 번 바로잡은 뒤 다시 부르지 않음", async (t) => {
  installNetworkTrap(t);
  const { database, env, id, reserved } = await blogSetup();
  assert.match(draftRows(database)[0].result_json, /"pending"/u, "가져가기 전에는 보낼 내용을 둠");
  assert.deepEqual(usageOf(database), [[1, reserved]]);
  let duringCall = null;
  const claude = scriptedClaude([(call) => {
    // 부르는 동안의 행: 가져감 표시(claim:)·in_progress·보낼 내용 지움.
    const [row] = draftRows(database);
    duringCall = { status: row.status, claim: row.openai_response_id, resultJson: row.result_json };
    return completed(sampleResult())(call);
  }]);
  const { entries, log } = collect();
  const result = await cron(env, NOW + MINUTE, claude, { log });
  assert.deepEqual(result.blog, BLOG_ONE_DONE);
  assert.equal(duringCall.status, "in_progress");
  assert.match(duringCall.claim, /^claim:[0-9a-f-]{36}$/u);
  assert.equal(duringCall.resultJson, null, "가져가는 문장에서 보낼 내용을 지움");

  // 요청 본문: output_config.effort·json_schema, 생각(thinking)·temperature 칸 없음, 대신 모델(fallbacks "default")과 그 베타 머리줄.
  const [call] = claude.calls;
  assert.deepEqual([call.method, call.path, call.apiKeyIsFake, call.beta], ["POST", "/v1/messages", true, FALLBACK_BETA]);
  assert.deepEqual([call.body.model, call.body.max_tokens, call.body.output_config.effort, call.body.output_config.format.type, call.body.fallbacks], [FAKE_MODEL, FAKE_MAX_OUTPUT, "xhigh", "json_schema", "default"]);
  assert.equal("thinking" in call.body || "temperature" in call.body, false);
  assert.ok(call.signal, "12분 시간 제한 신호");

  const [row] = draftRows(database);
  assert.deepEqual([row.status, row.error_code, row.actual_cost_micro_usd, row.input_tokens, row.output_tokens], ["completed", null, ACTUAL_4000_5000, 4000, 5000]);
  assert.match(row.openai_response_id, /^msg_fake/u, "가져감 표시를 메시지 ID로 바꿈");
  assert.doesNotMatch(row.result_json, /pending/u);
  assert.deepEqual(usageRows(database), [{ day: "2026-11-17", create_requests: 1, estimated_cost_micro_usd: ACTUAL_4000_5000, input_tokens: 4000, output_tokens: 5000 }]);
  assert.deepEqual(entries.find((entry) => entry.event === "blog_poll_cron"), { event: "blog_poll_cron", polled: 1, changed: 0, failed: 0, ran: 1 });
  assert.doesNotMatch(JSON.stringify(entries), /ZZCLAUDE|리더스시티 5블록 단지를 소개/u, "로그에 키·글 없음");

  // 화면 조회는 같은 값을 주고, 다음 분 예약은 끝난 초안을 다시 가져가지 않는다.
  const view = (await work(env, `/blog/drafts/${id}`, { now: NOW + 2 * MINUTE })).json.data.draft;
  assert.deepEqual([view.status, view.actualCostMicroUsd, view.checks], ["completed", ACTUAL_4000_5000, { blocks: [], warnings: [] }]);
  assert.deepEqual((await cron(env, NOW + 2 * MINUTE, claude)).blog, { outcome: "idle", polled: 0 });
  assert.deepEqual([claude.calls.length, claude.remaining(), claude.violations], [1, 0, []]);
});

test("TK-157 completed가 아닌 초안의 result_json(보낼 내용)은 목록·단건 조회 어디에도 싣지 않음: queued·in_progress·failed·cancelled 모두", async (t) => {
  installNetworkTrap(t);
  const { database, env, ids } = await blogSetup({ drafts: 3 });
  // 마지막 편은 가져가기 전에 취소한다(가져가지 않아 Claude 0번, 예약 되돌림).
  const cancelled = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" }, now: NOW + 3 });
  const cancelledId = cancelled.json.data.draft.id;
  assert.equal((await work(env, `/blog/drafts/${cancelledId}/cancel`, { method: "POST", body: {}, now: NOW + 4 })).status, 200);
  const leaks = (json) => /"pending"|"payload"|단지 앞|"instruction"/u.test(JSON.stringify(json));
  const look = async (now) => {
    const list = (await work(env, "/blog/drafts", { now })).json;
    const singles = await Promise.all(ids.concat(cancelledId).map(async (id) => (await work(env, `/blog/drafts/${id}`, { now })).json));
    for (const json of [list, ...singles]) assert.equal(leaks(json), false, JSON.stringify(json).slice(0, 200));
    for (const item of list.data.items) assert.equal(item.result ?? null, null, `${item.status}: 결과 없음`);
    return singles.map((json) => json.data.draft.status);
  };
  assert.deepEqual(await look(NOW + 5), ["queued", "queued", "queued", "queued"]);
  assert.deepEqual(draftRows(database).find((row) => row.id === cancelledId).result_json, null, "취소하면 보낼 내용 지움");

  // 한 번 깰 때 3편까지: 첫 편은 부르는 동안 조회해 보고, 둘째는 스트림 전 오류, 셋째도 같은 차례에 가져감.
  let observed = null;
  const claude = scriptedClaude([
    async (call) => {
      observed = await look(NOW + MINUTE);
      return httpError(400, "invalid_request_error")(call);
    },
    httpError(400, "invalid_request_error"),
    httpError(400, "invalid_request_error"),
  ]);
  const result = await cron(env, NOW + MINUTE, claude);
  assert.equal(result.blog.ran, CLAUDE_RUNS_PER_WAKE);
  assert.ok(observed.includes("in_progress"), JSON.stringify(observed));
  assert.deepEqual(await look(NOW + 2 * MINUTE), ["failed", "failed", "failed", "queued"]);
  assert.deepEqual(draftRows(database).map((row) => row.result_json), [null, null, null, null], "D1에도 남지 않음");
});

test("TK-158 기다리는 끝 30분: 30분까지는 가져갈 수 있고, 넘으면 보내지 않고 failed AI_QUEUE_TIMEOUT·비용 0·예약 되돌림·보낼 내용 지움, 그 뒤 다시 가져가지 않음", async (t) => {
  installNetworkTrap(t);
  // 30분 정각에는 아직 가져간다(기다리는 끝 안).
  const edge = await blogSetup();
  const claude = scriptedClaude([completed(sampleResult())]);
  assert.equal((await cron(edge.env, NOW + BLOG_WAIT_MAX_MS, claude)).blog.completed, 1);
  assert.deepEqual(statusOf(edge.database), [["completed", null]]);

  // 30분이 지나면 예약이 정리만 한다(Claude 0번).
  const late = await blogSetup();
  const none = scriptedClaude();
  const { entries, log } = collect();
  const result = await cron(late.env, NOW + BLOG_WAIT_MAX_MS + MINUTE, none, { log });
  assert.deepEqual(result.blog, { outcome: "ok", polled: 1, changed: 1, failed: 0, ran: 0, completed: 0, failedRuns: 0, unknown: 0, skipped: 0, errors: 0 });
  const [row] = draftRows(late.database);
  assert.deepEqual([row.status, row.error_code, row.actual_cost_micro_usd, row.result_json, row.openai_response_id], ["failed", "AI_QUEUE_TIMEOUT", 0, null, null]);
  assert.deepEqual(usageOf(late.database), [[0, 0]], "예약 되돌림");
  assert.deepEqual(entries, [{ event: "blog_poll_cron", polled: 1, changed: 1, failed: 0, ran: 0 }]);
  assert.deepEqual((await cron(late.env, NOW + BLOG_WAIT_MAX_MS + 2 * MINUTE, none)).blog, { outcome: "idle", polled: 0 }, "닫힌 행은 다시 보지 않음");
  assert.equal(none.calls.length, 0);
  // 화면이 먼저 열어도 같은 값으로 닫힌다.
  const viewed = await blogSetup();
  const view = (await work(viewed.env, `/blog/drafts/${viewed.id}`, { now: NOW + BLOG_WAIT_MAX_MS + 1 })).json.data.draft;
  assert.deepEqual([view.status, view.errorCode, view.actualCostMicroUsd], ["failed", "AI_QUEUE_TIMEOUT", 0]);
  assert.deepEqual(usageOf(viewed.database), [[0, 0]]);
});

test("TK-158 03:00 정리(cleanupBlogDrafts)는 30분 넘게 queued로 남은 행의 보낼 내용을 지우고(pendingCleared), 그 행은 가져가지 않고 기다리는 끝으로 닫힘", async (t) => {
  installNetworkTrap(t);
  const { database, db, env } = await blogSetup();
  const fresh = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain", emphasis: "단지 앞 산책길" }, now: NOW + BLOG_WAIT_MAX_MS });
  const freshId = fresh.json.data.draft.id;
  const at = NOW + BLOG_WAIT_MAX_MS + MINUTE;
  assert.deepEqual(await cleanupBlogDrafts(db, at), { deleted: 0, autoClosed: 0, pendingCleared: 1 });
  const [oldRow, freshRow] = draftRows(database);
  assert.deepEqual([oldRow.status, oldRow.result_json], ["queued", null], "오래된 행의 보낼 내용 지움");
  assert.match(freshRow.result_json, /산책길/u, "기다리는 끝 안의 행은 그대로");
  // 1분 예약: 오래된 행은 가져가지 않고 닫으며(되돌림), 새 행만 부른다.
  const claude = scriptedClaude([completed(sampleResult())]);
  const result = await cron(env, at, claude);
  assert.deepEqual([result.blog.changed, result.blog.ran, result.blog.completed], [1, 1, 1]);
  assert.deepEqual(draftRows(database).map((row) => [row.id === freshId, row.status, row.error_code]), [[false, "failed", "AI_QUEUE_TIMEOUT"], [true, "completed", null]]);
  assert.equal(claude.calls.length, 1);
  assert.equal((await cleanupBlogDrafts(db, at)).pendingCleared, 0, "두 번째는 지울 것 없음");
});

test("TK-159 끊긴 실행: 시간 초과(작은 claudeTimeoutMs·스트림 시작 뒤 멈춤)는 unknown·실제 비용 = 예약이고 다음 차례에 다시 가져가지 않음, 가져간 뒤 14분 넘은 행은 unknown·예약 그대로, 옛 OpenAI 행은 failed·되돌림", async (t) => {
  installNetworkTrap(t);
  const stalled = await blogSetup();
  const claude = scriptedClaude([stallAfterStart()]);
  const result = await cron(stalled.env, NOW + MINUTE, claude, { claudeTimeoutMs: 50 });
  assert.deepEqual([result.blog.ran, result.blog.unknown], [1, 1]);
  const [row] = draftRows(stalled.database);
  assert.deepEqual([row.status, row.error_code, row.actual_cost_micro_usd, row.result_json], ["unknown", "AI_STATE_UNKNOWN", stalled.reserved, null]);
  assert.deepEqual(usageOf(stalled.database), [[1, stalled.reserved]], "되돌리지 않음");
  const next = scriptedClaude();
  assert.deepEqual((await cron(stalled.env, NOW + 2 * MINUTE, next)).blog, { outcome: "idle", polled: 0 }, "다시 가져가지 않음");
  assert.equal(next.calls.length, 0);

  // 예약 실행이 통째로 끊긴 경우(가져감 표시만 남음): 14분까지는 그대로, 넘으면 unknown.
  const lost = await blogSetup();
  lost.database.exec(`UPDATE blog_drafts SET status = 'in_progress', openai_response_id = 'claim:00000000-0000-4000-8000-000000000009', result_json = NULL, updated_at = '${new Date(NOW).toISOString()}'`);
  assert.deepEqual((await cron(lost.env, NOW + BLOG_CLAIM_LEASE_MS, next)).blog.changed, 0);
  assert.deepEqual(statusOf(lost.database), [["in_progress", null]]);
  assert.deepEqual((await cron(lost.env, NOW + BLOG_CLAIM_LEASE_MS + MINUTE, next)).blog.changed, 1);
  assert.deepEqual(draftRows(lost.database).map((item) => [item.status, item.error_code, item.actual_cost_micro_usd]), [["unknown", "AI_STATE_UNKNOWN", lost.reserved]]);
  assert.deepEqual(usageOf(lost.database), [[1, lost.reserved]]);

  // OpenAI 때 열린 채 남은 옛 행(resp_…): 실패로 닫고 비용 0, 예약 되돌림(가져감 ID 자리에 옛 ID를 써서 한 번만).
  const old = await blogSetup();
  old.database.exec("UPDATE blog_drafts SET status = 'in_progress', openai_response_id = 'resp_old_9', result_json = NULL");
  assert.equal((await cron(old.env, NOW + MINUTE, next)).blog.changed, 1);
  assert.deepEqual(draftRows(old.database).map((item) => [item.status, item.error_code, item.actual_cost_micro_usd]), [["failed", "AI_UPSTREAM_FAILED", 0]]);
  assert.deepEqual(usageOf(old.database), [[0, 0]]);
  assert.equal((await cron(old.env, NOW + 2 * MINUTE, next)).blog.outcome, "idle");
  assert.deepEqual(usageOf(old.database), [[0, 0]], "두 번 되돌리지 않음");
  assert.equal(next.calls.length, 0);
});

test("TK-159 한 차례에 세 갈래: 3편을 함께 가져가 스트림 전 529는 되돌림, 스트림 뒤 끊김은 예약 그대로, 대신 모델이 답한 편은 그 모델 단가로 정산", async (t) => {
  installNetworkTrap(t);
  const { database, env } = await blogSetup({ body: { source: COMPLEX, style: "plain", count: 3 } });
  const reservedOf = Object.fromEntries(draftRows(database).map((row) => [JSON.parse(row.disclosure_json).set.n, row.reserved_cost_micro_usd]));
  // 함께 부르므로 순서가 아니라 지시문 끝 줄(편 번호)로 고른다.
  const bySet = (call) => {
    const n = BLOG_SET_LINES.findIndex((line) => call.body.system.endsWith(line)) + 1;
    if (n === 1) return httpError(529, "overloaded_error")(call);
    if (n === 2) return streamBreak()(call);
    return completed(sampleResult(), { model: FAKE_FALLBACK_MODEL })(call);
  };
  const claude = scriptedClaude([bySet, bySet, bySet]);
  const result = await cron(env, NOW + MINUTE, claude);
  assert.deepEqual([result.blog.ran, result.blog.completed, result.blog.unknown, result.blog.failedRuns, result.blog.failed], [3, 1, 1, 1, 0]);
  const bySetRow = Object.fromEntries(draftRows(database).map((row) => [JSON.parse(row.disclosure_json).set.n, [row.status, row.error_code, row.actual_cost_micro_usd]]));
  const fallbackActual = Math.ceil((4000 * 5_000_000 + 5000 * 25_000_000) / 1_000_000);
  assert.deepEqual(bySetRow, {
    1: ["failed", "AI_UPSTREAM_DOWN", 0],
    2: ["unknown", "AI_STATE_UNKNOWN", reservedOf[2]],
    3: ["completed", null, fallbackActual],
  });
  assert.deepEqual(usageOf(database), [[2, reservedOf[2] + fallbackActual]], "1편 몫만 되돌리고, 2편은 예약 그대로, 3편은 대신 모델 단가");
});

test("TK-160 열린 초안이 없으면 D1 조회 1번(색인으로 최근 24시간 범위만)으로 끝나고 쓰기·Claude·로그 0, 끝난·취소한·24시간 넘은 초안은 보지 않으며 한 번에 10행을 보고 3편까지 가져감", async (t) => {
  installNetworkTrap(t);
  const empty = freshDb();
  const emptyEnv = blogEnv(empty.db);
  const { entries, log } = collect();
  const none = scriptedClaude();
  const before = empty.db.stats.statements;
  assert.deepEqual(await cron(emptyEnv, AT_0500_UTC, none, { log }), { outcome: "disabled", blog: { outcome: "idle", polled: 0 } });
  assert.equal(empty.db.stats.statements - before, 1, "D1 조회 1번");
  assert.deepEqual(empty.db.stats.batches, [], "쓰기 0");
  assert.deepEqual(entries, [], "할 일이 없으면 로그도 없음");
  // 표를 다 훑지 않고 created_at 색인으로 범위만 읽는다(읽는 행 수 = 최근 24시간에 만든 초안 수).
  const plan = rows(empty.database, `EXPLAIN QUERY PLAN ${OPEN_DRAFTS_SQL}`, new Date(NOW - BLOG_POLL_LOOKBACK_MS).toISOString(), BLOG_POLL_MAX_ROWS).map((row) => row.detail).join(" | ");
  assert.match(plan, /SEARCH blog_drafts USING INDEX idx_blog_drafts_created \(created_at>\?\)/u, plan);
  assert.doesNotMatch(plan, /SCAN blog_drafts/u, plan);

  // 끝난 초안·취소한 초안만 있으면 여전히 조회 1번으로 끝난다.
  const closed = await blogSetup({ drafts: 2 });
  assert.equal((await work(closed.env, `/blog/drafts/${closed.ids[1]}/cancel`, { method: "POST", body: {}, now: NOW + 2 })).status, 200);
  await cron(closed.env, NOW + MINUTE, scriptedClaude([completed(sampleResult())]));
  assert.deepEqual(draftRows(closed.database).map((row) => [row.status, row.closed]), [["completed", null], ["queued", "cancelled"]]);
  const mark = closed.db.stats.statements;
  assert.deepEqual((await cron(closed.env, NOW + 3 * MINUTE, none)).blog, { outcome: "idle", polled: 0 });
  assert.equal(closed.db.stats.statements - mark, 1);

  // 24시간 넘게 열려 있던 초안은 예약이 보지 않는다(화면에서 열면 그때 기다리는 끝으로 닫힘).
  const stale = await blogSetup();
  assert.deepEqual((await cron(stale.env, NOW + BLOG_POLL_LOOKBACK_MS + MINUTE, none)).blog, { outcome: "idle", polled: 0 });
  assert.deepEqual(statusOf(stale.database), [["queued", null]]);
  const opened = await work(stale.env, `/blog/drafts/${stale.id}`, { now: NOW + BLOG_POLL_LOOKBACK_MS + MINUTE });
  assert.deepEqual([opened.json.data.draft.status, opened.json.data.draft.errorCode], ["failed", "AI_QUEUE_TIMEOUT"]);

  // 한 번에 10행을 보고, 만든 지 오래된 것부터 3편까지 가져간다. 다음 차례가 그다음 3편.
  const many = await blogSetup({ drafts: BLOG_POLL_MAX_ROWS + 2 });
  const batch = scriptedClaude(Array.from({ length: 2 * CLAUDE_RUNS_PER_WAKE }, () => completed(sampleResult())));
  const firstWake = await cron(many.env, NOW + MINUTE, batch);
  assert.deepEqual([firstWake.blog.polled, firstWake.blog.ran], [BLOG_POLL_MAX_ROWS, CLAUDE_RUNS_PER_WAKE]);
  const doneIds = () => draftRows(many.database).filter((row) => row.status === "completed").map((row) => row.id);
  assert.deepEqual(doneIds(), many.ids.slice(0, CLAUDE_RUNS_PER_WAKE));
  const secondWake = await cron(many.env, NOW + 2 * MINUTE, batch);
  assert.deepEqual([secondWake.blog.polled, secondWake.blog.ran], [BLOG_POLL_MAX_ROWS + 2 - CLAUDE_RUNS_PER_WAKE, CLAUDE_RUNS_PER_WAKE]);
  assert.deepEqual(doneIds(), many.ids.slice(0, 2 * CLAUDE_RUNS_PER_WAKE));
  assert.deepEqual([batch.remaining(), batch.violations, none.calls.length], [0, [], 0]);
});

test("TK-161 켰는데 설정이 빠졌으면 D1·Claude 없이 매시 정각에만 경고 1줄, 구조 번호가 코드와 다르면 자료를 고치지 않음, 안에서 난 예외는 고정 코드만 남김", async (t) => {
  installNetworkTrap(t);
  const none = scriptedClaude();
  {
    const missing = await blogSetup();
    const noKeyEnv = { ...missing.env, ANTHROPIC_API_KEY: undefined };
    const { entries, log } = collect();
    const mark = missing.db.stats.statements;
    assert.deepEqual((await cron(noKeyEnv, AT_0507_UTC, none, { log })).blog, { outcome: "config" });
    assert.deepEqual(entries, []);
    assert.deepEqual((await cron(noKeyEnv, AT_0500_UTC, none, { log })).blog, { outcome: "config" });
    assert.deepEqual(entries, [{ event: "blog_poll_cron", level: "warn", code: "BLOG_CRON_CONFIG" }]);
    assert.equal(missing.db.stats.statements - mark, 0, "D1 0번");
    assert.deepEqual(statusOf(missing.database), [["queued", null]]);
  }
  {
    const behind = await blogSetup();
    behind.database.exec("UPDATE settings SET value_json = '6' WHERE key = 'schema_version'");
    const before = draftRows(behind.database);
    const { entries, log } = collect();
    assert.deepEqual((await cron(behind.env, NOW + MINUTE, none, { log })).blog, { outcome: "schema", polled: 0 });
    assert.deepEqual(draftRows(behind.database), before);
    assert.deepEqual(entries, [{ event: "blog_poll_cron", level: "warn", code: "BLOG_CRON_SCHEMA" }]);
  }
  {
    const broken = await blogSetup();
    broken.db.prepare = () => {
      throw new Error("가짜 D1 장애 ZZSECRET");
    };
    const { entries, log } = collect();
    assert.deepEqual(await cron(broken.env, NOW + MINUTE, none, { log }), { outcome: "disabled", blog: { outcome: "internal_error", code: "BLOG_CRON_INTERNAL" } }, "글 초안 표만 실패로 끝남");
    assert.deepEqual(entries, [{ event: "blog_poll_cron", level: "warn", code: "BLOG_CRON_INTERNAL" }]);
    assert.ok(!JSON.stringify(entries).includes("ZZSECRET"), "예외 글은 로그에 남기지 않음");
  }
  assert.equal(none.calls.length, 0);
});

test("TK-161 한 행의 부르기가 예외로 끝나도(D1 쓰기 실패) 같은 차례의 다른 초안은 받고, 그 행은 errors로 센다", async (t) => {
  installNetworkTrap(t);
  const { database, db, env, ids } = await blogSetup({ drafts: 2 });
  // 첫 편을 닫는 batch(정산 + 닫기)만 실패시킨다. 가져가기(claim)는 된다.
  const batch = db.batch.bind(db);
  let failedOnce = false;
  db.batch = async (statements) => {
    if (!failedOnce && statements.length === 2 && draftRows(database).find((row) => row.id === ids[0])?.status === "in_progress") {
      failedOnce = true;
      throw new Error("가짜 D1 쓰기 장애 ZZSECRET");
    }
    return batch(statements);
  };
  const claude = scriptedClaude([completed(sampleResult()), completed(sampleResult())]);
  const { entries, log } = collect();
  const result = await cron(env, NOW + MINUTE, claude, { log });
  assert.equal(failedOnce, true);
  assert.deepEqual([result.blog.ran, result.blog.completed, result.blog.errors, result.blog.failed], [1, 1, 1, 1], "예외 1건은 errors·failed로 셈");
  const byId = Object.fromEntries(draftRows(database).map((row) => [row.id, row.status]));
  assert.deepEqual([byId[ids[0]], byId[ids[1]]], ["in_progress", "completed"], "실패한 편은 가져간 채 남아 14분 뒤 unknown으로 닫힘");
  assert.ok(!JSON.stringify([result, entries]).includes("ZZSECRET"));
});
