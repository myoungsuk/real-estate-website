import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import vm from "node:vm";
import { getPublicImageAvifSrcSet, getPublicImageSize, getResponsivePublicImageSrcSet } from "../src/lib/responsive-images.ts";
import { GOOGLE_TAG_ID, createGoogleTagLoader } from "../src/lib/google-tag.mjs";

const root = new URL("../", import.meta.url);
const readSource = (relativePath) => readFile(new URL(relativePath, root), "utf8");

test("낮은 화면의 모바일 메뉴와 잘리지 않는 고대비 포커스를 유지한다", async () => {
  const styles = await readSource("src/styles/global.css");
  assert.match(styles, /--focus-ring: #075b74/);
  assert.match(styles, /\.site-nav \{[^}]*max-height: calc\(100dvh - 74px\)[^}]*overflow-y: auto[^}]*overscroll-behavior: contain/);
  assert.match(styles, /@media \(min-width: 1024px\)[\s\S]*\.site-nav \{ max-height: calc\(100dvh - 82px\); \}/);
  assert.match(styles, /\.faq-list summary:focus-visible \{ outline-offset: -4px; \}/);
  const focusRing = /:focus-visible \{ outline: (\d+)px solid [^;]+; outline-offset: (\d+)px; \}/u.exec(styles);
  const filterPadding = /\.content-filter \{[^}]*padding: (\d+)px (\d+)px (\d+)px;[^}]*overflow-x: auto/u.exec(styles);
  const paginationPadding = /\.content-pagination__pages \{[^}]*padding: (\d+)px;[^}]*overflow-x: auto/u.exec(styles);
  assert.ok(focusRing && filterPadding && paginationPadding);
  const requiredInset = Number(focusRing[1]) + Number(focusRing[2]);
  assert.ok(Number(filterPadding[1]) >= requiredInset);
  assert.ok(Number(filterPadding[2]) >= requiredInset);
  assert.ok(Number(filterPadding[3]) >= requiredInset);
  assert.ok(Number(paginationPadding[1]) >= requiredInset);
});

test("단지 목록·상세는 첫 화면 사진을 먼저 받고 전역 CSS를 HTML에 넣어 사진 표시를 늦추지 않는다", async () => {
  const [complexIndex, complexDetail] = await Promise.all([
    readSource("src/pages/complexes/index.astro"),
    readSource("src/pages/complexes/[slug].astro"),
  ]);
  for (const page of [complexIndex, complexDetail]) assert.match(page, /<BaseLayout[\s\S]*?inlineGlobalStyles[\s\S]*?>/u);
  assert.match(complexIndex, /loading=\{index === 0 \? "eager" : "lazy"\}/u, "목록 첫 사진만 바로 받고 나머지는 늦게 받음");
  assert.match(complexIndex, /fetchpriority=\{index === 0 \? "high" : "low"\}/u);
  assert.match(complexDetail, /loading="eager"\s+fetchpriority="high"/u, "상세 대표 사진은 바로·높은 우선순위로 받음");
});

test("홈은 최신 콘텐츠만 렌더하고 페이저는 정확한 상태와 활성 페이지 노출을 제공한다", async () => {
  const [home, layout, contentPager, listingPager] = await Promise.all([
    readSource("src/pages/index.astro"),
    readSource("src/layouts/BaseLayout.astro"),
    readSource("src/components/ExternalContentList.astro"),
    readSource("src/components/NaverListingPager.astro"),
  ]);
  // 2026-11-25 홈 블로그 칸: 최신 글 1건 크게 + 6건 줄 목록(9건 카드 → 7건).
  assert.match(home, /publishedBlogContents\.slice\(0, 7\)/);
  assert.match(home, /publishedYoutubeVideoContents\.slice\(0, 6\)/);
  assert.match(home, /items=\{homeBlogContents\}[^>]*paginate=\{false\}/);
  assert.match(home, /items=\{homeYoutubeContents\}[^>]*paginate=\{false\}/);
  assert.match(home, /<BaseLayout[\s\S]*inlineGlobalStyles/);
  assert.match(layout, /global\.css\?inline/);
  assert.match(layout, /inlineGlobalStyles[\s\S]*<style is:inline set:html=\{globalStyles\}/);
  assert.match(layout, /<link rel="stylesheet" href=\{globalStylesheet\}/);
  assert.match(contentPager, /hidden=\{!initiallyVisibleIds\.has\(item\.id\)\}/);
  assert.match(contentPager, /firstVisible[\s\S]*lastVisible[\s\S]*visibleCount/);
  assert.match(contentPager, /pageList\.scrollTo/);
  assert.match(contentPager, /const prefersReducedMotion = window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches/);
  assert.match(contentPager, /behavior: moveToGrid && !prefersReducedMotion \? "smooth" : "auto"/);
  assert.match(contentPager, /scrollIntoView\(\{ behavior: prefersReducedMotion \? "auto" : "smooth"/);
  assert.match(listingPager, /data-listing-status/);
  assert.match(listingPager, /매물 총 \$\{orderedItems\.length\}건/);
  assert.match(listingPager, /const prefersReducedMotion = window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches/);
  assert.match(listingPager, /behavior: moveToGrid && !prefersReducedMotion \? "smooth" : "auto"/);
  assert.match(listingPager, /scrollIntoView\(\{ behavior: prefersReducedMotion \? "auto" : "smooth"/);
  const styles = await readSource("src/styles/global.css");
  assert.match(styles, /\.content-pagination button\[hidden\] \{ display: none; \}/);
  assert.match(styles, /\.content-pagination\[hidden\] \{ display: none !important; \}/);
});

test("단지 상세의 매물 링크는 공개 매물 화면의 단지 필터와 연결된다", async () => {
  const [detail, properties, card] = await Promise.all([
    readSource("src/pages/complexes/[slug].astro"),
    readSource("src/pages/properties/index.astro"),
    readSource("src/components/NaverListingCard.astro"),
  ]);
  assert.match(detail, /\/properties\/\?complex=\$\{complex\.slug\}/);
  assert.doesNotMatch(detail, /\/properties\/\?area=/);
  assert.match(properties, /name="complex"/);
  assert.match(properties, /matchPublishedComplexByListingTitle/);
  assert.match(properties, /complexSlug=\{matchPublishedComplexByListingTitle\(listing\.title\)\?\.slug \?\? ""\}/);
  assert.match(properties, /buildListingExplorerSearchParams/);
  assert.match(card, /data-listing-title=\{listing\.title\}/);
  assert.match(card, /data-complex=\{complexSlug\}/);
});

test("반응형 지역 이미지, Astro 캐시 경로, 404 noindex와 sitemap 별칭을 제공한다", async () => {
  const [home, complexIndex, complexDetail, layout, compare, astroConfig, productionAssert, notFound, headers, redirects, favicon] = await Promise.all([
    readSource("src/pages/index.astro"),
    readSource("src/pages/complexes/index.astro"),
    readSource("src/pages/complexes/[slug].astro"),
    readSource("src/layouts/BaseLayout.astro"),
    readSource("src/pages/properties/compare/index.astro"),
    readSource("astro.config.mjs"),
    readSource("scripts/assert-production-build.mjs"),
    readSource("src/pages/404.astro"),
    readSource("public/_headers"),
    readSource("public/_redirects"),
    readFile(new URL("public/favicon.ico", root)),
  ]);
  assert.match(home, /srcset=\{getResponsivePublicImageSrcSet/);
  assert.match(complexIndex, /srcset=\{getResponsivePublicImageSrcSet/);
  assert.match(complexDetail, /srcset=\{getResponsivePublicImageSrcSet/);
  assert.match(headers, /\/_astro\/\*[\s\S]*max-age=31536000, immutable/);
  assert.match(headers, /\/deployment-marker\.json[\s\S]*Cache-Control: no-store, max-age=0/);
  assert.doesNotMatch(headers, /\/assets\/\*/);
  assert.equal(redirects.trim(), "/sitemap.xml /sitemap-index.xml 301");
  assert.match(layout, /canonicalPath \?\? Astro\.url\.pathname/);
  assert.match(layout, /noindexFollow \? "noindex,follow"/);
  assert.match(compare, /canonicalPath="\/properties\/"/);
  assert.match(astroConfig, /pathname !== "\/properties\/compare\/"/);
  assert.match(productionAssert, /properties\/compare\/index\.html/);
  assert.match(productionAssert, /name="robots" content="noindex,follow"/);
  assert.match(productionAssert, /sitemap에 검색 제외 비교 URL/);
  assert.match(layout, /href="\/favicon\.ico"/);
  assert.match(notFound, /<BaseLayout \{title\} \{description\} noindex>/);
  assert.equal(favicon.readUInt16LE(2), 1);
  assert.equal(favicon.readUInt16LE(4), 4);
  assert.equal(getResponsivePublicImageSrcSet("/images/content/office/admin-upload.webp"), undefined);

  for (const name of ["leaders-city-4-landscape", "leaders-city-5-entrance", "leaders-city-5-landscape"]) {
    const src = `/images/area/${name}.webp`;
    assert.equal(
      getResponsivePublicImageSrcSet(src),
      `/images/area/${name}-640.webp 640w, /images/area/${name}-1200.webp 1200w, ${src} 2000w`,
    );
    const [small, medium, original] = await Promise.all([
      stat(new URL(`public/images/area/${name}-640.webp`, root)),
      stat(new URL(`public/images/area/${name}-1200.webp`, root)),
      stat(new URL(`public/images/area/${name}.webp`, root)),
    ]);
    assert.ok(small.size < medium.size);
    assert.ok(medium.size < original.size);
  }
  assert.equal(
    getResponsivePublicImageSrcSet("/images/area/sinheung-sk-view.webp"),
    "/images/area/sinheung-sk-view-640.webp 640w, /images/area/sinheung-sk-view-1200.webp 1200w, /images/area/sinheung-sk-view.webp 2000w",
  );
});

test("홈 첫 화면 대표 사진·사무소 칸 간판 사진은 적어 둔 크기·작은 판 파일이 실제로 있다(2026-11-30 첫 화면 B안)", async () => {
  const portrait = "/images/office/representative-baek-jinok.webp";
  const storefront = "/images/office/office-storefront.webp";
  assert.deepEqual(getPublicImageSize(portrait), { width: 900, height: 900 });
  assert.deepEqual(getPublicImageSize(storefront), { width: 900, height: 1049 });
  // 모르는 사진(관리자가 올린 사진)은 예전처럼 2000×2000 자리, AVIF 판 없음
  assert.deepEqual(getPublicImageSize("/images/content/office/admin-upload.webp"), { width: 2000, height: 2000 });
  assert.equal(getPublicImageAvifSrcSet("/images/content/office/admin-upload.webp"), undefined);
  assert.equal(getPublicImageAvifSrcSet(storefront), undefined);
  const paths = [portrait, storefront].flatMap((src) => [getResponsivePublicImageSrcSet(src), getPublicImageAvifSrcSet(src)])
    .filter(Boolean)
    .flatMap((srcset) => srcset.split(", ").map((part) => part.split(" ")[0]));
  assert.equal(paths.length, 7);
  await Promise.all(paths.map((path) => stat(new URL(`public${path}`, root))));
});

test("CSP는 Cloudflare Web Analytics와 Google 태그 공식 도메인만 추가 허용한다", async () => {
  const [headers, privacy] = await Promise.all([
    readSource("public/_headers"),
    readSource("src/pages/privacy.astro"),
  ]);
  const csp = /Content-Security-Policy: ([^\r\n]+)/u.exec(headers)?.[1] ?? "";
  const directive = (name) => csp.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `));
  assert.equal(
    directive("script-src"),
    "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://www.googletagmanager.com https://www.googleadservices.com https://www.google.com",
  );
  assert.equal(
    directive("connect-src"),
    "connect-src 'self' https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com https://*.google.co.kr https://*.g.doubleclick.net https://pagead2.googlesyndication.com https://www.googleadservices.com https://ad.doubleclick.net",
  );
  assert.equal(
    directive("img-src"),
    "img-src 'self' data: https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com https://*.google.co.kr https://*.g.doubleclick.net https://www.googleadservices.com https://pagead2.googlesyndication.com",
  );
  assert.equal(directive("frame-src"), "frame-src https://www.youtube-nocookie.com https://www.googletagmanager.com");
  assert.equal(directive("frame-ancestors"), "frame-ancestors 'none'");
  assert.match(privacy, /Cloudflare Web Analytics/);
  assert.match(privacy, /쿠키나 브라우저 저장소를 사용하지 않고/);
  assert.match(privacy, /Google 애널리틱스와 Google 광고\(행태정보\)/);
  assert.match(privacy, /거부 방법/);
  assert.doesNotMatch(privacy, /분석 쿠키도 사용하지 않습니다/);
});

test("처리방침에 계약서 사본 AI 일정 뽑기의 Anthropic 국외 이전·AI 결과 30일 보관이 있다(사용자 승인 2026-11-24 09:23 '이대로 올림', 받는 곳은 2026-12-09 Claude API로 바꿈, 카드 배경 그림 OpenAI 문단은 같은 날 사용자 결정 '배경 그림 문단은 남겨')", async () => {
  const privacy = await readSource("src/pages/privacy.astro");
  assert.match(privacy, /중개 업무\(상담 기록, 계약 일정·안내·상담 약속과 할 일 관리, 계약서 사본에서 일정 뽑기, 매출장부 정리, 현장·서류 사진 보관\)/u);
  assert.match(privacy, /<p>AI가 뽑은 일정 결과\(뽑은 값과 근거 글\): 거래에 넣거나 취소한 뒤, 또는 손대지 않은 채 30일이 지나면 지웁니다\./u);
  assert.match(privacy, /<p>이전받는 자: Anthropic, PBC\(미국\), 연락처: dpo@anthropic\.com<\/p>/u);
  assert.match(privacy, /AI 학습에 쓰지 않고, 받은 날부터 30일 안에 지웁니다\. 다만 이용 정책 위반으로 표시된 자료는 최대 2년 보관할 수 있고/u);
  assert.match(privacy, /사무소가 주민등록번호를 가렸다고 확인한 사본만 보냅니다\./u);
  // 8항 안(9항 앞)에 있어야 국외 이전 항목으로 읽힌다.
  const eighth = privacy.slice(privacy.indexOf("<h2>8. 처리 위탁과 국외 이전</h2>"), privacy.indexOf("<h2>9. "));
  assert.match(eighth, /Anthropic, PBC/u);
  // 계약서 문단(Anthropic)과 그 뒤 카드 배경 그림 문단(OpenAI)을 나눠 본다.
  const imageStart = eighth.indexOf("<p>글 초안 카드의 배경 그림을 만들기 위해");
  assert.ok(imageStart > eighth.indexOf("Anthropic, PBC"), "배경 그림 문단은 계약서 Anthropic 문단 뒤");
  assert.doesNotMatch(eighth.slice(0, imageStart), /OpenAI/u);
  const image = eighth.slice(imageStart);
  assert.match(image, /사무소가 'AI 그림 3장 만들기'를 누르면 사무소가 쓴 장면 설명\(200자까지\)과 그림체를 OpenAI에 보냅니다\./u);
  assert.match(image, /설명에 사람 이름을 적으면 함께 전송될 수 있습니다\./u);
  assert.match(image, /<p>이전받는 자: OpenAI OpCo, LLC\(미국\), 연락처: dpo@openai\.com<\/p>/u);
  assert.match(image, /AI 학습에 쓰지 않고 처리 뒤 따로 저장하지 않습니다\. 다만 남용 감시를 위해 최대 30일/u);
  assert.doesNotMatch(image, /Anthropic/u);
});

test("처리방침에 직접 넣은 일정(거래 없는 일정)의 처리 정보·1년 자동 삭제·캘린더 이전 항목이 있다(6·7·8항 사용자 승인 2026-11-26 09:18·09:30)", async () => {
  const privacy = await readSource("src/pages/privacy.astro");
  const section = (number) => privacy.slice(privacy.indexOf(`<h2>${number}. `), privacy.indexOf(`<h2>${number + 1}. `));
  // 글자 그대로 본다(정규식 특수 문자를 피하려고 includes). 6·7·8항마다 그 항 안(다음 항 앞)에 있어야 한다.
  const has = (text, part, name) => assert.ok(text.includes(part), name);
  has(section(6), "<p>일정: 사무소가 직접 넣은 일정(안내·상담·일상·비과세·임대차 종료 등)의 제목, 날짜와 시각, 반복 규칙. 일정 제목에는 손님 이름이 함께 적힐 수 있습니다.</p>", "6항 일정 문단");
  has(section(7), "<p>직접 넣은 일정: 일정 날짜가 지난 지 1년이 지나면 하루 안에 자동으로 영구 삭제합니다. 반복 일정은 반복이 끝나는 날을 기준으로 하며, 끝나는 날을 정하지 않은 반복 일정은 사무소가 삭제할 때까지 보관합니다.", "7항 1년 자동 삭제");
  const eighth = section(8);
  has(eighth, "<p>계약 일정과 사무소가 직접 넣은 일정의 알림을 위해 사무소 대표와 직원의 휴대폰 캘린더", "8항 첫 문장");
  has(eighth, "이전 항목: 일정 종류(계약·중도금·잔금·안내·상담 등), 거래 제목, 할 일 제목, 직접 넣은 일정 제목, 일정 날짜와 시각.", "8항 이전 항목");
  has(eighth, "이용 목적과 보유기간: 계약 일정과 직접 넣은 일정의 알림.", "8항 이용 목적");
  has(eighth, "그 손님의 거래 제목, 할 일 제목, 일정 제목에 손님을 알아볼 수 있는 내용을 적지 않습니다.", "8항 거부");
});

test("처리방침에 할 일의 손님 연결과 그 할 일을 손님과 함께 삭제하는 기준이 있다(중개날개 대조표 6위, 사용자 결정 2026-11-30 11:28:46 '할 일에 손님 칸 더함')", async () => {
  const privacy = await readSource("src/pages/privacy.astro");
  const section = (number) => privacy.slice(privacy.indexOf(`<h2>${number}. `), privacy.indexOf(`<h2>${number + 1}. `));
  const has = (text, part, name) => assert.ok(text.includes(part), name);
  has(section(6), "<p>할 일: 할 일 제목과 날짜, 연결한 거래나 손님. 할 일 제목에는 손님 이름이 함께 적힐 수 있습니다.</p>", "6항 할 일 문단");
  has(section(7), "<p>할 일: 거래나 손님에 연결한 할 일은 그 거래나 손님을 삭제할 때 함께 삭제합니다. 거래와 손님 어디에도 연결하지 않은 할 일은 사무소가 삭제할 때까지 보관하며, 손님 이름이 적힌 할 일은 위 손님 기록과 같은 기준으로 검토해 삭제합니다.</p>", "7항 할 일 삭제 기준");
  assert.ok(!privacy.includes("<p>할 일: 할 일 제목과 날짜, 연결한 거래. "), "옛 6항 문장이 남지 않음");
});

test("처리방침에 업무 메모에 붙이는 사진과 그 사진을 메모와 함께 지우는 기준이 있다(중개날개 대조표 11위, 사용자 답 2026-11-30 11:37:06 '11·13 추천대로')", async () => {
  const privacy = await readSource("src/pages/privacy.astro");
  const section = (number) => privacy.slice(privacy.indexOf(`<h2>${number}. `), privacy.indexOf(`<h2>${number + 1}. `));
  const has = (text, part, name) => assert.ok(text.includes(part), name);
  has(section(6), "<p>사진: 사무소가 손님 기록이나 업무 메모에 올린 현장 사진(집을 보러 가서 찍은 매물 사진 포함)과 서류 사진(주민등록번호를 가린 계약서 사본 포함). 사진에 찍힌 사람, 계약 상대방이나 그 집에 사는 분의 정보가 함께 담길 수 있으며, 신분증이나 주민등록번호가 보이는 사진은 올리지 않습니다.", "6항 사진 문단");
  has(section(7), "메모에 붙인 사진은 그 메모와 함께 보관하고, 메모를 지우면 함께 지웁니다(손님 기록과 이은 메모는 손님 기록을 지울 때도 함께 지웁니다. 다른 손님과 함께한 거래에 걸린 메모와 사진은 그 거래에 남깁니다). 손님께서 삭제를 요청하시면", "7항 손님 기록 문단의 메모 사진 문장(함께한 거래 예외 포함)");
  assert.ok(!privacy.includes("사무소가 손님 기록에 올린 현장 사진과 서류 사진"), "옛 6항 사진 문장이 남지 않음");
});

test("처리방침에 집 내놓기 접수에서 받는 항목·보관 기준·국외 이전과 Turnstile 확인이 있다(ADR-013, 사용자 답 2026-12-01 17:16:35 '개정일 12월 1일, PR 하나')", async () => {
  const privacy = await readSource("src/pages/privacy.astro");
  const section = (number) => privacy.slice(privacy.indexOf(`<h2>${number}. `), privacy.indexOf(`<h2>${number + 1}. `));
  const has = (text, part, name) => assert.ok(text.includes(part), name);
  has(privacy, "다만 '집 내놓기 접수' 화면에 적어 보내신 내용은 사무소 업무 도구에 저장하며 1항에서 안내합니다.", "머리말");
  has(section(1), "<p>집 내놓기 접수(동의 없이 처리하는 정보):", "1항 접수 문단");
  has(section(1), "Turnstile 확인을 거치며, 이때 접속 IP와 브라우저 정보가 Cloudflare로 전송됩니다(사무소는 저장하지 않음).", "1항 Turnstile");
  has(section(6), "<p>집 내놓기 접수: 1항의 접수 내용. 사무소가 연락한 뒤 손님 기록으로 옮기면 위 손님 기록과 같이 처리합니다.</p>", "6항 접수");
  has(section(7), "그렇지 않아도 접수한 날부터 90일이 지나면 하루 안에 휴지통으로 옮기고, 휴지통에서 7일 뒤 영구 삭제합니다.", "7항 90일");
  has(section(8), "이전 항목: 1항의 집 내놓기 접수 내용과 6항의 정보", "8항 이전 항목");
  // 개정일 줄은 그 뒤 개정(2026-12-09 계약서 AI 받는 곳을 Anthropic으로, 카드 배경 그림 OpenAI 문단)이 덮어쓴다.
  has(privacy, "최근 개정일: 2026년 12월 9일 (계약서 사본 AI 일정 뽑기의 국외 이전 받는 곳을 OpenAI에서 Anthropic으로 바꾸고, 카드 배경 그림의 OpenAI 전송을 적음)", "개정일");
});

test("Google 태그는 공개 레이아웃의 Production 빌드와 운영 도메인에서만 실행된다", async () => {
  const [baseLayout, adminLayout] = await Promise.all([
    readSource("src/layouts/BaseLayout.astro"),
    readSource("src/layouts/AdminLayout.astro"),
  ]);
  assert.equal(GOOGLE_TAG_ID, "G-DFMC9Y1MG2");
  assert.match(baseLayout, /allowIndexing && Astro\.site \? createGoogleTagLoader\(GOOGLE_TAG_ID, new URL\(Astro\.site\)\.hostname\)/);
  assert.match(baseLayout, /<script is:inline set:html=\{googleTagLoader\} \/>/);
  assert.doesNotMatch(adminLayout, /google-tag|googletagmanager|gtag/i);
  assert.throws(() => createGoogleTagLoader("GTM-ABC123", "leaderscityhappy.com"));
  assert.throws(() => createGoogleTagLoader(GOOGLE_TAG_ID, "leaderscityhappy.com\";alert(1);//"));

  const run = (hostname) => {
    const appended = [];
    const context = {
      location: { hostname },
      window: {},
      document: { createElement: () => ({}), head: { appendChild: (element) => appended.push(element) } },
      Date,
      encodeURIComponent,
    };
    vm.runInNewContext(createGoogleTagLoader(GOOGLE_TAG_ID, "leaderscityhappy.com"), context);
    return { appended, dataLayer: context.window.dataLayer };
  };
  for (const hostname of ["localhost", "127.0.0.1", "fix-cloudflare-web-analytics.real-estate-website-dnv.pages.dev", "www.leaderscityhappy.com"]) {
    const result = run(hostname);
    assert.equal(result.appended.length, 0, hostname);
    assert.equal(result.dataLayer, undefined, hostname);
  }
  const production = run("leaderscityhappy.com");
  assert.equal(production.appended.length, 1);
  assert.equal(production.appended[0].async, true);
  assert.equal(production.appended[0].src, "https://www.googletagmanager.com/gtag/js?id=G-DFMC9Y1MG2");
  assert.equal(production.dataLayer.length, 2);
  assert.equal(production.dataLayer[1][0], "config");
  assert.equal(production.dataLayer[1][1], "G-DFMC9Y1MG2");
});

// 집 내놓기 접수(/sell/, 설계서 23.12절): Turnstile 때문에 /sell/에만 CSP를 따로 둔다. 전역 값을 손으로 다시 적은 것이라,
// 나중에 전역 /* CSP만 고치면 /sell/만 옛 값으로 남는다. 그렇게 어긋나면 이 시험이 떨어진다(2026-12-01 대장 요청).
test("/sell/ CSP는 전역 /* CSP에서 script-src·frame-src에 https://challenges.cloudflare.com만 더한 것이다", async () => {
  const headers = await readSource("public/_headers");
  const blocks = new Map();
  let current = null;
  for (const line of headers.split(/\r?\n/u)) {
    if (line.startsWith("#") || line.trim() === "") continue;
    if (!/^\s/u.test(line)) {
      current = line.trim();
      blocks.set(current, []);
    } else if (current) blocks.get(current).push(line.trim());
  }
  const cspOf = (lines) => lines.filter((line) => line.startsWith("Content-Security-Policy: ")).map((line) => line.slice("Content-Security-Policy: ".length));
  const directives = (csp) => csp.split(";").map((part) => part.trim()).filter(Boolean).map((part) => [part.split(" ")[0], part]);
  const globalCsps = cspOf(blocks.get("/*") ?? []);
  assert.equal(globalCsps.length, 1, "전역 CSP 한 줄");
  const sell = blocks.get("/sell/");
  assert.ok(sell, "/sell/ 규칙");
  // 전역 CSP를 먼저 떼야 응답에 CSP가 두 줄 붙지 않는다(두 줄이면 브라우저가 둘 다 적용해 Turnstile이 막힘).
  assert.deepEqual(sell.map((line) => line.split(":")[0]), ["! Content-Security-Policy", "Content-Security-Policy"], "/sell/ 규칙은 떼기 한 줄 + CSP 한 줄뿐");
  assert.deepEqual([...blocks.keys()].filter((key) => key.includes("sell")), ["/sell/"], "/sell/* 같은 겹치는 규칙 없음");
  const before = directives(globalCsps[0]);
  const after = directives(cspOf(sell)[0]);
  const added = " https://challenges.cloudflare.com";
  const expected = before.map(([name, value]) => [name, name === "script-src" || name === "frame-src" ? value + added : value]);
  assert.deepEqual(after, expected, "지시문 순서·종류·값이 전역과 같고 두 곳에만 challenges가 더해짐");
});
