// Sample buildings of the factory kit: for the viewer (sites.html) and for the
// check script (scripts/kit-check.ts). Not used by the game.

import { stream } from './noise';
import { rectOf } from './siteLevels';
import { TYPE_SHAPES } from './siteTypeSpecs';
import type { KitType } from './siteTypeSpecs';
import { without } from './sunPatches';
import type { BuildingLook, BuildingType, FloorKind, SiteArea, SiteBuilding, SiteDoor, SiteLane, SiteLoose, SiteMachine, SiteMarker, SiteRoof, SiteStep, SiteWorks } from './siteTypes';

const door = (side: 0 | 1 | 2 | 3, at: number, w: number, h: number, road = false, y = 0): SiteDoor => ({ side, at, w, h, y, road });

const base = (id: number, look: BuildingLook, roof: SiteRoof, w: number, d: number, h: number, o: Partial<SiteBuilding> = {}): SiteBuilding => ({ id, x: 0, y: 0, z: 0, rot: 0, w, d, h, look, roof, storeys: 1, care: 0.7, working: false, doors: [], decks: [], lane: null, seed: 100 + id * 77, ...o });

/** The hall with an upper gallery: in at the back, up a ramp along the right wall, out over the gallery's front door. */
export function galleryHall(id = 0, look: BuildingLook = 'steel', roof: SiteRoof = 'monitor', o: Partial<SiteBuilding> = {}): SiteBuilding {
  const up = 5;
  const x = 7;
  const ground: SiteLane = {
    pts: [
      { x: -5, z: -39, y: 0, half: 3.1 },
      { x: -4.4, z: -33, y: 0, half: 3.2 },
      { x: 6.3, z: -28.4, y: 0, half: 3.2 },
      { x, z: -25.2, y: 0, half: 3.1 },
      { x, z: -24, y: 0, half: 3.1 },
    ],
    top: 4.6,
  };
  return base(id, look, roof, 26, 78, 12.6, {
    working: look === 'steel',
    care: 0.62,
    doors: [door(2, -5, 7.5, 6.2, true), door(0, x, 7, 5.6, true, up), door(0, -6, 5, 4.8), door(3, 12, 4.4, 4.4)],
    decks: [
      { x, z: -8, w: 7.6, d: 32, y0: 0, y1: up, rails: 2 | 8 },
      { x, z: 23.4, w: 9.6, d: 30.8, y0: up, y1: up, rails: 8 },
    ],
    lane: ground,
    lanes: [
      ground,
      { pts: [{ x, z: -24, y: 0, half: 3.1 }, { x, z: 8, y: up, half: 3.1 }, { x, z: 39, y: up, half: 3.1 }], top: up + 4.6 },
    ],
    ...o,
  });
}

/** Straight through on the ground floor. */
function through(id: number, look: BuildingLook, roof: SiteRoof, w: number, d: number, h: number, o: Partial<SiteBuilding> = {}): SiteBuilding {
  const y = Math.min(5.6, h - 1);
  return base(id, look, roof, w, d, h, { doors: [door(0, 0, 7.4, y, true), door(2, 0, 7.4, y, true), door(1, d * 0.2, 4, 3.8)], lane: { pts: [{ x: 0, z: -d / 2, y: 0, half: 3.2 }, { x: 0, z: d / 2, y: 0, half: 3.2 }], top: y - 0.2 }, ...o });
}

/** Every look with every roof it is likely to have. Laid out for the viewer by `layout`. */
export function samples(): SiteBuilding[] {
  return [
    galleryHall(0),
    through(1, 'brick', 'gable', 17, 48, 8.4, { care: 0.6 }),
    through(2, 'brick', 'saw', 26, 40, 7.4, { care: 0.75 }),
    through(3, 'ruin', 'gable', 20, 46, 9, { care: 0.25 }),
    through(4, 'modern', 'flat', 34, 52, 9.5, { care: 1, working: true }),
    through(5, 'concrete', 'saw', 30, 44, 8.6, { care: 0.55, working: true }),
    through(6, 'steel', 'gable', 24, 56, 10.5, { care: 0.35 }),
    through(7, 'ruin', 'saw', 28, 38, 7.6, { care: 0.4 }),
    base(8, 'brick', 'gable', 14, 26, 13, { storeys: 3, care: 0.85, doors: [door(0, 0, 3.4, 3.6)] }),
    base(9, 'brick', 'monitor', 22, 30, 8, { care: 0.45, doors: [door(0, -3, 4, 4.2), door(1, 4, 3.6, 3.8)] }),
    base(10, 'modern', 'flat', 40, 24, 8, { care: 1, storeys: 2, doors: [door(0, 12, 3, 3)] }),
    base(11, 'concrete', 'flat', 18, 28, 14, { storeys: 3, care: 0.5, doors: [door(1, 0, 4, 4)] }),
    base(12, 'steel', 'saw', 34, 22, 7, { care: 0.8, doors: [door(0, 8, 5, 4.6)] }),
    base(13, 'steel', 'gable', 46, 30, 8, { care: 0.6, working: true, doors: [door(0, -12, 5, 5), door(0, 10, 5, 5)] }),
    base(14, 'brick', 'gable', 30, 13, 7, { care: 0.7, doors: [door(0, 4, 3.6, 3.8)] }),
    base(15, 'ruin', 'flat', 20, 24, 10, { storeys: 2, care: 0.3, doors: [door(0, 0, 4, 4)] }),
  ];
}

/** Places samples in rows with room around them. */
export function layout(list: SiteBuilding[], across = 4): SiteBuilding[] {
  return list.map((b, i) => ({ ...b, x: ((i % across) - (across - 1) / 2) * 78, z: -Math.floor(i / across) * 120, rot: b.rot }));
}

/** Many random buildings, some with a road through them, for the check. */
export function randomSites(n: number, seed = 5): SiteBuilding[] {
  const r = stream(seed, 0x1177);
  const out: SiteBuilding[] = [];
  for (let i = 0; i < n; i++) {
    const look = (['brick', 'steel', 'concrete', 'modern', 'ruin'] as const)[i % 5];
    const roof = (['gable', 'monitor', 'saw', 'flat'] as const)[Math.floor(r() * 4)];
    const o: Partial<SiteBuilding> = { care: r(), working: r() < 0.5, seed: Math.floor(r() * 1e9), rot: r() * 6.28, x: (r() - 0.5) * 900, z: (r() - 0.5) * 900, y: r() * 30 };
    const h = 6.8 + r() * 7;
    const [w, d] = [14 + r() * 30, 18 + r() * 50];
    if (i % 4 === 0) out.push(galleryHall(i, look, roof, o));
    else if (i % 4 < 3) out.push(through(i, look, roof, w, d, h, o));
    else out.push(base(i, look, roof, w, d, h, { ...o, storeys: 1 + Math.floor(r() * 3), doors: [door(0, (r() - 0.5) * (w - 6), 3.6, 3.8), door(1, (r() - 0.5) * (d - 6), 4, 3.8)] }));
  }
  return out;
}

// ------------------------------------------------------------------ buildings of generated works

const KINDS: FloorKind[] = ['slab', 'polished', 'broken', 'cobbles', 'plate', 'dirt'];

/** A building of a type with a way through it on the ground floor, its size and floors from its own seed. */
export function typed(id: number, type: KitType, seed: number, o: Partial<SiteBuilding> = {}): SiteBuilding {
  const s = TYPE_SHAPES[type];
  const r = stream(seed, 0x6a17);
  const mid = ([a, b]: [number, number]) => a + (b - a) * (0.1 + r() * 0.8);
  const one = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const h = mid(s.h);
  const [w, d] = [mid(s.w), mid(s.d)];
  // As many floors as it carries, 4.8 m and more each.
  const most = Math.max(1, Math.min(s.floors[1], Math.floor((h - 1) / 4.9)));
  const n = Math.max(1, Math.min(most, s.floors[0] + Math.floor(r() * (most - s.floors[0] + 1))));
  const F = n > 1 ? Math.max(4.9, Math.min(6.4, h / n)) : h;
  const x = (r() - 0.5) * (w - 12);
  const y = Math.min(4.8, h - 1.2, n > 1 ? F - 0.6 : 9);
  return base(id, one(s.looks), one(s.roofs), w, d, h, {
    type, seed, storeys: n, care: 0.35 + r() * 0.6, working: r() < 0.6,
    floors: Array.from({ length: n }, (_, i) => ({ y: i * F, kind: i ? 'slab' as const : one(KINDS) })),
    doors: [door(0, x, 7.4, y, true), door(2, x, 7.4, y, true), door(1, d * 0.2, 4, 3.8), door(3, -d * 0.2, 4.4, 4)],
    lane: { pts: [{ x, z: -d / 2, y: 0, half: 3.2 }, { x, z: d / 2, y: 0, half: 3.2 }], top: y - 0.2 },
    ...o,
  });
}

/** Every type, `n` of each. */
export const typeSamples = (n = 2, seed = 40): SiteBuilding[] => (Object.keys(TYPE_SHAPES) as KitType[]).flatMap((t, i) => Array.from({ length: n }, (_, k) => typed(i * n + k, t, seed + i * 97 + k * 1013)));

/** Three floors and a basement: down a ramp, round through the basement, up a winding ramp to the first floor, and through a hole back to the ground. */
export function deepHall(id = 0, type: BuildingType = 'mill', look: BuildingLook = 'brick', roof: SiteRoof = 'saw', o: Partial<SiteBuilding> = {}): SiteBuilding {
  const half = 3.1;
  const [deep, up] = [5, 5.4];
  const p = (x: number, z: number, y: number) => ({ x, z, y, half });
  const s = { x: 8, z: -14, r: 8.5, half: 3.3, y0: -deep, y1: up, from: Math.PI / 2, turn: Math.PI * 3 };
  const turning = Array.from({ length: 49 }, (_, k) => {
    const a = s.from + (s.turn * k) / 48;
    return p(s.x + Math.sin(a) * s.r, s.z + Math.cos(a) * s.r, s.y0 + ((s.y1 - s.y0) * k) / 48);
  });
  const down: SiteLane = { pts: [p(-10, -32, 0), p(-10, -22, 0), p(-10, 10, -deep), p(-9, 16, -deep), p(-4, 20.5, -deep), p(3, 22, -deep), p(10, 20.5, -deep), p(15.3, 15, -deep), p(16.5, 8, -deep), p(16.5, -14, -deep)], top: 3.9 };
  return base(id, look, roof, 44, 64, 16, {
    type, storeys: 3, care: 0.6, working: true, basement: deep,
    floors: [{ y: -deep, kind: 'broken' }, { y: 0, kind: 'polished' }, { y: up, kind: 'slab' }, { y: up * 2, kind: 'slab' }],
    doors: [door(2, -10, 7.4, 4.8, true), door(0, -0.5, 7.4, 4.8, true), door(1, 18, 4, 3.8), door(0, 14, 5, 4)],
    decks: [{ x: -10, z: -6, w: 7.2, d: 32, y0: 0, y1: -deep, rails: 2 | 8 }],
    spirals: [s],
    holes: [
      { x: -0.5, z: 13, w: 8, d: 9, y: up, drop: true },
      { x: 10, z: 12, w: 12, d: 14, y: up * 2, drop: false },
      { x: 13, z: 12, w: 7, d: 9, y: up, drop: false },
      { x: 13, z: 12, w: 5, d: 6, y: 0, drop: false },
    ],
    lane: down,
    lanes: [down, { pts: turning, top: up + 3.9 }, { pts: [p(-0.5, -14, up), p(-0.5, 12, up)], top: up + 3.9 }, { pts: [p(-0.5, 12, 0), p(-0.5, 32, 0)], top: 4.4 }],
    ...o,
  });
}

/** Buildings with floors at random: every type, some with basements, holes, galleries and winding ramps. */
export function randomWorks(n: number, seed = 5): SiteBuilding[] {
  const r = stream(seed, 0x33b1);
  const types = Object.keys(TYPE_SHAPES) as KitType[];
  return Array.from({ length: n }, (_, i): SiteBuilding => {
    const o: Partial<SiteBuilding> = { rot: r() * 6.28, x: (r() - 0.5) * 900, z: (r() - 0.5) * 900, y: r() * 30 };
    const s = Math.floor(r() * 1e9);
    const type = types[(i + seed) % types.length];
    if (i % 5 === 4) return deepHall(i, type, TYPE_SHAPES[type].looks[0], TYPE_SHAPES[type].roofs[0], { ...o, seed: s, care: r() });
    const b = { ...typed(i, type, s), ...o };
    const F = b.floors![1]?.y ?? 0;
    // A gallery with a ramp up to it, a shaft through all floors, or an open pit to a basement beside the way.
    const [x, side] = [b.lane!.pts[0].x, b.lane!.pts[0].x > 0 ? -1 : 1];
    const far = side * (b.w / 2 - 4.2);
    if (Math.abs(far - x) < 8.5) return b;
    if (i % 5 === 1 && F) b.holes = b.floors!.slice(1).map((f) => ({ x: far, z: 0, w: 5, d: 8, y: f.y, drop: false }));
    if (i % 5 === 2) {
      b.basement = 4.8 + r();
      b.floors = [{ y: -b.basement, kind: 'broken' }, ...b.floors!];
      b.holes = [{ x: far, z: 0, w: 5, d: 8, y: 0, drop: r() < 0.5 }];
    }
    if (i % 5 === 3 && !F && b.h > 9.5) b.decks = [{ x: far, z: 0, w: 5, d: b.d - 6, y0: 4.9, y1: 4.9, rails: side > 0 ? 8 : 2 }];
    return b;
  });
}

/**
 * A works made by hand, for the viewer and for trying things out: two terraces
 * with a ramp, every kind of floor, marker, loose thing and machine, walls,
 * a bank and a rock face, and three buildings (one with floors and a basement).
 */
export function sampleWorks(): { works: SiteWorks; buildings: SiteBuilding[] } {
  const areas: SiteArea[] = [];
  const rect = (x0: number, z0: number, x1: number, z1: number, y: number, kind: FloorKind, o: Partial<SiteArea> = {}) =>
    areas.push({ id: areas.length, poly: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y, gx: 0, gz: 0, kind, films: [], inside: -1, ...o });
  const H = 3;
  const kinds: FloorKind[] = ['slab', 'cobbles', 'tarmac', 'polished', 'plate', 'broken', 'cinder', 'gravel', 'dirt', 'sand', 'coal', 'grating'];
  // The lower yard: strips of every floor side by side, fourteen metres each.
  kinds.forEach((k, i) => rect(-84 + i * 14, -40, -70 + i * 14, 0, 0, k, { films: [{ kind: 'oil', x: -78 + i * 14, z: -10, r: 1.8, k: 0.8 }, { kind: 'water', x: -76 + i * 14, z: -22, r: 2.6, k: 0.8 }, { kind: 'dust', x: -79 + i * 14, z: -32, r: 3, k: 0.8 }] }));
  rect(-84, 0, 85, 34, 0, 'slab', { films: [{ kind: 'oil', x: 4, z: 12, r: 2, k: 0.7 }, { kind: 'water', x: 30, z: 20, r: 3, k: 0.7 }] });
  // Up the ramp to the upper one.
  rect(-6, 34, 6, 64, 0, 'broken', { gz: H / 30 });
  rect(-84, 34, -6, 120, H, 'cobbles');
  rect(6, 34, 85, 120, H, 'tarmac');
  rect(-6, 64, 6, 120, H, 'slab');
  const steps: SiteStep[] = [
    { pts: [[-84, 34], [-6, 34]], top: [H, H], foot: [0, 0], kind: 'wall' },
    { pts: [[6, 34], [50, 34]], top: [H, H], foot: [0, 0], kind: 'bank' },
    { pts: [[50, 34], [85, 34]], top: [H, H], foot: [0, 0], kind: 'rock' },
    { pts: [[-6, 34], [-6, 64]], top: [H, H], foot: [0, H], kind: 'wall' },
    { pts: [[6, 34], [6, 64]], top: [H, H], foot: [0, H], kind: 'wall' },
  ];
  const m = (kind: SiteMarker['kind'], pts: [number, number, number][]): SiteMarker => ({ kind, pts, solid: kind === 'concrete' || kind === 'rail' || kind === 'tires' });
  const markers = [
    m('tape', [[-60, 0, 6], [-44, 0, 8], [-30, 0, 5], [-18, 0, 8]]), m('cones', [[-14, 0, 6], [-10, 0, 14], [-8, 0, 26]]), m('plastic', [[8, 0, 6], [22, 0, 6]]),
    m('concrete', [[26, 0, 6], [38, 0, 6], [46, 0, 10]]), m('rail', [[50, 0, 8], [66, 0, 8]]), m('tires', [[70, 0, 6], [76, 0, 10], [78, 0, 16]]),
    m('board', [[9, 0, 28], [12, 0, 26]]), m('rail', [[-5.4, 0, 34], [-5.4, H, 64]]), m('concrete', [[5.4, 0, 34], [5.4, H, 64]]), m('board', [[-9, H, 74], [-6, H, 76]]),
  ];
  const t = (kind: SiteLoose['kind'], x: number, z: number, n: number, y = 0, rot = 0.3): SiteLoose => ({ kind, x, y, z, rot, n, seed: Math.round(x * 31 + z * 7 + 900) });
  const loose = [t('pallets', 12, 14, 3), t('barrels', 20, 14, 5), t('boxes', 27, 14, 4), t('partition', 36, 15, 4, 0, 0), t('crates', 46, 15, 4), t('sacks', 55, 15, 3), t('barrels', -12, 80, 6, H), t('boxes', 10, 84, 5, H)];
  const k = (kind: SiteMachine['kind'], x: number, y: number, z: number, w: number, d: number, h: number, to: SiteMachine['to'] = null, rot = 0): SiteMachine => ({ kind, x, y, z, rot, w, d, h, to, seed: Math.round(x * 17 + z * 5 + 300) });
  const machines = [
    k('grab', -70, 0, 22, 4, 4, 9), k('conveyor', -56, 1, 26, 1.4, 1, 1, [-30, 7, 26]), k('sparks', -24, 0, 24, 2, 1, 2), k('steam', -18, 0, 26, 1, 1, 2),
    k('pour', 24, 0, 26, 3, 3, 4), k('press', 34, 0, 26, 2.6, 2, 4.4), k('fan', 42, 0, 26, 2.4, 1, 3), k('crane', 66, 8, 14, 22, 2.6, 1.6, [66, 8, 30]),
  ];
  const wear: SiteWorks['wear'] = [];
  for (let z = -60; z <= 118; z += 2) wear.push([Math.sin(z / 22) * (z < 30 ? 3 : 0.6), z < 34 ? 0 : z > 64 ? H : ((z - 34) * H) / 30, z, 0.8]);
  const buildings = [deepHall(100, 'mill', 'brick', 'saw', { x: -46, y: H, z: 82 }), typed(101, 'foundry', 8, { x: 40, y: H, z: 78, rot: 0.25 }), typed(102, 'silos', 9, { x: 76, y: H, z: 100 })];
  // The ground ends at the walls: the buildings draw their own floors.
  const cut = areas.flatMap((a) => buildings.reduce<[number, number][][]>((list, b) => {
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    return without(list, rectOf(0, 0, b.w, b.d).map(([x, z]) => [b.x + x * c + z * s, b.z - x * s + z * c] as [number, number]));
  }, [a.poly]).map((poly) => ({ ...a, poly, y: a.y + a.gz * (poly[0][1] - a.poly[0][1]) })));
  cut.forEach((a, n) => (a.id = n));
  return { works: { areas: cut, steps, markers, loose, machines, wear, style: { markers: ['tape', 'cones', 'concrete'], care: 0.6, seed: 5 } }, buildings };
}
