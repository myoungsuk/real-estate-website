// 손님·손님 카드·메모 창고(단계 2, /admin/work/customers/·customers/detail/·notes/)를 가짜 업무 API로 본다.
// 사용자 선택 2026-11-21 02:26:01: 목록 "A 한 열 카드", 카드 "A 차례대로", "손님 상세에 일정 함께 담기", 메뉴 "손님 화면 안 링크로만".
// 이름·전화·찾는 조건·메모는 모두 지어낸 값(가상 손님 n, 010-0000-000n)이고 실제 서버·D1은 부르지 않는다.
import { expect, test } from "@playwright/test";

const NOW = new Date("2026-11-21T03:00:00Z"); // 한국 12:00
const TODAY = "2026-11-21";
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const envelope = (data, status = 200) => ({ status, json: { ok: true, data, requestId: "test" } });
const failure = (status, code, details) => ({ status, json: { ok: false, error: { code, message: "시험 오류", retryable: false, ...(details ? { details } : {}) }, requestId: "test" } });

function customer(n, extra = {}) {
  return {
    id: uuid(n),
    displayName: `가상 손님 ${n}`,
    phoneDigits: `0100000000${n}`.slice(0, 11),
    needs: `가상숲${n}단지 84㎡ 매매, 4억 중반까지`,
    status: "consulting",
    lastContactOn: "2026-11-19",
    retentionUntil: "2027-11-19",
    version: 1,
    createdAt: "2026-11-01T01:00:00.000Z",
    updatedAt: `2026-11-${String(10 + n).padStart(2, "0")}T01:00:00.000Z`,
    ...extra,
  };
}
const event = (id, dealId, dueOn, title, doneAt = null) => ({ id: uuid(id), dealId, kind: "custom", dueOn, title, source: "manual", doneAt, version: 1 });
const note = (n, body, extra = {}) => ({ id: uuid(500 + n), customerId: null, dealId: null, body, source: "manual", fileId: null, version: 1, createdAt: `2026-11-2${n % 2}T0${n}:10:00.000Z`, updatedAt: `2026-11-2${n % 2}T0${n}:10:00.000Z`, ...extra });

function makeStore({ customers, count } = {}) {
  const list = customers ?? (count
    ? Array.from({ length: count }, (_, index) => customer(index + 1))
    : [
      customer(1),
      customer(2, { status: "contracting", needs: "가상강변마을 84㎡ 전세, 보증금 3억 안쪽" }),
      customer(3, { phoneDigits: null, status: "on_hold" }),
      customer(4, { status: "completed", lastContactOn: "2025-10-01", retentionUntil: "2026-10-01" }),
    ]);
  const deal1 = uuid(101);
  return {
    customers: list.map((item) => ({ ...item })),
    deals: {
      [uuid(1)]: [
        { id: deal1, title: "가상숲1단지 84㎡ 매매", dealType: "sale", status: "contracted", role: "buyer", version: 2, updatedAt: "2026-11-18T01:00:00.000Z", events: [event(201, deal1, "2026-11-10", "계약", "2026-11-10T03:00:00.000Z"), event(202, deal1, "2026-11-24", "중도금"), event(203, deal1, "2026-12-20", "잔금")] },
        { id: deal1, title: "가상숲1단지 84㎡ 매매", dealType: "sale", status: "contracted", role: "other", version: 2, updatedAt: "2026-11-18T01:00:00.000Z", events: [event(201, deal1, "2026-11-10", "계약", "2026-11-10T03:00:00.000Z"), event(202, deal1, "2026-11-24", "중도금"), event(203, deal1, "2026-12-20", "잔금")] },
        { id: uuid(102), title: "가상강변마을 59㎡ 전세", dealType: "jeonse", status: "open", role: "tenant", version: 1, updatedAt: "2026-11-17T01:00:00.000Z", events: [] },
      ],
    },
    notes: [
      note(1, "가상 손님 1 통화. 다음 주 토요일 방문.", { customerId: uuid(1) }),
      note(2, "모르는 번호 010-0000-0009 전화. 천동 59㎡ 전세 찾음."),
      note(3, "가상숲2단지 관리사무소: 주차 1.2대."),
    ],
  };
}

// 늘 같은 시각에서 시작하고 실제 서버는 부르지 않는다(맞지 않는 관리 API는 503).
// failCustomerReadAfterNote: 손님 메모 저장(POST /notes) 바로 뒤의 손님 카드 읽기 한 번만 503으로 실패시킨다.
// failCustomerReadAfterDeal: 새 거래 저장(POST /deals) 바로 뒤의 손님 카드 읽기 한 번만 503으로 실패시킨다.
// loseDealReply: 새 거래를 만든 뒤 답을 보내지 않고 연결을 끊는다(fetch TypeError). 그 횟수만큼 한 번씩.
// lostDealChange: 답을 끊는 거래만 손님 카드에 이 값(dealType·role)으로 바꿔 넣는다(보낸 값과 다른 거래가 생긴 경우).
async function setup(page, { width = 390, enabled = true, filesEnabled = false, aiEnabled = false, store = makeStore(), patchConflict = false, failCustomerReadAfterNote = false, failCustomerReadAfterDeal = false, loseDealReply = 0, lostDealChange = null } = {}) {
  await page.clock.install({ time: NOW });
  await page.setViewportSize({ width, height: 900 });
  const calls = { all: [], writes: [] };
  let nextId = 900;
  let failNextCustomerRead = false;
  await page.route("**/api/admin/**", (route) => route.fulfill(failure(503, "TEST_OFFLINE")));
  await page.route("**/api/admin/v1/work/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname.replace(/^.*\/api\/admin\/v1\/work/u, "");
    calls.all.push(`${method} ${path}${url.search}`);
    const body = method === "GET" ? null : request.postDataJSON();
    if (method !== "GET") {
      calls.writes.push({ method, path, body, csrf: request.headers()["x-admin-csrf"] ?? null, type: request.headers()["content-type"] ?? "" });
      if (request.headers()["x-admin-csrf"] !== "test-csrf") return route.fulfill(failure(403, "CSRF_INVALID"));
    }
    if (path === "/session") return route.fulfill(envelope({ enabled, filesEnabled, aiEnabled, administrator: "시험 관리자", csrfToken: enabled ? "test-csrf" : null, schemaVersion: enabled ? 4 : null }));
    if (!enabled) return route.fulfill(failure(503, "WORK_DISABLED"));

    if (path === "/customers" && method === "GET") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const status = url.searchParams.get("status");
      const digits = /^[\d\s-]+$/u.test(q) ? q.replace(/\D/gu, "") : "";
      const found = store.customers
        .filter((item) => !status || item.status === status)
        .filter((item) => !q || item.displayName.toLowerCase().includes(q) || item.needs.toLowerCase().includes(q) || (digits.length >= 3 && (item.phoneDigits ?? "").includes(digits)))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const start = Number(url.searchParams.get("cursor") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 20);
      const items = found.slice(start, start + limit);
      return route.fulfill(envelope({ items, nextCursor: start + limit < found.length ? String(start + limit) : null }));
    }
    // 한 칸 찾기의 메모·일정(이 시험 묶음은 손님 목록만 보므로 빈 결과. 실제 업무 API로 도는 시험은 admin-search.spec.mjs)
    if (path === "/search" && method === "GET") {
      return route.fulfill(envelope({ mode: "text", customers: [], notes: [], events: [], appointments: [], files: [], more: { customers: false, notes: false, events: false, appointments: false }, scanLimited: false }));
    }
    if (path === "/customers" && method === "POST") {
      const created = customer(nextId++, { ...body, phoneDigits: body.phoneDigits ?? null, lastContactOn: TODAY, retentionUntil: "2027-11-21", updatedAt: "2026-11-21T03:00:00.000Z" });
      created.displayName = body.displayName;
      store.customers.push(created);
      return route.fulfill(envelope({ customer: created }, 201));
    }
    const customerMatch = path.match(/^\/customers\/([^/]+)$/u);
    if (customerMatch) {
      const index = store.customers.findIndex((item) => item.id === decodeURIComponent(customerMatch[1]));
      if (index < 0) return route.fulfill(failure(404, "NOT_FOUND"));
      const current = store.customers[index];
      if (method === "GET") {
        if (failNextCustomerRead) {
          failNextCustomerRead = false;
          return route.fulfill(failure(503, "TEST_OFFLINE"));
        }
        return route.fulfill(envelope({ customer: current, deals: store.deals[current.id] ?? [], notes: store.notes.filter((item) => item.customerId === current.id), files: [] }));
      }
      if (method === "PATCH") {
        if (patchConflict || body.version !== current.version) {
          patchConflict = false;
          store.customers[index] = { ...current, needs: "다른 화면에서 고친 조건", version: current.version + 1 };
          return route.fulfill(failure(409, "VERSION_CONFLICT"));
        }
        const { version, ...changes } = body;
        store.customers[index] = { ...current, ...changes, version: version + 1 };
        return route.fulfill(envelope({ customer: store.customers[index] }));
      }
      if (method === "DELETE") {
        if (body.confirmName !== current.displayName) return route.fulfill(failure(400, "CONFIRMATION_MISMATCH"));
        store.customers.splice(index, 1);
        const removed = store.notes.filter((item) => item.customerId === current.id).length;
        store.notes = store.notes.filter((item) => item.customerId !== current.id);
        return route.fulfill(envelope({ deleted: { customers: 1, deals: 1, notes: removed, files: 0, tasks: 2 }, kept: { notes: 1 }, trash: { batchId: uuid(990), purgeAfter: "2026-11-28T03:00:00.000Z" } }));
      }
    }
    if (path === "/notes" && method === "GET") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const items = store.notes
        .filter((item) => url.searchParams.get("inbox") !== "1" || (!item.customerId && !item.dealId))
        .filter((item) => !q || item.body.toLowerCase().includes(q))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return route.fulfill(envelope({ items, nextCursor: null }));
    }
    // 메모 창고 폴더·태그(폴더·태그 시험은 admin-notes.spec.mjs, 여기서는 빈 폴더·빈 태그만)
    if (path === "/note-folders" && method === "GET") return route.fulfill(envelope({ items: [], unfiledCount: store.notes.filter((item) => !item.customerId && !item.dealId).length, max: 30 }));
    if (path === "/note-tags" && method === "GET") return route.fulfill(envelope({ items: [] }));
    if (path === "/notes" && method === "POST") {
      const created = note(0, body.body, { id: uuid(nextId++), customerId: body.customerId ?? null, createdAt: "2026-11-21T03:00:00.000Z", updatedAt: "2026-11-21T03:00:00.000Z" });
      store.notes.push(created);
      const owner = store.customers.find((item) => item.id === body.customerId);
      if (owner) owner.lastContactOn = TODAY;
      if (owner && failCustomerReadAfterNote) failNextCustomerRead = true;
      return route.fulfill(envelope({ note: created }, 201));
    }
    const noteMatch = path.match(/^\/notes\/([^/]+)$/u);
    if (noteMatch) {
      const index = store.notes.findIndex((item) => item.id === decodeURIComponent(noteMatch[1]));
      if (index < 0) return route.fulfill(failure(404, "NOT_FOUND"));
      if (method === "PATCH") {
        const { version, ...changes } = body;
        if (version !== store.notes[index].version) return route.fulfill(failure(409, "VERSION_CONFLICT"));
        store.notes[index] = { ...store.notes[index], ...changes, version: version + 1 };
        return route.fulfill(envelope({ note: store.notes[index] }));
      }
      if (method === "DELETE") {
        store.notes.splice(index, 1);
        return route.fulfill(envelope({ deleted: true, trash: { batchId: uuid(991), purgeAfter: "2026-11-28T03:00:00.000Z" } }));
      }
    }
    // 새 거래(서버 parseDealCreate와 같은 필수 칸: 제목·거래 종류·물건 종류, 오피스텔이면 일정 판정, 참여자 손님이 있어야 함)
    if (path === "/deals" && method === "POST") {
      const bad = ["title", "dealType", "propertyKind"].filter((key) => !body[key]);
      if ((body.propertyKind === "officetel") !== Boolean(body.scheduleTarget)) bad.push("scheduleTarget");
      if (!(body.parties ?? []).every((party) => store.customers.some((item) => item.id === party.customerId))) bad.push("parties");
      if (bad.length > 0) return route.fulfill(failure(400, "VALIDATION_FAILED", bad.slice(0, 1)));
      const deal = { id: uuid(nextId++), title: body.title, dealType: body.dealType, saleKind: body.dealType === "sale" ? "sale" : null, propertyKind: body.propertyKind, scheduleTarget: body.scheduleTarget ?? null, propertyLabel: "", priceWon: null, depositWon: null, monthlyRentWon: null, contractOn: null, middlePaymentOn: null, balanceOn: null, status: "open", version: 1, createdAt: "2026-11-21T03:00:00.000Z", updatedAt: "2026-11-21T03:00:00.000Z" };
      store.createdDeals = [...(store.createdDeals ?? []), deal];
      const change = loseDealReply > 0 ? lostDealChange ?? {} : {};
      for (const party of body.parties) {
        store.deals[party.customerId] = [{ id: deal.id, title: deal.title, dealType: deal.dealType, status: deal.status, role: party.role, version: 1, updatedAt: deal.updatedAt, events: [], files: [], ...change }, ...(store.deals[party.customerId] ?? [])];
      }
      if (failCustomerReadAfterDeal) failNextCustomerRead = true;
      if (loseDealReply > 0) {
        loseDealReply -= 1;
        return route.abort("failed");
      }
      return route.fulfill(envelope({ deal, parties: body.parties.map((party) => ({ ...party, displayName: store.customers.find((item) => item.id === party.customerId).displayName })) }, 201));
    }
    // 새로 만든 거래의 '장부 보기'(거래 하나 + 그 거래의 장부 줄, 줄은 아직 없음)
    const dealMatch = path.match(/^\/deals\/([^/]+)$/u);
    const created = dealMatch && (store.createdDeals ?? []).find((item) => item.id === decodeURIComponent(dealMatch[1]));
    if (created && method === "GET") return route.fulfill(envelope({ deal: created, parties: [], events: [], notes: [], files: [] }));
    if (path === "/ledger" && method === "GET" && (store.createdDeals ?? []).some((item) => item.id === url.searchParams.get("dealId"))) return route.fulfill(envelope({ items: [], nextCursor: null }));
    return route.fulfill(failure(404, "NOT_FOUND"));
  });
  return calls;
}

function collectErrors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && !/Failed to load resource/u.test(message.text())) errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return () => expect(errors, "브라우저 콘솔 오류가 없어야 합니다").toEqual([]);
}
const overflowOf = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// 화면 주소·브라우저 저장소에 손님 이름·전화가 남지 않았는지
async function expectNoPersonalTrace(page) {
  const url = decodeURIComponent(page.url());
  expect(url).not.toMatch(/가상 손님|0100000000|가상숲/u);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
}

test("업무 세션이 꺼져 있으면 손님·손님 카드·메모 창고 모두 켜지지 않았다고 알리고 손님 자료는 부르지 않는다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 360, enabled: false });
  for (const path of ["/admin/work/customers/", `/admin/work/customers/detail/?id=${uuid(1)}`, "/admin/work/notes/"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "손님 자료 저장이 아직 켜지지 않았습니다" })).toBeVisible();
    await expect(page.getByRole("link", { name: "도구 모음으로" })).toBeVisible();
  }
  expect(calls.all).toEqual(["GET /session", "GET /session", "GET /session"]);
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  assertNoErrors();
});

for (const width of [360, 390, 1280]) {
  test(`손님 목록 ${width}px: 한 열 카드, 상태 거르기·찾기는 서버에 묻고, 0건이면 까닭과 지우기 단추, 가로 넘침 없음`, async ({ page }) => {
    const assertNoErrors = collectErrors(page);
    const calls = await setup(page, { width });
    await page.goto("/admin/work/customers/");
    const cards = page.locator(".cu-card");
    await expect(cards).toHaveCount(4);
    await expect(page.locator("[data-cu-count]")).toHaveText("손님 4명 · 최근 고친 순");
    await expect(cards.first().locator(".cu-card__name")).toHaveText("가상 손님 4");
    await expect(cards.first().locator(".cu-cleanup")).toHaveText("정리할 때 지남");
    await expect(cards.nth(1).locator(".cu-card__nophone")).toHaveText("전화번호 없음");
    await expect(cards.nth(3).locator(".cu-card__call")).toHaveAttribute("href", "tel:01000000001");
    await expect(cards.nth(3).locator(".cu-card__link")).toHaveAttribute("href", `/admin/work/customers/detail/?id=${uuid(1)}`);
    await expect(page.getByRole("link", { name: "메모 창고", exact: true })).toHaveAttribute("href", "/admin/work/notes/");
    // 메뉴: '손님'이 지금 화면, 메모 창고는 메뉴에 없음
    await expect(page.locator('.admin-subtabs a[href="/admin/work/customers/"], .admin-menu a[href="/admin/work/customers/"]').first()).toHaveAttribute("aria-current", "page");
    await expect(page.locator('.admin-subtabs a[href="/admin/work/notes/"], .admin-menu a[href="/admin/work/notes/"]')).toHaveCount(0);
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: "계약 진행" }).click();
    await expect(cards).toHaveCount(1);
    await expect(page.getByRole("button", { name: "계약 진행" })).toHaveAttribute("aria-pressed", "true");
    expect(calls.all.at(-1)).toBe("GET /customers?status=contracting&limit=20");
    await page.getByRole("button", { name: "전체", exact: true }).click();
    await page.locator("#cu-q").fill(" 0000-0003 ");
    await page.locator("#cu-q").press("Enter");
    await expect(cards).toHaveCount(0);
    // 찾기 한 번에 손님 목록과 메모·일정 찾기를 함께 부른다(두 요청의 순서는 정하지 않음).
    await expect.poll(() => calls.all.map((call) => decodeURIComponent(call)).slice(-2).sort()).toEqual([
      "GET /customers?q=0000-0003&limit=20",
      "GET /search?q=0000-0003&types=notes,events,appointments",
    ]);
    await expect(page.getByRole("heading", { name: "찾는 손님이 없습니다" })).toBeVisible();
    await expect(page.locator("[data-cu-found-text]")).toHaveText("메모·일정에서는 찾은 것이 없습니다.");
    await page.locator("[data-cu-empty-clear]").click();
    await expect(cards).toHaveCount(4);
    await expect(page.locator("#cu-q")).toHaveValue("");
    await expectNoPersonalTrace(page);
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    assertNoErrors();
  });
}

test("손님 목록: 20명씩 보이고 '20명 더 보기'로 다음을 이어 붙이며, 손님이 없으면 '새 손님' 단추를 보인다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 360, store: makeStore({ count: 23 }) });
  await page.goto("/admin/work/customers/");
  await expect(page.locator(".cu-card")).toHaveCount(20);
  await expect(page.locator("[data-cu-count]")).toHaveText("손님 20명 이상 · 최근 고친 순");
  await page.getByRole("button", { name: "20명 더 보기" }).click();
  await expect(page.locator(".cu-card")).toHaveCount(23);
  await expect(page.getByRole("button", { name: "20명 더 보기" })).toBeHidden();
  expect(calls.all.at(-1)).toBe("GET /customers?cursor=20&limit=20");

  await setup(page, { width: 360, store: makeStore({ customers: [] }) });
  await page.goto("/admin/work/customers/");
  await expect(page.getByRole("heading", { name: "아직 손님이 없습니다" })).toBeVisible();
  await page.locator("[data-cu-empty-new]").click();
  await expect(page.locator("#cu-new-name")).toBeFocused();
  assertNoErrors();
});

test("새 손님: 이름이 비면 칸 아래 오류, 저장은 CSRF 머리말과 숫자만 남긴 전화로 보내고 '손님 카드 열기'는 무작위 ID 주소", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 390 });
  await page.goto("/admin/work/customers/");
  await page.getByRole("button", { name: "새 손님" }).click();
  await expect(page.locator("#cu-new-name")).toBeFocused();
  await page.getByRole("button", { name: "손님 저장" }).click();
  await expect(page.locator("#cu-new-name-error")).toContainText("이름을 넣어 주세요");
  await expect(page.locator("#cu-new-name")).toHaveAttribute("aria-invalid", "true");
  expect(calls.writes).toEqual([]);

  await page.locator("#cu-new-name").fill("가상 손님 9");
  await page.locator("#cu-new-phone").fill("010-0000-0009");
  await page.locator("#cu-new-needs").fill("천동 59㎡ 전세");
  await page.getByRole("radio", { name: "계약 진행" }).check();
  await page.getByRole("button", { name: "손님 저장" }).click();
  await expect(page.locator("[data-cu-done-text]")).toHaveText("✓ '가상 손님 9'을(를) 넣었습니다.");
  expect(calls.writes).toEqual([{ method: "POST", path: "/customers", body: { displayName: "가상 손님 9", phoneDigits: "01000000009", needs: "천동 59㎡ 전세", status: "contracting" }, csrf: "test-csrf", type: "application/json" }]);
  await expect(page.locator("[data-cu-done-link]")).toHaveAttribute("href", `/admin/work/customers/detail/?id=${uuid(900)}`);
  await expect(page.locator(".cu-card")).toHaveCount(5);
  await expect(page.locator(".cu-card").first().locator(".cu-card__name")).toHaveText("가상 손님 9");
  await expect(page.locator("[data-cu-new-panel]")).toBeHidden();
  await expectNoPersonalTrace(page);
  assertNoErrors();
});

for (const width of [360, 1280]) {
  test(`손님 카드 ${width}px: 기본 정보 → 다시 연락할 날 → 거래·일정(역할 둘인 거래는 하나로) → 메모 → 사진, 메모 저장은 손님 ID와 함께`, async ({ page }) => {
    const assertNoErrors = collectErrors(page);
    const calls = await setup(page, { width });
    await page.goto(`/admin/work/customers/detail/?id=${uuid(1)}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 1");
    await expect(page).toHaveTitle("손님 카드 | 행복한부동산 관리자");
    await expect(page.locator("[data-cu-call]")).toHaveAttribute("href", "tel:01000000001");
    await expect(page.locator("[data-cu-sms]")).toHaveAttribute("href", "sms:01000000001");
    await expect(page.locator("[data-cu-phone]")).toHaveText("010-0000-0001");
    await expect(page.locator("[data-cu-contact-on]")).toHaveText("11. 19. · 2일 전");
    const titles = await page.locator(".cu-block__title").evaluateAll((nodes) => nodes.map((node) => node.firstChild.textContent.trim()));
    expect(titles).toEqual(["기본 정보", "다시 연락할 날", "거래·일정", "메모", "사진"]);
    const deals = page.locator(".cu-deal");
    await expect(deals).toHaveCount(2);
    await expect(page.locator("[data-cu-deals-count]")).toHaveText("2건");
    await expect(deals.first().locator(".cu-deal__meta")).toHaveText("매매 · 매수인·기타 · 계약함");
    await expect(deals.first().locator(".cu-event")).toHaveText(["11. 10.계약✓ 끝남", "11. 24.중도금3일 남음", "12. 20.잔금29일 남음"]);
    await expect(deals.nth(1)).toContainText("아직 일정이 없습니다.");
    await expect(page.locator("[data-ph-off]")).toContainText("파일 저장소가 아직 켜지지 않았습니다");
    await expect(page.locator(".cu-notes .cu-memo")).toHaveCount(1);
    const bar = page.locator("[data-cu-bar]");
    if (width < 980) {
      await expect(bar).toBeVisible();
      await page.getByRole("button", { name: "메모 추가" }).click();
      await expect(page.locator("#cu-memo")).toBeFocused();
    } else {
      await expect(bar).toBeHidden();
      const [side, main] = await Promise.all([page.locator(".cu-two__side").boundingBox(), page.locator(".cu-two__main").boundingBox()]);
      expect(side.x + side.width, "PC는 기본 정보가 왼쪽").toBeLessThanOrEqual(main.x);
    }
    await page.locator("#cu-memo").fill("가상 손님 1 통화. 잔금일 확인함.");
    await page.getByRole("button", { name: "메모 저장" }).click();
    await expect(page.locator("[data-cu-memo-status]")).toHaveText("✓ 메모를 저장했습니다.");
    expect(calls.writes.at(-1)).toMatchObject({ method: "POST", path: "/notes", body: { body: "가상 손님 1 통화. 잔금일 확인함.", customerId: uuid(1) }, csrf: "test-csrf" });
    await expect(page.locator(".cu-notes .cu-memo")).toHaveCount(2);
    await expect(page.locator("[data-cu-contact-on]")).toHaveText("11. 21. · 오늘");
    await expect(page.locator("#cu-memo")).toHaveValue("");
    await expectNoPersonalTrace(page);
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    assertNoErrors();
  });
}

test("손님 카드 고치기: 바뀐 칸과 version만 보내고, 다른 화면이 먼저 고쳤으면(409) 저장하지 않고 '다시 불러오기'로 새 내용을 채운다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 390, patchConflict: true });
  await page.goto(`/admin/work/customers/detail/?id=${uuid(1)}`);
  await page.getByRole("button", { name: "고치기" }).click();
  await expect(page.locator("#cu-edit-name")).toHaveValue("가상 손님 1");
  await expect(page.locator("#cu-edit-phone")).toHaveValue("010-0000-0001");
  await page.getByRole("button", { name: "고친 내용 저장" }).click();
  await expect(page.locator("[data-cu-edit-status]")).toHaveText("바뀐 것이 없습니다.");
  expect(calls.writes).toEqual([]);

  await page.getByRole("radio", { name: "계약 진행" }).check();
  await page.getByRole("button", { name: "고친 내용 저장" }).click();
  await expect(page.locator("[data-cu-edit-status]")).toContainText("다른 화면에서 먼저 고쳐서");
  expect(calls.writes.at(-1)).toMatchObject({ method: "PATCH", path: `/customers/${uuid(1)}`, body: { version: 1, status: "contracting" } });
  await page.locator("[data-cu-edit-reload]").click();
  await expect(page.locator("#cu-edit-needs")).toHaveValue("다른 화면에서 고친 조건");
  await page.getByRole("radio", { name: "계약 진행" }).check();
  await page.locator("#cu-edit-phone").fill("");
  await page.getByRole("button", { name: "고친 내용 저장" }).click();
  await expect(page.locator("[data-cu-basic-status]")).toHaveText("✓ 고친 내용을 저장했습니다.");
  expect(calls.writes.at(-1).body).toEqual({ version: 2, phoneDigits: null, status: "contracting" });
  await expect(page.locator("[data-cu-head-status] .cu-status")).toHaveText("계약 진행");
  await expect(page.locator("[data-cu-contact]")).toBeHidden();
  await expect(page.locator("[data-cu-phone]")).toHaveText("없음");
  assertNoErrors();
});

test("손님 카드 메모: 저장은 됐는데 다시 읽기만 실패하면 '저장했습니다'와 '다시 불러오기'를 보이고, 메모는 한 번만 보낸다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 360, failCustomerReadAfterNote: true });
  await page.goto(`/admin/work/customers/detail/?id=${uuid(1)}`);
  await expect(page.locator(".cu-notes .cu-memo")).toHaveCount(1);
  const status = page.locator("[data-cu-memo-status]");
  const reload = page.locator("[data-cu-memo-reload]");
  await expect(reload).toBeHidden();
  await page.locator("#cu-memo").fill("가상 손님 1 통화. 다시 읽기 실패 시험.");
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(status).toContainText("메모는 저장했습니다");
  await expect(status).not.toContainText("저장하지 못했습니다");
  await expect(page.locator("#cu-memo")).toHaveValue("");
  await expect(reload).toBeVisible();
  await expect(page.locator(".cu-notes .cu-memo")).toHaveCount(1);
  await reload.click();
  await expect(status).toHaveText("✓ 손님 카드를 새로 읽었습니다.");
  await expect(reload).toBeHidden();
  await expect(page.locator(".cu-notes .cu-memo")).toHaveCount(2);
  await expect(page.locator("[data-cu-contact-on]")).toHaveText("11. 21. · 오늘");
  expect(calls.writes.filter((write) => write.path === "/notes")).toHaveLength(1);
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  assertNoErrors();
});

test("손님 지우기: 이름이 한 글자라도 다르면 '지우기'가 눌리지 않고, 똑같이 넣으면 confirmName으로 지운 뒤 남긴 메모를 알린다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 360 });
  await page.goto(`/admin/work/customers/detail/?id=${uuid(1)}`);
  await page.getByRole("button", { name: "손님 지우기" }).click();
  await expect(page.locator("#cu-delete-confirm")).toBeFocused();
  await expect(page.locator("[data-cu-delete-name]")).toHaveText("'가상 손님 1'");
  const go = page.locator("[data-cu-delete-go]");
  await page.locator("#cu-delete-confirm").fill("가상손님 1");
  await expect(go).toBeDisabled();
  await page.locator("#cu-delete-confirm").fill("가상 손님 1");
  await expect(go).toBeEnabled();
  await go.click();
  await expect(page.getByRole("heading", { name: "손님을 휴지통으로 옮겼습니다" })).toBeVisible();
  await expect(page.locator("[data-cu-gone-text]")).toContainText("메모 1개는 그 거래 기록이라 남겼습니다");
  await expect(page.locator("[data-cu-gone-text]")).toContainText("할 일 2개");
  // 휴지통(시안 2026-11-22 14:42:41): 되살릴 수 있는 마지막 날과 '휴지통 보기'(주 단추, 먼저 포커스)
  await expect(page.locator("[data-cu-gone-text]")).toContainText("11월 28일(토)까지 휴지통에서 되살릴 수 있습니다.");
  await expect(page.getByRole("link", { name: "휴지통 보기" })).toBeFocused();
  await expect(page.getByRole("link", { name: "휴지통 보기" })).toHaveAttribute("href", "/admin/work/trash/");
  await expect(page.getByRole("link", { name: "손님 목록으로" })).toBeVisible();
  expect(calls.writes.at(-1)).toMatchObject({ method: "DELETE", path: `/customers/${uuid(1)}`, body: { confirmName: "가상 손님 1" }, csrf: "test-csrf" });
  await expect(page.locator("[data-cu-main]")).toBeHidden();
  await expect(page.locator("[data-cu-bar]")).toBeHidden();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("손님 카드");
  assertNoErrors();
});

test("손님 카드: 주소의 id가 UUID가 아니면 서버에 묻지 않고, 없는 손님이면 '이 손님을 찾지 못했습니다'와 목록 링크", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 360 });
  await page.goto("/admin/work/customers/detail/?id=가상손님");
  await expect(page.getByRole("heading", { name: "이 손님을 찾지 못했습니다" })).toBeVisible();
  expect(calls.all).toEqual([]);
  await page.goto(`/admin/work/customers/detail/?id=${uuid(77)}`);
  await expect(page.getByRole("heading", { name: "이 손님을 찾지 못했습니다" })).toBeVisible();
  await expect(page.getByRole("link", { name: "손님 목록으로" })).toHaveAttribute("href", "/admin/work/customers/");
  await expect(page.getByRole("button", { name: "다시 불러오기" })).toBeHidden();
  assertNoErrors();
});

// 979px 이하는 빠른 메모가 '빠른 메모 쓰기' 한 줄로 접혀 있다. 접혀 있을 때만 펼친다(여러 번 불러도 됨).
async function openQuickMemo(page) {
  const toggle = page.locator("[data-nt-quick-toggle]");
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}

for (const width of [360, 1280]) {
  test(`메모 창고 ${width}px: 손님과 잇지 않은 메모만, 빠른 메모는 손님 없이 저장하고 '손님에게 옮기기'는 찾은 손님을 골라 옮긴다`, async ({ page }) => {
    const assertNoErrors = collectErrors(page);
    const calls = await setup(page, { width });
    await page.goto("/admin/work/notes/");
    const memos = page.locator("[data-nt-list] > .cu-memo");
    await expect(memos).toHaveCount(2);
    await expect(page.locator("[data-nt-count]")).toHaveText("메모 2개");
    expect(calls.all).toContain("GET /notes?inbox=1&sort=updated&limit=20");
    await expect(page.locator('.admin-subtabs a[aria-current="page"], .admin-menu a[aria-current="page"]')).toHaveCount(0);

    await openQuickMemo(page);
    await page.locator("#nt-memo").fill("가상숲3단지 매물 문의 전화. 이름 못 물어봄.");
    await page.getByRole("button", { name: "메모 저장" }).click();
    await expect(page.locator("[data-nt-memo-status]")).toHaveText("✓ 메모를 저장했습니다.");
    expect(calls.writes.at(-1)).toMatchObject({ method: "POST", path: "/notes", body: { body: "가상숲3단지 매물 문의 전화. 이름 못 물어봄." } });
    expect(calls.writes.at(-1).body).not.toHaveProperty("customerId");
    await expect(memos).toHaveCount(3);

    const target = memos.filter({ hasText: "모르는 번호" });
    await target.getByRole("button", { name: "손님에게 옮기기" }).click();
    const move = target.locator(".cu-move");
    await expect(move.getByRole("searchbox")).toBeFocused();
    await move.getByRole("searchbox").fill("가상 손님 2");
    await move.getByRole("searchbox").press("Enter");
    await expect(move.locator(".cu-move__opt")).toHaveCount(1);
    await expect(move.getByRole("button", { name: "이 손님에게 옮기기" })).toBeDisabled();
    await move.getByRole("radio").check();
    await move.getByRole("button", { name: "이 손님에게 옮기기" }).click();
    await expect(page.locator("[data-nt-done-text]")).toHaveText("✓ 메모를 '가상 손님 2' 손님 카드로 옮겼습니다.");
    await expect(page.locator("[data-nt-done-link]")).toHaveAttribute("href", `/admin/work/customers/detail/?id=${uuid(2)}`);
    expect(calls.writes.at(-1)).toMatchObject({ method: "PATCH", path: `/notes/${uuid(502)}`, body: { version: 1, customerId: uuid(2) }, csrf: "test-csrf" });
    await expect(memos).toHaveCount(2);
    await expectNoPersonalTrace(page);
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    assertNoErrors();
  });
}

test("메모 창고: 다른 화면이 먼저 고친 메모(409)는 목록 위에 까닭을 남기고 새로 읽어 다시 고칠 수 있고, 옮기기 409도 까닭이 남는다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const store = makeStore();
  const calls = await setup(page, { width: 360, store });
  await page.goto("/admin/work/notes/");
  const memos = page.locator("[data-nt-list] > .cu-memo");
  const notice = page.locator("[data-nt-notice]");
  await expect(memos).toHaveCount(2);

  // 고치기: 펼친 사이 다른 화면이 먼저 고침 → 409 → 목록 위 까닭 + 새 글로 다시 읽음
  let target = memos.filter({ hasText: "관리사무소" });
  await target.getByRole("button", { name: "고치기" }).click();
  store.notes[2] = { ...store.notes[2], body: "가상숲2단지 관리사무소: 주차 1.3대(다른 화면).", version: 2 };
  await target.locator("textarea").fill("가상숲2단지 관리사무소: 주차 1.2대, 승강기 공사.");
  await target.getByRole("button", { name: "고친 메모 저장" }).click();
  await expect(notice).toContainText("고친 글을 저장하지 않았습니다. 다른 화면에서 이 메모를 먼저 고치거나 옮겼습니다.");
  await expect(notice).toBeFocused();
  await expect(memos.filter({ hasText: "주차 1.3대(다른 화면)" })).toHaveCount(1);
  await expect(page.locator("[data-nt-edit-body]")).toHaveCount(0);
  expect(calls.writes.at(-1).body).toMatchObject({ version: 1 });

  // 다시 고치면 새 version(2)으로 저장되고 까닭 줄은 지워진다
  target = memos.filter({ hasText: "관리사무소" });
  await target.getByRole("button", { name: "고치기" }).click();
  await target.locator("textarea").fill("가상숲2단지 관리사무소: 주차 1.3대, 승강기 공사.");
  await target.getByRole("button", { name: "고친 메모 저장" }).click();
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 고친 메모를 저장했습니다.");
  expect(calls.writes.at(-1)).toMatchObject({ method: "PATCH", path: `/notes/${uuid(503)}`, body: { version: 2, body: "가상숲2단지 관리사무소: 주차 1.3대, 승강기 공사." } });
  await expect(notice).toHaveText("");

  // 옮기기: 고르는 사이 다른 화면이 먼저 고침 → 409 → 펼친 칸은 닫혀도 까닭은 목록 위에 남음
  target = memos.filter({ hasText: "모르는 번호" });
  await target.getByRole("button", { name: "손님에게 옮기기" }).click();
  const move = target.locator(".cu-move");
  await move.getByRole("searchbox").fill("가상 손님 2");
  await move.getByRole("searchbox").press("Enter");
  await move.getByRole("radio").check();
  store.notes[1] = { ...store.notes[1], version: 3 };
  await move.getByRole("button", { name: "이 손님에게 옮기기" }).click();
  await expect(notice).toContainText("옮기지 않았습니다. 다른 화면에서 이 메모를 먼저 고치거나 옮겼습니다.");
  await expect(page.locator(".cu-move")).toHaveCount(0);
  await expect(memos.filter({ hasText: "모르는 번호" })).toHaveCount(1);
  await expect(page.locator("[data-nt-done]")).toBeHidden();
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  assertNoErrors();
});

test("메모 창고: '고치기'는 글과 version만 보내고, '지우기'는 한 번 더 '지우기'를 눌러야 지우며, 찾기 0건이면 까닭을 보인다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 390 });
  await page.goto("/admin/work/notes/");
  const memos = page.locator("[data-nt-list] > .cu-memo");
  await expect(memos).toHaveCount(2);
  const first = memos.filter({ hasText: "관리사무소" });
  await first.getByRole("button", { name: "고치기" }).click();
  const box = first.locator("textarea");
  await expect(box).toBeFocused();
  await box.fill("가상숲2단지 관리사무소: 주차 1.3대.");
  await first.getByRole("button", { name: "고친 메모 저장" }).click();
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 고친 메모를 저장했습니다.");
  expect(calls.writes.at(-1)).toMatchObject({ method: "PATCH", path: `/notes/${uuid(503)}`, body: { version: 1, body: "가상숲2단지 관리사무소: 주차 1.3대." } });
  await expect(memos.filter({ hasText: "주차 1.3대" })).toHaveCount(1);

  const other = memos.filter({ hasText: "모르는 번호" });
  await other.getByRole("button", { name: "지우기" }).click();
  await expect(other.getByText("이 메모를 지울까요? 휴지통으로 옮깁니다. 7일 안에 되살릴 수 있고, 그 뒤 자동으로 영구 삭제됩니다.")).toBeVisible();
  const writes = calls.writes.length;
  await other.getByRole("button", { name: "그만두기" }).click();
  expect(calls.writes.length).toBe(writes);
  await other.getByRole("button", { name: "지우기" }).click();
  await other.locator("[data-nt-delete-go]").click();
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 메모를 휴지통으로 옮겼습니다. 되살리기 · 휴지통 보기");
  await expect(page.locator("[data-nt-list-status]").getByRole("link", { name: "휴지통 보기" })).toHaveAttribute("href", "/admin/work/trash/");
  expect(calls.writes.at(-1)).toMatchObject({ method: "DELETE", path: `/notes/${uuid(502)}`, body: {} });
  await expect(memos).toHaveCount(1);

  await page.locator("#nt-q").fill("없는 글자");
  await page.getByRole("button", { name: "찾기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "찾는 메모가 없습니다" })).toBeVisible();
  await page.locator("[data-nt-empty-clear]").click();
  await expect(memos).toHaveCount(1);
  assertNoErrors();
});

// ── 불러오는 중·오류·이탈 경고(TU-07·TU-08·TU-10) ──
// setup 뒤에 더한 page.route가 먼저 받는다. 붙잡았다가 놓아 주면(fallback) setup의 가짜 업무 API가 답한다.
const workPath = (url) => url.pathname.replace(/^.*\/api\/admin\/v1\/work/u, "");
async function holdRequest(page, method, matches) {
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  await page.route((url) => matches(workPath(url)), async (route) => {
    if (route.request().method() !== method) return route.fallback();
    await released;
    return route.fallback();
  });
  return { release: () => release() };
}
// 정해 둔 응답을 차례로 한 번씩 돌려준다(다 쓰면 setup으로 넘김). "abort"는 응답 없이 끊음(fetch TypeError).
async function failRequests(page, method, matches, responses) {
  const queue = [...responses];
  const seen = [];
  await page.route((url) => matches(workPath(url)), (route) => {
    if (route.request().method() !== method || queue.length === 0) return route.fallback();
    seen.push(workPath(new URL(route.request().url())));
    const next = queue.shift();
    return next === "abort" ? route.abort("failed") : route.fulfill(next);
  });
  return seen;
}
const badGateway = { status: 502, contentType: "text/html", body: "<html><body>502 Bad gateway</body></html>" };
const GENERIC = "요청을 처리하지 못했습니다. 잠시 뒤 다시 해 주세요.";
const STORAGE = "업무 자료 저장소에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요. 넣던 글은 지워지지 않았습니다.";
const SCHEMA = "업무 자료 구조가 아직 준비되지 않았습니다. 개발 담당에게 알려 주세요.";
// 떠나려 할 때 브라우저가 묻는지(beforeunload 창). 물으면 '머무르기'를 골라 화면이 그대로 남는다.
async function asksBeforeLeaving(page) {
  const dialogs = [];
  const onDialog = async (dialog) => {
    dialogs.push(dialog.type());
    await dialog.dismiss();
  };
  page.on("dialog", onDialog);
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => dialogs.length > 0 || page.isClosed(), { timeout: 3000 }).toBe(true);
  page.off("dialog", onDialog);
  return dialogs.length > 0 && dialogs.every((type) => type === "beforeunload") && !page.isClosed();
}

test("TU-07 불러오는 중: 손님 목록·손님 카드·메모 창고는 '불러오고 있습니다…'를 보이고, 저장 중에는 단추를 꺼 두 번 눌러도 한 번만 보낸다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 360 });
  const list = await holdRequest(page, "GET", (path) => path === "/customers");
  await page.goto("/admin/work/customers/");
  await expect(page.locator("[data-cu-boot]")).toHaveText("손님 목록을 불러오고 있습니다…");
  await expect(page.locator("[data-cu-boot]")).toHaveAttribute("role", "status");
  await expect(page.locator(".cu-card")).toHaveCount(0);
  list.release();
  await expect(page.locator(".cu-card")).toHaveCount(4);
  await expect(page.locator("[data-cu-boot]")).toBeHidden();

  const create = await holdRequest(page, "POST", (path) => path === "/customers");
  await page.getByRole("button", { name: "새 손님" }).click();
  await page.locator("#cu-new-name").fill("가상 손님 9");
  const newSave = page.getByRole("button", { name: "손님 저장" });
  await newSave.click();
  await expect(page.locator("[data-cu-new-status]")).toHaveText("저장하고 있습니다…");
  await expect(newSave).toBeDisabled();
  await newSave.evaluate((button) => button.click());
  create.release();
  await expect(page.locator("[data-cu-done-text]")).toHaveText("✓ '가상 손님 9'을(를) 넣었습니다.");
  expect(calls.writes.filter((item) => item.method === "POST" && item.path === "/customers")).toHaveLength(1);

  const card = await holdRequest(page, "GET", (path) => path === `/customers/${uuid(1)}`);
  await page.goto(`/admin/work/customers/detail/?id=${uuid(1)}`);
  await expect(page.locator("[data-cu-boot]")).toHaveText("손님 카드를 불러오고 있습니다…");
  await expect(page.locator("[data-cu-main]")).toBeHidden();
  await expect(page.locator("[data-cu-bar]")).toBeHidden();
  card.release();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 1");
  await expect(page.locator("[data-cu-boot]")).toBeHidden();

  const memoPost = await holdRequest(page, "POST", (path) => path === "/notes");
  await page.locator("#cu-memo").fill("가상 통화 메모");
  const memoSave = page.getByRole("button", { name: "메모 저장" });
  await memoSave.click();
  await expect(page.locator("[data-cu-memo-status]")).toHaveText("저장하고 있습니다…");
  await expect(memoSave).toBeDisabled();
  await memoSave.evaluate((button) => button.click());
  memoPost.release();
  await expect(page.locator("[data-cu-memo-status]")).toHaveText("✓ 메모를 저장했습니다.");
  await expect(memoSave).toBeEnabled();
  expect(calls.writes.filter((item) => item.method === "POST" && item.path === "/notes")).toHaveLength(1);

  const inbox = await holdRequest(page, "GET", (path) => path === "/notes");
  await page.goto("/admin/work/notes/");
  await expect(page.locator("[data-nt-boot]")).toHaveText("메모를 불러오고 있습니다…");
  inbox.release();
  await expect(page.locator("[data-nt-list] > .cu-memo")).toHaveCount(2);
  await expect(page.locator("[data-nt-boot]")).toBeHidden();
  assertNoErrors();
});

test("TU-08 오류: 메모 저장이 503·413·415·429·502로 실패하면 코드별 고정 글을 보이고 쓰던 메모는 그대로, 단추는 다시 눌린다", async ({ page }) => {
  const calls = await setup(page, { width: 390 });
  const cases = [
    [failure(503, "STORAGE_UNAVAILABLE"), STORAGE],
    [failure(503, "WORK_SCHEMA_OUTDATED"), SCHEMA],
    [failure(413, "PAYLOAD_TOO_LARGE"), GENERIC],
    [failure(415, "CONTENT_TYPE_REQUIRED"), GENERIC],
    [failure(429, "RATE_LIMITED"), GENERIC],
    [badGateway, GENERIC],
  ];
  const seen = await failRequests(page, "POST", (path) => path === "/notes", cases.map(([response]) => response));
  await page.goto(`/admin/work/customers/detail/?id=${uuid(1)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 1");
  const memo = page.locator("#cu-memo");
  const memoSave = page.getByRole("button", { name: "메모 저장" });
  await memo.fill("가상 통화 메모: 토요일 오후 방문");
  for (const [index, [, text]] of cases.entries()) {
    await memoSave.click();
    await expect(page.locator("[data-cu-memo-status]")).toHaveText(`저장하지 못했습니다. ${text}`);
    await expect(memo).toHaveValue("가상 통화 메모: 토요일 오후 방문");
    await expect(memoSave).toBeEnabled();
    await expect(page.locator("[data-cu-memo-reload]")).toBeHidden();
    expect(seen).toHaveLength(index + 1);
  }
  await expect(page.locator(".cu-notes .cu-memo")).toHaveCount(1);
  // 실패를 다 쓴 뒤 다시 누르면 저장된다(쓰던 메모가 그대로라 다시 넣지 않아도 됨).
  await memoSave.click();
  await expect(page.locator("[data-cu-memo-status]")).toHaveText("✓ 메모를 저장했습니다.");
  await expect(page.locator(".cu-notes .cu-memo")).toHaveCount(2);
  expect(calls.writes.filter((item) => item.path === "/notes")).toHaveLength(1);
  await expectNoPersonalTrace(page);
});

test("TU-08 오류: 새 손님 저장 실패는 넣던 칸을 지우지 않고, 손님 카드 불러오기 실패(502)·메모 창고 목록 실패(429)는 까닭과 '다시 불러오기'로 다시 읽는다", async ({ page }) => {
  await setup(page, { width: 360 });
  await failRequests(page, "POST", (path) => path === "/customers", [failure(503, "STORAGE_UNAVAILABLE")]);
  await page.goto("/admin/work/customers/");
  await page.getByRole("button", { name: "새 손님" }).click();
  await page.locator("#cu-new-name").fill("가상 손님 9");
  await page.locator("#cu-new-phone").fill("010-0000-0009");
  await page.locator("#cu-new-needs").fill("천동 59㎡ 전세");
  await page.getByRole("button", { name: "손님 저장" }).click();
  await expect(page.locator("[data-cu-new-status]")).toHaveText(`저장하지 못했습니다. ${STORAGE}`);
  await expect(page.locator("[data-cu-new-panel]")).toBeVisible();
  expect([await page.locator("#cu-new-name").inputValue(), await page.locator("#cu-new-phone").inputValue(), await page.locator("#cu-new-needs").inputValue()]).toEqual(["가상 손님 9", "010-0000-0009", "천동 59㎡ 전세"]);
  await expect(page.getByRole("button", { name: "손님 저장" })).toBeEnabled();

  await failRequests(page, "GET", (path) => path === `/customers/${uuid(1)}`, [badGateway]);
  await page.goto(`/admin/work/customers/detail/?id=${uuid(1)}`);
  await expect(page.getByRole("heading", { name: "손님 카드를 불러오지 못했습니다" })).toBeVisible();
  await expect(page.locator("[data-cu-state-body]")).toHaveText(GENERIC);
  await expect(page.locator("[data-cu-main]")).toBeHidden();
  await page.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 1");

  await failRequests(page, "GET", (path) => path === "/notes", [failure(429, "RATE_LIMITED")]);
  await page.goto("/admin/work/notes/");
  // 세션은 읽었고 목록만 실패: 화면 틀은 그대로 두고 목록 아래에 까닭과 '다시 불러오기'를 보인다.
  await expect(page.locator("[data-nt-list-status]")).toHaveText(`메모를 불러오지 못했습니다. ${GENERIC}`);
  await expect(page.locator("[data-nt-list] > .cu-memo")).toHaveCount(0);
  await page.locator("[data-nt-list-retry]").click();
  await expect(page.locator("[data-nt-list] > .cu-memo")).toHaveCount(2);
  await expect(page.locator("[data-nt-list-status]")).toHaveText("");
});

test("TU-10 이탈 경고: 쓰던 새 손님 칸·손님 카드 메모·열린 고치기 칸·메모 창고 빠른 메모가 있으면 떠나기 전에 묻고, 비어 있으면 묻지 않는다", async ({ context }) => {
  const fresh = async (path, ready) => {
    const page = await context.newPage();
    await setup(page, { width: 390 });
    await page.goto(path);
    await expect(ready(page)).toBeVisible();
    return page;
  };
  const list = (page) => page.locator(".cu-card").first();
  const card = (page) => page.getByRole("heading", { level: 1, name: "가상 손님 1" });
  const inbox = (page) => page.locator("[data-nt-list] > .cu-memo").first();
  const detailPath = `/admin/work/customers/detail/?id=${uuid(1)}`;

  let page = await fresh("/admin/work/customers/", list);
  await page.getByRole("button", { name: "새 손님" }).click();
  expect(await asksBeforeLeaving(page), "빈 새 손님 칸은 묻지 않음").toBe(false);
  page = await fresh("/admin/work/customers/", list);
  await page.getByRole("button", { name: "새 손님" }).click();
  await page.locator("#cu-new-needs").fill("천동 59㎡ 전세");
  expect(await asksBeforeLeaving(page), "찾는 조건만 써도 물음").toBe(true);
  await expect(page.locator("#cu-new-needs")).toHaveValue("천동 59㎡ 전세");
  await page.close();

  page = await fresh(detailPath, card);
  await page.locator("#cu-memo").click();
  expect(await asksBeforeLeaving(page), "손님 카드를 보기만 하면 묻지 않음").toBe(false);
  page = await fresh(detailPath, card);
  await page.locator("#cu-memo").fill("가상 쓰던 메모");
  expect(await asksBeforeLeaving(page), "쓰던 메모").toBe(true);
  await expect(page.locator("#cu-memo")).toHaveValue("가상 쓰던 메모");
  await page.close();
  page = await fresh(detailPath, card);
  await page.getByRole("button", { name: "고치기" }).click();
  await expect(page.locator("[data-cu-edit-panel]")).toBeVisible();
  expect(await asksBeforeLeaving(page), "열린 고치기 칸").toBe(true);
  await page.close();

  page = await fresh("/admin/work/notes/", inbox);
  await openQuickMemo(page);
  await page.locator("#nt-memo").fill("가상 급한 메모");
  expect(await asksBeforeLeaving(page), "쓰던 빠른 메모").toBe(true);
  await openQuickMemo(page);
  await page.locator("#nt-memo").fill("   ");
  expect(await asksBeforeLeaving(page), "공백만 남으면 묻지 않음").toBe(false);
});

// 로그인 만료(Access가 401 로그인 화면을 돌려줌)·보안 확인 만료(새 토큰으로 한 번 더 보내도 403)
const authExpired = { status: 401, contentType: "text/html", body: "<html><body>Sign in</body></html>" };
const csrfExpired = [failure(403, "CSRF_INVALID"), failure(403, "CSRF_INVALID")];
const AUTH_SAVE = "관리자 로그인이 만료되었습니다. 이 화면은 새로고침하지 말고, 새 탭에서 관리자 화면을 열어 다시 로그인한 뒤 이 화면에서 같은 단추를 다시 눌러 주세요. 넣던 글은 지워지지 않았습니다.";
const CSRF_SAVE = "보안 확인이 만료되었습니다. 화면을 새로고침하지 말고 같은 단추를 다시 눌러 주세요. 그래도 안 되면 새 탭에서 관리자 화면을 열어 다시 로그인한 뒤 다시 눌러 주세요. 넣던 글은 지워지지 않았습니다.";

test("로그인·보안 확인 만료로 손님 카드 메모·고치기가 실패하면 새로고침하라고 하지 않고, 쓰던 글을 남긴 채 같은 단추로 다시 저장한다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 390 });
  const memoFails = await failRequests(page, "POST", (path) => path === "/notes", [authExpired, ...csrfExpired]);
  await page.goto(`/admin/work/customers/detail/?id=${uuid(1)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 1");
  const memo = page.locator("#cu-memo");
  const memoSave = page.getByRole("button", { name: "메모 저장" });
  await memo.fill("가상 긴 통화 메모: 토요일 오후 방문, 주차 확인");
  await memoSave.click();
  await expect(page.locator("[data-cu-memo-status]")).toHaveText(`저장하지 못했습니다. ${AUTH_SAVE}`);
  await expect(memo).toHaveValue("가상 긴 통화 메모: 토요일 오후 방문, 주차 확인");
  // 새 탭에서 로그인한 뒤(가짜 API는 이번엔 보안 확인 만료 두 번) 같은 단추
  await memoSave.click();
  await expect(page.locator("[data-cu-memo-status]")).toHaveText(`저장하지 못했습니다. ${CSRF_SAVE}`);
  await expect(memo).toHaveValue("가상 긴 통화 메모: 토요일 오후 방문, 주차 확인");
  expect(memoFails).toEqual(["/notes", "/notes", "/notes"]);
  expect(calls.all.filter((line) => line === "GET /session").length, "보안 확인 만료면 세션을 한 번 다시 읽어 새 토큰으로 보냄").toBeGreaterThanOrEqual(2);
  await memoSave.click();
  await expect(page.locator("[data-cu-memo-status]")).toHaveText("✓ 메모를 저장했습니다.");
  await expect(memo).toHaveValue("");
  await expect(page.locator(".cu-notes .cu-memo")).toHaveCount(2);
  expect(calls.writes.filter((item) => item.path === "/notes")).toHaveLength(1);

  await failRequests(page, "PATCH", (path) => path === `/customers/${uuid(1)}`, [authExpired]);
  await page.getByRole("button", { name: "고치기" }).click();
  const needs = page.locator("#cu-edit-needs");
  await needs.fill("가상숲1단지 84㎡ 매매, 5억까지");
  await page.getByRole("button", { name: "고친 내용 저장" }).click();
  await expect(page.locator("[data-cu-edit-status]")).toHaveText(`저장하지 못했습니다. ${AUTH_SAVE}`);
  await expect(page.locator("[data-cu-edit-panel]")).toBeVisible();
  await expect(needs).toHaveValue("가상숲1단지 84㎡ 매매, 5억까지");
  await page.getByRole("button", { name: "고친 내용 저장" }).click();
  await expect(page.locator("[data-cu-basic-status]")).toHaveText("✓ 고친 내용을 저장했습니다.");
  await expect(page.locator("[data-cu-needs]")).toHaveText("가상숲1단지 84㎡ 매매, 5억까지");
  await expectNoPersonalTrace(page);
  assertNoErrors();
});

test("로그인 만료로 새 손님·메모 창고 빠른 메모 저장이 실패해도 새로고침하라고 하지 않고 넣던 칸을 남기며, 같은 단추로 저장한다", async ({ page }) => {
  const calls = await setup(page, { width: 360 });
  await failRequests(page, "POST", (path) => path === "/customers", [authExpired]);
  await page.goto("/admin/work/customers/");
  await page.getByRole("button", { name: "새 손님" }).click();
  await page.locator("#cu-new-name").fill("가상 손님 9");
  await page.locator("#cu-new-needs").fill("천동 59㎡ 전세");
  await page.getByRole("button", { name: "손님 저장" }).click();
  await expect(page.locator("[data-cu-new-status]")).toHaveText(`저장하지 못했습니다. ${AUTH_SAVE}`);
  expect([await page.locator("#cu-new-name").inputValue(), await page.locator("#cu-new-needs").inputValue()]).toEqual(["가상 손님 9", "천동 59㎡ 전세"]);
  await page.getByRole("button", { name: "손님 저장" }).click();
  await expect(page.locator("[data-cu-done-text]")).toHaveText("✓ '가상 손님 9'을(를) 넣었습니다.");
  expect(calls.writes.filter((item) => item.method === "POST" && item.path === "/customers")).toHaveLength(1);

  await failRequests(page, "POST", (path) => path === "/notes", csrfExpired);
  await page.goto("/admin/work/notes/");
  await expect(page.locator("[data-nt-list] > .cu-memo")).toHaveCount(2);
  await openQuickMemo(page);
  await page.locator("#nt-memo").fill("가상 급한 메모: 59㎡ 전세 문의");
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.locator("[data-nt-memo-status]")).toHaveText(`저장하지 못했습니다. ${CSRF_SAVE}`);
  await expect(page.locator("#nt-memo")).toHaveValue("가상 급한 메모: 59㎡ 전세 문의");
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.locator("[data-nt-memo-status]")).toHaveText("✓ 메모를 저장했습니다.");
  await expect(page.locator("[data-nt-list] > .cu-memo")).toHaveCount(3);
});

test("손님 목록·메모 창고 목록 읽기가 실패하면 목록 아래 까닭과 '다시 불러오기'를 보이고, 누르면 다시 읽은 뒤 단추를 숨긴다. 다시 해도 안 되는 오류면 단추를 보이지 않는다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  await setup(page, { width: 360 });
  await failRequests(page, "GET", (path) => path === "/customers", [badGateway, failure(503, "WORK_SCHEMA_OUTDATED")]);
  await page.goto("/admin/work/customers/");
  const listRetry = page.locator("[data-cu-list-retry]");
  await expect(page.locator("[data-cu-list-status]")).toHaveText(`목록을 불러오지 못했습니다. ${GENERIC}`);
  await expect(listRetry).toBeVisible();
  await expect(listRetry).toHaveText("다시 불러오기");
  const box = await listRetry.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  await listRetry.click();
  await expect(page.locator("[data-cu-list-status]")).toHaveText(`목록을 불러오지 못했습니다. ${SCHEMA}`);
  await expect(listRetry).toBeHidden();
  await page.getByRole("button", { name: "찾기", exact: true }).click();
  await expect(page.locator(".cu-card")).toHaveCount(4);
  await expect(page.locator("[data-cu-list-status]")).toHaveText("");
  await expect(listRetry).toBeHidden();

  await failRequests(page, "GET", (path) => path === "/notes", [failure(429, "RATE_LIMITED")]);
  await page.goto("/admin/work/notes/");
  const notesRetry = page.locator("[data-nt-list-retry]");
  await expect(page.locator("[data-nt-list-status]")).toHaveText(`메모를 불러오지 못했습니다. ${GENERIC}`);
  await expect(notesRetry).toBeVisible();
  await notesRetry.click();
  await expect(page.locator("[data-nt-list] > .cu-memo")).toHaveCount(2);
  await expect(notesRetry).toBeHidden();
  assertNoErrors();
});

// Access 로그인 만료(**추정**: 업무 API 요청에 팀 로그인 화면으로 가는 302를 돌려준다고 봄. 운영 만료 응답은 아직 확인 전)
const ACCESS_LOGIN = "https://leaderscityhappy.cloudflareaccess.com/cdn-cgi/access/login/leaderscityhappy.com?kid=test";
const accessRedirect = { status: 302, headers: { Location: ACCESS_LOGIN }, body: "" };
const NETWORK_SAVE = "서버에 닿지 못했습니다. 연결이 끊겼거나 로그인이 만료되었을 수 있습니다. 이 화면은 새로고침하지 말고, 새 탭에서 관리자 화면을 열어 다시 로그인하고 저장됐는지 확인한 뒤, 안 됐으면 이 화면에서 같은 단추를 다시 눌러 주세요. 넣던 글은 지워지지 않았습니다.";
// 다른 주소로 따라가면 안 된다. 따라가면 시험이 실패하도록 팀 로그인 주소 요청을 센다.
async function watchAccessLogin(page) {
  const followed = [];
  await page.route("https://*.cloudflareaccess.com/**", (route) => {
    followed.push(route.request().url());
    return route.abort();
  });
  return followed;
}

test("Access가 로그인 화면으로 보내는 302(다른 주소)를 따라가지 않고 로그인 만료로 알리며, 응답 없이 끊기면 저장됐는지 먼저 보라고 하고, 쓰던 메모는 남는다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 390 });
  const followed = await watchAccessLogin(page);
  const seen = await failRequests(page, "POST", (path) => path === "/notes", [accessRedirect, "abort"]);
  await page.goto(`/admin/work/customers/detail/?id=${uuid(1)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 1");
  const memo = page.locator("#cu-memo");
  const memoSave = page.getByRole("button", { name: "메모 저장" });
  await memo.fill("가상 긴 통화 메모: 토요일 오후 방문, 주차 확인");
  await memoSave.click();
  await expect(page.locator("[data-cu-memo-status]")).toHaveText(`저장하지 못했습니다. ${AUTH_SAVE}`);
  await expect(memo).toHaveValue("가상 긴 통화 메모: 토요일 오후 방문, 주차 확인");
  await memoSave.click();
  await expect(page.locator("[data-cu-memo-status]")).toHaveText(`저장하지 못했습니다. ${NETWORK_SAVE}`);
  await expect(memo).toHaveValue("가상 긴 통화 메모: 토요일 오후 방문, 주차 확인");
  await expect(memoSave).toBeEnabled();
  await memoSave.click();
  await expect(page.locator("[data-cu-memo-status]")).toHaveText("✓ 메모를 저장했습니다.");
  expect(seen).toEqual(["/notes", "/notes"]);
  expect(calls.writes.filter((item) => item.path === "/notes")).toHaveLength(1);
  expect(followed, "팀 로그인 주소로 따라가지 않음").toEqual([]);
  assertNoErrors();
});

test("처음 불러올 때 업무 세션이 Access 302를 받으면 로그인 만료 화면(새로고침해 다시 로그인)이고 '다시 불러오기'는 없으며, 메모 창고 저장 302도 넣던 메모를 남긴다", async ({ page }) => {
  await setup(page, { width: 360 });
  const followed = await watchAccessLogin(page);
  await failRequests(page, "GET", (path) => path === "/session", [accessRedirect]);
  await page.goto("/admin/work/customers/");
  await expect(page.getByRole("heading", { name: "손님 목록을 불러오지 못했습니다" })).toBeVisible();
  await expect(page.getByText("관리자 로그인이 만료되었습니다. 화면을 새로고침해 다시 로그인해 주세요.")).toBeVisible();
  await expect(page.getByRole("button", { name: "다시 불러오기" })).toHaveCount(0);

  await failRequests(page, "POST", (path) => path === "/notes", [accessRedirect]);
  await page.goto("/admin/work/notes/");
  await expect(page.locator("[data-nt-list] > .cu-memo")).toHaveCount(2);
  await openQuickMemo(page);
  await page.locator("#nt-memo").fill("가상 급한 메모: 59㎡ 전세 문의");
  await page.getByRole("button", { name: "메모 저장" }).click();
  await expect(page.locator("[data-nt-memo-status]")).toHaveText(`저장하지 못했습니다. ${AUTH_SAVE}`);
  await expect(page.locator("#nt-memo")).toHaveValue("가상 급한 메모: 59㎡ 전세 문의");
  expect(followed).toEqual([]);
});

// ── 새 거래(손님 카드, 2026-11-25) ──
// 2026-11-24 사용자가 찾은 "화면에서 거래를 만들 곳이 없음". 이 손님을 참여자로 붙여 POST /deals로 만들고, 손님 카드를 다시 읽어 거래 칸(장부·계약서 사본)을 그린다.
const NEW_DEAL_TITLE = "가상숲3단지 59㎡ 매매";
for (const width of [360, 1280]) {
  test(`새 거래 ${width}px: 빈 칸은 칸 아래 오류, 오피스텔이면 일정 기준을 묻고, 저장하면 이 손님 역할과 함께 보내 새 거래 칸에 장부·계약서 사본이 붙는다`, async ({ page }) => {
    const assertNoErrors = collectErrors(page);
    // 1280px은 운영처럼 AI 일정 뽑기도 켠 세션(칸 아래 안내가 그 길을 알려 줌)
    const calls = await setup(page, { width, filesEnabled: true, aiEnabled: width === 1280 });
    await page.goto(`/admin/work/customers/detail/?id=${uuid(3)}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 3");
    await expect(page.locator("[data-cu-deals-empty]")).toHaveText("아직 이 손님과 이은 거래가 없습니다. '새 거래'를 눌러 만듭니다.");
    const open = page.getByRole("button", { name: "새 거래" });
    await expect(open).toHaveAttribute("aria-expanded", "false");
    await open.click();
    await expect(open).toHaveAttribute("aria-expanded", "true");
    const panel = page.locator("[data-cu-deal-panel]");
    await expect(panel).toBeVisible();
    await expect(page.locator("#cu-deal-name")).toBeFocused();
    await expect(panel.locator("[data-cu-deal-note]")).toHaveText(width === 1280
      ? "계약일·금액·일정은 여기서 넣지 않습니다. 거래를 만든 뒤 그 거래의 계약서 사본을 올리고 'AI로 일정 뽑기'로 넣습니다."
      : "계약일·금액·일정은 아직 이 화면에서 넣을 수 없습니다.");
    await expect(panel.locator("[data-cu-deal-officetel]")).toBeHidden();

    const save = page.getByRole("button", { name: "거래 저장" });
    await save.click();
    await expect(page.locator("[data-cu-deal-status]")).toHaveText("빨간 글자가 있는 칸을 고쳐 주세요.");
    await expect(page.locator("#cu-deal-name-error")).toHaveText("거래 제목을 넣어 주세요. '리더스시티5블록 84㎡ 매매'처럼 씁니다.");
    await expect(page.locator("#cu-deal-type-error")).toHaveText("거래 종류를 골라 주세요.");
    await expect(page.locator("#cu-deal-kind-error")).toHaveText("물건 종류를 골라 주세요.");
    await expect(page.locator("#cu-deal-role-error")).toHaveText("이 손님이 거래에서 어느 쪽인지 골라 주세요.");
    await expect(page.locator("#cu-deal-name")).toBeFocused();
    await expect(page.locator("#cu-deal-name")).toHaveAttribute("aria-invalid", "true");
    expect(calls.writes, "검사에서 막히면 서버에 보내지 않음").toEqual([]);

    // 거래 종류를 고르면 그 거래의 두 쪽 + 기타만 보이고, 숨은 역할을 골라 두었으면 풀린다.
    const roles = panel.locator("[data-cu-deal-role]:visible");
    await expect(roles).toHaveText(["매수인", "매도인", "임차인", "임대인", "기타"]);
    await panel.locator('input[name="cu-deal-role"][value="tenant"]').check();
    await panel.locator('input[name="cu-deal-type"][value="sale"]').check();
    await expect(roles).toHaveText(["매수인", "매도인", "기타"]);
    await expect(panel.locator('input[name="cu-deal-role"]:checked')).toHaveCount(0);
    await panel.locator('input[name="cu-deal-kind"][value="officetel"]').check();
    await expect(panel.locator("[data-cu-deal-officetel]")).toBeVisible();
    await page.locator("#cu-deal-name").fill(NEW_DEAL_TITLE);
    await panel.locator('input[name="cu-deal-role"][value="buyer"]').check();
    await save.click();
    await expect(page.locator("#cu-deal-target-error")).toHaveText("오피스텔 일정 기준을 골라 주세요.");
    await expect(page.locator("#cu-deal-name-error")).toHaveText("");
    expect(calls.writes).toEqual([]);
    await panel.locator('input[name="cu-deal-target"][value="housing"]').check();
    // 다시 주택으로 바꾸면 일정 기준 줄은 숨고 보내지 않는다.
    await panel.locator('input[name="cu-deal-kind"][value="housing"]').check();
    await expect(panel.locator("[data-cu-deal-officetel]")).toBeHidden();
    expect(await overflowOf(page), "열린 새 거래 칸도 가로 넘침 없음").toBeLessThanOrEqual(0);

    await save.click();
    await expect(page.locator("[data-cu-deals-status]")).toHaveText("✓ 거래를 만들었습니다. 아래 거래 칸에서 장부를 보고 계약서 사본을 올립니다.");
    const posts = calls.writes.filter((item) => item.path === "/deals");
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ method: "POST", csrf: "test-csrf" });
    expect(posts[0].type).toContain("application/json");
    expect(posts[0].body).toEqual({ title: NEW_DEAL_TITLE, dealType: "sale", propertyKind: "housing", parties: [{ customerId: uuid(3), role: "buyer" }] });
    await expect(panel).toBeHidden();
    await expect(open).toHaveAttribute("aria-expanded", "false");
    const deal = page.locator(".cu-deal");
    await expect(deal).toHaveCount(1);
    await expect(page.locator("[data-cu-deals-count]")).toHaveText("1건");
    await expect(page.locator("[data-cu-deals-empty]")).toBeHidden();
    await expect(deal.locator(".cu-deal__title")).toHaveText(NEW_DEAL_TITLE);
    await expect(deal.locator(".cu-deal__title")).toBeFocused();
    await expect(deal.locator(".cu-deal__meta")).toHaveText("매매 · 매수인 · 진행 중");
    await expect(deal).toContainText("아직 일정이 없습니다.");
    const dealId = await deal.getAttribute("data-cu-deal");
    expect(dealId).toBe(uuid(900));
    await expect(deal.locator(`[data-kc-toggle="${dealId}"]`)).toBeVisible();
    await deal.locator(`[data-cu-ledger-toggle="${dealId}"]`).click();
    await expect(deal.locator(`[data-cu-ledger="${dealId}"]`)).toContainText("이 거래에 이은 장부 줄이 없습니다.");
    await expect(deal.getByRole("button", { name: "보수 줄 만들기" })).toBeVisible();
    expect(calls.all).toContain(`GET /deals/${dealId}`);
    expect(calls.all.some((line) => line.startsWith("GET /ledger?") && line.includes(`dealId=${dealId}`))).toBe(true);

    // 다시 열면 칸이 비어 있고, '그만두기'는 '새 거래' 단추로 포커스를 돌린다.
    await open.click();
    await expect(page.locator("#cu-deal-name")).toHaveValue("");
    await expect(panel.locator("input:checked")).toHaveCount(0);
    await expect(page.locator("[data-cu-deals-status]")).toHaveText("");
    await panel.getByRole("button", { name: "그만두기" }).click();
    await expect(panel).toBeHidden();
    await expect(open).toBeFocused();

    await expect(page).toHaveTitle("손님 카드 | 행복한부동산 관리자");
    await expectNoPersonalTrace(page);
    expect(decodeURIComponent(page.url())).not.toContain(NEW_DEAL_TITLE);
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    assertNoErrors();
  });
}

test("새 거래: 서버 검사 실패(400)는 그 칸 아래 까닭과 함께 넣던 값을 남기고, 손님이 그사이 지워졌으면 찾지 못했다고 알리며, 저장 뒤 다시 읽기만 실패하면 '다시 불러오기'로 거래를 다시 보내지 않고 읽는다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 390, failCustomerReadAfterDeal: true });
  const seen = await failRequests(page, "POST", (path) => path === "/deals", [failure(400, "VALIDATION_FAILED", ["title"]), failure(400, "VALIDATION_FAILED", ["parties"])]);
  await page.goto(`/admin/work/customers/detail/?id=${uuid(2)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 2");
  await expect(page.locator(".cu-deal")).toHaveCount(0);
  await page.getByRole("button", { name: "새 거래" }).click();
  const panel = page.locator("[data-cu-deal-panel]");
  await expect(panel.locator("[data-cu-deal-note]")).toHaveText("계약일·금액·일정은 아직 이 화면에서 넣을 수 없습니다.");
  await page.locator("#cu-deal-name").fill("가상강변마을 59㎡ 전세");
  await panel.locator('input[name="cu-deal-type"][value="jeonse"]').check();
  await expect(panel.locator("[data-cu-deal-role]:visible")).toHaveText(["임차인", "임대인", "기타"]);
  await panel.locator('input[name="cu-deal-kind"][value="housing"]').check();
  await panel.locator('input[name="cu-deal-role"][value="tenant"]').check();
  const save = page.getByRole("button", { name: "거래 저장" });
  await save.click();
  await expect(page.locator("[data-cu-deal-status]")).toHaveText("저장하지 못했습니다. 넣은 값의 형식이 맞지 않습니다. 칸을 다시 확인해 주세요.");
  await expect(page.locator("#cu-deal-name-error")).toHaveText("거래 제목을 확인해 주세요(1 ~ 80자).");
  await expect(page.locator("#cu-deal-name")).toBeFocused();
  await expect(page.locator("#cu-deal-name")).toHaveValue("가상강변마을 59㎡ 전세");
  await expect(panel.locator('input[name="cu-deal-role"][value="tenant"]')).toBeChecked();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator("[data-cu-deal-status]")).toHaveText("저장하지 못했습니다. 찾지 못했습니다. 다른 화면에서 지웠을 수 있습니다.");
  await expect(page.locator("#cu-deal-name-error")).toHaveText("");
  await expect(panel).toBeVisible();
  expect(seen).toEqual(["/deals", "/deals"]);
  expect(calls.writes, "실패한 두 번은 가짜 업무 API까지 가지 않음").toEqual([]);

  // 이번에는 저장되지만 바로 뒤 손님 카드 읽기가 실패한다.
  await save.click();
  await expect(page.locator("[data-cu-deals-status]")).toHaveText("✓ 거래는 만들었습니다. 다만 손님 카드를 새로 읽지 못해 아래 거래 목록에는 아직 없습니다. '다시 불러오기'를 눌러 주세요.");
  await expect(panel).toBeHidden();
  await expect(page.locator(".cu-deal")).toHaveCount(0);
  const reload = page.locator("[data-cu-deals-reload]");
  await expect(reload).toBeVisible();
  await reload.click();
  await expect(page.locator("[data-cu-deals-status]")).toHaveText("✓ 손님 카드를 새로 읽었습니다.");
  await expect(reload).toBeHidden();
  await expect(page.locator(".cu-deal")).toHaveCount(1);
  await expect(page.locator(".cu-deal .cu-deal__meta")).toHaveText("전세 · 임차인 · 진행 중");
  expect(calls.writes.filter((item) => item.path === "/deals"), "만든 거래는 하나(다시 불러오기는 거래를 다시 보내지 않음)").toHaveLength(1);
  await expectNoPersonalTrace(page);
  assertNoErrors();
});

test("새 거래: 로그인·보안 확인 만료로 실패하면 새로고침하라고 하지 않고 넣던 칸을 남긴 채 같은 단추로 다시 저장한다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 360 });
  const seen = await failRequests(page, "POST", (path) => path === "/deals", [authExpired, ...csrfExpired]);
  await page.goto(`/admin/work/customers/detail/?id=${uuid(3)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 3");
  await page.getByRole("button", { name: "새 거래" }).click();
  const panel = page.locator("[data-cu-deal-panel]");
  await page.locator("#cu-deal-name").fill("가상들판 토지 매매");
  await panel.locator('input[name="cu-deal-type"][value="sale"]').check();
  await panel.locator('input[name="cu-deal-kind"][value="land"]').check();
  await panel.locator('input[name="cu-deal-role"][value="seller"]').check();
  const save = page.getByRole("button", { name: "거래 저장" });
  await save.click();
  await expect(page.locator("[data-cu-deal-status]")).toHaveText(`저장하지 못했습니다. ${AUTH_SAVE}`);
  await expect(page.locator("#cu-deal-name")).toHaveValue("가상들판 토지 매매");
  await save.click();
  await expect(page.locator("[data-cu-deal-status]")).toHaveText(`저장하지 못했습니다. ${CSRF_SAVE}`);
  await expect(panel.locator('input[name="cu-deal-kind"][value="land"]')).toBeChecked();
  await expect(panel.locator('input[name="cu-deal-role"][value="seller"]')).toBeChecked();
  expect(seen).toEqual(["/deals", "/deals", "/deals"]);
  expect(calls.all.filter((line) => line === "GET /session").length, "보안 확인 만료면 세션을 한 번 다시 읽어 새 토큰으로 보냄").toBeGreaterThanOrEqual(2);
  await save.click();
  await expect(page.locator("[data-cu-deals-status]")).toHaveText("✓ 거래를 만들었습니다. 아래 거래 칸에서 장부를 봅니다.");
  await expect(page.locator(".cu-deal .cu-deal__meta")).toHaveText("매매 · 매도인 · 진행 중");
  const posts = calls.writes.filter((item) => item.path === "/deals");
  expect(posts).toHaveLength(1);
  expect(posts[0].body).toEqual({ title: "가상들판 토지 매매", dealType: "sale", propertyKind: "land", parties: [{ customerId: uuid(3), role: "seller" }] });
  await expectNoPersonalTrace(page);
  assertNoErrors();

  await page.getByRole("button", { name: "새 거래" }).click();
  expect(await asksBeforeLeaving(page), "빈 새 거래 칸은 묻지 않음").toBe(false);
});

// 새 거래 칸을 열어 가상 전세 거래를 채운다(손님 카드가 열린 뒤).
async function fillJeonseDeal(page, title) {
  await page.getByRole("button", { name: "새 거래" }).click();
  const panel = page.locator("[data-cu-deal-panel]");
  await page.locator("#cu-deal-name").fill(title);
  await panel.locator('input[name="cu-deal-type"][value="jeonse"]').check();
  await panel.locator('input[name="cu-deal-kind"][value="housing"]').check();
  await panel.locator('input[name="cu-deal-role"][value="tenant"]').check();
  return panel;
}
const DEAL_FOUND = "✓ 저장한 뒤 답이 오지 않아 손님 카드를 다시 읽어 보니 거래가 만들어져 있었습니다. 다시 누르지 않아도 됩니다. 아래 거래 칸에서 장부를 봅니다.";

test("새 거래: 서버가 거래를 만들고 답만 끊기면 손님 카드를 한 번 다시 읽어 '만들어져 있었습니다'로 칸을 닫고 그 거래로 옮기며, 거래는 한 번만 보낸다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 390, loseDealReply: 1 });
  await page.goto(`/admin/work/customers/detail/?id=${uuid(2)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 2");
  await expect(page.locator(".cu-deal")).toHaveCount(0);
  const panel = await fillJeonseDeal(page, "가상강변마을 59㎡ 전세");
  await page.getByRole("button", { name: "거래 저장" }).click();
  await expect(page.locator("[data-cu-deals-status]")).toHaveText(DEAL_FOUND);
  await expect(panel).toBeHidden();
  await expect(page.locator("[data-cu-deals-reload]")).toBeHidden();
  await expect(page.locator(".cu-deal")).toHaveCount(1);
  await expect(page.locator(".cu-deal .cu-deal__meta")).toHaveText("전세 · 임차인 · 진행 중");
  await expect(page.locator(".cu-deal .cu-deal__title")).toBeFocused();
  expect(calls.writes.filter((item) => item.path === "/deals"), "거래는 한 번만 보냄").toHaveLength(1);
  expect(calls.all.filter((line) => line === `GET /customers/${uuid(2)}`), "처음 읽기 + 다시 확인 한 번").toHaveLength(2);
  await expectNoPersonalTrace(page);
  assertNoErrors();
});

for (const [label, change, meta] of [["이 손님의 쪽", { role: "other" }, "전세 · 기타 · 진행 중"], ["거래 종류", { dealType: "monthly_rent" }, "월세 · 임차인 · 진행 중"]]) {
  test(`새 거래: 답이 끊긴 뒤 다시 읽은 새 거래가 제목은 같아도 ${label}이 다르면 만들어졌다고 보지 않고 지금 실패 문장 그대로이며, 다시 읽기는 한 번뿐이다`, async ({ page }) => {
    const assertNoErrors = collectErrors(page);
    const calls = await setup(page, { width: 390, loseDealReply: 1, lostDealChange: change });
    await page.goto(`/admin/work/customers/detail/?id=${uuid(2)}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 2");
    const panel = await fillJeonseDeal(page, "가상강변마을 59㎡ 전세");
    await page.getByRole("button", { name: "거래 저장" }).click();
    await expect(page.locator("[data-cu-deal-status]")).toHaveText(`저장하지 못했습니다. ${NETWORK_SAVE}`);
    await expect(panel).toBeVisible();
    await expect(page.locator("[data-cu-deals-status]")).toHaveText("");
    // 다시 읽은 손님 카드에는 그 거래가 보이지만(값이 달라) 만들어진 것으로 보지 않았다.
    await expect(page.locator(".cu-deal .cu-deal__meta")).toHaveText(meta);
    await expect(page.getByRole("button", { name: "거래 저장" })).toBeEnabled();
    expect(calls.writes.filter((item) => item.path === "/deals")).toHaveLength(1);
    expect(calls.all.filter((line) => line === `GET /customers/${uuid(2)}`), "처음 읽기 + 다시 확인 한 번").toHaveLength(2);
    await expectNoPersonalTrace(page);
    assertNoErrors();
  });
}

test("새 거래: 거래가 만들어지지 않은 채 끊기거나 5xx·JSON이 아닌 502면 다시 읽어도 없으므로 지금 실패 문장 그대로이고, 다시 읽기도 실패하면 그대로, 400은 다시 읽지 않는다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 360 });
  const seen = await failRequests(page, "POST", (path) => path === "/deals", ["abort", badGateway, failure(503, "STORAGE_UNAVAILABLE"), failure(400, "VALIDATION_FAILED", ["title"]), "abort"]);
  await page.goto(`/admin/work/customers/detail/?id=${uuid(2)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 2");
  const panel = await fillJeonseDeal(page, "가상강변마을 59㎡ 전세");
  const save = page.getByRole("button", { name: "거래 저장" });
  const status = page.locator("[data-cu-deal-status]");
  const reads = () => calls.all.filter((line) => line === `GET /customers/${uuid(2)}`).length;

  await save.click();
  await expect(status).toHaveText(`저장하지 못했습니다. ${NETWORK_SAVE}`);
  expect(reads(), "끊김은 한 번 다시 읽음").toBe(2);
  await save.click();
  await expect(status).toHaveText(`저장하지 못했습니다. ${GENERIC}`);
  expect(reads(), "JSON이 아닌 502도 한 번 다시 읽음").toBe(3);
  await save.click();
  await expect(status).toHaveText(`저장하지 못했습니다. ${STORAGE}`);
  expect(reads(), "503도 한 번 다시 읽음").toBe(4);
  await save.click();
  await expect(status).toHaveText("저장하지 못했습니다. 넣은 값의 형식이 맞지 않습니다. 칸을 다시 확인해 주세요.");
  expect(reads(), "400은 서버의 거절이라 다시 읽지 않음").toBe(4);

  // 이번에는 다시 읽기도 끊긴다.
  const readFails = await failRequests(page, "GET", (path) => path === `/customers/${uuid(2)}`, ["abort"]);
  await save.click();
  await expect(status).toHaveText(`저장하지 못했습니다. ${NETWORK_SAVE}`);
  expect(readFails, "다시 읽기는 한 번만").toEqual([`/customers/${uuid(2)}`]);

  await expect(panel).toBeVisible();
  await expect(page.locator("#cu-deal-name")).toHaveValue("가상강변마을 59㎡ 전세");
  await expect(panel.locator('input[name="cu-deal-role"][value="tenant"]')).toBeChecked();
  await expect(save).toBeEnabled();
  await expect(page.locator(".cu-deal")).toHaveCount(0);
  expect(seen).toHaveLength(5);
  expect(calls.writes, "실패한 다섯 번은 가짜 업무 API까지 가지 않음").toEqual([]);
  await expectNoPersonalTrace(page);
  assertNoErrors();
});

test("새 거래: 제목을 넣던 새 거래 칸이 열려 있으면 떠나기 전에 묻는다", async ({ page }) => {
  await setup(page, { width: 390 });
  await page.goto(`/admin/work/customers/detail/?id=${uuid(3)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("가상 손님 3");
  await page.getByRole("button", { name: "새 거래" }).click();
  await page.locator("#cu-deal-name").fill("가상숲5단지 전세");
  expect(await asksBeforeLeaving(page)).toBe(true);
});
