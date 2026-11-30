// 손님 카드 '다시 연락할 날' 칸(중개날개 대조표 6위 '집 보고 간 손님 다시 연락 알림', 0010 tasks.customer_id)이 쓰는 순수 함수.
// 서버 요청·브라우저 저장·주소 변경을 하지 않는다(서버 요청은 work-tasks-client.ts의 createTask, 화면은 work-recontact-section.ts).
// 이 칸이 만드는 것은 손님에 붙인 보통 할 일이다. 그래서 할 일 화면·대시보드 '할 일' 칸·휴대폰 캘린더 구독에 그대로 뜬다.
// 날짜는 모두 한국 날짜 YYYY-MM-DD 글자이고, 할 일 제목(손님 이름이 들어 있음)은 화면에만 보이고 주소·브라우저 저장소·로그에 넣지 않는다.
import { addCalendarDays } from "./legal-dates.mjs";
import { TASK_TITLE_MAX, checkTaskInput, isTaskDate, lateText, taskDateText, taskLongDateText } from "./tasks-view.mjs";

export const RECONTACT_SHOWN_MAX = 20; // 손님 카드 응답의 할 일 줄 수(서버 work-customers.mjs DETAIL_TASK_LIMIT와 같음)
// 빠른 날짜 단추(오늘에서 며칠 뒤)
export const RECONTACT_QUICK_DAYS = Object.freeze([
  Object.freeze({ days: 1, label: "내일" }),
  Object.freeze({ days: 3, label: "3일 뒤" }),
  Object.freeze({ days: 7, label: "1주 뒤" }),
  Object.freeze({ days: 14, label: "2주 뒤" }),
]);

/** 제목 칸 처음 값 "가상 손님 다시 연락"(80자를 넘으면 이름을 줄임) @param {string} displayName */
export function recontactTitle(displayName) {
  const tail = " 다시 연락";
  const name = String(displayName ?? "").replace(/\s+/gu, " ").trim();
  if (!name) return tail.trim();
  const room = TASK_TITLE_MAX - tail.length;
  return `${Array.from(name).slice(0, room).join("")}${tail}`;
}

/** 빠른 날짜 단추 값 @param {string} today */
export function recontactQuickDates(today) {
  if (!isTaskDate(today)) return [];
  return RECONTACT_QUICK_DAYS.map(({ days, label }) => ({ label, date: addCalendarDays(today, days) }));
}

/**
 * 넣기 전 검사. 할 일 화면과 같은 제목 검사에 더해 이 칸은 날짜가 꼭 있어야 한다(날짜 없는 연락 할 일은 알림이 되지 않음).
 * @param {{ title: string, dueOn: string }} values
 * @returns {{ ok: true, value: { title: string, dueOn: string } } | { ok: false, errors: Record<string, string> }}
 */
export function checkRecontactInput(values) {
  const checked = checkTaskInput({ title: values.title, dueOn: values.dueOn, repeat: "none" });
  const errors = checked.ok ? {} : { ...checked.errors };
  if (!errors.dueOn && !String(values.dueOn ?? "").trim()) errors.dueOn = "다시 연락할 날을 골라 주세요.";
  if (Object.keys(errors).length > 0 || !checked.ok) return { ok: false, errors };
  return { ok: true, value: { title: checked.value.title, dueOn: /** @type {string} */ (checked.value.dueOn) } };
}

/** 칸 제목 옆 개수 @param {number} count */
export function recontactCountText(count) {
  if (count === 0) return "없음";
  return count >= RECONTACT_SHOWN_MAX ? `${count}개 이상` : `${count}개`;
}

/** 목록 한 줄의 날짜 글 "11. 24.(화) · 6일 지남", 날짜 없으면 "날짜 없음" @param {string | null} dueOn @param {string} today */
export function recontactDateText(dueOn, today) {
  if (!dueOn) return "날짜 없음";
  const late = lateText(dueOn, today);
  return `${taskDateText(dueOn)}${late ? ` · ${late}` : ""}`;
}

/** 넣은 뒤 알림 @param {{ title: string, dueOn: string | null }} task */
export function recontactSavedText(task) {
  return `✓ '${task.title}'을(를) ${taskLongDateText(task.dueOn)} 할 일로 넣었습니다. 할 일 화면·대시보드·휴대폰 캘린더에도 뜹니다.`;
}

/**
 * 답을 잃었을 때(응답 없이 끊김·5xx) 다시 읽은 손님 카드에서 보내기 전에 없던 할 일 가운데 제목·날짜가 같은 것. 없으면 null.
 * 서버는 제목의 연이은 빈칸을 하나로 줄여 저장하므로 보낸 값도 검사(checkRecontactInput)를 거친 값을 넘긴다.
 * @template {{ id: string, title: string, dueOn: string | null }} T
 * @param {Iterable<string>} beforeIds @param {T[]} tasks @param {{ title: string, dueOn: string }} sent
 * @returns {T | null}
 */
export function findCreatedTask(beforeIds, tasks, { title, dueOn }) {
  const before = new Set(beforeIds);
  return tasks.find((task) => !before.has(task.id) && task.title === title && task.dueOn === dueOn) ?? null;
}

/** 서버 오류 → 이 칸 문장(나머지는 손님 화면 저장 실패 문장) @param {string | null} code @param {string[]} details @param {string} fallback */
export function recontactErrorText(code, details, fallback) {
  if (code === "VALIDATION_FAILED" && (details ?? []).includes("customerId")) return "이 손님을 찾지 못했습니다. 다른 화면에서 지웠을 수 있습니다. 손님 목록에서 다시 열어 주세요.";
  if (code === "VERSION_CONFLICT") return "넣는 사이 다른 화면에서 이 손님이 지워져 넣지 않았습니다. 손님 목록에서 다시 확인해 주세요.";
  if (code === "WORK_SCHEMA_OUTDATED") return "업무 자료 구조(10번)가 아직 적용되지 않아 손님에 할 일을 붙일 수 없습니다. 배포 담당에게 알려 주세요.";
  return fallback;
}
