// 매물 안내지 편집 종이(대조표 13위 PR 5, 사용자 결정 2026-11-30 "11·13 추천대로"·"11·13위 모두 끝까지"): 명시사항 표 위 부품만 옮기고, 넣은 사진이 글을 덮으면 그림을 만들지 않는다(13위 결정 4 "매물 안내지는 막습니다").
// ① 편집하지 않은 그림은 '기본'(1건 안내지·비교표)과 고르는 모양 네 가지 모두 나누기 전 그리기(e2e/support/listing-before/ 고정 사본, b38aa77)와 PNG 바이트까지 같고, 편집 종이 canvas도 같은 그림이다.
// ② 명시사항 표에 닿게 끌면 표 위로 당기고, 사진이 글(가격·면적·명시 글 포함)과 겹치면 막고, 로고와만 겹치면 만든다(로고 → 사진 → 글 차례). 24px보다 작게 줄어 있는 부품은 옮기지 못한다.
// 매물은 공개 네이버 매물이고 넣는 값(소재지 등)은 지어낸 값이다. 고정 사본은 esbuild로 묶어 화면에 넣으므로 ① 시험만 CSP 머리말을 붙이지 않는다(② 시험은 운영 CSP로 연다).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";
import { checkPaperCopy } from "../src/lib/work/paper-copy.mjs";
import { buildCompareSheet, buildListingSheet, buildShapeSheet, checkListingInputs, listingPaperSources, shapeComplex } from "../src/lib/work/listing-paper.mjs";
import { NOW, PAGE, SHORT_OF, collectErrors, fillApartment, naver, saleApartments, setup } from "./support/listing-paper-mock.mjs";

const office = JSON.parse(readFileSync(new URL("../src/data/office.json", import.meta.url), "utf8"));
const rules = JSON.parse(readFileSync(new URL("../src/data/work/ad-disclosure-rules.json", import.meta.url), "utf8"));
const complexes = JSON.parse(readFileSync(new URL("../src/data/complexes.json", import.meta.url), "utf8"))
  .filter((complex) => complex.status === "published" && complex.image?.src)
  .map((complex) => ({ slug: complex.slug, name: complex.name, aliases: complex.aliases ?? [], status: complex.status, image: { src: complex.image.src, alt: complex.image.alt ?? "" } }));
const sources = listingPaperSources(naver, rules);
const bundle = (entry, globalName) => buildSync({
  entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
  bundle: true,
  format: "iife",
  globalName,
  platform: "browser",
  target: "es2022",
  write: false,
  logLevel: "error",
}).outputFiles[0].text;
const BEFORE = bundle("./support/listing-before/entry.ts", "__listingBefore");
const NOW_CODE = bundle("./support/listing-now-entry.ts", "__listingNow");
const SHAPES = { basic: "기본", white: "흰 종이", green: "초록 메뉴판", night: "보라 밤", photo: "사진 크게" };

// fillApartment가 화면 칸에 넣는 값과 같은 명시사항(층·총 층수·방향은 공개 자료에서 채워진 그대로).
const itemOf = (id) => {
  const source = sources.find((entry) => entry.id === id);
  const raw = {
    location: "대전광역시 동구 가상동 100",
    kind: "아파트",
    violation: "none",
    floorMode: "number",
    floorNumber: source.facts.floor,
    totalFloors: source.facts.totalFloors,
    moveIn: { type: "now" },
    rooms: 3,
    bathrooms: 2,
    approvalDate: "2010-05-01",
    parking: { basis: "perHousehold", value: 1.2 },
    managementFee: { type: "average", monthlyWon: 250_000, included: ["general"] },
    direction: source.facts.direction,
    directionBasis: "거실",
  };
  const checked = checkListingInputs(source, raw, { office, rules });
  if (!checked.ok) throw new Error(`${id}: ${JSON.stringify(checked)}`);
  return checked.item;
};
const sheetOf = (shape, ids) => {
  const items = ids.map(itemOf);
  const built = shape !== "basic"
    ? buildShapeSheet(items, office, naver.checkedAt ?? null, shapeComplex(items, complexes))
    : items.length > 1 ? buildCompareSheet(items, office, naver.checkedAt ?? null) : buildListingSheet(items[0], office);
  if (!built.ok) throw new Error(built.error);
  return built.sheet;
};
// 화면과 같은 글(그 모양의 처음 문구)로 화면 안에서 그린다. lib는 나누기 전 고정 사본(__listingBefore) 또는 지금 함수(__listingNow).
// canvas: 열쇠가 있으면 그 열쇠의 canvas 한 장을 화면처럼 같은 차례로 계속 쓰고, null이면 매번 새 canvas.
// Chromium은 canvas가 앞서 쓴 글꼴의 빈칸 폭을 기억해(e2e/admin-paper-edit-shapes.spec.mjs 설명) 한 canvas를 이어 쓰면 앞서 그린 차례에 따라 빈칸 폭이 달라진다.
// 그래서 ① 새 canvas에서 나누기 전 = 지금 ② 화면 그림 = 나누기 전 고정 사본을 화면과 같은 차례로 한 canvas에 그린 것, 두 가지로 견준다.
// (화면이 그림이 보이는 채로 모양을 바꾸면 스스로 한 번 다시 그리므로, 그때 '만들기'를 다시 누르면 화면만 두 번 그려 차례가 어긋난다.)
function draw(page, lib, key, shape, ids) {
  const sheet = sheetOf(shape, ids);
  const words = checkPaperCopy("listing", shape, {}, office);
  if (!words.ok) throw new Error("문구");
  return page.evaluate(async ([name, k, s, data, copy, compare]) => {
    const canvas = k ? (window[k] ??= document.createElement("canvas")) : document.createElement("canvas");
    const fn = window[name];
    if (s !== "basic") return fn.renderListingShape(canvas, s, data, copy);
    return compare ? fn.renderCompareCard(canvas, data) : fn.renderListingCard(canvas, data);
  }, [lib, key, shape, sheet, words.copy, ids.length > 1]);
}

const tool = (page) => page.locator("[data-lp-preview]");
const part = (page, id) => tool(page).locator(`[data-edit-part="${id}"]`);
const names = (page) => tool(page).locator("[data-edit-part]").evaluateAll((list) => list.map((el) => el.querySelector("[data-edit-name]").textContent));
const editCanvas = (page) => tool(page).locator("[data-edit-canvas]").evaluate((el) => el.toDataURL("image/png"));
const made = (page) => page.locator("[data-lp-download]").getAttribute("href");
// 손잡이 자리를 그림 좌표(1080 폭)로 잰다.
const box = (locator) => locator.evaluate((el) => {
  const paper = el.closest("[data-edit-paper]").querySelector("canvas").getBoundingClientRect();
  const own = el.getBoundingClientRect();
  const r = 1080 / paper.width;
  return { x: (own.left - paper.left) * r, y: (own.top - paper.top) * r, w: own.width * r, h: own.height * r };
});
async function photoFile(page, { width = 1600, height = 1200, color = "#1d6f42" } = {}) {
  const base64 = await page.evaluate(([w, h, c]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, w, h);
    return canvas.toDataURL("image/png").split(",")[1];
  }, [width, height, color]);
  return { name: "photo.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}
// 화면에서 손잡이를 (dx, dy) 그림 px만큼 끈다.
async function dragTo(page, locator, dx, dy) {
  const paper = await tool(page).locator("[data-edit-paper]").boundingBox();
  const r = paper.width / 1080;
  const start = await locator.boundingBox();
  // 가운데를 잡는다(모서리에는 크기 손잡이가 있음).
  const x = start.x + start.width / 2;
  const y = start.y + start.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx * r, y + dy * r, { steps: 8 });
  await page.mouse.up();
}
// 그림 한 점의 색(그림 좌표).
const pixel = (page, dataUrl, x, y) => page.evaluate(async ([src, px, py]) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  return [...ctx.getImageData(px, py, 1, 1).data.slice(0, 3)];
}, [dataUrl, Math.round(x), Math.round(y)]);

// 두 그림이 다른 화소의 범위와 개수(실패 글에만 씀).
const diffOf = (page, a, b) => page.evaluate(async ([x, y]) => {
  const read = async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height).data;
  };
  const [p, q] = [await read(x), await read(y)];
  let count = 0;
  let box = null;
  for (let i = 0; i < p.length; i += 4) {
    if (p[i] === q[i] && p[i + 1] === q[i + 1] && p[i + 2] === q[i + 2] && p[i + 3] === q[i + 3]) continue;
    count += 1;
    const px = (i / 4) % 1080;
    const py = Math.floor(i / 4 / 1080);
    box = box ? { x0: Math.min(box.x0, px), y0: Math.min(box.y0, py), x1: Math.max(box.x1, px), y1: Math.max(box.y1, py) } : { x0: px, y0: py, x1: px, y1: py };
  }
  return JSON.stringify({ count, box });
}, [a, b]);
async function openPlain(page, width) {
  const apiCalls = [];
  await page.clock.setFixedTime(NOW);
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/api/**", (route) => {
    apiCalls.push(route.request().url());
    return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "TEST_OFFLINE" } }) });
  });
  await page.goto(PAGE);
  await page.addScriptTag({ content: BEFORE });
  await page.addScriptTag({ content: NOW_CODE });
  return { apiCalls };
}
const pickAll = async (page, items) => {
  for (const item of items) {
    await page.locator(`[data-lp-pick='${item.id}']`).click();
    await fillApartment(page, item.id);
  }
};

test("매물 안내지 편집 종이 1280px: 편집하지 않은 그림은 '기본'·네 모양 모두 나누기 전과 PNG 바이트까지 같고(1건·2건·3건), 편집 종이 canvas도 같은 그림", async ({ page }) => {
  test.skip(saleApartments.length < 3, SHORT_OF("층 숫자가 있는 매매 아파트", 3 - saleApartments.length));
  test.setTimeout(180_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await openPlain(page, 1280);
  const status = page.locator("[data-lp-status]");
  const make = page.locator("[data-lp-make]");
  const [a, b, c] = saleApartments;
  const picked = [];
  for (const item of [a, b, c]) {
    await pickAll(page, [item]);
    picked.push(item.id);
    for (const [shape, label] of Object.entries(SHAPES)) {
      // 그림이 보이는 채로 모양을 바꾸면 화면이 스스로 한 번 다시 그린다. 그때는 '만들기'를 다시 누르지 않는다(한 canvas에 그리는 차례를 화면과 맞춤).
      const radio = page.getByRole("radio", { name: label, exact: true });
      const auto = (await page.locator("[data-lp-preview]").isVisible()) && !(await radio.isChecked());
      await radio.check();
      if (!auto) await make.click();
      await expect(status, label).toHaveText(/^✓ 그림을 만들었습니다|20px 글씨로 다 들어가지 않아/u);
      const old = await draw(page, "__listingBefore", null, shape, picked);
      const fresh = await draw(page, "__listingNow", null, shape, picked);
      const seq = await draw(page, "__listingBefore", "__beforeCanvas", shape, picked);
      const why = `${label}, ${picked.length}건`;
      expect(fresh.fits ?? true, why).toBe(old.fits ?? true);
      if (shape !== "basic" && !old.fits) {
        await expect(status, `나누기 전에도 들어가지 않던 것은 지금도 막음(${why})`).toContainText("20px 글씨로 다 들어가지 않아");
        await expect(page.locator("[data-lp-download]"), why).toBeHidden();
        continue;
      }
      expect(fresh.dataUrl === old.dataUrl ? "" : await diffOf(page, fresh.dataUrl, old.dataUrl), `새 canvas에서 편집하지 않은 그림 = 나누기 전 그림(${why})`).toBe("");
      await expect(status, why).toHaveText(/^✓ 그림을 만들었습니다/u);
      const now = await made(page);
      expect(now === seq.dataUrl ? "" : await diffOf(page, now, seq.dataUrl), `화면 그림 = 나누기 전 고정 사본을 같은 차례로 한 canvas에 그린 것(${why})`).toBe("");
      expect(await editCanvas(page), `보이는 편집 종이 = 저장 그림(${why})`).toBe(now);
      expect(await page.locator("[data-lp-image]").getAttribute("src"), `감춘 그림 칸에도 같은 그림(${why})`).toBe(now);
      await expect(tool(page).locator("[data-paper-edit]"), why).toBeVisible();
      await expect(page.locator("[data-lp-image]"), why).toBeHidden();
    }
  }
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});

test("매물 안내지 편집 종이 1280px: 모양마다 부품 목록, 명시사항 표에 닿게 끌면 표 위로 당기고, 옮긴 배치로 다시 만들고, '처음 배치로'는 처음 그림과 같음", async ({ page }) => {
  test.skip(saleApartments.length < 2, SHORT_OF("층 숫자가 있는 매매 아파트", 2 - saleApartments.length));
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  const status = page.locator("[data-lp-status]");
  const make = page.locator("[data-lp-make]");
  const [a, b] = saleApartments;
  await pickAll(page, [a]);
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const first = await made(page);
  expect(await editCanvas(page)).toBe(first);
  expect(await names(page)).toEqual(["로고", "머리 줄 제목", "거래·종류", "매물 이름", "가격", "면적·층·방향 칸", "소개 한 줄"].filter((name) => name !== "소개 한 줄" || a.summary));
  await expect(tool(page).locator("[data-edit-lock]")).toHaveText("🔒 고정 · 명시사항 표");

  // 매물 이름을 아래로 한참 끌면 명시사항 표 위·종이 안으로 당긴다.
  const name = part(page, "name");
  await tool(page).locator("[data-edit-paper]").scrollIntoViewIfNeeded();
  await dragTo(page, name, 0, 900);
  await expect(status).toHaveText(/^명시사항 표 위·종이 안으로만 옮길 수 있어 '매물 이름' 자리를 칸 안으로 당겼습니다\. 배치를 바꿨습니다\./u);
  await expect(page.locator("[data-lp-download]")).toBeHidden();
  await expect(page.getByRole("button", { name: "종이로 뽑기(A4)" })).toBeHidden();
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const moved = await made(page);
  expect(moved).not.toBe(first);
  expect(await editCanvas(page), "옮긴 뒤에도 보이는 편집 종이 = 저장 그림").toBe(moved);

  // 키보드로도 옮긴다(화살표 10px).
  const price = part(page, "price");
  await price.focus();
  const at = await box(price);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => Math.round((await box(price)).x - at.x)).toBe(20);

  await page.getByRole("button", { name: "처음 배치로" }).click();
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await made(page), "처음 배치로 되돌린 그림 = 처음 그림").toBe(first);

  // 2건이면 비교표 부품, 모양을 바꾸면 그 모양 부품. 배치는 모양마다 따로.
  await pickAll(page, [b]);
  await page.getByRole("button", { name: "비교표 그림 만들기" }).click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await names(page)).toEqual(["로고", "머리 줄 제목", "제목·확인일"]);
  await page.getByRole("radio", { name: "흰 종이", exact: true }).check();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await names(page)).toEqual(["로고", "제목·확인일", "매물 1", "매물 2", "상담 줄"]);

  expect(apiCalls).toEqual([]);
  expect(violations, "운영 CSP 위반").toEqual([]);
  assertNoErrors();
});

test("매물 안내지 편집 종이 1280px: 넣은 사진이 글을 덮으면 그림을 만들지 않고, 로고와만 겹치면 만든다(사진이 로고 위·글 아래)", async ({ page }) => {
  test.skip(saleApartments.length < 1, SHORT_OF("층 숫자가 있는 매매 아파트", 1));
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  const status = page.locator("[data-lp-status]");
  const make = page.locator("[data-lp-make]");
  await pickAll(page, [saleApartments[0]]);
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const plain = await made(page);

  // 종이 가운데에 들어온 360×270 사진은 가격·면적 칸 같은 글을 덮는다 → 막음.
  await tool(page).locator("[data-edit-photo-input]").setInputFiles(await photoFile(page));
  const pic = part(page, "pic1");
  await expect(pic).toBeFocused();
  await make.click();
  await expect(status).toHaveText(/사진이 '.+' 자리를 덮어 그림을 만들지 않았습니다\. 사진을 옮기거나 작게 해 주세요\.$/u);
  await expect(page.locator("[data-lp-download]")).toBeHidden();
  await expect(tool(page).locator("[data-paper-edit]"), "편집 종이는 남김").toBeVisible();

  // 사진을 로고 크기 안쪽으로 줄여 로고 위에 얹으면 만든다.
  const logo = await box(part(page, "logo"));
  await pic.focus();
  for (let i = 0; i < 40 && (await box(pic)).w > logo.w * 0.8; i += 1) await page.keyboard.press("-");
  const now = await box(pic);
  expect(now.w, "로고보다 작게 줄임").toBeLessThan(logo.w);
  expect(now.h).toBeLessThan(logo.h + 40);
  await dragTo(page, pic, logo.x + 2 - now.x, logo.y + 2 - now.y);
  const placed = await box(pic);
  await make.click();
  await expect(status, `사진 ${JSON.stringify(placed)} · 로고 ${JSON.stringify(logo)}`).toHaveText(/^✓ 그림을 만들었습니다/u);
  const withPhoto = await made(page);
  expect(withPhoto).not.toBe(plain);
  expect(await editCanvas(page)).toBe(withPhoto);
  // 사진과 로고가 겹친 곳은 사진 색이다(로고가 사진을 덮지 않음).
  const [r, g, bl] = await pixel(page, withPhoto, placed.x + placed.w / 2, placed.y + placed.h / 2);
  expect(Math.abs(r - 0x1d) + Math.abs(g - 0x6f) + Math.abs(bl - 0x42), "겹친 곳 = 사진 색").toBeLessThanOrEqual(12);

  // 사진을 빼면 처음 그림과 바이트까지 같다.
  await pic.focus();
  await page.keyboard.press("Delete");
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await made(page), "사진을 뺀 그림 = 처음 그림").toBe(plain);

  expect(apiCalls).toEqual([]);
  expect(violations, "운영 CSP 위반").toEqual([]);
  assertNoErrors();
});

test("매물 안내지 편집 종이 1280px: 보라 밤처럼 매물 칸 글자가 24px보다 작게 줄어 있으면 그 부품은 옮기지 못하고 까닭을 알림", async ({ page }) => {
  test.skip(saleApartments.length < 1, SHORT_OF("층 숫자가 있는 매매 아파트", 1));
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  const status = page.locator("[data-lp-status]");
  await pickAll(page, [saleApartments[0]]);
  await page.getByRole("radio", { name: "보라 밤", exact: true }).check();
  await page.locator("[data-lp-make]").click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await names(page)).toEqual(["제목·확인일", "매물 1", "상담 줄"]);
  const entry = part(page, "entry1");
  const at = await box(entry);
  await entry.focus();
  await page.keyboard.press("ArrowUp");
  await expect(tool(page).locator("[data-edit-sel]")).toHaveText(/^'매물 1' 글자가 종이에 맞추느라 24px보다 작게 줄어 있어 옮기거나 크기를 바꿀 수 없습니다\./u);
  expect(await box(entry)).toEqual(at);
  await expect(page.locator("[data-lp-download]"), "옮기지 않았으니 그림은 그대로").toBeVisible();
  expect(apiCalls).toEqual([]);
  expect(violations).toEqual([]);
  assertNoErrors();
});
