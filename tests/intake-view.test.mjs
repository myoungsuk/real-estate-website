import assert from "node:assert/strict";
import test from "node:test";
import {
  ASK_DONE_TEXT,
  INTAKE_DEAL_TITLE_MAX,
  INTAKE_PAGE_SIZE,
  PUBLIC_RENT_ASK_TEXT,
  askListFor,
  INTAKE_RESTORE_EXPIRED_TEXT,
  intakeComplexList,
  intakeCountsWithAll,
  intakeDealTitle,
  intakePlaceText,
  intakeErrorText,
  intakeKeepText,
  intakeListQuery,
  intakeRestoreText,
  intakeMoveBody,
  intakePropertyLabel,
  intakeShareText,
  intakeStatusChoices,
  posterCountText,
  posterKindText,
  posterLabelError,
  posterUrlText,
} from "../src/lib/work/intake-view.mjs";

// 집 내놓기 접수함 화면 문장(설계서 23.7·23.8절). 서버 askCount도 같은 askListFor를 쓴다. 자료는 모두 가짜다.
const complexes = [
  { slug: "leaders-city-4", name: "리더스시티 4블록", mixed: false },
  { slug: "leaders-city-5", name: "리더스시티 5블록", mixed: true },
];
const full = {
  status: "new",
  dealKind: "sale",
  complexSlug: "leaders-city-4",
  place: "",
  dong: "402",
  ho: "1203",
  tenure: "",
  areaClass: 84,
  priceMan: 52000,
  rentMan: null,
  moveWhen: "within_3m",
  ownerName: "가짜이름",
  version: 3,
};
const keys = (intake) => askListFor(intake, complexes).map((ask) => ask.key);

test("단지 목록: 면적 묶음 종류가 둘 이상이면 섞인 단지", () => {
  assert.deepEqual(
    intakeComplexList([
      { slug: "a", name: "가", unitGroups: [{ category: "sale_unit" }, { category: "sale_unit" }] },
      { slug: "b", name: "나", unitGroups: [{ category: "sale_unit" }, { category: "public_rent" }] },
      { slug: "c", name: "다" },
    ]),
    [{ slug: "a", name: "가", mixed: false }, { slug: "b", name: "나", mixed: true }, { slug: "c", name: "다", mixed: false }],
  );
});

test("통화 때 물어볼 것: 다 찼으면 빈 배열, 전화만 있으면 23.7절 차례 그대로", () => {
  assert.deepEqual(askListFor(full, complexes), []);
  assert.equal(ASK_DONE_TEXT, "더 물어볼 것 없음");
  assert.deepEqual(keys({ status: "new" }), ["dealKind", "complex", "dong", "ho", "areaClass", "priceMan", "moveWhen", "ownerName"]);
});

test("통화 때 물어볼 것: 분양·공공임대는 섞인 단지에서만, 월세는 월세일 때만, 공공임대면 맨 앞에 확인 문장", () => {
  assert.deepEqual(keys({ ...full, complexSlug: "leaders-city-5", tenure: "" }), ["tenure"]);
  assert.deepEqual(keys({ ...full, complexSlug: "leaders-city-5", tenure: "unsure" }), ["tenure"]);
  assert.deepEqual(keys({ ...full, complexSlug: "leaders-city-4", tenure: "" }), [], "섞이지 않은 단지는 묻지 않음");
  assert.deepEqual(keys({ ...full, dealKind: "monthly_rent", rentMan: null }), ["rentMan"]);
  assert.deepEqual(keys({ ...full, dealKind: "monthly_rent", rentMan: 0 }), [], "0은 빈 값이 아님");
  const rent = askListFor({ ...full, complexSlug: "leaders-city-5", tenure: "public_rent", ownerName: "" }, complexes);
  assert.deepEqual(rent.map((ask) => ask.key), ["publicRent", "ownerName"]);
  assert.equal(rent[0].text, PUBLIC_RENT_ASK_TEXT);
  assert.deepEqual(keys({ ...full, complexSlug: null, place: "천동 다른 아파트" }), [], "소재지를 적었으면 단지를 묻지 않음");
});

test("통화 때 물어볼 것: 목록 줄은 호수 글 없이 hasHo만 오므로 hasHo가 참이면 호수를 묻지 않는다", () => {
  const { ho, ...row } = full;
  assert.equal(ho, "1203");
  assert.deepEqual(keys({ ...row, hasHo: true }), []);
  assert.deepEqual(keys({ ...row, hasHo: false }), ["ho"]);
});

test("통화 때 물어볼 것: 손님으로 옮긴 접수는 묻지 않는다", () => {
  assert.deepEqual(askListFor({ status: "moved" }, complexes), []);
  assert.deepEqual(askListFor(null, complexes), []);
});

test("거래 제목 처음 값은 '단지 동'까지이고 호수는 넣지 않는다", () => {
  assert.equal(intakeDealTitle(full, complexes), "리더스시티 4블록 402동");
  assert.equal(intakeDealTitle({ complexSlug: null, place: "천동 다른 아파트", dong: "" }, complexes), "천동 다른 아파트");
  assert.equal(intakeDealTitle({ complexSlug: null, place: "천동 다른 아파트 1203호 앞", dong: "" }, complexes), "천동 다른 아파트 앞");
  assert.equal(intakeDealTitle({}, complexes), "집 내놓기 접수");
  assert.equal(intakeDealTitle({ complexSlug: null, place: "가".repeat(100) }, complexes).length, INTAKE_DEAL_TITLE_MAX);
  assert.doesNotMatch(intakeDealTitle(full, complexes), /1203/u);
});

test("손님으로 옮기기 본문: 거래 제목에 호수 숫자나 'n호'가 있으면 막고, 동 번호는 막지 않는다", () => {
  const base = { intake: full, target: "new", displayName: " 가짜이름 ", makeDeal: true, dealType: "sale", propertyKind: "housing", propertyLabel: "리더스시티 4블록" };
  const ok = intakeMoveBody({ ...base, title: "리더스시티 4블록 402동" });
  assert.deepEqual(ok, { ok: true, body: { version: 3, target: "new", makeDeal: true, displayName: "가짜이름", deal: { title: "리더스시티 4블록 402동", dealType: "sale", propertyKind: "housing", propertyLabel: "리더스시티 4블록" } } });
  for (const title of ["리더스시티 4블록 402동 1203", "402-1203", "리더스시티 402동 7호", "5블록 12 호"]) {
    assert.ok(intakeMoveBody({ ...base, title }).errors?.title, `막음: ${title}`);
  }
  const sameNumber = intakeMoveBody({ ...base, intake: { ...full, dong: "1203" }, title: "리더스시티 4블록 1203동" });
  assert.equal(sameNumber.ok, true, "동·호수 숫자가 같아도 '동'이 붙은 것은 동 번호");
});

test("물건 이름(propertyLabel): 단지가 있으면 단지 이름만, 없으면 소재지에서 '숫자+호'를 뺀 글, 그래도 호수가 남으면 빈 글", () => {
  assert.equal(intakePropertyLabel({ complexName: "리더스시티 4블록", place: "천동 402동 1203호", ho: "1203" }), "리더스시티 4블록");
  assert.equal(intakePropertyLabel({ complexName: null, place: "천동 다른 아파트 101동 1203호", ho: "1203" }), "천동 다른 아파트 101동");
  assert.equal(intakePropertyLabel({ complexName: null, place: "천동 빌라 7 호 앞", ho: "" }), "천동 빌라 앞");
  assert.equal(intakePropertyLabel({ complexName: null, place: "천동 빌라 1203", ho: "1203" }), "", "호수 숫자가 따로 남으면 비움");
  assert.equal(intakePropertyLabel({ complexName: null, place: "천동 1203동", ho: "1203" }), "천동 1203동", "뒤에 '동'이 붙으면 동 번호");
  assert.equal(intakePropertyLabel({ complexName: null, place: "", ho: "1203" }), "");
  assert.equal(intakePropertyLabel({ complexName: null, place: "가".repeat(100), ho: "" }).length, 80);
});

test("손님으로 옮기기 본문: 물건 이름에 호수가 있으면 막지 않고 비워 보낸다", () => {
  const base = { intake: full, target: "new", displayName: "가짜이름", makeDeal: true, dealType: "sale", propertyKind: "housing", title: "리더스시티 4블록 402동" };
  for (const propertyLabel of ["천동 빌라 1203", "천동 빌라 7호"]) {
    const result = intakeMoveBody({ ...base, propertyLabel });
    assert.equal(result.ok, true, `막지 않음: ${propertyLabel}`);
    assert.equal(result.body.deal.propertyLabel, "", `비움: ${propertyLabel}`);
  }
});

test("손님으로 옮기기 본문: 오피스텔이면 일정 기준을 꼭 받아 deal에 넣고, 오피스텔이 아니면 보내지 않는다", () => {
  const base = { intake: full, target: "new", makeDeal: true, title: "리더스시티 4블록 402동", dealType: "jeonse", propertyKind: "officetel", propertyLabel: "리더스시티 4블록" };
  assert.equal(intakeMoveBody(base).errors?.scheduleTarget, "오피스텔 일정 기준을 골라 주세요.");
  assert.equal(intakeMoveBody({ ...base, scheduleTarget: "office" }).errors?.scheduleTarget, "오피스텔 일정 기준을 골라 주세요.");
  for (const scheduleTarget of ["housing", "other"]) {
    assert.deepEqual(intakeMoveBody({ ...base, scheduleTarget }).body.deal, { title: "리더스시티 4블록 402동", dealType: "jeonse", propertyKind: "officetel", propertyLabel: "리더스시티 4블록", scheduleTarget });
  }
  const housing = intakeMoveBody({ ...base, propertyKind: "housing", scheduleTarget: "housing" });
  assert.equal(housing.ok, true);
  assert.equal(Object.hasOwn(housing.body.deal, "scheduleTarget"), false, "오피스텔이 아니면 일정 기준을 보내지 않음(서버 400)");
});

test("손님으로 옮기기 본문: 거래를 만들지 않으면 deal이 없고, 이미 있는 손님은 customerId만 보낸다", () => {
  assert.deepEqual(intakeMoveBody({ intake: full, target: "existing", customerId: "c-1", displayName: "무시", makeDeal: false }), { ok: true, body: { version: 3, target: "existing", makeDeal: false, customerId: "c-1" } });
  const bad = intakeMoveBody({ intake: full, target: "existing", makeDeal: true, title: "", dealType: "", propertyKind: "" });
  assert.deepEqual(Object.keys(bad.errors).sort(), ["customerId", "dealType", "propertyKind", "title"]);
  assert.ok(intakeMoveBody({ intake: full, target: "new", makeDeal: true, title: "가".repeat(INTAKE_DEAL_TITLE_MAX + 1), dealType: "sale", propertyKind: "housing" }).errors.title);
});

test("상태 단추·목록 주소·거르기 숫자", () => {
  assert.deepEqual(intakeStatusChoices("new"), ["contacted", "held"]);
  assert.deepEqual(intakeStatusChoices("contacted"), ["held"]);
  assert.deepEqual(intakeStatusChoices("held"), ["contacted"]);
  assert.deepEqual(intakeStatusChoices("moved"), [], "옮김은 옮기기로만 감");
  assert.equal(intakeListQuery({ status: "new", cursor: "abc" }).toString(), `status=new&cursor=abc&limit=${INTAKE_PAGE_SIZE}`);
  assert.equal(intakeListQuery({ status: "spam" }).toString(), `limit=${INTAKE_PAGE_SIZE}`, "모르는 상태는 싣지 않음");
  assert.deepEqual(intakeCountsWithAll({ new: 2, contacted: 1, held: 0, moved: 4 }), { new: 2, contacted: 1, held: 0, moved: 4, all: 7 });
  assert.deepEqual(intakeCountsWithAll(null), { new: 0, contacted: 0, held: 0, moved: 0, all: 0 });
});

test("남은 날: 7일 이하면 급함", () => {
  assert.deepEqual(intakeKeepText(30), { text: "30일 뒤 휴지통으로 갑니다", urgent: false });
  assert.deepEqual(intakeKeepText(7), { text: "7일 뒤 휴지통으로 갑니다", urgent: true });
  assert.deepEqual(intakeKeepText(0), { text: "오늘 밤 휴지통으로 갑니다", urgent: true });
  assert.deepEqual(intakeKeepText(-2), { text: "오늘 밤 휴지통으로 갑니다", urgent: true });
  assert.deepEqual(intakeKeepText(undefined), { text: "", urgent: false });
});

test("포스터 글: 종류·이름 검사·주소·카톡 글·받은 수", () => {
  assert.equal(posterKindText({ complexSlug: "leaders-city-5" }), "엘리베이터용");
  assert.equal(posterKindText({ complexSlug: null }), "유리문용");
  assert.match(posterLabelError("  "), /넣어 주세요/u);
  assert.equal(posterLabelError("가".repeat(30)), "");
  assert.match(posterLabelError("가".repeat(31)), /30자/u);
  assert.equal(posterUrlText("https://leaderscityhappy.com/sell/?p=k7m2q9xh4d"), "leaderscityhappy.com/sell/?p=k7m2q9xh4d");
  const share = intakeShareText("https://leaderscityhappy.com/sell/?p=k7m2q9xh4d", { brandName: "가짜 부동산", mobile: "010-0000-0000" });
  assert.deepEqual(share.split("\n").slice(1), ["https://leaderscityhappy.com/sell/?p=k7m2q9xh4d", "가짜 부동산 010-0000-0000"]);
  assert.equal(posterCountText({ receivedCount: 1234, lastReceivedAt: null }), "1,234건 접수");
  assert.equal(posterCountText({}), "0건 접수");
});

test("오류 문장: 접수함만의 코드가 아니면 손님 화면 문장으로", () => {
  assert.match(intakeErrorText("POSTER_LIMIT_REACHED", "기본"), /30개/u);
  assert.equal(intakeErrorText("SOMETHING_ELSE", "기본"), "기본");
  assert.equal(intakeErrorText(null, "기본"), "기본");
});

test("되살리기 알림: 90일 지남(expired)이면 오늘 밤 다시 휴지통으로 간다는 설계서 문장, 그 밖의 까닭은 그대로(T2-262)", () => {
  assert.equal(INTAKE_RESTORE_EXPIRED_TEXT, "90일이 지난 접수는 오늘 밤 다시 휴지통으로 갑니다. 손님으로 옮겨 두세요");
  assert.equal(intakeRestoreText("접수 · 가짜", "expired"), "✓ 지운 접수를 되살렸습니다('접수 · 가짜'). 90일이 지난 접수는 오늘 밤 다시 휴지통으로 갑니다. 손님으로 옮겨 두세요.");
  for (const reason of ["user", "spam", undefined]) {
    assert.equal(intakeRestoreText("접수 · 가짜", reason), "✓ 지운 접수를 되살렸습니다('접수 · 가짜'). 접수함에서 다시 볼 수 있습니다.");
  }
});

test("intakePlaceText: 공개 단지는 이름, 이름 단추로 고른 곳은 그 이름만, '그 외'에 적은 곳은 '(직접 적음)'을 붙인다", () => {
  const complexes = [{ slug: "leaders-city-5", name: "리더스시티 5블록" }];
  assert.equal(intakePlaceText({ complexSlug: "leaders-city-5", place: "", dong: "503" }, complexes), "리더스시티 5블록 503동");
  assert.equal(intakePlaceText({ complexSlug: null, place: "위드힐", dong: "102" }, complexes), "위드힐 102동");
  assert.equal(intakePlaceText({ complexSlug: null, place: "천동휴먼시아", dong: "" }, complexes), "천동휴먼시아");
  assert.equal(intakePlaceText({ complexSlug: null, place: "대동 새아파트", dong: "12" }, complexes), "대동 새아파트(직접 적음) 12동");
  assert.equal(intakePlaceText({ complexSlug: "sinheung-sk-view", place: "", dong: "" }, complexes), "목록에 없는 단지");
});
