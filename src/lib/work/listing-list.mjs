// 한 단지 매물 목록지 글 묶음(중개날개 대조표 13위 PR 7, 사용자 답 2026-11-30 19:29:54 "전부 추천대로").
// 같은 단지·같은 종류·같은 거래 형태 매물 2 ~ 4건을 한 장에 한 줄씩 싣는다(모양 5개는 시안 승인 2026-11-30 19:59:07 "다섯 다, 처음 흰 목록"·"둠"). 그림은 work-listing-list-card.ts.
// - 줄마다 공동주택 명시 13항목을 빠짐없이 싣는다. 모든 줄에 같은 값은 공통 칸에 한 번만 싣고, 그 값은 모든 줄의 값으로 친다.
// - 소재지는 끝의 층을 떼어 지번이 모두 같을 때만 공통 칸에 싣고(층은 줄마다), 아니면 줄마다 소재지 전체를 싣는다(결정 5).
// - 값은 checkListingInputs() → buildDisclosure() 결과만 쓴다. '최저가' 같은 표시·가격순 줄 세우기는 없다(담은 차례 그대로).
// - '추천' 꼬리표는 한 줄만(결정 6). 저장·서버 전송·URL·브라우저 저장소에 넣지 않는다. 파일 이름에는 날짜만.
import { matchComplexByListingTitle } from "../complex-matching.mjs";
import { formatDate, officeLines } from "./ad-disclosure.mjs";
import { LISTING_RECHECK, LISTING_SOURCE_NOTE, listingOfficeBlockReason } from "./listing-paper.mjs";
import { OFFICE_DOMAIN, kakaoLine } from "./promo-paper.mjs";

// 공개 매물 비교 화면의 MAX_COMPARE_LISTINGS(3)와 따로 둔다(그 값은 공개 화면이 같이 씀).
export const LIST_PICK_MAX = 4;
export const LIST_PICK_MIN = 2;
export const LIST_RECOMMEND_TAG = "추천";

// 단지 열쇠: 공개 단지면 그 단지 slug, 아니면 제목을 NFKC·공백 정규화하고 끝의 '숫자+동'을 뗀 이름.
export function listComplexKey(title, complexes = []) {
  const published = (complexes ?? []).filter((complex) => complex.status === "published");
  const matched = matchComplexByListingTitle(String(title ?? ""), published);
  if (matched) return { key: `complex:${matched.slug}`, name: matched.name };
  const name = String(title ?? "").normalize("NFKC").replace(/\s+/gu, " ").trim().replace(/\s*\d+\s*동$/u, "").trim();
  return { key: `title:${name}`, name };
}

// 이 매물을 목록지에 담을 수 있는지. 못 담으면 까닭 한 문장, 담을 수 있으면 null.
export function listPickBlockReason(source, picked, complexes = []) {
  if (source.blockedReason) return source.blockedReason;
  if (picked.some((item) => item.id === source.id)) return null;
  if (picked.length >= LIST_PICK_MAX) return `목록지는 한 장에 ${LIST_PICK_MAX}건까지 담을 수 있습니다.`;
  const first = picked[0];
  if (!first) return null;
  const sameComplex = listComplexKey(first.title, complexes).key === listComplexKey(source.title, complexes).key;
  if (!sameComplex || first.category !== source.category || first.facts.tradeType !== source.facts.tradeType) {
    return "처음 담은 매물과 같은 단지·종류·거래 형태만 한 장에 실을 수 있습니다.";
  }
  return null;
}

// 소재지 끝의 층을 뗀다. 층이 끝에 없으면 나누지 않는다(null).
export function splitLocationFloor(location, floor) {
  const value = String(location ?? "");
  if (!floor || !value.endsWith(` ${floor}`)) return null;
  return value.slice(0, -(floor.length + 1)).trim();
}

// 줄의 층 글: checkListingInputs()의 floor("2층 / 총 22층" 또는 "총 22층")에서 앞의 층만.
const rowFloor = (item) => (item.floor && !item.floor.startsWith("총 ") ? item.floor.split(" / ")[0] : null);

// 줄 아래 명시 줄에 싣는 항목 차례(가격·면적·층은 큰 줄, 소재지·종류·거래 형태는 대개 공통 칸).
/** @type {[string, (v: string) => string][]} */
const DETAIL_ORDER = [
  ["rooms", (v) => `방 ${v}`],
  ["bathrooms", (v) => `욕실 ${v}`],
  ["direction", (v) => v],
  ["moveIn", (v) => `입주 ${v}`],
  ["managementFee", (v) => `관리비 ${v}`],
  ["totalFloors", (v) => `총 ${v}`],
  ["parking", (v) => `주차 ${v}`],
  ["approvalDate", (v) => `사용승인 ${v}`],
  ["kind", (v) => v],
  ["tradeType", (v) => v],
];
// 공통 칸에 모아도 되는 항목(줄마다 크게 보이는 가격·면적은 빼고, 소재지는 따로 다룬다).
const MERGEABLE = new Set(["kind", "tradeType", "approvalDate", "parking", "totalFloors", "managementFee", "moveIn", "direction", "rooms", "bathrooms"]);
const COMMON_LABEL = { kind: "건물 종류", tradeType: "거래 형태", approvalDate: "사용승인일", parking: "주차", totalFloors: "총 층수", managementFee: "관리비", moveIn: "입주 가능일", direction: "방향", rooms: "방 수", bathrooms: "욕실 수" };

// items: checkListingInputs()의 item 2 ~ 4개(담은 차례). pick: '추천'을 단 줄의 매물 ID(없으면 null).
/** @param {{ complexes?: { slug: string; name: string; aliases?: string[]; status?: string }[]; pick?: string | null }} [options] */
export function buildListSheet(items, office, checkedAt, options = {}) {
  const { complexes = [], pick = null } = options;
  const blocked = listingOfficeBlockReason(office);
  if (blocked) return { ok: false, error: blocked };
  if (items.length < LIST_PICK_MIN) return { ok: false, error: `목록지는 ${LIST_PICK_MIN}건부터 만듭니다. 1건은 '안내지·비교표'로 만들어 주세요.` };
  if (items.length > LIST_PICK_MAX) return { ok: false, error: `목록지는 한 장에 ${LIST_PICK_MAX}건까지 담을 수 있습니다.` };
  const { key, name } = listComplexKey(items[0].title, complexes);
  const mixed = items.some((item) => listComplexKey(item.title, complexes).key !== key || item.tradeLabel !== items[0].tradeLabel || item.propertyType !== items[0].propertyType);
  if (mixed) return { ok: false, error: "처음 담은 매물과 같은 단지·종류·거래 형태만 한 장에 실을 수 있습니다." };

  const common = [];
  // 소재지: 층을 뗀 지번이 모두 같으면 공통 칸(층은 줄마다).
  const addresses = items.map((item) => splitLocationFloor(item.items.get("location"), rowFloor(item)));
  const splitAddress = addresses.every((value) => value && value === addresses[0]);
  if (splitAddress) common.push({ key: "location", label: "소재지", value: `${addresses[0]} (층은 줄마다)` });
  const merged = new Set();
  for (const [k] of DETAIL_ORDER) {
    if (!MERGEABLE.has(k)) continue;
    const values = items.map((item) => item.items.get(k) ?? null);
    if (values[0] && values.every((value) => value === values[0])) {
      common.push({ key: k, label: COMMON_LABEL[k], value: values[0] });
      merged.add(k);
    }
  }
  const rows = items.map((item, index) => {
    const details = [];
    if (!splitAddress) details.push(`소재지 ${item.items.get("location") ?? "—"}`);
    for (const [k, format] of DETAIL_ORDER) {
      if (merged.has(k)) continue;
      const value = item.items.get(k);
      if (value) details.push(format(value));
    }
    details.push(`매물번호 ${item.id}`);
    return {
      no: String(index + 1),
      id: item.id,
      title: item.title,
      floor: rowFloor(item),
      area: item.items.get("area") ?? "",
      price: item.price,
      pick: pick === item.id,
      details,
    };
  });
  return {
    ok: true,
    sheet: {
      heading: `${name} 매물`,
      sub: [checkedAt ? `${formatDate(checkedAt)} 기준` : null, LISTING_SOURCE_NOTE].filter(Boolean).join(" · "),
      tradeLabel: items[0].tradeLabel,
      common,
      rows,
      recheck: LISTING_RECHECK,
      phone: office.mobile,
      contact: [kakaoLine(office.kakaoUrl), OFFICE_DOMAIN].filter(Boolean),
      disclosure: officeLines(office),
    },
  };
}

// 목록지 모양 5개. 처음 모양은 흰 목록(자리가 가장 넉넉하고 인쇄에 맞음).
export const LIST_SHAPE_DEFAULT = "list";
export const LIST_SHAPES = Object.freeze([
  ["list", "흰 목록"],
  ["chalk", "칠판"],
  ["awning", "과일가게 차양"],
  ["cork", "코르크판"],
  ["night", "보라 밤"],
]);

// 그림 파일 이름: 날짜만.
export const listFileName = (todayIso) => `listing-list-${String(todayIso).replaceAll("-", "")}.png`;
