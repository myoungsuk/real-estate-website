// 메모 사진 화면(중개날개 대조표 11위 PR 5, 설계서 6.18절 '메모 사진 화면', 테스트 체크리스트 T2-241 ~ T2-245)을 진짜 업무 API(메모리 DB·메모리 R2)에 이어 본다.
// 사용자 답(대장 질문 도구, 2026-11-30 17:58 무렵): 저장 방식 "저장 규칙 그대로" — 블록에 적는 것은 '메모 저장' 단추로만, 블록에 없는 사진은 '이 메모' 칸에 n장.
// 메모·사진은 모두 지어낸 값이다(사진은 화면에서 그린 단색 그림). 원격 D1·R2·외부 요청은 없다.
import { expect, test } from "@playwright/test";
import { setupRealWorkApi } from "./support/real-work-api.mjs";

const NOW = new Date("2026-11-30T03:00:00Z"); // 한국 2026-11-30(월) 12:00
const AT = "2026-11-29T05:10:00.000Z";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOTE = id(61);
const PHOTO = id(81);
const GO = "신분증·주민번호 없음 확인, 올리기";
const editHref = (noteId) => (noteId ? `/admin/work/notes/edit/?id=${noteId}` : "/admin/work/notes/edit/");

function collectErrors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/u.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return () => expect(errors, "브라우저 콘솔 오류가 없어야 합니다").toEqual([]);
}
const overflowOf = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const writes = (api) => api.calls.filter((call) => !call.startsWith("GET"));
const noteRow = (api, noteId) => api.rows("SELECT blocks_json, version FROM notes WHERE id = ?", noteId)[0];
const noteFiles = (api, noteId) => api.rows("SELECT id FROM files WHERE note_id = ? ORDER BY created_at, id", noteId).map((row) => row.id);

// 화면 캔버스로 지어낸 단색 그림을 만든다(사진 원본 정보 없음).
async function drawnImage(page, type = "image/png", width = 640, height = 480) {
  const base64 = await page.evaluate(([w, h, t]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#1d6f42";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(w * 0.3, h * 0.3, w * 0.4, h * 0.4);
    return canvas.toDataURL(t, 0.9).split(",")[1];
  }, [width, height, type]);
  return Buffer.from(base64, "base64");
}

function seedNote(api, blocks = [{ type: "heading", text: "가상숲1단지 집 본 것" }, { type: "text", text: "거실 넓음" }]) {
  const body = blocks.map((block) => (block.type === "heading" ? `■ ${block.text}` : block.text ?? "")).join("\n");
  api.run("INSERT INTO notes (id, body, created_at, updated_at, title, blocks_json) VALUES (?, ?, ?, ?, ?, ?)", NOTE, body, AT, AT, "가상 집 본 것", JSON.stringify(blocks));
}
// 이미 올려 둔 메모 사진 한 장(원본은 R2에 없음, 미리보기 사본만 둠).
function seedPhoto(api, thumb) {
  const key = `work/notes/${NOTE}/${PHOTO}.jpg`;
  api.run("INSERT INTO files (id, r2_key, kind, mime_type, byte_size, sha256_hex, note_id, created_at) VALUES (?, ?, 'property_photo', 'image/jpeg', ?, ?, ?, ?)",
    PHOTO, key, 1000, "a".repeat(64), NOTE, AT);
  api.r2.objects.set(`${key}.thumb`, { bytes: new Uint8Array(thumb), httpMetadata: { contentType: "image/jpeg" }, customMetadata: {} });
}

async function start(page, { width = 390, notePhotos = true, files = true, seed } = {}) {
  await page.clock.install({ time: NOW });
  await page.setViewportSize({ width, height: 900 });
  const assertNoErrors = collectErrors(page);
  const api = await setupRealWorkApi(page, { now: NOW, files: files ? { notePhotos } : undefined });
  if (seed) await seed(api);
  return { api, assertNoErrors };
}

for (const width of [360, 390, 1280]) {
  test(`T2-241 ${width}px: '사진' 도구로 고른 블록 아래 사진 블록을 넣고, 고른 그림을 확인한 뒤 올리면 블록에 들어가며 '메모 저장'으로 fileIds가 남는다(가로 넘침 없음)`, async ({ page }) => {
    const { api, assertNoErrors } = await start(page, { width, seed: seedNote });
    await page.goto(editHref(NOTE));
    await expect(page.locator("[data-ne-blocks] .ne-b")).toHaveCount(2);
    const tool = page.locator("[data-ne-tool=photo]");
    await expect(tool).toBeVisible();
    await page.getByRole("group", { name: "1번째 블록: 소제목" }).getByRole("textbox", { name: "소제목" }).click();
    await tool.click();
    const block = page.getByRole("group", { name: "2번째 블록: 사진" });
    await expect(block).toBeVisible();
    await expect(block.locator(".ne-photo__n")).toHaveText("사진 0 / 6장");
    await expect(block.getByRole("button", { name: "바로 찍기" })).toBeVisible();
    const image = await drawnImage(page);
    const chooser = page.waitForEvent("filechooser");
    await block.getByRole("button", { name: "사진첩에서 고르기" }).click();
    await (await chooser).setFiles({ name: "a.png", mimeType: "image/png", buffer: image });
    const confirm = block.getByRole("group", { name: "올릴 사진 확인" });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText("신분증·주민등록증·주민번호가 보이는 서류는 올리지 마세요.");
    await expect(confirm.getByRole("button", { name: GO })).toBeFocused();
    expect(writes(api), "고르기만 하면 올리지 않음").toEqual([]);
    // 올리지 않은 사진이 있으면 저장을 막는다
    await page.getByRole("button", { name: "메모 저장" }).click();
    await expect(page.locator("[data-ne-save-status]")).toContainText("올리지 않은 사진");
    expect(writes(api)).toEqual([]);
    expect(await overflowOf(page), "확인 칸이 열린 상태").toBe(0);
    await confirm.getByRole("button", { name: GO }).click();
    await expect(block.locator(".ne-photo__n")).toHaveText("사진 1 / 6장");
    await expect(block.locator(".ne-photo__msg")).toContainText("'메모 저장'을 눌러야 블록에 남습니다.");
    const [uploaded] = noteFiles(api, NOTE);
    expect(uploaded, "사진은 올리기 단추로 바로 서버에 들어감").toBeTruthy();
    expect(writes(api)).toEqual(["POST /files", `PUT /files/${uploaded}/thumb`]);
    expect(JSON.parse(noteRow(api, NOTE).blocks_json).some((item) => item.type === "photo"), "블록은 아직 저장 전").toBe(false);
    await expect(block.locator(`[data-ne-photo="${uploaded}"] img`)).toHaveAttribute("src", `/api/admin/v1/work/files/${uploaded}/thumb`);
    expect(api.calls.some((call) => call.endsWith("/content")), "칸 그림은 미리보기만 받음").toBe(false);
    expect(await overflowOf(page), "사진이 들어간 상태").toBe(0);
    await page.getByRole("button", { name: "메모 저장" }).click();
    await expect(page.locator("[data-ne-save-status]")).toContainText("저장했습니다");
    const saved = JSON.parse(noteRow(api, NOTE).blocks_json);
    expect(saved.map((item) => item.type)).toEqual(["heading", "photo", "text"]);
    expect(saved[1].fileIds).toEqual([uploaded]);
    // 크게 보기만 원본을 받는다
    await block.getByRole("button", { name: /사진 크게 보기/u }).click();
    await expect(page.getByRole("dialog", { name: "사진 크게 보기" })).toBeVisible();
    await expect.poll(() => api.calls.includes(`GET /files/${uploaded}/content`)).toBe(true);
    assertNoErrors();
  });
}

test("T2-242 메모 사진이 꺼져 있으면 '사진' 도구가 없고, 켜져 있어도 저장하지 않은 새 메모는 '먼저 저장' 안내만 보인다", async ({ page }) => {
  const off = await start(page, { notePhotos: false, seed: seedNote });
  await page.goto(editHref(NOTE));
  await expect(page.locator("[data-ne-blocks] .ne-b")).toHaveCount(2);
  await expect(page.locator("[data-ne-tool=photo]")).toBeHidden();
  await expect(page.locator("[data-ne-tool=text]")).toBeVisible();
  off.assertNoErrors();

  const fresh = await page.context().newPage();
  const on = await start(fresh, {});
  await fresh.goto(editHref(null));
  await expect(fresh.locator("[data-ne-tool=photo]")).toBeVisible();
  await fresh.locator("[data-ne-tool=photo]").click();
  const block = fresh.getByRole("group", { name: /번째 블록: 사진/u });
  await expect(block.locator(".ne-hint")).toContainText("메모를 저장한 뒤");
  await expect(block.getByRole("button", { name: "사진첩에서 고르기" })).toHaveCount(0);
  expect(writes(on.api)).toEqual([]);
  on.assertNoErrors();
});

test("T2-243 '블록에서 빼기'는 '이 메모' 칸 '블록에 넣지 않은 사진'으로 옮기고 '블록에 넣기'로 되돌리며, '지우기'는 한 번 더 물은 뒤 휴지통으로 옮긴다", async ({ page }) => {
  const thumb = await drawnImage(page, "image/jpeg", 240, 240);
  const { api, assertNoErrors } = await start(page, {
    seed: (target) => {
      seedNote(target, [{ type: "text", text: "거실 넓음" }, { type: "photo", fileIds: [PHOTO], caption: "가상 거실" }]);
      seedPhoto(target, thumb);
    },
  });
  await page.goto(editHref(NOTE));
  const block = page.getByRole("group", { name: "2번째 블록: 사진" });
  await expect(block.locator(".ne-photo__n")).toHaveText("사진 1 / 6장");
  await expect(block.getByRole("textbox", { name: "사진 설명" })).toHaveValue("가상 거실");
  const side = page.locator("[data-ne-photo-side]");
  await expect(side, "처음 열 때 블록에 든 사진은 '블록에 넣지 않은 사진'에 없음").toBeHidden();
  await block.getByRole("button", { name: "블록에서 빼기" }).click();
  await expect(block.locator(".ne-photo__n")).toHaveText("사진 0 / 6장");
  await expect(side).toBeVisible();
  await expect(side.getByRole("heading", { name: "블록에 넣지 않은 사진 1장" })).toBeVisible();
  await expect(page.locator("[data-ne-save-status]")).toHaveText("고친 내용이 있습니다");
  // 사진 블록을 고른 채 '블록에 넣기' → 그 블록 끝으로
  await block.getByRole("textbox", { name: "사진 설명" }).click();
  await side.getByRole("button", { name: "블록에 넣기" }).click();
  await expect(block.locator(".ne-photo__n")).toHaveText("사진 1 / 6장");
  await expect(side).toBeHidden();
  // 지우기: 묻고 → 휴지통
  await block.getByRole("button", { name: "지우기" }).click();
  await expect(block.getByText("이 사진을 지울까요?")).toBeVisible();
  expect(writes(api)).toEqual([]);
  await block.getByRole("button", { name: "지우기" }).click();
  await expect(block.locator(".ne-photo__msg")).toContainText("휴지통");
  await expect(block.locator(".ne-photo__n")).toHaveText("사진 0 / 6장");
  expect(writes(api)).toEqual([`DELETE /files/${PHOTO}`]);
  expect(noteFiles(api, NOTE)).toEqual([]);
  expect(api.rows("SELECT count(*) AS n FROM trash_rows WHERE table_name = 'files'")[0].n).toBe(1);
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.locator("[data-ne-save-status]")).toContainText("저장했습니다");
  expect(JSON.parse(noteRow(api, NOTE).blocks_json)[1].fileIds).toEqual([]);
  assertNoErrors();
});

test("T2-244 다른 화면에서 지운 사진이 블록에 남은 채 저장하면(400 blocks) 메모를 다시 읽어 그 사진만 빼고, 다시 누르면 저장된다", async ({ page }) => {
  const thumb = await drawnImage(page, "image/jpeg", 240, 240);
  const { api, assertNoErrors } = await start(page, {
    seed: (target) => {
      seedNote(target, [{ type: "text", text: "거실 넓음" }, { type: "photo", fileIds: [PHOTO], caption: "" }]);
      seedPhoto(target, thumb);
    },
  });
  await page.goto(editHref(NOTE));
  await expect(page.getByRole("group", { name: "2번째 블록: 사진" }).locator(".ne-photo__n")).toHaveText("사진 1 / 6장");
  // 다른 화면에서 지움(지어낸 상황: 행을 바로 지움)
  api.run("DELETE FROM files WHERE id = ?", PHOTO);
  await page.getByRole("group", { name: "1번째 블록: 글" }).getByRole("textbox", { name: "글" }).fill("거실 넓음, 남향");
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.locator("[data-ne-save-status]")).toHaveText("다른 화면에서 지운 사진 1장을 블록에서 뺐습니다. '메모 저장'을 다시 눌러 주세요.");
  await expect(page.getByRole("group", { name: "2번째 블록: 사진" }).locator(".ne-photo__n")).toHaveText("사진 0 / 6장");
  await expect(page.getByRole("group", { name: "1번째 블록: 글" }).getByRole("textbox", { name: "글" }), "블록 글은 그대로").toHaveValue("거실 넓음, 남향");
  expect(JSON.parse(noteRow(api, NOTE).blocks_json)[0].text, "첫 저장은 막힘").toBe("거실 넓음");
  await page.getByRole("button", { name: "메모 저장" }).click();
  // 사진·설명이 모두 빈 사진 블록은 다른 빈 블록처럼 빼고 저장한다
  await expect(page.locator("[data-ne-save-status]")).toContainText("빈 블록 1개는 빼고 저장했습니다.");
  const saved = JSON.parse(noteRow(api, NOTE).blocks_json);
  expect(saved).toEqual([{ type: "text", text: "거실 넓음, 남향" }]);
  assertNoErrors();
});

test("T2-245 메모 창고 카드는 사진 메모에 미리보기 사본(/thumb) 64px 그림만 싣고 원본(/content)은 받지 않는다", async ({ page }) => {
  const thumb = await drawnImage(page, "image/jpeg", 240, 240);
  const { api, assertNoErrors } = await start(page, {
    width: 360,
    seed: (target) => {
      seedNote(target, [{ type: "text", text: "거실 넓음" }, { type: "photo", fileIds: [PHOTO], caption: "" }]);
      seedPhoto(target, thumb);
    },
  });
  await page.goto("/admin/work/notes/");
  const card = page.locator("[data-nt-list] > .nt-card").filter({ hasText: "가상 집 본 것" });
  const cover = card.locator("img.nt-card__cover");
  await expect(cover).toHaveAttribute("src", `/api/admin/v1/work/files/${PHOTO}/thumb`);
  await expect.poll(() => cover.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
  const box = await cover.boundingBox();
  expect(Math.round(box.width)).toBe(64);
  expect(api.calls).toContain(`GET /files/${PHOTO}/thumb`);
  expect(api.calls.some((call) => call.endsWith("/content")), "목록은 원본을 받지 않음").toBe(false);
  expect(await overflowOf(page)).toBe(0);
  assertNoErrors();
});
