// 계약서 AI 결과 고르기 화면에서 '거래에 넣기'가 된 뒤 보이는 '손님 메모에 계약 요약 넣기' 칸(중개날개 대조표 판 4 9위 남은 절반, 2026-11-30).
// - 서버 요청은 손님 클라이언트(work-customers-client.ts)의 메모 넣기 그대로: 칸을 만들 때는 아무것도 부르지 않고,
//   사람이 '메모 넣기'를 누르면 고른 손님마다 POST notes { body, customerId, dealId } 한 번씩. 저절로 넣지 않고, 답 없이 끊긴 손님은 다시 보내지 않는다.
// - 글·고를 손님은 순수 함수 work/ai-memo-prefill.mjs. 글·손님 이름은 화면 메모리에만 둔다(주소·제목·브라우저 저장소 없음).
import { WorkApiError, createNote } from "./work-customers-client";
import { element, setStatus } from "./work-customers-dom";
import {
  AI_MEMO_HEADING,
  AI_MEMO_LEAD_TEXT,
  AI_MEMO_PICK_TEXT,
  AI_MEMO_SOFT_TEXT,
  aiMemoButtonText,
  aiMemoDoneText,
  aiMemoPartialText,
  aiMemoTargets,
  aiMemoText,
  aiMemoUnsureText,
} from "./work/ai-memo-prefill.mjs";
import { NOTE_BODY_MAX, checkNoteBody, customerSaveErrorText, dealSaveUnsure } from "./work/customers-view.mjs";
import { todayInKorea } from "./work/legal-dates.mjs";

interface MemoDeal { id: string; title: string; dealType: string; [key: string]: unknown }
interface MemoEvent { kind: string; source: string; title: string; dueOn: string }
interface MemoParty { customerId: string; role: string; displayName: string }

const codeOf = (error: unknown) => (error instanceof WorkApiError ? error.code : null);
const httpOf = (error: unknown) => (error instanceof WorkApiError ? error.status : 0);

/** 거래에 넣은 뒤의 거래·일정(확정 응답)과 그 거래의 참여자로 칸을 만든다. 참여자가 없으면 null(칸을 그리지 않음). */
export function aiMemoSection(deal: MemoDeal, events: MemoEvent[], parties: MemoParty[], from: string | null): HTMLElement | null {
  const targets = aiMemoTargets(parties, from);
  if (targets.length === 0) return null;
  const section = element("section", "axm");
  section.dataset.axm = "";
  const heading = element("h2", "ax-sub", AI_MEMO_HEADING);
  heading.id = "axm-title";
  section.setAttribute("aria-labelledby", heading.id);

  const lead = element("p", "lg-cap", AI_MEMO_LEAD_TEXT);
  lead.setAttribute("role", "note");
  const row = element("div", "work-row");
  const label = element("label", "work-row__label", "메모 글");
  label.htmlFor = "axm-body";
  const control = element("div", "work-row__control");
  const textarea = element("textarea");
  textarea.id = "axm-body";
  textarea.rows = 8;
  textarea.maxLength = NOTE_BODY_MAX;
  textarea.autocomplete = "off";
  textarea.value = aiMemoText(deal, events, todayInKorea());
  textarea.dataset.axmBody = "";
  const error = element("small", "cu-error");
  error.id = "axm-body-error";
  textarea.setAttribute("aria-describedby", error.id);
  control.append(textarea, error);
  row.append(label, control);

  const pickTitle = element("p", "axm__pick", "메모를 넣을 손님");
  pickTitle.id = "axm-pick-title";
  const pickRow = element("div", "work-checks");
  pickRow.setAttribute("role", "group");
  pickRow.setAttribute("aria-labelledby", pickTitle.id);
  const picks = targets.map((target) => {
    const choice = element("label", "work-check");
    const check = element("input");
    check.type = "checkbox";
    check.autocomplete = "off";
    check.checked = target.checked;
    check.value = target.customerId;
    check.dataset.axmCustomer = target.customerId;
    const text = element("span", "", target.label);
    choice.append(check, text);
    pickRow.append(choice);
    return { ...target, check, text, made: false };
  });
  const soft = element("p", "ax-soft", AI_MEMO_SOFT_TEXT);
  const actions = element("div", "ax-act");
  const save = element("button", "work-primary-button");
  save.type = "button";
  save.dataset.axmSave = "";
  actions.append(save);
  const status = element("p", "admin-form-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.tabIndex = -1;
  status.dataset.axmStatus = "";
  section.append(heading, lead, row, pickTitle, pickRow, soft, actions, status);

  let busy = false;
  // 답 없이 끊긴 뒤에는 단추를 감춘다(서버가 넣고 답만 잃었을 수 있어 다시 보내지 않음). 글은 복사할 수 있게 남긴다.
  let stopped = false;
  const chosen = () => picks.filter((pick) => pick.check.checked && !pick.made);
  const sync = () => {
    save.hidden = stopped || picks.every((pick) => pick.made);
    save.textContent = busy ? "넣는 중…" : aiMemoButtonText(chosen().length);
    save.disabled = busy || chosen().length === 0;
    textarea.readOnly = busy || picks.some((pick) => pick.made) || stopped;
  };
  for (const pick of picks) pick.check.addEventListener("change", sync);
  save.addEventListener("click", () => void submit());
  sync();

  async function submit() {
    if (busy || stopped) return;
    const checked = checkNoteBody(textarea.value);
    error.textContent = checked.ok ? "" : checked.error;
    if (!checked.ok) {
      textarea.setAttribute("aria-invalid", "true");
      setStatus(status, "빨간 글자가 있는 칸을 고쳐 주세요.", "error");
      textarea.focus();
      return;
    }
    textarea.removeAttribute("aria-invalid");
    const todo = chosen();
    if (todo.length === 0) {
      setStatus(status, AI_MEMO_PICK_TEXT, "error");
      return;
    }
    busy = true;
    sync();
    setStatus(status, "메모에 넣고 있습니다…", "saving");
    let made = picks.filter((pick) => pick.made).length;
    for (const pick of todo) {
      try {
        await createNote({ body: checked.value, customerId: pick.customerId, dealId: deal.id });
        pick.made = true;
        made += 1;
        pick.check.checked = true;
        pick.check.disabled = true;
        pick.text.textContent = `${pick.label} ✓ 넣음`;
      } catch (failure) {
        busy = false;
        const code = codeOf(failure);
        if (dealSaveUnsure(code, httpOf(failure))) {
          stopped = true;
          setStatus(status, aiMemoUnsureText(made, pick.displayName), "error");
        } else {
          const reason = customerSaveErrorText(code, failure);
          setStatus(status, made > 0 ? aiMemoPartialText(made, pick.displayName, reason) : `메모에 넣지 못했습니다. ${reason}`, "error");
        }
        sync();
        status.focus();
        return;
      }
    }
    busy = false;
    sync();
    setStatus(status, aiMemoDoneText(made), "success");
    status.focus();
  }

  return section;
}
