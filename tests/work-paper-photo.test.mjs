// 홍보 종이 사진 넣기(대조표 13위 PR 4, 사용자 결정 2026-11-30 "11·13 추천대로" 결정 9): 규칙·파일 머리말 검사·처음 자리·되돌리기 기록의 사진 열쇠.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  PAPER_PHOTO_NOTICE,
  PAPER_PHOTO_RULES,
  checkPaperPhoto,
  isPhotoId,
  nextPhotoId,
  partsEdited,
  photoCanvasSize,
  photoCountText,
  photoIds,
  photoLabel,
  photoStartPlace,
  photoStartSize,
  referencedPhotoIds,
  resetWithPhotos,
  sameLayout,
  sniffImage,
} from "../src/lib/work/paper-photo.mjs";
import { PAPER_EDIT_RULES, checkPaperLayout, freeArea, scaleLimits } from "../src/lib/work/paper-layout.mjs";

const bytes = (...parts) => Uint8Array.from(parts.flatMap((part) => (typeof part === "string" ? [...part].map((c) => c.charCodeAt(0)) : part)));
// JPEG: SOI → APP0(길이 16) → SOF0(높이 3000, 폭 4000).
const jpeg = (height = 3000, width = 4000, sof = 0xc0) => bytes([0xff, 0xd8], [0xff, 0xe0, 0x00, 0x10], "JFIF", [0, 1, 1, 0, 0, 1, 0, 1, 0, 0], [0xff, sof, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 3], new Array(9).fill(0));
const png = (width, height) => bytes([0x89], "PNG", [0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13], "IHDR", [(width >>> 24) & 0xff, (width >>> 16) & 0xff, (width >>> 8) & 0xff, width & 0xff, (height >>> 24) & 0xff, (height >>> 16) & 0xff, (height >>> 8) & 0xff, height & 0xff], new Array(8).fill(0));
const riff = (chunk, body) => bytes("RIFF", [0, 0, 0, 0], "WEBP", chunk, [0, 0, 0, 0], body, new Array(8).fill(0));

test("사진 규칙은 결정 9 그대로다(3장·20MB·긴 변 2,000px·5,000만 화소)", () => {
  assert.ok(Object.isFrozen(PAPER_PHOTO_RULES));
  assert.equal(PAPER_PHOTO_RULES.maxCount, 3);
  assert.equal(PAPER_PHOTO_RULES.maxBytes, 20 * 1024 * 1024);
  assert.equal(PAPER_PHOTO_RULES.maxEdge, 2000);
  assert.equal(PAPER_PHOTO_RULES.maxPixels, 50_000_000);
  assert.equal(PAPER_PHOTO_RULES.accept, "image/jpeg,image/png,image/webp");
  assert.equal(PAPER_PHOTO_NOTICE, "사람 얼굴·차 번호판·현관 호수가 보이면 가려 주세요. 손님 집 안 사진은 집주인 허락을 받은 것만 넣습니다.");
  assert.equal(photoCountText(2), "넣은 사진 2/3장");
  assert.equal(photoLabel(0), "사진 1");
});

test("파일 머리말에서 종류와 가로·세로를 읽는다(JPEG·PNG·WebP 세 꼴)", () => {
  assert.deepEqual(sniffImage(jpeg()), { type: "image/jpeg", width: 4000, height: 3000 });
  assert.deepEqual(sniffImage(jpeg(1200, 1600, 0xc2)), { type: "image/jpeg", width: 1600, height: 1200 });
  assert.deepEqual(sniffImage(png(800, 600)), { type: "image/png", width: 800, height: 600 });
  assert.deepEqual(sniffImage(riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x40, 0x06, 0xb0, 0x04])), { type: "image/webp", width: 1600, height: 1200 });
  // VP8L: 폭-1·높이-1이 14비트씩(폭 100, 높이 50).
  const bits = 99 | (49 << 14);
  assert.deepEqual(sniffImage(riff("VP8L", [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >>> 24) & 0xff])), { type: "image/webp", width: 100, height: 50 });
  // VP8X: 바탕 폭-1·높이-1이 24비트씩(폭 2000, 높이 1500).
  assert.deepEqual(sniffImage(riff("VP8X", [0, 0, 0, 0, 1999 & 0xff, 1999 >> 8, 0, 1499 & 0xff, 1499 >> 8, 0])), { type: "image/webp", width: 2000, height: 1500 });
  assert.equal(sniffImage(bytes("GIF89a", new Array(20).fill(0))), null);
  assert.equal(sniffImage(bytes("<svg xmlns=", new Array(20).fill(0))), null);
  // 꼴은 맞지만 크기 조각이 없으면 크기를 모른다.
  assert.deepEqual(sniffImage(bytes([0xff, 0xd8, 0xff, 0xd9], new Array(10).fill(0))), { type: "image/jpeg", width: null, height: null });
});

test("넣기 전 검사는 장수 → 크기 → 종류 → 화소 차례다", () => {
  assert.equal(checkPaperPhoto({ size: 10, bytes: jpeg() }, 3).error.code, "PHOTO_LIMIT");
  assert.match(checkPaperPhoto({ size: 10, bytes: jpeg() }, 3).error.message, /3장까지/u);
  assert.equal(checkPaperPhoto({ size: 20 * 1024 * 1024 + 1, bytes: jpeg() }, 0).error.code, "PHOTO_TOO_BIG");
  assert.match(checkPaperPhoto({ size: 20 * 1024 * 1024 + 1, bytes: null }, 0).error.message, /20MB/u);
  assert.equal(checkPaperPhoto({ size: 20 * 1024 * 1024, bytes: null }, 0).ok, true);
  assert.equal(checkPaperPhoto({ size: 0, bytes: null }, 0).error.code, "PHOTO_DECODE");
  assert.equal(checkPaperPhoto({ size: 30, bytes: bytes("GIF89a", new Array(24).fill(0)) }, 0).error.code, "PHOTO_TYPE");
  // 5,000만 화소까지는 되고 넘으면 막는다(10000 × 5000 = 5,000만, 10000 × 5001은 넘음).
  assert.equal(checkPaperPhoto({ size: 100, bytes: png(10000, 5000) }, 2).ok, true);
  const big = checkPaperPhoto({ size: 100, bytes: png(10000, 5001) }, 0);
  assert.equal(big.error.code, "PHOTO_PIXELS");
  assert.match(big.error.message, /5,000만 화소/u);
  assert.equal(checkPaperPhoto({ size: 100, bytes: png(0, 10) }, 0).error.code, "PHOTO_DECODE");
});

test("다시 그리는 크기는 긴 변 2,000px까지(키우지 않음), 종이 위 처음 크기는 긴 변 360px", () => {
  assert.deepEqual(photoCanvasSize(4000, 3000), { width: 2000, height: 1500 });
  assert.deepEqual(photoCanvasSize(1500, 3000), { width: 1000, height: 2000 });
  assert.deepEqual(photoCanvasSize(800, 600), { width: 800, height: 600 });
  assert.equal(photoCanvasSize(0, 600), null);
  assert.deepEqual(photoStartSize(4000, 3000), { w: 360, h: 270 });
  assert.deepEqual(photoStartSize(600, 800), { w: 270, h: 360 });
});

test("처음 자리는 칸 가운데, 둘째부터 40px씩 비켜 두고 칸 안으로 당긴다", () => {
  const area = freeArea(1100);
  assert.deepEqual(photoStartPlace({ w: 360, h: 270 }, area, 0), { x: 360, y: 419, k: 1 });
  assert.deepEqual(photoStartPlace({ w: 360, h: 270 }, area, 2), { x: 440, y: 499, k: 1 });
  // 칸이 좁으면 오른쪽 아래 끝에서 멈춘다.
  const tight = { left: 24, top: 24, right: 400, bottom: 320 };
  assert.deepEqual(photoStartPlace({ w: 360, h: 270 }, tight, 2), { x: 40, y: 50, k: 1 });
});

test("사진 열쇠는 pic + 번호이고 대표 소개의 '대표 사진' 부품(photo)과 겹치지 않는다", () => {
  assert.equal(nextPhotoId(4), "pic4");
  assert.equal(isPhotoId("pic12"), true);
  assert.equal(isPhotoId("photo"), false);
  assert.deepEqual(photoIds({ name: {}, pic10: {}, pic2: {}, photo: {} }), ["pic2", "pic10"]);
  assert.equal(partsEdited({ pic1: { x: 0, y: 0, k: 1 } }), false);
  assert.equal(partsEdited({ pic1: { x: 0, y: 0, k: 1 }, name: { x: 0, y: 0, k: 1 } }), true);
});

test("되돌리기 기록이 가리키는 사진 열쇠까지 센다(그림을 풀어도 되는지)", () => {
  const history = { undo: [{}, { pic1: { x: 1, y: 1, k: 1 } }], redo: [{ pic3: { x: 1, y: 1, k: 1 } }] };
  assert.deepEqual([...referencedPhotoIds({ pic2: { x: 0, y: 0, k: 1 } }, history)].sort(), ["pic1", "pic2", "pic3"]);
});

test("'처음 배치로'는 넣은 사진을 남기고 처음 자리로, 글 부품은 덮어쓰기를 지운다", () => {
  const firsts = { pic1: { x: 360, y: 400, k: 1 }, pic9: { x: 1, y: 1, k: 1 } };
  const now = { name: { x: 10, y: 10, k: 1.2 }, pic1: { x: 50, y: 60, k: 2 } };
  const reset = resetWithPhotos(now, firsts);
  assert.deepEqual(reset, { pic1: { x: 360, y: 400, k: 1 } });
  assert.equal(sameLayout(reset, { pic1: { x: 360, y: 400, k: 1 } }), true);
  assert.equal(sameLayout(reset, now), false);
  assert.deepEqual(resetWithPhotos({ name: { x: 1, y: 1, k: 1 } }, firsts), {});
});

test("사진 크기 배율은 처음의 40% ~ 280%이고 글자 하한을 보지 않는다", () => {
  assert.deepEqual(scaleLimits({ kind: "photo", photo: true, k: 1, minPx: null }), { min: PAPER_EDIT_RULES.photoMinRatio, max: PAPER_EDIT_RULES.photoMaxRatio });
  assert.equal(PAPER_EDIT_RULES.photoMinRatio, 0.4);
  assert.equal(PAPER_EDIT_RULES.photoMaxRatio, 2.8);
  // 마지막 검사: 크게 키운 사진(k 2.8)도 종이 안·띠 위면 된다. 띠에 닿으면 막는다.
  const photo = { id: "pic1", label: "사진 1", kind: "photo", x: 40, y: 40, w: 1008, h: 756, k: 2.8, minPx: null, edited: true, photo: true };
  assert.equal(checkPaperLayout({ lockTop: 1100, parts: [photo] }).ok, true);
  assert.equal(checkPaperLayout({ lockTop: 800, parts: [photo] }).error.code, "PAPER_LOCK_OVERLAP");
});

test("사진 부품은 서버 요청·저장·주소·브라우저 저장소·blob: 주소를 쓰지 않는다", async () => {
  for (const file of ["src/lib/work/paper-photo.mjs", "src/lib/work-paper-photo.ts", "src/lib/work-paper-editor.ts", "src/lib/work-paper-compose.ts", "src/components/admin/PaperEditSheet.astro"]) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /\bfetch\(|localStorage|sessionStorage|indexedDB|history\.(push|replace)State|location\.(href|search|hash)\s*=|sendBeacon|XMLHttpRequest|createObjectURL|toBlob\(/u, file);
  }
});
