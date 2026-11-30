// 손님 카드 '다시 연락할 날' 칸(0010, 중개날개 대조표 6위)을 진짜 업무 API(메모리 DB)에 이어 본다.
// 빠른 날짜로 넣기 → DB에 손님 연결된 할 일 → 칸 목록·할 일 화면 손님 고리 → 날짜 없이 누르면 서버를 부르지 않음. 손님 이름·제목은 모두 지어낸 값이다.
import { expect, test } from "@playwright/test";
import { CAL_NOW, collectErrors } from "./support/calendar-mock.mjs";
import { setupRealWorkApi } from "./support/real-work-api.mjs";

const CUSTOMER_ID = "00000000-0000-4000-8000-0000000000c1";
const STAMP = CAL_NOW.toISOString();

async function seed(api) {
  api.run("INSERT INTO customers (id, display_name, needs, status, created_at, updated_at) VALUES (?, ?, '', 'consulting', ?, ?)", CUSTOMER_ID, "가상 손님 하", STAMP, STAMP);
}

for (const width of [360, 1280]) {
  test(`${width}px: 빠른 날짜로 다시 연락할 날을 넣으면 손님에 붙은 할 일이 생기고, 할 일 화면 줄에 손님 카드 고리가 보인다`, async ({ page }) => {
    await page.clock.install({ time: CAL_NOW });
    await page.setViewportSize({ width, height: 900 });
    const assertNoErrors = collectErrors(page, expect);
    const api = await setupRealWorkApi(page, { now: CAL_NOW });
    await seed(api);
    await page.goto(`/admin/work/customers/detail/?id=${CUSTOMER_ID}`);
    const block = page.locator("[data-rc-root]");
    await expect(block.getByRole("heading", { name: /다시 연락할 날/u })).toBeVisible();
    await expect(block.locator("[data-rc-count]")).toHaveText("없음");
    await expect(block.locator("#rc-title")).toHaveValue("가상 손님 하 다시 연락");

    // 날짜 없이 누르면 칸 아래 글만 보이고 서버를 부르지 않는다.
    await block.getByRole("button", { name: "할 일로 넣기" }).click();
    await expect(block.locator('[data-cu-error="dueOn"]')).toHaveText("다시 연락할 날을 골라 주세요.");
    expect(api.calls.filter((call) => call.startsWith("POST"))).toEqual([]);

    // 한국 2026-11-18(수) 기준 '3일 뒤' = 11-21(토)
    await block.getByRole("button", { name: "3일 뒤" }).click();
    await expect(block.getByRole("button", { name: "3일 뒤" })).toHaveAttribute("aria-pressed", "true");
    await expect(block.locator("#rc-due")).toHaveValue("2026-11-21");
    await block.getByRole("button", { name: "할 일로 넣기" }).click();
    await expect(block.locator("[data-rc-status]")).toHaveText("✓ '가상 손님 하 다시 연락'을(를) 11월 21일(토) 할 일로 넣었습니다. 할 일 화면·대시보드·휴대폰 캘린더에도 뜹니다.");
    await expect(block.locator(".rc-row")).toHaveText(["11. 21.(토)가상 손님 하 다시 연락"]);
    await expect(block.locator("[data-rc-count]")).toHaveText("1개");
    await expect(block.locator("#rc-due")).toHaveValue("");
    // 넣은 뒤 알림 줄이 화면 안에 있고, 휴대폰 아래 고정 막대('메모 추가')에 가려지지 않는다
    const statusBox = await block.locator("[data-rc-status]").boundingBox();
    const bar = page.locator("[data-cu-bar]");
    const viewBottom = (await bar.isVisible()) ? (await bar.boundingBox()).y : 900;
    expect(statusBox.y).toBeGreaterThanOrEqual(0);
    expect(statusBox.y + statusBox.height).toBeLessThanOrEqual(viewBottom);
    expect(api.rows("SELECT title, due_on, customer_id, deal_id FROM tasks")).toEqual([{ title: "가상 손님 하 다시 연락", due_on: "2026-11-21", customer_id: CUSTOMER_ID, deal_id: null }]);
    for (const call of api.calls) expect(call).not.toContain("가상");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // 할 일 화면: 줄에 손님 고리(주소에는 UUID만)
    await page.goto("/admin/work/tasks/");
    const link = page.locator(".tk-row .tk-customer");
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("href", `/admin/work/customers/detail/?id=${CUSTOMER_ID}`);
    await expect(link).toContainText("가상 손님 하");
    assertNoErrors();
  });
}

test("390px: 이미 할 일이 있는 손님에게 넣어 목록이 길어져도 넣은 뒤 알림이 아래 고정 막대('메모 추가')에 가려지지 않는다", async ({ page }) => {
  await page.clock.install({ time: CAL_NOW });
  await page.setViewportSize({ width: 390, height: 844 });
  const assertNoErrors = collectErrors(page, expect);
  const api = await setupRealWorkApi(page, { now: CAL_NOW });
  await seed(api);
  api.run("INSERT INTO tasks (id, title, deal_id, due_on, repeat_rule, repeat_day, done_at, next_task_id, version, created_at, updated_at, customer_id) VALUES (?, ?, NULL, ?, 'none', NULL, NULL, NULL, 1, ?, ?, ?)", "00000000-0000-4000-8000-0000000000a1", "가상 손님 하 다시 연락(자료 보내기)", "2026-11-15", STAMP, STAMP, CUSTOMER_ID);
  await page.goto(`/admin/work/customers/detail/?id=${CUSTOMER_ID}`);
  const block = page.locator("[data-rc-root]");
  await expect(block.locator("[data-rc-count]")).toHaveText("1개");
  await block.getByRole("button", { name: "1주 뒤" }).click();
  const save = block.getByRole("button", { name: "할 일로 넣기" });
  await save.scrollIntoViewIfNeeded();
  await save.click();
  await expect(block.locator("[data-rc-count]")).toHaveText("2개");
  const status = block.locator("[data-rc-status]");
  await expect(status).toContainText("11월 25일(수) 할 일로 넣었습니다");
  const bar = page.locator("[data-cu-bar]");
  await expect(bar).toBeVisible();
  // 부드러운 스크롤이 끝날 때까지 다시 잰다
  await expect(async () => {
    const barTop = (await bar.boundingBox()).y;
    const box = await status.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(barTop);
  }).toPass({ timeout: 3000 });
  assertNoErrors();
});
