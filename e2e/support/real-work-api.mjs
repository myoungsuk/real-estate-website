// 가짜 대신 진짜 업무 API(worker/admin-api.mjs → worker/work-*.mjs)를 브라우저 요청에 이어 붙인다.
// - 자료는 시험마다 새로 만든 메모리 DB(node:sqlite, migrations/work 전부, tests/work-test-kit.mjs)에만 쓴다. 원격 D1·외부 요청은 없다.
// - Access 로그인은 시험용 열쇠로 서명한 토큰을 붙여 흉내 내고, 쓰기 요청은 브라우저가 받은 CSRF 값을 그대로 넘긴다(서버가 검사).
// - 업무 API 밖(/api/admin/v1/work 아닌 곳)은 가짜 API와 같이 503으로 막는다.
// - files: 파일 저장소를 켠다(WORK_FILES_ENABLED + 메모리 R2, 메모 사진 PR 5). notePhotos면 WORK_NOTE_PHOTOS_ENABLED도 켠다.
//   사진 본문은 바이트 그대로(postDataBuffer) 넘기고 X-Work-* 머리도 넘기며, 응답도 바이트 그대로 돌려준다(미리보기·원본 그림).
import { randomUUID } from "node:crypto";
import { ORIGIN, authenticate, createR2, freshDb, rows, signToken, workEnv } from "../../tests/work-test-kit.mjs";
import { handleAdminApi } from "../../worker/admin-api.mjs";

const offline = { status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: { code: "TEST_OFFLINE", message: "시험 오류", retryable: true, details: [] }, requestId: "test" }) };

/**
 * @param {import("@playwright/test").Page} page
 * @param {{ now: Date, files?: { notePhotos?: boolean } }} options now: 서버 시각(브라우저 시계는 시험이 page.clock으로 따로 정함)
 */
export async function setupRealWorkApi(page, { now, files }) {
  const { database, db } = freshDb();
  const r2 = files ? createR2() : null;
  const env = workEnv(db, files ? { WORK_FILES_ENABLED: "true", WORK_FILES: r2, ...(files.notePhotos ? { WORK_NOTE_PHOTOS_ENABLED: "true" } : {}) } : {});
  const token = await signToken();
  const serverNow = now.getTime();
  const calls = [];
  await page.route("**/api/admin/**", (route) => route.fulfill(offline));
  await page.route("**/api/admin/v1/work/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const reading = method === "GET" || method === "HEAD";
    /** @type {Record<string, string>} */
    const headers = { "Cf-Access-Jwt-Assertion": token };
    const sent = request.headers();
    if (sent["x-admin-csrf"]) headers["X-Admin-CSRF"] = sent["x-admin-csrf"];
    if (!reading) {
      headers.Origin = ORIGIN;
      if (sent["content-type"]) headers["Content-Type"] = sent["content-type"];
      for (const [name, value] of Object.entries(sent)) if (name.startsWith("x-work-")) headers[name] = value;
    }
    const body = reading ? undefined : request.postDataBuffer() ?? undefined;
    if (body) headers["Content-Length"] = String(body.byteLength);
    calls.push(`${method} ${url.pathname.replace(/^.*\/api\/admin\/v1\/work/u, "")}${url.search}`);
    const response = await handleAdminApi(
      new Request(`${ORIGIN}${url.pathname}${url.search}`, { method, headers, body }),
      env,
      {
        authenticate,
        work: {
          now: () => serverNow,
          auditLog() {},
          randomUUID,
          openaiFetch: async () => {
            throw new Error("이 시험은 OpenAI를 부르지 않아야 함");
          },
        },
      },
    );
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
  // run: 시험 자료를 메모리 DB에 바로 넣는다(화면으로 넣기 어려운 거래·일정 등. 지어낸 값만).
  return { calls, r2, rows: (sql, ...values) => rows(database, sql, ...values), run: (sql, ...values) => database.prepare(sql).run(...values) };
}
