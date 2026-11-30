// 안내 문자 화면 '저장한 문구'(중개날개 기능 대조표 12위 '특약·안내문 저장') 업무 API.
// - 사무소가 되풀이해 쓰는 특약·안내문 틀을 settings 한 칸(message_snippets, JSON 배열)에 100개 × 2,000자까지 둔다(사용자 답 2026-11-30 11:28:46).
//   구조 번호를 올리지 않는다(settings 표는 0001부터 있음). 버전은 다른 칸(message_snippets_version)이고, 없으면 0이다.
// - 쓰기는 한 줄씩(POST·PATCH·DELETE)이고, 보낸 version이 저장된 version과 같을 때만 같은 batch에서 목록·version + 1·감사를 쓴다(다르면 409 VERSION_CONFLICT).
// - 주민등록번호·전화번호·이메일 꼴(사무소 공개 번호·이메일 빼고)은 받지 않는다(400 PERSONAL_DATA_PATTERN). 손님 자료가 아니라는 뜻이다.
// - 지우기는 휴지통을 거치지 않는다(손님 자료가 아닌 사무소 문구이고, 화면이 한 번 더 묻는다).
// - 감사에는 종류만 남기고(reason kind=…) 제목·본문은 넣지 않는다. 목록 읽기는 감사하지 않는다(사무소 문구, 손님 자료 아님).
import office from "../src/data/office.json" with { type: "json" };
import { WorkApiError } from "./work-security.mjs";
import { auditStatement, runBatch } from "./work-audit.mjs";
import { auditBase, methodNotAllowed, notFound } from "./work-customers.mjs";
import { invalid, isUuid } from "./work-input.mjs";
import {
  SNIPPETS_MAX,
  SNIPPET_BODY_MAX,
  SNIPPET_TITLE_MAX,
  checkSnippetInput,
  isStoredSnippet,
} from "../src/lib/work/message-snippets.mjs";

export const SNIPPETS_KEY = "message_snippets";
export const SNIPPETS_VERSION_KEY = "message_snippets_version";
const LIMITS = Object.freeze({ max: SNIPPETS_MAX, titleMax: SNIPPET_TITLE_MAX, bodyMax: SNIPPET_BODY_MAX });
const OFFICE = { mobile: office.mobile, email: office.email };

const READ_SQL = "SELECT key, value_json FROM settings WHERE key IN (?1, ?2)";
// 저장된 version(없으면 '0')이 보낸 값과 다르면 batch 전체를 되돌린다.
const VERSION_GUARD_SQL = "SELECT CASE WHEN COALESCE((SELECT value_json FROM settings WHERE key = ?1), '0') = ?2 THEN 1 ELSE json('guard') END AS ok";
const UPSERT_SQL = `INSERT INTO settings (key, value_json, updated_at) VALUES (?1, ?2, ?3)
ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`;

const unreadable = () => new WorkApiError("SNIPPETS_UNREADABLE", "저장한 문구를 읽지 못했습니다.", 503);
const versionConflict = () => new WorkApiError("VERSION_CONFLICT", "다른 화면에서 먼저 고쳤습니다. 다시 불러온 뒤 저장해 주세요.", 409);

// 돌려주는 값: { items, version }. 저장된 값이 모양에 맞지 않으면 503(깨진 값을 덮어쓰지 않음).
export async function readSnippets(db) {
  let results;
  try {
    ({ results } = await db.prepare(READ_SQL).bind(SNIPPETS_KEY, SNIPPETS_VERSION_KEY).all());
  } catch {
    throw new WorkApiError("STORAGE_UNAVAILABLE", "업무 자료 저장소에 연결하지 못했습니다.", 503, true);
  }
  const map = Object.fromEntries((results ?? []).map((row) => [row.key, row.value_json]));
  let version = 0;
  let items = [];
  try {
    if (map[SNIPPETS_VERSION_KEY] !== undefined) version = JSON.parse(map[SNIPPETS_VERSION_KEY]);
    if (map[SNIPPETS_KEY] !== undefined) items = JSON.parse(map[SNIPPETS_KEY]);
  } catch {
    throw unreadable();
  }
  if (!Number.isSafeInteger(version) || version < 0) throw unreadable();
  if (!Array.isArray(items) || items.length > SNIPPETS_MAX || !items.every(isStoredSnippet)) throw unreadable();
  if (new Set(items.map((item) => item.id)).size !== items.length) throw unreadable();
  return { items, version };
}

const view = (state) => ({ items: state.items, version: state.version, limits: LIMITS });

// 본문: 허용 칸 밖은 400, version은 0 이상 정수.
function readBody(body, allowed) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw invalid(["body"]);
  const extra = Object.keys(body).filter((key) => !allowed.includes(key));
  if (extra.length > 0) throw invalid(extra.slice(0, 5));
  if (!Number.isSafeInteger(body.version) || body.version < 0) throw invalid(["version"]);
  return body.version;
}

function checked(body, partial) {
  const { version, ...fields } = body;
  const result = checkSnippetInput(fields, { partial, office: OFFICE });
  if (result.ok) return result.value;
  if (result.errors.length > 0) throw invalid(result.errors);
  throw new WorkApiError("PERSONAL_DATA_PATTERN", "주민등록번호·전화번호·이메일처럼 보이는 글자는 저장할 수 없습니다.", 400, false, result.personal);
}

async function save(ctx, before, items, action, item) {
  const at = new Date(ctx.now).toISOString();
  try {
    await runBatch(ctx.db, [
      ctx.db.prepare(VERSION_GUARD_SQL).bind(SNIPPETS_VERSION_KEY, JSON.stringify(before.version)),
      ctx.db.prepare(UPSERT_SQL).bind(SNIPPETS_KEY, JSON.stringify(items), at),
      ctx.db.prepare(UPSERT_SQL).bind(SNIPPETS_VERSION_KEY, JSON.stringify(before.version + 1), at),
      auditStatement(ctx.db, { ...auditBase(ctx, action, { targetType: "message_snippet", targetId: item.id, reason: `kind=${item.kind}` }), outcome: "ok" }),
    ]);
  } catch (error) {
    // guard가 되돌렸으면 그사이 다른 화면이 먼저 쓴 것(409). 그 밖에는 저장소 오류 그대로.
    const latest = await readSnippets(ctx.db).catch(() => null);
    if (latest && latest.version !== before.version) throw versionConflict();
    throw error;
  }
  return { items, version: before.version + 1 };
}

async function createSnippet(ctx) {
  const version = readBody(ctx.body, ["version", "kind", "title", "body"]);
  const value = checked(ctx.body, false);
  const before = await readSnippets(ctx.db);
  if (before.version !== version) throw versionConflict();
  if (before.items.length >= SNIPPETS_MAX) throw new WorkApiError("SNIPPET_LIMIT_REACHED", `문구는 ${SNIPPETS_MAX}개까지 저장합니다.`, 409);
  const at = new Date(ctx.now).toISOString();
  const item = { id: ctx.randomUUID(), kind: value.kind, title: value.title, body: value.body, createdAt: at, updatedAt: at };
  const state = await save(ctx, before, [item, ...before.items], "snippet.create", item);
  return { status: 201, data: { item, ...view(state) } };
}

async function updateSnippet(ctx, id) {
  const version = readBody(ctx.body, ["version", "kind", "title", "body"]);
  const value = checked(ctx.body, true);
  const before = await readSnippets(ctx.db);
  const index = before.items.findIndex((item) => item.id === id);
  if (index < 0) throw notFound();
  if (before.version !== version) throw versionConflict();
  const item = { ...before.items[index], ...value, updatedAt: new Date(ctx.now).toISOString() };
  const items = before.items.slice();
  items[index] = item;
  const state = await save(ctx, before, items, "snippet.update", item);
  return { data: { item, ...view(state) } };
}

async function deleteSnippet(ctx, id) {
  const version = readBody(ctx.body, ["version"]);
  const before = await readSnippets(ctx.db);
  const item = before.items.find((entry) => entry.id === id);
  if (!item) throw notFound();
  if (before.version !== version) throw versionConflict();
  const state = await save(ctx, before, before.items.filter((entry) => entry.id !== id), "snippet.delete", item);
  return { data: view(state) };
}

export async function routeWorkSnippets(ctx) {
  const [collection, id, extra] = ctx.route.split("/").filter(Boolean);
  if (collection !== "message-snippets" || extra !== undefined) return null;
  if (id === undefined) {
    if (ctx.method === "GET") return { data: view(await readSnippets(ctx.db)) };
    if (ctx.method === "POST") return createSnippet(ctx);
    throw methodNotAllowed("GET, POST");
  }
  if (!isUuid(id)) throw notFound();
  if (ctx.method === "PATCH") return updateSnippet(ctx, id);
  if (ctx.method === "DELETE") return deleteSnippet(ctx, id);
  throw methodNotAllowed("PATCH, DELETE");
}
