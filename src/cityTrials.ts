// Routes of the two city test stages that show off the streets (cityStreets.ts).
// The expressway's test route is in cityRoute.ts.

import type { CityRoute } from './cityRoute';

/** Neon Ward without its expressway: avenue, shopping street, back lanes, an old quarter with its temple, avenue. */
export const QUARTER_TEST: CityRoute = {
  deck: 0,
  walk: 3,
  sites: [{ kind: 'temple', at: 838, side: -1, wide: 38, deep: 40 }],
  steps: [
    { go: 150, hw: 5.6, walk: 3.2, district: 'avenue' },
    { turn: 38, r: 70, ease: 20 },
    { go: 80 },
    { turn: -62, r: 34, ease: 12, hw: 4.2 },
    { go: 110, hw: 3.3, walk: 2.2, district: 'neon' },
    { turn: 74, r: 19, ease: 7 },
    { go: 80, hw: 2.5, walk: 1.5, district: 'lanes' },
    { turn: -48, r: 26, ease: 8 },
    { go: 55 },
    { turn: 35, r: 40, ease: 12 },
    { go: 95, hw: 2.4, walk: 1.6, district: 'old' },
    { turn: -55, r: 24, ease: 8 },
    { go: 120, hw: 2.6 },
    { turn: 40, r: 30, ease: 10, hw: 2.3 },
    { go: 70 },
    { turn: 65, r: 17, ease: 6, hw: 2.8 },
    { go: 75, hw: 3.4, walk: 2.2, district: 'neon' },
    { turn: -45, r: 40, ease: 12, hw: 4.4 },
    { go: 60, hw: 5.4, walk: 3, district: 'avenue' },
    { turn: 30, r: 90, ease: 24 },
    { go: 150, finish: true },
    { go: 110 },
  ],
};

/** Harbor Heights: a main road, market lanes barely wider than a bus, then up through the terraces into the green. */
export const HARBOR_TEST: CityRoute = {
  deck: 0,
  walk: 2.6,
  steps: [
    { go: 120, hw: 6.2, walk: 3, district: 'tram' },
    { turn: 32, r: 75, ease: 20 },
    { go: 70 },
    { turn: -70, r: 22, ease: 8, hw: 4 },
    { go: 110, hw: 2.4, walk: 1.5, district: 'market' },
    { turn: 48, r: 26, ease: 8 },
    { go: 80, hw: 2.25, walk: 1.4 },
    { turn: -80, r: 15, ease: 5 },
    { go: 60, hw: 3.4, walk: 2, rise: 2.5, district: 'canyon' },
    { turn: 55, r: 42, ease: 12, rise: 2.5 },
    { go: 90, hw: 4, rise: 7 },
    { turn: 60, r: 24, ease: 8, rise: 1.5, district: 'terraces' },
    { go: 110, hw: 3.2, walk: 1.7, rise: 9 },
    { turn: -110, r: 18, ease: 7, rise: 1 },
    { go: 120, rise: 9 },
    { turn: 75, r: 30, ease: 10, rise: 2.5, district: 'upper' },
    { go: 130, hw: 3, walk: 1.5, rise: 8 },
    { turn: -40, r: 60, ease: 16, rise: 1.5 },
    { go: 130, hw: 3.4, rise: 2, finish: true },
    { go: 100 },
  ],
};
