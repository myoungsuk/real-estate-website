// 거래 완료 틀 더하기·도장 꼴 고르기(대조표 13위 PR 6, 2026-11-30 사용자 지시 "11위랑 13위도 진행해")의 순수 함수·원본 검사. 테스트 체크리스트 TK-330 ~.
// 그림 바이트(처음 꼴 = 지금 그림, 사진 없는 '사진 배경'에 그림자 없음)는 e2e/admin-paper-done-shapes.spec.mjs가 본다. 단지 이름은 지어낸 값이다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DONE_COPY, DONE_SHAPES, DONE_STAMP_DEFAULTS, DONE_STAMP_FORMS, doneStampForm } from "../src/lib/work/promo-paper.mjs";
import { checkPaperCopy, defaultPaperCopy, paperCopyFields, stampLines, stampWords } from "../src/lib/work/paper-copy.mjs";
import { SHAPE_PARTS, shapeParts } from "../src/lib/work/paper-layout.mjs";
import { photoCoverCrop, photoStartPlace } from "../src/lib/work/paper-photo.mjs";
import { findDateText } from "../src/lib/work/paper-parts.mjs";

const office = JSON.parse(await readFile(new URL("../src/data/office.json", import.meta.url), "utf8"));
const NEW = ["photo", "sold", "ribbon", "memo", "cork"];
const readSource = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("TK-330 모양: 앞 5가지 번호·이름은 그대로, 새 5가지가 그 뒤에 붙는다(11번째 '이번 달 모음'은 TK-340)", () => {
  assert.deepEqual(DONE_SHAPES.slice(0, 5), [["basic", "기본"], ["white", "흰 종이"], ["green", "초록 카드"], ["receipt", "영수증"], ["stamp", "도장"]]);
  assert.deepEqual(DONE_SHAPES.slice(5, 10), [["photo", "사진 배경"], ["sold", "SOLD 타원"], ["ribbon", "축하 리본"], ["memo", "손글씨 메모지"], ["cork", "코르크판 메모"]]);
  // 새 모양마다 끌어 옮기는 부품 목록이 있고 도장 부품이 있다(도장 꼴을 고를 수 있는 모양).
  for (const shape of NEW) {
    assert.ok(Object.hasOwn(SHAPE_PARTS, `done:${shape}`), shape);
    assert.ok(shapeParts(`done:${shape}`).some((item) => item.id === "stamp"), `${shape} 도장 부품`);
  }
  assert.deepEqual(shapeParts("done:photo").map((item) => item.id), ["stamp", "name", "message", "call"]);
  assert.deepEqual(shapeParts("done:memo").map((item) => item.id), ["memo", "stamp", "call"]);
  assert.deepEqual(shapeParts("done:cork").map((item) => item.id), ["card", "note", "stamp", "call"]);
  assert.equal(shapeParts("done:sold").find((item) => item.id === "name").pricedLabel, "단지 이름·면적·가격");
});

test("TK-331 도장 꼴: 네모·타원·동그라미, 모양마다 처음 꼴은 지금 그림의 꼴, '도장' 모양은 고르기 없음, 모르는 값은 처음 꼴", () => {
  assert.deepEqual(DONE_STAMP_FORMS, [["rect", "네모"], ["oval", "타원"], ["circle", "동그라미"]]);
  assert.deepEqual(Object.keys(DONE_STAMP_DEFAULTS).sort(), DONE_SHAPES.map(([value]) => value).sort(), "모든 모양에 처음 꼴");
  assert.deepEqual([DONE_STAMP_DEFAULTS.basic, DONE_STAMP_DEFAULTS.white, DONE_STAMP_DEFAULTS.green, DONE_STAMP_DEFAULTS.receipt], ["rect", "circle", "circle", "circle"], "지금 그림 그대로");
  assert.equal(doneStampForm("stamp", "oval"), null, "큰 도장 모양은 고르기에서 뺌");
  assert.equal(doneStampForm("white", "oval"), "oval");
  assert.equal(doneStampForm("white", null), "circle");
  assert.equal(doneStampForm("photo", "triangle"), "oval", "모르는 꼴은 처음 꼴");
  assert.equal(doneStampForm("nope", "rect"), null, "모르는 모양");
});

test("TK-332 새 모양 문구: 처음 문구는 검사를 통과하고 날짜 모양이 없다, 도장 글 한 칸(사진 배경·SOLD 타원)·두 칸을 그릴 줄로 바꾼다", () => {
  const fields = paperCopyFields("done", office);
  assert.deepEqual(fields.photo.map((item) => item.key), ["stamp", "line1"]);
  assert.deepEqual(fields.sold.map((item) => item.key), ["stamp", "line1"]);
  assert.deepEqual(fields.ribbon.map((item) => item.key), ["head", "line1", "stamp1", "stamp2"]);
  assert.deepEqual(fields.memo.map((item) => item.key), ["head", "line1", "line2", "stamp1", "stamp2"]);
  assert.deepEqual(fields.cork.map((item) => item.key), ["head", "line1", "line2", "stamp1", "stamp2"]);
  for (const shape of NEW) {
    const checked = checkPaperCopy("done", shape, {}, office);
    assert.equal(checked.ok, true, shape);
    assert.deepEqual(checked.copy, defaultPaperCopy("done", shape, office), shape);
    assert.deepEqual(findDateText(Object.values(checked.copy)), [], shape);
  }
  assert.deepEqual(findDateText([JSON.stringify(DONE_COPY)]), []);
  // 도장 글: 빈 칸은 막고, 날짜·층은 막는다(다른 모양과 같은 검사).
  assert.equal(checkPaperCopy("done", "photo", { stamp: "" }, office).ok, false);
  assert.equal(checkPaperCopy("done", "sold", { line1: "11월 24일 계약" }, office).ok, false);
  assert.equal(checkPaperCopy("done", "memo", { line1: "" }, office).ok, true, "한 줄 글은 비워도 됨");
  assert.deepEqual(stampWords({ stamp: "SOLD" }), ["SOLD"]);
  assert.deepEqual(stampWords({ stamp1: "계약", stamp2: "완료" }), ["계약", "완료"]);
  assert.deepEqual(stampWords({ stamp1: "계약", stamp2: "" }), stampLines({ stamp1: "계약", stamp2: "" }));
});

test("TK-333 '사진 배경' 첫 사진 자리: 사진 가운데를 칸 비율로 잘라 칸을 꼭 채우고(cover) 그 크기가 배율 1, 칸 왼쪽 위", () => {
  const area = { left: 24, top: 24, right: 1056, bottom: 966 };
  // 가로 사진(4:3, 2000×1500): 높이를 다 쓰고 양옆을 같게 잘라 낸다.
  const wide = photoCoverCrop({ width: 2000, height: 1500 }, area);
  assert.deepEqual({ w: wide.w, h: wide.h, place: wide.place }, { w: 1032, h: 942, place: { x: 24, y: 24, k: 1 } });
  assert.equal(wide.sh, 1500);
  assert.equal(wide.sy, 0);
  assert.equal(wide.sw, Math.round(1032 * (1500 / 942)));
  assert.equal(wide.sx, Math.floor((2000 - wide.sw) / 2), "양옆을 같게");
  // 세로 사진(2:3, 1334×2000): 폭을 다 쓰고 위아래를 같게 잘라 낸다.
  const tall = photoCoverCrop({ width: 1334, height: 2000 }, area);
  assert.equal(tall.sw, 1334);
  assert.equal(tall.sx, 0);
  assert.equal(tall.sh, Math.round(942 * (1334 / 1032)));
  assert.equal(tall.sy, Math.floor((2000 - tall.sh) / 2));
  // 잘라 낼 곳은 늘 사진 안, 비율은 칸과 같다(반올림 1px 안).
  for (const crop of [wide, tall, photoCoverCrop({ width: 1999, height: 7 }, area), photoCoverCrop({ width: 5, height: 1999 }, area)]) {
    assert.ok(crop.sx >= 0 && crop.sy >= 0 && crop.sw >= 1 && crop.sh >= 1);
    assert.ok(Math.abs(crop.sw / crop.sh - 1032 / 942) < 0.2 || crop.sw === 1 || crop.sh === 1);
  }
  // 칸 끝이 소수면 칸 안으로(왼쪽 위는 올림, 크기는 내림).
  const odd = photoCoverCrop({ width: 800, height: 600 }, { left: 24.5, top: 24.2, right: 1056.4, bottom: 900.9 });
  assert.deepEqual(odd.place, { x: 25, y: 25, k: 1 });
  assert.ok(odd.place.x + odd.w <= 1056.4 && odd.place.y + odd.h <= 900.9);
  assert.equal(photoCoverCrop({ width: 0, height: 600 }, area), null);
  assert.equal(photoCoverCrop({ width: 800, height: 600 }, { left: 24, top: 24, right: 24, bottom: 900 }), null);
  // 둘째부터·다른 모양은 지금처럼 가운데 배율 1.
  assert.equal(photoStartPlace({ w: 360, h: 270 }, area, 1).k, 1);
});

test("TK-334 원본: 그림자는 사진 위 차례에서만, 편집기는 '사진 배경'의 첫 사진만 잘라서 칸 가득, 화면은 모양을 바꾸면 처음 꼴로 돌리고 '도장' 모양에서 칸을 숨김", async () => {
  const [shapes, compose, editor, page] = await Promise.all([
    readSource("src/lib/work-done-shapes.ts"),
    readSource("src/lib/work-paper-compose.ts"),
    readSource("src/lib/work-paper-editor.ts"),
    readSource("src/pages/admin/work/paper.astro"),
  ]);
  assert.match(shapes, /function shadowed<T>\(pen: Pen, fn: \(\) => T\): T \{\r?\n\s*if \(pen\.layer !== "over"\) return fn\(\);/u);
  assert.equal(shapes.match(/shadowBlur/gu)?.length >= 1, true);
  assert.match(shapes, /return \{ bottom: y, limit: bandTop - 20, lockTop: foot, fillBottom: bandTop \};/u, "fillBottom은 사진 배경만");
  assert.equal(shapes.match(/fillBottom:/gu)?.length, 1);
  assert.match(compose, /layout\.fillBottom === undefined \? \{\} : \{ photoFillBottom: layout\.fillBottom \}/u);
  assert.match(editor, /count === 0 && paper\.photoFillBottom !== undefined/u);
  assert.match(editor, /const cut = crop \? cropPhoto\(loaded\.canvas, crop\) : null;/u, "잘라 낸 canvas를 넣음");
  assert.match(editor, /store\.set\(id, \{ image, w: size\.w, h: size\.h, first \}\);/u);
  assert.match(page, /const first = doneStampForm\(shape\(\), null\);\s*if \(stampField\) stampField\.hidden = first === null;/u);
  assert.match(page, /const notice = \{ \.\.\.built\.notice, stampForm: stampForm\(\) \?\? undefined \};/u);
  assert.match(page, /syncStampForms\(\);\s*doneCopy\?\.resetAll\(\);/u, "처음으로 되돌리기에도");
});
