// 손님 카드 '다시 연락할 날' 칸(중개날개 대조표 6위 '집 보고 간 손님 다시 연락 알림', 0010 tasks.customer_id).
// - 이 손님에 붙인 열린 할 일을 손님 카드 응답(tasks)에서 읽어 날짜 순으로 보인다(읽기만, 끝내기·고치기는 할 일 화면).
// - 날짜(빠른 단추 또는 달력)와 제목을 넣고 '할 일로 넣기'를 누르면 POST /work/tasks { title, dueOn, customerId } 한 번 뒤 손님 카드를 다시 읽는다.
//   만든 할 일은 보통 할 일이라 할 일 화면·대시보드 '할 일' 칸·휴대폰 캘린더 구독에 그대로 뜬다. 손님을 지우면 함께 휴지통으로 간다.
// - 답을 잃으면(응답 없이 끊김·5xx) 손님 카드를 한 번 다시 읽어 같은 제목·날짜의 새 할 일이 생겼는지 본다(같은 할 일이 둘 생기지 않게).
// 서버 요청은 work-tasks-client.ts(createTask)와 손님 카드 다시 읽기(reload)뿐이다. 제목(손님 이름이 들어 있음)은 화면에만 보이고
// 주소·브라우저 저장소·로그에 넣지 않는다.
import type { CustomerDetail, CustomerTask } from "./work-customers-client";
import { WorkApiError, createTask } from "./work-tasks-client";
import { element, setStatus, showFieldErrors } from "./work-customers-dom";
import { customerSaveErrorText, dealSaveUnsure } from "./work/customers-view.mjs";
import { TASK_TITLE_MAX, lateDays } from "./work/tasks-view.mjs";
import {
  RECONTACT_SHOWN_MAX,
  checkRecontactInput,
  findCreatedTask,
  recontactCountText,
  recontactDateText,
  recontactErrorText,
  recontactQuickDates,
  recontactSavedText,
  recontactTitle,
} from "./work/recontact-view.mjs";

interface RecontactOptions {
  customerId: () => string | null;
  // 손님 카드를 다시 읽고(서버) 모든 칸을 다시 그린 뒤의 손님 카드
  reload: () => Promise<CustomerDetail | null>;
}

export function mountRecontactSection(root: HTMLElement, { customerId, reload }: RecontactOptions) {
  const pick = <T extends HTMLElement>(selector: string) => {
    const found = root.querySelector<T>(selector);
    if (!found) throw new Error(`다시 연락할 날 칸이 없습니다: ${selector}`);
    return found;
  };
  const list = pick<HTMLUListElement>("[data-rc-list]");
  const count = pick("[data-rc-count]");
  const empty = pick("[data-rc-empty]");
  const more = pick("[data-rc-more]");
  const quick = pick("[data-rc-quick]");
  const dateInput = pick<HTMLInputElement>('[data-cu-field="dueOn"]');
  const titleInput = pick<HTMLInputElement>('[data-cu-field="title"]');
  const titleCount = pick("[data-rc-title-count]");
  const save = pick<HTMLButtonElement>("[data-rc-save]");
  const status = pick("[data-rc-status]");

  let today = "";
  let name = "";
  let titleTouched = false;
  let busy = false;
  let tasks: CustomerTask[] = [];

  const showTitleCount = () => {
    titleCount.textContent = `${Array.from(titleInput.value).length} / ${TASK_TITLE_MAX}`;
  };
  // 넣은 뒤 목록이 길어져 알림 줄이 휴대폰 아래 고정 막대('메모 추가') 밑으로 밀리면 보이는 곳까지 당긴다(막대 높이는 html scroll-padding-bottom)
  const revealStatus = () => status.scrollIntoView({ block: "nearest" });
  const markQuick = () => {
    for (const button of quick.querySelectorAll<HTMLButtonElement>("button")) button.setAttribute("aria-pressed", String(button.dataset.rcDate === dateInput.value));
  };

  function renderQuick() {
    quick.replaceChildren(
      ...recontactQuickDates(today).map(({ label, date }) => {
        const button = element("button", "work-choice rc-quick__go", label);
        button.type = "button";
        button.dataset.rcDate = date;
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("click", () => {
          dateInput.value = date;
          markQuick();
          showFieldErrors(root, {});
        });
        return button;
      }),
    );
    markQuick();
  }

  function renderList() {
    list.replaceChildren(
      ...tasks.map((task) => {
        const item = element("li", "rc-row");
        const late = lateDays(task.dueOn, today) > 0;
        item.append(element("span", `rc-row__date${late ? " rc-row__date--late" : ""}`, recontactDateText(task.dueOn, today)), element("span", "rc-row__title", task.title));
        return item;
      }),
    );
    count.textContent = recontactCountText(tasks.length);
    empty.hidden = tasks.length > 0;
    more.hidden = tasks.length < RECONTACT_SHOWN_MAX;
  }

  // 손님 카드를 (다시) 읽을 때마다 부른다. 넣던 날짜·고친 제목은 그대로 둔다.
  function render(detail: CustomerDetail, nowToday: string) {
    if (today !== nowToday) {
      today = nowToday;
      dateInput.min = today;
      renderQuick();
    }
    name = detail.customer.displayName;
    tasks = detail.tasks ?? [];
    if (!titleTouched) titleInput.value = recontactTitle(name);
    showTitleCount();
    renderList();
  }

  titleInput.addEventListener("input", () => {
    titleTouched = true;
    showTitleCount();
  });
  dateInput.addEventListener("input", markQuick);
  dateInput.addEventListener("change", markQuick);

  save.addEventListener("click", async () => {
    if (busy) return;
    const checked = checkRecontactInput({ title: titleInput.value, dueOn: dateInput.value });
    if (!checked.ok) {
      showFieldErrors(root, checked.errors);
      setStatus(status, "빨간 글자가 있는 칸을 고쳐 주세요.", "error");
      return;
    }
    showFieldErrors(root, {});
    const id = customerId();
    if (!id) return;
    const beforeIds = tasks.map((task) => task.id);
    busy = true;
    save.disabled = true;
    setStatus(status, "할 일로 넣고 있습니다…", "saving");
    const done = (task: { title: string; dueOn: string | null }) => {
      dateInput.value = "";
      titleTouched = false;
      titleInput.value = recontactTitle(name);
      showTitleCount();
      markQuick();
      setStatus(status, recontactSavedText(task), "success");
      revealStatus();
    };
    try {
      const { task } = await createTask({ title: checked.value.title, dueOn: checked.value.dueOn, customerId: id });
      try {
        await reload();
      } catch {
        // 다시 읽기만 실패: 할 일은 만들어졌다. 목록은 다음에 읽을 때 채운다.
      }
      done(task);
    } catch (error) {
      const code = error instanceof WorkApiError ? error.code : null;
      const httpStatus = error instanceof WorkApiError ? error.status : 0;
      if (dealSaveUnsure(code, httpStatus)) {
        setStatus(status, "답이 오지 않아 할 일이 만들어졌는지 손님 카드를 다시 읽어 확인하고 있습니다…", "saving");
        try {
          const detail = await reload();
          const found = detail ? findCreatedTask(beforeIds, detail.tasks ?? [], checked.value) : null;
          if (found) {
            done(found);
            return;
          }
        } catch {
          // 다시 읽기도 실패: 아래 실패 문장 그대로
        }
      }
      const details = error instanceof WorkApiError ? error.details : [];
      if (code === "VALIDATION_FAILED") showFieldErrors(root, Object.fromEntries(details.filter((field) => field === "title" || field === "dueOn").map((field) => [field, field === "title" ? `제목은 1 ~ ${TASK_TITLE_MAX}자로 넣어 주세요.` : "날짜를 확인해 주세요."])));
      setStatus(status, `넣지 못했습니다. ${recontactErrorText(code, details, customerSaveErrorText(code, error))}`, "error");
      revealStatus();
    } finally {
      busy = false;
      save.disabled = false;
    }
  });

  return {
    render,
    // 날짜를 골랐거나 제목을 고쳤는데 아직 넣지 않았는지(떠나기 전에 묻기)
    hasPending: () => dateInput.value !== "" || titleTouched,
    reset() {
      today = "";
      name = "";
      tasks = [];
      titleTouched = false;
      dateInput.value = "";
      titleInput.value = "";
      quick.replaceChildren();
      list.replaceChildren();
      showFieldErrors(root, {});
      setStatus(status, "", "idle");
    },
  };
}
