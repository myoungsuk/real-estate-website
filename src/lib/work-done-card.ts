// 거래 완료 알림 카드 그림(보드 45번 C, 운영자 결정 2026-11-20 18:09 "① 가격 빼고 달·면적 흐리게"). canvas 1080×1350 → toDataURL('image/png').
// 글은 src/lib/work/promo-paper.mjs의 buildDoneNotice()가 만들고, 이 파일은 그리기만 한다(서버 요청·브라우저 저장 없음).
// 줄 나누기·글·네모·가로줄·로고는 업무 카드 공통 파일(work-card-draw.ts)을 실거래가 홍보물 카드와 함께 쓴다.
// 모양: 머리 줄(로고 + "거래 완료 알림") → 도장 "거래 완료"(빨강 테두리, DESIGN.md stamp-red) → 단지 이름 → "전용 n㎡대 · 거래 종류" → (가격을 켰을 때만 가격) → 안내 2줄 → 보호 문장 → 상담 칸 → 아래 칸 사무소 명시사항.
// 이 그림은 홍보 종이 '모양'의 '기본'이다. 다른 모양은 work-done-shapes.ts.
// 끌어 옮기기(대조표 13위 PR 2, 2026-11-30 "11·13 추천대로"): 그림을 '배경·잠금(아래 칸)'과 '부품 7개'로 나눴다. 부품마다 한 함수가 재기와 그리기를 같이 하고,
// 손대지 않은 부품은 나누기 전과 같은 자리·같은 계산으로 그려 편집하지 않은 그림은 나누기 전 PNG와 바이트까지 같다(e2e/admin-paper-edit.spec.mjs가 옛 그리기와 견줌).
// 고친 부품만 overrides로 받는다({ 부품: { x, y, k } }, 겉 네모 왼쪽 위·처음 크기 배율). 사무소 명시사항 띠는 늘 마지막에 그려 어떤 부품도 덮지 못한다.
import { DONE_CARD_SIZE } from "./work/promo-paper.mjs";
import { DONE_PARTS, donePartLabel } from "./work/paper-layout.mjs";
import { partsEdited } from "./work/paper-photo.mjs";
import { CARD_COLORS, font, hline, loadLogo, rect, text, width, wrap, type Logo, type Pen } from "./work-card-draw";
import { paintPaperLayers, photoBoxes, type PaperPartBox, type PaperPhoto, type PaperPlaces } from "./work-paper-compose";
import { drawStampForm, stampFormBox, type StampForm, type StampSpec } from "./work-paper-parts";

export type DoneNotice = {
  title: string;
  stamp: string;
  name: string;
  fact: string;
  area?: string;
  deal?: string;
  // 가격을 켰을 때만 글이 있다(보드 20번, 2026-11-24 "넣을지 고르게"). 꺼져 있으면 null.
  price?: string | null;
  message: string[];
  guard: string;
  phone: string;
  mobile?: string;
  hours?: string;
  sub: string[];
  disclosure: string[];
  // 도장 꼴(13위 PR 6). 없거나 "rect"면 지금 네모 도장 그대로다.
  stampForm?: StampForm;
  // '이번 달 모음'(13위 PR 6b)의 거래 줄(2 ~ 6건, buildDoneMonthNotice()가 검사함). 다른 모양은 없다.
  items?: { name: string; fact: string }[];
};
export type DonePartId = "logo" | "title" | "stamp" | "name" | "fact" | "message" | "call";
export type DonePlace = { x: number; y: number; k: number };
export type DoneOverrides = Partial<Record<DonePartId, DonePlace>>;
// 부품의 겉 네모(그림 px)와 지금 배율, 가장 작은 글자(그림만 있으면 null).
export type DonePartBox = { id: DonePartId; label: string; kind: "title" | "body"; x: number; y: number; w: number; h: number; k: number; minPx: number | null };
// parts·lockTop은 '기본' 모양 결과다(다른 모양은 work-done-shapes.ts DoneShapeResult, 13위 PR 3).
export type DoneCardResult = { dataUrl: string; overflow: boolean; minBodyPx: number; parts?: PaperPartBox[]; lockTop?: number };
// 편집 종이: 한 번 준비한 뒤 배치만 바꿔 다시 그린다(글꼴·로고·자동 줄임 배율은 준비 때 정함).
// 넣은 사진(13위 PR 4)은 가로줄 뒤·부품 앞에 그리고 겉 네모 목록 앞에 둔다. 사진 열쇠(pic1 …)는 overrides에 함께 있다.
export type DonePaper = { lockTop: number; overflow: boolean; measure: (overrides: PaperPlaces, photos?: readonly PaperPhoto[]) => PaperPartBox[]; draw: (overrides: PaperPlaces, photos?: readonly PaperPhoto[]) => { parts: PaperPartBox[]; minPx: number } };

const W = DONE_CARD_SIZE.width;
const H = DONE_CARD_SIZE.height;
const PAD = 72;
const MAXW = W - PAD * 2;
const C = CARD_COLORS;
const STAMP = "#B3261E"; // DESIGN.md stamp-red(종이 위 대비 6.54:1). 뜻은 글자 "거래 완료"가 전하고 색은 꾸밈.
const FOOT_PX = 30;
// 키운 부품이 줄을 바꾸는 폭의 끝: 종이 가장자리 24px 안쪽(편집 칸과 같음). 처음 크기에서는 지금 폭(MAXW) 그대로다.
const EDGE_W = W - 24 * 2;
const SIN4 = Math.sin((4 * Math.PI) / 180);

type Anchor = { x: number; y: number };
// 부품 하나를 재거나(pen.draw false) 그린다. next는 나누기 전 흐름에서 다음 글이 시작하던 y(처음 자리를 정할 때만 씀).
type PartOut = { x: number; y: number; w: number; h: number; minPx: number | null; next: number };
type PartFn = (pen: Pen, at: Anchor, k: number) => PartOut;

// 여러 줄 글의 가장 긴 줄 폭(재기만, 그림에 영향 없음).
function linesWidth(pen: Pen, value: string, px: number, weight: number, maxW: number) {
  pen.ctx.font = font(px, weight);
  return Math.max(0, ...wrap(pen.ctx, value, maxW).map((line) => pen.ctx.measureText(line).width));
}

// 도장: 빨강 테두리 네모 안 글자, 왼쪽 가운데를 축으로 4도 기울인다. bottom은 도장이 차지하는 아래 끝(흐름용), w·h는 기울이기 전 네모.
function stamp(pen: Pen, label: string, x: number, y: number, px: number) {
  const padX = Math.round(px * 0.43);
  const padY = Math.round(px * 0.18);
  const border = 6;
  const w = width(pen, label, px, 900) + padX * 2;
  const h = Math.round(px * 1.35) + padY * 2;
  if (pen.draw) {
    const { ctx } = pen;
    ctx.save();
    ctx.translate(x, y + h / 2);
    ctx.rotate((-4 * Math.PI) / 180);
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(border / 2, -h / 2 + border / 2, w - border, h - border, 4); else ctx.rect(border / 2, -h / 2 + border / 2, w - border, h - border);
    ctx.strokeStyle = STAMP;
    ctx.lineWidth = border;
    ctx.stroke();
    ctx.font = font(px, 900);
    ctx.fillStyle = STAMP;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, padX, 2);
    ctx.restore();
  }
  pen.minPx = Math.min(pen.minPx, px);
  // 기울기만큼 오른쪽 끝이 위로 올라가고 왼쪽은 그대로라 아래 끝은 h + w·sin(4°)의 절반쯤 내려온다.
  return { bottom: y + h + Math.round((w * Math.sin((4 * Math.PI) / 180)) / 2), w, h };
}

// 단지 이름은 한 줄에 들어갈 때까지 줄이고(104 → 72px), 그래도 길면 두 줄로 감는다.
function namePx(pen: Pen, name: string, s: number, maxW: number) {
  let px = Math.round(104 * s);
  while (px > Math.round(72 * s) && width(pen, name, px, 900) > maxW) px -= 4;
  return px;
}

// "전용 84㎡대 · 매매": 굵은 글꼴에서 ㎡의 위첨자가 '대'에 붙어 보여(사용자 결정 2026-11-20 18:33 "그림에서만 간격 띄우기") ㎡ 뒤만 띄워 그린다.
// 띄움 = ㎡까지의 잉크 오른쪽 끝이 글자 폭을 넘은 만큼 + '대' 잉크 왼쪽 여백만큼 당긴 것 + 0.08em. 글 묶음·alt 글자는 그대로다.
function factGap(ctx: CanvasRenderingContext2D, head: string, tail: string) {
  const left = ctx.measureText(head);
  const right = ctx.measureText(tail.slice(0, 1));
  const overhang = Math.max(0, left.actualBoundingBoxRight - left.width);
  const bearing = -right.actualBoundingBoxLeft; // 잉크가 글자 시작점보다 오른쪽에서 시작하면 양수
  const px = Number.parseFloat(ctx.font.match(/(\d+(?:\.\d+)?)px/u)?.[1] ?? "0");
  return Math.max(0, overhang - Math.max(0, bearing)) + px * 0.08;
}
// 돌려준 값: 다음 y와 그린 폭.
function factText(pen: Pen, fact: string, x: number, y: number, px: number, maxW: number) {
  const whole = () => ({ next: text(pen, fact, x, y, { px, weight: 800, maxW }), w: linesWidth(pen, fact, px, 800, maxW) });
  const at = fact.indexOf("㎡");
  if (at < 0 || at === fact.length - 1) return whole();
  const head = fact.slice(0, at + 1);
  const tail = fact.slice(at + 1);
  const { ctx } = pen;
  ctx.font = font(px, 800);
  const gap = factGap(ctx, head, tail);
  const total = ctx.measureText(head).width + gap + ctx.measureText(tail).width;
  if (total > maxW) return whole();
  text(pen, head, x, y, { px, weight: 800, maxW });
  return { next: text(pen, tail, x + ctx.measureText(head).width + gap, y, { px, weight: 800, maxW }), w: total };
}

// 부품 7개. s는 자동 줄임 배율(본문만), k는 편집 배율(처음 1). 처음 자리·k = 1이면 나누기 전과 같은 값으로 그린다.
function doneParts(logo: Logo, notice: DoneNotice, s: number): Record<DonePartId, PartFn> {
  const capped = (base: number, k: number) => Math.min(base * k, EDGE_W);
  const track = (pen: Pen, run: () => Omit<PartOut, "minPx">): PartOut => {
    const was = pen.minPx;
    pen.minPx = 999;
    const out = run();
    const minPx = pen.minPx === 999 ? null : pen.minPx;
    pen.minPx = Math.min(was, pen.minPx);
    return { ...out, minPx };
  };
  return {
    // 머리 줄 로고(본문 배율과 상관없음).
    logo: (pen, at, k) => {
      const logoH = 104 * k;
      const w = Math.round(logoH * logo.w / logo.h);
      if (pen.draw) pen.ctx.drawImage(logo.image, logo.x, logo.y, logo.w, logo.h, at.x, at.y, w, logoH);
      return { x: at.x, y: at.y, w, h: logoH, minPx: null, next: at.y + logoH };
    },
    // 머리 줄 제목: 오른쪽 끝(at.x)에 맞춘다.
    title: (pen, at, k) => track(pen, () => {
      const px = Math.round(34 * k);
      const maxW = capped(560, k);
      const w = linesWidth(pen, notice.title, px, 700, maxW);
      const next = text(pen, notice.title, at.x, at.y, { px, weight: 700, color: C.soft, align: "right", maxW });
      return { x: at.x - w, y: at.y, w, h: next - at.y, next };
    }),
    // 도장: 기울어 오른쪽 위가 at.y보다 올라간다.
    // 타원·동그라미(13위 PR 6)는 돌리기 전 얼굴의 왼쪽 위를 at에 두고 같은 4도로 돌린다. 타원 글자는 네모와 같은 크기, 동그라미 반지름은 그 1.5배다.
    stamp: (pen, at, k) => track(pen, () => {
      const form = notice.stampForm;
      if (form && form !== "rect") {
        const px = Math.round(60 * s * k);
        const spec: StampSpec = { form, cx: 0, cy: 0, size: form === "circle" ? Math.round(px * 1.5) : px * 2, lines: [notice.stamp], color: STAMP, deg: -4, alpha: 1, fill: "" };
        const face = stampFormBox(pen, spec);
        const placed = { ...spec, cx: at.x + face.w / 2, cy: at.y + face.h / 2 };
        drawStampForm(pen, placed);
        const box = stampFormBox(pen, placed);
        return { x: box.x, y: box.y, w: Math.ceil(box.w), h: Math.ceil(box.h), next: box.y + box.h };
      }
      const out = stamp(pen, notice.stamp, at.x, at.y, Math.round(60 * s * k));
      const rise = Math.ceil(out.w * SIN4);
      return { x: at.x, y: at.y - rise, w: Math.ceil(out.w), h: out.h + rise, next: out.bottom };
    }),
    name: (pen, at, k) => track(pen, () => {
      const maxW = capped(MAXW, k);
      const px = namePx(pen, notice.name, s * k, maxW);
      const w = linesWidth(pen, notice.name, px, 900, maxW);
      const next = text(pen, notice.name, at.x, at.y, { px, weight: 900, color: C.navy, lh: 1.12, maxW });
      return { x: at.x, y: at.y, w, h: next - at.y, next };
    }),
    fact: (pen, at, k) => track(pen, () => {
      const out = factText(pen, notice.fact, at.x, at.y, Math.round(50 * s * k), capped(MAXW, k));
      return { x: at.x, y: at.y, w: out.w, h: out.next - at.y, next: out.next };
    }),
    // 안내 글: (가격을 켰으면 가격 →) 안내 2줄 → 보호 문장이 한 덩어리다. 보호 문장만 따로 줄이거나 뺄 수 없다.
    message: (pen, at, k) => track(pen, () => {
      const maxW = capped(MAXW, k);
      let y = at.y;
      let w = 0;
      if (notice.price) {
        const px = Math.round(56 * s * k);
        w = Math.max(w, linesWidth(pen, notice.price, px, 900, maxW));
        y = text(pen, notice.price, at.x, y, { px, weight: 900, color: C.navy, lh: 1.2, maxW });
        y += Math.round(30 * s * k);
      }
      for (const line of notice.message) {
        const px = Math.round(40 * s * k);
        w = Math.max(w, linesWidth(pen, line, px, 400, maxW));
        y = text(pen, line, at.x, y, { px, lh: 1.5, maxW });
      }
      const guardPx = Math.round(30 * s * k);
      w = Math.max(w, linesWidth(pen, notice.guard, guardPx, 400, maxW));
      y = text(pen, notice.guard, at.x, y + Math.round(14 * s * k), { px: guardPx, color: C.soft, lh: 1.45, maxW });
      return { x: at.x, y: at.y, w, h: y - at.y, next: y };
    }),
    // 상담 칸: 남색 테두리 안에 전화(크게)와 카카오톡·홈페이지 주소.
    call: (pen, at, k) => track(pen, () => {
      const boxTop = at.y;
      const boxW = MAXW * k;
      const inner = at.x + 34 * k;
      const innerW = MAXW * k - 68 * k;
      const measure = (draw: boolean) => {
        const was = pen.draw;
        pen.draw = draw;
        let y = boxTop + 26 * k;
        y = text(pen, notice.phone, inner, y, { px: Math.round(56 * s * k), weight: 900, color: C.navy, maxW: innerW, lh: 1.25 });
        for (const line of notice.sub) y = text(pen, line, inner, y, { px: Math.round(32 * s * k), color: C.soft, maxW: innerW, lh: 1.45 });
        pen.draw = was;
        return y + 26 * k;
      };
      const boxBottom = measure(false);
      rect(pen, at.x, boxTop, boxW, boxBottom - boxTop, { stroke: C.navy, lw: 2 });
      measure(pen.draw);
      return { x: at.x, y: boxTop, w: boxW, h: boxBottom - boxTop, next: boxBottom };
    }),
  };
}

// 처음 자리: 나누기 전 그림의 흐름(머리 줄 → 도장 → 단지 이름 → …) 그대로 위에서부터 쌓는다. 재기만 한다.
function firstAnchors(pen: Pen, parts: Record<DonePartId, PartFn>, notice: DoneNotice, s: number) {
  const was = pen.draw;
  pen.draw = false;
  const top = 56;
  const logoH = 104;
  const anchors = {} as Record<DonePartId, Anchor>;
  anchors.logo = { x: PAD, y: top };
  anchors.title = { x: W - PAD, y: top + logoH / 2 - 34 * 0.675 };
  const lineY = top + logoH + 26;
  let y = lineY + Math.round(44 * s) + pen.dy;
  anchors.stamp = { x: PAD, y };
  y = parts.stamp(pen, anchors.stamp, 1).next + Math.round(34 * s);
  anchors.name = { x: PAD, y };
  y = parts.name(pen, anchors.name, 1).next;
  anchors.fact = { x: PAD, y: y + Math.round(10 * s) };
  y = parts.fact(pen, anchors.fact, 1).next;
  anchors.message = { x: PAD, y: notice.price ? y + Math.round(8 * s) : y + Math.round(30 * s) };
  y = parts.message(pen, anchors.message, 1).next;
  anchors.call = { x: PAD, y: y + Math.round(30 * s) };
  const bottom = parts.call(pen, anchors.call, 1).next;
  pen.draw = was;
  return { anchors, lineY, bottom };
}

// 고친 부품의 겉 네모 왼쪽 위(place)를 그 부품 함수가 받는 자리로 바꾼다(제목은 오른쪽 끝, 도장은 기운 만큼 아래).
function anchorOf(pen: Pen, fn: PartFn, place: DonePlace): Anchor {
  const was = pen.draw;
  pen.draw = false;
  const box = fn(pen, { x: place.x, y: place.y }, place.k);
  pen.draw = was;
  return { x: place.x - (box.x - place.x), y: place.y - (box.y - place.y) };
}

// 아래 칸: 사무소 명시사항 5항목(3줄, 첫 줄 굵게). 실거래가 카드 아래 칸과 같은 크기·색. 잠금 띠라 부품이 아니고 늘 마지막에 그린다.
function footer(pen: Pen, notice: DoneNotice) {
  const lines = (y0: number) => {
    let y = y0 + 34;
    y = text(pen, notice.disclosure[0], PAD, y, { px: FOOT_PX, weight: 700 });
    for (const line of notice.disclosure.slice(1)) y = text(pen, line, PAD, y, { px: FOOT_PX });
    return y + 34;
  };
  const was = pen.draw;
  pen.draw = false;
  const h = lines(0);
  pen.draw = was;
  const top = H - h;
  rect(pen, 0, top, W, H - top, { fill: C.paper2 });
  if (pen.draw) { pen.ctx.fillStyle = C.edge; pen.ctx.fillRect(0, top, W, 2); }
  lines(top);
  return top;
}

// 준비: 아래 칸 위로 본문이 넘치면 본문 글자를 5%씩 줄인다(80%까지). 남는 세로 공간은 절반만큼 본문을 내린다(최대 70px).
// 캔버스 크기 정하기 → 로고·글꼴 기다리기 → 재기 순서는 나누기 전과 같다.
export async function prepareDonePaper(canvas: HTMLCanvasElement, notice: DoneNotice): Promise<DonePaper> {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const [logo] = await Promise.all([loadLogo(), document.fonts?.ready]);
  const probe: Pen = { ctx, draw: false, minPx: 999, dy: 0, pad: PAD, maxW: MAXW };
  const footTop = footer(probe, notice);
  let scale = 1;
  let bottom = 0;
  for (const s of [1, 0.95, 0.9, 0.85, 0.8]) {
    scale = s;
    bottom = firstAnchors(probe, doneParts(logo, notice, s), notice, s).bottom;
    if (bottom <= footTop - 24) break;
  }
  const dy = Math.max(0, Math.min(70, (footTop - 24 - bottom) / 2));
  const parts = doneParts(logo, notice, scale);
  const measurePen: Pen = { ctx, draw: false, minPx: 999, dy, pad: PAD, maxW: MAXW };
  const first = firstAnchors(measurePen, parts, notice, scale);
  const priced = Boolean(notice.price);
  const place = (overrides: DoneOverrides) => DONE_PARTS.map(({ id, kind }) => {
    const pid = id as DonePartId;
    const fn = parts[pid];
    const own = overrides[pid];
    const k = own ? own.k : 1;
    const at = own ? anchorOf(measurePen, fn, own) : first.anchors[pid];
    return { id: pid, kind: kind as "title" | "body", fn, at, k };
  });
  const boxes = (pen: Pen, list: ReturnType<typeof place>) => list.map(({ id, kind, fn, at, k }) => {
    const out = fn(pen, at, k);
    return { id, label: donePartLabel(id, priced), kind, x: out.x, y: out.y, w: out.w, h: out.h, k, minPx: out.minPx };
  });
  return {
    lockTop: footTop,
    overflow: first.bottom > footTop - 24,
    measure: (overrides, photos) => [...photoBoxes(photos, overrides), ...boxes(measurePen, place(overrides as DoneOverrides))],
    draw: (overrides, photos) => {
      const list = place(overrides as DoneOverrides);
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = C.paper;
      ctx.fillRect(0, 0, W, H);
      // 머리 줄 가로줄은 배경이라 부품보다 먼저 그린다(옮긴 로고·제목이 줄 밑에 깔리지 않게). 처음 배치에서는 줄이 로고·제목과 겹치지 않아
      // 나누기 전(로고 → 제목 → 가로줄) 차례와 같은 PNG가 나온다. 그다음 로고 → 제목 → 도장 → 단지 이름 → 면적 → 안내 글 → 상담 칸 → 잠금 띠.
      // 넣은 사진이 있으면 이 차례를 두 번 한다(글 빼고 모두 → 사진 → 글만, paintPaperLayers). 로고·도장도 사진 아래에 온다.
      let drawn: PaperPartBox[] = [];
      const pen = paintPaperLayers(ctx, photos, overrides, (layer) => ({ ctx, draw: true, minPx: 999, dy, pad: PAD, maxW: MAXW, ...(layer ? { layer } : {}) }), (p) => {
        hline(p, first.lineY);
        drawn = list.map(({ id, kind, fn, at, k }) => {
          const out = fn(p, at, k);
          return { id, label: donePartLabel(id, priced), kind, x: out.x, y: out.y, w: out.w, h: out.h, k, minPx: out.minPx };
        });
        footer(p, notice);
      });
      return { parts: [...photoBoxes(photos, overrides), ...drawn], minPx: pen.minPx };
    },
  };
}

// 그리기: 처음 배치(overrides 없음)는 나누기 전 그림과 같고, 아래 칸 위로 넘치면 overflow로 알린다.
// 고친 배치는 overflow 대신 parts·lockTop으로 checkPaperLayout()이 마지막 검사를 한다. 사진만 넣고 글을 옮기지 않았으면 처음 흐름 넘침도 그대로 본다.
export async function renderDoneCard(canvas: HTMLCanvasElement, notice: DoneNotice, overrides: PaperPlaces = {}, photos: readonly PaperPhoto[] = []): Promise<DoneCardResult> {
  const paper = await prepareDonePaper(canvas, notice);
  const { parts, minPx } = paper.draw(overrides, photos);
  const edited = partsEdited(overrides);
  return { dataUrl: canvas.toDataURL("image/png"), overflow: edited ? false : paper.overflow, minBodyPx: minPx, parts, lockTop: paper.lockTop };
}
