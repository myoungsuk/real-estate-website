// 관리자 휴대폰 알림(설계서 23장 푸시 절). 접수함 화면이 '/admin/' 범위로 등록한다.
// - 서버는 본문 없는 푸시만 보낸다(이름·전화·주소가 푸시 서버를 지나지 않음). 글은 여기 고정 글뿐이다.
// - fetch 처리기를 두지 않는다(관리자 화면을 가로채거나 저장하지 않음).
// 글은 2026-12-02 사용자가 고른 고정 글 그대로다.
const TITLE = "집 내놓기: 새 접수가 들어왔습니다";
const TARGET = "/admin/work/intake/";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification(TITLE, {
      icon: "/images/brand/leaders-city-happy-logo.webp",
      tag: "intake-new",
      renotify: true,
      data: { url: TARGET },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).pathname === TARGET && "focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(TARGET).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(TARGET);
    })(),
  );
});
