// The player's own stages: seeded stages and endless routes they chose to
// keep, under names they gave them. Kept in localStorage with the rest of
// the progress (so BACK UP / RESTORE covers them too).

const KEY = 'project-rally:saved-stages';

interface SavedBase {
  /** Unique key: `seed:<n>[+build][~levels]` or `endless:<biome>:<n>:...`
   *  (a build ending in E<n> is a seed of a newer era of landscapes). */
  key: string;
  name: string;
  /** When it was saved (ISO date). */
  saved: string;
}

/** A stage from a seed. */
export interface SavedSeed extends SavedBase {
  kind: 'seed';
  seed: number;
  /** Levels chosen for it ("34t", see encodeLevels); unset: the seed's own,
   *  on whichever roads are switched on. */
  levels?: string;
  /** RALLY BUILDER choices ("L65J4", see builder.ts); unset: the seed's own stage. */
  build?: string;
}

/** An endless route: its seed and everything that shapes it. */
export interface SavedRoute extends SavedBase {
  kind: 'endless';
  seed: number;
  biome: string;
  season: string;
  lengthKm: number;
  sectorKm: number;
  /** Old ultra hilly routes (no longer built: kept for their keys). */
  ultra?: boolean;
  changing: boolean;
  time: string;
  weather: string;
  /** Km between biome changes (missing or 0: the biome stays). */
  biomeKm?: number;
  /** Weather change rate (missing: 1). */
  weatherRate?: number;
  /** The route's levels ("34t"); missing: the run picks them from its seed. */
  levels?: string;
  /** Landscapes it may pass into (missing: the original ones). */
  era?: number;
  /** The choices about its works ("N2T1", builder.ts). */
  works?: string;
}

export type Saved = SavedSeed | SavedRoute;

export function loadSaved(): Saved[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Saved[];
    return Array.isArray(list) ? list.filter((s) => s && typeof s.key === 'string' && typeof s.name === 'string') : [];
  } catch {
    return [];
  }
}

function store(list: Saved[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

export function isSaved(key: string): boolean {
  return loadSaved().some((s) => s.key === key);
}

/** Saves (or renames, if the key is already there); false if storage refused. */
export function saveEntry(entry: Saved): boolean {
  const list = loadSaved();
  const k = list.findIndex((s) => s.key === entry.key);
  if (k >= 0) list[k] = { ...list[k], name: entry.name };
  else list.unshift(entry);
  return store(list);
}

export function removeEntry(key: string): void {
  store(loadSaved().filter((s) => s.key !== key));
}

export function renameEntry(key: string, name: string): void {
  store(loadSaved().map((s) => (s.key === key ? { ...s, name } : s)));
}
