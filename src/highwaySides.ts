// What stands beside an expressway (highway.ts), as a plan without meshes:
// buildings that begin at deck height where the barriers hide the ground, low
// roofs where the road looks out over the city, the far skyline as cards, and
// parked or broken-down vehicles on lanes the stage never uses.
// highwayMesh.ts draws it.

import { box, edges, off } from './cityShape';
import type { CityPlan } from './cityBlocks';
import { sightTo } from './cityLandmarks';
import type { CityPart, CityVehicle, Kind, SmallThing } from './cityKit';
import { onStreet } from './cityStreets';
import { HighwayDeck, LANE, EDGE, headAt, toWorld, type Dir } from './highway';
import { clamp, stream } from './noise';

/** A building turned to the road: a part as the kit draws it, at the origin, and where it goes. */
export interface Beside {
  part: CityPart;
  x: number;
  z: number;
  rot: number;
}
export interface FarCard {
  x: number;
  z: number;
  rot: number;
  w: number;
  h: number;
  y: number;
  k: number;
}
export interface Sides {
  buildings: Beside[];
  /** Billboards on fronts: which building, which picture. */
  boards: { x: number; z: number; nx: number; nz: number; half: number; y0: number; y1: number; k: number }[];
  cards: FarCard[];
  vehicles: CityVehicle[];
  police: { x: number; y: number; z: number; rot: number }[];
  /** A transporter's tractor, unhitched, on the other side of the barrier from its trailer. */
  tractors: { x: number; y: number; z: number; rot: number }[];
  small: SmallThing[];
  /** Which way the mountain stands, seen down the view stretch (rad, as `Fuji`), or null. */
  mountain: number | null;
}

const SALT = 0xc3e1;
/** Buildings beside a hidden stretch reach this far down under the road (m). */
const FOOT = 6;
/** Nothing drawn in full stands further from the road than this; beyond FAR_FROM it is cards. */
const ROWS = [
  { from: 5, vary: 7, every: 21, skip: 0.2, wide: [6, 11], deep: [6, 9], high: [9, 24] },
  { from: 31, vary: 16, every: 34, skip: 0.18, wide: [9, 14], deep: [9, 13], high: [22, 62] },
  { from: 84, vary: 60, every: 72, skip: 0.2, wide: [11, 18], deep: [11, 17], high: [45, 115] },
] as const;
const FAR_FROM = 400;
const FAR_TO = 1050;

/** A stage without any streets: ground, and nothing on it yet. */
export function bareCity(all: CityPlan['box'], y: number, walk: number): CityPlan {
  return { city: 'tokyo', y, ground: () => y, flat: true, floor: true, reach: null, box: all, streets: [], lots: [], sites: [], squares: [], districts: [], sampleAt: () => 0, green: () => 0, shown: null, piers: [], lamps: [], cars: [], barriers: [], kit: null, walk };
}

/** The barriers themselves, by the car's reckoning, are walls (`RoadWalls`); this is all that stands beyond them. */
export function planSides(deck: HighwayDeck, seed: number, city: Pick<CityPlan, 'lots' | 'streets' | 'sites'>): Sides {
  // Among streets (cityBlocks.ts) this fills what those leave out, clear of every house and of the road down there.
  const among = city.streets.length > 0;
  const middles = city.streets.flatMap((s) => { const n = Math.ceil(s.at[s.at.length - 1] / 8); return Array.from({ length: n + 1 }, (_, k) => ({ ...onStreet(s, (s.at[s.at.length - 1] * k) / n), half: s.half + s.walk })); });
  const w = deck.road;
  const taken = (x: number, z: number, R: number): boolean => {
    if (city.lots.some((l) => Math.abs(l.x - x) + Math.abs(l.z - z) < 120 && off(l.pts, x, z) < R)) return true;
    if (city.sites.some((s) => Math.hypot(s.x - x, s.z - z) < Math.hypot(s.half, s.deep) + R)) return true;
    if (middles.some((m) => Math.hypot(m.x - x, m.z - z) < m.half + R)) return true;
    for (let i = 0; i < w.xs.length; i += 4) if (!deck.on(i) && Math.hypot(w.xs[i] - x, w.zs[i] - z) < R + 14) return true;
    return false;
  };
  const byStreets = (x: number, z: number): boolean => {
    if (among) for (let i = 0; i < w.xs.length; i += 10) if (!deck.ownLegs(i) && Math.hypot(w.xs[i] - x, w.zs[i] - z) < 420) return true;
    return false;
  };
  const r = stream(seed, SALT);
  const L = deck.laid;
  const ax = L.axis;
  const out: Sides = { buildings: [], boards: [], cards: [], vehicles: [], police: [], tractors: [], small: [], mountain: null };
  const spec = L.spec;
  // Seen from here the mountain must stand free: nothing over a low line of sight.
  const eyes: { x: number; z: number }[] = [];
  if (spec.mountain) {
    const { at, way, over = 420, aside = 0 } = spec.mountain;
    out.mountain = headAt(L, at + way * 40) + (way < 0 ? Math.PI : 0) + aside;
    for (let d = 0; d <= over; d += 60) eyes.push(toWorld(L, ax.place(at + way * d, ax.middle(at + way * d, -way as Dir))));
  }
  const mast = sightTo({ ...w, length: w.xs.length }, city.sites, (i) => deck.on(i));
  const cap = (x: number, z: number, wide: number): number => {
    let most = mast ? mast(x, z, wide) - 5 : Infinity;
    for (const e of eyes) {
      const [dx, dz] = [x - e.x, z - e.z];
      const d = Math.hypot(dx, dz);
      let a = Math.atan2(dx, dz) - out.mountain!;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      if (Math.abs(a) < 0.36 + wide / Math.max(d, 1)) most = Math.min(most, deck.deckY + 2 + Math.max(0, d - 40) * 0.03);
    }
    return most;
  };

  const placed: { x: number; z: number; r: number }[] = [];
  ROWS.forEach((row, n) => {
    for (const side of [-1, 1] as const) {
      for (let s = r() * 20; s < ax.n; ) {
        const [a, b, c, d, e, f, g] = [r(), r(), r(), r(), r(), r(), r()];
        const m = clamp(Math.round(s), 0, ax.n - 1);
        const open = ax.sides[side < 0 ? 0 : 1][m] === 'open' && !ax.roof[m];
        const hx = row.wide[0] + a * (row.wide[1] - row.wide[0]);
        const hz = row.deep[0] + b * (row.deep[1] - row.deep[0]);
        const at = s + hx;
        s += Math.max(row.every, 2 * hx) + (n ? c * row.every * 0.5 : c * 4);
        if (d < row.skip) continue;
        const o = ax.outer(at, side) + side * (row.from + e * row.vary + hz);
        const p = toWorld(L, ax.place(at, o));
        // The side it turns to the road looks back across the axis.
        const face = headAt(L, at) + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
        const R = Math.hypot(hx, hz);
        const [ux, uz, fx, fz] = [Math.cos(face), -Math.sin(face), Math.sin(face), Math.cos(face)];
        let free = !placed.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < (q.r + R) * 0.8);
        for (let i = -1; free && i <= 1; i += 0.5) for (const j of [-1, 0, 1]) if (deck.over(p.x + ux * hx * i + fx * hz * j, p.z + uz * hx * i + fz * hz * j, 0, 0, 0).gap < 3.2) free = false;
        if (!free) continue;
        const road = deck.deckY + ax.riseAt(at);
        const hidden = !open && deck.solidAt(at) && deck.screened(p.x, p.z, 260);
        if (among && taken(p.x, p.z, R)) continue;
        // (Seen from the streets as well: then it stands on the ground.)
        const foot = hidden && !byStreets(p.x, p.z) ? road - FOOT : deck.streetY;
        let h = row.high[0] + f * f * (row.high[1] - row.high[0]) + FOOT;
        h += road - FOOT - foot;
        // Where the road looks out: roofs well under its own height near by.
        if (open && n < 2) h = 4.4 + f * (road - foot - 5);
        const top = cap(p.x, p.z, R);
        if (foot + h > top) h = top - foot;
        if (h < 4.2) continue;
        const kind: Kind = n === 2 || h > 46 ? 'tower' : g < 0.36 && n === 0 && hx < 8.5 ? 'pencil' : g < 0.62 ? 'mansion' : 'office';
        // (Faces its sides away as well: any of them may be seen from another part of the road.)
        const pts = box(0, 0, 0, 1, hx, hz);
        const faces = edges(pts).map((q, i) => ({ ...q, role: i === 0 ? ('street' as const) : ('blind' as const), near: i === 0 ? row.from : 40, seen: true, under: foot }));
        const part: CityPart = { pts, x: 0, z: 0, fx: 0, fz: 1, hx, hz, y: foot, lo: foot, h: Math.round((h - 4) / 3.2) * 3.2 + 4, kind, seed: Math.floor(g * 1e6), front: false, low: false, district: 'avenue', lod: n === 0 ? 1 : 2, faces, roof: true, yard: null };
        out.buildings.push({ part, x: p.x, z: p.z, rot: face });
        placed.push({ x: p.x, z: p.z, r: R });
        if (n < 2 && !open && part.h > FOOT + 13 && c < (n ? 0.3 : 0.22)) {
          const half = Math.min(hx * 0.8, 6.5);
          const y1 = foot + part.h - 1.5;
          out.boards.push({ x: p.x + fx * hz, z: p.z + fz * hz, nx: fx, nz: fz, half, y0: y1 - half, y1, k: Math.floor(g * 400) % 4 });
        }
      }
    }
  });

  // Far off: a field of cards, each facing the road where it comes nearest.
  const near: { x: number; z: number }[] = [];
  for (let s = 0; s < ax.n; s += 40) near.push(toWorld(L, ax.place(s, 0)));
  if (among) for (let i = 0; i < w.xs.length; i += 40) if (!deck.ownLegs(i)) near.push({ x: w.xs[i], z: w.zs[i] });
  const [x0, x1] = [Math.min(...near.map((p) => p.x)) - FAR_TO, Math.max(...near.map((p) => p.x)) + FAR_TO];
  const [z0, z1] = [Math.min(...near.map((p) => p.z)) - FAR_TO, Math.max(...near.map((p) => p.z)) + FAR_TO];
  for (let gx = x0; gx < x1; gx += 165)
    for (let gz = z0; gz < z1; gz += 165) {
      const [a, b, c, d] = [r(), r(), r(), r()];
      const [x, z] = [gx + a * 120, gz + b * 120];
      let best = near[0];
      let dist = Infinity;
      for (const p of near) {
        const q = Math.hypot(p.x - x, p.z - z);
        if (q < dist) [dist, best] = [q, p];
      }
      if (dist < FAR_FROM || dist > FAR_TO || (among && taken(x, z, 160))) continue;
      const w = 150 + c * 110;
      const h = Math.min(60 + d * 75 + dist * 0.05, cap(x, z, w / 2) - deck.streetY + 1);
      if (h < 14) continue;
      out.cards.push({ x, z, rot: Math.atan2(best.x - x, best.z - z), w, h, y: deck.streetY - 2, k: Math.floor(a * 97 + b * 31) % 4 });
    }

  parked(deck, out, r);
  return out;
}

/** Vehicles on closed lanes, police cars where the way is closed, cones along the barriers and ramps. */
function parked(deck: HighwayDeck, out: Sides, r: () => number): void {
  const L = deck.laid;
  const ax = L.axis;
  const road = (s: number, off: number, side: Dir) => ({ ...toWorld(L, ax.place(s, off)), y: deck.deckY + ax.yAt(s, side, off) });
  const used = (s: number, side: Dir, pad: number) => L.marks.some((m, i) => !L.ramp[i] && Math.abs(m - s) < pad && L.offs[i] * side > -4);
  let n = 0;
  const flows = (s: number, side: Dir) => (L.spec.traffic ?? []).some((t) => t.side === side && s > Math.min(t.from, t.to) - 80 && s < Math.max(t.from, t.to) + 80);
  for (const j of L.spec.jumps ?? []) {
    const o = -j.side as Dir;
    const inner = ax.lanes[o < 0 ? 0 : 1][Math.round(j.at)] - 1;
    if (j.kind !== 'transporter' || used(j.at, o, 45) || (L.spec.traffic ?? []).some((t) => t.side === o && t.lanes.includes(inner) && (j.at - t.from) * (j.at - t.to) < 0)) continue;
    const way = L.marks[1] > L.marks[0] ? 1 : -1;
    out.tractors.push({ ...road(j.at + way * 16, o * (ax.gapAt(j.at) + EDGE + 1.5), o), rot: headAt(L, j.at) + (o > 0 ? Math.PI : 0) + 0.06 });
    n++;
  }
  const roll: CityVehicle['model'][] = ['van', 'cab', 'lightVan', 'minibus', 'pickup', 'cab'];
  for (const side of [-1, 1] as const)
    for (let s = 30 + r() * 40; s < ax.n - 20; s += 55 + r() * 95) {
      const [a, b] = [r(), r()];
      if (used(s, side, 45) || flows(s, side)) continue;
      const lanes = ax.lanes[side < 0 ? 0 : 1][Math.round(s)];
      const off = side * (ax.gapAt(s) + EDGE + (Math.floor(a * lanes) + 0.5) * LANE);
      out.vehicles.push({ ...road(s, off, side), rot: headAt(L, s) + (side > 0 ? Math.PI : 0) + (b < 0.25 ? (a - 0.5) * 1.2 : 0), gx: 0, gz: 0, model: roll[n % roll.length], seed: Math.floor(b * 1e6) });
      n++;
    }
  // Behind each closed line: a police car, turned to those who come.
  for (const h of L.hairpins) {
    const p = road(h.at + h.way * (h.r + 9), 3.2, 1);
    out.police.push({ ...p, rot: headAt(L, h.at) + 1.9 });
  }
  for (const line of L.closures) {
    if (line.length > 24) continue; // (A hairpin's.)
    const [s, off] = line[line.length >> 1];
    // Beyond the line, seen from the way: the other side of it from the nearest of its steps.
    let [best, at] = [Infinity, 0];
    L.marks.forEach((m, i) => {
      const d = Math.hypot(m - s, L.offs[i] - off);
      if (d < best) [best, at] = [d, i];
    });
    const side: Dir = off < 0 ? -1 : 1;
    const away = Math.sign(off - L.offs[at]) || 1;
    const o = off + away * 3.4;
    const [i, e] = [ax.gapAt(s) + 1.3, Math.abs(ax.outer(s, side)) - 1.3];
    if (Math.abs(o) > i && Math.abs(o) < e && line.length > 6) out.police.push({ ...road(s, o, side), rot: headAt(L, s) + away * 0.6 + (deck.laid.marks[at] > s ? Math.PI : 0) });
  }
  for (const j of deck.ramps) {
    const w = deck.road;
    const cone = (u: number, q: number) => {
      const i = j.i + Math.round(u);
      const y = w.ys[i] - w.bank[i] * q;
      out.small.push({ kind: 'cone', x: w.xs[i] - w.dzs[i] * q, y, z: w.zs[i] + w.dxs[i] * q, rot: u });
    };
    // A taper of cones to both sides of its foot, and along the side the others pass.
    for (let k = 0; k < 6; k++) for (const s of [-1, 1]) {
      const q = j.q + s * (j.half + 0.55 + k * 0.05);
      if (q > -w.walls!.left[j.i] + 0.5 && q < w.walls!.right[j.i] - 0.5) cone(-1 + k * 3.4, q);
    }
  }
}
