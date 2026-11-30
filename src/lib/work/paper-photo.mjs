// 홍보 종이 사진 넣기(대조표 13위 PR 4, 사용자 결정 2026-11-30 "11·13 추천대로" 결정 9): 넣는 사진의 규칙·파일 머리말 검사·처음 자리.
// 사진은 화면 안에서만 다시 그린다(긴 변 2,000px canvas, 원본·EXIF·GPS는 버림). 서버 요청·저장·주소·브라우저 저장소를 쓰지 않는다.
// 디코드 전에 파일 머리말에서 종류와 가로·세로를 읽어 20MB·5,000만 화소를 넘는 파일을 미리 막는다(큰 그림을 풀다가 화면이 멈추지 않게).
// 그리기는 src/lib/work-paper-photo.ts(디코드)·work-paper-compose.ts(종이에 그림), 손잡이는 work-paper-editor.ts.

export const PAPER_PHOTO_RULES = Object.freeze({
  maxBytes: 20 * 1024 * 1024,
  maxPixels: 50_000_000,
  // 다시 그린 canvas의 긴 변(px). 종이(1080×1350)보다 커서 키워 넣어도 흐려지지 않는다.
  maxEdge: 2000,
  // 종이 한 장에 넣는 사진 수.
  maxCount: 3,
  // 처음 넣을 때 종이 위 긴 변(px). 크기 배율 1이 이 크기다.
  startEdge: 360,
  // 둘째·셋째 사진은 처음 자리를 이만큼씩 비켜 둔다(겹쳐 놓여도 보이게).
  startStep: 40,
  accept: "image/jpeg,image/png,image/webp",
});

export const PAPER_PHOTO_NOTICE = "사람 얼굴·차 번호판·현관 호수가 보이면 가려 주세요. 손님 집 안 사진은 집주인 허락을 받은 것만 넣습니다.";
export const photoLabel = (index) => `사진 ${index + 1}`;
export const photoCountText = (count, rules = PAPER_PHOTO_RULES) => `넣은 사진 ${count}/${rules.maxCount}장`;
// 넣은 사진 열쇠: pic1, pic2 …(모양마다 늘기만 하는 번호). 대표 소개의 '대표 사진' 부품(id "photo")과 겹치지 않는다.
export const isPhotoId = (id) => /^pic\d+$/u.test(id);

const MESSAGES = {
  PHOTO_LIMIT: (rules) => `사진은 종이 한 장에 ${rules.maxCount}장까지 넣을 수 있습니다. 넣은 사진을 빼고 다시 넣어 주세요.`,
  PHOTO_TOO_BIG: (rules) => `사진 파일이 ${Math.round(rules.maxBytes / (1024 * 1024))}MB를 넘어 넣지 않았습니다.`,
  PHOTO_TYPE: () => "JPEG·PNG·WebP 사진만 넣을 수 있습니다.",
  PHOTO_PIXELS: (rules) => `사진이 너무 커서(${(rules.maxPixels / 10_000).toLocaleString("ko-KR")}만 화소 넘음) 넣지 않았습니다.`,
  PHOTO_DECODE: () => "사진을 읽지 못했습니다. 다른 사진으로 해 주세요.",
};
export const photoError = (code, rules = PAPER_PHOTO_RULES) => ({ ok: /** @type {const} */ (false), error: { code, message: MESSAGES[code](rules) } });

const u16be = (b, i) => (b[i] << 8) | b[i + 1];
const u16le = (b, i) => b[i] | (b[i + 1] << 8);
const u24le = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const u32be = (b, i) => ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));

// JPEG: 조각(마커)을 길이대로 건너뛰며 SOF(C0 ~ CF, C4·C8·CC 빼고)의 높이·폭을 읽는다.
function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) { i += 1; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (marker === 0xd9 || marker === 0xda) return null;
    const length = u16be(b, i + 2);
    if (length < 2) return null;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: u16be(b, i + 5), width: u16be(b, i + 7) };
    }
    i += 2 + length;
  }
  return null;
}

function webpSize(b) {
  if (b.length < 30) return null;
  const chunk = ascii(b, 12, 4);
  if (chunk === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  if (chunk === "VP8L" && b[20] === 0x2f) {
    const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X") return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  return null;
}

// 파일 머리말로 종류와 가로·세로를 읽는다. 모르는 꼴이면 null. bytes: Uint8Array(파일 전체 또는 앞부분).
/** @param {Uint8Array} bytes @returns {{ type: "image/jpeg" | "image/png" | "image/webp"; width: number; height: number } | { type: "image/jpeg" | "image/png" | "image/webp"; width: null; height: null } | null} */
export function sniffImage(bytes) {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    const size = jpegSize(b);
    return size ? { type: "image/jpeg", ...size } : { type: "image/jpeg", width: null, height: null };
  }
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return ascii(b, 12, 4) === "IHDR" ? { type: "image/png", width: u32be(b, 16), height: u32be(b, 20) } : { type: "image/png", width: null, height: null };
  }
  if (b.length >= 16 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const size = webpSize(b);
    return size ? { type: "image/webp", ...size } : { type: "image/webp", width: null, height: null };
  }
  return null;
}

// 넣기 전 검사: 장수 → 파일 크기 → 종류 → 화소 수. count는 지금 넣은 사진 수.
/** @param {{ size: number; bytes?: Uint8Array | null }} file @param {number} count */
export function checkPaperPhoto(file, count, rules = PAPER_PHOTO_RULES) {
  if (count >= rules.maxCount) return photoError("PHOTO_LIMIT", rules);
  if (!(file.size > 0)) return photoError("PHOTO_DECODE", rules);
  if (file.size > rules.maxBytes) return photoError("PHOTO_TOO_BIG", rules);
  if (!file.bytes) return { ok: /** @type {const} */ (true), type: null, width: null, height: null };
  const sniffed = sniffImage(file.bytes);
  if (!sniffed) return photoError("PHOTO_TYPE", rules);
  if (sniffed.width === null || sniffed.height === null || !(sniffed.width > 0) || !(sniffed.height > 0)) return photoError("PHOTO_DECODE", rules);
  if (sniffed.width * sniffed.height > rules.maxPixels) return photoError("PHOTO_PIXELS", rules);
  return { ok: /** @type {const} */ (true), ...sniffed };
}

// 다시 그린 canvas 크기(긴 변 maxEdge까지, 키우지 않음).
export function photoCanvasSize(width, height, rules = PAPER_PHOTO_RULES) {
  if (!(width > 0) || !(height > 0)) return null;
  const s = Math.min(1, rules.maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

// 종이 위 크기 배율 1의 크기: 긴 변 startEdge.
export function photoStartSize(width, height, rules = PAPER_PHOTO_RULES) {
  if (!(width > 0) || !(height > 0)) return null;
  const s = rules.startEdge / Math.max(width, height);
  return { w: Math.max(1, Math.round(width * s)), h: Math.max(1, Math.round(height * s)) };
}

// 처음 자리: 부품이 갈 수 있는 칸(area = { left, top, right, bottom })의 가운데에서 index번째만큼 오른쪽 아래로 비켜 둔다(칸 안으로 당김).
/** @param {{ w: number; h: number }} size @param {{ left: number; top: number; right: number; bottom: number }} area @param {number} index */
export function photoStartPlace(size, area, index = 0, rules = PAPER_PHOTO_RULES) {
  const shift = index * rules.startStep;
  const cx = Math.round((area.left + area.right - size.w) / 2) + shift;
  const cy = Math.round((area.top + area.bottom - size.h) / 2) + shift;
  const x = Math.max(area.left, Math.min(cx, Math.floor(area.right - size.w)));
  const y = Math.max(area.top, Math.min(cy, Math.floor(area.bottom - size.h)));
  return { x, y, k: 1 };
}

// 띠 위 칸 가득 처음 자리(거래 완료 '사진 배경'의 첫 사진, 13위 PR 6, 2026-11-30 19:25:13 사용자 결정 "띠 위까지 가득"):
// 다시 그린 사진(source = canvas 가로·세로)의 가운데를 칸 비율로 잘라 칸을 꼭 채운다(cover). 잘린 바깥은 버린다(종이 밖으로 나가 그림 만들기가 막히지 않게).
// 돌려주는 sx·sy·sw·sh는 canvas에서 잘라 낼 곳, w·h는 종이 위 크기(배율 1), place는 칸 왼쪽 위·배율 1이다. 40% ~ 280%는 이 크기 기준이다.
/** @param {{ width: number; height: number }} source @param {{ left: number; top: number; right: number; bottom: number }} area */
export function photoCoverCrop(source, area) {
  const x = Math.ceil(area.left);
  const y = Math.ceil(area.top);
  const w = Math.floor(area.right - x);
  const h = Math.floor(area.bottom - y);
  if (!(source.width > 0) || !(source.height > 0) || !(w > 0) || !(h > 0)) return null;
  const s = Math.min(source.width / w, source.height / h);
  const sw = Math.max(1, Math.min(source.width, Math.round(w * s)));
  const sh = Math.max(1, Math.min(source.height, Math.round(h * s)));
  return { sx: Math.floor((source.width - sw) / 2), sy: Math.floor((source.height - sh) / 2), sw, sh, w, h, place: { x, y, k: 1 } };
}

// 다음 사진 열쇠. next는 그 모양에서 늘기만 하는 번호라 뺀 사진·되돌리기 기록이 가리키는 열쇠와 겹치지 않는다.
export const nextPhotoId = (next) => `pic${next}`;

// 배치 덮어쓰기에서 사진 열쇠만 번호 차례로.
/** @param {Record<string, unknown>} overrides */
export const photoIds = (overrides) => Object.keys(overrides ?? {}).filter(isPhotoId).sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));

// 되돌리기 기록까지 셈해 아직 가리키는 사진 열쇠(지운 사진의 그림을 메모리에서 풀 때 씀).
/** @param {Record<string, unknown>} overrides @param {{ undo: Record<string, unknown>[]; redo: Record<string, unknown>[] }} history */
export function referencedPhotoIds(overrides, history) {
  const ids = new Set(photoIds(overrides));
  for (const step of [...history.undo, ...history.redo]) for (const id of photoIds(step)) ids.add(id);
  return ids;
}

// '처음 배치로': 넣은 사진은 남기고 처음 자리로, 글 부품은 처음 자리(덮어쓰기 없음)로.
/** @param {Record<string, { x: number; y: number; k: number }>} overrides @param {Record<string, { x: number; y: number; k: number }>} firsts */
export function resetWithPhotos(overrides, firsts) {
  /** @type {Record<string, { x: number; y: number; k: number }>} */
  const out = {};
  for (const id of photoIds(overrides)) {
    const first = firsts[id];
    if (first) out[id] = { x: first.x, y: first.y, k: first.k };
  }
  return out;
}
export function sameLayout(a, b) {
  const keys = Object.keys(a ?? {});
  if (keys.length !== Object.keys(b ?? {}).length) return false;
  return keys.every((id) => b[id] && a[id].x === b[id].x && a[id].y === b[id].y && a[id].k === b[id].k);
}
// 글 부품을 하나라도 옮겼는지(사진 열쇠만 있으면 글은 처음 자리).
export const partsEdited = (overrides) => Object.keys(overrides ?? {}).some((id) => !isPhotoId(id));
