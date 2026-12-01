// 휴지통의 '지운 접수' 칸(설계서 23.8절 안 B)을 가짜 업무 API로 본다. 실제 서버·D1은 부르지 않는다.
// 이름·시각은 모두 지어낸 값이다. 묶음 목록 쪽은 e2e/admin-trash.spec.mjs가 본다.
import { expect, test } from "@playwright/test";

const NOW = new Date("2026-12-01T05:00:00Z"); // 한국 화요일 14:00
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const envelope = (data, status = 200) => ({ status, json: { ok: true, data, requestId: "test" } });
const failure = (status, code) => ({ status, json: { ok: false, error: { code, message: "시험 오류", retryable: false, details: [] }, requestId: "test" } });
const counts = (values = {}) => ({ customers: 0, deals: 0, parties: 0, events: 0, notes: 0, tasks: 0, ledger: 0, links: 0, ...values });
const BATCH = { batchId: uuid(1), kind: "note", label: "가짜 메모 묶음", deletedAt: "2026-11-30T01:00:00.000Z", purgeAfter: "2026-12-07T01:00:00.000Z", daysLeft: 6, counts: counts({ notes: 1 }), restorable: true };
const intakeRow = (n, patch) => ({ id: uuid(n), label: `접수 · 가짜이름${n}`, deletedAt: "2026-11-30T01:00:00.000Z", purgeAfter: "2026-12-07T01:00:00.000Z", daysLeft: 6, reason: "user", ...patch });

async function setup(page, { width = 390, intakeEnabled = true, intakes = [intakeRow(11, { reason: "spam" }), intakeRow(12, { reason: "expired", daysLeft: 1 })], failIntake = false } = {}) {
  await page.clock.install({ time: NOW });
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/u.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const calls = { all: [], writes: [] };
  let rows = intakes.map((row) => ({ ...row }));
  await page.route("**/api/admin/**", (route) => route.fulfill(failure(503, "TEST_OFFLINE")));
  await page.route("**/api/admin/v1/work/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname.replace(/^.*\/api\/admin\/v1\/work/u, "");
    calls.all.push(`${method} ${path}${url.search}`);
    const body = method === "GET" ? null : request.postDataJSON();
    if (method !== "GET") {
      calls.writes.push({ method, path, body });
      if (request.headers()["x-admin-csrf"] !== "test-csrf") return route.fulfill(failure(403, "CSRF_INVALID"));
    }
    if (path === "/session") return route.fulfill(envelope({ enabled: true, intakeEnabled, filesEnabled: false, administrator: "시험 관리자", csrfToken: "test-csrf", schemaVersion: 12 }));
    if (path === "/trash" && method === "GET") return route.fulfill(envelope({ items: [BATCH], nextCursor: null }));
    if (path.startsWith("/intake") && !intakeEnabled) return route.fulfill(failure(503, "INTAKE_DISABLED"));
    if (path === "/intake/trash" && method === "GET") {
      if (failIntake) return route.fulfill(failure(503, "STORAGE_UNAVAILABLE"));
      return route.fulfill(envelope({ items: rows, nextCursor: null }));
    }
    const match = /^\/intake\/([^/]+)\/(restore|purge)$/u.exec(path);
    if (match) {
      const id = decodeURIComponent(match[1]);
      if (!rows.some((row) => row.id === id)) return route.fulfill(failure(404, "NOT_FOUND"));
      rows = rows.filter((row) => row.id !== id);
      return route.fulfill(envelope(match[2] === "restore" ? { intake: { id, status: "new", version: 2 } } : { purged: true }));
    }
    return route.fulfill(failure(404, "NOT_FOUND"));
  });
  await page.goto("/admin/work/trash/");
  return { calls, errors };
}
const intakeRows = (page) => page.locator("[data-tr-intake-list] > .tr-row:not(.tr-row--panel)");

test("지운 접수: intakeEnabled면 묶음 목록 아래 칸과 '접수' 거르기, 까닭 글, 이름은 주소에 없다", async ({ page }) => {
  const { calls, errors } = await setup(page);
  await expect(page.locator("[data-tr-batch]")).toHaveCount(1);
  await expect(intakeRows(page)).toHaveCount(2);
  await expect(page.locator("[data-tr-intake-count]")).toHaveText("지운 접수 2건 · 지운 때 최근 순");
  await expect(intakeRows(page).nth(0)).toContainText("까닭: 장난 접수");
  await expect(intakeRows(page).nth(1)).toContainText("까닭: 90일 지남");
  await expect(intakeRows(page).nth(1).locator(".tr-left")).toContainText("! 1일 남음");
  expect(calls.all).toContain("GET /intake/trash?limit=20");

  await page.locator('[data-tr-filter="intake"]').click();
  await expect(page.locator("[data-tr-batches]")).toBeHidden();
  await expect(page.locator("[data-tr-intake]")).toBeVisible();
  await page.locator('[data-tr-filter="note"]').click();
  await expect(page.locator("[data-tr-intake]")).toBeHidden();
  await expect(page.locator("[data-tr-batch]")).toHaveCount(1);
  expect(page.url()).not.toMatch(/가짜이름/u);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  expect(errors).toEqual([]);
});

test("지운 접수: 되살리기는 본문 없이 POST, 영구 삭제는 '영구 삭제'를 넣어야 켜지고 confirm 글자를 보낸다", async ({ page }) => {
  const { calls } = await setup(page, { width: 1280 });
  await intakeRows(page).nth(0).getByRole("button", { name: "되살리기: 접수 · 가짜이름11" }).click();
  await expect(page.locator("[data-tr-notice]")).toContainText("✓ 지운 접수를 되살렸습니다('접수 · 가짜이름11')");
  await expect(page.locator("[data-tr-notice]")).not.toContainText("오늘 밤");
  await expect(page.locator("[data-tr-notice]").getByRole("link", { name: "접수함 열기" })).toHaveAttribute("href", "/admin/work/intake/");
  await expect(intakeRows(page)).toHaveCount(1);
  expect(calls.writes[0]).toEqual({ method: "POST", path: `/intake/${uuid(11)}/restore`, body: {} });

  await intakeRows(page).nth(0).getByRole("button", { name: "영구 삭제: 접수 · 가짜이름12" }).click();
  const panel = page.locator("[data-tr-intake-list] [data-tr-purge]");
  await expect(panel).toContainText("이름·전화·동·호수·가격·남긴 말이 모두 지워지고 되살릴 수 없습니다.");
  const go = panel.locator("[data-tr-purge-go]");
  await expect(go).toBeDisabled();
  await panel.locator("[data-tr-purge-input]").fill("영구 삭제");
  await go.click();
  await expect(page.locator("[data-tr-notice]")).toContainText("✓ 지운 접수를 영구 삭제했습니다('접수 · 가짜이름12')");
  expect(calls.writes[1]).toEqual({ method: "DELETE", path: `/intake/${uuid(12)}/purge`, body: { confirm: "영구 삭제" } });
  await expect(page.locator("[data-tr-intake-empty]")).toBeVisible();
  await expect(page.locator("[data-tr-batch]")).toHaveCount(1);
});

test("지운 접수: 90일 지남 줄을 되살리면 오늘 밤 다시 휴지통으로 간다고 알린다(T2-262)", async ({ page }) => {
  const { calls } = await setup(page, { width: 1280 });
  await intakeRows(page).nth(1).getByRole("button", { name: "되살리기: 접수 · 가짜이름12" }).click();
  await expect(page.locator("[data-tr-notice]")).toContainText("✓ 지운 접수를 되살렸습니다('접수 · 가짜이름12'). 90일이 지난 접수는 오늘 밤 다시 휴지통으로 갑니다. 손님으로 옮겨 두세요.");
  expect(calls.writes[0]).toEqual({ method: "POST", path: `/intake/${uuid(12)}/restore`, body: {} });
});

test("지운 접수: 꺼져 있으면 접수 API를 부르지 않고 칸·거르기를 숨긴다", async ({ page }) => {
  const off = await setup(page, { intakeEnabled: false });
  await expect(page.locator("[data-tr-batch]")).toHaveCount(1);
  await expect(page.locator("[data-tr-intake]")).toBeHidden();
  await expect(page.locator('[data-tr-filter="intake"]')).toBeHidden();
  expect(off.calls.all.filter((call) => call.includes("/intake"))).toEqual([]);
});

test("지운 접수: 접수 목록 실패는 그 칸 아래 한 줄로만, 묶음 목록에 번지지 않는다", async ({ page }) => {
  await setup(page, { failIntake: true });
  await expect(page.locator("[data-tr-batch]")).toHaveCount(1);
  await expect(page.locator("[data-tr-intake-status]")).toContainText("지운 접수를 불러오지 못했습니다.");
  await expect(page.locator("[data-tr-list-status]")).toHaveText("");
});
