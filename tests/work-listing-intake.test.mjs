// 매물 접수지(대조표 13위 PR 1) 칸 목록 src/lib/work/listing-intake.mjs.
// 손으로 적는 A4 빈 양식이다. ● 칸이 그 분류의 광고 명시 필수 항목을 모두 덮는지, 받지 않을 칸이 없는지, 종이 위 글이 공개 정보만 쓰는지 본다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { officeLines } from "../src/lib/work/ad-disclosure.mjs";
import {
  INTAKE_DISCLOSURE_CATEGORY,
  INTAKE_KINDS,
  INTAKE_KIND_DEFAULT,
  INTAKE_PRIVACY_PATH,
  intakeDisclosureFields,
  intakeSections,
  intakeSheetText,
} from "../src/lib/work/listing-intake.mjs";

const root = new URL("../", import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
const rules = await readJson("src/data/work/ad-disclosure-rules.json");
const office = await readJson("src/data/office.json");
const kinds = INTAKE_KINDS.map(([value]) => value);
// 칸 하나의 글 전체(이름 + 글자 조각 + 네모 표시 이름).
const cellText = (entry) => [entry.label, ...entry.parts.map((part) => (typeof part === "string" ? part : part.box ?? ""))].join(" ");
const allCells = (kind) => intakeSections(kind).flatMap((section) => section.rows.flat());

test("양식은 아파트·주거용과 상가·사무실용 두 가지이고 처음은 아파트·주거용", () => {
  assert.deepEqual(INTAKE_KINDS, [["home", "아파트·주거용"], ["shop", "상가·사무실용"]]);
  assert.equal(INTAKE_KIND_DEFAULT, "home");
  assert.throws(() => intakeSections("land"), /모르는 접수지 종류/u);
});

test("● 칸이 그 분류의 광고 명시 필수 항목을 모두 덮고, 명시 항목이 아닌 이름은 쓰지 않는다", () => {
  for (const kind of kinds) {
    const category = rules.categories.find((entry) => entry.id === INTAKE_DISCLOSURE_CATEGORY[kind]);
    assert.ok(category, `${kind}: 명시 분류가 있어야 함`);
    const covered = intakeDisclosureFields(kind);
    assert.deepEqual(category.required.filter((field) => !covered.includes(field)), [], `${kind}: 빠진 명시 항목`);
    const known = new Set([...category.required, ...category.optional]);
    assert.deepEqual(covered.filter((field) => !known.has(field)), [], `${kind}: 규칙에 없는 명시 항목`);
  }
});

test("주민등록번호·계좌번호 칸은 없고, 호수는 광고에 싣지 않는다고 적는다", () => {
  for (const kind of kinds) {
    const texts = allCells(kind).map(cellText);
    assert.equal(texts.some((text) => /주민|계좌|신분증/u.test(text)), false, `${kind}: 받지 않을 칸`);
    const location = allCells(kind).find((entry) => entry.label === "소재지");
    assert.match(cellText(location), /호수는 광고에 싣지 않습니다/u);
  }
});

test("상가·사무실용에만 업종·권리금 칸이 있고, 상가는 층을 저·중·고층으로 고르게 하지 않는다", () => {
  const labels = (kind) => allCells(kind).map((entry) => entry.label);
  assert.ok(labels("shop").includes("권리금"));
  assert.ok(labels("shop").includes("지금 업종"));
  assert.equal(labels("home").some((label) => /권리금|업종/u.test(label)), false);
  // 상가(비주거)는 명시 규칙이 층 구간 표시를 허용하지 않는다(floorBandAllowed: false).
  assert.equal(rules.categories.find((entry) => entry.id === "non-residential").floorBandAllowed, false);
  assert.equal(allCells("shop").map(cellText).some((text) => /저·중·고층/u.test(text)), false);
  assert.equal(allCells("home").map(cellText).some((text) => /저·중·고층/u.test(text)), true);
});

test("섹션 제목에 번호가 붙고 마지막은 맡기시는 분", () => {
  for (const kind of kinds) {
    const titles = intakeSections(kind).map((section) => section.title);
    titles.forEach((title, index) => assert.match(title, new RegExp(`^${index + 1}\\. `, "u")));
    assert.equal(titles.at(-1), `${titles.length}. 맡기시는 분`);
  }
});

test("종이 위 글은 사무소 확정 공개 정보만 쓰고, 개인정보 안내는 처리방침에 없는 보관·파기 약속을 하지 않는다", async () => {
  const text = intakeSheetText(office);
  assert.deepEqual(text.office, officeLines(office));
  assert.equal(text.brand, office.brandName);
  assert.equal(text.phone, office.mobile);
  assert.match(text.privacy, /주민등록번호·계좌번호는 적지 않습니다/u);
  assert.equal(/파기|보관|년간|개월/u.test(text.privacy), false);
  assert.ok(text.privacy.endsWith(`leaderscityhappy.com${INTAKE_PRIVACY_PATH}`));
  // 안내가 가리키는 처리방침 화면이 있어야 한다.
  await readFile(new URL("src/pages/privacy.astro", root), "utf8");
});
