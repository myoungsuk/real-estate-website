// Claude 공통 부품(worker/claude-client.mjs) 단위 시험. 가짜 fetch만 쓰고 실제 Claude는 부르지 않는다.
// 예약을 돌려줄지 가르는 beforeStream(2026-12-09 대장 확정판 "스트림이 시작됐는가")을 오류 종류마다 본다.
import assert from "node:assert/strict";
import test from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_API_ROOT, CLAUDE_FALLBACK_BETA, createClaudeClient, parseClaudeResult, readClaudeOutput, runClaudeMessage } from "../worker/claude-client.mjs";
import { claudeUsageCost, estimateCostMicroUsd } from "../worker/work-ai-config.mjs";
import { WorkAiError } from "../worker/work-ai-error.mjs";
import {
  FAKE_CLAUDE_KEY,
  FAKE_FALLBACK_MODEL,
  FAKE_MODEL,
  FAKE_PRICES,
  completed,
  hangBeforeHeaders,
  httpError,
  installNetworkTrap,
  networkError,
  scriptedClaude,
  stallAfterStart,
  streamBreak,
  streamErrorEvent,
} from "./claude-fixtures.mjs";

const params = () => ({ model: FAKE_MODEL, max_tokens: 1000, system: "지시문", messages: [{ role: "user", content: "자료" }] });
const env = { ANTHROPIC_API_KEY: `  ${FAKE_CLAUDE_KEY}\n` };
const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const START = sse("message_start", { message: { id: "msg_cut1", type: "message", role: "assistant", model: FAKE_MODEL, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
const TEXT = sse("content_block_start", { index: 0, content_block: { type: "text", text: "" } }) + sse("content_block_delta", { index: 0, delta: { type: "text_delta", text: "{}" } }) + sse("content_block_stop", { index: 0 });
const streamOf = (body) => () => () => new Response(body, { status: 200, headers: { "content-type": "text/event-stream", "request-id": "req_fake_0003" } });
// 끝 신호 없이 끝난 스트림 둘: message_stop이 아예 없음 / message_stop은 왔지만 stop_reason을 실은 message_delta가 없음.
const noStop = streamOf(START + TEXT + sse("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 3 } }));
const noStopReason = streamOf(START + TEXT + sse("message_stop", {}));
const costEnv = { ANTHROPIC_PRICES_JSON: JSON.stringify(FAKE_PRICES) };

async function failureOf(step, { timeoutMs } = {}) {
  const ai = scriptedClaude([step]);
  const client = createClaudeClient(env, ai.fetcher);
  const error = await runClaudeMessage(client, params(), { timeoutMs }).then(() => null, (caught) => caught);
  assert.ok(error instanceof WorkAiError, `WorkAiError가 아님: ${error?.name}`);
  return { error, ai };
}

test("클라이언트: 키 앞뒤 공백을 지워 Bearer로 보내고, 정해 둔 주소(api.anthropic.com)로만 부르며, 대신 모델 beta 머리줄과 fallbacks를 싣는다", async (t) => {
  installNetworkTrap(t);
  const ai = scriptedClaude([completed({ ok: true })]);
  const { message, requestId } = await runClaudeMessage(createClaudeClient(env, ai.fetcher), params());
  assert.equal(requestId, "req_fake_0001");
  assert.equal(message.content[0].text, "{\"ok\":true}");
  assert.equal(ai.calls.length, 1);
  const [call] = ai.calls;
  assert.equal(call.apiKeyIsFake, true, "앞뒤 공백을 지운 키");
  assert.equal(call.path, "/v1/messages");
  assert.ok(call.beta.split(",").map((item) => item.trim()).includes(CLAUDE_FALLBACK_BETA));
  assert.equal(call.body.fallbacks, "default");
  assert.equal("betas" in call.body, false, "beta는 머리줄로만");
  assert.equal(call.body.stream, true);
  assert.equal(CLAUDE_API_ROOT, "https://api.anthropic.com");
  assert.deepEqual(ai.violations, [], "가짜는 api.anthropic.com 밖 주소를 위반으로 남김");
});

test("자동 재시도 0회: 529·연결 실패도 한 번만 부른다", async (t) => {
  installNetworkTrap(t);
  for (const step of [httpError(529, "overloaded_error"), networkError()]) {
    const { ai } = await failureOf(step);
    assert.equal(ai.calls.length, 1);
  }
});

// 세 갈래 중 앞 두 갈래(끝까지 받은 것은 위 시험과 readClaudeOutput 시험): 스트림 시작 전 오류 → beforeStream true, 시작 뒤 끊김·시간 초과 → false.
test("beforeStream: 첫 이벤트 전 HTTP 오류·연결 실패는 true, 첫 이벤트 뒤 끊김과 시간 초과(첫 이벤트 전이어도)는 false다", async (t) => {
  installNetworkTrap(t);
  const cases = [
    ["400", httpError(400, "invalid_request_error"), { code: "AI_REQUEST_INVALID", status: 400, beforeStream: true }],
    ["401", httpError(401, "authentication_error"), { code: "AI_CONFIG_INVALID", status: 401, beforeStream: true }],
    ["403", httpError(403, "permission_error"), { code: "AI_CONFIG_INVALID", status: 403, beforeStream: true }],
    ["404", httpError(404, "not_found_error"), { code: "AI_NOT_FOUND", status: 404, beforeStream: true }],
    ["413", httpError(413, "request_too_large"), { code: "AI_REQUEST_INVALID", status: 413, beforeStream: true }],
    ["429", httpError(429, "rate_limit_error"), { code: "AI_RATE_LIMITED", status: 429, beforeStream: true }],
    ["500", httpError(500), { code: "AI_UPSTREAM_FAILED", status: 500, beforeStream: true }],
    ["529", httpError(529, "overloaded_error"), { code: "AI_UPSTREAM_FAILED", status: 529, beforeStream: true }],
    ["연결 실패", networkError(), { code: "AI_NETWORK", status: null, beforeStream: true }],
    ["스트림 안 오류 이벤트", streamErrorEvent(), { code: "AI_UPSTREAM_FAILED", status: null, beforeStream: false }],
    ["받는 도중 끊김", streamBreak(), { code: "AI_NETWORK", status: null, beforeStream: false }],
    ["머리줄 전 시간 초과", hangBeforeHeaders(), { code: "AI_TIMEOUT", status: null, beforeStream: false }, 30],
    ["첫 이벤트 뒤 시간 초과", stallAfterStart(), { code: "AI_TIMEOUT", status: null, beforeStream: false }, 30],
    ["message_stop 없이 끝남", noStop(), { code: "AI_STREAM_INCOMPLETE", status: null, beforeStream: false }],
    ["stop_reason 없이 끝남", noStopReason(), { code: "AI_STREAM_INCOMPLETE", status: null, beforeStream: false }],
  ];
  for (const [name, step, expected, timeoutMs] of cases) {
    const { error } = await failureOf(step, { timeoutMs });
    assert.deepEqual({ code: error.code, status: error.status, beforeStream: error.beforeStream }, expected, name);
    assert.equal(error.message, expected.code, `${name}: 오류 글은 고정 코드만`);
    assert.equal(/fake (upstream error|overloaded)|terminated|fetch failed/u.test(JSON.stringify({ ...error, message: error.message, stack: error.stack })), false, `${name}: 상대 오류 글을 담지 않음`);
    if (expected.status !== null) assert.equal(error.upstreamRequestId, "req_fake_0002", `${name}: 요청 ID`);
  }
});

test("SDK 자체 시간 제한(머리줄 기다림, APIConnectionTimeoutError)도 AI_TIMEOUT이고 돌려주지 않는다(beforeStream false)", async (t) => {
  installNetworkTrap(t);
  const ai = scriptedClaude([hangBeforeHeaders()]);
  const client = new Anthropic({ apiKey: FAKE_CLAUDE_KEY, authToken: null, baseURL: CLAUDE_API_ROOT, fetch: ai.fetcher, maxRetries: 0, timeout: 30, logLevel: "off" });
  const error = await runClaudeMessage(client, params(), { timeoutMs: 60_000 }).then(() => null, (caught) => caught);
  assert.deepEqual([error?.code, error?.beforeStream], ["AI_TIMEOUT", false]);
});

test("readClaudeOutput: 글 블록만 잇고, 캐시 토큰을 입력에 더하며, 사용량·모델·메시지 ID가 이상하면 믿지 않는다", () => {
  const good = readClaudeOutput({
    id: "msg_abc123",
    model: "claude-test-fallback",
    stop_reason: "end_turn",
    content: [{ type: "thinking", thinking: "버림" }, { type: "text", text: "앞" }, { type: "fallback", from: { model: "a" }, to: { model: "b" } }, { type: "text", text: "뒤" }],
    usage: { input_tokens: 100, cache_creation_input_tokens: 20, cache_read_input_tokens: 3, output_tokens: 50 },
  });
  assert.deepEqual(good, { stopReason: "end_turn", text: "앞뒤", textAfterFallback: "뒤", iterations: null, iterationsValid: false, inputTokens: 123, outputTokens: 50, usageKnown: true, model: "claude-test-fallback", messageId: "msg_abc123" });

  const odd = readClaudeOutput({ id: "resp_1", model: "모델 이름", stop_reason: "x".repeat(60), content: "글", usage: { input_tokens: -1, output_tokens: 1.5, iterations: [] } });
  assert.deepEqual(odd, { stopReason: "x".repeat(40), text: "", textAfterFallback: null, iterations: null, iterationsValid: false, inputTokens: 0, outputTokens: 0, usageKnown: false, model: null, messageId: null });
  assert.equal(readClaudeOutput({ usage: { input_tokens: 5 } }).usageKnown, false, "출력 토큰이 없으면 믿지 않음");
  assert.equal(readClaudeOutput(null).text, "");

  const iterations = readClaudeOutput({ usage: { input_tokens: 1, output_tokens: 1, iterations: [
    { type: "message", model: null, input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 7 },
    { type: "fallback_message", model: "claude-test-fallback", input_tokens: 20, output_tokens: 9 },
  ] } });
  assert.deepEqual([iterations.iterations, iterations.iterationsValid], [[{ model: null, inputTokens: 15, outputTokens: 7 }, { model: "claude-test-fallback", inputTokens: 20, outputTokens: 9 }], true]);
  assert.equal(readClaudeOutput({ usage: { iterations: [{ type: "message", model: "m", input_tokens: -1, output_tokens: 1 }] } }).iterationsValid, false, "토큰 수가 이상한 항목");
});

test("대신 모델 글: 전체를 이어 붙여 먼저 읽고, 안 되면 마지막 fallback 블록 뒤 글만 읽으며, 둘 다 안 되면 null이다", () => {
  const parse = (text) => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  const outputOf = (blocks) => readClaudeOutput({ content: blocks, stop_reason: "end_turn", usage: {} });
  const fallback = { type: "fallback", from: { model: FAKE_MODEL }, to: { model: FAKE_FALLBACK_MODEL } };
  // 이어 쓰기: 앞 글에 대신 모델이 이어 써서 전체가 JSON 하나.
  assert.deepEqual(parseClaudeResult(outputOf([{ type: "text", text: "{\"title\":\"앞" }, fallback, { type: "text", text: "뒤\"}" }]), parse), { title: "앞뒤" });
  // 처음부터 다시 씀: 전체는 깨지고 fallback 뒤 글만 JSON.
  assert.deepEqual(parseClaudeResult(outputOf([{ type: "text", text: "{\"title\":\"앞" }, fallback, { type: "text", text: "{\"title\":\"새 글\"}" }]), parse), { title: "새 글" });
  // fallback 블록이 둘이면 마지막 뒤만.
  assert.deepEqual(parseClaudeResult(outputOf([{ type: "text", text: "{" }, fallback, { type: "text", text: "{\"a\"" }, fallback, { type: "text", text: "{\"b\":1}" }]), parse), { b: 1 });
  // 둘 다 안 됨 → null(부르는 쪽이 AI_RESULT_INVALID로 닫음).
  assert.equal(parseClaudeResult(outputOf([{ type: "text", text: "{\"title\":" }, fallback, { type: "text", text: "깨진 글" }]), parse), null);
  // fallback 블록이 없으면 전체만 읽음.
  assert.equal(parseClaudeResult(outputOf([{ type: "text", text: "깨진 글" }]), parse), null);
  assert.deepEqual(parseClaudeResult(outputOf([{ type: "text", text: "{\"ok\":true}" }]), parse), { ok: true });
});

test("비용(claudeUsageCost): iterations 없음은 최상위 × 답한 모델, 있으면 시도마다 그 모델 단가로 더하고, 모델이 빈 항목은 답한 모델로, 단가표에 없는 모델이 있으면 max(예약, 아는 몫)", () => {
  const price = (model, input, output) => estimateCostMicroUsd(FAKE_PRICES[model], input, output);
  const RESERVED = 1_000_000;
  const outputOf = (usage, model = FAKE_MODEL) => readClaudeOutput({ model, usage });
  // 1. 평소(iterations null): 최상위 사용량 × 실제로 답한 모델.
  assert.deepEqual(claudeUsageCost(costEnv, outputOf({ input_tokens: 4000, output_tokens: 5000, iterations: null }, FAKE_FALLBACK_MODEL), FAKE_MODEL, RESERVED),
    { actualCostMicroUsd: price(FAKE_FALLBACK_MODEL, 4000, 5000), inputTokens: 4000, outputTokens: 5000 });
  // 답한 모델이 비면 요청 모델, 사용량을 모르면 예약액.
  assert.equal(claudeUsageCost(costEnv, outputOf({ input_tokens: 10, output_tokens: 10 }, "모델 이름"), FAKE_MODEL, RESERVED).actualCostMicroUsd, price(FAKE_MODEL, 10, 10));
  assert.deepEqual(claudeUsageCost(costEnv, outputOf({ input_tokens: 10 }), FAKE_MODEL, RESERVED), { actualCostMicroUsd: RESERVED, inputTokens: null, outputTokens: null });
  // 2. 대신 모델이 답함: 도중에 거절한 첫 시도(요청 모델)도 정상 요금으로 더한다. 최상위 usage는 마지막 시도만 담음.
  const fellBack = outputOf({ input_tokens: 3000, output_tokens: 2000, iterations: [
    { type: "message", model: FAKE_MODEL, input_tokens: 3000, output_tokens: 800 },
    { type: "fallback_message", model: FAKE_FALLBACK_MODEL, input_tokens: 3000, output_tokens: 2000 },
  ] }, FAKE_FALLBACK_MODEL);
  assert.deepEqual(claudeUsageCost(costEnv, fellBack, FAKE_MODEL, RESERVED),
    { actualCostMicroUsd: price(FAKE_MODEL, 3000, 800) + price(FAKE_FALLBACK_MODEL, 3000, 2000), inputTokens: 6000, outputTokens: 2800 });
  // 3. 모델이 null인 항목은 답한 모델(message.model)로 본다.
  const nullModel = outputOf({ input_tokens: 1, output_tokens: 1, iterations: [{ type: "message", model: null, input_tokens: 100, output_tokens: 200 }] }, FAKE_FALLBACK_MODEL);
  assert.equal(claudeUsageCost(costEnv, nullModel, FAKE_MODEL, RESERVED).actualCostMicroUsd, price(FAKE_FALLBACK_MODEL, 100, 200));
  const nullBoth = outputOf({ input_tokens: 1, output_tokens: 1, iterations: [{ type: "message", model: null, input_tokens: 100, output_tokens: 200 }] }, null);
  assert.equal(claudeUsageCost(costEnv, nullBoth, FAKE_MODEL, RESERVED).actualCostMicroUsd, price(FAKE_MODEL, 100, 200), "답한 모델도 없으면 요청 모델");
  // 4. 단가표에 없는 모델이 있으면 max(예약액, 아는 몫 합). 아는 몫이 더 크면 아는 몫.
  const unpriced = outputOf({ input_tokens: 1, output_tokens: 1, iterations: [
    { type: "message", model: FAKE_MODEL, input_tokens: 100, output_tokens: 100 },
    { type: "fallback_message", model: "claude-unknown", input_tokens: 100, output_tokens: 100 },
  ] });
  assert.equal(claudeUsageCost(costEnv, unpriced, FAKE_MODEL, RESERVED).actualCostMicroUsd, RESERVED);
  assert.equal(claudeUsageCost(costEnv, unpriced, FAKE_MODEL, 1).actualCostMicroUsd, price(FAKE_MODEL, 100, 100), "아는 몫이 예약보다 크면 아는 몫");
  // 토큰 수가 이상한 항목도 같은 보수 규칙.
  const broken = outputOf({ input_tokens: 1, output_tokens: 1, iterations: [{ type: "message", model: FAKE_MODEL, input_tokens: "많이", output_tokens: 100 }] });
  assert.equal(claudeUsageCost(costEnv, broken, FAKE_MODEL, RESERVED).actualCostMicroUsd, RESERVED);
});

test("스트림으로 받은 usage.iterations는 SDK가 최종 메시지에 옮기고 비용 셈에 쓰인다", async (t) => {
  installNetworkTrap(t);
  const iterations = [
    { type: "message", model: FAKE_MODEL, input_tokens: 50, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, cache_creation: null },
    { type: "fallback_message", model: FAKE_FALLBACK_MODEL, input_tokens: 60, output_tokens: 30, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, cache_creation: null },
  ];
  const body = START + TEXT + sse("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 30, iterations } }) + sse("message_stop", {});
  const ai = scriptedClaude([streamOf(body)()]);
  const output = readClaudeOutput((await runClaudeMessage(createClaudeClient(env, ai.fetcher), params())).message);
  assert.equal(output.iterations.length, 2);
  assert.equal(claudeUsageCost(costEnv, output, FAKE_MODEL, 1).actualCostMicroUsd,
    estimateCostMicroUsd(FAKE_PRICES[FAKE_MODEL], 50, 20) + estimateCostMicroUsd(FAKE_PRICES[FAKE_FALLBACK_MODEL], 60, 30));
});

test("끝까지 받은 스트림(거절·출력 상한 포함)은 오류가 아니고 stop_reason·사용량·답한 모델을 그대로 넘긴다", async (t) => {
  installNetworkTrap(t);
  const ai = scriptedClaude([
    completed("", { stopReason: "refusal", model: "claude-test-fallback", usage: { input_tokens: 10, output_tokens: 2 } }),
    completed("{\"a\":", { stopReason: "max_tokens", usage: { input_tokens: 10, output_tokens: 1000 } }),
  ]);
  const client = createClaudeClient(env, ai.fetcher);
  const refused = readClaudeOutput((await runClaudeMessage(client, params())).message);
  assert.deepEqual([refused.stopReason, refused.model, refused.inputTokens, refused.outputTokens, refused.usageKnown], ["refusal", "claude-test-fallback", 10, 2, true]);
  const cut = readClaudeOutput((await runClaudeMessage(client, params())).message);
  assert.deepEqual([cut.stopReason, cut.outputTokens, cut.messageId?.startsWith("msg_")], ["max_tokens", 1000, true]);
});
