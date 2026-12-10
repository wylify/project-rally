// What a backup holds, and putting it back (save.ts does the files). No DOM,
// so scripts/save-test.ts can run it.
//
// A backup holds the "project-rally:" keys (the settings, trail ones included)
// and the "trail:" keys (trail records and ghosts, saved trails), but never
// tuning overrides.

import { APP, OLD_APP, renameKey } from './migrate';
import { TRAIL_STORE } from './trail/types';

const PREFIX = `${APP}:`;

/** Tuning overrides (a key with "tune" or "tuning" as a word in it) belong to
 *  the device being tuned: never backed up, restored or cleared by a restore. */
const TUNING = /(^|[:._-])tun(e|ing)/i;

/** Whether a storage key is the player's progress. */
const isProgress = (k: string) => (k.startsWith(PREFIX) || k.startsWith(TRAIL_STORE)) && !TUNING.test(k);

export interface Backup {
  app: string;
  version: string;
  exported: string;
  /** Set once backups took in the trail keys. Without it (an older file) a
   *  restore leaves the trail data on the device alone. */
  trail?: boolean;
  data: Record<string, string>;
}

function collect(): Record<string, string> {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && isProgress(k)) data[k] = localStorage.getItem(k) ?? '';
  }
  return data;
}

/** Everything a backup file holds, as of now. */
export function makeBackup(version: string): Backup {
  return { app: APP, version, exported: new Date().toISOString(), trail: true, data: collect() };
}

/** Reads a backup file's text; null if it is not a save. */
export function parseBackup(text: string): Backup | null {
  try {
    const b = JSON.parse(text) as Backup;
    return (b.app === APP || b.app === OLD_APP) && typeof b.data === 'object' && b.data ? b : null;
  } catch {
    return null;
  }
}

/** Replaces the progress in storage with a backup's. Throws if storage is
 *  full or disabled. */
export function restoreBackup(backup: Backup): void {
  // Backups from before the rename carry the old key names.
  const entries = Object.entries(backup.data).map(([k, v]) => [renameKey(k), v] as const).filter(([k, v]) => isProgress(k) && typeof v === 'string');
  for (const k of Object.keys(collect())) if (backup.trail || !k.startsWith(TRAIL_STORE)) localStorage.removeItem(k);
  for (const [k, v] of entries) localStorage.setItem(k, v);
}
