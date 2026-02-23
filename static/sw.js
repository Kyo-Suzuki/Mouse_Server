const CACHE_NAME = 'mouse-server-appshell-v3';

// 起動に絶対必要なファイル（App Shell層）
const CORE_ASSETS = [
    '/',
    '/static/manifest.json',
    '/static/js/main.js',
    '/static/js/modules-engine.js',
    'https://cdn.socket.io/4.7.2/socket.io.min.js'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(CORE_ASSETS))
    );
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames
                    .filter(name => name !== CACHE_NAME)
                    .map(name => caches.delete(name))
            );
        }).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;

    const url = new URL(event.request.url);

    // App Shell対象のリソースは、iOSのキルを回避するため「キャッシュから爆速で返す」ことを最優先する
    // 同時に裏でネットワークにfetchし、成功すればキャッシュを最新化する（Stale-While-Revalidate的アプローチ）
    if (CORE_ASSETS.includes(url.pathname) || url.pathname === '/') {
        event.respondWith(
            caches.match(event.request).then(cachedResponse => {
                // キャッシュがあれば即座にそれを返す（iPhoneオフラインでもサーバーオフラインでも一瞬で表示される）
                const fetchPromise = fetch(event.request).then(networkResponse => {
                    if (networkResponse && networkResponse.status === 200) {
                        caches.open(CACHE_NAME).then(cache => cache.put(event.request, networkResponse.clone()));
                    }
                    return networkResponse;
                }).catch(() => {
                    // ネットワークエラー（サーバー停止等）は無視（すでにキャッシュを返しているため画面は無事）
                });

                return cachedResponse || fetchPromise;
            })
        );
    } else {
        // モジュール（/api/modules等やJSファイル群）は一切キャッシュせず、オンライン時のみ読み込む
        // オフライン時はエラーになるが、既に画面はオフライン用のオーバーレイで保護されているため問題ない
        event.respondWith(fetch(event.request));
    }
});
