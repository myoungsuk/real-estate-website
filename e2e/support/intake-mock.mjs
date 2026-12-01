// 집 내놓기 접수(설계서 23장)의 가짜 공개 접수 API와 가짜 사람 확인(Turnstile).
// 공개 화면 시험(e2e/public-sell.spec.mjs)이 쓴다. 실제 Worker·D1·Cloudflare는 부르지 않는다.

export const POSTER_DOOR = "k7m2q9xh4d"; // 유리문 포스터(단지 없음)
export const POSTER_4BLOCK = "c2v6nt9pkw"; // 4블록 엘리베이터 포스터
export const POSTER_5BLOCK = "r4w8xa3nfe"; // 5블록 엘리베이터 포스터
export const POSTER_OFF = "m9d3hs7uyb"; // 꺼 둔 포스터(404)
export const SITE_KEY = "1x00000000000000000000AA"; // Cloudflare 공개 시험 키 모양(가짜)

const json = (status, body) => ({ status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
const failure = (status, code, fields) => json(status, { ok: false, error: { code, message: "시험 오류", ...(fields ? { fields } : {}) } });

// 가짜 Turnstile: render 하면 곧바로 표를 준다. reset 하면 새 표를 준다(한 번만 쓰는 표 흉내).
const FAKE_TURNSTILE = `
  (() => {
    let n = 0;
    const widgets = new Map();
    window.__turnstileRenders = 0;
    window.turnstile = {
      render(container, options) {
        const id = "w" + (++n);
        window.__turnstileRenders += 1;
        window.__turnstileOptions = { sitekey: options.sitekey, action: options.action };
        const box = document.createElement("div");
        box.setAttribute("data-fake-turnstile", "");
        box.style.cssText = "width:300px;height:65px;border:1px solid #ccc;display:flex;align-items:center;padding:0 12px;box-sizing:border-box";
        box.textContent = "가짜 사람 확인";
        container.append(box);
        widgets.set(id, options);
        setTimeout(() => options.callback("fake-token-" + n), 0);
        return id;
      },
      reset(id) {
        const options = widgets.get(id);
        if (options) setTimeout(() => options.callback("fake-token-" + (++n)), 0);
      },
    };
  })();
`;

export async function setupSell(page, { width = 390, codes = {}, post = () => null, turnstile = "ok" } = {}) {
  await page.setViewportSize({ width, height: 900 });
  const calls = { gets: [], posts: [] };
  const live = {
    site: { complexSlug: null },
    [POSTER_DOOR]: { complexSlug: null },
    [POSTER_4BLOCK]: { complexSlug: "leaders-city-4" },
    [POSTER_5BLOCK]: { complexSlug: "leaders-city-5" },
    ...codes,
  };
  await page.route("https://challenges.cloudflare.com/**", (route) => {
    if (turnstile === "fail") return route.abort();
    return route.fulfill({ status: 200, contentType: "text/javascript", body: FAKE_TURNSTILE });
  });
  await page.route("**/api/intake/**", (route) => {
    const request = route.request();
    const code = decodeURIComponent(new URL(request.url()).pathname.replace(/^.*\/api\/intake\//u, ""));
    if (request.method() === "GET") {
      calls.gets.push(code);
      const poster = live[code];
      if (!poster) return route.fulfill(failure(404, "NOT_FOUND"));
      if (poster === "error") return route.fulfill(failure(503, "INTAKE_UNAVAILABLE"));
      return route.fulfill(json(200, { ok: true, siteKey: SITE_KEY, complexSlug: poster.complexSlug }));
    }
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      calls.posts.push({ code, body, contentType: request.headers()["content-type"] });
      const custom = post(body, calls.posts.length);
      if (custom) return route.fulfill(custom);
      if (!live[code]) return route.fulfill(failure(404, "NOT_FOUND"));
      return route.fulfill(json(201, { ok: true }));
    }
    return route.fulfill({ status: 405, headers: { Allow: "GET, POST" }, body: "" });
  });
  return calls;
}

export const responses = { json, failure };
