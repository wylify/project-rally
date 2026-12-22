// The ground of a megacity stage (cityBlocks.ts plans it): the streets between
// the blocks, the pavements and paving, kerbs, and flights of steps where a
// side street is too steep to drive. Everything lies on the same ground the car
// drives on, whatever its slope. The driven road itself is stageMesh.ts's.

import * as THREE from 'three';
import { SURF, SURF_SIZE, surfaceAtlas, type Surf } from './atlas';
import type { CityPlan, CityStreet } from './cityBlocks';
import { Drape, onGround, type DV } from './ground';
import { retroMaterial } from './retro';
import type { Stage } from './stage';
import { GB } from './structures';
import { roadTexture } from './textures';

/** Steeper than this a side street is a flight of steps. */
export const STAIR_GRADE = 0.13;
const RISER = 0.17;
/** Tiles the sheets are laid in on a slope (m). */
const TILE = 10;
const KERB = 0.28;

type Pt = [number, number];

/** What the paving of a city looks like. */
export interface CityPaving {
  pave: number;
  /** A second tone, block by block. */
  pave2: number;
  kerb: number;
  surf: Surf;
  steps: number;
}

/** Runs of a street as steps or tarmac: [from, to] along it. */
export function stairRuns(plan: CityPlan, s: CityStreet): [number, number][] {
  if (plan.flat) return [];
  const [lo, hi] = s.axis === 'z' ? [plan.box[2], plan.box[3]] : [plan.box[0], plan.box[1]];
  const at = (t: number) => (s.axis === 'z' ? plan.ground(s.at, t) : plan.ground(t, s.at));
  const cross = plan.streets.filter((o) => o.axis !== s.axis).sort((a, b) => a.at - b.at);
  const out: [number, number][] = [];
  // Block by block: from pavement to pavement of the streets it joins.
  for (let k = 0; k + 1 < cross.length; k++) {
    const a = Math.max(lo, cross[k].at + cross[k].half + plan.walk + 0.5);
    const b = Math.min(hi, cross[k + 1].at - cross[k + 1].half - plan.walk - 0.5);
    if (b - a < 12 || plan.driven(s, a, b)) continue;
    let steep = 0;
    for (let t = a; t + 6 <= b; t += 3) steep = Math.max(steep, Math.abs(at(t + 6) - at(t)) / 6);
    if (steep > STAIR_GRADE) out.push([a, b]);
  }
  return out;
}

export function addCityGround(root: THREE.Object3D, stage: Stage, look: CityPaving): void {
  const plan = stage.city!;
  const b = stage.biome;
  const wet = b.wet ?? 0;
  const lines = (axis: 'x' | 'z') => plan.streets.filter((s) => s.axis === axis).sort((p, q) => p.at - q.at);
  const X = lines('z');
  const Z = lines('x');

  // Two sheets: tarmac, and paving (textured by the map, so no tile is stretched by a slope).
  const tar = new Drape(stage, 0.006, [3, 2], 0.004);
  const pave = new Drape(stage, 0.012, [3, 2, 1], 0.008);
  const c = new THREE.Color();
  const tarHex = new THREE.Color(b.roadColor).multiplyScalar(0.92).getHex();
  const sheet = (d: Drape, p: [Pt, Pt, Pt, Pt], hex: number, k: number, surf: Surf | null) => {
    c.setHex(hex).multiplyScalar(k);
    const inv = surf === null ? 1 / 9 : 1 / SURF_SIZE[surf];
    const v = p.map(([x, z]): DV => ({ x, z, a: surf === null ? [c.r, c.g, c.b, x * inv, z * inv] : [c.r, c.g, c.b, x * inv, z * inv, surf] }));
    if (plan.flat) {
      d.flat(v[0], v[1], v[2], d.lift);
      d.flat(v[0], v[2], v[3], d.lift);
    } else {
      d.tri(v[0], v[1], v[2]);
      d.tri(v[0], v[2], v[3]);
    }
  };
  /** A rectangle of the map, in tiles on a slope; `skip` leaves out tiles nobody can see. */
  const rect = (d: Drape, x0: number, x1: number, z0: number, z1: number, hex: number, k: number, surf: Surf | null, skip?: (x0: number, x1: number, z0: number, z1: number) => boolean) => {
    if (x1 - x0 < 0.02 || z1 - z0 < 0.02) return;
    const nx = plan.flat && !skip ? 1 : Math.max(1, Math.round((x1 - x0) / TILE));
    const nz = plan.flat && !skip ? 1 : Math.max(1, Math.round((z1 - z0) / TILE));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const [a, e] = [x0 + ((x1 - x0) * i) / nx, x0 + ((x1 - x0) * (i + 1)) / nx];
        const [f, g] = [z0 + ((z1 - z0) * j) / nz, z0 + ((z1 - z0) * (j + 1)) / nz];
        if (skip?.(a, e, f, g)) continue;
        sheet(d, [[a, g], [e, g], [e, f], [a, f]], hex, k, surf);
      }
  };
  const steps = new GB();
  steps.surf = SURF.CONCRETE;

  for (const s of plan.streets) {
    const [lo, hi] = s.axis === 'z' ? [plan.box[2], plan.box[3]] : [plan.box[0], plan.box[1]];
    const runs = stairRuns(plan, s);
    let t = lo;
    for (const [a, e] of [...runs, [hi, hi] as [number, number]]) {
      if (s.axis === 'z') rect(tar, s.at - s.half, s.at + s.half, t, a, tarHex, 1, null);
      else rect(tar, t, a, s.at - s.half, s.at + s.half, tarHex, 1, null);
      if (e > a) flight(steps, plan, s, a, e, look);
      t = e;
    }
  }
  for (let a = 0; a + 1 < X.length; a++)
    for (let e = 0; e + 1 < Z.length; e++) {
      const [x0, x1, z0, z1] = [X[a].at + X[a].half, X[a + 1].at - X[a + 1].half, Z[e].at + Z[e].half, Z[e + 1].at - Z[e + 1].half];
      if (x1 - x0 < 1 || z1 - z0 < 1) continue;
      const roll = (a * 7 + e * 3) % 5;
      const lots = plan.lots.filter((l) => l.x > x0 && l.x < x1 && l.z > z0 && l.z < z1);
      const hidden = (p: number, q: number, r: number, t: number) => lots.some((l) => p > l.x - l.hx + 0.1 && q < l.x + l.hx - 0.1 && r > l.z - l.hz + 0.1 && t < l.z + l.hz - 0.1);
      const K = KERB;
      rect(pave, x0 + K, x1 - K, z0 + K, z1 - K, roll < 2 ? look.pave2 : look.pave, 0.95 + roll * 0.025, look.surf, hidden);
      for (const [p, q, r, t] of [[x0, x1, z0, z0 + K], [x0, x1, z1 - K, z1], [x0, x0 + K, z0 + K, z1 - K], [x1 - K, x1, z0 + K, z1 - K]]) rect(pave, p, q, r, t, look.kerb, 1, SURF.CONCRETE);
    }
  // Along the driven streets: the pavement as wide as it is there, a kerb line at the road's edge.
  const walls = stage.walls!;
  const walk = new Drape(stage, 0.034, [3, 2, 1], 0.012);
  for (const side of [-1, 1]) {
    const edge = side < 0 ? walls.left : walls.right;
    const at = (i: number, o: number): Pt => [stage.xs[i] - stage.dzs[i] * side * o, stage.zs[i] + stage.dxs[i] * side * o];
    for (let i = 0; i + 2 < stage.length; i += 2) {
      const j = i + 2;
      if (stage.express && j > stage.express.a - 1 && i < stage.express.b + 1) continue;
      walk.level = stage.ys[i] + 0.5;
      const cols = (k: number) => [stage.hw[k] + 0.1, stage.hw[k] + 0.1 + KERB, Math.max(stage.hw[k] + 0.5, edge[k] + 0.4)];
      const [p, q] = [cols(i), cols(j)];
      for (let n = 0; n < 2; n++) {
        const quad: [Pt, Pt, Pt, Pt] = [at(i, p[n]), at(i, p[n + 1]), at(j, q[n + 1]), at(j, q[n])];
        if (side < 0) quad.reverse();
        c.setHex(n ? look.pave : look.kerb);
        const s = n ? look.surf : SURF.CONCRETE;
        const inv = 1 / SURF_SIZE[s];
        const v = quad.map(([x, z]): DV => ({ x, z, a: [c.r, c.g, c.b, x * inv, z * inv, s] }));
        walk.tri(v[0], v[1], v[2]);
        walk.tri(v[0], v[2], v[3]);
      }
    }
  }
  const roadMat = onGround(retroMaterial({ map: roadTexture(b.seed + 1, 'tarmac'), texGain: 1.65, reflect: Math.max(0.05, wet * 0.5), spec: 0.1 + wet * 0.7, gloss: 40 }), 1);
  const paveMat = (layer: number) => onGround(retroMaterial({ atlas: surfaceAtlas(), reflect: Math.max(0.03, wet * 0.4), spec: 0.05 + wet * 0.6, gloss: 40 }), layer);
  root.add(new THREE.Mesh(tar.geometry(['color', 'uv']), roadMat));
  root.add(new THREE.Mesh(pave.geometry(['color', 'uv', 'aCell']), paveMat(1.5)));
  root.add(new THREE.Mesh(walk.geometry(['color', 'uv', 'aCell']), paveMat(3)));
  const g = steps.geometry();
  if (g) root.add(new THREE.Mesh(g, retroMaterial({ atlas: surfaceAtlas() })));
}

/** A street as steps from a to b along it: treads as deep as the slope asks, a landing now and then, rails. */
function flight(gb: GB, plan: CityPlan, s: CityStreet, a: number, b: number, look: CityPaving): void {
  const p = (t: number, off: number): Pt => (s.axis === 'z' ? [s.at + off, t] : [t, s.at + off]);
  const h = (t: number, off = 0) => plan.ground(...p(t, off));
  const up = h(b) >= h(a) ? 1 : -1;
  const [from, to] = up > 0 ? [a, b] : [b, a];
  const W = s.half + 0.05;
  const box = (t0: number, t1: number, o0: number, o1: number, y0: number, y1: number, hex: number, surf: Surf) => {
    const [x0, z0] = p(t0, o0);
    const [x1, z1] = p(t1, o1);
    gb.at((x0 + x1) / 2, 0, (z0 + z1) / 2, 0);
    gb.surf = surf;
    gb.box(0, (y0 + y1) / 2, 0, Math.abs(x1 - x0), y1 - y0, Math.abs(z1 - z0), hex);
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
    box(t, e, -W, W, y - 0.9, y, n % 14 ? look.steps : look.kerb, SURF.CONCRETE);
    t = e;
    y = Math.min(y + RISER, Math.max(h(to) + 0.02, h(e) + 0.1));
  }
  // Rails down the middle and along both sides.
  for (const off of s.half > 3.2 ? [-W + 0.15, 0, W - 0.15] : [-W + 0.15, W - 0.15])
    for (let k = Math.min(a, b) + 0.5; k + 3 < Math.max(a, b); k += 3) {
      const [y0, y1] = [h(k, off), h(k + 3, off)];
      box(k - 0.03, k + 0.03, off - 0.03, off + 0.03, y0 - 0.2, y0 + 1.05, 0x5a6468, SURF.STEEL);
      const [x0, z0] = p(k, off);
      const [x1, z1] = p(k + 3, off);
      gb.surf = SURF.STEEL;
      const [nx, nz] = s.axis === 'z' ? [0.03, 0] : [0, 0.03];
      const T = 1.05;
      for (const m of [1, -1]) gb.quadW([x0 + nx * m, y0 + T, z0 + nz * m], [x1 + nx * m, y1 + T, z1 + nz * m], [x1 + nx * m, y1 + T + 0.07, z1 + nz * m], [x0 + nx * m, y0 + T + 0.07, z0 + nz * m], 0x5a6468);
      gb.paveW([x0 - nx, y0 + T + 0.07, z0 - nz], [x0 + nx, y0 + T + 0.07, z0 + nz], [x1 + nx, y1 + T + 0.07, z1 + nz], [x1 - nx, y1 + T + 0.07, z1 - nz], 0x6a7478);
    }
}
