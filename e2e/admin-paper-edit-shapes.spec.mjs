// 홍보 종이 끌어 옮기기(대조표 13위 PR 3, 사용자 결정 2026-11-30 "11·13 추천대로"·"11·13위 모두 끝까지"): 거래 완료 나머지 4 모양·대표 소개 3 모양의 편집 종이.
// ① 편집하지 않은 그림은 7가지 모양 모두 나누기 전 그리기(e2e/support/paper-before/ 고정 사본, master 4fc54b4)와 PNG 바이트까지 같고, 편집 종이 canvas도 같은 그림이다.
// ② 모양마다 자기 부품 목록, 배치·되돌리기는 모양마다 따로 기억한다. ③ 초록 카드·사진 크게의 부품은 자기 색 칸 안에서만 움직인다. 서버 요청·콘솔 오류 0. 단지 이름은 지어낸 값이다.
// 고정 사본은 esbuild로 묶어 화면에 넣는다(이 시험만 CSP 머리말을 붙이지 않음. CSP 위반 0은 e2e/admin-paper-edit.spec.mjs가 같은 화면으로 본다).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";
import { buildDoneNotice } from "../src/lib/work/promo-paper.mjs";
import { buildIntroView } from "../src/lib/work/intro-paper.mjs";
import { checkPaperCopy } from "../src/lib/work/paper-copy.mjs";

const NOW = new Date("2026-11-20T06:00:00Z");
const PAGE = "/admin/work/paper/";
const office = JSON.parse(readFileSync(new URL("../src/data/office.json", import.meta.url), "utf8"));
const SHOT_DIR = process.env.SHOT_DIR ?? "";
const BEFORE = buildSync({
  entryPoints: [fileURLToPath(new URL("./support/paper-before/entry.ts", import.meta.url))],
  bundle: true,
  format: "iife",
  globalName: "__paperBefore",
  platform: "browser",
  target: "es2022",
  write: false,
  logLevel: "error",
}).outputFiles[0].text;
const DONE_NAMES = { white: "흰 종이", green: "초록 카드", receipt: "영수증", stamp: "도장" };
const INTRO_NAMES = { white: "흰 종이", green: "초록 카드", photo: "사진 크게" };
const overflowOf = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function collectErrors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/u.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return () => expect(errors, "브라우저 콘솔 오류가 없어야 합니다").toEqual([]);
}

async function setup(page, width) {
  const apiCalls = [];
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/api/**", (route) => {
    apiCalls.push(route.request().url());
    return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "TEST_OFFLINE" } }) });
  });
  await page.goto(PAGE);
  await page.addScriptTag({ content: BEFORE });
  return { apiCalls };
}

async function fill(page, { name, deal = "매매", area = "84.97", price = null }) {
  await page.getByLabel("단지 이름").fill(name);
  await page.getByLabel("거래 종류").selectOption({ label: deal });
  await page.getByLabel("전용면적(㎡)").fill(area);
  const priceOn = page.locator("[data-done-price-on]");
  if (price) {
    await priceOn.check();
    const ids = { "매매가(만 원)": "#done-amount", "보증금(만 원)": deal === "월세" ? "#done-deposit" : "#done-amount", "월세(만 원)": "#done-monthly" };
    for (const [label, value] of Object.entries(price)) await page.locator(ids[label]).fill(value);
  } else await priceOn.uncheck();
}
const inputOf = (item) => {
  const input = { complexName: item.name, dealType: { 매매: "sale", 전세: "jeonse", 월세: "monthly-rent" }[item.deal ?? "매매"], areaM2: item.area ?? "84.97", priceOn: Boolean(item.price) };
  if (item.price) Object.assign(input, item.deal === "월세" ? { depositMan: item.price["보증금(만 원)"], monthlyMan: item.price["월세(만 원)"] } : { amountMan: Object.values(item.price)[0] });
  return input;
};
// 화면과 같은 글(그 모양의 처음 문구)로 고정 사본을 화면 안에서 그린다.
// canvas는 화면처럼 한 장을 계속 쓴다. Chromium은 canvas 크기를 다시 정해도 그 canvas가 앞서 쓴 글꼴의 빈칸 폭을 기억해(지금 master도 같음),
// 흰 종이를 그린 canvas에 영수증을 그리면 '거래 내역'의 빈칸 폭이 새 canvas와 달라진다. 그래서 같은 차례로 같은 canvas에 그려 비교한다.
function doneBefore(page, shape, item) {
  const built = buildDoneNotice(inputOf(item), office);
  const words = checkPaperCopy("done", shape, {}, office);
  if (!built.ok || !words.ok) throw new Error("글 묶음");
  return page.evaluate(async ([s, notice, copy]) => window.__paperBefore.renderDoneShape((window.__beforeDone ??= document.createElement("canvas")), s, notice, copy), [shape, built.notice, words.copy]);
}
function introBefore(page, shape) {
  const built = buildIntroView(office);
  const words = checkPaperCopy("intro", shape, {}, office);
  if (!built.ok || !words.ok) throw new Error("소개 글");
  const view = { ...built.view, copy: { ...built.view.copy, [shape]: words.copy.line } };
  return page.evaluate(async ([s, v]) => window.__paperBefore.renderIntroCard((window.__beforeIntro ??= document.createElement("canvas")), s, v), [shape, view]);
}

const tool = (page, which) => page.locator(which === "done" ? "[data-done-tool]" : "[data-intro-tool]");
const pick = (page, which, name) => tool(page, which).getByRole("radio", { name, exact: true }).check();
const names = (page, which) => tool(page, which).locator("[data-edit-part]").evaluateAll((list) => list.map((el) => el.querySelector("[data-edit-name]").textContent));
const editCanvas = (page, which) => tool(page, which).locator("[data-edit-canvas]").evaluate((el) => el.toDataURL("image/png"));
const box = (locator) => locator.evaluate((el) => {
  const paper = el.closest("[data-edit-paper]").querySelector("canvas").getBoundingClientRect();
  const own = el.getBoundingClientRect();
  const r = 1080 / paper.width;
  return { x: (own.left - paper.left) * r, y: (own.top - paper.top) * r, w: own.width * r, h: own.height * r };
});

test("다른 모양 편집 종이 1280px: 편집하지 않은 그림은 7가지 모양 모두 나누기 전과 PNG 바이트까지 같고, 편집 종이 canvas도 같은 그림", async ({ page }) => {
  test.setTimeout(120_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await setup(page, 1280);
  const make = page.getByRole("button", { name: "알림 그림 만들기" });
  const status = page.locator("[data-done-status]");
  const cases = [
    { name: "가상숲 행복단지" },
    { name: "가상숲 행복단지", price: { "매매가(만 원)": "41500" } },
    { name: "가상숲 하늘마을 행복한 큰 단지 이름 시험", deal: "월세", area: "59.9", price: { "보증금(만 원)": "3000", "월세(만 원)": "90" } },
  ];
  for (const item of cases) {
    await fill(page, item);
    for (const [shape, label] of Object.entries(DONE_NAMES)) {
      await pick(page, "done", label);
      await make.click();
      await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
      const before = await doneBefore(page, shape, item);
      expect(before.overflow).toBe(false);
      const why = `${label}, ${item.name}, ${item.deal ?? "매매"}, 가격 ${item.price ? "있음" : "없음"}`;
      expect(await page.locator("[data-done-download]").getAttribute("href"), `편집하지 않은 그림 = 나누기 전 그림(${why})`).toBe(before.dataUrl);
      expect(await editCanvas(page, "done"), `보이는 편집 종이 = 저장 그림(${why})`).toBe(before.dataUrl);
      await expect(tool(page, "done").locator("[data-paper-edit]")).toBeVisible();
      await expect(page.locator("[data-done-image]")).toBeHidden();
    }
  }

  const introMake = page.getByRole("button", { name: "소개 그림 만들기" });
  const introStatus = page.locator("[data-intro-status]");
  for (const [shape, label] of Object.entries(INTRO_NAMES)) {
    await pick(page, "intro", label);
    await introMake.click();
    await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
    const before = await introBefore(page, shape);
    expect(before.overflow).toBe(false);
    expect(await page.locator("[data-intro-download]").getAttribute("href"), `편집하지 않은 대표 소개 = 나누기 전 그림(${label})`).toBe(before.dataUrl);
    expect(await editCanvas(page, "intro"), `보이는 편집 종이 = 저장 그림(${label})`).toBe(before.dataUrl);
    await expect(tool(page, "intro").locator("[data-paper-edit]")).toBeVisible();
    await expect(page.locator("[data-intro-image]")).toBeHidden();
  }
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});

test("다른 모양 편집 종이 1280px: 모양마다 부품 목록·배치·되돌리기를 따로 기억, 처음 배치로 돌리면 처음 그림과 바이트까지 같음, 색 칸 안에서만 움직임, 대표 소개도 편집", async ({ page }) => {
  test.setTimeout(120_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await setup(page, 1280);
  const make = page.getByRole("button", { name: "알림 그림 만들기" });
  const status = page.locator("[data-done-status]");
  const download = page.locator("[data-done-download]");
  const done = tool(page, "done");
  const reset = done.getByRole("button", { name: "처음 배치로" });
  const sel = done.locator("[data-edit-sel]");
  await fill(page, { name: "가상숲 행복단지", price: { "매매가(만 원)": "41500" } });

  // 흰 종이: 부품 6개(가격을 넣으면 '가격·안내 글'). 큰 제목을 아래로 옮기면 저장 단추를 거두고, 다시 만든 그림은 처음과 다르다.
  await pick(page, "done", "흰 종이");
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const whiteFirst = await download.getAttribute("href");
  expect(await names(page, "done")).toEqual(["로고", "단지 이름·면적", "큰 제목", "계약서 그림", "가격·안내 글", "상담 칸"]);
  const head = done.locator('[data-edit-part="head"]');
  const headAt = await box(head);
  await head.focus();
  await page.keyboard.press("Shift+ArrowDown");
  await expect(status).toHaveText(/배치를 바꿨습니다/u);
  await expect(download).toBeHidden();
  await expect.poll(async () => Math.round((await box(head)).y - headAt.y)).toBe(50);
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const whiteMoved = await download.getAttribute("href");
  expect(whiteMoved).not.toBe(whiteFirst);

  // 초록 카드로 바꾸면 그 모양의 부품 목록과 처음 배치(흰 종이 배치를 가져오지 않음).
  await pick(page, "done", "초록 카드");
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await names(page, "done")).toEqual(["상호", "큰 제목", "단지 이름·면적·가격", "계약서 그림", "안내 글", "전화·영업시간"]);
  await expect(reset).toBeDisabled();
  const greenFirst = await download.getAttribute("href");
  // 위 초록 칸의 '단지 이름·면적·가격'은 아래로 50px씩 밀어도 초록 칸 아래 끝(두 색 경계 16px 위)에서 멈춘다.
  const name = done.locator('[data-edit-part="name"]');
  await name.focus();
  for (let i = 0; i < 12; i += 1) await page.keyboard.press("Shift+ArrowDown");
  await expect(sel).toHaveText("'단지 이름·면적·가격' 부품은 더 옮길 수 없습니다. 초록 칸 안에서, 종이 가장자리와 사무소 명시사항 띠 위 16px까지만 갑니다.");
  // 아래 크림색 칸의 '안내 글'은 위로 밀어도 크림색 칸 위 끝에서 멈춘다.
  const message = done.locator('[data-edit-part="message"]');
  await message.focus();
  for (let i = 0; i < 20; i += 1) await page.keyboard.press("Shift+ArrowUp");
  await expect(sel).toHaveText("'안내 글' 부품은 더 옮길 수 없습니다. 크림색 칸 안에서, 종이 가장자리와 사무소 명시사항 띠 위 16px까지만 갑니다.");
  expect((await box(message)).y, "안내 글은 초록 칸 아래(두 색 경계 아래)").toBeGreaterThan((await box(name)).y + (await box(name)).h);
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  if (SHOT_DIR) await done.screenshot({ path: `${SHOT_DIR}/paper-edit3-done-1280.png`, style: ".skip-link { visibility: hidden; }" });

  // 흰 종이로 돌아오면 흰 종이 배치·기록이 남아 있다. 되돌리면 처음 그림과 바이트까지 같다(그리기 상태가 새지 않음).
  await pick(page, "done", "흰 종이");
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await download.getAttribute("href")).toBe(whiteMoved);
  await expect(reset).toBeEnabled();
  await done.getByRole("button", { name: "되돌리기", exact: true }).click();
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await download.getAttribute("href"), "되돌린 흰 종이 = 처음 흰 종이").toBe(whiteFirst);
  // 초록 카드는 여전히 초록 카드 배치. '처음 배치로'를 누르면 처음 초록 카드와 같다.
  await pick(page, "done", "초록 카드");
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  await expect(reset).toBeEnabled();
  await reset.click();
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await download.getAttribute("href"), "처음 배치로 돌린 초록 카드 = 처음 초록 카드").toBe(greenFirst);

  // 영수증은 두 부품, 도장은 네 부품.
  await pick(page, "done", "영수증");
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await names(page, "done")).toEqual(["영수증", "도장"]);
  await pick(page, "done", "도장");
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await names(page, "done")).toEqual(["상호 줄", "큰 도장", "가격·안내 글", "상담 전화"]);
  const seal = done.locator('[data-edit-part="seal"]');
  await seal.focus();
  await page.keyboard.press("-");
  await expect(status).toHaveText(/배치를 바꿨습니다/u);
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);

  // 대표 소개: 대표 사진·한 줄 글 두 부품. 거래 완료 편집기와 따로다.
  const intro = tool(page, "intro");
  const introMake = page.getByRole("button", { name: "소개 그림 만들기" });
  const introStatus = page.locator("[data-intro-status]");
  const introDownload = page.locator("[data-intro-download]");
  await introMake.click();
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  const introFirst = await introDownload.getAttribute("href");
  expect(await names(page, "intro")).toEqual(["대표 사진", "한 줄 글"]);
  await expect(intro.getByRole("button", { name: "처음 배치로" })).toBeDisabled();
  await intro.locator('[data-edit-part="photo"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(introStatus).toHaveText(/배치를 바꿨습니다. '소개 그림 만들기'를 누르면/u);
  await expect(introDownload).toBeHidden();
  await introMake.click();
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await introDownload.getAttribute("href")).not.toBe(introFirst);
  // 사진 크게: 한 줄 글은 큰 사진 칸 아래로 나가지 않는다.
  await pick(page, "intro", "사진 크게");
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await names(page, "intro")).toEqual(["한 줄 글", "대표 사진"]);
  await intro.locator('[data-edit-part="line"]').focus();
  for (let i = 0; i < 4; i += 1) await page.keyboard.press("Shift+ArrowDown");
  await expect(intro.locator("[data-edit-sel]")).toHaveText("'한 줄 글' 부품은 더 옮길 수 없습니다. 큰 사진 칸 안에서, 종이 가장자리와 사무소 명시사항 띠 위 16px까지만 갑니다.");
  const line = await box(intro.locator('[data-edit-part="line"]'));
  expect(line.y + line.h, "한 줄 글 아래 끝 ≤ 큰 사진 아래 16px 위").toBeLessThanOrEqual(620 - 16 + 2);
  await introMake.click();
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  if (SHOT_DIR) await intro.screenshot({ path: `${SHOT_DIR}/paper-edit3-intro-1280.png`, style: ".skip-link { visibility: hidden; }" });
  // 흰 종이로 돌아오면 흰 종이 배치(사진 오른쪽 10px)가 남아 있다.
  await pick(page, "intro", "흰 종이");
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  await expect(intro.getByRole("button", { name: "처음 배치로" })).toBeEnabled();
  // 거래 완료 쪽은 그대로(도장 모양, 큰 도장을 줄인 배치).
  await expect(reset).toBeEnabled();

  expect(apiCalls).toEqual([]);
  assertNoErrors();
});

test("다른 모양 편집 종이 390px: 단추 줄로 영수증·대표 소개 사진 크게를 옮김, 가로 넘침 0", async ({ page }) => {
  test.setTimeout(90_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await setup(page, 390);
  const make = page.getByRole("button", { name: "알림 그림 만들기" });
  const status = page.locator("[data-done-status]");
  const done = tool(page, "done");
  await fill(page, { name: "가상숲 행복단지" });
  await pick(page, "done", "영수증");
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const pad = done.locator(".paper-edit__pad");
  await expect(pad).toBeVisible();
  const stamp = done.locator('[data-edit-part="stamp"]');
  await stamp.click();
  await expect(done.locator("[data-edit-sel]")).toHaveText(/^고른 것: 도장/u);
  const at = await box(stamp);
  await pad.getByRole("button", { name: "◀ 왼쪽", exact: true }).click();
  await pad.getByRole("button", { name: "▲ 위", exact: true }).click();
  await expect.poll(async () => { const now = await box(stamp); return [Math.round(now.x - at.x), Math.round(now.y - at.y)]; }).toEqual([-10, -10]);
  await expect(page.locator("[data-done-download]")).toBeHidden();
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  if (SHOT_DIR) await page.locator("[data-done-preview]").screenshot({ path: `${SHOT_DIR}/paper-edit3-done-390.png`, style: ".skip-link { visibility: hidden; }" });

  const intro = tool(page, "intro");
  const introMake = page.getByRole("button", { name: "소개 그림 만들기" });
  const introStatus = page.locator("[data-intro-status]");
  await pick(page, "intro", "사진 크게");
  await introMake.click();
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  const introPad = intro.locator(".paper-edit__pad");
  await expect(introPad).toBeVisible();
  const photo = intro.locator('[data-edit-part="photo"]');
  await photo.click();
  await expect(intro.locator("[data-edit-sel]")).toHaveText(/^고른 것: 대표 사진/u);
  const photoAt = await box(photo);
  await introPad.getByRole("button", { name: "오른쪽 ▶", exact: true }).click();
  await introPad.getByRole("button", { name: "작게", exact: true }).click();
  await expect.poll(async () => { const now = await box(photo); return Math.round(now.x - photoAt.x) === 10 && now.w < photoAt.w; }).toBe(true);
  await introMake.click();
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  if (SHOT_DIR) await page.locator("[data-intro-preview]").screenshot({ path: `${SHOT_DIR}/paper-edit3-intro-390.png`, style: ".skip-link { visibility: hidden; }" });

  for (const width of [360, 390, 430, 768]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflowOf(page), `${width}px 가로 넘침`).toBeLessThanOrEqual(0);
  }
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});
