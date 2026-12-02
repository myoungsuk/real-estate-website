import { expect, test } from "@playwright/test";
import { POSTER_4BLOCK, POSTER_5BLOCK, POSTER_DOOR, POSTER_OFF, SITE_KEY, responses, setupSell } from "./support/intake-mock.mjs";

// 공개 '집 내놓기 접수'(/sell/, 설계서 23장 PR ②). 가짜 접수 API·가짜 Turnstile만 쓴다(e2e/support/intake-mock.mjs).
// 접수 API가 404·4xx를 돌려주는 시험에서는 브라우저가 남기는 'Failed to load resource' 줄만 오류에서 뺀다.
function watchErrors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/u.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return () => expect(errors, "브라우저 콘솔 오류가 없어야 합니다").toEqual([]);
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const chip = (page, name) => page.locator("label.si__chip", { hasText: new RegExp(`^${name}$`, "u") });

test("/sell/: canonical /sell/·구글 태그 없음, 머리 메뉴 '집 내놓기'가 지금 화면으로 표시됨", async ({ page }) => {
  await setupSell(page);
  await page.goto("/sell/");
  await expect(page).toHaveTitle("대전 동구 아파트 집 내놓기 접수 | 행복한부동산");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/sell\/$/u);
  expect(await page.locator('script:not([src])').evaluateAll((items) => items.some((item) => item.textContent.includes("googletagmanager")))).toBe(false);
  await expect(page.locator('header a[href="/sell/"]')).toHaveCount(1);
  await expect(page.locator('header a[href="/sell/"]')).toHaveAttribute("aria-current", "page");
});

test("홈페이지 접수(주소에 p 없음): site 코드로 확인하고 미리 고른 단지 없이 세 칸 + 사람 확인을 보인다", async ({ page }) => {
  const assertNoErrors = watchErrors(page);
  const calls = await setupSell(page);
  await page.goto("/sell/");
  await expect(page.locator("[data-si-form-card]")).toBeVisible();
  await expect(page.locator("[data-si-checking]")).toBeHidden();
  expect(calls.gets).toEqual(["site"]);
  await expect(page.locator("[data-si-preset]")).toBeHidden();
  await expect(page.locator('input[name="si-complex"]:checked')).toHaveCount(0);
  await expect(page.locator("[data-fake-turnstile]")).toBeVisible();
  expect(await page.evaluate(() => window.__turnstileOptions)).toEqual({ sitekey: SITE_KEY, action: "intake" });
  await expect(page.locator("[data-si-more-box]")).toBeHidden();
  assertNoErrors();
});

test("엘리베이터 포스터 주소면 그 단지를 미리 고르고, 유리문 포스터면 고르지 않는다", async ({ page }) => {
  await setupSell(page);
  await page.goto(`/sell/?p=${POSTER_4BLOCK}`);
  await expect(page.locator("[data-si-preset]")).toBeVisible();
  await expect(page.locator('input[name="si-complex"][value="leaders-city-4"]')).toBeChecked();
  await page.goto(`/sell/?p=${POSTER_DOOR}`);
  await expect(page.locator("[data-si-form-card]")).toBeVisible();
  await expect(page.locator("[data-si-preset]")).toBeHidden();
  await expect(page.locator('input[name="si-complex"]:checked')).toHaveCount(0);
});

test("꺼 둔 포스터(404)·틀린 코드는 접수 칸 없이 전화만, 홈페이지 접수 404는 '전화로 접수' 글", async ({ page }) => {
  const assertNoErrors = watchErrors(page);
  const calls = await setupSell(page, { codes: { site: undefined } });
  await page.goto(`/sell/?p=${POSTER_OFF}`);
  await expect(page.locator("[data-si-off]")).toBeVisible();
  await expect(page.locator("[data-si-off-title]")).toHaveText("이 QR은 지금 쓰지 않습니다");
  await expect(page.locator("[data-si-form-card]")).toBeHidden();
  await expect(page.locator('[data-si-off] a[href^="tel:"]')).toBeVisible();
  await expect(page.locator("[data-si-retry]")).toBeHidden();
  // 사람 확인 스크립트는 살아 있는 주소에서만 부른다.
  expect(await page.evaluate(() => typeof window.turnstile)).toBe("undefined");

  await page.goto("/sell/?p=NOT-A-CODE");
  await expect(page.locator("[data-si-off-title]")).toHaveText("이 QR은 지금 쓰지 않습니다");
  expect(calls.gets).toEqual([POSTER_OFF]);

  await page.goto("/sell/");
  await expect(page.locator("[data-si-off-title]")).toHaveText("지금은 전화로 접수받고 있습니다");
  assertNoErrors();
});

test("확인 API가 5xx면 '열지 못했습니다'와 다시 열기 단추를 보인다", async ({ page }) => {
  await setupSell(page, { codes: { site: "error" } });
  await page.goto("/sell/");
  await expect(page.locator("[data-si-off-title]")).toHaveText("접수 화면을 열지 못했습니다");
  await expect(page.locator("[data-si-retry]")).toBeVisible();
});

test("세 칸 + 더 적기를 채워 보내면 설계서 23.6절 칸 이름으로 한 번 보내고 완료 화면을 보인다", async ({ page }) => {
  const assertNoErrors = watchErrors(page);
  const calls = await setupSell(page);
  await page.goto(`/sell/?p=${POSTER_5BLOCK}`);
  await chip(page, "월세").click();
  await page.locator("#si-phone").fill("01012345678");
  await expect(page.locator("#si-phone")).toHaveValue("010-1234-5678");
  await page.locator("[data-si-more]").click();
  // 5블록은 분양·공공임대가 섞인 단지: 공공임대 단추를 고르면 안내가 보이고 접수는 막지 않는다.
  const rentalChip = page.locator('[data-si-area-set="leaders-city-5"] input[data-si-area-kind="rental"]').first();
  await rentalChip.check({ force: true });
  await expect(page.locator("[data-si-rental]")).toContainText("공공임대 세대는");
  await page.locator("#si-dong").fill("503동");
  await page.locator("#si-ho").fill("1203");
  await page.locator("#si-price").fill("5000");
  await page.locator("#si-rent").fill("80");
  await expect(page.locator("[data-si-money]")).toHaveText("= 5,000만 원 / 월 80만 원");
  await chip(page, "6개월 안").click();
  await chip(page, "저녁").click();
  await page.locator("#si-name").fill("김 사장님");
  await page.locator("#si-memo").fill("세입자 있음");
  await page.locator("[data-si-notice]").check();
  await page.locator("[data-si-submit]").click();

  await expect(page.locator("[data-si-done]")).toBeVisible();
  await expect(page.locator("[data-si-done-phone]")).toHaveText("010-1234-5678");
  await expect(page.locator("[data-si-done-trade]")).toHaveText("월세");
  expect(calls.posts).toHaveLength(1);
  const { code, body, contentType } = calls.posts[0];
  expect(code).toBe(POSTER_5BLOCK);
  expect(contentType).toContain("application/json");
  const areaClass = Number(await rentalChip.getAttribute("data-area-class"));
  expect(body).toEqual({
    phone: "01012345678",
    ownerName: "김 사장님",
    dealKind: "monthly_rent",
    complexSlug: "leaders-city-5",
    place: "",
    dong: "503",
    ho: "1203",
    tenure: "public_rent",
    areaClass,
    priceMan: 5000,
    rentMan: 80,
    moveWhen: "within_6m",
    callTime: "evening",
    message: "세입자 있음",
    noticeAck: true,
    website: "",
    turnstileToken: "fake-token-1",
  });
  // 넣은 값은 화면 주소·브라우저 저장소에 남기지 않는다.
  expect(page.url()).not.toContain("0101234");
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))).toBe("{}{}");
  assertNoErrors();
});

test("전화번호가 없거나 안내 확인을 하지 않으면 보내지 않고 그 칸으로 간다", async ({ page }) => {
  const calls = await setupSell(page);
  await page.goto("/sell/");
  await page.locator("[data-si-submit]").click();
  await expect(page.locator("[data-si-status]")).toContainText("전화번호를 다시 확인해 주세요");
  await expect(page.locator("#si-phone")).toBeFocused();
  await page.locator("#si-phone").fill("010-2222-3333");
  await page.locator("[data-si-submit]").click();
  await expect(page.locator("[data-si-status]")).toContainText("안내를 읽었다고 체크해 주세요");
  await expect(page.locator("[data-si-notice]")).toBeFocused();
  expect(calls.posts).toHaveLength(0);
});

test("'그 외'는 소재지 글·전용면적 숫자를 보내고, '상담 뒤 정함'은 가격을 비워 보낸다", async ({ page }) => {
  const calls = await setupSell(page);
  await page.goto("/sell/");
  await chip(page, "매매").click();
  await chip(page, "그 외").click();
  await page.locator("#si-place").fill("천동 휴먼시아");
  await page.locator("#si-phone").fill("0421234567");
  await page.locator("[data-si-more]").click();
  await page.locator("#si-area").fill("84");
  await page.locator("#si-price").fill("30000");
  await page.locator("[data-si-price-later]").click();
  await expect(page.locator("#si-price")).toBeDisabled();
  await page.locator("[data-si-notice]").check();
  await page.locator("[data-si-submit]").click();
  await expect(page.locator("[data-si-done]")).toBeVisible();
  await expect(page.locator("[data-si-done-complex]")).toHaveText("천동 휴먼시아");
  const body = calls.posts[0].body;
  expect([body.complexSlug, body.place, body.areaClass, body.priceMan, body.rentMan, body.tenure]).toEqual([null, "천동 휴먼시아", 84, null, null, ""]);
});

test("단지 단추는 리더스시티 4·5블록·위드힐·천동휴먼시아·그 외이고, 이름 단추는 소재지 글에 그 이름을 실어 보낸다", async ({ page }) => {
  const calls = await setupSell(page);
  await page.goto("/sell/");
  await expect(page.locator('label.si__chip:has(input[name="si-complex"])')).toHaveText(["리더스시티 4블록", "리더스시티 5블록", "위드힐", "천동휴먼시아", "그 외"]);
  await chip(page, "전세").click();
  await chip(page, "위드힐").click();
  await expect(page.locator("[data-si-direct]")).toBeHidden();
  await page.locator("#si-phone").fill("010-2222-3333");
  await page.locator("[data-si-more]").click();
  await expect(page.locator("#si-area")).toBeVisible();
  await page.locator("#si-area").fill("59");
  await page.locator("[data-si-notice]").check();
  await page.locator("[data-si-submit]").click();
  await expect(page.locator("[data-si-done]")).toBeVisible();
  await expect(page.locator("[data-si-done-complex]")).toHaveText("위드힐");
  const body = calls.posts[0].body;
  expect([body.complexSlug, body.place, body.areaClass, body.tenure]).toEqual([null, "위드힐", 59, ""]);
});

test("서버 400(사람 확인 실패)은 새 표를 받아 다시 보내고, 429·503은 적은 글을 두고 전화·문자를 보인다", async ({ page }) => {
  const calls = await setupSell(page, {
    post: (_body, count) => {
      if (count === 1) return responses.failure(400, "INTAKE_CHECK_FAILED");
      if (count === 2) return responses.failure(429, "INTAKE_DAILY_LIMIT");
      if (count === 3) return responses.failure(503, "INTAKE_UNAVAILABLE");
      return null;
    },
  });
  await page.goto("/sell/");
  await page.locator("#si-phone").fill("01099998888");
  await page.locator("[data-si-notice]").check();
  await page.locator("[data-si-submit]").click();
  await expect(page.locator("[data-si-status]")).toContainText("사람 확인이 끝나지 않았거나");
  await expect(page.locator("[data-si-fail]")).toBeHidden();

  await page.locator("[data-si-submit]").click();
  await expect(page.locator("[data-si-status]")).toContainText("오늘은 접수가 많아");
  await expect(page.locator('[data-si-fail] a[href^="tel:"]')).toBeVisible();
  await expect(page.locator('[data-si-fail] a[href^="sms:"]')).toBeVisible();
  await expect(page.locator("#si-phone")).toHaveValue("010-9999-8888");

  await page.locator("[data-si-submit]").click();
  await expect(page.locator("[data-si-status]")).toContainText("보내지 못했습니다. 적어 주신 글은 그대로 있습니다");

  await page.locator("[data-si-submit]").click();
  await expect(page.locator("[data-si-done]")).toBeVisible();
  // 보낼 때마다 새 표(한 번만 쓰는 표)를 실었다.
  expect(calls.posts.map((item) => item.body.turnstileToken)).toEqual(["fake-token-1", "fake-token-2", "fake-token-3", "fake-token-4"]);
});

test("사람 확인 스크립트를 못 받으면 알리고 보내지 않는다", async ({ page }) => {
  const calls = await setupSell(page, { turnstile: "fail" });
  await page.goto("/sell/");
  await expect(page.locator("[data-si-turnstile-text]")).toContainText("사람 확인을 불러오지 못했습니다");
  await page.locator("#si-phone").fill("01011112222");
  await page.locator("[data-si-notice]").check();
  await page.locator("[data-si-submit]").click();
  await expect(page.locator('[data-si-fail] a[href^="tel:"]')).toBeVisible();
  expect(calls.posts).toHaveLength(0);
});

for (const width of [360, 390, 1280]) {
  test(`/sell/ ${width}px: 더 적기를 펼쳐도 가로 넘침이 없다`, async ({ page }) => {
    await setupSell(page, { width });
    await page.goto(`/sell/?p=${POSTER_5BLOCK}`);
    await page.locator("[data-si-more]").click();
    await chip(page, "월세").click();
    expect(await overflow(page), `${width}px 가로 넘침`).toBeLessThanOrEqual(1);
  });
}
