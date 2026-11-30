// 안내 문자 화면 '저장한 문구'(중개날개 대조표 12위 '특약·안내문 저장') 업무 API·순수 함수 시험(테스트 체크리스트 T2-203 ~ T2-208).
// 진짜 SQLite(node:sqlite)에 migrations/work 전체를 적용하고 가상 문구만 쓴다. 문구 제목·본문은 감사 기록에 남지 않아야 한다.
import test from "node:test";
import assert from "node:assert/strict";
import { freshDb, rows, work, workEnv } from "./work-test-kit.mjs";
import {
  MEMO_MAX,
  SNIPPETS_MAX,
  SNIPPET_BODY_MAX,
  SNIPPET_TITLE_MAX,
  appendToMemo,
  checkSnippetInput,
  filterSnippets,
  findSnippetPersonal,
  snippetErrorText,
  snippetPreview,
} from "../src/lib/work/message-snippets.mjs";

const OFFICE = { mobile: "010-2790-8675", email: "packjinok123@gmail.com" };
const audit = (database) => rows(database, "SELECT action, target_type, target_id, outcome, reason FROM audit_events WHERE action LIKE 'snippet.%' ORDER BY seq");
const stored = (database) => rows(database, "SELECT key, value_json FROM settings WHERE key LIKE 'message_snippets%' ORDER BY key");

async function make(env, body) {
  const result = await work(env, "/message-snippets", { method: "POST", body });
  assert.equal(result.status, 201, JSON.stringify(result.json));
  return result.json.data;
}

test("T2-203 저장한 문구 순수 함수: 입력 검사(종류·제목 한 줄 40자·본문 2,000자·제어 문자)·개인정보 꼴(사무소 번호·이메일·호수는 됨)·거르기·앞부분·메모에 붙이기 300자·오류 문장", () => {
  assert.deepEqual(checkSnippetInput({ kind: "clause", title: "  잔금  특약\n", body: "첫 줄  \r\n\r\n\r\n\r\n둘째 줄\t\n" }, { office: OFFICE }),
    { ok: true, value: { kind: "clause", title: "잔금 특약", body: "첫 줄\n\n둘째 줄" } });
  assert.deepEqual(checkSnippetInput({ kind: "memo", title: "", body: "" }), { ok: false, errors: ["kind", "title", "body"], personal: [] });
  assert.deepEqual(checkSnippetInput({ kind: "notice", title: "가".repeat(SNIPPET_TITLE_MAX + 1), body: "가" }).errors, ["title"]);
  assert.equal(checkSnippetInput({ kind: "notice", title: "가".repeat(SNIPPET_TITLE_MAX), body: "가".repeat(SNIPPET_BODY_MAX) }).ok, true);
  assert.deepEqual(checkSnippetInput({ kind: "notice", title: "가", body: "가".repeat(SNIPPET_BODY_MAX + 1) }).errors, ["body"]);
  assert.deepEqual(checkSnippetInput({ kind: "notice", title: "가", body: "가\u0007나" }).errors, ["body"], "줄바꿈·탭 밖 제어 문자");
  assert.deepEqual(checkSnippetInput({ kind: "notice", title: "가", body: 3 }).errors, ["body"]);
  assert.deepEqual(checkSnippetInput([], {}).errors, ["body"]);
  assert.deepEqual(checkSnippetInput({ title: "새 제목" }, { partial: true }), { ok: true, value: { title: "새 제목" } });
  assert.deepEqual(checkSnippetInput({}, { partial: true }).errors, ["body"], "고치기에 칸이 하나도 없음");

  assert.deepEqual(checkSnippetInput({ kind: "notice", title: "가", body: "연락: 010-1234-5678" }, { office: OFFICE }), { ok: false, errors: [], personal: ["body"] });
  assert.deepEqual(checkSnippetInput({ kind: "notice", title: "900101-1234567", body: "가" }, { office: OFFICE }).personal, ["title"]);
  assert.deepEqual(findSnippetPersonal("문의 010-2790-8675 · packjinok123@gmail.com · 근린생활시설 105호", OFFICE), [], "사무소 번호·이메일·주소 호수는 됨");
  assert.deepEqual(findSnippetPersonal("손님 guest@example.com", OFFICE), ["email"]);
  assert.deepEqual(findSnippetPersonal("０１０－１２３４－５６７８", OFFICE), ["phone"], "전각 숫자도 NFKC로 봄");

  const items = [{ id: "a", kind: "clause" }, { id: "b", kind: "notice" }, { id: "c", kind: "clause" }];
  assert.deepEqual(filterSnippets(items, "clause").map((item) => item.id), ["a", "c"]);
  assert.deepEqual(filterSnippets(items, "notice").map((item) => item.id), ["b"]);
  assert.deepEqual(filterSnippets(items, "all").map((item) => item.id), ["a", "b", "c"]);
  assert.equal(snippetPreview("첫 줄\n\n 둘째 줄 "), "첫 줄 · 둘째 줄");
  assert.equal(snippetPreview("가".repeat(80), 10), `${"가".repeat(9)}…`);

  assert.deepEqual(appendToMemo("", "특약"), { ok: true, value: "특약" });
  assert.deepEqual(appendToMemo("앞 글 \n", "특약"), { ok: true, value: "앞 글\n특약" });
  assert.deepEqual(appendToMemo("가".repeat(MEMO_MAX - 2), "나"), { ok: true, value: `${"가".repeat(MEMO_MAX - 2)}\n나` });
  assert.deepEqual(appendToMemo("가".repeat(MEMO_MAX - 1), "나"), { ok: false, length: MEMO_MAX + 1, max: MEMO_MAX });

  assert.match(snippetErrorText("VERSION_CONFLICT"), /먼저 고쳤습니다/u);
  assert.match(snippetErrorText("SNIPPET_LIMIT_REACHED"), new RegExp(`${SNIPPETS_MAX}개까지`, "u"));
  assert.match(snippetErrorText("VALIDATION_FAILED", ["body"]), /1 ~ 2,000자/u);
  assert.match(snippetErrorText("VALIDATION_FAILED", ["title"]), /1 ~ 40자/u);
  assert.equal(snippetErrorText("STORAGE_UNAVAILABLE"), "잠시 뒤 다시 해 주세요.");
});

test("T2-204 처음에는 빈 목록·version 0이고, 넣기는 새 문구를 맨 앞에 두며 version을 1씩 올리고, 고치기는 자리를 지키고, 지우기는 바로 지운다(휴지통 없음). 감사에는 종류만", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const first = await work(env, "/message-snippets");
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.data, { items: [], version: 0, limits: { max: SNIPPETS_MAX, titleMax: SNIPPET_TITLE_MAX, bodyMax: SNIPPET_BODY_MAX } });
  assert.deepEqual(stored(database), [], "읽기만으로는 settings에 쓰지 않음");

  const a = await make(env, { version: 0, kind: "clause", title: "가상 잔금 특약", body: "잔금일에 가상 조건을 확인한다." });
  assert.equal(a.version, 1);
  assert.equal(a.item.kind, "clause");
  assert.equal(a.item.createdAt, "2026-11-17T05:00:00.000Z");
  const b = await make(env, { version: 1, kind: "notice", title: "가상 방문 안내", body: "주차는 단지 내 상가 주차장\n문의 010-2790-8675" });
  assert.deepEqual(b.items.map((item) => item.id), [b.item.id, a.item.id], "새 문구가 맨 앞");
  assert.equal(b.version, 2);

  const patched = await work(env, `/message-snippets/${a.item.id}`, { method: "PATCH", body: { version: 2, title: "가상 잔금 특약(고침)" }, now: Date.parse("2026-11-18T05:00:00.000Z") });
  assert.equal(patched.status, 200, JSON.stringify(patched.json));
  assert.deepEqual(patched.json.data.items.map((item) => item.id), [b.item.id, a.item.id], "고쳐도 자리 그대로");
  assert.equal(patched.json.data.item.title, "가상 잔금 특약(고침)");
  assert.equal(patched.json.data.item.body, "잔금일에 가상 조건을 확인한다.", "보내지 않은 칸은 그대로");
  assert.equal(patched.json.data.item.createdAt, "2026-11-17T05:00:00.000Z");
  assert.equal(patched.json.data.item.updatedAt, "2026-11-18T05:00:00.000Z");
  assert.equal(patched.json.data.version, 3);

  const removed = await work(env, `/message-snippets/${b.item.id}`, { method: "DELETE", body: { version: 3 } });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.deepEqual(removed.json.data.items.map((item) => item.id), [a.item.id]);
  assert.equal(removed.json.data.version, 4);
  assert.equal(rows(database, "SELECT COUNT(*) AS n FROM trash_batches")[0].n, 0, "휴지통을 거치지 않음");

  const again = await work(env, "/message-snippets");
  assert.deepEqual(again.json.data.items, removed.json.data.items);
  assert.deepEqual(stored(database).map((row) => row.key), ["message_snippets", "message_snippets_version"]);
  assert.equal(stored(database)[1].value_json, "4");

  assert.deepEqual(audit(database), [
    { action: "snippet.create", target_type: "message_snippet", target_id: a.item.id, outcome: "ok", reason: "kind=clause" },
    { action: "snippet.create", target_type: "message_snippet", target_id: b.item.id, outcome: "ok", reason: "kind=notice" },
    { action: "snippet.update", target_type: "message_snippet", target_id: a.item.id, outcome: "ok", reason: "kind=clause" },
    { action: "snippet.delete", target_type: "message_snippet", target_id: b.item.id, outcome: "ok", reason: "kind=notice" },
  ]);
  const auditText = JSON.stringify(rows(database, "SELECT * FROM audit_events"));
  for (const word of ["가상 잔금", "가상 방문", "잔금일에", "주차는"]) assert.ok(!auditText.includes(word), `감사에 문구 글자 없음: ${word}`);
});

test("T2-205 version이 다르면 409 VERSION_CONFLICT이고 아무것도 바뀌지 않는다. 없는 ID는 404, UUID 꼴이 아니면 404, 허용 밖 방식은 405", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const a = await make(env, { version: 0, kind: "clause", title: "가상 특약", body: "가상 본문" });
  const before = stored(database);
  for (const [path, method, body] of [
    ["/message-snippets", "POST", { version: 0, kind: "notice", title: "늦은 넣기", body: "가상" }],
    [`/message-snippets/${a.item.id}`, "PATCH", { version: 0, title: "늦은 고치기" }],
    [`/message-snippets/${a.item.id}`, "DELETE", { version: 5 }],
  ]) {
    const result = await work(env, path, { method, body });
    assert.equal(result.status, 409, `${method} ${JSON.stringify(result.json)}`);
    assert.equal(result.json.error.code, "VERSION_CONFLICT");
  }
  assert.deepEqual(stored(database), before);
  assert.equal(audit(database).length, 1);

  const missing = await work(env, "/message-snippets/00000000-0000-4000-8000-00000000ffff", { method: "PATCH", body: { version: 1, title: "가상" } });
  assert.equal(missing.status, 404);
  assert.equal((await work(env, "/message-snippets/not-a-uuid", { method: "DELETE", body: { version: 1 } })).status, 404);
  const put = await work(env, "/message-snippets", { method: "PUT", body: {} });
  assert.equal(put.status, 405);
  assert.equal(put.response.headers.get("Allow"), "GET, POST");
  assert.equal((await work(env, `/message-snippets/${a.item.id}/x`)).status, 404, "더 깊은 경로는 이 API가 아님");
});

test("T2-206 입력이 틀리면 400 VALIDATION_FAILED(칸 이름), 개인정보 꼴이면 400 PERSONAL_DATA_PATTERN, 100개가 차면 409 SNIPPET_LIMIT_REACHED. 모두 저장하지 않는다", async () => {
  const { database, db } = freshDb();
  const env = workEnv(db);
  const cases = [
    [{ kind: "clause", title: "가", body: "가" }, ["version"]],
    [{ version: 0, kind: "clause", title: "가", body: "가", customerId: "x" }, ["customerId"]],
    [{ version: 0, kind: "memo", title: "가", body: "가" }, ["kind"]],
    [{ version: 0, kind: "clause", title: "", body: "가".repeat(SNIPPET_BODY_MAX + 1) }, ["title", "body"]],
  ];
  for (const [body, fields] of cases) {
    const result = await work(env, "/message-snippets", { method: "POST", body });
    assert.equal(result.status, 400, JSON.stringify(result.json));
    assert.equal(result.json.error.code, "VALIDATION_FAILED");
    assert.deepEqual(result.json.error.details, fields);
  }
  const personal = await work(env, "/message-snippets", { method: "POST", body: { version: 0, kind: "notice", title: "가상", body: "손님 010-1234-5678로 연락" } });
  assert.equal(personal.status, 400);
  assert.equal(personal.json.error.code, "PERSONAL_DATA_PATTERN");
  assert.deepEqual(personal.json.error.details, ["body"]);
  assert.deepEqual(stored(database), []);

  // 99개를 직접 넣고 100번째는 API로 넣은 뒤 101번째가 막히는지 본다
  const at = "2026-11-17T05:00:00.000Z";
  const items = Array.from({ length: SNIPPETS_MAX - 1 }, (_, index) => ({ id: `00000000-0000-4000-9000-${String(index).padStart(12, "0")}`, kind: "clause", title: `가상 ${index}`, body: "가상", createdAt: at, updatedAt: at }));
  database.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('message_snippets', ?, ?), ('message_snippets_version', '7', ?)").run(JSON.stringify(items), at, at);
  const hundredth = await make(env, { version: 7, kind: "notice", title: "백 번째", body: "가상" });
  assert.equal(hundredth.items.length, SNIPPETS_MAX);
  const over = await work(env, "/message-snippets", { method: "POST", body: { version: 8, kind: "notice", title: "넘침", body: "가상" } });
  assert.equal(over.status, 409);
  assert.equal(over.json.error.code, "SNIPPET_LIMIT_REACHED");
  assert.equal(JSON.parse(stored(database)[0].value_json).length, SNIPPETS_MAX);
});

test("T2-207 저장된 값이 깨졌으면 읽기·쓰기 모두 503 SNIPPETS_UNREADABLE이고 덮어쓰지 않는다. 업무 도구가 꺼져 있으면 이 API도 닫힌다", async () => {
  for (const [list, version] of [["{", "1"], [JSON.stringify([{ id: "x" }]), "1"], ["[]", "-1"], ["[]", "\"1\""]]) {
    const { database, db } = freshDb();
    const env = workEnv(db);
    database.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('message_snippets', ?, 'x'), ('message_snippets_version', ?, 'x')").run(list, version);
    const read = await work(env, "/message-snippets");
    assert.equal(read.status, 503, list);
    assert.equal(read.json.error.code, "SNIPPETS_UNREADABLE");
    const write = await work(env, "/message-snippets", { method: "POST", body: { version: 1, kind: "clause", title: "가상", body: "가상" } });
    assert.equal(write.status, 503);
    assert.deepEqual(stored(database).map((row) => row.value_json), [list, version], "깨진 값을 덮어쓰지 않음");
  }
  const { db } = freshDb();
  const off = await work(workEnv(db, { WORK_TOOLS_ENABLED: undefined }), "/message-snippets");
  assert.equal(off.status, 503);
  assert.equal(off.json.error.code, "WORK_DISABLED");
});

test("T2-208 저장한 문구 칸은 서버를 직접 부르지 않고(work-message-snippets-client.ts 한 곳), 브라우저 저장소·주소 바꾸기·기록 남기기·HTML 넣기를 쓰지 않으며, 특약 메모 바로 아래 접힌 칸으로 열 때만 부른다", async () => {
  const { readFile } = await import("node:fs/promises");
  const readSource = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
  const forbidden = [
    ["fetch", /\bfetch\s*\(/u],
    ["XMLHttpRequest", /XMLHttpRequest/u],
    ["sendBeacon", /sendBeacon/u],
    ["localStorage", /localStorage/u],
    ["sessionStorage", /sessionStorage/u],
    ["indexedDB", /indexedDB/iu],
    ["cookie", /document\.cookie/u],
    ["history", /\b(?:pushState|replaceState)\b/u],
    ["location write", /\blocation(?:\.(?:href|hash|search|pathname))?\s*=(?!=)/u],
    ["console", /\bconsole\.(?:log|info|warn|error|debug)\s*\(/u],
    ["innerHTML", /innerHTML|insertAdjacentHTML/u],
  ];
  for (const file of ["src/lib/work-message-snippets-section.ts", "src/lib/work/message-snippets.mjs", "src/pages/admin/work/messages.astro"]) {
    const source = await readSource(file);
    for (const [name, pattern] of forbidden) assert.doesNotMatch(source, pattern, `${file}: ${name}`);
  }
  const client = await readSource("src/lib/work-message-snippets-client.ts");
  assert.match(client, /import \{ readWorkData, writeWorkData \} from "\.\/work-customers-client";/u, "세션·CSRF·봉투 해석은 손님 화면과 같은 모듈");
  for (const [name, pattern] of forbidden.filter(([name]) => name !== "fetch")) assert.doesNotMatch(client, pattern, `client: ${name}`);
  const section = await readSource("src/lib/work-message-snippets-section.ts");
  assert.match(section, /from "\.\/work-message-snippets-client";/u);
  assert.match(section, /if \(open && !loaded\) void load\(\);/u, "칸을 처음 열 때만 부름(미리 그리기 중에는 누를 수 없음)");
  assert.match(section, /if \(!session\.enabled\) \{\r?\n\s*showState\(/u, "업무 도구가 꺼져 있으면 목록을 부르지 않음");

  const page = await readSource("src/pages/admin/work/messages.astro");
  const memoAt = page.indexOf('id="message-memo"');
  const boxAt = page.indexOf("data-ms-root");
  const formEnd = page.indexOf("</section>", memoAt);
  assert.ok(memoAt > 0 && boxAt > memoAt && boxAt < formEnd, "특약 메모 바로 아래, 입력 칸(form 쪽) 안");
  assert.match(page, /data-ms-panel hidden/u, "처음에는 접힘");
  assert.match(page, /<span class="admin-stage-badge">입력값은 저장 안 함<\/span>/u, "머리 딱지: 문구는 저장되므로 '입력값은 저장 안 함'(사용자 답 2026-11-30 13:49:39)");
  assert.match(page, /<textarea id="ms-body" rows="6" maxlength="2000" autocomplete="off"/u);
  assert.match(page, /<input id="ms-title" type="text" maxlength="40" autocomplete="off"/u);
  assert.match(page, /if \(event\.persisted\) snippets\.reset\(\);/u, "뒤로 가기 캐시 복원 때 접고 받은 목록을 버림");
  assert.match(page, /if \(snippets\.hasPending\(\)\) event\.preventDefault\(\);/u, "고치던 문구가 있으면 떠나기 전에 물음");
  assert.doesNotMatch(page.slice(page.indexOf("data-ms-root"), formEnd), /type="radio"/u, "위 문자 종류 단추의 reset()이 건드리는 radio를 쓰지 않음");
});
