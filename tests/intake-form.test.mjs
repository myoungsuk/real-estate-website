import assert from "node:assert/strict";
import test from "node:test";
import {
  hasUnitNumber,
  INTAKE_CODE_LENGTH,
  INTAKE_LIMITS,
  INTAKE_SITE_CODE,
  cleanUnitNumber,
  intakeComplexSets,
  intakeNeedsText,
  intakePriceText,
  isIntakeCode,
  normalizePhoneDigits,
  validateIntakeInput,
} from "../src/lib/work/intake-form.mjs";

// 집 내놓기 접수 입력 검사(설계서 23.6절). 공개 화면(/sell/)과 Worker 접수 API가 같은 함수를 쓴다. 자료는 모두 가짜다.
const complexes = { complexSlugs: ["leaders-city-4", "leaders-city-5"], mixedComplexSlugs: ["leaders-city-5"] };
const base = { phone: "010-1234-5678", noticeAck: true };
const check = (extra) => validateIntakeInput({ ...base, ...extra }, complexes);

test("전화만 있고 안내를 확인하면 받는다", () => {
  const result = check({});
  assert.equal(result.ok, true);
  assert.equal(result.value.phone, "01012345678");
  assert.equal(result.value.message, "");
  assert.equal(result.value.areaClass, null);
});

test("안내를 확인하지 않으면 INTAKE_NOTICE_REQUIRED, 칸이 틀리면 그보다 먼저 VALIDATION_FAILED", () => {
  assert.deepEqual(check({ noticeAck: false }), { ok: false, code: "INTAKE_NOTICE_REQUIRED", fields: ["noticeAck"] });
  assert.deepEqual(check({ noticeAck: "true" }), { ok: false, code: "INTAKE_NOTICE_REQUIRED", fields: ["noticeAck"] });
  assert.deepEqual(check({ noticeAck: false, phone: "123" }), { ok: false, code: "VALIDATION_FAILED", fields: ["phone"] });
});

test("글자 수를 넘으면 잘라 받지 않고 그 칸을 틀림으로 돌려준다", () => {
  const cases = [
    ["ownerName", INTAKE_LIMITS.ownerName, {}],
    ["place", INTAKE_LIMITS.place, {}],
    ["message", INTAKE_LIMITS.message, {}],
  ];
  for (const [name, limit, extra] of cases) {
    const fits = check({ ...extra, [name]: "가".repeat(limit) });
    assert.equal(fits.ok, true, `${name} ${limit}자는 받음`);
    assert.equal(fits.value[name].length, limit, `${name} 그대로`);
    const over = check({ ...extra, [name]: "가".repeat(limit + 1) });
    assert.equal(over.ok, false, `${name} ${limit + 1}자는 틀림`);
    assert.equal(over.code, "VALIDATION_FAILED");
    assert.deepEqual(over.fields, [name]);
  }
});

test("글자 수는 정리한 뒤에 센다: 앞뒤 공백·겹친 공백·제어 글자는 세지 않는다", () => {
  const padded = check({ ownerName: `  ${"가".repeat(INTAKE_LIMITS.ownerName)}   ` });
  assert.equal(padded.ok, true);
  const spaced = check({ message: `${"가".repeat(INTAKE_LIMITS.message - 2)}      나` });
  assert.equal(spaced.ok, true, "공백 여러 개는 하나로 줄인 뒤 셈");
  assert.equal(spaced.value.message.length, INTAKE_LIMITS.message);
  const crlf = check({ message: "첫 줄\r\n둘째 줄" });
  assert.equal(crlf.value.message, "첫 줄\n둘째 줄");
});

test("한 줄 칸에 줄바꿈이 있으면 틀림", () => {
  assert.deepEqual(check({ ownerName: "김\n사장" }).fields, ["ownerName"]);
  assert.deepEqual(check({ place: "천동\r휴먼시아" }).fields, ["place"]);
});

test("숫자 칸은 쉼표·공백을 뗀 뒤 숫자만 있을 때만 읽는다", () => {
  assert.equal(check({ priceMan: "52,000" }).value.priceMan, 52000);
  assert.equal(check({ priceMan: " 52 000 " }).value.priceMan, 52000);
  assert.equal(check({ priceMan: 52000 }).value.priceMan, 52000);
  assert.equal(check({ areaClass: "084" }).value.areaClass, 84);
  for (const bad of ["1e3", "0x10", "12.5", "-3", "+5", "5억", "Infinity", "1_000", "١٢٣"]) {
    assert.deepEqual(check({ priceMan: bad }).fields, ["priceMan"], `priceMan ${bad}`);
    assert.deepEqual(check({ areaClass: bad }).fields, ["areaClass"], `areaClass ${bad}`);
  }
  for (const bad of [12.5, Number.NaN, Number.POSITIVE_INFINITY, -1]) {
    assert.deepEqual(check({ priceMan: bad }).fields, ["priceMan"], `숫자형 ${bad}`);
  }
});

test("숫자 칸의 범위", () => {
  assert.equal(check({ areaClass: INTAKE_LIMITS.areaMin }).ok, true);
  assert.deepEqual(check({ areaClass: INTAKE_LIMITS.areaMin - 1 }).fields, ["areaClass"]);
  assert.deepEqual(check({ areaClass: INTAKE_LIMITS.areaMax + 1 }).fields, ["areaClass"]);
  assert.equal(check({ priceMan: INTAKE_LIMITS.priceMax }).ok, true);
  assert.deepEqual(check({ priceMan: INTAKE_LIMITS.priceMax + 1 }).fields, ["priceMan"]);
  assert.deepEqual(check({ priceMan: 0 }).fields, ["priceMan"]);
  assert.deepEqual(check({ dealKind: "monthly_rent", rentMan: INTAKE_LIMITS.rentMax + 1 }).fields, ["rentMan"]);
  assert.equal(check({ dealKind: "sale", rentMan: "아무 글" }).value.rentMan, null, "월세가 아니면 월세 칸은 보지 않고 비움");
});

test("단지·분양 구분: 공개 단지만, 섞인 단지가 아니면 tenure를 비움, 단지를 고르면 소재지를 비움", () => {
  assert.deepEqual(check({ complexSlug: "unknown-complex" }).fields, ["complexSlug"]);
  assert.equal(check({ complexSlug: "leaders-city-5", tenure: "public_rent" }).value.tenure, "public_rent");
  assert.equal(check({ complexSlug: "leaders-city-4", tenure: "public_rent" }).value.tenure, "");
  assert.equal(check({ complexSlug: "leaders-city-4", place: "다른 글" }).value.place, "");
  assert.deepEqual(check({ tenure: "owner" }).fields, ["tenure"]);
  assert.deepEqual(check({ dealKind: "exchange" }).fields, ["dealKind"]);
  assert.deepEqual(check({ moveWhen: "tomorrow" }).fields, ["moveWhen"]);
  assert.deepEqual(check({ callTime: "night" }).fields, ["callTime"]);
});

test("동·호수 정리와 전화번호·코드 모양", () => {
  assert.equal(cleanUnitNumber(" 502동 "), "502");
  assert.equal(cleanUnitNumber("1203호", INTAKE_LIMITS.ho), "1203");
  assert.equal(cleanUnitNumber(""), "");
  assert.equal(cleanUnitNumber("오백이"), null);
  assert.equal(cleanUnitNumber("1".repeat(INTAKE_LIMITS.dong + 1)), null);
  assert.deepEqual(check({ ho: "12층" }).fields, ["ho"]);
  assert.equal(normalizePhoneDigits("010 1234 5678"), "01012345678");
  assert.equal(normalizePhoneDigits("02-123-4567"), "021234567");
  assert.equal(normalizePhoneDigits("1012345678"), "");
  assert.equal(normalizePhoneDigits("010123456789"), "");
  assert.equal(isIntakeCode(INTAKE_SITE_CODE), true);
  assert.equal(isIntakeCode("k7m2q9xh4d"), true);
  assert.equal(INTAKE_CODE_LENGTH, 10);
  assert.equal(isIntakeCode("k7m2q9xh4"), false);
  assert.equal(isIntakeCode("k7m2q9xh40"), false, "0은 글자 모음에 없음");
  assert.equal(isIntakeCode("K7M2Q9XH4D"), false);
});

test("틀린 칸은 모두 한 번에 알린다", () => {
  const result = check({ phone: "", ownerName: "가".repeat(INTAKE_LIMITS.ownerName + 1), priceMan: "1e3", message: "가".repeat(INTAKE_LIMITS.message + 1) });
  assert.deepEqual(result, { ok: false, code: "VALIDATION_FAILED", fields: ["phone", "ownerName", "priceMan", "message"] });
});

test("intakeComplexSets: 공개 단지만, 분양·공공임대가 섞인 단지만 mixed로 가른다(지금 자료: 5블록만 섞임)", async () => {
  const fake = [
    { slug: "a", status: "published", unitGroups: [{ category: "분양" }, { category: "분양" }] },
    { slug: "b", status: "published", unitGroups: [{ category: "10년 공공임대" }, { category: "분양" }] },
    { slug: "c", status: "draft", unitGroups: [{ category: "10년 공공임대" }, { category: "분양" }] },
    { slug: "d", status: "published" },
  ];
  assert.deepEqual(intakeComplexSets(fake), { complexSlugs: ["a", "b", "d"], mixedComplexSlugs: ["b"] });
  assert.deepEqual(intakeComplexSets(null), { complexSlugs: [], mixedComplexSlugs: [] });
  const { default: real } = await import("../src/data/complexes.json", { with: { type: "json" } });
  assert.deepEqual(intakeComplexSets(real).mixedComplexSlugs, ["leaders-city-5"]);
});

test("intakePriceText: 매매·전세·월세 글, 값이 없으면 빈 글, 월세가 아니면 월세 칸을 쓰지 않음", () => {
  assert.equal(intakePriceText({ dealKind: "sale", priceMan: 45000 }), "4억 5,000만 원");
  assert.equal(intakePriceText({ dealKind: "jeonse", priceMan: 20000 }), "보증금 2억 원");
  assert.equal(intakePriceText({ dealKind: "monthly_rent", priceMan: 3000, rentMan: 90 }), "보증금 3,000만 원 · 월 90만 원");
  assert.equal(intakePriceText({ dealKind: "monthly_rent", rentMan: 90 }), "월 90만 원");
  assert.equal(intakePriceText({ dealKind: "sale", rentMan: 90 }), "");
  assert.equal(intakePriceText({}), "");
});

test("intakeNeedsText: 찬 칸만 줄로, 단지가 있으면 소재지를 쓰지 않고, 호수는 이 글에만 들어간다", () => {
  const full = intakeNeedsText({
    dealKind: "monthly_rent", place: "가상동 1", dong: "503", ho: "1203", tenure: "public_rent", areaClass: 51,
    priceMan: 3000, rentMan: 90, moveWhen: "within_3m", callTime: "evening", message: "가상 메모",
  }, { complexName: "가상단지" });
  assert.equal(full, [
    "[집 내놓기 접수]", "거래: 월세", "단지: 가상단지", "동·호수: 503동 1203호", "구분: 공공임대", "전용면적: 51㎡대",
    "희망 가격: 보증금 3,000만 원 · 월 90만 원", "이사 가능: 3개월 안", "통화 편한 때: 저녁", "하실 말씀: 가상 메모",
  ].join("\n"));
  assert.equal(intakeNeedsText({ place: "가상동 2" }), "[집 내놓기 접수]\n소재지: 가상동 2");
  assert.equal(intakeNeedsText({}), "[집 내놓기 접수]");
});

test("호수 검사(옮기기 칸·서버 공용): '숫자 + 호'는 늘, 접수 호수 숫자는 따로 떨어져 있을 때, 동 번호는 막지 않음", () => {
  assert.equal(hasUnitNumber("가상 1203호 월세"), true);
  assert.equal(hasUnitNumber("가상 1203 호"), true, "띄어 써도");
  assert.equal(hasUnitNumber("리더스시티 5블록 1203", "1203"), true);
  assert.equal(hasUnitNumber("1203-가상", "1203"), true);
  assert.equal(hasUnitNumber("가상 1203동 매매", "1203"), false, "뒤에 동이 붙으면 동 번호");
  assert.equal(hasUnitNumber("리더스시티 5블록", "5"), false, "호수가 5여도 단지 이름은 막지 않음");
  assert.equal(hasUnitNumber("리더스시티5블록", "5"), false);
  assert.equal(hasUnitNumber("가상빌라 2층 매매", "2"), false);
  assert.equal(hasUnitNumber("가상빌라 2 매매", "2"), true);
  assert.equal(hasUnitNumber("101-1203", "1203"), true);
  assert.equal(hasUnitNumber("가상 12030 매매", "1203"), false, "더 긴 숫자의 일부");
  assert.equal(hasUnitNumber("리더스시티 5블록", "1203"), false);
  assert.equal(hasUnitNumber("가상 5블록 503동 매매", ""), false);
  assert.equal(hasUnitNumber("", "1203"), false);
  assert.equal(hasUnitNumber(undefined, undefined), false);
});
