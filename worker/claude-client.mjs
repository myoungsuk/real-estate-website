// Claude(Anthropic) Messages API 공통 부품(2026-12-09 OpenAI에서 옮김, 사용자 결정: 모델 Opus 5.5, 부르는 방식 "1분 예약이 바로 부름").
// 글 초안(work-blog.mjs)과 계약서 AI(work-ai-jobs.mjs)가 같이 쓰고, 부르는 곳은 1분 예약(work-ai-cron.mjs) 하나뿐이다(화면 요청은 부르지 않음).
// - 공식 SDK(@anthropic-ai/sdk)만 쓴다. 시험은 fetch를 가짜로 바꿔 끼워 실제 Claude를 부르지 않는다.
// - 자동 재시도 0회, 시작부터 끝까지 12분 시간 제한(Cloudflare 예약 실행 한 번의 벽시계 한도 15분 안). 스트림으로 받아 finalMessage()로 모은다.
// - 거절이 나면 서버가 같은 요청을 대신 모델로 다시 돌리게 한다(server-side fallback, fallbacks "default").
// - 키·요청 본문·응답 본문·오류 글(message)은 로그와 오류에 넣지 않는다. 오류에는 고정 코드·HTTP 상태·요청 ID만 담는다.
// - 오류 코드는 SDK 오류 종류로만 정한다(글자 맞추기 없음).
import Anthropic from "@anthropic-ai/sdk";
import { WorkAiError } from "./work-ai-error.mjs";

export const CLAUDE_API_ROOT = "https://api.anthropic.com";
export const CLAUDE_TIMEOUT_MS = 12 * 60 * 1000;
export const CLAUDE_FALLBACK_BETA = "server-side-fallback-2026-07-01";
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/u;
const MESSAGE_ID_PATTERN = /^msg_[A-Za-z0-9_-]{1,190}$/u;
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u;

const requestIdOf = (value) => (typeof value === "string" && REQUEST_ID_PATTERN.test(value) ? value : null);

// 클라이언트 1개. 기본 주소·인증 토큰을 정해 두어 환경 변수(ANTHROPIC_BASE_URL 등)를 읽지 않게 하고, SDK 자체 로그는 끈다.
export function createClaudeClient(env, fetcher) {
  return new Anthropic({
    // Secret 끝 줄바꿈이 머리줄을 깨지 않게 앞뒤 공백을 지운다.
    apiKey: String(env?.ANTHROPIC_API_KEY ?? "").trim(),
    authToken: null,
    baseURL: CLAUDE_API_ROOT,
    fetch: fetcher,
    maxRetries: 0,
    timeout: CLAUDE_TIMEOUT_MS,
    logLevel: "off",
  });
}

function codeForError(error, timedOut) {
  if (timedOut) return "AI_TIMEOUT";
  if (error instanceof Anthropic.RateLimitError) return "AI_RATE_LIMITED";
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return "AI_CONFIG_INVALID";
  if (error instanceof Anthropic.NotFoundError) return "AI_NOT_FOUND";
  if (error instanceof Anthropic.APIConnectionError) return "AI_NETWORK"; // SDK 시간 제한(머리줄을 받기 전, APIConnectionTimeoutError)도 여기
  if (error instanceof Anthropic.APIError) {
    if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) return "AI_REQUEST_INVALID";
    return "AI_UPSTREAM_FAILED"; // 5xx·과부하(529)·스트림 도중 오류(상태 없음)
  }
  // SDK가 스트림 순서·끝을 문제 삼은 오류(예: message_stop 없이 끝나 "stream ended without producing a Message").
  if (error instanceof Anthropic.AnthropicError) return "AI_STREAM_INCOMPLETE";
  return "AI_NETWORK";
}

// 요청 1번. params: { model, max_tokens, system, messages, output_config }. 돌려주는 값: { message, requestId }.
// 실패하면 WorkAiError를 던진다. 부르는 쪽은 beforeStream으로 예약을 돌려줄지 가른다(2026-12-09 대장 확정판: 기준은 "스트림이 시작됐는가").
// - beforeStream true: 첫 스트림 이벤트(message_start)를 받기 전에 난 오류(모든 4xx·5xx·529 HTTP 오류·연결 실패). 예약을 전부 돌려준다.
// - beforeStream false: 첫 이벤트를 받은 뒤 끊김(스트림 안 오류 이벤트·받는 도중 연결 끊김)과 시간 초과. 돌려주지 않는다.
//   시간 초과는 첫 이벤트 전이어도 false다(요청이 서버에서 처리되고 있었을 수 있어 예산을 적게 세지 않는 쪽).
// - 끝 신호 없이 끝난 스트림(message_stop이 없거나 stop_reason이 비어 있음)은 AI_STREAM_INCOMPLETE·beforeStream false다
//   (시작 뒤 끊김과 같이 모름으로 닫고 돌려주지 않음, 2026-12-09 대장 검토).
// 시간 제한: SDK의 timeout은 응답 머리줄을 받을 때까지만 걸리고 스트림 본문에는 걸리지 않는다(SDK 1.18 client.js fetchWithTimeout이
// 머리줄을 받으면 타이머를 끔). 그래서 시작부터 끝까지 timeoutMs(기본 12분)가 지나면 직접 끊고 AI_TIMEOUT으로 던진다(비용이 들었을 수 있음).
export async function runClaudeMessage(client, params, { timeoutMs = CLAUDE_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  let stream;
  let started = false;
  try {
    stream = client.beta.messages.stream({ ...params, betas: [CLAUDE_FALLBACK_BETA], fallbacks: "default" }, { signal: controller.signal });
    stream.on("streamEvent", () => {
      started = true;
    });
    const message = await stream.finalMessage();
    if (typeof message?.stop_reason !== "string" || message.stop_reason === "") {
      throw new WorkAiError("AI_STREAM_INCOMPLETE", { upstreamRequestId: requestIdOf(stream.request_id), beforeStream: false });
    }
    return { message, requestId: requestIdOf(stream.request_id) };
  } catch (error) {
    if (error instanceof WorkAiError) throw error;
    const status = error instanceof Anthropic.APIError && Number.isInteger(error.status) ? error.status : null;
    const upstreamRequestId = requestIdOf(error instanceof Anthropic.APIError ? error.requestID : null) ?? requestIdOf(stream?.request_id);
    // SDK 자체 시간 제한(머리줄 기다림)도 시간 초과로 본다.
    const timeout = timedOut || error instanceof Anthropic.APIConnectionTimeoutError;
    throw new WorkAiError(codeForError(error, timeout), { status, upstreamRequestId, beforeStream: !timeout && !started });
  } finally {
    clearTimeout(timer);
  }
}

// 받은 메시지에서 글·거절·사용량·모델·메시지 ID를 꺼낸다. 원문을 다른 곳에 남기지 않는다.
// - text: text 블록만 이어 붙인다(생각 블록·대신 모델 표시 블록은 버림).
// - textAfterFallback: 마지막 대신 모델 표시(fallback) 블록 뒤의 text 블록만. fallback 블록이 없으면 null.
//   공식 안내상 스트림 도중 거절하면 앞 글(partial)을 남긴 채 fallback 블록을 두고 대신 모델이 앞 글을 맥락으로 이어 쓴다.
//   이어 쓰는지 처음부터 다시 쓰는지 확실하지 않아, 부르는 쪽은 text를 먼저 읽고 안 되면 이 값을 읽는다(parseClaudeResult).
// - iterations: usage.iterations(시도마다의 실제 사용량, 도중에 거절한 시도 포함)를 { model, inputTokens, outputTokens }로 옮긴 것.
//   없거나 비면 null. 한 항목이라도 토큰 수가 이상하면 iterationsValid false(비용은 claudeUsageCost가 보수적으로 셈).
// - stopReason: refusal(대신 모델까지 거절) · max_tokens(출력 상한에 닿음) · 그 밖.
// - 입력 토큰은 캐시 쓰기·읽기 토큰까지 더한다(캐시를 쓰지 않지만, 값이 오면 적게 세지 않게 입력 단가로 셈).
export function readClaudeOutput(message) {
  let text = "";
  let textAfterFallback = null;
  for (const block of Array.isArray(message?.content) ? message.content : []) {
    if (block?.type === "fallback") textAfterFallback = "";
    if (block?.type === "text" && typeof block.text === "string") {
      text += block.text;
      if (textAfterFallback !== null) textAfterFallback += block.text;
    }
  }
  const usage = message?.usage ?? {};
  const count = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
  const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
  const usageKnown = isCount(usage.input_tokens) && isCount(usage.output_tokens);
  const rawIterations = Array.isArray(usage.iterations) && usage.iterations.length > 0 ? usage.iterations : null;
  const iterations = rawIterations?.map((item) => ({
    model: typeof item?.model === "string" && MODEL_PATTERN.test(item.model) ? item.model : null,
    inputTokens: count(item?.input_tokens) + count(item?.cache_creation_input_tokens) + count(item?.cache_read_input_tokens),
    outputTokens: count(item?.output_tokens),
  })) ?? null;
  const iterationsValid = rawIterations ? rawIterations.every((item) => isCount(item?.input_tokens) && isCount(item?.output_tokens)
    && (item.model === undefined || item.model === null || (typeof item.model === "string" && MODEL_PATTERN.test(item.model)))) : false;
  return {
    stopReason: typeof message?.stop_reason === "string" ? message.stop_reason.slice(0, 40) : null,
    text,
    textAfterFallback,
    iterations,
    iterationsValid,
    inputTokens: count(usage.input_tokens) + count(usage.cache_creation_input_tokens) + count(usage.cache_read_input_tokens),
    outputTokens: count(usage.output_tokens),
    // 사용량이 없거나 이상하면 0으로 정산하지 않고 예약한 최대 비용을 그대로 남긴다(예산을 적게 세지 않게).
    usageKnown,
    // 실제로 답한 모델(대신 모델이 답했으면 그 모델). 비용은 이 모델 단가로 바로잡는다.
    model: typeof message?.model === "string" && MODEL_PATTERN.test(message.model) ? message.model : null,
    messageId: typeof message?.id === "string" && MESSAGE_ID_PATTERN.test(message.id) ? message.id : null,
  };
}

// 결과 글 읽기: 전체 글(text)을 먼저 parse로 읽고, 안 되면 마지막 fallback 블록 뒤 글만 읽는다. 둘 다 안 되면 null.
export function parseClaudeResult(output, parse) {
  const whole = parse(output.text);
  if (whole !== null && whole !== undefined) return whole;
  if (output.textAfterFallback === null || output.textAfterFallback === output.text) return null;
  return parse(output.textAfterFallback) ?? null;
}
