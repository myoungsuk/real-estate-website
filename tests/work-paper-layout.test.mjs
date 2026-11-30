// 홍보 종이 끌어 옮기기(대조표 13위 PR 2, 사용자 결정 2026-11-30 "11·13 추천대로") 순수 함수(src/lib/work/paper-layout.mjs).
// 배치 당기기·크기 한계·마지막 검사·되돌리기 20단계를 본다. 그림이 지금과 바이트까지 같은지는 e2e/admin-paper-edit.spec.mjs가 본다.
// 13위 PR 3: 모양별 부품 목록·색 칸(초록 칸·크림색 칸·큰 사진 칸)·손대지 않은 부품 건너뛰기를 더 본다(다른 모양 그림 바이트는 e2e/admin-paper-edit-shapes.spec.mjs).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  DONE_PARTS,
  LISTING_EDIT_RULES,
  PAPER_EDIT_RULES,
  PAPER_ZONE_NAMES,
  SHAPE_PARTS,
  checkPaperLayout,
  clampPlace,
  copyOverrides,
  donePartLabel,
  dragPlace,
  emptyHistory,
  freeArea,
  isFirstLayout,
  nudgePlace,
  paperZone,
  pulledMessage,
  recordStep,
  redoStep,
  resizePlace,
  scaleLimits,
  selectionLine,
  shapeParts,
  splitZones,
  stepScale,
  undoStep,
  zoneArea,
} from "../src/lib/work/paper-layout.mjs";

const LOCK = 1150;
const part = (over = {}) => ({ id: "name", label: "단지 이름", kind: "title", x: 72, y: 300, w: 600, h: 120, k: 1, minPx: 104, ...over });

test("부품 7개는 그리는 차례 = Tab 차례이고 사무소 명시사항 띠는 부품이 아니다", () => {
  assert.deepEqual(DONE_PARTS.map((item) => item.id), ["logo", "title", "stamp", "name", "fact", "message", "call"]);
  assert.equal(DONE_PARTS.some((item) => /명시/u.test(item.label)), false);
  assert.equal(donePartLabel("message"), "안내 글");
  assert.equal(donePartLabel("message", true), "가격·안내 글");
  assert.equal(donePartLabel("call", true), "상담 칸");
  assert.ok(Object.isFrozen(PAPER_EDIT_RULES) && Object.isFrozen(DONE_PARTS));
});

test("자유 칸은 가장자리 24px 안쪽, 잠금 띠 위 16px까지다", () => {
  assert.deepEqual(freeArea(LOCK), { left: 24, top: 24, right: 1056, bottom: 1134 });
});

test("칸 밖으로 나간 부품은 크기를 두고 칸 안으로 당긴다", () => {
  const area = freeArea(LOCK);
  assert.deepEqual(clampPlace({ x: 100, y: 200, w: 300, h: 100 }, area), { x: 100, y: 200, pulled: false, fits: true });
  assert.deepEqual(clampPlace({ x: -40, y: 5, w: 300, h: 100 }, area), { x: 24, y: 24, pulled: true, fits: true });
  // 오른쪽·아래로 넘치면 오른쪽 끝·띠 위 16px에 붙인다(정수로 내림).
  assert.deepEqual(clampPlace({ x: 900, y: 1100, w: 300.4, h: 100.6 }, area), { x: 755, y: 1033, pulled: true, fits: true });
  // 칸보다 크면 왼쪽 위에 붙이고 fits false.
  assert.equal(clampPlace({ x: 0, y: 0, w: 1200, h: 50 }, area).fits, false);
  assert.equal(clampPlace({ x: 0, y: 0, w: 1200, h: 50 }, area).x, 24);
});

test("크기 한계: 제목류 60%·본문류 75%, 글자 24px 하한, 160% 상한", () => {
  assert.deepEqual(scaleLimits(part({ minPx: 104 })), { min: 0.6, max: 1.6 });
  assert.deepEqual(scaleLimits(part({ kind: "body", minPx: 40 })), { min: 0.75, max: 1.6 });
  // 가장 작은 글자가 30px이면 24px까지 80%만 줄일 수 있다.
  assert.deepEqual(scaleLimits(part({ kind: "body", minPx: 30 })), { min: 0.8, max: 1.6 });
  // 이미 1.2배로 키운 부품(가장 작은 글자 36px): 처음 크기 기준 0.8배까지.
  assert.equal(scaleLimits(part({ kind: "body", minPx: 36, k: 1.2 })).min, 0.8);
  // 글자가 없는 부품(로고)은 비율만 본다.
  assert.equal(scaleLimits(part({ id: "logo", minPx: null })).min, 0.6);
});

test("크기 단계는 5%씩이고 끝에 닿으면 멈춘다", () => {
  const limits = { min: 0.75, max: 1.6 };
  assert.deepEqual(stepScale(1, 1, limits), { k: 1.05, limited: false });
  assert.deepEqual(stepScale(1, -1, limits), { k: 0.952, limited: false });
  assert.deepEqual(stepScale(1.58, 1, limits), { k: 1.6, limited: true });
  assert.deepEqual(stepScale(0.76, -1, limits), { k: 0.75, limited: true });
});

test("옮기기는 10px, Shift는 50px, 끌기는 정수 px", () => {
  const place = { x: 100, y: 200, k: 1.1 };
  assert.deepEqual(nudgePlace(place, "up"), { x: 100, y: 190, k: 1.1 });
  assert.deepEqual(nudgePlace(place, "right", true), { x: 150, y: 200, k: 1.1 });
  assert.deepEqual(nudgePlace(place, "left"), { x: 90, y: 200, k: 1.1 });
  assert.deepEqual(nudgePlace(place, "down", true), { x: 100, y: 250, k: 1.1 });
  assert.deepEqual(dragPlace(place, 12.4, -7.6), { x: 112, y: 192, k: 1.1 });
});

test("모서리 손잡이는 반대쪽 모서리를 두고 크기를 바꾼다", () => {
  const start = { x: 100, y: 100, w: 400, h: 100, k: 1 };
  const limits = { min: 0.6, max: 1.6 };
  assert.deepEqual(resizePlace(start, "se", 100, limits), { x: 100, y: 100, k: 1.25, limited: false });
  // 왼쪽 위 손잡이를 왼쪽으로 100px: 오른쪽 아래 끝(500, 200)이 그대로다.
  assert.deepEqual(resizePlace(start, "nw", -100, limits), { x: 0, y: 75, k: 1.25, limited: false });
  // 줄이기 끝.
  assert.deepEqual(resizePlace(start, "se", -300, limits), { x: 100, y: 100, k: 0.6, limited: true });
  // 이미 키운 부품(k 1.25, 폭 500): 폭 비율만큼 k가 바뀐다.
  assert.equal(resizePlace({ x: 0, y: 0, w: 500, h: 100, k: 1.25 }, "ne", 100, limits).k, 1.5);
});

test("마지막 검사: 종이 안·띠와 안 겹침·글자 하한·명시 글 덮기 금지", () => {
  const ok = { lockTop: LOCK, parts: [part(), part({ id: "fact", label: "면적·거래 종류", kind: "body", y: 440, h: 60, minPx: 50 })] };
  assert.deepEqual(checkPaperLayout(ok), { ok: true });

  const outside = checkPaperLayout({ lockTop: LOCK, parts: [part({ x: 10 })] });
  assert.equal(outside.ok, false);
  assert.equal(outside.error.code, "PAPER_OUTSIDE");
  assert.match(outside.error.message, /'단지 이름' 자리가 종이 밖/u);

  // 띠 위 16px 안쪽까지는 된다(1134), 1px이라도 넘으면 안 된다.
  assert.equal(checkPaperLayout({ lockTop: LOCK, parts: [part({ y: 1014, h: 120 })] }).ok, true);
  const lock = checkPaperLayout({ lockTop: LOCK, parts: [part({ y: 1015, h: 120 })] });
  assert.equal(lock.error.code, "PAPER_LOCK_OVERLAP");
  assert.match(lock.error.message, /사무소 명시사항 띠/u);

  const small = checkPaperLayout({ lockTop: LOCK, parts: [part({ minPx: 23 })] });
  assert.equal(small.error.code, "PAPER_TEXT_SIZE");
  assert.equal(checkPaperLayout({ lockTop: LOCK, parts: [part({ k: 0.5, minPx: 52 })] }).error.code, "PAPER_TEXT_SIZE");
  assert.equal(checkPaperLayout({ lockTop: LOCK, parts: [part({ k: 1.7, minPx: 170 })] }).error.code, "PAPER_TEXT_SIZE");

  // 사진(다음 PR)은 거래 완료 글은 덮어도 되지만 명시 글은 덮지 못한다.
  const photo = { id: "photo-1", label: "사진 1", kind: "body", x: 72, y: 300, w: 300, h: 200, k: 1, minPx: null, photo: true };
  assert.equal(checkPaperLayout({ lockTop: LOCK, parts: [part(), photo] }).ok, true);
  const covered = checkPaperLayout({ lockTop: LOCK, parts: [part({ disclosure: true }), photo] });
  assert.equal(covered.error.code, "PAPER_TEXT_COVERED");
  assert.equal(checkPaperLayout({ lockTop: LOCK, parts: [part(), photo] }, { ...PAPER_EDIT_RULES, photoOverText: false }).error.code, "PAPER_TEXT_COVERED");
});

test("되돌리기는 20단계이고 0.6초 안에 이어 누른 같은 화살표는 1단계로 묶는다", () => {
  let history = emptyHistory();
  let current = {};
  for (let step = 1; step <= 25; step += 1) {
    history = recordStep(history, current, { at: step * 1000 });
    current = { name: { x: step, y: 0, k: 1 } };
  }
  assert.equal(history.undo.length, 20);
  assert.deepEqual(history.undo[0], { name: { x: 5, y: 0, k: 1 } });

  history = emptyHistory();
  history = recordStep(history, {}, { key: "move:name", at: 0 });
  history = recordStep(history, { name: { x: 1, y: 0, k: 1 } }, { key: "move:name", at: 500 });
  history = recordStep(history, { name: { x: 2, y: 0, k: 1 } }, { key: "move:name", at: 1000 });
  assert.equal(history.undo.length, 1);
  history = recordStep(history, { name: { x: 3, y: 0, k: 1 } }, { key: "move:name", at: 1700 });
  assert.equal(history.undo.length, 2);
  history = recordStep(history, { name: { x: 4, y: 0, k: 1 } }, { key: "move:fact", at: 1800 });
  assert.equal(history.undo.length, 3);
});

test("되돌리기·다시는 앞뒤 배치를 주고받고, 새로 바꾸면 '다시'를 비운다", () => {
  const a = {};
  const b = { stamp: { x: 100, y: 300, k: 1 } };
  const c = { stamp: { x: 100, y: 300, k: 1.1 } };
  let history = recordStep(emptyHistory(), a, { at: 0 });
  history = recordStep(history, b, { at: 2000 });
  const back = undoStep(history, c);
  assert.deepEqual(back.overrides, b);
  const back2 = undoStep(back.history, back.overrides);
  assert.deepEqual(back2.overrides, a);
  assert.equal(isFirstLayout(back2.overrides), true);
  assert.equal(undoStep(back2.history, a), null);
  const forward = redoStep(back2.history, a);
  assert.deepEqual(forward.overrides, b);
  assert.equal(recordStep(forward.history, b, { at: 9000 }).redo.length, 0);
  assert.equal(redoStep(emptyHistory(), a), null);
  // 기록은 사본이라 뒤에 바꿔도 남은 단계가 바뀌지 않는다.
  const live = { name: { x: 1, y: 1, k: 1 } };
  const saved = recordStep(emptyHistory(), live, { at: 0 });
  live.name.x = 99;
  assert.equal(saved.undo[0].name.x, 1);
  assert.deepEqual(copyOverrides(undefined), {});
});

test("알림 글", () => {
  assert.match(selectionLine("도장"), /^고른 것: 도장 — 화살표 10px, Shift\+화살표 50px/u);
  assert.match(selectionLine(null), /Tab으로 고르면/u);
  assert.equal(pulledMessage(["상담 칸"]), "사무소 명시사항 띠 위·종이 안으로만 옮길 수 있어 '상담 칸' 자리를 칸 안으로 당겼습니다.");
  assert.match(pulledMessage(["로고", "도장"]), /'로고'·'도장' 자리를/u);
});

test("편집 부품은 서버 요청·저장·주소·브라우저 저장소를 쓰지 않는다", async () => {
  for (const file of ["src/lib/work/paper-layout.mjs", "src/lib/work-paper-editor.ts", "src/lib/work-done-card.ts", "src/lib/work-paper-compose.ts", "src/components/admin/PaperEditSheet.astro", "src/lib/work-listing-card.ts", "src/lib/work-listing-shapes.ts"]) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\bfetch\(|localStorage|sessionStorage|indexedDB|history\.(push|replace)State|location\.(href|search|hash)\s*=|sendBeacon|XMLHttpRequest/u, file);
  }
});

// ── 13위 PR 3: 다른 모양 편집 ──
test("모양마다 부품 목록이 있고, 7가지 모양 모두 사무소 명시사항은 부품이 아니다", () => {
  const ids = (key) => shapeParts(key).map((item) => item.id);
  assert.equal(shapeParts("done:basic"), DONE_PARTS);
  assert.deepEqual(ids("done:white"), ["logo", "name", "head", "doc", "message", "call"]);
  assert.deepEqual(ids("done:green"), ["brand", "head", "name", "doc", "message", "call"]);
  assert.deepEqual(ids("done:receipt"), ["receipt", "stamp"]);
  assert.deepEqual(ids("done:stamp"), ["brand", "seal", "message", "call"]);
  // 대표 소개는 그림에 로고가 없어 두 부품이다. 사진 크게는 한 줄 글이 사진 위에 먼저 그려진다(그리는 차례 = Tab 차례).
  assert.deepEqual(ids("intro:white"), ["photo", "line"]);
  assert.deepEqual(ids("intro:green"), ["photo", "line"]);
  assert.deepEqual(ids("intro:photo"), ["line", "photo"]);
  assert.deepEqual(shapeParts("done:없는모양"), []);
  for (const [key, list] of Object.entries(SHAPE_PARTS)) {
    assert.ok(Object.isFrozen(list), key);
    assert.equal(list.some((item) => /명시/u.test(item.label)), false, key);
    assert.equal(new Set(list.map((item) => item.id)).size, list.length, key);
  }
});

test("초록 카드는 가격을 위 '단지 이름·면적'에, 보호 문장을 아래 '안내 글'에 묶고 각자 자기 색 칸에만 둔다", () => {
  const green = Object.fromEntries(shapeParts("done:green").map((item) => [item.id, item]));
  assert.equal(green.name.pricedLabel, "단지 이름·면적·가격");
  assert.equal(green.message.pricedLabel, undefined);
  assert.deepEqual(["brand", "head", "name"].map((id) => green[id].zone), ["green", "green", "green"]);
  assert.deepEqual(["message", "call"].map((id) => green[id].zone), ["cream", "cream"]);
  assert.equal(green.doc.zone, undefined, "계약서 그림은 두 색에 걸쳐 있어 칸 제한이 없다");
  const intro = (key) => Object.fromEntries(shapeParts(key).map((item) => [item.id, item.zone]));
  assert.deepEqual(intro("intro:white"), { photo: undefined, line: undefined });
  assert.deepEqual(intro("intro:green"), { photo: undefined, line: "green" });
  assert.deepEqual(intro("intro:photo"), { line: "photo", photo: undefined });
});

test("색 칸: 좌우는 자유 칸과 같고 두 색 경계에서 16px 띄운다, 편집 칸은 자유 칸과 겹친 곳", () => {
  assert.deepEqual(PAPER_ZONE_NAMES, { green: "초록 칸", cream: "크림색 칸", photo: "큰 사진 칸" });
  assert.deepEqual(splitZones(700), {
    green: { left: 24, top: 24, right: 1056, bottom: 684, name: "초록 칸" },
    cream: { left: 24, top: 716, right: 1056, bottom: 1326, name: "크림색 칸" },
  });
  assert.deepEqual(paperZone("photo", 24, 604), { left: 24, top: 24, right: 1056, bottom: 604, name: "큰 사진 칸" });
  const area = freeArea(LOCK);
  assert.equal(zoneArea(area, undefined), area);
  assert.deepEqual(zoneArea(area, splitZones(700).green), { left: 24, top: 24, right: 1056, bottom: 684 });
  // 크림색 칸 아래 끝보다 잠금 띠 위 16px이 먼저다.
  assert.deepEqual(zoneArea(area, splitZones(700).cream), { left: 24, top: 716, right: 1056, bottom: LOCK - 16 });
  // 칸 안으로 당기기: 초록 칸 아래 끝을 넘으면 칸 끝에 붙인다.
  const pulled = clampPlace({ x: 72, y: 650, w: 400, h: 80 }, zoneArea(area, splitZones(700).green));
  assert.deepEqual(pulled, { x: 72, y: 604, pulled: true, fits: true });
});

test("마지막 검사: 고친 부품이 자기 색 칸 밖이면 PAPER_ZONE, 손대지 않은 부품(edited false)은 자리·크기 검사를 건너뛴다", () => {
  const zone = splitZones(700).green;
  const inZone = part({ y: 500, h: 120, zone, edited: true });
  assert.equal(checkPaperLayout({ lockTop: LOCK, parts: [inZone] }).ok, true);
  const out = checkPaperLayout({ lockTop: LOCK, parts: [part({ y: 600, h: 120, zone, edited: true })] });
  assert.equal(out.ok, false);
  assert.equal(out.error.code, "PAPER_ZONE");
  assert.equal(out.error.message, "'단지 이름' 자리가 초록 칸 밖이라 그림을 만들지 않았습니다. 초록 칸 안으로 옮겨 주세요.");
  // 처음 자리 그대로인 부품은 꾸밈(계약서 그림 도장 등)이 가장자리를 넘거나, 자동으로 줄여 글자가 24px 밑이어도 막지 않는다.
  const untouched = [part({ id: "doc", label: "계약서 그림", x: 700, w: 400, edited: false }), part({ id: "message", label: "안내 글", minPx: 22.4, edited: false })];
  assert.equal(checkPaperLayout({ lockTop: LOCK, parts: untouched }).ok, true);
  // 같은 부품을 고치면 막는다(24px 기준은 그대로).
  const small = checkPaperLayout({ lockTop: LOCK, parts: [part({ id: "message", label: "안내 글", minPx: 22.4, edited: true })] });
  assert.equal(small.error.code, "PAPER_TEXT_SIZE");
  const outside = checkPaperLayout({ lockTop: LOCK, parts: [part({ id: "doc", label: "계약서 그림", x: 700, w: 400, edited: true })] });
  assert.equal(outside.error.code, "PAPER_OUTSIDE");
  // edited가 없는 옛 부품('기본' 모양)은 전처럼 모두 본다.
  assert.equal(checkPaperLayout({ lockTop: LOCK, parts: [part({ x: 700, w: 400 })] }).error.code, "PAPER_OUTSIDE");
});

// ── 13위 PR 5: 매물 안내지 편집(결정 4 "매물 안내지는 막습니다") ──
test("매물 안내지: 모양마다 부품 목록, 명시 항목이 든 부품은 disclosure, 로고는 꾸밈(decor)", () => {
  const ids = (key) => shapeParts(key).map((item) => item.id);
  assert.deepEqual(ids("listing:basic"), ["logo", "title", "chip", "name", "price", "boxes", "summary"]);
  assert.deepEqual(ids("listing:compare"), ["logo", "title", "heading"]);
  assert.deepEqual(ids("listing:white"), ["logo", "heading", "entry1", "entry2", "entry3", "call"]);
  for (const key of ["listing:green", "listing:night", "listing:photo"]) assert.deepEqual(ids(key), ["heading", "entry1", "entry2", "entry3", "call"], key);
  const flags = (key) => Object.fromEntries(shapeParts(key).filter((item) => item.disclosure || item.decor).map((item) => [item.id, item.disclosure ? "disclosure" : "decor"]));
  assert.deepEqual(flags("listing:basic"), { logo: "decor", price: "disclosure", boxes: "disclosure" });
  assert.deepEqual(flags("listing:compare"), { logo: "decor" });
  assert.deepEqual(flags("listing:white"), { logo: "decor", entry1: "disclosure", entry2: "disclosure", entry3: "disclosure" });
  assert.deepEqual(flags("listing:night"), { entry1: "disclosure", entry2: "disclosure", entry3: "disclosure" });
  assert.equal(shapeParts("listing:photo")[0].zone, "photo", "사진 크게 제목은 큰 사진 칸 안에서만");
});

test("매물 안내지 규칙: 사진은 글 부품(명시 글 포함)과 겹치면 막고 로고·꾸밈과는 겹쳐도 된다, 잠금 이름은 '명시사항 표'", () => {
  assert.equal(LISTING_EDIT_RULES.photoOverText, false);
  assert.equal(LISTING_EDIT_RULES.lockName, "명시사항 표");
  assert.equal(PAPER_EDIT_RULES.photoOverText, true, "거래 완료 알림은 그대로");
  assert.equal(PAPER_EDIT_RULES.lockName, "사무소 명시사항 띠");
  assert.ok(Object.isFrozen(LISTING_EDIT_RULES));
  for (const key of Object.keys(PAPER_EDIT_RULES)) if (!["photoOverText", "lockName"].includes(key)) assert.deepEqual(LISTING_EDIT_RULES[key], PAPER_EDIT_RULES[key], key);

  const photo = { id: "pic1", label: "사진 1", kind: "body", x: 72, y: 300, w: 300, h: 200, k: 1, minPx: null, photo: true };
  const text = part({ id: "summary", label: "소개 한 줄", kind: "body", minPx: 30 });
  const covered = checkPaperLayout({ lockTop: LOCK, parts: [text, photo] }, LISTING_EDIT_RULES);
  assert.equal(covered.error.code, "PAPER_TEXT_COVERED");
  assert.match(covered.error.message, /^사진이 '소개 한 줄' 자리를 덮어 그림을 만들지 않았습니다\./u);
  assert.equal(checkPaperLayout({ lockTop: LOCK, parts: [part({ disclosure: true }), photo] }, LISTING_EDIT_RULES).error.code, "PAPER_TEXT_COVERED");
  const logo = part({ id: "logo", label: "로고", decor: true, minPx: null });
  assert.deepEqual(checkPaperLayout({ lockTop: LOCK, parts: [logo, photo] }, LISTING_EDIT_RULES), { ok: true });
  // 겹치지 않으면 글과 함께 있어도 된다.
  assert.deepEqual(checkPaperLayout({ lockTop: LOCK, parts: [text, { ...photo, y: 600 }] }, LISTING_EDIT_RULES), { ok: true });

  const lock = checkPaperLayout({ lockTop: LOCK, parts: [part({ y: 1015, h: 120 })] }, LISTING_EDIT_RULES);
  assert.equal(lock.error.code, "PAPER_LOCK_OVERLAP");
  assert.match(lock.error.message, /명시사항 표에 닿아/u);
  assert.equal(pulledMessage(["매물 이름"], LISTING_EDIT_RULES.lockName), "명시사항 표 위·종이 안으로만 옮길 수 있어 '매물 이름' 자리를 칸 안으로 당겼습니다.");
});
