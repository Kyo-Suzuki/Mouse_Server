const CACHE_NAME = 'mouse-server-appshell-v5';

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

    // APIリクエスト (/api/...) への対応
    if (url.pathname.includes('/api/')) {
        event.respondWith(
            fetch(event.request).catch(() => {
                // オフライン時は空のJSONを返してJS側がエラーになるのを防ぐ
                return new Response(JSON.stringify({}), {
                    headers: { 'Content-Type': 'application/json' }
                });
            })
        );
        return;
    }

    // 静的ファイル (App Shell) への対応
    event.respondWith(
        caches.match(event.request, { ignoreSearch: true }).then(cachedResponse => {
            // キャッシュがあればそれを返し、なければネットワークへ
            if (cachedResponse) {
                return cachedResponse;
            }
            return fetch(event.request);
        })
    );
});
