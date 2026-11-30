// 손님 화면 한 칸 찾기(2026-11-30 중개날개 대조표 10위)를 진짜 업무 API(메모리 DB)에 이어 본다.
// 찾기 칸 하나로 손님·메모·거래 일정·거래 없는 일정을 함께 찾고, 누르면 손님 카드·달력의 그날로 간다. 'ㅇㅎㅈ'은 손님 이름 초성으로 찾는다.
// 이름·글은 모두 지어낸 값이다.
import { expect, test } from "@playwright/test";
import { setupRealWorkApi } from "./support/real-work-api.mjs";

const NOW = new Date("2026-11-30T03:00:00Z"); // 한국 2026-11-30(월) 12:00
const PATH = "/admin/work/customers/";
const AT = "2026-11-29T01:00:00.000Z";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LEE = id(1);
const OTHER = id(2);
const DEAL = id(10);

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
  const customer = api.run.bind(null, "INSERT INTO customers (id, display_name, needs, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  customer(LEE, "이한중", "가상 리더스 30평 매수", AT, AT);
  customer(OTHER, "가상 손님 나", "", "2026-11-28T01:00:00.000Z", "2026-11-28T01:00:00.000Z");
  api.run("INSERT INTO notes (id, customer_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)", id(20), LEE, "가상 리더스 문의, 저녁에 다시 전화", AT, AT);
  api.run("INSERT INTO notes (id, body, created_at, updated_at) VALUES (?, ?, ?, ?)", id(21), "급히 적음: 가상 리더스 창고 메모", AT, AT);
  api.run("INSERT INTO notes (id, customer_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?)", id(22), OTHER, "상관없는 메모", AT, AT);
  api.run("INSERT INTO deals (id, title, deal_type, property_kind, status, created_at, updated_at) VALUES (?, ?, 'sale', 'housing', 'open', ?, ?)", DEAL, "가상 리더스 매매", AT, AT);
  api.run("INSERT INTO deal_parties (deal_id, customer_id, role) VALUES (?, ?, 'buyer')", DEAL, LEE);
  api.run("INSERT INTO deal_events (id, deal_id, kind, due_on, title, source, created_at, updated_at) VALUES (?, ?, 'balance', '2026-12-20', '잔금', 'calculated', ?, ?)", id(30), DEAL, AT, AT);
  api.run("INSERT INTO appointments (id, tag, title, starts_on, start_time, created_at, updated_at) VALUES (?, 'showing', ?, '2026-12-03', '14:00', ?, ?)", id(40), "가상 리더스 집 보여 주기", AT, AT);
  api.run("INSERT INTO appointments (id, tag, title, starts_on, created_at, updated_at) VALUES (?, 'other', ?, '2026-11-20', ?, ?)", id(41), "가상 리더스 지난 상담", AT, AT);
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: NOW });
});

test("한 칸 찾기: 손님·메모·일정을 함께 찾고, 메모는 손님 카드로·일정은 달력의 그날로 가며, 주소·저장소·감사에 찾기 말이 남지 않는다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  await page.setViewportSize({ width: 390, height: 900 });
  const api = await setupRealWorkApi(page, { now: NOW });
  seed(api);
  await page.goto(PATH);
  await expect(page.locator(".cu-card")).toHaveCount(2);
  await expect(page.locator("[data-cu-found]")).toBeHidden();

  await page.locator("#cu-q").fill("가상 리더스");
  await page.getByRole("button", { name: "찾기", exact: true }).click();
  await expect(page.locator(".cu-card")).toHaveCount(1);
  await expect(page.locator(".cu-card__name")).toHaveText("이한중");
  await expect(page.locator("[data-cu-found-text]")).toHaveText("메모 2건 · 일정 3건도 찾았습니다.");
  await expect(page.locator('[data-cu-found-head="notes"]')).toHaveText("메모 2건");
  await expect(page.locator('[data-cu-found-head="events"]')).toHaveText("일정 3건");
  const notes = page.locator('[data-cu-found-list="notes"] .cu-hit__link');
  const events = page.locator('[data-cu-found-list="events"] .cu-hit__link');
  await expect(notes).toHaveCount(2);
  await expect(notes.filter({ hasText: "저녁에 다시 전화" })).toHaveAttribute("href", `/admin/work/customers/detail/?id=${LEE}`);
  await expect(notes.filter({ hasText: "창고 메모" })).toHaveAttribute("href", `/admin/work/notes/edit/?id=${id(21)}`);
  // 일정은 다가오는 순(종류를 섞어 한 줄): 거래 없는 일정(12-03) → 거래 일정(12-20) → 지난 거래 없는 일정(11-20)
  await expect(events).toHaveCount(3);
  await expect(events.nth(0)).toContainText("12. 3. 14:00 · 가상 리더스 집 보여 주기");
  await expect(events.nth(0)).toHaveAttribute("href", "/admin/work/calendar/?on=2026-12-03");
  await expect(events.nth(1)).toContainText("12. 20. · 잔금");
  await expect(events.nth(1)).toContainText("거래 일정 · 가상 리더스 매매 · 이한중");
  await expect(events.nth(1)).toHaveAttribute("href", "/admin/work/calendar/?on=2026-12-20");
  await expect(events.nth(2)).toContainText("가상 리더스 지난 상담");
  await expect(events.nth(2)).toHaveAttribute("href", "/admin/work/calendar/?on=2026-11-20");

  await page.getByRole("button", { name: "아래에서 보기" }).click();
  await expect(page.locator("[data-cu-found-title]")).toBeFocused();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  expect(decodeURIComponent(page.url())).not.toMatch(/리더스|이한중/u);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  const searches = api.calls.filter((call) => call.startsWith("GET /search"));
  expect(searches.map((call) => decodeURIComponent(call))).toEqual(["GET /search?q=가상+리더스&types=notes,events,appointments"]);
  for (const call of api.calls.filter((item) => !item.startsWith("GET /search") && !item.startsWith("GET /customers?q="))) expect(decodeURIComponent(call)).not.toMatch(/리더스|이한중/u);
  expect(api.rows("SELECT reason FROM audit_events WHERE action = 'search.run'")).toEqual([{ reason: "result_count=5" }]);
  expect(JSON.stringify(api.rows("SELECT action, reason FROM audit_events"))).not.toMatch(/리더스|이한중/u);

  // 일정 고리 → 달력은 그날이 있는 달·그날을 고른다(주소에는 날짜만).
  await events.nth(1).click();
  await expect(page).toHaveURL(/\/admin\/work\/calendar\/\?on=2026-12-20$/u);
  await expect(page.locator('[data-cal-day="2026-12-20"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-cal-rows] > li").filter({ hasText: "잔금" })).toHaveCount(1);
  await page.goBack();

  // 메모 고리 → 손님 카드
  await page.locator("#cu-q").fill("저녁에 다시");
  await page.locator("#cu-q").press("Enter");
  await expect(page.locator('[data-cu-found-list="notes"] .cu-hit__link')).toHaveCount(1);
  await page.locator('[data-cu-found-list="notes"] .cu-hit__link').click();
  await expect(page).toHaveURL(new RegExp(`/admin/work/customers/detail/\\?id=${LEE}$`, "u"));
  await expect(page.getByRole("heading", { level: 1, name: "이한중" })).toBeVisible();
  assertNoErrors();
});

test("초성 찾기: 'ㅇㅎㅈ'은 손님 이름 첫 자음으로 찾고 메모·일정 API는 부르지 않으며, 지우면 결과가 사라진다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  await page.setViewportSize({ width: 360, height: 800 });
  const api = await setupRealWorkApi(page, { now: NOW });
  seed(api);
  await page.goto(PATH);
  await expect(page.locator(".cu-card")).toHaveCount(2);
  await page.locator("#cu-q").fill("ㅇㅎㅈ");
  await page.locator("#cu-q").press("Enter");
  await expect(page.locator(".cu-card")).toHaveCount(1);
  await expect(page.locator(".cu-card__name")).toHaveText("이한중");
  await expect(page.locator("[data-cu-found-text]")).toContainText("초성");
  await expect(page.locator("[data-cu-found]")).toBeHidden();
  await expect(page.locator("[data-cu-scan-limited]")).toBeHidden();
  expect(api.calls.filter((call) => call.startsWith("GET /search"))).toEqual([]);
  expect(api.rows("SELECT reason FROM audit_events WHERE action = 'customer.list' ORDER BY seq DESC LIMIT 1")).toEqual([{ reason: "result_count=1" }]);
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);

  // 다른 상태로 거르면 초성 찾기와 함께 간다.
  await page.getByRole("button", { name: "보류" }).click();
  await expect(page.locator(".cu-card")).toHaveCount(0);
  await page.locator("[data-cu-empty-clear]").click();
  await expect(page.locator(".cu-card")).toHaveCount(2);
  await expect(page.locator("[data-cu-found-line]")).toBeHidden();
  await expect(page.locator("#cu-q")).toHaveValue("");
  assertNoErrors();
});
