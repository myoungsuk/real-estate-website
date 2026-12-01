import { handleAdminApi } from "./admin-api.mjs";
import { handleScheduled } from "./work-scheduled.mjs";
import { handleCalendarFeedRequest, isCalendarFeedPath } from "./work-calendar-feeds.mjs";
import { handleIntakeRequest, isIntakePath } from "./work-intake-public.mjs";

export function isAdminApiPath(pathname) {
  return pathname === "/api/admin" || pathname.startsWith("/api/admin/");
}

export async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  if (isAdminApiPath(url.pathname)) {
    return handleAdminApi(request, env);
  }
  // 캘린더 구독 주소(단계 3, Access 밖). wrangler.jsonc run_worker_first의 "/api/calendar/*"로만 여기에 온다.
  if (isCalendarFeedPath(url.pathname)) {
    return handleCalendarFeedRequest(request, env);
  }
  // 집 내놓기 공개 접수 API(설계서 23.6절, Access 밖). wrangler.jsonc run_worker_first의 "/api/intake/*"로만 여기에 온다.
  if (isIntakePath(url.pathname)) {
    return handleIntakeRequest(request, env, ctx);
  }

  if (!env?.ASSETS || typeof env.ASSETS.fetch !== "function") {
    return new Response("Static asset binding is unavailable.", { status: 503 });
  }
  return env.ASSETS.fetch(request);
}

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
  // Worker Cron(wrangler.jsonc triggers). 예외는 handleScheduled()가 모두 잡는다.
  scheduled(controller, env, ctx) {
    return handleScheduled(controller, env, ctx);
  },
};
