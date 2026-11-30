// 계약서 AI '거래에 넣기' 뒤 손님 메모(계약 요약) 미리 채우기(중개날개 대조표 판 4 9위 남은 절반, 2026-11-30).
// - 글은 거래에 넣은 뒤의 거래 칸(확정 응답의 deal)과 AI로 넣은 둘째 이후 중도금 일정(확정 응답의 events)에서만 만든다.
//   사람이 결과 고르기 화면에서 고른 값(과 그 전에 거래에 있던 값)만 들어가고, AI가 읽기만 한 칸(계약금·중도금·잔금 금액, 물건 표시, 근거 글)과
//   계약서 원문·주민등록번호는 넣지 않는다.
// - 미리 채운 글은 화면 메모리에만 있고, 사람이 고친 뒤 '메모 넣기'를 눌러야 기존 메모 API(POST notes, 손님·거래 연결)로 만든다.
//   메모 규칙(20,000자, 주민등록번호 꼴 가림, 감사 note.create, 휴지통, 손님 마지막 연락일 갱신)은 손님 카드 메모 그대로다.
import { aiDateText } from "./contract-ai-view.mjs";
import { DEAL_TYPE_LABELS, PARTY_ROLE_LABELS } from "./customers-view.mjs";
import { formatKoreanWon } from "./work-format.mjs";

export const AI_MEMO_HEADING = "손님 메모에 계약 요약 넣기";
export const AI_MEMO_LEAD_TEXT = "거래에 넣은 값으로 계약 요약을 채웠습니다. 아직 메모에 넣지 않았습니다. 고칠 것은 고친 뒤 '메모 넣기'를 눌러 주세요.";
export const AI_MEMO_SOFT_TEXT = "계약금·중도금·잔금 금액과 물건 표시는 거래에 넣지 않은 값이라 넣지 않았습니다. 주민등록번호처럼 보이는 숫자는 저장할 때 가려집니다. 메모를 넣으면 그 손님의 마지막 연락일이 오늘로 바뀝니다.";
export const AI_MEMO_PICK_TEXT = "메모를 넣을 손님을 하나 이상 골라 주세요.";

const won = (value) => (Number.isSafeInteger(value) && value >= 0 ? formatKoreanWon(value) : "");
const EXTRA_MIDDLE = /^(\d+)차 중도금/u;

/**
 * 계약 요약 글. 값이 없는 줄은 뺀다.
 * @param {Record<string, any>} deal 거래에 넣은 뒤의 거래(확정 응답의 deal, camelCase)
 * @param {{ kind: string, source: string, title: string, dueOn: string }[]} events 확정 응답의 그 거래 일정
 * @param {string} today 한국 날짜 YYYY-MM-DD
 */
export function aiMemoText(deal, events, today) {
  const lines = [`[계약 요약] ${String(deal?.title ?? "").trim()}`.trimEnd()];
  const type = DEAL_TYPE_LABELS[deal?.dealType] ?? "";
  if (type) lines.push(`거래 종류: ${type}`);
  const money = [];
  if (deal?.dealType === "sale" || deal?.dealType === "exchange") money.push(["거래금액", deal.priceWon]);
  if (deal?.dealType === "jeonse" || deal?.dealType === "monthly_rent") money.push(["보증금", deal.depositWon]);
  if (deal?.dealType === "monthly_rent") money.push(["월세", deal.monthlyRentWon]);
  for (const [label, value] of money) if (won(value)) lines.push(`${label}: ${won(value)}`);
  if (deal?.contractOn) lines.push(`계약일: ${aiDateText(deal.contractOn)}`);
  // 둘째 이후 중도금은 AI로 넣은 직접 일정(kind custom, source ai_confirmed, 제목 'n차 중도금(…)')이다. 제목의 괄호 부분(물건 표시)은 넣지 않는다.
  const extras = (events ?? [])
    .filter((event) => event.kind === "custom" && event.source === "ai_confirmed" && EXTRA_MIDDLE.test(event.title ?? "") && event.dueOn)
    .map((event) => ({ n: Number(EXTRA_MIDDLE.exec(event.title)[1]), on: event.dueOn }))
    .sort((a, b) => a.n - b.n);
  if (deal?.middlePaymentOn) lines.push(`${extras.length > 0 ? "1차 중도금" : "중도금"}: ${aiDateText(deal.middlePaymentOn)}`);
  for (const extra of extras) lines.push(`${extra.n}차 중도금: ${aiDateText(extra.on)}`);
  if (deal?.balanceOn) lines.push(`잔금: ${aiDateText(deal.balanceOn)}`);
  lines.push(`계약서 AI 결과를 확인해 거래에 넣은 값입니다(${today}).`);
  return lines.join("\n");
}

/**
 * 메모를 넣을 수 있는 손님(그 거래의 참여자). 한 손님이 쪽 둘로 붙어 있으면 한 줄로 묶는다.
 * 처음에는 손님 카드에서 온 손님(from)만 고른다. from이 없거나 참여자가 아니면 첫 손님을 고른다(돌아가기 고리와 같은 손님).
 * @param {{ customerId: string, role: string, displayName: string }[]} parties @param {string | null} from
 */
export function aiMemoTargets(parties, from) {
  const byId = new Map();
  for (const party of parties ?? []) {
    const item = byId.get(party.customerId) ?? { customerId: party.customerId, displayName: party.displayName, roles: [] };
    if (!item.roles.includes(party.role)) item.roles.push(party.role);
    byId.set(party.customerId, item);
  }
  const items = [...byId.values()];
  const pick = items.some((item) => item.customerId === from) ? from : items[0]?.customerId ?? null;
  return items.map((item) => ({
    customerId: item.customerId,
    label: `${item.displayName} (${item.roles.map((role) => PARTY_ROLE_LABELS[role] ?? role).join("·")})`,
    displayName: item.displayName,
    checked: item.customerId === pick,
  }));
}

/** @param {number} n 고른 손님 수 */
export const aiMemoButtonText = (n) => (n > 0 ? `메모 넣기 (손님 ${n}명)` : "메모 넣기");

/** @param {number} made */
export const aiMemoDoneText = (made) => `✓ 손님 ${made}명의 메모에 계약 요약을 넣었습니다. 손님 카드 '메모'에서 보고 고칠 수 있습니다.`;

/** 앞 손님은 넣었고 다음 손님이 알려진 까닭으로 막혔을 때. 넣은 손님은 다시 보내지 않는다. @param {number} made @param {string} name @param {string} reason */
export const aiMemoPartialText = (made, name, reason) =>
  `손님 ${made}명은 넣었고 ${name} 손님은 넣지 못했습니다. ${reason} 다시 누르면 넣지 못한 손님만 넣습니다.`;

/** 답 없이 끊겼을 때(코드 없음·5xx). 서버가 넣고 답만 잃었을 수 있어 다시 보내지 않는다. @param {number} made @param {string} name */
export const aiMemoUnsureText = (made, name) =>
  `${made > 0 ? `손님 ${made}명은 넣었지만, ` : ""}${name} 손님 메모는 답이 오지 않아 들어갔는지 확인하지 못했습니다. 손님 카드 '메모'에서 확인한 뒤, 없으면 위 글을 복사해 손님 카드에서 넣어 주세요.`;
