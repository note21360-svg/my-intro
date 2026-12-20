// 우리집가계부 서비스 워커: 정리 알림(웹 푸시)만 다룬다. 화면을 캐시하지 않는다.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = data.title || "우리집가계부";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "정리할 항목이 있어요.",
      tag: "review-reminder",
      renotify: true,
      lang: "ko",
      data: { url: data.url || "/review" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/review", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of list) {
        if (new URL(c.url).origin !== self.location.origin) continue;
        try {
          await c.focus();
          if ("navigate" in c) await c.navigate(url);
          return;
        } catch {
          // 열린 창을 못 쓰면 새 창으로
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
