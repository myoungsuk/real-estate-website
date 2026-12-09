// AI 설정 검사(설계서 14.2·22.2절). 2026-12-09 글 초안·계약서 AI를 OpenAI에서 Claude(Anthropic)로 옮겼다.
// 모델 이름·단가는 코드에 박지 않고 Worker Secret 값만 읽는다. 값 자체는 돌려주지 않는다(키는 어디에도 내보내지 않음).
// - 글 초안·계약서: ANTHROPIC_API_KEY·ANTHROPIC_MODEL(기본)·ANTHROPIC_MODEL_BLOG·ANTHROPIC_MODEL_CONTRACT(비면 기본)·ANTHROPIC_EFFORT·
//   ANTHROPIC_MAX_OUTPUT_TOKENS·ANTHROPIC_PRICES_JSON. OPENAI_*는 읽지 않는다.
// - 카드 배경 그림(work-blog-backgrounds.mjs)만 OpenAI 그대로다(사용자 결정 "그대로 둬"). 그 단가는 readOpenAiImagePrices()로 따로 읽고,
//   그림 설정이 빠져도 글·계약서 판정에는 영향이 없다.
import { isWorkFilesEnabled } from "./work-security.mjs";

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/u;
// Claude 생각 깊이(output_config.effort). 이 다섯 값만 받는다.
export const CLAUDE_EFFORTS = Object.freeze(["low", "medium", "high", "xhigh", "max"]);
const TASK_MODEL_KEYS = { blog: "ANTHROPIC_MODEL_BLOG", contract: "ANTHROPIC_MODEL_CONTRACT" };
const MIN_KEY_LENGTH = 20;
// 출력 상한 범위. Opus 5.5의 최대 출력이 128K라 그 위는 받지 않는다(넘게 넣으면 요청마다 400이 남).
const MAX_OUTPUT_RANGE = [1_000, 128_000];
export const CLAUDE_MAX_OUTPUT_RANGE = MAX_OUTPUT_RANGE; // 글 초안이 보낼 내용의 출력 상한을 다시 검사할 때 씀
const PRICE_MAX = 1_000_000_000; // 100만 토큰당 1,000달러(마이크로달러)보다 크면 잘못 넣은 값으로 본다

function readPriceTable(json, model) {
  if (typeof json !== "string") return null;
  let table;
  try {
    table = JSON.parse(json);
  } catch {
    return null;
  }
  const price = table?.[model];
  const ok = (value) => Number.isSafeInteger(value) && value >= 0 && value <= PRICE_MAX;
  return price && ok(price.input) && ok(price.output) ? { input: price.input, output: price.output } : null;
}

// Claude 모델 단가(100만 토큰당 마이크로달러, ANTHROPIC_PRICES_JSON). 실제로 답한 모델이 설정 모델과 달라도 단가표에 있으면 그 값으로 바로잡는다.
export function readModelPrices(env, model) {
  return readPriceTable(env?.ANTHROPIC_PRICES_JSON, model);
}

// 카드 배경 그림(OpenAI Images) 전용 단가(OPENAI_PRICES_JSON). 글·계약서는 읽지 않는다.
export function readOpenAiImagePrices(env, model) {
  return readPriceTable(env?.OPENAI_PRICES_JSON, model);
}

const readTrimmed = (env, key) => (typeof env?.[key] === "string" ? env[key].trim() : "");

// 키·모델·생각 깊이·출력 상한. 하나라도 빠지거나 틀리면 null(단가는 보지 않음).
function readBase(env, task) {
  if (readTrimmed(env, "ANTHROPIC_API_KEY").length < MIN_KEY_LENGTH) return null;
  const model = readTrimmed(env, TASK_MODEL_KEYS[task]) || readTrimmed(env, "ANTHROPIC_MODEL");
  if (!MODEL_PATTERN.test(model)) return null;
  const effort = readTrimmed(env, "ANTHROPIC_EFFORT");
  if (!CLAUDE_EFFORTS.includes(effort)) return null;
  const maxOutputTokens = Number(env.ANTHROPIC_MAX_OUTPUT_TOKENS);
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < MAX_OUTPUT_RANGE[0] || maxOutputTokens > MAX_OUTPUT_RANGE[1]) return null;
  return { model, effort, maxOutputTokens };
}

// 글 초안 설정(모델은 ANTHROPIC_MODEL_BLOG, 비면 ANTHROPIC_MODEL). 하나라도 빠지거나 틀리거나 단가표에 없으면 null.
export function readClaudeTaskConfig(env, task) {
  const base = readBase(env, task);
  if (!base) return null;
  const prices = readModelPrices(env, base.model);
  return prices ? { ...base, prices } : null;
}

export function hasClaudeConfig(env, task) {
  return readClaudeTaskConfig(env, task) !== null;
}

// 토큰 수 × 단가(100만 토큰당 마이크로달러) → 마이크로달러(올림).
export function estimateCostMicroUsd(prices, inputTokens, outputTokens) {
  return Math.ceil((inputTokens * prices.input + outputTokens * prices.output) / 1_000_000);
}

// 받은 Claude 응답의 실제 비용(글 초안·계약서가 같이 씀). output은 readClaudeOutput() 값이다.
// 돌려주는 값: { actualCostMicroUsd, inputTokens, outputTokens } (토큰은 모르면 null).
// - usage.iterations가 없거나 비면: 최상위 사용량 × 실제로 답한 모델(없으면 요청 모델) 단가. 단가표에 없거나 사용량을 모르면 예약액.
// - 있으면: 시도마다(도중에 거절한 시도 포함) 그 시도 모델 단가로 더한다. 항목 모델이 비면 답한 모델(없으면 요청 모델)로 본다.
//   단가표에 없는 모델이 있거나 토큰 수가 이상한 항목이 있으면 max(예약액, 아는 몫 합)으로 남긴다(예산을 적게 세지 않게, 2026-12-09 대장 검토).
export function claudeUsageCost(env, output, requestedModel, reservedCostMicroUsd) {
  const servedModel = output.model ?? requestedModel;
  if (!output.iterations) {
    const prices = readModelPrices(env, servedModel);
    if (!prices || !output.usageKnown) return { actualCostMicroUsd: reservedCostMicroUsd, inputTokens: output.usageKnown ? output.inputTokens : null, outputTokens: output.usageKnown ? output.outputTokens : null };
    return { actualCostMicroUsd: estimateCostMicroUsd(prices, output.inputTokens, output.outputTokens), inputTokens: output.inputTokens, outputTokens: output.outputTokens };
  }
  let known = 0;
  let missing = !output.iterationsValid;
  let inputTokens = 0;
  let outputTokens = 0;
  for (const item of output.iterations) {
    const prices = readModelPrices(env, item.model ?? servedModel);
    if (prices) known += estimateCostMicroUsd(prices, item.inputTokens, item.outputTokens);
    else missing = true;
    inputTokens += item.inputTokens;
    outputTokens += item.outputTokens;
  }
  return { actualCostMicroUsd: missing ? Math.max(reservedCostMicroUsd, known) : known, inputTokens, outputTokens };
}

// ── 단계 4: 계약서 읽기 설정(설계서 14.2절). 2026-11-24 운영자 결정으로 한 번 읽기다. ──

// 사진 한 장의 입력 토큰 상한(예약 비용 계산용, 실제 값은 결과를 받은 뒤 바로잡는다).
// Opus 5.5는 고해상도 등급(긴 변 2,576px)이라 한 장이 이 값을 넘으면 서버가 줄여서 읽는다(공식 문서 Vision·모델 이전 안내).
export const IMAGE_TOKENS_PER_PHOTO = 4_784;
// 사진 한 장의 크기 한도. Claude API는 base64로 바꾼 뒤 한 장 10MB까지 받는다(공식 문서 Vision, 2026-12-09 확인).
// 10MB를 1,000만 바이트로 보수적으로 잡아, 원본이 7,500,000바이트를 넘으면 보내기 전에 막는다(비용 0).
export const CLAUDE_IMAGE_BASE64_MAX_BYTES = 10_000_000;
export const CLAUDE_IMAGE_RAW_MAX_BYTES = Math.floor(CLAUDE_IMAGE_BASE64_MAX_BYTES / 4) * 3;

// 돌려주는 값: { a } 또는 { error }.
// - error "disabled": 키·모델·생각 깊이·출력 상한이 없거나 꼴이 틀림(AI를 켜지 않은 것과 같은 갈래).
// - error "invalid": 설정된 모델이 단가표에 없음(비용을 계산하지 못한 채 보내지 않음, 14.2절).
// a는 { model, effort, maxOutputTokens, prices }이고 모델은 ANTHROPIC_MODEL_CONTRACT(비면 ANTHROPIC_MODEL)다.
export function readContractAiConfig(env) {
  const base = readBase(env, "contract");
  if (!base) return { error: "disabled" };
  const prices = readModelPrices(env, base.model);
  if (!prices) return { error: "invalid" };
  return { a: { ...base, prices } };
}

// AI 경로(/work/ai/*)와 1분 예약의 켜기 판정. 업무 도구 켜기 값(WORK_TOOLS_ENABLED)은 부르는 쪽이 먼저 본다.
// "disabled": WORK_AI_ENABLED가 정확히 "true"가 아니거나, 파일 기능이 꺼졌거나, 설정이 빠짐 / "config_invalid": 모델이 단가표에 없음 / "enabled"
export function getWorkAiState(env, files = env?.WORK_FILES) {
  if (env?.WORK_AI_ENABLED !== "true") return "disabled";
  if (!isWorkFilesEnabled(env, files)) return "disabled";
  const config = readContractAiConfig(env);
  if (config.error) return config.error === "invalid" ? "config_invalid" : "disabled";
  return "enabled";
}
