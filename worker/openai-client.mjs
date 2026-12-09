// OpenAI 요청 부품. 2026-12-09 글 초안·계약서 AI를 Claude(claude-client.mjs)로 옮긴 뒤에는 글 초안 '카드 배경 그림'(work-blog-backgrounds.mjs,
// OpenAI Images API)만 쓴다(사용자 결정 "그대로 둬": 그림만 OpenAI). SDK 없이 fetch만 쓰고, 시험은 fetcher를 바꿔 끼워 실제 OpenAI를 부르지 않는다.
// - 자동 재시도 0회. 키·요청 본문·응답 본문·error.message는 로그와 오류에 넣지 않는다. 오류에는 고정 코드·HTTP 상태·x-request-id와 400일 때 OpenAI 오류 이름표(type·code·param)만 담는다.
import { WorkAiError } from "./work-ai-error.mjs";

export { WorkAiError };

export const OPENAI_API_ROOT = "https://api.openai.com/v1";
const CREATE_TIMEOUT_MS = 60_000;
const READ_TIMEOUT_MS = 20_000;

const ERROR_LABEL_PATTERN = /^[A-Za-z0-9_.:[\]-]{1,100}$/u;
const ERROR_BODY_MAX_CHARS = 8_192;

// 400 응답 본문에서 error.type·error.code·error.param만 꺼낸다. 꼴이 맞지 않는 값(글·공백 등)은 버리고, 하나도 없으면 null.
async function readErrorLabels(response) {
  let parsed;
  try {
    const text = await response.text();
    if (text.length > ERROR_BODY_MAX_CHARS) return null;
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const error = parsed?.error;
  if (!error || typeof error !== "object") return null;
  const labels = {};
  for (const key of ["type", "code", "param"]) {
    if (typeof error[key] === "string" && ERROR_LABEL_PATTERN.test(error[key])) labels[key] = error[key];
  }
  return Object.keys(labels).length > 0 ? labels : null;
}

const requestIdOf = (response) => {
  const value = response?.headers?.get?.("x-request-id") ?? null;
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/u.test(value) ? value : null;
};

function codeForStatus(status) {
  if (status === 429) return "AI_RATE_LIMITED";
  if (status === 401 || status === 403) return "AI_CONFIG_INVALID";
  if (status === 404) return "AI_NOT_FOUND";
  if (status >= 500) return "AI_UPSTREAM_FAILED";
  return "AI_REQUEST_INVALID";
}

// 요청 1번. 성공이면 { json, upstreamRequestId }, 실패면 WorkAiError를 던진다(네트워크·시간 초과는 AI_NETWORK).
export async function openaiRequest(path, { method = "GET", body, timeoutMs } = {}, env, fetcher = fetch) {
  let response;
  try {
    response = await fetcher(`${OPENAI_API_ROOT}${path}`, {
      method,
      headers: {
        // Secret 끝 줄바꿈이 머리줄을 깨면 fetch가 실패해 시도마다 하루 편수·비용만 빠지므로 앞뒤 공백을 지운다.
        Authorization: `Bearer ${String(env.OPENAI_API_KEY ?? "").trim()}`,
        "Content-Type": "application/json",
        "User-Agent": "leaderscityhappy-work-worker",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs ?? (method === "POST" ? CREATE_TIMEOUT_MS : READ_TIMEOUT_MS)),
    });
  } catch {
    throw new WorkAiError("AI_NETWORK");
  }
  const upstreamRequestId = requestIdOf(response);
  if (!response.ok) {
    const upstreamError = response.status === 400 ? await readErrorLabels(response) : null;
    if (!upstreamError) {
      try {
        await response.body?.cancel();
      } catch {
        // 본문 닫기 실패는 무시한다.
      }
    }
    throw new WorkAiError(codeForStatus(response.status), { status: response.status, upstreamRequestId, upstreamError });
  }
  try {
    return { json: await response.json(), upstreamRequestId };
  } catch {
    throw new WorkAiError("AI_RESPONSE_INVALID", { status: response.status, upstreamRequestId });
  }
}
