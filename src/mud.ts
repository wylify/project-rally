// Mud: pools and very muddy spots, shared by rally stages, endless roads and
// trails. Everything here is plain data and maths (no drawing: mudMesh.ts).
//
//  - MudLand: how muddy a landscape gets (one line on a biome, see biomes.ts
//    `mud`, or on a trail landscape, trail/biomes.ts).
//  - MudPatch: one pool, an ellipse with a wobbly edge, a depth and a colour.
//  - placeMud: lays pools over a stretch of road. The road (or trail) only
//    supplies its centreline, the land's height and a veto (`MudRoad`,
//    `MudPlan`), so any track can have mud.
//  - MudField: the pools of a track, in a grid, for a cheap lookup per wheel.
//  - mudSurface / mudDrag: what the tyres feel in it (vehicle.ts).
//
// Adding mud to a landscape: give its biome a `mud` line (amount, colour,
// depth). Stages, endless roads and trails pick it up from there.

import type { Biome, Surface } from './biomes';
import { clamp } from './noise';

/** How muddy a landscape gets. */
export interface MudLand {
  /** Pools per km when the ground is soaked (about half as many when dry). */
  amount: number;
  /** Colour of the wet mud. */
  color: number;
  /** Depth of the deepest pools when soaked (m; dry ones are shallower). */
  depth: number;
  /** How dark the mud reads against the ground it lies on, at most (its
   *  brightness over the ground's; default 0.86): nearer 1 on dry, pale
   *  ground, lower where the mud is rich and wet (jungle, peat). */
  dark?: number;
}

/** One pool of mud: an ellipse `ax` long (half, along `rot`) and `az` wide
 *  (half), its edge wobbling with `seed`. */
export interface MudPatch {
  x: number;
  z: number;
  ax: number;
  az: number;
  /** sin and cos of its heading (atan2(dx, dz) of its long axis). */
  s: number;
  c: number;
  /** Depth of the soft stuff in its middle (m). */
  depth: number;
  /** 0..1: phase of its wobbly edge. */
  seed: number;
  color: number;
  /** As MudLand.dark (absent: the default). */
  dark?: number;
  /** How much it lies on the road (1) or off it (0), for the drawing. */
  on: number;
  /** Who placed it (a streamed piece's index, or -1). */
  owner: number;
}

/** The mud a biome (as dressed for its season and weather) has: none where
 *  the ground is frozen, snowed over or sand. */
export function mudLandOf(b: Biome, own?: MudLand | null): MudLand | null {
  const land = own === undefined ? b.mud : own;
  if (!land || land.amount <= 0) return null;
  if (b.groundKind === 'snow' || b.roadKind === 'snow' || b.groundKind === 'sand') return null;
  if (b.ice && b.ice.amount > 0) return null;
  return land;
}

/** How wet the ground is for mud (0..1): the weather's or the season's. */
export function mudWetness(b: Biome): number {
  return clamp(Math.max(b.wet ?? 0, b.damp ?? 0, 0.15), 0, 1);
}

/** Pools per km, their depth and size for a landscape at a wetness: more,
 *  deeper and bigger when wet; fewer, smaller and firmer when dry. */
export function mudScale(land: MudLand, wet: number): { perKm: number; depth: number; size: number } {
  return { perKm: land.amount * (0.45 + 0.65 * wet), depth: land.depth * (0.5 + 0.5 * wet), size: 0.78 + 0.32 * wet };
}

// ---------------------------------------------------------------- the edge

const TAU = Math.PI * 2;

/** Radius of the edge at angle `th` (in the pool's own stretched frame), about 1. */
function edge(th: number, seed: number): number {
  return 1 + 0.13 * Math.sin(3 * th + seed * TAU) + 0.07 * Math.sin(5 * th + seed * 17.3);
}

/** The edge point at angle `th`, in world space (for drawing). */
export function mudEdge(p: MudPatch, th: number, k = 1): { x: number; z: number } {
  const r = edge(th, p.seed) * k;
  const a = Math.cos(th) * p.ax * r;
  const c = Math.sin(th) * p.az * r;
  return { x: p.x + p.s * a + p.c * c, z: p.z + p.c * a - p.s * c };
}

/** Share of the depth at a point: 1 in the middle, easing to 0 at the edge. */
const RIM = 0.45;
function falloff(q: number): number {
  const t = clamp((1 - q) / RIM, 0, 1);
  return t * t * (3 - 2 * t);
}

/** Depth of the patch at (x, z) (0 outside). */
export function patchDepth(p: MudPatch, x: number, z: number): number {
  const ex = x - p.x;
  const ez = z - p.z;
  const u = (ex * p.s + ez * p.c) / p.ax;
  const v = (ex * p.c - ez * p.s) / p.az;
  const q2 = u * u + v * v;
  // (The edge wobbles at most 1.2 out.)
  if (q2 >= 1.44) return 0;
  const q = Math.sqrt(q2) / edge(Math.atan2(v, u), p.seed);
  return q >= 1 ? 0 : p.depth * falloff(q);
}

// ---------------------------------------------------------------- the lookup

const CELL = 16;
const cellKey = (i: number, j: number) => (i + 32768) * 65536 + (j + 32768);

/** The pools of a track. Each is listed in every grid cell its box touches,
 *  so a lookup reads one cell (usually empty). */
export class MudField {
  readonly patches: MudPatch[] = [];
  private cells = new Map<number, MudPatch[]>();

  get count(): number {
    return this.patches.length;
  }

  add(p: MudPatch): void {
    this.patches.push(p);
    const r = Math.max(p.ax, p.az) * 1.22;
    for (let i = Math.floor((p.x - r) / CELL); i <= Math.floor((p.x + r) / CELL); i++)
      for (let j = Math.floor((p.z - r) / CELL); j <= Math.floor((p.z + r) / CELL); j++) {
        const k = cellKey(i, j);
        const l = this.cells.get(k);
        if (l) l.push(p);
        else this.cells.set(k, [p]);
      }
  }

  /** Forgets the pools a streamed piece placed. */
  drop(owner: number): void {
    if (!this.patches.some((p) => p.owner === owner)) return;
    const keep = this.patches.filter((p) => p.owner !== owner);
    this.patches.length = 0;
    this.cells.clear();
    for (const p of keep) this.add(p);
  }

  /** Depth of mud at (x, z): 0 almost everywhere. */
  at(x: number, z: number): number {
    if (!this.patches.length) return 0;
    const l = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return 0;
    let best = 0;
    for (const p of l) {
      const d = patchDepth(p, x, z);
      if (d > best) best = d;
    }
    return best;
  }

  /** Any pool within `r` of (x, z) (centre to edge, roughly)? */
  near(x: number, z: number, r: number): boolean {
    for (let i = this.patches.length - 1; i >= 0 && i >= this.patches.length - 60; i--) {
      const p = this.patches[i];
      const reach = r + Math.max(p.ax, p.az);
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < reach * reach) return true;
    }
    return false;
  }

  /** Pools whose box reaches into [x0, x1] x [z0, z1]. */
  inBox(x0: number, z0: number, x1: number, z1: number): MudPatch[] {
    return this.patches.filter((p) => {
      const r = Math.max(p.ax, p.az) * 1.22;
      return p.x + r >= x0 && p.x - r <= x1 && p.z + r >= z0 && p.z - r <= z1;
    });
  }
}

// ---------------------------------------------------------------- the feel

/** Rolling drag in mud at a depth (fraction of the load): it holds a car back
 *  at any speed, so pulling away in it is hard work. */
export function mudRolling(depth: number): number {
  return 0.05 + 0.55 * clamp(depth, 0, 0.35);
}

const surfs = new Map<Surface, Surface[]>();
const BUCKETS = 4;
const BUCKET_DEPTH = 0.3;

/**
 * The surface of mud `depth` deep over ground `under` (cached: the same
 * object for the same ground and depth band). Its name, "mud", is what the
 * tyres (tires.ts), sounds and spray go by.
 */
export function mudSurface(under: Surface, depth: number): Surface {
  let list = surfs.get(under);
  if (!list) surfs.set(under, (list = []));
  const k = Math.min(BUCKETS - 1, Math.floor((depth / BUCKET_DEPTH) * BUCKETS));
  let s = list[k];
  if (!s) {
    const d = ((k + 0.5) / BUCKETS) * BUCKET_DEPTH;
    // Slick: the ground's grip, less a good part, the more so the deeper.
    const grip = clamp(under.grip * (0.62 - d) + 0.03, 0.28, 0.58);
    s = list[k] = { name: 'mud pool', grip, rolling: mudRolling(d), slipPeak: 0.23, falloff: 0.76, bumpiness: Math.max(0.02, under.bumpiness * 0.6) };
  }
  return s;
}

/** Thicker than water: what mud `depth` deep does against a tyre moving at
 *  `speed` (m/s), as a deceleration of the quarter of the car on it
 *  (m/s², times the car's own `mudDrag`). Mostly grows with the square of the
 *  speed, so a pool takes about the same share of speed at any speed. */
export const MUD_LINEAR = 0.3;
export const MUD_SQUARE = 0.11;
export const MUD_CAP = 26;
export function mudDrag(depth: number, speed: number): number {
  const d = Math.min(depth, 0.35);
  return Math.min(MUD_CAP, d * (MUD_LINEAR * speed + MUD_SQUARE * speed * speed));
}

/** The wheels sink this share of the depth into it. */
export const MUD_SINK = 0.4;

// ---------------------------------------------------------------- placing

/** What placeMud needs of a road. */
export interface MudRoad {
  readonly xs: ArrayLike<number>;
  readonly zs: ArrayLike<number>;
  readonly ys: ArrayLike<number>;
  readonly dxs: ArrayLike<number>;
  readonly dzs: ArrayLike<number>;
  halfAt(i: number): number;
  /** The land's height, for finding low ground (need not include the road). */
  landAt(x: number, z: number): number;
}

/** Where across the road a pool may lie: weights of each kind of spot. */
export interface MudSpots {
  /** On the road, anywhere across it. */
  road?: number;
  /** On a verge, just off the road. */
  verge?: number;
  /** On the line cars take (`lineAt`). */
  line?: number;
  /** Just off that line, to one side or the other: through it or round it. */
  off?: number;
  /** In the lowest ground near the road (bogs, hollows): bigger. */
  open?: number;
}

export interface MudPlan {
  /** Samples [lo, hi) to place over. */
  lo: number;
  hi: number;
  land: MudLand;
  wet: number;
  spots: MudSpots;
  /** Sideways offset of the line cars take at sample i (default: the middle). */
  lineAt?: (i: number) => number;
  /** Whether a pool `r` across may lie at (x, z) by sample i. */
  allow: (i: number, x: number, z: number, r: number) => boolean;
  owner?: number;
  /** More (> 1) or fewer pools than the land has. */
  more?: number;
}

const SPOT_KINDS = ['road', 'verge', 'line', 'off', 'open'] as const;
type SpotKind = (typeof SPOT_KINDS)[number];

/**
 * Lays pools of mud over samples [lo, hi) of a road and adds them to `field`.
 * Water gathers in the dips: each pool walks down the road to the bottom of
 * the dip it starts in, and lies where the land across is low, never on a
 * hump or a steep face. Uses only `rng` (give mud its own stream, so nothing
 * else on the road moves).
 */
export function placeMud(road: MudRoad, plan: MudPlan, rng: () => number, field: MudField): MudPatch[] {
  const placed: MudPatch[] = [];
  const { lo, hi, land } = plan;
  if (hi - lo < 20) return placed;
  const sc = mudScale(land, plan.wet);
  const count = Math.floor((sc.perKm * (plan.more ?? 1) * (hi - lo)) / 1000 + rng());
  const spots = SPOT_KINDS.filter((k) => (plan.spots[k] ?? 0) > 0);
  const total = spots.reduce((s, k) => s + plan.spots[k]!, 0);
  if (!count || !total) return placed;
  const pick = (r: number): SpotKind => {
    for (const k of spots) if ((r -= plan.spots[k]! / total) <= 0) return k;
    return spots[spots.length - 1];
  };
  const n = road.ys.length;
  for (let c = 0, tries = 0; c < count && tries < count * 8; tries++) {
    // (Every draw is made whatever happens, so one pool's fate never moves the next.)
    const r0 = rng();
    const kind = pick(rng());
    const rs = [rng(), rng(), rng(), rng(), rng()];
    let i = Math.floor(lo + r0 * (hi - lo));
    // Down to the bottom of the dip.
    for (let s = 0; s < 8; s++) {
      const a = Math.max(lo, i - 3);
      const b = Math.min(hi - 1, i + 3, n - 1);
      const j = road.ys[b] < road.ys[a] ? b : a;
      if (j === i || road.ys[j] >= road.ys[i] - 0.02) break;
      i = j;
    }
    const hw = road.halfAt(i);
    const line = plan.lineAt ? plan.lineAt(i) : 0;
    const big = kind === 'open' ? 1.5 : kind === 'verge' ? 0.8 : 1;
    let ax = (2.2 + rs[0] * 2.6) * sc.size * big;
    let az = (1.3 + rs[1] * 1.3) * sc.size * big;
    let off: number;
    switch (kind) {
      case 'road':
        az = Math.min(az, hw * 0.85);
        off = (rs[2] * 2 - 1) * Math.max(0, hw - az * 0.6);
        break;
      case 'verge':
        off = (rs[2] < 0.5 ? -1 : 1) * (hw + 0.6 + az * 0.7);
        break;
      case 'line':
        off = line + (rs[2] * 2 - 1) * 0.8;
        break;
      case 'off':
        // Beside the line, on its lower side: drivers choose through or round.
        off = line + (rs[2] < 0.5 ? -1 : 1) * (az + 1.6 + rs[3] * 1.4);
        break;
      default: {
        // The lowest of a few spots out to either side.
        let best = Infinity;
        off = 0;
        for (let k = -3; k <= 3; k++) {
          const o = k * (hw + 4) * 0.5 + (rs[3] - 0.5) * 2;
          const h = road.landAt(road.xs[i] - road.dzs[i] * o, road.zs[i] + road.dxs[i] * o);
          if (h < best) {
            best = h;
            off = o;
          }
        }
      }
    }
    const x = road.xs[i] - road.dzs[i] * off;
    const z = road.zs[i] + road.dxs[i] * off;
    // Low ground only: not on a hump, not on a steep face. (On the road, as
    // the road runs; off it, as the land lies.)
    const onRoad = kind === 'road' || kind === 'line';
    let rel = 0;
    let steep = 0;
    if (onRoad || kind === 'off') {
      const a = Math.max(0, i - 6);
      const b = Math.min(n - 1, i + 6);
      rel = road.ys[i] - (road.ys[a] + road.ys[b]) / 2;
      steep = Math.max(Math.abs(road.ys[b] - road.ys[i]), Math.abs(road.ys[a] - road.ys[i])) / 6;
    } else {
      const R = Math.max(ax, az) + 1.5;
      const h0 = road.landAt(x, z);
      let ring = 0;
      for (let k = 0; k < 6; k++) {
        const th = (k / 6) * TAU;
        const h = road.landAt(x + Math.cos(th) * R, z + Math.sin(th) * R);
        ring += h / 6;
        steep = Math.max(steep, Math.abs(h - h0) / R);
      }
      rel = h0 - ring;
    }
    const loose = kind === 'verge' || kind === 'open';
    if (steep > (loose ? 0.22 : 0.2) || rel > (loose ? 0.15 : 0.3)) continue;
    if (field.near(x, z, Math.max(ax, az) * 0.6) || !plan.allow(i, x, z, Math.max(ax, az))) continue;
    // Deeper in a real hollow.
    const hollow = clamp(-rel * 0.6, 0, 0.3);
    const depth = Math.min(land.depth * 1.15, sc.depth * (0.55 + 0.45 * rs[4] + hollow));
    const rot = Math.atan2(road.dxs[i], road.dzs[i]) + (rs[3] - 0.5) * (onRoad ? 0.5 : 1.6);
    if (kind === 'open') [ax, az] = [ax * (0.8 + rs[1] * 0.4), az * 1.25];
    const p: MudPatch = {
      x,
      z,
      ax,
      az,
      s: Math.sin(rot),
      c: Math.cos(rot),
      depth,
      seed: rs[4],
      color: land.color,
      dark: land.dark,
      on: kind === 'verge' || kind === 'open' ? 0 : Math.abs(off) < hw ? 1 : 0,
      owner: plan.owner ?? -1,
    };
    field.add(p);
    placed.push(p);
    c++;
  }
  return placed;
}
