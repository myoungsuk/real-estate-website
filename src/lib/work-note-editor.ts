// 메모 한 장 편집 화면(중개날개 대조표 11위 PR 4, 설계서 6.18절 '편집 화면')의 블록 칸 그리기·고치기.
// 서버 요청은 하지 않는다(요청은 work-customers-client.ts 한 곳, 화면은 src/pages/admin/work/notes/edit.astro).
// 블록 글은 화면 메모리와 입력칸에만 두고 textContent·value로만 넣는다(HTML로 넣지 않음). 주소·브라우저 저장소에 넣지 않는다.
// 사용자 답 2026-11-30 15:27:11: 새 블록은 고른 블록 바로 아래(없으면 맨 끝), '블록 빼기'는 묻지 않고 빼고 '되돌리기' 한 번.
import { element } from "./work-customers-dom";
import {
  NOTE_BLOCKS_MAX,
  NOTE_BLOCK_LIMITS,
  NOTE_BLOCK_NAMES,
  NOTE_CALLOUT_LABELS,
  NOTE_CALLOUT_TONES,
  checkProgressText,
  insertNoteBlock,
  moveNoteBlock,
  newNoteBlock,
  tableAddColumn,
  tableAddRow,
  tableRemoveColumn,
  tableRemoveRow,
} from "./work/note-blocks.mjs";

// 화면에서 고치는 블록(서버 모양과 같고, 칸 값은 입력하는 대로 바뀜).
type Block = Record<string, any> & { type: string };

export interface NoteEditorOptions {
  // 글·구조가 바뀌었을 때(고친 것 표시·'이 메모' 칸 다시 셈).
  onChange: () => void;
  // '블록 빼기' 뒤 알림 줄. undo를 부르면 뺀 블록이 제자리로 돌아온다(한 번).
  onRemoved: (name: string, undo: () => void) => void;
  // 한도에 닿아 하지 못했을 때.
  onLimit: (text: string) => void;
  // 사진 블록 칸 안을 그린다(메모 사진 PR 5, work-note-photos.ts). 없으면 '사진 n장'과 설명만.
  photo?: (block: Block, index: number, box: HTMLElement) => void;
}

const TABLE_LIMIT_TEXT = `표는 ${NOTE_BLOCK_LIMITS.tableRows[0]} ~ ${NOTE_BLOCK_LIMITS.tableRows[1]}줄, ${NOTE_BLOCK_LIMITS.tableColumns[0]} ~ ${NOTE_BLOCK_LIMITS.tableColumns[1]}칸까지입니다.`;

function fit(area: HTMLTextAreaElement) {
  area.style.height = "auto";
  area.style.height = `${area.scrollHeight + 2}px`;
}

function button(text: string, field: string, className = "work-secondary-button ne-btn") {
  const node = element("button", className, text);
  node.type = "button";
  node.dataset.neField = field;
  return node;
}

export function createNoteEditor(list: HTMLElement, options: NoteEditorOptions) {
  let blocks: Block[] = [];
  let selected = -1;
  let removed: { block: Block; index: number } | null = null;
  const tableCursor = new WeakMap<Block, { row: number; col: number }>();

  const blockAt = (index: number) => list.querySelector<HTMLElement>(`.ne-b[data-index="${index}"]`);
  const changed = () => options.onChange();

  function select(index: number) {
    selected = index >= 0 && index < blocks.length ? index : -1;
    for (const node of list.querySelectorAll<HTMLElement>(".ne-b")) node.classList.toggle("is-selected", Number(node.dataset.index) === selected);
  }

  // 다시 그린 뒤 포커스: 그 블록의 같은 칸(field), 없으면 첫 입력칸, 그것도 없으면 블록 자체.
  function focusBlock(index: number, field?: string) {
    const wrap = blockAt(index);
    if (!wrap) return;
    const target = (field ? wrap.querySelector<HTMLElement>(`[data-ne-field="${CSS.escape(field)}"]`) : null)
      ?? wrap.querySelector<HTMLElement>("textarea, input:not([type=checkbox]), select")
      ?? wrap;
    target.focus();
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const end = target.value.length;
      target.setSelectionRange(end, end);
    }
  }

  function render(focus?: { index: number; field?: string }) {
    list.replaceChildren(...blocks.map((block, index) => blockView(block, index)));
    for (const area of list.querySelectorAll<HTMLTextAreaElement>("textarea")) fit(area);
    select(focus ? focus.index : selected);
    if (focus) focusBlock(focus.index, focus.field);
  }

  function replace(index: number, next: Block, field?: string) {
    blocks[index] = next;
    changed();
    render({ index, field });
  }

  function textArea(block: Block, key: string, max: number, label: string, className: string) {
    const area = element("textarea", className);
    area.rows = 1;
    area.maxLength = max;
    area.value = String(block[key] ?? "");
    area.autocomplete = "off";
    area.setAttribute("aria-label", label);
    area.dataset.neField = key;
    area.addEventListener("input", () => {
      block[key] = area.value;
      fit(area);
      changed();
    });
    return area;
  }

  function lineInput(value: string, max: number, label: string, field: string, onInput: (value: string) => void, className = "ne-ed") {
    const input = element("input", className);
    input.type = "text";
    input.maxLength = max;
    input.value = value;
    input.autocomplete = "off";
    input.setAttribute("aria-label", label);
    input.dataset.neField = field;
    input.addEventListener("input", () => {
      onInput(input.value);
      changed();
    });
    return input;
  }

  function checkView(block: Block, index: number, kind: HTMLElement) {
    const listNode = element("ul", "ne-check");
    const progress = () => {
      kind.textContent = `${NOTE_BLOCK_NAMES.check} ${checkProgressText(block)}`;
    };
    block.items.forEach((item: { text: string; done: boolean }, at: number) => {
      const row = element("li", item.done ? "is-done" : "");
      const box = element("input");
      box.type = "checkbox";
      box.checked = item.done;
      box.setAttribute("aria-label", `항목 ${at + 1} 끝냄`);
      box.dataset.neField = `done-${at}`;
      box.addEventListener("change", () => {
        item.done = box.checked;
        row.classList.toggle("is-done", item.done);
        progress();
        changed();
      });
      const text = lineInput(item.text, NOTE_BLOCK_LIMITS.checkItem, `항목 ${at + 1}`, `item-${at}`, (value) => {
        item.text = value;
        progress();
      });
      text.enterKeyHint = "next";
      text.addEventListener("keydown", (event) => {
        if (event.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          if (block.items.length >= NOTE_BLOCK_LIMITS.checkItems) {
            options.onLimit(`체크 항목은 한 블록에 ${NOTE_BLOCK_LIMITS.checkItems}개까지입니다.`);
            return;
          }
          block.items.splice(at + 1, 0, { text: "", done: false });
          changed();
          render({ index, field: `item-${at + 1}` });
        } else if (event.key === "Backspace" && text.value === "" && block.items.length > 1) {
          event.preventDefault();
          block.items.splice(at, 1);
          changed();
          render({ index, field: `item-${Math.max(at - 1, 0)}` });
        }
      });
      const drop = button("×", `drop-${at}`, "ne-x");
      drop.setAttribute("aria-label", `항목 ${at + 1} 빼기`);
      drop.addEventListener("click", () => {
        if (block.items.length > 1) block.items.splice(at, 1);
        else block.items[0] = { text: "", done: false };
        changed();
        render({ index, field: `item-${Math.min(at, block.items.length - 1)}` });
      });
      row.append(box, text, drop);
      listNode.append(row);
    });
    progress();
    return listNode;
  }

  function tableView(block: Block) {
    const wrap = element("div", "ne-tbl");
    const table = element("table", "ne-table");
    const width = block.rows[0]?.length ?? 0;
    table.append(element("caption", "sr-only", `표 ${block.rows.length}줄 ${width}칸`));
    const body = element("tbody");
    block.rows.forEach((row: string[], r: number) => {
      const tr = element("tr", block.header && r === 0 ? "is-head" : "");
      row.forEach((cell, c) => {
        const td = element("td");
        const input = lineInput(cell, NOTE_BLOCK_LIMITS.cell, `${r + 1}줄 ${c + 1}칸`, `cell-${r}-${c}`, (value) => {
          row[c] = value;
        }, "");
        input.addEventListener("focus", () => tableCursor.set(block, { row: r, col: c }));
        td.append(input);
        tr.append(td);
      });
      body.append(tr);
    });
    table.append(body);
    wrap.append(table);
    return wrap;
  }

  function tableControls(block: Block, index: number) {
    const cursor = () => tableCursor.get(block) ?? { row: block.rows.length - 1, col: (block.rows[0]?.length ?? 1) - 1 };
    const apply = (next: Block | null, at: { row: number; col: number }) => {
      if (!next) {
        options.onLimit(TABLE_LIMIT_TEXT);
        return;
      }
      const rows = next.rows.length;
      const cols = next.rows[0]?.length ?? 0;
      const row = Math.min(Math.max(at.row, 0), rows - 1);
      const col = Math.min(Math.max(at.col, 0), cols - 1);
      tableCursor.set(next, { row, col });
      replace(index, next, `cell-${row}-${col}`);
    };
    const addRow = button("+ 줄", "add-row");
    addRow.addEventListener("click", () => { const at = cursor(); apply(tableAddRow(block, at.row), { row: at.row + 1, col: at.col }); });
    const addCol = button("+ 칸", "add-col");
    addCol.addEventListener("click", () => { const at = cursor(); apply(tableAddColumn(block, at.col), { row: at.row, col: at.col + 1 }); });
    const dropRow = button("이 줄 빼기", "drop-row");
    dropRow.addEventListener("click", () => { const at = cursor(); apply(tableRemoveRow(block, at.row), { row: at.row, col: at.col }); });
    const dropCol = button("이 칸 빼기", "drop-col");
    dropCol.addEventListener("click", () => { const at = cursor(); apply(tableRemoveColumn(block, at.col), { row: at.row, col: at.col }); });
    const head = element("label", "work-secondary-button ne-btn ne-btn--check");
    const box = element("input");
    box.type = "checkbox";
    box.checked = block.header === true;
    box.dataset.neField = "header";
    box.addEventListener("change", () => {
      block.header = box.checked;
      blockAt(index)?.querySelector("tr")?.classList.toggle("is-head", box.checked);
      changed();
    });
    head.append(box, " 첫 줄은 머리");
    return [addRow, addCol, dropRow, dropCol, head];
  }

  function calloutView(block: Block) {
    const box = element("div", `ne-callout ne-callout--${block.tone}`);
    const tone = element("select", "ne-tone");
    tone.setAttribute("aria-label", "강조 상자 종류");
    tone.dataset.neField = "tone";
    for (const key of NOTE_CALLOUT_TONES) {
      const option = element("option", "", NOTE_CALLOUT_LABELS[key as keyof typeof NOTE_CALLOUT_LABELS]);
      option.value = key;
      option.selected = block.tone === key;
      tone.append(option);
    }
    tone.addEventListener("change", () => {
      block.tone = tone.value;
      box.className = `ne-callout ne-callout--${block.tone}`;
      changed();
    });
    box.append(tone, textArea(block, "text", NOTE_BLOCK_LIMITS.callout, "강조 상자 글", "ne-ed ne-ed--callout"));
    return box;
  }

  function photoView(block: Block, index: number) {
    const box = element("div", "ne-photo");
    if (options.photo) {
      options.photo(block, index, box);
      return box;
    }
    box.append(element("p", "ne-photo__n", `사진 ${(block.fileIds ?? []).length}장`));
    if (block.caption) box.append(element("p", "ne-photo__cap", block.caption));
    return box;
  }

  function blockView(block: Block, index: number) {
    const name = NOTE_BLOCK_NAMES[block.type as keyof typeof NOTE_BLOCK_NAMES] ?? "블록";
    const wrap = element("div", "ne-b");
    wrap.dataset.index = String(index);
    wrap.dataset.neType = block.type;
    wrap.tabIndex = -1;
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", `${index + 1}번째 블록: ${name}`);
    const kind = element("span", "ne-b__kind", name);
    kind.setAttribute("aria-hidden", "true");
    wrap.append(kind);
    const controls: HTMLElement[] = [];
    switch (block.type) {
      case "text":
        wrap.append(textArea(block, "text", NOTE_BLOCK_LIMITS.text, "글", "ne-ed ne-ed--text"));
        break;
      case "heading": {
        const row = element("div", "ne-head");
        const mark = element("span", "ne-head__mark", "■");
        mark.setAttribute("aria-hidden", "true");
        row.append(mark, lineInput(block.text, NOTE_BLOCK_LIMITS.heading, "소제목", "text", (value) => { block.text = value; }, "ne-ed ne-ed--head"));
        wrap.append(row);
        break;
      }
      case "check": {
        wrap.append(checkView(block, index, kind), element("p", "ne-hint", "Enter: 아래에 항목 · 빈 항목에서 지우기 키: 항목 빼기"));
        const add = button("+ 항목", "add-item");
        add.addEventListener("click", () => {
          if (block.items.length >= NOTE_BLOCK_LIMITS.checkItems) {
            options.onLimit(`체크 항목은 한 블록에 ${NOTE_BLOCK_LIMITS.checkItems}개까지입니다.`);
            return;
          }
          block.items.push({ text: "", done: false });
          changed();
          render({ index, field: `item-${block.items.length - 1}` });
        });
        controls.push(add);
        break;
      }
      case "table":
        wrap.append(tableView(block));
        controls.push(...tableControls(block, index));
        break;
      case "callout":
        wrap.append(calloutView(block));
        break;
      case "divider": {
        const line = element("hr", "ne-divider");
        wrap.append(line);
        break;
      }
      case "photo":
        wrap.append(photoView(block, index));
        break;
      default:
        wrap.append(element("p", "ne-hint", "이 화면에서 고칠 수 없는 블록입니다. 옮기기·빼기만 됩니다."));
    }
    const up = button("↑ 위로", "up");
    up.disabled = index === 0;
    up.addEventListener("click", () => move(index, -1));
    const down = button("↓ 아래로", "down");
    down.disabled = index === blocks.length - 1;
    down.addEventListener("click", () => move(index, 1));
    const drop = button("블록 빼기", "drop", "work-secondary-button ne-btn ne-btn--danger");
    drop.addEventListener("click", () => removeAt(index));
    const ctl = element("div", "ne-b__ctl");
    ctl.setAttribute("role", "group");
    ctl.setAttribute("aria-label", `${name} 블록 다루기`);
    ctl.append(...controls, up, down, drop);
    wrap.append(ctl);
    wrap.addEventListener("focusin", () => {
      if (selected !== index) select(index);
    });
    // 옮기기·빼기 단추는 누르는 동안 칸을 다시 그린다. 그 클릭이 떼어 낸 옛 칸까지 올라오면 옛 자리를 고르지 않게 한다.
    wrap.addEventListener("click", () => {
      if (wrap.isConnected && selected !== index) select(index);
    });
    return wrap;
  }

  function move(index: number, step: -1 | 1) {
    const next = moveNoteBlock(blocks, index, step);
    if (!next) return;
    blocks = next;
    const to = index + step;
    changed();
    // 끝에 닿아 누른 단추가 꺼지면 반대쪽 단추로.
    const edge = (step === -1 && to === 0) || (step === 1 && to === blocks.length - 1);
    render({ index: to, field: edge ? (step === -1 ? "down" : "up") : step === -1 ? "up" : "down" });
  }

  function removeAt(index: number) {
    const [block] = blocks.splice(index, 1);
    if (!block) return;
    removed = { block, index };
    selected = -1;
    changed();
    render();
    const name = NOTE_BLOCK_NAMES[block.type as keyof typeof NOTE_BLOCK_NAMES] ?? "블록";
    options.onRemoved(name, () => {
      if (!removed || removed.block !== block) return;
      const at = Math.min(removed.index, blocks.length);
      blocks.splice(at, 0, block);
      removed = null;
      changed();
      render({ index: at });
    });
  }

  return {
    load(next: Block[]) {
      blocks = next;
      selected = -1;
      removed = null;
      render();
    },
    blocks: () => blocks,
    selectedIndex: () => selected,
    // 블록을 바깥(사진 칸)에서 바꾼 뒤: 새 배열로 바꾸고(같은 배열이면 그대로) 다시 그린다. focus를 주면 그 블록 칸으로.
    set(next: Block[], focus?: { index: number; field?: string }) {
      blocks = next;
      changed();
      render(focus);
    },
    // 도구 줄: 고른 블록 바로 아래(없으면 맨 끝)에 넣고 그 블록으로 커서를 옮긴다.
    insert(type: string) {
      if (blocks.length >= NOTE_BLOCKS_MAX) {
        options.onLimit(`블록은 한 메모에 ${NOTE_BLOCKS_MAX}개까지입니다.`);
        return;
      }
      const result = insertNoteBlock(blocks, selected, newNoteBlock(type));
      blocks = result.blocks;
      changed();
      render({ index: result.index });
    },
    forgetUndo() {
      removed = null;
    },
  };
}
