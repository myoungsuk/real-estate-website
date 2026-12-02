// 집 내놓기 공개 접수 API(worker/work-intake-public.mjs, 설계서 23.6절) 시험. T2-249 ~ T2-255, T2-264(메일), T2-273(하루 상한), T2-274(홈페이지).
// 이름·전화·소재지는 모두 가상 값이다. 실제 Turnstile·D1·메일은 부르지 않는다(가짜 siteverify·가짜 속도 제한·가짜 메일 바인딩만).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { handleRequest } from "../worker/index.mjs";
import { handleIntakeRequest, INTAKE_SITEVERIFY_URL, INTAKE_TURNSTILE_SITE_KEY } from "../worker/work-intake-public.mjs";
import { INTAKE_DAILY_LIMIT, INTAKE_MAIL_FROM, INTAKE_MAIL_TO } from "../worker/work-intake.mjs";
import { NOW, ORIGIN, freshDb, rows, workEnv } from "./work-test-kit.mjs";

const SITE_KEY = "0x-test-site-key";
const SECRET = "test-turnstile-secret-value";
const CODE = "abcdefghjk";
const COMPLEX_CODE = "mnpqrstuvw";
const OFF_CODE = "2345678923";
const POSTER = "11111111-1111-4111-8111-111111111111";
const COMPLEX_POSTER = "22222222-2222-4222-8222-222222222222";
const OFF_POSTER = "33333333-3333-4333-8333-333333333333";
const STAMP = new Date(NOW).toISOString();
const NOT_FOUND = '{"ok":false,"error":{"code":"NOT_FOUND"}}';
const PERSONAL = ["01098765432", "9876", "가상집주인", "가상동네 12", "1203", "가상 메모 글"];

function insertPosters(database) {
  const insert = database.prepare(
    "INSERT INTO intake_posters (id, label, code, active, complex_slug, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  insert.run(POSTER, "가상 유리문", CODE, 1, null, STAMP, STAMP);
  insert.run(COMPLEX_POSTER, "가상 5블록 엘리베이터", COMPLEX_CODE, 1, "leaders-city-5", STAMP, STAMP);
  insert.run(OFF_POSTER, "가상 끈 포스터", OFF_CODE, 0, null, STAMP, STAMP);
}

function fakeRate({ success = true, fail = false } = {}) {
  const calls = [];
  return {
    calls,
    async limit(input) {
      calls.push(input);
      if (fail) throw new TypeError("binding down");
      return { success };
    },
  };
}

function fakeTurnstile(result = { success: true, hostname: "leaderscityhappy.com", action: "intake" }, { status = 200, hang = false, throws = false } = {}) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), signal: init.signal });
    if (throws) throw new TypeError("network");
    if (hang) return new Promise(() => {});
    return new Response(JSON.stringify(result), { status, headers: { "Content-Type": "application/json" } });
  };
  return { calls, fetcher };
}

function setup({ env: extra = {}, rate = fakeRate(), posters = true } = {}) {
  const { database, db } = freshDb();
  if (posters) insertPosters(database);
  const env = workEnv(db, { WORK_INTAKE_ENABLED: "true", TURNSTILE_SECRET_KEY: SECRET, INTAKE_RATE: rate, ...extra });
  return { database, db, env, rate };
}

const BODY = { phone: "010-9876-5432", noticeAck: true, turnstileToken: "token-ok" };

async function call(env, { method = "POST", code = CODE, body = BODY, headers = {}, turnstile = fakeTurnstile(), now = NOW, raw, ctx, log, pushFetch, pushPublicKey } = {}) {
  const logs = [];
  const init = { method, headers: method === "POST" ? { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.7", ...headers } : headers };
  if (method === "POST" || method === "PUT") init.body = raw ?? JSON.stringify(body);
  const request = new Request(`${ORIGIN}/api/intake/${code}`, init);
  const response = await handleIntakeRequest(request, env, ctx, {
    now: () => now, log: log ?? ((entry) => logs.push(entry)), turnstileFetch: turnstile.fetcher, siteKey: SITE_KEY, turnstileTimeoutMs: 50,
    createMailMessage: (from, to, raw) => ({ from, to, raw }),
    pushFetch: pushFetch ?? (async () => { throw new Error("이 시험은 푸시 서비스를 부르지 않아야 함"); }), pushPublicKey,
  });
  const text = await response.text();
  return { response, status: response.status, text, json: text ? JSON.parse(text) : null, logs, turnstile };
}

const intakeCount = (database) => rows(database, "SELECT count(*) AS n FROM intakes")[0].n;

function insertIntakes(database, count, createdAt, extra = {}) {
  const insert = database.prepare(
    "INSERT INTO intakes (id, source, phone_digits, created_at, updated_at, deleted_at, purge_after, deleted_reason) VALUES (?, 'site', '01000000000', ?, ?, ?, ?, ?)",
  );
  for (let index = 0; index < count; index += 1) {
    insert.run(crypto.randomUUID(), createdAt, createdAt, extra.deletedAt ?? null, extra.purgeAfter ?? null, extra.reason ?? null);
  }
}

test("T2-249 GET: 살아 있는 코드·단지 포스터·홈페이지는 200, 그 밖은 모두 바이트까지 같은 404, 헤더 no-store·noindex", async () => {
  const { env, database } = setup();
  const glass = await call(env, { method: "GET" });
  assert.equal(glass.status, 200);
  assert.deepEqual(glass.json, { ok: true, siteKey: SITE_KEY, complexSlug: null });
  assert.equal(glass.response.headers.get("Cache-Control"), "no-store");
  assert.equal(glass.response.headers.get("X-Robots-Tag"), "noindex");
  assert.equal(glass.response.headers.get("Content-Type"), "application/json; charset=utf-8");
  assert.equal(glass.response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.ok(!glass.text.includes("가상 유리문"), "포스터 이름은 공개 응답에 없음");

  assert.deepEqual((await call(env, { method: "GET", code: COMPLEX_CODE })).json, { ok: true, siteKey: SITE_KEY, complexSlug: "leaders-city-5" });
  assert.deepEqual((await call(env, { method: "GET", code: "site" })).json, { ok: true, siteKey: SITE_KEY, complexSlug: null });

  // 공개 목록에서 빠진 단지는 미리 고르지 않는다.
  database.prepare("UPDATE intake_posters SET complex_slug = 'gone-complex' WHERE id = ?").run(COMPLEX_POSTER);
  assert.deepEqual((await call(env, { method: "GET", code: COMPLEX_CODE })).json, { ok: true, siteKey: SITE_KEY, complexSlug: null });

  const notFound = async (label, targetEnv, code) => {
    const result = await call(targetEnv, { method: "GET", code });
    assert.equal(result.status, 404, label);
    assert.equal(result.text, NOT_FOUND, label);
    assert.equal(result.response.headers.get("Cache-Control"), "no-store", label);
    assert.equal(result.response.headers.get("X-Robots-Tag"), "noindex", label);
  };
  for (const code of ["ABCDEFGHJK", "abcdefghj", "abcdefghjkl", "abcdefgh1k", "zzzzzzzzzz", OFF_CODE, "site/x", "%2e%2e"]) {
    await notFound(code, env, code);
  }
  database.prepare("UPDATE settings SET value_json = 'false' WHERE key = 'intake_site_enabled'").run();
  await notFound("홈페이지 끔", env, "site");
  await notFound("접수함 켜기 값 없음", { ...env, WORK_INTAKE_ENABLED: undefined }, CODE);
  await notFound("켜기 값 'TRUE'", { ...env, WORK_INTAKE_ENABLED: "TRUE" }, CODE);
  await notFound("업무 도구 꺼짐", { ...env, WORK_TOOLS_ENABLED: undefined }, CODE);
  database.prepare("UPDATE settings SET value_json = '11' WHERE key = 'schema_version'").run();
  await notFound("구조 번호 11", env, CODE);
  database.prepare("UPDATE settings SET value_json = '13' WHERE key = 'schema_version'").run();
  await notFound("구조 번호 13", env, CODE);
});

test("T2-249 켜졌는데 Turnstile 비밀 키·속도 제한 바인딩·공개 키가 없으면 GET·POST 모두 503 INTAKE_CONFIG_MISSING, 다른 방식은 405", async () => {
  const { env, db } = setup();
  for (const [label, broken] of [["비밀 키", { TURNSTILE_SECRET_KEY: undefined }], ["바인딩", { INTAKE_RATE: undefined }], ["D1", { WORK_DB: undefined }]]) {
    for (const method of ["GET", "POST"]) {
      const before = db.stats.statements;
      const result = await call({ ...env, ...broken }, { method });
      assert.equal(result.status, 503, `${label} ${method}`);
      assert.deepEqual(result.json, { ok: false, error: { code: "INTAKE_CONFIG_MISSING" } });
      assert.equal(result.response.headers.get("Retry-After"), "60");
      assert.equal(db.stats.statements, before, "D1을 읽지 않음");
    }
  }
  const noKey = await handleIntakeRequest(new Request(`${ORIGIN}/api/intake/${CODE}`), env, undefined, { siteKey: "" });
  assert.equal(noKey.status, 503);
  for (const method of ["PUT", "DELETE", "PATCH", "HEAD"]) {
    const response = await handleIntakeRequest(new Request(`${ORIGIN}/api/intake/${CODE}`, { method }), env, undefined, { siteKey: SITE_KEY });
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get("Allow"), "GET, POST");
  }
});

test("T2-250 POST 정상: 201 { ok: true }만, 1행(new·안내 확인 서버 시각), 포스터 건수 +1, siteverify에 idempotency_key·remoteip", async () => {
  const { env, database, rate } = setup();
  const result = await call(env, {
    body: { ...BODY, ownerName: " 가상집주인 ", dealKind: "monthly_rent", complexSlug: "leaders-city-5", dong: "503", ho: "1203", tenure: "public_rent", areaClass: 84, priceMan: 3000, rentMan: 80, moveWhen: "within_3m", callTime: "evening", message: "가상 메모 글 900101-1234567" },
  });
  assert.equal(result.status, 201);
  assert.equal(result.text, '{"ok":true}');
  const [row] = rows(database, "SELECT * FROM intakes");
  assert.equal(row.status, "new");
  assert.equal(row.source, "poster");
  assert.equal(row.poster_id, POSTER);
  assert.equal(row.phone_digits, "01098765432");
  assert.equal(row.owner_name, "가상집주인");
  assert.equal(row.complex_slug, "leaders-city-5");
  assert.equal(row.place, "");
  assert.equal(row.tenure, "public_rent");
  assert.equal(row.rent_man, 80);
  assert.equal(row.notice_ack_at, STAMP);
  assert.equal(row.created_at, STAMP);
  assert.ok(!row.message.includes("1234567"), "주민번호 꼴은 가려서 저장");
  const [poster] = rows(database, "SELECT received_count, last_received_at FROM intake_posters WHERE id = ?", POSTER);
  assert.deepEqual(poster, { received_count: 1, last_received_at: STAMP });

  assert.deepEqual(rate.calls, [{ key: "intake:203.0.113.7" }]);
  const [verify] = result.turnstile.calls;
  assert.equal(verify.url, INTAKE_SITEVERIFY_URL);
  assert.equal(verify.body.secret, SECRET);
  assert.equal(verify.body.response, "token-ok");
  assert.equal(verify.body.remoteip, "203.0.113.7");
  assert.match(verify.body.idempotency_key, /^[0-9a-f-]{36}$/u);
  assert.deepEqual(result.logs, [{ event: "intake", outcome: "saved", step: "save", posterId: POSTER }]);
  assert.equal(rows(database, "SELECT count(*) AS n FROM audit_events")[0].n, 0, "공개 접수는 감사 없음");

  // 5블록이 아니면 분양·공공임대 칸은 버린다. 단지를 고르면 소재지는 버린다.
  await call(env, { body: { ...BODY, complexSlug: "leaders-city-4", tenure: "sale_unit", place: "가상동네 12" } });
  const second = rows(database, "SELECT tenure, place FROM intakes WHERE complex_slug = 'leaders-city-4'")[0];
  assert.deepEqual(second, { tenure: "", place: "" });
});

test("T2-251 Turnstile 실패·hostname·action 다름·토큰 없음은 400, 5xx·3초 넘김·internal-error는 503, 모두 저장 0", async () => {
  const { env, database } = setup();
  const cases = [
    ["실패", fakeTurnstile({ success: false, "error-codes": ["invalid-input-response"] }), 400, "INTAKE_CHECK_FAILED"],
    ["hostname", fakeTurnstile({ success: true, hostname: "evil.example", action: "intake" }), 400, "INTAKE_CHECK_FAILED"],
    ["action", fakeTurnstile({ success: true, hostname: "leaderscityhappy.com", action: "login" }), 400, "INTAKE_CHECK_FAILED"],
    ["5xx", fakeTurnstile({}, { status: 502 }), 503, "INTAKE_CHECK_UNAVAILABLE"],
    ["넘김", fakeTurnstile({}, { hang: true }), 503, "INTAKE_CHECK_UNAVAILABLE"],
    ["네트워크", fakeTurnstile({}, { throws: true }), 503, "INTAKE_CHECK_UNAVAILABLE"],
    ["internal-error", fakeTurnstile({ success: false, "error-codes": ["internal-error"] }), 503, "INTAKE_CHECK_UNAVAILABLE"],
  ];
  for (const [label, turnstile, status, code] of cases) {
    const result = await call(env, { turnstile });
    assert.equal(result.status, status, label);
    assert.equal(result.json.error.code, code, label);
    assert.ok(!JSON.stringify(result.logs).includes(SECRET), "비밀 키는 로그에 없음");
    assert.ok(!JSON.stringify(result.logs).includes("token-ok"), "토큰은 로그에 없음");
  }
  const timed = await call(env, { turnstile: fakeTurnstile({}, { hang: true }) });
  assert.equal(timed.turnstile.calls[0].signal.aborted, true, "넘기면 요청을 끊음");
  for (const token of [undefined, "", "x".repeat(2049), 5]) {
    const turnstile = fakeTurnstile();
    const result = await call(env, { body: { ...BODY, turnstileToken: token }, turnstile });
    assert.equal(result.status, 400);
    assert.equal(result.json.error.code, "INTAKE_CHECK_FAILED");
    assert.equal(turnstile.calls.length, 0, "토큰이 없으면 siteverify를 부르지 않음");
  }
  assert.equal(intakeCount(database), 0);
  assert.equal(rows(database, "SELECT received_count FROM intake_posters WHERE id = ?", POSTER)[0].received_count, 0);
});

test("T2-252 숨은 칸을 채우면 201 같은 본문, 저장 0, siteverify·속도 제한 안 부름, 로그 INTAKE_HONEYPOT만", async () => {
  const { env, database, rate } = setup();
  const result = await call(env, { body: { ...BODY, website: "http://spam.example" } });
  assert.equal(result.status, 201);
  assert.equal(result.text, '{"ok":true}');
  assert.equal(intakeCount(database), 0);
  assert.equal(result.turnstile.calls.length, 0);
  assert.equal(rate.calls.length, 0);
  assert.deepEqual(result.logs, [{ event: "intake", outcome: "INTAKE_HONEYPOT", step: "honeypot" }]);
  // 하루 상한에 세지 않는다: 29건 + 숨은 칸 → 정상 1건은 저장된다.
  insertIntakes(database, INTAKE_DAILY_LIMIT - 1, STAMP);
  await call(env, { body: { ...BODY, website: "x" } });
  assert.equal((await call(env)).status, 201);
});

test("T2-253 속도 제한 거절 429·바인딩 오류 503, 오늘 30건 429 INTAKE_DAILY_LIMIT, 어제 30건이면 저장(한국 날짜 경계)", async () => {
  const limited = setup({ rate: fakeRate({ success: false }) });
  const result = await call(limited.env);
  assert.equal(result.status, 429);
  assert.equal(result.json.error.code, "INTAKE_RATE_LIMITED");
  assert.equal(result.turnstile.calls.length, 0);
  assert.equal(intakeCount(limited.database), 0);

  const broken = setup({ rate: fakeRate({ fail: true }) });
  const down = await call(broken.env);
  assert.equal(down.status, 503);
  assert.equal(down.json.error.code, "INTAKE_UNAVAILABLE");

  // NOW = 2026-11-17 14:00 KST. 오늘 0시(KST) = 2026-11-16T15:00Z.
  const today = setup();
  insertIntakes(today.database, 30, "2026-11-16T15:00:00.000Z");
  const full = await call(today.env);
  assert.equal(full.status, 429);
  assert.equal(full.json.error.code, "INTAKE_DAILY_LIMIT");
  assert.equal(full.turnstile.calls.length, 0);
  assert.equal(intakeCount(today.database), 30);

  const yesterday = setup();
  insertIntakes(yesterday.database, 30, "2026-11-16T14:59:59.999Z");
  assert.equal((await call(yesterday.env)).status, 201);
});

test("T2-273 하루 상한은 지운 접수도 센다", async () => {
  const { env, database } = setup();
  insertIntakes(database, 30, STAMP, { deletedAt: STAMP, purgeAfter: STAMP, reason: "user" });
  const result = await call(env);
  assert.equal(result.status, 429);
  assert.equal(result.json.error.code, "INTAKE_DAILY_LIMIT");
});

test("T2-254 Origin·Content-Type·8KB·JSON·허용 밖 칸·입력 틀림, 모두 저장 0·D1 쓰기 0", async () => {
  const { env, database } = setup();
  const expect = async (label, options, status, code) => {
    const result = await call(env, options);
    assert.equal(result.status, status, label);
    assert.equal(result.json.error.code, code, label);
    return result;
  };
  await expect("Origin 다름", { headers: { Origin: "https://evil.example" } }, 403, "ORIGIN_DENIED");
  const noOrigin = await handleIntakeRequest(new Request(`${ORIGIN}/api/intake/${CODE}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(BODY),
  }), env, undefined, { siteKey: SITE_KEY, turnstileFetch: fakeTurnstile().fetcher });
  assert.equal(noOrigin.status, 403);
  await expect("Content-Type", { headers: { "Content-Type": "text/plain" } }, 415, "UNSUPPORTED_MEDIA_TYPE");
  await expect("Content-Length 큼", { headers: { "Content-Length": "9000" } }, 413, "PAYLOAD_TOO_LARGE");
  await expect("JSON 아님", { raw: "{phone" }, 400, "VALIDATION_FAILED");
  await expect("배열", { raw: "[]" }, 400, "VALIDATION_FAILED");
  const unknown = await expect("허용 밖 칸", { body: { ...BODY, isAdmin: true } }, 400, "VALIDATION_FAILED");
  assert.ok(!unknown.text.includes("isAdmin"), "모르는 칸 이름은 되돌려 주지 않음");
  const bad = await expect("전화 틀림", { body: { ...BODY, phone: "1234" } }, 400, "VALIDATION_FAILED");
  assert.deepEqual(bad.json.error.fields, ["phone"]);
  const notice = await expect("안내 확인 없음", { body: { ...BODY, noticeAck: false } }, 400, "INTAKE_NOTICE_REQUIRED");
  assert.deepEqual(notice.json.error.fields, ["noticeAck"]);
  await expect("목록 밖 단지", { body: { ...BODY, complexSlug: "gone-complex" } }, 400, "VALIDATION_FAILED");

  // 8KB를 넘는 스트림은 끝까지 읽지 않는다.
  let pulled = 0;
  const stream = new ReadableStream({
    pull(controller) {
      pulled += 1;
      if (pulled > 100) {
        controller.close();
        return;
      }
      controller.enqueue(new TextEncoder().encode("x".repeat(1024)));
    },
  });
  const big = await handleIntakeRequest(new Request(`${ORIGIN}/api/intake/${CODE}`, {
    method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json" }, body: stream, duplex: "half",
  }), env, undefined, { siteKey: SITE_KEY, turnstileFetch: fakeTurnstile().fetcher });
  assert.equal(big.status, 413);
  assert.ok(pulled < 20, `8KB 근처에서 멈춤(읽은 조각 ${pulled})`);
  assert.equal(intakeCount(database), 0);
});

test("T2-255 공개 요청 로그에 전화·이름·소재지·동·호수·하실 말씀·IP·토큰·Origin 원문 없음, 감사 0줄", async () => {
  const { env, database } = setup();
  const logs = [];
  const log = (entry) => logs.push(entry);
  const full = { ...BODY, ownerName: "가상집주인", place: "가상동네 12", dong: "503", ho: "1203", message: "가상 메모 글" };
  await call(env, { body: full, log });
  await call(env, { body: { ...full, website: "x" }, log });
  await call(env, { body: full, log, turnstile: fakeTurnstile({ success: false }) });
  await call(env, { body: { ...full, phone: "12" }, log });
  await call(env, { body: full, log, headers: { Origin: "https://evil.example" } });
  await call(env, { body: full, log, code: OFF_CODE });
  const text = JSON.stringify(logs);
  for (const value of [...PERSONAL, "203.0.113.7", "token-ok", "evil.example", SECRET]) assert.ok(!text.includes(value), value);
  for (const entry of logs) assert.deepEqual(Object.keys(entry).filter((key) => !["event", "outcome", "step", "posterId", "errorName"].includes(key)), []);
  assert.equal(rows(database, "SELECT count(*) AS n FROM audit_events")[0].n, 0);
});

test("T2-274 홈페이지 접수: 켬은 201·source site·poster_id NULL, 끔은 404·저장 없음, 포스터 29 + 홈페이지 1 뒤 31번째는 429", async () => {
  const { env, database } = setup();
  assert.equal((await call(env, { code: "site" })).status, 201);
  assert.deepEqual(rows(database, "SELECT source, poster_id FROM intakes"), [{ source: "site", poster_id: null }]);
  database.prepare("UPDATE settings SET value_json = 'false' WHERE key = 'intake_site_enabled'").run();
  const off = await call(env, { code: "site" });
  assert.equal(off.status, 404);
  assert.equal(off.text, NOT_FOUND);
  assert.equal(intakeCount(database), 1);
  database.prepare("UPDATE settings SET value_json = 'true' WHERE key = 'intake_site_enabled'").run();
  for (let index = 0; index < 29; index += 1) assert.equal((await call(env)).status, 201);
  assert.equal((await call(env)).json.error.code, "INTAKE_DAILY_LIMIT");
  assert.equal((await call(env, { code: "site" })).json.error.code, "INTAKE_DAILY_LIMIT");
  assert.throws(() => database.prepare("INSERT INTO intakes (id, poster_id, source, phone_digits, created_at, updated_at) VALUES ('x', ?, 'site', '01000000000', ?, ?)").run(POSTER, STAMP, STAMP), /CHECK/u);
});

test("T2-264 알림 메일: 첫 접수 1통, 10분 안 안 보냄, 동시 둘 1통, 하루 21번째 안 보냄, 바인딩 없음 건너뜀, 보내기 오류 로그", async () => {
  const sent = [];
  const mail = { send: async (message) => { sent.push(message); } };
  const { env, database } = setup({ env: { INTAKE_MAIL: mail } });
  const waits = [];
  const ctx = { waitUntil: (promise) => waits.push(promise) };
  const first = await call(env, { ctx, body: { ...BODY, ownerName: "가상집주인", place: "가상동네 12", message: "가상 메모 글" } });
  assert.equal(first.status, 201);
  await Promise.all(waits);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].from, INTAKE_MAIL_FROM);
  assert.equal(sent[0].to, INTAKE_MAIL_TO);
  const raw = typeof sent[0].raw === "string" ? sent[0].raw : "";
  assert.ok(raw.includes(`To: ${INTAKE_MAIL_TO}`));
  const decoded = Buffer.from(raw.split("\r\n\r\n")[1].replace(/\r\n/gu, ""), "base64").toString("utf8");
  assert.match(decoded, /새 접수가 1건/u);
  // Message-ID는 무작위 UUID라 '1203' 같은 글이 우연히 들 수 있어 빼고 본다.
  const rawWithoutId = raw.replace(/Message-ID: <[^>]*>/u, "");
  assert.notEqual(rawWithoutId, raw, "Message-ID 줄이 있음");
  for (const value of PERSONAL.concat("가상 유리문")) assert.ok(!rawWithoutId.includes(value) && !decoded.includes(value), value);

  await call(env, { now: NOW + 9 * 60 * 1000 });
  assert.equal(sent.length, 1, "10분 안");
  await call(env, { now: NOW + 10 * 60 * 1000 });
  assert.equal(sent.length, 2, "10분 지나면 다시");

  // 동시에 둘: 같은 값을 읽은 두 요청 중 하나만 바꾼다.
  const at = NOW + 30 * 60 * 1000;
  await Promise.all([call(env, { now: at }), call(env, { now: at })]);
  assert.equal(sent.length, 3, "동시 둘이면 1통");

  // 하루 20통 다 보냈으면 안 보냄.
  database.prepare("UPDATE settings SET value_json = ? WHERE key = 'intake_mail_last_at'").run(JSON.stringify({ at: "2026-11-17T01:00:00.000Z", day: "2026-11-17", count: 20 }));
  await call(env, { now: NOW + 60 * 60 * 1000 });
  assert.equal(sent.length, 3, "하루 21번째");

  const noBinding = setup();
  assert.equal((await call(noBinding.env)).status, 201);
  assert.equal(rows(noBinding.database, "SELECT value_json FROM settings WHERE key = 'intake_mail_last_at'")[0].value_json, "null");

  const failing = setup({ env: { INTAKE_MAIL: { send: async () => { throw new Error("mail down 01098765432"); } } } });
  const failed = await call(failing.env);
  assert.equal(failed.status, 201);
  assert.deepEqual(failed.logs.at(-1), { event: "intake", outcome: "INTAKE_MAIL_FAILED", step: "mail", errorName: "Error" });
});

test("index.mjs: /api/intake/ 아래만 접수 처리로 보내고 나머지는 ASSETS", async () => {
  const { env } = setup();
  const assetCalls = [];
  const withAssets = { ...env, ASSETS: { fetch: async (request) => { assetCalls.push(new URL(request.url).pathname); return new Response("asset"); } } };
  // 켜기 전(T2-271): GET·POST 모두 404.
  const before = { ...withAssets, WORK_INTAKE_ENABLED: undefined };
  for (const method of ["GET", "POST"]) {
    const response = await handleRequest(new Request(`${ORIGIN}/api/intake/aaaaaaaaaa`, { method }), before, undefined);
    assert.equal(response.status, 404, method);
    assert.equal(await response.text(), NOT_FOUND);
  }
  // 켜는 PR ⑤부터 공개 키 상수가 차 있다: 켜기 값·비밀 키가 있으면 없는 포스터 코드는 404(같은 바이트), 비밀 키가 빠지면 503 INTAKE_CONFIG_MISSING.
  assert.match(INTAKE_TURNSTILE_SITE_KEY, /^0x[0-9A-Za-z_-]{20,}$/u);
  const enabled = await handleRequest(new Request(`${ORIGIN}/api/intake/aaaaaaaaaa`), withAssets, undefined);
  assert.equal(enabled.status, 404);
  assert.equal(await enabled.text(), NOT_FOUND);
  const noSecret = await handleRequest(new Request(`${ORIGIN}/api/intake/aaaaaaaaaa`), { ...withAssets, TURNSTILE_SECRET_KEY: undefined }, undefined);
  assert.equal(noSecret.status, 503);
  assert.equal((await noSecret.json()).error.code, "INTAKE_CONFIG_MISSING");
  for (const path of ["/api/intake", "/api/intakex/a", "/sell/"]) {
    assert.equal(await (await handleRequest(new Request(`${ORIGIN}${path}`), withAssets)).text(), "asset", path);
  }
  const config = JSON.parse((await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8")).replace(/^\s*\/\/.*$/gmu, ""));
  assert.deepEqual(config.ratelimits, [{ name: "INTAKE_RATE", namespace_id: "1012", simple: { limit: 3, period: 60 } }]);
  assert.deepEqual(config.send_email, [{ name: "INTAKE_MAIL", destination_address: INTAKE_MAIL_TO }], "메일 바인딩은 받는 주소 상수 한 곳에만");
});

test("휴대폰 푸시: 저장한 뒤에만 내용 없는 푸시를 보내고(이름·전화 없음), 푸시가 실패해도 201, 숨은 칸·Turnstile 실패는 보내지 않음", async () => {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pushPublicKey = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url");
  const { env, database } = setup({ env: { WORK_PUSH_VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d } });
  const sub = { id: "sub-1", endpoint: "https://fcm.googleapis.com/fcm/send/" + "e".repeat(30), createdAt: STAMP, lastOkAt: null, failCount: 0 };
  database.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('push_subscriptions', ?, ?)").run(JSON.stringify([sub]), STAMP);
  const calls = [];
  const pushFetch = async (url, init) => { calls.push({ url, init }); return new Response(null, { status: 201 }); };

  const ok = await call(env, { body: { ...BODY, ownerName: "가상집주인" }, pushFetch, pushPublicKey });
  assert.equal(ok.status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, sub.endpoint);
  assert.equal(calls[0].init.body, undefined, "본문 없음");
  assert.ok(!JSON.stringify(calls[0].init.headers).includes("가상집주인") && !JSON.stringify(calls[0].init.headers).includes("9876"));

  await call(env, { body: { ...BODY, website: "spam" }, pushFetch, pushPublicKey });
  await call(env, { turnstile: fakeTurnstile({ success: false }), pushFetch, pushPublicKey });
  assert.equal(calls.length, 1, "저장하지 않은 요청은 보내지 않음");

  const down = await call(env, { pushFetch: async () => { throw new TypeError("network"); }, pushPublicKey });
  assert.equal(down.status, 201, "푸시가 실패해도 접수는 성공");
  assert.deepEqual(down.logs.at(-1), { event: "intake", outcome: "INTAKE_PUSH_FAILED", step: "push", failed: 1 });
});

test("T2-253 하루 상한 경쟁: 세기 뒤 넣기 전에 30건이 차면 batch 첫 문장이 막아 429, 저장 0·포스터 건수 그대로", async () => {
  const { database, env } = setup();
  const turnstile = fakeTurnstile();
  const inner = turnstile.fetcher;
  // Turnstile 확인은 하루 상한을 센 뒤에 온다. 그 사이에 다른 접수 30건이 들어온 것으로 한다.
  turnstile.fetcher = async (url, init) => {
    insertIntakes(database, INTAKE_DAILY_LIMIT, STAMP);
    return inner(url, init);
  };
  const result = await call(env, { turnstile });
  assert.equal(result.status, 429, result.text);
  assert.equal(result.json.error.code, "INTAKE_DAILY_LIMIT");
  assert.equal(intakeCount(database), INTAKE_DAILY_LIMIT);
  assert.equal(rows(database, "SELECT received_count FROM intake_posters WHERE id = ?", POSTER)[0].received_count, 0);
});

test("저장 batch가 상한과 상관없이 실패하면 503 INTAKE_UNAVAILABLE", async () => {
  const { database, db, env } = setup();
  db.batch = async () => { throw new Error("d1 down"); };
  const result = await call(env);
  assert.equal(result.status, 503);
  assert.equal(result.json.error.code, "INTAKE_UNAVAILABLE");
  assert.equal(intakeCount(database), 0);
});
