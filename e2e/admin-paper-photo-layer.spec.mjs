// 홍보 종이 사진 차례(꾸밈 순서 고침 PR, 13위 PR 4 다음, 사용자 결정 2026-11-30 17:49:16 "이대로, 다음 PR에서 고침"): 넣은 사진은 꾸밈 위·글 아래에 온다.
// 8 모양(거래 완료 5·대표 소개 3)마다 사진을 꾸밈 부품(로고·도장·계약서 그림·대표 사진) 위로 끌어 놓고, 그림 화소를 사진 없는 그림과 대조한다.
// ① 사진 자리 밖 화소는 사진 없는 그림과 같다. ② 사진 자리 안에서 글 부품 밖은 모두 사진 색이다(꾸밈이 사진 위에 오지 않음).
// ③ 사진 자리 안 글 부품에는 글 화소가 남는다(글은 사진 위). ④ 저장 그림 = 편집 종이. ⑤ 사진을 빼면 넣기 전과 바이트까지 같다. 서버 요청·CSP 위반·콘솔 오류 0.
// 시험 사진은 화면 안 canvas로 만든 한 가지 색(#00ff00) 칸이다(실제 사진 아님).
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const NOW = new Date("2026-11-20T06:00:00Z");
const PAGE = "/admin/work/paper/";
const PRODUCTION_CSP = /^\s*Content-Security-Policy: (.+)$/mu.exec(readFileSync(new URL("../public/_headers", import.meta.url), "utf8"))[1];
// 꾸밈 부품(사진 아래로 가는 것). 나머지 부품은 글이다.
const DECOR = new Set(["logo", "stamp", "doc", "seal", "photo"]);
const SHAPES = [
  { which: "done", name: "기본", decor: "stamp", text: "name" },
  { which: "done", name: "흰 종이", decor: "doc", text: "name" },
  { which: "done", name: "초록 카드", decor: "doc", text: "name" },
  { which: "done", name: "영수증", decor: "stamp", text: "receipt" },
  { which: "done", name: "도장", decor: "seal", text: "message" },
  { which: "intro", name: "흰 종이", decor: "photo", text: "line" },
  { which: "intro", name: "초록 카드", decor: "photo", text: "line" },
  { which: "intro", name: "사진 크게", decor: "photo", text: "line" },
];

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

// 한 가지 색 PNG(가운데 흰 네모 없음): 사진 자리 안 화소가 사진 색인지 바로 가린다.
async function greenPhoto(page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 1200;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#00ff00";
    ctx.fillRect(0, 0, 1600, 1200);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  return { name: "green.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

const tool = (page, which) => page.locator(which === "done" ? "[data-done-tool]" : "[data-intro-tool]");
const part = (page, which, id) => tool(page, which).locator(`[data-edit-part="${id}"]`);
const editCanvas = (page, which) => tool(page, which).locator("[data-edit-canvas]").evaluate((el) => el.toDataURL("image/png"));
// 부품 네모(종이 1080px 기준).
const boxes = (page, which) => tool(page, which).locator("[data-edit-part]").evaluateAll((list) => list.map((el) => {
  const paper = el.closest("[data-edit-paper]").querySelector("canvas").getBoundingClientRect();
  const own = el.getBoundingClientRect();
  const r = 1080 / paper.width;
  return { id: el.dataset.editPart, x: (own.left - paper.left) * r, y: (own.top - paper.top) * r, w: own.width * r, h: own.height * r };
}));

// 고른 사진(pic1)의 가운데를 부품 target의 가운데로 옮긴다. 끌기는 위에 겹친 다른 부품 손잡이를 잡을 수 있어 화살표 키로 옮긴다(Shift 50px, 그냥 10px).
async function moveOnto(page, which, target) {
  const all = await boxes(page, which);
  const from = all.find((item) => item.id === "pic1");
  const to = all.find((item) => item.id === target);
  const pic = part(page, which, "pic1");
  for (const [delta, minus, plus] of [[to.x + to.w / 2 - (from.x + from.w / 2), "ArrowLeft", "ArrowRight"], [to.y + to.h / 2 - (from.y + from.h / 2), "ArrowUp", "ArrowDown"]]) {
    const big = Math.trunc(delta / 50);
    const small = Math.round((delta % 50) / 10);
    for (let i = 0; i < Math.abs(big); i += 1) await pic.press(`Shift+${big < 0 ? minus : plus}`);
    for (let i = 0; i < Math.abs(small); i += 1) await pic.press(small < 0 ? minus : plus);
  }
}

// 두 그림을 화소로 대조한다. pic = 사진 네모, texts = 글 부품 네모, decor = 꾸밈 부품 네모, aim = 사진을 올린 글 부품(없으면 null). 모두 종이 1080px 기준.
// 부품이 아닌 고정 글(대표 이름·소개 글 등)도 사진 위에 오므로, 꾸밈 확인은 꾸밈 부품 네모 안에서만 한다.
function compare(page, plain, withPhoto, pic, texts, decor, aim) {
  return page.evaluate(async ([a, b, R, T, D, A]) => {
    const load = async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, canvas.width, canvas.height);
    };
    const P = await load(a);
    const W = await load(b);
    const { width, height } = P;
    const inside = (x, y, r, m) => x >= r.x - m && x < r.x + r.w + m && y >= r.y - m && y < r.y + r.h + m;
    const green = (d, i) => d[i] <= 8 && d[i + 1] >= 247 && d[i + 2] <= 8;
    let outsideDiff = 0, hidden = 0, decorCovered = 0, aimInk = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        // 사진 가장자리 2px은 끝 섞임이라 뺀다.
        if (!inside(x, y, R, 2)) {
          if (P.data[i] !== W.data[i] || P.data[i + 1] !== W.data[i + 1] || P.data[i + 2] !== W.data[i + 2] || P.data[i + 3] !== W.data[i + 3]) outsideDiff += 1;
          continue;
        }
        if (!inside(x, y, R, -3)) continue;
        if (A && inside(x, y, A, -2) && !green(W.data, i)) aimInk += 1;
        if (T.some((t) => inside(x, y, t, 6)) || !D.some((d) => inside(x, y, d, -2))) continue;
        decorCovered += 1;
        if (!green(W.data, i)) hidden += 1;
      }
    }
    return { outsideDiff, hidden, decorCovered, aimInk };
  }, [plain, withPhoto, pic, texts, decor, aim]);
}

test("사진 차례 8 모양: 사진은 꾸밈 위·글 아래, 사진 자리 밖 화소 그대로, 저장 그림 = 편집 종이, 사진을 빼면 넣기 전과 바이트까지 같음", async ({ page }) => {
  test.setTimeout(240_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  await page.getByLabel("단지 이름").fill("가상숲 행복단지");
  await page.getByLabel("전용면적(㎡)").fill("84.97");
  await page.getByRole("button", { name: "알림 그림 만들기" }).click();
  await expect(page.locator("[data-done-status]")).toHaveText(/^✓ 그림을 만들었습니다/u);
  await page.getByRole("button", { name: "소개 그림 만들기" }).click();
  await expect(page.locator("[data-intro-status]")).toHaveText(/^✓ 그림을 만들었습니다/u);
  const photo = await greenPhoto(page);

  for (const shape of SHAPES) {
    const label = `${shape.which === "done" ? "거래 완료" : "대표 소개"} '${shape.name}'`;
    const status = page.locator(shape.which === "done" ? "[data-done-status]" : "[data-intro-status]");
    const download = page.locator(shape.which === "done" ? "[data-done-download]" : "[data-intro-download]");
    const make = page.getByRole("button", { name: shape.which === "done" ? "알림 그림 만들기" : "소개 그림 만들기" });
    await tool(page, shape.which).getByRole("radio", { name: shape.name, exact: true }).check();
    await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
    const plain = await editCanvas(page, shape.which);
    expect(await download.getAttribute("href"), `${label} 편집 종이 = 저장 그림`).toBe(plain);

    // 사진을 넣고 꾸밈 부품 가운데로 옮긴다.
    await tool(page, shape.which).locator("[data-edit-photo-input]").setInputFiles(photo);
    const pic = part(page, shape.which, "pic1");
    await expect(pic).toBeFocused();
    const check = async (target) => {
      await moveOnto(page, shape.which, target);
      const withPhoto = await editCanvas(page, shape.which);
      expect(withPhoto, `${label} 사진이 그려짐`).not.toBe(plain);
      const all = await boxes(page, shape.which);
      const texts = all.filter((item) => !item.id.startsWith("pic") && !DECOR.has(item.id));
      const decor = all.filter((item) => DECOR.has(item.id));
      return compare(page, plain, withPhoto, all.find((item) => item.id === "pic1"), texts, decor, target === shape.text ? all.find((item) => item.id === target) : null);
    };
    const onDecor = await check(shape.decor);
    // ① 사진 자리 밖은 사진 없는 그림과 같다(꾸밈·글이 서로 겹친 차례가 바뀌지 않음).
    expect(onDecor.outsideDiff, `${label} 꾸밈 위 사진: 사진 자리 밖 화소`).toBe(0);
    // 시험이 헛돌지 않게: 사진이 꾸밈 부품을 실제로 덮었다.
    expect(onDecor.decorCovered, `${label} 사진이 덮은 꾸밈 화소`).toBeGreaterThan(5000);
    // ② 사진이 덮은 꾸밈 부품 자리(글 부품 밖)는 모두 사진 색이다(꾸밈이 사진 위에 오지 않음).
    expect(onDecor.hidden, `${label} 사진 위에 온 꾸밈 화소`).toBe(0);
    // ③ 사진을 글 부품 가운데로 옮기면 그 글이 사진 위에 남고, 사진 자리 밖은 그대로다.
    const onText = await check(shape.text);
    expect(onText.outsideDiff, `${label} 글 위 사진: 사진 자리 밖 화소`).toBe(0);
    expect(onText.aimInk, `${label} '${shape.text}' 글이 사진 위에 남음`).toBeGreaterThan(200);

    // ④ 저장 그림 = 편집 종이.
    await make.click();
    await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
    expect(await download.getAttribute("href"), `${label} 저장 그림 = 편집 종이`).toBe(await editCanvas(page, shape.which));
    // ⑤ 사진을 빼면 넣기 전과 바이트까지 같다.
    await pic.focus();
    await page.keyboard.press("Delete");
    await expect(part(page, shape.which, "pic1")).toHaveCount(0);
    expect(await editCanvas(page, shape.which), `${label} 사진을 빼면 넣기 전과 같음`).toBe(plain);
  }
  expect(apiCalls).toEqual([]);
  expect(violations).toEqual([]);
  assertNoErrors();
});
