// 메모 창고 목록 화면(중개날개 대조표 11위 화면 PR 1, 설계서 6.18절)의 순수 함수.
// 서버 검사(worker/work-input.mjs의 parseNoteListFilters·parseNoteTags·readNoteTitle·readFolderName)와 같은 범위를 화면에서 먼저 본다.
// 폴더 이름·태그·제목은 이 함수들이 만드는 업무 API 요청 주소(태그만, `tag=`)와 화면 글에만 쓰고, 화면 주소·브라우저 저장소에는 넣지 않는다.
import { cleanSingleLine } from "./work-format.mjs";
import { cleanQuery, dateText, NOTE_PAGE_SIZE } from "./customers-view.mjs";

export const NOTE_TITLE_MAX = 80;
export const NOTE_TAGS_MAX = 5;
export const NOTE_TAG_MAX = 12;
export const NOTE_FOLDERS_MAX = 30;
export const NOTE_FOLDER_NAME_MAX = 20;
// 목록 위 태그 알약: 많이 쓴 순 10개, 나머지는 '태그 더 보기'
export const NOTE_TAG_PILLS = 10;
// 글이 이보다 길거나 세 줄 이상이면 카드에서 두 줄만 보이고 '전체 보기'를 둔다(편집 화면이 생기기 전까지 전체 글을 읽을 길).
export const NOTE_CLAMP_CHARS = 90;

export const NOTE_SORT_LABELS = Object.freeze({ updated: "최근 고친 순", created: "만든 순" });
export const NOTE_VIEW_ALL = "all";
export const NOTE_VIEW_STARRED = "starred";
export const NOTE_VIEW_UNFILED = "none";

// 태그 한 개 정리(서버와 같음): 한 줄 정리, 앞의 # 떼기.
export const cleanTag = (value) => cleanSingleLine(value, Number.POSITIVE_INFINITY).replace(/^#+/u, "").trim();

/**
 * 메모 창고 목록 요청 조건(GET /notes). 손님과 잇지 않은 메모만(inbox=1), 정렬은 늘 보낸다(처음 값 '최근 고친 순').
 * @param {{ view?: string, tag?: string, sort?: string, q?: string, cursor?: string | null }} [options]
 */
export function noteWarehouseQuery({ view = NOTE_VIEW_ALL, tag = "", sort = "updated", q = "", cursor = null } = {}) {
  const query = new URLSearchParams({ inbox: "1" });
  if (view === NOTE_VIEW_STARRED) query.set("starred", "1");
  else if (view && view !== NOTE_VIEW_ALL) query.set("folder", view);
  const tagText = cleanTag(tag);
  if (tagText) query.set("tag", tagText);
  query.set("sort", sort === "created" ? "created" : "updated");
  const text = cleanQuery(q);
  if (text) query.set("q", text);
  if (cursor) query.set("cursor", cursor);
  query.set("limit", String(NOTE_PAGE_SIZE));
  return query;
}

/**
 * 찾기 칸 글 나누기: 맨 앞 낱말이 #로 시작하면 태그 거르기, 나머지는 글 찾기.
 * @param {string} value
 * @returns {{ ok: true, q: string, tag: string } | { ok: false, error: string }}
 */
export function splitNoteSearch(value) {
  const text = cleanQuery(value);
  if (!text.startsWith("#")) return { ok: true, q: text, tag: "" };
  const head = text.split(/\s/u)[0];
  const tag = cleanTag(head);
  if (!tag) return { ok: false, error: "# 뒤에 태그를 넣어 주세요. 예: #84㎡" };
  if (tag.length > NOTE_TAG_MAX) return { ok: false, error: `태그는 ${NOTE_TAG_MAX}자까지입니다.` };
  return { ok: true, q: text.slice(head.length).trim(), tag };
}

/**
 * 태그 칸 글(띄어쓰기·쉼표로 나눔) → 태그 목록. 서버와 같은 범위(5개, 한 태그 1 ~ 12자, 같은 태그는 하나).
 * @param {string} value
 * @returns {{ ok: true, value: string[] } | { ok: false, error: string }}
 */
export function parseTagInput(value) {
  const tags = [];
  for (const part of String(value ?? "").split(/[\s,]+/u)) {
    const tag = cleanTag(part);
    if (!tag) continue;
    if (tag.length > NOTE_TAG_MAX) return { ok: false, error: `태그는 한 개에 ${NOTE_TAG_MAX}자까지입니다: #${tag}` };
    if (!tags.includes(tag)) tags.push(tag);
  }
  if (tags.length > NOTE_TAGS_MAX) return { ok: false, error: `태그는 ${NOTE_TAGS_MAX}개까지 넣을 수 있습니다.` };
  return { ok: true, value: tags };
}

export const tagInputText = (tags) => (tags ?? []).map((tag) => `#${tag}`).join(" ");

/** @param {string} value @returns {{ ok: true, value: string } | { ok: false, error: string }} */
export function checkNoteTitle(value) {
  const title = cleanSingleLine(value, Number.POSITIVE_INFINITY);
  if (title.length > NOTE_TITLE_MAX) return { ok: false, error: `제목은 ${NOTE_TITLE_MAX}자까지입니다.` };
  return { ok: true, value: title };
}

/**
 * 폴더 이름 검사(서버와 같은 범위 + 화면이 아는 다른 폴더와 같은 이름, 30개 상한).
 * @param {string} value
 * @param {{ id: string, name: string }[]} folders 지금 폴더
 * @param {string | null} [exceptId] 이름을 바꾸는 폴더
 * @returns {{ ok: true, value: string } | { ok: false, error: string }}
 */
export function checkFolderName(value, folders, exceptId = null) {
  const name = cleanSingleLine(value, Number.POSITIVE_INFINITY);
  if (!name) return { ok: false, error: "폴더 이름을 넣어 주세요." };
  if (name.length > NOTE_FOLDER_NAME_MAX) return { ok: false, error: `폴더 이름은 ${NOTE_FOLDER_NAME_MAX}자까지입니다.` };
  if ((folders ?? []).some((folder) => folder.name === name && folder.id !== exceptId)) return { ok: false, error: "같은 이름의 폴더가 있습니다." };
  if (exceptId === null && (folders ?? []).length >= NOTE_FOLDERS_MAX) return { ok: false, error: `폴더는 ${NOTE_FOLDERS_MAX}개까지 만들 수 있습니다.` };
  return { ok: true, value: name };
}

/**
 * 폴더 순서 바꾸기: 한 칸 앞(-1)·뒤(+1)로 옮긴 뒤 자리 번호(0부터)가 달라진 폴더만 고친다.
 * @param {{ id: string, sortOrder: number, version: number }[]} folders 지금 순서
 * @param {string} id
 * @param {-1 | 1} step
 * @returns {{ id: string, version: number, sortOrder: number }[]}
 */
export function folderReorderPlan(folders, id, step) {
  const list = [...(folders ?? [])];
  const from = list.findIndex((folder) => folder.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= list.length) return [];
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  return list.flatMap((folder, index) => (folder.sortOrder === index ? [] : [{ id: folder.id, version: folder.version, sortOrder: index }]));
}

// 폴더 줄 숫자: '모든 메모' = 미분류 + 폴더마다(서버는 손님과 잇지 않은 메모만 셈). 즐겨찾기 수는 서버가 주지 않아 쓰지 않는다.
export function folderTotals(folders, unfiledCount) {
  const unfiled = Number(unfiledCount) || 0;
  return { all: unfiled + (folders ?? []).reduce((sum, folder) => sum + (Number(folder.noteCount) || 0), 0), unfiled };
}

/** @param {string} view @param {{ id: string, name: string }[]} folders */
export function viewName(view, folders) {
  if (view === NOTE_VIEW_STARRED) return "즐겨찾기";
  if (view === NOTE_VIEW_UNFILED) return "미분류";
  if (!view || view === NOTE_VIEW_ALL) return "모든 메모";
  return (folders ?? []).find((folder) => folder.id === view)?.name ?? "폴더";
}

// 목록 머리 아래 작은 글: "메모 8개", 거르면 "찾은 메모 3개", 더 있으면 "이상"
export function noteCountText(count, { more = false, q = "", tag = "" } = {}) {
  return `${q || tag ? "찾은 메모" : "메모"} ${Number(count).toLocaleString("ko-KR")}개${more ? " 이상" : ""}`;
}

// 0건일 때 제목·설명
export function noteEmptyText({ view = NOTE_VIEW_ALL, q = "", tag = "" } = {}) {
  if (q || tag) return { title: "찾는 메모가 없습니다", body: "손님과 잇지 않은 메모의 제목·글·태그에서만 찾습니다. 손님 카드로 옮긴 메모는 그 손님 카드에 있습니다." };
  if (view === NOTE_VIEW_STARRED) return { title: "즐겨찾기한 메모가 없습니다", body: "메모 오른쪽 ☆를 누르면 여기에 모입니다." };
  if (view === NOTE_VIEW_UNFILED) return { title: "미분류 메모가 없습니다", body: "폴더에 넣지 않은 메모가 여기에 보입니다." };
  if (view && view !== NOTE_VIEW_ALL) return { title: "이 폴더에 메모가 없습니다", body: "메모의 '폴더 옮기기'로 이 폴더에 넣습니다." };
  return { title: "메모 창고가 비어 있습니다", body: "전화 받다가 급히 적은 메모를 '빠른 메모'에 저장하면 여기에 쌓입니다. 손님이 정해지면 그 손님 카드로 옮깁니다." };
}

// 카드 시각: 만든 순이면 쓴 시각, 고친 순이면 고친 시각(쓴 뒤 고친 적 없으면 '씀'). 한국 시각.
function kstParts(iso) {
  const time = Date.parse(iso ?? "");
  if (!Number.isFinite(time)) return null;
  const kst = new Date(time + 9 * 3_600_000);
  const pad = (n) => String(n).padStart(2, "0");
  return { date: `${kst.getUTCFullYear()}-${pad(kst.getUTCMonth() + 1)}-${pad(kst.getUTCDate())}`, time: `${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}` };
}

/** @param {{ createdAt: string, updatedAt: string }} note @param {string} today @param {string} sort */
export function noteWhenText(note, today, sort = "updated") {
  const edited = sort !== "created" && note.updatedAt && note.updatedAt !== note.createdAt;
  const parts = kstParts(edited ? note.updatedAt : note.createdAt);
  return parts ? `${dateText(parts.date, today)} ${parts.time} ${edited ? "고침" : "씀"}` : "";
}

// 카드 글을 두 줄로 접을지(길이·줄 수로만 판단, 화면 크기를 재지 않음)
export const noteClamps = (body) => String(body ?? "").length > NOTE_CLAMP_CHARS || String(body ?? "").split("\n").length > 2;

// 옛 응답(0011 칸이 없는 메모)도 같은 모양으로 읽는다.
export function noteFlagsOf(note) {
  return {
    title: typeof note?.title === "string" ? note.title : "",
    folderId: note?.folderId ?? null,
    starred: note?.starred === true,
    tags: Array.isArray(note?.tags) ? note.tags : [],
    hasBlocks: note?.hasBlocks === true,
    photoCount: Number(note?.photoCount) || 0,
  };
}

// 폴더 칸 오류 문장(서버 오류 코드 → 쉬운 말). 모르는 코드는 null(부르는 쪽이 공통 문장을 씀).
export function folderErrorText(code) {
  const texts = {
    FOLDER_NAME_TAKEN: "같은 이름의 폴더가 있습니다. 다른 이름을 넣어 주세요.",
    FOLDER_LIMIT_REACHED: `폴더는 ${NOTE_FOLDERS_MAX}개까지 만들 수 있습니다. 쓰지 않는 폴더를 지운 뒤 만들어 주세요.`,
    VALIDATION_FAILED: `폴더 이름은 1 ~ ${NOTE_FOLDER_NAME_MAX}자 한 줄이고, 주민등록번호처럼 보이는 숫자는 넣을 수 없습니다.`,
    VERSION_CONFLICT: "다른 화면에서 이 폴더를 먼저 고쳤습니다. 폴더 목록을 새로 읽었으니 다시 해 주세요.",
    NOT_FOUND: "이 폴더를 찾지 못했습니다. 다른 화면에서 지웠을 수 있습니다. 폴더 목록을 새로 읽었습니다.",
  };
  return texts[code] ?? null;
}
