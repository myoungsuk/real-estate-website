// 계약서 AI '거래에 넣기' 뒤 손님 메모(계약 요약) 미리 채우기(src/lib/work/ai-memo-prefill.mjs). 값은 모두 가상이다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  aiMemoButtonText,
  aiMemoDoneText,
  aiMemoPartialText,
  aiMemoTargets,
  aiMemoText,
  aiMemoUnsureText,
} from "../src/lib/work/ai-memo-prefill.mjs";
import { checkNoteBody } from "../src/lib/work/customers-view.mjs";

const sale = {
  id: "d1", title: "가상단지 84㎡ 매매", dealType: "sale", priceWon: 350_000_000, depositWon: null, monthlyRentWon: null,
  contractOn: "2026-11-02", middlePaymentOn: null, balanceOn: "2026-12-30", propertyLabel: "ZZPROPERTY-가상번지",
};

test("매매: 거래에 넣은 칸(거래 종류·거래금액·계약일·잔금)만 줄마다 쓰고 빈 칸은 뺀다", () => {
  assert.equal(aiMemoText(sale, [], "2026-11-30"), [
    "[계약 요약] 가상단지 84㎡ 매매",
    "거래 종류: 매매",
    "거래금액: 3억 5,000만 원",
    "계약일: 2026-11-02 (월)",
    "잔금: 2026-12-30 (수)",
    "계약서 AI 결과를 확인해 거래에 넣은 값입니다(2026-11-30).",
  ].join("\n"));
});

test("물건 표시·AI가 읽기만 한 금액·다른 거래 종류의 금액 칸은 넣지 않는다", () => {
  const text = aiMemoText({ ...sale, depositWon: 50_000_000, monthlyRentWon: 500_000 }, [], "2026-11-30");
  assert.doesNotMatch(text, /ZZPROPERTY|보증금|월세|계약금/u);
});

test("전세는 보증금, 월세는 보증금·월세를 쓰고, 금액이 없으면 그 줄을 뺀다", () => {
  const jeonse = aiMemoText({ ...sale, dealType: "jeonse", priceWon: null, depositWon: 200_000_000 }, [], "2026-11-30");
  assert.match(jeonse, /\n거래 종류: 전세\n보증금: 2억 원\n/u);
  assert.doesNotMatch(jeonse, /거래금액/u);
  const rent = aiMemoText({ ...sale, dealType: "monthly_rent", priceWon: null, depositWon: 10_000_000, monthlyRentWon: 650_000 }, [], "2026-11-30");
  assert.match(rent, /\n보증금: 1,000만 원\n월세: 65만 원\n/u);
  const empty = aiMemoText({ ...sale, priceWon: null, contractOn: null, balanceOn: null }, [], "2026-11-30");
  assert.equal(empty, "[계약 요약] 가상단지 84㎡ 매매\n거래 종류: 매매\n계약서 AI 결과를 확인해 거래에 넣은 값입니다(2026-11-30).");
});

test("중도금: 하나면 '중도금', AI로 넣은 둘째 이후가 있으면 '1차'부터 차례대로 쓰고 일정 제목의 괄호(물건 표시)는 넣지 않는다", () => {
  const events = [
    { kind: "custom", source: "ai_confirmed", title: "3차 중도금(ZZPROPERTY-가상번지)", dueOn: "2026-12-20" },
    { kind: "custom", source: "ai_confirmed", title: "2차 중도금(ZZPROPERTY-가상번지)", dueOn: "2026-12-10" },
    { kind: "custom", source: "manual", title: "4차 중도금 직접", dueOn: "2026-12-25" },
    { kind: "balance", source: "calculated", title: "잔금일(가상단지)", dueOn: "2026-12-30" },
  ];
  const one = aiMemoText({ ...sale, middlePaymentOn: "2026-12-01" }, [], "2026-11-30");
  assert.match(one, /\n중도금: 2026-12-01 \(화\)\n잔금/u);
  const many = aiMemoText({ ...sale, middlePaymentOn: "2026-12-01" }, events, "2026-11-30");
  assert.match(many, /\n1차 중도금: 2026-12-01 \(화\)\n2차 중도금: 2026-12-10 \(목\)\n3차 중도금: 2026-12-20 \(일\)\n잔금/u);
  assert.doesNotMatch(many, /ZZPROPERTY|4차/u, "사람이 직접 넣은 일정·물건 표시는 넣지 않음");
});

test("만든 글은 손님 카드 메모 검사를 통과한다(20,000자 안)", () => {
  assert.equal(checkNoteBody(aiMemoText(sale, [], "2026-11-30")).ok, true);
});

test("고를 손님: 쪽 둘인 손님은 한 줄로 묶고, 처음에는 손님 카드에서 온 손님만 고른다(없으면 첫 손님)", () => {
  const parties = [
    { customerId: "c1", role: "buyer", displayName: "가상 손님 1" },
    { customerId: "c2", role: "seller", displayName: "가상 손님 2" },
    { customerId: "c1", role: "other", displayName: "가상 손님 1" },
  ];
  assert.deepEqual(aiMemoTargets(parties, "c2").map(({ customerId, label, checked }) => [customerId, label, checked]), [
    ["c1", "가상 손님 1 (매수인·기타)", false],
    ["c2", "가상 손님 2 (매도인)", true],
  ]);
  assert.deepEqual(aiMemoTargets(parties, null).map((item) => item.checked), [true, false]);
  assert.deepEqual(aiMemoTargets(parties, "c9").map((item) => item.checked), [true, false], "참여자가 아닌 from은 첫 손님");
  assert.deepEqual(aiMemoTargets([], "c1"), []);
});

test("단추·결과 글", () => {
  assert.equal(aiMemoButtonText(0), "메모 넣기");
  assert.equal(aiMemoButtonText(2), "메모 넣기 (손님 2명)");
  assert.match(aiMemoDoneText(1), /^✓ 손님 1명의 메모에 계약 요약을 넣었습니다/u);
  assert.match(aiMemoPartialText(1, "가상 손님 2", "가상 까닭."), /가상 손님 2 손님은 넣지 못했습니다\. 가상 까닭\. 다시 누르면 넣지 못한 손님만/u);
  assert.match(aiMemoUnsureText(0, "가상 손님 1"), /^가상 손님 1 손님 메모는 답이 오지 않아/u);
  assert.match(aiMemoUnsureText(1, "가상 손님 2"), /^손님 1명은 넣었지만, 가상 손님 2 손님 메모는/u);
});

test("화면 칸은 저절로 넣지 않는다: 메모 API는 '메모 넣기' 단추를 누를 때만 부르고, 브라우저 저장소·주소를 쓰지 않는다", async () => {
  const source = await readFile(new URL("../src/lib/work-ai-memo.ts", import.meta.url), "utf8");
  assert.equal(source.match(/createNote\(/gu)?.length, 1, "createNote는 한 곳");
  assert.match(source, /async function submit\(\)[\s\S]*createNote\(\{ body: checked\.value, customerId: pick\.customerId, dealId: deal\.id \}\)/u);
  assert.doesNotMatch(source, /localStorage|sessionStorage|history\.|location\./u);
  const review = await readFile(new URL("../src/lib/work-ai-review.ts", import.meta.url), "utf8");
  assert.match(review, /done = await confirmAiGroup\([\s\S]*memoBox = aiMemoSection\(/u, "확정 응답 뒤에만 만든다");
});
