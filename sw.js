// 득근득근 PWA — Network-Only(pass-through) Service Worker
// 실시간 Firebase/API 앱이므로 HTML·JS·데이터를 절대 캐시하지 않는다.
// fetch를 가로채지 않으므로 모든 요청이 매번 네트워크에서 최신 배포를 받는다.
self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

// 설치 요건(활성 Service Worker + fetch 핸들러) 충족용.
// respondWith를 호출하지 않으므로 캐시 고착 없이 브라우저 기본 네트워크 요청으로 나간다.
self.addEventListener('fetch', function () {});
