// Keeping the player's progress (settings, best times, ghosts) safe.
//
// Everything lives in localStorage under "project-rally:", which survives
// restarts, app updates and the browser's "cached files" clean-up. Two things
// can still lose it, and this module covers both:
//  - the browser evicting site data when the device runs low on space:
//    navigator.storage.persist() asks it not to (granted automatically for
//    installed apps in Chrome and Safari; Firefox asks the player);
//  - the player clearing "site data" / "website data" by hand, or a new phone:
//    only a copy outside the browser survives that, so the player can back up
//    to a file and restore from it.

import { APP, OLD_APP, renameKey } from './migrate';
import { VERSION } from './version';

const PREFIX = `${APP}:`;

interface Backup {
  app: string;
  version: string;
  exported: string;
  data: Record<string, string>;
}

let persisted = false;

/** Ask the browser to keep our data under storage pressure. Safe to call often. */
export async function requestPersistence(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    /* unsupported */
  }
  return persisted;
}

/** Last known answer from requestPersistence(). */
export function isPersisted(): boolean {
  return persisted;
}

function collect(): Record<string, string> {
  const data: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(PREFIX)) data[k] = localStorage.getItem(k) ?? '';
  }
  return data;
}

/** Save all progress to a file (share sheet on phones, download elsewhere). */
export async function exportSave(): Promise<string> {
  const backup: Backup = { app: APP, version: VERSION, exported: new Date().toISOString(), data: collect() };
  const name = `project-rally-save-${backup.exported.slice(0, 10)}.json`;
  const file = new File([JSON.stringify(backup)], name, { type: 'application/json' });
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (coarse && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Project Rally save' });
      return 'Save backed up';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'Backup cancelled';
      // fall through to a download
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return `Saved ${name}`;
}

function pickFile(): Promise<File | null> {
  return new Promise((res) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => res(input.files?.[0] ?? null);
    input.oncancel = () => res(null);
    input.click();
  });
}

/**
 * Restore progress from a backup file. Replaces the current progress, then
 * reloads so every part of the game picks it up. Returns a message on failure.
 */
export async function importSave(): Promise<string | null> {
  const f = await pickFile();
  if (!f) return null;
  let backup: Backup;
  try {
    backup = JSON.parse(await f.text()) as Backup;
    if ((backup.app !== APP && backup.app !== OLD_APP) || typeof backup.data !== 'object' || !backup.data) throw new Error('not a save');
  } catch {
    return 'That file is not a Project Rally save';
  }
  // Backups from before the rename carry the old key names.
  const entries = Object.entries(backup.data).map(([k, v]) => [renameKey(k), v] as const).filter(([k, v]) => k.startsWith(PREFIX) && typeof v === 'string');
  const when = backup.exported ? new Date(backup.exported).toLocaleDateString() : 'an unknown date';
  if (!confirm(`Replace your current progress with the backup from ${when}?`)) return null;
  try {
    for (const k of Object.keys(collect())) localStorage.removeItem(k);
    for (const [k, v] of entries) localStorage.setItem(k, v);
  } catch {
    return 'Could not restore: storage is full or disabled';
  }
  location.reload();
  return null;
}
