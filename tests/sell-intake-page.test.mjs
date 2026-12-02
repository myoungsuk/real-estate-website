import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// 공개 '집 내놓기 접수'(/sell/, 설계서 23장 PR ②)의 공개 경계(PR ⑤ 공개 전환 뒤)와 /sell/ 경로 CSP(23.12절)를 원본으로 본다.
const root = new URL("../", import.meta.url);
const readSource = (path) => readFile(new URL(path, root), "utf8");

// /sell/ CSP 대조 시험은 _headers 시험이 모인 tests/frontend-hardening.test.mjs에 있다.

test("/sell/은 공개 전환(PR ⑤) 뒤: 색인 허용·구글 태그 끔·sitemap·llms.txt·머리 메뉴 알약·홈 띠, 접수 API는 robots에서 막음", async () => {
  const [page, layout, config, robots, site, assertBuild, header, home, llms] = await Promise.all([
    readSource("src/pages/sell.astro"),
    readSource("src/layouts/BaseLayout.astro"),
    readSource("astro.config.mjs"),
    readSource("src/pages/robots.txt.ts"),
    readSource("src/lib/site.ts"),
    readSource("scripts/assert-production-build.mjs"),
    readSource("src/components/SiteHeader.astro"),
    readSource("src/pages/index.astro"),
    readSource("src/pages/llms.txt.ts"),
  ]);
  assert.match(page, /<BaseLayout \{title\} \{description\} googleTag=\{false\}/u);
  assert.doesNotMatch(page, /noindex/u, "공개 전환 뒤에는 색인을 막지 않음");
  assert.match(layout, /googleTag = true,/u, "다른 공개 화면은 지금처럼 구글 태그를 실음");
  assert.match(layout, /const googleTagLoader = googleTag && allowIndexing && Astro\.site \?/u);
  assert.doesNotMatch(config, /\/sell\//u, "sitemap에서 빼지 않음");
  assert.match(robots, /Disallow: \/api\/intake\//u);
  // 포스터 주소(/sell/?p=)는 막지 않는다: 막으면 로봇이 canonical(/sell/)을 읽지 못해 포스터 주소만 색인될 수 있다.
  assert.doesNotMatch(robots, /Disallow: \/sell/u);
  assert.match(site, /href: "\/properties\/", label: "매물" \},\r?\n  \{ href: "\/sell\/", label: "집 내놓기", highlight: true \}/u, "머리 메뉴는 매물 바로 뒤");
  assert.match(header, /class=\{item\.highlight \? "nav-highlight" : undefined\}/u);
  assert.match(
    home,
    /id="home-find-heading"[\s\S]*<a class="home-sell__go" href="\/sell\/">집 내놓기 접수<\/a>\s*<a href=\{phoneHref\}>전화로 내놓기<\/a>[\s\S]*id="area-guide-heading"/u,
    "홈 띠는 조건으로 찾기와 단지 구역 사이",
  );
  assert.match(
    home,
    /<a class="hw__all" href="\/properties\/">[\s\S]*?<a class="hw__sell" href="\/sell\/">\s*<span class="hw__sell-main">집 내놓기 접수하기 <span aria-hidden="true">→<\/span><\/span>\s*<span class="hw__sell-note">집주인이신가요\? 여기서 바로 접수하시면 대표가 직접 전화드립니다<\/span>\s*<\/a>[\s\S]*?<a class="hw__naver"[\s\S]*id="home-find-heading"/u,
    "매물 바로 아래 줄: 현재 매물 보기 다음, 네이버 지도 앞",
  );
  assert.match(llms, /\[집 내놓기 접수\]\(\$\{absolute\("\/sell\/"\)\}\)/u);
  assert.match(assertBuild, /path === "sell\/index\.html"/u);
});

test("/sell/ 화면은 서버 요청을 sell-intake-client.ts 한 곳에서만 하고, 넣은 값을 브라우저 저장소에 넣지 않는다", async () => {
  const [page, client, turnstile] = await Promise.all([
    readSource("src/pages/sell.astro"),
    readSource("src/lib/sell-intake-client.ts"),
    readSource("src/lib/sell-turnstile.ts"),
  ]);
  assert.doesNotMatch(page, /\bfetch\(/u);
  assert.match(client, /const base = "\/api\/intake\/";/u);
  assert.match(client, /credentials: "omit"/u);
  for (const source of [page, client, turnstile]) assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|document\.cookie/u);
  assert.match(turnstile, /action: "intake"/u, "서버가 action intake를 확인함(23.6절 7번)");
  assert.match(turnstile, /^const SCRIPT_URL = "https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js\?render=explicit";$/mu);
  // 사람이 보지 않는 칸 website(23.6절 3번)
  assert.match(page, /name="website" type="text" tabindex="-1" autocomplete="off"/u);
});
