// Service worker registration and player-controlled updates (see public/sw.js).
// The game checks for a new build when it opens and when it comes back to the
// foreground, but never switches by itself: it reports a waiting update and
// applies it only when the player chooses to.

let reg: ServiceWorkerRegistration | null = null;
let waitingVersion: string | null = null;
let applying = false;
let onReady: (version: string) => void = () => {};

/** Called once an update has downloaded and is waiting for the player. */
export function onUpdateReady(fn: (version: string) => void): void {
  onReady = fn;
  if (waitingVersion) fn(waitingVersion);
}

/** Version of the waiting update, or null if there is none. */
export function updateAvailable(): string | null {
  return waitingVersion;
}

/** Switch to the waiting build and reload. Call when the player is in a menu. */
export function applyUpdate(): void {
  const w = reg?.waiting;
  if (!w) return;
  applying = true;
  w.postMessage('SKIP_WAITING');
}

function askVersion(sw: ServiceWorker): Promise<string> {
  return new Promise((res) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => res('new version'), 1500);
    ch.port1.onmessage = (e) => {
      clearTimeout(t);
      res(typeof e.data === 'string' && e.data ? `v${e.data}` : 'new version');
    };
    sw.postMessage('GET_VERSION', [ch.port2]);
  });
}

async function noteWaiting(r: ServiceWorkerRegistration, sw: ServiceWorker): Promise<void> {
  // The very first install has nothing to replace: no prompt needed. That
  // includes the dev build's first visit, when the release worker (whose scope
  // covers ./dev/) is the page's controller but this registration has no
  // active worker of its own yet.
  if (!navigator.serviceWorker.controller || !r.active) return;
  waitingVersion = await askVersion(sw);
  onReady(waitingVersion);
}

function watch(r: ServiceWorkerRegistration): void {
  if (r.waiting) void noteWaiting(r, r.waiting);
  r.addEventListener('updatefound', () => {
    const sw = r.installing;
    sw?.addEventListener('statechange', () => {
      if (sw.state === 'installed' && r.waiting === sw) void noteWaiting(r, sw);
    });
  });
}

export function initServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  // Reload only when the player asked for the update, never on our own.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (applying) location.reload();
  });
  addEventListener('load', async () => {
    try {
      // updateViaCache 'none': always fetch sw.js itself from the network when checking.
      reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      watch(reg);
      void reg.update().catch(() => {}); // check on open
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg?.update().catch(() => {});
      });
    } catch {
      /* offline support is optional */
    }
  });
}
