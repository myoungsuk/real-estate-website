// 글 초안(P3)·계약서 AI(단계 4) 시험의 가짜 Claude(시험 파일이 아니라 npm test가 직접 돌리지 않음). 실제 Claude는 부르지 않는다.
// - scriptedClaude(steps): 정해 둔 순서대로만 답하는 가짜 fetch. POST /v1/messages 밖이거나 정하지 않은 호출이면 바로 실패로 기록한다.
//   인증 머리줄(SDK 1.18은 apiKey를 Authorization: Bearer로 보냄)은 값 대신 "가짜 표식과 같은지"만 남긴다.
// - 응답은 실제 Messages API 스트림(SSE) 꼴로 만든다(공식 SDK가 그대로 읽음). 2026-12-09 OpenAI 가짜(openai-fixtures.mjs)에서 옮김.
// - installNetworkTrap(t): 전역 fetch를 "주소만 기록하고 바로 실패"로 바꾸고, 시험이 끝나면 되돌리며 기록 0건을 확인한다(TK-29와 같은 방식).
import assert from "node:assert/strict";
import { workEnv } from "./work-test-kit.mjs";

export const FAKE_CLAUDE_KEY = "ZZCLAUDE-7F3A-0000000000000000";
export const FAKE_MODEL = "claude-test-blog";
export const FAKE_FALLBACK_MODEL = "claude-test-fallback";
// 100만 토큰당 마이크로달러: 입력 4달러·출력 20달러(운영 Opus 5.5 단가와 같은 크기, 시험용 이름). 대신 모델은 입력 5달러·출력 25달러.
export const FAKE_PRICES = { [FAKE_MODEL]: { input: 4_000_000, output: 20_000_000 }, [FAKE_FALLBACK_MODEL]: { input: 5_000_000, output: 25_000_000 } };
export const FAKE_MAX_OUTPUT = 64_000;
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const API = "https://api.anthropic.com";

export const blogEnv = (db, extra = {}) => workEnv(db, {
  WORK_TOOLS_ENABLED: undefined,
  WORK_BLOG_ENABLED: "true",
  ANTHROPIC_API_KEY: FAKE_CLAUDE_KEY,
  ANTHROPIC_MODEL: FAKE_MODEL,
  ANTHROPIC_EFFORT: "xhigh",
  ANTHROPIC_MAX_OUTPUT_TOKENS: String(FAKE_MAX_OUTPUT),
  ANTHROPIC_PRICES_JSON: JSON.stringify(FAKE_PRICES),
  ...extra,
});

const encoder = new TextEncoder();
const sse = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const headersOf = (extra = {}) => ({ "content-type": "text/event-stream", "request-id": "req_fake_0001", ...extra });
let messageNo = 0;
export const nextMessageId = () => `msg_fake${String((messageNo += 1)).padStart(6, "0")}`;

function startEvent({ id, model, inputTokens }) {
  return sse("message_start", {
    message: { id, type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: inputTokens, output_tokens: 1 } },
  });
}

// 끝까지 받는 스트림 하나. text는 글(객체면 JSON으로 바꿈), stopReason은 end_turn·refusal·max_tokens 등(null이면 끝 이유 없음).
// before를 주면 그 글 블록 뒤에 대신 모델 표시(fallback) 블록을 두고 text를 잇는다(도중 거절 뒤 대신 모델이 이어 쓴 꼴).
// iterations는 message_delta의 usage.iterations(시도마다의 사용량), stop false면 message_stop을 보내지 않는다.
export function streamMessage(text, { id = nextMessageId(), model = FAKE_MODEL, usage = { input_tokens: 4000, output_tokens: 5000 }, stopReason = "end_turn", usageInDelta = true, before = null, iterations, stop = true } = {}) {
  const body = typeof text === "string" ? text : JSON.stringify(text);
  const half = Math.ceil(body.length / 2);
  const lead = before === null ? [] : [
    sse("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    sse("content_block_delta", { index: 0, delta: { type: "text_delta", text: before } }),
    sse("content_block_stop", { index: 0 }),
    sse("content_block_start", { index: 1, content_block: { type: "fallback", from: { model: FAKE_MODEL }, to: { model: FAKE_FALLBACK_MODEL } } }),
    sse("content_block_stop", { index: 1 }),
  ];
  const at = lead.length === 0 ? 0 : 2;
  const deltaUsage = usageInDelta ? { output_tokens: usage.output_tokens } : { output_tokens: 0 };
  const parts = [
    startEvent({ id, model, inputTokens: usage.input_tokens }),
    ...lead,
    sse("content_block_start", { index: at, content_block: { type: "text", text: "" } }),
    sse("content_block_delta", { index: at, delta: { type: "text_delta", text: body.slice(0, half) } }),
    sse("content_block_delta", { index: at, delta: { type: "text_delta", text: body.slice(half) } }),
    sse("content_block_stop", { index: at }),
    sse("message_delta", { delta: { stop_reason: stopReason, stop_sequence: null }, usage: iterations === undefined ? deltaUsage : { ...deltaUsage, iterations } }),
    ...(stop ? [sse("message_stop", {})] : []),
  ];
  return () => new Response(parts.join(""), { status: 200, headers: headersOf() });
}
export const completed = (result, options) => streamMessage(result, options);
export const refusal = (options = {}) => streamMessage("", { stopReason: "refusal", usage: { input_tokens: 4000, output_tokens: 10 }, ...options });
export const maxTokens = (options = {}) => streamMessage("{\"title\":\"끊긴", { stopReason: "max_tokens", usage: { input_tokens: 4000, output_tokens: FAKE_MAX_OUTPUT }, ...options });

// 스트림이 시작되기 전 HTTP 오류(4xx·5xx·529). 본문은 공식 오류 꼴.
export const httpError = (status, type = "api_error") => () => new Response(JSON.stringify({ type: "error", error: { type, message: "fake upstream error" } }),
  { status, headers: { "content-type": "application/json", "request-id": "req_fake_0002" } });
// 스트림이 시작되기 전 연결 실패(요청이 닿지 않음).
export const networkError = () => () => {
  throw new TypeError("fetch failed");
};
// 스트림 안 오류 이벤트: message_start를 받은 뒤 error 이벤트(과부하 등).
export const streamErrorEvent = ({ model = FAKE_MODEL } = {}) => () => new Response(
  startEvent({ id: nextMessageId(), model, inputTokens: 4000 }) + sse("error", { error: { type: "overloaded_error", message: "fake overloaded" } }),
  { status: 200, headers: headersOf() },
);
// 받는 도중 연결 끊김: message_start를 보낸 뒤 본문 스트림이 오류로 끝남.
export const streamBreak = ({ model = FAKE_MODEL } = {}) => () => {
  let sent = false;
  const body = new ReadableStream({
    pull(controller) {
      if (!sent) {
        sent = true;
        controller.enqueue(encoder.encode(startEvent({ id: nextMessageId(), model, inputTokens: 4000 })));
        return;
      }
      controller.error(new TypeError("terminated"));
    },
  });
  return new Response(body, { status: 200, headers: headersOf() });
};
// 머리줄이 오지 않음(시간 제한까지 매달림). 끊으면(signal) AbortError로 끝난다.
export const hangBeforeHeaders = () => (call) => new Promise((resolve, reject) => {
  const abort = () => reject(new DOMException("This operation was aborted", "AbortError"));
  if (call.signal?.aborted) abort();
  call.signal?.addEventListener("abort", abort, { once: true });
});
// message_start를 보낸 뒤 더 오지 않음(시간 제한까지 매달림).
export const stallAfterStart = ({ model = FAKE_MODEL } = {}) => (call) => {
  let sent = false;
  const body = new ReadableStream({
    pull(controller) {
      if (!sent) {
        sent = true;
        controller.enqueue(encoder.encode(startEvent({ id: nextMessageId(), model, inputTokens: 4000 })));
        return undefined;
      }
      return new Promise((_, reject) => {
        const abort = () => {
          const error = new DOMException("This operation was aborted", "AbortError");
          controller.error(error);
          reject(error);
        };
        if (call.signal?.aborted) abort();
        call.signal?.addEventListener("abort", abort, { once: true });
      });
    },
  });
  return new Response(body, { status: 200, headers: headersOf() });
};

// 정상 글 초안 결과 하나(입력 사실 숫자만 씀). 시험마다 덮어쓴다.
export const sampleResult = (overrides = {}) => ({
  title: "리더스시티 5블록 단지 소개",
  paragraphs: ["리더스시티 5블록 단지를 소개합니다.", "자세한 조건은 사무소로 문의해 주세요."],
  hashtags: ["대전동구", "#리더스시티"],
  snsShort: "리더스시티 5블록 단지 소개 글입니다.",
  factsUsed: ["단지 이름"],
  ...overrides,
});

const headerOf = (headers, name) => {
  if (!headers) return null;
  if (typeof headers.get === "function") return headers.get(name);
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name);
  return key ? headers[key] : null;
};

// steps: [respond] 순서대로(respond(call) → Response 또는 Promise). 호출마다 call을 남긴다.
export function scriptedClaude(steps = []) {
  const queue = [...steps];
  const calls = [];
  const violations = [];
  const fetcher = async (url, init = {}) => {
    const href = String(url?.url ?? url);
    const method = (init.method ?? "GET").toUpperCase();
    const parsed = new URL(href);
    const ok = href.startsWith(API) && method === "POST" && parsed.pathname === "/v1/messages";
    const call = {
      method,
      path: parsed.pathname,
      apiKeyIsFake: headerOf(init.headers, "authorization") === `Bearer ${FAKE_CLAUDE_KEY}` || headerOf(init.headers, "x-api-key") === FAKE_CLAUDE_KEY,
      beta: headerOf(init.headers, "anthropic-beta"),
      body: typeof init.body === "string" ? JSON.parse(init.body) : null,
      signal: init.signal ?? null,
    };
    calls.push(call);
    if (!ok) {
      violations.push(`허용하지 않은 경로 ${method} ${parsed.pathname}`);
      throw new Error("허용하지 않은 Claude 경로");
    }
    const step = queue.shift();
    if (!step) {
      violations.push("정하지 않은 호출");
      throw new Error("정하지 않은 Claude 호출");
    }
    return step(call);
  };
  return { fetcher, calls, violations, remaining: () => queue.length };
}

// 부르면 바로 실패로 기록하는 가짜(부르지 않아야 하는 시험).
export function noClaude() {
  return scriptedClaude([]);
}

export function installNetworkTrap(t) {
  const original = globalThis.fetch;
  const outbound = [];
  globalThis.fetch = async (...args) => {
    outbound.push(String(args[0]?.url ?? args[0]));
    throw new Error("시험 중 실제 외부 요청 금지");
  };
  t.after(() => {
    globalThis.fetch = original;
    assert.deepEqual(outbound, [], "실제 외부 요청 0번");
  });
  return outbound;
}
