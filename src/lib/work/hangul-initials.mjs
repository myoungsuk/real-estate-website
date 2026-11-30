// 한글 초성 찾기(손님 이름을 'ㅇㅎㅈ'처럼 첫 자음으로 찾기, 2026-11-30 중개날개 대조표 10위). 서버(worker/work-customers.mjs)와 화면이 같이 쓰는 순수 함수다.
// - 찾기 말이 한글 자음(+ 띄어쓰기)으로만 돼 있을 때만 초성 찾기로 본다. 글자가 하나라도 섞이면 null(보통 글자 찾기).
// - 서버의 찾기 말은 NFKC를 거친다. 그러면 호환 자모 'ㅇ'(U+3147)이 첫소리 자모 'ᄋ'(U+110B)로 바뀌므로 둘 다 받아 호환 자모로 되돌린다.
// - 겹받침 자모(ㄳ·ㄵ 등)는 첫소리가 될 수 없어 초성 찾기로 보지 않는다. ㄲ·ㄸ·ㅃ·ㅆ·ㅉ는 그대로 구분한다('ㄱ'으로 '꼬'를 찾지 않음).
// - 이름의 초성은 완성형 한글 글자만 뽑고, 이름에 이미 들어 있는 자음은 그대로 둔다. 띄어쓰기·숫자·영문 등 그 밖의 글자는 뺀다.

/** 초성 찾기 때 서버가 읽는 손님 수 상한(최근 고친 순). D1에 초성 칸이 없어(구조 변경 없이) 이름을 읽어 Worker에서 맞춘다. */
export const INITIALS_SCAN_LIMIT = 2000;

/** 첫소리 19개(완성형 한글 순서). */
export const HANGUL_INITIALS = Object.freeze(["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"]);

const SYLLABLE_FIRST = 0xac00;
const SYLLABLE_LAST = 0xd7a3;
const SYLLABLES_PER_INITIAL = 21 * 28;
const CHOSEONG_FIRST = 0x1100; // 첫소리 자모 ᄀ(NFKC 뒤 모양)
const INITIAL_SET = new Set(HANGUL_INITIALS);

/** 자음 한 글자(호환 자모 또는 첫소리 자모)를 호환 자모 첫소리로. 첫소리가 될 수 없으면 null. */
function initialOf(char) {
  if (INITIAL_SET.has(char)) return char;
  const code = char.codePointAt(0) ?? 0;
  if (code >= CHOSEONG_FIRST && code < CHOSEONG_FIRST + HANGUL_INITIALS.length) return HANGUL_INITIALS[code - CHOSEONG_FIRST];
  return null;
}

/**
 * 찾기 말이 초성 찾기인지 보고, 맞으면 띄어쓰기를 뺀 호환 자모 글자를 돌려준다(예 ' ㅇㅎ ㅈ' → 'ㅇㅎㅈ'). 아니면 null.
 * @param {unknown} value
 * @returns {string | null}
 */
export function initialsQuery(value) {
  if (typeof value !== "string") return null;
  let out = "";
  for (const char of value) {
    if (/\s/u.test(char)) continue;
    const initial = initialOf(char);
    if (initial === null) return null;
    out += initial;
  }
  return out || null;
}

/**
 * 이름의 초성 글자(예 '이한중' → 'ㅇㅎㅈ', '가상 손님 1' → 'ㄱㅅㅅㄴ').
 * @param {unknown} value
 * @returns {string}
 */
export function hangulInitials(value) {
  if (typeof value !== "string") return "";
  let out = "";
  for (const char of value.normalize("NFC")) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= SYLLABLE_FIRST && code <= SYLLABLE_LAST) {
      out += HANGUL_INITIALS[Math.floor((code - SYLLABLE_FIRST) / SYLLABLES_PER_INITIAL)];
      continue;
    }
    const initial = initialOf(char);
    if (initial !== null) out += initial;
  }
  return out;
}

/**
 * 이름의 초성 글자 어디든 찾기 초성이 이어서 들어 있으면 참('ㅎㅈ'은 '이한중'에 맞음).
 * @param {unknown} name
 * @param {string | null} query initialsQuery()가 돌려준 값
 */
export function matchesInitials(name, query) {
  if (!query) return false;
  return hangulInitials(name).includes(query);
}
