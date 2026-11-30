// 안내 문자 화면 '저장한 문구' 칸(중개날개 대조표 12위 '특약·안내문 저장', 사용자 답 2026-11-30 11:28:46 "100개 × 2,000자"·"안내 문자 화면 안").
// - 칸은 접혀 있고, '저장한 문구 열기'를 처음 누를 때 업무 세션을 확인한 뒤 목록을 한 번 부른다(이 화면은 탭 미리 그리기 목록에 있으나
//   누르기 전에는 서버를 부르지 않으므로 미리 그리는 동안 부를 일이 없다). 업무 도구가 꺼져 있으면 목록을 부르지 않는다.
// - 줄마다 '메모에 넣기'(특약 메모 300자를 넘으면 넣지 않고 '복사'로 안내)·'복사'·'고치기'. 고치는 창은 그 줄 안에서 열고(새 문구는 '새 문구 저장' 아래),
//   그 창에서만 지운다(한 번 더 물음, 휴지통 없음).
// - 알림 줄은 칸 맨 위(열기 단추 바로 아래)에 붙어 있어(sticky) 목록이 길어도 화면을 옮기지 않고 보인다.
// - 서버 요청은 work-message-snippets-client.ts 한 곳. 문구는 글자로만 그리고(HTML로 넣지 않음) 주소·브라우저 저장소·로그에 넣지 않는다.
import { WorkApiError, createSnippet, deleteSnippet, getSnippetSession, listSnippets, updateSnippet, type MessageSnippet, type SnippetKind } from "./work-message-snippets-client";
import { element, setStatus, showFieldErrors } from "./work-customers-dom";
import {
  MEMO_MAX,
  SNIPPET_BODY_MAX,
  SNIPPET_KIND_LABELS,
  SNIPPET_TITLE_MAX,
  SNIPPETS_MAX,
  appendToMemo,
  checkSnippetInput,
  filterSnippets,
  snippetCountText,
  snippetErrorText,
  snippetPreview,
} from "./work/message-snippets.mjs";

interface SnippetOptions {
  memo: HTMLTextAreaElement;
  office: { mobile: string; email: string };
}

type Filter = "all" | SnippetKind;

export function mountMessageSnippets(root: HTMLElement, { memo, office }: SnippetOptions) {
  const pick = <T extends HTMLElement>(selector: string) => {
    const found = root.querySelector<T>(selector);
    if (!found) throw new Error(`저장한 문구 칸이 없습니다: ${selector}`);
    return found;
  };
  const toggle = pick<HTMLButtonElement>("[data-ms-toggle]");
  const toggleLabel = pick("[data-ms-toggle-label]");
  const toggleCount = pick("[data-ms-toggle-count]");
  const panel = pick("[data-ms-panel]");
  const boot = pick("[data-ms-boot]");
  const statePart = pick("[data-ms-state]");
  const stateText = pick("[data-ms-state-text]");
  const retry = pick<HTMLButtonElement>("[data-ms-retry]");
  const ready = pick("[data-ms-ready]");
  const filters = [...root.querySelectorAll<HTMLButtonElement>("[data-ms-filter]")];
  const count = pick("[data-ms-count]");
  const empty = pick("[data-ms-empty]");
  const list = pick<HTMLUListElement>("[data-ms-list]");
  const newButton = pick<HTMLButtonElement>("[data-ms-new]");
  const editor = pick("[data-ms-editor]");
  const editorTitle = pick("[data-ms-editor-title]");
  const kindInput = pick<HTMLSelectElement>('[data-cu-field="kind"]');
  const titleInput = pick<HTMLInputElement>('[data-cu-field="title"]');
  const bodyInput = pick<HTMLTextAreaElement>('[data-cu-field="body"]');
  const titleCount = pick("[data-ms-title-count]");
  const bodyCount = pick("[data-ms-body-count]");
  const fromMemo = pick<HTMLButtonElement>("[data-ms-from-memo]");
  const save = pick<HTMLButtonElement>("[data-ms-save]");
  const cancel = pick<HTMLButtonElement>("[data-ms-cancel]");
  const ask = pick<HTMLButtonElement>("[data-ms-ask-delete]");
  const confirm = pick("[data-ms-confirm]");
  const confirmGo = pick<HTMLButtonElement>("[data-ms-confirm-go]");
  const confirmCancel = pick<HTMLButtonElement>("[data-ms-confirm-cancel]");
  const status = pick("[data-ms-status]");

  let items: MessageSnippet[] = [];
  let version = 0;
  let filter: Filter = "all";
  let loaded = false;
  let busy = false;
  let loadSequence = 0;
  // 고치는 중인 문구 ID(새 문구면 null), 창을 연 때의 값(바뀌었는지 보기)
  let editingId: string | null = null;
  let opened = { kind: "clause", title: "", body: "" };
  const codeOf = (error: unknown) => (error instanceof WorkApiError ? error.code : null);
  const detailsOf = (error: unknown) => (error instanceof WorkApiError ? error.details : []);

  const showCounts = () => {
    titleCount.textContent = `${titleInput.value.length} / ${SNIPPET_TITLE_MAX}`;
    bodyCount.textContent = `${bodyInput.value.length.toLocaleString("ko-KR")} / ${SNIPPET_BODY_MAX.toLocaleString("ko-KR")}`;
  };
  const show = (part: "boot" | "state" | "ready") => {
    boot.hidden = part !== "boot";
    statePart.hidden = part !== "state";
    ready.hidden = part !== "ready";
  };
  const showState = (text: string, canRetry: boolean) => {
    show("state");
    stateText.textContent = text;
    retry.hidden = !canRetry;
  };

  async function copyText(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(status, done, "success");
    } catch {
      setStatus(status, "자동 복사가 막혔습니다. '고치기'를 눌러 본문 칸에서 직접 복사해 주세요.", "error");
    }
  }

  function insertToMemo(item: MessageSnippet) {
    const result = appendToMemo(memo.value, item.body, MEMO_MAX);
    if (!result.ok) {
      setStatus(status, `특약 메모는 ${MEMO_MAX}자까지라 넣지 못했습니다(넣으면 ${result.length.toLocaleString("ko-KR")}자). '복사'로 문자·카카오톡에 따로 붙여 넣으세요.`, "error");
      return;
    }
    memo.value = result.value;
    // 미리보기 문장을 다시 만든다(안내 문자 화면은 input 이벤트로 다시 그림)
    memo.dispatchEvent(new Event("input", { bubbles: true }));
    setStatus(status, `✓ '${item.title}'을(를) 특약 메모에 넣었습니다. 미리보기 문장에 들어갔습니다.`, "success");
  }

  // 고치는 창이 목록 줄 안에 있으면 다시 그리기 전에 제자리('새 문구 저장' 아래)로 옮겨 두고, 그린 뒤 그 줄이 아직 보이면 다시 넣는다.
  // 옮기는 동안 창 안에서 잃은 포커스는 되돌린다.
  const editorHome = () => newButton.after(editor);
  function placeEditor(id: string | null) {
    const row = id ? [...list.children].find((child) => (child as HTMLElement).dataset.msId === id) : undefined;
    if (row) row.append(editor);
    else editorHome();
  }

  function renderList() {
    const shown = filterSnippets(items, filter);
    const focused = document.activeElement instanceof HTMLElement && editor.contains(document.activeElement) ? document.activeElement : null;
    if (list.contains(editor)) editorHome();
    list.replaceChildren(
      ...shown.map((item) => {
        const row = element("li", "ms-row");
        const head = element("div", "ms-row__head");
        head.append(element("span", `ms-kind ms-kind--${item.kind}`, SNIPPET_KIND_LABELS[item.kind]), element("strong", "ms-row__title", item.title));
        const preview = element("p", "ms-row__preview", snippetPreview(item.body));
        const actions = element("div", "ms-row__actions");
        const put = element("button", "work-secondary-button", "메모에 넣기");
        put.type = "button";
        put.addEventListener("click", () => insertToMemo(item));
        const copy = element("button", "work-secondary-button", "복사");
        copy.type = "button";
        copy.addEventListener("click", () => void copyText(item.body, `✓ '${item.title}'을(를) 복사했습니다.`));
        const edit = element("button", "work-secondary-button", "고치기");
        edit.type = "button";
        edit.setAttribute("aria-controls", "ms-editor");
        edit.addEventListener("click", () => openEditor(item));
        for (const button of [put, copy, edit]) button.setAttribute("aria-label", `${button.textContent}: ${item.title}`);
        actions.append(put, copy, edit);
        row.append(head, preview, actions);
        row.dataset.msId = item.id;
        return row;
      }),
    );
    count.textContent = snippetCountText(items.length);
    toggleCount.textContent = `(${items.length}개)`;
    empty.hidden = shown.length > 0;
    empty.textContent = items.length === 0
      ? "저장한 문구가 없습니다. 자주 쓰는 특약·안내문을 '새 문구 저장'으로 넣어 두세요."
      : `${filter === "clause" ? "특약" : "안내문"}으로 저장한 문구가 없습니다.`;
    for (const button of filters) button.setAttribute("aria-pressed", String(button.dataset.msFilter === filter));
    newButton.disabled = items.length >= SNIPPETS_MAX;
    if (editingId && !editor.hidden) placeEditor(editingId);
    if (focused && document.activeElement !== focused) focused.focus();
  }

  const accept = (next: { items: MessageSnippet[]; version: number }) => {
    items = next.items;
    version = next.version;
    loaded = true;
    renderList();
  };

  async function load() {
    const sequence = ++loadSequence;
    if (!loaded) show("boot");
    try {
      const session = await getSnippetSession({ refresh: true });
      if (sequence !== loadSequence) return;
      if (!session.enabled) {
        showState("업무 도구가 켜지면 문구를 저장해 둘 수 있습니다.", false);
        return;
      }
      const next = await listSnippets();
      if (sequence !== loadSequence) return;
      accept(next);
      show("ready");
    } catch (error) {
      if (sequence !== loadSequence) return;
      if (loaded) setStatus(status, `목록을 다시 불러오지 못했습니다. ${snippetErrorText(codeOf(error))}`, "error");
      else showState(`저장한 문구를 불러오지 못했습니다. ${snippetErrorText(codeOf(error))}`, true);
    }
  }

  const editorDirty = () => !editor.hidden && (kindInput.value !== opened.kind || titleInput.value !== opened.title || bodyInput.value !== opened.body);

  function openConfirm(open: boolean) {
    confirm.hidden = !open;
    ask.setAttribute("aria-expanded", String(open));
  }

  function openEditor(item: MessageSnippet | null) {
    // 고치던 글이 있으면 다른 창을 열어 버리지 않는다(저장하거나 '그만두기'를 먼저).
    if (editorDirty()) {
      setStatus(status, "고치던 문구가 있습니다. 먼저 저장하거나 '그만두기'를 눌러 주세요.", "error");
      titleInput.focus();
      return;
    }
    editingId = item?.id ?? null;
    opened = { kind: item?.kind ?? "clause", title: item?.title ?? "", body: item?.body ?? "" };
    kindInput.value = opened.kind;
    titleInput.value = opened.title;
    bodyInput.value = opened.body;
    editorTitle.textContent = item ? "문구 고치기" : "새 문구";
    save.textContent = item ? "고친 내용 저장" : "문구 저장";
    ask.hidden = !item;
    openConfirm(false);
    showFieldErrors(editor, {});
    showCounts();
    placeEditor(editingId);
    editor.hidden = false;
    newButton.setAttribute("aria-expanded", String(!item));
    setStatus(status, "", "idle");
    titleInput.focus();
  }

  function closeEditor() {
    editor.hidden = true;
    editorHome();
    editingId = null;
    opened = { kind: "clause", title: "", body: "" };
    kindInput.value = "clause";
    titleInput.value = "";
    bodyInput.value = "";
    openConfirm(false);
    showFieldErrors(editor, {});
    showCounts();
    newButton.setAttribute("aria-expanded", "false");
  }

  // 409(다른 화면이 먼저 고침)·404(이미 지워짐)는 목록을 다시 읽는다. 창의 글은 그대로 둔다(다시 저장할 수 있게).
  async function failed(prefix: string, error: unknown) {
    const code = codeOf(error);
    const details = detailsOf(error);
    if (code === "VALIDATION_FAILED") {
      showFieldErrors(editor, Object.fromEntries(details.filter((key) => key === "title" || key === "body" || key === "kind").map((key) => [key, snippetErrorText(code, [key])])));
    } else if (code === "PERSONAL_DATA_PATTERN") {
      showFieldErrors(editor, Object.fromEntries(details.filter((key) => key === "title" || key === "body").map((key) => [key, "주민등록번호·전화번호·이메일처럼 보이는 글자를 빼 주세요."])));
    }
    setStatus(status, `${prefix} ${snippetErrorText(code, details)}`, "error");
    // 답을 잃었거나(연결 끊김·5xx) 목록이 바뀌었으면 다시 읽어 지금 상태를 보인다.
    if (code === "VERSION_CONFLICT" || code === "NOT_FOUND" || code === null || (error instanceof WorkApiError && error.status >= 500)) {
      await load();
      if (code === null || (error instanceof WorkApiError && error.status >= 500)) {
        setStatus(status, `${prefix} 답이 오지 않았습니다. 목록을 다시 불러왔으니 저장됐는지 확인한 뒤 다시 해 주세요.`, "error");
      }
    }
  }

  save.addEventListener("click", async () => {
    if (busy) return;
    const checked = checkSnippetInput({ kind: kindInput.value, title: titleInput.value, body: bodyInput.value }, { office });
    if (!checked.ok) {
      const errors: Record<string, string> = {};
      for (const key of checked.errors) errors[key] = snippetErrorText("VALIDATION_FAILED", [key]);
      for (const key of checked.personal) errors[key] = "주민등록번호·전화번호·이메일처럼 보이는 글자를 빼 주세요.";
      showFieldErrors(editor, errors);
      setStatus(status, "빨간 글자가 있는 칸을 고쳐 주세요.", "error");
      return;
    }
    showFieldErrors(editor, {});
    const value = checked.value as { kind: SnippetKind; title: string; body: string };
    busy = true;
    save.disabled = true;
    setStatus(status, "저장하고 있습니다…", "saving");
    try {
      const result = editingId ? await updateSnippet(editingId, version, value) : await createSnippet(version, value);
      if (filter !== "all" && filter !== result.item.kind) filter = "all";
      accept(result);
      closeEditor();
      setStatus(status, `✓ '${result.item.title}'을(를) 저장했습니다.`, "success");
    } catch (error) {
      await failed("저장하지 못했습니다.", error);
    } finally {
      busy = false;
      save.disabled = false;
    }
  });

  confirmGo.addEventListener("click", async () => {
    if (busy || !editingId) return;
    busy = true;
    confirmGo.disabled = true;
    setStatus(status, "지우고 있습니다…", "saving");
    try {
      const title = opened.title;
      const result = await deleteSnippet(editingId, version);
      accept(result);
      closeEditor();
      setStatus(status, `✓ '${title}'을(를) 지웠습니다.`, "success");
      newButton.focus();
    } catch (error) {
      await failed("지우지 못했습니다.", error);
    } finally {
      busy = false;
      confirmGo.disabled = false;
    }
  });

  toggle.addEventListener("click", () => {
    const open = panel.hidden;
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggleLabel.textContent = open ? "저장한 문구 접기" : "저장한 문구 열기";
    if (!open) setStatus(status, "", "idle");
    if (open && !loaded) void load();
  });
  retry.addEventListener("click", () => void load());
  for (const button of filters) {
    button.addEventListener("click", () => {
      const next = button.dataset.msFilter;
      filter = next === "clause" || next === "notice" ? next : "all";
      renderList();
    });
  }
  newButton.addEventListener("click", () => openEditor(null));
  cancel.addEventListener("click", () => {
    closeEditor();
    setStatus(status, "", "idle");
    newButton.focus();
  });
  fromMemo.addEventListener("click", () => {
    bodyInput.value = memo.value;
    showCounts();
    bodyInput.focus();
  });
  ask.addEventListener("click", () => {
    openConfirm(Boolean(confirm.hidden));
    if (!confirm.hidden) confirmGo.focus();
  });
  confirmCancel.addEventListener("click", () => {
    openConfirm(false);
    ask.focus();
  });
  titleInput.addEventListener("input", showCounts);
  bodyInput.addEventListener("input", showCounts);

  return {
    // 저장하지 않은 고침이 있는지(떠나기 전에 묻기)
    hasPending: editorDirty,
    // 열 때·뒤로 가기 캐시 복원 때: 접고, 받은 목록을 버린다(다음에 열 때 다시 부름).
    reset() {
      loadSequence += 1;
      items = [];
      version = 0;
      filter = "all";
      loaded = false;
      closeEditor();
      list.replaceChildren();
      panel.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
      toggleLabel.textContent = "저장한 문구 열기";
      toggleCount.textContent = "";
      show("boot");
      setStatus(status, "", "idle");
    },
  };
}
