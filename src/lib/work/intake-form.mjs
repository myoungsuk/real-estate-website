// 집 내놓기 접수 칸 목록과 입력 검사(설계서 23.4 ~ 23.6절). 공개 접수 화면(/sell/)과 Worker 접수 API가 같이 쓴다.
// 서버만 하는 검사(허용 밖 칸, 숨은 칸 website, turnstileToken, 주민등록번호 꼴 가림)는 worker 쪽에 있다.
import { cleanMultiLine, cleanSingleLine, formatKoreanWon } from "./work-format.mjs";

// 포스터 코드 글자(헷갈리는 0·1·i·l·o 뺌) 31자 중 10자. 홈페이지 접수는 예약 코드 "site"(10자가 아니라 겹치지 않음).
export const INTAKE_CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const INTAKE_CODE_LENGTH = 10;
export const INTAKE_SITE_CODE = "site";

export const INTAKE_DEAL_KINDS = Object.freeze(["sale", "jeonse", "monthly_rent"]);
export const INTAKE_TENURES = Object.freeze(["sale_unit", "public_rent", "unsure"]);
export const INTAKE_MOVE_WHEN = Object.freeze(["now", "within_3m", "within_6m", "later", "negotiable"]);
export const INTAKE_CALL_TIMES = Object.freeze(["anytime", "morning", "afternoon", "evening", "weekend"]);

export const INTAKE_LIMITS = Object.freeze({
  ownerName: 20,
  place: 80,
  dong: 10,
  ho: 10,
  message: 500,
  areaMin: 10,
  areaMax: 400,
  priceMax: 10_000_000, // 만 원
  rentMax: 100_000, // 만 원
});

const CODE_PATTERN = new RegExp(`^[${INTAKE_CODE_ALPHABET}]{${INTAKE_CODE_LENGTH}}$`, "u");

export function isIntakeCode(code) {
  return code === INTAKE_SITE_CODE || CODE_PATTERN.test(String(code ?? ""));
}

// 숫자만 남겨 0으로 시작하는 9 ~ 11자리면 그 숫자, 아니면 빈 글.
export function normalizePhoneDigits(value) {
  const digits = String(value ?? "").replace(/\D/gu, "");
  return /^0\d{8,10}$/u.test(digits) ? digits : "";
}

// 동·호수: '동'·'호' 글자와 공백을 떼고 숫자·영문·하이픈만 남긴다. 다른 글자가 있으면 null(틀림).
export function cleanUnitNumber(value, maximum = INTAKE_LIMITS.dong) {
  const text = String(value ?? "").replace(/\s+/gu, "").replace(/[동호]$/u, "");
  if (text === "") return "";
  if (!/^[0-9A-Za-z-]+$/u.test(text) || text.length > maximum) return null;
  return text;
}

// 숫자형은 정수인지만 본다. 글이면 쉼표·공백을 뗀 뒤 숫자만 있을 때만 읽는다("1e3"·"0x10"·"12.5"·"-3"은 틀림).
function optionalInteger(value, minimum, maximum) {
  if (value === undefined || value === null || value === "") return { ok: true, value: null };
  let number;
  if (typeof value === "number") number = value;
  else {
    const text = String(value).replace(/[,\s]/gu, "");
    if (!/^\d+$/u.test(text)) return { ok: false };
    number = Number(text);
  }
  if (!Number.isInteger(number) || number < minimum || number > maximum) return { ok: false };
  return { ok: true, value: number };
}

function hasLineBreak(value) {
  return /[\r\n]/u.test(String(value ?? ""));
}

// 화면이 보내기 전에, 서버가 저장하기 전에 같은 규칙으로 본다.
// complexSlugs: 공개 단지 slug 목록, mixedComplexSlugs: 분양·공공임대가 섞인 단지 slug 목록.
// 돌려주는 값: { ok: true, value } 또는 { ok: false, code, fields }(fields는 틀린 칸 이름만).
/**
 * @param {Record<string, unknown> | null | undefined} input
 * @param {{ complexSlugs?: string[], mixedComplexSlugs?: string[] }} [options]
 * @returns {{ ok: true, value: Record<string, any> } | { ok: false, code: string, fields: string[] }}
 */
export function validateIntakeInput(input, { complexSlugs = [], mixedComplexSlugs = [] } = {}) {
  const source = input && typeof input === "object" ? input : {};
  const fields = [];
  const phone = normalizePhoneDigits(source.phone);
  if (!phone) fields.push("phone");

  // 글자 수는 정리(제어 글자 빼기·공백 줄이기)한 뒤에 센다. 넘으면 잘라 받지 않고 틀림으로 돌려준다(화면 칸 maxlength도 같은 값).
  const single = (name, maximum) => {
    const text = cleanSingleLine(source[name], Infinity);
    if (hasLineBreak(source[name]) || text.length > maximum) fields.push(name);
    return text;
  };
  const ownerName = single("ownerName", INTAKE_LIMITS.ownerName);

  const dealKind = String(source.dealKind ?? "");
  if (dealKind !== "" && !INTAKE_DEAL_KINDS.includes(dealKind)) fields.push("dealKind");

  const complexSlug = source.complexSlug === undefined || source.complexSlug === null || source.complexSlug === "" ? null : String(source.complexSlug);
  if (complexSlug !== null && !complexSlugs.includes(complexSlug)) fields.push("complexSlug");
  const place = complexSlug === null ? single("place", INTAKE_LIMITS.place) : "";

  const dong = cleanUnitNumber(source.dong, INTAKE_LIMITS.dong);
  if (dong === null) fields.push("dong");
  const ho = cleanUnitNumber(source.ho, INTAKE_LIMITS.ho);
  if (ho === null) fields.push("ho");

  let tenure = String(source.tenure ?? "");
  if (tenure !== "" && !INTAKE_TENURES.includes(tenure)) fields.push("tenure");
  if (complexSlug === null || !mixedComplexSlugs.includes(complexSlug)) tenure = "";

  const area = optionalInteger(source.areaClass, INTAKE_LIMITS.areaMin, INTAKE_LIMITS.areaMax);
  if (!area.ok) fields.push("areaClass");
  const price = optionalInteger(source.priceMan, 1, INTAKE_LIMITS.priceMax);
  if (!price.ok) fields.push("priceMan");
  const rent = optionalInteger(dealKind === "monthly_rent" ? source.rentMan : null, 1, INTAKE_LIMITS.rentMax);
  if (!rent.ok) fields.push("rentMan");

  const moveWhen = String(source.moveWhen ?? "");
  if (moveWhen !== "" && !INTAKE_MOVE_WHEN.includes(moveWhen)) fields.push("moveWhen");
  const callTime = String(source.callTime ?? "");
  if (callTime !== "" && !INTAKE_CALL_TIMES.includes(callTime)) fields.push("callTime");

  const message = cleanMultiLine(source.message, Infinity);
  if (message.length > INTAKE_LIMITS.message) fields.push("message");

  if (fields.length > 0) return { ok: false, code: "VALIDATION_FAILED", fields };
  // 개인정보 처리 안내 확인(동의가 아님, 사용자 결정 2026-12-01 14:43:41 '안내 확인으로 바꿈').
  if (source.noticeAck !== true) return { ok: false, code: "INTAKE_NOTICE_REQUIRED", fields: ["noticeAck"] };
  return {
    ok: true,
    value: {
      phone,
      ownerName,
      dealKind,
      complexSlug,
      place,
      dong,
      ho,
      tenure,
      areaClass: area.value,
      priceMan: price.value,
      rentMan: rent.value,
      moveWhen,
      callTime,
      message,
      noticeAck: true,
    },
  };
}

// 공개 단지 slug 목록과 분양·공공임대가 섞인 단지 slug 목록(complexes.json의 published, unitGroups.category가 둘 이상).
// 화면(/sell/)과 Worker 접수 API가 같은 판정을 쓴다.
/**
 * @param {unknown} complexes
 * @returns {{ complexSlugs: string[], mixedComplexSlugs: string[] }}
 */
// 거래 제목·물건 이름에 호수가 들었는지(화면 옮기기 칸과 서버가 같이 씀). '숫자 + 호'(띄어 써도)는 늘 막고,
// 접수의 호수 숫자가 따로 떨어져 있어도 막는다. 뒤에 한글이 붙은 숫자('503동'·'5블록'·'2층')는 다른 뜻이라 막지 않는다
// (호수가 '5'인 5블록 접수에서 단지 이름이 막히지 않게).
export function hasUnitNumber(text, ho = "") {
  const value = String(text ?? "");
  if (/\d+\s*호/u.test(value)) return true;
  const digits = String(ho ?? "").replace(/[^0-9A-Za-z-]/gu, "");
  if (!digits) return false;
  return new RegExp(`(^|[^0-9A-Za-z])${digits}(?![0-9A-Za-z\\p{Script=Hangul}])`, "u").test(value);
}

// 공개 접수 화면 '어느 단지예요?' 단추(2026-12-02 사용자 요청). 공개 단지 중 아래 단지만 단추로 두고(면적 단추가 나옴),
// 공개 단지 자료가 없는 단지는 이름 단추로 둔다(고르면 소재지 글에 그 이름이 실리고 면적은 숫자 칸). 나머지는 '그 외'에서 직접 적는다.
// 서버는 이 목록과 상관없이 공개 단지(intakeComplexSets)를 그대로 받는다.
export const INTAKE_COMPLEX_CHIP_SLUGS = Object.freeze(["leaders-city-4", "leaders-city-5"]);
export const INTAKE_NAMED_PLACES = Object.freeze(["위드힐", "천동휴먼시아"]);

export function intakeComplexSets(complexes) {
  const published = (Array.isArray(complexes) ? complexes : []).filter((complex) => complex?.status === "published" && typeof complex.slug === "string");
  return {
    complexSlugs: published.map((complex) => complex.slug),
    mixedComplexSlugs: published
      .filter((complex) => new Set((complex.unitGroups ?? []).map((unit) => unit?.category)).size > 1)
      .map((complex) => complex.slug),
  };
}

export const INTAKE_DEAL_KIND_LABELS = Object.freeze({ sale: "매매", jeonse: "전세", monthly_rent: "월세" });
export const INTAKE_TENURE_LABELS = Object.freeze({ sale_unit: "분양", public_rent: "공공임대", unsure: "분양·공공임대 모름" });
export const INTAKE_MOVE_WHEN_LABELS = Object.freeze({ now: "바로", within_3m: "3개월 안", within_6m: "6개월 안", later: "그 뒤", negotiable: "협의" });
export const INTAKE_CALL_TIME_LABELS = Object.freeze({ anytime: "아무 때나", morning: "오전", afternoon: "오후", evening: "저녁", weekend: "주말" });

// 희망 가격 글: 매매 "4억 5,000만 원", 전세 "보증금 2억 원", 월세 "보증금 3,000만 원 · 월 90만 원". 값이 없으면 빈 글.
export function intakePriceText({ dealKind = "", priceMan = null, rentMan = null } = {}) {
  const won = (man) => (Number.isInteger(man) && man > 0 ? formatKoreanWon(man * 10_000) : "");
  const price = won(priceMan);
  const rent = dealKind === "monthly_rent" ? won(rentMan) : "";
  const parts = [];
  if (price) parts.push(dealKind === "jeonse" || dealKind === "monthly_rent" ? `보증금 ${price}` : price);
  if (rent) parts.push(`월 ${rent}`);
  return parts.join(" · ");
}

// 손님으로 옮길 때 손님 카드 '요구' 칸(또는 메모)에 넣는 글. 빈 칸은 줄을 만들지 않는다.
// complexName: 고른 단지 이름(없으면 place를 소재지로 씀). 호수는 이 글에만 옮긴다(거래 제목에 넣지 않음, 설계서 23.8절).
export function intakeNeedsText(value = {}, { complexName = "" } = {}) {
  const lines = ["[집 내놓기 접수]"];
  const add = (label, text) => {
    if (text) lines.push(`${label}: ${text}`);
  };
  add("거래", INTAKE_DEAL_KIND_LABELS[value.dealKind] ?? "");
  if (complexName) add("단지", complexName);
  else add("소재지", value.place ?? "");
  const unit = [value.dong ? `${value.dong}동` : "", value.ho ? `${value.ho}호` : ""].filter(Boolean).join(" ");
  add("동·호수", unit);
  add("구분", INTAKE_TENURE_LABELS[value.tenure] ?? "");
  add("전용면적", Number.isInteger(value.areaClass) ? `${value.areaClass}㎡대` : "");
  add("희망 가격", intakePriceText(value));
  add("이사 가능", INTAKE_MOVE_WHEN_LABELS[value.moveWhen] ?? "");
  add("통화 편한 때", INTAKE_CALL_TIME_LABELS[value.callTime] ?? "");
  add("하실 말씀", value.message ?? "");
  return lines.join("\n");
}
