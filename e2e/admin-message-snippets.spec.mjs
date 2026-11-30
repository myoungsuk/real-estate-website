// 안내 문자 화면 '저장한 문구' 칸(중개날개 대조표 12위)을 진짜 업무 API(메모리 DB)에 이어 본다(테스트 체크리스트 T2-209).
// 칸을 열기 전에는 서버를 부르지 않음 → 새 문구 저장 → 메모에 넣기(미리보기 문장에 들어감) → 300자 넘으면 넣지 않음 → 고치기 → 지우기(한 번 더 물음).
// 문구는 모두 지어낸 값이다.
import { expect, test } from "@playwright/test";
import { CAL_NOW, collectErrors } from "./support/calendar-mock.mjs";
import { setupRealWorkApi } from "./support/real-work-api.mjs";

const PAGE = "/admin/work/messages/";

for (const width of [360, 1280]) {
  test(`${width}px: 저장한 문구는 열 때만 부르고, 새 문구를 저장해 특약 메모에 넣으면 미리보기 문장에 들어가며, 고치고 지울 수 있다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const assertNoErrors = collectErrors(page, expect);
    const api = await setupRealWorkApi(page, { now: CAL_NOW });
    await page.goto(PAGE);
    const box = page.locator("[data-ms-root]");
    const toggle = box.getByRole("button", { name: /저장한 문구 열기/u });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(box.locator("[data-ms-panel]")).toBeHidden();
    expect(api.calls, "열기 전에는 서버를 부르지 않음").toEqual([]);

    await toggle.click();
    await expect(box.locator("[data-ms-toggle]")).toHaveText(/^저장한 문구 접기/u);
    await expect(box.locator("[data-ms-empty]")).toHaveText("저장한 문구가 없습니다. 자주 쓰는 특약·안내문을 '새 문구 저장'으로 넣어 두세요.");
    await expect(box.locator("[data-ms-count]")).toHaveText("0 / 100개");
    expect(api.calls).toEqual(["GET /session", "GET /message-snippets"]);

    // 새 문구: 개인정보 꼴이면 서버를 부르지 않고 칸 아래에 알린다
    await box.getByRole("button", { name: "새 문구 저장" }).click();
    await box.locator("#ms-title").fill("가상 잔금 특약");
    await box.locator("#ms-body").fill("손님 010-1234-5678");
    await box.getByRole("button", { name: "문구 저장", exact: true }).click();
    await expect(box.locator('[data-cu-error="body"]')).toHaveText("주민등록번호·전화번호·이메일처럼 보이는 글자를 빼 주세요.");
    expect(api.calls.filter((call) => !call.startsWith("GET"))).toEqual([]);

    await box.locator("#ms-body").fill("잔금일까지 가상 조건을 확인한다.\n문의 010-2790-8675");
    await box.getByRole("button", { name: "문구 저장", exact: true }).click();
    await expect(box.locator("[data-ms-status]")).toHaveText("✓ '가상 잔금 특약'을(를) 저장했습니다.");
    await expect(box.locator("[data-ms-editor]")).toBeHidden();
    const row = box.locator(".ms-row");
    await expect(row).toHaveCount(1);
    await expect(row.locator(".ms-row__title")).toHaveText("가상 잔금 특약");
    await expect(row.locator(".ms-row__preview")).toHaveText("잔금일까지 가상 조건을 확인한다. · 문의 010-2790-8675");
    await expect(box.locator("[data-ms-toggle-count]")).toHaveText("(1개)");
    const stored = JSON.parse(api.rows("SELECT value_json FROM settings WHERE key = 'message_snippets'")[0].value_json);
    expect(stored.map(({ kind, title, body }) => ({ kind, title, body }))).toEqual([{ kind: "clause", title: "가상 잔금 특약", body: "잔금일까지 가상 조건을 확인한다.\n문의 010-2790-8675" }]);
    for (const call of api.calls) expect(call).not.toContain("가상");

    // 메모에 넣기 → 특약 메모 칸과 미리보기 문장
    await page.locator("#message-memo").fill("앞 메모");
    await row.getByRole("button", { name: "메모에 넣기: 가상 잔금 특약" }).click();
    await expect(page.locator("#message-memo")).toHaveValue("앞 메모\n잔금일까지 가상 조건을 확인한다.\n문의 010-2790-8675");
    await expect(page.locator("[data-message-preview]")).toHaveValue(/잔금일까지 가상 조건을 확인한다\./u);
    await expect(box.locator("[data-ms-status]")).toHaveText("✓ '가상 잔금 특약'을(를) 특약 메모에 넣었습니다. 미리보기 문장에 들어갔습니다.");

    // 300자를 넘으면 넣지 않는다
    await page.locator("#message-memo").fill("가".repeat(280));
    await row.getByRole("button", { name: "메모에 넣기: 가상 잔금 특약" }).click();
    await expect(box.locator("[data-ms-status]")).toContainText("특약 메모는 300자까지라 넣지 못했습니다");
    await expect(page.locator("#message-memo")).toHaveValue("가".repeat(280));

    // 고치기: 종류·제목을 바꾸면 거르기에 따라 보인다
    await row.getByRole("button", { name: "고치기: 가상 잔금 특약" }).click();
    await expect(box.locator("[data-ms-editor-title]")).toHaveText("문구 고치기");
    // 고치는 창은 그 줄 안에서 열린다(목록이 길어도 누른 자리에서 고침)
    await expect(row.locator("[data-ms-editor]")).toBeVisible();
    await box.locator("#ms-kind").selectOption("notice");
    await box.locator("#ms-title").fill("가상 방문 안내");
    await box.getByRole("button", { name: "고친 내용 저장" }).click();
    await expect(box.locator("[data-ms-status]")).toHaveText("✓ '가상 방문 안내'을(를) 저장했습니다.");
    await box.getByRole("button", { name: "특약", exact: true }).click();
    await expect(box.locator(".ms-row")).toHaveCount(0);
    await expect(box.locator("[data-ms-empty]")).toHaveText("특약으로 저장한 문구가 없습니다.");
    await box.getByRole("button", { name: "안내문", exact: true }).click();
    await expect(box.locator(".ms-row .ms-kind")).toHaveText("안내문");

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // 지우기: 고치는 창에서 한 번 더 물은 뒤
    await box.locator(".ms-row").getByRole("button", { name: "고치기: 가상 방문 안내" }).click();
    await expect(box.locator(".ms-row [data-ms-editor]")).toBeVisible();
    await box.getByRole("button", { name: "이 문구 지우기" }).click();
    await expect(box.locator("[data-ms-confirm]")).toContainText("되살릴 수 없습니다");
    await box.locator("[data-ms-confirm]").getByRole("button", { name: "지우기" }).click();
    await expect(box.locator("[data-ms-status]")).toHaveText("✓ '가상 방문 안내'을(를) 지웠습니다.");
    await expect(box.locator(".ms-row")).toHaveCount(0);
    expect(JSON.parse(api.rows("SELECT value_json FROM settings WHERE key = 'message_snippets'")[0].value_json)).toEqual([]);
    expect(api.rows("SELECT action, reason FROM audit_events WHERE action LIKE 'snippet.%' ORDER BY seq")).toEqual([
      { action: "snippet.create", reason: "kind=clause" },
      { action: "snippet.update", reason: "kind=notice" },
      { action: "snippet.delete", reason: "kind=notice" },
    ]);
    assertNoErrors();
  });
}

test("390px: 다른 화면에서 먼저 고쳤으면(version이 다름) 알리고 목록을 다시 불러오며, 고치던 글은 창에 남는다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const assertNoErrors = collectErrors(page, expect);
  const api = await setupRealWorkApi(page, { now: CAL_NOW });
  await page.goto(PAGE);
  const box = page.locator("[data-ms-root]");
  await box.getByRole("button", { name: /저장한 문구 열기/u }).click();
  await expect(box.locator("[data-ms-count]")).toHaveText("0 / 100개");
  // 화면이 목록을 읽은 뒤 다른 화면이 하나 넣은 것처럼
  const at = CAL_NOW.toISOString();
  api.run("INSERT INTO settings (key, value_json, updated_at) VALUES ('message_snippets', ?, ?), ('message_snippets_version', '1', ?)",
    JSON.stringify([{ id: "00000000-0000-4000-8000-0000000000d1", kind: "notice", title: "다른 화면 문구", body: "가상", createdAt: at, updatedAt: at }]), at, at);
  await box.getByRole("button", { name: "새 문구 저장" }).click();
  await box.locator("#ms-title").fill("늦은 문구");
  await box.locator("#ms-body").fill("가상 본문");
  await box.getByRole("button", { name: "문구 저장", exact: true }).click();
  await expect(box.locator("[data-ms-status]")).toContainText("다른 화면에서 먼저 고쳤습니다");
  await expect(box.locator(".ms-row .ms-row__title")).toHaveText("다른 화면 문구");
  await expect(box.locator("#ms-title")).toHaveValue("늦은 문구");
  // 고치던 글이 있으면 다른 창(다른 줄 '고치기'·'새 문구 저장')을 열어 버리지 않는다
  await box.locator(".ms-row").getByRole("button", { name: "고치기: 다른 화면 문구" }).click();
  await expect(box.locator("[data-ms-status]")).toHaveText("고치던 문구가 있습니다. 먼저 저장하거나 '그만두기'를 눌러 주세요.");
  await expect(box.locator("#ms-title")).toHaveValue("늦은 문구");
  await expect(box.locator(".ms-row [data-ms-editor]")).toHaveCount(0);
  await box.getByRole("button", { name: "문구 저장", exact: true }).click();
  await expect(box.locator("[data-ms-status]")).toHaveText("✓ '늦은 문구'을(를) 저장했습니다.");
  await expect(box.locator(".ms-row .ms-row__title")).toHaveText(["늦은 문구", "다른 화면 문구"]);
  assertNoErrors();
});
