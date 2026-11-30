// 홍보 종이 사진 넣기(대조표 13위 PR 4, 사용자 결정 2026-11-30 "11·13 추천대로" 결정 9): 거래 완료·대표 소개 편집 종이에 사진을 넣는다.
// ① '＋ 사진 넣기'(파일 고르기)·붙여넣기로 종이 한 장 3장까지, 20MB·종류·화소 수를 넘으면 까닭 한 줄. ② 넣기·빼기도 되돌리기 1단계, Delete는 사진만 뺀다,
// '처음 배치로'는 사진을 남기고 처음 자리로. ③ '얼굴·번호판 가리기'는 가린 그림으로 바꾸고 되돌리기로 풀리지 않는다. ④ 사진을 다 빼면 그림이 넣기 전과 바이트까지 같다.
// ⑤ 사진은 모양마다 따로 기억한다. 서버 요청·CSP 위반·콘솔 오류 0. 시험 사진은 화면 안 canvas로 만든 색 칸이다(실제 사진 아님).
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const NOW = new Date("2026-11-20T06:00:00Z");
const PAGE = "/admin/work/paper/";
const PRODUCTION_CSP = /^\s*Content-Security-Policy: (.+)$/mu.exec(readFileSync(new URL("../public/_headers", import.meta.url), "utf8"))[1];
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

// 시험 사진: 화면 안 canvas에 색 칸을 그려 PNG·JPEG 바이트로 받는다(가운데 흰 네모 = 가릴 곳).
async function photoFile(page, { name = "photo.png", width = 1600, height = 1200, color = "#1d6f42", type = "image/png" } = {}) {
  const base64 = await page.evaluate(([w, h, c, t]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = c;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(w * 0.35, h * 0.35, w * 0.3, h * 0.3);
    return canvas.toDataURL(t, 0.92).split(",")[1];
  }, [width, height, color, type]);
  return { name, mimeType: type, buffer: Buffer.from(base64, "base64") };
}
// 붙여넣기(Ctrl+V): 고른 손잡이에서 사진 파일을 담은 paste 이벤트를 보낸다.
async function pastePhoto(page, target, file) {
  await target.evaluate((el, [b64, type]) => {
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "clip.png", { type }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, [file.buffer.toString("base64"), file.mimeType]);
}

const tool = (page, which) => page.locator(which === "done" ? "[data-done-tool]" : "[data-intro-tool]");
const part = (page, which, id) => tool(page, which).locator(`[data-edit-part="${id}"]`);
const photoParts = (page, which) => tool(page, which).locator('[data-edit-part^="pic"]');
const box = (locator) => locator.evaluate((el) => {
  const paper = el.closest("[data-edit-paper]").querySelector("canvas").getBoundingClientRect();
  const own = el.getBoundingClientRect();
  const r = 1080 / paper.width;
  return { x: Math.round((own.left - paper.left) * r), y: Math.round((own.top - paper.top) * r), w: Math.round(own.width * r), h: Math.round(own.height * r) };
});
const editCanvas = (page, which) => tool(page, which).locator("[data-edit-canvas]").evaluate((el) => el.toDataURL("image/png"));

test("사진 넣기 1280px(거래 완료 '기본'): 파일·붙여넣기로 3장까지, 넘으면 까닭, 빼기·되돌리기·처음 배치로, 다 빼면 넣기 전과 바이트까지 같음, 서버 요청·CSP 0", async ({ page }) => {
  test.setTimeout(90_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  await page.getByLabel("단지 이름").fill("가상숲 행복단지");
  await page.getByLabel("전용면적(㎡)").fill("84.97");
  const make = page.getByRole("button", { name: "알림 그림 만들기" });
  const status = page.locator("[data-done-status]");
  const download = page.locator("[data-done-download]");
  const line = tool(page, "done").locator("[data-edit-sel]");
  const count = tool(page, "done").locator("[data-edit-photo-count]");
  const add = tool(page, "done").getByRole("button", { name: "＋ 사진 넣기" });
  const remove = tool(page, "done").getByRole("button", { name: "사진 빼기" });
  const maskButton = tool(page, "done").getByRole("button", { name: "얼굴·번호판 가리기" });
  const input = tool(page, "done").locator("[data-edit-photo-input]");
  const undo = tool(page, "done").getByRole("button", { name: "되돌리기", exact: true });
  const redo = tool(page, "done").getByRole("button", { name: "다시", exact: true });
  const reset = tool(page, "done").getByRole("button", { name: "처음 배치로" });

  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const plain = await download.getAttribute("href");
  await expect(count).toHaveText(/^넣은 사진 0\/3장/u);
  await expect(tool(page, "done").locator(".paper-edit__notice")).toHaveText("사람 얼굴·차 번호판·현관 호수가 보이면 가려 주세요. 손님 집 안 사진은 집주인 허락을 받은 것만 넣습니다.");
  await expect(add).toBeEnabled();
  await expect(remove).toBeDisabled();
  await expect(maskButton).toBeDisabled();
  await expect(input).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");

  // ① 파일 고르기: 1600×1200 사진은 종이 위 긴 변 360px(360×270)로, 종이 가운데에 들어온다. 고른 상태가 되고 만든 그림을 거둔다.
  await input.setInputFiles(await photoFile(page));
  await expect(photoParts(page, "done")).toHaveCount(1);
  const pic1 = part(page, "done", "pic1");
  await expect(pic1).toBeFocused();
  await expect(pic1).toHaveAttribute("aria-pressed", "true");
  await expect(line).toHaveText(/^고른 것: 사진 1 — .* · Delete 빼기$/u);
  await expect(count).toHaveText(/^넣은 사진 1\/3장/u);
  await expect(download).toBeHidden();
  await expect(status).toHaveText(/배치를 바꿨습니다/u);
  await expect(remove).toBeEnabled();
  await expect(maskButton).toBeEnabled();
  const first = await box(pic1);
  expect(first.w).toBeGreaterThanOrEqual(358);
  expect(first.w).toBeLessThanOrEqual(362);
  expect(Math.abs(first.h - 270)).toBeLessThanOrEqual(2);
  // 사진은 글 아래에 그린다: 손잡이 차례(= 그리는 차례)에서 사진이 먼저다.
  const order = await tool(page, "done").locator("[data-edit-part]").evaluateAll((list) => list.map((el) => el.dataset.editPart));
  expect(order[0]).toBe("pic1");
  // 보이는 종이에 사진이 그려졌다.
  expect(await editCanvas(page, "done")).not.toBe(plain);

  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  const withOne = await download.getAttribute("href");
  expect(withOne).not.toBe(plain);
  expect(await editCanvas(page, "done"), "보이는 편집 종이 = 저장 그림").toBe(withOne);

  // ② 여러 장 고르기·붙여넣기: 셋째까지 넣고 넷째는 까닭 한 줄. 꽉 차면 '＋ 사진 넣기'를 막는다.
  await input.setInputFiles([await photoFile(page, { name: "b.jpg", type: "image/jpeg", color: "#203a8f", width: 900, height: 1200 })]);
  await expect(photoParts(page, "done")).toHaveCount(2);
  await pastePhoto(page, part(page, "done", "pic2"), await photoFile(page, { color: "#8f2020", width: 1200, height: 1200 }));
  await expect(photoParts(page, "done")).toHaveCount(3);
  await expect(count).toHaveText(/^넣은 사진 3\/3장/u);
  await expect(add).toBeDisabled();
  const names = await photoParts(page, "done").evaluateAll((list) => list.map((el) => el.querySelector("[data-edit-name]").textContent));
  expect(names).toEqual(["사진 1", "사진 2", "사진 3"]);
  // 둘째·셋째는 40px씩 오른쪽 아래로 비켜 놓인다(겹쳐도 보이게). 넷째는 넣지 않는다.
  const middle = async (id) => { const b = await box(part(page, "done", id)); return [b.x + b.w / 2, b.y + b.h / 2]; };
  const [m2, m3] = [await middle("pic2"), await middle("pic3")];
  expect(Math.abs(m3[0] - m2[0] - 40)).toBeLessThanOrEqual(2);
  expect(Math.abs(m3[1] - m2[1] - 40)).toBeLessThanOrEqual(2);
  await pastePhoto(page, part(page, "done", "pic3"), await photoFile(page));
  await expect(line).toHaveText("사진은 종이 한 장에 3장까지 넣을 수 있습니다. 넣은 사진을 빼고 다시 넣어 주세요.");
  await expect(photoParts(page, "done")).toHaveCount(3);
  // 글만 붙여넣으면 아무것도 하지 않는다.
  await part(page, "done", "pic3").evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "글");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(photoParts(page, "done")).toHaveCount(3);

  // ③ Delete는 사진만 뺀다(글 부품은 그대로), 되돌리기로 같은 사진이 같은 자리에 돌아온다.
  await part(page, "done", "name").focus();
  await page.keyboard.press("Delete");
  await expect(part(page, "done", "name")).toHaveCount(1);
  const pic2Box = await box(part(page, "done", "pic2"));
  await part(page, "done", "pic2").focus();
  await page.keyboard.press("Delete");
  await expect(photoParts(page, "done")).toHaveCount(2);
  await expect(line).toHaveText("넣은 사진 하나를 뺐습니다. '되돌리기'로 다시 넣을 수 있습니다.");
  await expect(add).toBeFocused();
  // 이름은 넣은 차례로 다시 붙는다(pic3이 '사진 2').
  await expect(part(page, "done", "pic3").locator("[data-edit-name]")).toHaveText("사진 2");
  await undo.click();
  await expect(photoParts(page, "done")).toHaveCount(3);
  expect(await box(part(page, "done", "pic2"))).toEqual(pic2Box);
  await redo.click();
  await expect(photoParts(page, "done")).toHaveCount(2);
  await undo.click();
  await expect(photoParts(page, "done")).toHaveCount(3);

  // ④ 사진·글을 옮긴 뒤 '처음 배치로': 글은 처음 자리, 사진은 남기고 넣었을 때의 자리로.
  await part(page, "done", "pic1").focus();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("+");
  const moved = await box(part(page, "done", "pic1"));
  expect(moved.x).toBe(first.x - 150);
  expect(moved.w).toBeGreaterThan(first.w);
  const nameFirst = await box(part(page, "done", "name"));
  await part(page, "done", "name").focus();
  await page.keyboard.press("ArrowDown");
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(photoParts(page, "done")).toHaveCount(3);
  expect(await box(part(page, "done", "pic1"))).toEqual(first);
  expect(await box(part(page, "done", "name"))).toEqual(nameFirst);
  await expect(reset).toBeDisabled();

  // ⑤ 마지막 검사: 사진이 명시사항 띠에 닿을 만큼 내려가지 않는다(끝에서 멈추고 까닭 한 줄).
  await part(page, "done", "pic1").focus();
  for (let i = 0; i < 30; i += 1) await page.keyboard.press("Shift+ArrowDown");
  await expect(line).toHaveText(/더 옮길 수 없습니다/u);
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);

  // ⑥ 사진을 다 빼면 그림이 넣기 전과 바이트까지 같다.
  for (const id of ["pic1", "pic2", "pic3"]) {
    await part(page, "done", id).focus();
    await page.keyboard.press("Delete");
  }
  await expect(photoParts(page, "done")).toHaveCount(0);
  await expect(count).toHaveText(/^넣은 사진 0\/3장/u);
  await make.click();
  await expect(status).toHaveText(/^✓ 그림을 만들었습니다/u);
  expect(await download.getAttribute("href"), "사진을 다 뺀 그림 = 넣기 전 그림").toBe(plain);
  expect(await editCanvas(page, "done")).toBe(plain);

  // 주소·브라우저 저장소에 아무것도 남기지 않는다.
  expect(new URL(page.url()).search).toBe("");
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(apiCalls).toEqual([]);
  expect(violations).toEqual([]);
  assertNoErrors();
});

test("사진 넣기 까닭: 20MB 넘는 파일·JPEG·PNG·WebP가 아닌 파일·5,000만 화소 넘는 파일은 넣지 않음", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const { apiCalls } = await setup(page, 1280);
  await page.goto(PAGE);
  await page.getByLabel("단지 이름").fill("가상숲 행복단지");
  await page.getByLabel("전용면적(㎡)").fill("84.97");
  await page.getByRole("button", { name: "알림 그림 만들기" }).click();
  await expect(page.locator("[data-done-status]")).toHaveText(/^✓ 그림을 만들었습니다/u);
  const input = tool(page, "done").locator("[data-edit-photo-input]");
  const line = tool(page, "done").locator("[data-edit-sel]");

  const big = Buffer.alloc(20 * 1024 * 1024 + 1);
  big.set([0xff, 0xd8, 0xff]);
  await input.setInputFiles({ name: "big.jpg", mimeType: "image/jpeg", buffer: big });
  await expect(line).toHaveText("사진 파일이 20MB를 넘어 넣지 않았습니다.");
  await input.setInputFiles({ name: "a.gif", mimeType: "image/png", buffer: Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00", "binary") });
  await expect(line).toHaveText("JPEG·PNG·WebP 사진만 넣을 수 있습니다.");
  // 머리말에 10000 × 5001 화소라고 적힌 PNG(풀기 전에 막아 디코드하지 않음).
  const header = Buffer.alloc(64);
  header.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  header.writeUInt32BE(10000, 16);
  header.writeUInt32BE(5001, 20);
  await input.setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: header });
  await expect(line).toHaveText("사진이 너무 커서(5,000만 화소 넘음) 넣지 않았습니다.");
  // 꼴은 PNG인데 풀 수 없는 파일.
  const broken = Buffer.from(header);
  broken.writeUInt32BE(10, 16);
  broken.writeUInt32BE(10, 20);
  await input.setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: broken });
  await expect(line).toHaveText("사진을 읽지 못했습니다. 다른 사진으로 해 주세요.");
  await expect(photoParts(page, "done")).toHaveCount(0);
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});

test("얼굴·번호판 가리기: 고른 사진에 네모를 그려 모자이크한 그림으로 바꾸고, 되돌리기로 풀리지 않음", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  await page.getByLabel("단지 이름").fill("가상숲 행복단지");
  await page.getByLabel("전용면적(㎡)").fill("84.97");
  await page.getByRole("button", { name: "알림 그림 만들기" }).click();
  await expect(page.locator("[data-done-status]")).toHaveText(/^✓ 그림을 만들었습니다/u);
  await tool(page, "done").locator("[data-edit-photo-input]").setInputFiles(await photoFile(page));
  const pic1 = part(page, "done", "pic1");
  await expect(pic1).toBeFocused();
  // 종이 위 사진 자리의 그림만 견준다(글이 사진 위에 그려져 있어도 같은 자리끼리 비교).
  const at = await box(pic1);
  const area = () => tool(page, "done").locator("[data-edit-canvas]").evaluate((el, [x, y, w, h]) => [...el.getContext("2d").getImageData(x, y, w, h).data].join(), [at.x, at.y, at.w, at.h]);
  const unmasked = await area();
  const undo = tool(page, "done").getByRole("button", { name: "되돌리기", exact: true });
  await expect(undo).toBeEnabled();

  await tool(page, "done").getByRole("button", { name: "얼굴·번호판 가리기" }).click();
  const dialog = tool(page, "done").locator("[data-edit-mask]");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "얼굴·번호판 가리기" })).toBeVisible();
  const apply = dialog.getByRole("button", { name: "가린 사진으로 바꾸기" });
  await expect(apply).toBeDisabled();
  const stage = dialog.locator("[data-edit-mask-canvas]");
  await expect(stage).toBeVisible();
  // 흰 네모와 그 둘레를 덮는 네모를 그린다(사진의 30% ~ 70%).
  const r = await stage.boundingBox();
  await page.mouse.move(r.x + r.width * 0.3, r.y + r.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * 0.7, r.y + r.height * 0.7, { steps: 6 });
  await page.mouse.up();
  await expect(dialog.locator("[data-edit-mask-count]")).toHaveText("1곳 가림");
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(dialog).toBeHidden();
  await expect(tool(page, "done").locator("[data-edit-sel]")).toHaveText("'사진 1'의 1곳을 가렸습니다. 가린 것은 '되돌리기'로 풀 수 없습니다.");
  await expect(pic1).toBeFocused();
  // 흰 네모 가장자리가 모자이크로 흰색·녹색이 섞여 사진 자리 그림이 바뀐다.
  const after = await area();
  expect(after).not.toBe(unmasked);
  // 되돌리기는 사진 넣기 단계를 되돌린다(가린 그림이 다시 '안 가린' 그림이 되는 단계는 없음). 다시 하면 가린 그림 그대로 돌아온다.
  await undo.click();
  await expect(photoParts(page, "done")).toHaveCount(0);
  await tool(page, "done").getByRole("button", { name: "다시", exact: true }).click();
  await expect(photoParts(page, "done")).toHaveCount(1);
  expect(await area()).toBe(after);

  // 그만두기는 바꾸지 않는다.
  await part(page, "done", "pic1").click();
  await tool(page, "done").getByRole("button", { name: "얼굴·번호판 가리기" }).click();
  await expect(dialog.locator("[data-edit-mask-canvas]")).toBeVisible();
  await dialog.getByRole("button", { name: "그만두기" }).click();
  await expect(dialog).toBeHidden();
  expect(await area()).toBe(after);
  expect(apiCalls).toEqual([]);
  expect(violations).toEqual([]);
  assertNoErrors();
});

test("사진 넣기 390px(대표 소개): 휴대폰 단추로 사진 크기·자리 바꾸기, 모양마다 사진을 따로 기억, 가로 넘침 없음", async ({ page }) => {
  test.setTimeout(90_000);
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 390);
  await page.goto(PAGE);
  const introMake = page.getByRole("button", { name: "소개 그림 만들기" });
  const introStatus = page.locator("[data-intro-status]");
  await introMake.click();
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  const plain = await page.locator("[data-intro-download]").getAttribute("href");
  const input = tool(page, "intro").locator("[data-edit-photo-input]");
  await input.setInputFiles(await photoFile(page, { width: 1200, height: 1600 }));
  const pic1 = part(page, "intro", "pic1");
  await expect(pic1).toBeFocused();
  // 대표 소개의 '대표 사진' 부품(photo)은 그대로 있다.
  await expect(part(page, "intro", "photo")).toHaveCount(1);
  const first = await box(pic1);
  expect(Math.abs(first.h - 360)).toBeLessThanOrEqual(3);
  const pad = tool(page, "intro").locator(".paper-edit__pad");
  await expect(pad).toBeVisible();
  await pad.getByRole("button", { name: "크게" }).click();
  await pad.getByRole("button", { name: "◀ 왼쪽" }).click();
  const after = await box(pic1);
  expect(after.w).toBeGreaterThan(first.w);
  expect(after.x).toBe(first.x - 10);
  // 작게는 처음의 40%에서 멈춘다.
  for (let i = 0; i < 30; i += 1) await pad.getByRole("button", { name: "작게" }).click();
  await expect(tool(page, "intro").locator("[data-edit-sel]")).toHaveText("'사진 1' 부품은 더 줄일 수 없습니다(처음 크기의 40%까지).");
  expect((await box(pic1)).h).toBeGreaterThanOrEqual(142);
  expect(await overflowOf(page)).toBe(0);
  if (SHOT_DIR) {
    await pad.getByRole("button", { name: "크게" }).click();
    await page.locator("[data-intro-preview]").screenshot({ path: `${SHOT_DIR}/paper-photo-intro-390.png`, style: ".skip-link { visibility: hidden; }" });
  }

  // 다른 모양으로 바꾸면 그 모양에는 사진이 없고, 돌아오면 넣은 사진이 그대로 있다.
  await tool(page, "intro").getByRole("radio", { name: "초록 카드", exact: true }).check();
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  await expect(photoParts(page, "intro")).toHaveCount(0);
  await expect(tool(page, "intro").locator("[data-edit-photo-count]")).toHaveText(/^넣은 사진 0\/3장/u);
  await tool(page, "intro").getByRole("radio", { name: "흰 종이", exact: true }).check();
  await expect(introStatus).toHaveText(/^✓ 그림을 만들었습니다/u);
  await expect(photoParts(page, "intro")).toHaveCount(1);
  const withPhoto = await page.locator("[data-intro-download]").getAttribute("href");
  expect(withPhoto).not.toBe(plain);
  expect(await editCanvas(page, "intro")).toBe(withPhoto);
  expect(await overflowOf(page)).toBe(0);
  expect(apiCalls).toEqual([]);
  expect(violations).toEqual([]);
  assertNoErrors();
});

test("사진 넣기 화면 1280px 그림(거래 완료 초록 카드, 사진 2장)", async ({ page }) => {
  test.skip(!SHOT_DIR, "SHOT_DIR이 있을 때만 그림을 찍는다");
  const { apiCalls } = await setup(page, 1280);
  await page.goto(PAGE);
  await page.getByLabel("단지 이름").fill("가상숲 행복단지");
  await page.getByLabel("전용면적(㎡)").fill("84.97");
  await tool(page, "done").getByRole("radio", { name: "초록 카드", exact: true }).check();
  await page.getByRole("button", { name: "알림 그림 만들기" }).click();
  await expect(page.locator("[data-done-status]")).toHaveText(/^✓ 그림을 만들었습니다/u);
  const input = tool(page, "done").locator("[data-edit-photo-input]");
  await input.setInputFiles([await photoFile(page), await photoFile(page, { name: "b.png", color: "#203a8f", width: 1200, height: 900 })]);
  await expect(photoParts(page, "done")).toHaveCount(2);
  await page.locator("[data-done-tool]").screenshot({ path: `${SHOT_DIR}/paper-photo-done-1280.png`, style: ".skip-link { visibility: hidden; }" });
  expect(apiCalls).toEqual([]);
});
