// 매물 접수지(대조표 13위 PR 1, 사용자 승인 "11·13 추천대로" — 범위 메모 5.2 A안 '빈 양식만'): 집을 내놓는 분께 받을 내용을 손으로 적는 A4 빈 양식.
// 화면에는 적는 칸이 없고, 빌드 때 사무소 확정 공개 정보(office.json)만 채워 인쇄 CSS로 뽑는다. 서버 요청·저장·브라우저 저장소가 없다.
// - ● 표시 칸(fields)은 광고 명시사항 칸이다. 양식마다 ad-disclosure-rules.json의 그 분류 필수 항목을 모두 덮어야 한다(시험이 봄).
//   이 칸을 다 받아 두면 매물 안내지·글 초안의 명시사항을 빠짐없이 채울 수 있다.
// - 주민등록번호·계좌번호 칸은 두지 않는다. 호수는 받되 광고에 싣지 않는다고 적는다.
// - 칸 글(parts): 글자는 그대로, { box } 는 네모 표시 + 이름, { blank } 는 손으로 적을 밑줄(xs·s·m·l).
import { officeLines } from "./ad-disclosure.mjs";
import { OFFICE_DOMAIN } from "./promo-paper.mjs";

export const INTAKE_KINDS = Object.freeze([
  ["home", "아파트·주거용"],
  ["shop", "상가·사무실용"],
]);
export const INTAKE_KIND_DEFAULT = "home";
// 양식별로 ● 칸이 덮어야 하는 명시 분류(ad-disclosure-rules.json categories[].id).
export const INTAKE_DISCLOSURE_CATEGORY = Object.freeze({ home: "multi-family", shop: "non-residential" });
export const INTAKE_TITLE = "매물 접수지";
export const INTAKE_PRIVACY_PATH = "/privacy/";

const box = (label) => ({ box: label });
const blank = (size = "m") => ({ blank: size });
const cell = (label, parts, options = {}) => ({ label, parts, fields: options.fields ?? [], wide: Boolean(options.wide), tall: Boolean(options.tall) });

const DEAL_ROW = [cell("거래", [box("매매"), box("전세"), box("월세"), box("단기·기타"), blank("m")], { fields: ["tradeType"], wide: true })];
const OWNER_SECTION = {
  title: "맡기시는 분",
  rows: [
    [cell("성함", []), cell("연락처", [])],
    [cell("관계", [box("소유자 본인"), box("가족"), box("대리(위임장 확인)")], { wide: true })],
  ],
};

const HOME_SECTIONS = [
  { title: "맡기시는 거래", rows: [DEAL_ROW] },
  {
    title: "집 정보",
    rows: [
      [cell("소재지", ["단지·건물 이름", blank("l"), blank("s"), "동", blank("s"), "호 (호수는 광고에 싣지 않습니다)"], { fields: ["location"], wide: true })],
      [
        cell("종류", [box("아파트"), box("연립"), box("다세대")], { fields: ["kind"] }),
        cell("위반·미등기", [box("아님"), box("위반건축물"), box("미등기")], { fields: ["kind"] }),
      ],
      [
        cell("면적", ["전용", blank("s"), "㎡ / 공급", blank("s"), "㎡"], { fields: ["area"] }),
        cell("사용승인일", [blank("s"), "년", blank("s"), "월", blank("s"), "일"], { fields: ["approvalDate"] }),
      ],
      [
        cell("층", ["해당", blank("s"), "층 / 총", blank("s"), "층"], { fields: ["totalFloors"] }),
        cell("방향", [blank("s"), "향 · 기준", box("거실"), box("안방")], { fields: ["direction"] }),
      ],
      [
        cell("방·욕실", ["방", blank("s"), "개 · 욕실", blank("s"), "개"], { fields: ["rooms", "bathrooms"] }),
        cell("주차", ["세대당", blank("s"), "대"], { fields: ["parking"] }),
      ],
    ],
  },
  {
    title: "가격과 조건",
    rows: [
      [cell("희망 가격", ["매매", blank("m"), "원 / 보증금", blank("m"), "원 · 월세", blank("m"), "원"], { fields: ["price"], wide: true })],
      [
        cell("입주 가능일", [box("바로"), box("협의"), blank("xs"), "월", blank("xs"), "일"], { fields: ["moveIn"] }),
        cell("융자", [box("없음"), box("있음"), blank("m")]),
      ],
      [cell("관리비", ["월 평균", blank("m"), "원 · 정액 10만 원 이상이면 항목별 금액", blank("l")], { fields: ["managementFee"], wide: true })],
    ],
  },
  {
    title: "집 상태 · 옵션",
    rows: [
      [cell("옵션 · 수리", [box("확장"), box("에어컨"), box("붙박이장"), "· 수리한 해", blank("s"), "년 · 그 밖에", blank("l")], { wide: true, tall: true })],
      [cell("특이 사항", [], { wide: true, tall: true })],
    ],
  },
  {
    title: "광고 · 집 보여 주기",
    rows: [
      [cell("광고", [box("네이버 등 광고 동의"), box("광고 안 함")]), cell("층 표시", [box("층 그대로"), box("저·중·고층으로")])],
      [cell("사진", [box("찍어도 됨"), box("안 됨")]), cell("집 보기", [box("연락 후"), box("비밀번호 맡김")])],
    ],
  },
  OWNER_SECTION,
];

const SHOP_SECTIONS = [
  { title: "맡기시는 거래", rows: [DEAL_ROW] },
  {
    title: "건물 정보",
    rows: [
      [cell("소재지", ["건물 이름", blank("l"), blank("s"), "층", blank("s"), "호 (호수는 광고에 싣지 않습니다)"], { fields: ["location"], wide: true })],
      [
        cell("건축물 용도", [box("근린생활"), box("업무"), box("기타"), blank("s")], { fields: ["kind"] }),
        cell("위반·미등기", [box("아님"), box("위반건축물"), box("미등기")], { fields: ["kind"] }),
      ],
      [
        cell("면적", ["전용", blank("s"), "㎡ / 계약", blank("s"), "㎡"], { fields: ["area"] }),
        cell("사용승인일", [blank("s"), "년", blank("s"), "월", blank("s"), "일"], { fields: ["approvalDate"] }),
      ],
      [
        cell("층", ["해당", blank("s"), "층 / 총", blank("s"), "층"], { fields: ["totalFloors"] }),
        cell("방향", [blank("s"), "향 · 기준: 주된 출입구"], { fields: ["direction"] }),
      ],
      [
        cell("화장실", [box("안"), box("밖"), box("공용"), blank("s"), "개"], { fields: ["bathrooms"] }),
        cell("주차", [blank("s"), "대 ·", box("무료"), box("유료")], { fields: ["parking"] }),
      ],
    ],
  },
  {
    title: "가격과 조건",
    rows: [
      [cell("희망 가격", ["매매", blank("m"), "원 / 보증금", blank("m"), "원 · 월세", blank("m"), "원"], { fields: ["price"], wide: true })],
      [cell("권리금", [box("없음"), box("있음"), blank("m"), "원 ·", box("시설"), box("영업"), box("바닥")], { wide: true })],
      [
        cell("입주 가능일", [box("바로"), box("협의"), blank("xs"), "월", blank("xs"), "일"], { fields: ["moveIn"] }),
        cell("관리비", ["월", blank("m"), "원"]),
      ],
      [cell("융자", [box("없음"), box("있음"), blank("m")]), cell("부가세", [box("별도"), box("포함"), box("해당 없음")])],
    ],
  },
  {
    title: "영업 정보",
    rows: [
      [cell("지금 업종", [blank("l")]), cell("영업", [box("영업 중"), box("비어 있음")])],
      [cell("업종 제한 · 시설 · 특이 사항", [], { wide: true, tall: true })],
    ],
  },
  {
    title: "광고 · 보여 주기",
    rows: [
      [cell("광고", [box("네이버 등 광고 동의"), box("광고 안 함")]), cell("층 표시", ["상가는 층을 그대로 싣습니다"])],
      [cell("사진", [box("찍어도 됨"), box("안 됨")]), cell("보여 주기", [box("연락 후"), box("영업 중"), box("열쇠 맡김")])],
    ],
  },
  OWNER_SECTION,
];

const SECTIONS = { home: HOME_SECTIONS, shop: SHOP_SECTIONS };

// 양식 하나의 칸 목록. 섹션 제목에 번호를 붙여 준다.
export function intakeSections(kind) {
  const sections = SECTIONS[kind];
  if (!sections) throw new Error(`모르는 접수지 종류: ${kind}`);
  return sections.map((section, index) => ({ ...section, title: `${index + 1}. ${section.title}` }));
}

// ● 칸이 덮는 명시 항목(중복 없이).
export function intakeDisclosureFields(kind) {
  return [...new Set(intakeSections(kind).flatMap((section) => section.rows.flat().flatMap((entry) => entry.fields)))];
}

// 종이 위 글(사무소 확정 공개 정보만). 개인정보 안내는 처리방침(6항: 중개 업무 처리)과 어긋나지 않게 쓰고, 처리방침에 없는 보관·파기 약속은 적지 않는다.
export function intakeSheetText(office) {
  return {
    title: INTAKE_TITLE,
    brand: office.brandName,
    phone: office.mobile,
    note: ["접수일", blank("s"), "년", blank("xs"), "월", blank("xs"), "일 · 받은 사람", blank("m")],
    privacy: `적어 주신 내용은 이 매물의 중개에만 쓰고, 성함·연락처는 광고에 싣지 않습니다. 주민등록번호·계좌번호는 적지 않습니다. 개인정보 처리 안내: ${OFFICE_DOMAIN}${INTAKE_PRIVACY_PATH}`,
    legend: "● 표시는 광고에 꼭 싣는 칸입니다.",
    office: officeLines(office),
  };
}
