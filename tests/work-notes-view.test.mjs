// 메모 창고 목록 화면(중개날개 대조표 11위 화면 PR 1, 설계서 6.18절)의 순수 함수·원본 시험(테스트 체크리스트 T2-211 ~ T2-212).
// 폴더 이름·태그·제목은 지어낸 값만 쓴다. 화면 시험은 e2e/admin-notes.spec.mjs(T2-213 ~ T2-219).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  NOTE_CLAMP_CHARS,
  NOTE_FOLDERS_MAX,
  NOTE_FOLDER_NAME_MAX,
  NOTE_TAG_MAX,
  NOTE_TITLE_MAX,
  NOTE_VIEW_ALL,
  NOTE_VIEW_STARRED,
  NOTE_VIEW_UNFILED,
  checkFolderName,
  checkNoteTitle,
  cleanTag,
  folderErrorText,
  folderReorderPlan,
  folderTotals,
  noteClamps,
  noteCountText,
  noteEmptyText,
  noteFlagsOf,
  noteWarehouseQuery,
  noteWhenText,
  parseTagInput,
  splitNoteSearch,
  tagInputText,
  viewName,
} from "../src/lib/work/notes-view.mjs";

const readSource = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const FOLDER = "00000000-0000-4000-8000-000000000701";
const folder = (n, name, sortOrder, extra = {}) => ({ id: `00000000-0000-4000-8000-00000000070${n}`, name, sortOrder, version: 1, noteCount: n, ...extra });

test("T2-211 메모 창고 순수 함수: 요청 조건(inbox·폴더·즐겨찾기·태그·정렬)·#태그 찾기·태그 칸·제목·폴더 이름·순서·숫자·문장·접기·옛 응답", () => {
  // 요청 조건: inbox=1과 sort는 늘, 폴더는 folder=(미분류 none), 즐겨찾기는 starred=1(folder 없음), 태그는 #를 뗌, limit 20
  assert.equal(noteWarehouseQuery().toString(), "inbox=1&sort=updated&limit=20");
  assert.equal(noteWarehouseQuery({ view: NOTE_VIEW_STARRED, sort: "created" }).toString(), "inbox=1&starred=1&sort=created&limit=20");
  assert.equal(noteWarehouseQuery({ view: NOTE_VIEW_UNFILED }).toString(), "inbox=1&folder=none&sort=updated&limit=20");
  assert.equal(noteWarehouseQuery({ view: FOLDER, tag: "##매매", q: "  가상  숲 ", cursor: "c1" }).toString(), `inbox=1&folder=${FOLDER}&tag=%EB%A7%A4%EB%A7%A4&sort=updated&q=%EA%B0%80%EC%83%81++%EC%88%B2&cursor=c1&limit=20`);
  assert.equal(noteWarehouseQuery({ sort: "엉뚱" }).get("sort"), "updated");

  // 찾기 칸: 맨 앞 #태그만 태그, 나머지는 글 찾기
  assert.deepEqual(splitNoteSearch("가상숲 #매매"), { ok: true, q: "가상숲 #매매", tag: "" });
  assert.deepEqual(splitNoteSearch("  #84㎡   가상  숲  "), { ok: true, q: "가상  숲", tag: "84㎡" });
  assert.deepEqual(splitNoteSearch("#매매"), { ok: true, q: "", tag: "매매" });
  assert.equal(splitNoteSearch("# ").ok, false);
  assert.equal(splitNoteSearch(`#${"가".repeat(NOTE_TAG_MAX + 1)}`).ok, false);

  // 태그 칸: 띄어쓰기·쉼표로 나눔, 같은 태그 하나, 5개·12자
  assert.equal(cleanTag(" ##전세 "), "전세");
  assert.deepEqual(parseTagInput("#매매  #84㎡,#매매 신혼"), { ok: true, value: ["매매", "84㎡", "신혼"] });
  assert.deepEqual(parseTagInput("   "), { ok: true, value: [] });
  assert.equal(parseTagInput("#1 #2 #3 #4 #5 #6").ok, false);
  assert.equal(parseTagInput(`#${"가".repeat(NOTE_TAG_MAX)}`).ok, true);
  assert.equal(parseTagInput(`#${"가".repeat(NOTE_TAG_MAX + 1)}`).ok, false);
  assert.equal(tagInputText(["매매", "84㎡"]), "#매매 #84㎡");
  assert.equal(tagInputText(undefined), "");

  // 제목: 한 줄, 80자
  assert.deepEqual(checkNoteTitle("  가상숲 \n 집 본 메모 "), { ok: true, value: "가상숲 집 본 메모" });
  assert.equal(checkNoteTitle("가".repeat(NOTE_TITLE_MAX)).ok, true);
  assert.equal(checkNoteTitle("가".repeat(NOTE_TITLE_MAX + 1)).ok, false);

  // 폴더 이름: 비면·20자 넘으면·같은 이름이면 안 됨, 이름 바꾸기는 자기 이름과 같아도 됨, 30개가 차면 새로 못 만듦
  const folders = [folder(1, "집 본 리스트", 0), folder(2, "안내문", 1)];
  assert.equal(checkFolderName("  ", folders).ok, false);
  assert.equal(checkFolderName("가".repeat(NOTE_FOLDER_NAME_MAX + 1), folders).ok, false);
  assert.deepEqual(checkFolderName(" 계약  준비 ", folders), { ok: true, value: "계약 준비" });
  assert.equal(checkFolderName("안내문", folders).ok, false);
  assert.equal(checkFolderName("안내문", folders, folders[1].id).ok, true);
  const full = Array.from({ length: NOTE_FOLDERS_MAX }, (_, index) => ({ id: `f${index}`, name: `폴더 ${index}` }));
  assert.equal(checkFolderName("새 폴더", full).ok, false);
  assert.equal(checkFolderName("새 이름", full, "f3").ok, true);

  // 순서: 한 칸 옮긴 뒤 자리 번호가 달라진 폴더만(끝에서 더 못 감)
  const ordered = [folder(1, "가", 0), folder(2, "나", 1), folder(3, "다", 2)];
  assert.deepEqual(folderReorderPlan(ordered, ordered[1].id, -1), [{ id: ordered[1].id, version: 1, sortOrder: 0 }, { id: ordered[0].id, version: 1, sortOrder: 1 }]);
  assert.deepEqual(folderReorderPlan(ordered, ordered[0].id, -1), []);
  assert.deepEqual(folderReorderPlan(ordered, ordered[2].id, 1), []);
  assert.deepEqual(folderReorderPlan(ordered, "없음", 1), []);
  // 옛 자리 번호가 띄엄띄엄(0·5·9)이면 옮기지 않은 폴더도 0부터 다시 매김
  const gappy = [folder(1, "가", 0), folder(2, "나", 5), folder(3, "다", 9)];
  assert.deepEqual(folderReorderPlan(gappy, gappy[0].id, 1).map((change) => [change.id, change.sortOrder]), [[gappy[1].id, 0], [gappy[0].id, 1], [gappy[2].id, 2]]);

  // 숫자·이름·문장
  assert.deepEqual(folderTotals([folder(1, "가", 0), folder(3, "다", 1)], 2), { all: 6, unfiled: 2 });
  assert.deepEqual(folderTotals([], undefined), { all: 0, unfiled: 0 });
  assert.equal(viewName(NOTE_VIEW_ALL, folders), "모든 메모");
  assert.equal(viewName(NOTE_VIEW_STARRED, folders), "즐겨찾기");
  assert.equal(viewName(NOTE_VIEW_UNFILED, folders), "미분류");
  assert.equal(viewName(folders[0].id, folders), "집 본 리스트");
  assert.equal(viewName("없는 폴더", folders), "폴더");
  assert.equal(noteCountText(1200), "메모 1,200개");
  assert.equal(noteCountText(20, { more: true, tag: "매매" }), "찾은 메모 20개 이상");
  assert.equal(noteEmptyText({ q: "없는 글" }).title, "찾는 메모가 없습니다");
  assert.equal(noteEmptyText({ view: NOTE_VIEW_STARRED }).title, "즐겨찾기한 메모가 없습니다");
  assert.equal(noteEmptyText({ view: NOTE_VIEW_UNFILED }).title, "미분류 메모가 없습니다");
  assert.equal(noteEmptyText({ view: FOLDER }).title, "이 폴더에 메모가 없습니다");
  assert.equal(noteEmptyText().title, "메모 창고가 비어 있습니다");
  assert.equal(folderErrorText("FOLDER_NAME_TAKEN"), "같은 이름의 폴더가 있습니다. 다른 이름을 넣어 주세요.");
  assert.match(folderErrorText("FOLDER_LIMIT_REACHED"), /30개까지/u);
  assert.equal(folderErrorText("RATE_LIMITED"), null);

  // 시각: 고친 순이면 고친 시각(고친 적 없으면 씀), 만든 순이면 쓴 시각. 한국 시각
  const edited = { createdAt: "2026-11-20T01:10:00.000Z", updatedAt: "2026-11-29T05:10:00.000Z" };
  assert.match(noteWhenText(edited, "2026-11-30", "updated"), /14:10 고침$/u);
  assert.match(noteWhenText(edited, "2026-11-30", "created"), /10:10 씀$/u);
  assert.match(noteWhenText({ createdAt: edited.createdAt, updatedAt: edited.createdAt }, "2026-11-30", "updated"), /10:10 씀$/u);
  assert.equal(noteWhenText({ createdAt: "엉뚱", updatedAt: "엉뚱" }, "2026-11-30", "created"), "");

  // 접기: 90자 넘거나 세 줄 이상
  assert.equal(noteClamps("가".repeat(NOTE_CLAMP_CHARS)), false);
  assert.equal(noteClamps("가".repeat(NOTE_CLAMP_CHARS + 1)), true);
  assert.equal(noteClamps("한 줄\n두 줄"), false);
  assert.equal(noteClamps("한 줄\n두 줄\n세 줄"), true);

  // 옛 응답(0011 칸 없음)
  assert.deepEqual(noteFlagsOf({ id: "n", body: "글" }), { title: "", folderId: null, starred: false, tags: [], hasBlocks: false, photoCount: 0 });
  assert.deepEqual(noteFlagsOf({ title: "제목", folderId: FOLDER, starred: true, tags: ["매매"], hasBlocks: true, photoCount: 3 }), { title: "제목", folderId: FOLDER, starred: true, tags: ["매매"], hasBlocks: true, photoCount: 3 });
});

test("T2-212 메모 창고 원본: 서버 요청은 한 곳, 폴더·태그·제목은 화면 주소·브라우저 저장소·HTML 넣기에 쓰지 않고, 카드 미리보기 사진은 미리보기 사본만 쓴다", async () => {
  const [page, dom, view, client] = await Promise.all([
    readSource("src/pages/admin/work/notes.astro"),
    readSource("src/lib/work-notes-dom.ts"),
    readSource("src/lib/work/notes-view.mjs"),
    readSource("src/lib/work-customers-client.ts"),
  ]);
  for (const [name, source] of [["notes.astro", page], ["work-notes-dom.ts", dom], ["notes-view.mjs", view]]) {
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|sendBeacon/u, `${name}: 서버 요청은 work-customers-client.ts 한 곳`);
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie/u, `${name}: 브라우저 저장소 없음`);
    assert.doesNotMatch(source, /\b(?:pushState|replaceState)\b|\blocation(?:\.(?:href|hash|search))?\s*=(?!=)/u, `${name}: 화면 주소를 바꾸지 않음`);
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML/u, `${name}: 이름·태그는 글자로만 그림`);
    assert.doesNotMatch(source, /fileContentUrl|\/content\b/u, `${name}: 카드에서 사진 원본을 받지 않음(감사 file.download가 카드 수만큼 쌓이지 않게)`);
  }
  // 메모 사진 PR 5(2026-11-30): 카드 미리보기는 coverFileId의 미리보기 사본(/thumb)만, 못 읽으면 그림 자리를 지움.
  assert.match(dom, /cover\.src = fileThumbUrl\(note\.coverFileId\)/u);
  assert.match(dom, /addEventListener\("error", \(\) => \{\s*cover\.remove\(\);/u);
  // 폴더·태그·flags 요청 경로
  assert.match(client, /write<\{ note: Note \}>\(`\/notes\/\$\{idPath\(id\)\}\/flags`, "PATCH", body\)/u);
  assert.match(client, /read<NoteFolderList>\("\/note-folders"\)/u);
  assert.match(client, /read<\{ items: NoteTag\[\] \}>\("\/note-tags"\)/u);
  // 목록 요청은 순수 함수 한 곳에서 만들고(옛 noteListQuery 대신), 즐겨찾기·폴더 옮기기는 flags로 version 없이
  assert.match(page, /listNotes\(noteWarehouseQuery\(\{ view, tag, sort, q: applied, cursor: append \? cursor : null \}\)\)/u);
  assert.match(page, /updateNoteFlags\(note\.id, \{ starred: next \}\)/u);
  assert.match(page, /updateNoteFlags\(note\.id, \{ folderId \}\)/u);
  // 폴더 목록은 시작·다시 불러오기·오류 뒤에만 읽는다(읽을 때마다 감사 1줄): 메모를 옮기거나 지울 때는 화면 숫자만 고침
  assert.match(page, /function bumpFolder\(folderId: string \| null, delta: number\)/u);
});
