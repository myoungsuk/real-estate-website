// 집 내놓기 접수함 관리 API·90일 정리·대시보드 칸·0012 구조 시험(worker/work-intake.mjs, 설계서 23.4 ~ 23.10절).
// T2-247, T2-256 ~ T2-263, T2-273 ~ T2-275. 이름·전화·소재지는 모두 가상 값이다. 실제 원격 D1·외부 요청을 부르지 않는다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { INTAKE_CODE_ALPHABET } from "../src/lib/work/intake-form.mjs";
import { handleIntakeRequest } from "../worker/work-intake-public.mjs";
import { createIntakeCode, expireIntakes, INTAKE_POSTER_MAX } from "../worker/work-intake.mjs";
import { runIntakeExpire } from "../worker/work-scheduled.mjs";
import { NOW, ORIGIN, OWNER, allMigrationSql, applyMigrationsAfter, createD1, freshDb, migrationFiles, nextUuid, rows, work, workEnv } from "./work-test-kit.mjs";

const DAY = 24 * 60 * 60 * 1000;
const STAMP = new Date(NOW).toISOString();
const PHONE = "01098765432";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
// 03:00 KST 차례(18:00 UTC).
const CRON_NOW = Date.parse("2026-11-17T18:00:00.000Z");

const setup = (extra = {}) => {
  const { database, db } = freshDb();
  return { database, db, env: workEnv(db, { WORK_INTAKE_ENABLED: "true", ...extra }) };
};

function addIntake(database, values = {}) {
  const id = values.id ?? nextUuid();
  const row = {
    poster_id: null, source: "site", status: "new", phone_digits: PHONE, owner_name: "가상집주인", deal_kind: "sale", complex_slug: null,
    place: "가상동네 12번지 가상빌라 앞 골목 안쪽 집", dong: "503", ho: "1203", tenure: "", area_class: 84, price_man: 45000, rent_man: null,
    move_when: "within_3m", call_time: "evening", message: "가상 메모 글", notice_ack_at: STAMP, created_at: STAMP, updated_at: STAMP,
    deleted_at: null, purge_after: null, deleted_reason: null, ...values,
  };
  delete row.id;
  const columns = Object.keys(row);
  database.prepare(`INSERT INTO intakes (id, ${columns.join(", ")}) VALUES (?, ${columns.map(() => "?").join(", ")})`).run(id, ...Object.values(row));
  return id;
}

const intakeRow = (database, id) => rows(database, "SELECT * FROM intakes WHERE id = ?", id)[0];
const auditActions = (database) => rows(database, "SELECT action, target_type, reason FROM audit_events ORDER BY seq").map((row) => row.action);
const auditRows = (database) => rows(database, "SELECT action, target_type, target_id, reason, actor_email FROM audit_events ORDER BY seq");
const NOT_IN_AUDIT = [PHONE, "9876", "5432", "가상집주인", "가상동네", "1203", "가상 메모 글", "가상 유리문"];
function assertAuditClean(database) {
  // 무작위 UUID(포스터·접수 ID)의 16진수에 '1203' 같은 글이 우연히 들 수 있어 UUID는 빼고 본다(2026-12-01 CI에서 한 번 떨어짐).
  const text = JSON.stringify(rows(database, "SELECT * FROM audit_events")).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gu, "");
  for (const value of NOT_IN_AUDIT) assert.ok(!text.includes(value), `감사에 ${value} 없음`);
}

test("T2-247 0012를 0011 DB(휴지통 묶음·행이 있는 상태)에 적용: 구조 12, 표·색인 4개, 공용 휴지통 표 글·행 수 그대로, 옛 묶음 12·되살리기 됨, CHECK", async () => {
  assert.equal(migrationFiles.at(-1), "0012_intake.sql");
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  for (const sql of allMigrationSql.slice(0, -1)) database.exec(sql);
  const db = createD1(database);
  database.prepare("INSERT INTO notes (id, body, source, version, created_at, updated_at) VALUES ('n-old', '가상 지운 메모', 'manual', 1, ?, ?)").run(STAMP, STAMP);
  // 0011 때 코드와 같은 꼴로 메모 하나를 휴지통에 넣는다(묶음 번호는 그 순간 settings 값 11, 행은 notes 칸 전부).
  const columns = rows(database, "PRAGMA table_info(notes)").map((column) => column.name);
  const batchId = nextUuid();
  await db.batch([
    db.prepare("INSERT INTO trash_batches (id, kind, target_id, label, schema_version, deleted_at, deleted_by, request_id, purge_after)"
      + " SELECT ?, 'note', id, body, (SELECT CAST(value_json AS INTEGER) FROM settings WHERE key = 'schema_version'), ?, ?, 'req-old', ? FROM notes WHERE id = ?")
      .bind(batchId, STAMP, OWNER, new Date(NOW + 7 * DAY).toISOString(), "n-old"),
    db.prepare(`INSERT INTO trash_rows (batch_id, table_name, op, row_id, row_json) SELECT ?, 'notes', 'row', id, json_object(${columns.map((name) => `'${name}', ${name}`).join(", ")}) FROM notes WHERE id = ?`)
      .bind(batchId, "n-old"),
    db.prepare("DELETE FROM notes WHERE id = 'n-old'"),
  ]);
  assert.equal(rows(database, "SELECT schema_version FROM trash_batches")[0].schema_version, 11);
  const trashSql = rows(database, "SELECT name, sql FROM sqlite_master WHERE tbl_name IN ('trash_batches', 'trash_rows') ORDER BY name");
  const trashCounts = () => rows(database, "SELECT (SELECT count(*) FROM trash_batches) AS batches, (SELECT count(*) FROM trash_rows) AS rows")[0];
  const countsBefore = trashCounts();

  applyMigrationsAfter(database, "0011_memo_blocks.sql");
  assert.equal(rows(database, "SELECT value_json FROM settings WHERE key = 'schema_version'")[0].value_json, "12");
  assert.deepEqual(rows(database, "SELECT name, sql FROM sqlite_master WHERE tbl_name IN ('trash_batches', 'trash_rows') ORDER BY name"), trashSql);
  assert.deepEqual(trashCounts(), countsBefore);
  assert.equal(rows(database, "SELECT schema_version FROM trash_batches")[0].schema_version, 12);
  assert.deepEqual(rows(database, "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'intake%' ORDER BY name").map((row) => row.name),
    ["intake_posters", "intake_spam_months", "intakes"]);
  assert.deepEqual(rows(database, "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'intakes' AND sql IS NOT NULL ORDER BY name").map((row) => row.name),
    ["idx_intakes_created", "idx_intakes_poster", "idx_intakes_purge", "idx_intakes_status"]);
  assert.deepEqual(rows(database, "SELECT key, value_json FROM settings WHERE key LIKE 'intake_%' ORDER BY key"),
    [{ key: "intake_mail_last_at", value_json: "null" }, { key: "intake_site_enabled", value_json: "true" }]);
  assert.deepEqual(rows(database, "PRAGMA foreign_key_check"), []);
  assert.equal(rows(database, "PRAGMA integrity_check")[0].integrity_check, "ok");
  for (const sql of [
    "INSERT INTO intakes (id, phone_digits, created_at, updated_at) VALUES ('x', '1012345678', 'a', 'a')",
    "INSERT INTO intakes (id, phone_digits, created_at, updated_at) VALUES ('x', '010-1234-5678', 'a', 'a')",
    "INSERT INTO intakes (id, phone_digits, created_at, updated_at) VALUES ('x', NULL, 'a', 'a')",
    "INSERT INTO intakes (id, phone_digits, status, created_at, updated_at) VALUES ('x', '01012345678', 'done', 'a', 'a')",
    "INSERT INTO intakes (id, phone_digits, deleted_at, created_at, updated_at) VALUES ('x', '01012345678', 'a', 'a', 'a')",
    "INSERT INTO intakes (id, phone_digits, owner_name, created_at, updated_at) VALUES ('x', '01012345678', '" + "가".repeat(21) + "', 'a', 'a')",
    "INSERT INTO intake_posters (id, label, code, created_at, updated_at) VALUES ('p', '', 'abcdefghjk', 'a', 'a')",
    "INSERT INTO intake_posters (id, label, code, created_at, updated_at) VALUES ('p', '가', 'abc', 'a', 'a')",
    "INSERT INTO intake_spam_months (month, count) VALUES ('2026-1', 1)",
  ]) assert.throws(() => database.exec(sql), /CHECK|NOT NULL/u, sql);
  database.exec("INSERT INTO intakes (id, status, phone_digits, created_at, updated_at) VALUES ('m', 'moved', NULL, 'a', 'a')");

  const restored = await work(workEnv(db), `/trash/${batchId}/restore`, { method: "POST", body: {} });
  assert.equal(restored.status, 200, JSON.stringify(restored.json));
  assert.deepEqual([restored.json.data.restored.notes, restored.json.data.remaining], [1, 0]);
  assert.equal(rows(database, "SELECT body FROM notes WHERE id = 'n-old'")[0].body, "가상 지운 메모");
});

test("포스터 코드: 10자, 헷갈리는 글자 없음, 248 이상 바이트는 버림", () => {
  for (let index = 0; index < 50; index += 1) {
    const code = createIntakeCode();
    assert.equal(code.length, 10);
    assert.ok([...code].every((letter) => INTAKE_CODE_ALPHABET.includes(letter)), code);
    assert.ok(!/[01ilo]/u.test(code));
  }
  let calls = 0;
  const bytes = () => {
    calls += 1;
    return calls === 1 ? new Uint8Array(20).fill(250) : Uint8Array.from({ length: 20 }, (_, index) => index);
  };
  assert.equal(createIntakeCode(bytes), INTAKE_CODE_ALPHABET.slice(0, 10));
  assert.equal(calls, 2);
});

test("T2-259 업무 꺼짐·접수함 켜기 값 없음: 503 INTAKE_DISABLED이고 D1을 부르지 않음, 세션 intakeEnabled", async () => {
  const { db, env } = setup({ WORK_INTAKE_ENABLED: undefined });
  const logs = [];
  const before = db.stats.statements;
  for (const [method, path] of [["GET", "/intake"], ["GET", "/intake/posters"], ["POST", "/intake/posters"], ["GET", `/intake/${nextUuid()}`]]) {
    const result = await work(env, path, { method, body: method === "GET" ? undefined : {}, auditLog: (entry) => logs.push(entry) });
    assert.equal(result.status, 503, path);
    assert.equal(result.json.error.code, "INTAKE_DISABLED");
  }
  assert.equal(db.stats.statements, before, "구조 번호도 읽지 않음");
  assert.equal((await work(env, "/session")).json.data.intakeEnabled, false);
  assert.equal((await work({ ...env, WORK_INTAKE_ENABLED: "true" }, "/session")).json.data.intakeEnabled, true);
  const off = await work({ ...env, WORK_TOOLS_ENABLED: undefined, WORK_INTAKE_ENABLED: "true" }, "/intake");
  assert.equal(off.json.error.code, "WORK_DISABLED");
});

test("T2-256 포스터: 만들기·고치기·끄기·켜기·다시 만들기·지우기, 목록 밖 slug 400, 31번째 409, version 409, 감사 poster.*", async () => {
  const { database, env } = setup();
  const glass = await work(env, "/intake/posters", { method: "POST", body: { label: "가상 유리문" } });
  assert.equal(glass.status, 201, JSON.stringify(glass.json));
  const poster = glass.json.data.poster;
  assert.match(poster.id, UUID);
  assert.deepEqual({ ...poster, id: undefined, url: undefined }, {
    id: undefined, url: undefined, label: "가상 유리문", active: true, complexSlug: null, tearStrips: true, mgmtStamp: false,
    receivedCount: 0, lastReceivedAt: null, codeChangedAt: null, version: 1,
  });
  const code = poster.url.split("?p=")[1];
  assert.match(poster.url, /^https:\/\/leaderscityhappy\.com\/sell\/\?p=[23456789abcdefghjkmnpqrstuvwxyz]{10}$/u);
  const complex = await work(env, "/intake/posters", { method: "POST", body: { label: "가상 5블록", complexSlug: "leaders-city-5", tearStrips: false, mgmtStamp: true } });
  assert.deepEqual([complex.json.data.poster.complexSlug, complex.json.data.poster.tearStrips, complex.json.data.poster.mgmtStamp], ["leaders-city-5", false, true]);
  for (const body of [{ label: "가", complexSlug: "gone-complex" }, { label: "" }, { label: "가".repeat(31) }, { label: "가\n나" }, { label: "가", tearStrips: "yes" }, { label: "가", code: "abc" }]) {
    assert.equal((await work(env, "/intake/posters", { method: "POST", body })).status, 400, JSON.stringify(body));
  }

  const list = await work(env, "/intake/posters");
  assert.equal(list.json.data.items.length, 2);
  assert.deepEqual(list.json.data.site, { enabled: true, receivedCount: 0, lastReceivedAt: null });

  const off = await work(env, `/intake/posters/${poster.id}`, { method: "PATCH", body: { version: 1, active: false, label: "가상 유리문 2" } });
  assert.equal(off.status, 200);
  assert.deepEqual([off.json.data.poster.active, off.json.data.poster.label, off.json.data.poster.version], [false, "가상 유리문 2", 2]);
  const stale = await work(env, `/intake/posters/${poster.id}`, { method: "PATCH", body: { version: 1, active: true } });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error.code, "VERSION_CONFLICT");
  assert.equal((await work(env, `/intake/posters/${poster.id}`, { method: "PATCH", body: { version: 2, active: true } })).json.data.poster.active, true);

  // 다시 만들기: 옛 코드 404, 새 코드 200, 건수 그대로.
  database.prepare("UPDATE intake_posters SET received_count = 4 WHERE id = ?").run(poster.id);
  const rotated = await work(env, `/intake/posters/${poster.id}/rotate`, { method: "POST", body: { version: 3 } });
  assert.equal(rotated.status, 200);
  const newCode = rotated.json.data.poster.url.split("?p=")[1];
  assert.notEqual(newCode, code);
  assert.equal(rotated.json.data.poster.receivedCount, 4);
  assert.equal(rotated.json.data.poster.codeChangedAt, STAMP);
  const publicEnv = { ...env, TURNSTILE_SECRET_KEY: "test-secret", INTAKE_RATE: { limit: async () => ({ success: true }) } };
  const get = (value) => handleIntakeRequest(new Request(`${ORIGIN}/api/intake/${value}`), publicEnv, undefined, { siteKey: "k" });
  assert.equal((await get(code)).status, 404);
  assert.equal((await get(newCode)).status, 200);

  // 지우기: 그 포스터의 접수는 poster_id NULL(source poster 그대로).
  const intakeId = addIntake(database, { source: "poster", poster_id: poster.id });
  assert.equal((await work(env, `/intake/posters/${poster.id}?version=3`, { method: "DELETE" })).status, 409);
  assert.equal((await work(env, `/intake/posters/${poster.id}?version=4`, { method: "DELETE" })).status, 200);
  assert.deepEqual(rows(database, "SELECT source, poster_id FROM intakes WHERE id = ?", intakeId)[0], { source: "poster", poster_id: null });
  assert.equal((await work(env, `/intake/posters/${poster.id}?version=4`, { method: "DELETE" })).status, 404);
  assert.equal((await work(env, "/intake/posters/not-a-uuid", { method: "PATCH", body: { version: 1, active: false } })).status, 404);

  // 30개까지.
  for (let index = 0; index < INTAKE_POSTER_MAX - 1; index += 1) {
    assert.equal((await work(env, "/intake/posters", { method: "POST", body: { label: `가상 ${index}` } })).status, 201);
  }
  const over = await work(env, "/intake/posters", { method: "POST", body: { label: "가상 넘침" } });
  assert.equal(over.status, 409);
  assert.equal(over.json.error.code, "POSTER_LIMIT_REACHED");
  assert.equal(rows(database, "SELECT count(*) AS n FROM intake_posters")[0].n, INTAKE_POSTER_MAX);

  const actions = auditActions(database);
  for (const action of ["poster.create", "poster.update", "poster.rotate", "poster.delete"]) assert.ok(actions.includes(action), action);
  assert.ok(rows(database, "SELECT reason FROM audit_events WHERE action = 'poster.update'").some((row) => row.reason === "label active=0"));
  assertAuditClean(database);
});

test("T2-257 목록·보기·상태 바꾸기: 호수 없음·끝 4자리·소재지 20자, counts 넷, 감사 result_count만, 같은 번호 손님 5명, moved 400", async () => {
  const { database, env } = setup();
  const first = addIntake(database, { created_at: new Date(NOW - 2 * DAY).toISOString() });
  const second = addIntake(database, { ho: "", status: "contacted", source: "poster", created_at: new Date(NOW - DAY).toISOString() });
  addIntake(database, { status: "moved", phone_digits: null, owner_name: "", place: "", dong: "", ho: "" });
  for (let index = 0; index < 6; index += 1) {
    database.prepare("INSERT INTO customers (id, display_name, phone_digits, status, version, created_at, updated_at) VALUES (?, ?, ?, 'consulting', 1, ?, ?)")
      .run(nextUuid(), `가상손님${index}`, PHONE, STAMP, new Date(NOW - index * 1000).toISOString());
  }

  const list = await work(env, "/intake");
  assert.equal(list.status, 200, JSON.stringify(list.json));
  const data = list.json.data;
  assert.deepEqual(data.counts, { new: 1, contacted: 1, held: 0, moved: 1 });
  assert.equal(data.spamThisMonth, 0);
  assert.equal(data.items.length, 3);
  const item = data.items.find((entry) => entry.id === first);
  assert.equal(item.phoneLast4, "5432");
  assert.equal(item.place, "가상동네 12번지 가상빌라 앞 골목 안쪽 집".slice(0, 20));
  assert.equal(item.place.length, 20);
  assert.equal(item.hasHo, true);
  assert.equal("ho" in item, false);
  assert.equal("phoneDigits" in item, false);
  assert.equal("message" in item, false);
  assert.equal(item.daysLeft, 88);
  assert.equal(data.items.find((entry) => entry.id === second).hasHo, false);
  assert.ok(!JSON.stringify(data).includes("1203"), "목록 응답에 호수 없음");
  assert.ok(!JSON.stringify(data).includes(PHONE), "목록 응답에 전체 번호 없음");

  const filtered = await work(env, "/intake?status=contacted");
  assert.deepEqual(filtered.json.data.items.map((entry) => entry.id), [second]);
  assert.equal((await work(env, "/intake?status=bogus")).status, 400);
  const paged = await work(env, "/intake?limit=1");
  assert.equal(paged.json.data.items.length, 1);
  const next = await work(env, `/intake?limit=1&cursor=${encodeURIComponent(paged.json.data.nextCursor)}`);
  assert.equal(next.json.data.items.length, 1);
  assert.notEqual(next.json.data.items[0].id, paged.json.data.items[0].id);

  const view = await work(env, `/intake/${first}`);
  assert.equal(view.status, 200);
  assert.equal(view.json.data.intake.ho, "1203");
  assert.equal(view.json.data.intake.phoneDigits, PHONE);
  assert.equal(view.json.data.sameCustomers.length, 5);
  assert.equal(view.json.data.sameCustomers[0].displayName, "가상손님0");

  const changed = await work(env, `/intake/${first}`, { method: "PATCH", body: { version: 1, status: "held" } });
  assert.equal(changed.status, 200);
  assert.deepEqual([changed.json.data.intake.status, changed.json.data.intake.version], ["held", 2]);
  assert.equal((await work(env, `/intake/${first}`, { method: "PATCH", body: { version: 1, status: "new" } })).status, 409);
  assert.equal((await work(env, `/intake/${first}`, { method: "PATCH", body: { version: 2, status: "moved" } })).status, 400);
  const movedId = rows(database, "SELECT id FROM intakes WHERE status = 'moved'")[0].id;
  assert.equal((await work(env, `/intake/${movedId}`, { method: "PATCH", body: { version: 1, status: "new" } })).status, 400);

  const audits = auditRows(database);
  assert.deepEqual(audits.filter((row) => row.action === "intake.list").map((row) => row.reason), ["result_count=3", "result_count=1", "result_count=1", "result_count=1"]);
  assert.ok(audits.some((row) => row.action === "intake.view" && row.target_id === first));
  assert.ok(audits.some((row) => row.action === "intake.update" && row.reason === "status=held"));
  assertAuditClean(database);
});

test("T2-258 손님으로 옮기기 — 새 손님 + 거래: 한 batch, needs에 접수 글, 매매 seller·월세 landlord, 접수 개인 칸 비움, 감사 넷", async () => {
  const { database, env } = setup();
  const id = addIntake(database, { complex_slug: "leaders-city-5", place: "", tenure: "public_rent", deal_kind: "sale" });
  const moved = await work(env, `/intake/${id}/move`, {
    method: "POST",
    body: { version: 1, target: "new", makeDeal: true, deal: { title: "가상 5블록 503동 매매", dealType: "sale", propertyKind: "housing", propertyLabel: "리더스시티 5블록" } },
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  const { customerId, dealId } = moved.json.data;
  const customer = rows(database, "SELECT display_name, phone_digits, needs, status, last_contact_on, retention_until FROM customers WHERE id = ?", customerId)[0];
  assert.equal(customer.display_name, "가상집주인");
  assert.equal(customer.phone_digits, PHONE);
  assert.equal(customer.status, "consulting");
  assert.equal(customer.last_contact_on, "2026-11-17");
  assert.equal(customer.retention_until, "2027-11-17");
  assert.match(customer.needs, /^\[집 내놓기 접수\]\n거래: 매매\n단지: 리더스시티 5블록\n동·호수: 503동 1203호\n구분: 공공임대/u);
  assert.equal(rows(database, "SELECT title FROM deals WHERE id = ?", dealId)[0].title, "가상 5블록 503동 매매");
  assert.deepEqual(rows(database, "SELECT customer_id, role FROM deal_parties WHERE deal_id = ?", dealId), [{ customer_id: customerId, role: "seller" }]);
  const after = intakeRow(database, id);
  assert.deepEqual(
    [after.status, after.customer_id, after.phone_digits, after.owner_name, after.place, after.dong, after.ho, after.price_man, after.message, after.version],
    ["moved", customerId, null, "", "", "", "", null, "", 2],
  );
  assert.deepEqual(auditActions(database), ["intake.move", "customer.create", "deal.create"]);
  assertAuditClean(database);
  assert.equal((await work(env, `/intake/${id}/move`, { method: "POST", body: { version: 2, target: "new", makeDeal: false } })).status, 400);

  // 월세 → landlord, 거래 제목에 호수가 있으면 400.
  const rent = addIntake(database, { deal_kind: "monthly_rent", rent_man: 80, price_man: 3000 });
  const withHo = await work(env, `/intake/${rent}/move`, {
    method: "POST", body: { version: 1, target: "new", makeDeal: true, deal: { title: "가상 1203호 월세", dealType: "monthly_rent", propertyKind: "housing", propertyLabel: "" } },
  });
  assert.equal(withHo.status, 400);
  assert.deepEqual(withHo.json.error.details, ["deal.title"]);
  // 물건 이름에 접수 호수 숫자만 있어도(호 글자 없이) 400, 띄어 쓴 '숫자 호'도 400.
  const labelHo = await work(env, `/intake/${rent}/move`, {
    method: "POST", body: { version: 1, target: "new", makeDeal: true, deal: { title: "가상 월세", dealType: "monthly_rent", propertyKind: "housing", propertyLabel: "가상빌라 1203" } },
  });
  assert.equal(labelHo.status, 400);
  assert.deepEqual(labelHo.json.error.details, ["deal.propertyLabel"]);
  const spacedHo = await work(env, `/intake/${rent}/move`, {
    method: "POST", body: { version: 1, target: "new", makeDeal: true, deal: { title: "가상 77 호 월세", dealType: "monthly_rent", propertyKind: "housing", propertyLabel: "" } },
  });
  assert.equal(spacedHo.status, 400);
  assert.deepEqual(spacedHo.json.error.details, ["deal.title"]);
  const rentMoved = await work(env, `/intake/${rent}/move`, {
    method: "POST", body: { version: 1, target: "new", displayName: "가상 월세 집주인", makeDeal: true, deal: { title: "가상 월세", dealType: "monthly_rent", propertyKind: "housing", propertyLabel: "" } },
  });
  assert.equal(rentMoved.status, 200, JSON.stringify(rentMoved.json));
  assert.equal(rows(database, "SELECT display_name FROM customers WHERE id = ?", rentMoved.json.data.customerId)[0].display_name, "가상 월세 집주인");
  assert.equal(rows(database, "SELECT role FROM deal_parties WHERE deal_id = ?", rentMoved.json.data.dealId)[0].role, "landlord");

  // 거래 없이 옮기기 + 이름 없는 접수는 "접수 11월 17일".
  const bare = addIntake(database, { owner_name: "" });
  const bareMoved = await work(env, `/intake/${bare}/move`, { method: "POST", body: { version: 1, target: "new", makeDeal: false } });
  assert.equal(bareMoved.json.data.dealId, null);
  assert.equal(rows(database, "SELECT display_name FROM customers WHERE id = ?", bareMoved.json.data.customerId)[0].display_name, "접수 11월 17일");

  // 중간 실패면 아무것도 바뀌지 않음: 다른 화면이 먼저 고친 상황.
  const race = addIntake(database);
  const db = env.WORK_DB;
  db.beforeNextBatch = () => database.prepare("UPDATE intakes SET version = 5 WHERE id = ?").run(race);
  const customersBefore = rows(database, "SELECT count(*) AS n FROM customers")[0].n;
  const conflict = await work(env, `/intake/${race}/move`, { method: "POST", body: { version: 1, target: "new", makeDeal: true, deal: { title: "가상", dealType: "sale", propertyKind: "housing", propertyLabel: "" } } });
  assert.equal(conflict.status, 409);
  assert.equal(rows(database, "SELECT count(*) AS n FROM customers")[0].n, customersBefore);
  assert.equal(intakeRow(database, race).phone_digits, PHONE);
});

test("손님으로 옮기기 — 오피스텔 거래는 일정 기준(scheduleTarget)을 받아 deals에 넣고, 없거나 오피스텔이 아닌데 보내면 400", async () => {
  const { database, env } = setup();
  const id = addIntake(database, { deal_kind: "jeonse", complex_slug: null, place: "가상 오피스텔" });
  const deal = { title: "가상 오피스텔 전세", dealType: "jeonse", propertyKind: "officetel", propertyLabel: "가상 오피스텔" };
  const missing = await work(env, `/intake/${id}/move`, { method: "POST", body: { version: 1, target: "new", makeDeal: true, deal } });
  assert.equal(missing.status, 400);
  assert.deepEqual(missing.json.error.details, ["scheduleTarget"]);
  const notOfficetel = await work(env, `/intake/${id}/move`, { method: "POST", body: { version: 1, target: "new", makeDeal: true, deal: { ...deal, propertyKind: "housing", scheduleTarget: "housing" } } });
  assert.equal(notOfficetel.status, 400);
  assert.equal(intakeRow(database, id).status, "new");
  const moved = await work(env, `/intake/${id}/move`, { method: "POST", body: { version: 1, target: "new", makeDeal: true, deal: { ...deal, scheduleTarget: "housing" } } });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.deepEqual(rows(database, "SELECT property_kind, schedule_target FROM deals WHERE id = ?", moved.json.data.dealId), [{ property_kind: "officetel", schedule_target: "housing" }]);
});

test("T2-259 손님으로 옮기기 — 기존 손님에 메모(주민번호 꼴 가림), 손님 칸 그대로 / 없는 손님 404·접수 그대로", async () => {
  const { database, env } = setup();
  const customerId = nextUuid();
  database.prepare("INSERT INTO customers (id, display_name, phone_digits, needs, status, version, created_at, updated_at) VALUES (?, '가상기존손님', '01011112222', '원래 요구', 'consulting', 1, ?, ?)")
    .run(customerId, STAMP, STAMP);
  const id = addIntake(database, { message: "가상 메모 글 900101-1234567" });
  const moved = await work(env, `/intake/${id}/move`, { method: "POST", body: { version: 1, target: "existing", customerId, makeDeal: false } });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.equal(moved.json.data.customerId, customerId);
  const [note] = rows(database, "SELECT title, body, customer_id FROM notes WHERE customer_id = ?", customerId);
  assert.equal(note.title, "집 내놓기 접수");
  assert.ok(note.body.includes("하실 말씀: 가상 메모 글"));
  assert.ok(!note.body.includes("1234567"));
  assert.deepEqual(rows(database, "SELECT display_name, phone_digits, needs FROM customers WHERE id = ?", customerId)[0],
    { display_name: "가상기존손님", phone_digits: "01011112222", needs: "원래 요구" });
  assert.deepEqual(auditActions(database), ["intake.move", "note.create"]);

  const other = addIntake(database);
  const missing = await work(env, `/intake/${other}/move`, { method: "POST", body: { version: 1, target: "existing", customerId: nextUuid(), makeDeal: false } });
  assert.equal(missing.status, 404);
  assert.equal(intakeRow(database, other).status, "new");
  assert.equal((await work(env, `/intake/${other}/move`, { method: "POST", body: { version: 1, target: "existing", makeDeal: false } })).status, 400);
  assert.equal((await work(env, `/intake/${other}/move`, { method: "POST", body: { version: 1, target: "new", customerId, makeDeal: false } })).status, 400);
});

test("T2-260 지우기 → 휴지통 → 되살리기 → 다시 지우기 → 영구 삭제(확인 글자 틀림 → 맞음), 공용 휴지통 표 그대로", async () => {
  const { database, env } = setup();
  const id = addIntake(database);
  const nameless = addIntake(database, { owner_name: "", created_at: "2026-12-01T05:03:00.000Z" });
  const trashCount = () => rows(database, "SELECT (SELECT count(*) FROM trash_batches) + (SELECT count(*) FROM trash_rows) AS n")[0].n;
  const before = trashCount();
  assert.equal((await work(env, `/intake/${id}`, { method: "DELETE" })).status, 400, "version 없음");
  const removed = await work(env, `/intake/${id}?version=1`, { method: "DELETE" });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.json.data, { deletedAt: STAMP, purgeAfter: new Date(NOW + 7 * DAY).toISOString() });
  await work(env, `/intake/${nameless}?version=1`, { method: "DELETE" });
  const row = intakeRow(database, id);
  assert.deepEqual([row.deleted_reason, row.purge_after], ["user", new Date(NOW + 7 * DAY).toISOString()]);

  const trash = await work(env, "/intake/trash");
  assert.equal(trash.status, 200);
  assert.deepEqual(trash.json.data.items.map((item) => item.label).sort(), ["접수 · 12월 1일 14:03", "접수 · 가상집주인"]);
  assert.deepEqual(trash.json.data.items.map((item) => item.daysLeft), [7, 7]);
  assert.ok(rows(database, "SELECT reason FROM audit_events WHERE action = 'intake.list'").some((entry) => entry.reason === "trash result_count=2"));
  assert.equal((await work(env, `/intake/${id}`)).status, 404, "지운 접수는 보기 404");

  const restored = await work(env, `/intake/${id}/restore`, { method: "POST", body: {} });
  assert.equal(restored.status, 200);
  const back = intakeRow(database, id);
  assert.deepEqual([back.id, back.created_at, back.deleted_at, back.purge_after, back.deleted_reason], [id, STAMP, null, null, null]);
  assert.equal((await work(env, `/intake/${id}/restore`, { method: "POST", body: {} })).status, 404);

  assert.equal((await work(env, `/intake/${id}/purge`, { method: "DELETE", body: { confirm: "영구 삭제" } })).status, 404, "지우지 않은 접수는 404");
  const version = back.version;
  await work(env, `/intake/${id}?version=${version}`, { method: "DELETE" });
  assert.equal((await work(env, `/intake/${id}/purge`, { method: "DELETE", body: { confirm: "영구삭제" } })).status, 400);
  assert.ok(intakeRow(database, id));
  assert.equal((await work(env, `/intake/${id}/purge`, { method: "DELETE", body: { confirm: "영구 삭제" } })).status, 200);
  assert.equal(intakeRow(database, id), undefined);
  assert.equal(trashCount(), before);
  const actions = auditActions(database);
  for (const action of ["intake.delete", "intake.restore", "intake.purge"]) assert.ok(actions.includes(action), action);
  assertAuditClean(database);
});

test("T2-275 장난 접수: 휴지통 spam·이번 달 1 → 되살리면 0(0 아래 없음) → 다시 spam → 다른 달 따로, moved는 409", async () => {
  const { database, env } = setup();
  const id = addIntake(database);
  const spam = await work(env, `/intake/${id}/spam`, { method: "POST", body: { version: 1 } });
  assert.equal(spam.status, 200);
  assert.equal(intakeRow(database, id).deleted_reason, "spam");
  assert.deepEqual(rows(database, "SELECT month, count FROM intake_spam_months"), [{ month: "2026-11", count: 1 }]);
  assert.equal((await work(env, "/intake")).json.data.spamThisMonth, 1);
  assert.equal((await work(env, "/intake/trash")).json.data.items[0].reason, "spam");
  await work(env, `/intake/${id}/restore`, { method: "POST", body: {} });
  assert.deepEqual(rows(database, "SELECT count FROM intake_spam_months"), [{ count: 0 }]);
  // 0 아래로는 안 감.
  database.prepare("UPDATE intakes SET deleted_at = ?, purge_after = ?, deleted_reason = 'spam' WHERE id = ?").run(STAMP, STAMP, id);
  await work(env, `/intake/${id}/restore`, { method: "POST", body: {} });
  assert.deepEqual(rows(database, "SELECT count FROM intake_spam_months"), [{ count: 0 }]);
  // 다른 달.
  const december = Date.parse("2026-12-02T01:00:00.000Z");
  await work(env, `/intake/${id}/spam`, { method: "POST", body: { version: intakeRow(database, id).version }, now: december });
  assert.deepEqual(rows(database, "SELECT month, count FROM intake_spam_months ORDER BY month"), [{ month: "2026-11", count: 0 }, { month: "2026-12", count: 1 }]);
  const moved = addIntake(database, { status: "moved", phone_digits: null });
  const refused = await work(env, `/intake/${moved}/spam`, { method: "POST", body: { version: 1 } });
  assert.equal(refused.status, 409);
  assert.equal(refused.json.error.code, "INTAKE_ALREADY_MOVED");
  const actions = auditActions(database);
  assert.ok(actions.includes("intake.spam") && actions.includes("intake.restore"));
  assertAuditClean(database);
});

test("T2-273 지운 접수·90일로 간 접수는 목록·거르기·보기·바꾸기·옮기기·대시보드에 없고 휴지통에만, ALIVE 상수 한 곳", async () => {
  const { database, env } = setup();
  const alive = addIntake(database);
  const removed = addIntake(database, { deleted_at: STAMP, purge_after: STAMP, deleted_reason: "user" });
  const expired = addIntake(database, { deleted_at: STAMP, purge_after: STAMP, deleted_reason: "expired" });
  const list = await work(env, "/intake");
  assert.deepEqual(list.json.data.items.map((item) => item.id), [alive]);
  assert.deepEqual(list.json.data.counts, { new: 1, contacted: 0, held: 0, moved: 0 });
  assert.deepEqual((await work(env, "/intake?status=new")).json.data.items.map((item) => item.id), [alive]);
  for (const id of [removed, expired]) {
    assert.equal((await work(env, `/intake/${id}`)).status, 404);
    assert.equal((await work(env, `/intake/${id}`, { method: "PATCH", body: { version: 1, status: "held" } })).status, 404);
    assert.equal((await work(env, `/intake/${id}/move`, { method: "POST", body: { version: 1, target: "new", makeDeal: false } })).status, 404);
    assert.equal((await work(env, `/intake/${id}/spam`, { method: "POST", body: { version: 1 } })).status, 404);
  }
  assert.deepEqual((await work(env, "/intake/trash")).json.data.items.map((item) => item.id).sort(), [removed, expired].sort());
  const dashboard = await work(env, "/dashboard");
  assert.equal(dashboard.json.data.intake.newCount, 1);

  const source = await readFile(new URL("../worker/work-intake.mjs", import.meta.url), "utf8");
  assert.equal(source.split("deleted_at IS NULL").length - 1, 1, "살아 있는 조건 글은 ALIVE 상수 한 곳");
  assert.match(source, /const ALIVE = "deleted_at IS NULL";/u);
  const publicSource = await readFile(new URL("../worker/work-intake-public.mjs", import.meta.url), "utf8");
  assert.ok(!/deleted_ats+IS/u.test(publicSource), "공개 모듈은 지운 접수를 거르지 않음(하루 상한은 지운 것도 셈)");
});

test("T2-274 PATCH /intake/site: 감사 intake.site, 포스터 목록 site 칸이 홈페이지 접수 수를 셈", async () => {
  const { database, env } = setup();
  addIntake(database, { source: "site", created_at: "2026-11-16T01:00:00.000Z" });
  addIntake(database, { source: "site", created_at: STAMP, deleted_at: STAMP, purge_after: STAMP, deleted_reason: "user" });
  const off = await work(env, "/intake/site", { method: "PATCH", body: { enabled: false } });
  assert.equal(off.status, 200);
  assert.deepEqual(off.json.data.site, { enabled: false, receivedCount: 2, lastReceivedAt: STAMP });
  assert.equal(rows(database, "SELECT value_json FROM settings WHERE key = 'intake_site_enabled'")[0].value_json, "false");
  assert.deepEqual(auditRows(database).map((row) => [row.action, row.reason]), [["intake.site", "enabled=false"]]);
  assert.equal((await work(env, "/intake/site", { method: "PATCH", body: { enabled: "no" } })).status, 400);
  assert.equal((await work(env, "/intake/site", { method: "PATCH", body: {} })).status, 400);
  assert.equal((await work(env, "/intake/site")).status, 405);
});

test("T2-261 03:00 90일 정리: 89일 남김, 90일 지난 new·contacted·held 휴지통, moved 지움, purge_after 지난 것 영구 삭제, 켜기 값 없어도 돎, 구조 11 건너뜀", async () => {
  const { database, db } = setup({ WORK_INTAKE_ENABLED: undefined });
  const ago = (days) => new Date(CRON_NOW - days * DAY).toISOString();
  const keep = addIntake(database, { created_at: ago(89) });
  const old = ["new", "contacted", "held"].map((status) => addIntake(database, { status, created_at: ago(91) }));
  const oldMoved = addIntake(database, { status: "moved", phone_digits: null, created_at: ago(91) });
  const due = addIntake(database, { deleted_at: ago(8), purge_after: ago(1), deleted_reason: "user" });
  const notDue = addIntake(database, { deleted_at: ago(1), purge_after: new Date(CRON_NOW + 6 * DAY).toISOString(), deleted_reason: "user" });
  const logs = [];
  const result = await runIntakeExpire(db, CRON_NOW, (entry) => logs.push(entry), () => "fixed");
  assert.deepEqual(result, { outcome: "ok", expired: 3, movedDeleted: 1, purged: 1, backlog: false });
  assert.equal(intakeRow(database, keep).deleted_at, null);
  for (const id of old) {
    const row = intakeRow(database, id);
    assert.deepEqual([row.deleted_reason, row.deleted_at, row.purge_after], ["expired", new Date(CRON_NOW).toISOString(), new Date(CRON_NOW + 7 * DAY).toISOString()]);
  }
  assert.equal(intakeRow(database, oldMoved), undefined);
  assert.equal(intakeRow(database, due), undefined);
  assert.ok(intakeRow(database, notDue));
  const audits = rows(database, "SELECT action, actor_email, target_id, request_id, reason FROM audit_events ORDER BY seq");
  assert.deepEqual(audits.filter((row) => row.action === "intake.expire").map((row) => row.target_id).sort(), [...old].sort());
  assert.ok(audits.every((row) => row.actor_email === "system:cron" && row.request_id === "cron-fixed"));
  assert.deepEqual(audits.filter((row) => row.action === "intake.purge").map((row) => [row.target_id, row.reason]), [[due, "user"]]);
  assert.deepEqual(logs, [{ event: "intake_expire", expired: 3, movedDeleted: 1, purged: 1, left: false }]);

  assert.deepEqual(await runIntakeExpire(db, CRON_NOW + 60 * 60 * 1000, () => {}), { outcome: "skipped" }, "03:00 차례가 아니면 건너뜀");
  database.prepare("UPDATE settings SET value_json = '11' WHERE key = 'schema_version'").run();
  addIntake(database, { created_at: ago(200) });
  assert.deepEqual(await runIntakeExpire(db, CRON_NOW, () => {}), { outcome: "skipped" });
  const broken = { prepare: () => { throw new Error("down"); }, batch: async () => { throw new Error("down"); } };
  const failedLogs = [];
  assert.deepEqual(await runIntakeExpire(broken, CRON_NOW, (entry) => failedLogs.push(entry)), { outcome: "failed" });
  assert.deepEqual(failedLogs, [{ event: "intake_expire", level: "warn", code: "INTAKE_EXPIRE_FAILED" }]);
});

test("T2-261 1,050건이면 100 × 10번 뒤 멈추고 INTAKE_EXPIRE_BACKLOG", async () => {
  const { database, db } = setup();
  const insert = database.prepare("INSERT INTO intakes (id, phone_digits, created_at, updated_at) VALUES (?, '01000000000', ?, ?)");
  const old = new Date(CRON_NOW - 100 * DAY).toISOString();
  for (let index = 0; index < 1050; index += 1) insert.run(`i-${String(index).padStart(4, "0")}`, old, old);
  const logs = [];
  const result = await runIntakeExpire(db, CRON_NOW, (entry) => logs.push(entry), () => "fixed");
  assert.equal(result.expired, 1000);
  assert.equal(result.backlog, true);
  assert.equal(logs[0].code, "INTAKE_EXPIRE_BACKLOG");
  assert.equal(rows(database, "SELECT count(*) AS n FROM intakes WHERE deleted_at IS NULL")[0].n, 50);
  assert.equal(rows(database, "SELECT count(*) AS n FROM audit_events WHERE action = 'intake.expire'")[0].n, 1000);
});

test("T2-262 90일로 휴지통에 간 접수를 되살리면 다음 03:00에 다시 휴지통(새 purge_after)", async () => {
  const { database, db, env } = setup();
  const id = addIntake(database, { created_at: new Date(CRON_NOW - 95 * DAY).toISOString() });
  await expireIntakes(db, CRON_NOW);
  assert.equal(intakeRow(database, id).deleted_reason, "expired");
  assert.equal((await work(env, `/intake/${id}/restore`, { method: "POST", body: {}, now: CRON_NOW + 60 * 1000 })).status, 200);
  assert.equal(intakeRow(database, id).deleted_at, null);
  const nextDay = CRON_NOW + DAY;
  await expireIntakes(db, nextDay);
  const row = intakeRow(database, id);
  assert.deepEqual([row.deleted_reason, row.purge_after], ["expired", new Date(nextDay + 7 * DAY).toISOString()]);
});

test("T2-263 대시보드 intake 칸: 켜짐(새 3건)·꺼짐·D1 오류는 이 칸만, limitReachedToday", async () => {
  const { database, db, env } = setup();
  const oldest = new Date(NOW - 3 * DAY).toISOString();
  addIntake(database, { created_at: oldest });
  addIntake(database);
  addIntake(database);
  addIntake(database, { status: "contacted" });
  const on = await work(env, "/dashboard");
  assert.equal(on.status, 200);
  assert.deepEqual(on.json.data.intake, { ok: true, newCount: 3, oldestNewAt: oldest, limitReachedToday: false });
  assert.equal((await work({ ...env, WORK_INTAKE_ENABLED: undefined }, "/dashboard")).json.data.intake.code, "INTAKE_DISABLED");
  const insert = database.prepare("INSERT INTO intakes (id, phone_digits, created_at, updated_at) VALUES (?, '01000000000', ?, ?)");
  for (let index = 0; index < 27; index += 1) insert.run(`d-${index}`, STAMP, STAMP);
  assert.equal((await work(env, "/dashboard")).json.data.intake.limitReachedToday, true);

  const failing = {
    ...db,
    prepare: (sql) => (sql.includes("FROM intakes") ? { bind: () => failing.prepare(sql), first: async () => { throw new Error("down"); } } : db.prepare(sql)),
  };
  const broken = await work({ ...env, WORK_DB: failing }, "/dashboard");
  assert.equal(broken.status, 200);
  assert.deepEqual(broken.json.data.intake, { ok: false, code: "STORAGE_UNAVAILABLE" });
  assert.equal(broken.json.data.tasks.ok, true, "다른 칸 그대로");
});

test("T2-261 경계: 꼭 90일은 남기고 90일 + 1초는 휴지통", async () => {
  const { database, db } = setup();
  const exact = addIntake(database, { created_at: new Date(CRON_NOW - 90 * DAY).toISOString() });
  const over = addIntake(database, { created_at: new Date(CRON_NOW - 90 * DAY - 1000).toISOString() });
  const result = await expireIntakes(db, CRON_NOW, () => "fixed");
  assert.equal(result.expired, 1);
  assert.equal(intakeRow(database, exact).deleted_at, null);
  assert.equal(intakeRow(database, over).deleted_reason, "expired");
});

test("상태 바꾸기 뒤 다시 읽기 전에 다른 화면이 지우면 500이 아니라 404", async () => {
  const { database, db, env } = setup();
  const id = addIntake(database);
  const original = db.batch;
  db.batch = async (statements) => {
    const result = await original(statements);
    if (statements.some((statement) => statement._sql.startsWith("UPDATE intakes SET status"))) {
      db.batch = original;
      database.prepare("UPDATE intakes SET deleted_at = ?, purge_after = ?, deleted_reason = 'user' WHERE id = ?").run(STAMP, STAMP, id);
    }
    return result;
  };
  const changed = await work(env, `/intake/${id}`, { method: "PATCH", body: { version: 1, status: "held" } });
  assert.equal(changed.status, 404, JSON.stringify(changed.json));
  assert.equal(db.batch, original, "상태 바꾸기 batch를 거쳤음");
});
