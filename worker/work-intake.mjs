// 집 내놓기 접수함 관리 API(설계서 23.7 ~ 23.10절, Access 안, /api/admin/v1/work/intake…). 모든 SQL은 준비된 문장(고정 문자열 + bind)만 쓴다.
// - work-api.mjs가 Access·업무 CSRF·구조 번호를 먼저 보고, WORK_INTAKE_ENABLED가 없으면 D1을 부르기 전에 503 INTAKE_DISABLED로 끝낸다.
// - 지운 접수는 공용 휴지통 표로 옮기지 않고 그 행에 deleted_at·purge_after·deleted_reason을 찍는다(23.4절 안 B).
//   그래서 살아 있는 접수를 읽는 조건은 아래 상수 ALIVE 하나에서만 온다(T2-273 정적 검사). 휴지통 목록·되살리기·영구 삭제만 DELETED를 쓴다.
// - 호수(ho)는 보기 응답과 손님으로 옮길 때의 글에만 싣는다. 목록·감사·로그·메일·거래 제목에는 넣지 않는다(목록은 hasHo만).
// - 이름·전화·소재지·동·호수·하실 말씀·포스터 이름은 감사 reason·로그에 넣지 않는다(8.8절).
// - 03:00 Cron 90일 정리(expireIntakes), 대시보드 칸(loadIntakeDashboard), 알림 메일(scheduleIntakeMail)도 이 파일에 둔다.
import complexes from "../src/data/complexes.json" with { type: "json" };
import { INTAKE_CODE_ALPHABET, INTAKE_CODE_LENGTH, INTAKE_DEAL_KINDS, hasUnitNumber, intakeComplexSets, intakeNeedsText } from "../src/lib/work/intake-form.mjs";
import { cleanSingleLine } from "../src/lib/work/work-format.mjs";
import { WorkApiError } from "./work-security.mjs";
import { auditStatement, changesOf, loadThenAudit, runBatch } from "./work-audit.mjs";
import { addOneYear, decodeCursor, encodeCursor, invalid, isUuid, koreaDate, maskResidentNumbers, parseConfirmation, parseDealCreate, parseLimit } from "./work-input.mjs";
import { all, auditBase, methodNotAllowed, notFound } from "./work-customers.mjs";
import { dealCreateStatements } from "./work-deals.mjs";
import { TRASH_CRON_ACTOR, trashDaysLeft } from "./work-trash.mjs";

export const INTAKE_PUBLIC_ORIGIN = "https://leaderscityhappy.com";
export const INTAKE_POSTER_MAX = 30;
export const INTAKE_POSTER_LABEL_MAX = 30;
export const INTAKE_KEEP_DAYS = 90;
export const INTAKE_TRASH_DAYS = 7;
// 한국 날짜 하루에 받는 접수 전체 상한(포스터·홈페이지 합쳐, 지운 접수도 셈). 사용자 결정 14:08:07 "30건".
export const INTAKE_DAILY_LIMIT = 30;
export const INTAKE_EXPIRE_PER_ROUND = 100;
export const INTAKE_EXPIRE_MAX_ROUNDS = 10;
export const INTAKE_SAME_CUSTOMERS_MAX = 5;
export const INTAKE_STATUSES = Object.freeze(["new", "contacted", "held", "moved"]);
// 사람이 바꿀 수 있는 상태('moved'는 옮기기 API만).
const EDITABLE_STATUSES = Object.freeze(["new", "contacted", "held"]);
// 알림 메일(23.10절): 10분에 1통, 한국 날짜 하루 20통까지. 받는 곳은 바인딩의 destination_address(대표 이메일, 확정 공개 정보) 하나뿐이다.
export const INTAKE_MAIL_GAP_MS = 10 * 60 * 1000;
export const INTAKE_MAIL_DAILY_MAX = 20;
export const INTAKE_MAIL_FROM = "notice@leaderscityhappy.com";
export const INTAKE_MAIL_TO = "packjinok123@gmail.com";
export const INTAKE_MAIL_SUBJECT = "[행복한부동산] 새 매물 접수가 있습니다";

const DAY_MS = 24 * 60 * 60 * 1000;
const COMPLEX_SETS = intakeComplexSets(complexes);
const COMPLEX_NAMES = new Map((Array.isArray(complexes) ? complexes : []).map((complex) => [complex.slug, complex.name]));

// 살아 있는 접수 조건(이 파일의 한 곳, T2-273). 지운 접수 조건은 DELETED.
const ALIVE = "deleted_at IS NULL";
const DELETED = "deleted_at IS NOT NULL";

const POSTER_COLUMNS = "id, label, code, active, complex_slug, tear_strips, mgmt_stamp, received_count, last_received_at, code_changed_at, version, created_at, updated_at";
const INTAKE_COLUMNS =
  "i.id, i.poster_id, i.source, i.status, i.phone_digits, i.owner_name, i.deal_kind, i.complex_slug, i.place, i.dong, i.ho, i.tenure, i.area_class,"
  + " i.price_man, i.rent_man, i.move_when, i.call_time, i.message, i.notice_ack_at, i.customer_id, i.created_at, i.updated_at, i.version, p.label AS poster_label";
// 목록 줄: 호수 대신 hasHo, 전화는 끝 4자리, 소재지는 앞 20자.
const LIST_COLUMNS =
  "i.id, i.poster_id, i.source, i.status, substr(i.phone_digits, -4) AS phone_last4, i.owner_name, i.deal_kind, i.complex_slug, substr(i.place, 1, 20) AS place,"
  + " i.dong, (i.ho <> '') AS has_ho, i.tenure, i.area_class, i.price_man, i.rent_man, i.move_when, i.call_time, i.customer_id, i.created_at, i.version,"
  + " p.label AS poster_label";
const SETTING_SITE = "intake_site_enabled";
const SETTING_MAIL = "intake_mail_last_at";

const SQL = Object.freeze({
  posters: "SELECT " + POSTER_COLUMNS + " FROM intake_posters ORDER BY created_at, id",
  posterById: "SELECT " + POSTER_COLUMNS + " FROM intake_posters WHERE id = ?",
  posterCount: "SELECT count(*) AS n FROM intake_posters",
  siteSetting: "SELECT value_json FROM settings WHERE key = '" + SETTING_SITE + "'",
  // 홈페이지 접수 건수는 source='site' 행을 센다(지운 접수도 영구 삭제 전까지는 셈, 포스터 received_count가 지워도 줄지 않는 것과 맞춤).
  siteStats: "SELECT count(*) AS n, max(created_at) AS last_at FROM intakes WHERE source = 'site'",
  siteUpdate: "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = '" + SETTING_SITE + "'",
  // batch 첫 문장(guard): 조건이 깨졌으면 json('guard')(잘못된 JSON)로 batch 전체를 되돌린다(설계서 8.5절).
  posterLimitGuard: "SELECT CASE WHEN (SELECT count(*) FROM intake_posters) >= ? THEN json('guard') ELSE 1 END AS ok",
  posterVersionGuard: "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM intake_posters WHERE id = ? AND version = ?) THEN json('guard') ELSE 1 END AS ok",
  posterInsert:
    "INSERT INTO intake_posters (id, label, code, active, complex_slug, tear_strips, mgmt_stamp, received_count, last_received_at, code_changed_at, version, created_at, updated_at)"
    + " VALUES (?, ?, ?, 1, ?, ?, ?, 0, NULL, NULL, 1, ?, ?)",
  posterUpdate:
    "UPDATE intake_posters SET label = ?, active = ?, complex_slug = ?, tear_strips = ?, mgmt_stamp = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
  posterRotate: "UPDATE intake_posters SET code = ?, code_changed_at = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
  // 지우면 그 포스터의 접수는 0012의 외래 키(ON DELETE SET NULL)로 poster_id가 NULL이 된다(source는 'poster' 그대로 → '지운 포스터').
  posterDelete: "DELETE FROM intake_posters WHERE id = ? AND version = ?",

  intakeById: "SELECT " + INTAKE_COLUMNS + " FROM intakes i LEFT JOIN intake_posters p ON p.id = i.poster_id WHERE i.id = ? AND i." + ALIVE,
  deletedById: "SELECT id, owner_name, created_at, deleted_at, purge_after, deleted_reason FROM intakes WHERE id = ? AND " + DELETED,
  // 목록: 받은 때 최근 순·id 내림차순. 커서는 (받은 때, id). ? 순서: 상태, 상태, 커서 시각 ×3, 커서 id, limit.
  list:
    "SELECT " + LIST_COLUMNS + " FROM intakes i LEFT JOIN intake_posters p ON p.id = i.poster_id WHERE i." + ALIVE
    + " AND (? IS NULL OR i.status = ?) AND (? IS NULL OR i.created_at < ? OR (i.created_at = ? AND i.id < ?)) ORDER BY i.created_at DESC, i.id DESC LIMIT ?",
  counts: "SELECT status, count(*) AS n FROM intakes WHERE " + ALIVE + " GROUP BY status",
  spamMonth: "SELECT count FROM intake_spam_months WHERE month = ?",
  sameCustomers: "SELECT id, display_name FROM customers WHERE phone_digits = ? ORDER BY updated_at DESC, id LIMIT ?",
  intakeGuard:
    "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM intakes WHERE id = ? AND version = ? AND " + ALIVE + " AND status <> 'moved') THEN json('guard') ELSE 1 END AS ok",
  aliveGuard: "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM intakes WHERE id = ? AND version = ? AND " + ALIVE + ") THEN json('guard') ELSE 1 END AS ok",
  statusUpdate: "UPDATE intakes SET status = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND " + ALIVE + " AND status <> 'moved'",
  // 휴지통으로(사람이 누른 지우기·장난 접수). purge_after = 지금 + 7일.
  trashOne:
    "UPDATE intakes SET deleted_at = ?, purge_after = ?, deleted_reason = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND " + ALIVE,
  spamUpsert: "INSERT INTO intake_spam_months (month, count) VALUES (?, 1) ON CONFLICT(month) DO UPDATE SET count = count + 1",
  spamDecrement: "UPDATE intake_spam_months SET count = max(count - 1, 0) WHERE month = ?",
  deletedGuard: "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM intakes WHERE id = ? AND deleted_at = ?) THEN json('guard') ELSE 1 END AS ok",
  restoreOne:
    "UPDATE intakes SET deleted_at = NULL, purge_after = NULL, deleted_reason = NULL, version = version + 1, updated_at = ? WHERE id = ? AND deleted_at = ?",
  purgeOne: "DELETE FROM intakes WHERE id = ? AND deleted_at = ?",
  // 휴지통 목록: 지운 때 최근 순. ? 순서: 커서 시각 ×3, 커서 id, limit.
  trashList:
    "SELECT id, owner_name, created_at, deleted_at, purge_after, deleted_reason FROM intakes WHERE " + DELETED
    + " AND (? IS NULL OR deleted_at < ? OR (deleted_at = ? AND id < ?)) ORDER BY deleted_at DESC, id DESC LIMIT ?",

  // 손님으로 옮기기(23.8절). 손님·메모·거래·당사자 넣기 + 접수 개인 칸 비우기를 한 batch로.
  customerExists: "SELECT id FROM customers WHERE id = ?",
  moveGuard:
    "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM intakes WHERE id = ? AND version = ? AND " + ALIVE + " AND status <> 'moved')"
    + " OR (? IS NOT NULL AND NOT EXISTS (SELECT 1 FROM customers WHERE id = ?)) THEN json('guard') ELSE 1 END AS ok",
  customerInsert:
    "INSERT INTO customers (id, display_name, phone_digits, needs, status, last_contact_on, retention_until, version, created_at, updated_at)"
    + " VALUES (?, ?, ?, ?, 'consulting', ?, ?, 1, ?, ?)",
  noteInsert:
    "INSERT INTO notes (id, customer_id, deal_id, body, source, file_id, version, created_at, updated_at, title, blocks_json, folder_id, starred, tags)"
    + " VALUES (?, ?, NULL, ?, 'manual', NULL, 1, ?, ?, ?, NULL, NULL, 0, '[]')",
  moveIntake:
    "UPDATE intakes SET status = 'moved', customer_id = ?, phone_digits = NULL, owner_name = '', place = '', dong = '', ho = '', price_man = NULL, rent_man = NULL,"
    + " message = '', version = version + 1, updated_at = ? WHERE id = ? AND version = ? AND " + ALIVE + " AND status <> 'moved'",

  // 03:00 Cron(23.9절). ? 순서는 문장마다 적는다.
  // 대상 1: 90일 지난 new·contacted·held → 휴지통(expired). ? = 기준 시각, limit
  expirePick:
    "SELECT id FROM intakes WHERE " + ALIVE + " AND status IN ('new','contacted','held') AND created_at < ? ORDER BY created_at, id LIMIT ?",
  // ? = 지금, 작업자, 요청 id, 고른 id 목록(JSON), 기준 시각
  expireAudit:
    "INSERT INTO audit_events (at, actor_email, action, target_type, target_id, request_id, outcome, reason)"
    + " SELECT ?1, ?2, 'intake.expire', 'intake', id, ?3, 'ok', NULL FROM intakes WHERE id IN (SELECT value FROM json_each(?4)) AND " + ALIVE
    + " AND status IN ('new','contacted','held') AND created_at < ?5",
  // ? = 지금, 지금 + 7일, 고른 id 목록, 기준 시각
  expireUpdate:
    "UPDATE intakes SET deleted_at = ?1, purge_after = ?2, deleted_reason = 'expired', version = version + 1, updated_at = ?1"
    + " WHERE id IN (SELECT value FROM json_each(?3)) AND " + ALIVE + " AND status IN ('new','contacted','held') AND created_at < ?4",
  // 대상 2: 90일 지난 moved(개인 칸이 이미 비어 있음) → 바로 지움(감사 없음). ? = 기준 시각, limit
  expireMoved:
    "DELETE FROM intakes WHERE id IN (SELECT id FROM intakes WHERE " + ALIVE + " AND status = 'moved' AND created_at < ?1 ORDER BY created_at, id LIMIT ?2)",
  // 대상 3: purge_after가 지난 지운 접수 → 영구 삭제. ? = 지금, limit
  purgePick: "SELECT id FROM intakes WHERE " + DELETED + " AND purge_after <= ? ORDER BY purge_after, id LIMIT ?",
  // ? = 지금, 작업자, 요청 id, 고른 id 목록
  purgeAudit:
    "INSERT INTO audit_events (at, actor_email, action, target_type, target_id, request_id, outcome, reason)"
    + " SELECT ?1, ?2, 'intake.purge', 'intake', id, ?3, 'ok', deleted_reason FROM intakes WHERE id IN (SELECT value FROM json_each(?4)) AND " + DELETED + " AND purge_after <= ?1",
  purgeDelete: "DELETE FROM intakes WHERE id IN (SELECT value FROM json_each(?2)) AND " + DELETED + " AND purge_after <= ?1",
  expireLeft:
    "SELECT 1 AS ok FROM intakes WHERE (" + ALIVE + " AND created_at < ?1) OR (" + DELETED + " AND purge_after <= ?2) LIMIT 1",

  // 대시보드(23.10절): 확인하지 않은 새 접수 수·가장 오래된 것, 오늘 받은 수(지운 접수도 셈 — 공개 API의 하루 상한과 같은 셈).
  dashboardNew: "SELECT count(*) AS n, min(created_at) AS oldest FROM intakes WHERE status = 'new' AND " + ALIVE,
  countSince: "SELECT count(*) AS n FROM intakes WHERE created_at >= ?",

  mailState: "SELECT value_json FROM settings WHERE key = '" + SETTING_MAIL + "'",
  mailClaim: "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = '" + SETTING_MAIL + "' AND value_json = ?",
});

export function isIntakeEnabled(env) {
  return env?.WORK_INTAKE_ENABLED === "true";
}

export function isIntakeRoute(route) {
  return route === "/intake" || route.startsWith("/intake/");
}

// 포스터 코드: 31자(헷갈리는 0·1·i·l·o 뺌) 중 10자. 248(= 31 × 8) 이상인 바이트는 버려 글자마다 같은 확률이 되게 한다.
export function createIntakeCode(randomBytes = (length) => crypto.getRandomValues(new Uint8Array(length))) {
  let code = "";
  while (code.length < INTAKE_CODE_LENGTH) {
    for (const byte of randomBytes(INTAKE_CODE_LENGTH * 2)) {
      if (byte >= 248) continue;
      code += INTAKE_CODE_ALPHABET[byte % INTAKE_CODE_ALPHABET.length];
      if (code.length === INTAKE_CODE_LENGTH) break;
    }
  }
  return code;
}

export function intakePosterUrl(code) {
  return `${INTAKE_PUBLIC_ORIGIN}/sell/?p=${code}`;
}

const iso = (ms) => new Date(ms).toISOString();
const bool = (value) => value === 1 || value === true;

function versionConflict() {
  return new WorkApiError("VERSION_CONFLICT", "다른 화면에서 먼저 고쳤습니다. 다시 불러온 뒤 고쳐 주세요.", 409);
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function rejectUnknown(body, allowed) {
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) throw invalid(unknown.slice(0, 5));
}

function readVersion(value, key = "version") {
  if (!Number.isSafeInteger(value) || value < 1) throw invalid([key]);
  return value;
}

function readQueryVersion(url) {
  const text = url.searchParams.get("version") ?? "";
  if (!/^\d{1,9}$/u.test(text)) throw invalid(["version"]);
  return readVersion(Number(text));
}

function readBoolean(body, key, fallback) {
  if (!(key in body) || body[key] === undefined) {
    if (fallback === undefined) throw invalid([key]);
    return fallback;
  }
  if (typeof body[key] !== "boolean") throw invalid([key]);
  return body[key];
}

function readComplexSlug(body) {
  if (!("complexSlug" in body) || body.complexSlug === undefined || body.complexSlug === null || body.complexSlug === "") return null;
  if (typeof body.complexSlug !== "string" || !COMPLEX_SETS.complexSlugs.includes(body.complexSlug)) throw invalid(["complexSlug"]);
  return body.complexSlug;
}

function readLabel(body, { required }) {
  if (!("label" in body) || body.label === undefined) {
    if (required) throw invalid(["label"]);
    return undefined;
  }
  if (typeof body.label !== "string" || /[\r\n]/u.test(body.label)) throw invalid(["label"]);
  const label = cleanSingleLine(body.label, Infinity);
  if (label.length < 1 || label.length > INTAKE_POSTER_LABEL_MAX) throw invalid(["label"]);
  return label;
}

function rejectBody(body) {
  if (body && Object.keys(body).length > 0) throw invalid(Object.keys(body).slice(0, 5));
}

// 받은 날 + 90일까지 남은 날(한국 날짜, 0 아래로 내려가지 않음).
export function intakeDaysLeft(createdAt, nowMs) {
  return trashDaysLeft(iso(Date.parse(createdAt) + INTAKE_KEEP_DAYS * DAY_MS), nowMs);
}

function koreaMonth(ms) {
  return koreaDate(ms).slice(0, 7);
}

// "12월 1일" / "12월 1일 14:03"(한국 시각).
function koreaDayLabel(isoText, { time = false } = {}) {
  const kst = new Date(Date.parse(isoText) + 9 * 60 * 60 * 1000);
  const day = `${kst.getUTCMonth() + 1}월 ${kst.getUTCDate()}일`;
  if (!time) return day;
  return `${day} ${String(kst.getUTCHours()).padStart(2, "0")}:${String(kst.getUTCMinutes()).padStart(2, "0")}`;
}

function posterView(row) {
  return {
    id: row.id,
    label: row.label,
    url: intakePosterUrl(row.code),
    active: bool(row.active),
    complexSlug: row.complex_slug,
    tearStrips: bool(row.tear_strips),
    mgmtStamp: bool(row.mgmt_stamp),
    receivedCount: row.received_count,
    lastReceivedAt: row.last_received_at,
    codeChangedAt: row.code_changed_at,
    version: row.version,
  };
}

function listItemView(row, nowMs) {
  return {
    id: row.id,
    status: row.status,
    source: row.source,
    posterId: row.poster_id,
    posterLabel: row.poster_label ?? null,
    ownerName: row.owner_name,
    phoneLast4: row.phone_last4 ?? "",
    dealKind: row.deal_kind,
    complexSlug: row.complex_slug,
    place: row.place,
    dong: row.dong,
    hasHo: bool(row.has_ho),
    tenure: row.tenure,
    areaClass: row.area_class,
    priceMan: row.price_man,
    rentMan: row.rent_man,
    moveWhen: row.move_when,
    callTime: row.call_time,
    customerId: row.customer_id,
    createdAt: row.created_at,
    daysLeft: intakeDaysLeft(row.created_at, nowMs),
    version: row.version,
  };
}

function intakeView(row, nowMs) {
  return {
    id: row.id,
    status: row.status,
    source: row.source,
    posterId: row.poster_id,
    posterLabel: row.poster_label ?? null,
    phoneDigits: row.phone_digits,
    ownerName: row.owner_name,
    dealKind: row.deal_kind,
    complexSlug: row.complex_slug,
    place: row.place,
    dong: row.dong,
    ho: row.ho,
    tenure: row.tenure,
    areaClass: row.area_class,
    priceMan: row.price_man,
    rentMan: row.rent_man,
    moveWhen: row.move_when,
    callTime: row.call_time,
    message: row.message,
    noticeAckAt: row.notice_ack_at,
    customerId: row.customer_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    daysLeft: intakeDaysLeft(row.created_at, nowMs),
    version: row.version,
  };
}

async function loadIntake(db, id) {
  return (await db.prepare(SQL.intakeById).bind(id).first()) ?? null;
}

async function loadDeleted(db, id) {
  return (await db.prepare(SQL.deletedById).bind(id).first()) ?? null;
}

async function loadPoster(db, id) {
  return (await db.prepare(SQL.posterById).bind(id).first()) ?? null;
}

async function siteView(db) {
  const setting = await db.prepare(SQL.siteSetting).first();
  const stats = await db.prepare(SQL.siteStats).first();
  return { enabled: setting?.value_json === "true", receivedCount: Number(stats?.n ?? 0), lastReceivedAt: stats?.last_at ?? null };
}

// 실패한 batch가 guard 때문이면 409, 대상이 사라졌으면 404, 그 밖이면 저장소 오류 그대로.
async function explainPosterFailure(db, id, version, error) {
  const latest = await loadPoster(db, id);
  if (!latest) throw notFound();
  if (latest.version !== version) throw versionConflict();
  throw error;
}

async function explainIntakeFailure(db, id, version, error) {
  const latest = await loadIntake(db, id);
  if (!latest) throw notFound();
  if (latest.version !== version) throw versionConflict();
  throw error;
}

// ── 포스터 ──────────────────────────────────────────────

async function listPosters(ctx) {
  const rows = await all(ctx.db.prepare(SQL.posters));
  return { data: { items: rows.map(posterView), site: await siteView(ctx.db) } };
}

async function createPoster(ctx) {
  const body = ctx.body;
  if (!isPlainObject(body)) throw invalid(["body"]);
  rejectUnknown(body, ["label", "complexSlug", "tearStrips", "mgmtStamp"]);
  const label = readLabel(body, { required: true });
  const complexSlug = readComplexSlug(body);
  const tearStrips = readBoolean(body, "tearStrips", true);
  const mgmtStamp = readBoolean(body, "mgmtStamp", false);
  const count = Number((await ctx.db.prepare(SQL.posterCount).first())?.n ?? 0);
  if (count >= INTAKE_POSTER_MAX) throw new WorkApiError("POSTER_LIMIT_REACHED", `포스터는 ${INTAKE_POSTER_MAX}개까지 만들 수 있습니다.`, 409);
  const id = ctx.randomUUID();
  const at = iso(ctx.now);
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.posterLimitGuard).bind(INTAKE_POSTER_MAX),
      ctx.db.prepare(SQL.posterInsert).bind(id, label, createIntakeCode(ctx.randomBytes), complexSlug, tearStrips ? 1 : 0, mgmtStamp ? 1 : 0, at, at),
      auditStatement(ctx.db, { ...auditBase(ctx, "poster.create", { targetType: "intake_poster", targetId: id }), outcome: "ok" }),
    ]);
  } catch (error) {
    if (Number((await ctx.db.prepare(SQL.posterCount).first())?.n ?? 0) >= INTAKE_POSTER_MAX) {
      throw new WorkApiError("POSTER_LIMIT_REACHED", `포스터는 ${INTAKE_POSTER_MAX}개까지 만들 수 있습니다.`, 409);
    }
    throw error;
  }
  return { status: 201, data: { poster: posterView(await loadPoster(ctx.db, id)) } };
}

async function updatePoster(ctx, id) {
  const body = ctx.body;
  if (!isPlainObject(body)) throw invalid(["body"]);
  rejectUnknown(body, ["version", "label", "active", "complexSlug", "tearStrips", "mgmtStamp"]);
  const version = readVersion(body.version);
  const changes = {};
  const label = readLabel(body, { required: false });
  if (label !== undefined) changes.label = label;
  if ("active" in body && body.active !== undefined) changes.active = readBoolean(body, "active");
  if ("complexSlug" in body && body.complexSlug !== undefined) changes.complexSlug = readComplexSlug(body);
  if ("tearStrips" in body && body.tearStrips !== undefined) changes.tearStrips = readBoolean(body, "tearStrips");
  if ("mgmtStamp" in body && body.mgmtStamp !== undefined) changes.mgmtStamp = readBoolean(body, "mgmtStamp");
  if (Object.keys(changes).length === 0) throw invalid(["body"]);
  const current = await loadPoster(ctx.db, id);
  if (!current) throw notFound();
  if (current.version !== version) throw versionConflict();
  const merged = {
    label: changes.label ?? current.label,
    active: "active" in changes ? changes.active : bool(current.active),
    complexSlug: "complexSlug" in changes ? changes.complexSlug : current.complex_slug,
    tearStrips: "tearStrips" in changes ? changes.tearStrips : bool(current.tear_strips),
    mgmtStamp: "mgmtStamp" in changes ? changes.mgmtStamp : bool(current.mgmt_stamp),
  };
  const at = iso(ctx.now);
  // 감사 reason: 바뀐 칸 이름만(이름 글은 넣지 않음). 켜고 끈 것은 값까지(active=0·1).
  const reason = Object.keys(changes).map((key) => (key === "active" ? `active=${changes.active ? 1 : 0}` : key)).join(" ");
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.posterVersionGuard).bind(id, version),
      ctx.db.prepare(SQL.posterUpdate).bind(merged.label, merged.active ? 1 : 0, merged.complexSlug, merged.tearStrips ? 1 : 0, merged.mgmtStamp ? 1 : 0, at, id, version),
      auditStatement(ctx.db, { ...auditBase(ctx, "poster.update", { targetType: "intake_poster", targetId: id, reason }), outcome: "ok" }),
    ]);
  } catch (error) {
    await explainPosterFailure(ctx.db, id, version, error);
  }
  return { data: { poster: posterView(await loadPoster(ctx.db, id)) } };
}

async function rotatePoster(ctx, id) {
  const body = ctx.body;
  if (!isPlainObject(body)) throw invalid(["body"]);
  rejectUnknown(body, ["version"]);
  const version = readVersion(body.version);
  const current = await loadPoster(ctx.db, id);
  if (!current) throw notFound();
  if (current.version !== version) throw versionConflict();
  const at = iso(ctx.now);
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.posterVersionGuard).bind(id, version),
      ctx.db.prepare(SQL.posterRotate).bind(createIntakeCode(ctx.randomBytes), at, at, id, version),
      auditStatement(ctx.db, { ...auditBase(ctx, "poster.rotate", { targetType: "intake_poster", targetId: id }), outcome: "ok" }),
    ]);
  } catch (error) {
    await explainPosterFailure(ctx.db, id, version, error);
  }
  return { data: { poster: posterView(await loadPoster(ctx.db, id)) } };
}

async function deletePoster(ctx, id) {
  rejectBody(ctx.body);
  const version = readQueryVersion(ctx.url);
  const current = await loadPoster(ctx.db, id);
  if (!current) throw notFound();
  if (current.version !== version) throw versionConflict();
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.posterVersionGuard).bind(id, version),
      auditStatement(ctx.db, { ...auditBase(ctx, "poster.delete", { targetType: "intake_poster", targetId: id }), outcome: "ok" }),
      ctx.db.prepare(SQL.posterDelete).bind(id, version),
    ]);
  } catch (error) {
    await explainPosterFailure(ctx.db, id, version, error);
  }
  return { data: { deleted: true } };
}

async function updateSite(ctx) {
  const body = ctx.body;
  if (!isPlainObject(body)) throw invalid(["body"]);
  rejectUnknown(body, ["enabled"]);
  const enabled = readBoolean(body, "enabled");
  await runBatch(ctx.db, [
    ctx.db.prepare(SQL.siteUpdate).bind(enabled ? "true" : "false", iso(ctx.now)),
    auditStatement(ctx.db, { ...auditBase(ctx, "intake.site", { targetType: "setting", targetId: SETTING_SITE, reason: `enabled=${enabled}` }), outcome: "ok" }),
  ]);
  return { data: { site: await siteView(ctx.db) } };
}

// ── 접수 ──────────────────────────────────────────────

async function listIntakes(ctx) {
  const params = ctx.url.searchParams;
  const statusText = params.get("status");
  const status = statusText === null || statusText === "" ? null : statusText;
  if (status !== null && !INTAKE_STATUSES.includes(status)) throw invalid(["status"]);
  const cursor = decodeCursor(params.get("cursor"));
  const limit = parseLimit(params.get("limit"));
  return loadThenAudit(ctx.db, async () => {
    const rows = await all(ctx.db.prepare(SQL.list).bind(
      status, status, cursor?.time ?? null, cursor?.time ?? null, cursor?.time ?? null, cursor?.id ?? null, limit + 1,
    ));
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    const counts = { new: 0, contacted: 0, held: 0, moved: 0 };
    for (const row of await all(ctx.db.prepare(SQL.counts))) {
      if (row.status in counts) counts[row.status] = Number(row.n);
    }
    const spam = await ctx.db.prepare(SQL.spamMonth).bind(koreaMonth(ctx.now)).first();
    return {
      items: page.map((row) => listItemView(row, ctx.now)),
      nextCursor: rows.length > limit && last ? encodeCursor(last.created_at, last.id) : null,
      counts,
      spamThisMonth: Number(spam?.count ?? 0),
    };
  }, (data) => auditBase(ctx, "intake.list", { reason: `result_count=${data.items.length}` }));
}

async function getIntake(ctx, id) {
  const data = await loadThenAudit(ctx.db, async () => {
    const row = await loadIntake(ctx.db, id);
    if (!row) return null;
    const same = row.phone_digits
      ? await all(ctx.db.prepare(SQL.sameCustomers).bind(row.phone_digits, INTAKE_SAME_CUSTOMERS_MAX))
      : [];
    return { intake: intakeView(row, ctx.now), sameCustomers: same.map((customer) => ({ id: customer.id, displayName: customer.display_name })) };
  }, () => auditBase(ctx, "intake.view", { targetType: "intake", targetId: id }));
  if (!data) throw notFound();
  return { data };
}

async function updateIntakeStatus(ctx, id) {
  const body = ctx.body;
  if (!isPlainObject(body)) throw invalid(["body"]);
  rejectUnknown(body, ["version", "status"]);
  const version = readVersion(body.version);
  if (!EDITABLE_STATUSES.includes(body.status)) throw invalid(["status"]);
  const current = await loadIntake(ctx.db, id);
  if (!current) throw notFound();
  if (current.status === "moved") throw invalid(["status"]);
  if (current.version !== version) throw versionConflict();
  const at = iso(ctx.now);
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.intakeGuard).bind(id, version),
      ctx.db.prepare(SQL.statusUpdate).bind(body.status, at, id, version),
      auditStatement(ctx.db, { ...auditBase(ctx, "intake.update", { targetType: "intake", targetId: id, reason: `status=${body.status}` }), outcome: "ok" }),
    ]);
  } catch (error) {
    await explainIntakeFailure(ctx.db, id, version, error);
  }
  // 바꾼 뒤 다시 읽기 전에 다른 화면이 지웠을 수 있다.
  const updated = await loadIntake(ctx.db, id);
  if (!updated) throw notFound();
  return { data: { intake: intakeView(updated, ctx.now) } };
}

// 휴지통으로(reason 'user' 지우기, 'spam' 장난 접수). 장난 접수는 이번 달 수를 같은 batch에서 1 올린다.
async function trashIntake(ctx, id, { reason, version }) {
  const current = await loadIntake(ctx.db, id);
  if (!current) throw notFound();
  if (current.version !== version) throw versionConflict();
  if (reason === "spam" && current.status === "moved") {
    throw new WorkApiError("INTAKE_ALREADY_MOVED", "손님으로 옮긴 접수는 장난 접수로 표시할 수 없습니다.", 409);
  }
  const deletedAt = iso(ctx.now);
  const purgeAfter = iso(ctx.now + INTAKE_TRASH_DAYS * DAY_MS);
  const statements = [
    ctx.db.prepare(reason === "spam" ? SQL.intakeGuard : SQL.aliveGuard).bind(id, version),
    ctx.db.prepare(SQL.trashOne).bind(deletedAt, purgeAfter, reason, deletedAt, id, version),
  ];
  if (reason === "spam") statements.push(ctx.db.prepare(SQL.spamUpsert).bind(koreaMonth(ctx.now)));
  statements.push(auditStatement(ctx.db, {
    ...auditBase(ctx, reason === "spam" ? "intake.spam" : "intake.delete", { targetType: "intake", targetId: id }), outcome: "ok",
  }));
  try {
    await runBatch(ctx.db, statements);
  } catch (error) {
    await explainIntakeFailure(ctx.db, id, version, error);
  }
  return { data: { deletedAt, purgeAfter } };
}

async function listTrash(ctx) {
  const params = ctx.url.searchParams;
  const cursor = decodeCursor(params.get("cursor"));
  const limit = parseLimit(params.get("limit"));
  return loadThenAudit(ctx.db, async () => {
    const rows = await all(ctx.db.prepare(SQL.trashList).bind(cursor?.time ?? null, cursor?.time ?? null, cursor?.time ?? null, cursor?.id ?? null, limit + 1));
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => ({
        id: row.id,
        label: row.owner_name ? `접수 · ${row.owner_name}` : `접수 · ${koreaDayLabel(row.created_at, { time: true })}`,
        deletedAt: row.deleted_at,
        purgeAfter: row.purge_after,
        daysLeft: trashDaysLeft(row.purge_after, ctx.now),
        reason: row.deleted_reason,
      })),
      nextCursor: rows.length > limit && last ? encodeCursor(last.deleted_at, last.id) : null,
    };
  }, (data) => auditBase(ctx, "intake.list", { reason: `trash result_count=${data.items.length}` }));
}

async function restoreIntake(ctx, id) {
  rejectBody(ctx.body);
  const current = await loadDeleted(ctx.db, id);
  if (!current) throw notFound();
  const statements = [
    ctx.db.prepare(SQL.deletedGuard).bind(id, current.deleted_at),
    ctx.db.prepare(SQL.restoreOne).bind(iso(ctx.now), id, current.deleted_at),
  ];
  // 장난 접수였으면 지운 달(한국 시각)의 수를 1 내린다(0 아래로는 안 감).
  if (current.deleted_reason === "spam") statements.push(ctx.db.prepare(SQL.spamDecrement).bind(koreaMonth(Date.parse(current.deleted_at))));
  statements.push(auditStatement(ctx.db, {
    ...auditBase(ctx, "intake.restore", { targetType: "intake", targetId: id, reason: `reason=${current.deleted_reason}` }), outcome: "ok",
  }));
  try {
    await runBatch(ctx.db, statements);
  } catch (error) {
    if (!(await loadDeleted(ctx.db, id))) throw notFound();
    throw error;
  }
  const row = await loadIntake(ctx.db, id);
  if (!row) throw notFound();
  return { data: { intake: intakeView(row, ctx.now) } };
}

async function purgeIntake(ctx, id) {
  if (parseConfirmation(ctx.body, "confirm") !== "영구 삭제") throw invalid(["confirm"]);
  // 지우지 않은 접수(deleted_at 없음)는 404(지운 접수만 다루는 규칙과 같게, 대장 설계 결정 2026-12-01).
  const current = await loadDeleted(ctx.db, id);
  if (!current) throw notFound();
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(SQL.deletedGuard).bind(id, current.deleted_at),
      auditStatement(ctx.db, { ...auditBase(ctx, "intake.purge", { targetType: "intake", targetId: id }), outcome: "ok" }),
      ctx.db.prepare(SQL.purgeOne).bind(id, current.deleted_at),
    ]);
  } catch (error) {
    if (!(await loadDeleted(ctx.db, id))) throw notFound();
    throw error;
  }
  return { data: { purged: true } };
}

// ── 손님으로 옮기기(23.8절) ──────────────────────────────────────────────

function parseMove(body) {
  if (!isPlainObject(body)) throw invalid(["body"]);
  rejectUnknown(body, ["version", "target", "customerId", "displayName", "makeDeal", "deal"]);
  const version = readVersion(body.version);
  if (body.target !== "new" && body.target !== "existing") throw invalid(["target"]);
  let customerId = null;
  if (body.target === "existing") {
    if (!isUuid(body.customerId)) throw invalid(["customerId"]);
    customerId = body.customerId;
  } else if (body.customerId !== undefined && body.customerId !== null) {
    throw invalid(["customerId"]);
  }
  let displayName = "";
  if (body.displayName !== undefined && body.displayName !== null) {
    if (body.target !== "new" || typeof body.displayName !== "string" || /[\r\n]/u.test(body.displayName)) throw invalid(["displayName"]);
    displayName = cleanSingleLine(body.displayName, Infinity);
    if (displayName.length > 60) throw invalid(["displayName"]);
  }
  if (typeof body.makeDeal !== "boolean") throw invalid(["makeDeal"]);
  let deal = null;
  if (body.makeDeal) {
    if (!isPlainObject(body.deal)) throw invalid(["deal"]);
    // 오피스텔이면 일정 기준(scheduleTarget)이 꼭 있어야 하고(assertDealConsistent), 오피스텔이 아닌데 보내면 parseDealCreate가 400이다.
    rejectUnknown(body.deal, ["title", "dealType", "propertyKind", "scheduleTarget", "propertyLabel"]);
    deal = parseDealCreate(body.deal).deal;
  } else if (body.deal !== undefined && body.deal !== null) {
    throw invalid(["deal"]);
  }
  return { version, target: body.target, customerId, displayName, deal };
}

function needsValueOf(row) {
  return {
    dealKind: row.deal_kind, place: row.place, dong: row.dong, ho: row.ho, tenure: row.tenure, areaClass: row.area_class,
    priceMan: row.price_man, rentMan: row.rent_man, moveWhen: row.move_when, callTime: row.call_time, message: row.message,
  };
}

async function moveIntake(ctx, id) {
  const input = parseMove(ctx.body);
  const current = await loadIntake(ctx.db, id);
  if (!current) throw notFound();
  if (current.status === "moved") throw invalid(["status"]);
  if (current.version !== input.version) throw versionConflict();
  // 거래 제목·물건 이름에 호수를 넣지 않는다(거래 제목은 캘린더 구독으로 Google·Apple에 감, 처리방침 8항은 단지 이름과 동까지).
  if (input.deal) {
    if (hasUnitNumber(input.deal.title, current.ho)) throw invalid(["deal.title"]);
    if (hasUnitNumber(input.deal.propertyLabel, current.ho)) throw invalid(["deal.propertyLabel"]);
  }
  if (input.target === "existing" && !(await ctx.db.prepare(SQL.customerExists).bind(input.customerId).first())) throw notFound();

  const at = iso(ctx.now);
  const today = koreaDate(ctx.now);
  const complexName = current.complex_slug ? (COMPLEX_NAMES.get(current.complex_slug) ?? "") : "";
  const needs = maskResidentNumbers(intakeNeedsText(needsValueOf(current), { complexName })).text;
  const customerId = input.target === "new" ? ctx.randomUUID() : input.customerId;
  const statements = [ctx.db.prepare(SQL.moveGuard).bind(id, input.version, input.customerId, input.customerId)];
  const audits = [];
  if (input.target === "new") {
    if (needs.length > 2000) throw invalid(["needs"]);
    const name = maskResidentNumbers(input.displayName || current.owner_name || `접수 ${koreaDayLabel(current.created_at)}`).text.slice(0, 60);
    statements.push(ctx.db.prepare(SQL.customerInsert).bind(customerId, name, current.phone_digits, needs, today, addOneYear(today), at, at));
    audits.push(auditBase(ctx, "customer.create", { targetType: "customer", targetId: customerId, reason: "from=intake" }));
  } else {
    const noteId = ctx.randomUUID();
    statements.push(ctx.db.prepare(SQL.noteInsert).bind(noteId, customerId, needs, at, at, "집 내놓기 접수"));
    audits.push(auditBase(ctx, "note.create", { targetType: "note", targetId: noteId, reason: "from=intake" }));
  }
  let dealId = null;
  if (input.deal) {
    dealId = ctx.randomUUID();
    const role = input.deal.dealType === "jeonse" || input.deal.dealType === "monthly_rent" ? "landlord" : "seller";
    statements.push(...dealCreateStatements(ctx.db, { id: dealId, deal: input.deal, parties: [{ customerId, role }], at, today }));
    audits.push(auditBase(ctx, "deal.create", { targetType: "deal", targetId: dealId, reason: "from=intake" }));
  }
  statements.push(ctx.db.prepare(SQL.moveIntake).bind(customerId, at, id, input.version));
  audits.unshift(auditBase(ctx, "intake.move", { targetType: "intake", targetId: id, reason: `target=${input.target} deal=${dealId ? 1 : 0}` }));
  for (const entry of audits) statements.push(auditStatement(ctx.db, { ...entry, outcome: "ok" }));
  try {
    await runBatch(ctx.db, statements);
  } catch (error) {
    if (input.target === "existing" && !(await ctx.db.prepare(SQL.customerExists).bind(input.customerId).first())) throw notFound();
    await explainIntakeFailure(ctx.db, id, input.version, error);
  }
  return { data: { customerId, dealId } };
}

// 경로가 접수함(/intake…)이면 { status?, data }를, 아니면 null을 돌려준다. 켜기 값(INTAKE_DISABLED)은 work-api.mjs가 먼저 본다.
export async function routeWorkIntake(ctx) {
  const parts = ctx.route.split("/").filter(Boolean);
  if (parts[0] !== "intake") return null;
  const [, second, third, fourth] = parts;
  if (parts.length > 4) throw notFound();
  if (second === undefined) {
    if (ctx.method === "GET") return { data: await listIntakes(ctx) };
    throw methodNotAllowed("GET");
  }
  if (second === "posters") {
    if (third === undefined) {
      if (ctx.method === "GET") return listPosters(ctx);
      if (ctx.method === "POST") return createPoster(ctx);
      throw methodNotAllowed("GET, POST");
    }
    if (!isUuid(third)) throw notFound();
    if (fourth === undefined) {
      if (ctx.method === "PATCH") return updatePoster(ctx, third);
      if (ctx.method === "DELETE") return deletePoster(ctx, third);
      throw methodNotAllowed("PATCH, DELETE");
    }
    if (fourth === "rotate") {
      if (ctx.method === "POST") return rotatePoster(ctx, third);
      throw methodNotAllowed("POST");
    }
    throw notFound();
  }
  if (parts.length > 3) throw notFound();
  if (second === "site" && third === undefined) {
    if (ctx.method === "PATCH") return updateSite(ctx);
    throw methodNotAllowed("PATCH");
  }
  if (second === "trash" && third === undefined) {
    if (ctx.method === "GET") return { data: await listTrash(ctx) };
    throw methodNotAllowed("GET");
  }
  if (!isUuid(second)) throw notFound();
  const id = second;
  if (third === undefined) {
    if (ctx.method === "GET") return getIntake(ctx, id);
    if (ctx.method === "PATCH") return updateIntakeStatus(ctx, id);
    if (ctx.method === "DELETE") {
      rejectBody(ctx.body);
      return trashIntake(ctx, id, { reason: "user", version: readQueryVersion(ctx.url) });
    }
    throw methodNotAllowed("GET, PATCH, DELETE");
  }
  if (third === "move") {
    if (ctx.method === "POST") return moveIntake(ctx, id);
    throw methodNotAllowed("POST");
  }
  if (third === "spam") {
    if (ctx.method !== "POST") throw methodNotAllowed("POST");
    if (!isPlainObject(ctx.body)) throw invalid(["body"]);
    rejectUnknown(ctx.body, ["version"]);
    return trashIntake(ctx, id, { reason: "spam", version: readVersion(ctx.body.version) });
  }
  if (third === "restore") {
    if (ctx.method === "POST") return restoreIntake(ctx, id);
    throw methodNotAllowed("POST");
  }
  if (third === "purge") {
    if (ctx.method === "DELETE") return purgeIntake(ctx, id);
    throw methodNotAllowed("DELETE");
  }
  throw notFound();
}

// ── 03:00 Cron 90일 정리(23.9절) ──────────────────────────────────────────────
// 켜기 값과 상관없이 돈다(꺼 둔 동안 멈추면 처리방침의 90일 약속이 깨짐). 구조 번호 확인은 work-scheduled.mjs가 한다.
// 대상마다 100행씩 최대 10번. 남으면 backlog 참(경고 로그는 부르는 쪽).
export async function expireIntakes(db, nowMs, randomUUID = () => crypto.randomUUID()) {
  const nowIso = iso(nowMs);
  const cutoff = iso(nowMs - INTAKE_KEEP_DAYS * DAY_MS);
  const purgeAfter = iso(nowMs + INTAKE_TRASH_DAYS * DAY_MS);
  const result = { expired: 0, movedDeleted: 0, purged: 0, backlog: false };
  let full = false;

  for (let round = 1; round <= INTAKE_EXPIRE_MAX_ROUNDS; round += 1) {
    const ids = (await all(db.prepare(SQL.expirePick).bind(cutoff, INTAKE_EXPIRE_PER_ROUND))).map((row) => row.id);
    if (ids.length === 0) break;
    const json = JSON.stringify(ids);
    const results = await db.batch([
      db.prepare(SQL.expireAudit).bind(nowIso, TRASH_CRON_ACTOR, `cron-${randomUUID()}`, json, cutoff),
      db.prepare(SQL.expireUpdate).bind(nowIso, purgeAfter, json, cutoff),
    ]);
    result.expired += changesOf(results[1]);
    if (ids.length < INTAKE_EXPIRE_PER_ROUND) break;
    if (round === INTAKE_EXPIRE_MAX_ROUNDS) full = true;
  }

  for (let round = 1; round <= INTAKE_EXPIRE_MAX_ROUNDS; round += 1) {
    const changes = changesOf(await db.prepare(SQL.expireMoved).bind(cutoff, INTAKE_EXPIRE_PER_ROUND).run());
    result.movedDeleted += changes;
    if (changes < INTAKE_EXPIRE_PER_ROUND) break;
    if (round === INTAKE_EXPIRE_MAX_ROUNDS) full = true;
  }

  for (let round = 1; round <= INTAKE_EXPIRE_MAX_ROUNDS; round += 1) {
    const ids = (await all(db.prepare(SQL.purgePick).bind(nowIso, INTAKE_EXPIRE_PER_ROUND))).map((row) => row.id);
    if (ids.length === 0) break;
    const json = JSON.stringify(ids);
    const results = await db.batch([
      db.prepare(SQL.purgeAudit).bind(nowIso, TRASH_CRON_ACTOR, `cron-${randomUUID()}`, json),
      db.prepare(SQL.purgeDelete).bind(nowIso, json),
    ]);
    result.purged += changesOf(results[1]);
    if (ids.length < INTAKE_EXPIRE_PER_ROUND) break;
    if (round === INTAKE_EXPIRE_MAX_ROUNDS) full = true;
  }

  if (full) result.backlog = Boolean(await db.prepare(SQL.expireLeft).bind(cutoff, nowIso).first());
  return result;
}

// ── 대시보드 칸(23.10절) ──────────────────────────────────────────────
// 개인정보가 없는 숫자만 돌려준다(감사 대상 아님).
export async function loadIntakeDashboard(db, nowMs) {
  const fresh = await db.prepare(SQL.dashboardNew).first();
  const today = await db.prepare(SQL.countSince).bind(iso(Date.parse(`${koreaDate(nowMs)}T00:00:00+09:00`))).first();
  return {
    ok: true,
    newCount: Number(fresh?.n ?? 0),
    oldestNewAt: fresh?.oldest ?? null,
    limitReachedToday: Number(today?.n ?? 0) >= INTAKE_DAILY_LIMIT,
  };
}

// ── 알림 메일(23.10절) ──────────────────────────────────────────────
// INTAKE_MAIL(send_email 바인딩)이 없으면 건너뛴다(바인딩 줄은 wrangler.jsonc, 켜는 PR ⑤에서 더함). 글에 이름·전화·소재지·하실 말씀·포스터 이름을 넣지 않는다.
// 10분 안에 보냈거나 오늘 20통을 보냈으면 보내지 않는다. 읽은 값과 같을 때만 새 값으로 바꾸는 UPDATE가 1줄일 때만 보낸다(동시에 와도 1통).

function base64Utf8(text) {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

// 의존성 없이 만든 MIME 원문(제목은 UTF-8 base64 인코딩, 본문은 base64 76자 줄).
export function buildIntakeMailRaw({ newCount, nowMs, messageId }) {
  const body = `확인하지 않은 새 접수가 ${newCount}건 있습니다. 관리자 접수함: ${INTAKE_PUBLIC_ORIGIN}/admin/work/intake/`;
  const encoded = base64Utf8(body).replace(/.{1,76}/gu, (line) => `${line}\r\n`);
  return [
    `From: ${INTAKE_MAIL_FROM}`,
    `To: ${INTAKE_MAIL_TO}`,
    `Subject: =?UTF-8?B?${base64Utf8(INTAKE_MAIL_SUBJECT)}?=`,
    `Date: ${new Date(nowMs).toUTCString()}`,
    `Message-ID: <${messageId}@leaderscityhappy.com>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    encoded,
  ].join("\r\n");
}

// 운영 바인딩은 cloudflare:email의 EmailMessage를 받는다(공식 문서, 23.10절 추가 확인 필요). 시험은 createMessage를 넣는다.
async function defaultCreateMessage(from, to, raw) {
  const { EmailMessage } = await import("cloudflare:email");
  return new EmailMessage(from, to, raw);
}

export async function scheduleIntakeMail({ env, db, now, log = () => {}, createMessage = defaultCreateMessage, randomUUID = () => crypto.randomUUID() }) {
  const binding = env?.INTAKE_MAIL;
  if (!binding || typeof binding.send !== "function") return { outcome: "skipped" };
  try {
    const row = await db.prepare(SQL.mailState).first();
    if (!row) return { outcome: "skipped" };
    let previous = null;
    try {
      previous = JSON.parse(row.value_json);
    } catch {
      previous = null;
    }
    const today = koreaDate(now);
    const lastAt = previous && typeof previous.at === "string" ? Date.parse(previous.at) : NaN;
    if (Number.isFinite(lastAt) && now - lastAt < INTAKE_MAIL_GAP_MS) return { outcome: "throttled" };
    const sentToday = previous?.day === today && Number.isInteger(previous.count) ? previous.count : 0;
    if (sentToday >= INTAKE_MAIL_DAILY_MAX) return { outcome: "daily_max" };
    const next = JSON.stringify({ at: iso(now), day: today, count: sentToday + 1 });
    const claim = await db.prepare(SQL.mailClaim).bind(next, iso(now), row.value_json).run();
    if (changesOf(claim) !== 1) return { outcome: "raced" };
    const fresh = await db.prepare(SQL.dashboardNew).first();
    const raw = buildIntakeMailRaw({ newCount: Number(fresh?.n ?? 0), nowMs: now, messageId: randomUUID() });
    await binding.send(await createMessage(INTAKE_MAIL_FROM, INTAKE_MAIL_TO, raw));
    return { outcome: "sent" };
  } catch (error) {
    try {
      log({ event: "intake", outcome: "INTAKE_MAIL_FAILED", step: "mail", errorName: typeof error?.name === "string" ? error.name.slice(0, 40) : "Error" });
    } catch {
      // Worker 로그 장애는 무시한다.
    }
    return { outcome: "failed" };
  }
}

// 감사 쪽 상수(시험·문서 대조용).
export const INTAKE_DEAL_KIND_SET = INTAKE_DEAL_KINDS;
