// Claude 부르기 예약(1분 예약 `* * * * *`). 계약서 AI 작업(단계 4, 설계서 14.5절)과 글 초안(P3, 22.11절)을 한 곳에서 맡는다.
// 2026-12-09 OpenAI에서 Claude로 옮기며 바뀌었다(사용자 결정 "1분 예약이 바로 부름"): 화면 요청은 한도를 예약하고 queued 행만 넣고,
// 이 예약이 행을 가져가(claim) Claude를 부른 뒤 결과를 D1에 적는다. 옛 글 초안 보조 조회(work-blog-cron.mjs)는 이 파일로 합쳤다.
// - 켜기 값은 표마다 따로 본다: 작업 행은 WORK_AI_ENABLED, 글 초안은 WORK_BLOG_ENABLED. 둘 다 정확히 "true"가 아니면 D1·외부 요청·로그 0.
// - 켜진 표마다 열린 행을 최대 10행 읽어 바깥 요청 없이 정리한다(기다리는 끝 30분·가져간 뒤 14분·옛 OpenAI 행, sweepJob·sweepDraft).
//   열린 행이 없으면 거기서 끝난다. 있을 때만 구조 번호를 한 번 읽는다.
// - 한 번 깰 때 최대 3행을 가져가고, 그중 계약서 작업은 1행까지다(사진 base64가 Worker 메모리 128MB를 넘지 않게, 날개-2 판단).
//   나머지를 오래된 글 초안으로 채운다. 3행은 차례로가 아니라 함께(Promise.allSettled) 부른다(12분 × 3이 예약 한 번의 벽시계 15분을 넘지 않게).
// - 가져가기는 조건부 UPDATE라 다음 분의 예약이나 다른 실행과 겹쳐도 같은 행을 두 번 부르지 않는다.
// - 03:00 정리(글 초안·휴지통·감사 기록)는 이 예약에서 하지 않는다(`*/10` 예약의 몫).
// - 모든 예외를 잡아 고정 코드만 남긴다. 한 표(작업 행·글 초안)를 읽다 난 예외는 그 표만 internal_error로 끝내고 다른 표는 계속한다. 로그에는 개수·코드만 넣고 요청·응답 본문·error.message는 넣지 않는다.
import { getWorkAiState } from "./work-ai-config.mjs";
import { OPEN_JOBS_SQL, QUEUED_JOBS_SQL, runContractJob, sweepJob } from "./work-ai-jobs.mjs";
import { WORK_SCHEMA_VERSION, readSchemaVersion } from "./work-api.mjs";
import { runBatch } from "./work-audit.mjs";
import { BLOG_POLL_LOOKBACK_MS, BLOG_POLL_MAX_ROWS, BLOG_WAIT_MAX_MS, OPEN_DRAFTS_SQL, QUEUED_DRAFTS_SQL, runBlogDraft, sweepDraft } from "./work-blog.mjs";
import { getBlogConfigState } from "./work-public-tools.mjs";
import { getWorkConfigState } from "./work-security.mjs";

export const AI_POLL_CRON = "* * * * *";
export const AI_POLL_MAX_ROWS = 10;
export const CLAUDE_RUNS_PER_WAKE = 3;
export const CONTRACT_RUNS_PER_WAKE = 1;
const AI_EVENT = "ai_poll_cron";
const BLOG_EVENT = "blog_poll_cron";

function defaultLog(entry) {
  try {
    (entry.level === "warn" ? console.warn : console.info)(JSON.stringify(entry));
  } catch {
    // 로그 장애는 무시한다.
  }
}

const iso = (ms) => new Date(ms).toISOString();

// 표 하나의 상태: "disabled"(켜기 값 없음) | "config"(켰는데 다른 설정이 빠짐) | "enabled".
function tableState(enabled, configured, event, code, nowMs, options, log) {
  if (!enabled) return "disabled";
  if (configured) return "enabled";
  // 1분마다 쌓이지 않게 매시 정각 차례에만 경고 1줄을 남긴다.
  const scheduledMs = Number.isFinite(options.scheduledTime) ? options.scheduledTime : nowMs;
  if (new Date(scheduledMs).getUTCMinutes() === 0) log({ event, level: "warn", code });
  return "config";
}

// 열린 행을 정리한다. 돌려주는 값: { changed, failed }
async function sweepRows(db, rows, sweep) {
  let changed = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const statements = sweep(row);
      if (statements.length > 0) {
        await runBatch(db, statements);
        changed += 1;
      }
    } catch {
      failed += 1;
    }
  }
  return { changed, failed };
}

// 부른 결과 세기. 실패로 닫힌 행은 failedRuns다(결과 칸 failed는 정리·실행 중 예외 수라 이름을 나눔).
const RUN_KEYS = { completed: "completed", failed: "failedRuns", unknown: "unknown", skipped: "skipped" };
const tally = (settled) => {
  const counts = { ran: 0, completed: 0, failedRuns: 0, unknown: 0, skipped: 0, errors: 0 };
  for (const item of settled) {
    if (item.status === "rejected") counts.errors += 1;
    else if (Object.hasOwn(RUN_KEYS, item.value)) {
      counts[RUN_KEYS[item.value]] += 1;
      if (item.value !== "skipped") counts.ran += 1;
    }
  }
  return counts;
};

async function runInner(env, options, log) {
  const db = options.db ?? env.WORK_DB;
  const nowMs = typeof options.now === "function" ? options.now() : Date.now();
  const files = options.files ?? env.WORK_FILES;
  const aiState = tableState(env?.WORK_AI_ENABLED === "true",
    getWorkConfigState(env, db) === "enabled" && getWorkAiState(env, files) === "enabled", AI_EVENT, "AI_CRON_CONFIG", nowMs, options, log);
  const blogState = tableState(env?.WORK_BLOG_ENABLED === "true", getBlogConfigState(env, db) === "enabled", BLOG_EVENT, "BLOG_CRON_CONFIG", nowMs, options, log);
  const ai = { outcome: aiState };
  const blog = { outcome: blogState };
  const lookback = iso(nowMs - BLOG_POLL_LOOKBACK_MS);

  // 표 하나를 읽다가 예외가 나도 다른 표는 계속한다(옛 두 예약을 따로 막아 두던 것과 같게). 그 표는 internal_error로 끝낸다.
  const sides = [[ai, AI_EVENT, "AI_CRON_INTERNAL"], [blog, BLOG_EVENT, "BLOG_CRON_INTERNAL"]];
  const fail = ([side, event, code]) => {
    for (const key of Object.keys(side)) delete side[key];
    Object.assign(side, { outcome: "internal_error", code });
    log({ event, level: "warn", code });
  };
  const readOr = async (sideInfo, read) => {
    try {
      return (await read()).results ?? [];
    } catch {
      fail(sideInfo);
      return [];
    }
  };
  let openJobs = [];
  let openDrafts = [];
  if (aiState === "enabled") {
    Object.assign(ai, { outcome: "idle", polled: 0 });
    openJobs = await readOr(sides[0], () => db.prepare(OPEN_JOBS_SQL).bind(AI_POLL_MAX_ROWS).all());
  }
  if (blogState === "enabled") {
    Object.assign(blog, { outcome: "idle", polled: 0 });
    openDrafts = await readOr(sides[1], () => db.prepare(OPEN_DRAFTS_SQL).bind(lookback, BLOG_POLL_MAX_ROWS).all());
  }
  if (openJobs.length === 0 && openDrafts.length === 0) return { ai, blog };

  // 구조 번호가 코드와 다르면(되돌린 배포 등) 업무 API와 같이 자료를 고치지 않는다.
  if ((await readSchemaVersion(db)) !== WORK_SCHEMA_VERSION) {
    if (openJobs.length > 0) {
      log({ event: AI_EVENT, level: "warn", code: "AI_CRON_SCHEMA" });
      ai.outcome = "schema";
    }
    if (openDrafts.length > 0) {
      log({ event: BLOG_EVENT, level: "warn", code: "BLOG_CRON_SCHEMA" });
      blog.outcome = "schema";
    }
    return { ai, blog };
  }

  const claudeFetch = options.claudeFetch ?? ((...args) => fetch(...args));
  const randomUUID = options.randomUUID ?? (() => crypto.randomUUID());
  const shared = { db, env, now: nowMs, claudeFetch, randomUUID, claudeTimeoutMs: options.claudeTimeoutMs };
  const aiContext = { ...shared, requestId: "cron", log, files };
  const blogContext = { ...shared, requestId: "cron", auditLog: log, blogNaverListings: options.naverListings };

  const aiSwept = await sweepRows(db, openJobs, (row) => sweepJob(aiContext, row));
  const blogSwept = await sweepRows(db, openDrafts, (row) => sweepDraft(blogContext, row));

  // 가져갈 행 고르기: 계약서 1행까지, 나머지는 글 초안.
  const queuedJobs = openJobs.length > 0
    ? await readOr(sides[0], () => db.prepare(QUEUED_JOBS_SQL).bind(iso(nowMs), CONTRACT_RUNS_PER_WAKE).all()) : [];
  const draftRoom = CLAUDE_RUNS_PER_WAKE - queuedJobs.length;
  const queuedDrafts = openDrafts.length > 0 && draftRoom > 0
    ? await readOr(sides[1], () => db.prepare(QUEUED_DRAFTS_SQL).bind(iso(nowMs - BLOG_WAIT_MAX_MS), draftRoom).all()) : [];

  // 함께 부른다. 한 행의 예외가 다른 행을 막지 않는다.
  const settled = await Promise.allSettled([
    ...queuedJobs.map((row) => runContractJob(aiContext, row)),
    ...queuedDrafts.map((row) => runBlogDraft(blogContext, row)),
  ]);
  const aiRuns = tally(settled.slice(0, queuedJobs.length));
  const blogRuns = tally(settled.slice(queuedJobs.length));

  if (openJobs.length > 0 && ai.outcome !== "internal_error") {
    Object.assign(ai, { outcome: "ok", polled: openJobs.length, changed: aiSwept.changed, ...aiRuns, failed: aiSwept.failed + aiRuns.errors });
    log({ event: AI_EVENT, polled: openJobs.length, changed: aiSwept.changed, failed: ai.failed, ran: aiRuns.ran });
  }
  if (openDrafts.length > 0 && blog.outcome !== "internal_error") {
    Object.assign(blog, { outcome: "ok", polled: openDrafts.length, changed: blogSwept.changed, ...blogRuns, failed: blogSwept.failed + blogRuns.errors });
    log({ event: BLOG_EVENT, polled: openDrafts.length, changed: blogSwept.changed, failed: blog.failed, ran: blogRuns.ran });
  }
  return { ai, blog };
}

// 1분 예약 1번. 예외는 밖으로 내보내지 않는다.
// 돌려주는 값: 계약서 작업 결과에 글 초안 결과를 blog로 붙인 것(글 초안이 꺼져 있으면 blog 없음). 둘 다 꺼져 있으면 { outcome: "disabled" }.
export async function runClaudeCron(env, options = {}) {
  if (env?.WORK_AI_ENABLED !== "true" && env?.WORK_BLOG_ENABLED !== "true") return { outcome: "disabled" };
  const log = options.log ?? defaultLog;
  let result;
  try {
    result = await runInner(env, options, log);
  } catch {
    log({ event: AI_EVENT, level: "warn", code: "AI_CRON_INTERNAL" });
    return { outcome: "internal_error", code: "AI_CRON_INTERNAL" };
  }
  return result.blog.outcome === "disabled" ? result.ai : { ...result.ai, blog: result.blog };
}
