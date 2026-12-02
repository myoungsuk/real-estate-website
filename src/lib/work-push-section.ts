// 접수함 화면의 '이 휴대폰에 알림 받기' 칸(설계서 23장 푸시 절, 2026-12-02 사용자 선택: 갤럭시·고정 글·새 접수만).
// - 서버 요청은 work-push-client.ts 한 곳. 서비스 워커는 /admin/push-sw.js('/admin/' 범위)이고 fetch를 가로채지 않는다.
// - 공개 키는 서버 응답(publicKey)만 쓴다. null이면 '준비 중'만 보이고 단추를 그리지 않는다.
// - 구독 주소는 서버로만 보내고 브라우저 저장소·화면 주소·화면 글에 넣지 않는다.
// - 이 휴대폰이 받는 중이면 화면을 열 때 주소를 한 번 더 보낸다(서버가 목록에서 지웠으면 다시 넣음, 있으면 아무것도 안 바뀜).
import { WorkApiError } from "./work-customers-client";
import { setStatus } from "./work-customers-dom";
import { addPushDevice, readPushState, removePushDevice, sendTestPush, type PushState } from "./work-push-client";

const SW_URL = "/admin/push-sw.js";
const SW_SCOPE = "/admin/";

function keyBytes(base64url: string) {
  const text = atob(base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "="));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

function sameKey(subscription: PushSubscription, key: Uint8Array) {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true; // 알 수 없으면 그대로 둔다(보내기에 실패하면 서버가 지움)
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((value, index) => value === key[index]);
}

const supported = () => typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// 한 번 막은 알림은 단추를 다시 눌러도 크롬이 묻지 않으므로 푸는 길을 적는다.
// 홈 화면 앱(주소창 없음)의 길은 실기기 확인 전이라 단정하지 않고 '~해 보세요'로 적는다.
function blockedText() {
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches;
  return standalone
    ? "이 휴대폰은 알림이 막혀 있어 단추를 다시 눌러도 묻지 않습니다. 크롬 앱 메뉴(⋮) → '설정' → '사이트 설정' → '알림'에서 이 사이트를 허용해 보세요. 그래도 안 되면 홈 화면 아이콘을 길게 눌러 '앱 정보' → '알림'을 확인해 보세요."
    : "이 휴대폰은 알림이 막혀 있어 단추를 다시 눌러도 묻지 않습니다. 크롬 주소창 왼쪽 표시 → '권한' → '알림'을 허용한 뒤 다시 누르세요.";
}

export function setupPushSection(root: HTMLElement, fallbackErrorText: (error: unknown) => string) {
  const pick = <T extends HTMLElement = HTMLElement>(selector: string) => {
    const node = root.querySelector<T>(selector);
    if (!node) throw new Error(`push section: ${selector}`);
    return node;
  };
  const stateLine = pick("[data-sia-push-state]");
  const onButton = pick<HTMLButtonElement>("[data-sia-push-on]");
  const offButton = pick<HTMLButtonElement>("[data-sia-push-off]");
  const testButton = pick<HTMLButtonElement>("[data-sia-push-test]");
  const status = pick("[data-sia-push-status]");

  let server: PushState | null = null;
  let mine = false;
  let busy = false;
  let loadFailed = false;

  const errorText = (error: unknown) =>
    error instanceof WorkApiError && error.code?.startsWith("PUSH_") ? error.message : fallbackErrorText(error);

  function render() {
    const ready = Boolean(server?.enabled && server.publicKey);
    const blocked = supported() && Notification.permission === "denied";
    root.hidden = false;
    if (!supported()) stateLine.textContent = "이 브라우저는 알림을 받지 못합니다. 갤럭시는 크롬에서 이 화면을 여세요.";
    else if (!server) stateLine.textContent = loadFailed ? "알림 상태를 불러오지 못했습니다. '다시 불러오기'를 눌러 주세요." : "알림 상태를 불러오고 있습니다…";
    else if (!ready) stateLine.textContent = "휴대폰 알림은 아직 준비 중입니다.";
    else if (mine) stateLine.textContent = `이 휴대폰: 받는 중 · 알림 받는 기기 ${server.count}대`;
    else if (blocked) stateLine.textContent = blockedText();
    else stateLine.textContent = `이 휴대폰: 받지 않음 · 알림 받는 기기 ${server.count}대`;
    onButton.hidden = !supported() || !ready || mine;
    offButton.hidden = !supported() || !ready || !mine;
    testButton.hidden = !ready || (server?.count ?? 0) === 0;
    for (const button of [onButton, offButton, testButton]) button.disabled = busy;
  }

  async function currentSubscription() {
    const registration = await navigator.serviceWorker.getRegistration(SW_SCOPE);
    return registration ? registration.pushManager.getSubscription() : null;
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    busy = true;
    render();
    try {
      await task();
    } catch (error) {
      setStatus(status, errorText(error), "error");
    } finally {
      busy = false;
      render();
    }
  }

  onButton.addEventListener("click", () =>
    void run(async () => {
      if (!server?.publicKey) return;
      setStatus(status, "알림 허용을 묻고 있습니다…", "saving");
      // 권한 묻기는 누른 그 자리에서 해야 크롬이 창을 띄운다.
      const permission = await Notification.requestPermission();
      if (permission === "denied") {
        // 막힌 상태의 푸는 길은 위 상태 줄(blockedText)에 보인다.
        setStatus(status, "알림이 막혀 있어 켜지 못했습니다. 위 안내대로 알림을 허용한 뒤 다시 누르세요.", "error");
        return;
      }
      if (permission !== "granted") {
        setStatus(status, "알림 허용 창에서 '허용'을 고르지 않아 켜지 못했습니다. 다시 눌러 '허용'을 고르세요.", "error");
        return;
      }
      await navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE });
      const registration = await navigator.serviceWorker.ready;
      const key = keyBytes(server.publicKey);
      let subscription = await registration.pushManager.getSubscription();
      if (subscription && !sameKey(subscription, key)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      try {
        const saved = await addPushDevice(subscription.endpoint);
        server = { ...server, count: saved.count };
      } catch (error) {
        // 서버에 못 넣었으면 이 휴대폰 구독도 풀어 '받는 중'으로 잘못 보이지 않게 한다.
        await subscription.unsubscribe().catch(() => undefined);
        throw error;
      }
      mine = true;
      setStatus(status, "켰습니다. '시험 알림 보내기'로 휴대폰에 뜨는지 확인하세요.", "success");
    }),
  );

  offButton.addEventListener("click", () =>
    void run(async () => {
      setStatus(status, "끄고 있습니다…", "saving");
      const subscription = await currentSubscription();
      mine = false;
      if (!subscription) {
        setStatus(status, "이 휴대폰은 알림을 받지 않습니다.", "success");
        return;
      }
      const endpoint = subscription.endpoint;
      await subscription.unsubscribe();
      try {
        const saved = await removePushDevice(endpoint);
        if (server) server = { ...server, count: saved.count };
        setStatus(status, "이 휴대폰 알림을 껐습니다.", "success");
      } catch {
        // 이 휴대폰은 이미 풀었으므로 다음 보내기 때 서버 목록에서 저절로 빠진다(404·410).
        setStatus(status, "이 휴대폰 알림을 껐습니다. 서버 목록은 다음 알림 때 저절로 정리됩니다.", "success");
      }
    }),
  );

  testButton.addEventListener("click", () =>
    void run(async () => {
      setStatus(status, "시험 알림을 보내고 있습니다…", "saving");
      const result = await sendTestPush();
      if (server) server = { ...server, count: result.count };
      const parts = [`${result.sent}대에 보냈습니다.`];
      if (result.removed > 0) parts.push(`쓰지 않는 기기 ${result.removed}대는 목록에서 뺐습니다.`);
      if (result.failed > 0) parts.push(`${result.failed}대는 보내지 못했습니다.`);
      if (result.sent > 0) parts.push("1분 안에 휴대폰에 뜨지 않으면 휴대폰 설정 → 애플리케이션 → Chrome → 알림을 확인하세요.");
      setStatus(status, parts.join(" "), result.failed > 0 || result.sent === 0 ? "error" : "success");
      if (mine && !(await currentSubscription())) mine = false;
    }),
  );

  async function load() {
    loadFailed = false;
    render();
    try {
      server = await readPushState();
      if (supported() && server.enabled && server.publicKey) {
        const subscription = await currentSubscription();
        if (subscription && sameKey(subscription, keyBytes(server.publicKey)) && Notification.permission === "granted") {
          const saved = await addPushDevice(subscription.endpoint);
          server = { ...server, count: saved.count };
          mine = true;
        }
      }
    } catch (error) {
      loadFailed = server === null;
      setStatus(status, errorText(error), "error");
    }
    render();
  }

  return { load };
}
