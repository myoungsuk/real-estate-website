// 할 일 손님 연결(0010, 중개날개 대조표 6위 '집 보고 간 손님 다시 연락 알림') 시험(설계서 6.13절, 테스트 체크리스트 T2-174 ~ T2-180).
// 진짜 SQLite(node:sqlite)에 migrations/work 전부를 적용하고 가상 자료만 쓴다. 할 일 제목은 감사 기록에 남지 않아야 한다.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { allMigrationSql, applyMigrationsAfter, createD1, expectedTrash, freshDb, migrationFiles, nextUuid, rows, work, workEnv, NOW, OWNER } from "./work-test-kit.mjs";
import { expireTrash, trashBatchFor } from "../worker/work-trash.mjs";

const STAMP = new Date(NOW).toISOString();
const taskRows = (database) => rows(database, "SELECT id, title, deal_id, customer_id, due_on, repeat_rule, done_at FROM tasks ORDER BY id");
const audit = (database) => rows(database, "SELECT action, reason FROM audit_events ORDER BY seq");
const restore = (env, batchId) => work(env, `/trash/${batchId}/restore`, { method: "POST", body: {} });

async function makeCustomer(env, displayName) {
  const result = await work(env, "/customers", { method: "POST", body: { displayName } });
  assert.equal(result.status, 201, JSON.stringify(result.json));
  return result.json.data.customer;
}

async function makeDeal(env, body = {}) {
  const result = await work(env, "/deals", { method: "POST", body: { title: "가상 거래", dealType: "sale", propertyKind: "housing", ...body } });
  assert.equal(result.status, 201, JSON.stringify(result.json));
  return result.json.data.deal;
}

async function makeTask(env, body) {
  const result = await work(env, "/tasks", { method: "POST", body });
  assert.equal(result.status, 201, JSON.stringify(result.json));
  return result.json.data.task;
}

test("T2-174 0010은 0009 위에 tasks.customer_id 칸과 색인 하나만 더하고 구조 번호·휴지통 묶음 번호를 10으로 옮기며, 적용 전에 지운 할 일 묶음은 손님 칸 없이 되살아난다", async () => {
  assert.equal(migrationFiles[9], "0010_task_customer.sql");
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  for (const sql of allMigrationSql.slice(0, 9)) database.exec(sql);
  const db = createD1(database);
  // 0009 때 칸 목록으로 할 일 하나를 휴지통에 넣는다(묶음 번호는 그 순간 settings 값 9).
  database.prepare("INSERT INTO tasks (id, title, due_on, created_at, updated_at) VALUES ('t-old', '가상 옛 할 일', '2026-11-20', ?, ?)").run(STAMP, STAMP);
  const ctx = { db, now: NOW, randomUUID: nextUuid, actor: { email: OWNER }, requestId: "req-old" };
  const trash = trashBatchFor(ctx, "task", "t-old");
  const oldTaskTrashSql = "INSERT INTO trash_rows (batch_id, table_name, op, row_id, row_json) SELECT ?, 'tasks', 'row', id, json_object("
    + ["id", "title", "deal_id", "due_on", "repeat_rule", "repeat_day", "done_at", "next_task_id", "version", "created_at", "updated_at"].map((c) => "'" + c + "', " + c).join(", ")
    + ") FROM tasks WHERE id = ?";
  await db.batch([trash.statement, db.prepare(oldTaskTrashSql).bind(trash.batchId, "t-old"), db.prepare("DELETE FROM tasks WHERE id = 't-old'")]);
  assert.equal(rows(database, "SELECT schema_version FROM trash_batches")[0].schema_version, 9);
  const tables = () => rows(database, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((row) => row.name);
  const columns = () => rows(database, "PRAGMA table_info(tasks)").map((row) => row.name);
  const tablesBefore = tables();
  const columnsBefore = columns();
  const trashBefore = rows(database, "SELECT * FROM trash_rows ORDER BY batch_id, table_name, op, row_id");

  database.exec(allMigrationSql[9]);
  assert.deepEqual(tables(), tablesBefore, "표는 그대로(trash_rows도 다시 만들지 않음)");
  assert.deepEqual(columns(), [...columnsBefore, "customer_id"]);
  assert.deepEqual(rows(database, "SELECT * FROM trash_rows ORDER BY batch_id, table_name, op, row_id"), trashBefore, "휴지통 줄 그대로");
  assert.equal(rows(database, "SELECT value_json FROM settings WHERE key = 'schema_version'")[0].value_json, "10");
  assert.equal(rows(database, "SELECT schema_version FROM trash_batches")[0].schema_version, 10);
  assert.deepEqual(rows(database, "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tasks' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((row) => row.name),
    ["idx_tasks_customer", "idx_tasks_deal", "idx_tasks_open_due"]);
  assert.deepEqual(rows(database, "PRAGMA foreign_key_check"), []);
  assert.equal(rows(database, "PRAGMA integrity_check")[0].integrity_check, "ok");
  // 외래 키: 없는 손님은 넣을 수 없다.
  assert.throws(() => database.prepare("INSERT INTO tasks (id, title, customer_id, created_at, updated_at) VALUES ('t-x', '가상', 'no-such', ?, ?)").run(STAMP, STAMP), /FOREIGN KEY/u);

  // 지금 코드의 구조 번호까지 올린 뒤(0011이 묶음 번호를 11로 옮김) 되살린다.
  applyMigrationsAfter(database, "0010_task_customer.sql");
  const restored = await restore(workEnv(db), trash.batchId);
  assert.equal(restored.status, 200, JSON.stringify(restored.json));
  assert.equal(restored.json.data.restored.tasks, 1);
  assert.deepEqual(taskRows(database).map((row) => [row.id, row.customer_id]), [["t-old", null]]);
});

test("T2-175 POST·PATCH /work/tasks의 customerId: 붙이면 응답에 손님 { id, displayName }만, 없는 손님·UUID 아님은 400(customerId), null이면 뗌, 반복 다음 줄도 손님을 이어받고 감사에 제목·이름 없음", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const customer = await makeCustomer(env, "가상 손님 가");
  const other = await makeCustomer(env, "가상 손님 나");
  const missing = "00000000-0000-4000-8000-0000000fffff";

  for (const [body, fields] of [
    [{ title: "가상", customerId: missing }, ["customerId"]],
    [{ title: "가상", customerId: "abc" }, ["customerId"]],
  ]) {
    const result = await work(env, "/tasks", { method: "POST", body });
    assert.deepEqual([result.status, result.json.error.code, result.json.error.details], [400, "VALIDATION_FAILED", fields], JSON.stringify(body));
  }
  assert.equal(taskRows(database).length, 0);

  const task = await makeTask(env, { title: "가상 손님 가 다시 연락", dueOn: "2026-11-24", customerId: customer.id, repeat: "weekly" });
  assert.deepEqual(task.customer, { id: customer.id, displayName: "가상 손님 가" });
  assert.equal(task.deal, null);
  const listed = await work(env, "/tasks");
  assert.deepEqual(listed.json.data.items.map((item) => item.customer), [{ id: customer.id, displayName: "가상 손님 가" }]);

  // 고치기: 없는 손님 400, 다른 손님으로 바꿈, 끝내면 다음 줄이 바뀐 손님을 이어받음.
  const wrong = await work(env, `/tasks/${task.id}`, { method: "PATCH", body: { version: 1, customerId: missing } });
  assert.deepEqual([wrong.status, wrong.json.error.details], [400, ["customerId"]]);
  const moved = await work(env, `/tasks/${task.id}`, { method: "PATCH", body: { version: 1, customerId: other.id, done: true } });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.deepEqual([moved.json.data.task.customer, moved.json.data.next.customer], [{ id: other.id, displayName: "가상 손님 나" }, { id: other.id, displayName: "가상 손님 나" }]);
  const next = moved.json.data.next;
  const cleared = await work(env, `/tasks/${next.id}`, { method: "PATCH", body: { version: 1, customerId: null } });
  assert.equal(cleared.json.data.task.customer, null);
  assert.equal(taskRows(database).find((row) => row.id === next.id).customer_id, null);

  const text = JSON.stringify(audit(database));
  assert.equal(text.includes("다시 연락") || text.includes("가상 손님"), false, "감사 기록에 제목·손님 이름 없음");
});

test("T2-176 할 일을 만드는 사이 손님이 지워지면 batch가 되돌려지고 409(손님이 지워졌습니다)", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const customer = await makeCustomer(env, "가상 손님 다");
  // 미리 확인은 통과하고 batch 안 guard에서 막히는 경우: 손님 확인 SELECT 뒤에 손님을 지운다.
  const realPrepare = db.prepare.bind(db);
  let removeOnCheck = true;
  db.prepare = (sql) => {
    const statement = realPrepare(sql);
    if (removeOnCheck && sql === "SELECT id FROM customers WHERE id = ?") {
      const realBind = statement.bind.bind(statement);
      statement.bind = (...values) => {
        const bound = realBind(...values);
        const realFirst = bound.first.bind(bound);
        bound.first = async () => {
          const row = await realFirst();
          if (removeOnCheck) {
            removeOnCheck = false;
            database.prepare("DELETE FROM customers WHERE id = ?").run(customer.id);
          }
          return row;
        };
        return bound;
      };
    }
    return statement;
  };
  const result = await work(env, "/tasks", { method: "POST", body: { title: "가상", customerId: customer.id } });
  assert.deepEqual([result.status, result.json.error.code], [409, "VERSION_CONFLICT"]);
  assert.match(result.json.error.message, /손님이 지워졌습니다/u);
  assert.equal(taskRows(database).length, 0);
  assert.equal(audit(database).filter((row) => row.action === "task.create").length, 0);
});

test("T2-177 손님 카드(GET customers/:id)는 그 손님에 붙인 열린 할 일만 날짜 순으로 싣는다(끝낸 줄·다른 손님·거래로만 걸린 할 일은 빠짐)", async () => {
  const { db } = freshDb();
  const env = workEnv(db);
  const customer = await makeCustomer(env, "가상 손님 라");
  const other = await makeCustomer(env, "가상 손님 마");
  const deal = await makeDeal(env, { title: "가상 라 거래", parties: [{ customerId: customer.id, role: "buyer" }] });
  const late = await makeTask(env, { title: "가상 늦은 연락", dueOn: "2026-12-10", customerId: customer.id });
  const early = await makeTask(env, { title: "가상 이른 연락", dueOn: "2026-11-25", customerId: customer.id, dealId: deal.id });
  const noDate = await makeTask(env, { title: "가상 날짜 없음", customerId: customer.id });
  const done = await makeTask(env, { title: "가상 끝낸 연락", dueOn: "2026-11-20", customerId: customer.id });
  assert.equal((await work(env, `/tasks/${done.id}`, { method: "PATCH", body: { version: 1, done: true } })).status, 200);
  await makeTask(env, { title: "가상 다른 손님", dueOn: "2026-11-21", customerId: other.id });
  await makeTask(env, { title: "가상 거래만", dueOn: "2026-11-21", dealId: deal.id });

  const detail = await work(env, `/customers/${customer.id}`);
  assert.equal(detail.status, 200);
  assert.deepEqual(detail.json.data.tasks, [
    { id: early.id, title: "가상 이른 연락", dueOn: "2026-11-25", repeat: "none", dealId: deal.id, version: 1 },
    { id: late.id, title: "가상 늦은 연락", dueOn: "2026-12-10", repeat: "none", dealId: null, version: 1 },
    { id: noDate.id, title: "가상 날짜 없음", dueOn: null, repeat: "none", dealId: null, version: 1 },
  ]);
});

test("T2-178 손님 삭제는 그 손님에 붙인 할 일(거래 없음·다른 손님과 함께인 거래·단독 거래)을 한 번씩만 휴지통에 옮기고 지우며, 되살리면 손님 연결까지 그대로", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const x = await makeCustomer(env, "가상 손님 X");
  const y = await makeCustomer(env, "가상 손님 Y");
  const exclusive = await makeDeal(env, { title: "가상 X 단독", parties: [{ customerId: x.id, role: "buyer" }] });
  const shared = await makeDeal(env, { title: "가상 함께", parties: [{ customerId: x.id, role: "buyer" }, { customerId: y.id, role: "seller" }] });
  const loose = await makeTask(env, { title: "가상 X 다시 연락", dueOn: "2026-11-24", customerId: x.id });
  const both = await makeTask(env, { title: "가상 X 단독 + 손님", dueOn: "2026-11-25", customerId: x.id, dealId: exclusive.id });
  const sharedWithX = await makeTask(env, { title: "가상 함께 + X", customerId: x.id, dealId: shared.id });
  const exclusiveOnly = await makeTask(env, { title: "가상 X 단독만", dealId: exclusive.id });
  const sharedOnly = await makeTask(env, { title: "가상 함께만", dealId: shared.id });
  const yTask = await makeTask(env, { title: "가상 Y 연락", customerId: y.id });
  const before = taskRows(database);

  const removed = await work(env, `/customers/${x.id}`, { method: "DELETE", body: { confirmName: "가상 손님 X" } });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.equal(removed.json.data.deleted.tasks, 4, "손님 연결 3 + 단독 거래만 1");
  assert.deepEqual(removed.json.data.trash, expectedTrash(removed.json.data));
  assert.deepEqual(taskRows(database).map((row) => row.id).sort(), [sharedOnly.id, yTask.id].sort());
  const trashed = rows(database, "SELECT row_id FROM trash_rows WHERE table_name = 'tasks'").map((row) => row.row_id).sort();
  assert.deepEqual(trashed, [loose.id, both.id, sharedWithX.id, exclusiveOnly.id].sort(), "손님·단독 거래 둘 다 걸린 할 일도 한 줄");
  assert.equal(JSON.parse(rows(database, "SELECT row_json FROM trash_rows WHERE row_id = ?", loose.id)[0].row_json).customer_id, x.id);

  const restored = await restore(env, removed.json.data.trash.batchId);
  assert.equal(restored.status, 200, JSON.stringify(restored.json));
  assert.deepEqual(taskRows(database), before, "되살리면 손님·거래 연결까지 그대로");
});

test("T2-179 거래만 지우면 손님에도 걸린 할 일도 거래 할 일과 함께 휴지통으로 가고, 할 일만 지운 뒤 손님이 지워졌으면 손님 연결 없이 되살린다. 달력은 할 일에 붙인 손님 이름을 쓴다", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const customer = await makeCustomer(env, "가상 손님 바");
  const lone = await makeCustomer(env, "가상 손님 사");
  const deal = await makeDeal(env, { title: "가상 바 거래", parties: [{ customerId: customer.id, role: "buyer" }] });
  const linked = await makeTask(env, { title: "가상 바 계약 전 연락", dueOn: "2026-11-26", customerId: customer.id, dealId: deal.id });
  const loneTask = await makeTask(env, { title: "가상 사 다시 연락", dueOn: "2026-11-27", customerId: lone.id });

  // 달력: 거래 없는 할 일도 손님 이름이 붙는다.
  const calendar = await work(env, "/calendar?from=2026-11-01&to=2026-11-30");
  assert.equal(calendar.status, 200, JSON.stringify(calendar.json));
  const byId = new Map(calendar.json.data.items.filter((item) => item.source === "task").map((item) => [item.id, item]));
  assert.deepEqual(byId.get(loneTask.id).customer, { id: lone.id, displayName: "가상 손님 사" });
  assert.deepEqual(byId.get(linked.id).customer, { id: customer.id, displayName: "가상 손님 바" });

  const dealDeleted = await work(env, `/deals/${deal.id}`, { method: "DELETE", body: { confirmTitle: "가상 바 거래" } });
  assert.equal(dealDeleted.status, 200, JSON.stringify(dealDeleted.json));
  assert.equal(dealDeleted.json.data.deleted.tasks, 1);
  assert.deepEqual(taskRows(database).map((row) => row.id), [loneTask.id]);
  assert.deepEqual((await work(env, `/customers/${customer.id}`)).json.data.tasks, []);

  // 할 일만 지움 → 손님 삭제 → 할 일 묶음 되살리기: 손님 칸만 비우고 되살림.
  const taskDeleted = await work(env, `/tasks/${loneTask.id}`, { method: "DELETE" });
  assert.equal(taskDeleted.status, 200);
  assert.equal((await work(env, `/customers/${lone.id}`, { method: "DELETE", body: { confirmName: "가상 손님 사" } })).status, 200);
  const restored = await restore(env, taskDeleted.json.data.trash.batchId);
  assert.equal(restored.status, 200, JSON.stringify(restored.json));
  assert.deepEqual(taskRows(database).map((row) => [row.id, row.customer_id]), [[loneTask.id, null]]);
});

test("T2-180 손님을 지운 묶음을 사람이 영구 삭제하거나 7일 만료로 지우면 그 손님에 붙인 할 일은 tasks·trash_rows 어디에도 남지 않는다", async () => {
  for (const path of ["사람이 누른 영구 삭제", "7일 만료"]) {
    const { database, db } = freshDb();
    const env = workEnv(db);
    const x = await makeCustomer(env, "가상 손님 아");
    const other = await makeCustomer(env, "가상 손님 자");
    const deal = await makeDeal(env, { title: "가상 아 단독", parties: [{ customerId: x.id, role: "buyer" }] });
    const linked = [
      await makeTask(env, { title: "가상 아 다시 연락", dueOn: "2026-11-24", customerId: x.id }),
      await makeTask(env, { title: "가상 아 단독 + 손님", customerId: x.id, dealId: deal.id }),
    ];
    const keep = await makeTask(env, { title: "가상 자 연락", customerId: other.id });

    const removed = await work(env, `/customers/${x.id}`, { method: "DELETE", body: { confirmName: "가상 손님 아" } });
    assert.equal(removed.status, 200, JSON.stringify(removed.json));
    const batchId = removed.json.data.trash.batchId;
    if (path === "7일 만료") {
      const early = await expireTrash(db, NOW + 6 * 86_400_000);
      assert.equal(early.expired, 0, "7일 전에는 지우지 않음");
      const result = await expireTrash(db, NOW + 8 * 86_400_000);
      assert.equal(result.expired, 1, path);
    } else {
      const purged = await work(env, `/trash/${batchId}`, { method: "DELETE", body: { confirm: "영구 삭제" } });
      assert.equal(purged.status, 200, JSON.stringify(purged.json));
    }
    assert.deepEqual(taskRows(database).map((row) => row.id), [keep.id], path);
    assert.deepEqual(rows(database, "SELECT row_id FROM trash_rows"), [], path);
    assert.deepEqual(rows(database, "SELECT id FROM trash_batches"), [], path);
    assert.deepEqual(rows(database, "SELECT id FROM tasks WHERE customer_id = ?", x.id), [], path);
    for (const task of linked) assert.deepEqual(rows(database, "SELECT id FROM tasks WHERE id = ?", task.id), [], path);
    assert.equal(JSON.stringify(rows(database, "SELECT * FROM trash_rows")).includes("가상 아"), false, path);
  }
});
