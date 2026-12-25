// 离线缓存：页面/脚本优先联网拿最新版（3 秒连不上就用缓存），7-Zip 引擎等大文件直接用缓存。
// 发布新版本时把 CACHE 的版本号 +1（index.html 里的 VERSION 也一起改）。
const CACHE = 'chaibao-v5';
const FILES = ['./', 'index.html', 'worker.js', '7zz.umd.js', '7zz.wasm', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function networkFirst(req) {
  return new Promise(resolve => {
    let done = false;
    const fallback = () => caches.match(req, { ignoreSearch: true }).then(r => { if (!done && r) { done = true; resolve(r); } });
    const timer = setTimeout(fallback, 3000);
    fetch(req, { cache: 'no-cache' }).then(res => {
      clearTimeout(timer);
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      if (!done) { done = true; resolve(res); }
    }).catch(() => { clearTimeout(timer); caches.match(req, { ignoreSearch: true }).then(r => { if (!done) { done = true; resolve(r || Response.error()); } }); });
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (/\/dev\//.test(req.url)) return;                       // 自测页面不缓存
  const fresh = req.mode === 'navigate' || /\.(html|js|webmanifest)(\?|$)/.test(req.url);
  e.respondWith(fresh ? networkFirst(req) : caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req)));
});
