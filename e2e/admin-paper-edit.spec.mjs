// 홍보 종이 끌어 옮기기(대조표 13위 PR 2, 사용자 결정 2026-11-30 "11·13 추천대로"): 거래 완료 '기본' 모양의 편집 종이.
// ① 편집하지 않은 그림은 나누기 전 그리기(e2e/support/done-card-before.mjs 고정 사본)와 PNG 바이트까지 같다. ② 키보드·마우스·휴대폰 단추로 옮기고 크기를 바꾼다.
// ③ 사무소 명시사항 띠 위·종이 안으로만 가고, 바꾸면 저장·공유·인쇄 단추를 거둔다. ④ 되돌리기·다시·처음 배치로. 서버 요청·CSP 위반 0. 단지 이름은 지어낸 값이다.
// 13위 PR 3부터 대표 소개에도 편집 칸이 있어 표시를 거래 완료 칸([data-done-tool])으로 좁힌다. 다른 모양 편집은 e2e/admin-paper-edit-shapes.spec.mjs.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { renderDoneBefore } from "./support/done-card-before.mjs";
import { buildDoneNotice } from "../src/lib/work/promo-paper.mjs";
import { checkPaperCopy } from "../src/lib/work/paper-copy.mjs";

const NOW = new Date("2026-11-20T06:00:00Z");
const PAGE = "/admin/work/paper/";
const PRODUCTION_CSP = /^\s*Content-Security-Policy: (.+)$/mu.exec(readFileSync(new URL("../public/_headers", import.meta.url), "utf8"))[1];
const office = JSON.parse(readFileSync(new URL("../src/data/office.json", import.meta.url), "utf8"));
const SHOT_DIR = process.env.SHOT_DIR ?? "";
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
  await page.route(`**${PAGE}**`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": PRODUCTION_CSP } });
  });
  const violations = [];
  await page.exposeFunction("__cspViolation", (text) => violations.push(text));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => window.__cspViolation(`${event.violatedDirective} ${event.blockedURI}`));
  });
  return { apiCalls, violations };
}

// 화면과 같은 글 묶음('기본' 모양의 처음 문구)을 Node에서 만든다.
function beforeNotice(input) {
  const built = buildDoneNotice(input, office);
  if (!built.ok) throw new Error(built.error.message);
  const words = checkPaperCopy("done", "basic", {}, office);
  if (!words.ok) throw new Error(words.error.message);
  const { notice } = built;
  const message = [notice.message[0], ...(words.copy.consult ? [words.copy.consult] : [])];
  return { ...notice, title: words.copy.title ?? notice.title, stamp: words.copy.stamp ?? notice.stamp, message };
}

async function fill(page, { name, deal = "매매", area = "84.97", price = null }) {
  await page.getByLabel("단지 이름").fill(name);
  await page.getByLabel("거래 종류").selectOption({ label: deal });
  await page.getByLabel("전용면적(㎡)").fill(area);
  const priceOn = page.locator("[data-done-price-on]");
  if (price) {
    await priceOn.check();
    // 매매가·전세 보증금은 같은 칸(#done-amount), 월세는 보증금·월세 두 칸이다(이름이 같은 칸이 숨어 있어 id로 고름).
    const ids = { "매매가(만 원)": "#done-amount", "보증금(만 원)": deal === "월세" ? "#done-deposit" : "#done-amount", "월세(만 원)": "#done-monthly" };
    for (const [label, value] of Object.entries(price)) await page.locator(ids[label]).fill(value);
  } else await priceOn.uncheck();
}

const made = (page) => page.locator("[data-done-download]").getAttribute("href");
const part = (page, id) => page.locator(`[data-done-tool] [data-edit-part="${id}"]`);
const box = (locator) => locator.evaluate((el) => {
  // 종이 테두리(1px) 안쪽 canvas 기준으로 잰다(부품은 테두리 안쪽에 놓임).
  const paper = el.closest("[data-edit-paper]").querySelector("canvas").getBoundingClientRect();
  const own = el.getBoundingClientRect();
  const r = 1080 / paper.width;
  return { x: (own.left - paper.left) * r, y: (own.top - paper.top) * r, w: own.width * r, h: own.height * r };
});
// 부품을 화면에서 dx px 끌고 화면 위 움직인 거리를 돌려준다. 끌기 좌표를 그때 종이 폭으로 환산하면 끈 거리와 같다.
async function dragBy(page, locator, dx) {
  await page.locator("[data-done-tool] [data-edit-paper]").scrollIntoViewIfNeeded();
  const start = await locator.boundingBox();
  await page.mouse.move(start.x + 12, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 12 + dx, start.y + start.height / 2, { steps: 5 });
  await page.mouse.up();
  const end = await locator.boundingBox();
  return [end.x - start.x, end.y - start.y];
}
const lockTopOf = async (page) => Number(await page.locator("[data-done-tool] [data-edit-paper]").getAttribute("data-lock-top"));

test("편집 종이 1280px: 편집하지 않은 그림은 나누기 전과 PNG 바이트까지 같음(가격 없음·매매가·월세·긴 이름), 키보드로 옮기면 저장 단추를 거두고 다시 만든 그림은 달라짐, 되돌리기·다시·처음 배치로, 서버 요청·CSP 0", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  const make = page.getByRole("button", { name: "알림 그림 만들기" });
  const status = page.locator("[data-done-status]");
  const download = page.locator("[data-done-download]");
  const editHost = page.locator("[data-done-tool] [data-paper-edit]");

  const cases = [
    { name: "가상숲 행복단지" },
    { name: "가상숲 행복단지", price: { "매매가(만 원)": "41500" } },
    { name: "가상숲 행복단지", deal: "월세", area: "59.9", price: { "보증금(만 원)": "3000", "월세(만 원)": "90" } },
    { name: "가상숲 하늘마을 행복한 큰 단지 이름 시험", deal: "전세", price: { "보증금(만 원)": "28000" } },
  ];
  for (const item of cases) {
    await fill(page, item);
    await make.click();
    await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
    const input = { complexName: item.name, dealType: { 매매: "sale", 전세: "jeonse", 월세: "monthly-rent" }[item.deal ?? "매매"], areaM2: item.area ?? "84.97", priceOn: Boolean(item.price) };
    if (item.price) Object.assign(input, item.deal === "월세" ? { depositMan: item.price["보증금(만 원)"], monthlyMan: item.price["월세(만 원)"] } : { amountMan: Object.values(item.price)[0] });
    const before = await page.evaluate(renderDoneBefore, beforeNotice(input));
    expect(before.overflow).toBe(false);
    expect(await made(page), `편집하지 않은 그림 = 나누기 전 그림(${item.name}, ${item.deal ?? "매매"}, 가격 ${item.price ? "있음" : "없음"})`).toBe(before.dataUrl);
  }
  const first = await made(page);

  // '기본' 모양: 그림 대신 편집 종이가 보이고, 부품 7개가 그리는 차례 = Tab 차례다. 사무소 명시사항 띠는 부품이 아니다.
  await expect(editHost).toBeVisible();
  await expect(page.locator("[data-done-image]")).toBeHidden();
  await expect(page.locator("[data-done-tool] [data-edit-canvas]")).toHaveAttribute("aria-label", /^거래 완료 알림: 가상숲 하늘마을/u);
  await expect(page.locator("[data-done-tool] [data-edit-part]")).toHaveCount(7);
  expect(await page.locator("[data-done-tool] [data-edit-part]").evaluateAll((list) => list.map((el) => el.querySelector("[data-edit-name]").textContent))).toEqual(["로고", "머리 줄 제목", "도장", "단지 이름", "면적·거래 종류", "가격·안내 글", "상담 칸"]);
  await expect(page.locator("[data-done-tool] [data-edit-lock]")).toHaveText("🔒 고정 · 사무소 명시사항");
  for (const name of ["되돌리기", "다시", "처음 배치로"]) await expect(page.getByRole("button", { name, exact: true })).toBeDisabled();
  await expect(page.locator("[data-done-tool] .paper-edit__pad"), "1280px에서는 단추 줄을 숨김").toBeHidden();

  // 키보드: 도장을 골라 아래로 세 번(0.6초 안이라 1단계) → 저장·인쇄 단추를 거두고 편집 종이는 남는다.
  const stamp = part(page, "stamp");
  await stamp.focus();
  await expect(page.locator("[data-done-tool] [data-edit-sel]")).toHaveText("고른 것: 도장 — 화살표 10px, Shift+화살표 50px, + / − 크기");
  await expect(stamp).toHaveAttribute("aria-pressed", "true");
  const at = await box(stamp);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await expect.poll(async () => Math.round((await box(stamp)).y - at.y)).toBe(70);
  await expect(download).toBeHidden();
  await expect(page.getByRole("button", { name: "종이로 뽑기(A4)" })).toBeHidden();
  await expect(page.locator("[data-done-sheet] img")).toHaveCount(0);
  await expect(editHost).toBeVisible();
  await expect(status).toHaveText("배치를 바꿨습니다. '알림 그림 만들기'를 누르면 바꾼 배치로 그림을 다시 만듭니다.");
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const moved = await made(page);
  expect(moved).not.toBe(first);

  // + 는 5% 키운다. Ctrl+Z 두 번이면 처음 배치(이어 누른 화살표가 1단계였음), '다시'로 되돌아온다.
  await stamp.focus();
  await page.keyboard.press("+");
  await expect.poll(async () => { const ratio = (await box(stamp)).w / at.w; return ratio > 1.03 && ratio < 1.08; }, "+ 한 번 = 5% 안팎(글자 px는 정수로 반올림)").toBe(true);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("button", { name: "처음 배치로" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "되돌리기", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "다시", exact: true }).click();
  await expect(page.getByRole("button", { name: "처음 배치로" })).toBeEnabled();
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => { const ratio = (await box(stamp)).w / at.w; return ratio > 1.03 && ratio < 1.08; }, "+ 한 번 = 5% 안팎(글자 px는 정수로 반올림)").toBe(true);
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await made(page)).not.toBe(moved);

  // '처음 배치로'(되돌리기 1단계) → 다시 만든 그림은 처음 그림과 바이트까지 같다.
  await page.getByRole("button", { name: "처음 배치로" }).click();
  await expect(page.getByRole("button", { name: "처음 배치로" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "되돌리기", exact: true })).toBeEnabled();
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await made(page), "처음 배치로 되돌린 그림 = 처음 그림").toBe(first);

  // Esc는 고르기를 푼다.
  await stamp.focus();
  await page.keyboard.press("Escape");
  await expect(stamp).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("[data-done-tool] [data-edit-sel]")).toHaveText("종이 위 글을 누르거나 Tab으로 고르면 옮길 수 있습니다.");

  expect(apiCalls, "이 화면은 서버를 부르지 않음").toEqual([]);
  expect(violations, "운영 CSP 위반").toEqual([]);
  assertNoErrors();
});

test("편집 종이 1280px 마우스: 끌어 옮기면 사무소 명시사항 띠 위 16px·종이 안으로 당기고 알림, 모서리 손잡이로 크기, 다른 모양은 자기 부품 목록의 편집 종이·배치는 모양마다 따로, 입력을 바꾸면 숨겼다가 배치를 남김", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  const make = page.getByRole("button", { name: "알림 그림 만들기" });
  const status = page.locator("[data-done-status]");
  await fill(page, { name: "가상숲 행복단지" });
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const first = await made(page);

  // 980px 이상은 편집 종이를 640px까지 키운다(사용자 답 2026-11-30 14:47:14). 화면에서 50px 끌면 화면에서도 50px 움직인다(그림으로는 50 × 1080 ÷ 종이 폭).
  expect(Math.round((await page.locator("[data-done-tool] [data-edit-paper]").boundingBox()).width)).toBe(640);
  const moved = await dragBy(page, part(page, "stamp"), 50);
  expect(Math.abs(moved[0] - 50), "도장을 화면 50px 끌면 화면 50px").toBeLessThanOrEqual(1.5);
  expect(Math.abs(moved[1])).toBeLessThanOrEqual(1.5);

  // 상담 칸을 아래로 한참 끌면 띠 위 16px에 붙는다.
  const call = part(page, "call");
  await page.locator("[data-done-tool] [data-edit-paper]").scrollIntoViewIfNeeded();
  const start = await call.boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await expect(page.locator("[data-done-tool] [data-edit-paper]")).toHaveClass(/is-dragging/u);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2 + 120, { steps: 6 });
  await expect(page.locator("[data-done-tool] [data-edit-guide]"), "끄는 동안 띠 위 16px 점선").toBeVisible();
  await page.mouse.move(start.x + start.width / 2 + 400, start.y + start.height / 2 + 400, { steps: 6 });
  await page.mouse.up();
  await expect(status).toHaveText("사무소 명시사항 띠 위·종이 안으로만 옮길 수 있어 '상담 칸' 자리를 칸 안으로 당겼습니다. 배치를 바꿨습니다. '알림 그림 만들기'를 누르면 바꾼 배치로 그림을 다시 만듭니다.");
  const lockTop = await lockTopOf(page);
  const placed = await box(call);
  expect(Math.abs(placed.y + placed.h - (lockTop - 16)), "상담 칸 아래 끝 = 띠 위 16px").toBeLessThanOrEqual(2);
  expect(placed.x + placed.w).toBeLessThanOrEqual(1056 + 1);
  await expect(page.locator("[data-done-download]")).toBeHidden();
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await made(page)).not.toBe(first);

  // 단지 이름의 오른쪽 아래 손잡이를 왼쪽으로 끌면 작아진다(제목류 60%까지).
  const name = part(page, "name");
  await page.locator("[data-done-tool] [data-edit-paper]").scrollIntoViewIfNeeded();
  await name.click();
  const handle = name.locator('[data-corner="se"]');
  await expect(handle).toBeVisible();
  // 손잡이는 키운 종이에서도 부품 오른쪽 아래 모서리에 붙고, 고정 표는 종이 아래 오른쪽 끝에 매달린다.
  {
    const own = await name.boundingBox();
    const knob = await handle.boundingBox();
    expect(Math.abs(knob.x + knob.width / 2 - (own.x + own.width))).toBeLessThanOrEqual(2);
    expect(Math.abs(knob.y + knob.height / 2 - (own.y + own.height))).toBeLessThanOrEqual(2);
    const sheet = await page.locator("[data-done-tool] [data-edit-paper]").boundingBox();
    const lock = await page.locator("[data-done-tool] [data-edit-lock]").boundingBox();
    expect(lock.y).toBeGreaterThanOrEqual(sheet.y + sheet.height - 1);
    expect(Math.abs(lock.x + lock.width - (sheet.x + sheet.width))).toBeLessThanOrEqual(1.5);
  }
  const before = await box(name);
  const hb = await handle.boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 - 60, hb.y + hb.height / 2, { steps: 5 });
  await page.mouse.up();
  const smaller = await box(name);
  expect(smaller.w).toBeLessThan(before.w);
  expect(Math.round(smaller.x)).toBe(Math.round(before.x));
  // 화면보다 긴 칸을 찍으면 Chromium이 화면 위로 숨겨 둔 고정 위치 '관리자 본문으로 바로가기'(포커스 때만 보임)를 스크롤한 만큼 칸 안에 찍어 넣으므로 그림에서만 감춘다.
  if (SHOT_DIR) await page.locator("[data-done-tool]").screenshot({ path: `${SHOT_DIR}/paper-edit-1280.png`, style: ".skip-link { visibility: hidden; }" });
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);

  // 다른 모양도 편집 종이가 나오고(13위 PR 3) 그 모양의 부품 목록을 쓴다. 배치는 모양마다 따로라 흰 종이는 처음 배치이고, '기본'으로 돌아오면 '기본' 배치가 남아 있다.
  await page.locator("[data-done-tool]").getByRole("radio", { name: "흰 종이", exact: true }).check();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  await expect(page.locator("[data-done-tool] [data-paper-edit]")).toBeVisible();
  await expect(page.locator("[data-done-image]")).toBeHidden();
  expect(await page.locator("[data-done-tool] [data-edit-part]").evaluateAll((list) => list.map((el) => el.querySelector("[data-edit-name]").textContent))).toEqual(["로고", "단지 이름·면적", "큰 제목", "계약서 그림", "안내 글", "상담 칸"]);
  await expect(page.locator("[data-done-tool]").getByRole("button", { name: "처음 배치로" })).toBeDisabled();
  await page.locator("[data-done-tool]").getByRole("radio", { name: "기본", exact: true }).check();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  await expect(page.locator("[data-done-tool] [data-paper-edit]")).toBeVisible();
  expect(Math.round((await box(call)).y)).toBe(Math.round(placed.y));

  // 입력을 바꾸면 그림과 편집 종이를 숨기고, 다시 만들면 같은 배치로 그린다.
  await page.getByLabel("전용면적(㎡)").fill("59");
  await expect(page.locator("[data-done-preview]")).toBeHidden();
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(Math.round((await box(call)).y)).toBe(Math.round(placed.y));

  expect(apiCalls).toEqual([]);
  expect(violations).toEqual([]);
  assertNoErrors();
});

test("편집 종이 390px: 종이 아래 단추 줄(48px)로 고른 글을 옮기고 크기를 바꿈, 고르지 않으면 고르라고 알림, 손잡이 누르는 곳 44px, 가로 넘침 0", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 390);
  await page.goto(PAGE);
  const make = page.getByRole("button", { name: "알림 그림 만들기" });
  const status = page.locator("[data-done-status]");
  await fill(page, { name: "가상숲 행복단지", price: { "매매가(만 원)": "41500" } });
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);

  const pad = page.locator("[data-done-tool] .paper-edit__pad");
  await expect(pad).toBeVisible();
  const labels = ["작게", "▲ 위", "크게", "◀ 왼쪽", "▼ 아래", "오른쪽 ▶"];
  for (const label of labels) {
    const button = pad.getByRole("button", { name: label, exact: true });
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(48);
  }
  await pad.getByRole("button", { name: "▲ 위", exact: true }).click();
  await expect(page.locator("[data-done-tool] [data-edit-sel]")).toHaveText("종이 위 글을 누르거나 Tab으로 고르면 옮길 수 있습니다.");

  const message = part(page, "message");
  await message.click();
  await expect(page.locator("[data-done-tool] [data-edit-sel]")).toHaveText(/^고른 것: 가격·안내 글/u);
  const at = await box(message);
  await pad.getByRole("button", { name: "▲ 위", exact: true }).click();
  await pad.getByRole("button", { name: "오른쪽 ▶", exact: true }).click();
  await expect.poll(async () => { const now = await box(message); return [Math.round(now.x - at.x), Math.round(now.y - at.y)]; }).toEqual([10, -10]);
  await pad.getByRole("button", { name: "작게", exact: true }).click();
  await expect.poll(async () => (await box(message)).w < at.w).toBe(true);
  await expect(page.locator("[data-done-download]")).toBeHidden();
  const handle = message.locator('[data-corner="ne"]');
  const reach = await handle.evaluate((el) => { const r = getComputedStyle(el, "::before"); const own = el.getBoundingClientRect(); return { w: own.width - parseFloat(r.left) - parseFloat(r.right), h: own.height - parseFloat(r.top) - parseFloat(r.bottom), size: own.width }; });
  expect(reach).toEqual({ w: 44, h: 44, size: 14 });
  if (SHOT_DIR) await page.locator("[data-done-preview]").screenshot({ path: `${SHOT_DIR}/paper-edit-390.png`, style: ".skip-link { visibility: hidden; }" });
  // 979px 이하 종이(390px 화면에서 358px)에서도 끈 거리 = 화면에서 움직인 거리.
  expect((await page.locator("[data-done-tool] [data-edit-paper]").boundingBox()).width).toBeLessThanOrEqual(432);
  const slid = await dragBy(page, part(page, "logo"), 30);
  expect(Math.abs(slid[0] - 30), "로고를 화면 30px 끌면 화면 30px").toBeLessThanOrEqual(1.5);
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);

  for (const width of [360, 390, 430, 768]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflowOf(page), `${width}px 가로 넘침`).toBeLessThanOrEqual(0);
  }
  expect(apiCalls).toEqual([]);
  expect(violations).toEqual([]);
  assertNoErrors();
});
