// Painted lines on the paved roads of the era-2 lands. Japan: white edge
// lines, and a centre line that is solid amber on the pass and through bends
// (no overtaking) and dashed white on the straights. The industrial lands get
// the same layout in worn white. Narrow lanes have none, and they break where
// a side street or an alley joins.
//
// The lines are laid into the road ribbon's own drape, so they wear its
// texture (cracks show through the paint) and cost no draw calls. No random
// rolls: the wear comes from noise, so nothing else in the world moves.

import * as THREE from 'three';
import type { Biome } from './biomes';
import type { Fabric } from './fabric';
import type { Drape, DV } from './ground';
import { clamp, fbm, lerp, smoothstep } from './noise';
import type { GB } from './structures';
import { toWorld } from './townKit';

/** Narrower than this (half width, m): no edge lines, or no centre line. */
const EDGE_MIN = 2.6;
const CENTRE_MIN = 2.68;
/** Edge lines sit this far inside the road's edge; all lines are this wide (m). */
const EDGE_IN = 0.42;
const WIDTH = 0.15;
/** Above the road ribbon (m). */
const LIFT = 0.012;
/** The heading has turned this much over 32 m: a bend. */
const BEND = 0.22;

const WHITE = new THREE.Color(0xe4e4da);
const AMBER = new THREE.Color(0xeaa418);

/** Where the lines stop for a mouth: samples [a, b], on `side` (0: every line). */
interface Gap {
  a: number;
  b: number;
  side: number;
}

export interface LineRoad {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
  nearestIndex(x: number, z: number): number;
}

/** One cross-section of the road ribbon. */
export interface LineRow {
  i: number;
  x: number;
  z: number;
  /** Unit vector across the road (towards side +1). */
  sx: number;
  sz: number;
  hw: number;
  /** The ribbon's colour in the middle here, and how shaded it is. */
  rgb: number[];
  shade: number;
  /** Furthest out a line may lie (bridge decks are narrower). */
  reach: number;
}

export const hasLines = (b: Biome): boolean => b.family === 'japan' || b.family === 'industrial' || b.family === 'megacity';

const gapCache = new WeakMap<Fabric, Gap[]>();

/** The side streets' and alleys' mouths of one fabric. */
function gapsOf(f: Fabric, road: LineRoad): Gap[] {
  let out = gapCache.get(f);
  if (out) return out;
  out = [];
  for (const s of f.streets) {
    // (V2: one that was not built leaves the lines whole.)
    if (s.run?.drop && !s.mouth) continue;
    if (s.mouth) {
      // V1: the edge line stops where the corners of the mouth begin; the others run on past it.
      out.push({ a: Math.floor(s.mouth.a) - 1, b: Math.ceil(s.mouth.e) + 1, side: s.mouth.hand });
      continue;
    }
    const side = Math.sign((s.x1 - road.xs[s.i]) * -road.dzs[s.i] + (s.z1 - road.zs[s.i]) * road.dxs[s.i]) || 1;
    out.push({ a: s.i - 6, b: s.i + 6, side: 0 }, { a: s.i - 9, b: s.i + 9, side });
  }
  // Alleys between the houses of the front row (nipponLanes.ts paves them).
  for (const side of [1, -1]) {
    const row = f.plots.filter((p) => p.row === 0 && p.side === side && p.density >= 0.42 && p.kind !== 'field').sort((a, b) => a.i - b.i);
    for (let k = 1; k < row.length; k++) {
      const A = row[k - 1];
      const B = row[k];
      // Which end of each plot faces the other.
      const way = Math.sign((B.x - A.x) * Math.cos(A.rot) - (B.z - A.z) * Math.sin(A.rot)) || 1;
      const p = toWorld(A.x, A.z, A.rot, (way * A.w) / 2, A.d / 2);
      const q = toWorld(B.x, B.z, B.rot, (-way * B.w) / 2, B.d / 2);
      const wide = Math.hypot(q.x - p.x, q.z - p.z);
      if (wide <= 2.2 || wide >= 14) continue;
      const i = road.nearestIndex(p.x, p.z);
      const j = road.nearestIndex(q.x, q.z);
      if (i >= 0 && j >= 0 && Math.abs(i - j) < 24) out.push({ a: Math.min(i, j), b: Math.max(i, j), side });
    }
  }
  gapCache.set(f, out);
  return out;
}

/** Paints the lines of one road. `fabrics` gives what stands beside it (for the mouths). */
export class RoadLines {
  constructor(
    private road: LineRoad,
    private fabrics: () => Iterable<Fabric>,
  ) {}

  private open(i: number, side: number): boolean {
    for (const f of this.fabrics()) for (const g of gapsOf(f, this.road)) if (i >= g.a && i <= g.b && (g.side === 0 || g.side === side)) return false;
    return true;
  }

  private bend(i: number): boolean {
    const r = this.road;
    const head = (k: number) => {
      const j = clamp(k, 0, r.dxs.length - 1);
      return r.dxs[j] === undefined ? NaN : Math.atan2(r.dxs[j], r.dzs[j]);
    };
    for (let j = i - 20; j <= i + 20; j += 10) {
      const t = head(j + 16) - head(j - 16);
      if (Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) > BEND) return true;
    }
    return false;
  }

  /**
   * The lines from row `p` to row `q` of the ribbon, into its drape. `flat`
   * is the lift over a bridge deck (straight, not draped), else undefined.
   */
  paint(drape: Drape, b: Biome, p: LineRow, q: LineRow, flat?: number): void {
    const jp = b.family === 'japan' || b.family === 'megacity';
    const hw = Math.min(p.hw, q.hw);
    if (hw < EDGE_MIN) return;
    // Slush and fallen leaves half cover them.
    const cover = b.precip === 'snow' ? 0.45 : 1 - 0.3 * (b.leaves ?? 0);
    const len = q.i - p.i;
    if (!(len > 0)) return;
    const strip = (from: number, to: number, off: (w: number) => number, col: THREE.Color, line: number) => {
      const mid = (from + to) / 2;
      // Worn: patchy, in places down to almost nothing.
      const wear = smoothstep(0.0, 0.55, fbm(mid / 13, line * 7.3, b.seed + 181, 2));
      const k = (jp ? 0.92 - 0.6 * wear : 0.62 - 0.55 * wear) * cover;
      if (k < 0.14) return;
      const at = (s: number, edge: number): DV => {
        const f = (s - p.i) / len;
        const w = lerp(p.hw, q.hw, f);
        const half = w + 0.9;
        const reach = lerp(p.reach, q.reach, f);
        const o = clamp(off(w), -reach, reach) + edge * (WIDTH / 2);
        const shade = lerp(p.shade, q.shade, f);
        const c = [0, 1, 2].map((n) => lerp(lerp(p.rgb[n], q.rgb[n], f), (n === 0 ? col.r : n === 1 ? col.g : col.b) * shade, k));
        return { x: lerp(p.x, q.x, f) + lerp(p.sx, q.sx, f) * o, z: lerp(p.z, q.z, f) + lerp(p.sz, q.sz, f) * o, a: [c[0], c[1], c[2], (o + half) / (2 * half), s / 18] };
      };
      const a0 = at(from, -1);
      const b0 = at(from, 1);
      const a1 = at(to, -1);
      const b1 = at(to, 1);
      if (flat !== undefined) {
        drape.flat(a0, b0, a1, flat);
        drape.flat(b0, b1, a1, flat);
      } else {
        drape.tri(a0, b0, a1);
        drape.tri(b0, b1, a1);
      }
    };
    const was = drape.lift;
    drape.lift = was + LIFT;
    const mid = Math.round((p.i + q.i) / 2);
    for (const side of [-1, 1]) if (this.open(mid, side)) strip(p.i, q.i, (w) => side * (w - EDGE_IN), WHITE, side + 2);
    if (hw >= CENTRE_MIN && this.open(mid, 9)) {
      if (jp && (b.id === 'touge' || this.bend(mid))) strip(p.i, q.i, () => 0, AMBER, 5);
      else {
        // Dashes: 4 m on, 4 m off (industry: further apart).
        const period = jp ? 8 : 12;
        for (let s = Math.floor(p.i / period) * period; s < q.i; s += period) {
          const from = Math.max(s, p.i);
          const to = Math.min(s + 4, q.i);
          if (to > from) strip(from, to, () => 0, WHITE, 5);
        }
      }
    }
    drape.lift = was;
  }
}

/** Lines down a side street (townKitMesh.ts): `at(t, off)` is its surface, t 0..1 along. */
export function streetLines(gb: GB, at: (t: number, off: number) => [number, number, number], len: number, half: number, japan: boolean): void {
  if (half < EDGE_MIN) return;
  const paint = japan ? 0xd6d6ce : 0x9a9a96;
  const lifted = (t: number, off: number): [number, number, number] => {
    const p = at(t, off);
    return [p[0], p[1] + 0.02, p[2]];
  };
  const n = Math.max(1, Math.ceil(len / 2));
  const seg = (t0: number, t1: number, off: number) => gb.quadW(lifted(t0, off - WIDTH / 2), lifted(t0, off + WIDTH / 2), lifted(t1, off + WIDTH / 2), lifted(t1, off - WIDTH / 2), paint);
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    for (const s of [-1, 1]) seg(t0, t1, s * (half - EDGE_IN));
    if (half >= CENTRE_MIN && i % 3 !== 2) seg(t0, t1, 0);
  }
}
