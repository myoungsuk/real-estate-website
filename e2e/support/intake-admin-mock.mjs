// 집 내놓기 접수함(/admin/work/intake/, 설계서 23.7·23.8절)의 가짜 업무 API.
// 관리자 화면 시험(e2e/admin-intake.spec.mjs)이 쓴다. 실제 Worker·D1은 부르지 않는다(맞지 않는 관리 API는 503).
// 이름·전화·동·호수·남긴 말은 모두 지어낸 값이다.

export const NOW = new Date("2026-12-01T05:00:00Z"); // 한국 14:00
export const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const envelope = (data, status = 200) => ({ status, json: { ok: true, data, requestId: "test" } });
const failure = (status, code) => ({ status, json: { ok: false, error: { code, message: "시험 오류", retryable: false, details: [] }, requestId: "test" } });

export const FAKE_PHONE = "01055550101";
export const FAKE_HO = "1203";
export const EXISTING_CUSTOMER = { id: uuid(501), displayName: "가짜손님" };

const intake = (n, patch) => ({
  id: uuid(n),
  status: "new",
  source: "poster",
  posterId: uuid(301),
  posterLabel: "가상 유리문",
  phoneDigits: `0105555${String(n).padStart(4, "0")}`,
  ownerName: "",
  dealKind: "",
  complexSlug: null,
  place: "",
  dong: "",
  ho: "",
  tenure: "",
  areaClass: null,
  priceMan: null,
  rentMan: null,
  moveWhen: "",
  callTime: "",
  message: "",
  customerId: null,
  createdAt: "2026-12-01T04:30:00.000Z",
  updatedAt: "2026-12-01T04:30:00.000Z",
  daysLeft: 90,
  version: 1,
  ...patch,
});

export function makeIntakes() {
  return [
    intake(1, { phoneDigits: FAKE_PHONE, ownerName: "가짜집주인", dealKind: "sale", complexSlug: "leaders-city-4", dong: "402", ho: FAKE_HO, areaClass: 84, priceMan: 52000, moveWhen: "within_3m", message: "가짜 남긴 말입니다", createdAt: "2026-12-01T04:50:00.000Z" }),
    intake(2, { source: "site", posterId: null, posterLabel: null, createdAt: "2026-11-30T01:00:00.000Z", daysLeft: 5 }),
    intake(3, { status: "contacted", dealKind: "jeonse", complexSlug: "leaders-city-5", tenure: "public_rent", dong: "503", createdAt: "2026-11-28T01:00:00.000Z" }),
    intake(4, { status: "moved", phoneDigits: null, customerId: EXISTING_CUSTOMER.id, dealKind: "sale", complexSlug: "leaders-city-4", createdAt: "2026-11-20T01:00:00.000Z" }),
  ];
}

const poster = (n, patch) => ({
  id: uuid(n),
  label: `가상 포스터 ${n}`,
  url: "https://leaderscityhappy.com/sell/?p=h8t4w2r6ya",
  active: true,
  complexSlug: null,
  tearStrips: true,
  mgmtStamp: false,
  receivedCount: 0,
  lastReceivedAt: null,
  codeChangedAt: null,
  version: 1,
  ...patch,
});
export function makePosters() {
  return [
    poster(301, { label: "가상 유리문", url: "https://leaderscityhappy.com/sell/?p=k7m2q9xh4d", receivedCount: 3, lastReceivedAt: "2026-12-01T04:50:00.000Z" }),
    poster(302, { label: "가상 5블록 엘리베이터", url: "https://leaderscityhappy.com/sell/?p=r4w8xa3nfe", complexSlug: "leaders-city-5", tearStrips: false, mgmtStamp: true, active: false }),
  ];
}

// 목록 줄: 서버 listItemView(worker/work-intake.mjs)와 같은 칸. 호수 글은 싣지 않고 hasHo만, 전화는 끝 4자리만, 남긴 말 없음(23.7절).
const listItem = (row) => ({
  id: row.id,
  status: row.status,
  source: row.source,
  posterId: row.posterId,
  posterLabel: row.posterLabel,
  ownerName: row.ownerName,
  phoneLast4: row.phoneDigits ? row.phoneDigits.slice(-4) : "",
  dealKind: row.dealKind,
  complexSlug: row.complexSlug,
  place: row.place,
  dong: row.dong,
  hasHo: Boolean(row.ho),
  tenure: row.tenure,
  areaClass: row.areaClass,
  priceMan: row.priceMan,
  rentMan: row.rentMan,
  moveWhen: row.moveWhen,
  callTime: row.callTime,
  customerId: row.customerId,
  createdAt: row.createdAt,
  daysLeft: row.daysLeft,
  version: row.version,
});

/**
 * @param {import("@playwright/test").Page} page
 * loseMove: 옮기기 응답을 잃은 상황. "moved"면 옮긴 뒤 502, "notMoved"면 옮기지 않고 502(한 번만).
 * push: 휴대폰 알림 상태(GET /push-subscriptions). 처음 값은 꺼짐(공개 키 없음).
 * @param {{ enabled?: boolean, intakeEnabled?: boolean, intakes?: any[], posters?: any[], conflictOnce?: boolean, loseMove?: "moved" | "notMoved" | null, push?: { enabled: boolean, count: number, publicKey: string | null } }} [options]
 */
export async function routeIntakeAdmin(page, { enabled = true, intakeEnabled = true, intakes = makeIntakes(), posters = makePosters(), conflictOnce = false, loseMove = null, push = { enabled: false, count: 0, publicKey: null } } = {}) {
  const calls = { all: [], writes: [] };
  const rows = intakes.map((row) => ({ ...row }));
  let list = posters.map((row) => ({ ...row }));
  let site = { enabled: true, receivedCount: 7, lastReceivedAt: "2026-11-30T01:00:00.000Z" };
  let spam = 1;
  let next = 900;
  const counts = () => Object.fromEntries(["new", "contacted", "held", "moved"].map((status) => [status, rows.filter((row) => row.status === status).length]));
  const trashed = (id) => ({ deletedAt: NOW.toISOString(), purgeAfter: "2026-12-08T05:00:00.000Z", id });
  await page.route("**/api/admin/**", (route) => route.fulfill(failure(503, "TEST_OFFLINE")));
  await page.route("**/api/admin/v1/work/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname.replace(/^.*\/api\/admin\/v1\/work/u, "");
    calls.all.push(`${method} ${path}${url.search}`);
    const body = method === "GET" ? null : request.postDataJSON();
    if (method !== "GET") {
      calls.writes.push({ method, path, search: url.search, body });
      if (request.headers()["x-admin-csrf"] !== "test-csrf") return route.fulfill(failure(403, "CSRF_INVALID"));
    }
    if (path === "/session") return route.fulfill(envelope({ enabled, intakeEnabled, filesEnabled: false, administrator: "시험 관리자", csrfToken: enabled ? "test-csrf" : null, schemaVersion: enabled ? 12 : null }));
    if (!enabled) return route.fulfill(failure(503, "WORK_DISABLED"));
    if (path === "/push-subscriptions" && method === "GET") return route.fulfill(envelope(push));
    if (path === "/push-subscriptions/test" && method === "POST") return route.fulfill(envelope({ sent: push.count, removed: 0, failed: 0, count: push.count }));
    if (!intakeEnabled && path.startsWith("/intake")) return route.fulfill(failure(503, "INTAKE_DISABLED"));

    if (path === "/intake/posters" && method === "GET") return route.fulfill(envelope({ items: list, site }));
    if (path === "/intake/posters" && method === "POST") {
      const made = { ...poster(next++, {}), label: body.label, complexSlug: body.complexSlug, tearStrips: body.tearStrips, mgmtStamp: body.mgmtStamp };
      list = [...list, made];
      return route.fulfill(envelope({ poster: made }, 201));
    }
    if (path === "/intake/site" && method === "PATCH") {
      site = { ...site, enabled: body.enabled };
      return route.fulfill(envelope({ site }));
    }
    const posterMatch = /^\/intake\/posters\/([^/]+)(\/rotate)?$/u.exec(path);
    if (posterMatch) {
      const index = list.findIndex((row) => row.id === decodeURIComponent(posterMatch[1]));
      if (index < 0) return route.fulfill(failure(404, "NOT_FOUND"));
      const current = list[index];
      const version = method === "DELETE" ? Number(url.searchParams.get("version")) : body.version;
      if (version !== current.version) return route.fulfill(failure(409, "VERSION_CONFLICT"));
      if (method === "DELETE") {
        list = list.filter((row) => row.id !== current.id);
        return route.fulfill(envelope({ deleted: true }));
      }
      const updated = posterMatch[2]
        ? { ...current, url: "https://leaderscityhappy.com/sell/?p=n3w9c4d3xe", codeChangedAt: NOW.toISOString(), version: current.version + 1 }
        : { ...current, ...Object.fromEntries(Object.entries(body).filter(([key]) => ["active", "tearStrips", "mgmtStamp", "label"].includes(key))), version: current.version + 1 };
      list[index] = updated;
      return route.fulfill(envelope({ poster: updated }));
    }

    if (path === "/intake" && method === "GET") {
      const status = url.searchParams.get("status");
      const items = rows.filter((row) => !status || row.status === status).map((row) => listItem(row));
      return route.fulfill(envelope({ items, nextCursor: null, counts: counts(), spamThisMonth: spam }));
    }
    const match = /^\/intake\/([^/]+)(\/move|\/spam)?$/u.exec(path);
    if (match) {
      const index = rows.findIndex((row) => row.id === decodeURIComponent(match[1]));
      if (index < 0) return route.fulfill(failure(404, "NOT_FOUND"));
      const row = rows[index];
      if (method === "GET") return route.fulfill(envelope({ intake: row, sameCustomers: row.phoneDigits === FAKE_PHONE ? [EXISTING_CUSTOMER] : [] }));
      const version = method === "DELETE" ? Number(url.searchParams.get("version")) : body.version;
      if (conflictOnce) {
        conflictOnce = false;
        return route.fulfill(failure(409, "VERSION_CONFLICT"));
      }
      if (version !== row.version) return route.fulfill(failure(409, "VERSION_CONFLICT"));
      if (method === "DELETE" || match[2] === "/spam") {
        rows.splice(index, 1);
        if (match[2] === "/spam") spam += 1;
        return route.fulfill(envelope(trashed(row.id)));
      }
      if (match[2] === "/move") {
        if (loseMove === "notMoved") {
          loseMove = null;
          return route.fulfill({ status: 502, contentType: "text/html", body: "<html>bad gateway</html>" });
        }
        const customerId = body.target === "existing" ? body.customerId : uuid(next++);
        rows[index] = { ...row, status: "moved", customerId, phoneDigits: null, ownerName: "", place: "", dong: "", ho: "", priceMan: null, rentMan: null, message: "", version: row.version + 1 };
        if (loseMove === "moved") {
          loseMove = null;
          return route.fulfill({ status: 502, contentType: "text/html", body: "<html>bad gateway</html>" });
        }
        return route.fulfill(envelope({ customerId, ...(body.makeDeal ? { dealId: uuid(next++) } : {}) }));
      }
      if (method === "PATCH") {
        rows[index] = { ...row, status: body.status, version: row.version + 1 };
        return route.fulfill(envelope({ intake: rows[index] }));
      }
    }
    return route.fulfill(failure(404, "NOT_FOUND"));
  });
  return calls;
}
