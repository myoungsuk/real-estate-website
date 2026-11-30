// 홍보 종이 끌어 옮기기(대조표 13위 PR 2, 사용자 결정 2026-11-30 "11·13 추천대로"): 배치·당기기·검사·되돌리기 순수 함수.
// 좌표는 그림 크기(1080×1350) 기준 px이고, 부품 자리는 겉 네모의 왼쪽 위(x, y)와 크기 배율 k(처음 크기 = 1)다.
// 서버 요청·저장·주소·브라우저 저장소를 쓰지 않는다. 화면 부품은 src/lib/work-paper-editor.ts, 그리기는 src/lib/work-done-card.ts.

export const PAPER_EDIT_RULES = Object.freeze({
  width: 1080,
  height: 1350,
  // 움직이는 부품은 종이 가장자리 24px 안쪽, 잠금 띠(사무소 명시사항) 위 16px까지만 간다.
  margin: 24,
  lockGap: 16,
  // 글자 하한: 제목류는 처음 크기의 60%, 본문류는 75%까지만 줄이고, 어떤 경우에도 24px 밑으로 내려가지 않는다.
  minTextPx: 24,
  minRatio: Object.freeze({ title: 0.6, body: 0.75 }),
  maxRatio: 1.6,
  // 되돌리기 20단계(매출장부 표와 같은 수). 0.6초 안에 이어 누른 화살표는 1단계로 묶는다.
  undoLimit: 20,
  mergeMs: 600,
  nudge: 10,
  nudgeBig: 50,
  scaleStep: 0.05,
  // 거래 완료 알림은 사진이 글을 덮어도 된다(사진은 늘 글 뒤에 그림, 13위 결정 4). 명시 글은 어떤 경우에도 덮지 못한다.
  photoOverText: true,
  // 넣은 사진(13위 PR 4)의 크기 배율: 처음 긴 변 360px의 40% ~ 280%(144 ~ 1,008px). 사진에는 글자 하한이 없다.
  photoMinRatio: 0.4,
  photoMaxRatio: 2.8,
  // 잠금 칸 이름(알림 글에 씀). 매물 안내지는 LISTING_EDIT_RULES가 바꾼다.
  lockName: "사무소 명시사항 띠",
});

// 매물 안내지·비교표 편집(대조표 13위 PR 5): 잠금 칸은 '매물 표시·광고 명시사항' 표부터 아래 전부(사무소 명시사항 포함)다.
// 13위 결정 4 "사진이 글을 덮어도 될까요? … 매물 안내지는 막습니다": 넣은 사진이 글 부품과 겹치면 그림을 만들지 않는다.
// 글이 아닌 부품(decor: 로고)은 막지 않고 거래 완료와 같은 차례(꾸밈 → 사진 → 글)로 사진 아래에 둔다(날개대장 2026-11-30, 승인 기준을 넓히지 않음). 그 밖의 기준(24px·60%·75%·160%·20단계)은 같다.
/** @typedef {Omit<typeof PAPER_EDIT_RULES, "photoOverText" | "lockName"> & { photoOverText: boolean; lockName: string }} PaperEditRules */
/** @type {Readonly<PaperEditRules>} */
export const LISTING_EDIT_RULES = Object.freeze({ ...PAPER_EDIT_RULES, photoOverText: false, lockName: "명시사항 표" });

// 거래 완료 '기본' 모양의 움직이는 부품. 차례는 그리는 차례(뒤에 그린 것이 위)이자 Tab 차례다.
// 사무소 명시사항 띠는 부품이 아니라 배경과 함께 그린다(고를 수도 없음). 가격을 켜면 가격 + 보호 문장이 안내 글과 한 덩어리다.
export const DONE_PARTS = Object.freeze([
  Object.freeze({ id: "logo", label: "로고", kind: "title" }),
  Object.freeze({ id: "title", label: "머리 줄 제목", kind: "title" }),
  Object.freeze({ id: "stamp", label: "도장", kind: "title" }),
  Object.freeze({ id: "name", label: "단지 이름", kind: "title" }),
  Object.freeze({ id: "fact", label: "면적·거래 종류", kind: "body" }),
  Object.freeze({ id: "message", label: "안내 글", kind: "body" }),
  Object.freeze({ id: "call", label: "상담 칸", kind: "body" }),
]);
export const DONE_PRICED_MESSAGE_LABEL = "가격·안내 글";

// 나머지 모양의 움직이는 부품(대조표 13위 PR 3, 2026-11-30 "11·13위 모두 끝까지"). 열쇠는 "종이:모양", 차례는 그리는 차례이자 Tab 차례다.
// 사무소 명시사항 칸은 어느 모양에서도 부품이 아니다. zone이 있는 부품은 제 바탕색 칸 안에서만 움직인다(초록 글자를 크림색 바탕에 두면 보이지 않으므로).
// 거래 완료 초록 카드는 가격을 위 '단지 이름·면적·가격'에, 보호 문장을 아래 '안내 글'에 묶는다(대장 전달 사용자 답 2026-11-30 15:21:22 "따로 묶음 (추천)").
// 대표 소개는 그림에 로고가 없어 '대표 사진'·'한 줄 글' 둘만 움직인다. 영수증은 종이와 안의 글이 한 장이라 '영수증' 한 부품이다.
const partDef = (id, label, kind, extra = {}) => Object.freeze({ id, label, kind, ...extra });
export const SHAPE_PARTS = Object.freeze({
  "done:basic": DONE_PARTS,
  "done:white": Object.freeze([
    partDef("logo", "로고", "title"),
    partDef("name", "단지 이름·면적", "body"),
    partDef("head", "큰 제목", "title"),
    partDef("doc", "계약서 그림", "title"),
    partDef("message", "안내 글", "body", { pricedLabel: DONE_PRICED_MESSAGE_LABEL }),
    partDef("call", "상담 칸", "body"),
  ]),
  "done:green": Object.freeze([
    partDef("brand", "상호", "body", { zone: "green" }),
    partDef("head", "큰 제목", "title", { zone: "green" }),
    partDef("name", "단지 이름·면적", "body", { zone: "green", pricedLabel: "단지 이름·면적·가격" }),
    partDef("doc", "계약서 그림", "title"),
    partDef("message", "안내 글", "body", { zone: "cream" }),
    partDef("call", "전화·영업시간", "body", { zone: "cream" }),
  ]),
  "done:receipt": Object.freeze([
    partDef("receipt", "영수증", "body"),
    partDef("stamp", "도장", "title"),
  ]),
  "done:stamp": Object.freeze([
    partDef("brand", "상호 줄", "body"),
    partDef("seal", "큰 도장", "title"),
    partDef("message", "안내 글", "body", { pricedLabel: DONE_PRICED_MESSAGE_LABEL }),
    partDef("call", "상담 전화", "body"),
  ]),
  // 13위 PR 6: 새 모양 5개. 사진 배경은 넣은 사진이 글 아래(꾸밈 위)에 오는 차례를 그대로 쓴다.
  "done:photo": Object.freeze([
    partDef("stamp", "도장", "title"),
    partDef("name", "단지 이름·면적", "title", { pricedLabel: "단지 이름·면적·가격" }),
    partDef("message", "안내 글", "body"),
    partDef("call", "상담 전화", "body"),
  ]),
  "done:sold": Object.freeze([
    partDef("brand", "상호 줄", "body"),
    partDef("stamp", "도장", "title"),
    partDef("name", "단지 이름·면적", "title", { pricedLabel: "단지 이름·면적·가격" }),
    partDef("message", "안내 글", "body"),
    partDef("call", "상담 전화", "body"),
  ]),
  "done:ribbon": Object.freeze([
    partDef("ribbon", "리본", "title"),
    partDef("name", "단지 이름·면적", "title", { pricedLabel: "단지 이름·면적·가격" }),
    partDef("message", "안내 글", "body"),
    partDef("stamp", "도장", "title"),
    partDef("call", "상담 전화", "body"),
  ]),
  "done:memo": Object.freeze([
    partDef("memo", "메모지", "body"),
    partDef("stamp", "도장", "title"),
    partDef("call", "상담 전화", "body"),
  ]),
  "done:cork": Object.freeze([
    partDef("card", "흰 카드", "title"),
    partDef("note", "메모 쪽지", "body"),
    partDef("stamp", "도장", "title"),
    partDef("call", "상담 전화", "body"),
  ]),
  // 13위 PR 6b '이번 달 모음': 머리(상호 줄·큰 제목·한 줄 글)·거래 목록·큰 도장은 크림색 칸, 전화·보호 문장은 아래 초록 띠 칸 안에서만 움직인다.
  "done:month": Object.freeze([
    partDef("head", "머리", "title", { zone: "cream" }),
    partDef("list", "거래 목록", "title", { zone: "cream" }),
    partDef("stamp", "도장", "title", { zone: "cream" }),
    partDef("call", "전화·안내 글", "body", { zone: "green" }),
  ]),
  "intro:white": Object.freeze([partDef("photo", "대표 사진", "title"), partDef("line", "한 줄 글", "title")]),
  "intro:green": Object.freeze([partDef("photo", "대표 사진", "title"), partDef("line", "한 줄 글", "title", { zone: "green" })]),
  "intro:photo": Object.freeze([partDef("line", "한 줄 글", "title", { zone: "photo" }), partDef("photo", "대표 사진", "title")]),
  // 매물 안내지·비교표(13위 PR 5). 명시사항 표 위의 칸만 움직인다. disclosure는 가격·면적·층·방향(명시 항목)이 든 부품이다.
  // '기본' 1건 안내지와 비교표는 상담 칸·매물번호 줄이 표 아래에 있어 잠금 칸에 든다. 매물 칸은 담은 수만큼만 나온다(entry1 ~ entry3).
  "listing:basic": Object.freeze([
    partDef("logo", "로고", "title", { decor: true }),
    partDef("title", "머리 줄 제목", "body"),
    partDef("chip", "거래·종류", "body"),
    partDef("name", "매물 이름", "title"),
    partDef("price", "가격", "title", { disclosure: true }),
    partDef("boxes", "면적·층·방향 칸", "body", { disclosure: true }),
    partDef("summary", "소개 한 줄", "body"),
  ]),
  "listing:compare": Object.freeze([
    partDef("logo", "로고", "title", { decor: true }),
    partDef("title", "머리 줄 제목", "body"),
    partDef("heading", "제목·확인일", "title"),
  ]),
  "listing:white": Object.freeze([
    partDef("logo", "로고", "title", { decor: true }),
    partDef("heading", "제목·확인일", "title"),
    ...[1, 2, 3].map((n) => partDef(`entry${n}`, `매물 ${n}`, "body", { disclosure: true })),
    partDef("call", "상담 줄", "body"),
  ]),
  "listing:green": Object.freeze([
    partDef("heading", "제목·확인일", "title"),
    ...[1, 2, 3].map((n) => partDef(`entry${n}`, `매물 ${n}`, "body", { disclosure: true })),
    partDef("call", "상담 줄", "body"),
  ]),
  "listing:night": Object.freeze([
    partDef("heading", "제목·확인일", "title"),
    ...[1, 2, 3].map((n) => partDef(`entry${n}`, `매물 ${n}`, "body", { disclosure: true })),
    partDef("call", "상담 줄", "body"),
  ]),
  "listing:photo": Object.freeze([
    partDef("heading", "제목·확인일", "title", { zone: "photo" }),
    ...[1, 2, 3].map((n) => partDef(`entry${n}`, `매물 ${n}`, "body", { disclosure: true })),
    partDef("call", "상담 줄", "body"),
  ]),
  // 한 단지 목록지(13위 PR 7b, 사용자 답 2026-11-30 20:57:25 "잠금 띠 둘, 상담 줄 고정"): 로고(흰 목록·코르크판만 있음)·큰 제목만 움직인다.
  // 기준일 줄은 22px라(7a 승인 그림 그대로) 옮길 수 없고, 넣은 사진이 덮지 못하게 고정 부품(fixed: 손잡이 없음)으로만 둔다.
  // 공통 칸 ~ 마지막 매물 줄, 다시 확인 문장 ~ 사무소 명시사항은 잠금 띠 둘(lockBands)이다.
  ...Object.fromEntries(["list", "chalk", "awning", "cork", "night"].map((shape) => [`list:${shape}`, Object.freeze([
    partDef("sub", "기준일 줄", "body", { disclosure: true, fixed: true }),
    ...(shape === "list" || shape === "cork" ? [partDef("logo", "로고", "title", { decor: true })] : []),
    partDef("title", "큰 제목", "title"),
  ])])),
});
/** @param {string} key */
export const shapeParts = (key) => SHAPE_PARTS[key] ?? [];

// 색 칸 이름(알림 글에 씀)과 칸 네모. 좌우는 종이 자유 칸과 같고, 두 색의 경계에서는 잠금 띠와 같은 16px을 띄운다.
export const PAPER_ZONE_NAMES = Object.freeze({ green: "초록 칸", cream: "크림색 칸", photo: "큰 사진 칸" });
/** @param {string} key @param {number} top @param {number} bottom */
export function paperZone(key, top, bottom, rules = PAPER_EDIT_RULES) {
  return { left: rules.margin, top, right: rules.width - rules.margin, bottom, name: PAPER_ZONE_NAMES[key] ?? key };
}
// 위 초록 칸·아래 크림색 칸(split: 두 색의 경계 y).
/** @param {number} split */
export function splitZones(split, rules = PAPER_EDIT_RULES) {
  return { green: paperZone("green", rules.margin, split - rules.lockGap, rules), cream: paperZone("cream", split + rules.lockGap, rules.height - rules.margin, rules) };
}
// 편집 칸 = 종이 자유 칸과 색 칸이 겹친 곳.
export function zoneArea(area, zone) {
  if (!zone) return area;
  return { left: Math.max(area.left, zone.left), top: Math.max(area.top, zone.top), right: Math.min(area.right, zone.right), bottom: Math.min(area.bottom, zone.bottom) };
}

/** @param {string} id @param {boolean} priced */
export function donePartLabel(id, priced = false) {
  if (id === "message" && priced) return DONE_PRICED_MESSAGE_LABEL;
  return DONE_PARTS.find((part) => part.id === id)?.label ?? id;
}

const round3 = (value) => Math.round(value * 1000) / 1000;

// 부품이 갈 수 있는 네모. lockTop은 잠금 띠의 위 끝.
export function freeArea(lockTop, rules = PAPER_EDIT_RULES) {
  return { left: rules.margin, top: rules.margin, right: rules.width - rules.margin, bottom: lockTop - rules.lockGap };
}

// 잠금 띠가 여럿인 종이(13위 PR 7b 목록지): 띠 사이 빈 칸들(위에서 아래 차례). bands = [{ top, bottom, name? }].
// 띠마다 위·아래로 lockGap(16px)을 띄우고 종이 가장자리 margin 안쪽만 센다. 띠가 없거나 빈 칸이 하나도 없으면 지금처럼 lockTop 위 한 칸이다.
/** @param {number} lockTop @param {{ top: number; bottom: number; name?: string }[] | undefined} bands */
export function freeAreas(lockTop, bands, rules = PAPER_EDIT_RULES) {
  if (!bands || bands.length === 0) return [freeArea(lockTop, rules)];
  const out = [];
  let top = rules.margin;
  for (const band of [...bands].sort((a, b) => a.top - b.top)) {
    const bottom = band.top - rules.lockGap;
    if (bottom > top) out.push({ left: rules.margin, top, right: rules.width - rules.margin, bottom });
    top = Math.max(top, band.bottom + rules.lockGap);
  }
  const last = rules.height - rules.margin;
  if (last > top) out.push({ left: rules.margin, top, right: rules.width - rules.margin, bottom: last });
  return out.length > 0 ? out : [freeArea(lockTop, rules)];
}
// 부품이 갈 칸: 높이가 들어가는 칸 가운데 부품 가운데(y)가 든 칸, 없으면 가운데가 가장 가까운 칸. 들어가는 칸이 없으면 모든 칸에서 같은 방법으로 고른다.
/** @template {{ top: number; bottom: number }} T @param {{ y: number; h: number }} box @param {T[]} areas @returns {T} */
export function pickArea(box, areas) {
  const tall = areas.filter((area) => box.h <= area.bottom - area.top + 0.5);
  const list = tall.length > 0 ? tall : areas;
  const mid = box.y + box.h / 2;
  const gap = (area) => (mid < area.top ? area.top - mid : mid > area.bottom ? mid - area.bottom : 0);
  return list.reduce((best, area) => (gap(area) < gap(best) ? area : best), list[0]);
}
// 화살표로 띠에 닿아 더 못 갈 때 띠 건너편 칸(위·아래, 부품 높이가 들어가는 가장 가까운 칸). 없으면 null.
/** @template {{ top: number; bottom: number }} T @param {{ y: number; h: number }} box @param {T[]} areas @param {"up" | "down"} direction @returns {T | null} */
export function nextArea(box, areas, direction) {
  const list = areas.filter((area) => box.h <= area.bottom - area.top + 0.5 && (direction === "down" ? area.top >= box.y + box.h : area.bottom <= box.y));
  if (list.length === 0) return null;
  return direction === "down" ? list.reduce((a, b) => (b.top < a.top ? b : a)) : list.reduce((a, b) => (b.bottom > a.bottom ? b : a));
}
// 가장 높은 빈 칸(넣은 사진의 첫 자리).
/** @template {{ top: number; bottom: number }} T @param {T[]} areas @returns {T} */
export const largestArea = (areas) => areas.reduce((a, b) => (b.bottom - b.top > a.bottom - a.top ? b : a));
// 넣은 사진이 칸보다 크면 칸에 들게 배율을 줄인다(사진 하한 40%까지, 그래도 크면 40%). 칸에 들면 1.
/** @param {{ w: number; h: number }} size @param {{ left: number; top: number; right: number; bottom: number }} area */
export function fitPhotoScale(size, area, rules = PAPER_EDIT_RULES) {
  const room = Math.min((area.right - area.left) / size.w, (area.bottom - area.top) / size.h);
  if (room >= 1) return 1;
  return Math.max(rules.photoMinRatio, Math.floor(room * 1000) / 1000);
}

// 칸 밖으로 나간 부품을 칸 안으로 당긴다. 크기는 그대로 두고 자리만 옮긴다. fits가 false면 칸보다 커서 다 들어갈 수 없다.
export function clampPlace(box, area) {
  const fitsW = box.w <= area.right - area.left + 0.5;
  const fitsH = box.h <= area.bottom - area.top + 0.5;
  let x = box.x;
  let y = box.y;
  if (x + box.w > area.right) x = Math.floor(area.right - box.w);
  if (y + box.h > area.bottom) y = Math.floor(area.bottom - box.h);
  if (x < area.left) x = area.left;
  if (y < area.top) y = area.top;
  return { x, y, pulled: x !== box.x || y !== box.y, fits: fitsW && fitsH };
}

// 크기 배율의 아래·위 끝. part.minPx는 지금 배율 k에서 그 부품의 가장 작은 글자(px, 그림만 있으면 null).
// 24px 하한은 글자가 배율에 비례한다고 보고 어림하므로, 화면은 줄인 뒤 다시 재어 24px 밑이면 되돌린다.
export function scaleLimits(part, rules = PAPER_EDIT_RULES) {
  if (part.photo) return { min: rules.photoMinRatio, max: rules.photoMaxRatio };
  const ratio = rules.minRatio[part.kind] ?? rules.minRatio.body;
  const byPx = part.minPx ? (rules.minTextPx * part.k) / part.minPx : 0;
  return { min: round3(Math.max(ratio, byPx)), max: rules.maxRatio };
}

// '+'·'−'·'크게'·'작게': 5%씩. 끝에 닿으면 limited.
export function stepScale(k, direction, limits, rules = PAPER_EDIT_RULES) {
  const want = round3(direction > 0 ? k * (1 + rules.scaleStep) : k / (1 + rules.scaleStep));
  const next = Math.min(limits.max, Math.max(limits.min, want));
  return { k: next, limited: next !== want };
}

// 화살표·단추 옮기기: 10px, Shift는 50px. direction은 "up" | "down" | "left" | "right".
export function nudgePlace(place, direction, big = false, rules = PAPER_EDIT_RULES) {
  const step = big ? rules.nudgeBig : rules.nudge;
  const dx = direction === "left" ? -step : direction === "right" ? step : 0;
  const dy = direction === "up" ? -step : direction === "down" ? step : 0;
  return { x: Math.round(place.x + dx), y: Math.round(place.y + dy), k: place.k };
}

// 끌기: 누른 때의 자리에서 그림 px만큼 옮긴다(자리는 정수 px).
export function dragPlace(start, dx, dy) {
  return { x: Math.round(start.x + dx), y: Math.round(start.y + dy), k: start.k };
}

// 모서리 손잡이: 끄는 가로 거리만큼 배율을 바꾸고 반대쪽 모서리를 그 자리에 둔다. corner는 "nw" | "ne" | "sw" | "se".
export function resizePlace(start, corner, dx, limits) {
  const sign = corner.includes("e") ? 1 : -1;
  const want = (start.k * (start.w + sign * dx)) / start.w;
  const k = round3(Math.min(limits.max, Math.max(limits.min, want)));
  const ratio = k / start.k;
  const w = start.w * ratio;
  const h = start.h * ratio;
  return {
    x: Math.round(corner.includes("w") ? start.x + start.w - w : start.x),
    y: Math.round(corner.includes("n") ? start.y + start.h - h : start.y),
    k,
    limited: k !== round3(want),
  };
}

const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const fail = (code, part, message) => ({ ok: /** @type {const} */ (false), error: { code, partId: part?.id ?? null, message } });

// 마지막 검사(그림 만들기 직전): ① 모두 종이 안 ② 잠금 띠와 겹치지 않음 ③ 글자 하한 ④ 명시 글이 사진에 덮이지 않음 ⑤ 색 칸이 있는 부품은 제 칸 안(13위 PR 3).
// layout = { lockTop, lockBands?, parts: [{ id, label, kind, x, y, w, h, k, minPx, edited?, zone?, photo?, disclosure?, decor?, fixed? }] }. 매물 안내지는 rules에 LISTING_EDIT_RULES를 넘긴다. 하나라도 어긋나면 까닭 한 줄을 돌려준다.
// edited가 false인 부품은 손대지 않은 처음 자리라 ①·②·③·⑤를 건너뛴다(계약서 그림의 도장처럼 처음부터 가장자리를 넘는 꾸밈이 있음). 값이 없으면('기본' 모양) 지금처럼 모두 본다.
// layout.lockBands(잠금 띠 여럿, 13위 PR 7b 목록지)가 있으면 ②는 "띠 사이 빈 칸(freeAreas) 하나 안"으로 본다(같은 PAPER_LOCK_OVERLAP). 없으면 지금 그대로 lockTop 하나만 본다.
/** @param {PaperEditRules} [rules] */
export function checkPaperLayout(layout, rules = PAPER_EDIT_RULES) {
  const parts = layout?.parts ?? [];
  const moved = parts.filter((part) => part.edited !== false);
  const tol = 0.5;
  const bottom = layout.lockTop - rules.lockGap;
  const bands = layout.lockBands?.length ? { list: layout.lockBands, areas: freeAreas(layout.lockTop, layout.lockBands, rules) } : null;
  for (const part of moved) {
    if (part.x < rules.margin - tol || part.y < rules.margin - tol || part.x + part.w > rules.width - rules.margin + tol || part.y + part.h > rules.height - rules.margin + tol) {
      return fail("PAPER_OUTSIDE", part, `'${part.label}' 자리가 종이 밖이라 그림을 만들지 않았습니다. 종이 안으로 옮겨 주세요.`);
    }
    if (bands) {
      if (!bands.areas.some((area) => part.x >= area.left - tol && part.y >= area.top - tol && part.x + part.w <= area.right + tol && part.y + part.h <= area.bottom + tol)) {
        const hit = bands.list.find((band) => part.y < band.bottom + rules.lockGap && part.y + part.h > band.top - rules.lockGap);
        return fail("PAPER_LOCK_OVERLAP", part, `'${part.label}' 자리가 ${hit?.name ?? rules.lockName}에 닿아 그림을 만들지 않았습니다. 빈자리로 옮기거나 작게 해 주세요.`);
      }
    } else if (part.y + part.h > bottom + tol) {
      return fail("PAPER_LOCK_OVERLAP", part, `'${part.label}' 자리가 ${rules.lockName}에 닿아 그림을 만들지 않았습니다. 위로 옮기거나 작게 해 주세요.`);
    }
    const zone = part.zone;
    if (zone && (part.x < zone.left - tol || part.y < zone.top - tol || part.x + part.w > zone.right + tol || part.y + part.h > zone.bottom + tol)) {
      return fail("PAPER_ZONE", part, `'${part.label}' 자리가 ${zone.name} 밖이라 그림을 만들지 않았습니다. ${zone.name} 안으로 옮겨 주세요.`);
    }
  }
  for (const part of moved) {
    if (part.photo) continue;
    const limits = scaleLimits(part, rules);
    if ((part.minPx !== null && part.minPx !== undefined && part.minPx < rules.minTextPx) || part.k < limits.min - 0.0005 || part.k > limits.max + 0.0005) {
      return fail("PAPER_TEXT_SIZE", part, `'${part.label}' 글자 크기가 정한 범위를 벗어나 그림을 만들지 않았습니다. '처음 배치로'를 누르거나 크기를 다시 맞춰 주세요.`);
    }
  }
  // 고정 부품(fixed, 목록지 기준일 줄)은 옮긴 글·로고도 덮지 못한다. 고정 부품이 없는 종이는 이 검사가 없다.
  for (const fixed of parts.filter((part) => part.fixed)) {
    const over = moved.find((part) => !part.photo && part !== fixed && overlaps(part, fixed));
    if (over) return fail("PAPER_TEXT_COVERED", fixed, `'${over.label}' 자리가 '${fixed.label}'을 덮어 그림을 만들지 않았습니다. '${over.label}'을 옮겨 주세요.`);
  }
  for (const photo of parts.filter((part) => part.photo)) {
    for (const part of parts) {
      if (part === photo || part.photo || !overlaps(photo, part)) continue;
      if (part.disclosure || (!rules.photoOverText && !part.decor)) {
        return fail("PAPER_TEXT_COVERED", part, `사진이 '${part.label}' 자리를 덮어 그림을 만들지 않았습니다. 사진을 옮기거나 작게 해 주세요.`);
      }
    }
  }
  return { ok: /** @type {const} */ (true) };
}

// 부품 자리 덮어쓰기(고친 부품만 { [id]: { x, y, k } }). 손대지 않은 부품은 그림 함수의 처음 자리를 쓴다. 비면 처음 배치다.
export function copyOverrides(overrides) {
  /** @type {Record<string, { x: number; y: number; k: number }>} */
  const out = {};
  for (const [id, place] of Object.entries(overrides ?? {})) out[id] = { x: place.x, y: place.y, k: place.k };
  return out;
}
export const isFirstLayout = (overrides) => Object.keys(overrides ?? {}).length === 0;

// 되돌리기 기록(화면 메모리에만). 기록마다 배치 덮어쓰기 한 벌을 둔다. 넣은 사진은 그림 대신 열쇠(pic1 …)와 자리만 남긴다(13위 PR 4, 그림은 편집기가 따로 둠).
/** @typedef {Record<string, { x: number; y: number; k: number }>} PaperOverrides */
/** @typedef {{ undo: PaperOverrides[]; redo: PaperOverrides[]; lastKey: string | null; lastAt: number }} PaperHistory */
/** @returns {PaperHistory} */
export function emptyHistory() {
  return { undo: [], redo: [], lastKey: null, lastAt: Number.NEGATIVE_INFINITY };
}

// 한 단계 남기기. before는 바꾸기 전 배치. key가 같고 앞 단계와 0.6초 안이면(이어 누른 화살표) 앞 단계에 묶는다.
/** @param {PaperHistory} history @param {PaperOverrides} before @param {{ key?: string | null; at?: number }} [step] @returns {PaperHistory} */
export function recordStep(history, before, { key = null, at = 0 } = {}, rules = PAPER_EDIT_RULES) {
  if (key && history.lastKey === key && at - history.lastAt <= rules.mergeMs && history.undo.length > 0) {
    return { ...history, lastAt: at };
  }
  return { undo: [...history.undo, copyOverrides(before)].slice(-rules.undoLimit), redo: [], lastKey: key, lastAt: at };
}

// 되돌리기: 지금 배치를 '다시' 쪽에 넣고 앞 배치를 돌려준다. 없으면 null.
/** @param {PaperHistory} history @param {PaperOverrides} current @returns {{ history: PaperHistory; overrides: PaperOverrides } | null} */
export function undoStep(history, current, rules = PAPER_EDIT_RULES) {
  if (history.undo.length === 0) return null;
  return {
    history: { undo: history.undo.slice(0, -1), redo: [...history.redo, copyOverrides(current)].slice(-rules.undoLimit), lastKey: null, lastAt: Number.NEGATIVE_INFINITY },
    overrides: copyOverrides(history.undo.at(-1)),
  };
}
/** @param {PaperHistory} history @param {PaperOverrides} current @returns {{ history: PaperHistory; overrides: PaperOverrides } | null} */
export function redoStep(history, current, rules = PAPER_EDIT_RULES) {
  if (history.redo.length === 0) return null;
  return {
    history: { undo: [...history.undo, copyOverrides(current)].slice(-rules.undoLimit), redo: history.redo.slice(0, -1), lastKey: null, lastAt: Number.NEGATIVE_INFINITY },
    overrides: copyOverrides(history.redo.at(-1)),
  };
}

// 고른 것 한 줄(aria-live).
export const selectionLine = (label) => (label ? `고른 것: ${label} — 화살표 10px, Shift+화살표 50px, + / − 크기` : "종이 위 글을 누르거나 Tab으로 고르면 옮길 수 있습니다.");
// 잠금 띠가 여럿인 종이(목록지)의 같은 알림.
export const pulledBandsMessage = (/** @type {string[]} */ labels) => `잠근 칸 사이 빈자리·종이 안으로만 옮길 수 있어 ${labels.map((label) => `'${label}'`).join("·")} 자리를 칸 안으로 당겼습니다.`;
export const pulledMessage = (/** @type {string[]} */ labels, /** @type {string} */ lockName = PAPER_EDIT_RULES.lockName) => `${lockName} 위·종이 안으로만 옮길 수 있어 ${labels.map((label) => `'${label}'`).join("·")} 자리를 칸 안으로 당겼습니다.`;
