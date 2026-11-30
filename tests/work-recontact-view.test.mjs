// 손님 카드 '다시 연락할 날' 칸(0010, 중개날개 대조표 6위)의 순수 함수와 화면 원본 정적 검사(테스트 체크리스트 T2-181 ~ T2-183).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  RECONTACT_SHOWN_MAX,
  checkRecontactInput,
  findCreatedTask,
  recontactCountText,
  recontactDateText,
  recontactErrorText,
  recontactQuickDates,
  recontactSavedText,
  recontactTitle,
} from "../src/lib/work/recontact-view.mjs";
import { TASK_TITLE_MAX } from "../src/lib/work/tasks-view.mjs";

const readSource = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("T2-181 다시 연락할 날 순수 함수: 처음 제목·빠른 날짜·날짜 꼭 넣기·개수·날짜 글·넣은 뒤 알림·답 잃었을 때 찾기·오류 문장", async () => {
  assert.equal(recontactTitle("가상 손님"), "가상 손님 다시 연락");
  assert.equal(recontactTitle("  가상   손님 "), "가상 손님 다시 연락");
  assert.equal(recontactTitle(""), "다시 연락");
  const long = recontactTitle("가".repeat(100));
  assert.equal(Array.from(long).length, TASK_TITLE_MAX);
  assert.ok(long.endsWith(" 다시 연락"));

  assert.deepEqual(recontactQuickDates("2026-11-30"), [
    { label: "내일", date: "2026-12-01" },
    { label: "3일 뒤", date: "2026-12-03" },
    { label: "1주 뒤", date: "2026-12-07" },
    { label: "2주 뒤", date: "2026-12-14" },
  ]);
  assert.deepEqual(recontactQuickDates("오늘"), []);

  assert.deepEqual(checkRecontactInput({ title: " 가상  손님 다시 연락 ", dueOn: "2026-12-03" }), { ok: true, value: { title: "가상 손님 다시 연락", dueOn: "2026-12-03" } });
  assert.deepEqual(checkRecontactInput({ title: "가상", dueOn: "" }), { ok: false, errors: { dueOn: "다시 연락할 날을 골라 주세요." } });
  assert.deepEqual(checkRecontactInput({ title: "", dueOn: "" }), { ok: false, errors: { title: "제목을 넣어 주세요.", dueOn: "다시 연락할 날을 골라 주세요." } });
  assert.deepEqual(checkRecontactInput({ title: "가상", dueOn: "2026-02-30" }), { ok: false, errors: { dueOn: "날짜를 달력에서 골라 주세요." } });

  assert.equal(recontactCountText(0), "없음");
  assert.equal(recontactCountText(3), "3개");
  assert.equal(recontactCountText(RECONTACT_SHOWN_MAX), `${RECONTACT_SHOWN_MAX}개 이상`);
  assert.equal(recontactDateText("2026-11-24", "2026-11-30"), "11. 24.(화) · 6일 지남");
  assert.equal(recontactDateText("2026-12-03", "2026-11-30"), "12. 3.(목)");
  assert.equal(recontactDateText(null, "2026-11-30"), "날짜 없음");
  assert.equal(recontactSavedText({ title: "가상 다시 연락", dueOn: "2026-12-03" }), "✓ '가상 다시 연락'을(를) 12월 3일(목) 할 일로 넣었습니다. 할 일 화면·대시보드·휴대폰 캘린더에도 뜹니다.");

  const tasks = [{ id: "a", title: "가상 다시 연락", dueOn: "2026-12-03" }, { id: "b", title: "가상 다시 연락", dueOn: "2026-12-03" }];
  assert.equal(findCreatedTask(["a"], tasks, { title: "가상 다시 연락", dueOn: "2026-12-03" })?.id, "b", "보내기 전에 있던 줄은 빼고 찾음");
  assert.equal(findCreatedTask(["a", "b"], tasks, { title: "가상 다시 연락", dueOn: "2026-12-03" }), null);
  assert.equal(findCreatedTask([], tasks, { title: "가상 다시 연락", dueOn: "2026-12-04" }), null, "날짜가 다르면 아님");

  assert.match(recontactErrorText("VALIDATION_FAILED", ["customerId"], "x"), /이 손님을 찾지 못했습니다/u);
  assert.equal(recontactErrorText("VALIDATION_FAILED", ["title"], "x"), "x");
  assert.match(recontactErrorText("VERSION_CONFLICT", [], "x"), /이 손님이 지워져/u);
  assert.match(recontactErrorText("WORK_SCHEMA_OUTDATED", [], "x"), /10번/u);
});

test("T2-182 다시 연락할 날 칸은 서버를 직접 부르지 않고(createTask·손님 카드 다시 읽기만), 브라우저 저장소·주소 바꾸기·기록 남기기를 쓰지 않으며 제목을 HTML로 넣지 않는다", async () => {
  const forbidden = [
    ["fetch", /\bfetch\s*\(/u],
    ["XMLHttpRequest", /XMLHttpRequest/u],
    ["sendBeacon", /sendBeacon/u],
    ["localStorage", /localStorage/u],
    ["sessionStorage", /sessionStorage/u],
    ["indexedDB", /indexedDB/iu],
    ["cookie", /document\.cookie/u],
    ["history", /\b(?:pushState|replaceState)\b/u],
    ["location write", /\blocation(?:\.(?:href|hash|search|pathname))?\s*=(?!=)/u],
    ["console", /\bconsole\.(?:log|info|warn|error|debug)\s*\(/u],
    ["innerHTML", /innerHTML|insertAdjacentHTML/u],
  ];
  for (const file of ["src/lib/work-recontact-section.ts", "src/lib/work/recontact-view.mjs"]) {
    const source = await readSource(file);
    for (const [name, pattern] of forbidden) assert.doesNotMatch(source, pattern, `${file}: ${name}`);
  }
  const section = await readSource("src/lib/work-recontact-section.ts");
  assert.match(section, /import \{ WorkApiError, createTask \} from "\.\/work-tasks-client";/u);
  assert.match(section, /createTask\(\{ title: checked\.value\.title, dueOn: checked\.value\.dueOn, customerId: id \}\)/u, "보내는 칸은 제목·날짜·손님 ID 셋뿐");
  assert.match(section, /dealSaveUnsure\(code, httpStatus\)/u, "답을 잃으면 다시 읽어 확인(같은 할 일 둘 막기)");
  assert.match(section, /const revealStatus = \(\) => status\.scrollIntoView\(\{ block: "nearest" \}\);/u, "넣은 뒤·실패 알림을 아래 고정 막대 위로 당김");
  assert.equal((section.match(/revealStatus\(\);/gu) ?? []).length, 2, "성공 알림·실패 알림 두 곳");
});

test("T2-183 손님 카드는 기본 정보 다음(PC는 오른쪽 칸 맨 위)에 '다시 연락할 날' 칸을 두고, 다시 읽기·떠나기 전 묻기·열 때 비우기에 잇는다. 할 일 줄은 붙인 손님을 손님 카드 고리로 보인다", async () => {
  const detail = await readSource("src/pages/admin/work/customers/detail.astro");
  const side = detail.slice(detail.indexOf('<div class="cu-two__side">'), detail.indexOf('<div class="cu-two__main">'));
  const main = detail.slice(detail.indexOf('<div class="cu-two__main">'));
  const block = main.slice(0, main.indexOf("cu-deals-title"));
  assert.doesNotMatch(side, /data-rc-root/u, "화면에 붙어 따라오는 왼쪽 칸(1100px 이상 sticky)에는 넣지 않음");
  assert.match(block, /data-rc-root/u, "오른쪽 칸 맨 위, 거래·일정 앞");
  assert.match(detail, /recontact\.render\(detail, today\);/u);
  assert.match(detail, /!recontact\.hasPending\(\)/u);
  assert.match(detail, /recontact\.reset\(\);/u);
  assert.doesNotMatch(block, /<form\b/u, "form 제출 없음");
  for (const match of block.matchAll(/<input\b[^>]*>/gu)) assert.match(match[0], /autocomplete="off"/u, match[0]);

  const dom = await readSource("src/lib/work-tasks-dom.ts");
  assert.match(dom, /link\.href = `\/admin\/work\/customers\/detail\/\?id=\$\{encodeURIComponent\(customer\.id\)\}`;/u, "주소에는 손님 UUID만");
  assert.match(dom, /element\("span", "tk-customer__name", customer\.displayName\)/u, "이름은 글자로만");
});
