// sw.js — 오프라인에서도 앱이 열리도록 파일을 캐시 (코드 수정 후 배포할 때 VERSION 숫자를 올리세요)
// OCR 엔진(vendor/tesseract, 한 번에 약 9MB)은 미리 받지 않고, 처음 OCR을 쓸 때 받아 캐시합니다.
const VERSION = 'v12';
const FILES = [
  './', 'index.html', 'style.css', 'app.js', 'gs1.js', 'store.js', 'ocr.js', 'ocr-date.js', 'druginfo.js', 'manifest.webmanifest',
  'vendor/barcode-detector.js', 'vendor/zxing_reader.wasm', 'icons/icon.svg', 'icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// 네트워크 우선, 실패하면(오프라인) 캐시 사용
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).pathname.includes('/api/')) return; // 서버 함수 응답은 캐시하지 않음(앱이 따로 보관)
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
