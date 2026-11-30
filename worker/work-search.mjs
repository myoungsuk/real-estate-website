// 한 칸 찾기(GET /search, 2026-11-30 중개날개 대조표 10위): 손님·메모·거래 일정·거래 없는 일정을 한 번에 찾는다. 모든 SQL은 준비된 문장(고정 문자열 + bind)만 쓴다.
// - 찾기 말(q)은 1 ~ 30자(parseSearchQuery, 손님 목록과 같은 규칙). 요청 주소에만 실리고 감사 reason·로그에는 결과 개수만 남긴다.
// - 찾기 말이 한글 자음만이면(예 'ㅇㅎㅈ') 손님 이름의 초성만 맞추고 메모·일정은 찾지 않는다(mode: "initials").
//   D1에 초성 칸이 없어 손님 이름을 최근 고친 순으로 INITIALS_SCAN_LIMIT명까지 읽어 Worker에서 맞춘다(work-customers.mjs customersByInitials).
// - 거래 일정은 일정 제목·거래 이름에서 찾고, 달력과 같이 취소한 거래의 일정은 뺀다. 거래 없는 일정은 제목에서 찾는다.
// - 일정 순서는 다가오는 순(사용자 결정 2026-11-30 "다가오는 순으로 해"): 오늘(서버의 한국 날짜) 포함 뒤 일정은 가까운 날부터,
//   그 뒤에 지난 일정은 최근 것부터. 같은 날은 시작 시각 순(시각 없는 것 먼저). 20건은 이 순서로 자른다(먼 미래가 가까운 일정을 밀어내지 않음).
//   반복 없는 일정·거래 일정은 SQL이 이 순서로 자르고, 반복 일정은 보이는 날이 SQL로 정해지지 않아 찾은 반복 일정을 REPEAT_SCAN_LIMIT개까지 읽어
//   Worker가 그날(오늘부터 처음 보이는 날, 없으면 마지막으로 보인 날)을 정한 뒤 반복 없는 일정과 합쳐 같은 순서로 자른다.
// - types(쉼표로 이은 customers·notes·events·appointments)를 주면 그 종류만 읽는다. 손님 화면은 손님을 목록 API로 따로 읽으므로 나머지만 묻는다.
// - 종류마다 최근 20건까지이고, 더 있으면 more의 그 칸이 참이다. 파일(files)은 아직 찾지 않아 늘 빈 목록이다(옛 응답 모양 그대로).
import { addCalendarDays } from "../src/lib/work/legal-dates.mjs";
import { appointmentOccurrences } from "../src/lib/work/appointment-repeat.mjs";
import { initialsQuery } from "../src/lib/work/hangul-initials.mjs";
import { loadThenAudit } from "./work-audit.mjs";
import { koreaDate, parseSearchQuery, parseSearchTypes } from "./work-input.mjs";
import { all, auditBase, countReason, customerView, customersByInitials, methodNotAllowed, noteView } from "./work-customers.mjs";
import { DEAL_CUSTOMER, appointmentView, repeatOf } from "./work-appointments.mjs";

export const SEARCH_RESULT_LIMIT = 20;
// 반복 일정의 '다음 날'(오늘부터)·'마지막 날'(어제까지)을 찾는 범위. 둘 다 없으면 첫날로 잇는다.
const NEXT_OCCURRENCE_DAYS = 400;
// 찾기 말에 맞는 반복 일정을 읽는 상한. 넘으면 일정 칸 more가 참이다.
export const REPEAT_SCAN_LIMIT = 200;
// 다가오는 순: 오늘 포함 뒤(0)를 가까운 날부터, 지난 것(1)을 최근 것부터. ?는 모두 오늘(한국 날짜).
const UPCOMING_ORDER = (column) => `CASE WHEN ${column} >= ? THEN 0 ELSE 1 END, CASE WHEN ${column} >= ? THEN ${column} END ASC, ${column} DESC`;

const SQL = Object.freeze({
  customers:
    "SELECT id, display_name, phone_digits, needs, status, last_contact_on, retention_until, version, created_at, updated_at FROM customers"
    + " WHERE instr(lower(display_name), ?) > 0 OR instr(lower(needs), ?) > 0 OR (? <> '' AND instr(coalesce(phone_digits, ''), ?) > 0)"
    + " ORDER BY updated_at DESC, id DESC LIMIT ?",
  // 메모: 제목과 본문에서 찾는다(0011 제목 칸, 블록 메모는 서버가 블록에서 만든 읽기 글이 body에 있음). 칸은 공용 noteView가 읽는 0011 칸까지 고른다(blocks_json은 있는지만).
  // 손님에 붙은 메모는 그 손님, 거래에만 붙은 메모는 그 거래의 손님 한 명(달력과 같은 차례), 메모 창고 메모는 손님 없음.
  notes:
    "SELECT x.*, c.display_name AS customer_name FROM ("
    + "SELECT n.id, n.customer_id, n.deal_id, n.body, n.source, n.file_id, n.version, n.created_at, n.updated_at,"
    + " n.title, n.folder_id, n.starred, n.tags, n.blocks_json IS NOT NULL AS has_blocks,"
    + " coalesce(n.customer_id, CASE WHEN n.deal_id IS NULL THEN NULL ELSE " + DEAL_CUSTOMER("n.deal_id") + " END) AS link_customer_id"
    + " FROM notes n WHERE instr(lower(n.title || ' ' || n.body), ?) > 0 ORDER BY n.created_at DESC, n.id DESC LIMIT ?"
    + ") x LEFT JOIN customers c ON c.id = x.link_customer_id ORDER BY x.created_at DESC, x.id DESC",
  events:
    "SELECT x.*, c.display_name AS customer_name FROM ("
    + "SELECT e.id, e.kind, e.title, e.due_on, e.done_at, e.deal_id, d.title AS deal_title, d.status AS deal_status, " + DEAL_CUSTOMER("e.deal_id") + " AS customer_id"
    + " FROM deal_events e JOIN deals d ON d.id = e.deal_id"
    + " WHERE d.status <> 'cancelled' AND (instr(lower(e.title), ?) > 0 OR instr(lower(d.title), ?) > 0)"
    + " ORDER BY " + UPCOMING_ORDER("e.due_on") + ", e.id LIMIT ?"
    + ") x LEFT JOIN customers c ON c.id = x.customer_id ORDER BY " + UPCOMING_ORDER("x.due_on") + ", x.id",
  // 반복 없는 일정은 그날 그대로 다가오는 순·시각 순(시각 없는 것 먼저)으로 자른다.
  appointments:
    "SELECT id, tag, title, starts_on, start_time, end_time, repeat_rule, repeat_until, skip_dates, alarms, series_id, series_on, version, created_at, updated_at"
    + " FROM appointments WHERE repeat_rule = 'none' AND instr(lower(title), ?) > 0"
    + " ORDER BY " + UPCOMING_ORDER("starts_on") + ", start_time IS NOT NULL, start_time, id LIMIT ?",
  repeatingAppointments:
    "SELECT id, tag, title, starts_on, start_time, end_time, repeat_rule, repeat_until, skip_dates, alarms, series_id, series_on, version, created_at, updated_at"
    + " FROM appointments WHERE repeat_rule <> 'none' AND instr(lower(title), ?) > 0 ORDER BY starts_on DESC, id LIMIT ?",
});

const customerOf = (id, name) => (id === null || id === undefined ? null : { id, displayName: name ?? "" });

// 반복 일정은 오늘부터 처음 보이는 날, 없으면 어제까지 마지막으로 보인 날, 둘 다 없으면(먼 뒤에 시작) 첫날. 반복 없는 일정은 그날.
function appointmentDay(view, today) {
  if (view.repeatRule === "none") return view.startsOn;
  const rule = repeatOf(view);
  const next = appointmentOccurrences(rule, today, addCalendarDays(today, NEXT_OCCURRENCE_DAYS), { limit: 1 })[0];
  if (next) return next;
  const past = appointmentOccurrences(rule, addCalendarDays(today, -NEXT_OCCURRENCE_DAYS), addCalendarDays(today, -1));
  return past.at(-1) ?? view.startsOn;
}

// SQL의 UPCOMING_ORDER와 같은 순서(반복 일정을 합칠 때 씀): 다가오는 순 → 시각(없는 것 먼저) → id
function compareUpcoming(a, b, today) {
  const aPast = a.on < today;
  const bPast = b.on < today;
  if (aPast !== bPast) return aPast ? 1 : -1;
  if (a.on !== b.on) return (a.on < b.on) === !aPast ? -1 : 1;
  const aTime = a.startTime ?? "";
  const bTime = b.startTime ?? "";
  if (aTime !== bTime) return aTime < bTime ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

async function readLimited(statement) {
  const rows = await all(statement);
  return { rows: rows.slice(0, SEARCH_RESULT_LIMIT), more: rows.length > SEARCH_RESULT_LIMIT };
}

async function search(ctx) {
  const params = ctx.url.searchParams;
  const query = parseSearchQuery(params.get("q"), { required: true });
  const types = parseSearchTypes(params.get("types"));
  const initials = initialsQuery(query.text);
  const today = koreaDate(ctx.now);
  return loadThenAudit(ctx.db, async () => {
    const data = {
      mode: initials ? "initials" : "text",
      customers: [], notes: [], events: [], appointments: [], files: [],
      more: { customers: false, notes: false, events: false, appointments: false },
      scanLimited: false,
    };
    if (types.has("customers")) {
      if (initials) {
        const { rows, scanLimited } = await customersByInitials(ctx.db, { initials, limit: SEARCH_RESULT_LIMIT });
        data.customers = rows.slice(0, SEARCH_RESULT_LIMIT).map(customerView);
        data.more.customers = rows.length > SEARCH_RESULT_LIMIT;
        data.scanLimited = scanLimited;
      } else {
        const found = await readLimited(ctx.db.prepare(SQL.customers).bind(query.text, query.text, query.digits, query.digits, SEARCH_RESULT_LIMIT + 1));
        data.customers = found.rows.map(customerView);
        data.more.customers = found.more;
      }
    }
    // 초성 찾기는 손님 이름만 본다(메모·일정 글에는 초성을 맞추지 않음).
    if (initials) return data;
    if (types.has("notes")) {
      const found = await readLimited(ctx.db.prepare(SQL.notes).bind(query.text, SEARCH_RESULT_LIMIT + 1));
      data.notes = found.rows.map((row) => ({ ...noteView(row), customer: customerOf(row.link_customer_id, row.customer_name) }));
      data.more.notes = found.more;
    }
    if (types.has("events")) {
      const found = await readLimited(ctx.db.prepare(SQL.events).bind(query.text, query.text, today, today, SEARCH_RESULT_LIMIT + 1, today, today));
      data.events = found.rows.map((row) => ({
        id: row.id, dealId: row.deal_id, kind: row.kind, dueOn: row.due_on, title: row.title, done: row.done_at !== null,
        deal: { id: row.deal_id, title: row.deal_title, status: row.deal_status }, customer: customerOf(row.customer_id, row.customer_name),
      }));
      data.more.events = found.more;
    }
    if (types.has("appointments")) {
      const once = await all(ctx.db.prepare(SQL.appointments).bind(query.text, today, today, SEARCH_RESULT_LIMIT + 1));
      const repeating = await all(ctx.db.prepare(SQL.repeatingAppointments).bind(query.text, REPEAT_SCAN_LIMIT + 1));
      const merged = [...once, ...repeating.slice(0, REPEAT_SCAN_LIMIT)].map((row) => {
        const view = appointmentView(row);
        return { ...view, on: appointmentDay(view, today) };
      }).sort((a, b) => compareUpcoming(a, b, today));
      data.appointments = merged.slice(0, SEARCH_RESULT_LIMIT);
      data.more.appointments = merged.length > SEARCH_RESULT_LIMIT || repeating.length > REPEAT_SCAN_LIMIT;
    }
    return data;
  }, (data) => auditBase(ctx, "search.run", {
    reason: countReason(data.customers.length + data.notes.length + data.events.length + data.appointments.length),
  }));
}

// 경로가 /search면 { data }를, 아니면 null을 돌려준다.
export async function routeWorkSearch(ctx) {
  const segments = ctx.route.split("/").filter(Boolean);
  if (segments.length !== 1 || segments[0] !== "search") return null;
  if (ctx.method === "GET") return { data: await search(ctx) };
  throw methodNotAllowed("GET");
}
