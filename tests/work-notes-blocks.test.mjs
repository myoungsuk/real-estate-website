// 메모 창고 블록·폴더·즐겨찾기·태그·메모 사진(0011, 중개날개 대조표 11위, 설계서 6.18절). 가짜 자료만 쓴다.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { handleAdminApi } from "../worker/admin-api.mjs";
import { runTrashExpire } from "../worker/work-scheduled.mjs";
import { createWorkCsrfToken } from "../worker/work-security.mjs";
import { trashRowsSql } from "../worker/work-trash.mjs";
import {
  NOW, ORIGIN, OWNER, SECRET, allMigrationSql, applyMigrationsAfter, authenticate, createD1, createR2, freshDb, migrationFiles, nextUuid, rows, signToken, work, workEnv,
} from "./work-test-kit.mjs";

const EXPIRE_AT = Date.parse("2026-11-25T18:01:00.000Z"); // 한국 시각 11-26 03:01, 묶음 7일(11-24 14:00) 뒤
const STAMP = new Date(NOW).toISOString();

const bytesOf = (...parts) => new Uint8Array(Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part)))));
const u16be = (n) => [(n >> 8) & 255, n & 255];
const segment = (marker, payload) => bytesOf([0xff, marker, ...u16be(payload.length + 2)], payload);
const APP0 = segment(0xe0, bytesOf("JFIF\u0000", [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const DQT = segment(0xdb, new Uint8Array(65).fill(1));
const SOS = segment(0xda, [1, 1, 0, 0, 0x3f, 0]);
let scanSeed = 0;
// 깨끗한 JPEG(부를 때마다 내용이 조금 달라 SHA-256이 다름)
function jpeg() {
  scanSeed += 1;
  return bytesOf([0xff, 0xd8], APP0, DQT, SOS, new Uint8Array(32 + scanSeed).fill(0x11), [0xff, 0xd9]);
}
const sha = async (bytes) => Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");

function setup({ notePhotos = true, binding = true } = {}) {
  const fresh = freshDb();
  const r2 = createR2();
  const extra = { WORK_FILES_ENABLED: "true" };
  if (notePhotos) extra.WORK_NOTE_PHOTOS_ENABLED = "true";
  if (binding) extra.WORK_FILES = r2;
  return { ...fresh, r2, env: workEnv(fresh.db, extra) };
}

async function uploadTo(env, owner, { bytes = jpeg(), kind = "property_photo", logs = [] } = {}) {
  const headers = {
    "Cf-Access-Jwt-Assertion": await signToken(),
    Origin: ORIGIN,
    "X-Admin-CSRF": await createWorkCsrfToken(OWNER, SECRET, NOW),
    "Content-Type": "image/jpeg",
    "Content-Length": String(bytes.length),
    "X-Work-File-Sha256": await sha(bytes),
    "X-Work-File-Kind": kind,
    "X-Work-Owner": owner,
  };
  const request = new Request(`${ORIGIN}/api/admin/v1/work/files`, { method: "POST", headers, body: bytes });
  const response = await handleAdminApi(request, env, { authenticate, work: { now: () => NOW, auditLog: (entry) => logs.push(entry), randomUUID: nextUuid } });
  return { status: response.status, json: await response.json() };
}

const makeNote = async (env, body) => {
  const created = await work(env, "/notes", { method: "POST", body });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  return created.json.data.note;
};
const makeCustomer = async (env, displayName) => (await work(env, "/customers", { method: "POST", body: { displayName } })).json.data.customer.id;
const makeFolder = async (env, name) => {
  const created = await work(env, "/note-folders", { method: "POST", body: { name } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  return created.json.data.folder;
};
const audit = (database) => rows(database, "SELECT action, target_type, target_id, outcome, reason FROM audit_events ORDER BY seq");
const purge = (env, batchId) => work(env, `/trash/${batchId}`, { method: "DELETE", body: { confirm: "영구 삭제" } });
const restore = (env, batchId) => work(env, `/trash/${batchId}/restore`, { method: "POST", body: {} });
const noteFileRows = (database) => rows(database, "SELECT id, customer_id, deal_id, note_id FROM files WHERE note_id IS NOT NULL ORDER BY id");
const trashFileRows = (database, batchId) => rows(database, "SELECT row_id FROM trash_rows WHERE batch_id = ? AND table_name = 'files' AND op = 'row' ORDER BY row_id", batchId).map((row) => row.row_id);

// ── 마이그레이션 ─────────────────────────────────────────────────────────

test("0011: 옛 메모는 제목 ''·폴더 없음·즐겨찾기 아님·태그 []·블록 없음으로 그대로 읽히고, 적용 전에 지운 메모 묶음도 번호가 지금 번호(0012 뒤 12)로 옮겨져 되살아난다", async () => {
  assert.ok(migrationFiles.includes("0011_memo_blocks.sql"));
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  for (const sql of allMigrationSql.slice(0, 9)) database.exec(sql);
  const db = createD1(database);
  database.prepare("INSERT INTO notes (id, body, source, version, created_at, updated_at) VALUES ('n-keep', '가상 옛 메모', 'manual', 1, ?, ?)").run(STAMP, STAMP);
  database.prepare("INSERT INTO notes (id, body, source, version, created_at, updated_at) VALUES ('n-old', '가상 지운 옛 메모', 'manual', 1, ?, ?)").run(STAMP, STAMP);
  // 0009 때 코드와 같은 꼴로 메모 하나를 휴지통에 넣는다(칸 9개, 묶음 번호는 그 순간 settings 값 9).
  const trash = { batchId: nextUuid() };
  const oldBatch = "INSERT INTO trash_batches (id, kind, target_id, label, schema_version, deleted_at, deleted_by, request_id, purge_after)"
    + " SELECT ?, 'note', id, body, (SELECT CAST(value_json AS INTEGER) FROM settings WHERE key = 'schema_version'), ?, ?, 'req-old', ? FROM notes WHERE id = ?";
  trash.statement = db.prepare(oldBatch).bind(trash.batchId, STAMP, OWNER, new Date(NOW + 7 * 86400000).toISOString(), "n-old");
  const oldCopy = "INSERT INTO trash_rows (batch_id, table_name, op, row_id, row_json) SELECT ?, 'notes', 'row', id, json_object('id', id, 'customer_id', customer_id,"
    + " 'deal_id', deal_id, 'body', body, 'source', source, 'file_id', file_id, 'version', version, 'created_at', created_at, 'updated_at', updated_at) FROM notes WHERE id = ?";
  await db.batch([trash.statement, db.prepare(oldCopy).bind(trash.batchId, "n-old"), db.prepare("DELETE FROM notes WHERE id = 'n-old'")]);
  assert.equal(rows(database, "SELECT schema_version FROM trash_batches")[0].schema_version, 9);

  applyMigrationsAfter(database, "0009_appointments.sql");
  assert.equal(rows(database, "SELECT value_json FROM settings WHERE key = 'schema_version'")[0].value_json, "12");
  assert.equal(rows(database, "SELECT schema_version FROM trash_batches")[0].schema_version, 12);
  assert.deepEqual(rows(database, "SELECT title, blocks_json, folder_id, starred, tags FROM notes WHERE id = 'n-keep'")[0],
    { title: "", blocks_json: null, folder_id: null, starred: 0, tags: "[]" });
  const filled = JSON.parse(rows(database, "SELECT row_json FROM trash_rows WHERE row_id = 'n-old'")[0].row_json);
  assert.deepEqual([filled.title, filled.starred, filled.tags], ["", 0, "[]"], "옛 휴지통 메모 행에 새 칸 기본값");
  assert.ok(rows(database, "PRAGMA table_info(files)").some((column) => column.name === "note_id"));
  assert.deepEqual(rows(database, "PRAGMA foreign_key_check"), []);
  assert.equal(rows(database, "PRAGMA integrity_check")[0].integrity_check, "ok");
  // CHECK: 새 칸의 틀린 값은 DB도 막는다.
  for (const sql of [
    "UPDATE notes SET starred = 2 WHERE id = 'n-keep'",
    "UPDATE notes SET tags = '{}' WHERE id = 'n-keep'",
    "UPDATE notes SET blocks_json = '{\"a\":1}' WHERE id = 'n-keep'",
    "UPDATE notes SET title = '" + "가".repeat(81) + "' WHERE id = 'n-keep'",
    "INSERT INTO note_folders (id, name, created_at, updated_at) VALUES ('f', '', 'x', 'x')",
  ]) assert.throws(() => database.exec(sql), /CHECK/u, sql);
  database.exec("INSERT INTO note_folders (id, name, created_at, updated_at) VALUES ('f1', '가상 폴더', 'x', 'x')");
  assert.throws(() => database.exec("INSERT INTO note_folders (id, name, created_at, updated_at) VALUES ('f2', '가상 폴더', 'x', 'x')"), /UNIQUE/u);

  const restored = await restore(workEnv(db), trash.batchId);
  assert.equal(restored.status, 200, JSON.stringify(restored.json));
  assert.deepEqual([restored.json.data.restored.notes, restored.json.data.remaining], [1, 0]);
  assert.deepEqual(rows(database, "SELECT body, title, starred, tags FROM notes WHERE id = 'n-old'")[0], { body: "가상 지운 옛 메모", title: "", starred: 0, tags: "[]" });
});

// ── 블록 ─────────────────────────────────────────────────────────────────

test("블록 메모: 모든 글 칸의 주민번호를 가리고 읽기 글(body)을 서버가 만들며, 목록에는 블록을 싣지 않고 한 장 보기에서만 준다", async () => {
  const { database, env } = setup();
  const blocks = [
    { type: "heading", text: "  거실  " },
    { type: "check", items: [{ text: "누수", done: true }, { text: "곰팡이", done: false }] },
    { type: "table", header: true, rows: [["항목", "값"], ["계약자", "900101-1234567"]] },
    { type: "callout", tone: "bad", text: "창틀 확인" },
    { type: "divider" },
    { type: "text", text: "본문 900101 2234567" },
    { type: "photo", fileIds: [], caption: "안방" },
  ];
  const note = await makeNote(env, { title: "가상 현장 메모", blocks, tags: ["#현장", "현장", "누수"], body: "무시되는 글" });
  assert.equal(note.body, "■ 거실\n☑ 누수\n☐ 곰팡이\n항목 · 값\n계약자 · ******-*******\n[!] 창틀 확인\n———\n본문 ******-*******\n[사진 0장] 안방");
  assert.deepEqual([note.title, note.tags, note.starred, note.folderId, note.hasBlocks, note.source], ["가상 현장 메모", ["현장", "누수"], false, null, true, "manual"]);
  assert.equal(audit(database).find((entry) => entry.action === "note.create").reason, "rrn_masked=2");
  assert.ok(!rows(database, "SELECT blocks_json FROM notes")[0].blocks_json.includes("1234567"), "저장된 블록에도 가린 값");

  const listed = (await work(env, "/notes?inbox=1")).json.data.items[0];
  assert.equal("blocks" in listed, false);
  assert.equal("blocks_json" in listed, false);
  assert.deepEqual([listed.photoCount, listed.coverFileId, listed.hasBlocks], [0, null, true]);
  const one = await work(env, `/notes/${note.id}`);
  assert.equal(one.json.data.note.blocks[0].text, "거실", "소제목은 한 줄로 정리");
  assert.equal(one.json.data.note.blocks[2].rows[1][1], "******-*******");
  assert.deepEqual(one.json.data.photos, []);
  assert.deepEqual(audit(database).at(-1), { action: "note.view", target_type: "note", target_id: note.id, outcome: "ok", reason: null });

  // 고치기: 블록 메모에 body만 보내면 400(읽기 글과 블록이 어긋나지 않게), 블록을 보내면 body도 새로 만든다.
  const bodyOnly = await work(env, `/notes/${note.id}`, { method: "PATCH", body: { version: 1, body: "다른 글" } });
  assert.deepEqual([bodyOnly.status, bodyOnly.json.error.details], [400, ["body"]]);
  const patched = await work(env, `/notes/${note.id}`, { method: "PATCH", body: { version: 1, blocks: [{ type: "text", text: "새 글" }], title: "" } });
  assert.equal(patched.status, 200, JSON.stringify(patched.json));
  assert.deepEqual([patched.json.data.note.body, patched.json.data.note.title, patched.json.data.note.version], ["새 글", "", 2]);
});

test("블록 검사: 모르는 종류·칸, 빈 읽기 글, 표 모양, 새 메모의 사진 id는 400이고 너무 긴 메모는 400 NOTE_TOO_LONG", async () => {
  const { env } = setup();
  for (const [name, blocks] of [
    ["모르는 종류", [{ type: "video" }]],
    ["모르는 칸", [{ type: "text", text: "가상", color: "red" }]],
    ["체크 항목의 모르는 칸", [{ type: "check", items: [{ text: "가상", done: true, due: "x" }] }]],
    ["빈 읽기 글", [{ type: "divider" }].slice(1)],
    ["표 한 줄", [{ type: "table", header: false, rows: [["a", "b"]] }]],
    ["표 줄 길이 다름", [{ type: "table", header: false, rows: [["a", "b"], ["c"]] }]],
    ["강조 색 모름", [{ type: "callout", tone: "red", text: "가상" }]],
    ["사진 일곱 장", [{ type: "photo", fileIds: Array.from({ length: 7 }, nextUuid), caption: "" }]],
    ["새 메모에 사진 id", [{ type: "photo", fileIds: [nextUuid()], caption: "" }]],
  ]) {
    const result = await work(env, "/notes", { method: "POST", body: { blocks } });
    assert.equal(result.status, 400, name);
    assert.deepEqual(result.json.error.details, ["blocks"], name);
  }
  const long = Array.from({ length: 11 }, () => ({ type: "text", text: "가".repeat(2000) }));
  const tooLong = await work(env, "/notes", { method: "POST", body: { blocks: long } });
  assert.deepEqual([tooLong.status, tooLong.json.error.code], [400, "NOTE_TOO_LONG"]);
  for (const tags of [["a", "b", "c", "d", "e", "f"], ["가".repeat(13)], [""], ["#"]]) {
    assert.equal((await work(env, "/notes", { method: "POST", body: { body: "가상", tags } })).status, 400, JSON.stringify(tags));
  }
});

test("예전 요청은 그대로: 쿼리 없는 목록은 만든 순서, 계약 요약 메모(ai_summary)를 고쳐도 source는 그대로", async () => {
  const { database, env } = setup();
  const first = await makeNote(env, { body: "가상 첫째" });
  const second = await makeNote(env, { body: "가상 둘째" });
  await work(env, `/notes/${first.id}`, { method: "PATCH", body: { version: 1, body: "가상 첫째 고침" }, now: NOW + 60_000 });
  assert.deepEqual((await work(env, "/notes?inbox=1")).json.data.items.map((item) => item.id), [second.id, first.id], "처음 값은 만든 순");
  assert.deepEqual((await work(env, "/notes?inbox=1&sort=updated")).json.data.items.map((item) => item.id), [first.id, second.id], "고친 순");
  assert.equal((await work(env, "/notes?inbox=1&sort=title")).status, 400);
  database.prepare("UPDATE notes SET source = 'ai_summary' WHERE id = ?").run(second.id);
  const patched = await work(env, `/notes/${second.id}`, { method: "PATCH", body: { version: 1, body: "가상 요약 고침" } });
  assert.equal(patched.json.data.note.source, "ai_summary");
  // 고친 순 커서: 다음 쪽도 고친 순을 따른다.
  const page = (await work(env, "/notes?inbox=1&sort=updated&limit=1")).json.data;
  const next = (await work(env, `/notes?inbox=1&sort=updated&limit=1&cursor=${encodeURIComponent(page.nextCursor)}`)).json.data;
  assert.equal(new Set([page.items[0].id, next.items[0].id]).size, 2);
});

// ── 폴더·즐겨찾기·태그 ───────────────────────────────────────────────────

test("폴더: 30개·같은 이름은 409, 이름 바꾸기는 version, 지우면 안의 메모는 미분류로(메모 version 그대로), 감사에는 폴더 id만", async () => {
  const { database, env } = setup();
  const folder = await makeFolder(env, " 가상 현장 ");
  assert.equal(folder.name, "가상 현장");
  const taken = await work(env, "/note-folders", { method: "POST", body: { name: "가상 현장" } });
  assert.deepEqual([taken.status, taken.json.error.code], [409, "FOLDER_NAME_TAKEN"]);
  for (const name of ["", "가".repeat(21), "900101-1234567"]) assert.equal((await work(env, "/note-folders", { method: "POST", body: { name } })).status, 400, name);
  const inFolder = await makeNote(env, { body: "가상 폴더 메모", folderId: folder.id });
  await makeNote(env, { body: "가상 미분류" });
  assert.equal((await work(env, "/notes", { method: "POST", body: { body: "가상", folderId: nextUuid() } })).status, 400);
  const listed = (await work(env, "/note-folders")).json.data;
  assert.deepEqual([listed.items[0].noteCount, listed.unfiledCount, listed.max], [1, 1, 30]);
  assert.deepEqual((await work(env, `/notes?inbox=1&folder=${folder.id}`)).json.data.items.map((item) => item.id), [inFolder.id]);
  assert.equal((await work(env, "/notes?inbox=1&folder=none")).json.data.items.length, 1);

  const renamed = await work(env, `/note-folders/${folder.id}`, { method: "PATCH", body: { version: 1, name: "가상 새 이름", sortOrder: 5 } });
  assert.deepEqual([renamed.status, renamed.json.data.folder.name, renamed.json.data.folder.version, renamed.json.data.folder.sortOrder], [200, "가상 새 이름", 2, 5]);
  assert.equal((await work(env, `/note-folders/${folder.id}`, { method: "PATCH", body: { version: 1, name: "늦음" } })).status, 409);

  for (let index = 1; index < 30; index += 1) await makeFolder(env, `가상 ${index}`);
  const full = await work(env, "/note-folders", { method: "POST", body: { name: "가상 서른하나" } });
  assert.deepEqual([full.status, full.json.error.code], [409, "FOLDER_LIMIT_REACHED"]);

  const removed = await work(env, `/note-folders/${folder.id}`, { method: "DELETE", body: {} });
  assert.deepEqual(removed.json.data, { deleted: true, movedNotes: 1 });
  assert.deepEqual(rows(database, "SELECT folder_id, version FROM notes WHERE id = ?", inFolder.id)[0], { folder_id: null, version: 1 });
  assert.equal(rows(database, "SELECT count(*) AS n FROM trash_batches")[0].n, 0, "폴더는 휴지통에 넣지 않음");
  assert.equal((await work(env, `/note-folders/${folder.id}`, { method: "DELETE", body: {} })).status, 404);
  assert.ok(!JSON.stringify(audit(database)).includes("가상"), "감사에 폴더 이름·메모 내용 없음");
  for (const action of ["note_folder.create", "note_folder.update", "note_folder.delete", "note_folders.list"]) assert.ok(audit(database).some((entry) => entry.action === action), action);
});

test("즐겨찾기·폴더 옮기기(flags)는 version·updated_at을 바꾸지 않고, 태그 목록은 메모 창고 메모만 많이 쓴 순으로 센다", async () => {
  const { database, env } = setup();
  const folder = await makeFolder(env, "가상 폴더");
  const note = await makeNote(env, { body: "가상 메모", tags: ["누수", "계약"] });
  await makeNote(env, { body: "가상 둘", tags: ["누수"] });
  const customerId = await makeCustomer(env, "가상 손님");
  await makeNote(env, { body: "가상 손님 메모", customerId, tags: ["손님만"] });
  const flagged = await work(env, `/notes/${note.id}/flags`, { method: "PATCH", body: { starred: true, folderId: folder.id } });
  assert.equal(flagged.status, 200, JSON.stringify(flagged.json));
  assert.deepEqual([flagged.json.data.note.starred, flagged.json.data.note.folderId, flagged.json.data.note.version, flagged.json.data.note.updatedAt], [true, folder.id, 1, STAMP]);
  assert.deepEqual((await work(env, "/notes?inbox=1&starred=1")).json.data.items.map((item) => item.id), [note.id]);
  assert.deepEqual((await work(env, `/notes?inbox=1&tag=${encodeURIComponent("계약")}`)).json.data.items.map((item) => item.id), [note.id]);
  assert.equal((await work(env, `/notes/${note.id}/flags`, { method: "PATCH", body: {} })).status, 400);
  assert.equal((await work(env, `/notes/${note.id}/flags`, { method: "PATCH", body: { folderId: nextUuid() } })).status, 400);
  assert.equal((await work(env, `/notes/${nextUuid()}/flags`, { method: "PATCH", body: { starred: true } })).status, 404);
  assert.equal((await work(env, `/notes/${note.id}/flags`, { method: "POST", body: {} })).response.headers.get("Allow"), "PATCH");
  const unflagged = await work(env, `/notes/${note.id}/flags`, { method: "PATCH", body: { starred: false, folderId: null } });
  assert.deepEqual([unflagged.json.data.note.starred, unflagged.json.data.note.folderId], [false, null]);
  assert.equal(audit(database).filter((entry) => entry.action === "note.flag").length, 2);
  assert.deepEqual((await work(env, "/note-tags")).json.data.items, [{ tag: "누수", count: 2 }, { tag: "계약", count: 1 }]);
});

// ── 메모 사진 ────────────────────────────────────────────────────────────

test("메모 사진 켜기 값(WORK_NOTE_PHOTOS_ENABLED)이 없으면 note:{uuid} 올리기는 503 NOTE_PHOTOS_DISABLED이고 R2·D1 쓰기 0, 손님 사진은 그대로 된다", async () => {
  for (const value of [undefined, "1", "TRUE"]) {
    const { database, env, r2 } = setup({ notePhotos: false });
    if (value !== undefined) env.WORK_NOTE_PHOTOS_ENABLED = value;
    assert.equal((await work(env, "/session")).json.data.notePhotosEnabled, false, String(value));
    const note = await makeNote(env, { body: "가상 메모" });
    const result = await uploadTo(env, `note:${note.id}`);
    assert.deepEqual([result.status, result.json.error.code], [503, "NOTE_PHOTOS_DISABLED"], String(value));
    assert.deepEqual(r2.calls, [], "R2 호출 0");
    assert.equal(rows(database, "SELECT count(*) AS n FROM files")[0].n, 0);
    const customerId = await makeCustomer(env, "가상 손님");
    assert.equal((await uploadTo(env, `customer:${customerId}`)).status, 201, "손님 사진은 켜기 값과 상관없음");
  }
  const { env } = setup();
  assert.equal((await work(env, "/session")).json.data.notePhotosEnabled, true);
  const noFiles = setup();
  delete noFiles.env.WORK_FILES_ENABLED;
  assert.equal((await work(noFiles.env, "/session")).json.data.notePhotosEnabled, false, "파일 기능이 꺼지면 메모 사진도 꺼짐");
});

test("메모 사진: 손님·거래 칸은 비고 손님 카드에 보이지 않으며, 30장까지·남의 사진 id는 블록에 못 넣고, 목록에 사진 수·미리보기 사진", async () => {
  const { database, env } = setup();
  const customerId = await makeCustomer(env, "가상 손님");
  const note = await makeNote(env, { body: "가상 현장" });
  const other = await makeNote(env, { body: "가상 다른 메모" });
  const logs = [];
  const first = await uploadTo(env, `note:${note.id}`, { logs });
  assert.equal(first.status, 201, JSON.stringify(first.json));
  assert.deepEqual([first.json.data.file.customerId, first.json.data.file.dealId, first.json.data.file.noteId], [null, null, note.id]);
  assert.equal(audit(database).find((entry) => entry.action === "file.upload").reason, "owner=note");
  assert.equal((await uploadTo(env, `note:${nextUuid()}`)).status, 404, "없는 메모");
  assert.equal((await uploadTo(env, `note:${note.id}`, { kind: "contract_copy" })).status, 400, "계약서 사본은 메모에 붙이지 않음");
  const second = (await uploadTo(env, `note:${note.id}`)).json.data.file;
  const foreign = (await uploadTo(env, `note:${other.id}`)).json.data.file;
  assert.deepEqual((await work(env, `/customers/${customerId}`)).json.data.files, [], "손님 카드 사진 칸에는 안 보임");

  const listedBefore = (await work(env, "/notes?inbox=1")).json.data.items.find((item) => item.id === note.id);
  assert.deepEqual([listedBefore.photoCount, listedBefore.coverFileId], [2, first.json.data.file.id], "블록이 없으면 먼저 올린 사진");
  const withForeign = await work(env, `/notes/${note.id}`, { method: "PATCH", body: { version: 1, blocks: [{ type: "photo", fileIds: [second.id, foreign.id], caption: "" }] } });
  assert.deepEqual([withForeign.status, withForeign.json.error.details], [400, ["blocks"]]);
  const placed = await work(env, `/notes/${note.id}`, { method: "PATCH", body: { version: 1, blocks: [{ type: "text", text: "가상" }, { type: "photo", fileIds: [second.id], caption: "가상 안방" }] } });
  assert.equal(placed.status, 200, JSON.stringify(placed.json));
  assert.equal(placed.json.data.note.body, "가상\n[사진 1장] 가상 안방");
  const listedAfter = (await work(env, "/notes?inbox=1")).json.data.items.find((item) => item.id === note.id);
  assert.equal(listedAfter.coverFileId, second.id, "블록에서 처음 나오는 사진");
  const one = (await work(env, `/notes/${note.id}`)).json.data;
  assert.deepEqual(one.photos.map((photo) => photo.id), [first.json.data.file.id, second.id]);

  // 30장 상한: 행을 직접 채운 뒤 올리면 409.
  const insert = database.prepare("INSERT INTO files (id, r2_key, kind, mime_type, byte_size, sha256_hex, note_id, created_at) VALUES (?, ?, 'property_photo', 'image/jpeg', 10, ?, ?, ?)");
  for (let index = 2; index < 30; index += 1) insert.run(`fill-${index}`, `work/property_photo/2026/11/fill-${index}.jpg`, "a".repeat(64), note.id, STAMP);
  const full = await uploadTo(env, `note:${note.id}`);
  assert.deepEqual([full.status, full.json.error.code], [409, "FILE_LIMIT_REACHED"]);
  assert.match(full.json.error.message, /메모 하나에는 사진을 30장까지/u);
  assert.ok(!logs.some((entry) => JSON.stringify(entry).includes("work/")), "로그에 R2 키 없음");
});

test("메모를 지우면 그 메모의 사진 행도 같은 휴지통 묶음으로 옮기고, 되살리면 함께 돌아오며(폴더가 지워졌으면 미분류), 영구 삭제하면 R2 원본·미리보기까지 지운다", async () => {
  const { database, env, r2 } = setup();
  const folder = await makeFolder(env, "가상 폴더");
  const note = await makeNote(env, { body: "가상 현장", folderId: folder.id });
  const photo = (await uploadTo(env, `note:${note.id}`)).json.data.file;
  const key = rows(database, "SELECT r2_key FROM files WHERE id = ?", photo.id)[0].r2_key;
  r2.objects.set(`${key}.thumb`, { bytes: new Uint8Array([1]), httpMetadata: { contentType: "image/webp" }, customMetadata: {} });

  const removed = await work(env, `/notes/${note.id}`, { method: "DELETE" });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  const batchId = removed.json.data.trash.batchId;
  assert.deepEqual(trashFileRows(database, batchId), [photo.id]);
  assert.deepEqual(noteFileRows(database), [], "메모 사진 행이 원래 표에 남지 않음");
  assert.equal((await work(env, `/files/${photo.id}/content`)).status, 404);

  await work(env, `/note-folders/${folder.id}`, { method: "DELETE", body: {} });
  const restored = await restore(env, batchId);
  assert.equal(restored.status, 200, JSON.stringify(restored.json));
  assert.deepEqual([restored.json.data.restored.notes, restored.json.data.restored.files, restored.json.data.remaining], [1, 1, 0]);
  assert.deepEqual(rows(database, "SELECT folder_id FROM notes WHERE id = ?", note.id)[0], { folder_id: null }, "지운 폴더는 미분류로");
  assert.deepEqual(noteFileRows(database), [{ id: photo.id, customer_id: null, deal_id: null, note_id: note.id }]);

  const again = (await work(env, `/notes/${note.id}`, { method: "DELETE" })).json.data.trash.batchId;
  const purged = await purge(env, again);
  assert.equal(purged.status, 200, JSON.stringify(purged.json));
  assert.ok(!r2.objects.has(key) && !r2.objects.has(`${key}.thumb`), "R2 원본·미리보기 모두 지움");
  assert.equal(rows(database, "SELECT count(*) AS n FROM files")[0].n, 0);
  assert.equal(rows(database, "SELECT count(*) AS n FROM trash_rows")[0].n, 0);
});

test("사진 한 장만 지운 묶음은 그 메모가 없으면 note_missing으로 휴지통에 남고, 메모를 되살린 뒤에는 들어간다", async () => {
  const { database, env } = setup();
  const note = await makeNote(env, { body: "가상 현장" });
  const keep = (await uploadTo(env, `note:${note.id}`)).json.data.file;
  const single = (await uploadTo(env, `note:${note.id}`)).json.data.file;
  const singleBatch = (await work(env, `/files/${single.id}`, { method: "DELETE", body: {} })).json.data.trash.batchId;
  const noteBatch = (await work(env, `/notes/${note.id}`, { method: "DELETE" })).json.data.trash.batchId;
  assert.deepEqual(trashFileRows(database, noteBatch), [keep.id]);
  const early = await restore(env, singleBatch);
  assert.deepEqual([early.json.data.restored.files, early.json.data.remaining, early.json.data.skipped], [0, 1, [{ table: "files", reason: "note_missing", count: 1 }]]);
  assert.equal((await restore(env, noteBatch)).status, 200);
  const late = await restore(env, singleBatch);
  assert.deepEqual([late.json.data.restored.files, late.json.data.remaining], [1, 0]);
  assert.deepEqual(noteFileRows(database).map((row) => row.id).sort(), [keep.id, single.id].sort());
});

// 사용자 답 2026-11-30 "넘으면 휴지통에 남김": 되살리면 메모 사진이 30장(올리기 상한)을 넘게 되는 사진은 넣지 않고 휴지통에 남긴다.
const fillNotePhotos = (database, noteId, count) => {
  const insert = database.prepare("INSERT INTO files (id, r2_key, kind, mime_type, byte_size, sha256_hex, note_id, created_at) VALUES (?, ?, 'property_photo', 'image/jpeg', 10, ?, ?, ?)");
  for (let index = 0; index < count; index += 1) insert.run(`fill-${index}`, `work/property_photo/2026/11/fill-${index}.jpg`, "a".repeat(64), noteId, STAMP);
};
const notePhotoCount = (database, noteId) => rows(database, "SELECT count(*) AS n FROM files WHERE note_id = ?", noteId)[0].n;

test("사진 한 장을 지운 뒤 그 메모가 30장으로 차면 되살리기는 그 사진을 note_full로 휴지통에 남기고, 한 장을 지운 뒤 다시 누르면 들어간다", async () => {
  const { database, env } = setup();
  const note = await makeNote(env, { body: "가상 현장" });
  const photo = (await uploadTo(env, `note:${note.id}`)).json.data.file;
  const batch = (await work(env, `/files/${photo.id}`, { method: "DELETE", body: {} })).json.data.trash.batchId;
  fillNotePhotos(database, note.id, 30);
  assert.equal((await uploadTo(env, `note:${note.id}`)).status, 409, "올리기는 30장에서 막힘");

  const full = await restore(env, batch);
  assert.equal(full.status, 200, JSON.stringify(full.json));
  assert.deepEqual([full.json.data.restored.files, full.json.data.remaining, full.json.data.skipped], [0, 1, [{ table: "files", reason: "note_full", count: 1 }]]);
  assert.equal(notePhotoCount(database, note.id), 30, "31장이 되지 않음");
  assert.deepEqual(trashFileRows(database, batch), [photo.id], "휴지통에 그대로 남음");
  assert.equal(rows(database, "SELECT json_extract(row_json, '$._skip') AS skip FROM trash_rows WHERE batch_id = ?", batch)[0].skip, null, "남긴 줄의 표시는 지움");

  database.prepare("DELETE FROM files WHERE id = 'fill-0'").run();
  const again = await restore(env, batch);
  assert.deepEqual([again.json.data.restored.files, again.json.data.remaining, again.json.data.skipped], [1, 0, []]);
  assert.equal(notePhotoCount(database, note.id), 30);
  assert.equal((await work(env, `/notes/${note.id}`)).json.data.photos.some((item) => item.id === photo.id), true);
});

test("한 묶음에 같은 메모 사진이 여러 장이면 남은 자리만큼 올린 차례대로 넣고 나머지만 note_full로 남긴다", async () => {
  const { database, env } = setup();
  const note = await makeNote(env, { body: "가상 현장" });
  const ids = [];
  for (let index = 0; index < 3; index += 1) ids.push((await uploadTo(env, `note:${note.id}`)).json.data.file.id);
  const batches = [];
  for (const id of ids) batches.push((await work(env, `/files/${id}`, { method: "DELETE", body: {} })).json.data.trash.batchId);
  // 화면에서 만들 수 없는 '같은 메모 사진 여러 장' 묶음을 만들려고 세 묶음을 하나로 합친다(차례 세기 확인용).
  for (const other of batches.slice(1)) {
    database.prepare("UPDATE trash_rows SET batch_id = ? WHERE batch_id = ?").run(batches[0], other);
    database.prepare("DELETE FROM trash_batches WHERE id = ?").run(other);
  }
  fillNotePhotos(database, note.id, 28);

  const back = await restore(env, batches[0]);
  assert.equal(back.status, 200, JSON.stringify(back.json));
  assert.deepEqual([back.json.data.restored.files, back.json.data.remaining, back.json.data.skipped], [2, 1, [{ table: "files", reason: "note_full", count: 1 }]]);
  assert.equal(notePhotoCount(database, note.id), 30);
  const sorted = [...ids].sort();
  assert.deepEqual(trashFileRows(database, batches[0]), [sorted[2]], "올린 때가 같으면 id 순서로 뒤의 것이 남음");
});

test("메모째 지운 묶음(메모 + 사진 30장)은 30장을 모두 되살린다(상한 검사가 제 사진을 세지 않음)", async () => {
  const { database, env } = setup();
  const note = await makeNote(env, { body: "가상 현장" });
  fillNotePhotos(database, note.id, 30);
  const batch = (await work(env, `/notes/${note.id}`, { method: "DELETE" })).json.data.trash.batchId;
  assert.equal(trashFileRows(database, batch).length, 30);
  const back = await restore(env, batch);
  assert.deepEqual([back.json.data.restored.notes, back.json.data.restored.files, back.json.data.remaining, back.json.data.skipped], [1, 30, 0, []]);
  assert.equal(notePhotoCount(database, note.id), 30);
});

test("손님을 지우면 그 손님 메모·단독 거래 메모의 사진이 같은 묶음에 들고 7일 만료 때 R2까지 지워진다. 함께 하는 거래에 남기는 메모(손님 연결만 끊음)의 사진은 메모와 함께 남는다", async () => {
  const { database, env, r2 } = setup();
  const a = await makeCustomer(env, "가상 손님 A");
  const b = await makeCustomer(env, "가상 손님 B");
  const own = (await work(env, "/deals", { method: "POST", body: { title: "가상 단독 거래", dealType: "sale", propertyKind: "housing", parties: [{ customerId: a, role: "buyer" }] } })).json.data.deal;
  const shared = (await work(env, "/deals", { method: "POST", body: {
    title: "가상 함께 거래", dealType: "sale", propertyKind: "housing", parties: [{ customerId: a, role: "buyer" }, { customerId: b, role: "seller" }],
  } })).json.data.deal;
  const customerNote = await makeNote(env, { body: "가상 손님 메모", customerId: a });
  const ownDealNote = await makeNote(env, { body: "가상 단독 거래 메모", dealId: own.id });
  const sharedDealNote = await makeNote(env, { body: "가상 함께 거래 메모", dealId: shared.id });
  const sharedCustomerNote = await makeNote(env, { body: "가상 함께 거래 손님 메모", customerId: a, dealId: shared.id });
  const photos = {};
  for (const [name, note] of Object.entries({ customerNote, ownDealNote, sharedDealNote, sharedCustomerNote })) {
    const uploaded = await uploadTo(env, `note:${note.id}`);
    assert.equal(uploaded.status, 201, name);
    photos[name] = uploaded.json.data.file.id;
  }
  const keyOf = (id) => rows(database, "SELECT r2_key FROM files WHERE id = ?", id)[0].r2_key;
  const goneKeys = [keyOf(photos.customerNote), keyOf(photos.ownDealNote)];
  const deleted = await work(env, `/customers/${a}`, { method: "DELETE", body: { confirmName: "가상 손님 A" } });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.equal(deleted.json.data.deleted.files, 2, "손님 메모·단독 거래 메모의 사진");
  const batchId = deleted.json.data.trash.batchId;
  assert.deepEqual(trashFileRows(database, batchId).sort(), [photos.customerNote, photos.ownDealNote].sort());
  // 남은 메모(함께 하는 거래 메모)와 그 사진, 그 밖의 note_id 행은 주인 메모가 있어야 한다(주인 없는 사진 0).
  assert.deepEqual(rows(database, "SELECT f.id FROM files f WHERE f.note_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = f.note_id)"), []);
  assert.deepEqual(noteFileRows(database).map((row) => row.id).sort(), [photos.sharedDealNote, photos.sharedCustomerNote].sort());

  const expired = await runTrashExpire(env.WORK_DB, EXPIRE_AT, () => {}, nextUuid, r2);
  assert.equal(expired.expired, 1);
  for (const key of goneKeys) assert.ok(!r2.objects.has(key), "7일 만료 때 R2에서 지움");
  assert.ok(r2.objects.has(keyOf(photos.sharedDealNote)) && r2.objects.has(keyOf(photos.sharedCustomerNote)), "남긴 메모의 사진은 그대로");
});

test("거래를 지우면 손님 없는 거래 메모의 사진이 같은 묶음에 들고, 영구 삭제 때 R2까지 지워진다. 바인딩이 없으면 메모 사진이 있는 메모·거래 삭제는 409", async () => {
  const { database, env, r2 } = setup();
  const deal = (await work(env, "/deals", { method: "POST", body: { title: "가상 지울 거래", dealType: "sale", propertyKind: "housing" } })).json.data.deal;
  const dealNote = await makeNote(env, { body: "가상 거래 메모", dealId: deal.id });
  const photo = (await uploadTo(env, `note:${dealNote.id}`)).json.data.file;
  const key = rows(database, "SELECT r2_key FROM files WHERE id = ?", photo.id)[0].r2_key;

  const noBinding = { ...env };
  delete noBinding.WORK_FILES;
  const blockedDeal = await work(noBinding, `/deals/${deal.id}`, { method: "DELETE", body: { confirmTitle: "가상 지울 거래" } });
  assert.deepEqual([blockedDeal.status, blockedDeal.json.error.code], [409, "FILES_REQUIRE_STORAGE"]);
  const blockedNote = await work(noBinding, `/notes/${dealNote.id}`, { method: "DELETE" });
  assert.deepEqual([blockedNote.status, blockedNote.json.error.code], [409, "FILES_REQUIRE_STORAGE"]);
  assert.equal(rows(database, "SELECT count(*) AS n FROM trash_batches")[0].n, 0);

  const deleted = await work(env, `/deals/${deal.id}`, { method: "DELETE", body: { confirmTitle: "가상 지울 거래" } });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.deepEqual([deleted.json.data.deleted.notes, deleted.json.data.deleted.files], [1, 1]);
  assert.deepEqual(trashFileRows(database, deleted.json.data.trash.batchId), [photo.id]);
  assert.deepEqual(noteFileRows(database), []);
  assert.equal((await purge(env, deleted.json.data.trash.batchId)).status, 200);
  assert.ok(!r2.objects.has(key));
  assert.equal(rows(database, "SELECT count(*) AS n FROM files")[0].n, 0);
});

test("휴지통 묶음 이름: 제목이 있는 메모는 제목, 없으면 본문 앞 40자", async () => {
  const { database, env } = setup();
  const titled = await makeNote(env, { title: "가상 제목", blocks: [{ type: "text", text: "가상 본문" }] });
  const plain = await makeNote(env, { body: "가상 본문만" });
  await work(env, `/notes/${titled.id}`, { method: "DELETE" });
  await work(env, `/notes/${plain.id}`, { method: "DELETE" });
  assert.deepEqual(rows(database, "SELECT label FROM trash_batches ORDER BY label").map((row) => row.label), ["가상 본문만", "가상 제목"]);
});

test("한 칸 찾기(/search)는 메모 제목도 보고, 찾은 메모에 0011 칸(제목·폴더·즐겨찾기·태그·블록 있음)을 싣는다", async () => {
  const { env } = setup();
  const titled = await makeNote(env, { title: "가상 숲 두 번째 방문", blocks: [{ type: "text", text: "가상 본문" }], tags: ["가상태그"] });
  await makeNote(env, { body: "상관없는 메모" });
  const result = await work(env, `/search?q=${encodeURIComponent("두 번째 방문")}&types=notes`);
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.deepEqual(result.json.data.notes.map((note) => [note.id, note.title, note.folderId, note.starred, note.tags, note.hasBlocks, note.customer]),
    [[titled.id, "가상 숲 두 번째 방문", null, false, ["가상태그"], true, null]]);
});

test("trashRowsSql의 notes·files 칸 목록이 0011 뒤 표 칸과 같다", () => {
  const { database } = freshDb();
  for (const table of ["notes", "files"]) {
    const sql = trashRowsSql(table, "1 = 0");
    for (const column of rows(database, `PRAGMA table_info(${table})`).map((row) => row.name)) assert.ok(sql.includes(`'${column}', ${column}`), `${table}.${column}`);
  }
});
