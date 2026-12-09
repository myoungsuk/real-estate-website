// 업무 도구 단계 P3 AI 블로그 글 초안 API 시험(설계서 22.9·22.11·22.15절, 지시서 D-1 ~ D-7, 날개-2 결과 56.4 ~ 56.9절).
// 진짜 SQLite(node:sqlite)에 migrations/work를 적용하고, Claude는 tests/claude-fixtures.mjs의 가짜 fetch로만 부른다(실제 호출 0번).
// 2026-12-09 Claude로 옮김: 만들기(POST)는 queued 행만 넣고 Claude를 부르지 않으며, 1분 예약(runClaudeCron)이 가져가 부른다.
// 가짜 표식: Claude 키 ZZCLAUDE-7F3A-…, 소재지 ZZTEST-7F3A(실제 고객·주소가 아님).
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { BLOG_STYLES, EMPHASIS_MAX, checkBlogDraft } from "../src/lib/work/blog-checks.mjs";
import { findBlogSource } from "../src/lib/work/blog-sources.mjs";
import { formatKoreanWon } from "../src/lib/work/work-format.mjs";
import complexes from "../src/data/complexes.json" with { type: "json" };
import listings from "../src/data/listings.json" with { type: "json" };
import bundledNaverListings from "../src/data/naver-listings.json" with { type: "json" };
import rules from "../src/data/work/ad-disclosure-rules.json" with { type: "json" };
import { listBlogSources } from "../src/lib/work/blog-sources.mjs";
import { BLOG_INSTRUCTIONS, BLOG_SET_LINES, blogSources, blogSourcesFor, buildClaudeRequest, emphasisNumbersOf, estimateInputTokens } from "../worker/work-blog.mjs";
import { runClaudeCron } from "../worker/work-ai-cron.mjs";
import { handleAdminApi } from "../worker/admin-api.mjs";
import { runRealpriceCron } from "../worker/work-scheduled.mjs";
import { createWorkCsrfToken } from "../worker/work-security.mjs";
import {
  FAKE_FALLBACK_MODEL,
  FAKE_MAX_OUTPUT,
  FAKE_MODEL,
  FALLBACK_BETA,
  blogEnv,
  completed,
  hangBeforeHeaders,
  httpError,
  installNetworkTrap,
  maxTokens,
  networkError,
  refusal,
  sampleResult,
  scriptedClaude,
  stallAfterStart,
  streamBreak,
  streamErrorEvent,
} from "./claude-fixtures.mjs";
import { NOW, ORIGIN, OWNER, SECRET, allMigrationSql, authenticate, createD1, freshDb, migrationFiles, rows, signToken, work as kitWork } from "./work-test-kit.mjs";

const LOCATION = "대전 동구 ZZTEST-7F3A동 999-9";
const OFFICE_PHONE = "010-2790-8675";
// 네이버 매물은 매일 부동산뱅크 동기화로 바뀌므로(내려간 매물 번호를 박으면 동기화의 npm test가 멈춤), 이 파일의 업무 API 호출은
// 모두 가상 네이버 매물(NAVER_FIXTURE)을 넣어 부른다(work-test-kit naverListings → work-blog.mjs blogSourcesFor). 단지·손님 매물은 번들 그대로.
// 넣지 않으면 운영과 같은 번들 자료라는 것은 "기본은 번들 자료" 시험이 kitWork로 따로 본다.
const NAVER_FIXTURE = {
  checkedAt: "2026-11-24",
  items: [
    { id: "9900000201", title: "가상단지 202동", propertyType: "아파트", tradeType: "sale", priceLabel: "2억 6,000", areaLabel: "111B㎡ · 전용 84.77B㎡", floorLabel: "2/22층", direction: "남향", summary: "선호동 남향으로 저층이지만 해 잘드는 집입니다", registeredAt: "2026-08-25", source: "네이버페이 부동산", url: "https://fin.land.naver.com/articles/9900000201" },
    { id: "9900000202", title: "가상분양1단지", propertyType: "아파트분양권", tradeType: "sale", priceLabel: "4억 4,630", areaLabel: "85㎡ · 전용 59㎡", floorLabel: "8/29층", direction: "남서향", summary: "", registeredAt: "2026-10-22", source: "네이버페이 부동산", url: "https://fin.land.naver.com/articles/9900000202" },
    { id: "9900000203", title: "가상단지 203동", propertyType: "아파트", tradeType: "monthly-rent", priceLabel: "10,000/140", areaLabel: "113㎡ · 전용 84㎡", floorLabel: "중/33층", direction: "남동향", summary: "", registeredAt: "2026-11-01", source: "네이버페이 부동산", url: "https://fin.land.naver.com/articles/9900000203" },
  ],
};
const work = (env, path, options = {}) => kitWork(env, path, { naverListings: NAVER_FIXTURE, ...options });
const FIXTURE_SOURCES = blogSourcesFor(NAVER_FIXTURE);
const LISTING_SOURCE = findBlogSource(FIXTURE_SOURCES, "naver_listing", "9900000201"); // 가상단지 202동, 아파트 매매 2억 6,000, 전용 84.77㎡, 2/22층, 남향
const LISTING = { type: "naver_listing", id: LISTING_SOURCE.id };
const LISTING_NAME = "가상단지"; // Claude에 보내는 단지 이름(동 번호 뺌)
const LISTING_PRICE = formatKoreanWon(LISTING_SOURCE.facts.priceWon); // "2억 6,000만 원"
const { exclusiveM2: LISTING_M2, floor: LISTING_FLOOR, totalFloors: LISTING_TOTAL, direction: LISTING_DIRECTION } = LISTING_SOURCE.facts;
const COMPLEX = { type: "complex", id: "leaders-city-5" };
const PRESALE_ID = "9900000202"; // 가상 분양권(고를 수 없음)
const FULL_FEE_ITEMS = { general: 50000, electricity: 30000, water: 10000, gas: 10000, heating: 20000, internet: 10000, tv: 10000, other: 10000 };
const listingInputs = (extra = {}) => ({
  location: LOCATION,
  kind: "아파트",
  violation: "none",
  moveIn: { type: "now" },
  rooms: 3,
  bathrooms: 2,
  approvalDate: "2016-06-30",
  parking: { basis: "perHousehold", value: 1.2 },
  managementFee: { type: "fixed", monthlyWon: 150000, items: FULL_FEE_ITEMS },
  directionBasis: "거실",
  ...extra,
});
const listingResult = (overrides = {}) => sampleResult({
  title: `${LISTING_NAME} ${LISTING_DIRECTION} 매매`,
  paragraphs: [`매매 ${LISTING_PRICE}, 전용 ${LISTING_M2}㎡, ${LISTING_FLOOR}층 ${LISTING_DIRECTION}입니다.`, "관리비는 월 15만 원입니다."],
  snsShort: `${LISTING_NAME} 매매 ${LISTING_PRICE}`,
  factsUsed: [`매매 ${LISTING_PRICE}`, `전용 ${LISTING_M2}㎡`],
  ...overrides,
});
// 지금 설정의 최대 예상 비용(입력 추정 + 출력 상한 × 단가). 화면·문서의 "1편 약 0.21달러"와 같은 크기.
// 단가는 가짜 단가표(입력 100만 토큰당 4달러·출력 20달러, 출력 상한 64,000).
const reservedFor = (call) => Math.ceil((estimateInputTokens(call.body) * 4_000_000 + FAKE_MAX_OUTPUT * 20_000_000) / 1_000_000);
const ACTUAL_4000_5000 = Math.ceil((4000 * 4_000_000 + 5000 * 20_000_000) / 1_000_000); // 116,000 마이크로달러
// 보낸 요청의 입력 JSON(payload)·지시문·결과 스키마.
const payloadOf = (call) => JSON.parse(call.body.messages[0].content[0].text);
const textOf = (call) => call.body.messages[0].content[0].text;
const schemaOf = (call) => call.body.output_config.format.schema;
// 1분 예약 1번(가짜 Claude만). 만든 뒤 1분이 지난 시각이 기본값이다.
const cron = (env, claude, { now = NOW + 60_000, log = () => {}, claudeTimeoutMs } = {}) =>
  runClaudeCron(env, { claudeFetch: claude.fetcher, now: () => now, log, naverListings: NAVER_FIXTURE, claudeTimeoutMs });

const usageRows = (database) => rows(database, "SELECT day, create_requests, estimated_cost_micro_usd, input_tokens, output_tokens FROM ai_usage_daily ORDER BY day");
const draftRows = (database) => rows(database, "SELECT * FROM blog_drafts ORDER BY created_at, id");
const auditRows = (database) => rows(database, "SELECT action, outcome, target_type, reason FROM audit_events ORDER BY seq");
const dumpAll = (database) => JSON.stringify(["blog_drafts", "audit_events", "settings", "ai_usage_daily"].map((table) => rows(database, `SELECT * FROM ${table}`)));

async function setLimits(env, { daily = 10, monthly = 10_000_000, version = 0 } = {}) {
  const result = await work(env, "/blog/limits", { method: "PUT", body: { version, dailyCreateLimit: daily, monthlyCostLimitMicroUsd: monthly } });
  assert.equal(result.status, 200, JSON.stringify(result.json));
  return result.json.data;
}

function blogDb(options) {
  const fresh = freshDb(options);
  return { ...fresh, env: blogEnv(fresh.db) };
}

test("TK-59 0004는 0001 ~ 0003 위에 blog_drafts를 더하고 구조 번호 4·ai_limits_version 0만 넣으며, 한도 행은 넣지 않고 앞 파일은 바뀌지 않음", async () => {
  // 원격에 적용한 0001 ~ 0007은 고치지 않는다(LF 기준 SHA-256 고정, 0001 ~ 0003은 f7dc990과 같음, 0004는 2026-11-20 원격 적용, 0005는 2026-11-21 원격 적용(매출장부), 0006은 2026-11-22 원격 적용(할 일)).
  const fixed = {
    "0001_init.sql": "7ba0f35651a81874a9320214f49154bb6983e67f4701ccf342749204dd3035d2",
    "0002_deal_schedule_inputs.sql": "9adbf0997bb201212c71fc9bf9170c35557f6a1d9e2d05155279000622accd51",
    "0003_public_realprice.sql": "8dcbf692b4a33a4ac252934d6c9098d74b94de9fca7e467cdafb5fcc957ca468",
    "0004_blog_drafts.sql": "94304bd41036bdcc9bc71d3718d364e021f00bfbc997ff05198190d20606bc51", // 2026-11-20 원격 적용
    "0005_ledger.sql": "e05cda1dcc48b5dce418b797997968e0751787fd607304297c8c435c168e49eb", // 2026-11-21 원격 적용(매출장부)
    "0006_tasks.sql": "8ee2a701457ff2e8a9fd88949a86cb5ff70c57131f156eea0ea8e905afc7e180", // 2026-11-22 원격 적용(할 일)
    "0007_trash.sql": "246bb9634745e9c549cadbf2e41d63ef660568a0cecf97397a84f72f215e5dd7", // 2026-11-22 원격 적용(휴지통)
  };
  for (const [name, hash] of Object.entries(fixed)) {
    const text = (await readFile(new URL(`../migrations/work/${name}`, import.meta.url), "utf8")).replace(/\r\n/gu, "\n");
    assert.equal(createHash("sha256").update(text).digest("hex"), hash, name);
  }
  assert.deepEqual(migrationFiles, [...Object.keys(fixed), "0008_realprice_regions.sql", "0009_appointments.sql", "0010_task_customer.sql", "0011_memo_blocks.sql", "0012_intake.sql"]);

  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");
  for (const sql of allMigrationSql.slice(0, 3)) database.exec(sql);
  database.exec("INSERT INTO rt_watch_complexes (apt_seq, display_name, complex_slug, sort_order, created_at) VALUES ('30110-0001', '가상 단지', NULL, 0, '2026-11-20T00:00:00.000Z')");
  const before = rows(database, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((row) => row.name);
  database.exec(allMigrationSql[3]);
  const after = rows(database, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((row) => row.name);
  assert.deepEqual(after.filter((name) => !before.includes(name)), ["blog_drafts"]);
  assert.equal(rows(database, "SELECT value_json FROM settings WHERE key = 'schema_version'")[0].value_json, "4");
  assert.equal(rows(database, "SELECT value_json FROM settings WHERE key = 'ai_limits_version'")[0].value_json, "0");
  assert.equal(rows(database, "SELECT COUNT(*) AS n FROM settings WHERE key IN ('ai_daily_create_limit','ai_monthly_cost_limit_micro_usd')")[0].n, 0, "한도 행 없음(fail closed)");
  assert.equal(rows(database, "SELECT COUNT(*) AS n FROM rt_watch_complexes")[0].n, 1, "다른 표 자료 그대로");
  const insert = (status, closed = null, disclosure = "{}") => database.prepare(`INSERT INTO blog_drafts (id, source_type, source_id, source_title, status, closed, model, reasoning_effort, disclosure_json, usage_day, reserved_cost_micro_usd, created_at, updated_at)
    VALUES (?, 'complex', 'leaders-city-5', '리더스시티 5블록', ?, ?, 'm', 'xhigh', ?, '2026-11-20', 0, 'x', 'x')`).run(`id-${status}-${closed}-${disclosure.length}`, status, closed, disclosure);
  insert("queued");
  assert.throws(() => insert("done"), /CHECK/u, "상태 목록 밖");
  assert.throws(() => insert("queued", "kept"), /CHECK/u, "닫음 목록 밖");
  assert.throws(() => insert("queued", null, "not json"), /CHECK/u, "명시사항 JSON 아님");
  assert.throws(() => insert("queued", null, JSON.stringify({ a: "x".repeat(4001) })), /CHECK/u, "명시사항 4,000자 넘음");
  assert.throws(() => database.exec(allMigrationSql[3]), /already exists/u, "두 번 적용하면 멈춤");
});

test("TK-44 글 초안 켜기 값·Claude 설정: 정확히 true가 아니면 503 BLOG_DISABLED(D1 0), 설정이 빠지면 503 BLOG_CONFIG_MISSING(D1 0), 실거래가·단계 2와 따로 켬", async () => {
  for (const value of [undefined, "TRUE", "1", " true"]) {
    const { db } = freshDb();
    const result = await work(blogEnv(db, { WORK_BLOG_ENABLED: value }), "/blog/sources");
    assert.deepEqual([result.status, result.json.error.code, db.stats.statements], [503, "BLOG_DISABLED", 0], String(value));
  }
  const missing = [
    { ANTHROPIC_API_KEY: undefined },
    { ANTHROPIC_API_KEY: "short" },
    { ANTHROPIC_MODEL: undefined },
    { ANTHROPIC_MODEL: "bad model" },
    { ANTHROPIC_EFFORT: undefined },
    { ANTHROPIC_EFFORT: "minimal" },
    { ANTHROPIC_MAX_OUTPUT_TOKENS: "999" },
    { ANTHROPIC_MAX_OUTPUT_TOKENS: "128001" },
    { ANTHROPIC_MAX_OUTPUT_TOKENS: "abc" },
    { ANTHROPIC_PRICES_JSON: undefined },
    { ANTHROPIC_PRICES_JSON: "{" },
    { ANTHROPIC_PRICES_JSON: JSON.stringify({ other: { input: 1, output: 1 } }) },
    { ANTHROPIC_PRICES_JSON: JSON.stringify({ [FAKE_MODEL]: { input: 1.5, output: 1 } }) },
    { ADMIN_CSRF_SECRET: "short" },
    { ADMIN_ALLOWED_ORIGINS: "not a url" },
  ];
  for (const extra of missing) {
    const { db } = freshDb();
    for (const path of ["/blog/sources", "/public-tools/session"]) {
      const result = await work(blogEnv(db, extra), path);
      assert.deepEqual([result.status, result.json.error.code], [503, "BLOG_CONFIG_MISSING"], `${JSON.stringify(extra)} ${path}`);
      assert.doesNotMatch(JSON.stringify(result.json), /ANTHROPIC|ZZCLAUDE/u, "응답에 Secret 이름·값 없음");
    }
    assert.equal(db.stats.statements, 0);
  }
  // OPENAI_*는 글 초안 판정에 쓰지 않는다(카드 배경 그림만 OpenAI).
  {
    const { db } = freshDb();
    assert.equal((await work(blogEnv(db, { OPENAI_API_KEY: undefined, OPENAI_MODEL: undefined, OPENAI_PRICES_JSON: undefined }), "/blog/sources")).status, 200);
  }
  // 작업별 모델이 있으면 그것을, 비면 ANTHROPIC_MODEL을 쓴다.
  const { db } = freshDb();
  const prices = JSON.stringify({ "claude-blog-only": { input: 4_000_000, output: 20_000_000 } });
  assert.equal((await work(blogEnv(db, { ANTHROPIC_MODEL_BLOG: "claude-blog-only", ANTHROPIC_PRICES_JSON: prices }), "/blog/sources")).status, 200);

  // 글 초안만 켬: 세션 blogEnabled true·realpriceEnabled false·업무 CSRF 토큰, 실거래가·단계 2 경로는 꺼진 그대로.
  const session = await work(blogEnv(db), "/public-tools/session");
  assert.equal(session.status, 200);
  assert.deepEqual([session.json.data.realpriceEnabled, session.json.data.blogEnabled, session.json.data.schemaVersion], [false, true, 12]);
  assert.match(session.json.data.csrfToken, /^\d+\.[A-Za-z0-9_-]+$/u);
  assert.equal((await work(blogEnv(db), "/realprice/status")).json.error.code, "REALPRICE_DISABLED");
  assert.equal((await work(blogEnv(db), "/session")).json.data.enabled, false);
  assert.equal((await work(blogEnv(db), "/customers")).json.error.code, "WORK_DISABLED");
});

test("TK-60 GET /blog/sources는 번들 공개 자료만 주고, 분양권은 고를 수 없는 이유를 붙이며, 종류·찾기 값을 검사한다(D1 쓰기·감사 0)", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  const all = await work(env, "/blog/sources");
  assert.equal(all.status, 200);
  const items = all.json.data.items;
  assert.ok(items.some((item) => item.type === "naver_listing" && item.id === LISTING.id));
  assert.deepEqual(items.filter((item) => item.type === "complex").map((item) => item.id), ["leaders-city-4", "leaders-city-5", "sinheung-sk-view"]);
  assert.ok(items.filter((item) => item.facts.propertyType === "아파트분양권").every((item) => item.blockedReason && item.category === null));
  assert.deepEqual(all.json.data.styles.map((style) => style.id), BLOG_STYLES.map((style) => style.id));
  const complexOnly = await work(env, "/blog/sources?type=complex");
  assert.ok(complexOnly.json.data.items.every((item) => item.type === "complex"));
  // 찾기 말은 단지 이름 가운데에 띄어쓰기를 넣은 것(예: "휴먼 시아2단지"). 서버 matchesBlogSourceQuery처럼 NFKC·소문자·띄어쓰기 무시로 대조한다.
  const fold = (text) => String(text).normalize("NFKC").replace(/\s/gu, "").toLowerCase();
  const compactName = LISTING_NAME.replace(/\s/gu, "");
  const query = await work(env, `/blog/sources?q=${encodeURIComponent(`${compactName.slice(0, 2)} ${compactName.slice(2)}`)}`);
  assert.ok(query.json.data.items.some((item) => item.id === LISTING.id), "고른 매물이 찾아짐");
  assert.ok(query.json.data.items.every((item) => fold(item.title).includes(fold(compactName))));
  for (const bad of ["?type=customer", `?q=${"가".repeat(31)}`]) {
    const result = await work(env, `/blog/sources${bad}`);
    assert.deepEqual([result.status, result.json.error.code], [400, "VALIDATION_FAILED"], bad);
  }
  assert.equal((await work(env, "/blog/sources", { method: "POST", body: {} })).status, 405);
  assert.equal(auditRows(database).length, 0);
});

test("TK-57 한도: 처음엔 행 없음(null)·기본값 하루 10편·월 10달러·오늘 사용량을 주고, 저장은 version guard·감사 settings.update, 낡은 version은 409, 범위 밖은 400", async () => {
  const { database, env } = blogDb();
  const first = await work(env, "/blog/limits");
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.data, {
    version: 0,
    dailyCreateLimit: null,
    monthlyCostLimitMicroUsd: null,
    defaults: { dailyCreateLimit: 10, monthlyCostLimitMicroUsd: 10_000_000 },
    ranges: { daily: [1, 100], monthly: [100_000, 200_000_000] },
    usage: { day: "2026-11-17", todayCreates: 0, monthCostMicroUsd: 0 },
  });
  const saved = await setLimits(env);
  assert.deepEqual([saved.version, saved.dailyCreateLimit, saved.monthlyCostLimitMicroUsd], [1, 10, 10_000_000]);
  assert.deepEqual(auditRows(database), [{ action: "settings.update", outcome: "ok", target_type: "settings", reason: "daily=10;monthly_micro_usd=10000000" }]);
  const stale = await work(env, "/blog/limits", { method: "PUT", body: { version: 0, dailyCreateLimit: 5, monthlyCostLimitMicroUsd: 5_000_000 } });
  assert.deepEqual([stale.status, stale.json.error.code], [409, "VERSION_CONFLICT"]);
  for (const [body, field] of [
    [{ version: 1, dailyCreateLimit: 0, monthlyCostLimitMicroUsd: 10_000_000 }, "dailyCreateLimit"],
    [{ version: 1, dailyCreateLimit: 101, monthlyCostLimitMicroUsd: 10_000_000 }, "dailyCreateLimit"],
    [{ version: 1, dailyCreateLimit: 10, monthlyCostLimitMicroUsd: 99_999 }, "monthlyCostLimitMicroUsd"],
    [{ version: 1, dailyCreateLimit: 10, monthlyCostLimitMicroUsd: 200_000_001 }, "monthlyCostLimitMicroUsd"],
    [{ version: 1, dailyCreateLimit: 10.5, monthlyCostLimitMicroUsd: 10_000_000 }, "dailyCreateLimit"],
    [{ version: 1, dailyCreateLimit: 10, monthlyCostLimitMicroUsd: 10_000_000, extra: 1 }, "extra"],
  ]) {
    const result = await work(env, "/blog/limits", { method: "PUT", body });
    assert.deepEqual([result.status, result.json.error.code, result.json.error.details.includes(field)], [400, "VALIDATION_FAILED", true], JSON.stringify(body));
  }
  assert.equal(auditRows(database).length, 1);
});

test("TK-57 한도 행이 없으면 만들기는 409 AI_LIMITS_MISSING이고 Claude·초안·사용량·감사 0", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  const claude = scriptedClaude();
  const result = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } });
  assert.deepEqual([result.status, result.json.error.code], [409, "AI_LIMITS_MISSING"]);
  assert.equal((await cron(env, claude)).blog.outcome, "idle", "가져갈 초안 없음");
  assert.deepEqual([claude.calls.length, draftRows(database).length, usageRows(database).length, auditRows(database).length], [0, 0, 0, 0]);
});

test("TK-46·TK-50·TK-61 단지 소개 글: 만들기는 최대 예상 비용을 미리 더하고 감사 blog.create와 queued 행만 넣으며(Claude 0번), 1분 예약이 가져가 1번 보내고 실제 비용으로 한 번만 바로잡음", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const claude = scriptedClaude([completed(sampleResult())]);
  const logs = [];
  const made = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "live", emphasis: "단지 앞 산책길" }, auditLog: (entry) => logs.push(entry) });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const draft = made.json.data.draft;
  assert.deepEqual([draft.status, draft.source.id, draft.needsLocation, draft.closed, draft.result], ["queued", "leaders-city-5", false, null, null]);
  assert.equal(claude.calls.length, 0, "만들기는 Claude를 부르지 않음");
  const [queued] = draftRows(database);
  assert.equal(queued.openai_response_id, null, "아직 가져가지 않음");
  assert.match(queued.result_json, /산책길/u, "보낼 내용(pending)은 가져갈 때까지만 둠");
  assert.doesNotMatch(JSON.stringify(made.json), /pending|산책길/u, "queued 행의 보낼 내용은 응답에 싣지 않음");
  assert.doesNotMatch(JSON.stringify((await work(env, "/blog/drafts")).json), /pending|산책길/u, "목록에도 싣지 않음");

  const ran = await cron(env, claude, { log: (entry) => logs.push(entry) });
  assert.deepEqual([ran.outcome, ran.blog.outcome, ran.blog.ran, ran.blog.completed], ["disabled", "ok", 1, 1], "계약서 쪽은 꺼진 그대로, 글 초안 1편 받음");
  const [call] = claude.calls;
  assert.equal(call.apiKeyIsFake, true);
  assert.ok(call.signal, "시간 제한 신호를 붙임");
  assert.equal(call.beta, FALLBACK_BETA, "대신 모델 베타 머리줄");
  assert.deepEqual([call.body.model, call.body.max_tokens, call.body.output_config.effort, call.body.fallbacks], [FAKE_MODEL, FAKE_MAX_OUTPUT, "xhigh", "default"]);
  assert.deepEqual([call.body.output_config.format.type, schemaOf(call).required], ["json_schema", ["title", "sections", "checklist", "hashtags", "instagram", "threads", "factsUsed"]]);
  assert.deepEqual(["thinking" in call.body, "temperature" in call.body, "stream" in call.body ? call.body.stream : true], [false, false, true], "생각·temperature 칸 없음, 스트림으로 받음");
  assert.equal(call.body.system, BLOG_INSTRUCTIONS);
  const payload = payloadOf(call);
  assert.equal(payload.kind, "complex");
  assert.equal(payload.style.instruction, BLOG_STYLES.find((style) => style.id === "live").instruction);
  assert.equal(BLOG_STYLES.filter((style) => textOf(call).includes(style.instruction)).length, 1, "성격 지시는 정확히 1개");
  assert.equal(payload.emphasis, "단지 앞 산책길");
  assert.doesNotMatch(JSON.stringify(call.body), new RegExp(`${OFFICE_PHONE}|30110-2023-00028`, "u"), "사무소 연락처·등록번호는 보내지 않음(코드가 붙임)");

  // 예약은 출력 상한 64,000 토큰 기준(만들 때 본문으로 잰 값과 보낸 본문으로 잰 값이 같음).
  const reserved = reservedFor(call);
  assert.equal(reserved, draftRows(database)[0].reserved_cost_micro_usd);
  assert.ok(reserved > 1_280_000 && reserved < 1_400_000, `1편 최대 예상 약 1.3달러(출력 64,000 × 20달러 = 1.28달러 + 입력): ${reserved}`);
  assert.deepEqual(auditRows(database).map((row) => row.action), ["settings.update", "blog.create"]);
  const [row] = draftRows(database);
  assert.deepEqual([row.status, row.reserved_cost_micro_usd, row.usage_day, row.model, row.reasoning_effort, row.actual_cost_micro_usd], ["completed", reserved, "2026-11-17", FAKE_MODEL, "xhigh", ACTUAL_4000_5000]);
  assert.match(row.openai_response_id, /^msg_fake/u, "메시지 ID를 남김");
  assert.doesNotMatch(row.disclosure_json, /산책길/u, "강조점 글은 저장하지 않음");
  assert.doesNotMatch(row.result_json, /산책길|pending/u, "가져갈 때 보낼 내용을 지움");
  assert.deepEqual(usageRows(database), [{ day: "2026-11-17", create_requests: 1, estimated_cost_micro_usd: ACTUAL_4000_5000, input_tokens: 4000, output_tokens: 5000 }]);

  const done = await work(env, `/blog/drafts/${draft.id}`, { now: NOW + 70_000 });
  assert.equal(done.status, 200);
  const finished = done.json.data.draft;
  assert.equal(finished.status, "completed");
  assert.deepEqual(finished.result.hashtags, ["#대전동구", "#리더스시티"]);
  assert.deepEqual(finished.checks, { blocks: [], warnings: [] });
  assert.equal(finished.actualCostMicroUsd, ACTUAL_4000_5000);

  // 다음 분 예약은 끝난 초안을 다시 가져가지 않는다.
  assert.equal((await cron(env, claude, { now: NOW + 120_000 })).blog.outcome, "idle");
  assert.deepEqual([claude.calls.length, claude.remaining(), claude.violations], [1, 0, []]);
  assert.equal(usageRows(database)[0].estimated_cost_micro_usd, ACTUAL_4000_5000);

  // 로그: 요청 ID·모델·생각 깊이·끝난 까닭·토큰·걸린 시간만(글·키·본문 없음).
  const blogLogs = logs.filter((entry) => entry.event === "blog_claude");
  assert.equal(blogLogs.length, 1);
  for (const entry of blogLogs) assert.deepEqual(Object.keys(entry).filter((key) => !["event", "requestId", "upstreamRequestId", "model", "effort", "status", "code", "stopReason", "inputTokens", "outputTokens", "ms"].includes(key)), []);
  assert.deepEqual([blogLogs[0].upstreamRequestId, blogLogs[0].stopReason], ["req_fake_0001", "end_turn"]);
  assert.doesNotMatch(JSON.stringify(logs), /ZZCLAUDE|리더스시티 5블록 단지를 소개|산책길/u);
});

test("TK-49·TK-67 운영자 결정 ②: 소재지는 명시사항이 다 찼는지만 보고 D1·Claude·로그에 넣지 않으며, 지번·동 번호·관리비 비목도 Claude로 보내지 않음", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const claude = scriptedClaude([completed(listingResult())]);
  const logs = [];
  const made = await work(env, "/blog/drafts", { method: "POST", body: { source: LISTING, style: "urgent", inputs: listingInputs(), emphasis: `급매 ${LISTING_PRICE}` }, auditLog: (entry) => logs.push(entry) });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.doesNotMatch(dumpAll(database).replace(/"request_id":"[^"]*"/gu, ""), /ZZTEST|999-9/u, "queued 행의 보낼 내용(pending)에도 소재지 0");
  await cron(env, claude, { log: (entry) => logs.push(entry) });
  const body = JSON.stringify(claude.calls[0].body);
  assert.doesNotMatch(body, /ZZTEST|999-9/u, "소재지 0");
  assert.doesNotMatch(body, /202동/u, "동 번호 0");
  // 넣은 가상 매물이 만들기 응답의 지금 자료(currentSource)로도 쓰인다(번들 자료로 찾으면 sourcePublic false).
  const viewOf = (result) => [result.status, result.json.data.draft.sourcePublic, result.json.data.draft.currentSource?.id];
  assert.deepEqual(viewOf(made), [201, true, LISTING.id]);
  assert.doesNotMatch(body, /electricity|heating|"general"|(?<!\d)50000(?!\d)/u, "관리비 비목 0");
  const payload = payloadOf(claude.calls[0]);
  assert.deepEqual([payload.listing.title, payload.listing.priceWon, payload.listing.exclusiveM2, payload.listing.floor, payload.listing.totalFloors, payload.listing.managementFee],
    [LISTING_NAME, LISTING_SOURCE.facts.priceWon, LISTING_M2, LISTING_FLOOR, LISTING_TOTAL, { type: "fixed", monthlyWon: 150000 }]);

  const done = await work(env, `/blog/drafts/${made.json.data.draft.id}`, { now: NOW + 70_000 });
  const draft = done.json.data.draft;
  assert.equal(draft.status, "completed");
  assert.equal(draft.needsLocation, true, "다시 열면 소재지를 다시 넣어야 함");
  assert.equal(draft.inputs.location, undefined);
  assert.deepEqual(draft.inputs.managementFee.items, FULL_FEE_ITEMS, "비목 금액은 명시사항용으로 D1에만 둠");
  assert.equal(draft.emphasisNumbers, LISTING_PRICE);
  assert.deepEqual(draft.checks.blocks, []);
  // requestId(감사 기록의 request_id)는 무작위 UUID라 999-9 같은 글자가 우연히 들어갈 수 있어 빼고 본다.
  assert.doesNotMatch(dumpAll(database).replace(/"request_id":"[^"]*"/gu, ""), /ZZTEST|999-9/u, "D1 어디에도 소재지 0");
  assert.doesNotMatch(JSON.stringify(logs.map((entry) => ({ ...entry, requestId: undefined }))), /ZZTEST|999-9/u);
  assert.doesNotMatch(JSON.stringify(done.json), /ZZTEST/u);
  // 조회(결과 받기)·다시 조회(끝난 초안)·다 씀 응답도 같은 가상 자료로 지금 자료를 붙인다.
  assert.deepEqual(viewOf(done), [200, true, LISTING.id]);
  assert.deepEqual(viewOf(await work(env, `/blog/drafts/${draft.id}`, {})), [200, true, LISTING.id]);
  assert.deepEqual(viewOf(await work(env, `/blog/drafts/${draft.id}/confirm`, { method: "POST", body: {} })), [200, true, LISTING.id]);
});

test("TK-48·TK-49 만들기 전에 막기: 명시사항 빈 칸은 400 DISCLOSURE_INCOMPLETE(빈 칸 이름), 개인정보 형식은 400 PERSONAL_DATA_PATTERN, 형식 밖은 400 — 모두 D1·감사·사용량·Claude 0", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const before = dumpAll(database);
  const post = (body) => work(env, "/blog/drafts", { method: "POST", body });
  const noLocation = await post({ source: LISTING, style: "plain", inputs: listingInputs({ location: undefined }) });
  assert.deepEqual([noLocation.status, noLocation.json.error.code, noLocation.json.error.details], [400, "DISCLOSURE_INCOMPLETE", ["location"]]);
  const many = await post({ source: LISTING, style: "plain", inputs: { location: LOCATION } });
  assert.equal(many.json.error.code, "DISCLOSURE_INCOMPLETE");
  assert.deepEqual(many.json.error.details.sort(), ["approvalDate", "bathrooms", "directionBasis", "kind", "managementFee", "moveIn", "parking", "rooms"].sort());
  // 정액 월 10만 원 이상인데 비목도 "확인 불가"도 없으면 관리비 빈 칸.
  const feeOnly = await post({ source: LISTING, style: "plain", inputs: listingInputs({ managementFee: { type: "fixed", monthlyWon: 150000 } }) });
  assert.deepEqual(feeOnly.json.error.details, ["managementFee"]);
  for (const [extra, field] of [
    [{ emphasis: "문의 010-1234-5678" }, "emphasis"],
    [{ emphasis: "메일 someone@example.com" }, "emphasis"],
    [{ emphasis: "주민 900101-1234567" }, "emphasis"],
    [{ inputs: listingInputs({ location: "대전 동구 ZZTEST 101호" }) }, "location"],
  ]) {
    const result = await post({ source: LISTING, style: "plain", inputs: listingInputs(), ...extra });
    assert.deepEqual([result.status, result.json.error.code, result.json.error.details], [400, "PERSONAL_DATA_PATTERN", [field]], JSON.stringify(extra));
    // requestId는 무작위 UUID라 1234 같은 글자가 우연히 들어갈 수 있어 빼고 본다.
    assert.doesNotMatch(JSON.stringify({ ...result.json, requestId: undefined }), /1234|someone|101호|ZZTEST/u, "응답에 입력값 없음");
  }
  for (const [body, field] of [
    [{ source: LISTING, style: "monthly", inputs: listingInputs() }, "style"], // 매매에 월세 성격
    [{ source: LISTING, style: "boast", inputs: listingInputs() }, "style"],
    [{ source: LISTING, inputs: listingInputs() }, "style"],
    [{ source: LISTING, style: "plain", inputs: listingInputs({ rooms: 21 }) }, "rooms"],
    [{ source: LISTING, style: "plain", inputs: listingInputs({ approvalDate: "2016-02-30" }) }, "approvalDate"],
    [{ source: LISTING, style: "plain", inputs: listingInputs({ unit: "101" }) }, "unit"],
    [{ source: LISTING, style: "plain", inputs: listingInputs(), emphasis: "가".repeat(501) }, "emphasis"], // 대표 현장 메모 500자 초과
    [{ source: { type: "naver_listing", id: PRESALE_ID }, style: "plain" }, "source"], // 분양권
    [{ source: { type: "customer", id: "x" }, style: "plain" }, "source"],
    [{ source: COMPLEX, style: "urgent" }, "style"], // 단지 소개 글에 급매
  ]) {
    const result = await post(body);
    assert.deepEqual([result.status, result.json.error.code, result.json.error.details.includes(field)], [400, "VALIDATION_FAILED", true], JSON.stringify(body).slice(0, 80));
  }
  const gone = await post({ source: { type: "naver_listing", id: "9999999999" }, style: "plain" });
  assert.deepEqual([gone.status, gone.json.error.code], [409, "SOURCE_NOT_PUBLIC"]);
  assert.equal(dumpAll(database), before, "D1 변화 0");
  const claude = scriptedClaude();
  assert.equal((await cron(env, claude)).blog.outcome, "idle", "가져갈 초안 없음");
  assert.equal(claude.calls.length, 0);

  // 사무소 확정 번호는 개인정보로 막지 않는다(보내면 그대로 201).
  const office = await work(env, "/blog/drafts", { method: "POST", body: { source: LISTING, style: "plain", inputs: listingInputs(), emphasis: `사무소 ${OFFICE_PHONE}` } });
  assert.equal(office.status, 201, JSON.stringify(office.json));
});

test("TK-62 예산: 하루 횟수를 다 쓰거나 월 상한을 넘으면 429 AI_BUDGET_EXCEEDED(daily·monthly), 초안 0, 한국 날짜가 바뀌면 다시 셈, 남은 1회에 여러 번 보내도 1번만", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env, { daily: 1 });
  const post = (now) => work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" }, now });
  const lastMinute = Date.parse("2026-11-17T14:59:59.000Z"); // 한국 11-17 23:59:59
  assert.equal((await post(lastMinute)).status, 201);
  for (let index = 0; index < 4; index += 1) {
    const over = await post(lastMinute);
    assert.deepEqual([over.status, over.json.error.code, over.json.error.details], [429, "AI_BUDGET_EXCEEDED", ["daily"]]);
  }
  assert.equal(draftRows(database).length, 1, "남은 1회에 5번 보내도 초안 1행");
  assert.equal((await post(Date.parse("2026-11-17T15:00:00.000Z"))).status, 201, "한국 11-18 00:00부터 다시 1회");
  assert.deepEqual(usageRows(database).map((row) => [row.day, row.create_requests]), [["2026-11-17", 1], ["2026-11-18", 1]]);

  // 월 상한: 이번 달 예상 합계 + 최대 예상 비용이 넘으면 막음(단계 4 사용량도 같은 행에서 셈).
  const month = blogDb();
  await setLimits(month.env, { daily: 10, monthly: 300_000 });
  month.database.exec("INSERT INTO ai_usage_daily (day, create_requests, estimated_cost_micro_usd) VALUES ('2026-11-01', 3, 150000)");
  const over = await work(month.env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } });
  assert.deepEqual([over.status, over.json.error.code, over.json.error.details], [429, "AI_BUDGET_EXCEEDED", ["monthly"]]);
  assert.equal(draftRows(month.database).length, 0);
  assert.deepEqual(usageRows(month.database).map((row) => [row.day, row.create_requests, row.estimated_cost_micro_usd]), [["2026-11-01", 3, 150000]], "늘리지 않음");
  // 지난달 사용량은 이번 달 합계에 들어가지 않는다.
  const nextMonth = await work(month.env, "/blog/limits", { now: Date.parse("2026-12-01T00:00:00.000Z") });
  assert.deepEqual(nextMonth.json.data.usage, { day: "2026-12-01", todayCreates: 0, monthCostMicroUsd: 0 });
});

// 초안 1편을 만들고(Claude 0번) 1분 예약 1번으로 respond를 받게 한다. 돌려주는 값: 초안 행·사용량·조회 응답 등.
async function runOneDraft(respond, { claudeTimeoutMs, body = { source: COMPLEX, style: "plain" } } = {}) {
  const { database, db, env } = blogDb();
  await setLimits(env);
  const claude = scriptedClaude([respond]);
  const made = await work(env, "/blog/drafts", { method: "POST", body });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const id = made.json.data.draft.id;
  const reserved = draftRows(database)[0].reserved_cost_micro_usd;
  const logs = [];
  const ran = await cron(env, claude, { claudeTimeoutMs, log: (entry) => logs.push(entry) });
  const polled = await work(env, `/blog/drafts/${id}`, { now: NOW + 70_000 });
  return { database, db, env, claude, id, reserved, ran, logs, polled, draft: polled.json.data.draft, row: draftRows(database)[0] };
}

test("TK-63 Claude 부르기 실패 세 갈래(2026-12-09 대장 확정판): 스트림 시작 전 HTTP 오류·연결 실패는 예약을 전부 돌려주고 failed(4xx는 그 코드, 그 밖은 AI_UPSTREAM_DOWN), 시작 뒤 끊김·시간 초과는 돌려주지 않음 — 모두 1번만 부름", async (t) => {
  installNetworkTrap(t);
  const before = [
    [httpError(429, "rate_limit_error"), "AI_RATE_LIMITED"],
    [httpError(401, "authentication_error"), "AI_CONFIG_INVALID"],
    [httpError(403, "permission_error"), "AI_CONFIG_INVALID"],
    [httpError(404, "not_found_error"), "AI_NOT_FOUND"],
    [httpError(400, "invalid_request_error"), "AI_REQUEST_INVALID"],
    [httpError(500), "AI_UPSTREAM_DOWN"],
    [httpError(503), "AI_UPSTREAM_DOWN"],
    [httpError(529, "overloaded_error"), "AI_UPSTREAM_DOWN"],
    [networkError(), "AI_UPSTREAM_DOWN"],
  ];
  for (const [respond, code] of before) {
    const result = await runOneDraft(respond);
    assert.equal(result.claude.calls.length, 1, `${code}: 재시도 0회`);
    assert.deepEqual([result.row.status, result.row.error_code, result.row.actual_cost_micro_usd, result.row.result_json], ["failed", code, 0, null], code);
    assert.deepEqual(usageRows(result.database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]), [[0, 0]], `${code}: 예약 전부 되돌림`);
    assert.deepEqual([result.ran.blog.ran, result.ran.blog.completed], [1, 0]);
    assert.deepEqual([result.draft.status, result.draft.errorCode, result.draft.result], ["failed", code, null]);
    assert.doesNotMatch(JSON.stringify([result.polled.json, result.logs, dumpAll(result.database)]), /fake upstream error|ZZCLAUDE/u, "error.message·키 없음");
  }
  const after = [
    [streamErrorEvent(), "failed", "AI_UPSTREAM_FAILED", undefined],
    [streamBreak(), "unknown", "AI_STATE_UNKNOWN", undefined],
    [stallAfterStart(), "unknown", "AI_STATE_UNKNOWN", 50],
    [hangBeforeHeaders(), "unknown", "AI_STATE_UNKNOWN", 50], // 첫 이벤트 전이라도 시간 초과는 돌려주지 않음
    [completed(sampleResult(), { stop: false }), "unknown", "AI_STATE_UNKNOWN", undefined], // 끝 신호(message_stop) 없이 끝남
    [completed(sampleResult(), { stopReason: null }), "unknown", "AI_STATE_UNKNOWN", undefined], // 끝 이유(stop_reason) 없이 끝남
  ];
  for (const [respond, status, code, claudeTimeoutMs] of after) {
    const result = await runOneDraft(respond, { claudeTimeoutMs });
    assert.equal(result.claude.calls.length, 1, `${code}: 재시도 0회`);
    assert.deepEqual([result.row.status, result.row.error_code, result.row.actual_cost_micro_usd, result.row.result_json], [status, code, result.reserved, null], `${status} ${code}`);
    assert.deepEqual(usageRows(result.database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]), [[1, result.reserved]], `${code}: 되돌리지 않음`);
    assert.doesNotMatch(JSON.stringify([result.polled.json, result.logs, dumpAll(result.database)]), /fake overloaded|ZZCLAUDE/u);
    // 다음 분 예약은 닫힌 행을 다시 가져가지 않는다(재시도 없음).
    const next = scriptedClaude();
    assert.equal((await cron(result.env, next, { now: NOW + 120_000 })).blog.outcome, "idle");
    assert.equal(next.calls.length, 0);
  }
});

test("만들 때의 출력 상한·모델·생각 깊이로 보낸다: 만든 뒤 설정을 바꿔도 1분 예약은 만들 때 값(보낼 내용에 실은 출력 상한)을 쓰고, 출력 상한이 없는 보낼 내용은 보내지 않고 예약을 되돌린다", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const made = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "live" } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  // 만든 뒤 설정을 바꿈(출력 상한 2,000·다른 모델·다른 깊이).
  const changed = { ...env, ANTHROPIC_MAX_OUTPUT_TOKENS: "2000", ANTHROPIC_MODEL: FAKE_FALLBACK_MODEL, ANTHROPIC_EFFORT: "low" };
  const claude = scriptedClaude([completed(sampleResult())]);
  await cron(changed, claude);
  const [call] = claude.calls;
  assert.deepEqual([call.body.max_tokens, call.body.model, call.body.output_config.effort], [FAKE_MAX_OUTPUT, FAKE_MODEL, "xhigh"], "만들 때 값");
  assert.equal(draftRows(database)[0].status, "completed");

  // 출력 상한이 빠진 보낼 내용(이 판 전에 만든 queued 행의 꼴)은 Claude를 부르지 않고 failed·예약 되돌림.
  const old = blogDb();
  await setLimits(old.env);
  assert.equal((await work(old.env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "live" } })).status, 201);
  old.database.prepare("UPDATE blog_drafts SET result_json = json_remove(result_json, '$.pending.maxOutputTokens')").run();
  const none = scriptedClaude();
  await cron(old.env, none);
  assert.equal(none.calls.length, 0, "Claude 0번");
  const [row] = draftRows(old.database);
  assert.deepEqual([row.status, row.error_code, row.actual_cost_micro_usd], ["failed", "AI_REQUEST_INVALID", 0]);
  assert.deepEqual(usageRows(old.database).map((usage) => [usage.create_requests, usage.estimated_cost_micro_usd]), [[0, 0]], "예약 되돌림");
});

test("TK-51 결과 받기: 끝까지 받은 응답은 실제 비용으로 바로잡고, 결과 모양이 틀리거나 거절(refusal)·잘림(max_tokens)이면 failed(원문 저장 안 함), 상한을 넘은 글은 잘라 completed", async (t) => {
  installNetworkTrap(t);
  // 2026-11-24부터 상한을 넘은 글자 수·개수는 잘라 받으므로 실패가 아니다(아래 over). 실패는 모양이 다르거나 제목·문단이 비었을 때뿐.
  const invalidResults = [
    sampleResult({ title: " " }),
    sampleResult({ paragraphs: [" "] }),
    sampleResult({ paragraphs: "문단" }),
    sampleResult({ hashtags: [1] }),
    { ...sampleResult(), extra: "x" },
    (() => {
      const result = sampleResult();
      delete result.factsUsed;
      return result;
    })(),
    "이건 JSON이 아닙니다",
    "```json\n{}\n```",
  ];
  for (const result of invalidResults) {
    const bad = await runOneDraft(completed(result));
    assert.deepEqual([bad.draft.status, bad.draft.errorCode, bad.draft.result], ["failed", "AI_RESULT_INVALID", null], JSON.stringify(result).slice(0, 60));
    assert.equal(bad.row.result_json, null, "원문 저장 안 함");
    assert.equal(usageRows(bad.database)[0].estimated_cost_micro_usd, ACTUAL_4000_5000, "실제 비용으로 바로잡음");
  }
  const edge = await runOneDraft(completed(sampleResult({ title: "가".repeat(60), snsShort: "나".repeat(200), paragraphs: Array.from({ length: 12 }, () => "다".repeat(600)), hashtags: Array.from({ length: 10 }, (_, index) => `태그${index}`) })));
  assert.equal(edge.draft.status, "completed", "경계값(60·200·12×600·10)은 통과");
  assert.equal("trimmed" in edge.draft.result, false, "경계값은 자르지 않음");
  const over = await runOneDraft(completed(sampleResult({ title: "가".repeat(61), snsShort: "나".repeat(201), paragraphs: Array.from({ length: 13 }, () => "다".repeat(601)), hashtags: Array.from({ length: 11 }, (_, index) => `태그${index}`) })));
  const trimmed = over.draft.result;
  assert.deepEqual([over.draft.status, over.draft.errorCode, trimmed.trimmed, trimmed.title.length, trimmed.snsShort.length, trimmed.paragraphs.length, Math.max(...trimmed.paragraphs.map((text) => text.length)), trimmed.hashtags.length],
    ["completed", null, true, 60, 200, 12, 600, 10], "넘친 결과는 상한으로 잘라 completed(trimmed)로 저장");
  assert.equal(usageRows(over.database)[0].estimated_cost_micro_usd, ACTUAL_4000_5000, "잘라 받아도 실제 비용으로 바로잡음");
  const refused = await runOneDraft(refusal());
  assert.deepEqual([refused.draft.status, refused.draft.errorCode, refused.draft.result], ["failed", "AI_RESULT_INVALID", null], "refusal");
  assert.equal(usageRows(refused.database)[0].estimated_cost_micro_usd, Math.ceil((4000 * 4_000_000 + 10 * 20_000_000) / 1_000_000), "거절도 실제 사용량으로 정산");
  const cut = await runOneDraft(maxTokens());
  assert.deepEqual([cut.draft.status, cut.draft.errorCode, cut.draft.result], ["failed", "AI_RESULT_INCOMPLETE", null], "max_tokens");
  assert.equal(usageRows(cut.database)[0].estimated_cost_micro_usd, Math.ceil((4000 * 4_000_000 + FAKE_MAX_OUTPUT * 20_000_000) / 1_000_000));
  assert.doesNotMatch(dumpAll(cut.database), /끊긴/u, "잘린 원문 저장 안 함");

  // 대신 모델(fallback)이 답했으면 그 모델 단가로 바로잡는다.
  const fallback = await runOneDraft(completed(sampleResult(), { model: FAKE_FALLBACK_MODEL }));
  assert.equal(fallback.draft.status, "completed");
  const fallbackActual = Math.ceil((4000 * 5_000_000 + 5000 * 25_000_000) / 1_000_000);
  assert.deepEqual([fallback.row.actual_cost_micro_usd, usageRows(fallback.database)[0].estimated_cost_micro_usd], [fallbackActual, fallbackActual]);
  // 단가표에 없는 모델이 답했거나 사용량을 모르면 예약한 값을 그대로 둔다(적게 세지 않음).
  const unpriced = await runOneDraft(completed(sampleResult(), { model: "claude-unpriced" }));
  assert.deepEqual([unpriced.draft.status, unpriced.row.actual_cost_micro_usd, usageRows(unpriced.database)[0].estimated_cost_micro_usd], ["completed", unpriced.reserved, unpriced.reserved]);
});

test("TK-51 시간(Claude): 30분 동안 가져가지 못한 초안은 보내지 않고 failed AI_QUEUE_TIMEOUT·비용 0·예약 되돌림, 가져간 뒤 14분 넘게 닫히지 않은 초안은 unknown·예약 그대로, 옛 OpenAI 행(resp_)은 failed·되돌림 — 모두 Claude 0번", async (t) => {
  installNetworkTrap(t);
  const setup = async () => {
    const { database, env } = blogDb();
    await setLimits(env);
    const made = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } });
    return { database, env, id: made.json.data.draft.id, reserved: usageRows(database)[0].estimated_cost_micro_usd };
  };
  const noCall = scriptedClaude();

  // 기다리는 끝 30분: 30분 정각까지는 그대로, 넘으면 조회만으로 닫힘.
  const queued = await setup();
  assert.equal((await work(queued.env, `/blog/drafts/${queued.id}`, { now: NOW + 30 * 60_000 })).json.data.draft.status, "queued");
  const timedOut = (await work(queued.env, `/blog/drafts/${queued.id}`, { now: NOW + 30 * 60_000 + 1_000 })).json.data.draft;
  assert.deepEqual([timedOut.status, timedOut.errorCode, timedOut.actualCostMicroUsd], ["failed", "AI_QUEUE_TIMEOUT", 0]);
  assert.deepEqual(usageRows(queued.database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]), [[0, 0]], "예약 되돌림");
  assert.equal(draftRows(queued.database)[0].result_json, null, "보낼 내용 지움");
  // 같은 일을 1분 예약이 먼저 해도 같고, 늦은 행은 가져가지 않는다.
  const queuedByCron = await setup();
  const swept = await cron(queuedByCron.env, noCall, { now: NOW + 31 * 60_000 });
  assert.deepEqual([swept.blog.changed, swept.blog.ran], [1, 0]);
  assert.deepEqual([draftRows(queuedByCron.database)[0].error_code, draftRows(queuedByCron.database)[0].result_json, usageRows(queuedByCron.database)[0].create_requests], ["AI_QUEUE_TIMEOUT", null, 0]);

  // 가져간 뒤 14분(예약 실행이 끊긴 경우를 흉내 내 claim 행을 직접 만든다).
  const leased = await setup();
  leased.database.exec(`UPDATE blog_drafts SET status = 'in_progress', openai_response_id = 'claim:00000000-0000-4000-8000-000000000001', result_json = NULL, updated_at = '${new Date(NOW).toISOString()}' WHERE id = '${leased.id}'`);
  assert.equal((await work(leased.env, `/blog/drafts/${leased.id}`, { now: NOW + 14 * 60_000 })).json.data.draft.status, "in_progress");
  const lost = (await work(leased.env, `/blog/drafts/${leased.id}`, { now: NOW + 14 * 60_000 + 1_000 })).json.data.draft;
  assert.deepEqual([lost.status, lost.errorCode, lost.actualCostMicroUsd], ["unknown", "AI_STATE_UNKNOWN", leased.reserved]);
  assert.deepEqual(usageRows(leased.database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]), [[1, leased.reserved]], "되돌리지 않음");

  // OpenAI 때 열린 채 남은 옛 행(resp_…): 결과를 받을 길이 없어 실패로 닫고 되돌린다.
  const old = await setup();
  old.database.exec(`UPDATE blog_drafts SET status = 'in_progress', openai_response_id = 'resp_old_1', result_json = NULL WHERE id = '${old.id}'`);
  const oldSwept = await cron(old.env, noCall);
  assert.deepEqual([oldSwept.blog.changed, oldSwept.blog.ran], [1, 0]);
  const [oldRow] = draftRows(old.database);
  assert.deepEqual([oldRow.status, oldRow.error_code, oldRow.actual_cost_micro_usd], ["failed", "AI_UPSTREAM_FAILED", 0]);
  assert.deepEqual(usageRows(old.database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]), [[0, 0]]);
  assert.equal(noCall.calls.length, 0, "정리는 Claude를 부르지 않음");
});

test("TK-64 두 예약이 같은 초안을 동시에 보도 가져가기는 1번만이라 Claude 1번·비용 바로잡기 1번", async (t) => {
  installNetworkTrap(t);
  const { database, db, env } = blogDb();
  await setLimits(env);
  const claude = scriptedClaude([completed(sampleResult())]);
  await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } });
  let inner;
  // 첫 예약이 가져가기(조건부 UPDATE)를 하기 직전에 둘째 예약이 먼저 가져가 끝까지 받는다.
  db.beforeNextBatch = async () => {
    inner = await cron(env, claude);
  };
  const outer = await cron(env, claude);
  assert.deepEqual([inner.blog.completed, outer.blog.completed, outer.blog.skipped], [1, 0, 1]);
  assert.deepEqual([claude.calls.length, claude.violations], [1, []]);
  assert.deepEqual(usageRows(database).map((row) => [row.create_requests, row.estimated_cost_micro_usd, row.input_tokens, row.output_tokens]), [[1, ACTUAL_4000_5000, 4000, 5000]], "1번만");
  assert.equal(draftRows(database)[0].actual_cost_micro_usd, ACTUAL_4000_5000);
});

test("TK-65 확정·취소: 완료 전 확정은 409, 확정은 감사 blog.confirm, 두 번 닫으면 409, 가져가기 전 취소는 Claude 0번·예약 되돌림, 가져간 뒤 취소는 결과를 버리되 실제 비용은 정산", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env, { monthly: 20_000_000 });
  const claude = scriptedClaude([completed(sampleResult())]);
  const first = (await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } })).json.data.draft;
  const early = await work(env, `/blog/drafts/${first.id}/confirm`, { method: "POST", body: {} });
  assert.deepEqual([early.status, early.json.error.code], [409, "DRAFT_STATE_CONFLICT"]);
  await cron(env, claude);
  const confirmed = await work(env, `/blog/drafts/${first.id}/confirm`, { method: "POST", body: {}, now: NOW + 66_000 });
  assert.deepEqual([confirmed.status, confirmed.json.data.draft.closed, confirmed.json.data.draft.closedAt], [200, "confirmed", new Date(NOW + 66_000).toISOString()]);
  assert.equal((await work(env, `/blog/drafts/${first.id}/confirm`, { method: "POST", body: {} })).status, 409);
  assert.equal((await work(env, `/blog/drafts/${first.id}/cancel`, { method: "POST", body: {} })).status, 409);
  assert.equal((await work(env, `/blog/drafts/${first.id}/confirm`, { method: "POST", body: { force: true } })).status, 400);

  // 가져가기 전 취소: Claude 0번, 예약 되돌림, 보낼 내용 지움, 다음 예약도 가져가지 않음.
  const usageBefore = usageRows(database)[0];
  const second = (await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } })).json.data.draft;
  const cancelled = await work(env, `/blog/drafts/${second.id}/cancel`, { method: "POST", body: {} });
  assert.deepEqual([cancelled.status, cancelled.json.data.draft.closed], [200, "cancelled"]);
  const secondRow = draftRows(database).find((row) => row.id === second.id);
  assert.deepEqual([secondRow.result_json, secondRow.actual_cost_micro_usd], [null, 0]);
  assert.deepEqual(usageRows(database)[0], usageBefore, "예약 되돌림");
  assert.equal((await cron(env, claude, { now: NOW + 120_000 })).blog.outcome, "idle");
  assert.deepEqual([claude.calls.length, claude.violations], [1, []], "취소한 초안은 부르지 않음");
  assert.deepEqual(auditRows(database).map((row) => row.action), ["settings.update", "blog.create", "blog.confirm", "blog.create", "blog.cancel"]);

  const list = await work(env, "/blog/drafts");
  assert.deepEqual(list.json.data.items.map((item) => [item.id, item.closed]), [[second.id, "cancelled"], [first.id, "confirmed"]]);
  assert.equal(list.json.data.items[1].title, "리더스시티 5블록 단지 소개");
  assert.equal((await work(env, "/blog/drafts/not-a-uuid")).status, 404);
  assert.equal((await work(env, "/blog/drafts/00000000-0000-4000-8000-999999999999")).status, 404);

  // 가져간 뒤(부르는 중) 취소: 받은 결과는 버리고 실제 비용·토큰은 적는다.
  const third = (await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } })).json.data.draft;
  const midway = scriptedClaude([async () => {
    const result = await work(env, `/blog/drafts/${third.id}/cancel`, { method: "POST", body: {} });
    assert.equal(result.status, 200);
    return completed(sampleResult())();
  }]);
  const ran = await cron(env, midway);
  assert.equal(midway.calls.length, 1);
  assert.equal(ran.blog.ran, 1);
  const thirdRow = draftRows(database).find((row) => row.id === third.id);
  assert.deepEqual([thirdRow.closed, thirdRow.status, thirdRow.result_json, thirdRow.check_json, thirdRow.actual_cost_micro_usd, thirdRow.input_tokens, thirdRow.output_tokens],
    ["cancelled", "in_progress", null, null, ACTUAL_4000_5000, 4000, 5000], "결과는 버리고 비용은 정산");
  const view = (await work(env, `/blog/drafts/${third.id}`)).json.data.draft;
  assert.deepEqual([view.closed, view.result], ["cancelled", null]);
  assert.equal(usageRows(database)[0].estimated_cost_micro_usd, ACTUAL_4000_5000 * 2, "취소해도 받은 몫은 정산(되돌리지 않음)");
});

test("TK-66 글 초안 쓰기의 Origin·CSRF 틀림은 403이고 신원 있는 거부로 남으며 초안·사용량 0", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const raw = async (headers) => {
    const request = new Request(`${ORIGIN}/api/admin/v1/work/blog/drafts`, { method: "POST", headers: { "Cf-Access-Jwt-Assertion": await signToken(), "Content-Type": "application/json", ...headers }, body: JSON.stringify({ source: COMPLEX, style: "plain" }) });
    const { handleAdminApi } = await import("../worker/admin-api.mjs");
    const { authenticate } = await import("./work-test-kit.mjs");
    const response = await handleAdminApi(request, env, { authenticate, work: { now: () => NOW } });
    return { status: response.status, json: await response.json() };
  };
  const { createWorkCsrfToken } = await import("../worker/work-security.mjs");
  const token = await createWorkCsrfToken("owner@example.com", SECRET, NOW);
  assert.deepEqual([(await raw({ Origin: "https://evil.example", "X-Admin-CSRF": token })).json.error.code], ["ORIGIN_DENIED"]);
  assert.deepEqual([(await raw({ Origin: ORIGIN })).json.error.code], ["CSRF_INVALID"]);
  assert.deepEqual(auditRows(database).slice(1).map((row) => [row.action, row.outcome, row.reason]), [["request.denied", "denied", "ORIGIN_DENIED"], ["request.denied", "denied", "CSRF_INVALID"]]);
  assert.deepEqual([draftRows(database).length, usageRows(database).length], [0, 0]);
});

test("TK-50·D-5 03:00 보관 정리: 실거래가 꺼져 있어도 다 씀·취소 30일 지난 초안은 지우고, 닫지 않은 30일 초안은 auto로 닫고, auto 30일 뒤 지움 — 다른 시각·구조 3이면 하지 않음", async () => {
  const at = Date.parse("2026-11-17T18:05:00.000Z"); // 한국 11-18 03:05
  const day = 24 * 60 * 60 * 1000;
  const iso = (ms) => new Date(ms).toISOString();
  const seed = (database) => {
    const insert = database.prepare(`INSERT INTO blog_drafts (id, source_type, source_id, source_title, status, closed, model, reasoning_effort, disclosure_json, usage_day, reserved_cost_micro_usd, created_at, updated_at, closed_at)
      VALUES (?, 'complex', 'leaders-city-5', '리더스시티 5블록', 'completed', ?, 'm', 'xhigh', '{}', '2026-10-01', 0, ?, ?, ?)`);
    insert.run("confirmed-old", "confirmed", iso(at - 40 * day), iso(at - 40 * day), iso(at - 31 * day));
    insert.run("cancelled-new", "cancelled", iso(at - 40 * day), iso(at - 40 * day), iso(at - 29 * day));
    insert.run("open-old", null, iso(at - 31 * day), iso(at - 31 * day), null);
    insert.run("open-new", null, iso(at - 29 * day), iso(at - 29 * day), null);
    insert.run("auto-old", "auto", iso(at - 70 * day), iso(at - 70 * day), iso(at - 31 * day));
  };
  const { database, db } = freshDb();
  seed(database);
  const log = [];
  const result = await runRealpriceCron({ WORK_DB: db }, { db, now: () => at, log: (entry) => log.push(entry), fetcher: async () => assert.fail("외부 요청 0") });
  assert.equal(result.outcome, "disabled", "실거래가는 꺼진 그대로");
  assert.deepEqual(rows(database, "SELECT id, closed FROM blog_drafts ORDER BY id").map((row) => [row.id, row.closed]), [["cancelled-new", "cancelled"], ["open-new", null], ["open-old", "auto"]]);
  assert.deepEqual(log, [{ event: "blog_cleanup", deleted: 2, autoClosed: 1, pendingCleared: 0 }]);

  const other = freshDb();
  seed(other.database);
  await runRealpriceCron({ WORK_DB: other.db }, { db: other.db, now: () => at + 10 * 60_000, log: () => {} });
  assert.equal(rows(other.database, "SELECT COUNT(*) AS n FROM blog_drafts")[0].n, 5, "03:10 이후는 하지 않음");
  assert.equal(other.db.stats.statements, 0, "켜기 값이 없고 03시 차례가 아니면 D1 0");

  const old = new DatabaseSync(":memory:");
  for (const sql of allMigrationSql.slice(0, 3)) old.exec(sql);
  const oldDb = createD1(old);
  assert.deepEqual(await runRealpriceCron({ WORK_DB: oldDb }, { db: oldDb, now: () => at, log: () => {} }), { outcome: "disabled" }, "구조 3(0004 전)이면 건너뜀");
});

test("TK-68 가짜 키 표식은 Claude 요청 머리줄에만 쓰이고 응답·로그·D1에 0, 시험 파일은 실제 환경값을 읽지 않으며 CSP에 Claude·OpenAI 주소 없음", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const claude = scriptedClaude([completed(sampleResult())]);
  const logs = [];
  const responses = [];
  const made = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" }, auditLog: (entry) => logs.push(entry) });
  responses.push(made.json);
  await cron(env, claude, { log: (entry) => logs.push(entry) });
  responses.push((await work(env, `/blog/drafts/${made.json.data.draft.id}`, { auditLog: (entry) => logs.push(entry), now: NOW + 70_000 })).json);
  responses.push((await work(env, "/public-tools/session")).json);
  responses.push((await work(env, "/blog/limits")).json);
  assert.equal(claude.calls.length, 1);
  assert.ok(claude.calls.every((call) => call.apiKeyIsFake));
  assert.doesNotMatch(JSON.stringify([responses, logs, dumpAll(database)]), /ZZCLAUDE/u);
  for (const name of (await readdir(new URL("./", import.meta.url))).filter((file) => /blog|openai|claude/u.test(file) && file.endsWith(".mjs"))) {
    const source = await readFile(new URL(`./${name}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, new RegExp(["process", "env", "(OPENAI|ANTHROPIC)"].join("\\.\\s*"), "u"), `${name}: 실제 환경값을 읽지 않음`);
  }
  const headers = await readFile(new URL("../public/_headers", import.meta.url), "utf8");
  assert.doesNotMatch(headers, /api\.openai\.com|api\.anthropic\.com/u);
});

test("buildClaudeRequest는 설정의 모델·생각 깊이·출력 상한만 쓰고 모델 이름을 코드에 박지 않으며, 생각·temperature 칸 없이 구조화 출력으로 받음", () => {
  const body = buildClaudeRequest({ model: "any-model-name", effort: "high", maxOutputTokens: 1234 }, { kind: "complex" });
  assert.deepEqual([body.model, body.max_tokens, body.output_config.effort, body.output_config.format.type], ["any-model-name", 1234, "high", "json_schema"]);
  assert.deepEqual(Object.keys(body).sort(), ["max_tokens", "messages", "model", "output_config", "system"]);
  assert.deepEqual(JSON.parse(body.messages[0].content[0].text), { kind: "complex" });
  assert.equal(body.system, BLOG_INSTRUCTIONS);
  assert.equal(buildClaudeRequest({ model: "m", effort: "high", maxOutputTokens: 1234 }, {}, 2).system, `${BLOG_INSTRUCTIONS}\n${BLOG_SET_LINES[1]}`);
});

test("Claude 응답 읽기: 사용량이 없거나 이상하면 usageKnown false(예약 최대 비용을 그대로 남김), 캐시 토큰도 입력으로 셈, 글은 text 블록만, Secret 끝 줄바꿈은 지우고 보냄", async () => {
  const { createClaudeClient, readClaudeOutput, runClaudeMessage } = await import("../worker/claude-client.mjs");
  const base = { id: "msg_x", model: FAKE_MODEL, stop_reason: "end_turn", content: [{ type: "thinking", thinking: "속" }, { type: "text", text: "가" }, { type: "text", text: "나" }] };
  const read = readClaudeOutput({ ...base, usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 2, cache_read_input_tokens: 3 } });
  assert.deepEqual([read.usageKnown, read.inputTokens, read.outputTokens, read.text, read.model, read.messageId, read.stopReason], [true, 15, 5, "가나", FAKE_MODEL, "msg_x", "end_turn"]);
  for (const usage of [undefined, {}, { input_tokens: 10 }, { input_tokens: -1, output_tokens: 5 }, { input_tokens: "10", output_tokens: 5 }]) {
    assert.equal(readClaudeOutput({ ...base, usage }).usageKnown, false, JSON.stringify(usage));
  }
  assert.deepEqual([readClaudeOutput({ ...base, model: "bad model", id: "x" }).model, readClaudeOutput({ ...base, id: "x" }).messageId], [null, null]);
  const claude = scriptedClaude([completed(sampleResult())]);
  const client = createClaudeClient({ ANTHROPIC_API_KEY: "ZZCLAUDE-7F3A-0000000000000000\n" }, claude.fetcher);
  await runClaudeMessage(client, buildClaudeRequest({ model: FAKE_MODEL, effort: "high", maxOutputTokens: 1000 }, { kind: "complex" }));
  assert.equal(claude.calls[0].apiKeyIsFake, true, "끝 줄바꿈을 지운 키로 보냄");
});

test("2026-11-23 글 초안 개선: 단지 글은 단지 자료 7개 항목을 함께 보내고 길이·구성 지시를 붙이며, 새 꼴 결과는 소제목·확인할 점과 함께 저장하고 그 칸도 검사함", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const sectioned = {
    title: "리더스시티 5블록 단지 소개",
    sections: [
      { heading: "단지 개요", paragraphs: ["16개동 2,135세대 단지입니다.", "분양 1,423세대와 10년 공공임대 712세대가 함께 있습니다."] },
      { heading: "면적 구성", paragraphs: ["전용 51.89㎡는 126세대입니다."] },
      { heading: "교육", paragraphs: ["천동중학교는 2027년 3월 개교 예정입니다."] },
      { heading: "3억 원대 시세", paragraphs: ["가격은 현장에서 확인합니다."] },
    ],
    checklist: ["- 동·층·방향을 낮과 저녁에 확인", "실제 배정학교는 교육청 자료로 확인"],
    hashtags: ["대전동구"],
    snsShort: "리더스시티 5블록 단지 소개 글입니다.",
    factsUsed: ["16개동 · 2,135세대"],
  };
  const claude = scriptedClaude([completed(sectioned)]);
  const made = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await cron(env, claude);
  const [call] = claude.calls;
  const payload = payloadOf(call);
  const expected = findBlogSource(blogSources(), "complex", "leaders-city-5").facts.details;
  assert.deepEqual(payload.complex.details, expected, "보내는 단지 자료 = 숫자 검사가 보는 자료");
  assert.deepEqual(Object.keys(payload.complex.details), ["highlights", "unitGroups", "supplySummary", "livingSections", "amenityGroups", "checkpoints", "faqs"]);
  assert.doesNotMatch(textOf(call), /"seo"|"sources"|"image"|"aliases"|relatedContentIds|\.webp/u, "출처·검색 설정·사진·별칭·관련 콘텐츠는 보내지 않음");
  // 2026-11-24 지시문 줄임: 할 일·입력 사실만·사무소 정보 빼기·글 성격과 현장 메모·구성 한 줄(5줄)만 두고, 글자 수·개수 숫자와 금지 목록은 코드가 잡는다.
  // 2026-11-25 올릴 곳 글: instagram·threads 칸에 무엇을 쓰는지 한 줄을 더해 6줄. 글자 수·금지 목록은 여전히 넣지 않는다(스레드 500자는 화면이 막음).
  assert.ok(call.body.system.split("\n").length <= 6, "지시문은 6줄 이하");
  for (const phrase of ["kind가 complex", "입력 JSON에 있는 사실만", "명시사항", "style.instruction", "현장에서 확인할 점", "현장 메모", "instagram", "threads", "hashtags에만"]) assert.ok(call.body.system.includes(phrase), phrase);
  for (const phrase of ["1,200 ~ 2,000자", "60자", "4 ~ 6개", "'평'", "직선거리", "보장", "500자", "2,200자", "snsShort", "카카오톡"]) assert.ok(!call.body.system.includes(phrase), `지시문에 '${phrase}' 없음`);
  assert.deepEqual([schemaOf(call).properties.instagram, schemaOf(call).properties.threads, "snsShort" in schemaOf(call).properties], [{ type: "string" }, { type: "string" }, false]);
  assert.deepEqual(schemaOf(call).properties.sections.items.required, ["heading", "paragraphs"]);

  const done = await work(env, `/blog/drafts/${made.json.data.draft.id}`, { now: NOW + 70_000 });
  const finished = done.json.data.draft;
  assert.equal(finished.status, "completed");
  assert.deepEqual(finished.result.headings, ["단지 개요", "", "면적 구성", "교육", "3억 원대 시세"]);
  assert.equal(finished.result.paragraphs.length, 5);
  assert.deepEqual(finished.result.checklist, ["동·층·방향을 낮과 저녁에 확인", "실제 배정학교는 교육청 자료로 확인"]);
  assert.deepEqual(finished.checks.blocks.map((item) => [item.kind, item.where]), [["complex_number", "h5"]], "자료에 있는 면적·날짜는 통과, 소제목의 금액은 막음");
  const [row] = draftRows(database);
  assert.ok(row.result_json.length < 60000);

  // 같은 화면이 다시 계산해도 서버 검사와 같음(화면은 currentSource로 같은 함수를 부름).
  assert.deepEqual(checkBlogDraft(finished.result, { source: finished.currentSource, inputs: finished.inputs, emphasis: finished.emphasisNumbers }), finished.checks);
});

test("2026-11-23 옛 꼴 초안(소제목 없음)은 D1에 있던 그대로 열리고 검사도 그대로", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const claude = scriptedClaude([completed(sampleResult())]);
  const made = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } });
  await cron(env, claude);
  const done = await work(env, `/blog/drafts/${made.json.data.draft.id}`, { now: NOW + 70_000 });
  const result = done.json.data.draft.result;
  assert.deepEqual(Object.keys(result), ["title", "paragraphs", "hashtags", "snsShort", "factsUsed"]);
  assert.equal(result.headings, undefined);
  await cron(env, claude, { now: NOW + 120_000 });
  const reopened = await work(env, `/blog/drafts/${made.json.data.draft.id}`, { now: NOW + 130_000 });
  assert.deepEqual(reopened.json.data.draft.result, result);
  assert.equal(claude.calls.length, 1, "완료된 초안은 다시 부르지 않음");
  assert.equal(draftRows(database).length, 1);
});

test("2026-11-25 올릴 곳 꼴: instagram·threads를 받은 초안은 두 칸을 그대로 저장하고, 그 칸의 금액은 그 칸 자리로 막으며, 화면이 다시 계산해도 서버 검사와 같다", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const placed = {
    title: "리더스시티 5블록 단지 소개",
    sections: [{ heading: "단지 개요", paragraphs: ["16개동 2,135세대 단지입니다."] }],
    checklist: ["동·층·방향을 낮과 저녁에 확인"],
    hashtags: ["대전동구"],
    instagram: "리더스시티 5블록은 16개동 2,135세대 단지입니다.",
    threads: "리더스시티 5블록 3억 원대 매물 문의 주세요.",
    factsUsed: ["16개동 · 2,135세대"],
  };
  const claude = scriptedClaude([completed(placed)]);
  const made = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await cron(env, claude);
  const done = await work(env, `/blog/drafts/${made.json.data.draft.id}`, { now: NOW + 70_000 });
  const finished = done.json.data.draft;
  assert.equal(finished.status, "completed");
  assert.deepEqual(Object.keys(finished.result), ["title", "paragraphs", "headings", "checklist", "hashtags", "instagram", "threads", "factsUsed"]);
  assert.deepEqual([finished.result.instagram, finished.result.threads], [placed.instagram, placed.threads]);
  assert.deepEqual(finished.checks.blocks.map((item) => [item.kind, item.where]), [["complex_number", "threads"]], "스레드 글의 금액만 그 칸 자리로 막음");
  assert.deepEqual(checkBlogDraft(finished.result, { source: finished.currentSource, inputs: finished.inputs, emphasis: finished.emphasisNumbers }), finished.checks);
  const [row] = draftRows(database);
  assert.deepEqual(Object.keys(JSON.parse(row.result_json)), Object.keys(finished.result), "D1에는 받은 꼴 그대로");
  await cron(env, claude, { now: NOW + 120_000 });
  const reopened = await work(env, `/blog/drafts/${made.json.data.draft.id}`, { now: NOW + 130_000 });
  assert.deepEqual(reopened.json.data.draft.result, finished.result);
  assert.equal(claude.calls.length, 1, "다시 열어도 다시 부르지 않음");

  // 한 칸이 빠지거나 옛 칸과 섞인 응답은 받지 않는다(구조화 출력이 막지만 서버도 다시 본다).
  for (const bad of [{ ...placed, snsShort: "섞임" }, (({ threads: _threads, ...rest }) => rest)(placed)]) {
    const { env: badEnv } = blogDb();
    await setLimits(badEnv);
    const fake = scriptedClaude([completed(bad)]);
    const draft = await work(badEnv, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain" } });
    await cron(badEnv, fake);
    const read = await work(badEnv, `/blog/drafts/${draft.json.data.draft.id}`, { now: NOW + 70_000 });
    assert.deepEqual([read.json.data.draft.status, read.json.data.draft.errorCode], ["failed", "AI_RESULT_INVALID"], Object.keys(bad).join(","));
  }
});

test("2026-11-23 대표 현장 메모: 500자까지 받고 숫자 표기만 남기는 규칙은 그대로(글은 저장하지 않음)", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const claude = scriptedClaude([completed(listingResult())]);
  const memo = `2024년 욕실 수리, 남향 거실, 앞 동 없이 트인 전망 ${"가".repeat(500 - 31)}`.slice(0, 500);
  assert.equal(memo.length, 500);
  const made = await work(env, "/blog/drafts", { method: "POST", body: { source: LISTING, style: "plain", inputs: listingInputs(), emphasis: memo } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  await cron(env, claude);
  assert.equal(payloadOf(claude.calls[0]).emphasis, memo);
  const [row] = draftRows(database);
  assert.doesNotMatch(row.disclosure_json, /욕실|트인 전망/u, "메모 글은 저장하지 않음");
  assert.equal(JSON.parse(row.disclosure_json).emphasisNumbers, "", "날짜·금액·면적·층 표기가 없으면 빈 글자('2024년'만은 날짜 표기가 아님)");
  assert.equal(emphasisNumbersOf(`${"2억 6,000만 원 ".repeat(60)}`).length, EMPHASIS_MAX, "숫자 표기 모음도 500자까지");
});

test("TK-189 빈 머리말은 서버도 뺀다: 머리말 단추만 누른 메모는 메모 없이 만든 것과 같은 요청이 되고, 쓴 줄만 AI에 간다(2026-11-25)", async (t) => {
  installNetworkTrap(t);
  const sent = async (emphasis) => {
    const { database, env } = blogDb();
    await setLimits(env);
    const made = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "story", ...(emphasis === undefined ? {} : { emphasis }) } });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const [row] = draftRows(database);
    // 1분 예약이 보낼 내용(pending.payload)이 곧 AI에 가는 자료다(buildClaudeRequest가 그대로 싣는 것은 TK-46 시험이 봄).
    return { payload: JSON.parse(row.result_json).pending.payload, stored: JSON.parse(row.disclosure_json) };
  };
  const none = await sent(undefined);
  assert.equal(none.payload.emphasis, null);
  for (const memo of ["직접 본 것: ", "직접 본 것: \n역·교통: \n학교:", "  단지 시설 :  "]) {
    const heads = await sent(memo);
    assert.deepEqual(heads.payload, none.payload, `AI에 가는 자료가 메모 없이 만든 것과 같음: ${JSON.stringify(memo)}`);
    assert.deepEqual(heads.stored, none.stored);
  }
  const mixed = await sent("직접 본 것: \n역·교통: 가상역 걸어서 8분\n학교: ");
  assert.equal(mixed.payload.emphasis, "역·교통: 가상역 걸어서 8분", "쓴 줄만 감");
  assert.equal((await sent("주차: ")).payload.emphasis, "주차:", "단추에 없는 머리말은 사용자가 쓴 줄이라 그대로(앞뒤 공백만 정리)");
});

test("기본은 번들 자료: 가상 매물을 넣지 않으면 /blog/sources·만들기는 운영과 같은 번들 공개 자료를 쓰고, 넣은 가상 매물은 그 호출에만 쓰인다", async (t) => {
  installNetworkTrap(t);
  assert.strictEqual(blogSourcesFor(undefined), blogSources(), "옵션이 없으면 모듈 상수 그대로");
  assert.strictEqual(blogSourcesFor(null), blogSources());
  assert.strictEqual(blogSourcesFor(NAVER_FIXTURE), FIXTURE_SOURCES, "같은 가상 자료는 한 번만 만듦");
  assert.throws(() => blogSourcesFor("naver"), TypeError);
  assert.deepEqual(blogSources(), listBlogSources({ naverListings: bundledNaverListings, listings, complexes, rules }), "번들 자료 = naver-listings.json·listings·complexes 그대로");

  const { database, env } = blogDb();
  const bundled = await kitWork(env, "/blog/sources");
  assert.equal(bundled.status, 200);
  assert.deepEqual(bundled.json.data.items, JSON.parse(JSON.stringify(blogSources())), "옵션 없는 API = 번들 자료 전부");
  const injected = await work(env, "/blog/sources");
  assert.deepEqual(injected.json.data.items.filter((item) => item.type === "naver_listing").map((item) => item.id), NAVER_FIXTURE.items.map((item) => item.id), "넣으면 네이버 매물만 가상 자료로");
  assert.deepEqual(injected.json.data.items.filter((item) => item.type !== "naver_listing"), bundled.json.data.items.filter((item) => item.type !== "naver_listing"), "단지·손님 매물은 번들 그대로");

  // 가상 매물을 넣은 호출이 끝난 뒤에도 옵션 없는 만들기는 번들 자료만 본다(가상 매물 번호는 409, D1 쓰기 0).
  await setLimits(env);
  const before = dumpAll(database);
  const missing = await kitWork(env, "/blog/drafts", { method: "POST", body: { source: LISTING, style: "plain", inputs: listingInputs() } });
  assert.deepEqual([missing.status, missing.json.error.code], [409, "SOURCE_NOT_PUBLIC"]);
  assert.equal(dumpAll(database), before);
});

// 운영과 같은 꼴의 호출(worker/index.mjs처럼 options.work 없음, 시험 인증만 바꿈). 가상 매물은 시험 도구 옵션으로만 들어오고
// 요청(주소 쿼리·헤더·본문)이나 env로는 들어올 수 없는지 실제로 불러 본다(날개-2 증명 시험, 2026-11-24 대장 요청).
const FAKE_JSON = JSON.stringify(NAVER_FIXTURE);
const EVIL_HEADERS = Object.fromEntries(["X-Blog-Naver-Listings", "Blog-Naver-Listings", "X-Naver-Listings"].map((name) => [name, encodeURIComponent(FAKE_JSON)]));
const evilEnv = (db) => blogEnv(db, { blogNaverListings: NAVER_FIXTURE, BLOG_NAVER_LISTINGS: FAKE_JSON, naverListings: NAVER_FIXTURE, NAVER_LISTINGS: FAKE_JSON });
async function prodShape(env, path, { method = "GET", body } = {}) {
  const now = Date.now(); // options.work가 없으면 서버 시각은 Date.now()라 CSRF도 지금 시각으로 만든다.
  const headers = { "Cf-Access-Jwt-Assertion": await signToken({ email: OWNER }), ...EVIL_HEADERS };
  if (method !== "GET") Object.assign(headers, { Origin: ORIGIN, "Content-Type": "application/json", "X-Admin-CSRF": await createWorkCsrfToken(OWNER, SECRET, now) });
  const request = new Request(`${ORIGIN}/api/admin/v1/work${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const response = await handleAdminApi(request, env, { authenticate });
  return { status: response.status, json: await response.json() };
}

test("운영 꼴 호출: 주소 쿼리·헤더·env에 가상 매물을 실어도 /blog/sources는 번들 자료 그대로", async (t) => {
  installNetworkTrap(t);
  const { db } = freshDb();
  const env = evilEnv(db);
  const q = encodeURIComponent(FAKE_JSON);
  const result = await prodShape(env, `/blog/sources?blogNaverListings=${q}&naverListings=${q}`);
  assert.equal(result.status, 200, JSON.stringify(result.json));
  assert.deepEqual(result.json.data.items, JSON.parse(JSON.stringify(blogSources())));
  assert.doesNotMatch(JSON.stringify(result.json), /99000002\d\d/u, "가상 매물 번호 0");
});

test("운영 꼴 호출: 본문에 옵션 이름을 섞은 만들기는 400, 섞지 않아도 헤더·env에 실린 가상 번호는 409 SOURCE_NOT_PUBLIC — 글 초안 0행", async (t) => {
  installNetworkTrap(t);
  const { database, db } = freshDb();
  const env = evilEnv(db);
  await setLimits(env);
  const base = { source: LISTING, style: "plain", inputs: listingInputs() };
  const withBody = await prodShape(env, "/blog/drafts", { method: "POST", body: { ...base, blogNaverListings: NAVER_FIXTURE, naverListings: NAVER_FIXTURE } });
  assert.deepEqual([withBody.status, withBody.json.error?.code, withBody.json.error?.details], [400, "VALIDATION_FAILED", ["body"]], JSON.stringify(withBody.json));
  const plain = await prodShape(env, "/blog/drafts", { method: "POST", body: base });
  assert.deepEqual([plain.status, plain.json.error?.code], [409, "SOURCE_NOT_PUBLIC"], JSON.stringify(plain.json));
  assert.equal(rows(database, "SELECT count(*) AS n FROM blog_drafts")[0].n, 0);
});

// 2026-11-25 사용자 결정(판 1 물음 4·5·6 "전부 추천대로"): 1편/3편을 고르고 처음 값은 3편, 3편은 첫 문장·짜임만 다르게, 고르지 않은 편은 '내 초안'에 남김.
// 한도는 판 1 시안 추천 4 "3편은 한도 3편 몫과 예상 비용을 단추 위에 보임"대로 하루 편수 3편 몫 + 3편 예상 비용 합계.
test("TK-206 글 초안 3편: count 3은 초안 3행·감사 3줄이고 하루 3편 몫과 3편 예상 비용 합계를 한 번에 예약하며, 1분 예약이 3편을 함께 가져가 Claude 3번(지시문 끝 한 줄만 다름), 묶음 표시(set)는 새 표 없이 초안 행에 둔다", async (t) => {
  installNetworkTrap(t);
  const { database, env } = blogDb();
  await setLimits(env);
  const claude = scriptedClaude([0, 1, 2].map(() => completed(sampleResult())));
  const made = await work(env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain", count: 3 } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const { draft, drafts } = made.json.data;
  assert.equal(drafts.length, 3);
  const ids = drafts.map((item) => item.id);
  assert.deepEqual(drafts.map((item) => item.set), [1, 2, 3].map((n) => ({ n, of: 3, ids })));
  assert.deepEqual(drafts.map((item) => item.status), ["queued", "queued", "queued"]);
  assert.equal(draft.id, ids[0], "처음 만들어진 편을 draft로 줌");
  assert.equal(claude.calls.length, 0, "만들기는 Claude를 부르지 않음");
  const reservedRows = draftRows(database).map((row) => row.reserved_cost_micro_usd);
  const reservedTotal = reservedRows.reduce((sum, cost) => sum + cost, 0);
  assert.deepEqual(usageRows(database), [{ day: "2026-11-17", create_requests: 3, estimated_cost_micro_usd: reservedTotal, input_tokens: 0, output_tokens: 0 }]);
  assert.deepEqual(auditRows(database).filter((row) => row.action === "blog.create").map((row) => row.reason), ["source_type=complex;set=1/3", "source_type=complex;set=2/3", "source_type=complex;set=3/3"]);
  for (const row of draftRows(database)) assert.deepEqual(Object.keys(JSON.parse(row.disclosure_json)), ["inputs", "emphasisNumbers", "set"]);

  const ran = await cron(env, claude);
  assert.deepEqual([ran.blog.ran, ran.blog.completed], [3, 3], "한 번 깰 때 3편 모두");
  assert.equal(claude.calls.length, 3);
  const systems = claude.calls.map((call) => call.body.system).sort();
  assert.deepEqual(systems, BLOG_SET_LINES.map((line) => `${BLOG_INSTRUCTIONS}\n${line}`).sort(), "편마다 지시문 끝 한 줄만 다름");
  assert.equal(new Set(claude.calls.map((call) => JSON.stringify(call.body.messages))).size, 1, "보내는 자료는 3편이 같음");
  for (const line of BLOG_SET_LINES) assert.ok(line.length <= 80, `더한 지시는 짧은 한 줄: ${line.length}자`);
  assert.deepEqual(claude.calls.map(reservedFor).sort(), [...reservedRows].sort(), "편마다 예약은 보낸 본문 기준");
  assert.deepEqual(usageRows(database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]), [[3, ACTUAL_4000_5000 * 3]]);

  // 편마다 따로 받고, 목록에도 묶음 표시가 붙는다(고르지 않은 편도 남음).
  const second = await work(env, `/blog/drafts/${ids[1]}`, { now: NOW + 70_000 });
  assert.deepEqual([second.json.data.draft.status, second.json.data.draft.set.n], ["completed", 2]);
  const list = await work(env, "/blog/drafts");
  assert.deepEqual(list.json.data.items.map((item) => item.set?.n).sort(), [1, 2, 3]);
  assert.deepEqual([claude.remaining(), claude.violations], [0, []]);

  // 1편(count 1 또는 없음)은 그 전과 같다: 지시문 그대로, set null, 하루 1편 몫.
  const single = blogDb();
  await setLimits(single.env);
  const singleAi = scriptedClaude([completed(sampleResult()), completed(sampleResult())]);
  for (const body of [{ source: COMPLEX, style: "plain", count: 1 }, { source: COMPLEX, style: "plain" }]) {
    const result = await work(single.env, "/blog/drafts", { method: "POST", body });
    assert.equal(result.status, 201);
    assert.deepEqual([result.json.data.draft.set, "drafts" in result.json.data], [null, false]);
  }
  await cron(single.env, singleAi);
  assert.deepEqual(singleAi.calls.map((call) => call.body.system), [BLOG_INSTRUCTIONS, BLOG_INSTRUCTIONS]);
  assert.equal(usageRows(single.database)[0].create_requests, 2);
});

test("TK-207 글 초안 3편 막기: 남은 편수가 3보다 적으면 429 daily(아무것도 늘리지 않음), count는 1·3만(그 밖은 400), 셋 다 스트림 전 오류면 3편 몫을 모두 되돌리고, 하나만 오류면 그 편 몫만 되돌림", async (t) => {
  installNetworkTrap(t);
  const short = blogDb();
  await setLimits(short.env, { daily: 4 });
  short.database.exec("INSERT INTO ai_usage_daily (day, create_requests, estimated_cost_micro_usd) VALUES ('2026-11-17', 2, 100000)");
  const over = await work(short.env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain", count: 3 } });
  assert.deepEqual([over.status, over.json.error.code, over.json.error.details], [429, "AI_BUDGET_EXCEEDED", ["daily"]]);
  assert.equal(draftRows(short.database).length, 0);
  assert.deepEqual(usageRows(short.database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]), [[2, 100000]], "늘리지 않음");

  for (const count of [0, 2, 4, "3", null, 3.5]) {
    const bad = await work(short.env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain", count } });
    assert.deepEqual([bad.status, bad.json.error.code, bad.json.error.details], [400, "VALIDATION_FAILED", ["count"]], `count ${JSON.stringify(count)}`);
  }
  assert.equal(draftRows(short.database).length, 0);

  const allFail = blogDb();
  await setLimits(allFail.env);
  const failing = scriptedClaude([0, 1, 2].map(() => httpError(429, "rate_limit_error")));
  assert.equal((await work(allFail.env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain", count: 3 } })).status, 201);
  await cron(allFail.env, failing);
  assert.equal(failing.calls.length, 3);
  assert.deepEqual(draftRows(allFail.database).map((row) => [row.status, row.error_code, row.actual_cost_micro_usd]), [0, 1, 2].map(() => ["failed", "AI_RATE_LIMITED", 0]));
  assert.deepEqual(usageRows(allFail.database).map((row) => [row.create_requests, row.estimated_cost_micro_usd]), [[0, 0]], "3편 몫 모두 되돌림");

  const partly = blogDb();
  await setLimits(partly.env);
  // 2편째(지시문 끝 줄이 BLOG_SET_LINES[1])만 400. 함께 부르므로 순서가 아니라 지시문으로 고른다.
  const pick = (call) => (call.body.system.endsWith(BLOG_SET_LINES[1]) ? httpError(400, "invalid_request_error") : completed(sampleResult()))(call);
  const mixed = scriptedClaude([pick, pick, pick]);
  const made = await work(partly.env, "/blog/drafts", { method: "POST", body: { source: COMPLEX, style: "plain", count: 3 } });
  assert.equal(made.status, 201);
  await cron(partly.env, mixed);
  const views = await Promise.all(made.json.data.drafts.map((item) => work(partly.env, `/blog/drafts/${item.id}`, { now: NOW + 70_000 })));
  assert.deepEqual(views.map((view) => [view.json.data.draft.set.n, view.json.data.draft.status, view.json.data.draft.errorCode]), [[1, "completed", null], [2, "failed", "AI_REQUEST_INVALID"], [3, "completed", null]]);
  const [usage] = usageRows(partly.database);
  assert.equal(usage.create_requests, 2, "실패한 편 몫만 되돌림");
  assert.equal(usage.estimated_cost_micro_usd, ACTUAL_4000_5000 * 2);
});
