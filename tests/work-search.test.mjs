// 한 칸 찾기(GET /work/search)와 손님 목록 초성 찾기(GET /work/customers?q=ㅇㅎㅈ) 시험. 진짜 SQLite(node:sqlite, migrations/work 전부)에 가짜 자료만 쓴다.
import test from "node:test";
import assert from "node:assert/strict";
import { NOW, OWNER, freshDb, nextUuid, rows, work, workEnv } from "./work-test-kit.mjs";
import { INITIALS_SCAN_LIMIT } from "../worker/work-customers.mjs";
import { SEARCH_RESULT_LIMIT } from "../worker/work-search.mjs";

const audit = (database) => rows(database, "SELECT actor_email, action, target_type, target_id, outcome, reason FROM audit_events ORDER BY seq");
const q = (text) => encodeURIComponent(text);

async function makeCustomer(env, body) {
  const result = await work(env, "/customers", { method: "POST", body });
  assert.equal(result.status, 201, JSON.stringify(result.json));
  return result.json.data.customer;
}

// 거래 하나 + 참여자 + 일정 하나를 바로 넣는다(거래 API 시험은 따로 있음).
function makeDealEvent(database, { customerId, dealTitle, eventTitle, dueOn, status = "open" }) {
  const at = new Date(NOW).toISOString();
  const dealId = nextUuid();
  const eventId = nextUuid();
  database.prepare("INSERT INTO deals (id, title, deal_type, property_kind, status, created_at, updated_at) VALUES (?, ?, 'sale', 'housing', ?, ?, ?)").run(dealId, dealTitle, status, at, at);
  database.prepare("INSERT INTO deal_parties (deal_id, customer_id, role) VALUES (?, ?, 'buyer')").run(dealId, customerId);
  database.prepare("INSERT INTO deal_events (id, deal_id, kind, due_on, title, source, created_at, updated_at) VALUES (?, ?, 'balance', ?, ?, 'calculated', ?, ?)").run(eventId, dealId, dueOn, eventTitle, at, at);
  return { dealId, eventId };
}

async function makeAppointment(env, body) {
  const result = await work(env, "/appointments", { method: "POST", body: { tag: "consult", ...body } });
  assert.equal(result.status, 201, JSON.stringify(result.json));
  return result.json.data.appointment;
}

test("한 칸 찾기: 손님·메모·거래 일정·거래 없는 일정을 한 번에 찾고, 감사에는 결과 개수만 남긴다", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const buyer = await makeCustomer(env, { displayName: "가상 손님 가", needs: "현금 3억 · 4인" });
  const other = await makeCustomer(env, { displayName: "가상 손님 나" });
  const linked = await work(env, "/notes", { method: "POST", body: { body: "통화함. 현금 3억 있음", customerId: buyer.id } });
  const inbox = await work(env, "/notes", { method: "POST", body: { body: "급히: 현금 3억 손님 다시 전화" } });
  await work(env, "/notes", { method: "POST", body: { body: "상관없는 메모", customerId: other.id } });
  const { dealId, eventId } = makeDealEvent(database, { customerId: buyer.id, dealTitle: "가상숲 현금 3억 매매", eventTitle: "잔금", dueOn: "2026-12-20" });
  makeDealEvent(database, { customerId: other.id, dealTitle: "취소한 현금 3억 거래", eventTitle: "잔금", dueOn: "2026-12-21", status: "cancelled" });
  const appointment = await makeAppointment(env, { title: "현금 3억 손님 집 보여 주기", startsOn: "2026-11-20" });

  const result = await work(env, `/search?q=${q("현금 3억")}`);
  assert.equal(result.status, 200, JSON.stringify(result.json));
  const data = result.json.data;
  assert.equal(data.mode, "text");
  assert.deepEqual(data.customers.map((item) => item.id), [buyer.id], "찾는 조건으로 손님");
  assert.deepEqual(data.notes.map((item) => item.id).sort(), [linked.json.data.note.id, inbox.json.data.note.id].sort());
  assert.deepEqual(data.notes.find((item) => item.id === linked.json.data.note.id).customer, { id: buyer.id, displayName: "가상 손님 가" });
  assert.equal(data.notes.find((item) => item.id === inbox.json.data.note.id).customer, null, "메모 창고 메모는 손님 없음");
  assert.deepEqual(data.events, [{
    id: eventId, dealId, kind: "balance", dueOn: "2026-12-20", title: "잔금", done: false,
    deal: { id: dealId, title: "가상숲 현금 3억 매매", status: "open" }, customer: { id: buyer.id, displayName: "가상 손님 가" },
  }], "거래 이름으로 그 거래 일정을 찾고, 취소한 거래의 일정은 뺀다(달력과 같음)");
  assert.deepEqual(data.appointments.map((item) => [item.id, item.on, item.title]), [[appointment.id, "2026-11-20", "현금 3억 손님 집 보여 주기"]]);
  assert.deepEqual(data.files, []);
  assert.deepEqual(data.more, { customers: false, notes: false, events: false, appointments: false });
  assert.equal(data.scanLimited, false);
  assert.deepEqual(audit(database).at(-1), { actor_email: OWNER, action: "search.run", target_type: null, target_id: null, outcome: "ok", reason: "result_count=5" });
  assert.doesNotMatch(JSON.stringify(audit(database)), /현금|3억|가상/u, "감사에 찾기 말·이름 없음");
});

test("한 칸 찾기 types: 고른 종류만 읽고, 모르는 값·겹침·빈 칸은 400", async () => {
  const { db } = freshDb();
  const env = workEnv(db);
  await makeCustomer(env, { displayName: "가상 손님 다", needs: "리더스" });
  await work(env, "/notes", { method: "POST", body: { body: "리더스 문의" } });
  await makeAppointment(env, { title: "리더스 상담", startsOn: "2026-11-21" });
  const only = (await work(env, `/search?q=${q("리더스")}&types=notes,appointments`)).json.data;
  assert.deepEqual([only.customers.length, only.notes.length, only.events.length, only.appointments.length], [0, 1, 0, 1]);
  for (const types of ["", "notes,notes", "files", "notes,", "customers,notes,events,appointments,notes"]) {
    const result = await work(env, `/search?q=${q("리더스")}&types=${encodeURIComponent(types)}`);
    assert.equal(result.status, 400, types);
    assert.deepEqual(result.json.error.details, ["types"]);
  }
});

test("반복 일정은 오늘 뒤 처음 보이는 날로 잇고, 종류마다 20건을 넘으면 more가 참이다", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  // NOW는 한국 2026-11-17(화). 매주 화요일 반복을 11-03에 시작하면 다음 날은 오늘(11-17).
  const weekly = await makeAppointment(env, { title: "가상 매주 점검", startsOn: "2026-11-03", repeatRule: "weekly" });
  const found = (await work(env, `/search?q=${q("매주 점검")}`)).json.data.appointments;
  assert.deepEqual(found.map((item) => [item.id, item.startsOn, item.on]), [[weekly.id, "2026-11-03", "2026-11-17"]]);
  const at = new Date(NOW).toISOString();
  const insert = database.prepare("INSERT INTO notes (id, body, created_at, updated_at) VALUES (?, ?, ?, ?)");
  for (let index = 0; index < SEARCH_RESULT_LIMIT + 1; index += 1) insert.run(nextUuid(), `가상 쌓인 메모 ${index}`, at, at);
  const many = (await work(env, `/search?q=${q("쌓인 메모")}`)).json.data;
  assert.equal(many.notes.length, SEARCH_RESULT_LIMIT);
  assert.equal(many.more.notes, true);
});

test("일정은 다가오는 순(오늘 포함 뒤는 가까운 날부터, 지난 것은 최근 것부터, 같은 날은 시각 없는 것 → 시각 순)이고, 20건은 이 순서로 자른다", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const buyer = await makeCustomer(env, { displayName: "가상 손님 순서" });
  // NOW는 한국 2026-11-17(화). 거래 일정: 지난 둘·오늘·내일·먼 뒤
  const due = ["2026-11-01", "2026-12-20", "2026-11-10", "2026-11-18", "2026-11-17"];
  const ids = Object.fromEntries(due.map((dueOn) => [dueOn, makeDealEvent(database, { customerId: buyer.id, dealTitle: `가상 순서 거래 ${dueOn}`, eventTitle: "가상 순서", dueOn }).eventId]));
  const events = (await work(env, `/search?q=${q("가상 순서")}&types=events`)).json.data.events;
  assert.deepEqual(events.map((item) => item.dueOn), ["2026-11-17", "2026-11-18", "2026-12-20", "2026-11-10", "2026-11-01"]);
  assert.equal(events[0].id, ids["2026-11-17"]);

  // 거래 없는 일정: 반복 없는 일정 + 매주 반복(다음 날 = 오늘) + 끝난 반복(마지막 날 10-27)
  const at = (title, body) => makeAppointment(env, { title: `가상 약속 ${title}`, ...body });
  await at("오후", { startsOn: "2026-11-20", startTime: "14:00" });
  await at("하루 종일", { startsOn: "2026-11-20" });
  await at("오전", { startsOn: "2026-11-20", startTime: "09:00" });
  await at("지난", { startsOn: "2026-11-15" });
  await at("매주", { startsOn: "2026-11-03", repeatRule: "weekly" });
  await at("끝난 반복", { startsOn: "2026-10-06", repeatRule: "weekly", repeatUntil: "2026-10-27" });
  const appointments = (await work(env, `/search?q=${q("가상 약속")}&types=appointments`)).json.data.appointments;
  assert.deepEqual(appointments.map((item) => [item.title.replace("가상 약속 ", ""), item.on]), [
    ["매주", "2026-11-17"], ["하루 종일", "2026-11-20"], ["오전", "2026-11-20"], ["오후", "2026-11-20"], ["지난", "2026-11-15"], ["끝난 반복", "2026-10-27"],
  ]);

  // 먼 뒤 21건이 가까운 일정을 밀어내지 않는다(거래 일정·반복 없는 일정 둘 다).
  for (let index = 0; index < SEARCH_RESULT_LIMIT + 1; index += 1) {
    const dueOn = `2027-${String(1 + (index % 12)).padStart(2, "0")}-${String(1 + index).padStart(2, "0")}`;
    makeDealEvent(database, { customerId: buyer.id, dealTitle: "가상 먼 거래", eventTitle: "가상 먼 일정", dueOn });
    database.prepare("INSERT INTO appointments (id, tag, title, starts_on, created_at, updated_at) VALUES (?, 'consult', '가상 먼 일정', ?, ?, ?)").run(nextUuid(), dueOn, new Date(NOW).toISOString(), new Date(NOW).toISOString());
  }
  makeDealEvent(database, { customerId: buyer.id, dealTitle: "가상 먼 거래", eventTitle: "가상 먼 일정 가까움", dueOn: "2026-11-19" });
  makeDealEvent(database, { customerId: buyer.id, dealTitle: "가상 먼 거래", eventTitle: "가상 먼 일정 지남", dueOn: "2026-11-02" });
  database.prepare("INSERT INTO appointments (id, tag, title, starts_on, created_at, updated_at) VALUES (?, 'consult', '가상 먼 일정 가까움', '2026-11-19', ?, ?)").run(nextUuid(), new Date(NOW).toISOString(), new Date(NOW).toISOString());
  const far = (await work(env, `/search?q=${q("가상 먼 일정")}&types=events,appointments`)).json.data;
  for (const list of [far.events.map((item) => [item.title, item.dueOn]), far.appointments.map((item) => [item.title, item.on])]) {
    assert.equal(list.length, SEARCH_RESULT_LIMIT);
    assert.deepEqual(list[0], ["가상 먼 일정 가까움", "2026-11-19"]);
    assert.ok(list.every(([, on]) => on !== "2026-11-02"), "지난 일정은 다가오는 일정 뒤라 잘림");
  }
  assert.deepEqual([far.more.events, far.more.appointments], [true, true]);
});

test("초성 찾기: 한글 자음만이면 손님 이름 초성만 맞추고 메모·일정은 찾지 않는다(목록·한 칸 찾기 둘 다)", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const lee = await makeCustomer(env, { displayName: "이한중", needs: "ㅇㅎㅈ 조건 글" });
  const leeHold = await makeCustomer(env, { displayName: "가상 이한주", status: "on_hold" });
  await makeCustomer(env, { displayName: "오현종 가상" });
  await makeCustomer(env, { displayName: "가상 손님 라", needs: "이한중 소개" });
  await work(env, "/notes", { method: "POST", body: { body: "ㅇㅎㅈ" } });

  const search = (await work(env, `/search?q=${q("ㅇㅎㅈ")}`)).json.data;
  assert.equal(search.mode, "initials");
  assert.deepEqual(search.customers.map((item) => item.displayName).sort(), ["가상 이한주", "오현종 가상", "이한중"].sort(), "이름 초성 어디든(찾는 조건은 보지 않음)");
  assert.deepEqual([search.notes, search.events, search.appointments], [[], [], []], "초성은 메모·일정 글에 맞추지 않음");

  const list = (await work(env, `/customers?q=${q("ㅇ ㅎㅈ")}&status=on_hold`)).json.data;
  assert.deepEqual(list.items.map((item) => item.id), [leeHold.id], "띄어쓰기를 빼고, 상태 거르기와 함께");
  assert.equal(list.scanLimited, false);

  // 커서: 한 명씩 넘기면 같은 순서(최근 고친 순)로 이어진다.
  const first = (await work(env, `/customers?q=${q("ㅇㅎㅈ")}&limit=1`)).json.data;
  assert.equal(first.items.length, 1);
  assert.ok(first.nextCursor);
  const second = (await work(env, `/customers?q=${q("ㅇㅎㅈ")}&limit=1&cursor=${first.nextCursor}`)).json.data;
  const third = (await work(env, `/customers?q=${q("ㅇㅎㅈ")}&limit=1&cursor=${second.nextCursor}`)).json.data;
  assert.equal(third.nextCursor, null);
  assert.equal(new Set([...first.items, ...second.items, ...third.items].map((item) => item.id)).size, 3);
  assert.ok([first, second, third].some((page) => page.items[0].id === lee.id));

  // 보통 찾기는 응답 모양이 그대로다(scanLimited 칸 없음).
  assert.equal("scanLimited" in (await work(env, `/customers?q=${q("가상")}`)).json.data, false);
  assert.doesNotMatch(JSON.stringify(audit(database)), /ㅇㅎㅈ|이한|ᄋ/u, "감사에 찾기 말·이름 없음");
});

test("초성 찾기는 최근 고친 손님 INITIALS_SCAN_LIMIT명까지만 읽고, 더 있으면 scanLimited가 참이다", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const insert = database.prepare("INSERT INTO customers (id, display_name, created_at, updated_at) VALUES (?, ?, ?, ?)");
  const base = Date.parse("2026-01-01T00:00:00.000Z");
  // 가장 오래된 한 명만 '이한중'이고 나머지는 다른 이름 → 읽는 범위 밖이라 찾지 못함
  insert.run(nextUuid(), "이한중", new Date(base).toISOString(), new Date(base).toISOString());
  for (let index = 1; index <= INITIALS_SCAN_LIMIT; index += 1) {
    const at = new Date(base + index * 1000).toISOString();
    insert.run(nextUuid(), "가상 손님", at, at);
  }
  const list = (await work(env, `/customers?q=${q("ㅇㅎㅈ")}`)).json.data;
  assert.deepEqual(list.items, []);
  assert.equal(list.scanLimited, true);
  const search = (await work(env, `/search?q=${q("ㅇㅎㅈ")}&types=customers`)).json.data;
  assert.equal(search.scanLimited, true);
});

test("한 칸 찾기는 GET만 받고, 업무 도구가 꺼져 있으면 막힌다", async () => {
  const { db } = freshDb();
  const env = workEnv(db);
  assert.equal((await work(env, "/search", { method: "DELETE", body: {} })).status, 405);
  assert.equal((await work(env, `/search/x?q=${q("가")}`)).status, 404);
  const off = workEnv(db, { WORK_TOOLS_ENABLED: undefined });
  const blocked = await work(off, `/search?q=${q("가")}`);
  assert.equal(blocked.status, 503);
  assert.equal(blocked.json.error.code, "WORK_DISABLED");
});
