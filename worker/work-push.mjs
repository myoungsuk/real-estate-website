// 관리자 휴대폰 푸시 알림(새 집 내놓기 접수만, 사용자 답 2026-12-02: 갤럭시·고정 글·새 접수만).
// - 내용 없는 Web Push다. 본문을 보내지 않으므로 암호화(aes128gcm)가 없고, 서비스 워커(public/admin/push-sw.js)가 고정 글만 띄운다.
//   이름·전화·거래 내용은 푸시 서비스(Google FCM 등)로 가지 않는다.
// - 구독은 settings 한 칸(push_subscriptions, JSON 배열, 최대 PUSH_MAX개)에 둔다. 구조 번호를 올리지 않는다
//   (올리면 휴지통의 이전 구조 묶음이 되살리기 불가가 된다). 고칠 때는 읽은 value_json과 같을 때만 바꾼다(CAS).
// - 켜기: Worker Secret WORK_PUSH_VAPID_PRIVATE_KEY(VAPID P-256 비밀 값 d, base64url)가 있어야 보낸다. 없으면 등록·시험은 503 PUSH_DISABLED,
//   접수 저장 뒤 보내기는 조용히 건너뛴다. 공개 키는 아래 상수(비밀 아님).
// - Worker가 저장된 주소로 요청을 보내므로 주소는 알려진 푸시 서비스 호스트만 받는다(SSRF 막기).
// - 404·410을 받은 구독은 지운다(휴대폰에서 알림을 끄거나 앱 자료를 지운 경우).
// - 감사: push.subscribe·push.unsubscribe·push.test(대상은 구독 id, 주소는 넣지 않음). 개수 읽기는 감사하지 않는다.
import { WorkApiError } from "./work-security.mjs";
import { auditStatement, runBatch } from "./work-audit.mjs";
import { auditBase, methodNotAllowed } from "./work-customers.mjs";
import { invalid } from "./work-input.mjs";

export const WORK_PUSH_VAPID_PUBLIC_KEY = "BI8UC4YPY95r9K0H37Xeyc_9DhcNhPHNpTS6fFR_M8s4aERAfR1AOAcGComiRzJv-51Enlm6m_zNgIGYXcArvoM";
export const PUSH_KEY = "push_subscriptions";
export const PUSH_MAX = 10;
const ENDPOINT_MAX = 1024;
const VAPID_SUBJECT = "mailto:packjinok123@gmail.com"; // 사무소 공개 이메일(확정 공개 정보)
const VAPID_TTL_SECONDS = 12 * 60 * 60;
const PUSH_TTL_SECONDS = "86400"; // 휴대폰이 꺼져 있거나 연결이 끊겨도 푸시 서비스가 하루 동안 맡아 두었다 전한다
const PUSH_TIMEOUT_MS = 5000;

// 푸시 서비스 호스트(정확히 같거나, 점으로 시작하는 줄은 그 아래 이름).
const PUSH_HOSTS = Object.freeze(["fcm.googleapis.com", ".push.services.mozilla.com", "web.push.apple.com", ".notify.windows.com"]);

const READ_SQL = "SELECT value_json FROM settings WHERE key = ?1";
// 읽은 값(없으면 '[]')과 지금 값이 다르면 batch 전체를 되돌린다.
const GUARD_SQL = "SELECT CASE WHEN COALESCE((SELECT value_json FROM settings WHERE key = ?1), '[]') = ?2 THEN 1 ELSE json('guard') END AS ok";
const UPSERT_SQL = `INSERT INTO settings (key, value_json, updated_at) VALUES (?1, ?2, ?3)
ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`;
const CAS_SQL = "UPDATE settings SET value_json = ?2, updated_at = ?3 WHERE key = ?1 AND value_json = ?4";

const disabled = () => new WorkApiError("PUSH_DISABLED", "휴대폰 알림이 아직 켜지지 않았습니다.", 503);
const unreadable = () => new WorkApiError("PUSH_UNREADABLE", "알림 받는 기기 목록을 읽지 못했습니다.", 503);
const conflict = () => new WorkApiError("VERSION_CONFLICT", "다른 화면에서 먼저 고쳤습니다. 다시 시도해 주세요.", 409);

export function isPushEnabled(env) {
  return typeof env?.WORK_PUSH_VAPID_PRIVATE_KEY === "string" && /^[A-Za-z0-9_-]{43}$/u.test(env.WORK_PUSH_VAPID_PRIVATE_KEY);
}

// 받는 주소: https, 기본 포트, 계정 정보 없음, 알려진 푸시 서비스 호스트만.
export function isAllowedPushEndpoint(value) {
  if (typeof value !== "string" || value.length < 20 || value.length > ENDPOINT_MAX) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "" || url.hash !== "") return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((allowed) => (allowed.startsWith(".") ? host.endsWith(allowed) && host.length > allowed.length : host === allowed));
}

const isStored = (item) => item && typeof item === "object"
  && typeof item.id === "string" && item.id.length <= 64
  && isAllowedPushEndpoint(item.endpoint)
  && typeof item.createdAt === "string"
  && (item.lastOkAt === null || typeof item.lastOkAt === "string")
  && Number.isSafeInteger(item.failCount) && item.failCount >= 0;

// 돌려주는 값: { items, raw }. raw는 CAS 비교에 쓰는 저장된 글자 그대로(없으면 '[]').
export async function readPushSubscriptions(db) {
  let row;
  try {
    row = await db.prepare(READ_SQL).bind(PUSH_KEY).first();
  } catch {
    throw new WorkApiError("STORAGE_UNAVAILABLE", "업무 자료 저장소에 연결하지 못했습니다.", 503, true);
  }
  const raw = typeof row?.value_json === "string" ? row.value_json : "[]";
  let items;
  try {
    items = JSON.parse(raw);
  } catch {
    throw unreadable();
  }
  if (!Array.isArray(items) || items.length > PUSH_MAX || !items.every(isStored)) throw unreadable();
  return { items, raw };
}

async function save(ctx, before, items, action, targetId) {
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(GUARD_SQL).bind(PUSH_KEY, before.raw),
      ctx.db.prepare(UPSERT_SQL).bind(PUSH_KEY, JSON.stringify(items), new Date(ctx.now).toISOString()),
      auditStatement(ctx.db, { ...auditBase(ctx, action, { targetType: "push_subscription", targetId }), outcome: "ok" }),
    ]);
  } catch (error) {
    const latest = await readPushSubscriptions(ctx.db).catch(() => null);
    if (latest && latest.raw !== before.raw) throw conflict();
    throw error;
  }
}

function readEndpoint(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid(["body"]);
  const extra = Object.keys(body).filter((key) => key !== "endpoint");
  if (extra.length > 0) throw invalid(extra.slice(0, 5));
  if (!isAllowedPushEndpoint(body.endpoint)) throw invalid(["endpoint"]);
  return body.endpoint;
}

// ── VAPID(RFC 8292) ──────────────────────────────────────────────
const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
const fromB64u = (text) => Uint8Array.from(atob(text.replace(/-/gu, "+").replace(/_/gu, "/") + "===".slice((text.length + 3) % 4)), (c) => c.charCodeAt(0));
const utf8 = (text) => new TextEncoder().encode(text);

async function importVapidKey(d, publicKey) {
  const pub = fromB64u(publicKey);
  const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d, ext: false };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

// 받는 주소의 원점(aud)마다 JWT 하나. WebCrypto ECDSA 서명은 r||s 64바이트라 JWS ES256 그대로다.
export async function vapidAuthorization(key, endpoint, nowMs, publicKey = WORK_PUSH_VAPID_PUBLIC_KEY) {
  const aud = new URL(endpoint).origin;
  const header = b64u(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(utf8(JSON.stringify({ aud, exp: Math.floor(nowMs / 1000) + VAPID_TTL_SECONDS, sub: VAPID_SUBJECT })));
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(`${header}.${claims}`)));
  return `vapid t=${header}.${claims}.${b64u(signature)}, k=${publicKey}`;
}

// 모든 구독에 내용 없는 푸시를 보낸다. 돌려주는 값: { next, sent, removed, failed }.
// publicKey: 시험만 자기 열쇠 쌍의 공개 키를 넣는다(운영은 상수).
async function pushAll({ env, items, nowMs, fetcher, publicKey = WORK_PUSH_VAPID_PUBLIC_KEY }) {
  const key = await importVapidKey(env.WORK_PUSH_VAPID_PRIVATE_KEY, publicKey);
  const at = new Date(nowMs).toISOString();
  const results = await Promise.all(items.map(async (item) => {
    try {
      const response = await fetcher(item.endpoint, {
        method: "POST",
        headers: { Authorization: await vapidAuthorization(key, item.endpoint, nowMs, publicKey), TTL: PUSH_TTL_SECONDS, Urgency: "high", "Content-Length": "0" },
        signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
      });
      if (response.status >= 200 && response.status < 300) return { item: { ...item, lastOkAt: at, failCount: 0 }, outcome: "sent" };
      if (response.status === 404 || response.status === 410) return { item: null, outcome: "removed" };
      return { item: { ...item, failCount: item.failCount + 1 }, outcome: "failed" };
    } catch {
      return { item: { ...item, failCount: item.failCount + 1 }, outcome: "failed" };
    }
  }));
  const count = (name) => results.filter((result) => result.outcome === name).length;
  return { next: results.map((result) => result.item).filter(Boolean), sent: count("sent"), removed: count("removed"), failed: count("failed") };
}

// 접수 저장 뒤(work-intake-public.mjs) waitUntil로 부른다. 실패해도 접수 응답과 상관없다. 로그에는 개수만 남긴다.
export async function sendIntakePush({ env, db, now, fetcher = (...args) => fetch(...args), log = () => {}, publicKey }) {
  if (!isPushEnabled(env)) return { outcome: "skipped" };
  try {
    const before = await readPushSubscriptions(db);
    if (before.items.length === 0) return { outcome: "skipped" };
    const result = await pushAll({ env, items: before.items, nowMs: now, fetcher, publicKey });
    // 그사이 다른 쓰기가 있었으면 이번 결과(마지막 성공 시각·실패 수·지울 구독)는 버린다(다음 보내기에서 다시 잡힘).
    await db.prepare(CAS_SQL).bind(PUSH_KEY, JSON.stringify(result.next), new Date(now).toISOString(), before.raw).run();
    if (result.failed > 0) log({ event: "intake", outcome: "INTAKE_PUSH_FAILED", step: "push", failed: result.failed });
    return { outcome: "sent", sent: result.sent, removed: result.removed, failed: result.failed };
  } catch (error) {
    try {
      log({ event: "intake", outcome: "INTAKE_PUSH_FAILED", step: "push", errorName: typeof error?.name === "string" ? error.name.slice(0, 40) : "Error" });
    } catch {
      // Worker 로그 장애는 무시한다.
    }
    return { outcome: "failed" };
  }
}

// ── 업무 API /push-subscriptions ─────────────────────────────────
// GET → { enabled, count, publicKey } / POST {endpoint} → 201 { count } (이미 있으면 200) / DELETE {endpoint} → { count }
// POST /test → { sent, removed, failed }
export async function routeWorkPush(ctx) {
  const [collection, action, extra] = ctx.route.split("/").filter(Boolean);
  if (collection !== "push-subscriptions" || extra !== undefined) return null;
  const enabled = isPushEnabled(ctx.env);
  if (action === "test") {
    if (ctx.method !== "POST") throw methodNotAllowed("POST");
    if (!enabled) throw disabled();
    const before = await readPushSubscriptions(ctx.db);
    if (before.items.length === 0) throw new WorkApiError("PUSH_NO_DEVICE", "알림을 받는 기기가 없습니다. 먼저 '알림 받기'를 켜 주세요.", 409);
    const result = await pushAll({ env: ctx.env, items: before.items, nowMs: ctx.now, fetcher: ctx.pushFetch, publicKey: ctx.pushPublicKey });
    await save(ctx, before, result.next, "push.test", null);
    return { data: { sent: result.sent, removed: result.removed, failed: result.failed, count: result.next.length } };
  }
  if (action !== undefined) return null;
  if (ctx.method === "GET") {
    const { items } = await readPushSubscriptions(ctx.db);
    return { data: { enabled, count: items.length, publicKey: enabled ? (ctx.pushPublicKey ?? WORK_PUSH_VAPID_PUBLIC_KEY) : null } };
  }
  if (ctx.method === "POST") {
    if (!enabled) throw disabled();
    const endpoint = readEndpoint(ctx.body);
    const before = await readPushSubscriptions(ctx.db);
    if (before.items.some((item) => item.endpoint === endpoint)) return { data: { count: before.items.length } };
    if (before.items.length >= PUSH_MAX) throw new WorkApiError("PUSH_LIMIT_REACHED", `알림은 기기 ${PUSH_MAX}대까지 받습니다.`, 409);
    const item = { id: ctx.randomUUID(), endpoint, createdAt: new Date(ctx.now).toISOString(), lastOkAt: null, failCount: 0 };
    await save(ctx, before, [...before.items, item], "push.subscribe", item.id);
    return { status: 201, data: { count: before.items.length + 1 } };
  }
  if (ctx.method === "DELETE") {
    const endpoint = readEndpoint(ctx.body);
    const before = await readPushSubscriptions(ctx.db);
    const item = before.items.find((entry) => entry.endpoint === endpoint);
    if (!item) return { data: { count: before.items.length } };
    await save(ctx, before, before.items.filter((entry) => entry !== item), "push.unsubscribe", item.id);
    return { data: { count: before.items.length - 1 } };
  }
  throw methodNotAllowed("GET, POST, DELETE");
}
