// 한 단지 목록지 편집 종이·문구 고치기(중개날개 대조표 13위 PR 7b, 사용자 답 2026-11-30 20:57:25 "잠금 띠 둘, 상담 줄 고정"·"'상담' 앞 글").
// ① 편집하지 않은 그림은 모양 다섯 가지 모두(2건·3건·4건) 7a 그리기(e2e/support/list-before/ 고정 사본, ff93537)와 PNG 바이트까지 같고, 편집 종이 canvas도 같은 그림이다.
// ② 움직이는 것은 로고(흰 목록·코르크판)·큰 제목뿐이고 기준일 줄은 손잡이가 없다. 잠금 띠(공통 칸·매물 줄 / 아래 상담·명시사항 칸)에 닿게 끌면 빈자리로 당기고,
//    화살표로 띠에 닿으면 띠 건너편 빈자리로 건너뛴다. 넣은 사진은 띠 사이 빈자리에 들어가고, 글이나 기준일 줄을 덮으면 그림을 만들지 않는다.
// ③ '문구 고치기'는 머리 제목(처음 1번 매물 단지 이름 + ' 매물')과 '상담' 앞 글만 고친다.
// 매물은 공개 naver-listings.json(매일 바뀌어 조건으로 고름)이고 넣는 소재지는 지어낸 값(가상동)이다. 고정 사본은 esbuild로 묶어 화면에 넣으므로 ① 시험만 CSP 머리말을 붙이지 않는다.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";
import { checkListingInputs, listingPaperSources } from "../src/lib/work/listing-paper.mjs";
import { buildListSheet, listComplexKey } from "../src/lib/work/listing-list.mjs";
import { NOW, PAGE, SHORT_OF, collectErrors, fillApartment, naver, row, saleApartments, setup } from "./support/listing-paper-mock.mjs";

const office = JSON.parse(readFileSync(new URL("../src/data/office.json", import.meta.url), "utf8"));
const rules = JSON.parse(readFileSync(new URL("../src/data/work/ad-disclosure-rules.json", import.meta.url), "utf8"));
// 화면(listing-paper.astro의 listComplexes)과 같은 단지 목록.
const complexes = JSON.parse(readFileSync(new URL("../src/data/complexes.json", import.meta.url), "utf8"))
  .filter((complex) => complex.status === "published")
  .map((complex) => ({ slug: complex.slug, name: complex.name, aliases: complex.aliases ?? [], status: complex.status }));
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
const BEFORE = bundle("./support/list-before/entry.ts", "__listBefore");
const NOW_CODE = bundle("./support/list-now-entry.ts", "__listNow");
const SHAPES = { list: "흰 목록", chalk: "칠판", awning: "과일가게 차양", cork: "코르크판", night: "보라 밤" };

// 같은 단지 매매 아파트(층 숫자 있음)가 가장 많은 묶음(admin-listing-list.spec.mjs와 같은 고르기).
const groups = new Map();
for (const item of saleApartments) {
  const key = listComplexKey(item.title, complexes).key;
  groups.set(key, [...(groups.get(key) ?? []), item]);
}
const [, same = []] = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? [];

// fillAll이 화면 칸에 넣는 값과 같은 명시사항(층·총 층수는 공개 자료에서 채워진 그대로, 방향이 없으면 남향).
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
    direction: source.facts.direction || "남향",
    directionBasis: "거실",
  };
  const checked = checkListingInputs(source, raw, { office, rules });
  if (!checked.ok) throw new Error(`${id}: ${JSON.stringify(checked)}`);
  return checked.item;
};
// 공동주택 명시사항을 다 채운다. 공개 자료에 방향이 없는 매물은 방향도 고른다.
async function fillAll(page, id) {
  await fillApartment(page, id);
  const direction = row(page, id, "direction").locator("select");
  if (!(await direction.inputValue())) await direction.selectOption("남향");
}
// 화면과 같은 글(문구를 고치지 않은 처음 글)로 화면 안에서 그린다. lib는 7a 고정 사본(__listBefore) 또는 지금 함수(__listNow).
// canvas: 열쇠가 있으면 그 열쇠의 canvas 한 장을 화면처럼 같은 차례로 계속 쓰고, null이면 매번 새 canvas.
// Chromium은 canvas가 앞서 쓴 글꼴의 빈칸 폭을 기억해(e2e/admin-listing-edit.spec.mjs 설명) ① 새 canvas끼리 7a = 지금 ② 화면 그림 = 7a 고정 사본을 같은 차례로 한 canvas에 그린 것, 두 가지로 견준다.
function draw(page, lib, key, shape, ids, pick) {
  const built = buildListSheet(ids.map(itemOf), office, naver.checkedAt ?? null, { complexes, pick });
  if (!built.ok) throw new Error(built.error);
  return page.evaluate(async ([name, k, s, data]) => {
    const canvas = k ? (window[k] ??= document.createElement("canvas")) : document.createElement("canvas");
    return window[name].renderListShape(canvas, s, data);
  }, [lib, key, shape, built.sheet]);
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
// 화면에서 손잡이를 (dx, dy) 그림 px만큼 끈다(가운데를 잡음, 모서리에는 크기 손잡이가 있음).
async function dragTo(page, locator, dx, dy) {
  const paper = await tool(page).locator("[data-edit-paper]").boundingBox();
  const r = paper.width / 1080;
  const start = await locator.boundingBox();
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
  let area = null;
  for (let i = 0; i < p.length; i += 4) {
    if (p[i] === q[i] && p[i + 1] === q[i + 1] && p[i + 2] === q[i + 2] && p[i + 3] === q[i + 3]) continue;
    count += 1;
    const px = (i / 4) % 1080;
    const py = Math.floor(i / 4 / 1080);
    area = area ? { x0: Math.min(area.x0, px), y0: Math.min(area.y0, py), x1: Math.max(area.x1, px), y1: Math.max(area.y1, py) } : { x0: px, y0: py, x1: px, y1: py };
  }
  return JSON.stringify({ count, area });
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
// 목록지 모드로 바꾸고 매물을 담아 칸을 채운다.
async function openList(page, items) {
  await page.getByRole("radio", { name: "한 단지 목록지(2 ~ 4건)" }).check();
  for (const item of items) {
    await page.locator(`[data-lp-pick='${item.id}']`).click();
    await fillAll(page, item.id);
  }
}
const OK = /^✓ 목록지 그림을 만들었습니다/u;

test("목록지 편집 종이 1280px: 편집하지 않은 그림은 모양 다섯 가지 모두 7a와 PNG 바이트까지 같고(2건·3건·4건, 4건은 '추천' 한 줄), 편집 종이 canvas도 같은 그림", async ({ page }) => {
  test.skip(same.length < 4, SHORT_OF("같은 단지의 층 숫자가 있는 매매 아파트", 4 - same.length));
  test.setTimeout(240_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await openPlain(page, 1280);
  const status = page.locator("[data-lp-status]");
  const make = page.getByRole("button", { name: "목록지 그림 만들기" });
  const [a, b, c, d] = same;
  await openList(page, [a]);
  const picked = [a.id];
  for (const item of [b, c, d]) {
    await page.locator(`[data-lp-pick='${item.id}']`).click();
    await fillAll(page, item.id);
    picked.push(item.id);
    // 4건이면 '추천'을 3번 줄에 단다('추천'을 바꾸면 그림을 버리므로 다시 그리는 차례는 같음).
    const pick = picked.length === 4 ? c.id : null;
    if (pick) await page.locator("#lp-recommend").selectOption(pick);
    for (const [shape, label] of Object.entries(SHAPES)) {
      // 그림이 보이는 채로 모양을 바꾸면 화면이 스스로 한 번 다시 그린다. 그때는 '만들기'를 다시 누르지 않는다(한 canvas에 그리는 차례를 화면과 맞춤).
      const radio = page.getByRole("radio", { name: label, exact: true });
      const auto = (await tool(page).isVisible()) && !(await radio.isChecked());
      await radio.check();
      if (!auto) await make.click();
      await expect(status, label).toHaveText(/^✓ 목록지 그림을 만들었습니다|20px보다 작게 하지 않으므로/u);
      const old = await draw(page, "__listBefore", null, shape, picked, pick);
      const fresh = await draw(page, "__listNow", null, shape, picked, pick);
      const seq = await draw(page, "__listBefore", "__beforeCanvas", shape, picked, pick);
      const why = `${label}, ${picked.length}건`;
      expect(fresh.fits, why).toBe(old.fits);
      expect(fresh.detailPx, why).toBe(old.detailPx);
      if (!old.fits) {
        await expect(status, `7a에서도 들어가지 않던 것은 지금도 막음(${why})`).toContainText("20px보다 작게 하지 않으므로");
        await expect(page.locator("[data-lp-download]"), why).toBeHidden();
        continue;
      }
      expect(fresh.dataUrl === old.dataUrl ? "" : await diffOf(page, fresh.dataUrl, old.dataUrl), `새 canvas에서 편집하지 않은 그림 = 7a 그림(${why})`).toBe("");
      await expect(status, why).toHaveText(OK);
      const now = await made(page);
      expect(now === seq.dataUrl ? "" : await diffOf(page, now, seq.dataUrl), `화면 그림 = 7a 고정 사본을 같은 차례로 한 canvas에 그린 것(${why})`).toBe("");
      expect(await editCanvas(page), `보이는 편집 종이 = 저장 그림(${why})`).toBe(now);
      expect(await page.locator("[data-lp-image]").getAttribute("src"), `감춘 그림 칸에도 같은 그림(${why})`).toBe(now);
      await expect(tool(page).locator("[data-paper-edit]"), why).toBeVisible();
      await expect(page.locator("[data-lp-image]"), why).toBeHidden();
    }
  }
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});

test("목록지 편집 종이 1280px: 로고·큰 제목만 옮기고(기준일 줄은 손잡이 없음), 잠금 띠에 닿으면 빈자리로 당기거나 건너뛰고, 기준일 줄이나 글을 덮으면 막고, 사진은 띠 사이 빈자리에 들어감", async ({ page }) => {
  test.skip(same.length < 2, SHORT_OF("같은 단지의 층 숫자가 있는 매매 아파트", 2 - same.length));
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  const status = page.locator("[data-lp-status]");
  const download = page.locator("[data-lp-download]");
  const make = page.getByRole("button", { name: "목록지 그림 만들기" });
  const [a, b] = same;
  await openList(page, [a, b]);
  await make.click();
  await expect(status).toHaveText(OK);
  const first = await made(page);
  expect(await names(page), "흰 목록: 로고·큰 제목만 손잡이").toEqual(["로고", "큰 제목"]);
  await expect(tool(page).locator("[data-edit-lock]")).toHaveText("🔒 고정 · 매물 줄·아래 칸");
  await expect(tool(page).locator(".paper-edit__hint:not([data-edit-photo-count])")).toContainText("공통 칸·매물 줄과 아래 상담·명시사항 칸은 움직이지 않습니다.");
  await tool(page).locator("[data-edit-paper]").scrollIntoViewIfNeeded();

  // 큰 제목을 아래로 한참 끌면(아래 상담·명시사항 칸 안) 띠 사이 빈자리로 당긴다.
  const title = part(page, "title");
  const home = await box(title);
  await dragTo(page, title, 0, 900);
  await expect(status).toHaveText(/^잠근 칸 사이 빈자리·종이 안으로만 옮길 수 있어 '큰 제목' 자리를 칸 안으로 당겼습니다\./u);
  await expect(download).toBeHidden();
  const pulled = await box(title);
  expect(pulled.y, "공통 칸·매물 줄 띠 아래 빈자리로 감").toBeGreaterThan(home.y + 200);
  expect(pulled.y + pulled.h, "종이 아래 끝까지 가지 않음").toBeLessThan(1350 - 100);
  await make.click();
  await expect(status).toHaveText(OK);
  const moved = await made(page);
  expect(moved).not.toBe(first);
  expect(await editCanvas(page), "옮긴 뒤에도 보이는 편집 종이 = 저장 그림").toBe(moved);

  // 화살표로 위로 가다가 띠에 닿으면 띠 건너편(머리 칸) 빈자리로 건너뛴다.
  await title.focus();
  let jumped = 0;
  for (let i = 0; i < 80; i += 1) {
    const before = await box(title);
    await page.keyboard.press("ArrowUp");
    const after = await box(title);
    if (before.y - after.y > 60) {
      jumped = before.y - after.y;
      break;
    }
    if (after.y === before.y) break;
  }
  expect(jumped, "한 번 누름에 띠를 건너뜀").toBeGreaterThan(60);
  expect((await box(title)).y, "머리 칸으로 돌아옴").toBeLessThan(home.y + 60);

  // 처음 배치로 → 처음 그림과 같다.
  await page.getByRole("button", { name: "처음 배치로" }).click();
  await make.click();
  await expect(status).toHaveText(OK);
  expect(await made(page), "처음 배치로 되돌린 그림 = 처음 그림").toBe(first);

  // 큰 제목을 위 끝으로 올려 기준일 줄을 덮으면 막는다(기준일 줄은 고정 부품).
  await dragTo(page, title, 0, -400);
  await make.click();
  await expect(status).toHaveText(/'큰 제목' 자리가 '기준일 줄'을 덮어 그림을 만들지 않았습니다\. '큰 제목'을 옮겨 주세요\.$/u);
  await expect(download).toBeHidden();
  await page.getByRole("button", { name: "처음 배치로" }).click();

  // 넣은 사진은 띠 사이 빈자리(가장 높은 빈 칸)에 들어가고, 글을 덮지 않으면 만든다.
  await tool(page).locator("[data-edit-photo-input]").setInputFiles(await photoFile(page));
  const pic = part(page, "pic1");
  await expect(pic).toBeFocused();
  const placed = await box(pic);
  expect(placed.y, "사진이 머리 칸이 아니라 매물 줄 아래 빈자리에 들어감").toBeGreaterThan(home.y + home.h + 100);
  await make.click();
  await expect(status, `사진 ${JSON.stringify(placed)}`).toHaveText(OK);
  const withPhoto = await made(page);
  expect(withPhoto).not.toBe(first);
  const [r, g, bl] = await pixel(page, withPhoto, placed.x + placed.w / 2, placed.y + placed.h / 2);
  expect(Math.abs(r - 0x1d) + Math.abs(g - 0x6f) + Math.abs(bl - 0x42), "사진 자리 = 사진 색").toBeLessThanOrEqual(12);

  // 큰 제목을 사진 위로 옮기면(같은 빈자리) 사진이 글을 덮으므로 막는다.
  const pulledTitle = await box(title);
  await dragTo(page, title, placed.x - pulledTitle.x, placed.y - pulledTitle.y);
  await make.click();
  await expect(status).toHaveText(/사진이 '큰 제목' 자리를 덮어 그림을 만들지 않았습니다\. 사진을 옮기거나 작게 해 주세요\.$/u);
  await expect(download).toBeHidden();

  // 사진을 빼고 처음 배치로 되돌리면 처음 그림과 바이트까지 같다.
  await pic.focus();
  await page.keyboard.press("Delete");
  await page.getByRole("button", { name: "처음 배치로" }).click();
  await make.click();
  await expect(status).toHaveText(OK);
  expect(await made(page), "사진을 뺀 그림 = 처음 그림").toBe(first);

  // 모양마다 손잡이: 칠판·차양·보라 밤은 로고가 없음, 코르크판은 있음.
  for (const [label, list] of [["칠판", ["큰 제목"]], ["코르크판", ["로고", "큰 제목"]]]) {
    await page.getByRole("radio", { name: label, exact: true }).check();
    await expect(status, label).toHaveText(OK);
    expect(await names(page), label).toEqual(list);
  }

  expect(apiCalls).toEqual([]);
  expect(violations, "운영 CSP 위반").toEqual([]);
  assertNoErrors();
});

test("목록지 문구 고치기 1280px: 머리 제목 처음 값은 1번 매물 단지 이름 + ' 매물', 고친 제목·'상담' 앞 글로 그리고, 비우면 번호만, 동 번호는 막고, '처음 문구로'는 처음 그림과 같음", async ({ page }) => {
  test.skip(same.length < 2, SHORT_OF("같은 단지의 층 숫자가 있는 매매 아파트", 2 - same.length));
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  const status = page.locator("[data-lp-status]");
  const image = page.locator("[data-lp-image]");
  const download = page.locator("[data-lp-download]");
  const make = page.getByRole("button", { name: "목록지 그림 만들기" });
  const copyBox = page.locator('[data-copy-tool="list"]');
  const head = copyBox.locator('[data-copy-key="head"]');
  const call = copyBox.locator('[data-copy-key="call"]');
  const [a, b] = same;
  await openList(page, [a, b]);
  await expect(page.locator('[data-copy-tool="listing"]'), "안내지 '문구 고치기'는 목록지 모드에서 숨김").toBeHidden();
  await expect(copyBox).toBeVisible();
  await copyBox.locator("summary").click();
  const defaultHead = `${listComplexKey(a.title, complexes).name} 매물`;
  await expect(head, "처음 값 = 1번 매물 단지 이름 + ' 매물'").toHaveValue(defaultHead);
  await expect(call).toHaveValue("상담");
  await make.click();
  await expect(status).toHaveText(OK);
  const first = await made(page);
  await expect(image).toHaveAttribute("alt", `매물 목록: ${defaultHead} 2건`);

  // 고친 머리 제목·'상담' 앞 글로 다시 그린다(글을 고치면 만든 그림을 버림).
  await head.fill("가상 단지 급매");
  await expect(download).toBeHidden();
  await call.fill("문의");
  await make.click();
  await expect(status).toHaveText(OK);
  const edited = await made(page);
  expect(edited).not.toBe(first);
  await expect(image).toHaveAttribute("alt", "매물 목록: 가상 단지 급매 2건");

  // '상담' 앞 글을 비우면 번호만 남기고 만든다.
  await call.fill("");
  await make.click();
  await expect(status).toHaveText(OK);
  const bare = await made(page);
  expect(bare).not.toBe(edited);

  // 머리 제목에 동 번호를 넣거나 비우면 막는다.
  await head.fill("101동 급매");
  await make.click();
  await expect(status).toHaveText(/^'머리 제목': /u);
  await expect(download).toBeHidden();
  await head.fill("");
  await make.click();
  await expect(status).toHaveText("'머리 제목': 비울 수 없습니다. 지금 문구로 돌리려면 '처음 문구로'를 누르세요.");

  // '처음 문구로' → 처음 값, 처음 그림과 같다.
  await copyBox.getByRole("button", { name: "처음 문구로" }).click();
  await expect(head).toHaveValue(defaultHead);
  await expect(call).toHaveValue("상담");
  await make.click();
  await expect(status).toHaveText(OK);
  expect(await made(page), "처음 문구로 되돌린 그림 = 처음 그림").toBe(first);

  expect(page.url(), "주소에 입력값을 넣지 않음").toMatch(/\/admin\/work\/listing-paper\/$/u);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length]), "브라우저 저장소에 넣지 않음").toEqual([0, 0]);
  expect(apiCalls).toEqual([]);
  expect(violations, "운영 CSP 위반").toEqual([]);
  assertNoErrors();
});
