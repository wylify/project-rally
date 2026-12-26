// Offline support with player-controlled updates.
//
// Each build gets its own cache (the build script stamps BUILD and VERSION
// below). The game is always served from the cache of the worker that is in
// charge, so a new deploy never changes the game under the player's feet.
// When a new build is deployed, the browser installs its worker next to the
// old one and it waits; the game sees it waiting and offers "UPDATE". Only
// when the player accepts does the page send SKIP_WAITING, the new worker
// takes over, and the page reloads onto the new build.
//
// Player data (settings, best times, ghosts) lives in localStorage, not in
// these caches, so updates and cache clean-up here never touch it.

const BUILD = '__BUILD_ID__';
const VERSION = '__APP_VERSION__';
// 'release' or 'dev'. The dev build lives under ./dev/ on the same site as the
// release, and caches are shared by the whole site, so each channel keeps to
// its own caches and the release worker leaves ./dev/ alone.
const CHANNEL = '__CHANNEL__';
const CACHE = CHANNEL === 'release' ? `project-rally-${BUILD}` : `project-rally-${CHANNEL}-${BUILD}`;
const mine = (k) => (CHANNEL === 'release' ? /^(project|retro)-rally-[0-9a-f]+$/.test(k) : k.startsWith(`project-rally-${CHANNEL}-`));
const NESTED = new URL('./dev/', self.registration.scope).href;
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

// Build files the page loads from script rather than from index.html (the
// audio worklet, the works planner); the build script fills in the list.
const EXTRA = '__EXTRA_ASSETS__'.split(',').filter((u) => u.startsWith('./'));

// Fetch past the HTTP cache, so a new build never precaches stale files.
// Files under ./assets/ are the exception: their names carry a hash of their
// content, so a copy the page has just downloaded is the right one.
const fresh = (url) => new Request(url, { cache: url.startsWith('./assets/') ? 'default' : 'reload' });

// Also caches the hashed build files the page references (./assets/...),
// so the game works offline right after the first visit.
async function precache() {
  const c = await caches.open(CACHE);
  await c.addAll(PRECACHE.map(fresh));
  const html = await (await c.match('./index.html')).text();
  const assets = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
  const all = [...assets, ...EXTRA];
  if (all.length) await c.addAll(all.map(fresh));
}

// No skipWaiting here: a new build waits until the player asks for it.
self.addEventListener('install', (e) => e.waitUntil(precache()));

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => mine(k) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
  else if (e.data === 'GET_VERSION') e.ports[0]?.postMessage(VERSION);
});

// Cache first from this build's cache; anything not precached (e.g. files
// loaded on demand) is fetched once and added to it.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.url.startsWith(NESTED)) return; // the dev build under ./dev/ has its own worker
  e.respondWith(
    (async () => {
      const c = await caches.open(CACHE);
      // ignoreVary: precached copies were fetched without the Origin header that
      // module scripts send, and servers may answer with "Vary: Origin".
      const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate', ignoreVary: true });
      if (hit) return hit;
      try {
        const res = await fetch(req);
        // Never keep an HTML fallback page under a script/asset URL.
        const html = (res.headers.get('content-type') ?? '').includes('text/html');
        if (res.ok && res.type === 'basic' && (!html || req.mode === 'navigate')) c.put(req, res.clone());
        return res;
      } catch {
        if (req.mode === 'navigate') return (await c.match('./index.html')) ?? Response.error();
        return Response.error();
      }
    })(),
  );
});
