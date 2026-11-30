// 매물 안내지 화면의 '한 단지 목록지'(중개날개 대조표 13위 PR 7a)를 본다. 서버를 부르지 않는 화면이라 관리 API는 모두 끊어 둔다.
// 사용자 답 2026-11-30 19:29:54 "전부 추천대로", 시안 승인 19:59:07 "다섯 다, 처음 흰 목록"·"둠".
// 매물은 공개 naver-listings.json 그대로이고(매일 동기화로 바뀌어 번호를 박지 않고 조건으로 고름), 넣는 소재지는 지어낸 값(가상동)이다.
// 담기·글 묶음 규칙은 tests/work-listing-list.test.mjs가 가상 매물로 늘 본다.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { listComplexKey } from "../src/lib/work/listing-list.mjs";
import { PAGE, SHORT_OF, collectErrors, fillApartment, overflowOf, pngSize, row, saleApartments, setup } from "./support/listing-paper-mock.mjs";

const complexes = JSON.parse(readFileSync(new URL("../src/data/complexes.json", import.meta.url), "utf8"))
  .filter((complex) => complex.status === "published")
  .map((complex) => ({ slug: complex.slug, name: complex.name, aliases: complex.aliases ?? [], status: complex.status }));
// 같은 단지 매매 아파트(층 숫자 있음)가 가장 많은 묶음과, 그 단지가 아닌 매매 아파트 하나.
const groups = new Map();
for (const item of saleApartments) {
  const key = listComplexKey(item.title, complexes).key;
  groups.set(key, [...(groups.get(key) ?? []), item]);
}
const [sameKey, same = []] = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
const otherComplex = saleApartments.find((item) => listComplexKey(item.title, complexes).key !== sameKey);
// 공동주택 명시사항을 다 채운다. 공개 자료에 방향이 없는 매물은 방향도 고른다(fillApartment는 방향 기준만 고름).
async function fillAll(page, id) {
  await fillApartment(page, id);
  const direction = row(page, id, "direction").locator("select");
  if (!(await direction.inputValue())) await direction.selectOption("남향");
}
const LIST_SHAPE_LABELS = ["흰 목록", "칠판", "과일가게 차양", "코르크판", "보라 밤"];

test("한 단지 목록지 1280px: 같은 단지 4건까지(5건째·다른 단지 잠금), 1건이면 막음, 빈 칸 하나면 막음, 모양 5개 PNG 1080×1350·listing-list-YYYYMMDD.png, '추천' 한 줄, 서버 요청·CSP 위반 0", async ({ page }) => {
  test.skip(same.length < 5, SHORT_OF("같은 단지의 층 숫자가 있는 매매 아파트", 5 - same.length));
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 1280);
  await page.goto(PAGE);
  const kind = (label) => page.getByRole("radio", { name: label });
  const shape = (label) => page.getByRole("radio", { name: label, exact: true });
  const status = page.locator("[data-lp-status]");
  const image = page.locator("[data-lp-image]");
  const download = page.locator("[data-lp-download]");
  await expect(kind("안내지·비교표(1 ~ 3건)")).toBeChecked();
  await expect(page.locator("[data-lp-help='list']")).toBeHidden();

  await kind("한 단지 목록지(2 ~ 4건)").check();
  await expect(page.locator("[data-lp-help='list']")).toBeVisible();
  await expect(page.locator("[data-lp-help='single']")).toBeHidden();
  await expect(page.locator("[data-lp-mode='list']")).toBeVisible();
  await expect(page.locator("[data-lp-mode='single']")).toBeHidden();
  await expect(shape("흰 목록"), "처음 모양은 흰 목록").toBeChecked();

  const [a, b, c, d, e] = same;
  await page.locator(`[data-lp-pick='${a.id}']`).click();
  await expect(page.locator("[data-lp-picked]")).toHaveText("담은 매물 1 / 4");
  const make = page.getByRole("button", { name: "목록지 그림 만들기" });
  await fillAll(page, a.id);
  await make.click();
  await expect(status).toHaveText("목록지는 2건부터 만듭니다. 1건은 '안내지·비교표'로 만들어 주세요.");
  await expect(download).toBeHidden();

  if (otherComplex) {
    await expect(page.locator(`[data-lp-pick='${otherComplex.id}']`), "다른 단지 잠금").toBeDisabled();
    await expect(page.locator(`[data-lp-item='${otherComplex.id}'] [data-lp-reason]`)).toHaveText("처음 담은 매물과 같은 단지·종류·거래 형태만 한 장에 실을 수 있습니다.");
  } else {
    test.info().annotations.push({ type: "부분 건너뜀", description: SHORT_OF("다른 단지 매매 아파트", 1) });
  }

  // '첫 매물 값 가져오기'는 2번째 칸부터 보이고, 소재지·종류·사용승인일·주차만 옮긴다.
  await expect(page.locator(`[data-lp-form='${a.id}'] .lp-form__copy`)).toBeHidden();
  await page.locator(`[data-lp-pick='${b.id}']`).click();
  const copyB = page.locator(`[data-lp-form='${b.id}'] .lp-form__copy`);
  await expect(copyB).toBeVisible();
  await copyB.click();
  await expect(row(page, b.id, "location").locator("input")).toHaveValue("대전광역시 동구 가상동 100");
  await expect(row(page, b.id, "approvalDate").locator("input")).toHaveValue("2010-05-01");
  await expect(row(page, b.id, "kind").locator("input[value='아파트']")).toBeChecked();
  await expect(row(page, b.id, "rooms").locator("input"), "방 수는 옮기지 않음").toHaveValue("");
  await expect(status).toContainText("2번 매물에 1번 매물의 소재지");

  for (const item of [c, d]) await page.locator(`[data-lp-pick='${item.id}']`).click();
  await expect(page.locator("[data-lp-picked]")).toHaveText("담은 매물 4 / 4");
  await expect(page.locator(`[data-lp-pick='${e.id}']`), "5건째 잠금").toBeDisabled();
  await expect(page.locator(`[data-lp-item='${e.id}'] [data-lp-reason]`)).toHaveText("목록지는 한 장에 4건까지 담을 수 있습니다.");

  for (const item of [b, c, d]) await fillAll(page, item.id);
  // 빈 칸 하나면 만들지 않는다.
  await row(page, d.id, "rooms").locator("input").fill("");
  await make.click();
  await expect(status).toContainText("4번 매물의 표시한 칸을 채우거나 고쳐 주세요");
  await expect(download).toBeHidden();
  await row(page, d.id, "rooms").locator("input").fill("3");

  // '추천'은 담은 줄만 고를 수 있다.
  const recommend = page.locator("#lp-recommend");
  await expect(recommend.locator("option")).toHaveText(["달지 않음", `1번 · ${a.title}`, `2번 · ${b.title}`, `3번 · ${c.title}`, `4번 · ${d.title}`]);
  await recommend.selectOption(c.id);

  await make.click();
  await expect(status).toHaveText(/^✓ 목록지 그림을 만들었습니다\(4건 · 작은 글 2[0-2]px\)/u);
  // 13위 PR 7b부터 1280px에서는 그림 칸 대신 편집 종이가 보이고, 감춘 그림 칸에도 같은 그림·대체 글이 있다.
  await expect(page.locator("[data-paper-edit]"), "편집 종이(7b)").toBeVisible();
  await expect(image).toBeHidden();
  await expect(image).toHaveAttribute("alt", /^매물 목록: .+ 매물 4건$/u);
  await expect(download).toHaveAttribute("download", "listing-list-20261120.png");
  const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
  expect(file.suggestedFilename(), "파일 이름에는 날짜만").toBe("listing-list-20261120.png");
  expect(pngSize(readFileSync(await file.path()))).toEqual({ width: 1080, height: 1350, signature: "PNG" });

  // 그림이 있을 때 모양을 바꾸면 다시 그린다. 자리가 모자라면 그림 없이 까닭을 알린다(20px 아래로 줄이지 않음).
  for (const label of LIST_SHAPE_LABELS.slice(1)) {
    const before = await image.getAttribute("src");
    await shape(label).check();
    await expect(status, label).toHaveText(/^✓ 목록지 그림을 만들었습니다|20px보다 작게 하지 않으므로/u);
    if (await download.isVisible()) {
      await expect.poll(() => image.getAttribute("src"), label).not.toBe(before);
      const src = await image.getAttribute("src");
      expect(pngSize(Buffer.from(src.split(",")[1], "base64")), label).toEqual({ width: 1080, height: 1350, signature: "PNG" });
    } else {
      await expect(download, label).toBeHidden();
      await shape("흰 목록").check();
      await make.click();
    }
  }

  // A4 인쇄
  await page.getByRole("button", { name: "종이로 뽑기(A4)" }).click();
  expect(await page.evaluate(() => window.__printed)).toEqual(["done"]);
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));

  // '추천'을 바꾸면 그림을 버린다.
  await recommend.selectOption("");
  await expect(download).toBeHidden();

  for (const width of [360, 390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflowOf(page), `${width}px 가로 넘침`).toBeLessThanOrEqual(0);
  }
  expect(page.url(), "주소에 입력값을 넣지 않음").toMatch(/\/admin\/work\/listing-paper\/$/u);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length]), "브라우저 저장소에 넣지 않음").toEqual([0, 0]);
  expect(apiCalls, "이 화면은 서버를 부르지 않음").toEqual([]);
  expect(violations, "운영 CSP 위반").toEqual([]);
  assertNoErrors();
});

test("만들 것 바꾸기 390px: 담은 것이 있으면 묻고, 그만두면 그대로, 바꾸면 담은 매물·넣은 값을 비움. 안내지 3건 상한은 그대로", async ({ page }) => {
  test.skip(same.length < 4, SHORT_OF("같은 단지의 층 숫자가 있는 매매 아파트", 4 - same.length));
  const assertNoErrors = collectErrors(page);
  const { apiCalls, violations } = await setup(page, 390);
  await page.goto(PAGE);
  const kind = (label) => page.getByRole("radio", { name: label });
  const [a, b] = same;
  await page.locator(`[data-lp-pick='${a.id}']`).click();
  await expect(page.locator("[data-lp-picked]")).toHaveText("담은 매물 1 / 3");

  // 그만두면 담은 매물·고른 값이 그대로
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toBe("만들 것을 바꾸면 담은 매물과 넣은 값을 모두 비웁니다. 바꿀까요?");
    return dialog.dismiss();
  });
  await kind("한 단지 목록지(2 ~ 4건)").click();
  await expect(kind("안내지·비교표(1 ~ 3건)")).toBeChecked();
  await expect(page.locator(`[data-lp-form='${a.id}']`)).toHaveCount(1);

  page.once("dialog", (dialog) => dialog.accept());
  await kind("한 단지 목록지(2 ~ 4건)").check();
  await expect(page.locator("[data-lp-form]")).toHaveCount(0);
  await expect(page.locator("[data-lp-picked]")).toHaveText("담은 매물 0 / 4");
  await page.locator(`[data-lp-pick='${a.id}']`).click();
  await page.locator(`[data-lp-pick='${b.id}']`).click();
  await expect(page.locator(`[data-lp-form='${b.id}'] .lp-form__copy`)).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await kind("안내지·비교표(1 ~ 3건)").check();
  await expect(page.locator("[data-lp-form]")).toHaveCount(0);
  await page.locator(`[data-lp-pick='${a.id}']`).click();
  await page.locator(`[data-lp-pick='${b.id}']`).click();
  await expect(page.locator(`[data-lp-form='${b.id}'] .lp-form__copy`), "안내지·비교표에는 '첫 매물 값 가져오기'가 없음").toBeHidden();
  await expect(page.getByRole("button", { name: "비교표 그림 만들기" })).toBeVisible();

  expect(await overflowOf(page), "390px 가로 넘침").toBeLessThanOrEqual(0);
  expect(apiCalls).toEqual([]);
  expect(violations).toEqual([]);
  assertNoErrors();
});
