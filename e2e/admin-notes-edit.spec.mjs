// 메모 한 장 편집 화면(중개날개 대조표 11위 PR 4, 설계서 6.18절 '편집 화면', 테스트 체크리스트 T2-226 ~ T2-230)을 진짜 업무 API(메모리 DB)에 이어 본다.
// 사용자 답 2026-11-30 15:27:11: '메모 지우기'·'손님에게 옮기기' 둘 다 넣음, 새 블록은 고른 블록 바로 아래, 화면 모양 "이대로".
// 메모·손님·폴더 이름은 모두 지어낸 값이다. 원격 D1·외부 요청은 없다.
import { expect, test } from "@playwright/test";
import { setupRealWorkApi } from "./support/real-work-api.mjs";

const NOW = new Date("2026-11-30T03:00:00Z"); // 한국 2026-11-30(월) 12:00
const AT = "2026-11-29T05:10:00.000Z";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BLOCK_NOTE = id(51);
const PLAIN_NOTE = id(52);
const CUSTOMER_NOTE = id(53);
const CUSTOMER = id(1);
const FOLDER = id(70);
const BLOCKS = [
  { type: "heading", text: "가상숲1단지 84㎡ 집 본 것" },
  { type: "text", text: "거실 넓음, 주방 수납 많음" },
  { type: "check", items: [{ text: "남향 확인", done: true }, { text: "누수 흔적", done: false }] },
  { type: "table", header: true, rows: [["항목", "값"], ["층", "중간층"]] },
  { type: "callout", tone: "bad", text: "잔금일 다시 확인" },
  { type: "divider" },
];
const BODY = "■ 가상숲1단지 84㎡ 집 본 것\n거실 넓음, 주방 수납 많음\n☑ 남향 확인\n☐ 누수 흔적\n항목 · 값\n층 · 중간층\n[!] 잔금일 다시 확인\n———";
const editHref = (noteId, from) => `/admin/work/notes/edit/?id=${noteId}${from ? `&from=${from}` : ""}`;

function collectErrors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/u.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return () => expect(errors, "브라우저 콘솔 오류가 없어야 합니다").toEqual([]);
}
const overflowOf = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function seed(api) {
  api.run("INSERT INTO note_folders (id, name, sort_order, created_at, updated_at) VALUES (?, ?, 0, ?, ?)", FOLDER, "집 본 리스트", AT, AT);
  api.run("INSERT INTO customers (id, display_name, needs, created_at, updated_at) VALUES (?, ?, ?, ?, ?)", CUSTOMER, "가상 손님 가", "가상 84㎡ 매수", AT, AT);
  api.run("INSERT INTO notes (id, body, created_at, updated_at, title, blocks_json, folder_id, tags) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    BLOCK_NOTE, BODY, AT, AT, "가상 집 본 것", JSON.stringify(BLOCKS), FOLDER, JSON.stringify(["매매", "84㎡"]));
  api.run("INSERT INTO notes (id, body, created_at, updated_at) VALUES (?, ?, ?, ?)", PLAIN_NOTE, "오후 3시 통화.\n대출 한도 다시 알려 주기로.", AT, AT);
  api.run("INSERT INTO notes (id, customer_id, body, created_at, updated_at, blocks_json) VALUES (?, ?, ?, ?, ?, ?)",
    CUSTOMER_NOTE, CUSTOMER, "■ A집\n☐ 관리비 고지서 받기", AT, AT, JSON.stringify([{ type: "heading", text: "A집" }, { type: "check", items: [{ text: "관리비 고지서 받기", done: false }] }]));
}
const noteRow = (api, noteId) => api.rows("SELECT body, title, blocks_json, folder_id, starred, tags, customer_id, version FROM notes WHERE id = ?", noteId)[0];
const writes = (api) => api.calls.filter((call) => !call.startsWith("GET"));

async function start(page, path, width = 390) {
  await page.clock.install({ time: NOW });
  await page.setViewportSize({ width, height: 900 });
  const assertNoErrors = collectErrors(page);
  const api = await setupRealWorkApi(page, { now: NOW });
  seed(api);
  await page.goto(path);
  return { api, assertNoErrors };
}

for (const width of [360, 390, 1280]) {
  test(`T2-226 ${width}px: 블록 메모를 블록 그대로 열고 가로 넘침이 없으며, 저장 줄과 '이 메모' 칸이 보인다`, async ({ page }) => {
    const { api, assertNoErrors } = await start(page, editHref(BLOCK_NOTE), width);
    const blocks = page.locator("[data-ne-blocks] .ne-b");
    await expect(blocks).toHaveCount(6);
    await expect(page.locator("[data-ne-title]")).toHaveValue("가상 집 본 것");
    await expect(page.locator("[data-ne-folder]")).toHaveValue(FOLDER);
    await expect(page.locator("[data-ne-tags]")).toHaveValue("#매매 #84㎡");
    await expect(page.getByRole("group", { name: "1번째 블록: 소제목" }).getByRole("textbox", { name: "소제목" })).toHaveValue("가상숲1단지 84㎡ 집 본 것");
    await expect(page.getByRole("group", { name: "3번째 블록: 체크" }).getByRole("checkbox", { name: "항목 1 끝냄" })).toBeChecked();
    await expect(page.getByRole("group", { name: "4번째 블록: 표" }).getByRole("textbox", { name: "2줄 2칸" })).toHaveValue("중간층");
    await expect(page.getByRole("group", { name: "5번째 블록: 강조 상자" }).getByRole("combobox", { name: "강조 상자 종류" })).toHaveValue("bad");
    await expect(page.locator("[data-ne-converted]")).toBeHidden();
    await expect(page.locator("[data-ne-length]")).toHaveText(`${BODY.length} / 20,000자`);
    await expect(page.locator("[data-ne-count]")).toHaveText("6 / 200개");
    await expect(page.getByRole("button", { name: "메모 저장" })).toBeVisible();
    await expect(page.getByRole("button", { name: "손님에게 옮기기" })).toBeVisible();
    await expect(page.getByRole("button", { name: "메모 지우기" })).toBeVisible();
    await expect(page.locator("[data-ne-back]")).toHaveAttribute("href", "/admin/work/notes/");
    // 고른 블록이 없으면 단추 줄은 숨는다. 누르면 그 블록에만 보인다.
    await expect(page.getByRole("button", { name: "블록 빼기" })).toHaveCount(0);
    await expect(page.locator(".ne-b.is-selected")).toHaveCount(0);
    await page.getByRole("group", { name: "2번째 블록: 글" }).getByRole("textbox", { name: "글" }).click();
    await expect(page.locator(".ne-b.is-selected")).toHaveAttribute("data-index", "1");
    await expect(page.locator(".ne-b.is-selected").getByRole("button", { name: "블록 빼기" })).toBeVisible();
    expect(await overflowOf(page)).toBe(0);
    if (width >= 1221) {
      const main = await page.locator(".ne-edit__main").boundingBox();
      const side = await page.locator(".ne-side").boundingBox();
      expect(side.x, "넓은 화면은 '이 메모' 칸이 오른쪽").toBeGreaterThan(main.x + main.width - 1);
    } else {
      // 979px 이하는 저장 줄이 아래 탭 위에 붙어 있다
      const bar = await page.locator(".ne-savebar").boundingBox();
      expect(bar.y + bar.height).toBeLessThanOrEqual(900);
    }
    expect(writes(api), "열기만 하면 쓰지 않음").toEqual([]);
    expect(api.calls).toContain(`GET /notes/${BLOCK_NOTE}`);
    assertNoErrors();
  });
}

test("T2-227 새 블록은 고른 블록 바로 아래, 체크 Enter·위아래 옮기기·빼기·되돌리기, 저장은 빈 블록을 빼고 서버 읽기 글과 같다", async ({ page }) => {
  const { api, assertNoErrors } = await start(page, editHref(BLOCK_NOTE));
  await page.getByRole("group", { name: "1번째 블록: 소제목" }).getByRole("textbox", { name: "소제목" }).click();
  await page.locator("[data-ne-tool=check]").click();
  const check = page.getByRole("group", { name: "2번째 블록: 체크" });
  await expect(check.getByRole("textbox", { name: "항목 1" })).toBeFocused();
  await check.getByRole("textbox", { name: "항목 1" }).fill("관리비 고지서 받기");
  await check.getByRole("textbox", { name: "항목 1" }).press("Enter");
  await expect(check.getByRole("textbox", { name: "항목 2" })).toBeFocused();
  await check.getByRole("textbox", { name: "항목 2" }).fill("등기부 떼기");
  await check.getByRole("checkbox", { name: "항목 2 끝냄" }).check();
  await expect(page.locator("[data-ne-save-status]")).toHaveText("고친 내용이 있습니다");
  // 빈 항목에서 지우기 키 → 항목 빠짐
  await check.getByRole("textbox", { name: "항목 2" }).press("Enter");
  await expect(check.getByRole("textbox", { name: "항목 3" })).toBeFocused();
  await check.getByRole("textbox", { name: "항목 3" }).press("Backspace");
  await expect(check.getByRole("textbox")).toHaveCount(2);
  // 아래로 → 3번째, 위로 → 2번째
  await check.getByRole("button", { name: "↓ 아래로" }).click();
  await expect(page.getByRole("group", { name: "3번째 블록: 체크" })).toBeVisible();
  await page.getByRole("group", { name: "3번째 블록: 체크" }).getByRole("button", { name: "↑ 위로" }).click();
  await expect(page.getByRole("group", { name: "2번째 블록: 체크" })).toBeVisible();
  // 고르지 않은 블록의 단추는 숨어 있어 이름으로 찾지 않는다
  await expect(page.locator('.ne-b[data-index="0"] [data-ne-field="up"]')).toBeDisabled();
  // 표 블록 빼기 → 되돌리기 한 번
  await page.getByRole("group", { name: "5번째 블록: 표" }).getByRole("textbox", { name: "1줄 1칸" }).click();
  await page.getByRole("group", { name: "5번째 블록: 표" }).getByRole("button", { name: "블록 빼기" }).click();
  await expect(page.locator("[data-ne-blocks] .ne-b")).toHaveCount(6);
  await expect(page.locator("[data-ne-save-status]")).toContainText("표 블록을 뺐습니다.");
  await page.locator("[data-ne-save-status]").getByRole("button", { name: "되돌리기" }).click();
  await expect(page.getByRole("group", { name: "5번째 블록: 표" })).toBeVisible();
  await expect(page.locator("[data-ne-save-status]")).toHaveText("표 블록을 되돌렸습니다.");
  // 표: 커서 줄 아래 새 줄, 칸 더하기
  const table = page.getByRole("group", { name: "5번째 블록: 표" });
  await table.getByRole("textbox", { name: "2줄 1칸" }).click();
  await table.getByRole("button", { name: "+ 줄" }).click();
  await expect(table.getByRole("textbox", { name: "3줄 1칸" })).toBeFocused();
  await table.getByRole("textbox", { name: "3줄 1칸" }).fill("방향");
  await table.getByRole("textbox", { name: "3줄 2칸" }).fill("남향");
  // 고른 블록 없이(맨 끝) 빈 글 블록을 하나 넣고 저장 → 빈 블록은 빼고 저장
  await page.getByRole("group", { name: "7번째 블록: 구분선" }).click();
  await page.locator("[data-ne-tool=text]").click();
  await expect(page.getByRole("group", { name: "8번째 블록: 글" })).toBeVisible();
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.locator("[data-ne-save-status]")).toHaveText("✓ 저장했습니다. 빈 블록 1개는 빼고 저장했습니다.");
  const row = noteRow(api, BLOCK_NOTE);
  expect(row.version).toBe(2);
  const saved = JSON.parse(row.blocks_json);
  expect(saved.map((block) => block.type)).toEqual(["heading", "check", "text", "check", "table", "callout", "divider"]);
  expect(saved[1]).toEqual({ type: "check", items: [{ text: "관리비 고지서 받기", done: false }, { text: "등기부 떼기", done: true }] });
  expect(saved[4].rows).toEqual([["항목", "값"], ["층", "중간층"], ["방향", "남향"]]);
  expect(row.body).toContain("☐ 관리비 고지서 받기\n☑ 등기부 떼기");
  expect(row.body).toContain("방향 · 남향");
  // 다시 읽은 화면: 고친 것 없음, 블록 7개
  await expect(page.locator("[data-ne-blocks] .ne-b")).toHaveCount(7);
  expect(writes(api)).toEqual([`PATCH /notes/${BLOCK_NOTE}`]);
  assertNoErrors();
});

test("T2-228 다른 화면이 먼저 고치면(409) 고친 글은 그대로 두고 '글로 복사'·'다시 불러오기'를 주며, 지우면 이 화면에서 '되살리기'로 되돌린다", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { api, assertNoErrors } = await start(page, editHref(BLOCK_NOTE));
  const text = page.getByRole("group", { name: "2번째 블록: 글" }).getByRole("textbox", { name: "글" });
  await text.fill("이 화면에서 고친 글");
  api.run("UPDATE notes SET version = version + 1, title = '다른 화면 제목' WHERE id = ?", BLOCK_NOTE);
  await page.getByRole("button", { name: "메모 저장" }).click();
  const notice = page.locator("[data-ne-notice]");
  await expect(notice).toContainText("다른 화면에서 이 메모를 먼저 고쳤습니다.");
  await expect(notice).toBeFocused();
  await expect(text).toHaveValue("이 화면에서 고친 글");
  await notice.getByRole("button", { name: "글로 복사" }).click();
  await expect(page.locator("[data-ne-side-status]")).toHaveText("✓ 글을 복사했습니다. 문자·카카오톡에 붙여 넣으세요.");
  // Windows 클립보드는 줄 끝을 CRLF로 바꿔 돌려준다
  expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/gu, "\n")).toContain("가상 집 본 것\n■ 가상숲1단지 84㎡ 집 본 것\n이 화면에서 고친 글\n☑ 남향 확인");
  expect(noteRow(api, BLOCK_NOTE).body, "409면 저장하지 않음").toBe(BODY);
  await notice.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.locator("[data-ne-title]")).toHaveValue("다른 화면 제목");
  await expect(text).toHaveValue("거실 넓음, 주방 수납 많음");
  await expect(page.locator("[data-ne-save-status]")).toHaveText("메모를 다시 불러왔습니다.");

  // 지우기: 한 번 더 묻고 휴지통으로. 이 화면에 머물며 '되살리기'
  // 끝까지 내리면 '메모 지우기'가 아래에 붙은 저장 줄에 가리지 않는다
  const deleteButton = page.getByRole("button", { name: "메모 지우기" });
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  const barBox = await page.locator(".ne-savebar").boundingBox();
  await expect.poll(async () => { const box = await deleteButton.boundingBox(); return box.y + box.height; }, { message: "끝까지 내리면 저장 줄 위에 보임" }).toBeLessThanOrEqual(barBox.y);
  await deleteButton.click();
  await expect(page.locator("[data-ne-delete-dirty]")).toBeHidden();
  await page.locator("[data-ne-delete]").getByRole("button", { name: "지우기", exact: true }).click();
  await expect(notice).toContainText("메모를 휴지통으로 옮겼습니다.");
  await expect(page.locator("[data-ne-editor]")).toBeHidden();
  await expect(page.locator("[data-ne-gone]")).toBeVisible();
  expect(api.rows("SELECT count(*) AS n FROM notes WHERE id = ?", BLOCK_NOTE)[0].n).toBe(0);
  await notice.getByRole("button", { name: "되살리기" }).click();
  await expect(page.locator("[data-ne-editor]")).toBeVisible();
  await expect(page.locator("[data-ne-blocks] .ne-b")).toHaveCount(6);
  expect(api.rows("SELECT count(*) AS n FROM notes WHERE id = ?", BLOCK_NOTE)[0].n).toBe(1);
  assertNoErrors();
});

test("T2-229 새 메모는 보던 폴더·별과 함께 저장한 뒤 주소를 ?id=로 바꾸고, 글 메모는 블록으로 저장되며, 옮기기는 먼저 저장을 요구하고, 고친 채 떠나면 묻는다", async ({ page }) => {
  const { api, assertNoErrors } = await start(page, `/admin/work/notes/edit/?folder=${FOLDER}`);
  await expect(page.locator("[data-ne-folder]")).toHaveValue(FOLDER);
  await expect(page.locator("[data-ne-title]")).toBeFocused();
  await expect(page.getByRole("button", { name: "메모 지우기" })).toBeHidden();
  await expect(page.locator("[data-ne-updated]")).toHaveText("아직 저장하지 않음");
  await page.locator("[data-ne-title]").fill("가상 새 메모");
  await page.getByRole("group", { name: "1번째 블록: 글" }).getByRole("textbox", { name: "글" }).fill("새로 쓴 가상 메모");
  await page.locator("[data-ne-star]").click();
  await expect(page.locator("[data-ne-star]")).toHaveAttribute("aria-pressed", "true");
  expect(writes(api), "새 메모의 별은 저장 때 함께").toEqual([]);
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.locator("[data-ne-save-status]")).toHaveText("✓ 저장했습니다.");
  const created = api.rows("SELECT id, title, folder_id, starred, body, blocks_json FROM notes WHERE title = '가상 새 메모'")[0];
  expect(created).toMatchObject({ folder_id: FOLDER, starred: 1, body: "새로 쓴 가상 메모" });
  expect(JSON.parse(created.blocks_json)).toEqual([{ type: "text", text: "새로 쓴 가상 메모" }]);
  expect(new URL(page.url()).search).toBe(`?id=${created.id}`);
  expect(writes(api)).toEqual(["POST /notes", `PATCH /notes/${created.id}/flags`]);
  await expect(page.getByRole("button", { name: "메모 지우기" })).toBeVisible();

  // 글 하나짜리 메모: '글' 블록으로 열고 안내, 저장하면 블록 메모
  await page.goto(editHref(PLAIN_NOTE));
  await expect(page.locator("[data-ne-converted]")).toBeVisible();
  const text = page.getByRole("group", { name: "1번째 블록: 글" }).getByRole("textbox", { name: "글" });
  await expect(text).toHaveValue("오후 3시 통화.\n대출 한도 다시 알려 주기로.");
  await page.getByRole("group", { name: "1번째 블록: 글" }).click();
  await page.locator("[data-ne-tool=heading]").click();
  await page.getByRole("group", { name: "2번째 블록: 소제목" }).getByRole("textbox", { name: "소제목" }).fill("다음 할 일");
  // 고친 채 옮기기 → 먼저 저장하라고 함(서버 부르지 않음)
  await page.getByRole("button", { name: "손님에게 옮기기" }).click();
  await expect(page.locator("[data-ne-side-status]")).toHaveText("고친 글이 있습니다. 먼저 '메모 저장'을 누른 뒤 옮겨 주세요.");
  await expect(page.locator("[data-ne-move-slot] .cu-move")).toHaveCount(0);
  // 고친 채 떠나기 → 브라우저가 묻고, 그만두면 남는다
  let asked = 0;
  page.once("dialog", (dialog) => {
    asked += dialog.type() === "beforeunload" ? 1 : 0;
    void dialog.dismiss();
  });
  await page.locator("[data-ne-back]").click();
  await expect.poll(() => asked).toBe(1);
  await expect(page).toHaveURL(new RegExp(`id=${PLAIN_NOTE}`, "u"));
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.locator("[data-ne-save-status]")).toHaveText("✓ 저장했습니다.");
  await expect(page.locator("[data-ne-converted]")).toBeHidden();
  const plain = noteRow(api, PLAIN_NOTE);
  expect(JSON.parse(plain.blocks_json)).toEqual([{ type: "text", text: "오후 3시 통화.\n대출 한도 다시 알려 주기로." }, { type: "heading", text: "다음 할 일" }]);
  expect(plain.body).toBe("오후 3시 통화.\n대출 한도 다시 알려 주기로.\n■ 다음 할 일");

  // 저장한 뒤 옮기기: 손님을 찾아 골라 옮기면 돌아갈 곳이 손님 카드가 되고 옮기기 단추가 숨는다
  await page.getByRole("button", { name: "손님에게 옮기기" }).click();
  const move = page.locator("[data-ne-move-slot] .cu-move");
  await move.getByRole("searchbox").fill("가상 손님");
  await move.getByRole("button", { name: "찾기" }).click();
  await move.getByRole("radio").check();
  await move.getByRole("button", { name: "이 손님에게 옮기기" }).click();
  await expect(page.locator("[data-ne-side-status]")).toContainText("✓ 메모를 '가상 손님 가' 손님 카드로 옮겼습니다.");
  await expect(page.locator("[data-ne-side-status]").getByRole("link", { name: "손님 카드 보기" })).toHaveAttribute("href", `/admin/work/customers/detail/?id=${CUSTOMER}`);
  await expect(page.locator("[data-ne-back]")).toHaveAttribute("href", `/admin/work/customers/detail/?id=${CUSTOMER}`);
  await expect(page.locator("[data-ne-back-label]")).toHaveText("손님 카드");
  await expect(page.getByRole("button", { name: "손님에게 옮기기" })).toBeHidden();
  expect(noteRow(api, PLAIN_NOTE).customer_id).toBe(CUSTOMER);
  assertNoErrors();
});

test("T2-230 들어가는 곳: 목록 '크게 열기'·'+ 새 메모 크게 쓰기'(보던 폴더), 손님 카드는 블록 메모에만 '크게 열기'(돌아가면 그 카드), 잘못된 주소·없는 메모", async ({ page }) => {
  const { assertNoErrors } = await start(page, "/admin/work/notes/");
  const card = page.locator(".cu-memo").filter({ hasText: "가상 집 본 것" });
  await expect(card.getByRole("link", { name: "크게 열기" })).toHaveAttribute("href", editHref(BLOCK_NOTE));
  await expect(page.locator(".cu-memo").filter({ hasText: "오후 3시 통화" }).getByRole("link", { name: "크게 열기" })).toHaveAttribute("href", editHref(PLAIN_NOTE));
  const newBig = page.getByRole("link", { name: "+ 새 메모 크게 쓰기" });
  await expect(newBig).toHaveAttribute("href", "/admin/work/notes/edit/");
  await page.locator("[data-nt-folder-chips] [data-nt-view]").filter({ hasText: "집 본 리스트" }).click();
  await expect(newBig).toHaveAttribute("href", `/admin/work/notes/edit/?folder=${FOLDER}`);
  // 블록 메모의 목록 '고치기' 안내는 '크게 열기'를 가리킨다
  await page.locator(".cu-memo").filter({ hasText: "가상 집 본 것" }).getByRole("button", { name: "고치기" }).click();
  await expect(page.locator("[data-nt-edit-blocks]")).toContainText("'크게 열기'에서 고칩니다");
  expect(await overflowOf(page)).toBe(0);

  await page.goto(`/admin/work/customers/detail/?id=${CUSTOMER}`);
  const memo = page.locator("[data-cu-notes] .cu-memo").filter({ hasText: "A집" });
  await expect(memo.getByRole("link", { name: "크게 열기" })).toHaveAttribute("href", editHref(CUSTOMER_NOTE, CUSTOMER));
  await memo.getByRole("link", { name: "크게 열기" }).click();
  await expect(page.getByRole("group", { name: "2번째 블록: 체크" })).toBeVisible();
  await expect(page.locator("[data-ne-back]")).toHaveAttribute("href", `/admin/work/customers/detail/?id=${CUSTOMER}`);
  await expect(page.getByRole("button", { name: "손님에게 옮기기" }), "손님 카드 메모는 옮기기 없음").toBeHidden();

  await page.goto("/admin/work/notes/edit/?id=abc");
  await expect(page.getByRole("heading", { name: "메모 주소가 올바르지 않습니다" })).toBeVisible();
  await page.goto(editHref(id(99)));
  await expect(page.getByRole("heading", { name: "메모를 찾지 못했습니다" })).toBeVisible();
  await expect(page.locator("[data-ne-state-notes]")).toBeVisible();
  assertNoErrors();
});
