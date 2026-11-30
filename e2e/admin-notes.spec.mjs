// 메모 창고 목록 화면(중개날개 대조표 11위 화면 PR 1, 설계서 6.18절, 테스트 체크리스트 T2-213 ~ T2-219)을 가짜 업무 API로 본다.
// 사용자 승인 2026-11-30 11:37:06 "11·13 추천대로". 폴더·즐겨찾기·태그 거르기·정렬·폴더 옮기기·제목·태그 고치기.
// 폴더 이름·태그·메모는 모두 지어낸 값이고 실제 서버·D1은 부르지 않는다. 손님 목록·옮기기·오류 시험은 admin-customers.spec.mjs.
import { expect, test } from "@playwright/test";

const NOW = new Date("2026-11-30T03:00:00Z"); // 한국 12:00
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const envelope = (data, status = 200) => ({ status, json: { ok: true, data, requestId: "test" } });
const failure = (status, code, details) => ({ status, json: { ok: false, error: { code, message: "시험 오류", retryable: false, ...(details ? { details } : {}) }, requestId: "test" } });
const F1 = uuid(701);
const F2 = uuid(702);
const F3 = uuid(703);
const LONG = "가상숲1단지 101동 아님. 남향, 거실 창 넓음, 주방 수납 많음, 욕실 두 개 모두 수리함. 주차는 지하 2층까지 있고 엘리베이터 바로 앞. 관리비 겨울 기준 25만 원대라고 함. 다음 주 토요일 한 번 더 보기로 함.";

const folder = (id, name, sortOrder) => ({ id, name, sortOrder, version: 1, createdAt: `2026-11-2${sortOrder}T01:00:00.000Z`, updatedAt: `2026-11-2${sortOrder}T01:00:00.000Z` });
function note(n, body, extra = {}) {
  const at = `2026-11-${String(20 + n).padStart(2, "0")}T0${n}:10:00.000Z`;
  return { id: uuid(500 + n), customerId: null, dealId: null, body, source: "manual", fileId: null, version: 1, createdAt: at, updatedAt: at, title: "", folderId: null, starred: false, tags: [], hasBlocks: false, photoCount: 0, coverFileId: null, ...extra };
}
function makeStore() {
  return {
    folders: [folder(F1, "집 본 리스트", 0), folder(F2, "안내문", 1), folder(F3, "계약 준비", 2)],
    notes: [
      note(1, LONG, { title: "가상숲1단지 84㎡ 집 본 것", folderId: F1, starred: true, tags: ["매매", "84㎡"], photoCount: 2, updatedAt: "2026-11-29T05:10:00.000Z" }),
      note(2, "가상강변마을 전세 집 본 것. 보증금 조정 가능.", { folderId: F1, tags: ["전세", "84㎡", "신혼", "역세권", "학군"] }),
      note(3, "잔금 전날 관리비 정산 안내 문자 보내기.", { title: "잔금일 안내", folderId: F2, tags: ["잔금", "대출", "등기", "이사", "관리비"] }),
      note(4, "모르는 번호 010-0000-0009 전화. 천동 급매 찾음.", { tags: ["급매"] }),
      note(5, "", { title: "가상 체크 메모", hasBlocks: true, tags: ["신혼", "주차"] }),
      note(6, "가상 손님 1 통화.", { customerId: uuid(1) }),
    ],
  };
}
const inbox = (store) => store.notes.filter((item) => !item.customerId && !item.dealId);

async function setup(page, { width = 390, store = makeStore() } = {}) {
  await page.clock.install({ time: NOW });
  await page.setViewportSize({ width, height: 900 });
  const calls = { all: [], writes: [] };
  let nextId = 900;
  await page.route("**/api/admin/**", (route) => route.fulfill(failure(503, "TEST_OFFLINE")));
  await page.route("**/api/admin/v1/work/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname.replace(/^.*\/api\/admin\/v1\/work/u, "");
    calls.all.push(`${method} ${path}${url.search}`);
    const body = method === "GET" ? null : request.postDataJSON();
    if (method !== "GET") {
      calls.writes.push({ method, path, body, csrf: request.headers()["x-admin-csrf"] ?? null });
      if (request.headers()["x-admin-csrf"] !== "test-csrf") return route.fulfill(failure(403, "CSRF_INVALID"));
    }
    const now = "2026-11-30T03:00:00.000Z";
    if (path === "/session") return route.fulfill(envelope({ enabled: true, filesEnabled: false, aiEnabled: false, administrator: "시험 관리자", csrfToken: "test-csrf", schemaVersion: 11 }));
    if (path === "/notes" && method === "GET") {
      const p = url.searchParams;
      const q = (p.get("q") ?? "").toLowerCase();
      const items = store.notes
        .filter((item) => p.get("inbox") !== "1" || (!item.customerId && !item.dealId))
        .filter((item) => !p.has("folder") || (p.get("folder") === "none" ? item.folderId === null : item.folderId === p.get("folder")))
        .filter((item) => p.get("starred") !== "1" || item.starred)
        .filter((item) => !p.has("tag") || item.tags.includes(p.get("tag")))
        .filter((item) => !q || `${item.title} ${item.body}`.toLowerCase().includes(q))
        .sort((a, b) => (p.get("sort") === "created" ? b.createdAt.localeCompare(a.createdAt) : b.updatedAt.localeCompare(a.updatedAt)));
      return route.fulfill(envelope({ items, nextCursor: null }));
    }
    if (path === "/notes" && method === "POST") {
      const created = note(0, body.body, { id: uuid(nextId++), folderId: body.folderId ?? null, createdAt: now, updatedAt: now });
      store.notes.push(created);
      return route.fulfill(envelope({ note: created }, 201));
    }
    const flags = path.match(/^\/notes\/([^/]+)\/flags$/u);
    if (flags && method === "PATCH") {
      const target = store.notes.find((item) => item.id === flags[1]);
      if (!target) return route.fulfill(failure(404, "NOT_FOUND"));
      if (body.folderId && !store.folders.some((item) => item.id === body.folderId)) return route.fulfill(failure(400, "VALIDATION_FAILED", { fields: ["folderId"] }));
      Object.assign(target, body);
      return route.fulfill(envelope({ note: { ...target } }));
    }
    const one = path.match(/^\/notes\/([^/]+)$/u);
    if (one) {
      const index = store.notes.findIndex((item) => item.id === one[1]);
      if (index < 0) return route.fulfill(failure(404, "NOT_FOUND"));
      if (method === "PATCH") {
        const { version, ...changes } = body;
        if (version !== store.notes[index].version) return route.fulfill(failure(409, "VERSION_CONFLICT"));
        if (store.notes[index].hasBlocks && "body" in changes) return route.fulfill(failure(400, "VALIDATION_FAILED", { fields: ["body"] }));
        store.notes[index] = { ...store.notes[index], ...changes, version: version + 1, updatedAt: now };
        return route.fulfill(envelope({ note: store.notes[index] }));
      }
      if (method === "DELETE") {
        store.notes.splice(index, 1);
        return route.fulfill(envelope({ deleted: true, trash: { batchId: uuid(991), purgeAfter: "2026-12-07T03:00:00.000Z" } }));
      }
    }
    if (path === "/note-folders" && method === "GET") {
      const list = inbox(store);
      const items = [...store.folders].sort((a, b) => a.sortOrder - b.sortOrder).map((item) => ({ ...item, noteCount: list.filter((entry) => entry.folderId === item.id).length }));
      return route.fulfill(envelope({ items, unfiledCount: list.filter((entry) => entry.folderId === null).length, max: 30 }));
    }
    if (path === "/note-folders" && method === "POST") {
      if (store.folders.some((item) => item.name === body.name)) return route.fulfill(failure(409, "FOLDER_NAME_TAKEN"));
      const created = { ...folder(uuid(nextId++), body.name, 0), sortOrder: store.folders.length, createdAt: now, updatedAt: now };
      store.folders.push(created);
      return route.fulfill(envelope({ folder: created }, 201));
    }
    const folderMatch = path.match(/^\/note-folders\/([^/]+)$/u);
    if (folderMatch) {
      const target = store.folders.find((item) => item.id === folderMatch[1]);
      if (!target) return route.fulfill(failure(404, "NOT_FOUND"));
      if (method === "PATCH") {
        if (body.version !== target.version) return route.fulfill(failure(409, "VERSION_CONFLICT"));
        if (body.name && store.folders.some((item) => item.name === body.name && item.id !== target.id)) return route.fulfill(failure(409, "FOLDER_NAME_TAKEN"));
        Object.assign(target, body.name === undefined ? {} : { name: body.name }, body.sortOrder === undefined ? {} : { sortOrder: body.sortOrder }, { version: target.version + 1, updatedAt: now });
        return route.fulfill(envelope({ folder: { ...target } }));
      }
      if (method === "DELETE") {
        const moved = store.notes.filter((item) => item.folderId === target.id);
        for (const item of moved) item.folderId = null;
        store.folders = store.folders.filter((item) => item.id !== target.id);
        return route.fulfill(envelope({ deleted: true, movedNotes: moved.length }));
      }
    }
    if (path === "/note-tags" && method === "GET") {
      const counts = new Map();
      for (const item of inbox(store)) for (const tag of item.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      return route.fulfill(envelope({ items: [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)) }));
    }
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
// 화면 주소·탭 제목·브라우저 저장소에 폴더 이름·태그·제목이 남지 않았는지
async function expectNoTrace(page) {
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/admin/work/notes/");
  expect(await page.title()).toBe("메모 창고 | 행복한부동산 관리자");
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
}
const cards = (page) => page.locator("[data-nt-list] > .nt-card");
// 좁은 화면은 위 폴더 가로 줄, 1100px 이상은 왼쪽 폴더 목록
const folderBox = (page, width) => page.locator(width >= 1100 ? "[data-nt-folder-list]" : "[data-nt-folder-chips]");
// 979px 이하는 빠른 메모가 '빠른 메모 쓰기' 한 줄로 접혀 있다. 접혀 있을 때만 펼친다(여러 번 불러도 됨).
async function openQuickMemo(page) {
  const toggle = page.locator("[data-nt-quick-toggle]");
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}
const lastGet = (calls) => calls.all.filter((call) => call.startsWith("GET /notes?")).at(-1);

for (const width of [360, 390, 1280]) {
  test(`T2-213 메모 창고 ${width}px: 폴더 줄(모든 메모·즐겨찾기·미분류·폴더)로 거르고, 폴더를 보는 중 빠른 메모는 그 폴더에 넣으며, 주소·저장소에 폴더 이름이 남지 않는다`, async ({ page }) => {
    const assertNoErrors = collectErrors(page);
    const calls = await setup(page, { width });
    await page.goto("/admin/work/notes/");
    await expect(cards(page)).toHaveCount(5);
    expect(calls.all).toContain("GET /notes?inbox=1&sort=updated&limit=20");
    expect(calls.all).toContain("GET /note-folders");
    expect(calls.all).toContain("GET /note-tags");
    const box = folderBox(page, width);
    await expect(box).toBeVisible();
    await expect(folderBox(page, width >= 1100 ? 390 : 1280)).toBeHidden();
    const views = box.locator("[data-nt-view]:not([data-nt-view='add'])");
    await expect(views).toHaveText(["모든 메모 메모 5개", "★ 즐겨찾기", "미분류 메모 2개", "집 본 리스트 메모 2개", "안내문 메모 1개", "계약 준비 메모 0개"]);
    await expect(box.getByRole("button", { name: /모든 메모/u })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-nt-view-name]")).toHaveText("모든 메모");
    await expect(page.locator("[data-nt-count]")).toHaveText("메모 5개");
    await expect(page.locator("[data-nt-folder-tools]")).toBeHidden();

    // 폴더 고르기: folder=ID, 머리 이름, 이 폴더 도구 줄
    const chip = box.getByRole("button", { name: /집 본 리스트/u });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(chip).toBeFocused();
    await expect(cards(page)).toHaveCount(2);
    expect(lastGet(calls)).toBe(`GET /notes?inbox=1&folder=${F1}&sort=updated&limit=20`);
    await expect(page.locator("[data-nt-view-name]")).toHaveText("집 본 리스트");
    await expect(page.locator("[data-nt-folder-tools]")).toBeVisible();

    // 빠른 메모는 지금 폴더로
    await openQuickMemo(page);
    await page.locator("#nt-memo").fill("가상숲3단지 집 본 것. 동향.");
    await page.getByRole("button", { name: "메모 저장" }).click();
    await expect(page.locator("[data-nt-memo-status]")).toHaveText("✓ 메모를 '집 본 리스트' 폴더에 저장했습니다.");
    expect(calls.writes.at(-1)).toMatchObject({ method: "POST", path: "/notes", body: { body: "가상숲3단지 집 본 것. 동향.", folderId: F1 }, csrf: "test-csrf" });
    await expect(cards(page)).toHaveCount(3);
    await expect(box.getByRole("button", { name: /집 본 리스트/u })).toHaveText("집 본 리스트 메모 3개");
    await expect(box.getByRole("button", { name: /모든 메모/u })).toHaveText("모든 메모 메모 6개");

    // 즐겨찾기(starred=1, 수 없음)·미분류(folder=none)
    await box.getByRole("button", { name: "★ 즐겨찾기" }).click();
    await expect(cards(page)).toHaveCount(1);
    expect(lastGet(calls)).toBe("GET /notes?inbox=1&starred=1&sort=updated&limit=20");
    await expect(page.locator("[data-nt-folder-tools]")).toBeHidden();
    await box.getByRole("button", { name: /미분류/u }).click();
    await expect(cards(page)).toHaveCount(2);
    expect(lastGet(calls)).toBe("GET /notes?inbox=1&folder=none&sort=updated&limit=20");
    // 빈 폴더 문장
    await box.getByRole("button", { name: /계약 준비/u }).click();
    await expect(page.getByRole("heading", { name: "이 폴더에 메모가 없습니다" })).toBeVisible();
    // 폴더 목록은 처음 한 번만 읽었다(읽을 때마다 감사 1줄)
    expect(calls.all.filter((call) => call === "GET /note-folders")).toHaveLength(1);
    await expectNoTrace(page);
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    assertNoErrors();
  });
}

for (const width of [360, 390, 1280]) {
  test(`T2-213a 빠른 메모 접기 ${width}px: 979px 이하는 '빠른 메모 쓰기' 한 줄로 접혀 첫 화면에 첫 메모 카드가 들어오고, 쓰던 글은 접어도 남으며, 저장하면 다시 접힌다`, async ({ page }) => {
    const assertNoErrors = collectErrors(page);
    const calls = await setup(page, { width });
    await page.goto("/admin/work/notes/");
    await expect(cards(page)).toHaveCount(5);
    const toggle = page.locator("[data-nt-quick-toggle]");
    const memo = page.locator("#nt-memo");
    if (width >= 980) {
      // 넓은 화면은 지금처럼 펼친 채(접는 줄 없음), 제목 '빠른 메모'가 보임
      await expect(toggle).toBeHidden();
      await expect(memo).toBeVisible();
      await expect(page.getByRole("heading", { name: "빠른 메모" })).toBeVisible();
      assertNoErrors();
      return;
    }
    // 첫 화면(높이 900px) 안에 첫 메모 카드 윗부분이 들어옴
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveAccessibleName("빠른 메모 쓰기");
    await expect(memo).toBeHidden();
    const firstTop = await cards(page).first().evaluate((node) => node.getBoundingClientRect().top);
    expect(firstTop).toBeLessThan(900 - 80);
    const box = await toggle.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    // 펼치면 칸에 포커스, 쓰다가 접어도 글은 남고 줄에 '(쓰던 글 있음)'
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(memo).toBeFocused();
    await memo.fill("가상 급한 메모: 전세 문의");
    await toggle.click();
    await expect(memo).toBeHidden();
    await expect(toggle).toHaveAccessibleName("빠른 메모 쓰기 (쓰던 글 있음)");
    await toggle.click();
    await expect(memo).toHaveValue("가상 급한 메모: 전세 문의");
    await expect(toggle).toHaveAccessibleName("빠른 메모 쓰기");
    // 저장하면 글이 비고 다시 접히며, 포커스는 '빠른 메모 쓰기'로, 알림은 보임
    await page.getByRole("button", { name: "메모 저장" }).click();
    await expect(page.locator("[data-nt-memo-status]")).toHaveText("✓ 메모를 저장했습니다.");
    await expect(page.locator("[data-nt-memo-status]")).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
    await expect(memo).toBeHidden();
    expect(calls.writes.at(-1)).toMatchObject({ method: "POST", path: "/notes", body: { body: "가상 급한 메모: 전세 문의" } });
    expect(await overflowOf(page)).toBeLessThanOrEqual(0);
    assertNoErrors();
  });
}

test("T2-214 즐겨찾기 ☆/★: flags로 켜고 끄며(version 그대로), '즐겨찾기'를 보는 중에 끄면 목록에서 빠진다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const store = makeStore();
  const calls = await setup(page, { width: 390, store });
  await page.goto("/admin/work/notes/");
  await expect(cards(page)).toHaveCount(5);
  const target = cards(page).filter({ hasText: "모르는 번호" });
  const star = target.getByRole("button", { name: "즐겨찾기 켜기" });
  await expect(star).toHaveText("☆");
  await expect(star).toHaveAttribute("aria-pressed", "false");
  await star.click();
  await expect(target.getByRole("button", { name: "즐겨찾기 끄기" })).toHaveText("★");
  await expect(target.getByRole("button", { name: "즐겨찾기 끄기" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 즐겨찾기에 넣었습니다.");
  expect(calls.writes.at(-1)).toEqual({ method: "PATCH", path: `/notes/${uuid(504)}/flags`, body: { starred: true }, csrf: "test-csrf" });
  expect(store.notes[3].version).toBe(1);

  await page.locator("[data-nt-folder-chips]").getByRole("button", { name: "★ 즐겨찾기" }).click();
  await expect(cards(page)).toHaveCount(2);
  await cards(page).filter({ hasText: "가상숲1단지 84㎡ 집 본 것" }).getByRole("button", { name: "즐겨찾기 끄기" }).click();
  await expect(cards(page)).toHaveCount(1);
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 즐겨찾기에서 뺐습니다.");
  expect(calls.writes.at(-1).body).toEqual({ starred: false });
  assertNoErrors();
});

test("T2-215 태그 알약(10개 + '태그 더 보기')·#태그 찾기·'찾기 지우기'·정렬, 카드는 제목·사진 수·태그·시각과 긴 글 '전체 보기'", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 390 });
  await page.goto("/admin/work/notes/");
  await expect(cards(page)).toHaveCount(5);
  const tagRow = page.locator("[data-nt-tags]");
  const pills = tagRow.locator("[data-nt-tag]:not([data-nt-tag='__more'])");
  await expect(pills).toHaveCount(10);
  await expect(pills.first()).toHaveText("#84㎡ 메모 2개");
  const more = tagRow.getByRole("button", { name: "태그 더 보기 3" });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await expect(pills).toHaveCount(13);
  await expect(tagRow.getByRole("button", { name: "태그 접기" })).toBeFocused();
  await tagRow.getByRole("button", { name: "태그 접기" }).click();
  await expect(pills).toHaveCount(10);

  // 카드: 제목·사진 수·태그·고친 시각, 긴 글은 두 줄 + '전체 보기'
  const first = cards(page).first();
  await expect(first.locator(".nt-card__title")).toHaveText("가상숲1단지 84㎡ 집 본 것");
  await expect(first.locator(".nt-card__meta")).toContainText("사진 2장");
  await expect(first.locator(".nt-tag")).toHaveText(["#매매", "#84㎡"]);
  await expect(first.locator(".nt-card__at")).toHaveText(/14:10 고침$/u);
  const toggle = first.getByRole("button", { name: "전체 보기" });
  await expect(first.locator(".nt-card__body")).toHaveClass(/is-clamped/u);
  await toggle.click();
  await expect(first.getByRole("button", { name: "접기" })).toHaveAttribute("aria-expanded", "true");
  await expect(first.locator(".nt-card__body")).not.toHaveClass(/is-clamped/u);
  await expect(cards(page).filter({ hasText: "모르는 번호" }).getByRole("button", { name: "전체 보기" })).toHaveCount(0);

  // 태그 알약: 누르면 tag=, 다시 누르면 풀림
  await pills.filter({ hasText: "#84㎡" }).click();
  await expect(cards(page)).toHaveCount(2);
  expect(lastGet(calls)).toBe("GET /notes?inbox=1&tag=84%E3%8E%A1&sort=updated&limit=20");
  await expect(page.locator("[data-nt-count]")).toHaveText("찾은 메모 2개");
  await expect(pills.filter({ hasText: "#84㎡" })).toHaveAttribute("aria-pressed", "true");
  await expect(pills.filter({ hasText: "#84㎡" })).toBeFocused();
  await pills.filter({ hasText: "#84㎡" }).click();
  await expect(cards(page)).toHaveCount(5);

  // 찾기 칸 맨 앞 #태그는 태그, 나머지는 글 찾기
  await page.locator("#nt-q").fill("#전세 보증금");
  await page.locator("#nt-q").press("Enter");
  await expect(cards(page)).toHaveCount(1);
  expect(lastGet(calls)).toBe(`GET /notes?inbox=1&tag=${encodeURIComponent("전세")}&sort=updated&q=${encodeURIComponent("보증금")}&limit=20`);
  await expect(pills.filter({ hasText: "#전세" })).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-nt-clear]").click();
  await expect(cards(page)).toHaveCount(5);
  await expect(page.locator("#nt-q")).toHaveValue("");
  await expect(tagRow.locator("[aria-pressed='true']")).toHaveCount(0);
  await page.locator("#nt-q").fill("# ");
  await page.locator("#nt-q").press("Enter");
  await expect(page.locator("[data-nt-notice]")).toHaveText("# 뒤에 태그를 넣어 주세요. 예: #84㎡");

  // 정렬: 만든 순(sort=created) → 카드 시각은 쓴 시각
  await page.getByRole("button", { name: "만든 순" }).click();
  await expect(page.getByRole("button", { name: "만든 순" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "최근 고친 순" })).toHaveAttribute("aria-pressed", "false");
  expect(lastGet(calls)).toBe("GET /notes?inbox=1&sort=created&limit=20");
  await expect(cards(page).first()).toContainText("가상 체크 메모");
  await expect(cards(page).filter({ hasText: "가상숲1단지 84㎡ 집 본 것" }).locator(".nt-card__at")).toHaveText(/01:10 씀$|10:10 씀$/u);
  await expectNoTrace(page);
  assertNoErrors();
});

test("T2-216 폴더 만들기(같은 이름 막음)·이름 바꾸기·순서 앞으로·지우기(메모는 미분류로)", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const store = makeStore();
  const calls = await setup(page, { width: 1280, store });
  await page.goto("/admin/work/notes/");
  await expect(cards(page)).toHaveCount(5);
  const box = folderBox(page, 1280);

  await page.getByRole("button", { name: "+ 새 폴더" }).click();
  const name = page.getByLabel("새 폴더 이름");
  await expect(name).toBeFocused();
  await name.fill("안내문");
  await page.getByRole("button", { name: "폴더 만들기" }).click();
  await expect(page.locator("[data-nt-folder-panel-status]")).toHaveText("같은 이름의 폴더가 있습니다.");
  const writes = calls.writes.length;
  await name.fill("  가상 새 폴더 ");
  await name.press("Enter");
  await expect(page.locator("[data-nt-folder-status]")).toHaveText("✓ '가상 새 폴더' 폴더를 만들었습니다. 메모의 '폴더 옮기기'로 넣습니다.");
  expect(calls.writes.slice(writes)).toEqual([{ method: "POST", path: "/note-folders", body: { name: "가상 새 폴더" }, csrf: "test-csrf" }]);
  await expect(box.getByRole("button", { name: /가상 새 폴더/u })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "이 폴더에 메모가 없습니다" })).toBeVisible();
  await expect(page.locator("[data-nt-folder-panel]")).toHaveCount(0);

  // 이름 바꾸기
  await page.getByRole("button", { name: "폴더 이름 바꾸기" }).click();
  const rename = page.getByLabel("바꿀 폴더 이름");
  await expect(rename).toHaveValue("가상 새 폴더");
  await rename.fill("가상 손님 대기");
  await page.getByRole("button", { name: "이름 바꾸기", exact: true }).click();
  await expect(page.locator("[data-nt-folder-status]")).toHaveText("✓ 폴더 이름을 바꿨습니다.");
  expect(calls.writes.at(-1)).toMatchObject({ method: "PATCH", path: `/note-folders/${uuid(900)}`, body: { version: 1, name: "가상 손님 대기" } });
  await expect(page.locator("[data-nt-view-name]")).toHaveText("가상 손님 대기");

  // 순서 앞으로: 자리 번호가 달라진 두 폴더만 고침, 맨 뒤라 '순서 뒤로'는 꺼짐
  await expect(page.getByRole("button", { name: "순서 뒤로" })).toBeDisabled();
  const before = calls.writes.length;
  await page.getByRole("button", { name: "순서 앞으로" }).click();
  await expect(page.locator("[data-nt-folder-status]")).toHaveText("✓ 폴더 순서를 바꿨습니다.");
  expect(calls.writes.slice(before).map((write) => [write.path, write.body])).toEqual([
    [`/note-folders/${uuid(900)}`, { version: 2, sortOrder: 2 }],
    [`/note-folders/${F3}`, { version: 1, sortOrder: 3 }],
  ]);
  await expect(box.locator("[data-nt-view]")).toHaveText(["모든 메모 메모 5개", "★ 즐겨찾기", "미분류 메모 2개", "집 본 리스트 메모 2개", "안내문 메모 1개", "가상 손님 대기 메모 0개", "계약 준비 메모 0개"]);
  await expect(page.getByRole("button", { name: "순서 앞으로" })).toBeFocused();

  // 메모가 든 폴더 지우기: 한 번 묻고, 메모는 미분류로
  await box.getByRole("button", { name: /집 본 리스트/u }).click();
  await expect(cards(page)).toHaveCount(2);
  await page.getByRole("button", { name: "폴더 지우기" }).click();
  await expect(page.locator("[data-nt-folder-delete-text]")).toHaveText("'집 본 리스트' 폴더를 지울까요? 안에 든 메모 2개는 '미분류'로 옮기고 메모는 지우지 않습니다. 폴더는 휴지통에 넣지 않아 되살릴 수 없습니다.");
  await page.getByRole("button", { name: "그만두기" }).click();
  await expect(page.locator("[data-nt-folder-panel]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "폴더 지우기" })).toBeFocused();
  await page.getByRole("button", { name: "폴더 지우기" }).click();
  await page.getByRole("button", { name: "이 폴더 지우기" }).click();
  await expect(page.locator("[data-nt-folder-status]")).toHaveText("✓ '집 본 리스트' 폴더를 지웠습니다. 안에 있던 메모는 '미분류'에 있습니다.");
  expect(calls.writes.at(-1)).toMatchObject({ method: "DELETE", path: `/note-folders/${F1}`, body: {} });
  await expect(box.getByRole("button", { name: /모든 메모/u })).toHaveAttribute("aria-pressed", "true");
  await expect(box.getByRole("button", { name: /미분류/u })).toHaveText("미분류 메모 4개");
  await expect(box.getByRole("button", { name: /집 본 리스트/u })).toHaveCount(0);
  await expect(cards(page)).toHaveCount(5);
  await expectNoTrace(page);
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  assertNoErrors();
});

test("T2-217 '폴더 옮기기': 지금 폴더를 표시하고 바꿔야 단추가 켜지며, flags로 옮긴 뒤 폴더 숫자를 고치고 미분류 화면에서는 목록에서 뺀다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const store = makeStore();
  const calls = await setup(page, { width: 360, store });
  await page.goto("/admin/work/notes/");
  await expect(cards(page)).toHaveCount(5);
  const box = folderBox(page, 360);
  let target = cards(page).filter({ hasText: "모르는 번호" });
  await target.getByRole("button", { name: "폴더 옮기기" }).click();
  const panel = target.locator(".cu-move");
  await expect(panel.getByRole("radio")).toHaveCount(4);
  await expect(panel.getByRole("radio", { name: "미분류 (지금 폴더)" })).toBeChecked();
  await expect(panel.getByRole("radio", { name: "미분류 (지금 폴더)" })).toBeFocused();
  const go = panel.getByRole("button", { name: "이 폴더로 옮기기" });
  await expect(go).toBeDisabled();
  await panel.getByRole("radio", { name: "안내문" }).check();
  await expect(go).toBeEnabled();
  await go.click();
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 메모를 '안내문' 폴더로 옮겼습니다.");
  expect(calls.writes.at(-1)).toEqual({ method: "PATCH", path: `/notes/${uuid(504)}/flags`, body: { folderId: F2 }, csrf: "test-csrf" });
  expect(store.notes[3].version).toBe(1);
  await expect(cards(page)).toHaveCount(5);
  await expect(box.getByRole("button", { name: /미분류/u })).toHaveText("미분류 메모 1개");
  await expect(box.getByRole("button", { name: /안내문/u })).toHaveText("안내문 메모 2개");

  // 미분류 화면에서 폴더로 옮기면 목록에서 빠짐
  await box.getByRole("button", { name: /미분류/u }).click();
  await expect(cards(page)).toHaveCount(1);
  target = cards(page).first();
  await target.getByRole("button", { name: "폴더 옮기기" }).click();
  await target.getByRole("radio", { name: "계약 준비" }).check();
  await target.getByRole("button", { name: "이 폴더로 옮기기" }).click();
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 메모를 '계약 준비' 폴더로 옮겼습니다.");
  await expect(page.getByRole("heading", { name: "미분류 메모가 없습니다" })).toBeVisible();
  await expect(box.getByRole("button", { name: /계약 준비/u })).toHaveText("계약 준비 메모 1개");
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  assertNoErrors();
});

test("T2-218 '고치기'는 바뀐 칸(제목·글·태그)만 version과 함께 보내고, 태그를 바꾸면 태그 알약을 다시 읽으며, 칸으로 쓴 메모는 글 칸을 숨긴다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  const calls = await setup(page, { width: 390 });
  await page.goto("/admin/work/notes/");
  await expect(cards(page)).toHaveCount(5);

  let target = cards(page).filter({ hasText: "잔금일 안내" });
  await target.getByRole("button", { name: "고치기" }).click();
  await expect(target.getByLabel("제목")).toHaveValue("잔금일 안내");
  await expect(target.getByLabel("메모 글")).toBeFocused();
  await expect(target.getByLabel("태그")).toHaveValue("#잔금 #대출 #등기 #이사 #관리비");
  await target.getByRole("button", { name: "고친 메모 저장" }).click();
  await expect(target.locator("[data-nt-edit-status]")).toHaveText("바뀐 것이 없습니다.");
  await target.getByLabel("제목").fill("가상 잔금일 안내 문자");
  await target.getByRole("button", { name: "고친 메모 저장" }).click();
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 고친 메모를 저장했습니다.");
  expect(calls.writes.at(-1)).toEqual({ method: "PATCH", path: `/notes/${uuid(503)}`, body: { version: 1, title: "가상 잔금일 안내 문자" }, csrf: "test-csrf" });

  // 태그 6개는 막고, 바꾸면 tags만 보내고 태그 알약을 다시 읽음
  target = cards(page).filter({ hasText: "가상 잔금일 안내 문자" });
  await target.getByRole("button", { name: "고치기" }).click();
  await target.getByLabel("태그").fill("#잔금 #대출 #등기 #이사 #관리비 #가상");
  await target.getByRole("button", { name: "고친 메모 저장" }).click();
  await expect(target.locator("[data-nt-edit-status]")).toHaveText("태그는 5개까지 넣을 수 있습니다.");
  await expect(target.getByLabel("태그")).toBeFocused();
  const tagReads = calls.all.filter((call) => call === "GET /note-tags").length;
  await target.getByLabel("태그").fill("잔금, #가상안내");
  await target.getByRole("button", { name: "고친 메모 저장" }).click();
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 고친 메모를 저장했습니다.");
  expect(calls.writes.at(-1).body).toEqual({ version: 2, tags: ["잔금", "가상안내"] });
  await expect.poll(() => calls.all.filter((call) => call === "GET /note-tags").length).toBe(tagReads + 1);
  await expect(page.locator("[data-nt-tags]").getByRole("button", { name: /#가상안내/u })).toBeVisible();

  // 칸(블록)으로 쓴 메모: 글 칸 없이 제목·태그만
  target = cards(page).filter({ hasText: "가상 체크 메모" });
  await target.getByRole("button", { name: "고치기" }).click();
  await expect(target.locator("[data-nt-edit-body]")).toBeHidden();
  await expect(target.locator("[data-nt-edit-blocks]")).toBeVisible();
  await expect(target.getByLabel("제목")).toBeFocused();
  await target.getByLabel("제목").fill("가상 체크 메모 2");
  await target.getByRole("button", { name: "고친 메모 저장" }).click();
  await expect(page.locator("[data-nt-list-status]")).toHaveText("✓ 고친 메모를 저장했습니다.");
  expect(calls.writes.at(-1).body).toEqual({ version: 1, title: "가상 체크 메모 2" });
  await expectNoTrace(page);
  assertNoErrors();
});

test("T2-219 폴더·태그 다시 그리기 뒤에도 키보드 포커스가 남고, 폴더를 못 읽어도 메모 목록은 쓸 수 있다", async ({ page }) => {
  const assertNoErrors = collectErrors(page);
  await setup(page, { width: 360 });
  let folderReads = 0;
  await page.route((url) => url.pathname.endsWith("/api/admin/v1/work/note-folders"), (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    folderReads += 1;
    if (folderReads > 1) return route.fallback();
    return route.fulfill(failure(503, "STORAGE_UNAVAILABLE"));
  });
  await page.goto("/admin/work/notes/");
  await expect(cards(page)).toHaveCount(5);
  await expect(page.locator("[data-nt-folder-status]")).toContainText("폴더를 불러오지 못했습니다.");
  const chips = page.locator("[data-nt-folder-chips]");
  await expect(chips.locator("[data-nt-view]:not([data-nt-view='add'])")).toHaveText(["모든 메모", "★ 즐겨찾기", "미분류"]);
  // 폴더를 못 읽은 동안 '폴더 옮기기'는 미분류만 보이고 까닭을 알림
  const target = cards(page).filter({ hasText: "모르는 번호" });
  await target.getByRole("button", { name: "폴더 옮기기" }).click();
  await expect(target.locator("[data-nt-fmove-status]")).toContainText("폴더를 불러오지 못해");
  await target.getByRole("button", { name: "그만두기" }).click();
  await expect(target.getByRole("button", { name: "폴더 옮기기" })).toBeFocused();

  await page.getByRole("button", { name: "폴더 다시 불러오기" }).click();
  await expect(chips.getByRole("button", { name: /집 본 리스트/u })).toBeVisible();
  await expect(page.locator("[data-nt-folder-status]")).toHaveText("");
  expect(folderReads).toBe(2);

  // 키보드로 고르기: 다시 그린 뒤에도 같은 단추에 포커스
  const chip = chips.getByRole("button", { name: /안내문/u });
  await chip.focus();
  await page.keyboard.press("Enter");
  await expect(cards(page)).toHaveCount(1);
  await expect(chips.getByRole("button", { name: /안내문/u })).toBeFocused();
  await expect(chips.getByRole("button", { name: /안내문/u })).toHaveAttribute("aria-pressed", "true");
  expect(await overflowOf(page)).toBeLessThanOrEqual(0);
  assertNoErrors();
});
