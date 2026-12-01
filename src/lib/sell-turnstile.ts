// 공개 '집 내놓기' 화면의 사람 확인(Cloudflare Turnstile, 설계서 23.6절 7번).
// 접수 주소가 살아 있을 때만 스크립트를 부른다(죽은 주소·켜기 전에는 외부 요청 없음).
// 표(token)는 화면 메모리에만 두고, 5분 안·한 번만 쓸 수 있어 보낸 뒤에는 늘 새로 받는다.

type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string;
  reset: (widgetId?: string) => void;
  remove?: (widgetId?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const LOAD_TIMEOUT_MS = 15_000;
let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (loading) return loading;
  loading = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    const timer = window.setTimeout(() => reject(new Error("TURNSTILE_TIMEOUT")), LOAD_TIMEOUT_MS);
    script.addEventListener("load", () => {
      window.clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error("TURNSTILE_MISSING"));
    });
    script.addEventListener("error", () => {
      window.clearTimeout(timer);
      reject(new Error("TURNSTILE_LOAD_FAILED"));
    });
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

export type TurnstileHandle = {
  token: () => string;
  reset: () => void;
};

export async function mountTurnstile(
  container: HTMLElement,
  siteKey: string,
  { onChange }: { onChange: (state: "ready" | "expired" | "error") => void },
): Promise<TurnstileHandle> {
  const api = await loadTurnstile();
  let token = "";
  const widgetId = api.render(container, {
    sitekey: siteKey,
    action: "intake",
    language: "ko",
    theme: "light",
    callback: (value: string) => {
      token = value;
      onChange("ready");
    },
    "expired-callback": () => {
      token = "";
      onChange("expired");
    },
    "error-callback": () => {
      token = "";
      onChange("error");
    },
  });
  return {
    token: () => token,
    reset: () => {
      token = "";
      api.reset(widgetId);
    },
  };
}
