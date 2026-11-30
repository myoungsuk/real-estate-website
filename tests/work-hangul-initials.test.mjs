// 한글 초성 찾기 순수 함수(src/lib/work/hangul-initials.mjs) 시험. 이름은 모두 지어낸 값이다.
import test from "node:test";
import assert from "node:assert/strict";
import { HANGUL_INITIALS, hangulInitials, initialsQuery, matchesInitials } from "../src/lib/work/hangul-initials.mjs";

test("초성 뽑기: 완성형 한글은 첫소리로, 이미 자음인 글자는 그대로, 띄어쓰기·숫자·영문은 뺀다", () => {
  assert.equal(HANGUL_INITIALS.length, 19);
  assert.equal(hangulInitials("이한중"), "ㅇㅎㅈ");
  assert.equal(hangulInitials("가상 손님 1"), "ㄱㅅㅅㄴ");
  assert.equal(hangulInitials("까치 똘이 빵 쌀 짱"), "ㄲㅊㄸㅇㅃㅆㅉ", "된소리는 그대로");
  assert.equal(hangulInitials("힣갛"), "ㅎㄱ", "완성형 맨 끝·처음 글자");
  assert.equal(hangulInitials("Kim 김 ㅋ"), "ㄱㅋ");
  assert.equal(hangulInitials("한"), "ㅎ", "풀어 쓴 한글(NFD)도 모아서 본다");
  assert.equal(hangulInitials(""), "");
  assert.equal(hangulInitials(null), "");
});

test("초성 찾기 말: 한글 자음(+ 띄어쓰기)만일 때만 받고, NFKC 뒤 첫소리 자모도 받는다", () => {
  assert.equal(initialsQuery("ㅇㅎㅈ"), "ㅇㅎㅈ");
  assert.equal(initialsQuery(" ㅇㅎ ㅈ "), "ㅇㅎㅈ", "띄어쓰기는 뺀다");
  assert.equal(initialsQuery("ㅇㅎㅈ".normalize("NFKC")), "ㅇㅎㅈ", "서버의 NFKC(ㅇ → ᄋ) 뒤에도 같음");
  assert.equal(initialsQuery("ㄲㄸ"), "ㄲㄸ");
  assert.equal(initialsQuery("ㄱ"), "ㄱ", "한 글자도 받음");
  for (const value of ["", "  ", "ㅇㅎ중", "ㅇㅎa", "ㅇ1", "ㄳ", "ㅏ", "이한중", "abc", null, undefined, 3]) {
    assert.equal(initialsQuery(value), null, String(value));
  }
});

test("초성 맞추기: 이름 초성 어디든 이어서 들어 있으면 맞고, 된소리·순서는 구분한다", () => {
  assert.equal(matchesInitials("이한중", "ㅇㅎㅈ"), true);
  assert.equal(matchesInitials("이한중", "ㅎㅈ"), true, "가운데부터");
  assert.equal(matchesInitials("가상 이한중 손님", "ㅇㅎㅈ"), true, "띄어쓰기를 건너뜀");
  assert.equal(matchesInitials("이한중", "ㅈㅎ"), false, "순서가 다름");
  assert.equal(matchesInitials("꼬마", "ㄱㅁ"), false, "ㄱ으로 ㄲ을 찾지 않음");
  assert.equal(matchesInitials("이한중", null), false);
  assert.equal(matchesInitials("이한중", ""), false);
});
