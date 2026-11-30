// 한 칸 찾기(손님 화면 찾기 칸, 2026-11-30 중개날개 대조표 10위)의 화면 글·요청 조건·이동 주소(순수 함수).
// - 손님은 손님 목록 API(GET /customers?q=)로, 메모·일정은 한 칸 찾기 API(GET /search?types=notes,events,appointments)로 읽는다.
// - 찾기 말이 한글 자음만이면(예 'ㅇㅎㅈ') 손님 이름 초성만 맞추므로 메모·일정은 묻지 않는다.
// - 이동 주소에는 무작위 UUID나 날짜만 넣는다(이름·전화·찾기 말·일정 제목은 주소에 넣지 않음).
import { INITIALS_SCAN_LIMIT, initialsQuery } from "./hangul-initials.mjs";
import { APPOINTMENT_TAGS } from "./appointment-rules.mjs";
import { APPOINTMENT_REPEAT_LABELS } from "./calendar-view.mjs";
import { cleanQuery, customerHref, dateText, noteTimeText } from "./customers-view.mjs";
import { noteEditHref } from "./note-blocks.mjs";

export const SEARCH_OTHER_TYPES = "notes,events,appointments";
export const SEARCH_SNIPPET_MAX = 90;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/u;
const tagLabels = /** @type {Record<string, string>} */ (APPOINTMENT_TAGS);
const repeatLabels = /** @type {Record<string, string>} */ (APPOINTMENT_REPEAT_LABELS);

/** 찾기 말이 초성 찾기인지(화면과 서버가 같은 함수로 판정). @param {unknown} q */
export const isInitialsSearch = (q) => initialsQuery(cleanQuery(q).normalize("NFKC")) !== null;

/** 메모·일정 찾기 요청 조건(q·types 둘뿐). @param {string} q */
export function otherSearchQuery(q) {
  const query = new URLSearchParams();
  query.set("q", cleanQuery(q));
  query.set("types", SEARCH_OTHER_TYPES);
  return query;
}

function isDate(value) {
  const match = typeof value === "string" ? DATE_PATTERN.exec(value) : null;
  if (!match) return false;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** 달력의 그날로 가는 주소(날짜 하나만). 날짜가 틀리면 달력 첫 화면. @param {string} on */
export const calendarDayHref = (on) => (isDate(on) ? `/admin/work/calendar/?on=${on}` : "/admin/work/calendar/");

/** 달력 주소의 ?on=(한 칸 찾기에서 들어올 때). 올바른 날짜만 받는다. @param {string} search */
export function calendarDayFromSearch(search) {
  const on = new URLSearchParams(search ?? "").get("on") ?? "";
  return isDate(on) ? on : null;
}

/**
 * 메모가 가는 곳: 손님(또는 거래의 손님)이 있으면 손님 카드, 없으면 메모 창고.
 * @param {{ id?: string, customer: { id: string, displayName: string } | null }} note
 */
export function noteTarget(note) {
  if (note.customer) return { href: customerHref(note.customer.id), label: note.customer.displayName || "손님 카드" };
  // 메모 창고 메모는 그 메모 한 장 편집 화면으로 바로 간다(대조표 11위 PR 4). id가 UUID가 아니면 메모 창고 목록.
  const href = noteEditHref(note.id ?? null);
  return { href: href.includes("?id=") ? href : "/admin/work/notes/", label: "메모 창고" };
}

/**
 * 메모 글에서 찾은 말 둘레만 잘라 보인다(앞뒤 '…'). 찾은 곳을 모르면 앞에서부터.
 * @param {string} body @param {string} q
 */
export function noteSnippet(body, q, max = SEARCH_SNIPPET_MAX) {
  const text = String(body ?? "").replace(/\s+/gu, " ").trim();
  if (text.length <= max) return text;
  const needle = cleanQuery(q).toLowerCase();
  const at = needle ? text.toLowerCase().indexOf(needle) : -1;
  const start = at > 20 ? Math.min(at - 20, text.length - max) : 0;
  const piece = text.slice(start, start + max);
  return `${start > 0 ? "…" : ""}${piece}${start + max < text.length ? "…" : ""}`;
}

/** 메모 한 줄의 때·가는 곳 @param {{ createdAt: string, customer: { id: string, displayName: string } | null }} note @param {string} today */
export const noteMetaText = (note, today) => `${noteTimeText(note.createdAt, today)} · ${noteTarget(note).label}`;

/**
 * 거래 일정 한 줄: 날짜 · 제목 / 거래 이름 · 손님 이름 · 끝냄
 * @param {{ dueOn: string, title: string, done: boolean, deal: { title: string }, customer: { displayName: string } | null }} event @param {string} today
 */
export function eventLines(event, today) {
  const sub = [event.deal?.title, event.customer?.displayName, event.done ? "끝냄" : ""].filter(Boolean).join(" · ");
  return { head: `${dateText(event.dueOn, today)} · ${event.title}`, sub: `거래 일정${sub ? ` · ${sub}` : ""}` };
}

/**
 * 거래 없는 일정 한 줄: 날짜(반복이면 다음 날) 시각 · 제목 / 꼬리표 · 반복
 * @param {{ on: string, title: string, tag: string, startTime: string | null, endTime: string | null, repeatRule: string }} appointment @param {string} today
 */
export function appointmentLines(appointment, today) {
  const time = appointment.startTime ? ` ${appointment.endTime ? `${appointment.startTime} ~ ${appointment.endTime}` : appointment.startTime}` : "";
  const repeat = appointment.repeatRule && appointment.repeatRule !== "none" ? ` · ${repeatLabels[appointment.repeatRule] ?? ""} 반복(다음 날)` : "";
  return { head: `${dateText(appointment.on, today)}${time} · ${appointment.title}`, sub: `${tagLabels[appointment.tag] ?? "일정"}${repeat}` };
}

/**
 * 일정 다가오는 순(사용자 결정 2026-11-30 "다가오는 순으로 해", 서버 worker/work-search.mjs와 같은 순서):
 * 오늘 포함 뒤 일정은 가까운 날부터, 그 뒤에 지난 일정은 최근 것부터. 같은 날은 시각 없는 것 먼저, 그다음 시각 순. 나머지는 받은 순서 그대로.
 * @template {{ on: string, time: string | null }} T
 * @param {T[]} items @param {string} today 한국 날짜 YYYY-MM-DD
 * @returns {T[]}
 */
export function sortUpcoming(items, today) {
  return items.map((item, index) => ({ item, index })).sort((a, b) => {
    const aPast = a.item.on < today;
    const bPast = b.item.on < today;
    if (aPast !== bPast) return aPast ? 1 : -1;
    if (a.item.on !== b.item.on) return (a.item.on < b.item.on) === !aPast ? -1 : 1;
    const aTime = a.item.time ?? "";
    const bTime = b.item.time ?? "";
    if (aTime !== bTime) return aTime < bTime ? -1 : 1;
    return a.index - b.index;
  }).map(({ item }) => item);
}

/** 메모·일정 묶음 제목 "메모 2건" · "일정 20건 이상"(종류마다 20건까지 받으므로 더 있으면 '이상', 손님 'n명 이상'과 같음) @param {string} name @param {number} count @param {boolean} more */
export const groupTitle = (name, count, more) => `${name} ${count.toLocaleString("ko-KR")}건${more ? " 이상" : ""}`;

/**
 * 찾은 손님 목록 위 한 줄: 메모·일정도 찾았는지, 초성 찾기면 그 뜻.
 * @param {{ initials: boolean, notes?: number, events?: number }} found events는 거래 일정 + 거래 없는 일정
 */
export function foundSummaryText({ initials, notes = 0, events = 0 }) {
  if (initials) return "이름 첫 자음(초성)으로 손님만 찾았습니다. 메모·일정은 글자로 찾아 주세요.";
  if (notes + events === 0) return "메모·일정에서는 찾은 것이 없습니다.";
  return `메모 ${notes.toLocaleString("ko-KR")}건 · 일정 ${events.toLocaleString("ko-KR")}건도 찾았습니다.`;
}

/** 초성 찾기에서 읽는 범위를 넘었을 때 */
export const scanLimitedText = (limit = INITIALS_SCAN_LIMIT) => `초성 찾기는 최근 고친 손님 ${limit.toLocaleString("ko-KR")}명 안에서만 찾았습니다. 이름을 글자로 넣으면 모두 찾습니다.`;
