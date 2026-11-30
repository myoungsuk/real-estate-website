// 한 단지 매물 목록지 그림(중개날개 대조표 13위 PR 7a, 시안 승인 2026-11-30 19:59:07 "다섯 다, 처음 흰 목록"). 글은 listing-list.mjs buildListSheet()가 만든다.
// - 차례: 머리(기준일·단지 이름) → 공통 칸(모든 줄에 같은 명시 값) → 매물 줄 2 ~ 4개(큰 줄 + 명시 줄) → 다시 확인 문장 → 상담 줄 → 사무소 명시사항 5항목(28px).
// - 명시 글(공통 칸·명시 줄·다시 확인 문장)은 22px에서 시작해 20px까지만 줄인다. 20px에도 다 들지 않으면 fits false(화면은 그림을 보이지 않음).
// - 모양 5개: 흰 목록·칠판·과일가게 차양·코르크판·보라 밤. 서버 요청·브라우저 저장 없음, '가장 낮은' 같은 표시 없음.
// - 편집 종이(13위 PR 7b, 사용자 답 2026-11-30 20:57:25 "잠금 띠 둘, 상담 줄 고정"): 로고(흰 목록·코르크판)·큰 제목만 part()로 감싸 옮긴다.
//   잠금 띠 둘: ① 공통 칸(없으면 첫 줄) 위 ~ 마지막 매물 줄 아래 ② 다시 확인 문장(흰 판이면 판) 위 ~ 종이 아래 끝. 넣은 사진은 두 띠 사이 빈자리에만 둔다.
//   기준일 줄은 고정 부품(사진·옮긴 글이 덮지 못함). 손대지 않은 그림은 감싸기 전(7a)과 PNG 바이트까지 같다(e2e가 견줌).
// - 문구 고치기(같은 PR): sheet.heading(머리 제목)과 sheet.callLabel('상담' 앞 글, 비면 번호만). 상담 줄이 폭을 넘으면 30px까지 줄인다.
import { LISTING_CARD_SIZE } from "./work/listing-paper.mjs";
import { shapeParts } from "./work/paper-layout.mjs";
import { seededRandom } from "./work/paper-parts.mjs";
import { CARD_COLORS as C, font, loadLogo, text, type Logo, type Pen } from "./work-card-draw";
import { composePaper, part, textBox, type Composer, type EditPaper, type PaperLockBand, type PaperPartBox, type PaperPartDef, type PaperPhoto, type PaperPlaces } from "./work-paper-compose";
import { drawOfficeFooter, drawPin, fillCork, fitPx, measureOfficeFooter } from "./work-paper-parts";

export type ListShape = "list" | "chalk" | "awning" | "cork" | "night";
export type ListSheet = {
  heading: string;
  sub: string;
  tradeLabel: string;
  common: { key: string; label: string; value: string }[];
  rows: { no: string; id: string; title: string; floor: string | null; area: string; price: string; pick: boolean; details: string[] }[];
  recheck: string;
  phone: string;
  // '상담' 앞 글(13위 PR 7b). 없으면 '상담', 빈 글이면 번호만.
  callLabel?: string;
  contact: string[];
  disclosure: string[];
};
export type ListResult = { dataUrl: string; fits: boolean; detailPx: number; minBodyPx: number; bottom: number; limit: number; parts: PaperPartBox[]; lockTop: number; lockBands: PaperLockBand[] };

const W = LISTING_CARD_SIZE.width;
const H = LISTING_CARD_SIZE.height;
const PAD = 64;
const MAXW = W - PAD * 2;
// 항목 사이 점은 앞 항목에 붙인다(줄바꿈 함수 wrap()은 보통 띄어쓰기에서만 나누므로 줄 첫머리에 점이 오지 않음).
const SEP = " · ";

// 모양마다 색. ink: 큰 글, soft: 명시 글, price: 가격, panel: 칸 바탕(없으면 바탕 그대로), tag: '추천' 꼬리표.
type Theme = {
  bg: (pen: Pen, headBottom: number) => void;
  heading: string; sub: string; ink: string; soft: string; price: string; rule: string;
  commonFill: string; rowFill: string; rowLine: string; tagFill: string; tagInk: string; badgeFill: string; badgeInk: string;
  footPanel: string; footInk: string; footSoft: string; headTop: number; logo: boolean; pins?: boolean;
};
const CHALK = { board: "#26402F", frame: "#8A5A33", frameDark: "#6B4325", chalk: "#F4F1E6", dim: "#D9E2D6", yellow: "#F7D774", pink: "#F6B8C2" };
const NIGHT = { top: "#2B1E63", bottom: "#17113A", star: "#E9E3FF", moon: "#FFE08A", yellow: "#FFD84D", lilac: "#DCD4FF" };
const AWN = { red: "#C8352B", cream: "#FFF8EC", kraft: "#F3E3C3", ink: "#2A1C12", soft: "#4E3B2C", green: "#2F6B3A" };

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
}
const fill = (pen: Pen, color: string) => { if (pen.draw) { pen.ctx.fillStyle = color; pen.ctx.fillRect(0, 0, W, H); } };

const THEMES: Record<ListShape, Theme> = {
  list: {
    bg: (pen) => fill(pen, C.paper),
    heading: C.navy, sub: C.soft, ink: C.ink, soft: C.soft, price: C.navy, rule: C.edge,
    commonFill: C.paper2, rowFill: "", rowLine: C.edge, tagFill: "#B3261E", tagInk: "#FFFFFF", badgeFill: C.navy, badgeInk: "#FFFFFF",
    footPanel: "", footInk: C.ink, footSoft: C.soft, headTop: 44, logo: true,
  },
  chalk: {
    bg: (pen) => {
      if (!pen.draw) return;
      const { ctx } = pen;
      ctx.fillStyle = CHALK.frame; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = CHALK.frameDark; ctx.fillRect(10, 10, W - 20, H - 20);
      ctx.fillStyle = CHALK.board; ctx.fillRect(22, 22, W - 44, H - 44);
      // 분필 가루(옅은 점, 글 대비를 떨어뜨리지 않을 만큼만)
      const random = seededRandom(11);
      ctx.fillStyle = "rgba(255,255,255,0.05)";
      for (let i = 0; i < 260; i += 1) ctx.fillRect(22 + random() * (W - 44), 22 + random() * (H - 44), 2 + random() * 6, 1 + random() * 2);
    },
    heading: CHALK.chalk, sub: CHALK.dim, ink: CHALK.chalk, soft: CHALK.dim, price: CHALK.yellow, rule: "rgba(244,241,230,0.35)",
    commonFill: "rgba(255,255,255,0.07)", rowFill: "", rowLine: "rgba(244,241,230,0.35)", tagFill: CHALK.pink, tagInk: "#3A1E24", badgeFill: CHALK.chalk, badgeInk: CHALK.board,
    footPanel: "#FFFFFF", footInk: C.ink, footSoft: C.soft, headTop: 52, logo: false,
  },
  awning: {
    bg: (pen) => {
      if (!pen.draw) return;
      const { ctx } = pen;
      ctx.fillStyle = AWN.cream; ctx.fillRect(0, 0, W, H);
      const sw = 90;
      const h = 96;
      for (let i = 0; i * sw < W; i += 1) {
        ctx.fillStyle = i % 2 === 0 ? AWN.red : "#FFFFFF";
        ctx.fillRect(i * sw, 0, sw, h);
        // 차양 끝 물결
        ctx.beginPath(); ctx.arc(i * sw + sw / 2, h, sw / 2, 0, Math.PI); ctx.fill();
      }
      ctx.fillStyle = "rgba(0,0,0,0.08)"; ctx.fillRect(0, h + sw / 2, W, 4);
    },
    heading: AWN.ink, sub: AWN.soft, ink: AWN.ink, soft: AWN.soft, price: "#A3271F", rule: "#E2D3B5",
    commonFill: "#FFFFFF", rowFill: AWN.kraft, rowLine: "#D8C29A", tagFill: AWN.green, tagInk: "#FFFFFF", badgeFill: AWN.red, badgeInk: "#FFFFFF",
    footPanel: "", footInk: AWN.ink, footSoft: AWN.soft, headTop: 162, logo: false,
  },
  cork: {
    bg: (pen) => { fillCork(pen, { x: 0, y: 0, w: W, h: H }, { seed: 7 }); },
    heading: C.navy, sub: C.soft, ink: C.ink, soft: C.soft, price: "#B3261E", rule: C.edge,
    commonFill: "#FFF6C9", rowFill: "#FFFFFF", rowLine: "rgba(0,0,0,0.12)", tagFill: "#D2382E", tagInk: "#FFFFFF", badgeFill: C.navy, badgeInk: "#FFFFFF",
    footPanel: "#FFFFFF", footInk: C.ink, footSoft: C.soft, headTop: 56, logo: true, pins: true,
  },
  night: {
    bg: (pen, headBottom) => {
      if (!pen.draw) return;
      const { ctx } = pen;
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, NIGHT.top); grad.addColorStop(1, NIGHT.bottom);
      ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
      const random = seededRandom(5);
      ctx.fillStyle = NIGHT.star;
      for (let i = 0; i < 140; i += 1) {
        ctx.globalAlpha = 0.4 + random() * 0.5;
        const sx = random() * W;
        const sy = random() * headBottom;
        const r = random() < 0.15 ? 2.4 : 1.3;
        // 글 위에 별이 앉으면 점(마침표)처럼 읽혀서 글 자리는 비운다: 맨 위 띠·양옆 여백·달 둘레만.
        if (!(sy < 40 || sx < PAD - 16 || sx > W - PAD + 16 || (sx > 640 && sy < 160))) continue;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = NIGHT.moon; ctx.beginPath(); ctx.arc(W - 150, 92, 44, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = NIGHT.top; ctx.beginPath(); ctx.arc(W - 130, 78, 40, 0, Math.PI * 2); ctx.fill();
    },
    heading: NIGHT.yellow, sub: NIGHT.lilac, ink: "#FFFFFF", soft: NIGHT.lilac, price: "#FFFFFF", rule: "rgba(207,196,255,0.4)",
    commonFill: "rgba(255,255,255,0.08)", rowFill: "rgba(255,255,255,0.08)", rowLine: "rgba(207,196,255,0.55)", tagFill: NIGHT.yellow, tagInk: NIGHT.bottom, badgeFill: NIGHT.lilac, badgeInk: NIGHT.bottom,
    footPanel: "#FFFFFF", footInk: C.ink, footSoft: C.soft, headTop: 48, logo: false,
  },
};

// 크기 단계: 큰 줄 비율과 명시 글 px. 명시 글은 20px 아래로 내려가지 않는다.
const STEPS = [
  { k: 1, dpx: 22, gap: 18 },
  { k: 0.92, dpx: 21, gap: 14 },
  { k: 0.86, dpx: 20, gap: 10 },
  { k: 0.8, dpx: 20, gap: 8 },
];

type Lay = { bottom: number; limit: number; fits: boolean; dpx: number; bands: PaperLockBand[] };
// 잠금 띠 이름(편집 알림 글).
export const LIST_BAND_NAMES = Object.freeze({ rows: "공통 칸·매물 줄", low: "아래 상담·명시사항 칸" });

function layout(pen: Pen, sheet: ListSheet, theme: Theme, logo: Logo, step: (typeof STEPS)[number], composer: Composer): Lay {
  const { k, dpx, gap } = step;
  const footW = theme.footPanel ? MAXW - 56 : MAXW;
  const footH = measureOfficeFooter(pen, sheet.disclosure, footW);
  // 흰 판을 까는 모양은 판 아래 끝을 틀(칠판 나무틀 등) 안쪽 H-36에 두고, 사무소 글은 그보다 18px 위에서 끝낸다.
  const footBottom = theme.footPanel ? H - 54 : H - 34;
  const footTop = footBottom - footH;
  // 아래 묶음(다시 확인 문장 + 상담 줄 + 연락 두 줄)의 높이를 먼저 잰다.
  const recheckH = Math.round(dpx * 1.4);
  const callH = Math.max(Math.round(44 * k * 1.2), Math.round(22 * 1.35 * 2));
  const lowerH = recheckH + 10 + callH + 18;
  const limit = footTop - 14 - lowerH - (theme.footPanel ? 22 : 0);

  // 머리(코르크판은 흰 쪽지 위: 코르크 무늬 위 22px 글은 대비가 모자람)
  const logoH = 62;
  const logoW = Math.round(logoH * logo.w / logo.h);
  const headW = theme.logo ? MAXW - logoW - 24 : MAXW - 150;
  // wrap: 그리는 머리(부품으로 감쌈). 코르크판 쪽지 높이를 재는 차례는 감싸지 않는다(부품 겉 네모를 0 자리로 적지 않게).
  const headInner = (p: Pen, top: number, wrap = false) => {
    const hx = PAD + (theme.pins ? 24 : 0);
    const subOpts = { px: 22, color: theme.sub, maxW: headW - (theme.pins ? 24 : 0), lh: 1.35 };
    const sub = () => text(p, sheet.sub, hx, top, subOpts);
    let at = wrap ? part(composer, p, "sub", sub, () => textBox(p, sheet.sub, hx, top, subOpts)) : sub();
    const headTop = at + 2;
    const headOpts = { px: fitPx(p, sheet.heading, headW - (theme.pins ? 48 : 0), Math.round(64 * k), 40), weight: 900, color: theme.heading, lh: 1.15 };
    const title = () => text(p, sheet.heading, hx, headTop, headOpts);
    at = wrap ? part(composer, p, "title", title, () => textBox(p, sheet.heading, hx, headTop, headOpts)) : title();
    if (theme.logo) {
      const lx = W - PAD - logoW - (theme.pins ? 24 : 0);
      const mark = () => { if (p.draw) p.ctx.drawImage(logo.image, logo.x, logo.y, logo.w, logo.h, lx, top, logoW, logoH); };
      if (wrap) part(composer, p, "logo", mark, () => ({ x: lx, y: top, w: logoW, h: logoH })); else mark();
    }
    return at;
  };
  let y = theme.headTop;
  if (theme.pins) {
    const hh = headInner({ ...pen, draw: false }, 0) + 36;
    if (pen.draw) { pen.ctx.fillStyle = "#FFFFFF"; roundRect(pen.ctx, PAD, y - 18, MAXW, hh, 12); pen.ctx.fill(); drawPin(pen, { x: PAD + MAXW / 2, y: y - 14, r: 12 }); }
    y = headInner(pen, y, true) + 18;
  } else y = headInner(pen, y, true);
  y += Math.round(16 * k);
  const rowsTop = y;

  // 공통 칸
  const cPad = 18;
  const cx = PAD + cPad;
  const cw = MAXW - cPad * 2;
  const loc = sheet.common.find((row) => row.key === "location");
  const rest = sheet.common.filter((row) => row.key !== "location").map((row) => `${row.label} ${row.value}`).join(SEP);
  const commonInner = (p: Pen, top: number) => {
    let at = top;
    if (loc) at = text(p, `${loc.label} ${loc.value}`, cx, at, { px: dpx, weight: 600, color: theme.ink, maxW: cw, lh: 1.4 });
    if (rest) at = text(p, rest, cx, at, { px: dpx, color: theme.soft, maxW: cw, lh: 1.4 });
    return at;
  };
  if (sheet.common.length > 0) {
    const ch = commonInner({ ...pen, draw: false }, 0) + cPad * 2 - 6;
    if (pen.draw) { pen.ctx.fillStyle = theme.commonFill; roundRect(pen.ctx, PAD, y, MAXW, ch, 12); pen.ctx.fill(); }
    commonInner(pen, y + cPad - 3);
    y += ch + gap;
  }

  // 매물 줄
  for (const row of sheet.rows) {
    const rPad = Math.round(16 * k);
    const inner = (p: Pen, top: number) => {
      const badge = Math.round(40 * k);
      const bx = PAD + 18;
      const priceStart = Math.round(40 * k);
      p.ctx.font = font(priceStart, 900);
      const priceW = Math.min(MAXW * 0.38, p.ctx.measureText(row.price).width + 6);
      const pricePx = fitPx(p, row.price, priceW, priceStart, 26);
      text(p, row.price, W - PAD - 18, top, { px: pricePx, weight: 900, color: theme.price, align: "right", maxW: priceW, lh: 1.2 });
      if (p.draw) {
        p.ctx.fillStyle = theme.badgeFill; p.ctx.beginPath(); p.ctx.arc(bx + badge / 2, top + badge / 2, badge / 2, 0, Math.PI * 2); p.ctx.fill();
      }
      text(p, row.no, bx + badge / 2, top + (badge - 24 * 1.2) / 2, { px: 24, weight: 800, color: theme.badgeInk, align: "center", lh: 1.2 });
      let x = bx + badge + 14;
      if (row.pick) {
        const tagPx = 22;
        p.ctx.font = font(tagPx, 800);
        const tw = p.ctx.measureText("추천").width + 20;
        if (p.draw) { p.ctx.fillStyle = theme.tagFill; roundRect(p.ctx, x, top + 4, tw, 34, 6); p.ctx.fill(); }
        text(p, "추천", x + tw / 2, top + 4 + (34 - tagPx * 1.2) / 2, { px: tagPx, weight: 800, color: theme.tagInk, align: "center", lh: 1.2 });
        x += tw + 12;
      }
      const midW = W - PAD - 18 - priceW - 16 - x;
      const titlePx = Math.max(24, Math.round(28 * k));
      let at = text(p, row.title, x, top, { px: titlePx, weight: 800, color: theme.ink, maxW: midW, lh: 1.3 });
      const line = [row.floor, row.area].filter(Boolean).join(SEP);
      if (line) at = text(p, line, x, at, { px: Math.max(24, Math.round(26 * k)), weight: 600, color: theme.ink, maxW: midW, lh: 1.3 });
      at = Math.max(at, top + pricePx * 1.2, top + badge);
      at = text(p, row.details.join(SEP), bx, at + 6, { px: dpx, color: theme.soft, maxW: MAXW - 36, lh: 1.4 });
      return at;
    };
    const rh = inner({ ...pen, draw: false }, 0) + rPad * 2;
    if (pen.draw) {
      if (theme.rowFill) { pen.ctx.fillStyle = theme.rowFill; roundRect(pen.ctx, PAD, y, MAXW, rh, 12); pen.ctx.fill(); }
      if (theme.rowLine) {
        pen.ctx.strokeStyle = theme.rowLine; pen.ctx.lineWidth = 2;
        if (theme.rowFill) { roundRect(pen.ctx, PAD, y, MAXW, rh, 12); pen.ctx.stroke(); } else { pen.ctx.beginPath(); pen.ctx.moveTo(PAD, y + rh + gap / 2); pen.ctx.lineTo(W - PAD, y + rh + gap / 2); pen.ctx.stroke(); }
      }
      if (theme.pins) drawPin(pen, { x: PAD + MAXW / 2, y: y + 4, r: 12 });
    }
    inner(pen, y + rPad);
    y += rh + gap;
  }
  const bottom = y - gap;

  // 다시 확인 문장 + 상담 줄(공통: limit 아래 자리)
  const onPanel = theme.footPanel;
  const lowTop = Math.max(bottom + 14 + (onPanel ? 22 : 0), limit);
  const bands: PaperLockBand[] = [{ top: rowsTop, bottom, name: LIST_BAND_NAMES.rows }, { top: onPanel ? lowTop - 22 : lowTop, bottom: H, name: LIST_BAND_NAMES.low }];
  if (onPanel && pen.draw) { pen.ctx.fillStyle = theme.footPanel; roundRect(pen.ctx, PAD, lowTop - 22, MAXW, H - 36 - (lowTop - 22), 14); pen.ctx.fill(); }
  const ix = onPanel ? PAD + 28 : PAD;
  const iw = onPanel ? MAXW - 56 : MAXW;
  const lowInk = onPanel ? C.ink : theme.ink;
  const lowSoft = onPanel ? C.soft : theme.soft;
  const at = text(pen, sheet.recheck, ix, lowTop, { px: dpx, color: lowSoft, maxW: iw, lh: 1.4 }) + 10;
  const callLabel = sheet.callLabel ?? "상담";
  const callText = callLabel ? `${callLabel} ${sheet.phone}` : sheet.phone;
  const callPx = fitPx(pen, callText, iw * 0.6, Math.round(44 * k), 30);
  text(pen, callText, ix, at + (callH - callPx * 1.2) / 2, { px: callPx, weight: 900, color: onPanel ? C.navy : theme.heading, maxW: iw * 0.6, lh: 1.2 });
  // 연락 줄은 한 줄에 하나씩(가운뎃점이 줄 끝에 남지 않게).
  let cy = at + (callH - 22 * 1.35 * sheet.contact.length) / 2;
  for (const line of sheet.contact) cy = text(pen, line, ix + iw, cy, { px: 22, color: lowSoft, align: "right", maxW: iw * 0.4, lh: 1.35 });
  if (pen.draw) { pen.ctx.fillStyle = onPanel ? C.edge : theme.rule; pen.ctx.fillRect(ix, footTop - 14, iw, 2); }
  drawOfficeFooter(pen, sheet.disclosure, { x: ix, y: footTop, w: iw, color: onPanel ? C.ink : lowInk, soft: lowSoft });
  return { bottom, limit, fits: bottom <= limit, dpx, bands };
}

// 편집 종이 준비(13위 PR 7b). 크기 단계(STEPS)는 다 드는 첫 단계, 다 안 들면 마지막 단계다(감싸기 전과 같음). 안 들면 overflow(= fits false).
export type ListPaper = EditPaper & { result: () => { fits: boolean; detailPx: number; bottom: number; limit: number } };
export async function prepareListShape(canvas: HTMLCanvasElement, shape: ListShape, sheet: ListSheet): Promise<ListPaper> {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const [logo] = await Promise.all([loadLogo(), document.fonts?.ready]);
  const theme = THEMES[shape];
  let last: Lay = { bottom: 0, limit: 0, fits: false, dpx: STEPS[STEPS.length - 1].dpx, bands: [] };
  const paper = composePaper({
    ctx,
    defs: shapeParts(`list:${shape}`) as readonly PaperPartDef[],
    pad: PAD,
    maxW: MAXW,
    scales: STEPS.map((_, index) => index),
    maxDy: 0,
    lockName: LIST_BAND_NAMES.low,
    base: (c) => c.clearRect(0, 0, W, H),
    run: (pen, cx, index) => {
      // 머리 아래 끝(별을 뿌릴 높이)은 대략 260px.
      if (pen.draw) theme.bg(pen, 260);
      last = layout(pen, sheet, theme, logo, STEPS[index], cx);
      return { bottom: last.fits ? 0 : 1, limit: 0, lockTop: last.bands[0]?.top ?? H, lockBands: last.bands };
    },
  });
  return { ...paper, result: () => ({ fits: last.fits, detailPx: last.dpx, bottom: Math.round(last.bottom), limit: Math.round(last.limit) }) };
}

// overrides: 끌어 옮긴 부품 자리(비면 처음 배치 = 7a 그림). photos: 넣은 사진(자리는 overrides의 같은 열쇠, 꾸밈 위·글 아래, 띠 사이 빈자리만 — 화면이 checkPaperLayout으로 막음).
export async function renderListShape(canvas: HTMLCanvasElement, shape: ListShape, sheet: ListSheet, overrides: PaperPlaces = {}, photos: readonly PaperPhoto[] = []): Promise<ListResult> {
  const paper = await prepareListShape(canvas, shape, sheet);
  const { parts, minPx } = paper.draw(overrides, photos);
  const lay = paper.result();
  return { dataUrl: canvas.toDataURL("image/png"), fits: lay.fits, detailPx: lay.detailPx, minBodyPx: minPx, bottom: lay.bottom, limit: lay.limit, parts, lockTop: paper.lockTop, lockBands: paper.lockBands ?? [] };
}
