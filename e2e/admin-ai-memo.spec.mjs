// 계약서 AI 결과 고르기 화면에서 '거래에 넣기'가 된 뒤 보이는 '손님 메모에 계약 요약 넣기' 칸(중개날개 대조표 판 4 9위 남은 절반, 2026-11-30)을 가짜 업무 API로 본다.
// 미리 채운 글은 화면에만 있고 '메모 넣기'를 눌러야 POST notes가 가는지, 고친 글이 그대로 가는지, 손님 여럿·실패·답 없음에서 두 번 넣지 않는지 본다.
// 계약서 결과·금액·이름은 모두 가상 값이고 실제 서버·D1·R2·OpenAI는 부르지 않는다.
import { expect, test } from "@playwright/test";
import {
  CUSTOMER_ID,
  DEAL_A,
  GROUP,
  REVIEW,
  collectErrors,
  envelope,
  expectNoTrace,
  expectStyledButtons,
  failure,
  overflowOf,
  reviewDeal,
  setup,
  shot,
  singleView,
  uuid,
} from "./support/ai-review-mock.mjs";

const OTHER = uuid(2);
const section = (page) => page.locator("[data-axm]");
const notePosts = (calls) => calls.writes.filter((item) => item.method === "POST" && item.path === "/notes");
const groups = () => new Map([[GROUP, [singleView()]]]);
const twoParties = () => envelope({
  deal: reviewDeal(),
  parties: [
    { customerId: CUSTOMER_ID, role: "buyer", displayName: "가상 손님 1" },
    { customerId: OTHER, role: "seller", displayName: "가상 손님 2" },
  ],
  events: [],
});
// 가짜 시계 한국 2026-11-23, 확정 응답(confirmed)의 거래: 계약일 2026-11-02·잔금 2026-12-30(AI 값을 고름)·거래금액 3억 5천만 원
const SUMMARY = [
  "[계약 요약] 가상숲1단지 84㎡ 매매",
  "거래 종류: 매매",
  "거래금액: 3억 5,000만 원",
  "계약일: 2026-11-02 (월)",
  "잔금: 2026-12-30 (수)",
  "계약서 AI 결과를 확인해 거래에 넣은 값입니다(2026-11-23).",
].join("\n");

// 한 번 읽기 묶음에서 세 칸을 AI 값으로 고르고 '확인으로 넘어가기' → '거래에 넣기'까지 간다(장부 칸 시험과 같은 길).
async function confirmReview(page) {
  await page.goto(REVIEW);
  await expect(page.locator("[data-axr-main]")).toBeVisible();
  for (const field of ["contractDate", "balanceDate", "priceWon"]) await page.locator(`[data-axr-chip='${field}:first']`).click();
  const next = page.locator("[data-axr-next]");
  await expect(next).toBeEnabled();
  await next.click();
  await expect(page.locator("[data-axr-title]")).toHaveText("거래에 넣기 전 확인");
  await next.click();
  await expect(page.locator("[data-axr-title]")).toHaveText("거래에 넣었습니다");
}

for (const width of [390, 1280]) {
  test(`폭 ${width}px: 거래에 넣은 값으로 계약 요약이 채워지고, 저절로 넣지 않으며, 고친 글이 '메모 넣기' 한 번에 POST notes 한 번으로 간다`, async ({ page }) => {
    const done = collectErrors(page);
    const calls = await setup(page, { width, ai: { groups: groups() } });
    await confirmReview(page);
    const box = section(page);
    await expect(box.locator("h2")).toHaveText("손님 메모에 계약 요약 넣기");
    const text = box.locator("[data-axm-body]");
    await expect(text).toHaveValue(SUMMARY);
    await expect(box.getByText("아직 메모에 넣지 않았습니다", { exact: false })).toBeVisible();
    await expect(box.locator(`[data-axm-customer='${CUSTOMER_ID}']`)).toBeChecked();
    const save = box.locator("[data-axm-save]");
    await expect(save).toHaveText("메모 넣기 (손님 1명)");
    expect((await save.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(notePosts(calls), "누르기 전에는 메모를 넣지 않음").toEqual([]);
    expect(calls.all.filter((line) => line.includes("/notes")), "칸을 만들 때 메모를 읽지도 않음").toEqual([]);
    expect(await overflowOf(page), "가로 넘침").toBe(0);
    await expectStyledButtons(page.locator("[data-axr-page]"), "메모 칸");
    await box.scrollIntoViewIfNeeded();
    await shot(page, `ai-memo-${width}-prefill.png`);
    // 폭이 바뀌어 화면을 다시 그려도 고친 글이 남는다.
    await text.fill(`${SUMMARY}\n가상 덧붙임: 잔금 전 관리비 정산`);
    await page.setViewportSize({ width: width === 390 ? 1280 : 390, height: 900 });
    await page.setViewportSize({ width, height: 900 });
    await expect(text).toHaveValue(`${SUMMARY}\n가상 덧붙임: 잔금 전 관리비 정산`);
    await save.click();
    await expect(box.locator("[data-axm-status]")).toHaveText("✓ 손님 1명의 메모에 계약 요약을 넣었습니다. 손님 카드 '메모'에서 보고 고칠 수 있습니다.");
    await expect(box.locator("[data-axm-status]")).toBeFocused();
    await expect(save).toBeHidden();
    await expect(text).toHaveJSProperty("readOnly", true);
    expect(notePosts(calls).map((item) => item.body)).toEqual([
      { body: `${SUMMARY}\n가상 덧붙임: 잔금 전 관리비 정산`, customerId: CUSTOMER_ID, dealId: DEAL_A },
    ]);
    expect(calls.writes.map((item) => item.path), "쓰기는 거래에 넣기 한 번 + 메모 한 번(장부는 누르지 않음)").toEqual([`/ai/jobs/${GROUP}/confirm`, "/notes"]);
    await shot(page, `ai-memo-${width}-done.png`);
    await expectNoTrace(page);
    done();
  });
}

test("손님 둘: 처음에는 손님 카드에서 온 손님만 고르고, 둘을 고르면 손님마다 한 번씩 보내며, 둘째가 막히면 다시 눌러 둘째만 보낸다", async ({ page }) => {
  const done = collectErrors(page);
  let second = 0;
  const calls = await setup(page, {
    ai: {
      groups: groups(),
      deal: twoParties,
      notes: { create: (body) => (body.customerId === OTHER && ++second === 1 ? failure(409, "VERSION_CONFLICT") : undefined) },
    },
  });
  await confirmReview(page);
  const box = section(page);
  await expect(box.locator(`[data-axm-customer='${CUSTOMER_ID}']`)).toBeChecked();
  await expect(box.locator(`[data-axm-customer='${OTHER}']`)).not.toBeChecked();
  await expect(box.getByText("가상 손님 2 (매도인)")).toBeVisible();
  await box.locator(`[data-axm-customer='${OTHER}']`).check();
  const save = box.locator("[data-axm-save]");
  await expect(save).toHaveText("메모 넣기 (손님 2명)");
  await save.click();
  await expect(box.locator("[data-axm-status]")).toContainText("손님 1명은 넣었고 가상 손님 2 손님은 넣지 못했습니다.");
  await expect(box.locator(`[data-axm-customer='${CUSTOMER_ID}']`)).toBeDisabled();
  await expect(box.getByText("가상 손님 1 (매수인) ✓ 넣음")).toBeVisible();
  await expect(save).toHaveText("메모 넣기 (손님 1명)");
  await save.click();
  await expect(box.locator("[data-axm-status]")).toHaveText("✓ 손님 2명의 메모에 계약 요약을 넣었습니다. 손님 카드 '메모'에서 보고 고칠 수 있습니다.");
  await expect(save).toBeHidden();
  expect(notePosts(calls).map((item) => item.body.customerId), "첫 손님은 한 번만").toEqual([CUSTOMER_ID, OTHER, OTHER]);
  done();
});

for (const [name, answer] of [["답 없이 끊김", "abort"], ["서버 5xx", failure(503, "STORAGE_UNAVAILABLE")]]) {
  test(`${name}: 들어갔는지 모르면 다시 보내지 않고 단추를 감추며, 글은 복사할 수 있게 남긴다`, async ({ page }) => {
    const done = collectErrors(page);
    const calls = await setup(page, { ai: { groups: groups(), notes: { create: () => answer } } });
    await confirmReview(page);
    const box = section(page);
    await box.locator("[data-axm-save]").click();
    await expect(box.locator("[data-axm-status]")).toHaveText("가상 손님 1 손님 메모는 답이 오지 않아 들어갔는지 확인하지 못했습니다. 손님 카드 '메모'에서 확인한 뒤, 없으면 위 글을 복사해 손님 카드에서 넣어 주세요.");
    await expect(box.locator("[data-axm-save]")).toBeHidden();
    await expect(box.locator("[data-axm-body]")).toHaveValue(SUMMARY);
    expect(notePosts(calls)).toHaveLength(1);
    done();
  });
}

test("글을 비우면 보내지 않고 칸에 까닭을 보인다", async ({ page }) => {
  const done = collectErrors(page);
  const calls = await setup(page, { ai: { groups: groups() } });
  await confirmReview(page);
  const box = section(page);
  await box.locator("[data-axm-body]").fill("   ");
  await box.locator("[data-axm-save]").click();
  await expect(box.locator("#axm-body-error")).toHaveText("메모 글을 넣어 주세요.");
  await expect(box.locator("[data-axm-body]")).toBeFocused();
  await expect(box.locator("[data-axm-body]")).toHaveAttribute("aria-invalid", "true");
  expect(notePosts(calls)).toEqual([]);
  done();
});
