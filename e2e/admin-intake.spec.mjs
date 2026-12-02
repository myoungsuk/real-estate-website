// 집 내놓기 접수함·QR 포스터(/admin/work/intake/, 설계서 23.7·23.8절, 시안 v2 2026-12-01 14:20:11 "이대로 구현")를 가짜 업무 API로 본다.
// 이름·전화·동·호수는 모두 지어낸 값이고 실제 서버·D1은 부르지 않는다.
import { expect, test } from "@playwright/test";
import { EXISTING_CUSTOMER, FAKE_HO, FAKE_PHONE, NOW, makeIntakes, routeIntakeAdmin, uuid } from "./support/intake-admin-mock.mjs";

const PAGE = "/admin/work/intake/";
async function open(page, { width = 390, ...options } = {}) {
  await page.clock.install({ time: NOW });
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/u.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const calls = await routeIntakeAdmin(page, options);
  await page.goto(PAGE);
  return { calls, errors };
}
const card = (page, n) => page.locator(`.sia-item[data-id="${uuid(n)}"]`);

test("업무 도구나 접수함이 꺼져 있으면 접수 API를 부르지 않고 안내만 보인다", async ({ page }) => {
  const { calls } = await open(page, { intakeEnabled: false });
  await expect(page.locator("[data-sia-state-title]")).toHaveText("집 내놓기 접수함이 아직 켜지지 않았습니다");
  await expect(page.locator("[data-sia-main]")).toBeHidden();
  expect(calls.all.filter((call) => call.includes("/intake"))).toEqual([]);
});

test("목록은 끝 4자리만 보이고, '열기'를 눌러야 한 건을 읽어 전화·호수가 보인다", async ({ page }) => {
  const { calls, errors } = await open(page);
  await expect(card(page, 1)).toBeVisible();
  await expect(page.locator('[data-sia-count="new"]')).toHaveText("2");
  await expect(page.locator('[data-sia-count="all"]')).toHaveText("4");
  await expect(page.locator('[data-sia-stat="spam"]')).toHaveText("1");
  await expect(card(page, 1)).toContainText("전화 끝자리 0101");
  await expect(card(page, 1)).toContainText("✓ 더 물어볼 것 없음");
  await expect(card(page, 2)).toContainText("통화 때 물어볼 것 8개");
  await expect(card(page, 2).locator(".sia-item__keep--urgent")).toContainText("5일 뒤 휴지통으로 갑니다");
  const html = await page.locator("[data-sia-list]").innerHTML();
  expect(html).not.toContain(FAKE_PHONE);
  expect(html).not.toContain(FAKE_HO);
  expect(calls.all.some((call) => call.startsWith(`GET /intake/${uuid(1)}`))).toBe(false);

  await card(page, 1).getByRole("button", { name: "열기" }).click();
  await expect(card(page, 1).getByRole("link", { name: "전화 걸기" })).toHaveAttribute("href", `tel:${FAKE_PHONE}`);
  await expect(card(page, 1)).toContainText("010-5555-0101");
  await expect(card(page, 1)).toContainText("가짜 남긴 말입니다");
  await expect(card(page, 1).getByRole("link", { name: EXISTING_CUSTOMER.displayName })).toHaveAttribute("href", `/admin/work/customers/detail/?id=${EXISTING_CUSTOMER.id}`);
  expect(await card(page, 1).innerText()).not.toContain(FAKE_HO);
  await card(page, 1).getByRole("button", { name: "호수 보기" }).click();
  await expect(card(page, 1)).toContainText(`${FAKE_HO}호`);
  expect(calls.all.filter((call) => call.startsWith(`GET /intake/${uuid(1)}`))).toHaveLength(1);
  expect(page.url()).not.toContain(FAKE_PHONE);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(errors).toEqual([]);
});

test("공공임대 접수는 딱지와 맨 앞 확인 문장이 보이고, 상태는 version과 함께 바꾼다", async ({ page }) => {
  const { calls } = await open(page);
  await page.getByRole("button", { name: /^연락함/u }).click();
  await expect(card(page, 3).locator(".sia-badge--rental")).toHaveText("공공임대");
  await card(page, 3).getByRole("button", { name: "열기" }).click();
  await expect(card(page, 3).locator(".sia-item__rental")).toContainText("공공임대 세대");
  await card(page, 3).getByRole("button", { name: "보류" }).click();
  await expect(card(page, 3).locator(".sia-card-status")).toHaveText("'보류'로 바꿨습니다.");
  expect(calls.writes.at(-1)).toMatchObject({ method: "PATCH", path: `/intake/${uuid(3)}`, body: { version: 1, status: "held" } });
  await expect(page.locator('[data-sia-count="held"]')).toHaveText("1");
});

test("손님으로 옮기기: 거래 제목에 호수가 있으면 보내지 않고, 옮기면 손님 카드 고리만 남는다", async ({ page }) => {
  const { calls } = await open(page);
  await card(page, 1).getByRole("button", { name: "열기" }).click();
  await card(page, 1).getByRole("button", { name: "손님으로 옮기기" }).click();
  const title = card(page, 1).getByLabel("거래 제목");
  await expect(title).toHaveValue("리더스시티 4블록 402동");
  await title.fill(`리더스시티 4블록 402동 ${FAKE_HO}`);
  await card(page, 1).getByRole("button", { name: "손님 카드로 옮기기" }).click();
  await expect(card(page, 1)).toContainText("거래 제목에는 호수를 넣지 않습니다");
  expect(calls.writes).toEqual([]);

  await title.fill("리더스시티 4블록 402동");
  await card(page, 1).getByRole("button", { name: "손님 카드로 옮기기" }).click();
  await expect(card(page, 1).getByRole("link", { name: "손님 카드 열기 →" })).toBeVisible();
  const move = calls.writes.at(-1);
  expect(move).toMatchObject({ method: "POST", path: `/intake/${uuid(1)}/move` });
  expect(move.body).toEqual({ version: 1, target: "new", makeDeal: true, displayName: "가짜집주인", deal: { title: "리더스시티 4블록 402동", dealType: "sale", propertyKind: "housing", propertyLabel: "리더스시티 4블록" } });
  expect(JSON.stringify(move.body)).not.toContain(FAKE_HO);
  expect(await card(page, 1).innerText()).not.toContain("010-5555-0101");
  await expect(page.locator('[data-sia-count="moved"]')).toHaveText("2");
});

test("손님으로 옮기기: 단지가 없는 접수는 소재지에서 'n호'를 뺀 글을 거래 제목·물건 이름으로 쓴다", async ({ page }) => {
  const noComplex = { ...makeIntakes()[0], id: uuid(9), complexSlug: null, place: `천동 가짜빌라 ${FAKE_HO}호`, dong: "", ho: FAKE_HO };
  const { calls } = await open(page, { intakes: [noComplex] });
  await card(page, 9).getByRole("button", { name: "열기" }).click();
  await card(page, 9).getByRole("button", { name: "손님으로 옮기기" }).click();
  await expect(card(page, 9).getByLabel("거래 제목")).toHaveValue("천동 가짜빌라");
  await card(page, 9).getByLabel("물건 종류").selectOption("housing");
  await card(page, 9).getByRole("button", { name: "손님 카드로 옮기기" }).click();
  await expect(card(page, 9).getByRole("link", { name: "손님 카드 열기 →" })).toBeVisible();
  const move = calls.writes.at(-1);
  expect(move.body.deal).toEqual({ title: "천동 가짜빌라", dealType: "sale", propertyKind: "housing", propertyLabel: "천동 가짜빌라" });
  expect(JSON.stringify(move.body)).not.toContain(FAKE_HO);
});

test("손님으로 옮기기: 오피스텔이면 '오피스텔 일정 기준'을 골라야 보내고, scheduleTarget은 오피스텔일 때만 간다", async ({ page }) => {
  const { calls } = await open(page);
  await card(page, 1).getByRole("button", { name: "열기" }).click();
  await card(page, 1).getByRole("button", { name: "손님으로 옮기기" }).click();
  const target = card(page, 1).getByLabel("오피스텔 일정 기준");
  await expect(target).toBeHidden();
  await card(page, 1).getByLabel("물건 종류").selectOption("officetel");
  await expect(target).toBeVisible();
  await card(page, 1).getByRole("button", { name: "손님 카드로 옮기기" }).click();
  await expect(card(page, 1)).toContainText("오피스텔 일정 기준을 골라 주세요.");
  await expect(target).toBeFocused();
  expect(calls.writes).toEqual([]);
  await target.selectOption("housing");
  await card(page, 1).getByRole("button", { name: "손님 카드로 옮기기" }).click();
  await expect(card(page, 1).getByRole("link", { name: "손님 카드 열기 →" })).toBeVisible();
  expect(calls.writes.at(-1).body.deal).toEqual({ title: "리더스시티 4블록 402동", dealType: "sale", propertyKind: "officetel", scheduleTarget: "housing", propertyLabel: "리더스시티 4블록" });
});

test("손님으로 옮기기: 같은 번호 손님을 고르면 그 손님 카드로(customerId만, 이름 없이) 가고 그 손님 카드 고리가 남는다(T2-267)", async ({ page }) => {
  const { calls } = await open(page);
  await card(page, 1).getByRole("button", { name: "열기" }).click();
  await card(page, 1).getByRole("button", { name: "손님으로 옮기기" }).click();
  await card(page, 1).getByLabel(`${EXISTING_CUSTOMER.displayName} 손님 카드에 붙이기(메모로)`).check();
  await card(page, 1).getByLabel("거래도 만들기(내놓는 쪽으로)").uncheck();
  await card(page, 1).getByRole("button", { name: "손님 카드로 옮기기" }).click();
  await expect(card(page, 1).getByRole("link", { name: "손님 카드 열기 →" })).toHaveAttribute("href", `/admin/work/customers/detail/?id=${EXISTING_CUSTOMER.id}`);
  await expect(card(page, 1)).toContainText("손님 카드로 옮겼습니다.");
  const move = calls.writes.at(-1);
  expect(move).toMatchObject({ method: "POST", path: `/intake/${uuid(1)}/move` });
  expect(move.body).toEqual({ version: 1, target: "existing", makeDeal: false, customerId: EXISTING_CUSTOMER.id });
});

test("손님으로 옮기기: 응답을 잃으면(502) 한 번 다시 읽어 옮겨졌으면 손님 카드 고리, 아니면 다시 누르라고 알리고 다시 보내지 않는다", async ({ page }) => {
  const moved = await open(page, { loseMove: "moved" });
  await card(page, 1).getByRole("button", { name: "열기" }).click();
  await card(page, 1).getByRole("button", { name: "손님으로 옮기기" }).click();
  await card(page, 1).getByRole("button", { name: "손님 카드로 옮기기" }).click();
  await expect(card(page, 1)).toContainText("응답은 받지 못했지만 다시 확인해 보니 손님 카드로 옮겨졌습니다.");
  await expect(card(page, 1).getByRole("link", { name: "손님 카드 열기 →" })).toBeVisible();
  expect(moved.calls.writes.filter((call) => call.path.endsWith("/move"))).toHaveLength(1);
  expect(moved.calls.all.filter((call) => call === `GET /intake/${uuid(1)}`)).toHaveLength(2);
});

test("손님으로 옮기기: 응답을 잃었는데 옮겨지지 않았으면 단추를 다시 켜고 다시 누르라고 알린다", async ({ page }) => {
  const { calls } = await open(page, { loseMove: "notMoved" });
  await card(page, 1).getByRole("button", { name: "열기" }).click();
  await card(page, 1).getByRole("button", { name: "손님으로 옮기기" }).click();
  const go = card(page, 1).getByRole("button", { name: "손님 카드로 옮기기" });
  await go.click();
  await expect(card(page, 1)).toContainText("옮겨지지 않았습니다. 잠시 뒤 '손님 카드로 옮기기'를 다시 눌러 주세요.");
  await expect(go).toBeEnabled();
  await expect(card(page, 1).getByRole("button", { name: "✓ 연락함" })).toBeEnabled();
  expect(calls.writes.filter((call) => call.path.endsWith("/move"))).toHaveLength(1);
  await go.click();
  await expect(card(page, 1).getByRole("link", { name: "손님 카드 열기 →" })).toBeVisible();
});

test("카드 하나에서 요청이 도는 동안 그 카드의 상태 단추·옮기기·장난 접수·지우기가 모두 꺼진다", async ({ page }) => {
  await open(page);
  let release = () => {};
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route("**/api/admin/v1/work/intake/*/move", async (route) => {
    await gate;
    await route.fallback();
  });
  await card(page, 1).getByRole("button", { name: "열기" }).click();
  await card(page, 1).getByRole("button", { name: "손님으로 옮기기" }).click();
  await card(page, 1).getByRole("button", { name: "손님 카드로 옮기기" }).click();
  for (const name of ["✓ 연락함", "보류", "손님으로 옮기기", "장난 접수", "이 접수 지우기", "손님 카드로 옮기기"]) {
    await expect(card(page, 1).getByRole("button", { name, exact: true })).toBeDisabled();
  }
  release();
  await expect(card(page, 1).getByRole("link", { name: "손님 카드 열기 →" })).toBeVisible();
});

test("'장난 접수'와 지우기는 한 번 더 묻고, 휴지통으로 옮긴 뒤 목록에서 뺀다", async ({ page }) => {
  const { calls } = await open(page);
  await card(page, 2).getByRole("button", { name: "열기" }).click();
  await card(page, 2).getByRole("button", { name: "장난 접수" }).click();
  expect(calls.writes).toEqual([]);
  await card(page, 2).getByRole("button", { name: "장난 접수로 휴지통에" }).click();
  await expect(card(page, 2)).toHaveCount(0);
  await expect(page.locator("[data-sia-saved]")).toContainText("장난 접수로 휴지통에 옮겼습니다.");
  await expect(page.locator('[data-sia-stat="spam"]')).toHaveText("2");
  expect(calls.writes.at(-1)).toMatchObject({ method: "POST", path: `/intake/${uuid(2)}/spam`, body: { version: 1 } });

  await card(page, 1).getByRole("button", { name: "열기" }).click();
  await card(page, 1).getByRole("button", { name: "이 접수 지우기" }).click();
  await expect(card(page, 1)).toContainText("휴지통으로 옮깁니다. 7일 안에 되살릴 수 있고");
  await card(page, 1).getByRole("button", { name: "그만두기" }).click();
  await card(page, 1).getByRole("button", { name: "이 접수 지우기" }).click();
  await card(page, 1).locator(".sia-confirm").getByRole("button", { name: "지우기" }).click();
  await expect(card(page, 1)).toHaveCount(0);
  expect(calls.writes.at(-1)).toMatchObject({ method: "DELETE", path: `/intake/${uuid(1)}`, search: "?version=1" });
});

test("포스터: 만들기 → 미리 보기 QR이 채워지고, '다시 만들기'는 한 번 더 묻는다", async ({ page }) => {
  const { calls } = await open(page, { width: 1280 });
  await expect(page.locator('[data-sia-stat="posters"]')).toHaveText("1");
  await expect(page.locator(".sia-site")).toContainText("7건 접수");
  await page.locator("[data-sia-new-poster]").click();
  await page.locator("[data-sia-poster-create]").click();
  await expect(page.locator("[data-sia-poster-label-error]")).toContainText("포스터 이름을 넣어 주세요");
  await page.getByLabel(/포스터 이름/u).fill("가상 4블록 엘리베이터");
  await page.getByLabel("붙일 곳").selectOption("leaders-city-4");
  await expect(page.locator("[data-sia-poster-tear]")).not.toBeChecked();
  await expect(page.locator("[data-sia-poster-stamp]")).toBeChecked();
  await page.locator("[data-sia-poster-create]").click();
  expect(calls.writes.at(-1)).toMatchObject({ method: "POST", path: "/intake/posters", body: { label: "가상 4블록 엘리베이터", complexSlug: "leaders-city-4", tearStrips: false, mgmtStamp: true } });
  const preview = page.locator("[data-sia-preview-stage] [data-intake-poster]");
  await expect(page.locator("[data-sia-preview-name]")).toHaveText("가상 4블록 엘리베이터");
  await expect(preview).toHaveAttribute("data-kind", "elevator");
  await expect(preview).toHaveAttribute("data-permit", "on");
  await expect(preview.locator("[data-ip-complex]")).toHaveText("리더스시티 4블록");
  expect((await preview.locator("[data-ip-qr-path]").getAttribute("d"))?.length).toBeGreaterThan(100);

  const door = page.locator(`[data-poster-id="${uuid(301)}"]`);
  await door.getByRole("button", { name: "다시 만들기" }).click();
  const writes = calls.writes.length;
  await expect(door).toContainText("옛 QR은 바로 막힙니다");
  await door.getByRole("button", { name: "새 주소 만들기" }).click();
  await expect(door.locator(".admin-form-status")).toContainText("새 주소를 만들었습니다");
  expect(calls.writes.slice(writes)).toEqual([{ method: "POST", path: `/intake/posters/${uuid(301)}/rotate`, search: "", body: { version: 1 } }]);
  await expect(door.locator(".sia-poster__url code")).toHaveText("leaderscityhappy.com/sell/?p=n3w9c4d3xe");
});

test("인쇄는 고른 포스터 한 장만 A4 한 쪽으로 나온다", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "PDF 만들기는 Chromium만");
  await open(page, { width: 1280 });
  await page.locator(`[data-poster-id="${uuid(302)}"]`).getByRole("button", { name: "미리 보기" }).click();
  await expect(page.locator("[data-sia-print] [data-intake-poster]")).toHaveAttribute("data-kind", "elevator");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-sia-print] [data-intake-poster]")).toBeVisible();
  await expect(page.locator("[data-sia-main]")).toBeHidden();
  await expect(page.locator(".admin-top, .admin-bar").first()).toBeHidden();
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  const pages = pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/gu) ?? [];
  expect(pages).toHaveLength(1);
});

for (const width of [360, 390, 1280]) {
  test(`${width}px: 목록·포스터 칸이 가로로 넘치지 않고 콘솔 오류가 없다`, async ({ page }) => {
    const { errors } = await open(page, { width });
    await card(page, 1).getByRole("button", { name: "열기" }).click();
    await card(page, 1).getByRole("button", { name: "손님으로 옮기기" }).click();
    await page.locator(`[data-poster-id="${uuid(301)}"]`).getByRole("button", { name: "미리 보기" }).click();
    await expect(page.locator("[data-sia-preview]")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test("휴대폰 알림 칸: 서버가 꺼져 있으면 준비 중만, 켜져 있으면 받는 기기 수와 시험 알림 단추가 보인다", async ({ page }) => {
  const off = await open(page);
  await expect(page.locator("[data-sia-push-state]")).toHaveText("휴대폰 알림은 아직 준비 중입니다.");
  await expect(page.locator("[data-sia-push-on]")).toBeHidden();
  await expect(page.locator("[data-sia-push-test]")).toBeHidden();
  expect(off.calls.writes.filter((call) => call.path.startsWith("/push-subscriptions"))).toEqual([]);

  await page.unrouteAll({ behavior: "ignoreErrors" });
  // 머리 없는 크롬은 알림 권한이 늘 '막힘'이라, 갤럭시 크롬 처음 상태(아직 묻지 않음)로 맞춘다.
  await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default" }));
  const on = await routeIntakeAdmin(page, { push: { enabled: true, count: 1, publicKey: "BI8UC4YPY95r9K0H37Xeyc_9DhcNhPHNpTS6fFR_M8s4aERAfR1AOAcGComiRzJv-51Enlm6m_zNgIGYXcArvoM" } });
  await page.goto(PAGE);
  await expect(page.locator("[data-sia-push-state]")).toHaveText("이 휴대폰: 받지 않음 · 알림 받는 기기 1대");
  await expect(page.locator("[data-sia-push-on]")).toBeVisible();
  await page.locator("[data-sia-push-test]").click();
  await expect(page.locator("[data-sia-push-status]")).toContainText("1대에 보냈습니다.");
  expect(on.writes.map((call) => `${call.method} ${call.path}`)).toEqual(["POST /push-subscriptions/test"]);
  expect(off.errors).toEqual([]);
});

test("휴대폰 알림 칸: 알림이 막혀 있으면 푸는 길을 보이고, 눌러서 막힘·창 닫기가 돌아오면 서로 다른 글로 알린다", async ({ page }) => {
  // 권한 값과 허용 창 답을 시험이 정한다(실제 크롬 창은 띄우지 않음).
  await page.addInitScript(() => {
    window.__perm = "denied";
    window.__answer = "denied";
    Object.defineProperty(Notification, "permission", { get: () => window.__perm });
    Notification.requestPermission = async () => {
      window.__perm = window.__answer;
      return window.__answer;
    };
  });
  const { calls, errors } = await open(page, { push: { enabled: true, count: 0, publicKey: "BI8UC4YPY95r9K0H37Xeyc_9DhcNhPHNpTS6fFR_M8s4aERAfR1AOAcGComiRzJv-51Enlm6m_zNgIGYXcArvoM" } });
  const state = page.locator("[data-sia-push-state]");
  const status = page.locator("[data-sia-push-status]");
  await expect(state).toContainText("단추를 다시 눌러도 묻지 않습니다");
  await expect(state).toContainText("주소창 왼쪽 표시 → '권한' → '알림'");
  await page.locator("[data-sia-push-on]").click();
  await expect(status).toHaveText("알림이 막혀 있어 켜지 못했습니다. 위 안내대로 알림을 허용한 뒤 다시 누르세요.");

  // 허용 창을 그냥 닫은 경우(아직 막히지 않음)
  await page.evaluate(() => {
    window.__perm = "default";
    window.__answer = "default";
  });
  await page.locator("[data-sia-push-on]").click();
  await expect(status).toHaveText("알림 허용 창에서 '허용'을 고르지 않아 켜지 못했습니다. 다시 눌러 '허용'을 고르세요.");
  await expect(state).toHaveText("이 휴대폰: 받지 않음 · 알림 받는 기기 0대");
  expect(calls.writes.filter((call) => call.path.startsWith("/push-subscriptions"))).toEqual([]);
  expect(errors).toEqual([]);
});

test("휴대폰 알림 칸: 홈 화면 앱에서 막혀 있으면 주소창 길 대신 크롬 사이트 설정 길을 '~해 보세요'로 보인다", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "denied" });
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      query === "(display-mode: standalone)" ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} } : original(query);
  });
  await open(page, { push: { enabled: true, count: 0, publicKey: "BI8UC4YPY95r9K0H37Xeyc_9DhcNhPHNpTS6fFR_M8s4aERAfR1AOAcGComiRzJv-51Enlm6m_zNgIGYXcArvoM" } });
  const state = page.locator("[data-sia-push-state]");
  await expect(state).toContainText("'사이트 설정' → '알림'에서 이 사이트를 허용해 보세요");
  await expect(state).not.toContainText("주소창");
});
