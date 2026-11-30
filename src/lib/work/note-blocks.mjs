// 메모 한 장 편집 화면(중개날개 대조표 11위 PR 4, 설계서 6.18절 '편집 화면')의 블록 순수 함수.
// 서버 검사(worker/work-input.mjs의 parseNoteBlocks)와 같은 범위·같은 읽기 글을 화면에서 먼저 만든다.
// 블록 글·제목은 화면 메모리와 업무 API 요청 본문에만 쓰고, 화면 주소·브라우저 저장소·탭 제목에는 넣지 않는다.
import { cleanSingleLine } from "./work-format.mjs";
import { NOTE_BODY_MAX, customerHref } from "./customers-view.mjs";
import { photoBlocksProblem } from "./note-photos.mjs";

export const NOTE_BLOCKS_MAX = 200;
export const NOTE_BLOCKS_JSON_MAX = 100000;
export const NOTE_BLOCK_LIMITS = Object.freeze({
  text: 2000,
  heading: 80,
  checkItem: 200,
  checkItems: 50,
  cell: 200,
  callout: 1000,
  caption: 200,
  tableRows: Object.freeze([2, 20]),
  tableColumns: Object.freeze([2, 6]),
});
export const NOTE_CALLOUT_TONES = Object.freeze(["note", "ok", "bad"]);
// 강조 상자: 색만으로 알리지 않고 앞에 기호를 붙인다.
export const NOTE_CALLOUT_LABELS = Object.freeze({ note: "! 알림", ok: "✓ 확인", bad: "※ 주의" });
// 도구 줄 순서. '사진'은 메모 사진이 켜졌을 때만 이 뒤에 붙인다(edit.astro, PR 5).
export const NOTE_BLOCK_TOOLS = Object.freeze(["text", "heading", "check", "table", "callout", "divider"]);
export const NOTE_BLOCK_NAMES = Object.freeze({ text: "글", heading: "소제목", check: "체크", table: "표", callout: "강조 상자", divider: "구분선", photo: "사진" });

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const isUuid = (value) => typeof value === "string" && UUID_PATTERN.test(value);

/** 새 블록(빈 칸). @param {string} type */
export function newNoteBlock(type) {
  switch (type) {
    case "text": return { type: "text", text: "" };
    case "heading": return { type: "heading", text: "" };
    case "check": return { type: "check", items: [{ text: "", done: false }] };
    case "table": return { type: "table", header: true, rows: [["", ""], ["", ""]] };
    case "callout": return { type: "callout", tone: "note", text: "" };
    case "divider": return { type: "divider" };
    case "photo": return { type: "photo", fileIds: [], caption: "" };
    default: throw new Error("모르는 블록 종류");
  }
}

/**
 * 글 하나로 쓴 메모를 '글' 블록으로 연다. 한 블록 2,000자가 넘으면 줄바꿈 자리(없으면 2,000자)에서 나눈다.
 * 나눈 블록을 줄바꿈 하나로 다시 이으면 원래 글과 같다(나눈 자리의 줄바꿈 하나가 블록 사이 줄바꿈이 됨, 앞뒤 공백만 다를 수 있음).
 * @param {string} body
 */
export function plainToNoteBlocks(body) {
  const blocks = [];
  let rest = String(body ?? "");
  const max = NOTE_BLOCK_LIMITS.text;
  while (rest.length > max) {
    const cut = rest.lastIndexOf("\n", max);
    const at = cut > 0 ? cut : max;
    blocks.push(rest.slice(0, at));
    rest = rest.slice(cut > 0 ? at + 1 : at);
  }
  blocks.push(rest);
  const items = blocks.map((text) => text.trim()).filter((text) => text !== "").map((text) => ({ type: "text", text }));
  return items.length > 0 ? items : [newNoteBlock("text")];
}

/**
 * 메모 한 장 응답에서 편집할 블록을 만든다. 블록 메모는 깊은 사본, 글 메모는 '글' 블록.
 * 사진 블록의 사진 ID는 이 메모의 사진 목록(photos)에 있는 것만 남긴다(지운 사진의 ID가 남으면 서버가 400).
 * @param {{ blocks?: unknown[] | null, body?: string }} note @param {{ id: string }[]} [photos]
 */
export function editorBlocksFrom(note, photos = []) {
  if (!Array.isArray(note?.blocks) || note.blocks.length === 0) return { blocks: plainToNoteBlocks(note?.body ?? ""), converted: true };
  const owned = new Set((photos ?? []).map((photo) => photo.id));
  const blocks = JSON.parse(JSON.stringify(note.blocks)).map((block) =>
    block?.type === "photo" ? { ...block, fileIds: (block.fileIds ?? []).filter((id) => owned.has(id)) } : block);
  return { blocks, converted: false };
}

/**
 * 저장 전에 블록을 서버와 같은 꼴로 정리한다(한 줄 칸은 한 줄로, 글 칸은 앞뒤 공백 없이).
 * 빈 블록·빈 체크 항목·칸이 모두 빈 표는 뺀다(서버는 빈 글 칸을 받지 않음). dropped = 뺀 블록 수(항목은 세지 않음).
 * @param {any[]} blocks
 */
export function cleanNoteBlocks(blocks) {
  const out = [];
  let dropped = 0;
  for (const block of blocks ?? []) {
    switch (block?.type) {
      case "text":
      case "callout": {
        const text = String(block.text ?? "").trim();
        if (text === "") { dropped += 1; break; }
        out.push(block.type === "text" ? { type: "text", text } : { type: "callout", tone: NOTE_CALLOUT_TONES.includes(block.tone) ? block.tone : "note", text });
        break;
      }
      case "heading": {
        const text = cleanSingleLine(block.text, Number.POSITIVE_INFINITY);
        if (text === "") { dropped += 1; break; }
        out.push({ type: "heading", text });
        break;
      }
      case "check": {
        const items = (block.items ?? [])
          .map((item) => ({ text: cleanSingleLine(item?.text, Number.POSITIVE_INFINITY), done: item?.done === true }))
          .filter((item) => item.text !== "");
        if (items.length === 0) { dropped += 1; break; }
        out.push({ type: "check", items });
        break;
      }
      case "table": {
        const rows = (block.rows ?? []).map((row) => (row ?? []).map((cell) => cleanSingleLine(cell, Number.POSITIVE_INFINITY)));
        if (rows.every((row) => row.every((cell) => cell === ""))) { dropped += 1; break; }
        out.push({ type: "table", header: block.header === true, rows });
        break;
      }
      case "divider":
        out.push({ type: "divider" });
        break;
      case "photo": {
        // 사진이 모두 지워지고 설명도 없는 사진 블록은 읽기 글이 없으므로 뺀다.
        const fileIds = [...(block.fileIds ?? [])];
        const caption = cleanSingleLine(block.caption, Number.POSITIVE_INFINITY);
        if (fileIds.length === 0 && caption === "") { dropped += 1; break; }
        out.push({ type: "photo", fileIds, caption });
        break;
      }
      default:
        dropped += 1;
    }
  }
  return { blocks: out, dropped };
}

/**
 * 정리한 블록의 읽기 글(서버가 body에 넣는 글과 같음). 글은 그대로, 소제목 "■ ", 체크 "☑ "/"☐ ",
 * 표 칸은 " · "로 이음, 강조 상자 "[!] ", 구분선 "———", 사진 "[사진 n장] 설명". 블록 사이는 줄바꿈 하나.
 * @param {any[]} blocks cleanNoteBlocks가 돌려준 blocks
 */
export function noteBlocksText(blocks) {
  const lines = [];
  for (const block of blocks ?? []) {
    switch (block.type) {
      case "text": lines.push(block.text); break;
      case "heading": lines.push("■ " + block.text); break;
      case "check": for (const item of block.items) lines.push((item.done ? "☑ " : "☐ ") + item.text); break;
      case "table": for (const row of block.rows) lines.push(row.join(" · ")); break;
      case "callout": lines.push("[!] " + block.text); break;
      case "divider": lines.push("———"); break;
      case "photo":
        if (block.fileIds.length > 0 || block.caption !== "") lines.push("[사진 " + block.fileIds.length + "장]" + (block.caption === "" ? "" : " " + block.caption));
        break;
      default: break;
    }
  }
  return lines.join("\n").trim();
}

/**
 * 저장해도 되는지(서버가 400을 낼 일을 먼저 막음). 돌려주는 값: { ok, code, blocks, body, dropped }.
 * code: empty(남는 글 없음) · too_many(블록 200개 넘음) · too_long(읽기 글 20,000자 또는 블록 자료 100,000자 넘음) · block_too_long(한 칸이 한도를 넘음) · table_size
 *   · photo_too_many(블록 전체 사진 30장 넘음) · photo_duplicate(같은 사진이 두 번) · photo_block_full(사진 블록 하나에 6장 넘음).
 * @param {any[]} blocks
 */
export function checkNoteBlocks(blocks) {
  const { blocks: clean, dropped } = cleanNoteBlocks(blocks);
  const body = noteBlocksText(clean);
  const result = (code) => ({ ok: code === null, code, blocks: clean, body, dropped });
  if (clean.length === 0 || body === "") return result("empty");
  if (clean.length > NOTE_BLOCKS_MAX) return result("too_many");
  const L = NOTE_BLOCK_LIMITS;
  for (const block of clean) {
    if (block.type === "text" && block.text.length > L.text) return result("block_too_long");
    if (block.type === "heading" && block.text.length > L.heading) return result("block_too_long");
    if (block.type === "callout" && block.text.length > L.callout) return result("block_too_long");
    if (block.type === "check" && (block.items.length > L.checkItems || block.items.some((item) => item.text.length > L.checkItem))) return result("block_too_long");
    if (block.type === "table") {
      const width = block.rows[0]?.length ?? 0;
      if (block.rows.length < L.tableRows[0] || block.rows.length > L.tableRows[1] || width < L.tableColumns[0] || width > L.tableColumns[1]
        || block.rows.some((row) => row.length !== width)) return result("table_size");
      if (block.rows.some((row) => row.some((cell) => cell.length > L.cell))) return result("block_too_long");
    }
    if (block.type === "photo" && block.caption.length > L.caption) return result("block_too_long");
  }
  const photoProblem = photoBlocksProblem(clean);
  if (photoProblem) return result(photoProblem);
  if (body.length > NOTE_BODY_MAX || JSON.stringify(clean).length > NOTE_BLOCKS_JSON_MAX) return result("too_long");
  return result(null);
}

/** 저장 막힘 문장. @param {string} code @param {number} [length] */
export function noteBlocksProblemText(code, length = 0) {
  switch (code) {
    case "empty": return "적은 글이 없습니다. 블록에 글을 넣은 뒤 저장해 주세요.";
    case "too_many": return `블록이 ${NOTE_BLOCKS_MAX}개를 넘었습니다. 나눠서 다른 메모로 옮겨 주세요.`;
    case "too_long": return `글이 ${NOTE_BODY_MAX.toLocaleString("ko-KR")}자를 넘어 저장할 수 없습니다(지금 ${Number(length).toLocaleString("ko-KR")}자). 블록을 나눠 다른 메모로 옮겨 주세요.`;
    case "block_too_long": return "한 칸에 넣을 수 있는 글자 수를 넘은 블록이 있습니다. 줄여 주세요.";
    case "table_size": return "표는 2 ~ 20줄, 2 ~ 6칸이어야 합니다.";
    case "photo_too_many": return "사진 블록에 넣은 사진이 모두 30장을 넘었습니다. 사진 블록에서 몇 장을 빼 주세요.";
    case "photo_duplicate": return "같은 사진이 두 블록에 들어 있습니다. 한 곳에서 빼 주세요.";
    case "photo_block_full": return "사진 블록 하나에는 6장까지 넣습니다. 사진 블록을 나눠 주세요.";
    default: return "저장할 수 없는 블록이 있습니다.";
  }
}

/**
 * '글로 복사' 글: 제목(있으면 맨 위 한 줄) + 지금 화면 블록의 읽기 글. 저장 전이라도 지금 화면 그대로.
 * @param {string} title @param {any[]} blocks
 */
export function noteCopyText(title, blocks) {
  const head = cleanSingleLine(title, Number.POSITIVE_INFINITY);
  const body = noteBlocksText(cleanNoteBlocks(blocks).blocks);
  return [head, body].filter((part) => part !== "").join("\n");
}

/** 블록 하나 옮기기. 끝에서 더 못 가면 null. @param {any[]} blocks @param {number} index @param {-1|1} step */
export function moveNoteBlock(blocks, index, step) {
  const to = index + step;
  if (index < 0 || index >= blocks.length || to < 0 || to >= blocks.length) return null;
  const next = [...blocks];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** 블록 넣기: 고른 블록 바로 아래, 고른 블록이 없으면(-1) 맨 끝. 넣은 자리를 함께 돌려준다. */
export function insertNoteBlock(blocks, selected, block) {
  const at = selected >= 0 && selected < blocks.length ? selected + 1 : blocks.length;
  const next = [...blocks];
  next.splice(at, 0, block);
  return { blocks: next, index: at };
}

/** 표: 줄·칸 더하기·빼기(커서가 있는 칸 기준). 한도에 닿으면 null. */
export function tableAddRow(block, after) {
  const width = block.rows[0]?.length ?? 2;
  if (block.rows.length >= NOTE_BLOCK_LIMITS.tableRows[1]) return null;
  const rows = block.rows.map((row) => [...row]);
  rows.splice(Math.min(Math.max(after + 1, 0), rows.length), 0, Array(width).fill(""));
  return { ...block, rows };
}
export function tableRemoveRow(block, at) {
  if (block.rows.length <= NOTE_BLOCK_LIMITS.tableRows[0] || at < 0 || at >= block.rows.length) return null;
  return { ...block, rows: block.rows.filter((_, index) => index !== at).map((row) => [...row]) };
}
export function tableAddColumn(block, after) {
  const width = block.rows[0]?.length ?? 0;
  if (width >= NOTE_BLOCK_LIMITS.tableColumns[1]) return null;
  const at = Math.min(Math.max(after + 1, 0), width);
  return { ...block, rows: block.rows.map((row) => { const next = [...row]; next.splice(at, 0, ""); return next; }) };
}
export function tableRemoveColumn(block, at) {
  const width = block.rows[0]?.length ?? 0;
  if (width <= NOTE_BLOCK_LIMITS.tableColumns[0] || at < 0 || at >= width) return null;
  return { ...block, rows: block.rows.map((row) => row.filter((_, index) => index !== at)) };
}

/** 체크 블록의 'n / m' (끝낸 항목 / 글이 있는 항목). */
export function checkProgressText(block) {
  const items = (block?.items ?? []).filter((item) => String(item.text ?? "").trim() !== "");
  return `${items.filter((item) => item.done).length} / ${items.length}`;
}

/** 오른쪽 '이 메모' 칸의 글 길이·블록 수. */
export function noteSizeText(blocks) {
  const { blocks: clean } = cleanNoteBlocks(blocks);
  const length = noteBlocksText(clean).length;
  return {
    length,
    lengthText: `${length.toLocaleString("ko-KR")} / ${NOTE_BODY_MAX.toLocaleString("ko-KR")}자`,
    countText: `${(blocks ?? []).length} / ${NOTE_BLOCKS_MAX}개`,
  };
}

// 편집 화면 주소: 메모 ID와 돌아갈 손님 카드 ID(UUID만). 새 메모는 id 없이(폴더를 보고 있었으면 folder=폴더 UUID).
/** @param {string | null | undefined} id @param {{ from?: string | null, folder?: string | null }} [options] */
export function noteEditHref(id, { from = null, folder = null } = {}) {
  const params = new URLSearchParams();
  if (isUuid(id)) params.set("id", id);
  if (isUuid(from)) params.set("from", from);
  if (!isUuid(id) && isUuid(folder)) params.set("folder", folder);
  const query = params.toString();
  return `/admin/work/notes/edit/${query ? `?${query}` : ""}`;
}
/** @param {string} search @returns {{ id: string | null, from: string | null, folder: string | null, invalidId: boolean }} */
export function noteEditParams(search) {
  const params = new URLSearchParams(search ?? "");
  const pick = (key) => (isUuid(params.get(key)) ? params.get(key) : null);
  return { id: pick("id"), from: pick("from"), folder: pick("folder"), invalidId: params.has("id") && !isUuid(params.get("id")) };
}

/** 돌아갈 곳: 손님 카드에서 왔으면 그 카드, 손님과 이은 메모면 그 손님 카드, 아니면 메모 창고. @param {{ from?: string | null, customerId?: string | null }} [options] */
export function noteBackTarget({ from = null, customerId = null } = {}) {
  if (isUuid(from)) return { href: customerHref(from), label: "손님 카드" };
  if (isUuid(customerId)) return { href: customerHref(customerId), label: "손님 카드" };
  return { href: "/admin/work/notes/", label: "메모 창고" };
}

/** 편집 화면 서버 오류 문장. */
export function noteEditErrorText(code) {
  switch (code) {
    case "VERSION_CONFLICT": return "다른 화면에서 이 메모를 먼저 고쳤습니다. 지금 고친 글은 이 화면에 그대로 있습니다. '글로 복사'로 챙긴 뒤 '다시 불러오기'를 누르세요.";
    case "NOTE_TOO_LONG": return "메모가 너무 깁니다. 나눠서 저장해 주세요.";
    case "NOT_FOUND": return "메모를 찾지 못했습니다. 지웠거나 휴지통에 있을 수 있습니다.";
    case "INVALID_INPUT": return "저장할 수 없는 칸이 있습니다. 글자 수와 표 크기를 확인해 주세요.";
    default: return "";
  }
}
