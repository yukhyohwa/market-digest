/* Market Digest Service Worker
   静态资源 cache-first（秒开）；/api 一律走网络（数据必须新鲜），
   网络失败时返回缓存的静态壳，由页面提示加载失败。 */
const CACHE = 'market-digest-v9';
const ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/api.js',
  '/manifest.webmanifest',
  '/lib/echarts.min.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', function (ev) {
  ev.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }));
  self.skipWaiting();
});

self.addEventListener('activate', function (ev) {
  ev.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) { return caches.delete(k); }
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (ev) {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET') { return; } // POST 等直接走网络
  if (url.pathname.indexOf('/api/') === 0) { return; } // 数据接口不缓存

  const pageFiles = ['/', '/index.html', '/app.js', '/api.js', '/styles.css'];
  if (pageFiles.indexOf(url.pathname) >= 0) {
    // 页面与逻辑：network-first，永远优先最新版本，离线才回退缓存
    ev.respondWith(
      fetch(ev.request).then(function (res) {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE).then(function (c) { c.put(ev.request, clone); });
        }
        return res;
      }).catch(function () { return caches.match(ev.request); })
    );
    return;
  }

  // 库与图标等静态资源：cache-first（秒开）
  ev.respondWith(
    caches.match(ev.request).then(function (cached) {
      const fetched = fetch(ev.request).then(function (res) {
        if (res.ok && url.origin === location.origin) {
          const clone = res.clone();
          caches.open(CACHE).then(function (c) { c.put(ev.request, clone); });
        }
        return res;
      }).catch(function () { return cached; });
      return cached || fetched;
    })
  );
});
