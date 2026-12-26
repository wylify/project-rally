// The ground of a megacity stage (cityBlocks.ts plans it), in sheets one over the
// other: paving under everything that shows, the pavement along the driven road,
// the side streets' tarmac over both, kerbs on top. Because the paving runs through
// under every street and corner, no angle between two streets can leave a gap.
// Steep side streets are flights of steps. The driven road itself is stageMesh.ts's;
// through an old quarter it gets a sheet of flagstones here.

import * as THREE from 'three';
import { SURF, SURF_SIZE, surfaceAtlas, type Surf } from './atlas';
import type { CityPlan, CityStreet, District } from './cityBlocks';
import { Places, off } from './cityShape';
import { CELL } from './citySight';
import { onStreet, toStreet } from './cityStreets';
import { Drape, ROAD_LIFT, onGround, type DV } from './ground';
import { retroMaterial } from './retro';
import type { Stage } from './stage';
import { GB } from './structures';
import { roadTexture } from './textures';

const RISER = 0.17;
const KERB = 0.28;
/** How far a kerb's curve at a side street's mouth reaches along both edges (m). */
const ROUND = 2.2;

type Pt = [number, number];
interface Paving {
  pave: number;
  kerb: number;
  surf: Surf;
}
const PAVING: Record<District, Paving> = {
  avenue: { pave: 0xa8a49c, kerb: 0xb8b4ac, surf: SURF.CONCRETE },
  neon: { pave: 0xa09c96, kerb: 0xb8b4ac, surf: SURF.CONCRETE },
  lanes: { pave: 0x8c8986, kerb: 0xa8a49e, surf: SURF.CONCRETE },
  old: { pave: 0x928c80, kerb: 0x7a756a, surf: SURF.STONE },
  tram: { pave: 0xa8988a, kerb: 0xb0aaa0, surf: SURF.CONCRETE },
  market: { pave: 0x98908a, kerb: 0xa8a29a, surf: SURF.CONCRETE },
  canyon: { pave: 0xa0958a, kerb: 0xb0aaa0, surf: SURF.CONCRETE },
  terraces: { pave: 0x9c9488, kerb: 0xa8a298, surf: SURF.CONCRETE },
  upper: { pave: 0x8e8a7e, kerb: 0x9a968a, surf: SURF.STONE },
};
const GRASS = 0x5a6e3e;
const FLAGS = 0x8a857b;
const STEPS = 0xa8a096;

export function addCityGround(root: THREE.Object3D, stage: Stage, glow: boolean): void {
  const plan = stage.city!;
  const b = stage.biome;
  const wet = b.wet ?? 0;
  const c = new THREE.Color();
  const shown = plan.shown ?? (() => true);
  /** In winter snow lies on whatever is not driven on: trodden on the pavements, whole elsewhere. */
  const snow = b.groundKind === 'snow';
  const white = new THREE.Color(0xe8ecf2);
  const under = (hex: number, much: number) => (snow ? new THREE.Color(hex).lerp(white, much).getHex() : hex);
  const vert = (x: number, z: number, hex: number, k: number, surf: Surf | null): DV => {
    c.setHex(hex).multiplyScalar(k);
    const inv = surf === null ? 1 / 9 : 1 / SURF_SIZE[surf];
    return { x, z, a: surf === null ? [c.r, c.g, c.b, x * inv, z * inv] : [c.r, c.g, c.b, x * inv, z * inv, surf] };
  };
  /** A convex piece, corners in either order. */
  const piece = (d: Drape, p: Pt[], hex: number, k: number, surf: Surf | null) => {
    let s = 0;
    for (let i = 0; i < p.length; i++) s += p[i][0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * p[i][1];
    const v = (s > 0 ? [...p].reverse() : p).map(([x, z]) => vert(x, z, hex, k, surf));
    for (let i = 1; i + 1 < v.length; i++) {
      if (plan.flat) d.flat(v[0], v[i], v[i + 1], d.lift);
      else d.tri(v[0], v[i], v[i + 1]);
    }
  };

  // ---- paving under all of it, in tiles of the map
  // (On a slope in squares of their own, so that what lies behind the camera costs nothing; and away from the road a
  // tile need not follow every fold of the land.)
  const paves = new Map<string, Drape>();
  const paveAt = (x: number, z: number): Drape => {
    const i = plan.flat ? 0 : plan.sampleAt(x, z);
    const far = !plan.flat && Math.hypot(stage.xs[i] - x, stage.zs[i] - z) > stage.hw[i] + 34;
    const S = far ? 420 : 320;
    const key = plan.flat ? '' : `${Math.floor(x / S)},${Math.floor(z / S)},${far}`;
    let d = paves.get(key);
    if (!d) paves.set(key, (d = new Drape(stage, 0.012, [3, 2, 1], far ? 0.4 : 0.008)));
    return d;
  };
  const built = new Places<number>();
  for (const p of plan.kit?.parts ?? []) if (p.kind !== 'garden') built.add(p.kind === 'villa' ? p.yard! : p.pts, 0);
  const covered = (x: number, z: number): boolean => {
    for (const e of built.at(x, z)) if (off(e.p, x, z) < -0.1 && off(e.p, x + CELL, z) < -0.1 && off(e.p, x, z + CELL) < -0.1 && off(e.p, x + CELL, z + CELL) < -0.1) return true;
    return false;
  };
  const look = (x: number, z: number): string => {
    const D = plan.districts[plan.sampleAt(x, z)];
    const g = plan.green(x, z);
    if (D === 'upper' || g > 0.62) return 'grass';
    return D;
  };
  const [x0, x1, z0, z1] = plan.box;
  for (let z = z0; z < z1; z += CELL) {
    let from = NaN;
    let was = '';
    for (let x = x0; x <= x1 + CELL; x += CELL) {
      const on = x < x1 && shown(x + CELL / 2, z + CELL / 2) && !covered(x, z);
      const l = on ? look(x + CELL / 2, z + CELL / 2) : '';
      // (On the level a run of like tiles is one piece; on a slope each lies on its own.)
      if (l === was && plan.flat && x - from < 60) continue;
      if (was) {
        const P = was === 'grass' ? { pave: GRASS, surf: SURF.GRAIN } : PAVING[was as District];
        piece(paveAt(from + CELL / 2, z + CELL / 2), [[from, z], [x, z], [x, z + CELL], [from, z + CELL]], under(P.pave, 0.72), 0.97, P.surf);
      }
      [from, was] = [x, l];
    }
  }

  // ---- along the driven streets: the pavement as wide as it is there, a kerb line at the road's edge
  const walls = stage.walls!;
  const walk = new Drape(stage, 0.034, [3, 2, 1], 0.012);
  const at = (i: number, side: number, o: number): Pt => [stage.xs[i] - stage.dzs[i] * side * o, stage.zs[i] + stage.dxs[i] * side * o];
  const lifted = (i: number, j: number) => !!stage.decks?.parts.some((e) => j > e.a - 1 && i < e.b + 1);
  for (const side of [-1, 1]) {
    const edge = plan.front?.[side < 0 ? 0 : 1] ?? (side < 0 ? walls.left : walls.right);
    for (let i = 0; i + 2 < stage.length; i += 2) {
      const j = i + 2;
      if (lifted(i, j)) continue;
      walk.level = stage.ys[i] + 0.5;
      const P = PAVING[plan.districts[i]];
      const cols = (k: number) => [stage.hw[k] + 0.1, stage.hw[k] + 0.1 + KERB, Math.max(stage.hw[k] + 0.5, edge[k] + 0.4)];
      const [p, q] = [cols(i), cols(j)];
      for (let n = 0; n < 2; n++) {
        const quad: [Pt, Pt, Pt, Pt] = [at(i, side, p[n]), at(i, side, p[n + 1]), at(j, side, q[n + 1]), at(j, side, q[n])];
        if (side < 0) quad.reverse();
        const v = quad.map(([x, z]) => vert(x, z, n ? under(P.pave, 0.4) : P.kerb, 1, n ? P.surf : SURF.CONCRETE));
        walk.tri(v[0], v[1], v[2]);
        walk.tri(v[0], v[2], v[3]);
      }
    }
  }

  // ---- side streets: their tarmac over the paving, out to the driven road's edge, corners rounded
  const tar = new Drape(stage, 0.042, [3, 2], 0.012);
  const kerbs = new Drape(stage, 0.05, [3, 2, 1], 0.012);
  const steps = new GB();
  const tarHex = new THREE.Color(b.roadColor).multiplyScalar(0.92).getHex();
  const onRoad = (x: number, z: number, more: number): boolean => {
    const i = near(stage, plan, x, z);
    return Math.hypot(stage.xs[i] - x, stage.zs[i] - z) < stage.hw[i] + more;
  };
  for (const s of plan.streets) {
    const L = s.at[s.at.length - 1];
    const K = PAVING[s.district];
    const old = s.district === 'old';
    const sheet = (p: Pt[]) => (old ? piece(kerbs, p, FLAGS, 0.95, SURF.STONE) : piece(tar, p, tarHex, 1, null));
    const P = (d: number, o: number): Pt => {
      // (At a kink the two edges meet on its bisector.)
      const k = s.at.findIndex((a, i) => i > 0 && i < s.at.length - 1 && Math.abs(a - d) < 1e-6);
      const q = onStreet(s, d, 0);
      if (k < 0) return [q.x - q.dz * o, q.z + q.dx * o];
      const n = onStreet(s, d + 0.01);
      const [bx, bz] = [q.dx + n.dx, q.dz + n.dz];
      const l = Math.hypot(bx, bz) || 1;
      const m = o / Math.max(0.5, (q.dx * bx + q.dz * bz) / l);
      return [s.pts[k][0] - (bz / l) * m, s.pts[k][1] + (bx / l) * m];
    };
    /** Where along it an edge comes out from under the driven road, from either end. */
    const out = (o: number, way: 1 | -1, more: number): number => {
      let d = way > 0 ? 0 : L;
      while (d >= 0 && d <= L) {
        const q = onStreet(s, d, o);
        if (!onRoad(q.x, q.z, more)) return d;
        d += way * 0.25;
      }
      return NaN;
    };
    const starts = s.mouths.some((m) => m.way > 0);
    const ends = s.mouths.some((m) => m.way < 0);
    const lap = -0.12;
    const [a0, a1] = starts ? [out(-s.half, 1, lap), out(s.half, 1, lap)] : [0, 0];
    const [e0, e1] = ends ? [out(-s.half, -1, lap), out(s.half, -1, lap)] : [L, L];
    if (![a0, a1, e0, e1].every(Number.isFinite)) continue;
    // Cross-sections: every 8 m, at the kinks and the ends of flights.
    const [from, to] = [Math.max(a0, a1), Math.min(e0, e1)];
    const cuts = new Set<number>([from, to]);
    for (let d = from + 8; d < to - 2; d += 8) cuts.add(d);
    for (const d of [...s.at, ...s.stairs.flat()]) if (d > from + 0.3 && d < to - 0.3) cuts.add(d);
    const list = [...cuts].sort((p, q) => p - q);
    if (starts) sheet([P(a0, -s.half), P(a1, s.half), P(from, s.half), P(from, -s.half)].filter((p, i, l) => i === 0 || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > 0.02));
    if (ends) sheet([P(e0, -s.half), P(e1, s.half), P(to, s.half), P(to, -s.half)].filter((p, i, l) => i === 0 || Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) > 0.02));
    const seen = (d: number) => {
      const q = onStreet(s, d);
      return shown(q.x, q.z);
    };
    for (let k = 0; k + 1 < list.length; k++) {
      const [d, e] = [list[k], list[k + 1]];
      if (s.stairs.some(([a, z]) => d > a - 0.01 && e < z + 0.01)) continue;
      if (seen(d) || seen(e) || seen((d + e) / 2)) sheet([P(d, -s.half), P(d, s.half), P(e, s.half), P(e, -s.half)]);
    }
    for (const [a, e] of s.stairs) if (seen(a) || seen(e) || seen((a + e) / 2)) flight(steps, plan, s, a, e);
    if (old) continue;
    // Its corners at the driven road, and the kerbs: not across another street, nor in a corner.
    const free: [number, number][] = [[0, L], [0, L]];
    for (const m of s.mouths)
      for (const [n, o] of [[0, -1], [1, 1]] as const) {
        const d = out(o * s.half, m.way, 0.1);
        if (!Number.isFinite(d)) continue;
        const C = P(d, o * s.half);
        const q = onStreet(s, d + m.way * 0.01);
        const [ux, uz] = [q.dx * m.way, q.dz * m.way];
        const i = near(stage, plan, C[0], C[1]);
        // Along the road, away from the street.
        const t = Math.sign(stage.dxs[i] * -q.dz * o + stage.dzs[i] * q.dx * o) || 1;
        const j = Math.max(0, Math.min(stage.length - 1, i + Math.round(t * ROUND)));
        const B = at(j, m.side, stage.hw[j] + 0.1);
        const A: Pt = [C[0] + ux * ROUND, C[1] + uz * ROUND];
        free[n][m.way > 0 ? 0 : 1] = d + m.way * ROUND;
        const N = 5;
        const curve = Array.from({ length: N + 1 }, (_, k): Pt => {
          const v = k / N;
          const [p0, p1, p2] = [(1 - v) ** 2, 2 * v * (1 - v), v * v];
          return [A[0] * p0 + C[0] * p1 + B[0] * p2, A[1] * p0 + C[1] * p1 + B[1] * p2];
        });
        for (let k = 0; k < N; k++) {
          sheet([C, curve[k], curve[k + 1]]);
          const away = (p: Pt): Pt => {
            const l = Math.hypot(p[0] - C[0], p[1] - C[1]) || 1;
            return [p[0] + ((p[0] - C[0]) / l) * KERB, p[1] + ((p[1] - C[1]) / l) * KERB];
          };
          piece(kerbs, [curve[k], curve[k + 1], away(curve[k + 1]), away(curve[k])], K.kerb, 1, SURF.CONCRETE);
        }
      }
    for (const [n, o] of [[0, -1], [1, 1]] as const) {
      const open = (d: number) => {
        const q = onStreet(s, d, o * (s.half + KERB / 2));
        return seen(d) && !onRoad(q.x, q.z, 0.1) && !s.stairs.some(([a, e]) => d > a && d < e) && !plan.streets.some((t) => t !== s && toStreet(t, q.x, q.z).d < t.half);
      };
      let start = -1;
      for (let d = free[n][0]; d <= free[n][1] + 0.4; d += 0.5) {
        const f = d < free[n][1] && open(d);
        const kink = s.at.some((a) => a > d - 0.5 && a <= d);
        if (start >= 0 && (!f || kink || d - start > 8)) {
          const e = kink ? s.at.find((a) => a > d - 0.5 && a <= d)! : Math.min(d, free[n][1]);
          if (e - start > 0.05) piece(kerbs, [P(start, o * s.half), P(start, o * (s.half + KERB)), P(e, o * (s.half + KERB)), P(e, o * s.half)], K.kerb, 1, SURF.CONCRETE);
          start = f ? e : -1;
        } else if (f && start < 0) start = d;
      }
    }
  }

  // ---- flagstones through the old quarters, a granite line along both edges
  const flags = new Drape(stage, ROAD_LIFT + 0.01, [3, 2, 1], 0.018);
  for (let i = 0; i + 2 < stage.length; i += 2) {
    if (plan.districts[i] !== 'old' || lifted(i, i + 2)) continue;
    flags.level = stage.ys[i] + 0.5;
    const cols = (k: number) => [-stage.hw[k] - 0.1, 0.35 - stage.hw[k], 0, stage.hw[k] - 0.35, stage.hw[k] + 0.1];
    const [p, q] = [cols(i), cols(i + 2)];
    for (let n = 0; n < 4; n++) {
      const v = [at(i, 1, p[n]), at(i, 1, p[n + 1]), at(i + 2, 1, q[n + 1]), at(i + 2, 1, q[n])].map(([x, z]) => vert(x, z, n === 0 || n === 3 ? 0xa8a49a : FLAGS, 1, SURF.STONE));
      flags.tri(v[0], v[1], v[2]);
      flags.tri(v[0], v[2], v[3]);
    }
  }

  const sealed = (layer: number, k = 1) => onGround(retroMaterial({ atlas: surfaceAtlas(), street: glow, reflect: Math.max(0.03, wet * 0.4 * k), spec: 0.05 + wet * 0.6 * k, gloss: 40 }), layer);
  const roadMat = onGround(retroMaterial({ map: roadTexture(b.seed + 1, 'tarmac'), street: glow, texGain: 1.65, reflect: Math.max(0.05, wet * 0.5), spec: 0.1 + wet * 0.7, gloss: 40 }), 3.4);
  const tiled = ['color', 'uv', 'aCell'];
  const put = (d: Drape, names: string[], m: THREE.Material, name: string) => {
    if (!d.idx.length) return;
    const o = new THREE.Mesh(d.geometry(names), m);
    o.name = name;
    root.add(o);
  };
  for (const d of paves.values()) put(d, tiled, sealed(1.5), 'city paving');
  put(walk, tiled, sealed(3), 'city walk');
  put(tar, ['color', 'uv'], roadMat, 'city tarmac');
  put(kerbs, tiled, sealed(3.8), 'city kerbs');
  put(flags, tiled, sealed(3.6, 1.4), 'city flags');
  const g = steps.geometry();
  if (g) root.add(new THREE.Mesh(g, retroMaterial({ atlas: surfaceAtlas(), street: glow })));
}

/** The road sample nearest to a place, to the metre. */
function near(stage: Stage, plan: CityPlan, x: number, z: number): number {
  let i = plan.sampleAt(x, z);
  const d = (k: number) => (stage.xs[k] - x) ** 2 + (stage.zs[k] - z) ** 2;
  for (const s of [1, -1]) while (i + s >= 0 && i + s < stage.length && d(i + s) < d(i)) i += s;
  return i;
}

/** A street as steps from a to b along it: treads as deep as the slope asks, a landing now and then, rails. */
function flight(gb: GB, plan: CityPlan, s: CityStreet, a: number, b: number): void {
  const p = (t: number, o: number): Pt => {
    const q = onStreet(s, t, o);
    return [q.x, q.z];
  };
  const h = (t: number, o = 0) => plan.ground(...p(t, o));
  const up = h(b) >= h(a) ? 1 : -1;
  const [from, to] = up > 0 ? [a, b] : [b, a];
  const W = s.half + 0.05;
  const block = (t0: number, t1: number, o: number, w: number, y0: number, y1: number, hex: number, surf: Surf) => {
    const q = onStreet(s, (t0 + t1) / 2, o);
    gb.at(q.x, 0, q.z, Math.atan2(q.dx, q.dz));
    gb.surf = surf;
    gb.box(0, (y0 + y1) / 2, 0, w, y1 - y0, Math.abs(t1 - t0), hex);
  };
  let t = from;
  let y = h(from) + 0.02;
  let n = 0;
  while ((to - t) * up > 0.05) {
    // The next tread ends where the ground has risen by a step more (a level stretch is one long tread).
    let e = t + up * 0.3;
    while ((to - e) * up > 0 && Math.max(h(e), h(e, -W), h(e, W)) < y + RISER) e += up * 0.06;
    if (++n % 14 === 0) e += up * 1.2;
    if ((e - to) * up > 0) e = to;
    block(t, e, 0, W * 2, y - 0.9, y, n % 14 ? STEPS : 0xb8b2a8, SURF.CONCRETE);
    t = e;
    y = Math.min(y + RISER, Math.max(h(to) + 0.02, h(e) + 0.1));
  }
  // Rails along both sides, and down the middle of a wide one.
  for (const o of s.half > 3.2 ? [-W + 0.15, 0, W - 0.15] : [-W + 0.15, W - 0.15])
    for (let k = Math.min(a, b) + 0.5; k + 3 < Math.max(a, b); k += 3) {
      const [y0, y1] = [h(k, o), h(k + 3, o)];
      block(k - 0.03, k + 0.03, o, 0.06, y0 - 0.2, y0 + 1.05, 0x5a6468, SURF.STEEL);
      const [A, B] = [p(k, o), p(k + 3, o)];
      const l = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
      const [nx, nz] = [(-(B[1] - A[1]) / l) * 0.03, ((B[0] - A[0]) / l) * 0.03];
      const T = 1.05;
      gb.surf = SURF.STEEL;
      for (const m of [1, -1]) gb.quadW([A[0] + nx * m, y0 + T, A[1] + nz * m], [B[0] + nx * m, y1 + T, B[1] + nz * m], [B[0] + nx * m, y1 + T + 0.07, B[1] + nz * m], [A[0] + nx * m, y0 + T + 0.07, A[1] + nz * m], 0x5a6468);
      gb.paveW([A[0] - nx, y0 + T + 0.07, A[1] - nz], [A[0] + nx, y0 + T + 0.07, A[1] + nz], [B[0] + nx, y1 + T + 0.07, B[1] + nz], [B[0] - nx, y1 + T + 0.07, B[1] - nz], 0x6a7478);
    }
}
