// Claude 공통 부품(worker/claude-client.mjs) 단위 시험. 가짜 fetch만 쓰고 실제 Claude는 부르지 않는다.
// 예약을 돌려줄지 가르는 beforeStream(2026-12-09 대장 확정판 "스트림이 시작됐는가")을 오류 종류마다 본다.
import assert from "node:assert/strict";
import test from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_API_ROOT, CLAUDE_FALLBACK_BETA, createClaudeClient, readClaudeOutput, runClaudeMessage } from "../worker/claude-client.mjs";
import { WorkAiError } from "../worker/work-ai-error.mjs";
import {
  FAKE_CLAUDE_KEY,
  FAKE_MODEL,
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
    content: [{ type: "thinking", thinking: "버림" }, { type: "text", text: "앞" }, { type: "fallback", model: "x" }, { type: "text", text: "뒤" }],
    usage: { input_tokens: 100, cache_creation_input_tokens: 20, cache_read_input_tokens: 3, output_tokens: 50 },
  });
  assert.deepEqual(good, { stopReason: "end_turn", text: "앞뒤", inputTokens: 123, outputTokens: 50, usageKnown: true, model: "claude-test-fallback", messageId: "msg_abc123" });

  const odd = readClaudeOutput({ id: "resp_1", model: "모델 이름", stop_reason: "x".repeat(60), content: "글", usage: { input_tokens: -1, output_tokens: 1.5 } });
  assert.deepEqual(odd, { stopReason: "x".repeat(40), text: "", inputTokens: 0, outputTokens: 0, usageKnown: false, model: null, messageId: null });
  assert.equal(readClaudeOutput({ usage: { input_tokens: 5 } }).usageKnown, false, "출력 토큰이 없으면 믿지 않음");
  assert.deepEqual(readClaudeOutput(null), { stopReason: null, text: "", inputTokens: 0, outputTokens: 0, usageKnown: false, model: null, messageId: null });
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
