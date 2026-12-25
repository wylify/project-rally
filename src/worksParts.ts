// What keeps a long works from going on and on: it is made of quarters, each some
// hundred metres of way with a mood of its own (halls, open ground, tight lanes, up
// and down) and its own walls, floors and goods; and now and then one belongs to
// another trade, as real works have a foundry or a freight yard of their own.
// Read by worksPlan.ts (`chain`) and worksHarbor.ts (`layHarbor`).

import type { SiteKind } from './siteTypes';
import type { Rng, WorksKind } from './worksLay';

/** From here on (m of way) a works has quarters. */
export const LONG = 1350;

export type Mood = 'halls' | 'open' | 'lanes' | 'levels';

export interface Part {
  /** The kind as it looks in this quarter. */
  k: WorksKind;
  /** Its own trade? Else a guest's. */
  own: boolean;
  mood: Mood;
  /** Metres of way at which it ends. */
  to: number;
}

/** Whose quarters a long works may have besides its own. */
const GUESTS: Partial<Record<SiteKind, SiteKind[]>> = {
  steelworks: ['foundry', 'railyard', 'power', 'scrapyard'],
  brickworks: ['mill', 'ruin', 'warehouse'],
  scrapyard: ['railyard', 'ruin', 'steelworks'],
  warehouse: ['railyard', 'modern', 'brickworks'],
  power: ['railyard', 'steelworks', 'cement'],
  foundry: ['steelworks', 'scrapyard', 'brickworks'],
  cement: ['railyard', 'power', 'warehouse'],
  mill: ['brickworks', 'warehouse', 'ruin'],
  sawmill: ['railyard', 'warehouse', 'mill'],
  modern: ['warehouse', 'railyard', 'power'],
  ruin: ['brickworks', 'scrapyard', 'mill'],
  railyard: ['warehouse', 'steelworks', 'scrapyard'],
};
/** The same by the sea, where only some trades are at home. */
const GUESTS_SEA: Partial<Record<SiteKind, SiteKind[]>> = {
  steelworks: ['scrapyard', 'warehouse', 'railyard'],
  brickworks: ['warehouse', 'scrapyard'],
  scrapyard: ['steelworks', 'warehouse', 'railyard'],
  warehouse: ['brickworks', 'railyard', 'scrapyard'],
};

const MOODS: Mood[] = ['halls', 'open', 'lanes', 'levels'];

function take<T>(list: readonly (readonly [T, number])[], q: number): T {
  let at = q * list.reduce((s, e) => s + e[1], 0);
  for (const [v, w] of list) if ((at -= w) < 0) return v;
  return list[list.length - 1][0];
}

/** The kind with one look for its halls and one floor for its yards, another than `last` where it has more, and some of its goods. */
export function facet(k: WorksKind, last: WorksKind | null, r: Rng): WorksKind {
  const but = <T>(list: [T, number][], was: T | undefined): [T, number][] => {
    const rest = list.filter(([v]) => v !== was);
    return [[take(rest.length ? rest : list, r()), 1]];
  };
  const fill = k.fill.length > 3 ? k.fill.map(([n, w]): [string, number] => [n, w * (r() < 0.45 ? 2.5 : 0.35)]) : k.fill;
  return {
    ...k,
    yard: but(k.yard, last?.yard[0][0]),
    fill,
    hall: { ...k.hall, looks: but(k.hall.looks, last?.hall.looks[0][0]), roofs: but(k.hall.roofs, last?.hall.roofs[0][0]), floor: but(k.hall.floor, last?.hall.floor[0][0]) },
  };
}

/** The quarters of a works `len` m long; null: too short for any. `kindOf` gives a guest's kind. */
export function partsFor(k: WorksKind, len: number, from: number, r: Rng, inland: boolean, kindOf: (kind: SiteKind) => WorksKind | undefined): Part[] | null {
  if (len < LONG) return null;
  const n = Math.max(2, Math.round((len - from) / (520 + r() * 130)));
  const guests = ((inland ? GUESTS : GUESTS_SEA)[k.kind] ?? []).slice();
  const out: Part[] = [];
  let moods: Mood[] = [];
  let at = from;
  let faced: WorksKind | null = null;
  let guest = -9;
  for (let i = 0; i < n; i++) {
    if (!moods.length) moods = MOODS.filter((m) => m !== out[i - 1]?.mood);
    const mood = moods.splice(Math.floor(r() * moods.length), 1)[0];
    // (It begins as what it is, and never has two guests in a row.)
    const invite = i > 0 && i - guest > 1 && guests.length > 0 && r() < 0.62;
    const own = !invite;
    const q = invite ? kindOf(guests.splice(Math.floor(r() * guests.length), 1)[0]) ?? k : k;
    if (invite) guest = i;
    faced = facet(q, faced, r);
    at += ((len - from) / n) * (0.85 + r() * 0.3);
    out.push({ k: faced, own, mood, to: i === n - 1 ? Infinity : at });
  }
  return out;
}

/** Times the odds of a space in a quarter of that mood. */
export function suits(mood: Mood, q: { indoors?: boolean; pace?: number; len: number; levels?: string; fast?: boolean }): number {
  const pace = q.pace ?? 0.5;
  if (mood === 'halls') return q.indoors ? 3.2 : 0.55;
  if (mood === 'open') return q.fast ? 4 : q.indoors ? 0.25 : pace >= 0.6 ? 2.6 : 0.5;
  if (mood === 'lanes') return q.indoors ? 0.6 : pace <= 0.5 ? 2.8 : 0.4;
  return q.levels ? 3 : 0.7;
}

/** Whose quarters a long harbor works may have: a shipyard at the end of the terminal, stacks beside the ferry. */
export const GUESTS_HARBOR: Partial<Record<SiteKind, SiteKind[]>> = { terminal: ['drydock', 'ship'], drydock: ['terminal', 'ship'], ship: ['terminal'] };

/** Metres of way at which a harbor works goes over to a guest, back, and to the next one. */
export const harborTurns = (len: number, r: Rng): number[] => {
  const n = len < LONG ? 1 : Math.max(3, Math.round(len / 620));
  return Array.from({ length: n - 1 }, (_, i) => (len * (i + 1 + (r() - 0.5) * 0.3)) / n);
};
