// 업무 도구 단계 4 AI 작업 API (가): 계약서 사본 → 날짜·금액 읽기 작업 만들기·조회·취소·목록(설계서 14.3 ~ 14.5절).
// 2026-11-24 운영자 결정으로 두 번 읽기에서 한 번 읽기로 바꿨다(가상 계약서 5건 × 2회 측정에서 경고 칸을 뺀 날짜·금액·소재지 68칸이 모두 맞고 두 결과가 한 번도 다르지 않음).
// 새 묶음은 작업 행 1개(run_index 1, pair_mode NULL)다. 그 전에 만든 옛 묶음(행 2개, pair_mode 있음)도 조회·목록·취소·확정·30일 정리가 그대로 된다.
// work-api.mjs가 업무 도구·구조 번호·AI 켜기 값(WORK_AI_ENABLED + 파일 기능 + Claude 설정)·(쓰기면) Origin·CSRF·본문 읽기를 끝낸 뒤 routeWorkAi()를 부른다.
// 확정(/confirm, 거래·일정 쓰기)과 예상 비용 미리 보기(/ai/estimate)는 2026-11-23 확정 서버 PR에서 넣었다(이 파일 아래 '확정'·'미리 보기'). 비교 규칙은
// 화면과 같은 src/lib/work/contract-compare.mjs 하나를 쓴다.
// - 읽을 사진은 거래에 붙인 계약서 사본뿐이다(files.kind = contract_copy, rrn_masked = 1, 2026-11-23 사용자 결정 "거래에 붙임").
//   조건에 맞지 않는 파일·다른 거래·휴지통에 간 파일·없는 거래는 모두 같은 404다(어느 조건인지 알려 주지 않음).
// - 한 번에 5장·합계 12MB까지(Worker 메모리 128MB, 넘으면 413 AI_INPUT_TOO_LARGE). Claude는 사진 한 장을 base64로 10MB까지 받으므로
//   원본 한 장이 7,500,000바이트를 넘으면 413 AI_IMAGE_TOO_LARGE로 보내기 전에 막는다(비용 0).
// - 한도: 글 초안과 같은 ai_usage_daily·settings 행을 쓴다(2026-11-23 사용자 결정 "같은 프로젝트·한도 하나"). 1회 몫을 미리 더하고,
//   결과를 받으면 실제 값으로 한 번만 바로잡는다.
// - 같은 거래에 진행 중 묶음이 있으면 409 AI_JOB_ACTIVE(details에 그 묶음 ID). 작업 행을 넣는 문장 자체가 조건부라, 동시에 두 요청이 와도
//   한쪽만 행이 들어가고 다른 쪽은 미리 더한 한도를 되돌린 뒤 409다(AI 0회).
// - Claude(Anthropic, 2026-12-09 OpenAI에서 옮김, 사용자 결정 "1분 예약이 바로 부름"): 만들기 요청은 한도를 예약하고 queued 행만 넣는다(R2를 읽지 않음).
//   1분 예약(work-ai-cron.mjs)이 행을 가져가(claim) R2에서 사진을 읽어 base64 그림 블록으로 Claude를 1번 부른다(재시도 0회, 12분 시간 제한).
//   예약 되돌리기 기준은 "스트림이 시작됐는가"다(2026-12-09 대장 확정판, 글 초안과 같음): 시작 전 HTTP 오류·연결 실패는 failed + 그 몫 되돌림,
//   시작 뒤 끊김·12분 시간 초과·임대 만료는 되돌리지 않음(끊김·시간 초과는 unknown), 끝까지 받으면 실제 사용량으로 정산.
// - 키·요청 본문·응답 본문·계약서 내용·거래 제목·R2 키는 로그·감사·오류에 넣지 않는다. 감사 reason은 종류·장수·읽은 횟수 같은 고정 꼴만 쓴다.
//
// ai_jobs 칸의 뜻(0001 그대로, 구조 바꾸지 않음):
// - openai_response_id: 비어 있음 = 아직 가져가지 않음 / 'claim:<uuid>' = 1분 예약이 가져가 부르는 중 / 'msg_…' = Claude 메시지 ID(끝남).
//   그 밖의 값(resp_…)은 OpenAI 때 만든 옛 행이고, 열린 채 남았으면 조회 때 실패(AI_UPSTREAM_FAILED)로 닫고 예약을 돌려준다.
// - lease_until: queued 동안은 기다리는 끝(만든 뒤 30분, 지나면 보내지 않고 failed AI_QUEUE_TIMEOUT + 되돌림),
//   가져간 뒤에는 가져간 시각 + 14분(지나도 닫히지 않으면 예약 실행이 끊긴 것으로 보고 unknown AI_STATE_UNKNOWN, 되돌리지 않음).
// - input_tokens·output_tokens(0008 없이 예약 비용을 다루려고 한 칸을 두 뜻으로 쓴다):
//   열린 행(queued·in_progress)은 **예약값**(입력 토큰 추정·출력 상한, 예약 비용 = 이 값 × 그 모델 단가)이고,
//   결과를 받아 닫힌 행(completed, 결과를 받은 failed, 진행 중에 취소된 행)은 **실제 사용량**(모르면 NULL)이며,
//   그 밖의 닫힌 행(unknown·cancelled·처리되지 않은 failed)은 NULL이다. 진행 중에 취소하면 칸이 비지만 1분 예약이 가져갈 때 읽은 예약값으로 정산한다.
// 정산·되돌리기 문장(work-ai-budget.mjs)은 가져간 표시(claim)가 그대로일 때만 바뀌는 guard를 건다. 응답 jobs[]에는 토큰 수를 내보내지 않는다.
import { contractInstructions, contractResultSchema, maskContractResult, validateContractResult } from "../src/lib/work/contract-extract.mjs";
import { CONFIRM_AMOUNT_FIELDS, CONFIRM_FIELDS, CONFIRM_MIDDLE_PAYMENTS_MAX, compareGroupResults, confirmFieldsFor, missingDecisions } from "../src/lib/work/contract-compare.mjs";
import { MAX_AMOUNT_WON_EXCLUSIVE, cleanSingleLine } from "../src/lib/work/work-format.mjs";
import { createClaudeClient, readClaudeOutput, runClaudeMessage } from "./claude-client.mjs";
import { WorkAiError } from "./work-ai-error.mjs";
import { CLAUDE_IMAGE_RAW_MAX_BYTES, IMAGE_TOKENS_PER_PHOTO, estimateCostMicroUsd, readContractAiConfig, readModelPrices } from "./work-ai-config.mjs";
import { kstDay, readAiLimits, readAiUsage, refundJobStatement, refundManyStatement, reserveAiBudgetMany, settleJobUsageStatement } from "./work-ai-budget.mjs";
import { auditStatement, changesOf, runBatch } from "./work-audit.mjs";
import { CLOSED_DEAL_STATUSES, assertDealConsistent, invalid, isCalendarDate, isUuid, maskResidentNumbers } from "./work-input.mjs";
import { dealView, loadDeal, rowToDeal } from "./work-deals.mjs";
import { loadDealEvents, planDealSchedule, scheduleOutcome } from "./work-events.mjs";
import { DEFAULT_ALARM_TRIGGERS } from "./work-calendar.mjs";
import { WorkApiError } from "./work-security.mjs";

export const AI_JOB_KIND = "contract_schedule";
export const AI_MAX_FILES = 5;
export const AI_MAX_TOTAL_BYTES = 12 * 1024 * 1024;
export const AI_QUEUE_MAX_MS = 30 * 60 * 1000; // 만든 뒤 이 시간 안에 1분 예약이 가져가지 못하면 보내지 않고 닫는다(글 초안 기다리는 끝과 같은 값)
export const AI_CLAIM_LEASE_MS = 14 * 60 * 1000; // 가져간 뒤 이 시간이 지나도 닫히지 않으면 unknown(SDK 시간 제한 12분 + 여유)
export const AI_JOB_LIST_GROUPS = 5;
// 새 묶음이 읽는 횟수(한 번 읽기, 2026-11-24 운영자 결정). 한도 예약·되돌리기·비용 미리 보기가 같은 값을 쓴다.
export const AI_CONTRACT_READS = 1;
const IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/webp"]);
const OPEN_STATUSES = new Set(["queued", "in_progress"]);
const BASE64_CHUNK_BYTES = 24_576; // 3의 배수(조각마다 따로 바꿔 이어 붙여도 같은 base64)

const iso = (ms) => new Date(ms).toISOString();
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const notFound = () => new WorkApiError("NOT_FOUND", "요청한 업무 자료를 찾지 못했습니다.", 404);
const methodNotAllowed = (allow) => Object.assign(new WorkApiError("METHOD_NOT_ALLOWED", "허용되지 않은 요청 방식입니다.", 405), { allow });
const inputTooLarge = () => new WorkApiError("AI_INPUT_TOO_LARGE", `한 번에 사진 ${AI_MAX_FILES}장, 합계 12MB까지 읽을 수 있습니다.`, 413);
const imageTooLarge = () => new WorkApiError("AI_IMAGE_TOO_LARGE", "사진 한 장이 7.5MB를 넘어 AI가 읽을 수 없습니다.", 413);
const jobActive = (groupId) => new WorkApiError("AI_JOB_ACTIVE", "이 거래의 계약서를 이미 읽고 있습니다. 끝난 뒤 다시 해 주세요.", 409, false, [groupId]);
const jobConflict = () => new WorkApiError("AI_JOB_STATE_CONFLICT", "작업 상태가 바뀌었습니다. 다시 불러와 주세요.", 409);
const aiUnavailable = (reason) => (reason === "invalid"
  ? new WorkApiError("AI_CONFIG_INVALID", "AI 설정(키·모델)을 확인해야 합니다.", 503)
  : new WorkApiError("AI_DISABLED", "AI 기능이 아직 켜지지 않았습니다.", 503));

// 로그 칸은 정해진 것뿐이다(요청 ID·몇 회째·모델·생각 깊이·상태·코드·멈춘 까닭·토큰 수·걸린 시간). 본문·오류 글은 넣지 않는다.
function logAi(log, entry) {
  try {
    log?.({ event: "ai_claude", ...entry });
  } catch {
    // Worker 로그 장애는 무시한다.
  }
}

export function isWorkAiRoute(route) {
  return route === "/ai" || route.startsWith("/ai/");
}

// ── 설정 경고(14.2절) ──

// GET /work/session의 aiWarnings. 두 번 읽기 때는 두 모델이 같으면 CONTRACT_CROSS_MODEL_UNSET을 넣었지만, 한 번 읽기(2026-11-24)부터는
// 견줄 둘째 모델이 없어 늘 빈 배열이다(settings.contract_cross_model_required도 읽지 않음). 세션 응답의 칸 모양은 그대로 둔다.
export async function readAiWarnings() {
  return [];
}

// ── Claude로 보내는 것 ──

function toBase64(bytes) {
  const parts = [];
  for (let start = 0; start < bytes.length; start += BASE64_CHUNK_BYTES) {
    parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(start, start + BASE64_CHUNK_BYTES))));
  }
  return parts.join("");
}

// images: [{ mediaType, data(base64) }] 배열(쪽 순서, 복사하지 않음). 사진마다 앞에 "n쪽" 글 블록을 둔다.
// 새 묶음은 runIndex 1만 쓴다(2회째의 칸 순서를 바꾼 스키마·지시문은 옛 두 번 읽기 몫). 생각(thinking)·temperature 칸은 넣지 않는다.
export function buildContractRequest(model, runIndex, images) {
  const content = [];
  images.forEach((image, index) => {
    content.push({ type: "text", text: `${index + 1}쪽` }, { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } });
  });
  return {
    model: model.model,
    max_tokens: model.maxOutputTokens,
    system: contractInstructions(runIndex),
    messages: [{ role: "user", content }],
    output_config: { effort: model.effort, format: { type: "json_schema", schema: contractResultSchema(runIndex) } },
  };
}

// 입력 토큰 추정(최대 쪽으로). 요청 본문을 글로 만들지 않고 계산한다: 지시문·스키마는 글자 1개 = 토큰 1개, 사진은 장당 상한(IMAGE_TOKENS_PER_PHOTO).
export function estimateContractInputTokens(runIndex, pages) {
  return contractInstructions(runIndex).length + JSON.stringify(contractResultSchema(runIndex)).length + pages * (IMAGE_TOKENS_PER_PHOTO + 10) + 200;
}

// 한 번 읽기의 예약값(입력 토큰 추정·예약 비용). 만들기와 예상 비용 미리 보기가 같은 함수를 쓴다(두 값이 어긋나지 않게).
export function contractReservation(config, pages) {
  const inputTokens = estimateContractInputTokens(1, pages);
  return { inputTokens, reservedTotal: estimateCostMicroUsd(config.a.prices, inputTokens, config.a.maxOutputTokens) };
}

// ── 작업 행 ──

const JOB_COLUMNS = `id, group_id, run_index, pair_mode, kind, status, openai_response_id, lease_until, model, reasoning_effort, input_file_ids,
  result_json, error_code, input_tokens, output_tokens, confirmed_at, created_at, updated_at`;
const GROUP_SQL = `SELECT ${JOB_COLUMNS} FROM ai_jobs WHERE group_id = ?1 AND kind = 'contract_schedule' ORDER BY run_index`;
// 1분 예약이 정리할 열린 행(부분 색인 idx_ai_jobs_pending). 오래 손대지 않은 것부터.
export const OPEN_JOBS_SQL = `SELECT ${JOB_COLUMNS} FROM ai_jobs WHERE status IN ('queued','in_progress') AND kind = 'contract_schedule'
  ORDER BY updated_at, id LIMIT ?1`;
// 1분 예약이 가져갈 수 있는 행(아직 가져가지 않았고 기다리는 끝 안). 오래된 것부터.
export const QUEUED_JOBS_SQL = `SELECT ${JOB_COLUMNS} FROM ai_jobs WHERE status = 'queued' AND kind = 'contract_schedule' AND openai_response_id IS NULL
  AND lease_until >= ?1 ORDER BY created_at, id LIMIT ?2`;
// ai_jobs에는 거래 칸이 없어 input_file_ids(파일 ID 배열)와 files.deal_id로 거래를 찾는다(표가 작아 전체를 훑는다).
// 목록은 묶음 5개를 만들려고 행을 5 × 2개까지 읽는다(옛 두 번 읽기 묶음은 행이 2개, 한 번 읽기 묶음은 1개).
const DEAL_OF_JOB = "EXISTS (SELECT 1 FROM json_each(j.input_file_ids) e JOIN files f ON f.id = e.value WHERE f.deal_id = ";
const ACTIVE_GROUP_SQL = `SELECT j.group_id FROM ai_jobs j WHERE j.kind = 'contract_schedule' AND j.status IN ('queued','in_progress')
  AND ${DEAL_OF_JOB}?1) LIMIT 1`;
const LIST_SQL = `SELECT j.id, j.group_id, j.run_index, j.pair_mode, j.status, j.model, j.error_code, j.confirmed_at, j.created_at FROM ai_jobs j
  WHERE j.kind = 'contract_schedule' AND ${DEAL_OF_JOB}?1) ORDER BY j.created_at DESC, j.group_id, j.run_index LIMIT ?2`;
// 거래가 있고, 고른 파일이 모두 그 거래의 가림 확인된 계약서 사본일 때만 장수만큼 돌아온다.
const FILES_SQL = `SELECT f.id, f.r2_key, f.mime_type, f.byte_size FROM files f
  WHERE f.deal_id = ?1 AND f.kind = 'contract_copy' AND f.rrn_masked = 1 AND f.id IN (SELECT value FROM json_each(?2))
    AND EXISTS (SELECT 1 FROM deals d WHERE d.id = ?1)`;
// 1분 예약이 가져간 뒤 읽을 사진(그 사이 휴지통에 간 사본은 빠진다. 장수가 다르면 보내지 않음).
const JOB_FILES_SQL = `SELECT f.id, f.r2_key, f.mime_type, f.byte_size FROM files f
  WHERE f.kind = 'contract_copy' AND f.rrn_masked = 1 AND f.deal_id IS NOT NULL AND f.id IN (SELECT value FROM json_each(?1))`;
const DEAL_OF_FILES_SQL = "SELECT f.deal_id AS deal_id FROM files f WHERE f.id IN (SELECT value FROM json_each(?1)) AND f.deal_id IS NOT NULL LIMIT 1";
// 조건부로 넣는다: 같은 거래에 (이 묶음이 아닌) 진행 중 묶음이 없고, 파일 조건이 지금도 그대로일 때만. 열린 행의 토큰 칸에는 예약값을 둔다.
const JOB_INSERT_SQL = `INSERT INTO ai_jobs (id, group_id, run_index, pair_mode, kind, status, lease_until, model, reasoning_effort, input_file_ids,
  input_tokens, output_tokens, created_at, updated_at)
SELECT ?1, ?2, ?3, ?4, 'contract_schedule', 'queued', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11
WHERE NOT EXISTS (SELECT 1 FROM ai_jobs j WHERE j.kind = 'contract_schedule' AND j.status IN ('queued','in_progress') AND j.group_id <> ?2
    AND ${DEAL_OF_JOB}?12))
  AND (SELECT count(*) FROM files f WHERE f.deal_id = ?12 AND f.kind = 'contract_copy' AND f.rrn_masked = 1
    AND f.id IN (SELECT value FROM json_each(?8))) = ?13`;
// 작업 행이 실제로 들어갔을 때만 감사가 남는다.
const CREATE_AUDIT_SQL = `INSERT INTO audit_events (at, actor_email, action, target_type, target_id, request_id, outcome, reason)
SELECT ?1, ?2, 'ai.create', 'ai_job_group', ?3, ?4, 'ok', ?5 WHERE (SELECT count(*) FROM ai_jobs WHERE group_id = ?3) = ${AI_CONTRACT_READS}`;
// 가져가기: 같은 행을 두 번 가져가지 않게 조건부로 바꾼다.
const CLAIM_SQL = `UPDATE ai_jobs SET status = 'in_progress', openai_response_id = ?2, lease_until = ?3, updated_at = ?4
  WHERE id = ?1 AND status = 'queued' AND openai_response_id IS NULL`;
// 가져간 행 닫기. 그 사이 취소됐으면(status cancelled) 상태는 그대로 두고 결과는 버리되 토큰 칸은 실제 사용량으로 적는다.
const CLOSE_CLAIMED_SQL = `UPDATE ai_jobs SET status = CASE WHEN status = 'in_progress' THEN ?2 ELSE status END,
  result_json = CASE WHEN status = 'in_progress' THEN ?3 ELSE NULL END,
  error_code = CASE WHEN status = 'in_progress' THEN ?4 ELSE error_code END,
  input_tokens = ?5, output_tokens = ?6, openai_response_id = ?7, updated_at = ?8
  WHERE id = ?1 AND openai_response_id = ?9`;
// 기다리는 끝(보내지 않음): 같은 batch에서 refundJobStatement() **뒤에** 둔다.
const QUEUE_TIMEOUT_SQL = `UPDATE ai_jobs SET status = 'failed', error_code = 'AI_QUEUE_TIMEOUT', input_tokens = NULL, output_tokens = NULL, updated_at = ?2
  WHERE id = ?1 AND status = 'queued' AND openai_response_id IS NULL`;
// 모름(가져간 뒤 14분이 지남): 토큰 칸의 예약값을 비운다. 미리 더한 한도는 되돌리지 않는다(실제로 비용이 들었을 수 있음).
const CLOSE_UNKNOWN_SQL = `UPDATE ai_jobs SET status = 'unknown', error_code = 'AI_STATE_UNKNOWN', input_tokens = NULL, output_tokens = NULL, updated_at = ?2
  WHERE id = ?1 AND status IN ('queued','in_progress') AND openai_response_id IS ?3`;
// OpenAI 때 열린 채 남은 옛 행(resp_…)을 실패로 닫는다. 같은 batch에서 refundJobStatement(claimId = 옛 ID) **뒤에** 둔다.
const CLOSE_OLD_SQL = `UPDATE ai_jobs SET status = 'failed', error_code = 'AI_UPSTREAM_FAILED', result_json = NULL, input_tokens = NULL, output_tokens = NULL,
  updated_at = ?2 WHERE id = ?1 AND status IN ('queued','in_progress') AND openai_response_id = ?3`;
const CANCEL_GUARD_SQL = "SELECT CASE WHEN EXISTS (SELECT 1 FROM ai_jobs WHERE group_id = ?1 AND confirmed_at IS NOT NULL) THEN json('guard') ELSE 1 END AS ok";
// 확정 전 묶음의 행을 모두 cancelled로 바꾸고 결과를 지운다. 열린 행은 토큰 칸의 예약값을 비우고, 이미 닫힌 행의 실제 사용량은 그대로 둔다.
const CANCEL_SQL = `UPDATE ai_jobs SET input_tokens = CASE WHEN status IN ('queued','in_progress') THEN NULL ELSE input_tokens END,
  output_tokens = CASE WHEN status IN ('queued','in_progress') THEN NULL ELSE output_tokens END,
  status = 'cancelled', result_json = NULL, updated_at = ?2
  WHERE group_id = ?1 AND kind = 'contract_schedule' AND confirmed_at IS NULL AND status <> 'cancelled'`;


const parseJson = (text) => {
  if (typeof text !== "string") return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

async function readGroup(db, groupId) {
  if (!isUuid(groupId)) throw notFound();
  const { results } = await db.prepare(GROUP_SQL).bind(groupId).all();
  if (!results || results.length === 0) throw notFound();
  return results;
}

// 묶음 상태: running(열린 행 있음) → cancelled → confirmed·ready(결과가 하나라도 있음) → failed.
// 한 번 읽기 묶음(행 1개)은 그 작업이 끝나면 ready, 실패하면 failed다. 옛 두 번 읽기 묶음(행 2개)도 같은 규칙이다.
export function groupStatusOf(rows) {
  if (rows.some((row) => OPEN_STATUSES.has(row.status))) return "running";
  if (rows.some((row) => row.status === "cancelled")) return "cancelled";
  if (rows.some((row) => row.status === "completed")) return rows.some((row) => row.confirmed_at) ? "confirmed" : "ready";
  return "failed";
}

const jobSummary = (row) => ({ id: row.id, runIndex: row.run_index, model: row.model, status: row.status, errorCode: row.error_code });

// 결과는 묶음이 다 끝난 뒤(ready·confirmed)에만 싣는다. 진행 중 조회(5초마다)에는 싣지 않아 열람 감사가 쌓이지 않는다.
function groupView(rows, dealId) {
  const status = groupStatusOf(rows);
  const withResult = status === "ready" || status === "confirmed";
  return {
    group: {
      id: rows[0].group_id,
      kind: rows[0].kind,
      dealId,
      status,
      pairMode: rows[0].pair_mode,
      createdAt: rows[0].created_at,
      confirmedAt: rows.find((row) => row.confirmed_at)?.confirmed_at ?? null,
      // 읽은 사본 ID(보낸 순서 = 근거 evidence.page의 쪽 번호). 결과 고르기 화면이 근거 쪽의 사진을 짝짓는 데 쓴다(화면 PR).
      fileIds: parseJson(rows[0].input_file_ids) ?? [],
    },
    jobs: rows.map((row) => {
      const stored = withResult && row.status === "completed" ? parseJson(row.result_json) : null;
      return {
        ...jobSummary(row),
        reasoningEffort: row.reasoning_effort,
        maskedCount: stored ? Number(stored.maskedCount ?? 0) : 0,
        result: stored?.result ?? null,
      };
    }),
  };
}

// ── 만들기 ──

function parseCreateBody(body) {
  if (!isPlainObject(body) || Object.keys(body).some((key) => !["kind", "fileIds", "dealId"].includes(key))) throw invalid(["body"]);
  if (body.kind !== AI_JOB_KIND) throw invalid(["kind"]);
  if (!isUuid(body.dealId)) throw invalid(["dealId"]);
  if (!Array.isArray(body.fileIds) || body.fileIds.length === 0) throw invalid(["fileIds"]);
  if (body.fileIds.length > AI_MAX_FILES) throw inputTooLarge();
  if (body.fileIds.some((id) => !isUuid(id)) || new Set(body.fileIds).size !== body.fileIds.length) throw invalid(["fileIds"]);
  return { dealId: body.dealId, fileIds: [...body.fileIds] };
}

// POST /work/ai/jobs  { kind: "contract_schedule", fileIds: [1 ~ 5개], dealId }
// 한도를 예약하고 queued 행만 넣는다(R2·Claude 0번). 1분 예약이 가져가 읽는다. 응답은 201이고 작업은 queued다.
async function createJobs(ctx) {
  const { db, env, actor, requestId, now, randomUUID } = ctx;
  const { dealId, fileIds } = parseCreateBody(ctx.body);
  const config = readContractAiConfig(env);
  if (config.error) throw aiUnavailable(config.error);

  const fileIdsJson = JSON.stringify(fileIds);
  const { results } = await db.prepare(FILES_SQL).bind(dealId, fileIdsJson).all();
  const byId = new Map((results ?? []).map((row) => [row.id, row]));
  if (byId.size !== fileIds.length || [...byId.values()].some((row) => !IMAGE_MIME_TYPES.has(row.mime_type))) throw notFound();
  const fileRows = fileIds.map((id) => byId.get(id));
  if (fileRows.reduce((sum, row) => sum + Number(row.byte_size), 0) > AI_MAX_TOTAL_BYTES) throw inputTooLarge();
  // Claude는 사진 한 장을 base64로 10MB까지 받는다. 원본이 7,500,000바이트를 넘으면 보내기 전에 막는다(비용 0).
  if (fileRows.some((row) => Number(row.byte_size) > CLAUDE_IMAGE_RAW_MAX_BYTES)) throw imageTooLarge();

  // 미리 확인(한도에 손대기 전에 흔한 경우를 거른다). 경합은 아래 조건부 INSERT가 막는다.
  const active = await db.prepare(ACTIVE_GROUP_SQL).bind(dealId).first();
  if (active) throw jobActive(active.group_id);

  const model = config.a;
  const { inputTokens, reservedTotal } = contractReservation(config, fileIds.length);
  const { day } = await reserveAiBudgetMany(db, { nowMs: now, count: AI_CONTRACT_READS, reservedCostMicroUsd: reservedTotal });
  const refundAll = async () => {
    try {
      await refundManyStatement(db, { day, count: AI_CONTRACT_READS, reservedCostMicroUsd: reservedTotal }).run();
    } catch {
      // 되돌리기 실패는 한도를 실제보다 많이 센 쪽이라 그대로 둔다.
    }
  };

  const groupId = randomUUID();
  const jobId = randomUUID();
  const at = iso(now);
  let inserted;
  try {
    const batch = await runBatch(db, [
      // 한 번 읽기 묶음: run_index 1, pair_mode NULL(두 번 읽기의 짝 방식이 없음. 0001의 CHECK가 NULL을 받는다). lease_until = 기다리는 끝.
      db.prepare(JOB_INSERT_SQL).bind(jobId, groupId, 1, null, iso(now + AI_QUEUE_MAX_MS), model.model, model.effort,
        fileIdsJson, inputTokens, model.maxOutputTokens, at, dealId, fileIds.length),
      // reason은 고정 꼴만(거래·파일 번호 없음).
      db.prepare(CREATE_AUDIT_SQL).bind(at, actor.email.toLowerCase(), groupId, requestId, `kind=${AI_JOB_KIND};files=${fileIds.length};reads=${AI_CONTRACT_READS}`),
    ]);
    inserted = changesOf(batch[0]);
  } catch (error) {
    await refundAll();
    throw error;
  }
  if (inserted !== 1) {
    // 미리 확인한 뒤 다른 요청이 먼저 넣었거나(409) 그 사이 파일이 지워졌다(404).
    await refundAll();
    const other = await db.prepare(ACTIVE_GROUP_SQL).bind(dealId).first();
    throw other ? jobActive(other.group_id) : notFound();
  }
  const rows = await readGroup(db, groupId);
  return { status: 201, data: { groupId, pairMode: null, jobs: rows.map(jobSummary) } };
}

// ── 1분 예약이 가져가 읽기 ──

const isClaimId = (value) => typeof value === "string" && value.startsWith("claim:");

// 작업 행의 예약 비용(열린 행의 토큰 칸 = 예약값 × 그 모델 단가). 단가표에서 그 모델이 사라졌으면 0(바로잡지 않음).
function reservedCostOf(env, row) {
  const prices = readModelPrices(env, row.model);
  return prices && Number.isSafeInteger(row.input_tokens) && Number.isSafeInteger(row.output_tokens)
    ? estimateCostMicroUsd(prices, row.input_tokens, row.output_tokens) : 0;
}

// 열린 작업 하나를 바깥 요청 없이 정리한다(조회 API와 1분 예약이 같이 씀). 돌려주는 값: 바뀌면 batch 문장들, 아니면 [].
export function sweepJob(context, row) {
  const { db, env, now } = context;
  if (!OPEN_STATUSES.has(row.status)) return [];
  const at = iso(now);
  const responseId = row.openai_response_id;
  const leaseOver = typeof row.lease_until === "string" && now > Date.parse(row.lease_until);
  if (row.status === "queued" && responseId === null) {
    if (!leaseOver) return [];
    return [
      refundJobStatement(db, { jobId: row.id, day: kstDay(Date.parse(row.created_at)), reservedCostMicroUsd: reservedCostOf(env, row) }),
      db.prepare(QUEUE_TIMEOUT_SQL).bind(row.id, at),
    ];
  }
  if (isClaimId(responseId)) return leaseOver ? [db.prepare(CLOSE_UNKNOWN_SQL).bind(row.id, at, responseId)] : [];
  if (typeof responseId === "string") {
    // OpenAI 때 만든 옛 행(resp_…)이 열린 채 남음: 결과를 받을 길이 없어 실패로 닫고 예약을 돌려준다(2026-12-09 대장 결정).
    // 옛 모델이 Claude 단가표에 없으면 비용은 0으로 계산돼 하루 횟수만 돌아간다(그날 비용 합계는 많이 센 채로 남음).
    return [
      refundJobStatement(db, { jobId: row.id, day: kstDay(Date.parse(row.created_at)), reservedCostMicroUsd: reservedCostOf(env, row), claimId: responseId }),
      db.prepare(CLOSE_OLD_SQL).bind(row.id, at, responseId),
    ];
  }
  return [db.prepare(CLOSE_UNKNOWN_SQL).bind(row.id, at, responseId)];
}

// R2에서 사진을 한 장씩 읽어 base64 글로 바꾼다(바이트는 바꾼 뒤 바로 놓는다). 돌려주는 값: { images } 또는 { error }.
// - 사본이 그 사이 휴지통에 갔거나 조건이 바뀜·R2 객체 없음: AI_INPUT_MISSING / R2 예외: FILE_STORAGE_FAILED / 한 장 7.5MB·합계 12MB 넘음: AI_IMAGE_TOO_LARGE·AI_INPUT_TOO_LARGE
async function readJobImages(context, row) {
  const fileIds = parseJson(row.input_file_ids);
  if (!Array.isArray(fileIds) || fileIds.length === 0) return { error: "AI_INPUT_MISSING" };
  const { results } = await context.db.prepare(JOB_FILES_SQL).bind(row.input_file_ids).all();
  const byId = new Map((results ?? []).map((file) => [file.id, file]));
  if (byId.size !== fileIds.length) return { error: "AI_INPUT_MISSING" };
  const images = [];
  let total = 0;
  for (const id of fileIds) {
    const file = byId.get(id);
    if (!IMAGE_MIME_TYPES.has(file.mime_type)) return { error: "AI_INPUT_MISSING" };
    let object;
    try {
      object = await context.files.get(file.r2_key);
    } catch {
      return { error: "FILE_STORAGE_FAILED" };
    }
    if (!object) {
      logAi(context.log, { requestId: "cron", level: "warn", code: "FILE_OBJECT_MISSING" });
      return { error: "AI_INPUT_MISSING" };
    }
    let bytes;
    try {
      bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
    } catch {
      return { error: "FILE_STORAGE_FAILED" };
    }
    if (bytes.byteLength > CLAUDE_IMAGE_RAW_MAX_BYTES) return { error: "AI_IMAGE_TOO_LARGE" };
    total += bytes.byteLength;
    if (total > AI_MAX_TOTAL_BYTES) return { error: "AI_INPUT_TOO_LARGE" };
    images.push({ mediaType: file.mime_type, data: toBase64(bytes) });
  }
  return { images };
}

// 가져갈 수 있는 작업 하나를 가져가 사진을 읽고 Claude를 1번 부른 뒤 결과를 적는다(1분 예약만 부름).
// 돌려주는 값: "skipped"(다른 실행이 먼저 가져감·취소됨) | "completed" | "failed" | "unknown". 가져간 뒤에는 다시 보내지 않는다(재시도 없음).
// context: { db, env, now, log, files, claudeFetch, randomUUID, claudeTimeoutMs(시험만) }
export async function runContractJob(context, row) {
  const { db, env, now, log, claudeFetch, randomUUID } = context;
  const config = readContractAiConfig(env);
  if (config.error) return "skipped";
  const claimId = `claim:${randomUUID()}`;
  const claimed = await runBatch(db, [db.prepare(CLAIM_SQL).bind(row.id, claimId, iso(now + AI_CLAIM_LEASE_MS), iso(now))]);
  if (changesOf(claimed[0]) !== 1) return "skipped";
  // 예약값은 가져가기 전에 읽은 행에서 계산한다(진행 중에 취소되면 토큰 칸이 비지만 이 값으로 정산).
  const reserved = reservedCostOf(env, row);
  const day = kstDay(Date.parse(row.created_at));
  const at = iso(now);
  const close = (status, { resultJson = null, errorCode = null, inputTokens = null, outputTokens = null, messageId = null } = {}) =>
    db.prepare(CLOSE_CLAIMED_SQL).bind(row.id, status, resultJson, errorCode, inputTokens, outputTokens, messageId, at, claimId);
  const refund = () => refundJobStatement(db, { jobId: row.id, day, reservedCostMicroUsd: reserved, claimId });

  const read = await readJobImages(context, row);
  if (read.error) {
    await runBatch(db, [refund(), close("failed", { errorCode: read.error })]);
    return "failed";
  }
  // 모델·생각 깊이·출력 상한은 만들 때 예약한 값(행)을 그대로 쓴다(예약 비용과 어긋나지 않게).
  const model = { model: row.model, effort: row.reasoning_effort, maxOutputTokens: row.output_tokens };
  const started = Date.now();
  let message;
  let upstreamRequestId = null;
  try {
    ({ message, requestId: upstreamRequestId } = await runClaudeMessage(createClaudeClient(env, claudeFetch), buildContractRequest(model, row.run_index, read.images),
      context.claudeTimeoutMs ? { timeoutMs: context.claudeTimeoutMs } : undefined));
  } catch (error) {
    const aiError = error instanceof WorkAiError ? error : new WorkAiError("AI_NETWORK");
    const is4xx = Number.isInteger(aiError.status) && aiError.status >= 400 && aiError.status < 500;
    logAi(log, { requestId: "cron", run: row.run_index, upstreamRequestId: aiError.upstreamRequestId, model: row.model, effort: row.reasoning_effort, status: aiError.status, code: aiError.code, ms: Date.now() - started });
    // 스트림이 시작되기 전 오류(모든 HTTP 오류·연결 실패)는 되돌린다(2026-12-09 대장 확정판). 시작된 뒤 끊김·시간 초과는 되돌리지 않는다
    // (끊김·시간 초과는 모름, 스트림 안 오류 이벤트는 실패).
    if (aiError.beforeStream) {
      await runBatch(db, [refund(), close("failed", { errorCode: is4xx ? aiError.code : "AI_UPSTREAM_DOWN" })]);
      return "failed";
    }
    const unknown = aiError.code === "AI_TIMEOUT" || aiError.code === "AI_NETWORK";
    await runBatch(db, [close(unknown ? "unknown" : "failed", { errorCode: unknown ? "AI_STATE_UNKNOWN" : "AI_UPSTREAM_FAILED" })]);
    return unknown ? "unknown" : "failed";
  }
  const output = readClaudeOutput(message);
  logAi(log, { requestId: "cron", run: row.run_index, upstreamRequestId, model: output.model ?? row.model, effort: row.reasoning_effort, stopReason: output.stopReason, inputTokens: output.inputTokens, outputTokens: output.outputTokens, ms: Date.now() - started });
  // 실제로 답한 모델(대신 모델 포함)의 단가로 바로잡는다. 단가표에 없거나 사용량을 모르면 예약한 값을 그대로 둔다.
  const prices = readModelPrices(env, output.model ?? row.model);
  const actual = prices && output.usageKnown ? estimateCostMicroUsd(prices, output.inputTokens, output.outputTokens) : reserved;
  const tokens = { inputTokens: output.usageKnown ? output.inputTokens : null, outputTokens: output.usageKnown ? output.outputTokens : null };
  let status = "failed";
  let errorCode = null;
  let resultJson = null;
  if (output.stopReason === "refusal") errorCode = "AI_RESULT_INVALID";
  else if (output.stopReason === "max_tokens" || output.stopReason === "model_context_window_exceeded") errorCode = "AI_RESULT_INCOMPLETE";
  else {
    const parsed = parseJson(output.text);
    const checked = parsed === null ? { ok: false } : validateContractResult(parsed);
    // 검사를 통과하지 못한 원문은 저장하지 않는다.
    if (!checked.ok) errorCode = "AI_RESULT_INVALID";
    else {
      const masked = maskContractResult(checked.result, maskResidentNumbers);
      status = "completed";
      resultJson = JSON.stringify({ maskedCount: masked.count, result: masked.result });
    }
  }
  await runBatch(db, [
    settleJobUsageStatement(db, { jobId: row.id, claimId, day, reservedCostMicroUsd: reserved, actualCostMicroUsd: actual, inputTokens: output.inputTokens, outputTokens: output.outputTokens }),
    close(status, { resultJson, errorCode, ...tokens, messageId: output.messageId }),
  ]);
  return status;
}

// GET /work/ai/jobs/:groupId  (바깥 요청 없이 정리만 한다)
async function getGroup(ctx, groupId) {
  const { db, actor, requestId, now } = ctx;
  let rows = await readGroup(db, groupId);
  const statements = rows.flatMap((row) => sweepJob(ctx, row));
  if (statements.length > 0) {
    await runBatch(db, statements);
    rows = await readGroup(db, groupId);
  }
  const dealRow = await db.prepare(DEAL_OF_FILES_SQL).bind(rows[0].input_file_ids).first();
  const view = groupView(rows, dealRow?.deal_id ?? null);
  const results = view.jobs.filter((job) => job.result !== null).length;
  if (results > 0) {
    // 계약서에서 읽은 값이 담긴 응답만 열람 감사를 남기고, 남기지 못하면 돌려주지 않는다(8.8절).
    try {
      await auditStatement(db, { at: iso(now), actorEmail: actor.email, action: "ai.view", targetType: "ai_job_group", targetId: groupId, requestId, outcome: "ok", reason: `kind=${AI_JOB_KIND};results=${results}` }).run();
    } catch {
      throw new WorkApiError("AUDIT_UNAVAILABLE", "작업 기록을 남기지 못해 자료를 보여 드리지 않았습니다.", 503, true);
    }
  }
  return { data: view };
}

// POST /work/ai/jobs/:groupId/cancel  본문은 {}만. 두 번 눌러도 200이다. Claude를 부르지 않는다.
// 아직 가져가지 않은 행은 그 몫을 되돌리고, 이미 가져간 행은 결과를 받으면 버리고 실제 비용만 정산한다(runContractJob).
async function cancelGroup(ctx, groupId) {
  const { db, env, actor, requestId, now, body } = ctx;
  if (!isPlainObject(body) || Object.keys(body).length > 0) throw invalid(["body"]);
  const rows = await readGroup(db, groupId);
  if (rows.some((row) => row.confirmed_at)) throw jobConflict();
  if (rows.every((row) => row.status === "cancelled")) return { data: { status: "cancelled" } };
  const open = rows.filter((row) => OPEN_STATUSES.has(row.status));
  const at = iso(now);
  try {
    await runBatch(db, [
      db.prepare(CANCEL_GUARD_SQL).bind(groupId),
      // 되돌리기 문장은 "queued·가져가지 않음"일 때만 바뀌므로, 그 사이 1분 예약이 가져갔으면 되돌리지 않는다. CANCEL_SQL보다 먼저 둔다.
      ...open.map((row) => refundJobStatement(db, { jobId: row.id, day: kstDay(Date.parse(row.created_at)), reservedCostMicroUsd: reservedCostOf(env, row) })),
      db.prepare(CANCEL_SQL).bind(groupId, at),
      auditStatement(db, { at, actorEmail: actor.email, action: "ai.cancel", targetType: "ai_job_group", targetId: groupId, requestId, outcome: "ok", reason: `kind=${AI_JOB_KIND};open=${open.length}` }),
    ]);
  } catch (error) {
    const latest = await db.prepare(GROUP_SQL).bind(groupId).all().catch(() => null);
    if (latest?.results?.some((row) => row.confirmed_at)) throw jobConflict();
    throw error;
  }
  return { data: { status: "cancelled" } };
}

// GET /work/ai/jobs?dealId=  그 거래의 최근 묶음(결과 없음, Claude를 부르지 않음). 화면을 닫았다 열었을 때 묶음을 다시 찾는 길이다.
async function listGroups(ctx) {
  const { db, url } = ctx;
  const dealId = url.searchParams.get("dealId");
  if (!isUuid(dealId) || [...url.searchParams.keys()].some((key) => key !== "dealId")) throw invalid(["dealId"]);
  if (!(await db.prepare("SELECT 1 AS n FROM deals WHERE id = ?1").bind(dealId).first())) throw notFound();
  const { results } = await db.prepare(LIST_SQL).bind(dealId, AI_JOB_LIST_GROUPS * 2).all();
  const groups = new Map();
  for (const row of results ?? []) {
    if (!groups.has(row.group_id)) groups.set(row.group_id, []);
    groups.get(row.group_id).push(row);
  }
  return {
    data: {
      items: [...groups.values()].slice(0, AI_JOB_LIST_GROUPS).map((rows) => ({
        groupId: rows[0].group_id,
        status: groupStatusOf(rows),
        pairMode: rows[0].pair_mode,
        createdAt: rows[0].created_at,
        confirmedAt: rows.find((row) => row.confirmed_at)?.confirmed_at ?? null,
        jobs: rows.map(jobSummary),
      })),
    },
  };
}

// ── 예상 비용 미리 보기 ──

// GET /work/ai/estimate?pages=1 ~ 5  만들기 전에 화면이 보여 줄 최대 예상 비용과 남은 한도(2026-11-23 사용자 선택 "넣음").
// 읽기만 한다: D1 쓰기·감사·R2·Claude 0번. 계약서 사본 ID는 받지 않고 장수만 받는다(예약 비용은 장수로만 정해지고, 다른 거래의 파일이 있는지 알려 주지 않게).
// 예상 비용은 만들기가 미리 더하는 값과 같은 함수(contractReservation)로 계산하고, 막히는 까닭도 만들기(reserveAiBudgetMany)와 같은 순서로 본다.
// 단가·토큰 수는 싣지 않는다. 비용 단위는 마이크로달러다.
async function estimateCreate(ctx) {
  const { db, env, url, now } = ctx;
  const keys = [...url.searchParams.keys()];
  const raw = url.searchParams.get("pages") ?? "";
  if (keys.length !== 1 || keys[0] !== "pages" || !/^[1-9]$/u.test(raw) || Number(raw) > AI_MAX_FILES) throw invalid(["pages"]);
  const pages = Number(raw);
  const config = readContractAiConfig(env);
  if (config.error) throw aiUnavailable(config.error);
  const { reservedTotal } = contractReservation(config, pages);
  const requests = AI_CONTRACT_READS;
  const limits = await readAiLimits(db);
  const usage = await readAiUsage(db, now);
  const limitsSet = limits.dailyCreateLimit !== null && limits.monthlyCostLimitMicroUsd !== null;
  let blockedBy = null;
  if (!limitsSet) blockedBy = "limits_missing";
  else if (usage.todayCreates + requests > limits.dailyCreateLimit) blockedBy = "daily";
  else if (usage.monthCostMicroUsd + reservedTotal > limits.monthlyCostLimitMicroUsd) blockedBy = "monthly";
  return {
    data: {
      pages,
      requests,
      estimatedCostMicroUsd: reservedTotal,
      dailyCreateLimit: limits.dailyCreateLimit,
      todayCreates: usage.todayCreates,
      remainingCreates: limitsSet ? Math.max(limits.dailyCreateLimit - usage.todayCreates, 0) : null,
      monthlyCostLimitMicroUsd: limits.monthlyCostLimitMicroUsd,
      monthCostMicroUsd: usage.monthCostMicroUsd,
      remainingCostMicroUsd: limitsSet ? Math.max(limits.monthlyCostLimitMicroUsd - usage.monthCostMicroUsd, 0) : null,
      allowed: blockedBy === null,
      blockedBy,
    },
  };
}

// ── 확정 ──
// POST /work/ai/jobs/:groupId/confirm  { dealVersion, apply: { 칸: 값 }, keep: [칸 이름] }(2026-11-23 대장 결정 G18 ~ G21, 사용자 선택 "다섯 다 추천대로")
// - 두 결과가 다르거나 한쪽만 있는 칸은 apply(넣음)·keep(지금 거래 값 그대로) 가운데 정확히 한 곳에 있어야 한다. 같은 칸은 apply에 있을 때만 쓴다.
//   한 번 읽기 묶음(행 1개)은 AI가 읽은 칸(read) 모두가 apply·keep 가운데 한 곳에 있어야 하고, 못 읽은 칸(unread)은 apply에 있을 때만 쓴다.
//   서버가 화면과 같은 비교 함수(contract-compare.mjs compareGroupResults)로 다시 견줘 확인한다.
// - 거래에는 계약일·중도금 날짜·잔금일·거래 종류에 맞는 금액만 쓴다(계약금·중도금·잔금 금액, 물건 표시, 거래 종류는 보기만).
//   첫 중도금은 deals.middle_payment_on, 둘째부터는 직접 일정(kind custom, source ai_confirmed, 금액 없음)으로 넣는다. 다시 확정하면
//   그 거래의 custom·ai_confirmed·끝나지 않은 일정만 바꾼다(사람이 날짜·제목을 고친 것은 manual이라 남음).
//   같은 차 수('n차 중도금'으로 시작하는 직접 일정)를 이미 완료로 표시했으면 그 차는 새로 넣지 않고 notices로 알린다(대장 결정 2026-11-23).
// - 일정은 '다시 계산'과 같은 함수(planDealSchedule)로 같은 batch에서 만든다(모두 source calculated, AI 기한은 쓰지 않음).
// - 한 batch: guard(거래 version·진행 중·묶음 확정 전·결과 있음·사본이 그 거래에 그대로) → 거래 → 일정 → 묶음 confirmed_at → 감사 ai.confirm.
// - 응답은 { deal, events, notices, kept }이고 결과를 다시 싣지 않는다(그래서 ai.view 없음). Claude·R2·한도·result_json은 건드리지 않는다.
const CONFIRM_KEYS = Object.freeze(["dealVersion", "apply", "keep"]);
// 확정 칸 → deals 칸(중도금은 따로).
const CONFIRM_COLUMNS = Object.freeze({ contractDate: "contract_on", balanceDate: "balance_on", priceWon: "price_won", depositWon: "deposit_won", monthlyRentWon: "monthly_rent_won" });
// 거래·일정 검사가 돌려주는 칸 이름 → 확정 칸 이름(화면이 그 칸을 짚을 수 있게).
const DEAL_TO_CONFIRM_FIELD = Object.freeze({ contractOn: "contractDate", middlePaymentOn: "middlePayments", balanceOn: "balanceDate" });
const dealClosed = () => new WorkApiError("DEAL_CLOSED", "끝난 거래와 취소한 거래에는 AI 결과를 넣을 수 없습니다.", 409);
const versionConflict = () => new WorkApiError("VERSION_CONFLICT", "다른 화면에서 먼저 고쳤습니다. 다시 불러온 뒤 고쳐 주세요.", 409);
// 묶음의 사본이 모두 아직 한 거래에 붙어 있을 때만 그 거래가 나온다(하나라도 휴지통에 갔거나 다른 거래면 n이 장수와 다름).
const CONFIRM_FILES_SQL = `SELECT count(*) AS n, min(f.deal_id) AS lo, max(f.deal_id) AS hi FROM files f
  WHERE f.id IN (SELECT value FROM json_each(?1)) AND f.kind = 'contract_copy' AND f.deal_id IS NOT NULL`;
const CONFIRM_GUARD_SQL = `SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM deals WHERE id = ?1 AND version = ?2 AND status NOT IN ('completed', 'cancelled'))
  OR EXISTS (SELECT 1 FROM ai_jobs WHERE group_id = ?3 AND (confirmed_at IS NOT NULL OR status IN ('queued', 'in_progress', 'cancelled')))
  OR NOT EXISTS (SELECT 1 FROM ai_jobs WHERE group_id = ?3 AND status = 'completed' AND result_json IS NOT NULL)
  OR (SELECT count(*) FROM files f WHERE f.deal_id = ?1 AND f.kind = 'contract_copy' AND f.id IN (SELECT value FROM json_each(?4))) <> ?5
  THEN json('guard') ELSE 1 END AS ok`;
const CONFIRM_DEAL_SQL = `UPDATE deals SET contract_on = ?1, middle_payment_on = ?2, balance_on = ?3, price_won = ?4, deposit_won = ?5, monthly_rent_won = ?6,
  version = version + 1, updated_at = ?7 WHERE id = ?8 AND version = ?9`;
const AI_MIDDLE_DELETE_SQL = "DELETE FROM deal_events WHERE deal_id = ?1 AND kind = 'custom' AND source = 'ai_confirmed' AND done_at IS NULL";
const AI_MIDDLE_INSERT_SQL = `INSERT INTO deal_events (id, deal_id, kind, due_on, title, alarm_offsets, source, done_at, version, created_at, updated_at)
  VALUES (?1, ?2, 'custom', ?3, ?4, ?5, 'ai_confirmed', NULL, 1, ?6, ?6)`;
// 결과가 있던 행(completed)만 확정 시각을 적는다. 실패한 행은 비워 둔다.
const CONFIRM_JOBS_SQL = "UPDATE ai_jobs SET confirmed_at = ?2 WHERE group_id = ?1 AND kind = 'contract_schedule' AND status = 'completed' AND confirmed_at IS NULL";

// 칸 이름만 details에 싣는다. 모르는 이름은 짧은 영문 이름일 때만 그대로, 아니면 그 묶음 이름(apply·keep)으로.
const detailName = (name, fallback) => (/^[A-Za-z]{1,40}$/u.test(name) ? name : fallback);

function parseConfirmBody(body) {
  if (!isPlainObject(body) || Object.keys(body).some((key) => !CONFIRM_KEYS.includes(key))) throw invalid(["body"]);
  if (!Number.isSafeInteger(body.dealVersion) || body.dealVersion < 1) throw invalid(["dealVersion"]);
  if (!isPlainObject(body.apply)) throw invalid(["apply"]);
  if (!Array.isArray(body.keep) || body.keep.some((name) => typeof name !== "string")) throw invalid(["keep"]);
  const wrong = [];
  const apply = {};
  for (const [field, value] of Object.entries(body.apply)) {
    if (!CONFIRM_FIELDS.includes(field)) {
      wrong.push(detailName(field, "apply"));
    } else if (field === "middlePayments") {
      if (!Array.isArray(value) || value.length > CONFIRM_MIDDLE_PAYMENTS_MAX || value.some((date) => !isCalendarDate(date))) wrong.push(field);
      else apply[field] = [...value];
    } else if (CONFIRM_AMOUNT_FIELDS.includes(field)) {
      if (value !== null && (!Number.isSafeInteger(value) || value < 0 || value >= MAX_AMOUNT_WON_EXCLUSIVE)) wrong.push(field);
      else apply[field] = value;
    } else if (value !== null && !isCalendarDate(value)) {
      wrong.push(field);
    } else {
      apply[field] = value;
    }
  }
  const seen = new Set();
  for (const field of body.keep) {
    // 모르는 칸, 두 번 쓴 칸, apply에도 있는 칸
    if (!CONFIRM_FIELDS.includes(field) || seen.has(field) || Object.hasOwn(body.apply, field)) wrong.push(detailName(field, "keep"));
    seen.add(field);
  }
  if (wrong.length > 0) throw invalid([...new Set(wrong)].slice(0, 10));
  return { dealVersion: body.dealVersion, apply, keep: [...seen] };
}

// 저장해 둔 결과를 다시 검사해 꺼낸다(결과가 없거나 꼴이 깨졌으면 null).
function storedResult(row) {
  if (!row || row.status !== "completed") return null;
  const stored = parseJson(row.result_json);
  const checked = stored ? validateContractResult(stored.result) : { ok: false };
  return checked.ok ? checked.result : null;
}

function asConfirmFields(error) {
  if (error instanceof WorkApiError && error.code === "VALIDATION_FAILED" && Array.isArray(error.details)) {
    return invalid([...new Set(error.details.map((name) => DEAL_TO_CONFIRM_FIELD[name] ?? name))]);
  }
  return error;
}

async function confirmGroup(ctx, groupId) {
  const { db, actor, requestId, now, randomUUID } = ctx;
  const input = parseConfirmBody(ctx.body);
  const rows = await readGroup(db, groupId);
  if (groupStatusOf(rows) !== "ready") throw jobConflict();
  const fileIdsJson = rows[0].input_file_ids;
  const fileIds = parseJson(fileIdsJson);
  if (!Array.isArray(fileIds) || fileIds.length === 0) throw notFound();
  const link = await db.prepare(CONFIRM_FILES_SQL).bind(fileIdsJson).first();
  if (!link || Number(link.n) !== fileIds.length || !link.lo || link.lo !== link.hi) throw notFound();
  const dealId = link.lo;
  const deal = await loadDeal(db, dealId);
  if (!deal) throw notFound();
  if (CLOSED_DEAL_STATUSES.includes(deal.status)) throw dealClosed();
  if (deal.version !== input.dealVersion) throw versionConflict();

  // 거래 종류에 맞지 않는 금액 칸은 apply·keep 어디에도 둘 수 없다(G12).
  const allowed = confirmFieldsFor(deal.deal_type);
  const offType = [...Object.keys(input.apply), ...input.keep].filter((field) => !allowed.includes(field));
  if (offType.length > 0) throw invalid(offType);
  // 행은 run_index 순서다(GROUP_SQL). 한 번 읽기 묶음은 결과 1개, 옛 두 번 읽기 묶음은 2개(결과가 없는 작업은 null).
  const results = rows.map(storedResult);
  if (results.every((result) => result === null)) throw jobConflict();
  const missing = missingDecisions(compareGroupResults(results, deal.deal_type), input.apply, input.keep);
  if (missing.length > 0) throw invalid(missing);

  // 새 거래 값(고른 칸만 바꿈).
  const next = { ...deal };
  for (const [field, column] of Object.entries(CONFIRM_COLUMNS)) {
    if (Object.hasOwn(input.apply, field)) next[column] = input.apply[field];
  }
  const middles = Object.hasOwn(input.apply, "middlePayments") ? input.apply.middlePayments : null;
  if (middles) next.middle_payment_on = middles[0] ?? null;
  let plan;
  try {
    assertDealConsistent(rowToDeal(next));
    // 중도금은 앞 차보다 빠르거나, 계약일보다 빠르거나, 잔금일보다 늦으면 안 된다(뒤 차는 거래 칸이 아니라 여기서만 본다).
    if (middles && middles.some((date, index) => (index > 0 && date < middles[index - 1]) || (next.contract_on && date < next.contract_on) || (next.balance_on && date > next.balance_on))) {
      throw invalid(["middlePayments"]);
    }
    plan = planDealSchedule(ctx, dealId, next);
  } catch (error) {
    throw asConfirmFields(error);
  }

  const at = iso(now);
  const alarms = JSON.stringify(DEFAULT_ALARM_TRIGGERS);
  // 제목은 다시 계산의 날짜 일정과 같은 꼴("2차 중도금(물건 표시)"), 금액은 넣지 않는다(캘린더 구독으로 나가므로).
  // 같은 차 수의 중도금 일정을 이미 완료로 표시했으면(사람이 고친 manual 포함) 그 차는 새로 넣지 않고 알린다(대장 결정 2026-11-23, 완료 기록은 그대로).
  const doneEvents = middles && middles.length > 1 ? (await loadDealEvents(db, dealId)).filter((event) => event.kind === "custom" && event.doneAt !== null) : [];
  const skippedMiddles = [];
  const aiEvents = [];
  (middles ?? []).slice(1).forEach((date, index) => {
    const label = `${index + 2}차 중도금`;
    if (doneEvents.some((event) => event.title.startsWith(label))) {
      skippedMiddles.push(label);
      return;
    }
    aiEvents.push({ id: randomUUID(), date, title: cleanSingleLine(next.property_label ? `${label}(${next.property_label})` : label, 80) });
  });
  const statements = [
    db.prepare(CONFIRM_GUARD_SQL).bind(dealId, input.dealVersion, groupId, fileIdsJson, fileIds.length),
    db.prepare(CONFIRM_DEAL_SQL).bind(next.contract_on, next.middle_payment_on, next.balance_on, next.price_won, next.deposit_won, next.monthly_rent_won, at, dealId, input.dealVersion),
    ...plan.statements,
  ];
  if (middles) {
    statements.push(db.prepare(AI_MIDDLE_DELETE_SQL).bind(dealId));
    for (const event of aiEvents) statements.push(db.prepare(AI_MIDDLE_INSERT_SQL).bind(event.id, dealId, event.date, event.title, alarms, at));
  }
  statements.push(
    db.prepare(CONFIRM_JOBS_SQL).bind(groupId, at),
    // reason은 고정 꼴(넣은 칸 수·계산한 일정 수)만. 날짜·금액·계약서 글·거래 제목은 넣지 않는다.
    auditStatement(db, { at, actorEmail: actor.email, action: "ai.confirm", targetType: "ai_job_group", targetId: groupId, requestId, outcome: "ok",
      reason: `kind=${AI_JOB_KIND};fields=${Object.keys(input.apply).length};events=${plan.planned.length + aiEvents.length}` }),
  );
  try {
    await runBatch(db, statements);
  } catch (error) {
    // guard가 되돌렸으면 그사이 바뀐 것을 알려 준다: 묶음 상태(취소·다른 확정) 409, 거래 없음·사본이 빠짐 404, 끝난 거래 409, 다른 화면이 거래를 고침 409.
    const latestRows = await db.prepare(GROUP_SQL).bind(groupId).all().then((result) => result.results ?? [], () => null);
    if (latestRows && latestRows.length > 0 && groupStatusOf(latestRows) !== "ready") throw jobConflict();
    const latest = await loadDeal(db, dealId);
    if (!latest) throw notFound();
    if (CLOSED_DEAL_STATUSES.includes(latest.status)) throw dealClosed();
    if (latest.version !== input.dealVersion) throw versionConflict();
    const latestLink = await db.prepare(CONFIRM_FILES_SQL).bind(fileIdsJson).first().catch(() => null);
    if (latestLink && (Number(latestLink.n) !== fileIds.length || latestLink.lo !== dealId || latestLink.hi !== dealId)) throw notFound();
    throw error;
  }
  const events = await loadDealEvents(db, dealId);
  const outcome = scheduleOutcome(plan.planned, plan.schedule, events);
  outcome.notices.push(...skippedMiddles.map((label) => `${label}은 이미 완료 표시돼 새로 넣지 않았습니다.`));
  return { data: { deal: dealView(await loadDeal(db, dealId)), events, ...outcome } };
}


// ── 경로 ──

// ctx: { db, env, actor, requestId, now, method, route, url, body, randomUUID, files, log }
// 경로가 /ai가 아니면 null을 돌려준다.
export async function routeWorkAi(ctx) {
  const { method, route } = ctx;
  if (!isWorkAiRoute(route)) return null;
  if (route === "/ai/estimate") {
    if (method !== "GET") throw methodNotAllowed("GET");
    return estimateCreate(ctx);
  }
  if (route === "/ai/jobs") {
    if (method === "GET") return listGroups(ctx);
    if (method !== "POST") throw methodNotAllowed("GET, POST");
    return createJobs(ctx);
  }
  const match = route.match(/^\/ai\/jobs\/([^/]+)(\/cancel|\/confirm)?$/u);
  if (match) {
    const [, groupId, action] = match;
    if (!action) {
      if (method !== "GET") throw methodNotAllowed("GET");
      return getGroup(ctx, groupId);
    }
    if (method !== "POST") throw methodNotAllowed("POST");
    return action === "/cancel" ? cancelGroup(ctx, groupId) : confirmGroup(ctx, groupId);
  }
  throw notFound();
}
