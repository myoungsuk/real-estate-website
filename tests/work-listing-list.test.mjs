// 한 단지 매물 목록지(중개날개 대조표 13위 PR 7a) 순수 함수 src/lib/work/listing-list.mjs.
// 사용자 답 2026-11-30 19:29:54 "전부 추천대로", 시안 승인 19:59:07 "다섯 다, 처음 흰 목록"·"둠".
// 매물은 지어낸 값(가상단지·가상동)이고 명시 규칙·사무소 정보는 공개 파일(ad-disclosure-rules.json·office.json)이다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { officeLines } from "../src/lib/work/ad-disclosure.mjs";
import { LISTING_PICK_MAX, checkListingInputs, listingPaperSources, pickBlockReason } from "../src/lib/work/listing-paper.mjs";
import { paperCopyFields } from "../src/lib/work/paper-copy.mjs";
import {
  LIST_PICK_MAX,
  LIST_PICK_MIN,
  LIST_RECOMMEND_TAG,
  LIST_SHAPES,
  LIST_SHAPE_DEFAULT,
  buildListSheet,
  checkListCopy,
  listComplexKey,
  listDefaultHead,
  listFileName,
  listPickBlockReason,
  splitLocationFloor,
} from "../src/lib/work/listing-list.mjs";

const readJson = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
const rules = await readJson("../src/data/work/ad-disclosure-rules.json");
const office = await readJson("../src/data/office.json");
const multiFamily = rules.categories.find((category) => category.id === "multi-family");

const listing = (id, title, extra = {}) => ({
  id,
  title,
  propertyType: "아파트",
  tradeType: "sale",
  priceLabel: "2억 6,000",
  areaLabel: "111㎡ · 전용 84.77㎡",
  floorLabel: "2/22층",
  direction: "남향",
  summary: "",
  registeredAt: null,
  source: "네이버페이 부동산",
  url: `https://fin.land.naver.com/articles/${id}`,
  ...extra,
});
const naverListings = {
  checkedAt: "2026-11-20",
  items: [
    listing("9900000011", "가상단지 101동"),
    listing("9900000012", "가상단지 102동", { priceLabel: "2억 7,000", areaLabel: "112㎡ · 전용 84.87㎡" }),
    listing("9900000013", "가상단지 103동", { priceLabel: "2억 2,000", areaLabel: "80㎡ · 전용 59.92㎡" }),
    listing("9900000014", "가상단지 104동", { priceLabel: "3억 1,000", areaLabel: "130㎡ · 전용 101.5㎡" }),
    listing("9900000015", "가상단지 105동"),
    listing("9900000016", "가상단지 106동", { tradeType: "monthly-rent", priceLabel: "10,000/140" }),
    listing("9900000017", "다른단지 101동"),
    listing("9900000018", "가상단지 107동", { propertyType: "상가점포", areaLabel: "계약 45㎡ · 전용 36㎡", floorLabel: "1/1층" }),
    listing("9900000019", "가상분양 1단지", { propertyType: "아파트분양권" }),
    listing("9900000020", "리더스시티5블록 503동"),
    listing("9900000021", "리더스시티 5블록 507동"),
  ],
};
const sources = listingPaperSources(naverListings, rules);
const byId = (id) => sources.find((source) => source.id === id);
const complexes = [
  { slug: "leaders-city-5", name: "리더스시티 5블록", aliases: ["리더스시티5블록", "리더스시티 5블록"], status: "published" },
  { slug: "draft-complex", name: "가상단지", aliases: ["가상단지"], status: "draft" },
];
const raw = (extra = {}) => ({
  location: "대전광역시 동구 가상동 100",
  kind: "아파트",
  violation: "none",
  floorMode: "number",
  floorNumber: 2,
  totalFloors: 22,
  moveIn: { type: "now" },
  rooms: 3,
  bathrooms: 2,
  approvalDate: "2010-05-01",
  parking: { basis: "perHousehold", value: 1.2 },
  managementFee: { type: "average", monthlyWon: 250_000, included: ["general"] },
  direction: "남향",
  directionBasis: "거실",
  ...extra,
});
const itemOf = (id, extra) => {
  const checked = checkListingInputs(byId(id), raw(extra), { office, rules });
  assert.equal(checked.ok, true, `${id}: ${JSON.stringify(checked)}`);
  return checked.item;
};
const fourItems = () => [
  itemOf("9900000011"),
  itemOf("9900000012", { floorNumber: 15, direction: "남동향" }),
  itemOf("9900000013", { floorNumber: 7, rooms: 2, bathrooms: 1 }),
  itemOf("9900000014", { floorNumber: 19 }),
];

test("상수: 목록지는 2 ~ 4건, 처음 모양은 흰 목록, 모양 5개. 안내지·비교표 상한 3건은 그대로", () => {
  assert.equal(LIST_PICK_MIN, 2);
  assert.equal(LIST_PICK_MAX, 4);
  assert.equal(LISTING_PICK_MAX, 3, "안내지·비교표 상한은 바꾸지 않는다");
  assert.equal(LIST_SHAPE_DEFAULT, "list");
  assert.deepEqual(LIST_SHAPES.map(([value]) => value), ["list", "chalk", "awning", "cork", "night"]);
  assert.equal(LIST_RECOMMEND_TAG, "추천");
});

test("단지 열쇠: 공개 단지는 단지 slug, 아니면 제목 끝의 '숫자+동'을 뗀 이름(띄어쓰기·전각 정규화)", () => {
  assert.deepEqual(listComplexKey("리더스시티5블록 503동", complexes), { key: "complex:leaders-city-5", name: "리더스시티 5블록" });
  assert.equal(listComplexKey("리더스시티 5블록 507동", complexes).key, "complex:leaders-city-5");
  // 준비 중(draft) 단지는 공개 단지로 치지 않는다.
  assert.deepEqual(listComplexKey("가상단지 101동", complexes), { key: "title:가상단지", name: "가상단지" });
  assert.equal(listComplexKey("가상단지  102 동", complexes).key, "title:가상단지");
  assert.equal(listComplexKey("가상단지 １０３동", complexes).key, "title:가상단지", "전각 숫자");
  assert.notEqual(listComplexKey("다른단지 101동", complexes).key, listComplexKey("가상단지 101동", complexes).key);
});

test("담기: 같은 단지·종류·거래 형태만, 4건까지, 분양권은 막힘", () => {
  const picked = [byId("9900000011")];
  assert.equal(listPickBlockReason(byId("9900000012"), picked, complexes), null);
  const mixed = "처음 담은 매물과 같은 단지·종류·거래 형태만 한 장에 실을 수 있습니다.";
  assert.equal(listPickBlockReason(byId("9900000017"), picked, complexes), mixed, "다른 단지");
  assert.equal(listPickBlockReason(byId("9900000016"), picked, complexes), mixed, "다른 거래 형태");
  assert.equal(listPickBlockReason(byId("9900000018"), picked, complexes), mixed, "다른 종류");
  assert.match(listPickBlockReason(byId("9900000019"), [], complexes), /분양권/u);
  const four = ["9900000011", "9900000012", "9900000013", "9900000014"].map(byId);
  assert.equal(listPickBlockReason(byId("9900000015"), four, complexes), "목록지는 한 장에 4건까지 담을 수 있습니다.", "5건째");
  assert.equal(listPickBlockReason(byId("9900000014"), four, complexes), null, "이미 담은 매물은 뺄 수 있게 막지 않음");
  // 공개 단지는 제목 띄어쓰기가 달라도 같은 단지
  assert.equal(listPickBlockReason(byId("9900000021"), [byId("9900000020")], complexes), null);
  // 안내지·비교표 담기 검사는 그대로: 4건째는 막힌다.
  assert.match(pickBlockReason(byId("9900000014"), four.slice(0, 3)) ?? "", /3건/u);
});

test("소재지 나누기: 끝의 층만 떼고, 층이 끝에 없으면 나누지 않음", () => {
  assert.equal(splitLocationFloor("대전광역시 동구 가상동 100 2층", "2층"), "대전광역시 동구 가상동 100");
  assert.equal(splitLocationFloor("대전광역시 동구 가상동 100 2층", "12층"), null);
  assert.equal(splitLocationFloor("대전광역시 동구 가상동 100", "2층"), null);
  assert.equal(splitLocationFloor("대전광역시 동구 가상동 100 2층", null), null);
});

test("글 묶음: 같은 값은 공통 칸에 한 번, 다른 값은 줄마다. 줄마다 필수 13항목이 빠짐없이 보인다", () => {
  const items = fourItems();
  for (const item of items) assert.deepEqual(item.disclosure.map((entry) => entry.key).sort(), [...multiFamily.required].sort());
  const built = buildListSheet(items, office, "2026-11-20", { complexes });
  assert.equal(built.ok, true, JSON.stringify(built));
  const { sheet } = built;
  assert.equal(sheet.heading, "가상단지 매물");
  assert.equal(sheet.sub, "2026. 11. 20. 기준 · 네이버 부동산 공개 매물");
  const common = Object.fromEntries(sheet.common.map((entry) => [entry.key, entry.value]));
  assert.equal(common.location, "대전광역시 동구 가상동 100 (층은 줄마다)");
  assert.equal(common.kind, "아파트");
  assert.equal(common.tradeType, "매매");
  assert.equal(common.approvalDate, "2010. 5. 1.");
  assert.equal(common.parking, "세대당 1.2대");
  assert.equal(common.direction, undefined, "방향은 줄마다 달라 공통 칸에 없다");
  assert.equal(common.rooms, undefined, "방 수도 줄마다 다르다");
  assert.deepEqual(sheet.rows.map((row) => row.no), ["1", "2", "3", "4"]);
  assert.deepEqual(sheet.rows.map((row) => row.floor), ["2층", "15층", "7층", "19층"]);
  assert.deepEqual(sheet.rows.map((row) => row.price), items.map((item) => item.price), "담은 차례 그대로(가격순 아님)");
  sheet.rows.forEach((row, index) => {
    const item = items[index];
    const seen = [...sheet.common.map((entry) => entry.value), row.floor, row.area, row.price, ...row.details].join("\n");
    for (const { key, value } of item.disclosure) {
      if (key === "location") assert.ok(common.location.startsWith(splitLocationFloor(value, row.floor)) && value.endsWith(row.floor), `${row.no} ${key}`);
      else if (key === "price") assert.equal(value, `${sheet.tradeLabel} ${row.price}`, `${row.no} ${key}`);
      else assert.ok(seen.includes(value), `${row.no} ${key}: ${value}`);
    }
    assert.ok(row.details.includes(`매물번호 ${item.id}`));
  });
  assert.deepEqual(sheet.disclosure, officeLines(office), "사무소 명시사항 5항목");
  assert.equal(sheet.phone, office.mobile);
  assert.doesNotMatch(JSON.stringify(sheet), /최저|가장 낮|가장 싼|최고가|급매|1위|순위/u);
});

test("소재지가 줄마다 다르면 공통 칸에 싣지 않고 줄마다 소재지 전체를 싣는다", () => {
  const items = [itemOf("9900000011"), itemOf("9900000012", { location: "대전광역시 동구 가상동 101", floorNumber: 5 })];
  const { sheet } = buildListSheet(items, office, "2026-11-20", { complexes });
  assert.equal(sheet.common.some((entry) => entry.key === "location"), false);
  assert.ok(sheet.rows[0].details.includes("소재지 대전광역시 동구 가상동 100 2층"));
  assert.ok(sheet.rows[1].details.includes("소재지 대전광역시 동구 가상동 101 5층"));
});

test("'추천' 꼬리표는 고른 한 줄만, 고르지 않으면 없음", () => {
  const items = fourItems();
  const none = buildListSheet(items, office, null, { complexes }).sheet;
  assert.equal(none.rows.filter((row) => row.pick).length, 0);
  assert.equal(none.sub, "네이버 부동산 공개 매물", "확인일이 없으면 날짜를 싣지 않음");
  const one = buildListSheet(items, office, null, { complexes, pick: "9900000013" }).sheet;
  assert.deepEqual(one.rows.map((row) => row.pick), [false, false, true, false]);
  const missing = buildListSheet(items, office, null, { complexes, pick: "9900000099" }).sheet;
  assert.equal(missing.rows.filter((row) => row.pick).length, 0, "담지 않은 매물 ID면 달지 않음");
});

test("만들기 막기: 1건·5건·섞인 매물·사무소 정보 빈 칸", () => {
  const items = fourItems();
  assert.deepEqual(buildListSheet(items.slice(0, 1), office, null), { ok: false, error: "목록지는 2건부터 만듭니다. 1건은 '안내지·비교표'로 만들어 주세요." });
  assert.deepEqual(buildListSheet([...items, itemOf("9900000015")], office, null), { ok: false, error: "목록지는 한 장에 4건까지 담을 수 있습니다." });
  const mixed = buildListSheet([items[0], itemOf("9900000017")], office, null, { complexes });
  assert.deepEqual(mixed, { ok: false, error: "처음 담은 매물과 같은 단지·종류·거래 형태만 한 장에 실을 수 있습니다." });
  const rent = buildListSheet([items[0], itemOf("9900000016")], office, null, { complexes });
  assert.equal(rent.ok, false, "다른 거래 형태");
  const noOffice = buildListSheet(items, { ...office, registrationNumber: "" }, null, { complexes });
  assert.equal(noOffice.ok, false, "사무소 명시사항이 비면 만들지 않음");
});

test("파일 이름에는 날짜만", () => {
  assert.equal(listFileName("2026-11-30"), "listing-list-20261130.png");
});

// 13위 PR 7b '문구 고치기'(사용자 답 2026-11-30 20:42:51 "7b에 편집 종이와 함께"·20:57:25 "'상담' 앞 글").
test("문구 고치기 칸: 목록지는 칸 묶음 하나에 머리 제목(14자, 처음 값은 화면이 채움)·'상담' 앞 글(6자, 처음 '상담', 비울 수 있음)", () => {
  const fields = paperCopyFields("list", office);
  assert.deepEqual(Object.keys(fields), ["all"]);
  assert.deepEqual(fields.all.map(({ key, label, max, value, optional }) => ({ key, label, max, value, optional })), [
    { key: "head", label: "머리 제목", max: 14, value: "", optional: false },
    { key: "call", label: "'상담' 앞 글", max: 6, value: "상담", optional: true },
  ]);
  assert.equal(listDefaultHead(fourItems(), complexes), "가상단지 매물");
  assert.equal(listDefaultHead([itemOf("9900000020")], complexes), "리더스시티 5블록 매물", "공개 단지는 단지 이름");
});

test("문구 고치기 검사: 손대지 않은 처음 제목은 보지 않고, 고친 제목은 비울 수 없고 14자·동 번호·다른 전화번호를 막음. '상담' 앞 글은 6자, 비우면 빈 글", () => {
  const head = "가상단지 매물";
  assert.deepEqual(checkListCopy({}, head, office), { ok: true, copy: { head, call: "상담" } });
  assert.deepEqual(checkListCopy(null, head, office), { ok: true, copy: { head, call: "상담" } });
  // 처음 제목이 14자를 넘어도(긴 단지 이름) 손대지 않았으면 7a처럼 그대로 쓴다.
  const long = "아주아주긴가상단지이름2차아파트 매물";
  assert.deepEqual(checkListCopy({ head: ` ${long} ` }, long, office), { ok: true, copy: { head: long, call: "상담" } });
  assert.deepEqual(checkListCopy({ head: " 가상 급매  모음 ", call: " 문의 " }, head, office), { ok: true, copy: { head: "가상 급매 모음", call: "문의" } });
  assert.deepEqual(checkListCopy({ head, call: "" }, head, office), { ok: true, copy: { head, call: "" } });
  const fail = (values) => checkListCopy(values, head, office).error;
  assert.deepEqual(fail({ head: "" }), { key: "head", message: "'머리 제목': 비울 수 없습니다. 지금 문구로 돌리려면 '처음 문구로'를 누르세요." });
  assert.deepEqual(fail({ head: "가".repeat(15) }), { key: "head", message: "'머리 제목': 14자까지 넣을 수 있습니다." });
  assert.deepEqual(fail({ head: "101동 급매" }), { key: "head", message: "'머리 제목': 동 번호·호수는 넣지 않습니다." });
  assert.deepEqual(fail({ head: "010-1111-2222" }), { key: "head", message: "'머리 제목': 사무소 번호가 아닌 전화번호는 넣지 않습니다." });
  assert.deepEqual(fail({ call: "전화상담문의" + "요" }), { key: "call", message: "''상담' 앞 글': 6자까지 넣을 수 있습니다." });
  assert.equal(fail({ call: "1203호" }).key, "call");
});

test("글 묶음 문구: 고친 머리 제목·'상담' 앞 글을 그대로 싣고, 없으면 7a와 같은 처음 글", () => {
  const items = fourItems();
  const plain = buildListSheet(items, office, "2026-11-20", { complexes });
  assert.equal(plain.sheet.heading, "가상단지 매물");
  assert.equal(plain.sheet.callLabel, "상담");
  const edited = buildListSheet(items, office, "2026-11-20", { complexes, copy: { head: "가상 급매 모음", call: "" } });
  assert.equal(edited.sheet.heading, "가상 급매 모음");
  assert.equal(edited.sheet.callLabel, "", "비우면 번호만");
  const { heading: _h, callLabel: _c, ...restPlain } = plain.sheet;
  const { heading: _h2, callLabel: _c2, ...restEdited } = edited.sheet;
  assert.deepEqual(restEdited, restPlain, "머리 제목·'상담' 앞 글 밖은 그대로");
});
