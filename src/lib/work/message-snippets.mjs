// 안내 문자 화면 '저장한 문구'(중개날개 기능 대조표 12위 '특약·안내문 저장')의 순수 함수. 서버(worker/work-snippets.mjs)와 화면이 같이 쓴다.
// - 문구는 사무소가 되풀이해 쓰는 특약·안내문 틀이다. 손님 자료가 아니므로 주민등록번호·전화번호·이메일 꼴(사무소 공개 번호·이메일 빼고)은 받지 않는다.
// - 글자 수는 화면 textarea의 maxlength와 같게 String.length(UTF-16 단위)로 센다.
import { findPersonalPatterns } from "./blog-checks.mjs";

/** @typedef {"clause" | "notice"} SnippetKind */
export const SNIPPET_KINDS = Object.freeze(["clause", "notice"]);
/** @type {Readonly<Record<SnippetKind, string>>} */
export const SNIPPET_KIND_LABELS = Object.freeze({ clause: "특약", notice: "안내문" });
// 사용자 답 2026-11-30 11:28:46 "100개 × 2,000자 (추천)"
export const SNIPPETS_MAX = 100;
export const SNIPPET_BODY_MAX = 2000;
export const SNIPPET_TITLE_MAX = 40;
// 안내 문자 '특약 메모(선택)' 칸(messages.astro maxlength, message-templates.mjs cleanMultiLine 300)
export const MEMO_MAX = 300;

const SINGLE_LINE_CONTROL = /[\u0000-\u001f\u007f]/u;
const MULTI_LINE_CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/u;
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export const normalizeSnippetTitle = (value) => String(value ?? "").replace(/\s+/gu, " ").trim();
// 줄바꿈은 \n 하나로, 줄 끝 빈칸은 지우고, 빈 줄은 둘까지만 남긴다.
export const normalizeSnippetBody = (value) => String(value ?? "")
  .replace(/\r\n?/gu, "\n")
  .replace(/[ \t]+$/gmu, "")
  .replace(/\n{3,}/gu, "\n\n")
  .trim();

// 사무소 공개 이메일은 빼고 본다(전화번호는 findPersonalPatterns가 officePhone으로 뺌). 호수는 보지 않는다(사무소 주소 '105호'가 안내문에 들어갈 수 있음).
export function findSnippetPersonal(text, office = {}) {
  let value = String(text ?? "").normalize("NFKC");
  if (office.email) value = value.split(String(office.email).normalize("NFKC")).join(" ");
  return findPersonalPatterns(value, { officePhone: office.mobile ?? "" });
}

// 넣기·고치기 입력 검사. partial이면 넣은 칸만 본다(하나는 있어야 함).
// 돌려주는 값: { ok: true, value: { kind?, title?, body? } } 또는 { ok: false, errors: [칸 이름], personal: [칸 이름] }
/**
 * @param {unknown} raw
 * @param {{ partial?: boolean, office?: { mobile?: string, email?: string } }} [options]
 * @returns {{ ok: true, value: { kind?: SnippetKind, title?: string, body?: string } } | { ok: false, errors: string[], personal: string[] }}
 */
export function checkSnippetInput(raw, { partial = false, office = {} } = {}) {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const personal = [];
  if (!isPlainObject(raw)) return { ok: false, errors: ["body"], personal };
  /** @type {{ kind?: SnippetKind, title?: string, body?: string }} */
  const value = {};
  const has = (key) => raw[key] !== undefined;
  if (!partial || has("kind")) {
    if (SNIPPET_KINDS.includes(raw.kind)) value.kind = raw.kind;
    else errors.push("kind");
  }
  if (!partial || has("title")) {
    const title = typeof raw.title === "string" ? normalizeSnippetTitle(raw.title) : "";
    if (typeof raw.title !== "string" || SINGLE_LINE_CONTROL.test(raw.title.replace(/[\t\r\n]/gu, " ")) || title === "" || title.length > SNIPPET_TITLE_MAX) errors.push("title");
    else if (findSnippetPersonal(title, office).length > 0) personal.push("title");
    else value.title = title;
  }
  if (!partial || has("body")) {
    const body = typeof raw.body === "string" ? normalizeSnippetBody(raw.body) : "";
    if (typeof raw.body !== "string" || MULTI_LINE_CONTROL.test(raw.body.replace(/[\t\r]/gu, " ")) || body === "" || body.length > SNIPPET_BODY_MAX) errors.push("body");
    else if (findSnippetPersonal(body, office).length > 0) personal.push("body");
    else value.body = body;
  }
  if (partial && !has("kind") && !has("title") && !has("body")) errors.push("body");
  return errors.length > 0 || personal.length > 0 ? { ok: false, errors, personal } : { ok: true, value };
}

// 서버가 저장한 한 줄이 모양에 맞는지(읽을 때 깨진 값을 그대로 덮어쓰지 않게)
export function isStoredSnippet(item) {
  return isPlainObject(item) && typeof item.id === "string" && SNIPPET_KINDS.includes(item.kind)
    && typeof item.title === "string" && item.title.length > 0 && item.title.length <= SNIPPET_TITLE_MAX
    && typeof item.body === "string" && item.body.length > 0 && item.body.length <= SNIPPET_BODY_MAX
    && typeof item.createdAt === "string" && typeof item.updatedAt === "string";
}

// 화면 목록: 종류 거르기(all·clause·notice). 저장 순서(새로 넣은 것이 앞) 그대로.
/** @template {{ kind: string }} T @param {T[]} items @param {string} kind @returns {T[]} */
export const filterSnippets = (items, kind) => (kind === "clause" || kind === "notice" ? items.filter((item) => item.kind === kind) : items.slice());

// 목록 줄에 보일 본문 앞부분(줄바꿈은 ' · '로 이음)
export function snippetPreview(body, max = 60) {
  const flat = String(body ?? "").split("\n").map((line) => line.trim()).filter(Boolean).join(" · ");
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

// 특약 메모 칸에 문구를 이어 붙인다(이미 글이 있으면 줄을 바꿔 뒤에). 300자를 넘으면 넣지 않는다.
/** @param {string} memo @param {string} body @param {number} [max] @returns {{ ok: true, value: string } | { ok: false, length: number, max: number }} */
export function appendToMemo(memo, body, max = MEMO_MAX) {
  const current = String(memo ?? "").replace(/\s+$/u, "");
  const next = current === "" ? String(body) : `${current}\n${body}`;
  return next.length <= max ? { ok: true, value: next } : { ok: false, length: next.length, max };
}

export const snippetCountText = (count) => `${count} / ${SNIPPETS_MAX}개`;

/** @param {string | null} code @param {string[]} [details] */
export function snippetErrorText(code, details = []) {
  if (code === "VERSION_CONFLICT") return "다른 화면에서 먼저 고쳤습니다. 목록을 다시 불러왔으니 확인한 뒤 다시 해 주세요.";
  if (code === "SNIPPET_LIMIT_REACHED") return `문구는 ${SNIPPETS_MAX}개까지 저장합니다. 안 쓰는 문구를 지운 뒤 넣어 주세요.`;
  if (code === "PERSONAL_DATA_PATTERN") return "주민등록번호·전화번호·이메일처럼 보이는 글자는 저장하지 않습니다(사무소 번호·이메일은 됨).";
  if (code === "NOT_FOUND") return "이 문구가 이미 지워졌습니다. 목록을 다시 불러왔습니다.";
  if (code === "VALIDATION_FAILED") {
    if (details.includes("title")) return `제목은 1 ~ ${SNIPPET_TITLE_MAX}자로 넣어 주세요.`;
    if (details.includes("body")) return `본문은 1 ~ ${SNIPPET_BODY_MAX.toLocaleString("ko-KR")}자로 넣어 주세요.`;
    return "입력을 확인해 주세요.";
  }
  if (code === "WORK_DISABLED") return "업무 도구가 꺼져 있습니다.";
  if (code === "AUTH_REQUIRED") return "관리자 로그인이 끝났습니다. 화면을 새로 열어 다시 로그인해 주세요.";
  if (code === "SNIPPETS_UNREADABLE") return "저장한 문구를 읽지 못했습니다. 개발 담당에게 알려 주세요.";
  return "잠시 뒤 다시 해 주세요.";
}
