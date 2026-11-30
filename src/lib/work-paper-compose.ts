// 홍보 종이 부품 나누기(대조표 13위 PR 3, 사용자 결정 2026-11-30 "11·13 추천대로"·"11·13위 모두 끝까지"): 거래 완료 나머지 4 모양·대표 소개 3 모양을 편집 종이에 싣는 바탕.
// 모양 그리기 함수는 원래 차례 그대로 그리고, 움직이는 부품만 part()로 감싼다. 손대지 않은 부품은 감싸기 전과 같은 호출을 그대로 하므로 편집하지 않은 그림은 PNG 바이트까지 같다
// (e2e/admin-paper-edit-shapes.spec.mjs가 e2e/support/paper-before/의 고정 사본과 견줌). 고친 부품만 겉 네모 왼쪽 위를 새 자리에 두고 배율 k로 늘이거나 줄여 그린다
// (canvas 변환: 새 자리로 옮기기 → k배 → 처음 겉 네모 왼쪽 위를 0으로). 옮겨도 다른 부품의 자리는 바뀌지 않는다(흐름 계산은 처음 자리 그대로).
// 겉 네모는 재기만 하는 차례(pen.draw false)에서만 잰다. 그리는 차례에는 canvas 상태를 바꾸는 재기를 하나도 더하지 않는다.
// 서버 요청·저장·주소·브라우저 저장소를 쓰지 않는다. 배치 계산은 src/lib/work/paper-layout.mjs, 화면 손잡이는 src/lib/work-paper-editor.ts.
// 넣은 사진(13위 PR 4·꾸밈 차례 PR): 꾸밈 위·글 아래에 그린다(결정 4 "사진은 늘 글 뒤", 사용자 답 2026-11-30 "이대로, 다음 PR에서 고침").
// 사진이 있으면 모양 그리기를 두 번 한다(paintPaperLayers): 글 빼고 모두 → 사진 → 글만. 사진이 없으면 지금처럼 한 번에 그려 그림이 바이트까지 같다.
import { font, wrap, type Pen, type TextOptions } from "./work-card-draw";

export type PaperBox = { x: number; y: number; w: number; h: number };
// 바탕색이 둘로 나뉜 모양에서 그 부품이 움직일 수 있는 색 칸(그림 px). 편집 칸은 이 칸과 종이 자유 칸이 겹친 곳이다.
export type PaperZone = { left: number; top: number; right: number; bottom: number; name: string };
export type PaperPlace = { x: number; y: number; k: number };
export type PaperPlaces = Record<string, PaperPlace>;
export type PaperPartKind = "title" | "body" | "photo";
// disclosure: 가격·면적처럼 명시 항목이 든 부품(사진이 덮으면 어느 종이에서도 만들지 않음). decor: 글이 아닌 부품(로고, 매물 안내지에서 사진이 덮어도 됨, 13위 PR 5).
// fixed: 손잡이 없이 자리만 알리는 부품(목록지 기준일 줄, 13위 PR 7b). 옮길 수 없고, 넣은 사진이 덮는지 검사에만 쓴다.
export type PaperPartDef = { id: string; label: string; kind: PaperPartKind; pricedLabel?: string; zone?: string; disclosure?: boolean; decor?: boolean; fixed?: boolean };
// 부품의 겉 네모(그림 px)와 배율, 가장 작은 글자(그림만 있으면 null). edited가 false면 손대지 않은 처음 자리다(꾸밈이 가장자리를 넘을 수 있어 자리 검사를 건너뜀).
export type PaperPartBox = { id: string; label: string; kind: PaperPartKind; x: number; y: number; w: number; h: number; k: number; minPx: number | null; edited?: boolean; zone?: PaperZone; photo?: boolean; disclosure?: boolean; decor?: boolean; fixed?: boolean };
// 잠금 띠 하나(그림 px, 위·아래 끝). 띠가 여럿인 종이(목록지)만 쓴다. name은 알림 글에 쓰는 이름.
export type PaperLockBand = { top: number; bottom: number; name?: string };
// 넣은 사진 한 장: 다시 그린 canvas(긴 변 2,000px까지)와 크기 배율 1의 종이 위 크기(긴 변 360px). 자리는 배치 덮어쓰기(places)의 같은 열쇠(pic1 …)에 있다.
export type PaperPhoto = { id: string; label: string; image: CanvasImageSource; w: number; h: number };
// 편집 종이: 한 번 준비한 뒤 배치만 바꿔 다시 그린다. '기본' 모양의 DonePaper(work-done-card.ts)도 같은 꼴이다.
export type EditPaper = {
  lockTop: number;
  // 잠금 띠가 여럿인 종이(13위 PR 7b 목록지)만 있음: 부품·사진은 띠 사이 빈 칸(freeAreas)에만 간다. lockTop은 첫 띠의 위 끝. 없으면 지금처럼 lockTop 하나다.
  lockBands?: PaperLockBand[];
  // 잠금 칸 이름(편집기 알림 글). 없으면 '사무소 명시사항 띠'(거래 완료·대표 소개). 매물 안내지는 '명시사항 표'(13위 PR 5).
  lockName?: string;
  overflow: boolean;
  // 첫 사진을 띠 위 칸 가득(아래 끝 이 값 − 16px까지, 가운데를 잘라) 놓는 모양만 있음(13위 PR 6). 없으면 지금처럼 가운데 긴 변 360px.
  photoFillBottom?: number;
  // photos: 넣은 사진(자리가 places에 있는 것만 그림). 겉 네모 목록은 사진이 먼저(그리는 차례 = 손잡이 차례, 사진이 글 아래).
  measure: (places: PaperPlaces, photos?: readonly PaperPhoto[]) => PaperPartBox[];
  draw: (places: PaperPlaces, photos?: readonly PaperPhoto[]) => { parts: PaperPartBox[]; minPx: number };
};
// 모양 그리기 한 번의 결과: bottom·limit은 넘침 검사(원래 그대로), lockTop은 잠금 칸(사무소 명시사항, 매물 안내지는 명시사항 표) 위 끝.
// fillBottom: 첫 사진을 띠 위 칸 가득 놓는 모양(거래 완료 '사진 배경', 13위 PR 6)만 그 사진의 아래 끝을 준다.
// lockBands: 잠금 띠가 여럿인 모양(목록지, 13위 PR 7b)만 준다.
export type PaperLayout = { bottom: number; limit: number; lockTop: number; fillBottom?: number; lockBands?: PaperLockBand[] };
// zones: 그 모양이 그리는 중에 정한 색 칸(경계가 글 길이에 따라 바뀌므로 그리는 차례마다 다시 적음). 부품 목록(paper-layout.mjs SHAPE_PARTS)은 칸 열쇠만 들고 있다.
export type Composer = { places: PaperPlaces; records: Map<string, PaperBox & { minPx: number | null }>; zones: Record<string, PaperZone> };

const round2 = (value: number) => Math.round(value * 100) / 100;

// 넣은 사진의 겉 네모(자리가 있는 것만, 넣은 차례). 사진은 글자 하한이 없고 늘 고친 자리다.
export function photoBoxes(photos: readonly PaperPhoto[] | undefined, places: PaperPlaces): PaperPartBox[] {
  return (photos ?? []).flatMap((photo) => {
    const place = places[photo.id];
    if (!place) return [];
    return [{ id: photo.id, label: photo.label, kind: "photo" as const, x: place.x, y: place.y, w: photo.w * place.k, h: photo.h * place.k, k: place.k, minPx: null, edited: true, photo: true }];
  });
}
// 넣은 사진을 그린다(자리가 있는 것만). canvas 상태는 save·restore로 되돌린다. 그릴 사진이 없으면 canvas를 건드리지 않는다.
export function drawPhotos(ctx: CanvasRenderingContext2D, photos: readonly PaperPhoto[] | undefined, places: PaperPlaces) {
  const list = photoBoxes(photos, places);
  if (list.length === 0) return;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  for (const box of list) {
    const photo = photos?.find((item) => item.id === box.id);
    if (photo) ctx.drawImage(photo.image, box.x, box.y, box.w, box.h);
  }
  ctx.restore();
}

// 칠하기 함수(canvas에 화소를 찍는 것). "over" 차례에는 이것을 잠시 막아 text()로 쓰는 글만 칠한다(글은 inkOf()로 막기 전 함수를 씀).
// 경로·색·글꼴·변환·save·restore는 막지 않으므로 두 차례의 canvas 상태 흐름은 한 번에 그릴 때와 같다.
const INK_METHODS = ["fill", "stroke", "fillRect", "strokeRect", "clearRect", "drawImage", "fillText", "strokeText", "putImageData"] as const;
function muteInk(ctx: CanvasRenderingContext2D): () => void {
  const own = ctx as unknown as Record<string, unknown>;
  for (const name of INK_METHODS) own[name] = () => undefined;
  return () => { for (const name of INK_METHODS) delete own[name]; };
}
// 넣은 사진이 있으면: 모양 그리기(run)를 "under"(글 빼고 모두) → 사진 → "over"(글만) 차례로 두 번 부른다. 사진은 바탕·띠·로고·계약서 그림·도장·회색 칸 위,
// 글 아래에 온다. 사진이 없으면 run을 한 번만 부르고 layer를 붙이지 않아 그림이 넣기 전과 바이트까지 같다. 돌려주는 펜은 글을 칠한 차례의 것(글자 하한 pen.minPx).
export function paintPaperLayers(ctx: CanvasRenderingContext2D, photos: readonly PaperPhoto[] | undefined, places: PaperPlaces, makePen: (layer?: "under" | "over") => Pen, run: (pen: Pen) => void): Pen {
  if (photoBoxes(photos, places).length === 0) {
    const pen = makePen();
    run(pen);
    return pen;
  }
  run(makePen("under"));
  drawPhotos(ctx, photos, places);
  const pen = makePen("over");
  const unmute = muteInk(ctx);
  try {
    run(pen);
  } finally {
    unmute();
  }
  return pen;
}

// 부품 하나를 그린다. box는 재기만 하는 차례에서만 불러 처음 겉 네모를 적어 둔다(그리는 차례에는 적어 둔 값을 씀).
// 감싼 안에서 쓴 가장 작은 글자를 그 부품 것으로 따로 세고, 바깥 pen.minPx에도 그대로 남긴다(감싸기 전과 같은 값).
export function part<T>(cx: Composer, pen: Pen, id: string, draw: () => T, box: () => PaperBox): T {
  const place = pen.draw ? cx.places[id] : undefined;
  const first = cx.records.get(id);
  const was = pen.minPx;
  pen.minPx = 999;
  let out: T;
  if (place && first) {
    const { ctx } = pen;
    ctx.save();
    ctx.translate(place.x, place.y);
    ctx.scale(place.k, place.k);
    ctx.translate(-first.x, -first.y);
    out = draw();
    ctx.restore();
  } else out = draw();
  const minPx = pen.minPx === 999 ? null : pen.minPx;
  pen.minPx = Math.min(was, pen.minPx);
  if (!pen.draw) cx.records.set(id, { ...box(), minPx });
  return out;
}

// ── 겉 네모 재기(재기만 하는 차례에서만 부름) ──
// 여러 조각으로 된 부품: 조각마다 겉 네모를 모아 합친다. add는 재기만 하는 차례에서만 네모를 잰다.
export function pieces(pen: Pen) {
  const list: PaperBox[] = [];
  return { add: (box: () => PaperBox) => { if (!pen.draw) list.push(box()); }, box: () => union(...list) };
}
// text()와 같은 줄 나누기로 가장 긴 줄의 폭과 줄 수를 잰다. 정렬이 오른쪽·가운데면 x가 오른쪽 끝·가운데다.
export function textBox(pen: Pen, value: string, x: number, y: number, { px, weight = 400, align = "left", maxW = pen.maxW, lh = 1.35 }: TextOptions): PaperBox {
  pen.ctx.font = font(px, weight);
  const lines = wrap(pen.ctx, value, maxW);
  const w = Math.max(0, ...lines.map((line) => pen.ctx.measureText(line).width));
  const left = align === "right" || align === "end" ? x - w : align === "center" ? x - w / 2 : x;
  return { x: left, y, w, h: lines.length * px * lh };
}
export function union(...boxes: (PaperBox | null | undefined)[]): PaperBox {
  const list = boxes.filter((box): box is PaperBox => Boolean(box));
  if (list.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  const left = Math.min(...list.map((box) => box.x));
  const top = Math.min(...list.map((box) => box.y));
  const right = Math.max(...list.map((box) => box.x + box.w));
  const bottom = Math.max(...list.map((box) => box.y + box.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}
export const circleBox = (cx: number, cy: number, r: number): PaperBox => ({ x: cx - r, y: cy - r, w: r * 2, h: r * 2 });
// (cx, cy)를 가운데로 deg도 돌린 네모의 겉 네모.
export function rotatedBox(box: PaperBox, cx: number, cy: number, deg: number): PaperBox {
  const a = (deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const points = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map(([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}
// drawContractDoc(work-paper-parts.ts)과 같은 계산: 돌린 종이 + 아래 오른쪽 모서리에 걸친 도장(반지름 75·s, 종이와 같이 돈다).
// face: 네모·타원 도장(13위 PR 6)의 돌리기 전 폭·높이(stampFace). 도장은 종이 기울기에 -14도를 더 돌고, 오른쪽 끝이 종이 밖 10·s를 넘지 않게 가운데를 당긴다.
export function contractDocBox(x: number, y: number, w: number, deg: number, face?: { w: number; h: number }): PaperBox {
  const s = w / 420;
  const h = Math.round(470 * s);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const r = 75 * s;
  const paper = rotatedBox({ x, y, w, h }, cx, cy, deg);
  if (face) {
    const at = rotatedBox({ x: Math.min(x + w - r + 30 * s, x + w + 10 * s - face.w / 2), y: y + h - r + 30 * s, w: 0, h: 0 }, cx, cy, deg);
    return union(paper, rotatedBox({ x: at.x - face.w / 2, y: at.y - face.h / 2, w: face.w, h: face.h }, at.x, at.y, deg - 14));
  }
  const at = rotatedBox({ x: x + w - r + 30 * s, y: y + h - r + 30 * s, w: 0, h: 0 }, cx, cy, deg);
  return union(paper, circleBox(at.x, at.y, r));
}

// 준비: 모양 그리기(run)를 재기만 해서 자동 줄임 배율(scales 차례로, 넘치지 않는 첫 배율)과 내림(dy, 남는 세로 공간의 절반·maxDy까지)을 정하고, 그 값으로 한 번 더 재어 부품 겉 네모를 적는다.
// 이 차례는 지금 모양 그리기(renderDoneShape·renderIntroCard)가 하던 것과 같다. draw(places)는 base(바탕 지우기) → run을 그리는 차례로 부른다.
export function composePaper(options: {
  ctx: CanvasRenderingContext2D;
  defs: readonly PaperPartDef[];
  priced?: boolean;
  pad: number;
  maxW: number;
  scales: readonly number[];
  maxDy: number;
  lockName?: string;
  base: (ctx: CanvasRenderingContext2D) => void;
  run: (pen: Pen, cx: Composer, s: number) => PaperLayout;
}): EditPaper {
  const { ctx, defs, pad, maxW } = options;
  const cx: Composer = { places: {}, records: new Map(), zones: {} };
  const probe: Pen = { ctx, draw: false, minPx: 999, dy: 0, pad, maxW };
  let scale = options.scales[0] ?? 1;
  let layout: PaperLayout = { bottom: 0, limit: 0, lockTop: 0 };
  for (const s of options.scales) {
    scale = s;
    layout = options.run(probe, cx, s);
    if (layout.bottom <= layout.limit) break;
  }
  const dy = Math.max(0, Math.min(options.maxDy, (layout.limit - layout.bottom) / 2));
  cx.records.clear();
  layout = options.run({ ctx, draw: false, minPx: 999, dy, pad, maxW }, cx, scale);
  const measure = (places: PaperPlaces, photos?: readonly PaperPhoto[]): PaperPartBox[] => [...photoBoxes(photos, places), ...defs.flatMap((def) => {
    const first = cx.records.get(def.id);
    if (!first) return [];
    const place = places[def.id];
    const k = place ? place.k : 1;
    return [{
      id: def.id,
      label: options.priced && def.pricedLabel ? def.pricedLabel : def.label,
      kind: def.kind,
      x: place ? place.x : first.x,
      y: place ? place.y : first.y,
      w: first.w * k,
      h: first.h * k,
      k,
      minPx: first.minPx === null ? null : round2(first.minPx * k),
      edited: Boolean(place),
      ...(def.zone && cx.zones[def.zone] ? { zone: cx.zones[def.zone] } : {}),
      ...(def.disclosure ? { disclosure: true } : {}),
      ...(def.decor ? { decor: true } : {}),
      ...(def.fixed ? { fixed: true } : {}),
    }];
  })];
  return {
    lockTop: layout.lockTop,
    ...(layout.lockBands ? { lockBands: layout.lockBands } : {}),
    ...(options.lockName ? { lockName: options.lockName } : {}),
    overflow: layout.bottom > layout.limit,
    ...(layout.fillBottom === undefined ? {} : { photoFillBottom: layout.fillBottom }),
    measure,
    draw: (places, photos) => {
      options.base(ctx);
      cx.places = places;
      const pen = paintPaperLayers(ctx, photos, places, (layer) => ({ ctx, draw: true, minPx: 999, dy, pad, maxW, ...(layer ? { layer } : {}) }), (p) => options.run(p, cx, scale));
      cx.places = {};
      return { parts: measure(places, photos), minPx: pen.minPx };
    },
  };
}
