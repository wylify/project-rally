// How the road comes to a harbor works: brought alongside the shore, and near
// enough to it, just before the gate (stage.ts `layPlannedSite`).

import type { Coast } from './coast';
import { clamp } from './noise';
import { harborDepth } from './worksHarborPlan';
import type { SiteKind } from './siteTypes';

export interface ShoreRun {
  /** Road before the gate: metres, and how far it turns on them (rad, + to the left). */
  legs: { len: number; turn: number }[];
  /** Metres from the way in to the quay's edge. */
  shore: number;
}

/** No tighter than this (m). */
const R = 48;
/** How far a quay may stand out into the sea, or be cut into the land, on the whole (m). */
const FILL = 34;
const CUT = 40;

/** From (x, z) heading `h` to a quay some `len` m long; null: the shore is too far off or too crooked there. */
export function shoreRun(coast: Coast, kind: SiteKind, x: number, z: number, h: number, len: number, q: number): ShoreRun | null {
  const depth = harborDepth(kind);
  if (!depth) return null;
  const { side } = coast;
  // (A road that has turned about more than once counts on.)
  const turns = Math.round(h / (2 * Math.PI)) * 2 * Math.PI;
  h -= turns;
  // The even line that fits the shore along it best.
  const line = (from: number): { g: number; at: (zz: number) => number; off: number } => {
    const n = 16;
    let [sx, sz, sxz, szz] = [0, 0, 0, 0];
    const pts: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const zz = from + (len * i) / n;
      const xx = coast.shoreX(zz);
      pts.push([xx, zz - from]);
      [sx, sz, sxz, szz] = [sx + xx, sz + zz - from, sxz + xx * (zz - from), szz + (zz - from) ** 2];
    }
    const m = n + 1;
    const b = clamp((m * sxz - sx * sz) / (m * szz - sz * sz), -0.8, 0.8);
    const a = (sx - b * sz) / m;
    return { g: Math.atan(b), at: (zz) => a + b * (zz - from), off: Math.max(...pts.map(([px, pz]) => Math.abs(px - a - b * pz))) };
  };
  const walk = (legs: ShoreRun['legs']): { x: number; z: number } => {
    let [px, pz, ph] = [x, z, h];
    for (const l of legs) for (let i = 0; i < l.len; i++) {
      ph += l.turn / l.len;
      px += Math.sin(ph);
      pz += Math.cos(ph);
    }
    return { x: px, z: pz };
  };
  const arc = (turn: number) => ({ len: Math.max(1, Math.round(Math.abs(turn) * R)), turn });
  let shift = 0;
  let best: ShoreRun | null = null;
  let ahead = z + 90;
  // (Where it gets to depends on how it goes there: put right once or twice.)
  for (let pass = 0; pass < 8; pass++) {
    const guess = line(ahead);
    let legs: ShoreRun['legs'];
    if (Math.abs(shift) < 6) legs = [arc(guess.g - h), { len: 16, turn: 0 }];
    else {
      const lean = guess.g + Math.sign(shift) * clamp(Math.abs(shift) / 80, 0.3, 1.05) * side;
      const by = Math.abs(lean - guess.g);
      // (Its two bends bring it over some of the way by themselves.)
      const along = Math.abs(shift) / Math.sin(by) - 2 * R * Math.tan(by / 2);
      if (along < 0) continue;
      legs = [arc(lean - h), { len: Math.max(8, Math.round(along)), turn: 0 }, arc(guess.g - lean), { len: 16, turn: 0 }];
    }
    legs = legs.filter((l) => Math.abs(l.turn) > 0.02 || l.turn === 0);
    const e = walk(legs);
    ahead = e.z;
    const real = line(e.z);
    if (real.off > 95) return null;
    const D = (real.at(e.z + len / 2) - (e.x + Math.tan(guess.g) * (len / 2))) * side * Math.cos(guess.g);
    const [lo, hi] = [depth[0] - FILL, depth[1] + CUT];
    if (D >= lo && D <= hi && Math.abs(real.g - guess.g) < 0.2) {
      best = { legs, shore: Math.round(clamp(D + (q * 1.3 - 0.5) * 26, Math.max(depth[0], D - CUT), Math.min(depth[1], D + FILL)) / 5) * 5 };
      break;
    }
    shift += D < lo ? D - lo - 6 : D > hi ? D - hi + 6 : 0;
    if (Math.abs(shift) > 420) return null;
  }
  return best;
}

/** So far from the sea an inland works has room to either side (m). */
export const INLAND = 130;

/** From a heading `h` away from the sea, `by` metres farther in; every other try steeper. */
export function inlandRun(coast: Coast, h: number, by: number, tries: number): ShoreRun['legs'] {
  h -= Math.round(h / (2 * Math.PI)) * 2 * Math.PI;
  const lean = -coast.side * [0.8, 1.15, 0.6, 1.35][tries % 4];
  const turn = lean - h;
  const l = Math.max(1, Math.round(Math.abs(turn) * R));
  // (The bend does some of it already.)
  let got = 0;
  for (let i = 0; i < l; i++) got -= Math.sin(h + (turn * (i + 1)) / l) * coast.side;
  return [{ len: l, turn }, { len: Math.max(8, Math.round((by - got) / Math.sin(Math.abs(lean)))), turn: 0 }];
}
