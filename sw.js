// The app works fully offline: its files are saved on install. Books themselves live in IndexedDB.
const SHELL = 'bookslibrary-shell-1485b2c4be37';
const LIB = 'bookslibrary-pdfjs-6.5.438';
const APP = ['./', 'resume.js', 'dialogs.js', 'index.html', 'touch.js', 'dragout.js', 'style.css', 'calm.css', 'mobile.css', 'mobile.js', 'preview.js', 'preview.css', 'shelf.css', 'library.css', 'sidebar.css', 'toolbar.css', 'reader.css', 'highlights.css', 'stats.css', 'stats.js', 'library.js', 'states.js', 'dropdown.js', 'manager.js', 'xlsx.js', 'mirror.js', 'filters.js', 'bulk.js', 'pages.js', 'logs.css', 'app.js', 'reader.js', 'highlights.js', 'highlights-page.js', 'cards.js', 'cards.css', 'hl-files.js', 'listview.js', 'marks.js', 'api.js', 'sync.js', 'sync.css', 'duplicates.js', 'ux.js', 'shelf.js', 'device.js', 'settings-sync.js', 'log-host.js', 'logs.js',
  'manifest.webmanifest', 'assets/icon.png'];
const CORE = ['pdfjs/legacy/build/pdf.mjs', 'pdfjs/legacy/build/pdf.worker.mjs', 'pdfjs/legacy/web/pdf_viewer.css'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => {
    await (await caches.open(SHELL)).addAll(APP.map((url) => new Request(url, { cache: 'reload' })));
    const lib = await caches.open(LIB);
    await lib.addAll(CORE);
    // Fonts, character maps and decoders: best effort, one failure must not block the install.
    const extra = await fetch('precache.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
    for (let i = 0; i < extra.length; i += 8) {
      await Promise.all(extra.slice(i, i + 8).map(async (url) => { if (!(await lib.match(url))) await lib.add(url).catch(() => {}); }));
    }
  })());
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('bookslibrary-') && name !== LIB && name !== SHELL) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const fixed = url.pathname.includes('/pdfjs/'); // versioned with the cache name: cache first
  e.respondWith((async () => {
    const cache = await caches.open(fixed ? LIB : SHELL);
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit; // both caches are versioned by name
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  })());
});
