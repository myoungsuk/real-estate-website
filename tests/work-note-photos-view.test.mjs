// 메모 사진 화면(중개날개 대조표 11위 PR 5, 설계서 6.18절 '메모 사진 화면')의 순수 함수·원본 검사. 테스트 체크리스트 4.19절 T2-235 ~.
// 사진 ID는 지어낸 UUID만 쓴다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { NOTE_PHOTOS_MAX as SERVER_NOTE_PHOTOS_MAX } from "../worker/work-input.mjs";
import { checkNoteBlocks, newNoteBlock, noteBlocksProblemText } from "../src/lib/work/note-blocks.mjs";
import {
  NOTE_PHOTOS_MAX,
  NOTE_PHOTO_BLOCK_MAX,
  dropMissingPhotoIds,
  dropPhotoId,
  missingPhotosText,
  photoBlockCountText,
  photoBlocksProblem,
  photoPickBlockedText,
  photoPickOverText,
  photoPickRoom,
  placePhoto,
  placedPhotoIds,
  unplacedPhotos,
  unplacedTitleText,
} from "../src/lib/work/note-photos.mjs";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ids = (from, count) => Array.from({ length: count }, (_, at) => id(from + at));
const photo = (fileIds, caption = "") => ({ type: "photo", fileIds, caption });
const readSource = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("T2-235 한도는 서버와 같다(블록 6장·메모 30장), 서버 블록 검사도 같은 값으로 막는다", () => {
  assert.equal(NOTE_PHOTOS_MAX, SERVER_NOTE_PHOTOS_MAX);
  assert.equal(NOTE_PHOTO_BLOCK_MAX, 6);
  // 화면 저장 전 검사 = 서버 400을 먼저 막음
  assert.equal(photoBlocksProblem([photo(ids(1, 6))]), null);
  assert.equal(photoBlocksProblem([photo(ids(1, 7))]), "photo_block_full");
  assert.equal(photoBlocksProblem([photo([id(1)]), photo([id(1)])]), "photo_duplicate");
  const thirtyOne = Array.from({ length: 6 }, (_, at) => photo(ids(1 + at * 6, at === 5 ? 1 : 6)));
  assert.equal(placedPhotoIds(thirtyOne).length, 31);
  assert.equal(photoBlocksProblem(thirtyOne), "photo_too_many");
  for (const code of ["photo_block_full", "photo_duplicate", "photo_too_many"]) assert.ok(noteBlocksProblemText(code).length > 10, code);
  const checked = checkNoteBlocks([newNoteBlock("text"), { ...photo([id(1), id(1)]) }]);
  assert.deepEqual([checked.ok, checked.code], [false, "photo_duplicate"]);
  assert.equal(checkNoteBlocks([{ type: "text", text: "가상" }, photo(ids(1, 3), "가상 설명")]).ok, true);
});

test("T2-236 블록에 들어간 사진·넣지 않은 사진(올린 순서), 고를 수 있는 장수", () => {
  const blocks = [{ type: "text", text: "가상" }, photo([id(2), id(1)]), photo([id(1)])];
  assert.deepEqual(placedPhotoIds(blocks), [id(2), id(1)], "같은 ID는 한 번");
  const list = ids(1, 4).map((fileId) => ({ id: fileId }));
  assert.deepEqual(unplacedPhotos(blocks, list).map((item) => item.id), [id(3), id(4)]);
  assert.equal(photoPickRoom(photo([]), 0), 6);
  assert.equal(photoPickRoom(photo(ids(1, 4)), 4), 2, "블록 남은 칸");
  assert.equal(photoPickRoom(photo([]), 27), 3, "메모 남은 장수");
  assert.equal(photoPickRoom(photo([id(1)]), 10, 2), 3, "골라 둔 장수까지 셈");
  assert.equal(photoPickRoom(photo([]), 30), 0);
  assert.equal(photoPickRoom(photo(ids(1, 6)), 6), 0);
  assert.equal(photoPickOverText(9, 3), "9장을 골랐지만 이 블록에는 3장만 더 넣을 수 있습니다. 앞의 3장만 준비합니다.");
  assert.equal(photoBlockCountText(photo(ids(1, 2))), "사진 2 / 6장");
  assert.equal(unplacedTitleText(3), "블록에 넣지 않은 사진 3장");
});

test("T2-237 고르기를 못 할 때 까닭: 꺼짐·새 메모·30장·블록 6장", () => {
  const base = { enabled: true, saved: true, room: 3, photoCount: 3, block: photo([]) };
  assert.equal(photoPickBlockedText(base), "");
  assert.match(photoPickBlockedText({ ...base, enabled: false }), /아직 켜지지 않았습니다/u);
  assert.match(photoPickBlockedText({ ...base, saved: false }), /메모를 저장한 뒤/u);
  assert.match(photoPickBlockedText({ ...base, room: 0, photoCount: 30 }), /30장까지/u);
  assert.match(photoPickBlockedText({ ...base, room: 0, block: photo(ids(1, 6)) }), /6장까지/u);
});

test("T2-238 지운 사진 빼기·다른 화면에서 지운 사진 빼기는 블록 객체를 그대로 두고 fileIds만 바꾼다", () => {
  const first = photo([id(1), id(2)]);
  const second = photo([id(2), id(3)]);
  const blocks = [first, { type: "text", text: "가상" }, second];
  assert.equal(dropPhotoId(blocks, id(2)), true);
  assert.deepEqual([first.fileIds, second.fileIds], [[id(1)], [id(3)]]);
  assert.equal(blocks[0], first, "같은 블록 객체");
  assert.equal(dropPhotoId(blocks, id(9)), false);
  const removed = dropMissingPhotoIds(blocks, [{ id: id(3) }]);
  assert.equal(removed, 1);
  assert.deepEqual([first.fileIds, second.fileIds], [[], [id(3)]]);
  assert.equal(missingPhotosText(2), "다른 화면에서 지운 사진 2장을 블록에서 뺐습니다. '메모 저장'을 다시 눌러 주세요.");
});

test("T2-239 '블록에 넣기': 고른 사진 블록에 자리가 있으면 끝에, 없으면 고른 블록 아래 새 사진 블록, 30장·이미 넣은 사진은 null", () => {
  const text = { type: "text", text: "가상" };
  const room = photo([id(1)]);
  let result = placePhoto([text, room], 1, id(2));
  assert.deepEqual([result.index, result.blocks[1].fileIds], [1, [id(1), id(2)]]);
  result = placePhoto([text, room], 0, id(3));
  assert.deepEqual([result.index, result.blocks.length, result.blocks[1]], [1, 3, photo([id(3)])], "글 블록을 골랐으면 바로 아래 새 사진 블록");
  result = placePhoto([text], -1, id(4));
  assert.deepEqual([result.index, result.blocks[1]], [1, photo([id(4)])], "고른 블록이 없으면 맨 끝");
  const full = photo(ids(10, 6));
  result = placePhoto([full], 0, id(5));
  assert.deepEqual([result.index, result.blocks[1]], [1, photo([id(5)])], "6장 찬 블록이면 아래에 새로");
  assert.equal(placePhoto([room], 0, id(1)), null, "이미 넣은 사진");
  const thirty = Array.from({ length: 5 }, (_, at) => photo(ids(100 + at * 6, 6)));
  assert.equal(placePhoto(thirty, 0, id(999)), null, "블록 전체 30장");
});

test("T2-240 사진 칸 원본: 서버 요청은 work-files-client 한 곳, blob:·브라우저 저장소·주소 바꾸기·HTML 넣기 없음, 원본은 크게 볼 때만", async () => {
  const [section, page, files] = await Promise.all([
    readSource("src/lib/work-note-photos.ts"),
    readSource("src/pages/admin/work/notes/edit.astro"),
    readSource("src/lib/work-files-client.ts"),
  ]);
  for (const [name, source] of [["work-note-photos.ts", section], ["edit.astro", page]]) {
    assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|sendBeacon/u, `${name}: 서버 요청은 client 파일에서만`);
    assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie/u, `${name}: 브라우저 저장소 없음`);
    assert.doesNotMatch(source, /createObjectURL|["'`]blob:/u, `${name}: blob: 주소 없음`);
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML/u, `${name}: 글자로만 그림`);
  }
  assert.doesNotMatch(section, /\b(?:pushState|replaceState)\b|\blocation(?:\.(?:href|hash|search))?\s*=(?!=)/u, "사진 칸은 화면 주소를 바꾸지 않음");
  // 원본(/content, 감사 file.download)은 크게 보기에서만, 칸 그림은 미리보기 사본만
  assert.equal(section.match(/fileContentUrl\(/gu)?.length, 1);
  assert.match(section, /function openView[\s\S]*viewImage\.src = fileContentUrl\(id\)/u);
  assert.match(section, /image\.src = fileThumbUrl\(id\)/u);
  // 올리기 단추 이름은 손님 사진과 같고, 원래 파일·파일 이름은 보내지 않음(다시 저장한 blob만)
  assert.match(section, /PHOTO_GO_LABEL/u);
  assert.match(section, /uploadNotePhoto\(item\.prepared\.blob, \{ kind: "property_photo", noteId: id, sha256: item\.prepared\.sha256 \}\)/u);
  assert.doesNotMatch(section, /\.name\b(?!d)/u, "파일 이름을 읽지 않음");
  assert.match(files, /"X-Work-Owner": `note:\$\{input\.noteId\}`/u);
  // '사진' 도구는 메모 사진·파일 저장소가 모두 켜졌을 때만, 올리지 않은 사진이 있으면 저장을 막고 떠날 때 묻는다
  assert.match(page, /photosOn = session\.notePhotosEnabled === true && session\.filesEnabled === true;/u);
  assert.match(page, /photoTool\.hidden = !photosOn;/u);
  assert.match(page, /data-ne-photo-tool hidden/u);
  assert.match(page, /photos\.hasPending\(\) \|\| photos\.isBusy\(\)/u);
  assert.match(page, /snapshot\(\) !== saved \|\| photos\.hasPending\(\)/u);
});
