import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// 공개 '집 내놓기 접수'(/sell/, 설계서 23장 PR ②)의 공개 전환 전 경계와 /sell/ 경로 CSP(23.12절)를 원본으로 본다.
const root = new URL("../", import.meta.url);
const readSource = (path) => readFile(new URL(path, root), "utf8");

// /sell/ CSP 대조 시험은 _headers 시험이 모인 tests/frontend-hardening.test.mjs에 있다.

test("/sell/은 공개 전환(PR ⑤) 전: noindex,follow·구글 태그 끔·sitemap 밖·머리 메뉴 고리 없음, 접수 API는 robots에서 막음", async () => {
  const [page, layout, config, robots, site, assertBuild] = await Promise.all([
    readSource("src/pages/sell.astro"),
    readSource("src/layouts/BaseLayout.astro"),
    readSource("astro.config.mjs"),
    readSource("src/pages/robots.txt.ts"),
    readSource("src/lib/site.ts"),
    readSource("scripts/assert-production-build.mjs"),
  ]);
  assert.match(page, /<BaseLayout \{title\} \{description\} noindexFollow googleTag=\{false\}/u);
  assert.match(layout, /googleTag = true,/u, "다른 공개 화면은 지금처럼 구글 태그를 실음");
  assert.match(layout, /const googleTagLoader = googleTag && allowIndexing && Astro\.site \?/u);
  assert.match(config, /pathname !== "\/sell\/"/u);
  assert.match(robots, /Disallow: \/api\/intake\//u);
  // 포스터 주소(/sell/?p=)는 막지 않는다: 막으면 로봇이 noindex·canonical을 읽지 못해 주소만 색인될 수 있다.
  assert.doesNotMatch(robots, /Disallow: \/sell/u);
  assert.doesNotMatch(site, /\/sell\//u, "머리 메뉴 고리는 PR ⑤에서");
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
