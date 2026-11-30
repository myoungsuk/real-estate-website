// 홍보 종이 편집 칸(대조표 13위 PR 2, 사용자 결정 2026-11-30 "11·13 추천대로"): 같은 그리기 함수로 그린 canvas 위에 부품 손잡이(DOM)만 얹는다(A안).
// 보이는 종이 = 저장되는 PNG. 배치·되돌리기 기록은 이 화면 메모리에만 두고 서버 요청·저장·주소·브라우저 저장소에 넣지 않는다.
// 계산은 순수 함수 src/lib/work/paper-layout.mjs, 그리기는 src/lib/work-done-card.ts(prepareDonePaper)·work-done-shapes.ts(prepareDoneShape)·work-intro-card.ts(prepareIntroPaper)가 한다.
// 13위 PR 3: 부품 목록은 실은 종이(모양)마다 다르고, 배치·되돌리기 기록은 모양마다 따로 기억한다(설계 2.4). 색이 둘로 나뉜 모양의 부품은 자기 색 칸 안에서만 움직이고,
// 자동으로 줄인 그림에서 글자가 처음부터 24px보다 작은 부품은 옮기거나 크기를 바꾸지 못하게 막는다(승인 기준 24px 그대로).
// 키보드: Tab으로 부품 고르기 → 화살표 10px·Shift+화살표 50px, + / − 5%, Esc 고르기 풀기, Ctrl+Z 되돌리기, Ctrl+Shift+Z·Ctrl+Y 다시.
// 휴대폰(979px 이하)은 종이 아래 단추 줄(작게·▲ 위·크게·◀ 왼쪽·▼ 아래·오른쪽 ▶)을 쓴다.
import {
  PAPER_EDIT_RULES,
  clampPlace,
  copyOverrides,
  dragPlace,
  emptyHistory,
  freeArea,
  isFirstLayout,
  nudgePlace,
  recordStep,
  redoStep,
  resizePlace,
  scaleLimits,
  selectionLine,
  stepScale,
  undoStep,
  zoneArea,
} from "./work/paper-layout.mjs";
import type { EditPaper, PaperPartBox, PaperPlace, PaperPlaces } from "./work-paper-compose";

// 배치가 바뀌었을 때 화면에 알리는 것: 칸 안으로 당긴 부품 이름과, 끝에 닿아 못 바꾼 까닭(없으면 null).
export type PaperEditChange = { pulled: string[]; note: string | null };
export type PaperEditor = {
  // 편집 종이를 그릴 canvas(prepareDonePaper·prepareDoneShape·prepareIntroPaper에 넘김).
  canvas: HTMLCanvasElement;
  // 준비한 종이를 싣고 그린다. key는 모양 열쇠(예: "done:white")이고, 바뀌면 지금 배치·기록을 그 모양 몫으로 맡기고 새 모양 몫을 꺼낸다.
  // 고친 부품이 칸 밖이면(글이 길어져 커진 경우 등) 칸 안으로 당기고 그 이름을 돌려준다.
  load: (paper: EditPaper, alt: string, key?: string) => string[];
  overrides: () => PaperPlaces;
  // 모든 모양의 배치·기록·고르기를 처음으로(화면을 다시 열 때).
  clear: () => void;
};

type Drag = { id: string; corner: string | null; pointerId: number; sx: number; sy: number; start: PaperPartBox; before: PaperPlaces; moved: boolean; pulled: boolean; note: string | null };
type Fit = { place: PaperPlace; box: PaperPartBox; pulled: boolean; fits: boolean };
type History = ReturnType<typeof emptyHistory>;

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
  if (!canvas || !sheet || !layer || !guide || !line || !undoButton || !redoButton || !resetButton) return null;
  const { width: W, height: H } = PAPER_EDIT_RULES;

  let paper: EditPaper | null = null;
  let overrides: PaperPlaces = {};
  let history: History = emptyHistory();
  let boxes: PaperPartBox[] = [];
  let selected: string | null = null;
  let drag: Drag | null = null;
  let frame = 0;
  // 모양마다 맡겨 둔 배치·기록(화면 메모리에만). 지금 모양 몫은 overrides·history에 있다.
  let shapeKey: string | null = null;
  const memory = new Map<string, { overrides: PaperPlaces; history: History }>();

  // 부품 손잡이: 그리는 차례 = Tab 차례. 이름표와 모서리 손잡이 4개(겉 14px, 누르는 곳 44px)는 고른 부품에만 보인다.
  // 단추 이름은 안의 숨긴 글(sr-only)에서 온다. aria-label로 달면 같은 이름의 입력칸('단지 이름'·'안내 글' 등)과 이름표로 겹친다.
  // 실은 종이의 부품 목록이 바뀌면(모양을 바꿈) 손잡이를 다시 만든다.
  const parts = new Map<string, HTMLElement>();
  const makePart = (id: string, label: string) => {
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
    layer.append(el);
    parts.set(id, el);
    listen(id, el);
  };
  const buildParts = (list: PaperPartBox[]) => {
    if (list.length === parts.size && list.every((box, index) => [...parts.keys()][index] === box.id)) return;
    for (const el of parts.values()) el.remove();
    parts.clear();
    for (const box of list) makePart(box.id, box.label);
  };

  const boxOf = (id: string) => boxes.find((box) => box.id === id) ?? null;
  const labelOf = (id: string) => boxOf(id)?.label ?? id;
  // 처음부터 글자가 24px보다 작은 부품(자동으로 줄인 그림): 옮기거나 크기를 바꾸면 그림을 만들 수 없으므로 손대기 전에 막는다.
  const tooSmall = (box: PaperPartBox) => box.minPx !== null && box.minPx < PAPER_EDIT_RULES.minTextPx;
  const smallLine = (box: PaperPartBox) => `'${box.label}' 글자가 종이에 맞추느라 ${PAPER_EDIT_RULES.minTextPx}px보다 작게 줄어 있어 옮기거나 크기를 바꿀 수 없습니다. 글을 줄이면 글자가 커집니다.`;

  const syncButtons = () => {
    undoButton.disabled = history.undo.length === 0;
    redoButton.disabled = history.redo.length === 0;
    resetButton.disabled = isFirstLayout(overrides);
  };
  const syncSelection = () => {
    for (const [id, el] of parts) {
      const on = id === selected;
      el.classList.toggle("is-selected", on);
      el.setAttribute("aria-pressed", String(on));
    }
    line.textContent = selectionLine(selected ? labelOf(selected) : null);
  };

  // 그리기: 같은 함수로 canvas를 다시 그리고, 돌려받은 겉 네모에 손잡이를 맞춘다.
  const paint = () => {
    frame = 0;
    if (!paper) return;
    boxes = paper.draw(overrides).parts;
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
    guide.style.top = pct(paper.lockTop - PAPER_EDIT_RULES.lockGap, H);
    syncButtons();
    syncSelection();
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };

  // 바라는 자리(want)에 두었을 때의 겉 네모를 재고 칸 안으로 당긴다. 크기는 그대로, 자리만 옮긴다.
  // 색이 둘로 나뉜 모양의 부품은 종이 자유 칸과 자기 색 칸이 겹친 곳 안으로 당긴다.
  const fit = (id: string, want: PaperPlace): Fit | null => {
    if (!paper) return null;
    const box = paper.measure({ ...overrides, [id]: want }).find((item) => item.id === id);
    if (!box) return null;
    const clamped = clampPlace(box, zoneArea(freeArea(paper.lockTop), box.zone));
    return { place: { x: clamped.x, y: clamped.y, k: want.k }, box, pulled: clamped.pulled, fits: clamped.fits };
  };
  // 크기를 바꾼 자리가 쓸 수 있는지: 종이 칸에 다 들어가고 가장 작은 글자가 24px 이상이어야 한다(줄인 뒤 다시 잰 값).
  const sizeProblem = (result: Fit | null) => {
    if (!result) return "그 크기로는 바꿀 수 없습니다.";
    if (!result.fits) return `'${result.box.label}' 부품은 종이에 더 크게 들어가지 않습니다.`;
    if (result.box.minPx !== null && result.box.minPx < PAPER_EDIT_RULES.minTextPx) return `'${result.box.label}' 글자가 ${PAPER_EDIT_RULES.minTextPx}px보다 작아져 더 줄일 수 없습니다.`;
    return null;
  };

  const commit = (before: PaperPlaces, change: PaperEditChange, key: string | null = null) => {
    history = recordStep(history, before, { key, at: performance.now() });
    paint();
    onChange(change);
  };

  // 옮기기(화살표·단추).
  const nudge = (id: string, direction: "up" | "down" | "left" | "right", big: boolean) => {
    const box = boxOf(id);
    if (!box) return;
    if (tooSmall(box)) { line.textContent = smallLine(box); return; }
    const result = fit(id, nudgePlace({ x: box.x, y: box.y, k: box.k }, direction, big));
    if (!result) return;
    if (result.place.x === box.x && result.place.y === box.y) {
      line.textContent = box.zone
        ? `'${box.label}' 부품은 더 옮길 수 없습니다. ${box.zone.name} 안에서, 종이 가장자리와 사무소 명시사항 띠 위 16px까지만 갑니다.`
        : `'${box.label}' 부품은 더 옮길 수 없습니다. 종이 가장자리와 사무소 명시사항 띠 위 16px까지만 갑니다.`;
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
      line.textContent = direction > 0 ? `'${box.label}' 부품은 더 키울 수 없습니다(처음 크기의 ${Math.round(limits.max * 100)}%까지).` : `'${box.label}' 부품은 더 줄일 수 없습니다(글자 ${PAPER_EDIT_RULES.minTextPx}px·처음 크기의 ${Math.round(limits.min * 100)}%까지).`;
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
  const reset = () => {
    if (isFirstLayout(overrides)) return;
    const before = copyOverrides(overrides);
    overrides = {};
    commit(before, { pulled: [], note: null });
  };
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
      if (event.key === " " || event.key === "Enter") { event.preventDefault(); select(id); }
      // Delete는 넣은 사진만 뺀다(사진 넣기는 다음 PR). 글 부품은 지울 수 없다.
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
        drag.note = next.limited ? `'${drag.start.label}' 크기는 처음 크기의 ${Math.round(scaleLimits(drag.start).min * 100)}% ~ ${Math.round(PAPER_EDIT_RULES.maxRatio * 100)}%까지입니다.` : null;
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
        if (shapeKey !== null) memory.set(shapeKey, { overrides, history });
        const kept = memory.get(key);
        overrides = kept?.overrides ?? {};
        history = kept?.history ?? emptyHistory();
        shapeKey = key;
        selected = null;
        drag = null;
      }
      paper = next;
      buildParts(next.measure({}));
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
    clear: () => {
      memory.clear();
      overrides = {};
      history = emptyHistory();
      selected = null;
      drag = null;
      if (paper) paint();
      else { syncButtons(); syncSelection(); }
    },
  };
}
