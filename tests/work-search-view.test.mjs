// 한 칸 찾기 화면 글·주소 순수 함수(src/lib/work/search-view.mjs) 시험. 이름·글은 모두 지어낸 값이다.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SEARCH_OTHER_TYPES, appointmentLines, calendarDayFromSearch, calendarDayHref, eventLines, foundSummaryText, groupTitle,
  isInitialsSearch, noteMetaText, noteSnippet, noteTarget, otherSearchQuery, scanLimitedText, sortUpcoming,
} from "../src/lib/work/search-view.mjs";

const TODAY = "2026-11-30";

test("초성 찾기 판정과 메모·일정 요청 조건(q·types 둘뿐)", () => {
  assert.equal(isInitialsSearch("ㅇㅎㅈ"), true);
  assert.equal(isInitialsSearch("  ㅇ ㅎ "), true);
  assert.equal(isInitialsSearch("이한중"), false);
  assert.equal(isInitialsSearch("ㅇㅎ1"), false);
  assert.equal(isInitialsSearch(""), false);
  const query = otherSearchQuery("  현금 3억 ");
  assert.deepEqual([...query.keys()], ["q", "types"]);
  assert.equal(query.get("q"), "현금 3억");
  assert.equal(query.get("types"), SEARCH_OTHER_TYPES);
  assert.equal(SEARCH_OTHER_TYPES, "notes,events,appointments", "손님은 목록 API가 따로 찾음");
});

test("달력 고리는 날짜 하나만 싣고, 달력은 올바른 날짜만 받는다", () => {
  assert.equal(calendarDayHref("2026-12-20"), "/admin/work/calendar/?on=2026-12-20");
  assert.equal(calendarDayHref("2026-02-30"), "/admin/work/calendar/", "없는 날짜");
  assert.equal(calendarDayHref(""), "/admin/work/calendar/");
  assert.equal(calendarDayFromSearch("?on=2026-12-20"), "2026-12-20");
  assert.equal(calendarDayFromSearch("?on=2026-13-01"), null);
  assert.equal(calendarDayFromSearch("?on=2026-12-20T00:00"), null);
  assert.equal(calendarDayFromSearch(""), null);
  assert.equal(calendarDayFromSearch("?x=1"), null);
});

test("메모는 손님(거래의 손님)이 있으면 손님 카드, 없으면 메모 창고로 가고, 찾은 말 둘레만 자른다", () => {
  const customer = { id: "11111111-1111-4111-8111-111111111111", displayName: "가상 손님 가" };
  assert.deepEqual(noteTarget({ customer }), { href: `/admin/work/customers/detail/?id=${customer.id}`, label: "가상 손님 가" });
  const noteId = "22222222-2222-4222-8222-222222222222";
  assert.deepEqual(noteTarget({ id: noteId, customer: null }), { href: `/admin/work/notes/edit/?id=${noteId}`, label: "메모 창고" }, "메모 창고 메모는 그 메모 편집 화면");
  assert.deepEqual(noteTarget({ id: "not-a-uuid", customer: null }), { href: "/admin/work/notes/", label: "메모 창고" }, "UUID가 아니면 목록");
  assert.deepEqual(noteTarget({ customer: null }), { href: "/admin/work/notes/", label: "메모 창고" });
  assert.equal(noteMetaText({ createdAt: "2026-11-30T01:05:00.000Z", customer: null }, TODAY), "11. 30. 10:05 · 메모 창고");
  assert.equal(noteSnippet("짧은  메모\n둘째 줄", "메모"), "짧은 메모 둘째 줄", "짧으면 빈칸만 하나로");
  const long = `${"가".repeat(60)} 현금 3억 ${"나".repeat(60)}`;
  const piece = noteSnippet(long, "현금 3억", 40);
  assert.match(piece, /^…/u);
  assert.match(piece, /…$/u);
  assert.ok(piece.includes("현금 3억"));
  assert.equal([...piece.replace(/…/gu, "")].length, 40);
  assert.equal(noteSnippet("가".repeat(50), "없음", 40), `${"가".repeat(40)}…`, "찾은 곳을 모르면 앞에서부터");
});

test("일정 한 줄: 거래 일정은 거래·손님, 거래 없는 일정은 시각·꼬리표·반복", () => {
  assert.deepEqual(eventLines({ dueOn: "2026-12-20", title: "잔금", done: false, deal: { title: "가상숲 매매" }, customer: { displayName: "가상 손님 가" } }, TODAY), {
    head: "12. 20. · 잔금", sub: "거래 일정 · 가상숲 매매 · 가상 손님 가",
  });
  assert.equal(eventLines({ dueOn: "2027-01-02", title: "중도금", done: true, deal: { title: "가상" }, customer: null }, TODAY).head, "2027. 1. 2. · 중도금");
  assert.equal(eventLines({ dueOn: "2027-01-02", title: "중도금", done: true, deal: { title: "가상" }, customer: null }, TODAY).sub, "거래 일정 · 가상 · 끝냄");
  assert.deepEqual(appointmentLines({ on: "2026-12-01", title: "집 보여 주기", tag: "showing", startTime: "14:00", endTime: "15:00", repeatRule: "none" }, TODAY), {
    head: "12. 1. 14:00 ~ 15:00 · 집 보여 주기", sub: "안내",
  });
  assert.deepEqual(appointmentLines({ on: "2026-12-01", title: "점검", tag: "routine", startTime: null, endTime: null, repeatRule: "weekly" }, TODAY), {
    head: "12. 1. · 점검", sub: "일상 · 매주 반복(다음 날)",
  });
});

test("묶음 제목·요약 줄·초성 범위 안내", () => {
  assert.equal(groupTitle("메모", 2, false), "메모 2건");
  assert.equal(groupTitle("일정", 23, true), "일정 23건 이상");
  assert.match(foundSummaryText({ initials: true }), /초성/u);
  assert.equal(foundSummaryText({ initials: false, notes: 0, events: 0 }), "메모·일정에서는 찾은 것이 없습니다.");
  assert.equal(foundSummaryText({ initials: false, notes: 1, events: 3 }), "메모 1건 · 일정 3건도 찾았습니다.");
  assert.match(scanLimitedText(), /2,000명/u);
});

test("일정은 다가오는 순: 오늘 포함 뒤는 가까운 날부터, 지난 것은 최근 것부터, 같은 날은 시각 없는 것 먼저", () => {
  const items = [
    { on: "2026-11-01", time: null, name: "먼 지난" },
    { on: "2026-12-20", time: null, name: "잔금" },
    { on: "2026-11-29", time: "10:00", name: "어제" },
    { on: "2026-12-03", time: "14:00", name: "집 보여 주기" },
    { on: TODAY, time: "09:00", name: "오늘 아침" },
    { on: TODAY, time: null, name: "오늘 하루 종일" },
    { on: "2026-12-03", time: null, name: "중도금" },
    { on: "2026-12-03", time: null, name: "같은 날 둘째" },
  ];
  assert.deepEqual(sortUpcoming(items, TODAY).map((item) => item.name),
    ["오늘 하루 종일", "오늘 아침", "중도금", "같은 날 둘째", "집 보여 주기", "잔금", "어제", "먼 지난"]);
  assert.equal(items[0].name, "먼 지난");
  assert.deepEqual(sortUpcoming([], TODAY), []);
});
