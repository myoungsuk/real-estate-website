// 거래 완료 새 모양 5가지·도장 꼴 고르기(대조표 13위 PR 6, 2026-11-30 사용자 지시 "11위랑 13위도 진행해"). 테스트 체크리스트 TK-335 ~ TK-338.
// ① 새 모양 5가지는 짧은 이름·가격·긴 이름 모두 그림을 만들고 끌어 옮기는 부품 이름이 맞다. ② '도장 꼴'은 모양마다 처음 꼴로 돌아가고 '도장' 모양에서는 숨는다.
// 꼴을 바꾸면 그림이 바뀌고 처음 꼴로 돌리면 바이트까지 같다. ③ '사진 배경'은 사진이 없으면 글 그림자를 칠하지 않고(그림 바이트가 시안 그대로),
// 사진을 넣으면 사진 위 글에만 그림자를 칠한다. 첫 사진은 가운데를 잘라 아래 띠 위 칸을 꼭 채우고(종이 폭 가득·띠 바로 위까지), 둘째는 지금처럼 긴 변 360px. 사진을 다 빼면 넣기 전과 바이트까지 같다.
// 서버 요청·콘솔 오류·360px 가로 넘침 0. 단지 이름은 지어낸 값, 시험 사진은 화면 안 canvas로 만든 색 칸이다.
import { expect, test } from "@playwright/test";

const NOW = new Date("2026-11-20T06:00:00Z");
const PAGE = "/admin/work/paper/";
const NEW = { photo: "사진 배경", sold: "SOLD 타원", ribbon: "축하 리본", memo: "손글씨 메모지", cork: "코르크판 메모" };
const PARTS = {
  photo: ["도장", "단지 이름·면적", "안내 글", "상담 전화"],
  sold: ["상호 줄", "도장", "단지 이름·면적", "안내 글", "상담 전화"],
  ribbon: ["리본", "단지 이름·면적", "안내 글", "도장", "상담 전화"],
  memo: ["메모지", "도장", "상담 전화"],
  cork: ["흰 카드", "메모 쪽지", "도장", "상담 전화"],
};
const FIRST_FORM = { 기본: "네모", "흰 종이": "동그라미", "초록 카드": "동그라미", 영수증: "동그라미", "사진 배경": "타원", "SOLD 타원": "타원", "축하 리본": "동그라미", "손글씨 메모지": "네모", "코르크판 메모": "동그라미" };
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
  // 글을 쓸 때의 그림자 크기를 적는다(사진 없는 그림에 그림자가 없는지 보려고).
  await page.addInitScript(() => {
    const original = CanvasRenderingContext2D.prototype.fillText;
    window.__shadows = [];
    CanvasRenderingContext2D.prototype.fillText = function (...args) {
      window.__shadows.push(this.shadowBlur);
      return original.apply(this, args);
    };
  });
  return { apiCalls };
}

async function fill(page, { name, price = null }) {
  await page.getByLabel("단지 이름").fill(name);
  await page.getByLabel("전용면적(㎡)").fill("84.97");
  const priceOn = page.locator("[data-done-price-on]");
  if (price) {
    await priceOn.check();
    await page.locator("#done-amount").fill(price);
  } else await priceOn.uncheck();
}

async function photoFile(page, { name = "photo.png", width = 1600, height = 1200, color = "#1d6f42" } = {}) {
  const base64 = await page.evaluate(([w, h, c]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, w, h);
    return canvas.toDataURL("image/png").split(",")[1];
  }, [width, height, color]);
  return { name, mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

const tool = (page) => page.locator("[data-done-tool]");
const pick = (page, name) => tool(page).getByRole("radio", { name, exact: true }).check();
const names = (page) => tool(page).locator("[data-edit-part]").evaluateAll((list) => list.map((el) => el.querySelector("[data-edit-name]").textContent));
const box = (locator) => locator.evaluate((el) => {
  const paper = el.closest("[data-edit-paper]").querySelector("canvas").getBoundingClientRect();
  const own = el.getBoundingClientRect();
  const r = 1080 / paper.width;
  return { x: Math.round((own.left - paper.left) * r), y: Math.round((own.top - paper.top) * r), w: Math.round(own.width * r), h: Math.round(own.height * r) };
});

// 만든 PNG의 한 점 색(#rrggbb).
const pixelAt = (page, png, x, y) => page.evaluate(async ([src, px, py]) => {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const [r, g, b] = ctx.getImageData(px, py, 1, 1).data;
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}, [png, x, y]);

async function make(page) {
  await page.getByRole("button", { name: "알림 그림 만들기" }).click();
  await expect(page.locator("[data-done-status]")).toHaveText(/^✓ 그림을 만들었습니다/u);
  return page.locator("[data-done-download]").getAttribute("href");
}

test("TK-335 새 모양 5가지 1280px: 짧은 이름·가격·긴 이름 모두 그림을 만들고, 부품 이름이 맞고, 모양마다 그림이 다르다", async ({ page }) => {
  test.setTimeout(120_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await setup(page, 1280);
  await page.goto(PAGE);
  for (const item of [{ name: "가상숲 행복단지" }, { name: "가상숲 행복단지", price: "41500" }, { name: "대전 동구 아주 긴 이름의 가상 아파트 단지 제2차", price: "123456" }]) {
    await fill(page, item);
    const seen = new Set();
    for (const [shape, label] of Object.entries(NEW)) {
      await pick(page, label);
      const png = await make(page);
      expect(png).toMatch(/^data:image\/png;base64,/u);
      seen.add(png);
      const expected = item.price ? PARTS[shape].map((n) => (n === "단지 이름·면적" ? "단지 이름·면적·가격" : n)) : PARTS[shape];
      expect(await names(page), `${label} 부품`).toEqual(expected);
    }
    expect(seen.size, "모양마다 다른 그림").toBe(5);
  }
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});

test("TK-336 도장 꼴 1280px: 모양마다 처음 꼴, '도장' 모양은 칸을 숨김, 꼴을 바꾸면 그림이 바뀌고 처음 꼴로 돌리면 바이트까지 같다", async ({ page }) => {
  test.setTimeout(120_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await setup(page, 1280);
  await page.goto(PAGE);
  await fill(page, { name: "가상숲 행복단지" });
  const field = page.locator("[data-done-stamp-field]");
  const checked = () => field.locator("input:checked").evaluate((el) => el.closest("label").textContent.trim());
  await expect(field).toBeVisible();
  expect(await checked()).toBe("네모");
  for (const [label, form] of Object.entries(FIRST_FORM)) {
    await pick(page, label);
    await expect(field).toBeVisible();
    expect(await checked(), `${label} 처음 꼴`).toBe(form);
  }
  await pick(page, "도장");
  await expect(field).toBeHidden();

  for (const label of ["흰 종이", "영수증", "사진 배경", "손글씨 메모지"]) {
    await pick(page, label);
    const first = await make(page);
    const others = ["네모", "타원", "동그라미"].filter((form) => form !== FIRST_FORM[label]);
    for (const form of others) {
      await pick(page, form);
      // 그림이 있을 때 꼴을 바꾸면 다시 그린다.
      await expect(page.locator("[data-done-status]")).toHaveText(/^✓ 그림을 만들었습니다/u);
      expect(await page.locator("[data-done-download]").getAttribute("href"), `${label} ${form}`).not.toBe(first);
    }
    await pick(page, FIRST_FORM[label]);
    expect(await make(page), `${label} 처음 꼴로 돌림`).toBe(first);
  }
  // 다른 꼴을 고른 뒤 모양을 바꾸면 그 모양의 처음 꼴로 돌아간다.
  await pick(page, "사진 배경");
  await pick(page, "네모");
  await pick(page, "축하 리본");
  expect(await checked()).toBe("동그라미");
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});

test("TK-337 '사진 배경' 1280px: 사진이 없으면 그림자 0, 넣으면 첫 사진이 띠 위 칸을 꼭 채움(가로·세로 사진)·사진 위 글에 그림자, 둘째는 긴 변 360px, 다 빼면 넣기 전과 바이트까지 같다", async ({ page }) => {
  test.setTimeout(120_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await setup(page, 1280);
  await page.goto(PAGE);
  await fill(page, { name: "가상숲 행복단지", price: "41500" });
  await pick(page, "사진 배경");
  await page.evaluate(() => { window.__shadows = []; });
  const plain = await make(page);
  const noPhoto = await page.evaluate(() => window.__shadows);
  expect(noPhoto.length).toBeGreaterThan(5);
  expect(noPhoto.every((blur) => blur === 0), "사진 없는 그림에는 그림자가 없음").toBe(true);

  const input = tool(page).locator("[data-edit-photo-input]");
  await input.setInputFiles(await photoFile(page));
  const pic1 = tool(page).locator('[data-edit-part="pic1"]');
  await expect(pic1).toHaveCount(1);
  const first = await box(pic1);
  const call = await box(tool(page).locator('[data-edit-part="call"]'));
  // 칸(왼쪽·오른쪽·위 24px, 띠 16px 위)을 꼭 채운다: 폭 1,032px, 위 끝 24px, 아래 끝은 띠 바로 위.
  expect(Math.abs(first.x - 24)).toBeLessThanOrEqual(1);
  expect(Math.abs(first.w - 1032), "종이 폭 가득").toBeLessThanOrEqual(2);
  expect(Math.abs(first.y - 24)).toBeLessThanOrEqual(1);
  expect(first.y + first.h, "아래 띠(전화) 위").toBeLessThan(call.y);
  expect(call.y - (first.y + first.h), "띠 바로 위까지").toBeLessThanOrEqual(100);

  await page.evaluate(() => { window.__shadows = []; });
  const withPhoto = await make(page);
  expect(withPhoto).not.toBe(plain);
  const shadows = await page.evaluate(() => window.__shadows);
  expect(shadows.some((blur) => blur === 14), "사진 위 글에 그림자").toBe(true);
  // 사진의 네 귀퉁이 안쪽이 모두 사진 색이다(띠 위 칸 가득, 4:3 가로 사진도 아래가 비지 않음).
  const bottom = first.y + first.h;
  for (const [x, y] of [[30, 30], [1050, 30], [30, bottom - 6], [1050, bottom - 6]]) expect(await pixelAt(page, withPhoto, x, y), `${x},${y}`).toBe("#1d6f42");

  await input.setInputFiles(await photoFile(page, { name: "b.png", color: "#203a8f" }));
  const second = await box(tool(page).locator('[data-edit-part="pic2"]'));
  expect(Math.abs(Math.max(second.w, second.h) - 360)).toBeLessThanOrEqual(2);

  // 사진은 글 손잡이 아래에 있어 누르지 않고 손잡이에 포커스를 두고 Delete로 뺀다.
  for (const id of ["pic2", "pic1"]) {
    const handle = tool(page).locator(`[data-edit-part="${id}"]`);
    await handle.focus();
    await page.keyboard.press("Delete");
    await expect(handle).toHaveCount(0);
  }
  await expect(tool(page).locator('[data-edit-part^="pic"]')).toHaveCount(0);
  await page.evaluate(() => { window.__shadows = []; });
  expect(await make(page), "사진을 다 빼면 넣기 전 그림").toBe(plain);
  expect(await page.evaluate(() => window.__shadows.every((blur) => blur === 0))).toBe(true);

  // 세로 사진(2:3)도 위아래를 잘라 같은 칸을 꼭 채운다.
  await input.setInputFiles(await photoFile(page, { name: "tall.png", width: 1200, height: 1800, color: "#8f2030" }));
  const tall = await box(tool(page).locator('[data-edit-part="pic3"]'));
  expect(Math.abs(tall.w - first.w) + Math.abs(tall.h - first.h) + Math.abs(tall.x - first.x) + Math.abs(tall.y - first.y), "같은 칸").toBeLessThanOrEqual(4);
  const tallPng = await make(page);
  for (const [x, y] of [[30, 30], [1050, bottom - 6]]) expect(await pixelAt(page, tallPng, x, y), `세로 ${x},${y}`).toBe("#8f2030");
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});

test("TK-338 새 모양 360px: 가로 넘침 0, 도장 꼴 칸이 보이고 그림을 만든다", async ({ page }) => {
  test.setTimeout(90_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await setup(page, 360);
  await page.goto(PAGE);
  await fill(page, { name: "가상숲 행복단지", price: "41500" });
  for (const label of Object.values(NEW)) {
    await pick(page, label);
    await expect(page.locator("[data-done-stamp-field]")).toBeVisible();
    await make(page);
    expect(await overflowOf(page), label).toBe(0);
  }
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});
