// The inland kinds of works (docs/industry-rework-plan.md, I2): power station,
// foundry, cement works, mill, sawmill, modern plant, ruin and freight yard.
// Which spaces each is made of (worksInlandSpaces.ts), what fills its yards
// (siteKitInland.ts draws it), what of it is seen from afar; and what every
// works of the inland landscape gets besides: rock, ledges, a stretch more to
// go flat out. Read by worksPlan.ts (`kindFor`) and worksClose.ts (`setMarks`).

import type { SiteKind } from './siteTypes';
import { INLAND_SPACES } from './worksInlandSpaces';
import { KINDS } from './worksKinds';
import { pick } from './worksLay';
import type { Lay, Mark, WorksKind } from './worksLay';
import { FILLS, LENGTHWAYS, ROWS, SPACES, stock } from './worksSpaces';

// ---------------------------------------------------------------- what fills their yards
Object.assign(ROWS, {
  plankstack: { w: 5.4, h: 3.1, d: 2.3, gu: 0.9, gv: 1, tiers: 1, keep: 0.95 },
  flasks: { w: 4.4, h: 2.5, d: 2.2, gu: 0.7, gv: 0.6, tiers: 1, keep: 0.94 },
  bales: { w: 2.8, h: 1.9, d: 2, gu: 0.5, gv: 0.4, tiers: 2, keep: 0.94 },
  boxcar: { w: 12.6, h: 4.2, d: 2.9, gu: 0.3, gv: 1.8, tiers: 1, keep: 0.94 },
  hoppercar: { w: 12.6, h: 3.9, d: 2.9, gu: 0.3, gv: 1.8, tiers: 1, keep: 0.94 },
} satisfies typeof ROWS);
for (const k of ['boxcar', 'hoppercar']) LENGTHWAYS.add(k);

/** One long heap over the whole rectangle. */
const ridge = (k: string, h: [number, number]): (typeof FILLS)[string] => ({
  min: 7, hi: 6.4,
  put(L, u0, v0, u1, v1) {
    const [W, D] = [u1 - u0, v1 - v0];
    const b = Math.min(W, D);
    L.good(k, (u0 + u1) / 2, (v0 + v1) / 2, b, Math.min(b * 0.42, L.n(...h)), Math.max(W, D), W > D ? Math.PI / 2 : 0);
    return true;
  },
});
/** Trees over it, as close as they grow. */
const wood = (k: string, each: number, h: [number, number]): (typeof FILLS)[string] => ({
  min: 3, hi: 12,
  put(L, u0, v0, u1, v1) {
    const n = Math.max(1, Math.round(((u1 - u0) * (v1 - v0)) / each));
    for (let i = 0; i < Math.min(n, 26); i++) {
      const H = L.n(...h);
      L.good(k, L.n(u0 + 1, u1 - 1), L.n(v0 + 1, v1 - 1), H * 0.5, H, H * 0.5, L.r() * 6);
    }
    return true;
  },
});
const along = (put: (L: Lay, m: (t: number) => [number, number], len: number, deep: number, rot: number) => boolean) => (L: Lay, u0: number, v0: number, u1: number, v1: number): boolean => {
  const u = u1 - u0 > v1 - v0;
  const [len, deep] = u ? [u1 - u0, v1 - v0] : [v1 - v0, u1 - u0];
  return put(L, (t) => (u ? [(u0 + u1) / 2 + t, (v0 + v1) / 2] : [(u0 + u1) / 2, (v0 + v1) / 2 + t]), len, deep, u ? Math.PI / 2 : 0);
};
Object.assign(FILLS, {
  coal: ridge('coalridge', [3.6, 6]),
  ash: ridge('ashridge', [2.6, 4.4]),
  clinker: ridge('clinkerridge', [3.4, 5.8]),
  bark: ridge('barkridge', [3, 5]),
  planks: { min: 2.3, hi: 4, put: (L, ...a) => stock(L, 'plankstack', ...a) },
  flasks: { min: 2.2, hi: 3, put: (L, ...a) => stock(L, 'flasks', ...a) },
  bales: { min: 2, hi: 4, put: (L, ...a) => stock(L, 'bales', ...a) },
  boxcars: { min: 3, hi: 5, put: (L, ...a) => stock(L, 'boxcar', ...a) },
  hoppers: { min: 3, hi: 5, put: (L, ...a) => stock(L, 'hoppercar', ...a) },
  // Butt ends to both long sides.
  logs: {
    min: 4.2, hi: 6,
    put: along((L, at, len, deep, rot) => {
      const n = Math.max(1, Math.round(len / 18));
      const w = Math.min(6, deep);
      for (let i = 0; i < n; i++) L.good('logwall', ...at(((i + 0.5) / n - 0.5) * len), w, Math.min(5, L.n(2.8, 5), (len / n) * 0.7), len / n - 0.8, rot);
      return true;
    }),
  },
  bigsilo: {
    min: 7, hi: 40,
    put: along((L, at, len, deep) => {
      const w = Math.min(deep, 15);
      const n = Math.max(1, Math.floor(len / (w + 0.8)));
      const h = L.n(19, 34);
      for (let i = 0; i < n; i++) L.good('bigsilo', ...at((i - (n - 1) / 2) * (w + 0.8)), w, h, w);
      return true;
    }),
  },
  cupolas: {
    min: 6, hi: 17,
    put: along((L, at, len, deep, rot) => {
      const d = Math.min(6.4, deep);
      L.good('shaftfurnace', ...at(0), Math.min(20, Math.max(6, len - 1)), L.n(12, 15), d, (rot ? 0 : Math.PI / 2) + (L.r() < 0.5 ? Math.PI : 0));
      return true;
    }),
  },
  slagpots: { min: 4.4, hi: 4, put: along((L, at, len) => { const n = Math.max(1, Math.floor(len / 5.4)); for (let i = 0; i < Math.min(4, n); i++) L.good('slagpot', ...at((i - (Math.min(4, n) - 1) / 2) * 5.4), 3.4, 3.1, 4, L.n(-0.2, 0.2)); return true; }) },
  spruces: wood('spruce', 17, [8, 15]),
  birches: wood('birchtree', 24, [6, 11]),
  park: wood('parktree', 44, [5.5, 8.5]),
  flags: { min: 5, hi: 11, put: along((L, at, _len, _deep, rot) => { L.good('flags', ...at(0), 8, 9.6, 2, rot ? 0 : Math.PI / 2); return true; }) },
  wall: { min: 3, hi: 8, put: along((L, at, len, _deep, rot) => { L.good('shellwall', ...at(0), Math.min(26, len - 1), L.n(4, 8), 0.8, rot ? 0 : Math.PI / 2); return true; }) },
} satisfies typeof FILLS);
Object.assign(SPACES, INLAND_SPACES);

// ---------------------------------------------------------------- the kinds
const M = (k: string, w: [number, number], h: [number, number], o: Partial<Mark> = {}): Mark => ({ k, w, d: w, h, ...o });

const INLAND: Partial<Record<SiteKind, WorksKind>> = {
  // Everything big: towers, heaps, a hall like a church; a dam between grey basins.
  power: {
    kind: 'power', name: 'POWER STATION',
    spaces: { portalRun: 5, towerFoot: 5, towerRound: 4, coalYard: 4, turbineHall: 5, dikes: 3, coalCrest: 2, sweeper: 1.6, slideYard: 1.4, cutting: 1, longHall: 1.4, twoHalls: 0.8, gallery: 1.6, grade: 1.4, sway: 0.8, bridge: 2, rampDown: 2, jumpDown: 2, hallDrop: 1.4, coolingHall: 1 },
    hall: { looks: [['concrete', 4], ['brick', 2], ['steel', 2]], roofs: [['flat', 3], ['monitor', 3]], h: [12, 16], floor: [['slab', 3], ['polished', 1], ['plate', 1]], care: [0.5, 0.8], working: 0.9, types: [['turbine', 5], ['boiler', 5]] },
    yard: [['slab', 3], ['gravel', 2], ['tarmac', 1.4], ['cinder', 1]],
    fill: [['coal', 4], ['tank', 2], ['house', 2], ['ash', 1.4], ['tubes', 1], ['chimney', 0.7], ['pipes', 0.8]],
    strew: [['spools', 2], ['skip', 1.4], ['truck', 1.4], ['pipes', 1.4], ['heap', 1]],
    hard: ['concrete', 'rail'], soft: ['plastic', 'cones'],
    size: 1.16, width: 1.08, dense: 0.5, indoors: 0.24, fence: ['mesh', 'panels'],
    levels: [['flat', 3], ['up', 2.4], ['under', 1.4]],
    posts: ['tank', 'coal', 'chimney', 'tank'], lean: [['spools', 3], ['pipes', 2], ['drums', 1], ['crates', 1]], stands: ['crates', 'spools', 'pipes'], work: ['steam', 'fan', 'steam', 'sparks'],
    names: [0, 11, 6], marks: [M('coolingtower', [34, 42], [54, 66], { floor: 'gravel' }), M('coolingtower', [34, 40], [52, 62], { floor: 'gravel', odds: 0.8 }), M('bigstack', [8, 9], [82, 104])],
  },
  // Low, black, glowing: sand underfoot and no room to spare.
  foundry: {
    kind: 'foundry', name: 'FOUNDRY',
    spaces: { runnerHall: 5, castHall: 5, pitHall: 5, cupolas: 4, flaskLane: 3, crest: 1.4, hairpin: 1, zed: 0.8, courtyard: 1, archway: 1.4, alleyCorner: 1, twoHalls: 1.4, grade: 1.4, dockHall: 1, basement: 1.4, mezzanine: 1, gallery: 1, bridge: 1.4, rampDown: 1.4, hallDrop: 2, kicker: 0.6 },
    hall: { looks: [['brick', 3], ['steel', 4]], roofs: [['monitor', 4], ['gable', 2]], h: [9, 12], floor: [['sand', 3], ['cinder', 2], ['plate', 1]], care: [0.25, 0.45], working: 1, types: [['foundry', 6], ['boiler', 0.6]] },
    yard: [['cinder', 5], ['cobbles', 1.6], ['broken', 1]],
    fill: [['flasks', 5], ['slagpots', 2], ['cupolas', 1.6], ['house', 2.4], ['heap', 1.6], ['coal', 1], ['chimney', 0.8]],
    strew: [['flasks', 3], ['heap', 2.4], ['skip', 2], ['slabpile', 1], ['drums', 1]],
    hard: ['concrete', 'rail'], soft: ['tape', 'board'],
    size: 0.92, width: 0.94, dense: 0.8, indoors: 0.52, fence: ['sheet', 'brick', 'panels'],
    levels: [['flat', 4], ['up', 2], ['under', 1.4]],
    posts: ['chimney', 'cupolas', 'house', 'flasks'], lean: [['flasks', 5], ['drums', 1], ['slabpile', 1]], stands: ['cupolas', 'flasks', 'slagpots'], work: ['pour', 'sparks', 'pour', 'steam'],
    names: [1, 4], wash: [0.74, 0.7, 0.68], marks: [M('shaftfurnace', [18, 20], [19, 24], { d: [7, 8], floor: 'cinder' }), M('chimney', [6, 7], [34, 48])],
  },
  // Pale dust over everything, silos, and the long kiln.
  cement: {
    kind: 'cement', name: 'CEMENT WORKS',
    spaces: { kilnRun: 6, siloCanyon: 5, towerGate: 5, clinkerStore: 4, clinkerCrest: 2.4, sweeper: 1, slideYard: 1.6, siloRing: 1, longHall: 1.2, twoHalls: 0.8, grade: 2, cutting: 1, sway: 1, spiralUp: 3, spiralOn: 1.4, spiralDown: 3, roofDeck: 1.4, loft: 1, bridge: 2, rampDown: 1, jumpDown: 1.6, dock: 1 },
    hall: { looks: [['concrete', 5], ['steel', 1]], roofs: [['flat', 3], ['gable', 2]], h: [10, 14], floor: [['slab', 3], ['gravel', 1]], care: [0.4, 0.65], working: 0.8, types: [['silos', 5], ['crusher', 3], ['kiln', 1]] },
    yard: [['slab', 4], ['gravel', 2.4], ['sand', 1]],
    fill: [['bigsilo', 5], ['clinker', 4], ['house', 1.6], ['trucks', 1.2], ['bunkers', 1], ['silos', 0.8]],
    strew: [['heap', 3], ['truck', 1.6], ['stone', 2], ['skip', 1], ['pallets', 1]],
    hard: ['concrete'], soft: ['cones', 'board'],
    size: 1.06, width: 1.02, dense: 0.6, indoors: 0.2, fence: ['panels', 'mesh'],
    levels: [['flat', 2.4], ['up', 3], ['high', 1.6], ['under', 1]],
    posts: ['bigsilo', 'clinker', 'bigsilo', 'house'], lean: [['pallets', 4], ['crates', 1], ['pipes', 1]], stands: ['clinker', 'pallets'], work: ['fan', 'steam', 'press'],
    names: [6, 0], wash: [1.1, 1.19, 1.27], marks: [M('preheat', [15, 17], [50, 62]), M('bigsilo', [14, 16], [34, 42]), M('bigsilo', [14, 16], [34, 42], { odds: 0.7 })],
  },
  // Old brick, five floors of it, on the water.
  mill: {
    kind: 'mill', name: 'TEXTILE MILL',
    spaces: { millStreet: 5, weaveShed: 5, millCanal: 5, millPond: 3, columnHall: 2.4, alley: 1.6, alleyCorner: 2.4, archway: 3, courtyard: 1.4, loft: 4, roofDeck: 2, bridge: 2, spiralUp: 1.2, rampDown: 1.4, hallDrop: 1.6, spiralDown: 1, gallery: 2, mezzanine: 1, twoHalls: 1.2, grade: 1.4 },
    hall: { looks: [['brick', 7], ['concrete', 0.6]], roofs: [['saw', 5], ['gable', 2]], h: [7.5, 10], floor: [['polished', 2], ['slab', 2], ['cobbles', 0.6]], care: [0.5, 0.85], working: 0.7, types: [['mill', 6], ['glass', 1]] },
    yard: [['cobbles', 6], ['slab', 1]],
    fill: [['house', 6], ['bales', 4], ['park', 1.6], ['crates', 1], ['chimney', 0.6]],
    strew: [['bales', 4], ['crates', 2], ['pallets', 1.4], ['truck', 0.8]],
    hard: ['concrete', 'rail'], soft: ['cones', 'board'],
    size: 0.94, width: 0.93, dense: 1, indoors: 0.42, fence: ['brick'],
    levels: [['flat', 2], ['up', 5], ['under', 1.4], ['high', 1]],
    posts: ['house', 'park', 'chimney', 'house'], lean: [['bales', 5], ['crates', 2], ['pallets', 1]], stands: ['bales', 'crates'], work: ['fan', 'press', 'steam'],
    names: [5, 3], marks: [M('chimney', [6, 7], [44, 60]), M('millhouse', [20, 26], [21, 27]), M('watertower', [9, 10], [18, 22], { odds: 0.5 })],
  },
  // Timber either side, resin and sawdust, spruces to the fence; up and down the hill.
  sawmill: {
    kind: 'sawmill', name: 'SAWMILL',
    spaces: { logLane: 6, plankLane: 4, logRound: 3, poleBarn: 5, logPond: 4, barkCrest: 4, longHall: 2.4, turnHall: 1, sweeper: 1.4, sway: 1.6, kicker: 2, grade: 2, dock: 1.4, zed: 0.4, cutting: 0.6 },
    hall: { looks: [['steel', 3], ['brick', 0.6]], roofs: [['gable', 5]], h: [8, 10.5], floor: [['dirt', 2], ['sand', 2], ['slab', 1]], care: [0.4, 0.7], working: 0.9, types: [['sawmill', 1]] },
    yard: [['dirt', 5], ['sand', 2], ['gravel', 1.4]],
    fill: [['logs', 6], ['planks', 5], ['spruces', 4], ['bark', 2.4], ['house', 0.8]],
    strew: [['plankstack', 3], ['truck', 1.4], ['heap', 1.4], ['stone', 0.8]],
    hard: ['tires', 'concrete'], soft: ['tape', 'board'],
    size: 1.02, width: 1, dense: 0.35, indoors: 0.14, fence: ['mesh', 'sheet'],
    levels: [['flat', 3], ['up', 0.2], ['under', 0.6]],
    posts: ['logs', 'spruces', 'planks', 'logs'], lean: [['plankstack', 6], ['pallets', 1]], stands: ['planks'], work: ['sparks', 'fan'],
    names: [3, 6], marks: [M('spruces', [22, 30], [12, 16]), M('barkridge', [17, 20], [7, 8.4], { d: [26, 34] }), M('polebarn', [18, 22], [7, 8], { d: [26, 34], odds: 0.7 }), M('spruces', [18, 26], [12, 16])],
  },
  // White, wide and quick: lawns, a roundabout, long bends.
  modern: {
    kind: 'modern', name: 'MODERN PLANT',
    spaces: { boulevard: 6, greatHall: 1.4, parkBend: 6, roundabout: 4, sweeper: 2, sway: 2, dockRow: 2.4, dockHall: 2, longHall: 2.4, coolingHall: 1, cutting: 2.4, parking: 2.4, roofDeck: 2, spiralDown: 1, rampDown: 1, jumpDown: 1, gallery: 0.8, bridge: 1.4, slideYard: 2, grade: 1 },
    hall: { looks: [['modern', 1]], roofs: [['flat', 5], ['saw', 1]], h: [8.5, 11.5], floor: [['polished', 1]], care: [0.92, 1], working: 1, types: [['modern', 1]] },
    yard: [['tarmac', 1]],
    fill: [['park', 6], ['cars', 3], ['house', 2.4], ['trucks', 2], ['flags', 0.7]],
    strew: [['car', 3], ['truck', 1], ['container', 0.6]],
    hard: ['rail'], soft: ['plastic', 'cones'],
    size: 1.2, width: 1.16, dense: 0.4, indoors: 0.24, fence: ['mesh'],
    levels: [['flat', 3], ['high', 2], ['up', 1.4], ['under', 2]],
    posts: ['park', 'flags', 'park', 'house'], lean: [['pallets', 3], ['crates', 1]], stands: ['pallets', 'crates'], work: ['press', 'fan'],
    names: [2, 11], marks: [M('office', [16, 20], [24, 32], { floor: 'tarmac' }), M('flags', [9, 9], [10, 11], { d: [4, 4], floor: 'grass' }), M('park', [24, 34], [8, 10], { floor: 'grass' })],
  },
  // No roofs, no glass, birches in the halls.
  ruin: {
    kind: 'ruin', name: 'OLD RUIN',
    spaces: { nave: 6, shellHall: 6, grove: 5, collapsed: 3, rubbleCrest: 3, courtyard: 1, columnHall: 1.4, twoHalls: 1.4, basin: 1.6, hairpin: 0.8, grade: 2, cutting: 0.8, basement: 1.6, zed: 0.8, kicker: 1.4 },
    hall: { looks: [['ruin', 1]], roofs: [['gable', 2], ['saw', 1]], h: [8, 11], floor: [['broken', 4], ['dirt', 1]], care: [0.18, 0.36], working: 0, types: [['ruin', 1]] },
    yard: [['broken', 3], ['dirt', 3], ['grass', 2]],
    fill: [['birches', 6], ['wall', 4], ['heap', 3], ['drums', 0.6]],
    strew: [['stone', 4], ['heap', 2], ['drums', 1], ['car', 0.6]],
    hard: ['tires', 'concrete'], soft: ['tape'],
    size: 1, width: 1, dense: 0.4, indoors: 0.12, fence: ['brick', 'sheet'],
    levels: [['flat', 3], ['under', 1.4]],
    posts: ['wall', 'birches', 'wall'], lean: [['drums', 2], ['pallets', 1]], stands: ['drums', 'pallets'], work: ['steam'],
    names: [5, 7, 9], marks: [M('deadstack', [6, 7], [26, 36]), M('hollow', [24, 30], [11, 15], { floor: 'grass' }), M('birches', [18, 26], [8, 12], { floor: 'grass' })],
  },
  // Wide and flat: gravel, wagons for walls, signals against the sky.
  railyard: {
    kind: 'railyard', name: 'FREIGHT YARD',
    spaces: { sidings: 6, roundhouse: 6, strings: 5, hump: 3, goodsShed: 4, dockHall: 3, sweeper: 2, sway: 1, craneBay: 1.4, slideYard: 1.4, dock: 1.4, grade: 0.6, cutting: 1.6, turnHall: 0.6 },
    hall: { looks: [['brick', 3], ['steel', 2]], roofs: [['gable', 3], ['monitor', 2]], h: [8, 11], floor: [['cobbles', 2], ['slab', 2], ['broken', 1]], care: [0.4, 0.7], working: 0.6, types: [['warehouse', 1]] },
    yard: [['gravel', 6], ['cinder', 2], ['cobbles', 0.8]],
    fill: [['boxcars', 6], ['hoppers', 4], ['containers', 1], ['coal', 1], ['house', 0.8], ['crates', 0.6]],
    strew: [['spools', 1], ['crates', 1.4], ['heap', 1.4], ['truck', 0.8], ['container', 0.8]],
    hard: ['concrete', 'rail'], soft: ['cones', 'board'],
    size: 1.1, width: 1.1, dense: 0.4, indoors: 0.2, fence: ['mesh', 'panels'],
    levels: [['flat', 5], ['under', 1.4]],
    posts: ['boxcars', 'hoppers', 'house', 'boxcars'], lean: [['crates', 3], ['pallets', 2], ['spools', 1]], stands: ['crates', 'pallets'], work: ['sparks', 'steam'],
    names: [10], marks: [M('watertower', [10, 11], [18, 22]), M('signalbox', [9, 11], [9, 10.5], { d: [6, 7] }), M('hoppers', [27, 40], [4, 4], { d: [10, 14] })],
  },
};
// (Its own spaces before the ones every works has: they are what tells it apart.)
for (const k of Object.values(INLAND)) for (const n of Object.keys(k!.spaces)) if (INLAND_SPACES[n] && !INLAND_SPACES[n].fast) k!.spaces[n] *= 3;
Object.assign(KINDS, INLAND);

// ---------------------------------------------------------------- what every inland works has besides
/** Kinds that lie on the flat: no rock beside their way. */
const FLAT = new Set<SiteKind>(['railyard', 'modern']);
const made = new Map<SiteKind, WorksKind>();

/** A kind of works; `inland`: with the spaces of that landscape. */
export function kindFor(kind: SiteKind, inland = false): WorksKind | undefined {
  const k = KINDS[kind];
  if (!inland || !k) return k;
  let q = made.get(kind);
  if (!q) {
    const rock = FLAT.has(kind) ? 0.35 : 1;
    const sum = Object.values(k.spaces).reduce((a, w) => a + w, 0);
    // (Scrapyards have few ways to lie on the map: some more.)
    const more: Record<string, number> = kind === 'scrapyard' ? { rubbleCrest: sum * 0.07, siloRing: sum * 0.06, sweeper: sum * 0.06 } : {};
    q = { ...k, spaces: { ...k.spaces, ...more, rockCut: sum * 0.05 * rock, ledge: sum * 0.055 * rock }, haul: k.digs };
    made.set(kind, q);
  }
  return q;
}

/** Tight, dark or crowded; and wide, quick or up in the open: one follows the other. */
const TIGHT = new Set<SiteKind>(['brickworks', 'foundry', 'mill', 'ruin', 'scrapyard', 'cement']);
const OPEN = new Set<SiteKind>(['quarry', 'modern', 'railyard', 'sawmill', 'power']);
/** Times the odds of kind `q` after a works of kind `last`. */
export const after = (last: SiteKind | undefined, q: SiteKind): number => (!last ? 1 : TIGHT.has(last) ? (TIGHT.has(q) ? 0.12 : OPEN.has(q) ? 1.4 : 1) : OPEN.has(last) ? (OPEN.has(q) ? 0.35 : 1.2) : 1);

// ---------------------------------------------------------------- seen from afar
interface Side {
  t0: number;
  t1: number;
}

/** Sets a kind's big things on free sides of its ground. `at(s, t)` puts the frame there, heading out. */
export function setMarks<S extends Side>(L: Lay, k: WorksKind, free: readonly S[], at: (s: S, t: number) => void, r: () => number): void {
  for (const m of k.marks ?? []) {
    if (r() > (m.odds ?? 1)) continue;
    const [w, h, q] = [m.w[0] + r() * (m.w[1] - m.w[0]), m.h[0] + r() * (m.h[1] - m.h[0]), r()];
    const d = m.d === m.w ? w : m.d[0] + q * (m.d[1] - m.d[0]);
    L.used.push('~mark');
    let put = false;
    for (let t = 0; t < 34 && !put && free.length; t++) {
      const s = pick(free, r());
      const room = Math.max(0, (s.t1 - s.t0 - Math.min(w, 9)) / 2);
      at(s, (s.t0 + s.t1) / 2 + (r() * 2 - 1) * room);
      const [half, deep] = [w / 2 + 1.6, d + 3];
      const undo = L.mark_();
      if (!L.claim(-half, 0, half, deep, -0.6, h + 2)) {
        undo();
        continue;
      }
      put = true;
      L.pad(-half, 0, half, deep, m.floor ?? pick(k.yard, r())[0]);
      const v = deep / 2;
      if (FILLS[m.k]) FILLS[m.k].put(L, -w / 2, v - d / 2, w / 2, v + d / 2);
      else if (m.k === 'millhouse' || m.k === 'office') L.building(-w / 2, v - d / 2, w / 2, v + d / 2, h, { plain: true, look: m.k === 'office' ? 'modern' : 'brick', type: m.k === 'office' ? 'modern' : 'mill', roof: m.k === 'office' ? 'flat' : 'gable', storeys: Math.round(h / 4.2) });
      else if (m.k === 'hollow') {
        // Four walls and nothing in them but trees.
        for (const s of [-1, 1]) {
          L.good('shellwall', 0, v + s * (d / 2 - 1), w - 1, h, 0.8);
          L.good('shellwall', s * (w / 2 - 1), v, d - 3, h * 0.9, 0.8, Math.PI / 2);
        }
        FILLS.birches.put(L, -w / 2 + 3, v - d / 2 + 3, w / 2 - 3, v + d / 2 - 3);
      } else L.good(m.k, 0, v, w, h, d, m.k === 'signalbox' || m.k === 'shaftfurnace' ? Math.PI : 0);
    }
    if (!put) L.used.pop();
  }
}
