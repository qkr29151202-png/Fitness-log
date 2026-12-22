// 득근득근 PWA — 업데이트가 즉시 반영되는 pass-through Service Worker
// HTML·데이터를 캐시하지 않는다. fetch를 가로채지 않고 네트워크로 그대로 보낸다.
self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

// 설치 요건(활성 Service Worker + fetch 핸들러) 충족용.
// respondWith를 호출하지 않으므로 모든 요청은 브라우저 네트워크로 그대로 나간다.
self.addEventListener('fetch', function () {});
