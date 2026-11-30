// 끌어 옮기기(대조표 13위 PR 2) 전의 거래 완료 '기본' 그림 그리기를 그대로 옮긴 고정 사본(master 532d9b3의 src/lib/work-done-card.ts·work-card-draw.ts, 타입만 뺌).
// e2e/admin-paper-edit.spec.mjs가 page.evaluate로 화면 안에서 돌려, 편집하지 않은 그림이 나누기 전 PNG와 바이트까지 같은지 견준다.
// page.evaluate는 함수 글자만 넘기므로 쓰는 조각을 모두 이 함수 안에 둔다. 이 파일은 고치지 않는다(바꾸면 비교 기준이 바뀜).
export async function renderDoneBefore(notice) {
  const W = 1080;
  const H = 1350;
  const PAD = 72;
  const MAXW = W - PAD * 2;
  const C = { paper: "#FFFFFF", edge: "#E1E4E8", ink: "#141414", navy: "#132A3E", soft: "#46494F", paper2: "#F1F3F5", rule: "#D5D9DE" };
  const CARD_FONT = 'Pretendard, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const STAMP = "#B3261E";
  const FOOT_PX = 30;
  const font = (px, weight = 400) => `${weight} ${px}px ${CARD_FONT}`;

  function wrap(ctx, value, maxW) {
    const lines = [];
    let current = "";
    for (const word of value.split(" ")) {
      const next = current ? `${current} ${word}` : word;
      if (ctx.measureText(next).width <= maxW) { current = next; continue; }
      if (current) lines.push(current);
      if (ctx.measureText(word).width <= maxW) { current = word; continue; }
      let part = "";
      for (const ch of word) {
        if (ctx.measureText(part + ch).width > maxW) { lines.push(part); part = ch; } else part += ch;
      }
      current = part;
    }
    if (current) lines.push(current);
    return lines;
  }
  function text(pen, value, x, y, { px, weight = 400, color = C.ink, align = "left", maxW = pen.maxW, lh = 1.35 }) {
    const { ctx } = pen;
    ctx.font = font(px, weight);
    const lines = wrap(ctx, value, maxW);
    if (pen.draw) {
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = "middle";
      lines.forEach((line, index) => ctx.fillText(line, x, y + px * lh * (index + 0.5)));
    }
    pen.minPx = Math.min(pen.minPx, px);
    return y + lines.length * px * lh;
  }
  const width = (pen, value, px, weight = 400) => { pen.ctx.font = font(px, weight); return pen.ctx.measureText(value).width; };
  function rect(pen, x, y, w, h, { fill = "", stroke = "", lw = 2 } = {}) {
    if (!pen.draw) return;
    const { ctx } = pen;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, 2); else ctx.rect(x, y, w, h);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  }
  function hline(pen, y, color = C.edge, lw = 2) {
    if (!pen.draw) return;
    pen.ctx.fillStyle = color;
    pen.ctx.fillRect(pen.pad, y - lw / 2, pen.maxW, lw);
  }
  function loadLogo() {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onerror = () => reject(new Error("logo"));
      image.onload = () => {
        const off = document.createElement("canvas");
        off.width = image.naturalWidth;
        off.height = image.naturalHeight;
        const ctx = off.getContext("2d");
        if (!ctx) { reject(new Error("canvas")); return; }
        ctx.drawImage(image, 0, 0);
        const all = ctx.getImageData(0, 0, off.width, off.height);
        const data = all.data;
        let x0 = off.width, y0 = off.height, x1 = 0, y1 = 0;
        for (let y = 0; y < off.height; y += 1) {
          for (let x = 0; x < off.width; x += 1) {
            const at = (y * off.width + x) * 4;
            if (data[at] < 235 || data[at + 1] < 235 || data[at + 2] < 235) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
          }
        }
        for (let at = 0; at < data.length; at += 4) {
          if (data[at] >= 240 && data[at + 1] >= 240 && data[at + 2] >= 240) { data[at] = 255; data[at + 1] = 255; data[at + 2] = 255; }
        }
        ctx.putImageData(all, 0, 0);
        if (x1 < x0) { x0 = 0; y0 = 0; x1 = off.width - 1; y1 = off.height - 1; }
        resolve({ image: off, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
      };
      image.src = "/images/brand/leaders-city-happy-logo.webp";
    });
  }

  function header(pen, logo, title) {
    const y = 56;
    const logoH = 104;
    if (pen.draw) pen.ctx.drawImage(logo.image, logo.x, logo.y, logo.w, logo.h, PAD, y, Math.round(logoH * logo.w / logo.h), logoH);
    text(pen, title, W - PAD, y + logoH / 2 - 34 * 0.675, { px: 34, weight: 700, color: C.soft, align: "right", maxW: 560 });
    const lineY = y + logoH + 26;
    hline(pen, lineY);
    return lineY;
  }
  function stamp(pen, label, x, y, px) {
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
    return y + h + Math.round((w * Math.sin((4 * Math.PI) / 180)) / 2);
  }
  function namePx(pen, name, s) {
    let px = Math.round(104 * s);
    while (px > Math.round(72 * s) && width(pen, name, px, 900) > MAXW) px -= 4;
    return px;
  }
  function factGap(ctx, head, tail) {
    const left = ctx.measureText(head);
    const right = ctx.measureText(tail.slice(0, 1));
    const overhang = Math.max(0, left.actualBoundingBoxRight - left.width);
    const bearing = -right.actualBoundingBoxLeft;
    const px = Number.parseFloat(ctx.font.match(/(\d+(?:\.\d+)?)px/u)?.[1] ?? "0");
    return Math.max(0, overhang - Math.max(0, bearing)) + px * 0.08;
  }
  function factText(pen, fact, y, px) {
    const at = fact.indexOf("㎡");
    if (at < 0 || at === fact.length - 1) return text(pen, fact, PAD, y, { px, weight: 800 });
    const head = fact.slice(0, at + 1);
    const tail = fact.slice(at + 1);
    const { ctx } = pen;
    ctx.font = font(px, 800);
    const gap = factGap(ctx, head, tail);
    if (ctx.measureText(head).width + gap + ctx.measureText(tail).width > MAXW) return text(pen, fact, PAD, y, { px, weight: 800 });
    text(pen, head, PAD, y, { px, weight: 800 });
    return text(pen, tail, PAD + ctx.measureText(head).width + gap, y, { px, weight: 800 });
  }
  function body(pen, logo, notice, s) {
    let y = header(pen, logo, notice.title) + Math.round(44 * s) + pen.dy;
    y = stamp(pen, notice.stamp, PAD, y, Math.round(60 * s)) + Math.round(34 * s);
    y = text(pen, notice.name, PAD, y, { px: namePx(pen, notice.name, s), weight: 900, color: C.navy, lh: 1.12 });
    y = factText(pen, notice.fact, y + Math.round(10 * s), Math.round(50 * s));
    if (notice.price) y = text(pen, notice.price, PAD, y + Math.round(8 * s), { px: Math.round(56 * s), weight: 900, color: C.navy, lh: 1.2 });
    y += Math.round(30 * s);
    for (const line of notice.message) y = text(pen, line, PAD, y, { px: Math.round(40 * s), lh: 1.5 });
    y = text(pen, notice.guard, PAD, y + Math.round(14 * s), { px: Math.round(30 * s), color: C.soft, lh: 1.45 });
    const boxTop = y + Math.round(30 * s);
    const inner = PAD + 34;
    const innerW = MAXW - 68;
    const measure = (draw) => {
      const was = pen.draw;
      pen.draw = draw;
      let at = boxTop + 26;
      at = text(pen, notice.phone, inner, at, { px: Math.round(56 * s), weight: 900, color: C.navy, maxW: innerW, lh: 1.25 });
      for (const line of notice.sub) at = text(pen, line, inner, at, { px: Math.round(32 * s), color: C.soft, maxW: innerW, lh: 1.45 });
      pen.draw = was;
      return at + 26;
    };
    const boxBottom = measure(false);
    rect(pen, PAD, boxTop, MAXW, boxBottom - boxTop, { stroke: C.navy, lw: 2 });
    measure(pen.draw);
    return boxBottom;
  }
  function footer(pen, notice) {
    const lines = (y0) => {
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

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const [logo] = await Promise.all([loadLogo(), document.fonts?.ready]);
  const probe = { ctx, draw: false, minPx: 999, dy: 0, pad: PAD, maxW: MAXW };
  const footTop = footer(probe, notice);
  let scale = 1;
  let bottom = 0;
  for (const s of [1, 0.95, 0.9, 0.85, 0.8]) {
    scale = s;
    bottom = body(probe, logo, notice, s);
    if (bottom <= footTop - 24) break;
  }
  const dy = Math.max(0, Math.min(70, (footTop - 24 - bottom) / 2));
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, W, H);
  const pen = { ctx, draw: true, minPx: 999, dy, pad: PAD, maxW: MAXW };
  bottom = body(pen, logo, notice, scale);
  footer(pen, notice);
  return { dataUrl: canvas.toDataURL("image/png"), overflow: bottom > footTop - 24, minBodyPx: pen.minPx };
}
