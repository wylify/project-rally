// Release or dev build. The dev build (RALLY_CHANNEL=dev) is published under
// ./dev/ next to the release on the same site, so both share one origin and so
// one localStorage. To keep the two apart the dev build stores every key under
// "dev:" without the rest of the game knowing: it puts a namespaced view of
// localStorage in place of the real one. Import this first, before anything
// that reads localStorage (migrate.ts included).

declare const __CHANNEL__: string;
declare const __DEV_LABEL__: string;
declare const __TRIALS__: boolean;

export const CHANNEL: string = typeof __CHANNEL__ !== 'undefined' ? __CHANNEL__ : 'release';
export const DEV = CHANNEL === 'dev';
/** What the dev build was made from (branch commit and date), shown by the version. */
export const DEV_LABEL: string = typeof __DEV_LABEL__ !== 'undefined' ? __DEV_LABEL__ : '';
/** Stages still being tried out are listed (STAGES, under TEST): on the dev channel and on a local dev server, never in a release build. */
export const TRIALS: boolean = typeof __TRIALS__ !== 'undefined' && __TRIALS__;
const PREFIX = 'dev:';

function namespacedStorage(real: Storage, prefix: string): Storage {
  const keys = (): string[] => {
    const out: string[] = [];
    for (let i = 0; i < real.length; i++) {
      const k = real.key(i);
      if (k !== null && k.startsWith(prefix)) out.push(k.slice(prefix.length));
    }
    return out;
  };
  const api = {
    getItem: (k: string) => real.getItem(prefix + k),
    setItem: (k: string, v: string) => real.setItem(prefix + k, String(v)),
    removeItem: (k: string) => real.removeItem(prefix + k),
    clear: () => keys().forEach((k) => real.removeItem(prefix + k)),
    key: (i: number) => keys()[i] ?? null,
    get length() {
      return keys().length;
    },
  };
  // Object.keys(localStorage) lists the stored keys, as on the real Storage.
  return new Proxy({} as Storage, {
    get: (_t, p) => (p in api ? Reflect.get(api, p) : typeof p === 'string' ? (real.getItem(prefix + p) ?? undefined) : undefined),
    set: (_t, p, v) => (typeof p === 'string' && !(p in api) ? (real.setItem(prefix + p, String(v)), true) : false),
    has: (_t, p) => p in api || (typeof p === 'string' && real.getItem(prefix + p) !== null),
    deleteProperty: (_t, p) => (typeof p === 'string' && real.removeItem(prefix + p), true),
    ownKeys: () => keys(),
    getOwnPropertyDescriptor: (_t, p) => {
      if (typeof p !== 'string') return undefined;
      const v = real.getItem(prefix + p);
      return v === null ? undefined : { value: v, writable: true, enumerable: true, configurable: true };
    },
  });
}

if (DEV) {
  try {
    const real = window.localStorage;
    Object.defineProperty(window, 'localStorage', { value: namespacedStorage(real, PREFIX), configurable: true });
  } catch {
    /* storage disabled: nothing to keep apart */
  }
}
