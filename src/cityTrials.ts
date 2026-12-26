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

/** Tokyo whole: a bending avenue over the scramble, neon, back lanes, the old quarter, an avenue, up onto the expressway,
 *  out and back round a hairpin, down again between towers. */
export const TOKYO_TEST: CityRoute = {
  deck: 10,
  walk: 3,
  steps: [
    // ---- release: a wide avenue, one long bend
    { go: 160, hw: 5.8, walk: 3.4, district: 'avenue' },
    { turn: 34, r: 90, ease: 26 },
    { go: 120, hw: 6.2, site: [{ kind: 'scramble', at: 62, side: -1, wide: 46, deep: 34 }, { kind: 'scramble', at: 62, side: 1, wide: 46, deep: 34 }] },
    // ---- squeeze: narrower with every corner
    { turn: -58, r: 36, ease: 12, hw: 4.4 },
    { go: 90, hw: 3.5, walk: 2.3, district: 'neon' },
    { turn: 28, r: 62, ease: 16 },
    { go: 85 },
    { turn: 72, r: 20, ease: 7, hw: 3 },
    { go: 65, hw: 2.45, walk: 1.5, district: 'lanes' },
    { turn: -44, r: 28, ease: 9 },
    { go: 60 },
    { turn: -36, r: 34, ease: 10 },
    { go: 45 },
    { turn: 50, r: 26, ease: 8 },
    { go: 80, hw: 2.4, walk: 1.6, district: 'old' },
    { turn: -50, r: 26, ease: 8 },
    { go: 120, hw: 2.7, site: { kind: 'temple', at: 62, side: -1, wide: 40, deep: 42 } },
    { turn: 38, r: 32, ease: 10, hw: 2.4 },
    { go: 65 },
    { turn: -30, r: 42, ease: 12 },
    { go: 45 },
    // ---- release: wider again, up the ramp
    { turn: 55, r: 25, ease: 9, hw: 3.2 },
    { go: 60, hw: 3.8, walk: 2.4, district: 'neon' },
    { turn: -40, r: 62, ease: 16, hw: 4.8 },
    { go: 105, hw: 5.6, walk: 3.2, district: 'avenue' },
    { turn: 25, r: 115, ease: 30 },
    { go: 60 },
    { go: 170, ramp: 'up' },
    {
      highway: {
        axis: [
          { go: 190, lanes: [2, 2], sides: ['panel', 'panel'] }, // 0
          { go: 270, lanes: [4, 3], sides: ['panel', 'glass'] }, // 190
          { turn: -45, r: 240, ease: 70, lanes: [3, 3], roof: true }, // 460
          { go: 300, sides: ['open', 'panel'] }, // 718
          { turn: 80, r: 150, ease: 60, sides: ['glass', 'green'], rise: 2.5 }, // 1018
          { go: 120, sides: ['green', 'panel'] }, // 1287
          { turn: -50, r: 200, ease: 60, sides: ['panel', 'glass'], rise: -2.5 }, // 1407
          { go: 330, sides: ['panel', 'panel'] }, // 1641
          { go: 110, roof: true }, // 1971
        ],
        from: 4,
        way: 1,
        drive: [{ to: 1715 }, { hairpin: 1715 }, { to: 900 }, { leave: 900 }],
        spurs: [
          { at: 70, side: 1, kind: 'exit' },
          { at: 1160, side: -1, kind: 'exit' },
          { at: 1335, side: 1, kind: 'merge' },
          { at: 1890, side: 1, kind: 'exit' },
          { at: 1870, side: -1, kind: 'merge' },
        ],
        jumps: [{ at: 300, side: -1, lane: 0.3, kind: 'transporter' }],
        gantries: [
          { at: 150, side: -1, way: 1, sign: 9 },
          { at: 1385, side: 1, way: -1, sign: 11 },
        ],
        traffic: [
          { side: 1, from: 660, to: 70, lanes: [0, 1] },
          { side: 1, from: 2060, to: 1890, lanes: [0, 1] },
          { side: -1, from: 1870, to: 2060, lanes: [0, 1] },
        ],
        mountain: { at: 718, way: 1, over: 260, aside: 0.04 },
      },
    },
    { turn: -38, r: 260, ease: 60, ramp: 'down' },
    // ---- squeeze and home: between towers
    { go: 60, hw: 5.2, walk: 3, district: 'avenue' },
    { turn: 52, r: 44, ease: 14, hw: 4.4 },
    { go: 70, hw: 3.8, walk: 2.6, district: 'neon' },
    { turn: -62, r: 30, ease: 10, hw: 4.6 },
    { go: 130, hw: 6, walk: 3.4, district: 'avenue', finish: true, site: { kind: 'mast', at: 60, side: 1, wide: 40, deep: 40 } },
    { go: 100 },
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

/** Harbor Heights from the water to the peak: the tram avenue, market lanes, a canyon of tall slabs, hairpins between
 *  terraces, then back along the mountain high over the avenue, out to a lookout over the harbor. */
export const PEAK_TEST: CityRoute = {
  deck: 0,
  walk: 3,
  hill: { avenue: 1010, shore: 118, tram: [60, 985] },
  // (Lookouts: the harbor's side of the high road is mostly open; between them a villa or a clump of green.)
  sites: [
    { kind: 'view', at: 1862, side: -1, wide: 40, deep: 9 },
    { kind: 'view', at: 2262, side: -1, wide: 44, deep: 9 },
    ...[2530, 2592, 2654, 2768, 2830, 2892, 2954, 3078, 3140, 3202, 3264, 3390, 3452, 3514].map((at) => ({ kind: 'view', at, side: 1 as const, wide: 58, deep: 7 })),
    { kind: 'view', at: 3618, side: 1, wide: 88, deep: 9 },
    { kind: 'view', at: 3618, side: -1, wide: 88, deep: 9 },
  ],
  steps: [
    { go: 190, hw: 5.8, walk: 3.2, district: 'tram' },
    { turn: 28, r: 150, ease: 40 },
    { go: 160 },
    { turn: -46, r: 130, ease: 40 },
    { go: 170 },
    { turn: 24, r: 170, ease: 40 },
    { go: 130 },
    { turn: 72, r: 24, ease: 9, hw: 4 },
    { go: 95, hw: 2.4, walk: 1.5, rise: 1, district: 'market' },
    { turn: -40, r: 26, ease: 8 },
    { go: 85, hw: 2.3, rise: 2 },
    { turn: 42, r: 24, ease: 8 },
    { go: 90, rise: 4 },
    { turn: -35, r: 38, ease: 12, rise: 1.5 },
    { go: 60, hw: 3.4, walk: 2.1, rise: 3.5, district: 'canyon' },
    { turn: 24, r: 70, ease: 18, rise: 2, hw: 4 },
    { go: 125, rise: 9 },
    { turn: -52, r: 48, ease: 14, rise: 3 },
    { go: 105, rise: 9 },
    { turn: -14, r: 120, ease: 14, rise: 2 },
    { go: 90, hw: 3.5, walk: 1.8, rise: 8, district: 'terraces' },
    { turn: 172, r: 16, ease: 7, rise: 1.6, hw: 4.2 },
    { go: 130, hw: 3.4, rise: 12 },
    { turn: -160, r: 16, ease: 7, rise: 1.6, hw: 4.2 },
    { go: 70, hw: 3.4, rise: 6 },
    { turn: -24, r: 90, ease: 24, rise: 3.5 },
    { go: 60, rise: 5 },
    { turn: 166, r: 17, ease: 7, rise: 1.6, hw: 4.3 },
    { go: 130, hw: 3.6, walk: 1.6, rise: 10, district: 'upper' },
    { turn: 34, r: 85, ease: 24, rise: 3.5 },
    { go: 90, rise: 6 },
    { turn: -30, r: 100, ease: 24, rise: 4.5 },
    { go: 110, hw: 4, rise: 8 },
    { turn: 48, r: 75, ease: 20, rise: 4 },
    { go: 120, rise: 8 },
    { turn: -30, r: 110, ease: 28, rise: 4 },
    { go: 120, rise: 7 },
    { turn: 34, r: 110, ease: 30, rise: 3.5 },
    { go: 90, hw: 4.4, rise: 3 },
    { turn: 60, r: 38, ease: 12, rise: 0.8 },
    { go: 40, rise: -2, finish: true },
    // (Down a little at the end: the harbor comes up over the edge.)
    { go: 75, rise: -6.5 },
  ],
};
