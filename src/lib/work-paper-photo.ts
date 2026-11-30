// 홍보 종이 사진 넣기(대조표 13위 PR 4, 결정 9): 고르거나 붙여넣은 사진을 화면 안에서 다시 그린다. 서버 요청·브라우저 저장·주소 변경을 하지 않는다.
// - 넣기 전에 장수(3장)·파일 크기(20MB)·종류(JPEG·PNG·WebP, 파일 머리말로)·화소 수(5,000만)를 src/lib/work/paper-photo.mjs로 본다.
// - createImageBitmap(파일, { imageOrientation: "from-image" })로 휴대폰이 적어 둔 방향을 먼저 반영하고, 긴 변 2,000px까지 canvas에 다시 그린다.
//   원래 파일·파일 이름·EXIF·GPS는 그 canvas에 남지 않는다. PNG의 투명한 곳은 투명한 채로 둔다(종이 바탕이 비침).
// - blob: 주소를 만들지 않는다(CSP img-src). 다 쓴 비트맵은 바로 close()로 푼다.
import { PAPER_PHOTO_RULES, checkPaperPhoto, photoCanvasSize, photoError, photoStartSize } from "./work/paper-photo.mjs";

export type LoadedPhoto = { ok: true; canvas: HTMLCanvasElement; w: number; h: number };
export type LoadPhotoResult = LoadedPhoto | { ok: false; error: { code: string; message: string } };

export async function loadPaperPhoto(file: Blob, count: number): Promise<LoadPhotoResult> {
  const early = checkPaperPhoto({ size: file.size, bytes: null }, count);
  if (!early.ok) return early;
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return photoError("PHOTO_DECODE");
  }
  const checked = checkPaperPhoto({ size: file.size, bytes }, count);
  if (!checked.ok) return checked;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return photoError("PHOTO_DECODE");
  }
  try {
    const size = photoCanvasSize(bitmap.width, bitmap.height);
    const start = photoStartSize(bitmap.width, bitmap.height);
    if (!size || !start || bitmap.width * bitmap.height > PAPER_PHOTO_RULES.maxPixels) return photoError(size ? "PHOTO_PIXELS" : "PHOTO_DECODE");
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return photoError("PHOTO_DECODE");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    return { ok: true, canvas, w: start.w, h: start.h };
  } finally {
    bitmap.close();
  }
}

// 붙여넣기(Ctrl+V)·끌어 놓기에서 사진 파일만 고른다(글만 붙여넣으면 빈 목록).
export function imageFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = [...data.files].filter((file) => file.type.startsWith("image/"));
  if (files.length > 0) return files;
  return [...data.items].filter((item) => item.kind === "file" && item.type.startsWith("image/")).map((item) => item.getAsFile()).filter((file): file is File => Boolean(file));
}

// '사진 배경' 첫 사진(13위 PR 6): 다시 그린 canvas에서 crop 자리만 새 canvas에 옮긴다(photoCoverCrop()). 옮기면 원래 canvas는 풀고, 못 옮기면 null(원래 canvas는 그대로).
export function cropPhoto(canvas: HTMLCanvasElement, crop: { sx: number; sy: number; sw: number; sh: number }): HTMLCanvasElement | null {
  const cut = document.createElement("canvas");
  cut.width = crop.sw;
  cut.height = crop.sh;
  const ctx = cut.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(canvas, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.sw, crop.sh);
  releasePhoto(canvas);
  return cut;
}

// 다 쓴 사진 canvas의 메모리를 바로 돌려준다(뺀 사진이 되돌리기 기록에도 없을 때).
export function releasePhoto(canvas: CanvasImageSource) {
  if (canvas instanceof HTMLCanvasElement) {
    canvas.width = 0;
    canvas.height = 0;
  }
}
