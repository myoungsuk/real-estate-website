// 집 내놓기 접수함 공개 API(설계서 23.5·23.6절, Access 밖). 집주인은 로그인할 수 없으므로 포스터 코드(또는 예약 코드 site)만으로 연다.
// - GET  /api/intake/<코드>: 200 { ok, siteKey, complexSlug } 또는 404
// - POST /api/intake/<코드>: 201 { ok } 또는 400·403·413·415·429·503
// 형식 틀림·없는 코드·끈 포스터·꺼 둔 홈페이지 접수·켜기 값 없음·업무 도구 꺼짐·구조 번호 다름은 모두 바이트까지 같은 404다(캘린더 구독과 같은 방식).
// 응답에는 입력값·접수 ID·포스터 이름을 되돌려 주지 않는다. 로그에는 결과 코드·단계·포스터 ID만 남긴다(전화·이름·동·호수·소재지·말·IP·토큰·Origin 원문 없음).
// 공개 접수는 감사 기록을 쓰지 않는다(작업자가 없고 접수 행의 created_at이 기록이다, 23.13절).
import complexes from "../src/data/complexes.json" with { type: "json" };
import { intakeComplexSets, isIntakeCode, INTAKE_LIMITS, INTAKE_SITE_CODE, validateIntakeInput } from "../src/lib/work/intake-form.mjs";
import { parseAdminAllowedOrigins } from "./admin-security.mjs";
import { getWorkConfigState } from "./work-security.mjs";
import { koreaDate, maskResidentNumbers } from "./work-input.mjs";
import { WORK_SCHEMA_VERSION, readSchemaVersion } from "./work-api.mjs";
import { INTAKE_DAILY_LIMIT, scheduleIntakeMail } from "./work-intake.mjs";
import { sendIntakePush } from "./work-push.mjs";

export const INTAKE_PATH_PREFIX = "/api/intake/";
// Turnstile 공개 키(site key). 비밀이 아니다(IndexNow 키와 같음). 위젯을 만든 뒤 채운다(대장 설계 결정 2026-12-01, 23.11절).
// 비어 있으면 켜기 값이 있어도 503 INTAKE_CONFIG_MISSING이다(설정을 빠뜨린 것이라 알아야 함).
export const INTAKE_TURNSTILE_SITE_KEY = "0x4AAAAAAGa2PlS2Q-QT7PW4";
export const INTAKE_TURNSTILE_HOSTNAME = "leaderscityhappy.com";
export const INTAKE_TURNSTILE_ACTION = "intake";
export const INTAKE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const INTAKE_SITEVERIFY_TIMEOUT_MS = 3000;
export const INTAKE_BODY_MAX_BYTES = 8 * 1024;
const TOKEN_MAX = 2048;

const INTAKE_FIELDS = new Set([
  "phone", "ownerName", "dealKind", "complexSlug", "place", "dong", "ho", "tenure", "areaClass",
  "priceMan", "rentMan", "moveWhen", "callTime", "message", "noticeAck", "turnstileToken", "website",
]);
const COMPLEX_SETS = intakeComplexSets(complexes);

const INTAKE_HEADERS = Object.freeze({
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex",
  "Content-Type": "application/json; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
});
const NOT_FOUND_BODY = '{"ok":false,"error":{"code":"NOT_FOUND"}}';

const SQL = Object.freeze({
  siteEnabled: "SELECT value_json FROM settings WHERE key = 'intake_site_enabled'",
  posterByCode: "SELECT id, complex_slug FROM intake_posters WHERE code = ? AND active = 1",
  // 하루 상한은 지운 접수도 센다(created_at 기준, T2-273). 그래서 deleted_at 조건이 없다.
  countSince: "SELECT count(*) AS n FROM intakes WHERE created_at >= ?",
  // 세기와 넣기 사이에 다른 접수가 들어와도 30을 넘지 않게 batch 첫 문장에서 다시 센다(넘으면 json('guard')로 batch 전체를 되돌림).
  dailyGuard: "SELECT CASE WHEN (SELECT count(*) FROM intakes WHERE created_at >= ?) >= ? THEN json('guard') ELSE 1 END AS ok",
  insertIntake:
    "INSERT INTO intakes (id, poster_id, source, status, phone_digits, owner_name, deal_kind, complex_slug, place, dong, ho, tenure, area_class, "
    + "price_man, rent_man, move_when, call_time, message, notice_ack_at, created_at, updated_at) "
    + "VALUES (?, ?, ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  // batch 사이에 포스터가 꺼지면 0줄이어도 접수는 들어간다(받은 것을 버리지 않음, 23.6절 9).
  touchPoster: "UPDATE intake_posters SET received_count = received_count + 1, last_received_at = ? WHERE id = ? AND active = 1",
});

class IntakeError extends Error {
  constructor(status, code, { fields, step } = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.step = step;
  }
}

export function isIntakePath(pathname) {
  return typeof pathname === "string" && pathname.startsWith(INTAKE_PATH_PREFIX);
}

function json(status, body, extra = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { ...INTAKE_HEADERS, ...extra } });
}

// 404는 늘 이 응답 하나(바이트까지 같음, T2-249).
export function intakeNotFound() {
  return json(404, NOT_FOUND_BODY);
}

function errorResponse(error) {
  const body = { ok: false, error: { code: error.code } };
  if (Array.isArray(error.fields) && error.fields.length > 0) body.error.fields = error.fields;
  return json(error.status, body, error.status === 503 ? { "Retry-After": "60" } : {});
}

function logIntake(log, entry) {
  try {
    log({ event: "intake", ...entry });
  } catch {
    // Worker 로그 장애는 무시한다.
  }
}

function errorName(error) {
  return typeof error?.name === "string" ? error.name.slice(0, 40) : "Error";
}

function koreaDayStartIso(now) {
  return new Date(Date.parse(`${koreaDate(now)}T00:00:00+09:00`)).toISOString();
}

// 켜기: 켜기 값 둘(WORK_TOOLS_ENABLED·WORK_INTAKE_ENABLED)이 정확히 "true"이고 업무 설정이 갖춰져야 "enabled".
// 켰는데 Turnstile 비밀 키·속도 제한 바인딩·공개 키가 없으면 "config_missing"(503). D1은 읽지 않는다.
export function getIntakePublicState(env, siteKey = INTAKE_TURNSTILE_SITE_KEY) {
  if (env?.WORK_INTAKE_ENABLED !== "true") return "disabled";
  const work = getWorkConfigState(env);
  if (work === "disabled") return "disabled";
  if (work !== "enabled") return "config_missing";
  if (typeof env?.TURNSTILE_SECRET_KEY !== "string" || env.TURNSTILE_SECRET_KEY === "") return "config_missing";
  if (typeof env?.INTAKE_RATE?.limit !== "function") return "config_missing";
  if (typeof siteKey !== "string" || siteKey === "") return "config_missing";
  return "enabled";
}

// 코드 확인(첫 D1 읽기). 살아 있으면 { posterId, complexSlug }, 아니면 null(→ 404).
async function resolveCode(db, code) {
  const schemaVersion = await readSchemaVersion(db);
  if (schemaVersion !== WORK_SCHEMA_VERSION) return null;
  if (code === INTAKE_SITE_CODE) {
    const row = await db.prepare(SQL.siteEnabled).first();
    return row?.value_json === "true" ? { posterId: null, complexSlug: null } : null;
  }
  const poster = await db.prepare(SQL.posterByCode).bind(code).first();
  if (!poster) return null;
  // 단지 포스터인데 그 단지가 공개 목록에서 빠졌으면 미리 고르지 않는다(공개 화면이 고를 수 없는 단지를 보내지 않게).
  const complexSlug = typeof poster.complex_slug === "string" && COMPLEX_SETS.complexSlugs.includes(poster.complex_slug) ? poster.complex_slug : null;
  return { posterId: poster.id, complexSlug };
}

function isJsonContentType(value) {
  return String(value ?? "").split(";")[0].trim().toLowerCase() === "application/json";
}

// 본문을 스트림으로 읽어 상한을 넘으면 거기서 멈춘다(전부 읽지 않음, T2-254).
async function readLimitedJson(request, maxBytes) {
  const declared = request.headers.get("Content-Length");
  if (declared !== null && /^\d+$/u.test(declared.trim()) && Number(declared.trim()) > maxBytes) {
    throw new IntakeError(413, "PAYLOAD_TOO_LARGE", { step: "body" });
  }
  const chunks = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // 이미 닫힌 스트림은 무시한다.
        }
        throw new IntakeError(413, "PAYLOAD_TOO_LARGE", { step: "body" });
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let value;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new IntakeError(400, "VALIDATION_FAILED", { step: "body" });
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new IntakeError(400, "VALIDATION_FAILED", { step: "body" });
  // 허용 밖 칸이 있으면 400. 칸 이름은 보낸 쪽이 정한 글이라 되돌려 주지 않는다.
  if (Object.keys(value).some((key) => !INTAKE_FIELDS.has(key))) throw new IntakeError(400, "VALIDATION_FAILED", { step: "fields" });
  return value;
}

function isHoneypotFilled(value) {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim() !== "";
  return true;
}

// Turnstile 확인. 통과면 그대로 돌아오고, 실패는 400 INTAKE_CHECK_FAILED, 닿지 못함(3초·5xx·형식 틀림)은 503 INTAKE_CHECK_UNAVAILABLE.
// 비밀 키·토큰·IP는 로그에 남기지 않는다.
async function verifyTurnstile({ token, secret, remoteIp, idempotencyKey, fetcher, timeoutMs }) {
  if (typeof token !== "string" || token === "" || token.length > TOKEN_MAX) throw new IntakeError(400, "INTAKE_CHECK_FAILED", { step: "turnstile_token" });
  const payload = { secret, response: token, idempotency_key: idempotencyKey };
  if (remoteIp) payload.remoteip = remoteIp;
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new IntakeError(503, "INTAKE_CHECK_UNAVAILABLE", { step: "turnstile_timeout" }));
    }, timeoutMs);
  });
  let result;
  try {
    const response = await Promise.race([
      fetcher(INTAKE_SITEVERIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }),
      timeout,
    ]);
    if (!response?.ok) throw new IntakeError(503, "INTAKE_CHECK_UNAVAILABLE", { step: "turnstile_status" });
    result = await Promise.race([response.json(), timeout]);
  } catch (error) {
    if (error instanceof IntakeError) throw error;
    throw new IntakeError(503, "INTAKE_CHECK_UNAVAILABLE", { step: "turnstile_fetch" });
  } finally {
    clearTimeout(timer);
  }
  if (!result || typeof result !== "object") throw new IntakeError(503, "INTAKE_CHECK_UNAVAILABLE", { step: "turnstile_body" });
  const codes = Array.isArray(result["error-codes"]) ? result["error-codes"] : [];
  if (result.success !== true) {
    if (codes.includes("internal-error")) throw new IntakeError(503, "INTAKE_CHECK_UNAVAILABLE", { step: "turnstile_internal" });
    throw new IntakeError(400, "INTAKE_CHECK_FAILED", { step: "turnstile_failed" });
  }
  if (result.hostname !== INTAKE_TURNSTILE_HOSTNAME) throw new IntakeError(400, "INTAKE_CHECK_FAILED", { step: "turnstile_hostname" });
  if (result.action !== INTAKE_TURNSTILE_ACTION) throw new IntakeError(400, "INTAKE_CHECK_FAILED", { step: "turnstile_action" });
}

function maskedText(text, maximum) {
  return maskResidentNumbers(text).text.slice(0, maximum);
}

/**
 * GET·POST /api/intake/<코드>.
 * @param {Request} request
 * @param {object} env
 * @param {{ waitUntil?: (promise: Promise<unknown>) => void }} [ctx]
 * @param {{ now?: () => number, log?: (entry: object) => void, turnstileFetch?: typeof fetch, randomUUID?: () => string,
 *   siteKey?: string, turnstileTimeoutMs?: number, createMailMessage?: (from: string, to: string, raw: string) => unknown, pushFetch?: typeof fetch, pushPublicKey?: string }} [options] 시험만 넣는다(가짜 siteverify·고정 시각).
 */
export async function handleIntakeRequest(request, env, ctx, options = {}) {
  const method = request.method;
  if (method !== "GET" && method !== "POST") return json(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED" } }, { Allow: "GET, POST" });
  const now = typeof options.now === "function" ? options.now() : Date.now();
  const log = options.log ?? ((entry) => console.info(JSON.stringify(entry)));
  const siteKey = options.siteKey ?? INTAKE_TURNSTILE_SITE_KEY;
  const code = new URL(request.url).pathname.slice(INTAKE_PATH_PREFIX.length);

  // 1. 켜기·코드 형식. D1을 읽지 않는다.
  const state = getIntakePublicState(env, siteKey);
  if (state === "disabled" || !isIntakeCode(code)) return intakeNotFound();
  if (state !== "enabled") {
    logIntake(log, { outcome: "INTAKE_CONFIG_MISSING", step: "config" });
    return errorResponse(new IntakeError(503, "INTAKE_CONFIG_MISSING"));
  }
  const db = env.WORK_DB;

  if (method === "GET") {
    try {
      const target = await resolveCode(db, code);
      if (!target) return intakeNotFound();
      return json(200, { ok: true, siteKey, complexSlug: target.complexSlug });
    } catch (error) {
      logIntake(log, { outcome: "INTAKE_UNAVAILABLE", step: "code", errorName: errorName(error) });
      return errorResponse(new IntakeError(503, "INTAKE_UNAVAILABLE"));
    }
  }

  let posterId = null;
  try {
    // 2. 형식: Origin → Content-Type → 본문 8KB → JSON·허용 칸.
    let origins;
    try {
      origins = parseAdminAllowedOrigins(env.ADMIN_ALLOWED_ORIGINS);
    } catch {
      throw new IntakeError(503, "INTAKE_CONFIG_MISSING", { step: "origin_config" });
    }
    const origin = request.headers.get("Origin");
    if (!origin || !origins.has(origin)) throw new IntakeError(403, "ORIGIN_DENIED", { step: "origin" });
    if (!isJsonContentType(request.headers.get("Content-Type"))) throw new IntakeError(415, "UNSUPPORTED_MEDIA_TYPE", { step: "content_type" });
    const body = await readLimitedJson(request, INTAKE_BODY_MAX_BYTES);

    // 3. 숨은 칸: 정상과 같은 201, 저장·siteverify·하루 상한 세기 없음.
    if (isHoneypotFilled(body.website)) {
      logIntake(log, { outcome: "INTAKE_HONEYPOT", step: "honeypot" });
      return json(201, { ok: true });
    }

    // 4. 같은 IP 속도 제한. IP는 바인딩 열쇠로만 쓴다.
    const remoteIp = request.headers.get("CF-Connecting-IP") ?? "";
    let rate;
    try {
      rate = await env.INTAKE_RATE.limit({ key: `intake:${remoteIp || "unknown"}` });
    } catch (error) {
      logIntake(log, { outcome: "INTAKE_UNAVAILABLE", step: "rate", errorName: errorName(error) });
      throw new IntakeError(503, "INTAKE_UNAVAILABLE");
    }
    if (!rate?.success) throw new IntakeError(429, "INTAKE_RATE_LIMITED", { step: "rate" });

    // 5. 코드 확인(첫 D1 읽기). 6. 하루 전체 상한.
    let target;
    let todayCount;
    try {
      target = await resolveCode(db, code);
      if (target) todayCount = Number((await db.prepare(SQL.countSince).bind(koreaDayStartIso(now)).first())?.n ?? 0);
    } catch (error) {
      logIntake(log, { outcome: "INTAKE_UNAVAILABLE", step: "code", errorName: errorName(error) });
      throw new IntakeError(503, "INTAKE_UNAVAILABLE");
    }
    if (!target) return intakeNotFound();
    posterId = target.posterId;
    if (todayCount >= INTAKE_DAILY_LIMIT) throw new IntakeError(429, "INTAKE_DAILY_LIMIT", { step: "daily" });

    // 7. Turnstile.
    const randomUUID = options.randomUUID ?? (() => crypto.randomUUID());
    await verifyTurnstile({
      token: body.turnstileToken,
      secret: env.TURNSTILE_SECRET_KEY,
      remoteIp,
      idempotencyKey: randomUUID(),
      fetcher: options.turnstileFetch ?? ((...args) => fetch(...args)),
      timeoutMs: options.turnstileTimeoutMs ?? INTAKE_SITEVERIFY_TIMEOUT_MS,
    });

    // 8. 입력 검사(화면과 같은 순수 함수) → 주민등록번호 꼴 가림.
    const checked = validateIntakeInput(body, COMPLEX_SETS);
    if (!checked.ok) throw new IntakeError(400, checked.code, { fields: checked.fields, step: "input" });
    const value = checked.value;
    const at = new Date(now).toISOString();

    // 9. 저장: 하루 상한 다시 세기 + 접수 + 포스터 건수를 한 batch로.
    const dayStart = koreaDayStartIso(now);
    const statements = [
      db.prepare(SQL.dailyGuard).bind(dayStart, INTAKE_DAILY_LIMIT),
      db.prepare(SQL.insertIntake).bind(
        randomUUID(), posterId, posterId === null ? "site" : "poster", value.phone,
        maskedText(value.ownerName, INTAKE_LIMITS.ownerName), value.dealKind, value.complexSlug,
        maskedText(value.place, INTAKE_LIMITS.place), value.dong, value.ho, value.tenure, value.areaClass,
        value.priceMan, value.rentMan, value.moveWhen, value.callTime, maskedText(value.message, INTAKE_LIMITS.message),
        at, at, at,
      ),
    ];
    if (posterId !== null) statements.push(db.prepare(SQL.touchPoster).bind(at, posterId));
    try {
      await db.batch(statements);
    } catch (error) {
      // guard가 막았는지 다시 세어 가린다(다시 세기도 실패하면 503).
      const raced = await db.prepare(SQL.countSince).bind(dayStart).first().then((row) => Number(row?.n ?? 0) >= INTAKE_DAILY_LIMIT, () => false);
      if (raced) throw new IntakeError(429, "INTAKE_DAILY_LIMIT", { step: "daily" });
      logIntake(log, { outcome: "INTAKE_UNAVAILABLE", step: "save", posterId, errorName: errorName(error) });
      throw new IntakeError(503, "INTAKE_UNAVAILABLE");
    }
    logIntake(log, { outcome: "saved", step: "save", posterId });

    // 알림 메일은 응답을 늦추지 않게 뒤에서 보낸다. 실패해도 접수 응답은 그대로다.
    // createMailMessage: 시험만 넣는다(운영은 cloudflare:email의 EmailMessage).
    const mail = scheduleIntakeMail({ env, db, now, log, createMessage: options.createMailMessage });
    if (typeof ctx?.waitUntil === "function") ctx.waitUntil(mail);
    else await mail;
    // 휴대폰 푸시 알림(내용 없는 Web Push, work-push.mjs)도 같은 방식으로 뒤에서 보낸다. pushFetch: 시험만 넣는다.
    const push = sendIntakePush({ env, db, now, log, fetcher: options.pushFetch, publicKey: options.pushPublicKey });
    if (typeof ctx?.waitUntil === "function") ctx.waitUntil(push);
    else await push;
    return json(201, { ok: true });
  } catch (error) {
    if (error instanceof IntakeError) {
      if (error.step) logIntake(log, { outcome: error.code, step: error.step, ...(posterId ? { posterId } : {}) });
      return errorResponse(error);
    }
    logIntake(log, { outcome: "INTAKE_UNAVAILABLE", step: "unknown", errorName: errorName(error) });
    return errorResponse(new IntakeError(503, "INTAKE_UNAVAILABLE"));
  }
}
