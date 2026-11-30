// 홍보 종이 편집 칸(대조표 13위 PR 2, 사용자 결정 2026-11-30 "11·13 추천대로"): 같은 그리기 함수로 그린 canvas 위에 부품 손잡이(DOM)만 얹는다(A안).
// 보이는 종이 = 저장되는 PNG. 배치·되돌리기 기록은 이 화면 메모리에만 두고 서버 요청·저장·주소·브라우저 저장소에 넣지 않는다.
// 계산은 순수 함수 src/lib/work/paper-layout.mjs, 그리기는 src/lib/work-done-card.ts(prepareDonePaper)·work-done-shapes.ts(prepareDoneShape)·work-intro-card.ts(prepareIntroPaper)가 한다.
// 13위 PR 3: 부품 목록은 실은 종이(모양)마다 다르고, 배치·되돌리기 기록은 모양마다 따로 기억한다(설계 2.4). 색이 둘로 나뉜 모양의 부품은 자기 색 칸 안에서만 움직이고,
// 자동으로 줄인 그림에서 글자가 처음부터 24px보다 작은 부품은 옮기거나 크기를 바꾸지 못하게 막는다(승인 기준 24px 그대로).
// 키보드: Tab으로 부품 고르기 → 화살표 10px·Shift+화살표 50px, + / − 5%, Esc 고르기 풀기, Ctrl+Z 되돌리기, Ctrl+Shift+Z·Ctrl+Y 다시.
// 휴대폰(979px 이하)은 종이 아래 단추 줄(작게·▲ 위·크게·◀ 왼쪽·▼ 아래·오른쪽 ▶)을 쓴다.
// 13위 PR 4 사진 넣기: '＋ 사진 넣기'(파일 고르기)·PC 붙여넣기(Ctrl+V)로 종이 한 장에 3장까지 넣는다. 사진은 배치 덮어쓰기의 열쇠(pic1 …)와 자리로만 기록하고
// 그림은 모양마다 따로 둔다(되돌리기 기록에는 그림이 없음). 넣기·빼기도 되돌리기 1단계, '처음 배치로'는 사진을 남기고 처음 자리로 옮긴다, Delete는 넣은 사진만 뺀다.
// '얼굴·번호판 가리기'는 가린 그림으로 그 사진을 바꾸고 가리기 전 그림을 버린다(되돌리기 단계가 아니며 풀 수 없음).
// 13위 PR 7b: 잠금 띠가 여럿인 종이(목록지, paper.lockBands)는 부품·사진을 띠 사이 빈 칸으로 당기고, 화살표로 띠에 닿으면 띠 건너편 빈 칸으로 건너뛰며,
// 첫 사진은 가장 높은 빈 칸에 칸에 들 만큼 줄여(40%까지) 둔다. 끄는 동안 띠마다 안내선을 보인다. 고정 부품(fixed)에는 손잡이를 만들지 않는다. 띠가 없으면 모두 지금과 같다.
import {
  PAPER_EDIT_RULES,
  clampPlace,
  copyOverrides,
  dragPlace,
  emptyHistory,
  fitPhotoScale,
  freeArea,
  freeAreas,
  isFirstLayout,
  largestArea,
  nextArea,
  nudgePlace,
  pickArea,
  recordStep,
  redoStep,
  resizePlace,
  scaleLimits,
  selectionLine,
  stepScale,
  undoStep,
  zoneArea,
} from "./work/paper-layout.mjs";
import { PAPER_PHOTO_RULES, isPhotoId, nextPhotoId, photoCountText, photoIds, photoCoverCrop, photoLabel, photoStartPlace, referencedPhotoIds, resetWithPhotos, sameLayout } from "./work/paper-photo.mjs";
import { maskCountText } from "./work/mosaic.mjs";
import { openMaskEditor, type MaskEditor, type MaskState } from "./work-mask-canvas";
import type { EditPaper, PaperPartBox, PaperPhoto, PaperPlace, PaperPlaces } from "./work-paper-compose";
import { cropPhoto, imageFiles, loadPaperPhoto, releasePhoto } from "./work-paper-photo";

// 배치가 바뀌었을 때 화면에 알리는 것: 칸 안으로 당긴 부품 이름과, 끝에 닿아 못 바꾼 까닭(없으면 null).
export type PaperEditChange = { pulled: string[]; note: string | null };
export type PaperEditor = {
  // 편집 종이를 그릴 canvas(prepareDonePaper·prepareDoneShape·prepareIntroPaper에 넘김).
  canvas: HTMLCanvasElement;
  // 준비한 종이를 싣고 그린다. key는 모양 열쇠(예: "done:white")이고, 바뀌면 지금 배치·기록을 그 모양 몫으로 맡기고 새 모양 몫을 꺼낸다.
  // 고친 부품이 칸 밖이면(글이 길어져 커진 경우 등) 칸 안으로 당기고 그 이름을 돌려준다.
  load: (paper: EditPaper, alt: string, key?: string) => string[];
  overrides: () => PaperPlaces;
  // 넣은 사진(자리는 overrides의 같은 열쇠). 그림 함수(renderDoneShape·renderIntroCard)에 넘긴다.
  photos: () => PaperPhoto[];
  // 모든 모양의 배치·기록·고르기를 처음으로(화면을 다시 열 때).
  clear: () => void;
};

type Drag = { id: string; corner: string | null; pointerId: number; sx: number; sy: number; start: PaperPartBox; before: PaperPlaces; moved: boolean; pulled: boolean; note: string | null };
type Fit = { place: PaperPlace; box: PaperPartBox; pulled: boolean; fits: boolean };
type History = ReturnType<typeof emptyHistory>;
// 넣은 사진의 그림과 처음 자리('처음 배치로'). label은 넣은 차례에 따라 그릴 때 붙인다.
type Stored = { image: HTMLCanvasElement; w: number; h: number; first: PaperPlace };
// 되돌리기 기록이 가리키는 사진까지 메모리에 두는 그림 수의 끝. 넘으면 가장 오래된 되돌리기 단계부터 버린다(큰 그림이 쌓이지 않게).
const KEEP_PHOTOS = PAPER_PHOTO_RULES.maxCount * 2;
// 붙여넣기(Ctrl+V)는 마지막으로 누르거나 고른 편집 칸이 받는다(한 화면에 편집 칸이 둘).
let lastHost: HTMLElement | null = null;

const CORNERS = ["nw", "ne", "sw", "se"] as const;
const ARROWS: Record<string, "up" | "down" | "left" | "right"> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const pct = (value: number, whole: number) => `${(value / whole) * 100}%`;

export function createPaperEditor(host: HTMLElement, onChange: (change: PaperEditChange) => void): PaperEditor | null {
  const canvas = host.querySelector<HTMLCanvasElement>("[data-edit-canvas]");
  const sheet = host.querySelector<HTMLElement>("[data-edit-paper]");
  const layer = host.querySelector<HTMLElement>("[data-edit-parts]");
  const guide = host.querySelector<HTMLElement>("[data-edit-guide]");
  const line = host.querySelector<HTMLElement>("[data-edit-sel]");
  const undoButton = host.querySelector<HTMLButtonElement>('[data-edit-act="undo"]');
  const redoButton = host.querySelector<HTMLButtonElement>('[data-edit-act="redo"]');
  const resetButton = host.querySelector<HTMLButtonElement>('[data-edit-act="reset"]');
  const photoAdd = host.querySelector<HTMLButtonElement>("[data-edit-photo-add]");
  const photoInput = host.querySelector<HTMLInputElement>("[data-edit-photo-input]");
  const photoRemove = host.querySelector<HTMLButtonElement>("[data-edit-photo-remove]");
  const photoMask = host.querySelector<HTMLButtonElement>("[data-edit-photo-mask]");
  const photoCount = host.querySelector<HTMLElement>("[data-edit-photo-count]");
  if (!canvas || !sheet || !layer || !guide || !line || !undoButton || !redoButton || !resetButton || !photoAdd || !photoInput || !photoRemove || !photoMask || !photoCount) return null;
  const countTail = photoCount.textContent?.split(" · ").slice(1).join(" · ") ?? "";
  const { width: W, height: H } = PAPER_EDIT_RULES;

  let paper: EditPaper | null = null;
  let overrides: PaperPlaces = {};
  let history: History = emptyHistory();
  let boxes: PaperPartBox[] = [];
  let selected: string | null = null;
  let drag: Drag | null = null;
  let frame = 0;
  // 사진을 읽는 중(그동안 '＋ 사진 넣기'를 막음).
  let adding = false;
  // 모양마다 맡겨 둔 배치·기록(화면 메모리에만). 지금 모양 몫은 overrides·history에 있다.
  let shapeKey: string | null = null;
  // 넣은 사진 그림(지금 모양 몫). nextPhoto는 그 모양에서 늘기만 하는 사진 번호.
  let store = new Map<string, Stored>();
  let nextPhoto = 1;
  const memory = new Map<string, { overrides: PaperPlaces; history: History; store: Map<string, Stored>; nextPhoto: number }>();

  // 배치 덮어쓰기(places)에 있는 사진만, 넣은 차례로 이름('사진 1' …)을 붙인다.
  const photosFor = (places: PaperPlaces): PaperPhoto[] => photoIds(places).flatMap((id: string, index: number) => {
    const stored = store.get(id);
    return stored ? [{ id, label: photoLabel(index), image: stored.image, w: stored.w, h: stored.h }] : [];
  });
  const firsts = () => Object.fromEntries([...store].map(([id, stored]) => [id, stored.first]));

  // 부품 손잡이: 그리는 차례 = Tab 차례. 이름표와 모서리 손잡이 4개(겉 14px, 누르는 곳 44px)는 고른 부품에만 보인다.
  // 단추 이름은 안의 숨긴 글(sr-only)에서 온다. aria-label로 달면 같은 이름의 입력칸('단지 이름'·'안내 글' 등)과 이름표로 겹친다.
  // 실은 종이의 부품 목록이 바뀌면(모양을 바꿈) 손잡이를 다시 만든다.
  const parts = new Map<string, HTMLElement>();
  const makePart = (id: string, label: string): HTMLElement => {
    const el = document.createElement("div");
    el.className = "paper-edit__part";
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    el.setAttribute("aria-pressed", "false");
    el.dataset.editPart = id;
    const name = document.createElement("span");
    name.className = "sr-only";
    name.dataset.editName = "";
    name.textContent = label;
    el.append(name);
    const tag = document.createElement("span");
    tag.className = "paper-edit__tag";
    tag.setAttribute("aria-hidden", "true");
    tag.textContent = label;
    el.append(tag);
    for (const corner of CORNERS) {
      const handle = document.createElement("span");
      handle.className = "paper-edit__handle";
      handle.dataset.corner = corner;
      handle.setAttribute("aria-hidden", "true");
      el.append(handle);
    }
    parts.set(id, el);
    listen(id, el);
    return el;
  };
  // 목록이 바뀐 곳만 고친다(사진을 넣거나 빼도 다른 손잡이는 그대로 두어 키보드 자리를 잃지 않음).
  const buildParts = (all: PaperPartBox[]) => {
    const list = all.filter((box) => !box.fixed);
    const want = new Set(list.map((box) => box.id));
    for (const [id, el] of parts) {
      if (!want.has(id)) { el.remove(); parts.delete(id); }
    }
    list.forEach((box, index) => {
      const el = parts.get(box.id) ?? makePart(box.id, box.label);
      const at = layer.children[index] ?? null;
      if (at !== el) layer.insertBefore(el, at);
    });
    if (selected && !want.has(selected)) selected = null;
  };

  const boxOf = (id: string) => boxes.find((box) => box.id === id) ?? null;
  const labelOf = (id: string) => boxOf(id)?.label ?? id;
  // 처음부터 글자가 24px보다 작은 부품(자동으로 줄인 그림): 옮기거나 크기를 바꾸면 그림을 만들 수 없으므로 손대기 전에 막는다.
  const tooSmall = (box: PaperPartBox) => box.minPx !== null && box.minPx < PAPER_EDIT_RULES.minTextPx;
  const smallLine = (box: PaperPartBox) => `'${box.label}' 글자가 종이에 맞추느라 ${PAPER_EDIT_RULES.minTextPx}px보다 작게 줄어 있어 옮기거나 크기를 바꿀 수 없습니다. 글을 줄이면 글자가 커집니다.`;

  const resetTarget = () => resetWithPhotos(overrides, firsts());
  const syncPhotos = () => {
    const count = photoIds(overrides).length;
    photoAdd.disabled = !paper || adding || count >= PAPER_PHOTO_RULES.maxCount;
    const photo = Boolean(selected && isPhotoId(selected));
    photoRemove.disabled = !photo;
    photoMask.disabled = !photo;
    photoCount.textContent = [photoCountText(count), countTail].filter(Boolean).join(" · ");
  };
  const syncButtons = () => {
    undoButton.disabled = history.undo.length === 0;
    redoButton.disabled = history.redo.length === 0;
    resetButton.disabled = isFirstLayout(overrides) || sameLayout(overrides, resetTarget());
    syncPhotos();
  };
  const syncSelection = () => {
    for (const [id, el] of parts) {
      const on = id === selected;
      el.classList.toggle("is-selected", on);
      el.setAttribute("aria-pressed", String(on));
    }
    line.textContent = selectionLine(selected ? labelOf(selected) : null) + (selected && isPhotoId(selected) ? " · Delete 빼기" : "");
    syncPhotos();
  };

  // 그리기: 같은 함수로 canvas를 다시 그리고, 돌려받은 겉 네모에 손잡이를 맞춘다.
  const paint = () => {
    frame = 0;
    if (!paper) return;
    boxes = paper.draw(overrides, photosFor(overrides)).parts;
    buildParts(boxes);
    for (const box of boxes) {
      const el = parts.get(box.id);
      if (!el) continue;
      el.style.left = pct(box.x, W);
      el.style.top = pct(box.y, H);
      el.style.width = pct(box.w, W);
      el.style.height = pct(box.h, H);
      const name = el.querySelector("[data-edit-name]");
      if (name) name.textContent = box.label;
      // 이름표는 부품 위에 두고, 종이 위 끝에 붙은 부품은 아래에, 오른쪽 절반의 부품은 오른쪽 끝에 맞춘다(종이 밖으로 나가지 않게).
      el.classList.toggle("is-near-top", box.y < 80);
      el.classList.toggle("is-right", box.x > W / 2);
      const tag = el.querySelector(".paper-edit__tag");
      if (tag) tag.textContent = box.label;
    }
    sheet.dataset.lockTop = String(paper.lockTop);
    const gap = PAPER_EDIT_RULES.lockGap;
    const lines = paper.lockBands?.length ? paper.lockBands.flatMap((band) => [band.top - gap, band.bottom + gap]).filter((y) => y > 0 && y < H) : [paper.lockTop - gap];
    guide.style.top = pct(lines[0] ?? paper.lockTop - gap, H);
    for (const el of extraGuides.splice(Math.max(0, lines.length - 1))) el.remove();
    while (extraGuides.length < lines.length - 1) {
      const el = guide.cloneNode() as HTMLElement;
      delete el.dataset.editGuide;
      el.dataset.editGuideExtra = "";
      (extraGuides.at(-1) ?? guide).after(el);
      extraGuides.push(el);
    }
    extraGuides.forEach((el, index) => { el.style.top = pct(lines[index + 1], H); });
    syncButtons();
    syncSelection();
  };
  // 띠가 여럿인 종이의 둘째부터 안내선(첫 안내선을 본떠 만듦).
  const extraGuides: HTMLElement[] = [];
  const areasOf = (next: EditPaper) => (next.lockBands?.length ? freeAreas(next.lockTop, next.lockBands) : null);
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };

  // 바라는 자리(want)에 두었을 때의 겉 네모를 재고 칸 안으로 당긴다. 크기는 그대로, 자리만 옮긴다.
  // 색이 둘로 나뉜 모양의 부품은 종이 자유 칸과 자기 색 칸이 겹친 곳 안으로 당긴다.
  const fit = (id: string, want: PaperPlace, base: PaperPlaces = overrides): Fit | null => {
    if (!paper) return null;
    const places = { ...base, [id]: want };
    const box = paper.measure(places, photosFor(places)).find((item) => item.id === id);
    if (!box) return null;
    const areas = areasOf(paper);
    const clamped = clampPlace(box, zoneArea(areas ? pickArea(box, areas) : freeArea(paper.lockTop), box.zone));
    return { place: { x: clamped.x, y: clamped.y, k: want.k }, box, pulled: clamped.pulled, fits: clamped.fits };
  };
  // 크기를 바꾼 자리가 쓸 수 있는지: 종이 칸에 다 들어가고 가장 작은 글자가 24px 이상이어야 한다(줄인 뒤 다시 잰 값).
  const sizeProblem = (result: Fit | null) => {
    if (!result) return "그 크기로는 바꿀 수 없습니다.";
    if (!result.fits) return `'${result.box.label}' 부품은 종이에 더 크게 들어가지 않습니다.`;
    if (result.box.minPx !== null && result.box.minPx < PAPER_EDIT_RULES.minTextPx) return `'${result.box.label}' 글자가 ${PAPER_EDIT_RULES.minTextPx}px보다 작아져 더 줄일 수 없습니다.`;
    return null;
  };

  // 어디에서도 가리키지 않는 사진 그림은 바로 푼다. 되돌리기 기록까지 셈해 그림이 KEEP_PHOTOS장을 넘으면 오래된 되돌리기 단계부터 버린다.
  const prune = () => {
    let keep = referencedPhotoIds(overrides, history);
    while (keep.size > KEEP_PHOTOS && history.undo.length > 0) {
      history = { ...history, undo: history.undo.slice(1) };
      keep = referencedPhotoIds(overrides, history);
    }
    for (const [id, stored] of store) {
      if (!keep.has(id)) { releasePhoto(stored.image); store.delete(id); }
    }
  };
  const commit = (before: PaperPlaces, change: PaperEditChange, key: string | null = null) => {
    history = recordStep(history, before, { key, at: performance.now() });
    prune();
    paint();
    onChange(change);
  };

  // 옮기기(화살표·단추).
  const nudge = (id: string, direction: "up" | "down" | "left" | "right", big: boolean) => {
    const box = boxOf(id);
    if (!box) return;
    if (tooSmall(box)) { line.textContent = smallLine(box); return; }
    let result = fit(id, nudgePlace({ x: box.x, y: box.y, k: box.k }, direction, big));
    if (!result) return;
    const areas = paper ? areasOf(paper) : null;
    if (areas && result.place.x === box.x && result.place.y === box.y && (direction === "up" || direction === "down")) {
      const area = nextArea(box, areas, direction);
      if (area) result = fit(id, { x: box.x, y: direction === "down" ? area.top : Math.floor(area.bottom - box.h), k: box.k });
      if (!result) return;
    }
    if (result.place.x === box.x && result.place.y === box.y) {
      if (areas) {
        line.textContent = `'${box.label}' 부품은 더 옮길 수 없습니다. 종이 가장자리와 잠근 칸에서 16px 떨어진 빈자리까지만 갑니다.`;
        return;
      }
      const lockName = paper?.lockName ?? PAPER_EDIT_RULES.lockName;
      line.textContent = box.zone
        ? `'${box.label}' 부품은 더 옮길 수 없습니다. ${box.zone.name} 안에서, 종이 가장자리와 ${lockName} 위 16px까지만 갑니다.`
        : `'${box.label}' 부품은 더 옮길 수 없습니다. 종이 가장자리와 ${lockName} 위 16px까지만 갑니다.`;
      return;
    }
    const before = copyOverrides(overrides);
    overrides = { ...overrides, [id]: result.place };
    commit(before, { pulled: result.pulled ? [box.label] : [], note: null }, `move:${id}`);
  };
  // 크기(+ / −·단추): 5%씩, 왼쪽 위 자리는 그대로.
  const scale = (id: string, direction: 1 | -1) => {
    const box = boxOf(id);
    if (!box) return;
    if (tooSmall(box)) { line.textContent = smallLine(box); return; }
    const limits = scaleLimits(box);
    const step = stepScale(box.k, direction, limits);
    if (step.k === box.k) {
      line.textContent = direction > 0
        ? `'${box.label}' 부품은 더 키울 수 없습니다(처음 크기의 ${Math.round(limits.max * 100)}%까지).`
        : box.photo
          ? `'${box.label}' 부품은 더 줄일 수 없습니다(처음 크기의 ${Math.round(limits.min * 100)}%까지).`
          : `'${box.label}' 부품은 더 줄일 수 없습니다(글자 ${PAPER_EDIT_RULES.minTextPx}px·처음 크기의 ${Math.round(limits.min * 100)}%까지).`;
      return;
    }
    const result = fit(id, { x: box.x, y: box.y, k: step.k });
    const problem = sizeProblem(result);
    if (problem || !result) {
      line.textContent = problem;
      return;
    }
    const before = copyOverrides(overrides);
    overrides = { ...overrides, [id]: result.place };
    commit(before, { pulled: result.pulled ? [box.label] : [], note: null });
  };

  const select = (id: string | null) => {
    selected = id;
    syncSelection();
  };

  // 되돌리기·다시·처음 배치로(처음 배치로도 되돌리기 1단계).
  const undo = () => {
    const step = undoStep(history, overrides);
    if (!step) return;
    history = step.history;
    overrides = step.overrides;
    paint();
    onChange({ pulled: [], note: null });
  };
  const redo = () => {
    const step = redoStep(history, overrides);
    if (!step) return;
    history = step.history;
    overrides = step.overrides;
    paint();
    onChange({ pulled: [], note: null });
  };
  // 처음 배치로: 글 부품은 처음 자리, 넣은 사진은 남기고 넣었을 때의 자리로(명시사항 띠가 올라왔으면 칸 안으로 당김).
  const reset = () => {
    let target = resetTarget();
    for (const id of photoIds(target)) {
      const result = fit(id, target[id], target);
      if (result) target = { ...target, [id]: result.place };
    }
    if (sameLayout(overrides, target)) return;
    const before = copyOverrides(overrides);
    overrides = target;
    commit(before, { pulled: [], note: null });
  };

  // 사진 넣기: 하나씩 읽어 종이 가운데(둘째부터 40px씩 비켜)에 둔다. 넣을 때마다 되돌리기 1단계. 모양을 바꾸는 중이면 그만둔다.
  const addPhotos = async (files: File[]) => {
    if (!paper || adding || files.length === 0) return;
    adding = true;
    syncPhotos();
    const key = shapeKey;
    let added: string | null = null;
    let problem: string | null = null;
    try {
      for (const file of files) {
        const count = photoIds(overrides).length;
        const loaded = await loadPaperPhoto(file, count);
        if (!loaded.ok) { problem = loaded.error.message; break; }
        if (!paper || key !== shapeKey) { releasePhoto(loaded.canvas); break; }
        const id = nextPhotoId(nextPhoto);
        nextPhoto += 1;
        const areas = areasOf(paper);
        const area = areas ? largestArea(areas) : freeArea(paper.lockTop);
        // '사진 배경'(13위 PR 6)은 첫 사진의 가운데를 잘라 아래 띠 위 칸을 꼭 채운다(그 크기가 배율 1). 다른 모양·둘째부터는 가운데 긴 변 360px.
        let image = loaded.canvas;
        let size = { w: loaded.w, h: loaded.h };
        let first: PaperPlace | null = null;
        if (count === 0 && paper.photoFillBottom !== undefined) {
          const crop = photoCoverCrop({ width: loaded.canvas.width, height: loaded.canvas.height }, { ...area, bottom: Math.min(area.bottom, paper.photoFillBottom - PAPER_EDIT_RULES.lockGap) });
          const cut = crop ? cropPhoto(loaded.canvas, crop) : null;
          if (crop && cut) {
            image = cut;
            size = { w: crop.w, h: crop.h };
            first = crop.place;
          }
        }
        if (!first && areas) {
          const k = fitPhotoScale(size, area);
          first = { ...photoStartPlace({ w: size.w * k, h: size.h * k }, area, count), k };
        }
        first ??= photoStartPlace(size, area, count);
        store.set(id, { image, w: size.w, h: size.h, first });
        const before = copyOverrides(overrides);
        overrides = { ...overrides, [id]: first };
        selected = id;
        commit(before, { pulled: [], note: null });
        added = id;
      }
    } finally {
      adding = false;
      syncPhotos();
    }
    if (added) parts.get(added)?.focus({ preventScroll: true });
    if (problem) line.textContent = problem;
  };
  // 사진 빼기(단추·Delete): 되돌리기로 다시 넣을 수 있다. 글 부품은 뺄 수 없다.
  const removePhoto = (id: string) => {
    if (!isPhotoId(id) || !overrides[id]) return;
    const before = copyOverrides(overrides);
    const rest = { ...overrides };
    delete rest[id];
    overrides = rest;
    selected = null;
    commit(before, { pulled: [], note: null });
    line.textContent = "넣은 사진 하나를 뺐습니다. '되돌리기'로 다시 넣을 수 있습니다.";
    (photoAdd.disabled ? undoButton : photoAdd).focus({ preventScroll: true });
  };
  photoAdd.addEventListener("click", () => photoInput.click());
  photoInput.addEventListener("change", () => {
    const files = [...(photoInput.files ?? [])];
    photoInput.value = "";
    void addPhotos(files);
  });
  photoRemove.addEventListener("click", () => { if (selected) removePhoto(selected); });
  // 붙여넣기: 이 편집 칸이 보이고, 입력칸이 아닌 곳에서 이 칸을 마지막으로 썼을 때만 받는다. 글만 붙여넣으면 아무것도 하지 않는다.
  host.addEventListener("pointerdown", () => { lastHost = host; }, true);
  host.addEventListener("focusin", () => { lastHost = host; });
  document.addEventListener("paste", (event) => {
    if (!paper || host.closest("[hidden]")) return;
    const active = document.activeElement as HTMLElement | null;
    if (active?.closest("input, textarea, select, [contenteditable]")) return;
    if (!(active && host.contains(active)) && lastHost !== host) return;
    const files = imageFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    void addPhotos(files);
  });

  // 가리기 창: 고른 사진의 그림을 열고, '가린 사진으로 바꾸기'를 누르면 칠한 그림의 사본으로 그 사진을 바꾼다.
  const mask = host.querySelector<HTMLDialogElement>("[data-edit-mask]");
  const maskCanvas = host.querySelector<HTMLCanvasElement>("[data-edit-mask-canvas]");
  const maskWait = host.querySelector<HTMLElement>("[data-edit-mask-wait]");
  const maskCount = host.querySelector<HTMLElement>("[data-edit-mask-count]");
  const maskUndo = host.querySelector<HTMLButtonElement>("[data-edit-mask-undo]");
  const maskRedo = host.querySelector<HTMLButtonElement>("[data-edit-mask-redo]");
  const maskClear = host.querySelector<HTMLButtonElement>("[data-edit-mask-clear]");
  const maskApply = host.querySelector<HTMLButtonElement>("[data-edit-mask-apply]");
  let maskEditor: MaskEditor | null = null;
  let maskTarget: { id: string; key: string | null } | null = null;
  let maskSequence = 0;
  const renderMask = (state: MaskState) => {
    const count = state.boxes.length;
    if (maskCount) maskCount.textContent = maskCountText(count);
    if (maskUndo) maskUndo.disabled = count === 0;
    if (maskRedo) maskRedo.disabled = state.redo.length === 0;
    if (maskClear) maskClear.disabled = count === 0;
    if (maskApply) maskApply.disabled = count === 0;
  };
  const closeMask = () => {
    maskSequence += 1;
    maskEditor?.destroy();
    maskEditor = null;
    if (maskCanvas) { maskCanvas.hidden = true; maskCanvas.width = 0; maskCanvas.height = 0; }
    if (mask?.open) mask.close();
  };
  const openMask = async (id: string) => {
    const stored = store.get(id);
    if (!mask || !maskCanvas || !maskWait || !stored) return;
    const sequence = ++maskSequence;
    maskTarget = { id, key: shapeKey };
    maskWait.hidden = false;
    maskWait.textContent = "사진을 준비하고 있습니다…";
    maskCanvas.hidden = true;
    renderMask({ boxes: [], redo: [] });
    mask.showModal();
    try {
      const next = await openMaskEditor(maskCanvas, stored.image, { onChange: renderMask, cancelled: () => sequence !== maskSequence });
      if (sequence !== maskSequence) { next.destroy(); return; }
      maskEditor = next;
      maskWait.hidden = true;
      maskCanvas.hidden = false;
    } catch {
      if (sequence !== maskSequence) return;
      maskWait.textContent = "사진을 준비하지 못했습니다. '그만두기'를 누른 뒤 다시 해 주세요.";
    }
  };
  const applyMask = () => {
    const target = maskTarget;
    const editorNow = maskEditor;
    if (!target || !editorNow || editorNow.state().boxes.length === 0) return;
    const count = editorNow.state().boxes.length;
    const stored = target.key === shapeKey ? store.get(target.id) : undefined;
    if (stored) {
      // 칠한 결과는 편집기를 닫으면 지워지므로 새 canvas에 옮긴 뒤 닫는다. 가리기 전 그림은 버린다.
      const copy = document.createElement("canvas");
      copy.width = editorNow.result.width;
      copy.height = editorNow.result.height;
      copy.getContext("2d")?.drawImage(editorNow.result, 0, 0);
      releasePhoto(stored.image);
      store.set(target.id, { ...stored, image: copy });
    }
    closeMask();
    if (!stored) return;
    selected = target.id;
    paint();
    onChange({ pulled: [], note: null });
    // 손잡이에 초점을 돌려주면 고른 것 한 줄이 다시 쓰이므로 알림은 그 뒤에 쓴다.
    parts.get(target.id)?.focus({ preventScroll: true });
    line.textContent = `'${labelOf(target.id)}'의 ${count}곳을 가렸습니다. 가린 것은 '되돌리기'로 풀 수 없습니다.`;
  };
  photoMask.addEventListener("click", () => { if (selected && isPhotoId(selected)) void openMask(selected); });
  maskUndo?.addEventListener("click", () => maskEditor?.undo());
  maskRedo?.addEventListener("click", () => maskEditor?.redo());
  maskClear?.addEventListener("click", () => maskEditor?.clear());
  maskApply?.addEventListener("click", applyMask);
  host.querySelector("[data-edit-mask-close]")?.addEventListener("click", () => {
    const id = maskTarget?.id;
    closeMask();
    (id ? parts.get(id) : null)?.focus({ preventScroll: true });
  });
  // Esc로 닫혀도 비트맵·canvas 메모리를 푼다.
  mask?.addEventListener("close", () => {
    if (maskEditor || (maskCanvas && maskCanvas.width > 0)) closeMask();
  });
  undoButton.addEventListener("click", undo);
  redoButton.addEventListener("click", redo);
  resetButton.addEventListener("click", reset);

  // Ctrl+Z·Ctrl+Shift+Z·Ctrl+Y: 편집 칸 안에서만(입력칸의 되돌리기는 입력칸에 맡긴다).
  host.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === "z" && !event.shiftKey) { event.preventDefault(); undo(); }
    else if ((key === "z" && event.shiftKey) || key === "y") { event.preventDefault(); redo(); }
  });

  const listen = (id: string, el: HTMLElement) => {
    el.addEventListener("focus", () => select(id));
    el.addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const arrow = ARROWS[event.key];
      if (arrow) { event.preventDefault(); select(id); nudge(id, arrow, event.shiftKey); return; }
      if (event.key === "+" || event.key === "=") { event.preventDefault(); select(id); scale(id, 1); return; }
      if (event.key === "-" || event.key === "−" || event.key === "_") { event.preventDefault(); select(id); scale(id, -1); return; }
      if (event.key === "Escape") { event.preventDefault(); select(null); return; }
      if (event.key === " " || event.key === "Enter") { event.preventDefault(); select(id); return; }
      // Delete·Backspace는 넣은 사진만 뺀다. 글 부품은 뺄 수 없다.
      if ((event.key === "Delete" || event.key === "Backspace") && isPhotoId(id)) { event.preventDefault(); removePhoto(id); }
    });
    // 끌기·모서리 손잡이: 누른 자리에서 그림 px만큼(화면 px × 1080 / 보이는 폭) 옮긴다. 손을 떼면 1단계로 남긴다.
    el.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !paper) return;
      const box = boxOf(id);
      if (!box) return;
      const handle = (event.target as HTMLElement).closest<HTMLElement>("[data-corner]");
      event.preventDefault();
      select(id);
      el.focus({ preventScroll: true });
      if (tooSmall(box)) { line.textContent = smallLine(box); return; }
      drag = { id, corner: handle?.dataset.corner ?? null, pointerId: event.pointerId, sx: event.clientX, sy: event.clientY, start: { ...box }, before: copyOverrides(overrides), moved: false, pulled: false, note: null };
      el.setPointerCapture?.(event.pointerId);
      el.classList.add("is-dragging");
      sheet.classList.add("is-dragging");
    });
    el.addEventListener("pointermove", (event) => {
      if (!drag || drag.id !== id || drag.pointerId !== event.pointerId) return;
      const ratio = W / Math.max(1, canvas.getBoundingClientRect().width);
      const dx = (event.clientX - drag.sx) * ratio;
      const dy = (event.clientY - drag.sy) * ratio;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      let result: Fit | null;
      if (drag.corner) {
        const next = resizePlace(drag.start, drag.corner, dx, scaleLimits(drag.start));
        result = fit(id, { x: next.x, y: next.y, k: next.k });
        const problem = sizeProblem(result);
        // 칸에 못 들어가거나 글자가 24px 밑이면 그 크기로 바꾸지 않고 마지막으로 쓸 수 있던 크기를 둔다.
        if (problem) { drag.note = problem; return; }
        const limits = scaleLimits(drag.start);
        drag.note = next.limited ? `'${drag.start.label}' 크기는 처음 크기의 ${Math.round(limits.min * 100)}% ~ ${Math.round(limits.max * 100)}%까지입니다.` : null;
      } else {
        result = fit(id, dragPlace(drag.start, dx, dy));
      }
      if (!result) return;
      if (result.pulled) drag.pulled = true;
      overrides = { ...overrides, [id]: result.place };
      schedule();
    });
    const end = (event: PointerEvent) => {
      if (!drag || drag.id !== id || drag.pointerId !== event.pointerId) return;
      const done = drag;
      drag = null;
      el.classList.remove("is-dragging");
      sheet.classList.remove("is-dragging");
      if (el.hasPointerCapture?.(event.pointerId)) el.releasePointerCapture(event.pointerId);
      if (!done.moved) return;
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      commit(done.before, { pulled: done.pulled ? [done.start.label] : [], note: done.note });
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  // 휴대폰 단추 줄: 고른 부품에 쓴다. 고른 것이 없으면 고르라고 알린다.
  for (const button of host.querySelectorAll<HTMLButtonElement>("[data-edit-nudge]")) {
    button.addEventListener("click", () => {
      if (!selected) { line.textContent = selectionLine(null); return; }
      const act = button.dataset.editNudge;
      if (act === "bigger") scale(selected, 1);
      else if (act === "smaller") scale(selected, -1);
      else if (act === "up" || act === "down" || act === "left" || act === "right") nudge(selected, act, false);
    });
  }

  syncButtons();
  syncSelection();

  return {
    canvas,
    load: (next, alt, key = "") => {
      if (key !== shapeKey) {
        if (shapeKey !== null) memory.set(shapeKey, { overrides, history, store, nextPhoto });
        if (mask?.open) closeMask();
        const kept = memory.get(key);
        overrides = kept?.overrides ?? {};
        history = kept?.history ?? emptyHistory();
        store = kept?.store ?? new Map();
        nextPhoto = kept?.nextPhoto ?? 1;
        shapeKey = key;
        selected = null;
        drag = null;
      }
      paper = next;
      buildParts(next.measure(overrides, photosFor(overrides)));
      canvas.setAttribute("aria-label", alt);
      // 글이 길어져 고친 부품이 커졌으면 왼쪽 위 자리를 그대로 두고 다시 칸 안으로 당긴다(2.2 ⑥). 자동으로 당긴 것은 기록에 남기지 않는다.
      const pulled: string[] = [];
      for (const id of Object.keys(overrides)) {
        const own = overrides[id];
        if (!own) continue;
        const result = fit(id, own);
        if (result?.pulled) {
          overrides = { ...overrides, [id]: result.place };
          pulled.push(result.box.label);
        }
      }
      if (frame) { cancelAnimationFrame(frame); frame = 0; }
      paint();
      return pulled;
    },
    overrides: () => copyOverrides(overrides),
    photos: () => photosFor(overrides),
    clear: () => {
      if (mask?.open) closeMask();
      for (const kept of [...memory.values(), { store }]) for (const stored of kept.store.values()) releasePhoto(stored.image);
      memory.clear();
      store = new Map();
      nextPhoto = 1;
      overrides = {};
      history = emptyHistory();
      selected = null;
      drag = null;
      if (paper) paint();
      else { syncButtons(); syncSelection(); }
    },
  };
}
