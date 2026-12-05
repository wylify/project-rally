// The game used to be called Retro Rally, and saved its progress under that name.
// Import this before anything that reads localStorage.

export const OLD_APP = 'retro-rally';
export const APP = 'project-rally';

/** A storage key under the current name. */
export function renameKey(k: string): string {
  return k.startsWith(`${OLD_APP}:`) ? `${APP}${k.slice(OLD_APP.length)}` : k;
}

/**
 * Moves everything saved under the old name. One key at a time, the old one
 * removed first so a nearly full storage still has room; if the new one cannot
 * be written, the old one is put back and tried again next time.
 */
function migrate(): void {
  try {
    for (const old of Object.keys(localStorage).filter((k) => k.startsWith(`${OLD_APP}:`))) {
      const value = localStorage.getItem(old)!;
      const next = renameKey(old);
      const taken = localStorage.getItem(next) !== null;
      localStorage.removeItem(old);
      if (taken) continue;
      try {
        localStorage.setItem(next, value);
      } catch {
        localStorage.setItem(old, value);
      }
    }
  } catch {
    /* storage disabled: nothing saved to move */
  }
}

migrate();
