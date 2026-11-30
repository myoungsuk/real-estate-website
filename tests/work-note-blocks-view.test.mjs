// 메모 한 장 편집 화면(중개날개 대조표 11위 PR 4, 설계서 6.18절 '편집 화면')의 블록 순수 함수·원본 시험(테스트 체크리스트 T2-221 ~ T2-225).
// 서버 검사(worker/work-input.mjs의 parseNoteBlocks)와 같은 읽기 글을 만드는지 대조한다. 메모 글은 지어낸 값만 쓴다. 화면 시험은 e2e/admin-notes-edit.spec.mjs(T2-226 ~ T2-230).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parseNoteBlocks } from "../worker/work-input.mjs";
import {
  NOTE_BLOCK_LIMITS,
  NOTE_BLOCK_NAMES,
  NOTE_BLOCK_TOOLS,
  NOTE_BLOCKS_MAX,
  NOTE_CALLOUT_LABELS,
  checkNoteBlocks,
  checkProgressText,
  cleanNoteBlocks,
  editorBlocksFrom,
  insertNoteBlock,
  moveNoteBlock,
  newNoteBlock,
  noteBackTarget,
  noteBlocksProblemText,
  noteBlocksText,
  noteCopyText,
  noteEditErrorText,
  noteEditHref,
  noteEditParams,
  noteSizeText,
  plainToNoteBlocks,
  tableAddColumn,
  tableAddRow,
  tableRemoveColumn,
  tableRemoveRow,
} from "../src/lib/work/note-blocks.mjs";

const root = new URL("../", import.meta.url);
const readSource = (path) => readFile(new URL(path, root), "utf8");
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const SAMPLE = [
  { type: "heading", text: "  가상숲1단지   84㎡ 집 본 것 " },
  { type: "text", text: "\n거실 넓음, 주방 수납 많음\n남향\n" },
  { type: "check", items: [{ text: "누수 흔적", done: true }, { text: "  ", done: false }, { text: "관리비 고지서", done: false }] },
  { type: "table", header: true, rows: [["항목", "값"], ["층", " 중간층 "]] },
  { type: "callout", tone: "bad", text: "잔금일 꼭 다시 확인" },
  { type: "divider" },
  { type: "photo", fileIds: [uuid(9)], caption: "  욕실 천장 " },
  { type: "text", text: "   " },
  { type: "check", items: [{ text: "", done: true }] },
  { type: "table", header: false, rows: [["", ""], [" ", ""]] },
  { type: "photo", fileIds: [], caption: "" },
];

test("T2-221 블록 정리·읽기 글은 서버(parseNoteBlocks)와 같다: 빈 블록·빈 항목·빈 표·사진 없는 빈 사진 블록은 빼고 뺀 수를 센다", () => {
  const { blocks, dropped } = cleanNoteBlocks(SAMPLE);
  assert.equal(dropped, 4, "빈 글·빈 체크·빈 표·빈 사진 블록 4개");
  assert.deepEqual(blocks.map((block) => block.type), ["heading", "text", "check", "table", "callout", "divider", "photo"]);
  assert.equal(blocks[0].text, "가상숲1단지 84㎡ 집 본 것", "소제목은 한 줄로");
  assert.equal(blocks[1].text, "거실 넓음, 주방 수납 많음\n남향", "글은 앞뒤 공백만 뺌");
  assert.deepEqual(blocks[2].items, [{ text: "누수 흔적", done: true }, { text: "관리비 고지서", done: false }], "빈 항목은 뺌(블록 수에는 안 셈)");
  const server = parseNoteBlocks(blocks);
  assert.deepEqual(server.blocks, blocks, "정리한 블록을 서버가 그대로 받음");
  assert.equal(noteBlocksText(blocks), server.body, "화면 읽기 글 = 서버 body");
  assert.equal(server.body, "■ 가상숲1단지 84㎡ 집 본 것\n거실 넓음, 주방 수납 많음\n남향\n☑ 누수 흔적\n☐ 관리비 고지서\n항목 · 값\n층 · 중간층\n[!] 잔금일 꼭 다시 확인\n———\n[사진 1장] 욕실 천장");
  // 설명만 있는 사진 블록(사진은 모두 지움)은 남고 서버도 받는다
  const captionOnly = cleanNoteBlocks([{ type: "photo", fileIds: [], caption: "현관" }]).blocks;
  assert.equal(noteBlocksText(captionOnly), parseNoteBlocks(captionOnly).body);
  // 모르는 종류는 빼고 센다
  assert.deepEqual(cleanNoteBlocks([{ type: "x" }, { type: "divider" }]), { blocks: [{ type: "divider" }], dropped: 1 });
  // 강조 상자 꼴이 틀리면 'note'로
  assert.equal(cleanNoteBlocks([{ type: "callout", tone: "red", text: "가" }]).blocks[0].tone, "note");
  // '글로 복사'는 제목 한 줄 + 지금 화면 블록
  assert.equal(noteCopyText("  가상 제목 ", [{ type: "text", text: "가" }, { type: "divider" }]), "가상 제목\n가\n———");
  assert.equal(noteCopyText("", [{ type: "text", text: "" }]), "");
});

test("T2-222 글 하나짜리 메모는 '글' 블록으로 열고(2,000자 넘으면 줄바꿈 자리에서 나눔), 블록 메모의 사진 블록은 이 메모 사진만 남긴다", () => {
  assert.deepEqual(plainToNoteBlocks("가상 메모\n둘째 줄"), [{ type: "text", text: "가상 메모\n둘째 줄" }]);
  assert.deepEqual(plainToNoteBlocks(""), [{ type: "text", text: "" }], "빈 글이면 빈 글 블록 하나");
  const line = "가".repeat(1500);
  const long = `${line}\n${line}\n${line}`;
  const split = plainToNoteBlocks(long);
  assert.equal(split.length, 3);
  assert.ok(split.every((block) => block.type === "text" && block.text.length <= NOTE_BLOCK_LIMITS.text));
  assert.equal(split.map((block) => block.text).join("\n"), long, "줄바꿈 하나로 다시 이으면 원래 글");
  const noBreak = "나".repeat(4500);
  assert.deepEqual(plainToNoteBlocks(noBreak).map((block) => block.text.length), [2000, 2000, 500], "줄바꿈이 없으면 2,000자마다");
  assert.equal(checkNoteBlocks(split).body, long, "나눈 글을 저장하면 읽기 글이 원래 글과 같음");

  const opened = editorBlocksFrom({ body: "가상" });
  assert.equal(opened.converted, true);
  const note = { blocks: [{ type: "photo", fileIds: [uuid(1), uuid(2)], caption: "" }, { type: "text", text: "가" }], body: "x" };
  const editor = editorBlocksFrom(note, [{ id: uuid(2) }]);
  assert.equal(editor.converted, false);
  assert.deepEqual(editor.blocks[0].fileIds, [uuid(2)], "지운 사진 ID는 빼서 서버 400을 막음");
  editor.blocks[1].text = "바뀜";
  assert.equal(note.blocks[1].text, "가", "깊은 사본");
  assert.equal(editorBlocksFrom({ blocks: [], body: "옛 글" }).converted, true, "빈 블록 배열은 글 메모로");
});

test("T2-223 저장 막기(빈 글·200개·한 칸 한도·표 크기·20,000자)와 블록 넣기·옮기기·표 줄·칸 한도", () => {
  assert.equal(checkNoteBlocks([{ type: "text", text: " " }, { type: "check", items: [{ text: "", done: false }] }]).code, "empty", "빈 블록만 있으면 저장하지 않음");
  assert.equal(checkNoteBlocks([{ type: "divider" }]).ok, true, "구분선 하나는 읽기 글 '———'이 있어 저장됨(서버와 같음)");
  assert.equal(parseNoteBlocks([{ type: "divider" }]).body, "———");
  assert.equal(checkNoteBlocks([]).code, "empty");
  assert.equal(checkNoteBlocks(Array.from({ length: NOTE_BLOCKS_MAX + 1 }, () => ({ type: "divider" }))).code, "too_many");
  assert.equal(checkNoteBlocks([{ type: "text", text: "가".repeat(2001) }]).code, "block_too_long");
  assert.equal(checkNoteBlocks([{ type: "heading", text: "가".repeat(81) }]).code, "block_too_long");
  assert.equal(checkNoteBlocks([{ type: "check", items: Array.from({ length: 51 }, () => ({ text: "가", done: false })) }]).code, "block_too_long");
  assert.equal(checkNoteBlocks([{ type: "table", header: true, rows: [["가", "나"]] }]).code, "table_size", "1줄 표");
  assert.equal(checkNoteBlocks([{ type: "table", header: true, rows: [["가", "나"], ["다"]] }]).code, "table_size", "칸 수가 다른 줄");
  assert.equal(checkNoteBlocks(Array.from({ length: 11 }, () => ({ type: "text", text: "가".repeat(1999) }))).code, "too_long", "읽기 글 20,000자 넘음");
  for (const code of ["empty", "too_many", "too_long", "block_too_long", "table_size", "other"]) assert.ok(noteBlocksProblemText(code, 20001).length > 0);
  assert.match(noteBlocksProblemText("too_long", 20001), /20,001자/u);
  // 서버가 거절하는 꼴은 화면도 먼저 막는다
  for (const blocks of [[{ type: "text", text: "가".repeat(2001) }], [{ type: "table", header: true, rows: [["가", "나"]] }]]) {
    assert.equal(checkNoteBlocks(blocks).ok, false);
    assert.throws(() => parseNoteBlocks(cleanNoteBlocks(blocks).blocks));
  }

  const three = [{ type: "text", text: "1" }, { type: "text", text: "2" }, { type: "text", text: "3" }];
  assert.deepEqual(insertNoteBlock(three, 0, newNoteBlock("divider")).index, 1, "고른 블록 바로 아래");
  assert.deepEqual(insertNoteBlock(three, -1, newNoteBlock("divider")).index, 3, "고른 블록이 없으면 맨 끝");
  assert.equal(three.length, 3, "원래 배열은 그대로");
  assert.deepEqual(moveNoteBlock(three, 0, 1).map((block) => block.text), ["2", "1", "3"]);
  assert.equal(moveNoteBlock(three, 0, -1), null, "맨 위에서 위로는 없음");
  assert.equal(moveNoteBlock(three, 2, 1), null);
  for (const type of NOTE_BLOCK_TOOLS) assert.equal(newNoteBlock(type).type, type);
  // 메모 사진 PR 5(2026-11-30): 사진 블록도 빈 칸으로 만든다('사진' 도구는 메모 사진이 켜졌을 때만 화면에 보임).
  assert.deepEqual(newNoteBlock("photo"), { type: "photo", fileIds: [], caption: "" });
  assert.ok(!NOTE_BLOCK_TOOLS.includes("photo"), "도구 줄 기본 목록에는 넣지 않음");
  assert.deepEqual(Object.keys(NOTE_CALLOUT_LABELS), ["note", "ok", "bad"]);
  assert.ok(Object.values(NOTE_CALLOUT_LABELS).every((label) => /^[!✓※] /u.test(label)), "색만으로 알리지 않고 앞 기호");
  assert.equal(NOTE_BLOCK_NAMES.callout, "강조 상자");

  let table = newNoteBlock("table");
  for (let i = 0; i < 18; i += 1) table = tableAddRow(table, 0);
  assert.equal(table.rows.length, 20);
  assert.equal(tableAddRow(table, 0), null, "20줄 한도");
  for (let i = 0; i < 4; i += 1) table = tableAddColumn(table, 0);
  assert.equal(table.rows[0].length, 6);
  assert.equal(tableAddColumn(table, 0), null, "6칸 한도");
  const small = newNoteBlock("table");
  assert.equal(tableRemoveRow(small, 0), null, "2줄 아래로는 못 뺌");
  assert.equal(tableRemoveColumn(small, 0), null, "2칸 아래로는 못 뺌");
  const wide = tableAddColumn({ type: "table", header: true, rows: [["가", "나"], ["다", "라"]] }, 0);
  assert.deepEqual(wide.rows, [["가", "", "나"], ["다", "", "라"]], "커서 칸 오른쪽에 새 칸");
  assert.deepEqual(tableRemoveColumn(wide, 0).rows, [["", "나"], ["", "라"]]);
  assert.deepEqual(tableAddRow({ type: "table", header: true, rows: [["가", "나"], ["다", "라"]] }, 0).rows, [["가", "나"], ["", ""], ["다", "라"]], "커서 줄 아래에 새 줄");

  assert.equal(checkProgressText({ items: [{ text: "가", done: true }, { text: "나", done: false }, { text: " ", done: true }] }), "1 / 2", "빈 항목은 세지 않음");
  assert.deepEqual(noteSizeText([{ type: "text", text: "가나다" }, { type: "text", text: "" }]), { length: 3, lengthText: "3 / 20,000자", countText: "2 / 200개" });
});

test("T2-224 편집 화면 주소에는 메모·손님·폴더 UUID만 싣고, 돌아갈 곳은 손님 카드 또는 메모 창고다", () => {
  assert.equal(noteEditHref(uuid(1)), `/admin/work/notes/edit/?id=${uuid(1)}`);
  assert.equal(noteEditHref(uuid(1), { from: uuid(2), folder: uuid(3) }), `/admin/work/notes/edit/?id=${uuid(1)}&from=${uuid(2)}`, "있는 메모는 폴더를 싣지 않음");
  assert.equal(noteEditHref(null, { folder: uuid(3) }), `/admin/work/notes/edit/?folder=${uuid(3)}`, "새 메모는 보던 폴더");
  assert.equal(noteEditHref(null), "/admin/work/notes/edit/");
  assert.equal(noteEditHref("가상 메모 글", { from: "홍길동", folder: "폴더 이름" }), "/admin/work/notes/edit/", "UUID가 아닌 값은 버림");
  assert.deepEqual(noteEditParams(`?id=${uuid(1)}&from=${uuid(2)}`), { id: uuid(1), from: uuid(2), folder: null, invalidId: false });
  assert.deepEqual(noteEditParams("?id=abc&folder=x"), { id: null, from: null, folder: null, invalidId: true });
  assert.deepEqual(noteEditParams(""), { id: null, from: null, folder: null, invalidId: false });
  assert.deepEqual(noteBackTarget({ from: uuid(2) }), { href: `/admin/work/customers/detail/?id=${uuid(2)}`, label: "손님 카드" });
  assert.deepEqual(noteBackTarget({ customerId: uuid(4) }), { href: `/admin/work/customers/detail/?id=${uuid(4)}`, label: "손님 카드" });
  assert.deepEqual(noteBackTarget({}), { href: "/admin/work/notes/", label: "메모 창고" });
  for (const code of ["VERSION_CONFLICT", "NOTE_TOO_LONG", "NOT_FOUND", "INVALID_INPUT"]) assert.ok(noteEditErrorText(code).length > 0);
  assert.equal(noteEditErrorText("OTHER"), "");
  assert.match(noteEditErrorText("VERSION_CONFLICT"), /'글로 복사'.*'다시 불러오기'/u);
});

test("T2-225 편집 화면 원본: 서버 요청은 한 곳, 메모 글은 브라우저 저장소·HTML 넣기에 쓰지 않고, 주소는 새 메모 저장 뒤 UUID 주소로만 바꾸며, 미리 그리기 목록에 없다", async () => {
  const [page, editor, move, panel, layout, client, list] = await Promise.all([
    readSource("src/pages/admin/work/notes/edit.astro"),
    readSource("src/lib/work-note-editor.ts"),
    readSource("src/lib/work-note-move.ts"),
    readSource("src/components/admin/NoteMovePanel.astro"),
    readSource("src/layouts/AdminLayout.astro"),
    readSource("src/lib/work-customers-client.ts"),
    readSource("src/pages/admin/work/notes.astro"),
  ]);
  for (const [name, source] of [["edit.astro", page], ["work-note-editor.ts", editor], ["work-note-move.ts", move], ["NoteMovePanel.astro", panel]]) {
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|sendBeacon/u, `${name}: 서버 요청은 work-customers-client.ts 한 곳`);
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie/u, `${name}: 브라우저 저장소 없음`);
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML/u, `${name}: 메모 글은 글자로만 그림`);
    assert.doesNotMatch(source, /document\.title\s*=/u, `${name}: 탭 제목에 메모 글을 넣지 않음`);
  }
  for (const [name, source] of [["work-note-editor.ts", editor], ["work-note-move.ts", move]]) {
    assert.doesNotMatch(source, /\b(?:pushState|replaceState)\b|\blocation(?:\.(?:href|hash|search))?\s*=(?!=)/u, `${name}: 화면 주소를 바꾸지 않음`);
  }
  // 편집 화면이 주소를 바꾸는 곳은 새 메모 저장 뒤 한 곳(UUID만 싣는 noteEditHref)
  assert.equal([...page.matchAll(/\b(?:pushState|replaceState)\b/gu)].length, 1);
  assert.match(page, /history\.replaceState\(history\.state, "", noteEditHref\(created\.id, \{ from: params\.from \}\)\)/u);
  assert.doesNotMatch(page, /\blocation(?:\.(?:href|hash|search))?\s*=(?!=)/u);
  // 서버를 부르므로 미리 그리기(prerender) 목록에 넣지 않는다
  assert.doesNotMatch(layout.match(/const prerenderPages = \[[^\]]*\]/u)[0], /notes/u);
  // 메모 한 장 읽기와 블록 저장 요청
  assert.match(client, /read<NoteSheet>\(`\/notes\/\$\{idPath\(id\)\}`\)/u);
  assert.match(page, /createNote\(\{ blocks, title: titleChecked\.value, tags: tagChecked\.value, folderId: folderId \?\? null \}\)/u);
  assert.match(page, /updateNote\(note\.id, changes\)/u);
  // 손님 찾기 칸은 목록·편집 화면이 같은 부품을 쓴다(대장 지시: 떼어 함께 씀)
  for (const source of [page, list]) {
    assert.match(source, /import NoteMovePanel from/u);
    assert.match(source, /wireNoteMove\(/u);
  }
  assert.doesNotMatch(list, /listCustomers\(/u, "목록 화면이 손님 찾기를 따로 부르지 않음");
});
