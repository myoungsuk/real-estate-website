// 거래 완료 '이번 달 모음'(대조표 13위 PR 6b, 2026-11-30 사용자 답 "모양 11번째로 이대로 (추천)"·"6건 (추천)"). 테스트 체크리스트 TK-345 ~ TK-347.
// ① 고르면 거래 목록(2 ~ 6건)이 보이고 가격 칸·'가격 넣기'는 숨는다. 2 · 6건 모두 그림을 만들고 부품 이름이 맞다. 6건이면 '＋ 한 건 더'가 꺼지고, '이 줄 빼기'는 뒤 줄을 당긴다.
// ② 틀린 줄은 "n번째 거래: …"로 알리고 그림을 내놓지 않는다. ③ 다른 모양으로 돌아가면 한 건 칸 값·가격 켬이 그대로이고 그림이 바꾸기 전과 바이트까지 같다.
// 서버 요청·콘솔 오류·360px 가로 넘침 0. 단지 이름은 지어낸 값이다.
import { expect, test } from "@playwright/test";

const NOW = new Date("2026-11-20T06:00:00Z");
const PAGE = "/admin/work/paper/";
const ROWS = [["가상숲 행복단지", "sale", "84.97"], ["가상리더스시티 5블록", "jeonse", "59.9"], ["가상 신흥 하늘마을", "monthly-rent", "114.2"], ["가상 천동 햇살타운", "sale", "74.5"], ["가상숲 행복단지", "sale", "84.97"], ["가상 동구 푸른마을", "jeonse", "101"]];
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
  return { apiCalls };
}

const tool = (page) => page.locator("[data-done-tool]");
const pick = (page, name) => tool(page).getByRole("radio", { name, exact: true }).check();
const names = (page) => tool(page).locator("[data-edit-part]").evaluateAll((list) => list.map((el) => el.querySelector("[data-edit-name]").textContent));
const download = (page) => page.locator("[data-done-download]");
const status = (page) => page.locator("[data-done-status]");
const row = (page, n) => page.locator(`[data-done-month-row="${n}"]`);

async function fillFirst(page, [name, deal, area]) {
  await page.locator("#done-name").fill(name);
  await page.locator("#done-deal").selectOption(deal);
  await page.locator("#done-area").fill(area);
}
async function fillRow(page, n, [name, deal, area]) {
  await page.locator(`#done-month-name-${n}`).fill(name);
  await page.locator(`#done-month-deal-${n}`).selectOption(deal);
  await page.locator(`#done-month-area-${n}`).fill(area);
}
async function make(page) {
  await page.locator("[data-done-make]").click();
  await expect(download(page)).toBeVisible();
  return download(page).getAttribute("href");
}

for (const width of [360, 1280]) {
  test(`TK-345 이번 달 모음 ${width}px: 거래 목록이 보이고 가격 칸이 숨으며 2 · 6건 그림을 만든다, 6건이면 더하기가 꺼지고 줄 빼기는 뒤 줄을 당긴다`, async ({ page }) => {
    const { apiCalls } = await setup(page, width);
    const assertNoErrors = collectErrors(page);
    await page.goto(PAGE);
    await expect(page.locator("[data-done-month-head]")).toBeHidden();
    await pick(page, "이번 달 모음");
    await expect(page.locator("[data-done-month-head]")).toBeVisible();
    await expect(page.locator("[data-done-month-head]")).toContainText("거래하신 분이 알아볼 수 있으면 빼 주세요.");
    await expect(page.locator("[data-done-month-count]")).toHaveText("2/6건");
    await expect(page.locator("[data-done-price-field]")).toBeHidden();
    await expect(page.locator('[data-done-price-row="amount"]')).toBeHidden();
    await expect(tool(page).getByRole("radio", { name: "동그라미", exact: true })).toBeChecked();
    await expect(row(page, 2)).toBeVisible();
    for (const n of [3, 4, 5, 6]) await expect(row(page, n)).toBeHidden();
    await expect(row(page, 2).getByRole("button", { name: "2번째 거래 줄 빼기" })).toBeDisabled();

    await fillFirst(page, ROWS[0]);
    await fillRow(page, 2, ROWS[1]);
    await make(page);
    await expect(page.locator("[data-done-image]")).toHaveAttribute("alt", "거래 완료 알림: 이번 달 2건 — 가상숲 행복단지 · 전용 84㎡대 · 매매, 가상리더스시티 5블록 · 전용 59㎡대 · 전세");
    expect(await names(page)).toEqual(["머리", "거래 목록", "도장", "전화·안내 글"]);

    for (let n = 3; n <= 6; n += 1) {
      await page.locator("[data-done-month-add]").click();
      await expect(page.locator(`#done-month-name-${n}`)).toBeFocused();
      await fillRow(page, n, ROWS[n - 1]);
    }
    await expect(page.locator("[data-done-month-count]")).toHaveText("6/6건");
    await expect(page.locator("[data-done-month-add]")).toBeDisabled();
    await expect(download(page)).toBeHidden();
    await make(page);
    await expect(page.locator("[data-done-image]")).toHaveAttribute("alt", /^거래 완료 알림: 이번 달 6건 — /u);
    await expect(status(page)).toContainText("✓ 그림을 만들었습니다.");

    // 3번째 줄을 빼면 4 ~ 6번째가 한 줄씩 당겨지고 마지막 줄은 비워져 숨는다.
    await row(page, 3).getByRole("button", { name: "3번째 거래 줄 빼기" }).click();
    await expect(page.locator("[data-done-month-count]")).toHaveText("5/6건");
    await expect(page.locator("#done-month-name-3")).toHaveValue(ROWS[3][0]);
    await expect(page.locator("#done-month-area-3")).toHaveValue(ROWS[3][2]);
    await expect(page.locator("#done-month-name-5")).toHaveValue(ROWS[5][0]);
    await expect(page.locator("#done-month-deal-5")).toHaveValue(ROWS[5][1]);
    await expect(row(page, 6)).toBeHidden();
    await expect(page.locator("#done-month-name-6")).toHaveValue("");
    await expect(page.locator("#done-month-name-3")).toBeFocused();
    await expect(page.locator("[data-done-month-add]")).toBeEnabled();
    await make(page);
    await expect(page.locator("[data-done-image]")).toHaveAttribute("alt", /^거래 완료 알림: 이번 달 5건 — /u);

    expect(await overflowOf(page)).toBe(0);
    expect(apiCalls).toEqual([]);
    assertNoErrors();
  });
}

test("TK-346 틀린 줄은 'n번째 거래: …'로 알리고 그림을 내놓지 않는다", async ({ page }) => {
  const { apiCalls } = await setup(page, 390);
  const assertNoErrors = collectErrors(page);
  await page.goto(PAGE);
  await pick(page, "이번 달 모음");
  await fillFirst(page, ROWS[0]);
  await fillRow(page, 2, ["가상숲 101동", "sale", "84.97"]);
  await page.locator("[data-done-make]").click();
  await expect(status(page)).toHaveText("2번째 거래: 단지 이름에는 동 번호·호수·층을 넣지 않습니다.");
  await expect(download(page)).toBeHidden();
  await fillRow(page, 2, ["가상 둘째 단지", "sale", "5"]);
  await page.locator("[data-done-make]").click();
  await expect(status(page)).toContainText("2번째 거래: 전용면적을");
  await expect(download(page)).toBeHidden();
  await fillRow(page, 2, ROWS[1]);
  await make(page);
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});

test("TK-347 다른 모양으로 돌아가면 한 건 칸 값·가격 켬이 그대로이고 그림이 바꾸기 전과 바이트까지 같다", async ({ page }) => {
  const { apiCalls } = await setup(page, 1280);
  const assertNoErrors = collectErrors(page);
  await page.goto(PAGE);
  await fillFirst(page, ROWS[0]);
  await page.locator("[data-done-price-on]").check();
  await page.locator("#done-amount").fill("41500");
  const before = await make(page);
  await pick(page, "이번 달 모음");
  await expect(page.locator("[data-done-price-field]")).toBeHidden();
  await expect(page.locator('[data-done-price-row="amount"]')).toBeHidden();
  await fillRow(page, 2, ROWS[1]);
  await make(page);
  await expect(page.locator("[data-done-image]")).not.toHaveAttribute("alt", /4억/u);
  await pick(page, "기본");
  await expect(page.locator("[data-done-month-head]")).toBeHidden();
  await expect(page.locator("[data-done-month-rows]")).toBeHidden();
  await expect(page.locator("[data-done-price-field]")).toBeVisible();
  await expect(page.locator("[data-done-price-on]")).toBeChecked();
  await expect(page.locator("#done-amount")).toBeVisible();
  await expect(page.locator("#done-name")).toHaveValue(ROWS[0][0]);
  expect(await make(page)).toBe(before);
  expect(apiCalls).toEqual([]);
  assertNoErrors();
});
