// 관리자 휴대폰 푸시 알림(새 접수만, 사용자 답 2026-12-02 '갤럭시·고정 글·새 접수만') 서버 시험.
// 진짜 SQLite(node:sqlite)에 migrations/work 전체를 적용하고, 푸시 서비스는 가짜 fetch로만 부른다. 시험용 VAPID 열쇠 쌍은 시험이 만든다.
import test from "node:test";
import assert from "node:assert/strict";
import { freshDb, rows, work, workEnv, NOW } from "./work-test-kit.mjs";
import {
  PUSH_KEY,
  PUSH_MAX,
  WORK_PUSH_VAPID_PUBLIC_KEY,
  isAllowedPushEndpoint,
  isPushEnabled,
  sendIntakePush,
  vapidAuthorization,
} from "../worker/work-push.mjs";

const b64u = (bytes) => Buffer.from(bytes).toString("base64url");
const keyPair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const PUBLIC = b64u(new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey)));
const PRIVATE = (await crypto.subtle.exportKey("jwk", keyPair.privateKey)).d;
const FCM = "https://fcm.googleapis.com/fcm/send/";
const endpoint = (n) => `${FCM}${"e".repeat(20)}${n}`;

const stored = (database) => {
  const found = rows(database, "SELECT value_json FROM settings WHERE key = ?", PUSH_KEY)[0];
  return found ? JSON.parse(found.value_json) : null;
};
const audit = (database) => rows(database, "SELECT action, target_type, target_id, outcome, reason FROM audit_events WHERE action LIKE 'push.%' ORDER BY seq");

function fakePush(statusFor = () => 201) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    const status = statusFor(url);
    if (status === "throw") throw new TypeError("network");
    return new Response(null, { status });
  };
  return { calls, fetcher };
}

async function verifyJwt(authorization, url) {
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/u.exec(authorization);
  assert.ok(match, authorization);
  const [, header, claims, signature, k] = match;
  assert.equal(k, PUBLIC);
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, keyPair.publicKey, Buffer.from(signature, "base64url"), new TextEncoder().encode(`${header}.${claims}`));
  assert.ok(ok, "서명이 공개 키로 맞아야 함");
  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url")), { typ: "JWT", alg: "ES256" });
  const body = JSON.parse(Buffer.from(claims, "base64url"));
  assert.equal(body.aud, new URL(url).origin);
  assert.equal(body.sub, "mailto:packjinok123@gmail.com");
  assert.equal(body.exp, Math.floor(NOW / 1000) + 12 * 60 * 60);
}

test("푸시 순수 함수: 받는 주소는 https 푸시 서비스 호스트만, 켜기 값은 43자 base64url, 공개 키는 65바이트 P-256 점", () => {
  assert.equal(isAllowedPushEndpoint(endpoint(1)), true);
  assert.equal(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abcdefghij"), true);
  assert.equal(isAllowedPushEndpoint("https://web.push.apple.com/QGabcdefghijklmn"), true);
  assert.equal(isAllowedPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=abcdef"), true);
  for (const bad of [
    "http://fcm.googleapis.com/fcm/send/abcdefghij", // http
    "https://fcm.googleapis.com:8443/fcm/send/abcdefghij", // 포트
    "https://user:pw@fcm.googleapis.com/fcm/send/abcdefghij", // 계정 정보
    "https://fcm.googleapis.com.evil.example/fcm/send/abc", // 뒤에 붙인 호스트
    "https://evilfcm.googleapis.com/fcm/send/abcdefghijk", // 다른 이름
    "https://notify.windows.com/w/?token=abcdefghijk", // 점으로 시작하는 줄은 그 아래 이름만
    "https://leaderscityhappy.com/api/admin/v1/work/x", // 우리 사이트
    "https://127.0.0.1/fcm/send/abcdefghijklmnop",
    `${FCM}${"a".repeat(1100)}`,
    "fcm.googleapis.com/fcm/send/abcdefghij",
    42,
  ]) assert.equal(isAllowedPushEndpoint(bad), false, String(bad).slice(0, 60));

  assert.equal(isPushEnabled({}), false);
  assert.equal(isPushEnabled({ WORK_PUSH_VAPID_PRIVATE_KEY: "short" }), false);
  assert.equal(isPushEnabled({ WORK_PUSH_VAPID_PRIVATE_KEY: PRIVATE }), true);
  const raw = Buffer.from(WORK_PUSH_VAPID_PUBLIC_KEY, "base64url");
  assert.equal(raw.length, 65);
  assert.equal(raw[0], 4, "압축하지 않은 점");
});

test("VAPID 머리: ES256 JWT(aud = 받는 주소 원점, exp 12시간, sub 사무소 공개 이메일)가 공개 키로 검증된다", async () => {
  const key = await crypto.subtle.importKey("jwk", (await crypto.subtle.exportKey("jwk", keyPair.privateKey)), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  await verifyJwt(await vapidAuthorization(key, endpoint(1), NOW, PUBLIC), endpoint(1));
});

test("업무 API: 켜기 값이 없으면 GET은 꺼짐·0대이고 등록·시험은 503 PUSH_DISABLED, settings에 쓰지 않음", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const get = await work(env, "/push-subscriptions");
  assert.equal(get.status, 200);
  assert.deepEqual(get.json.data, { enabled: false, count: 0, publicKey: null });
  assert.equal((await work(env, "/push-subscriptions", { method: "POST", body: { endpoint: endpoint(1) } })).json.error.code, "PUSH_DISABLED");
  assert.equal((await work(env, "/push-subscriptions/test", { method: "POST", body: {} })).json.error.code, "PUSH_DISABLED");
  assert.equal(stored(database), null);
  assert.deepEqual(audit(database), []);
});

test("업무 API: 등록은 같은 주소면 한 번만, 최대 10대, 허용 밖 칸·주소는 400, 지우기는 바로 지움. 감사에는 구독 id만(주소 없음)", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db, { WORK_PUSH_VAPID_PRIVATE_KEY: PRIVATE });
  const opts = { pushPublicKey: PUBLIC };
  assert.deepEqual((await work(env, "/push-subscriptions", opts)).json.data, { enabled: true, count: 0, publicKey: PUBLIC });

  const first = await work(env, "/push-subscriptions", { ...opts, method: "POST", body: { endpoint: endpoint(1) } });
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.deepEqual(first.json.data, { count: 1 });
  const again = await work(env, "/push-subscriptions", { ...opts, method: "POST", body: { endpoint: endpoint(1) } });
  assert.equal(again.status, 200);
  assert.deepEqual(again.json.data, { count: 1 });
  const saved = stored(database);
  assert.equal(saved.length, 1);
  assert.deepEqual(Object.keys(saved[0]).sort(), ["createdAt", "endpoint", "failCount", "id", "lastOkAt"]);
  assert.equal(saved[0].createdAt, new Date(NOW).toISOString());

  assert.equal((await work(env, "/push-subscriptions", { method: "POST", body: { endpoint: "https://evil.example/fcm/send/abcdefghijklmnop" } })).status, 400);
  assert.deepEqual((await work(env, "/push-subscriptions", { method: "POST", body: { endpoint: endpoint(2), keys: {} } })).json.error.details, ["keys"]);
  assert.equal((await work(env, "/push-subscriptions", { method: "PUT", body: {} })).status, 405);

  for (let n = 2; n <= PUSH_MAX; n += 1) assert.equal((await work(env, "/push-subscriptions", { method: "POST", body: { endpoint: endpoint(n) } })).status, 201);
  const full = await work(env, "/push-subscriptions", { method: "POST", body: { endpoint: endpoint(99) } });
  assert.equal(full.status, 409);
  assert.equal(full.json.error.code, "PUSH_LIMIT_REACHED");

  const removed = await work(env, "/push-subscriptions", { method: "DELETE", body: { endpoint: endpoint(1) } });
  assert.deepEqual(removed.json.data, { count: PUSH_MAX - 1 });
  assert.deepEqual((await work(env, "/push-subscriptions", { method: "DELETE", body: { endpoint: endpoint(1) } })).json.data, { count: PUSH_MAX - 1 }, "없는 주소 지우기는 그대로 성공");

  const entries = audit(database);
  assert.equal(entries.filter((entry) => entry.action === "push.subscribe").length, PUSH_MAX);
  assert.deepEqual(entries.at(-1), { action: "push.unsubscribe", target_type: "push_subscription", target_id: saved[0].id, outcome: "ok", reason: null });
  assert.ok(!JSON.stringify(rows(database, "SELECT * FROM audit_events")).includes("fcm.googleapis.com"), "감사에 주소 없음");
});

test("업무 API 시험 알림: 내용 없는 POST(빈 본문·TTL·Urgency·VAPID)를 보내고, 404·410은 지우고 실패는 failCount를 올림. 기기 없으면 409", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db, { WORK_PUSH_VAPID_PRIVATE_KEY: PRIVATE });
  assert.equal((await work(env, "/push-subscriptions/test", { method: "POST", body: {}, pushPublicKey: PUBLIC })).json.error.code, "PUSH_NO_DEVICE");
  for (const n of [1, 2, 3]) await work(env, "/push-subscriptions", { method: "POST", body: { endpoint: endpoint(n) } });

  const push = fakePush((url) => (url.endsWith("2") ? 410 : url.endsWith("3") ? 500 : 201));
  const result = await work(env, "/push-subscriptions/test", { method: "POST", body: {}, pushFetch: push.fetcher, pushPublicKey: PUBLIC, now: NOW });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.deepEqual(result.json.data, { sent: 1, removed: 1, failed: 1, count: 2 });
  assert.equal(push.calls.length, 3);
  for (const call of push.calls) {
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.body, undefined, "본문 없음");
    assert.equal(call.init.headers.TTL, "86400");
    assert.equal(call.init.headers.Urgency, "high");
    await verifyJwt(call.init.headers.Authorization, call.url);
  }
  const saved = stored(database);
  assert.deepEqual(saved.map((item) => [item.endpoint.at(-1), item.lastOkAt, item.failCount]), [["1", new Date(NOW).toISOString(), 0], ["3", null, 1]]);
  assert.equal(audit(database).at(-1).action, "push.test");
});

test("접수 저장 뒤 보내기(sendIntakePush): 켜기 값·구독이 없으면 부르지 않고, 실패해도 예외 없이 결과만 돌려주며, 그사이 목록이 바뀌면 결과를 버린다", async () => {
  const { database, db } = freshDb();
  const none = fakePush();
  assert.deepEqual(await sendIntakePush({ env: {}, db, now: NOW, fetcher: none.fetcher }), { outcome: "skipped" });
  const env = { WORK_PUSH_VAPID_PRIVATE_KEY: PRIVATE };
  assert.deepEqual(await sendIntakePush({ env, db, now: NOW, fetcher: none.fetcher, publicKey: PUBLIC }), { outcome: "skipped" }, "구독 0대");
  assert.equal(none.calls.length, 0);

  const items = [1, 2].map((n) => ({ id: `id-${n}`, endpoint: endpoint(n), createdAt: "2026-12-01T00:00:00.000Z", lastOkAt: null, failCount: 0 }));
  database.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)").run(PUSH_KEY, JSON.stringify(items), "2026-12-01T00:00:00.000Z");
  const logs = [];
  const broken = fakePush((url) => (url.endsWith("1") ? "throw" : 404));
  const result = await sendIntakePush({ env, db, now: NOW, fetcher: broken.fetcher, publicKey: PUBLIC, log: (entry) => logs.push(entry) });
  assert.deepEqual(result, { outcome: "sent", sent: 0, removed: 1, failed: 1 });
  assert.deepEqual(stored(database).map((item) => [item.id, item.failCount]), [["id-1", 1]]);
  assert.deepEqual(logs, [{ event: "intake", outcome: "INTAKE_PUSH_FAILED", step: "push", failed: 1 }]);

  // 보내는 동안 다른 화면이 구독을 더하면(CAS 실패) 이번 결과를 쓰지 않는다.
  const racing = fakePush(() => {
    database.prepare("UPDATE settings SET value_json = ? WHERE key = ?").run("[]", PUSH_KEY);
    return 201;
  });
  await sendIntakePush({ env, db, now: NOW + 1000, fetcher: racing.fetcher, publicKey: PUBLIC });
  assert.deepEqual(stored(database), [], "다른 쓰기가 이김");

  database.prepare("UPDATE settings SET value_json = ? WHERE key = ?").run("깨진 값", PUSH_KEY);
  const failed = await sendIntakePush({ env, db, now: NOW, fetcher: none.fetcher, publicKey: PUBLIC, log: () => {} });
  assert.equal(failed.outcome, "failed");
});
