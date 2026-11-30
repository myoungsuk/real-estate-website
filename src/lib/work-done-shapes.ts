// 거래 완료 그림의 고르는 모양(보드 20번, 2026-11-24 사용자 답 "어 그렇게 해" — 거래완료 01 흰 종이·06 초록 카드·09 영수증·11 도장).
// '기본'은 지금 그림(work-done-card.ts)을 그대로 부른다. 글은 promo-paper.mjs의 buildDoneNotice()와 DONE_COPY만 쓰고, 이 파일은 그리기만 한다.
// - 날짜를 넣지 않는다(대장 조건: 신문 날짜·도장 달 포함). 동·층·호수·계약 날짜도 없다.
// - 가격은 notice.price가 있을 때만(화면에서 '가격 넣기'를 켰을 때만) 그린다.
// - 모든 모양 아래에 사무소 명시사항 5항목(28px, 지금 매물 안내지와 같은 크기)을 둔다.
// - 서버 요청·브라우저 저장 없음. 사진은 쓰지 않는다(계약서·도장·영수증은 그림).
// - 새로 쓴 글은 '문구 고치기' 칸에서 고친 글(paper-copy.mjs checkPaperCopy()가 검사한 copy)을 쓴다. 빈 optional 칸은 그 줄을 뺀다(2판, 2026-11-24 "문구도 수정할 수 있게").
// 끌어 옮기기(대조표 13위 PR 3): 네 모양도 움직이는 부품을 part()로 감쌌다(부품 목록은 paper-layout.mjs SHAPE_PARTS). 그리는 차례·계산은 감싸기 전과 같아
// 편집하지 않은 그림은 감싸기 전 PNG와 바이트까지 같다(e2e/admin-paper-edit-shapes.spec.mjs가 e2e/support/paper-before/ 고정 사본과 견줌). 사무소 명시사항 칸은 배경이다.
import { DONE_CARD_SIZE, DONE_COPY, doneStampForm } from "./work/promo-paper.mjs";
import { seededRandom } from "./work/paper-parts.mjs";
import { defaultPaperCopy, stampLines, stampWords } from "./work/paper-copy.mjs";
import { PAPER_EDIT_RULES, paperZone, shapeParts, splitZones } from "./work/paper-layout.mjs";
import { CARD_COLORS as C, font, hline, inkOf, loadLogo, text, type Logo, type Pen } from "./work-card-draw";
import { type DoneCardResult, type DoneNotice, prepareDonePaper, renderDoneCard } from "./work-done-card";
import { PAPER_COLORS, drawContractDoc, drawOfficeFooter, drawPin, drawStamp, drawStampForm, drawTape, fillCork, fillLined, fitPx, measureOfficeFooter, paintBackground, stampFace, stampFormBox, type StampForm, type StampSpec } from "./work-paper-parts";
import { circleBox, composePaper, contractDocBox, part, pieces, textBox, union, type Composer, type EditPaper, type PaperBox, type PaperLayout, type PaperPartBox, type PaperPartDef, type PaperPhoto, type PaperPlaces } from "./work-paper-compose";

export type DoneShape = "basic" | "white" | "green" | "receipt" | "stamp" | "photo" | "sold" | "ribbon" | "memo" | "cork" | "month";
// 그림 결과: parts·lockTop은 모든 모양이 돌려준다(13위 PR 3부터).
export type DoneShapeResult = Omit<DoneCardResult, "parts"> & { parts?: PaperPartBox[] };

const W = DONE_CARD_SIZE.width;
const H = DONE_CARD_SIZE.height;
const PAD = 72;
const MAXW = W - PAD * 2;
const RED = "#B3261E"; // DESIGN.md stamp-red(흰 종이 위 대비 6.54:1)
const GREEN = { deep: "#1F4A36", cream: "#F4EFE1", gold: "#F2C14E", ink: "#1D2A22", soft: "#4A544D", light: "#DDE7DF" };
const RECEIPT = { back: "#565C69", paper: "#FFFFFF", dash: "#9AA0A8", ink: "#1F2328", soft: "#555A61" };
const STAMP_PAPER = "#FBF6EC";
const SCALES = [1, 0.95, 0.9, 0.85, 0.8];

export type DoneCopy = Record<string, string>;
type Draw = (pen: Pen, notice: DoneNotice, s: number, logo: Logo, copy: DoneCopy, cm: Composer) => PaperLayout;

// 아래 칸: 사무소 명시사항 3줄. 아래에서 40px 띄우고, 위에 가는 줄을 긋는다. 돌려준 값은 줄 위 끝.
function officeFooter(pen: Pen, notice: DoneNotice, { color = C.ink as string, soft = C.soft as string, rule = C.edge as string } = {}) {
  const h = measureOfficeFooter(pen, notice.disclosure, MAXW);
  const top = H - 40 - h;
  if (pen.draw) { pen.ctx.fillStyle = rule; pen.ctx.fillRect(PAD, top - 22, MAXW, 2); }
  drawOfficeFooter(pen, notice.disclosure, { x: PAD, y: top, w: MAXW, color, soft });
  return top - 22;
}

// 가격 한 줄: 칸에 들어갈 때까지 줄이고(start → 0.7배), 그래도 길면 ' · '(월세의 보증금·월세 사이)에서 줄을 바꾼다.
function priceLine(pen: Pen, value: string, x: number, y: number, maxW: number, start: number, color: string, align: CanvasTextAlign = "left") {
  const min = Math.round(start * 0.7);
  const px = fitPx(pen, value, maxW, start, min);
  pen.ctx.font = font(px, 900);
  const parts = value.split(" · ");
  if (pen.ctx.measureText(value).width <= maxW || parts.length < 2) return text(pen, value, x, y, { px, weight: 900, color, maxW, align, lh: 1.2 });
  const each = Math.min(...parts.map((part) => fitPx(pen, part, maxW, start, min)));
  let at = y;
  for (const part of parts) at = text(pen, part, x, at, { px: each, weight: 900, color, maxW, align, lh: 1.2 });
  return at;
}
// priceLine()이 그리는 글의 겉 네모(같은 계산, 재기만).
function priceBox(pen: Pen, value: string, x: number, y: number, maxW: number, start: number, align: CanvasTextAlign = "left"): PaperBox {
  const min = Math.round(start * 0.7);
  const px = fitPx(pen, value, maxW, start, min);
  pen.ctx.font = font(px, 900);
  const parts = value.split(" · ");
  if (pen.ctx.measureText(value).width <= maxW || parts.length < 2) return textBox(pen, value, x, y, { px, weight: 900, maxW, align, lh: 1.2 });
  const each = Math.min(...parts.map((part) => fitPx(pen, part, maxW, start, min)));
  const boxes: PaperBox[] = [];
  let at = y;
  for (const part of parts) {
    const box = textBox(pen, part, x, at, { px: each, weight: 900, maxW, align, lh: 1.2 });
    boxes.push(box);
    at += box.h;
  }
  return union(...boxes);
}

// ── 01 흰 종이 ──
// 부품: 로고 · 단지 이름·면적 · 큰 제목 · 계약서 그림(도장 포함) · (가격 →) 안내 글(두 줄 + 작은 글 + 보호 문장) · 상담 칸(가는 줄 + 전화 + 카카오톡·홈페이지).
const drawWhite: Draw = (pen, notice, s, logo, copy, cm) => {
  const foot = officeFooter(pen, notice);
  const logoH = 92;
  const logoW = Math.round(logoH * logo.w / logo.h);
  part(cm, pen, "logo", () => { if (pen.draw) pen.ctx.drawImage(logo.image, logo.x, logo.y, logo.w, logo.h, PAD, 64, logoW, logoH); }, () => ({ x: PAD, y: 64, w: logoW, h: logoH }));
  let y = 64 + logoH + Math.round(40 * s) + pen.dy;
  const nameAt = y;
  const nameText = `${notice.name} · ${notice.fact}`;
  const nameOpts = { px: Math.round(32 * s), weight: 700, color: C.soft, lh: 1.35 };
  y = part(cm, pen, "name", () => text(pen, nameText, PAD, nameAt, nameOpts), () => textBox(pen, nameText, PAD, nameAt, nameOpts));
  const headAt = y + Math.round(6 * s);
  const headOpts = { px: Math.round(150 * s), weight: 900, color: C.navy, lh: 1.12 };
  y = part(cm, pen, "head", () => text(pen, copy.head, PAD, headAt, headOpts), () => textBox(pen, copy.head, PAD, headAt, headOpts));
  const docW = Math.round(380 * s);
  const docX = W - PAD - docW + 20;
  const leftW = docX - PAD - 28;
  const docTop = y + Math.round(24 * s);
  const docH = part(cm, pen, "doc", () => drawContractDoc(pen, { x: docX, y: docTop, w: docW, deg: 6, seed: 11, stampLines: stampLines(copy), stampForm: formOf(notice) }), () => contractDocBox(docX, docTop, docW, 6, docFace(pen, notice, copy, docW)));
  const message = pieces(pen);
  y = part(cm, pen, "message", () => {
    let at = y;
    if (notice.price) {
      const top = at + Math.round(12 * s);
      message.add(() => priceBox(pen, notice.price as string, PAD, top, leftW, Math.round(76 * s)));
      at = priceLine(pen, notice.price, PAD, top, leftW, Math.round(76 * s), RED);
    }
    at += Math.round(26 * s);
    for (const line of [copy.line1, copy.line2].filter(Boolean)) {
      const top = at;
      const opts = { px: Math.round(46 * s), weight: 800, maxW: leftW, lh: 1.35 };
      message.add(() => textBox(pen, line, PAD, top, opts));
      at = text(pen, line, PAD, top, opts);
    }
    if (copy.sub) {
      const top = at + Math.round(14 * s);
      const opts = { px: Math.round(32 * s), color: C.soft, maxW: leftW, lh: 1.45 };
      message.add(() => textBox(pen, copy.sub, PAD, top, opts));
      at = text(pen, copy.sub, PAD, top, opts);
    }
    at = Math.max(at, docTop + docH + Math.round(40 * s));
    const top = at + Math.round(10 * s);
    const opts = { px: Math.round(28 * s), color: C.soft, lh: 1.45 };
    message.add(() => textBox(pen, notice.guard, PAD, top, opts));
    return text(pen, notice.guard, PAD, top, opts);
  }, message.box);
  // 전화 줄: 가는 줄 아래 전화(크게) + 오른쪽에 카카오톡·홈페이지
  const phonePx = Math.round(68 * s);
  const subPx = 26;
  const subH = notice.sub.length * subPx * 1.4;
  const rowH = Math.max(phonePx * 1.2, subH);
  const rowTop = foot - Math.round(36 * s) - rowH;
  const call = pieces(pen);
  part(cm, pen, "call", () => {
    const ruleY = rowTop - Math.round(24 * s);
    call.add(() => ({ x: PAD, y: ruleY - 1.5, w: MAXW, h: 3 }));
    hline(pen, ruleY, C.navy, 3);
    const phone = notice.mobile ?? notice.phone;
    const phoneTop = rowTop + (rowH - phonePx * 1.2) / 2;
    const phoneOpts = { px: phonePx, weight: 900, color: C.navy, lh: 1.2 };
    call.add(() => textBox(pen, phone, PAD, phoneTop, phoneOpts));
    text(pen, phone, PAD, phoneTop, phoneOpts);
    let at = rowTop + (rowH - subH) / 2;
    for (const line of notice.sub) {
      const top = at;
      const opts = { px: subPx, color: C.soft, align: "right" as const, maxW: 420, lh: 1.4 };
      call.add(() => textBox(pen, line, W - PAD, top, opts));
      at = text(pen, line, W - PAD, top, opts);
    }
  }, call.box);
  return { bottom: y, limit: rowTop - Math.round(24 * s) - 20, lockTop: foot };
};

// ── 06 초록 카드 ──
// 부품: 상호 · 큰 제목 · 단지 이름·면적(·가격) — 초록 칸 / 계약서 그림 / 안내 글(두 줄 + 보호 문장) · 전화·영업시간 — 크림색 칸.
// 초록 칸 끝(split)은 처음 배치 값으로 고정한다(부품을 옮겨도 바탕은 그대로).
const drawGreen: Draw = (pen, notice, s, _logo, copy, cm) => {
  const docW = Math.round(360 * s);
  const docX = W - PAD - docW + 16;
  const topW = docX - PAD - 24;
  // 위 초록 칸 글(재고 그리기 둘 다 씀). 가격이 길어 내려가도 초록 칸이 따라 늘어 노란 글이 크림색 위에 오지 않게 한다.
  const top = (p: Pen) => {
    let at = 70 + pen.dy;
    const brandAt = at;
    const brand = brandOf(notice);
    const brandOpts = { px: 30, weight: 700, color: GREEN.light, lh: 1.3 };
    at = part(cm, p, "brand", () => text(p, brand, PAD, brandAt, brandOpts), () => textBox(p, brand, PAD, brandAt, brandOpts));
    const headAt = at + Math.round(24 * s);
    const headOpts = { px: Math.round(112 * s), weight: 900, color: GREEN.cream, maxW: Math.round(660 * s), lh: 1.15 };
    at = part(cm, p, "head", () => text(p, copy.head, PAD, headAt, headOpts), () => textBox(p, copy.head, PAD, headAt, headOpts));
    const name = pieces(p);
    at = part(cm, p, "name", () => {
      let y = at;
      const nameAt = y + Math.round(18 * s);
      const nameOpts = { px: Math.round(44 * s), weight: 800, color: "#FFFFFF", maxW: topW, lh: 1.3 };
      name.add(() => textBox(p, notice.name, PAD, nameAt, nameOpts));
      y = text(p, notice.name, PAD, nameAt, nameOpts);
      const factAt = y;
      const factOpts = { px: Math.round(32 * s), weight: 500, color: GREEN.light, maxW: topW, lh: 1.35 };
      name.add(() => textBox(p, notice.fact, PAD, factAt, factOpts));
      y = text(p, notice.fact, PAD, factAt, factOpts);
      if (notice.price) {
        const priceAt = y + Math.round(14 * s);
        name.add(() => priceBox(p, notice.price as string, PAD, priceAt, topW, Math.round(72 * s)));
        y = priceLine(p, notice.price, PAD, priceAt, topW, Math.round(72 * s), GREEN.gold);
      }
      return y;
    }, name.box);
    return at;
  };
  const split = Math.max(Math.round(H * 0.5), Math.round(top({ ...pen, draw: false }) + 36));
  const zones = splitZones(split);
  cm.zones.green = zones.green;
  cm.zones.cream = zones.cream;
  if (pen.draw) {
    pen.ctx.fillStyle = GREEN.cream;
    pen.ctx.fillRect(0, 0, W, H);
    pen.ctx.fillStyle = GREEN.deep;
    pen.ctx.fillRect(0, 0, W, split);
  }
  const foot = officeFooter(pen, notice, { color: GREEN.ink, soft: GREEN.soft, rule: "#CFC6AE" });
  const topBottom = top(pen);
  let y = topBottom;
  const docTop = Math.max(split - Math.round(200 * s), topBottom - Math.round(120 * s));
  const docH = part(cm, pen, "doc", () => drawContractDoc(pen, { x: docX, y: docTop, w: docW, deg: 5, seed: 21, stampLines: stampLines(copy), stampForm: formOf(notice) }), () => contractDocBox(docX, docTop, docW, 5, docFace(pen, notice, copy, docW)));
  y = split + Math.round(46 * s);
  const leftW = docX - PAD - 24;
  const message = pieces(pen);
  y = part(cm, pen, "message", () => {
    let at = y;
    for (const line of [copy.line1, copy.line2].filter(Boolean)) {
      const lineAt = at;
      const opts = { px: Math.round(42 * s), weight: 800, color: GREEN.ink, maxW: leftW, lh: 1.4 };
      message.add(() => textBox(pen, line, PAD, lineAt, opts));
      at = text(pen, line, PAD, lineAt, opts);
    }
    const guardAt = at + Math.round(16 * s);
    const opts = { px: Math.round(28 * s), color: GREEN.soft, maxW: leftW, lh: 1.45 };
    message.add(() => textBox(pen, notice.guard, PAD, guardAt, opts));
    return text(pen, notice.guard, PAD, guardAt, opts);
  }, message.box);
  y = Math.max(y, docTop + docH + 30);
  // 전화 줄: 왼쪽 전화(크게), 오른쪽 영업시간(office.json에서 만든 글을 ' · '에서 나눠 줄마다)
  const phonePx = Math.round(68 * s);
  const hours = (notice.hours ?? "").split(" · ").filter(Boolean);
  const hoursPx = 26;
  const hoursH = hours.length * hoursPx * 1.4;
  const rowH = Math.max(phonePx * 1.2, hoursH);
  const rowTop = foot - Math.round(34 * s) - rowH;
  const call = pieces(pen);
  part(cm, pen, "call", () => {
    const phone = notice.mobile ?? notice.phone;
    const phoneTop = rowTop + (rowH - phonePx * 1.2) / 2;
    const phoneOpts = { px: phonePx, weight: 900, color: GREEN.deep, lh: 1.2 };
    call.add(() => textBox(pen, phone, PAD, phoneTop, phoneOpts));
    text(pen, phone, PAD, phoneTop, phoneOpts);
    let at = rowTop + (rowH - hoursH) / 2;
    for (const line of hours) {
      const lineAt = at;
      const opts = { px: hoursPx, weight: 600, color: GREEN.soft, align: "right" as const, maxW: 380, lh: 1.4 };
      call.add(() => textBox(pen, line, W - PAD, lineAt, opts));
      at = text(pen, line, W - PAD, lineAt, opts);
    }
  }, call.box);
  return { bottom: y, limit: rowTop - 24, lockTop: foot };
};

// 명시사항 첫 줄 "상호 · 대표 …"의 앞부분(상호)을 브랜드 자리에 쓴다. 따로 받지 않아 글이 한 곳에서만 온다.
function brandOf(notice: DoneNotice) {
  return String(notice.disclosure[0] ?? "").split(" · ")[0] ?? "";
}

// ── 09 영수증 ──
// 줄 하나: 왼쪽 이름, 오른쪽 값(길면 감아서 오른쪽 맞춤).
function receiptRow(pen: Pen, label: string, value: string, x: number, w: number, y: number, px: number) {
  const labelW = Math.round(px * 3.4);
  const bottom = text(pen, value, x + w, y, { px, weight: 700, color: RECEIPT.ink, align: "right", maxW: w - labelW, lh: 1.35 });
  text(pen, label, x, y, { px, color: RECEIPT.soft, lh: 1.35 });
  return bottom + Math.round(px * 0.25);
}
function dashed(pen: Pen, x: number, w: number, y: number) {
  if (!pen.draw) return;
  const { ctx } = pen;
  ctx.save();
  ctx.strokeStyle = RECEIPT.dash;
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
  ctx.restore();
}
// 막대 무늬(꾸밈, 숫자·글 없음). 씨앗 값으로 늘 같은 무늬.
function barcode(pen: Pen, cx: number, y: number, w: number, h: number) {
  if (!pen.draw) return;
  const random = seededRandom(9);
  const { ctx } = pen;
  ctx.fillStyle = RECEIPT.ink;
  let x = cx - w / 2;
  while (x < cx + w / 2 - 4) {
    const bar = 2 + Math.floor(random() * 3) * 2;
    ctx.fillRect(x, y, bar, h);
    x += bar + 3 + Math.floor(random() * 3) * 2;
  }
}
// 영수증 종이: 아래 끝이 톱니.
function receiptPaper(pen: Pen, x: number, y: number, w: number, bottom: number) {
  if (!pen.draw) return;
  const { ctx } = pen;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = RECEIPT.paper;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, bottom);
  const tooth = 22;
  const count = Math.round(w / tooth);
  const step = w / count;
  for (let i = count; i > 0; i -= 1) {
    ctx.lineTo(x + step * (i - 0.5), bottom + 14);
    ctx.lineTo(x + step * (i - 1), bottom);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
// 부품: 영수증(종이와 안의 글 모두, 한 장) · 도장.
const drawReceipt: Draw = (pen, notice, s, logo, copy, cm) => {
  paintBackground(pen, W, H, RECEIPT.back);
  const foot = officeFooter(pen, notice, { color: "#FFFFFF", soft: "#E3E6EA", rule: "#7B828F" });
  const paperW = Math.round(680 * s);
  const paperX = (W - paperW) / 2;
  const inX = paperX + 50;
  const inW = paperW - 100;
  const paperTop = 56 + pen.dy;
  const paperBottom = foot - 56;
  // 먼저 재고(종이 크기를 정하려고), 그다음 종이 → 글 순서로 그린다.
  const body = (p: Pen) => {
    let y = paperTop + 44;
    const logoH = Math.round(66 * s);
    const logoW = Math.round(logoH * logo.w / logo.h);
    if (p.draw) p.ctx.drawImage(logo.image, logo.x, logo.y, logo.w, logo.h, W / 2 - logoW / 2, y, logoW, logoH);
    y += logoH + 18;
    dashed(p, inX, inW, y + 10);
    y += 34;
    y = spacedText(p, copy.head, W / 2, y, Math.round(46 * s), inW);
    y += 16;
    dashed(p, inX, inW, y);
    y += 26;
    const px = Math.round(32 * s);
    const values = [notice.name, notice.area ?? "", notice.deal ?? "", notice.price ?? DONE_COPY.receipt.hidden, copy.state];
    // 줄 이름과 가격을 끈 때의 값은 구조라 고치지 않는다.
    DONE_COPY.receipt.labels.forEach((label, index) => { y = receiptRow(p, label, values[index], inX, inW, y, px); });
    y += 8;
    dashed(p, inX, inW, y);
    y = text(p, notice.guard, W / 2, y + 22, { px: Math.round(26 * s), color: RECEIPT.soft, align: "center", maxW: inW, lh: 1.45 });
    if (copy.thanks) y = text(p, copy.thanks, W / 2, y + 26, { px: Math.round(32 * s), weight: 700, color: RECEIPT.ink, align: "center", maxW: inW, lh: 1.3 });
    else y += 26;
    y = text(p, notice.mobile ?? notice.phone, W / 2, y + 4, { px: Math.round(54 * s), weight: 900, color: RECEIPT.ink, align: "center", maxW: inW, lh: 1.25 });
    const barH = Math.round(84 * s);
    barcode(p, W / 2, y + 18, Math.round(inW * 0.78), barH);
    y += 18 + barH;
    if (copy.bye) y = text(p, copy.bye, W / 2, y + 8, { px: 24, color: RECEIPT.soft, align: "center", maxW: inW, lh: 1.3 });
    return y + 30;
  };
  const end = body({ ...pen, draw: false });
  const bottom = Math.min(paperBottom, end);
  // 종이(톱니 14px 포함)와 안의 글을 한 부품으로. 글이 종이보다 길면(넘침) 글 끝까지 넣는다.
  part(cm, pen, "receipt", () => { receiptPaper(pen, paperX, paperTop, paperW, bottom); body(pen); }, () => ({ x: paperX, y: paperTop, w: paperW, h: Math.max(bottom + 14, end) - paperTop }));
  const r = Math.round(92 * s);
  // 도장은 종이 아래 오른쪽 모서리에 걸쳐 찍는다(전화번호를 가리지 않게).
  const stampX = paperX + paperW - 34;
  const stampY = bottom - Math.round(r * 0.55);
  const form = formOf(notice);
  if (form === "circle") part(cm, pen, "stamp", () => drawStamp(pen, { cx: stampX, cy: stampY, r, deg: -12, lines: stampLines(copy) }), () => circleBox(stampX, stampY, r));
  else stampPart(cm, pen, { form, cx: stampX, cy: stampY, size: r, lines: stampLines(copy), deg: -12 });
  return { bottom: end, limit: paperBottom, lockTop: foot };
};
// 글자 사이를 띄운 가운데 제목(서류 제목처럼). 다음 y를 돌려준다.
// 칸 폭(maxW)보다 넓으면 글자 사이를 0.45em → 0.1em까지 좁히고, 그래도 넓으면 글자를 줄인다(잘린 제목을 내지 않음).
function spacedText(pen: Pen, value: string, cx: number, y: number, start: number, maxW = Infinity) {
  const { ctx } = pen;
  const chars = [...value];
  let px = start;
  let gap = px * 0.45;
  const measure = () => chars.reduce((sum, ch) => sum + ctx.measureText(ch).width, 0) + gap * (chars.length - 1);
  ctx.font = font(px, 800);
  let total = measure();
  while (total > maxW && gap > px * 0.1) { gap -= px * 0.05; total = measure(); }
  while (total > maxW && px > 24) { px -= 1; gap = px * 0.1; ctx.font = font(px, 800); total = measure(); }
  // 글이므로 text()와 같이 사진 위 차례("over")에 칠한다.
  if (pen.draw && pen.layer !== "under") {
    ctx.fillStyle = RECEIPT.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const paint = inkOf(pen);
    let x = cx - total / 2;
    for (const ch of chars) { paint.fillText.call(ctx, ch, x, y + px * 0.65); x += ctx.measureText(ch).width + gap; }
  }
  pen.minPx = Math.min(pen.minPx, px);
  return y + px * 1.3;
}

// ── 11 도장 ──
// 원 둘레 글: 위쪽은 왼쪽에서 오른쪽으로 시계 방향, 아래쪽은 왼쪽에서 오른쪽으로 읽히게 반시계 방향. 각도가 maxAngle을 넘으면 false.
function arcText(pen: Pen, value: string, cx: number, cy: number, radius: number, px: number, top: boolean, color: string, maxAngle: number) {
  const { ctx } = pen;
  ctx.font = font(px, 800);
  const chars = [...value];
  const gap = px * 0.12;
  const widths = chars.map((ch) => ctx.measureText(ch).width + gap);
  const total = widths.reduce((a, b) => a + b, 0) / radius;
  if (total > maxAngle) return false;
  if (!pen.draw) return true;
  ctx.save();
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let run = 0;
  chars.forEach((ch, index) => {
    const mid = (run + widths[index] / 2) / radius;
    const a = top ? -Math.PI / 2 - total / 2 + mid : Math.PI / 2 + total / 2 - mid;
    ctx.save();
    ctx.translate(cx + radius * Math.cos(a), cy + radius * Math.sin(a));
    ctx.rotate(top ? a + Math.PI / 2 : a - Math.PI / 2);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    run += widths[index];
  });
  ctx.restore();
  return true;
}
// 큰 도장 테두리와 가운데 글: 바깥 굵은 원(r) · 가는 원(0.93r) · 둘레 글 자리(0.72 ~ 0.88r) · 안쪽 가는 원(0.66r) · 도장 글(처음 "계약 / 완료").
// 도장 글이 안쪽 원(지름 1.32r)의 85%보다 넓으면 들 때까지 줄인다.
function bigStamp(pen: Pen, cx: number, cy: number, r: number, lines: string[]) {
  const { ctx } = pen;
  ctx.strokeStyle = RED;
  const thick = Math.max(4, r * 0.05);
  ctx.lineWidth = thick;
  ctx.beginPath(); ctx.arc(cx, cy, r - thick / 2, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = Math.max(2, r * 0.012);
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.93, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.66, 0, Math.PI * 2); ctx.stroke();
  let px = Math.round(r * 0.42);
  ctx.font = font(px, 900);
  const widest = () => Math.max(0, ...lines.map((line) => ctx.measureText(line).width));
  while (px > 24 && widest() > r * 1.32 * 0.85) { px -= 2; ctx.font = font(px, 900); }
  ctx.fillStyle = RED;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lh = px * 1.1;
  lines.forEach((line, index) => ctx.fillText(line, cx, cy + (index - (lines.length - 1) / 2) * lh));
}
// 부품: 상호 줄(상호 + 가는 줄) · 큰 도장(둘레 단지 이름·면적, 이름이 둘레에 안 들어가면 도장 위 한 줄도) · (가격 →) 안내 글(한 줄 + 보호 문장) · 상담 전화.
const drawStampShape: Draw = (pen, notice, s, _logo, copy, cm) => {
  paintBackground(pen, W, H, STAMP_PAPER);
  const foot = officeFooter(pen, notice, { rule: "#D9D0BE" });
  let y = 60 + pen.dy;
  const brandAt = y;
  const brand = brandOf(notice);
  const brandOpts = { px: 28, weight: 700, color: C.soft, lh: 1.3 };
  let brandBottom = brandAt;
  y = part(cm, pen, "brand", () => {
    brandBottom = text(pen, brand, PAD, brandAt, brandOpts);
    hline(pen, brandBottom + 14, "#D9D0BE", 2);
    return brandBottom;
  }, () => union(textBox(pen, brand, PAD, brandAt, brandOpts), { x: PAD, y: brandBottom + 13, w: MAXW, h: 2 }));
  // 큰 도장: 바깥 원 둘레 위에 단지 이름, 아래에 면적·거래, 가운데 "계약 / 완료". 단지 이름이 둘레에 안 들어가면 도장 위에 한 줄로 쓴다.
  const r = Math.round(300 * s);
  const cx = W / 2;
  let cy = y + 40 + r;
  const ring = Math.round(r * 0.8);
  const namePx = Math.round(46 * s);
  let nameOnArc = true;
  for (let px = namePx; px >= 32; px -= 2) {
    nameOnArc = arcText({ ...pen, draw: false }, notice.name, cx, cy, ring, px, true, RED, Math.PI * 0.95);
    if (nameOnArc) break;
  }
  let nameBox: PaperBox | null = null;
  part(cm, pen, "seal", () => {
    if (!nameOnArc) {
      const nameAt = y + 40;
      const nameOpts = { px: Math.round(44 * s), weight: 800, color: RED, align: "center" as const, lh: 1.3 };
      if (!pen.draw) nameBox = textBox(pen, notice.name, cx, nameAt, nameOpts);
      y = text(pen, notice.name, cx, nameAt, nameOpts);
      cy = y + 20 + r;
    }
    const deg = -8;
    if (pen.draw) {
      const { ctx } = pen;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((deg * Math.PI) / 180);
      ctx.translate(-cx, -cy);
      ctx.globalAlpha = 0.92;
      bigStamp(pen, cx, cy, r, stampLines(copy));
      if (nameOnArc) {
        for (let px = namePx; px >= 32; px -= 2) if (arcText({ ...pen, draw: false }, notice.name, cx, cy, ring, px, true, RED, Math.PI * 0.95)) { arcText(pen, notice.name, cx, cy, ring, px, true, RED, Math.PI * 0.95); break; }
      }
      arcText(pen, notice.fact, cx, cy, ring, Math.round(36 * s), false, RED, Math.PI * 0.9);
      ctx.restore();
    }
    pen.minPx = Math.min(pen.minPx, 32);
  }, () => union(nameBox, circleBox(cx, cy, r)));
  y = cy + r + Math.round(44 * s);
  const message = pieces(pen);
  y = part(cm, pen, "message", () => {
    let at = y;
    if (notice.price) {
      const priceAt = at;
      message.add(() => priceBox(pen, notice.price as string, cx, priceAt, MAXW, Math.round(76 * s), "center"));
      at = priceLine(pen, notice.price, cx, priceAt, MAXW, Math.round(76 * s), C.navy, "center");
    }
    if (copy.line1) {
      const lineAt = at + Math.round(10 * s);
      const opts = { px: Math.round(40 * s), weight: 700, align: "center" as const, lh: 1.4 };
      message.add(() => textBox(pen, copy.line1, cx, lineAt, opts));
      at = text(pen, copy.line1, cx, lineAt, opts);
    }
    const guardAt = at + Math.round(10 * s);
    const opts = { px: Math.round(28 * s), color: C.soft, align: "center" as const, lh: 1.45 };
    message.add(() => textBox(pen, notice.guard, cx, guardAt, opts));
    return text(pen, notice.guard, cx, guardAt, opts);
  }, message.box);
  const phonePx = Math.round(68 * s);
  const phoneTop = foot - Math.round(30 * s) - phonePx * 1.2;
  const phone = notice.mobile ?? notice.phone;
  const phoneOpts = { px: phonePx, weight: 900, color: C.navy, align: "center" as const, lh: 1.2 };
  part(cm, pen, "call", () => text(pen, phone, cx, phoneTop, phoneOpts), () => textBox(pen, phone, cx, phoneTop, phoneOpts));
  return { bottom: y, limit: phoneTop - 16, lockTop: foot };
};

// ── 도장 꼴(13위 PR 6) ──
// 고른 꼴(prepareDoneShape가 채움). 없으면 동그라미(지금 그림).
const formOf = (notice: DoneNotice): StampForm => notice.stampForm ?? "circle";
// 계약서 그림 도장이 네모·타원일 때 그 얼굴 크기(겉 네모 재기용). 동그라미는 undefined(지금 계산 그대로).
function docFace(pen: Pen, notice: DoneNotice, copy: DoneCopy, docW: number) {
  const form = formOf(notice);
  if (form === "circle") return undefined;
  const face = stampFace(pen, { form, cx: 0, cy: 0, size: (75 * docW) / 420, lines: stampLines(copy) });
  return { w: face.w, h: face.h };
}
function stampPart(cm: Composer, pen: Pen, spec: StampSpec) {
  part(cm, pen, "stamp", () => drawStampForm(pen, spec), () => stampFormBox(pen, spec));
}
// 꼴마다 얼굴 높이가 h쯤 되는 size(동그라미는 반지름, 네모 높이 = 글자 1.7배, 타원 높이 = 글자 2.1배, 글자 = size의 절반).
const stampSize = (form: StampForm, h: number) => Math.round(form === "circle" ? h / 2 : form === "rect" ? h / 0.85 : h / 1.05);
// 새 모양 도장: 꼴·크기·글을 정하고 (가운데 x, y)에 둔다. right가 있으면 얼굴 오른쪽 끝을 그 x에 맞춘다.
// maxW: 얼굴 폭 상한(네모·타원은 글이 길면 넓어져 옆 글을 덮으므로 크기를 그만큼 줄임).
function newStamp(pen: Pen, notice: DoneNotice, copy: DoneCopy, h: number, at: { cx?: number; right?: number; cy: number; maxW?: number }, look: Partial<StampSpec> = {}): StampSpec {
  const form = formOf(notice);
  let base: StampSpec = { form, cx: 0, cy: at.cy, size: stampSize(form, h), lines: stampWords(copy), deg: -10, ...look };
  let face = stampFace(pen, base);
  if (at.maxW !== undefined && face.w > at.maxW) {
    base = { ...base, size: Math.floor((base.size * at.maxW) / face.w) };
    face = stampFace(pen, base);
  }
  return { ...base, cx: at.right !== undefined ? at.right - face.w / 2 : (at.cx ?? 0) };
}

// 글 줄 여러 개를 위에서부터 차례로 쓴다(새 모양 다섯이 씀). price면 priceLine()으로(칸에 맞춰 줄임). 재기만 하는 차례에는 box에 겉 네모를 모은다.
type Row = { value: string; gap?: number; px: number; weight?: number; color: string; lh?: number; price?: boolean };
function column(pen: Pen, rows: Row[], x: number, y: number, maxW: number, align: CanvasTextAlign = "left", box?: ReturnType<typeof pieces>) {
  let at = y;
  for (const row of rows) {
    const top = at + (row.gap ?? 0);
    if (row.price) {
      box?.add(() => priceBox(pen, row.value, x, top, maxW, row.px, align));
      at = priceLine(pen, row.value, x, top, maxW, row.px, row.color, align);
      continue;
    }
    const opts = { px: row.px, weight: row.weight ?? 400, color: row.color, maxW, align, lh: row.lh ?? 1.35 };
    box?.add(() => textBox(pen, row.value, x, top, opts));
    at = text(pen, row.value, x, top, opts);
  }
  return at;
}
// 빈 글(빼도 되는 칸을 비운 것) 줄은 뺀다.
const filled = (rows: (Row | false | null | undefined)[]) => rows.filter((row): row is Row => Boolean(row && row.value));
// 사진 위 차례("over")에서만 글에 그림자를 준다. 사진이 없으면 그림자 없이 그려 그림이 시안 그대로다.
function shadowed<T>(pen: Pen, fn: () => T): T {
  if (pen.layer !== "over") return fn();
  const { ctx } = pen;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 2;
  try { return fn(); } finally { ctx.restore(); }
}
const phoneOf = (notice: DoneNotice) => notice.mobile ?? notice.phone;
type NameLook = { name: string; fact: string; price: string; namePx: number; factPx: number; pricePx: number };
const nameRows = (notice: DoneNotice, s: number, look: NameLook): Row[] => filled([
  { value: notice.name, px: Math.round(look.namePx * s), weight: 900, color: look.name, lh: 1.18 },
  { value: notice.fact, gap: Math.round(4 * s), px: Math.round(look.factPx * s), weight: 600, color: look.fact },
  notice.price ? { value: notice.price, gap: Math.round(14 * s), px: Math.round(look.pricePx * s), color: look.price, price: true } : null,
]);

// ── 사진 배경 ──
// 바탕: 하늘색 그라데이션 + 아파트 실루엣(사진을 넣지 않아도 그림이 됨) + 아래로 갈수록 어두운 덧칠. 아래 진한 띠에 전화·도장.
// 첫 사진은 처음에 가운데를 잘라 띠 위 칸을 꼭 채운다(fillBottom). 사진은 글 아래에 오므로 흰 글은 사진이 있을 때만 그림자를 준다.
// 부품: 도장(띠 오른쪽) · 단지 이름·면적(·가격) · 안내 글(한 줄 + 보호 문장) · 상담 전화(띠 왼쪽).
const PHOTO = { sky1: "#A7C4D6", sky2: "#4F7690", sky3: "#2F4A5E", city: "#22384A", lit: "rgba(244, 213, 141, 0.85)", band: "#17222D", gold: "#F2C14E", light: "#DCE6EE", rule: "#3A4A58" };
function skyline(pen: Pen, bottom: number) {
  if (!pen.draw) return;
  const { ctx } = pen;
  const random = seededRandom(31);
  let x = -20;
  while (x < W) {
    const w = 110 + Math.floor(random() * 70);
    const h = 260 + Math.floor(random() * 260);
    ctx.fillStyle = PHOTO.city;
    ctx.fillRect(x, bottom - h, w - 8, h);
    ctx.fillStyle = PHOTO.lit;
    for (let wy = bottom - h + 24; wy < bottom - 30; wy += 34) {
      for (let wx = x + 14; wx < x + w - 30; wx += 26) if (random() < 0.32) ctx.fillRect(wx, wy, 12, 16);
    }
    x += w;
  }
}
const drawPhotoShape: Draw = (pen, notice, s, _logo, copy, cm) => {
  const footTop = H - 40 - measureOfficeFooter(pen, notice.disclosure, MAXW) - 22;
  const phonePx = Math.round(64 * s);
  const stampH = Math.round(112 * s);
  const rowH = Math.max(phonePx * 1.2, stampH);
  const bandTop = footTop - Math.round(32 * s) * 2 - rowH;
  if (pen.draw) {
    const { ctx } = pen;
    const sky = ctx.createLinearGradient(0, 0, 0, bandTop);
    sky.addColorStop(0, PHOTO.sky1);
    sky.addColorStop(0.6, PHOTO.sky2);
    sky.addColorStop(1, PHOTO.sky3);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, bandTop);
    ctx.fillStyle = "rgba(255, 244, 214, 0.55)";
    ctx.beginPath();
    ctx.arc(W - 230, 230, 90, 0, Math.PI * 2);
    ctx.fill();
    skyline(pen, bandTop);
    const shade = ctx.createLinearGradient(0, bandTop - 560, 0, bandTop);
    shade.addColorStop(0, "rgba(15, 24, 33, 0)");
    shade.addColorStop(1, "rgba(15, 24, 33, 0.82)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, bandTop - 560, W, 560);
    ctx.fillStyle = PHOTO.band;
    ctx.fillRect(0, bandTop, W, H - bandTop);
  }
  const foot = officeFooter(pen, notice, { color: "#FFFFFF", soft: PHOTO.light, rule: PHOTO.rule });
  // 글 덩이는 띠 위에 아래를 맞춘다(먼저 재고 그 높이만큼 올림). 칸이 모자라면 위 끝(300)에서 멈추고 넘침으로 알려 글자를 줄인다.
  const names = nameRows(notice, s, { name: "#FFFFFF", fact: PHOTO.light, price: PHOTO.gold, namePx: 92, factPx: 40, pricePx: 72 });
  const lines = filled([
    { value: copy.line1, gap: Math.round(22 * s), px: Math.round(40 * s), weight: 700, color: "#FFFFFF", lh: 1.4 },
    { value: notice.guard, gap: Math.round(12 * s), px: Math.round(28 * s), color: PHOTO.light, lh: 1.45 },
  ]);
  const probe = { ...pen, draw: false };
  const blockH = column(probe, lines, PAD, column(probe, names, PAD, 0, MAXW), MAXW);
  const top = Math.max(300, bandTop - Math.round(44 * s) - blockH);
  const name = pieces(pen);
  const nameEnd = part(cm, pen, "name", () => shadowed(pen, () => column(pen, names, PAD, top, MAXW, "left", name)), name.box);
  const message = pieces(pen);
  const y = part(cm, pen, "message", () => shadowed(pen, () => column(pen, lines, PAD, nameEnd, MAXW, "left", message)), message.box);
  const rowTop = bandTop + Math.round(32 * s);
  const phone = phoneOf(notice);
  const phoneTop = rowTop + (rowH - phonePx * 1.2) / 2;
  const phoneOpts = { px: phonePx, weight: 900, color: "#FFFFFF", lh: 1.2 };
  part(cm, pen, "call", () => shadowed(pen, () => text(pen, phone, PAD, phoneTop, phoneOpts)), () => textBox(pen, phone, PAD, phoneTop, phoneOpts));
  stampPart(cm, pen, newStamp(pen, notice, copy, stampH, { right: W - PAD, cy: rowTop + rowH / 2 }, { color: "#FFFFFF", deg: -8, alpha: 0.95, fill: "" }));
  return { bottom: y, limit: bandTop - 20, lockTop: foot, fillBottom: bandTop };
};

// ── SOLD 타원 ──
// 크림 종이 + 가는 두 겹 테두리. 가운데 큰 빨강 도장(처음 타원 'SOLD'), 그 아래 가운데 맞춤 글.
// 부품: 상호 줄 · 도장 · 단지 이름·면적(·가격) · 안내 글(한 줄 + 보호 문장) · 상담 전화.
const SOLD_PAPER = "#F7F3EA";
const drawSold: Draw = (pen, notice, s, _logo, copy, cm) => {
  paintBackground(pen, W, H, SOLD_PAPER);
  const foot = officeFooter(pen, notice, { rule: "#D9D0BE" });
  if (pen.draw) {
    const { ctx } = pen;
    ctx.strokeStyle = "#C9BFA8";
    ctx.lineWidth = 3;
    ctx.strokeRect(36, 36, W - 72, foot - 60);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(48, 48, W - 96, foot - 84);
  }
  const cx = W / 2;
  let y = 76 + pen.dy;
  const brandAt = y;
  const brand = brandOf(notice);
  const brandOpts = { px: 28, weight: 700, color: C.soft, align: "center" as const, lh: 1.3 };
  y = part(cm, pen, "brand", () => text(pen, brand, cx, brandAt, brandOpts), () => textBox(pen, brand, cx, brandAt, brandOpts));
  const stampH = Math.round(280 * s);
  const stampY = y + Math.round(64 * s) + stampH / 2;
  stampPart(cm, pen, newStamp(pen, notice, copy, stampH, { cx, cy: stampY }, { color: RED, deg: -8, alpha: 0.92 }));
  y = stampY + stampH / 2 + Math.round(72 * s);
  const name = pieces(pen);
  const nameAt = y;
  y = part(cm, pen, "name", () => column(pen, nameRows(notice, s, { name: C.navy, fact: C.soft, price: RED, namePx: 76, factPx: 40, pricePx: 80 }), cx, nameAt, MAXW, "center", name), name.box);
  const message = pieces(pen);
  const messageAt = y;
  y = part(cm, pen, "message", () => column(pen, filled([
    { value: copy.line1, gap: Math.round(28 * s), px: Math.round(44 * s), weight: 700, color: C.ink, lh: 1.4 },
    { value: notice.guard, gap: Math.round(12 * s), px: Math.round(28 * s), color: C.soft, lh: 1.45 },
  ]), cx, messageAt, MAXW, "center", message), message.box);
  const phonePx = Math.round(68 * s);
  const phoneTop = foot - Math.round(56 * s) - phonePx * 1.2;
  const phone = phoneOf(notice);
  const phoneOpts = { px: phonePx, weight: 900, color: C.navy, align: "center" as const, lh: 1.2 };
  part(cm, pen, "call", () => text(pen, phone, cx, phoneTop, phoneOpts), () => textBox(pen, phone, cx, phoneTop, phoneOpts));
  return { bottom: y, limit: phoneTop - 16, lockTop: foot };
};

// ── 축하 리본 ──
// 크림 바탕 + 색종이 조각. 위에 빨강 리본 띠(접힌 꼬리)와 흰 리본 글, 가운데 단지 이름·면적·가격과 안내 글, 아래 전화 왼쪽·도장 오른쪽.
// 부품: 리본 · 단지 이름·면적(·가격) · 안내 글 · 도장 · 상담 전화.
const RIBBON = { paper: "#FFF8EC", red: "#C8102E", dark: "#8E0B20", bits: ["#E4572E", "#F2C14E", "#4C9F70", "#3B6EA5", "#D96C9F"] };
// 색종이 조각: 글이 오는 가운데(양옆 170px 안쪽)는 피하고 양옆 띠에만 뿌린다.
function confetti(pen: Pen, bottom: number) {
  if (!pen.draw) return;
  const { ctx } = pen;
  const random = seededRandom(41);
  for (let i = 0; i < 56; i += 1) {
    const side = random() < 0.5 ? 24 : W - 170;
    const x = side + random() * 146;
    const y = 24 + random() * (bottom - 48);
    const deg = random() * 180;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = RIBBON.bits[i % RIBBON.bits.length];
    ctx.translate(x, y);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.fillRect(-6, -10, 12, 20);
    ctx.restore();
  }
}
// 리본 띠: 양 끝 뒤로 접힌 꼬리(제비 꼬리) + 띠 + 위아래 흰 가는 줄. 돌려주는 값은 꼬리가 띠 아래로 내려온 길이.
function ribbonBand(pen: Pen, top: number, h: number) {
  const drop = Math.round(h * 0.22);
  if (!pen.draw) return drop;
  const { ctx } = pen;
  const left = PAD - 24;
  const right = W - PAD + 24;
  ctx.fillStyle = RIBBON.dark;
  for (const side of [-1, 1]) {
    const edge = side < 0 ? left : right;
    const out = side < 0 ? 24 : W - 24;
    const notch = out - side * 26;
    ctx.beginPath();
    ctx.moveTo(edge, top + drop);
    ctx.lineTo(out, top + drop);
    ctx.lineTo(notch, top + drop + h / 2);
    ctx.lineTo(out, top + drop + h);
    ctx.lineTo(edge, top + drop + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = RIBBON.red;
  ctx.fillRect(left, top, right - left, h);
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  ctx.fillRect(left, top + 10, right - left, 3);
  ctx.fillRect(left, top + h - 13, right - left, 3);
  return drop;
}
const drawRibbon: Draw = (pen, notice, s, _logo, copy, cm) => {
  paintBackground(pen, W, H, RIBBON.paper);
  const footTop = H - 40 - measureOfficeFooter(pen, notice.disclosure, MAXW) - 22;
  confetti(pen, footTop - 40);
  const foot = officeFooter(pen, notice, { rule: "#E3D6BC" });
  const cx = W / 2;
  const ribbonTop = 96 + pen.dy;
  const ribbonH = Math.round(150 * s);
  const drop = Math.round(ribbonH * 0.22);
  const headW = W - PAD * 2 - 80;
  const headPx = fitPx(pen, copy.head, headW, Math.round(72 * s), Math.round(44 * s));
  const headOpts = { px: headPx, weight: 900, color: "#FFFFFF", align: "center" as const, maxW: headW, lh: 1.2 };
  const headTop = ribbonTop + (ribbonH - headPx * 1.2) / 2;
  part(cm, pen, "ribbon", () => { ribbonBand(pen, ribbonTop, ribbonH); text(pen, copy.head, cx, headTop, headOpts); }, () => union({ x: 24, y: ribbonTop, w: W - 48, h: ribbonH + drop }, textBox(pen, copy.head, cx, headTop, headOpts)));
  let y = ribbonTop + ribbonH + drop + Math.round(80 * s);
  const name = pieces(pen);
  const nameAt = y;
  y = part(cm, pen, "name", () => column(pen, nameRows(notice, s, { name: C.navy, fact: C.soft, price: RIBBON.red, namePx: 88, factPx: 40, pricePx: 84 }), cx, nameAt, MAXW, "center", name), name.box);
  const message = pieces(pen);
  const messageAt = y;
  y = part(cm, pen, "message", () => column(pen, filled([
    { value: copy.line1, gap: Math.round(36 * s), px: Math.round(46 * s), weight: 700, color: C.ink, lh: 1.4 },
    { value: notice.guard, gap: Math.round(12 * s), px: Math.round(28 * s), color: C.soft, lh: 1.45 },
  ]), cx, messageAt, MAXW, "center", message), message.box);
  const phonePx = Math.round(68 * s);
  const stampH = Math.round(180 * s);
  const rowH = Math.max(phonePx * 1.2, stampH);
  const rowTop = foot - Math.round(40 * s) - rowH;
  const phone = phoneOf(notice);
  pen.ctx.font = font(phonePx, 900);
  const phoneW = pen.ctx.measureText(phone).width;
  stampPart(cm, pen, newStamp(pen, notice, copy, stampH, { right: W - PAD, cy: rowTop + rowH / 2, maxW: W - PAD * 2 - phoneW - 56 }, { color: RIBBON.red, deg: -12 }));
  const phoneTop = rowTop + (rowH - phonePx * 1.2) / 2;
  const phoneOpts = { px: phonePx, weight: 900, color: C.navy, lh: 1.2 };
  part(cm, pen, "call", () => text(pen, phone, PAD, phoneTop, phoneOpts), () => textBox(pen, phone, PAD, phoneTop, phoneOpts));
  return { bottom: y, limit: rowTop - 20, lockTop: foot };
};

// ── 손글씨 메모지 ──
// 책상 바탕 위 줄 메모지(위에 테이프). 메모지 안에 파랑 잉크 글(제목·단지 이름·면적·가격·한 줄 글 둘·보호 문장), 글 아래 오른쪽에 도장. 전화는 메모지 밖.
// 부품: 메모지(종이와 글이 한 장) · 도장 · 상담 전화.
const MEMO = { desk: "#E8E1D3", ink: "#1F3A93", soft: "#4A5B9A", guard: "#5A6070" };
const withGap = (rows: Row[], gap: number) => rows.map((row, index) => (index === 0 ? { ...row, gap } : row));
const drawMemo: Draw = (pen, notice, s, _logo, copy, cm) => {
  paintBackground(pen, W, H, MEMO.desk);
  const foot = officeFooter(pen, notice, { rule: "#CDBF9F" });
  const paperX = 104;
  const paperW = W - paperX * 2;
  const paperTop = 92 + pen.dy;
  const inX = paperX + 150;
  const inW = paperW - 150 - 56;
  const rows = filled([
    { value: copy.head, px: Math.round(80 * s), weight: 900, color: MEMO.ink, lh: 1.3 },
    ...withGap(nameRows(notice, s, { name: MEMO.ink, fact: MEMO.soft, price: RED, namePx: 56, factPx: 36, pricePx: 66 }), Math.round(30 * s)),
    { value: copy.line1, gap: Math.round(30 * s), px: Math.round(44 * s), weight: 600, color: MEMO.ink, lh: 1.45 },
    { value: copy.line2, gap: copy.line1 ? 0 : Math.round(30 * s), px: Math.round(44 * s), weight: 600, color: MEMO.ink, lh: 1.45 },
    { value: notice.guard, gap: Math.round(16 * s), px: Math.round(26 * s), color: MEMO.guard, lh: 1.45 },
  ]);
  const textTop = paperTop + Math.round(70 * s);
  const textEnd = column({ ...pen, draw: false }, rows, inX, textTop, inW);
  const stampH = Math.round(150 * s);
  const paperBottom = textEnd + Math.round(30 * s) + stampH + Math.round(36 * s);
  const sheet = { x: paperX, y: paperTop, w: paperW, h: paperBottom - paperTop };
  const memo = pieces(pen);
  part(cm, pen, "memo", () => {
    memo.add(() => ({ x: paperX, y: paperTop - 24, w: paperW, h: paperBottom - paperTop + 24 }));
    pinnedSheet(pen, sheet, PAPER_COLORS.lined);
    fillLined(pen, sheet);
    drawTape(pen, { cx: W / 2, cy: paperTop, w: 200, h: 48, deg: -3 });
    return column(pen, rows, inX, textTop, inW, "left", memo);
  }, memo.box);
  stampPart(cm, pen, newStamp(pen, notice, copy, stampH, { right: paperX + paperW - 56, cy: paperBottom - Math.round(36 * s) - stampH / 2 }, { color: RED, deg: -10 }));
  const phonePx = Math.round(68 * s);
  const phoneTop = foot - Math.round(40 * s) - phonePx * 1.2;
  const phone = phoneOf(notice);
  const phoneOpts = { px: phonePx, weight: 900, color: C.navy, align: "center" as const, lh: 1.2 };
  part(cm, pen, "call", () => text(pen, phone, W / 2, phoneTop, phoneOpts), () => textBox(pen, phone, W / 2, phoneTop, phoneOpts));
  return { bottom: paperBottom, limit: phoneTop - 24, lockTop: foot };
};

// ── 코르크판 메모 ──
// 코르크판 위 핀 꽂은 흰 카드(빨강 제목·단지 이름·면적·가격·보호 문장, 오른쪽 위 모서리에 도장), 그 아래 오른쪽에 테이프 붙인 노란 쪽지(한 줄 글 둘).
// 전화는 아래 흰 이름표 안. 사무소 명시사항은 크림색 아래 칸.
// 부품: 흰 카드 · 메모 쪽지(두 줄을 다 비우면 없음) · 도장 · 상담 전화.
const CORK = { cream: "#F5EFE0", card: "#FFFFFF", note: "#FFE58A", noteInk: "#3A2E10" };
// 그림자 진 종이 한 장(메모지·카드·쪽지·이름표).
function pinnedSheet(pen: Pen, box: { x: number; y: number; w: number; h: number }, color: string) {
  if (!pen.draw) return;
  const { ctx } = pen;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = color;
  ctx.fillRect(box.x, box.y, box.w, box.h);
  ctx.restore();
}
const drawCork: Draw = (pen, notice, s, _logo, copy, cm) => {
  const footTop = H - 40 - measureOfficeFooter(pen, notice.disclosure, MAXW) - 22;
  if (pen.draw) {
    fillCork(pen, { x: 0, y: 0, w: W, h: footTop - 20 }, { seed: 5 });
    pen.ctx.fillStyle = CORK.cream;
    pen.ctx.fillRect(0, footTop - 20, W, H - footTop + 20);
  }
  const foot = officeFooter(pen, notice, { rule: "#D9CDB0" });
  const cardX = 92;
  const cardW = Math.round(700 * s);
  const cardTop = 92 + pen.dy;
  const inX = cardX + 48;
  const inW = cardW - 96;
  const headPx = fitPx(pen, copy.head, inW, Math.round(100 * s), Math.round(56 * s));
  const rows = filled([
    { value: copy.head, px: headPx, weight: 900, color: RED, lh: 1.2 },
    ...withGap(nameRows(notice, s, { name: C.navy, fact: C.soft, price: RED, namePx: 58, factPx: 36, pricePx: 66 }), Math.round(26 * s)),
    { value: notice.guard, gap: Math.round(20 * s), px: Math.round(26 * s), color: C.soft, lh: 1.45 },
  ]);
  const textTop = cardTop + Math.round(64 * s);
  const cardBottom = column({ ...pen, draw: false }, rows, inX, textTop, inW) + Math.round(44 * s);
  const card = pieces(pen);
  part(cm, pen, "card", () => {
    card.add(() => ({ x: cardX, y: cardTop - 18, w: cardW, h: cardBottom - cardTop + 18 }));
    pinnedSheet(pen, { x: cardX, y: cardTop, w: cardW, h: cardBottom - cardTop }, CORK.card);
    drawPin(pen, { x: cardX + cardW / 2, y: cardTop + 6 });
    return column(pen, rows, inX, textTop, inW, "left", card);
  }, card.box);
  const notes = filled([
    { value: copy.line1, px: Math.round(38 * s), weight: 700, color: CORK.noteInk, lh: 1.45 },
    { value: copy.line2, px: Math.round(38 * s), weight: 700, color: CORK.noteInk, lh: 1.45 },
  ]);
  let y = cardBottom;
  if (notes.length > 0) {
    const noteW = Math.round(470 * s);
    const noteX = W - PAD - noteW;
    const noteTop = cardBottom + Math.round(70 * s);
    const noteIn = noteW - 64;
    const textAt = noteTop + Math.round(44 * s);
    const noteEnd = column({ ...pen, draw: false }, notes, noteX + 32, textAt, noteIn) + Math.round(36 * s);
    const note = pieces(pen);
    part(cm, pen, "note", () => {
      note.add(() => ({ x: noteX, y: noteTop - 22, w: noteW, h: noteEnd - noteTop + 22 }));
      pinnedSheet(pen, { x: noteX, y: noteTop, w: noteW, h: noteEnd - noteTop }, CORK.note);
      drawTape(pen, { cx: noteX + noteW / 2, cy: noteTop, w: 150, h: 44, deg: 4 });
      return column(pen, notes, noteX + 32, textAt, noteIn, "left", note);
    }, note.box);
    y = noteEnd;
  }
  const stampH = Math.round(180 * s);
  stampPart(cm, pen, newStamp(pen, notice, copy, stampH, { cx: cardX + cardW - 24, cy: cardTop + Math.round(36 * s), maxW: Math.round(280 * s) }, { color: RED, deg: -14 }));
  const phonePx = Math.round(60 * s);
  const phone = phoneOf(notice);
  const tagH = Math.round(phonePx * 1.2 + 40 * s);
  const tagTop = footTop - 20 - Math.round(36 * s) - tagH;
  const phoneOpts = { px: phonePx, weight: 900, color: C.navy, lh: 1.2 };
  const phoneAt = tagTop + (tagH - phonePx * 1.2) / 2;
  part(cm, pen, "call", () => {
    pen.ctx.font = font(phonePx, 900);
    pinnedSheet(pen, { x: PAD, y: tagTop, w: pen.ctx.measureText(phone).width + 72, h: tagH }, CORK.card);
    return text(pen, phone, PAD + 36, phoneAt, phoneOpts);
  }, () => ({ x: PAD, y: tagTop, w: textBox(pen, phone, PAD + 36, phoneAt, phoneOpts).w + 72, h: tagH }));
  return { bottom: y, limit: tagTop - 24, lockTop: foot };
};

// ── 이번 달 모음(13위 PR 6b, 2026-11-30 사용자 답 "모양 11번째로 이대로 (추천)"·"6건 (추천)") ──
// 크림 바탕 위에 상호 줄·큰 제목·한 줄 글(왼쪽)과 큰 도장(오른쪽 위), 그 아래 거래 목록(줄마다 작은 '완료' 동그라미 + 단지 이름 + 면적·거래 종류, 점선 구분),
// 아래 짙은 초록 띠에 금색 전화·보호 문장·사무소 명시사항. 가격·날짜·달 숫자는 없다(notice.items는 promo-paper.mjs buildDoneMonthNotice()가 검사한 줄).
// 줄 높이·글자는 건수로 정한다(3건 이하 150·56px, 4건 128·50px, 5 ~ 6건 104·44px). 긴 이름은 32px까지 줄이고, 그래도 길면 두 줄로 감아 그 줄만 길어진다.
// 부품: 머리(상호 줄·큰 제목·한 줄 글) · 거래 목록 · 도장 · 전화·안내 글. 앞 셋은 크림색 칸, 전화·안내 글은 초록 띠 칸 안에서만 움직인다.
const MONTH = { rule: "#C9C1AE", band: GREEN.deep, bandRule: "#3C6B54", mini: RED };
function monthLook(count: number) {
  if (count <= 3) return { row: 150, name: 56, fact: 36 };
  if (count === 4) return { row: 128, name: 50, fact: 34 };
  return { row: 104, name: 44, fact: 30 };
}
const drawMonth: Draw = (pen, notice, s, _logo, copy, cm) => {
  const items = notice.items && notice.items.length > 0 ? notice.items : [{ name: notice.name, fact: notice.fact }];
  const footTop = H - 40 - measureOfficeFooter(pen, notice.disclosure, MAXW) - 22;
  // 띠 안(아래에서 위로): 보호 문장 → 전화. 띠 위 끝은 전화 위 36px.
  const guardOpts = { px: 28, color: GREEN.light, lh: 1.45 };
  const guardH = text({ ...pen, draw: false }, notice.guard, PAD, 0, guardOpts);
  const guardTop = footTop - 26 - guardH;
  const phonePx = 64;
  const phoneTop = guardTop - 10 - phonePx * 1.2;
  const bandTop = Math.round(phoneTop - 36);
  if (pen.draw) {
    paintBackground(pen, W, H, GREEN.cream);
    pen.ctx.fillStyle = MONTH.band;
    pen.ctx.fillRect(0, bandTop, W, H - bandTop);
  }
  const foot = officeFooter(pen, notice, { color: "#FFFFFF", soft: GREEN.light, rule: MONTH.bandRule });
  cm.zones.cream = paperZone("cream", PAPER_EDIT_RULES.margin, bandTop - PAPER_EDIT_RULES.lockGap);
  cm.zones.green = paperZone("green", bandTop + PAPER_EDIT_RULES.lockGap, H - PAPER_EDIT_RULES.margin);
  // 큰 도장(오른쪽 위). 머리 글은 도장 왼쪽 폭까지만 쓴다.
  const top = 64 + pen.dy;
  const stampH = Math.round(210 * s);
  const stamp = newStamp(pen, notice, copy, stampH, { right: W - PAD, cy: top + stampH / 2, maxW: Math.round(300 * s) }, { color: RED, deg: -12 });
  const headW = MAXW - stampFace(pen, stamp).w - 32;
  const headPx = fitPx(pen, copy.head, headW, Math.round(88 * s), Math.round(56 * s));
  const heads = filled([
    { value: brandOf(notice), px: 28, weight: 700, color: GREEN.soft, lh: 1.3 },
    { value: copy.head, gap: Math.round(14 * s), px: headPx, weight: 900, color: GREEN.deep, lh: 1.2 },
    { value: copy.line1, gap: Math.round(14 * s), px: Math.round(36 * s), color: GREEN.soft, lh: 1.4 },
  ]);
  const head = pieces(pen);
  const headEnd = part(cm, pen, "head", () => column(pen, heads, PAD, top, headW, "left", head), head.box);
  stampPart(cm, pen, stamp);
  // 거래 목록: 맨 위 굵은 줄 + 줄마다 점선.
  const look = monthLook(items.length);
  const rowH = Math.round(look.row * s);
  const miniR = Math.round(rowH * 0.3);
  const textX = PAD + Math.round(104 * s);
  const textW = W - PAD - textX;
  const stampBox = stampFormBox(pen, stamp);
  const ruleY = Math.max(headEnd, stampBox.y + stampBox.h) + Math.round(28 * s);
  const list = pieces(pen);
  const listEnd = part(cm, pen, "list", () => {
    list.add(() => ({ x: PAD, y: ruleY, w: MAXW, h: 4 }));
    if (pen.draw) { pen.ctx.fillStyle = GREEN.deep; pen.ctx.fillRect(PAD, ruleY, MAXW, 4); }
    let y = ruleY + 4;
    for (const item of items) {
      const namePx = fitPx(pen, item.name, textW, Math.round(look.name * s), Math.round(32 * s));
      const rows = filled([
        { value: item.name, px: namePx, weight: 900, color: GREEN.ink, lh: 1.18 },
        { value: item.fact, gap: Math.round(4 * s), px: Math.round(look.fact * s), color: GREEN.soft, lh: 1.35 },
      ]);
      const blockH = column({ ...pen, draw: false }, rows, textX, 0, textW);
      const h = Math.max(rowH, blockH + Math.round(20 * s));
      const cy = y + h / 2;
      list.add(() => ({ x: PAD, y: cy - miniR, w: miniR * 2, h: miniR * 2 }));
      drawStamp(pen, { cx: PAD + miniR, cy, r: miniR, lines: ["완료"], color: MONTH.mini, deg: -12 });
      column(pen, rows, textX, y + (h - blockH) / 2, textW, "left", list);
      y += h;
      if (pen.draw) {
        const { ctx } = pen;
        ctx.save();
        ctx.strokeStyle = MONTH.rule;
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(PAD, y - 1);
        ctx.lineTo(W - PAD, y - 1);
        ctx.stroke();
        ctx.restore();
      }
      list.add(() => ({ x: PAD, y: y - 2, w: MAXW, h: 2 }));
    }
    return y;
  }, list.box);
  // 띠: 금색 전화 + 보호 문장(한 부품).
  const phone = phoneOf(notice);
  const phoneOpts = { px: phonePx, weight: 900, color: GREEN.gold, lh: 1.2 };
  part(cm, pen, "call", () => {
    text(pen, phone, PAD, phoneTop, phoneOpts);
    return text(pen, notice.guard, PAD, guardTop, guardOpts);
  }, () => union(textBox(pen, phone, PAD, phoneTop, phoneOpts), textBox(pen, notice.guard, PAD, guardTop, guardOpts)));
  return { bottom: listEnd, limit: bandTop - 24, lockTop: foot };
};

const DRAW: Record<Exclude<DoneShape, "basic">, Draw> = { white: drawWhite, green: drawGreen, receipt: drawReceipt, stamp: drawStampShape, photo: drawPhotoShape, sold: drawSold, ribbon: drawRibbon, memo: drawMemo, cork: drawCork, month: drawMonth };

// 그리기: 본문이 아래 칸(전화 줄) 위로 넘치면 글자를 5%씩 줄인다(80%까지). 그래도 넘치면 overflow로 알린다. 남는 자리는 절반만큼 내린다(최대 60px).
// '기본' 모양의 글: 머리 줄 제목·도장 글·안내 글(둘째 줄은 '문구 고치기'의 상담 문장)을 notice에 넣는다. 편집 종이도 같은 글로 그린다.
export function basicDoneNotice(notice: DoneNotice, copy?: DoneCopy): DoneNotice {
  const words = copy ?? defaultPaperCopy("done", "basic", null);
  const message = [notice.message[0], ...(words.consult ? [words.consult] : [])];
  return { ...notice, title: words.title ?? notice.title, stamp: words.stamp ?? notice.stamp, message };
}

// 편집 종이 준비(13위 PR 3): 모양마다 같은 그리기 함수로 부품 목록을 잰다. '기본'은 prepareDonePaper(PR 2)를 그대로 쓴다.
// 캔버스 크기 정하기 → 로고·글꼴 기다리기 → 자동 줄임 배율 재기 → 바탕 지우기 → 그리기 차례는 나누기 전과 같다.
// 도장 꼴(13위 PR 6): 고른 꼴이 없거나 모르는 값이면 그 모양의 처음 꼴(지금 그림)로 채운다.
const withStampForm = (shape: DoneShape, notice: DoneNotice): DoneNotice => ({ ...notice, stampForm: (doneStampForm(shape, notice.stampForm) ?? undefined) as StampForm | undefined });
export async function prepareDoneShape(canvas: HTMLCanvasElement, shape: DoneShape, given: DoneNotice, copy?: DoneCopy): Promise<EditPaper> {
  const words = copy ?? defaultPaperCopy("done", shape, null);
  const notice = withStampForm(shape, given);
  if (shape === "basic" || !DRAW[shape]) return prepareDonePaper(canvas, basicDoneNotice(notice, words));
  const draw = DRAW[shape];
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const [logo] = await Promise.all([loadLogo(), document.fonts?.ready]);
  return composePaper({
    ctx,
    defs: shapeParts(`done:${shape}`) as readonly PaperPartDef[],
    priced: Boolean(notice.price),
    pad: PAD,
    maxW: MAXW,
    scales: SCALES,
    maxDy: 60,
    base: (c) => {
      c.clearRect(0, 0, W, H);
      c.fillStyle = C.paper;
      c.fillRect(0, 0, W, H);
    },
    run: (pen, cm, s) => draw(pen, notice, s, logo, words, cm),
  });
}

// copy: 그 모양의 고친 글(checkPaperCopy() 결과). 없으면 처음 문구. '기본'은 머리 줄 제목·도장 글·안내 글을 notice에 넣어 지금 그림을 그린다.
// overrides: 끌어 옮긴 부품 자리(대조표 13위 PR 2·3). 비면 처음 배치다. 다른 모양은 고친 배치여도 처음 흐름이 넘치면 overflow로 막는다(손대지 않은 글이 아래 칸을 덮지 않게).
// photos: 넣은 사진(13위 PR 4). 자리는 overrides의 같은 열쇠(pic1 …)에 있고, 꾸밈 위·글 아래에 그린다(paintPaperLayers).
export async function renderDoneShape(canvas: HTMLCanvasElement, shape: DoneShape, notice: DoneNotice, copy?: DoneCopy, overrides: PaperPlaces = {}, photos: readonly PaperPhoto[] = []): Promise<DoneShapeResult> {
  const words = copy ?? defaultPaperCopy("done", shape, null);
  if (shape === "basic" || !DRAW[shape]) return renderDoneCard(canvas, basicDoneNotice(withStampForm(shape, notice), words), overrides, photos);
  const paper = await prepareDoneShape(canvas, shape, notice, words);
  const { parts, minPx } = paper.draw(overrides, photos);
  return { dataUrl: canvas.toDataURL("image/png"), overflow: paper.overflow, minBodyPx: minPx, parts, lockTop: paper.lockTop };
}
