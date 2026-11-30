// 거래 완료 '이번 달 모음'(대조표 13위 PR 6b, 2026-11-30 사용자 답 "모양 11번째로 이대로 (추천)"·"6건 (추천)")의 순수 함수·원본 검사. 테스트 체크리스트 TK-340 ~.
// 그림(2 · 6건, 줄 빼기, 가격 칸 숨김, 다른 모양 바이트 그대로)은 e2e/admin-paper-done-month.spec.mjs가 본다. 단지 이름은 지어낸 값이다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DONE_CONSULT, DONE_COPY, DONE_GUARD, DONE_MONTH_LIMITS, DONE_MONTH_SHAPE, DONE_MONTH_WARN, DONE_SHAPES, DONE_STAMP_DEFAULTS, buildDoneMonthNotice, doneStampForm } from "../src/lib/work/promo-paper.mjs";
import { checkPaperCopy, defaultPaperCopy, paperCopyFields } from "../src/lib/work/paper-copy.mjs";
import { shapeParts } from "../src/lib/work/paper-layout.mjs";
import { findDateText } from "../src/lib/work/paper-parts.mjs";

const office = JSON.parse(await readFile(new URL("../src/data/office.json", import.meta.url), "utf8"));
const readSource = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const row = (complexName, dealType = "sale", areaM2 = "84.97") => ({ complexName, dealType, areaM2 });
const SIX = [row("가상숲 행복단지"), row("가상리더스시티 5블록", "jeonse", "59.9"), row("가상 신흥 하늘마을", "monthly-rent", "114.2"), row("가상 천동 햇살타운", "sale", "74.5"), row("가상숲 행복단지"), row("가상 동구 푸른마을", "jeonse", "101")];

test("TK-340 모양 11번째 '이번 달 모음': 2 ~ 6건, 처음 꼴 동그라미, 부품 넷(머리·거래 목록·도장은 크림색 칸, 전화·안내 글은 초록 띠 칸), 문구 칸 넷", () => {
  assert.deepEqual(DONE_SHAPES[10], ["month", "이번 달 모음"]);
  assert.equal(DONE_SHAPES.length, 11, "앞 10가지 뒤에 하나만");
  assert.equal(DONE_MONTH_SHAPE, "month");
  assert.deepEqual(DONE_MONTH_LIMITS, { min: 2, max: 6 });
  assert.equal(DONE_STAMP_DEFAULTS.month, "circle");
  assert.equal(doneStampForm("month", "rect"), "rect");
  assert.equal(doneStampForm("month", null), "circle");
  assert.deepEqual(shapeParts("done:month").map((item) => [item.id, item.label, item.zone]), [["head", "머리", "cream"], ["list", "거래 목록", "cream"], ["stamp", "도장", "cream"], ["call", "전화·안내 글", "green"]]);
  assert.deepEqual(paperCopyFields("done", office).month.map((item) => [item.key, item.max, item.optional]), [["head", 12, false], ["line1", 24, true], ["stamp1", 3, false], ["stamp2", 3, true]]);
  assert.equal(DONE_MONTH_WARN, "거래하신 분이 알아볼 수 있으면 빼 주세요.");
});

test("TK-341 문구: 처음 문구에 달 숫자·날짜가 없고, '이번 달'은 통과하며 '11월'·'2026년'·층은 막는다", () => {
  assert.deepEqual(DONE_COPY.month, { head: "이번 달 거래 완료", lines: ["좋은 분들께 잘 이어 드렸습니다."] });
  const first = checkPaperCopy("done", "month", {}, office);
  assert.equal(first.ok, true);
  assert.deepEqual(first.copy, defaultPaperCopy("done", "month", office));
  assert.deepEqual(findDateText(Object.values(first.copy)), []);
  assert.deepEqual(findDateText(["이번 달 거래 완료"]), [], "'이번 달'은 날짜 모양이 아님");
  assert.equal(checkPaperCopy("done", "month", { head: "11월 거래 완료" }, office).ok, false, "달 숫자");
  assert.equal(checkPaperCopy("done", "month", { head: "2026년 거래 완료" }, office).ok, false, "해 숫자");
  assert.equal(checkPaperCopy("done", "month", { line1: "3층 집도 이어 드렸습니다" }, office).ok, false, "층");
  assert.equal(checkPaperCopy("done", "month", { head: "" }, office).ok, false, "큰 제목은 비울 수 없음");
  assert.equal(checkPaperCopy("done", "month", { line1: "" }, office).ok, true, "한 줄 글은 비워도 됨");
});

test("TK-342 거래 목록 글: 2 · 6건은 만들고 줄마다 단지 이름·면적·거래 종류만, 가격·날짜·동·층·호수 없음, 같은 줄 둘은 합치지 않음", () => {
  const two = buildDoneMonthNotice(SIX.slice(0, 2), office);
  assert.equal(two.ok, true);
  assert.deepEqual(two.notice.items, [{ name: "가상숲 행복단지", fact: "전용 84㎡대 · 매매" }, { name: "가상리더스시티 5블록", fact: "전용 59㎡대 · 전세" }]);
  assert.equal(two.notice.price, null);
  assert.equal(two.notice.guard, DONE_GUARD);
  assert.deepEqual(two.notice.message, ["이번 달 2건의 계약을 마쳤습니다.", DONE_CONSULT]);
  assert.deepEqual(two.notice.disclosure.length, 3, "사무소 명시사항 3줄");
  const six = buildDoneMonthNotice(SIX, office);
  assert.equal(six.ok, true);
  assert.equal(six.notice.items.length, 6);
  assert.deepEqual(six.notice.items[0], six.notice.items[4], "같은 단지·면적·거래 종류 두 줄은 그대로 두 줄");
  assert.equal(six.notice.items[2].fact, "전용 114㎡대 · 월세");
  const free = [...Object.values(six.notice).flat().filter((value) => typeof value === "string"), ...six.notice.items.flatMap((item) => [item.name, item.fact])].filter((value) => !six.notice.disclosure.includes(value));
  assert.deepEqual(findDateText(free), []);
  assert.doesNotMatch(free.join("\n"), /[0-9]+\s*(?:동(?!구)|층|호)|만 원|억/u, "동·층·호수·가격 없음");
  // 가격을 켜고 값을 넣어 보내도 읽지 않는다.
  const priced = buildDoneMonthNotice(SIX.slice(0, 2).map((item) => ({ ...item, priceOn: true, amountMan: "41500" })), office);
  assert.equal(priced.ok, true);
  assert.equal(priced.notice.price, null);
  assert.doesNotMatch(JSON.stringify(priced.notice), /4억|41,500|41500/u);
});

test("TK-343 막기: 1건·7건·빈 목록은 건수 알림, 틀린 줄은 'n번째 거래: …', 사무소 명시사항이 비면 만들지 않음", () => {
  for (const rows of [[], [row("가상숲 행복단지")], null, "x"]) {
    const result = buildDoneMonthNotice(rows, office);
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "COUNT");
  }
  assert.match(buildDoneMonthNotice([row("가상숲 행복단지")], office).error.message, /2건부터.*다른 모양/u);
  assert.match(buildDoneMonthNotice([...SIX, row("가상 일곱째 단지")], office).error.message, /6건까지/u);
  const dong = buildDoneMonthNotice([row("가상숲 행복단지"), row("가상숲 101동")], office);
  assert.equal(dong.error.code, "NAME");
  assert.match(dong.error.message, /^2번째 거래: 단지 이름에는 동 번호·호수·층을 넣지 않습니다\./u);
  const area = buildDoneMonthNotice([row("가상숲 행복단지"), row("가상 둘째 단지"), row("가상 셋째 단지", "sale", "5")], office);
  assert.equal(area.error.code, "AREA");
  assert.match(area.error.message, /^3번째 거래: /u);
  const empty = buildDoneMonthNotice([row("가상숲 행복단지"), row("")], office);
  assert.match(empty.error.message, /^2번째 거래: 단지 이름을 넣어 주세요\./u);
  const date = buildDoneMonthNotice([row("가상숲 11월"), row("가상 둘째 단지")], office);
  assert.match(date.error.message, /^1번째 거래: 단지 이름에는 날짜를/u);
  assert.equal(buildDoneMonthNotice(SIX.slice(0, 2), { ...office, registrationNumber: "" }).error.code, "OFFICE");
});

test("TK-344 원본: 화면은 이 모양에서 가격 칸·'가격 넣기'를 숨기고 거래 목록을 buildDoneMonthNotice()로 읽으며, 그림은 DRAW에 month를 둔다", async () => {
  const page = await readSource("src/pages/admin/work/paper.astro");
  assert.match(page, /data-done-price-field/u);
  assert.match(page, /priceField\.hidden = isMonth\(\);/u);
  assert.match(page, /const off = !priceOn\.checked \|\| isMonth\(\);/u);
  assert.match(page, /buildDoneMonthNotice\(\[\{ complexName: name\.value, dealType: deal\.value, areaM2: area\.value \}, \.\.\.monthRows\.slice\(0, monthCount - 1\)\.map\(monthValues\)\], office\)/u);
  assert.match(page, /\{DONE_MONTH_WARN\}/u, "위험 안내 한 줄");
  assert.doesNotMatch(page, /localStorage|sessionStorage|indexedDB|fetch\(/u, "저장·서버 전송 없음");
  const shapes = await readSource("src/lib/work-done-shapes.ts");
  assert.match(shapes, /memo: drawMemo, cork: drawCork, month: drawMonth \};/u);
  assert.match(shapes, /if \(count <= 3\) return \{ row: 150, name: 56, fact: 36 \};/u);
  assert.match(shapes, /if \(count === 4\) return \{ row: 128, name: 50, fact: 34 \};/u);
  assert.match(shapes, /return \{ row: 104, name: 44, fact: 30 \};/u);
});
