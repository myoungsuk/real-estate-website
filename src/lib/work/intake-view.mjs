// 집 내놓기 접수함(설계서 23.7·23.8절)의 화면 문장·검사 순수 함수. 서버 요청·브라우저 저장·주소 변경·DOM을 쓰지 않는다.
// 목록의 '물어볼 것 개수'는 서버가 세지 않고 화면이 목록 줄로 askListFor(...).length를 센다. Worker가 불러 써도 되게 브라우저 API를 넣지 않는다.
// 접수 칸 이름은 D1 intakes 칸(23.4절)을 camelCase로 바꾼 것이다: phoneDigits·ownerName·dealKind·complexSlug·place·dong·ho·tenure·
// areaClass·priceMan·rentMan·moveWhen·callTime·message. 호수(ho)는 목록·거래 제목·주소·감사에 넣지 않는다.
// 전화 글은 손님 화면과 같은 phoneText(customers-view.mjs)를 쓴다.

export const INTAKE_STATUS_LABELS = Object.freeze({ new: "새로", contacted: "연락함", held: "보류", moved: "손님으로 옮김" });
// 거르기 단추 순서(급한 것부터)
export const INTAKE_STATUS_ORDER = Object.freeze(["new", "contacted", "held", "moved"]);
// 거래 종류·분양 구분·이사 시기·통화 때 글과 희망 가격 글은 공개 접수 화면·Worker와 같은 intake-form.mjs 한 곳의 것을 다시 내보낸다.
import { INTAKE_CALL_TIME_LABELS, INTAKE_DEAL_KIND_LABELS, INTAKE_MOVE_WHEN_LABELS, INTAKE_NAMED_PLACES, INTAKE_TENURE_LABELS, hasUnitNumber, intakePriceText } from "./intake-form.mjs";
import { DEAL_SCHEDULE_TARGET_LABELS } from "./customers-view.mjs";
export { INTAKE_CALL_TIME_LABELS, INTAKE_DEAL_KIND_LABELS, INTAKE_MOVE_WHEN_LABELS, INTAKE_TENURE_LABELS, intakePriceText };

export const INTAKE_PAGE_SIZE = 20;
export const POSTER_LABEL_MAX = 30;
export const POSTER_LIMIT = 30;
export const INTAKE_DEAL_TITLE_MAX = 80;
export const INTAKE_KEEP_DAYS = 90;
// 남은 날이 이 값 이하면 빨간 글자 + 글로 알린다(색만으로 알리지 않음)
export const INTAKE_URGENT_DAYS = 7;
export const ASK_DONE_TEXT = "더 물어볼 것 없음";
export const PUBLIC_RENT_ASK_TEXT = "공공임대 세대: 매매·전대가 되는 경우인지 계약 조건부터 확인";
export const SPAM_CONFIRM_TEXT = "장난 접수로 표시하고 휴지통으로 옮깁니다. 7일 안에 휴지통에서 되살릴 수 있습니다.";
export const ROTATE_CONFIRM_TEXT = "새 주소를 만들면 옛 QR은 바로 막힙니다. 붙여 둔 포스터를 새로 뽑아 바꿔 붙여야 합니다.";

/**
 * 공개 단지 자료에서 접수함이 쓰는 것만 뽑는다. 분양·임대 묶음이 둘 이상이면 섞인 단지(mixed)다(공개 접수 화면과 같은 기준).
 * @param {{ slug: string, name: string, unitGroups?: { category: string }[] }[]} complexes
 * @returns {{ slug: string, name: string, mixed: boolean }[]}
 */
export function intakeComplexList(complexes) {
  return (complexes ?? []).map((complex) => ({
    slug: complex.slug,
    name: complex.name,
    mixed: new Set((complex.unitGroups ?? []).map((unit) => unit.category)).size > 1,
  }));
}

const findComplex = (complexes, slug) => (slug ? (complexes ?? []).find((complex) => complex.slug === slug) ?? null : null);
const isBlank = (value) => value === undefined || value === null || value === "";

/**
 * '통화 때 물어볼 것'. 빈 칸을 23.7절 차례로 모은다. 저장하지 않고 볼 때마다 계산한다. 손님으로 옮긴 접수는 개인 칸이 비어 있어 [].
 * 목록 줄은 호수 글 대신 hasHo만 오므로 hasHo가 참이면 호수를 묻지 않는다.
 * 공공임대를 골랐으면 맨 앞에 계약 조건 확인을 더한다. 빈 배열이면 화면은 ASK_DONE_TEXT를 보인다.
 * @param {Record<string, any> | null | undefined} intake @param {{ slug: string, name: string, mixed: boolean }[]} complexes
 * @returns {{ key: string, text: string }[]}
 */
export function askListFor(intake, complexes) {
  if (!intake || intake.status === "moved") return [];
  const list = [];
  if (intake.tenure === "public_rent") list.push({ key: "publicRent", text: PUBLIC_RENT_ASK_TEXT });
  if (isBlank(intake.dealKind)) list.push({ key: "dealKind", text: "거래 종류" });
  if (isBlank(intake.complexSlug) && isBlank(intake.place)) list.push({ key: "complex", text: "단지(또는 소재지)" });
  if (isBlank(intake.dong)) list.push({ key: "dong", text: "동" });
  if (isBlank(intake.ho) && intake.hasHo !== true) list.push({ key: "ho", text: "호수" });
  const complex = findComplex(complexes, intake.complexSlug);
  if (complex?.mixed && (isBlank(intake.tenure) || intake.tenure === "unsure")) list.push({ key: "tenure", text: "분양·공공임대" });
  if (isBlank(intake.areaClass)) list.push({ key: "areaClass", text: "전용면적" });
  if (isBlank(intake.priceMan)) list.push({ key: "priceMan", text: "희망 가격" });
  if (intake.dealKind === "monthly_rent" && isBlank(intake.rentMan)) list.push({ key: "rentMan", text: "월세" });
  if (isBlank(intake.moveWhen)) list.push({ key: "moveWhen", text: "이사 시기" });
  if (isBlank(intake.ownerName)) list.push({ key: "ownerName", text: "이름" });
  return list;
}

/**
 * 어디 집인지: "리더스시티 5블록 503동", '그 외'(옛 '다른 곳')면 "대동 ○○아파트(직접 적음) 12동". 이름 단추(INTAKE_NAMED_PLACES)로 고른 곳은 "위드힐 12동"처럼 '(직접 적음)' 없이. 호수는 넣지 않는다.
 * 목록 줄은 소재지 앞 20자만 온다(서버가 자름). 단지가 공개 목록에서 빠졌으면 "목록에 없는 단지".
 * @param {Record<string, any>} intake @param {{ slug: string, name: string }[]} complexes
 */
export function intakePlaceText(intake, complexes) {
  const complex = findComplex(complexes, intake?.complexSlug);
  const place = intake?.complexSlug ? (complex?.name ?? "목록에 없는 단지") : intake?.place ? (INTAKE_NAMED_PLACES.includes(intake.place) ? intake.place : `${intake.place}(직접 적음)`) : "";
  return [place, intake?.dong ? `${intake.dong}동` : ""].filter(Boolean).join(" ");
}

/** 거래 제목 처음 값 "<단지 이름> <동>동"(호수 없음, 80자). 단지·소재지가 없으면 "집 내놓기 접수" @param {Record<string, any>} intake @param {{ slug: string, name: string }[]} complexes */
export function intakeDealTitle(intake, complexes) {
  const complex = findComplex(complexes, intake?.complexSlug);
  // 소재지에 적힌 '숫자+호'는 처음 값에 넣지 않는다(물건 이름과 같은 방식).
  const where = complex?.name ?? (intake?.complexSlug ? "" : String(intake?.place ?? "").replace(/\d+\s*호/gu, " ").replace(/\s+/gu, " ").trim());
  const title = [where, intake?.dong ? `${intake.dong}동` : ""].filter(Boolean).join(" ") || "집 내놓기 접수";
  return title.slice(0, INTAKE_DEAL_TITLE_MAX);
}

/** 접수 칸을 짧은 글 조각으로(상세 카드 한 줄). 이름·면적·가격·이사·통화 때 @param {Record<string, any>} intake */
export function intakeDetailBits(intake) {
  const tenure = intake?.tenure === "sale_unit" ? " 분양" : intake?.tenure === "public_rent" ? " 공공임대" : "";
  const price = intakePriceText(intake);
  return [
    intake?.ownerName ? `이름 ${intake.ownerName}` : "",
    Number.isInteger(intake?.areaClass) ? `전용 ${intake.areaClass}㎡대${tenure}` : tenure ? tenure.trim() : "",
    price ? `희망 ${price}` : "",
    INTAKE_MOVE_WHEN_LABELS[intake?.moveWhen] ? `이사 ${INTAKE_MOVE_WHEN_LABELS[intake.moveWhen]}` : "",
    INTAKE_CALL_TIME_LABELS[intake?.callTime] ? `${INTAKE_CALL_TIME_LABELS[intake.callTime]}에 전화` : "",
  ].filter(Boolean);
}

/** 어디서 온 접수인지: 홈페이지 접수 "홈페이지", 지운 포스터 "지운 포스터" @param {{ source?: string, posterLabel?: string | null }} item */
export function intakeSourceText(item) {
  if (item?.source === "site") return "홈페이지";
  return item?.posterLabel || "지운 포스터";
}

function koreaParts(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const korea = new Date(date.getTime() + 9 * 3600 * 1000);
  return {
    key: korea.toISOString().slice(0, 10),
    year: korea.getUTCFullYear(),
    month: korea.getUTCMonth() + 1,
    day: korea.getUTCDate(),
    time: korea.toISOString().slice(11, 16),
  };
}

/** 받은 때: "오늘 13:52"·"어제 21:40"·"11월 28일 14:03"(다른 해면 "2025년 …") @param {string} iso @param {Date} [now] */
export function intakeWhenText(iso, now = new Date()) {
  const at = koreaParts(iso);
  const today = koreaParts(now.toISOString());
  if (!at || !today) return "";
  const yesterday = koreaParts(new Date(now.getTime() - 86400000).toISOString());
  if (at.key === today.key) return `오늘 ${at.time}`;
  if (at.key === yesterday?.key) return `어제 ${at.time}`;
  return `${at.year === today.year ? "" : `${at.year}년 `}${at.month}월 ${at.day}일 ${at.time}`;
}

/** 90일 보관 남은 날. 서버가 한국 날짜로 센 daysLeft(0 아래 없음). urgent면 빨간 글자 + 글 @param {number | null | undefined} daysLeft */
export function intakeKeepText(daysLeft) {
  if (!Number.isInteger(daysLeft)) return { text: "", urgent: false };
  const days = Math.max(0, daysLeft);
  return { text: days === 0 ? "오늘 밤 휴지통으로 갑니다" : `${days}일 뒤 휴지통으로 갑니다`, urgent: days <= INTAKE_URGENT_DAYS };
}

/** 지금 상태에서 고를 수 있는 다음 상태(23.7절). moved는 옮기기로만 간다 @param {string} status */
export function intakeStatusChoices(status) {
  if (status === "new") return ["contacted", "held"];
  if (status === "contacted") return ["held"];
  if (status === "held") return ["contacted"];
  return [];
}

/** 목록 요청 주소 값 @param {{ status?: string | null, cursor?: string | null }} options */
export function intakeListQuery({ status = null, cursor = null } = {}) {
  const query = new URLSearchParams();
  if (status && INTAKE_STATUS_ORDER.includes(status)) query.set("status", status);
  if (cursor) query.set("cursor", cursor);
  query.set("limit", String(INTAKE_PAGE_SIZE));
  return query;
}

/**
 * 거르기 단추 숫자. 전체는 네 상태의 합 @param {{ new?: number, contacted?: number, held?: number, moved?: number } | null | undefined} counts
 * @returns {{ new: number, contacted: number, held: number, moved: number, all: number }}
 */
export function intakeCountsWithAll(counts) {
  const value = (name) => (Number.isInteger(counts?.[name]) ? counts[name] : 0);
  const result = Object.fromEntries(INTAKE_STATUS_ORDER.map((name) => [name, value(name)]));
  return { ...result, all: INTAKE_STATUS_ORDER.reduce((sum, name) => sum + value(name), 0) };
}

/**
 * 옮길 때 거래의 물건 이름. 단지가 있으면 단지 이름만, 없으면 소재지에서 '숫자 + 호'(띄어 써도)를 뺀 글.
 * 그래도 호수 검사(hasUnitNumber)에 걸리면 빈 글이다(물건 이름은 고칠 칸이 없어 막지 않고 비움).
 * @param {{ complexName?: string | null, place?: string, ho?: string }} input
 */
export function intakePropertyLabel({ complexName = null, place = "", ho = "" } = {}) {
  const raw = complexName ? String(complexName) : String(place ?? "").replace(/\d+\s*호/gu, " ");
  const label = raw.replace(/\s+/gu, " ").trim().slice(0, 80);
  return hasUnitNumber(label, ho) ? "" : label;
}

/**
 * 손님으로 옮기기 본문(23.8절)과 칸별 오류. 거래 제목에 호수가 들어가면 막는다(제목은 캘린더 구독으로 Google·Apple에 간다).
 * @param {{ intake: Record<string, any>, target: "new" | "existing", customerId?: string, displayName?: string, makeDeal: boolean,
 *   title?: string, dealType?: string, propertyKind?: string, scheduleTarget?: string, propertyLabel?: string }} input
 * @returns {{ ok: true, body: Record<string, unknown> } | { ok: false, errors: Record<string, string> }}
 */
export function intakeMoveBody(input) {
  const errors = {};
  const intake = input?.intake ?? {};
  if (input?.target !== "new" && input?.target !== "existing") errors.target = "새 손님인지, 이미 있는 손님인지 골라 주세요.";
  if (input?.target === "existing" && !input?.customerId) errors.customerId = "붙일 손님을 골라 주세요.";
  const displayName = String(input?.displayName ?? "").trim();
  if (displayName.length > 60) errors.displayName = "손님 이름은 60자까지 넣을 수 있습니다.";
  const body = { version: intake.version, target: input?.target, makeDeal: Boolean(input?.makeDeal) };
  if (input?.target === "existing") body.customerId = input.customerId;
  if (input?.target === "new" && displayName) body.displayName = displayName;
  if (input?.makeDeal) {
    const title = String(input?.title ?? "").replace(/\s+/gu, " ").trim();
    const ho = String(intake.ho ?? "");
    if (!title) errors.title = "거래 제목을 넣어 주세요.";
    else if (title.length > INTAKE_DEAL_TITLE_MAX) errors.title = `거래 제목은 ${INTAKE_DEAL_TITLE_MAX}자까지 넣을 수 있습니다.`;
    // 호수 검사는 서버와 같은 순수 함수(intake-form.mjs hasUnitNumber). 뒤에 '동'이 붙은 숫자는 동 번호라 막지 않는다.
    else if (hasUnitNumber(title, ho)) {
      errors.title = "거래 제목에는 호수를 넣지 않습니다. 호수는 손님 카드 '찾는 조건'으로 옮겨집니다.";
    }
    if (!["sale", "jeonse", "monthly_rent"].includes(input?.dealType ?? "")) errors.dealType = "거래 종류를 골라 주세요.";
    if (!["housing", "officetel", "other", "land"].includes(input?.propertyKind ?? "")) errors.propertyKind = "물건 종류를 골라 주세요.";
    // 오피스텔이면 일정 기준이 꼭 있어야 한다(서버 assertDealConsistent, 손님 카드 checkDealInput과 같은 글). 오피스텔이 아니면 보내지 않는다.
    const officetel = input?.propertyKind === "officetel";
    if (officetel && !Object.hasOwn(DEAL_SCHEDULE_TARGET_LABELS, input?.scheduleTarget ?? "")) errors.scheduleTarget = "오피스텔 일정 기준을 골라 주세요.";
    // 물건 이름은 화면에서 고칠 칸이 없으므로 막지 않고, 보내기 전 검사에 걸리면 비워서 보낸다(서버 400으로 옮기기가 막히지 않게).
    const label = String(input?.propertyLabel ?? "").slice(0, 80);
    body.deal = { title, dealType: input?.dealType, propertyKind: input?.propertyKind, propertyLabel: hasUnitNumber(label, ho) ? "" : label };
    if (officetel) body.deal.scheduleTarget = input?.scheduleTarget;
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, body };
}

// 옮기기 응답을 잃었을 때(응답 없이 끊김·코드 없음·5xx, 손님 카드 dealSaveUnsure와 같은 판정) 그 접수를 한 번 다시 읽어 견준다.
export const INTAKE_MOVE_RECHECK_TEXT = "응답을 받지 못해 옮겨졌는지 다시 확인하고 있습니다…";
export const INTAKE_MOVE_RECOVERED_TEXT = "응답은 받지 못했지만 다시 확인해 보니 손님 카드로 옮겨졌습니다.";
export const INTAKE_MOVE_NOT_MOVED_TEXT = "옮겨지지 않았습니다. 잠시 뒤 '손님 카드로 옮기기'를 다시 눌러 주세요.";
export const INTAKE_MOVE_UNKNOWN_TEXT = "옮겨졌는지 확인하지 못했습니다. 화면을 새로 불러와 이 접수가 '손님으로 옮김'에 있는지 확인해 주세요.";

/** 포스터 종류 글자. 단지가 있으면 엘리베이터용 @param {{ complexSlug?: string | null }} poster */
export function posterKindText(poster) {
  return poster?.complexSlug ? "엘리베이터용" : "유리문용";
}

/** 포스터 이름 검사(1 ~ 30자, 관리자만 봄). 문제가 없으면 "" @param {string} label */
export function posterLabelError(label) {
  const text = String(label ?? "").trim();
  if (!text) return "포스터 이름을 넣어 주세요. 예: 5블록 101동 엘리베이터";
  if (text.length > POSTER_LABEL_MAX) return `포스터 이름은 ${POSTER_LABEL_MAX}자까지 넣을 수 있습니다.`;
  return "";
}

/** 주소를 화면에 짧게: "leaderscityhappy.com/sell/?p=…" @param {string} url */
export function posterUrlText(url) {
  return String(url ?? "").replace(/^https?:\/\//u, "");
}

/** 카톡 글 복사. 접수 주소와 사무소 이름·전화만 싣는다 @param {string} url @param {{ brandName: string, mobile: string }} office */
export function intakeShareText(url, office) {
  return [
    "집을 내놓으실 때 아래 주소에서 세 칸만 적어 주시면 대표가 직접 전화드립니다.",
    url,
    `${office.brandName} ${office.mobile}`,
  ].join("\n");
}

/** 포스터 받은 수 한 줄 @param {{ receivedCount?: number, lastReceivedAt?: string | null }} item @param {Date} [now] */
export function posterCountText(item, now = new Date()) {
  const count = Number.isInteger(item?.receivedCount) ? item.receivedCount : 0;
  const last = item?.lastReceivedAt ? intakeWhenText(item.lastReceivedAt, now) : "";
  return `${count.toLocaleString("ko-KR")}건 접수${last ? ` · 마지막 ${last}` : ""}`;
}

/** 휴지통 '지운 접수' 칸의 까닭 글 @param {string} reason */
export function intakeTrashReasonText(reason) {
  return { user: "지움", expired: "90일 지남", spam: "장난 접수" }[reason] ?? "지움";
}

// ── 휴지통 '지운 접수' 칸(설계서 23.8절 안 B: 공용 휴지통 묶음과 따로 그림, 목록 API·커서도 따로) ──
// 이름(label)은 '접수 · 부르실 이름' 또는 '접수 · 받은 때'라 받침이 정해지지 않으므로 조사를 붙이지 않는 문장으로 쓴다.
export const INTAKE_TRASH_FILTER = "intake";
export const INTAKE_TRASH_TAG = "접수";
export const INTAKE_PURGE_WHAT_TEXT = "이름·전화·동·호수·가격·남긴 말이 모두 지워지고 되살릴 수 없습니다.";

/** 지운 접수 목록 주소(limit 20, 지운 때 최근 순) @param {{ cursor?: string | null }} [options] */
export function intakeTrashQuery({ cursor = null } = {}) {
  const query = new URLSearchParams();
  if (cursor) query.set("cursor", cursor);
  query.set("limit", String(INTAKE_PAGE_SIZE));
  return query;
}

/** '지운 접수 n건 · 지운 때 최근 순' @param {number} count @param {boolean} [more] */
export const intakeTrashStripText = (count, more = false) => `지운 접수 ${count.toLocaleString("ko-KR")}건${more ? " 이상" : ""} · 지운 때 최근 순`;
export const INTAKE_TRASH_EMPTY_TEXT = "지운 접수가 없습니다. 지운 접수와 90일 지난 접수는 7일 동안 여기에 있습니다.";
// 90일 지남(expired)으로 온 접수는 접수일이 그대로라 다음 03:00 정리 때 다시 휴지통으로 간다(설계서 23장, 시험 T2-262).
// 보관 기간을 늘리는 칸은 두지 않고 설계서 문장 그대로 알린다.
export const INTAKE_RESTORE_EXPIRED_TEXT = "90일이 지난 접수는 오늘 밤 다시 휴지통으로 갑니다. 손님으로 옮겨 두세요";
/** @param {string} label @param {string} [reason] 휴지통 목록 items[].reason */
export const intakeRestoreText = (label, reason) => reason === "expired"
  ? `✓ 지운 접수를 되살렸습니다('${label}'). ${INTAKE_RESTORE_EXPIRED_TEXT}.`
  : `✓ 지운 접수를 되살렸습니다('${label}'). 접수함에서 다시 볼 수 있습니다.`;
/** @param {string} label */
export const intakePurgeAskTitle = (label) => `'${label}' — 영구 삭제할까요?`;
/** @param {string} label @param {string} backupNotice */
export const intakePurgeResultText = (label, backupNotice) => `✓ 지운 접수를 영구 삭제했습니다('${label}'). 되살릴 수 없습니다. ${backupNotice}`;

/** 되살리기·영구 삭제 실패 글. 없는 접수(NOT_FOUND)는 목록을 새로 읽는다 @param {string | null} code @param {string} fallback @param {"restore" | "purge"} [action] */
export function intakeTrashErrorText(code, fallback, action = "restore") {
  /** @type {Record<string, string>} */
  const texts = {
    NOT_FOUND: "이미 되살렸거나 영구 삭제된 접수입니다(다른 관리자 화면에서 먼저 했을 수 있습니다). 목록을 새로 불러왔습니다.",
    INTAKE_DISABLED: "집 내놓기 접수가 꺼져 있습니다.",
  };
  const text = (code && texts[code]) || fallback;
  return `${action === "purge" ? "영구 삭제하지 못했습니다." : "되살리지 못했습니다."} ${text}`;
}

/** 접수함 화면만의 오류 문장. 없으면 fallback(손님 화면과 같은 문장) @param {string | null} code @param {string} fallback */
export function intakeErrorText(code, fallback) {
  const texts = {
    INTAKE_DISABLED: "집 내놓기 접수함이 아직 켜지지 않았습니다.",
    POSTER_LIMIT_REACHED: `포스터는 ${POSTER_LIMIT}개까지 만들 수 있습니다. 쓰지 않는 포스터를 지운 뒤 다시 해 주세요.`,
    INTAKE_ALREADY_MOVED: "이미 손님으로 옮긴 접수입니다. '다시 불러오기'로 새 내용을 봐 주세요.",
    NOT_FOUND: "찾지 못했습니다. 다른 화면에서 지웠거나 90일이 지나 휴지통으로 갔을 수 있습니다.",
  };
  return texts[code ?? ""] ?? fallback;
}
