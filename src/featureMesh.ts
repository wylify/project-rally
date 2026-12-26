// Draws a stage's set pieces: the water of its fords, tunnels and rock arches.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { ARCH_TOP, CREEK_N, CREEK_STEP, POOL_EDGE, TUNNEL_WALL, channelHalf, creekDir, nearFord } from './features';
import type { Ford, RoadLike, Span } from './features';
import { onGround } from './ground';
import { fbm, lerp, mulberry32, smoothstep } from './noise';
import { passLamp } from './passLights';
import { retroMaterial } from './retro';

/** Collects flat-shaded coloured triangles. */
export class Tris {
  private pos: number[] = [];
  private col: number[] = [];
  private c = new THREE.Color();

  tri(a: number[], b: number[], d: number[], color: THREE.Color | number, k = 1): void {
    this.c.set(color as THREE.ColorRepresentation).multiplyScalar(k);
    for (const v of [a, b, d]) {
      this.pos.push(v[0], v[1], v[2]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.Color | number, k = 1): void {
    this.tri(a, b, c, color, k);
    this.tri(a, c, d, color, k);
  }

  geometry(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((this.pos.length / 3) * 2), 2));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }

  addTo(root: THREE.Object3D, mat: THREE.Material): void {
    const g = this.geometry();
    if (g) root.add(new THREE.Mesh(g, mat));
  }
}

/**
 * A ford's water, cut to the ground: a fine mesh over the pool on the road and
 * down each creek, kept only where the ground lies under the water, its edge
 * at the very line where the two meet (so no steps, and nothing standing in
 * the air). Colour per vertex: pale and see-through at the shore, darker
 * where it is deep. `keep` says where the ground is drawn in detail.
 */
function fordWater(stage: RoadLike, f: Ford, deep: THREE.Color, shallow: THREE.Color, keep?: (x: number, z: number) => boolean): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const col: number[] = [];
  const tmp = new THREE.Color();
  type V = { x: number; z: number; y: number; d: number };
  const vert = (x: number, z: number, y: number): V => ({ x, z, y, d: keep && !keep(x, z) ? -1 : y - stage.groundAt(x, z) });
  const put = (v: V) => {
    pos.push(v.x, v.y, v.z);
    tmp.copy(shallow).lerp(deep, smoothstep(0, 0.2, v.d));
    col.push(tmp.r, tmp.g, tmp.b);
  };
  const cut = (a: V, b: V): V => {
    const t = a.d / (a.d - b.d);
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), y: lerp(a.y, b.y, t), d: 0 };
  };
  /** The wet part of a triangle. */
  const tri = (a: V, b: V, c: V) => {
    const vs = [a, b, c];
    const wet = vs.filter((v) => v.d > 0).length;
    if (wet === 0) return;
    if (wet === 3) return vs.forEach(put);
    // Rotate so the odd one out comes first, keeping the winding.
    let k = 0;
    while ((vs[k].d > 0) !== (wet === 1)) k++;
    const p = vs[k];
    const q = vs[(k + 1) % 3];
    const r = vs[(k + 2) % 3];
    const pq = cut(p, q);
    const pr = cut(p, r);
    if (wet === 1) [p, pq, pr].forEach(put);
    else [pq, q, r, pq, r, pr].forEach(put);
  };
  const grid = (rows: V[][]) => {
    for (let j = 0; j + 1 < rows.length; j++)
      for (let i = 0; i + 1 < rows[j].length; i++) {
        const a = rows[j][i];
        const b = rows[j][i + 1];
        const c = rows[j + 1][i + 1];
        const d = rows[j + 1][i];
        tri(a, d, c);
        tri(a, c, b);
      }
  };
  // The pool over the road's dip, out to where its banks hold it.
  const edge = f.hw + POOL_EDGE;
  const STEP = 0.8;
  const nu = Math.ceil((f.back + f.ahead) / STEP);
  const nv = Math.ceil((2 * edge) / STEP);
  const rows: V[][] = [];
  for (let j = 0; j <= nu; j++) {
    const u = -f.back + (j / nu) * (f.back + f.ahead);
    const at = (v: number) => [f.cx + f.dx * u - f.dz * v, f.cz + f.dz * u + f.dx * v];
    // The end rows on the road itself, so the water meets the road there
    // even where the road runs on downhill out of it.
    let y = f.level;
    if (j === 0 || j === nu) for (let i = 0; i <= nv; i++) y = Math.min(y, stage.groundAt(...(at(-edge + (i / nv) * 2 * edge) as [number, number])) - 0.01);
    const row: V[] = [];
    for (let i = 0; i <= nv; i++) {
      const [x, z] = at(-edge + (i / nv) * 2 * edge);
      row.push(vert(x, z, y));
    }
    rows.push(row);
  }
  grid(rows);
  // Each creek, from the pool's edge out to where it ends.
  const ACROSS = 10;
  for (const side of [-1, 1]) {
    // Points along the creek every metre: where, how wide, at what level.
    const line: { x: number; z: number; ux: number; uz: number; c: number; y: number }[] = [];
    for (let k = 0; k < CREEK_N; k++) {
      const i0 = CREEK_N + side * k;
      const i1 = i0 + side;
      if (f.half[i1] <= 0.05) break;
      const a0 = k * CREEK_STEP;
      for (let s = 0; s < 2; s++) {
        const t = s / 2;
        const a = a0 + t * CREEK_STEP;
        // Straight off the road this far, so the first row meets the pool's edge.
        if (a + CREEK_STEP / 2 <= edge) continue;
        const at = line.length === 0 ? (edge - a0) / CREEK_STEP : t;
        const u0 = creekDir(f, i0);
        const u1 = creekDir(f, i1);
        const ux = lerp(u0.x, u1.x, at);
        const uz = lerp(u0.z, u1.z, at);
        const l = Math.hypot(ux, uz) || 1;
        line.push({
          x: lerp(f.px[i0], f.px[i1], at),
          z: lerp(f.pz[i0], f.pz[i1], at),
          ux: ux / l,
          uz: uz / l,
          c: channelHalf(lerp(f.half[i0], f.half[i1], at)) + 0.5,
          y: lerp(f.lvl[i0], f.lvl[i1], at),
        });
      }
    }
    if (line.length < 2) continue;
    const rows: V[][] = line.map((p, j) => {
      const at = (o: number) => [p.x - p.uz * o * side, p.z + p.ux * o * side];
      const g = (o: number) => stage.groundAt(at(o)[0], at(o)[1]);
      // Never higher than the ground at its outer edges (water held in, not
      // standing in the air), and the last row dry, so it tapers to an end.
      let y = Math.min(p.y, g(-p.c) - 0.01, g(p.c) - 0.01);
      if (j === line.length - 1) y = Math.min(y, g(0) - 0.01);
      const row: V[] = [];
      for (let i = 0; i <= ACROSS; i++) {
        const [x, z] = at((i / ACROSS - 0.5) * 2 * p.c);
        row.push(vert(x, z, y));
      }
      return row;
    });
    grid(rows);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeBoundingSphere();
  return g;
}

/** The fords' water. `keep` says where the ground is drawn in detail (none
 *  is drawn where the ground is too coarse to hold it). */
export function addFords(root: THREE.Object3D, stage: RoadLike, fords: Ford[], keep?: (x: number, z: number) => boolean): void {
  const b = stage.biome;
  if (!fords.length) return;
  const deep = new THREE.Color(b.water?.color ?? 0x2a4a58).lerp(new THREE.Color(b.roadColor), 0.25);
  const shallow = deep.clone().lerp(new THREE.Color(b.roadColor), 0.45).lerp(new THREE.Color(0xd8e4e6), 0.2);
  // See-through, so the road shows under the water. The road and verges are
  // drawn pulled toward the eye (more the flatter they are seen), so the water,
  // only a hand's depth over them, must be pulled a step further, as puddles
  // are, or far off the road shows through it.
  const mat = onGround(retroMaterial({ water: true, gloss: b.water?.ice ? 0.15 : 0.45, opacity: 0.7, side: THREE.DoubleSide }), 3);
  for (const f of fords) {
    const geo = fordWater(stage, f, deep, shallow, keep);
    if (geo) root.add(new THREE.Mesh(geo, mat));
  }
}

/** Blocks of terrain grid (`block` m square, corner at ox, oz) that lie under
 *  or beside a ford's water: they must keep every vertex, or the creek's bed
 *  would be smoothed away from under it. */
export function fordBlocks(fords: Ford[], ox: number, oz: number, block: number, nbx: number, nbz: number, mark: (bi: number, bj: number) => void): void {
  const r = block * 0.71 + 7;
  for (const f of fords) {
    const bi0 = Math.max(0, Math.floor((f.box[0] - ox) / block));
    const bj0 = Math.max(0, Math.floor((f.box[1] - oz) / block));
    const bi1 = Math.min(nbx - 1, Math.floor((f.box[2] - ox) / block));
    const bj1 = Math.min(nbz - 1, Math.floor((f.box[3] - oz) / block));
    for (let bj = bj0; bj <= bj1; bj++)
      for (let bi = bi0; bi <= bi1; bi++) if (nearFord(f, ox + (bi + 0.5) * block, oz + (bj + 0.5) * block, r)) mark(bi, bj);
  }
}

/** Tunnel lining, lamps, the earth over it and a stone face at each mouth. */
function tunnel(root: THREE.Object3D, stage: RoadLike, span: Span): void {
  const b = stage.biome;
  const inner = new Tris(); // unlit: no daylight reaches in
  const lamps = new Tris();
  const outer = new Tris();
  const stone = new THREE.Color(b.rockColor);
  const turf = new THREE.Color(b.groundColor).lerp(stone, 0.25);
  /** Point `off` m to the side and `h` m above the road at sample i. */
  const at = (i: number, off: number, h: number): number[] => [stage.xs[i] - stage.dzs[i] * off, stage.ys[i] + h, stage.zs[i] + stage.dxs[i] * off];
  const lining = (i: number): number[][] => {
    const w = stage.halfAt(i) + TUNNEL_WALL;
    return [at(i, -w, -0.4), at(i, -w, 3.5), at(i, -w * 0.62, 4.9), at(i, 0, 5.6), at(i, w * 0.62, 4.9), at(i, w, 3.5), at(i, w, -0.4)];
  };
  const crown = (i: number): number[][] => {
    const o = stage.halfAt(i) + 7.6;
    const lump = (k: number) => fbm(i / 9, k * 3.1, b.seed + 211, 2) * 1.4;
    return [at(i, -o, 9.4), at(i, -o * 0.45, 10.4 + lump(1)), at(i, 0, 11 + lump(2)), at(i, o * 0.45, 10.4 + lump(3)), at(i, o, 9.4)];
  };
  const a = span.a - 2;
  const z = span.b + 2;
  const STEP = 3;
  for (let i = a; i < z; i += STEP) {
    const j = Math.min(z, i + STEP);
    const p = lining(i);
    const q = lining(j);
    for (let k = 0; k < p.length - 1; k++) {
      // Rough rock, lighter low down where the lamps and the mouths reach.
      const shade = (k === 0 || k === 5 ? 0.34 : 0.22) + ((((i * 7 + k * 13) % 11) + 11) % 11) * 0.007;
      const mouth = 1 + 1.3 * Math.max(0, 1 - Math.min(i - a, z - i) / 12);
      inner.quad(p[k], q[k], q[k + 1], p[k + 1], stone, shade * mouth);
    }
    const c = crown(i);
    const d = crown(j);
    for (let k = 0; k < c.length - 1; k++) outer.quad(c[k], c[k + 1], d[k + 1], d[k], k === 0 || k === 3 ? turf : stone, k === 0 || k === 3 ? 1 : 0.85);
  }
  // Lamps along the top of each wall.
  for (let i = span.a + 4; i < span.b; i += 9) {
    for (const side of [-1, 1]) {
      const w = (stage.halfAt(i) + TUNNEL_WALL - 0.04) * side;
      lamps.quad(at(i, w, 3.15), at(i + 1, w, 3.15), at(i + 1, w, 3.45), at(i, w, 3.45), 0xffd890);
      const [x, y, z] = at(i, w * 0.94, 3.3);
      passLamp(x, y, z, 0xffd890, 2.6, 4);
    }
  }
  // The faces: from the vault out to the edge of the cutting.
  for (const i of [a, z]) {
    const p = lining(i);
    const o = stage.halfAt(i) + 7.6;
    const rim = [at(i, -o, -0.4), at(i, -o, 5.5), at(i, -o * 0.6, 10), at(i, 0, 11.2), at(i, o * 0.6, 10), at(i, o, 5.5), at(i, o, -0.4)];
    for (let k = 0; k < p.length - 1; k++) outer.quad(p[k], rim[k], rim[k + 1], p[k + 1], stone, 0.95 + (k % 2) * 0.12);
    // A ring of dressed stone around the mouth.
    const fwd = i === a ? -0.25 : 0.25;
    const out = (v: number[], grow: number) => {
      const c = at(i, 0, 1.5);
      return [c[0] + (v[0] - c[0]) * grow + stage.dxs[i] * fwd, c[1] + (v[1] - c[1]) * grow, c[2] + (v[2] - c[2]) * grow + stage.dzs[i] * fwd];
    };
    for (let k = 0; k < p.length - 1; k++) outer.quad(out(p[k], 1), out(p[k], 1.13), out(p[k + 1], 1.13), out(p[k + 1], 1), 0xb8b0a0, k % 2 ? 1 : 0.82);
  }
  inner.addTo(root, retroMaterial({ unlit: true, side: THREE.DoubleSide }));
  lamps.addTo(root, retroMaterial({ unlit: true, side: THREE.DoubleSide }));
  outer.addTo(root, retroMaterial({ side: THREE.DoubleSide }));
}

export function addTunnels(root: THREE.Object3D, stage: RoadLike, tunnels: Span[]): void {
  for (const t of tunnels) tunnel(root, stage, t);
}

/**
 * Natural arches: boulders heaped from one side of the road over to the other,
 * each foot on its own ground at the foot of the rock fin the road cuts through,
 * with more rock along the fin's crest to either side.
 */
export function addArches(root: THREE.Object3D, stage: RoadLike, arches: number[], rock: (seed: number, color: number) => THREE.BufferGeometry, mat: THREE.Material, b: Biome): void {
  if (!arches.length) return;
  const geos = [rock(21, b.rockColor), rock(22, b.rockColor), rock(23, b.rockColor)];
  for (const i of arches) {
    const rng = mulberry32(b.seed * 7 + i);
    const half = stage.halfAt(i) + 4.2;
    const x0 = stage.xs[i];
    const z0 = stage.zs[i];
    const px = -stage.dzs[i];
    const pz = stage.dxs[i];
    const ground = (off: number) => stage.groundAt(x0 + px * off, z0 + pz * off);
    // Each foot on the ground under it; the crown a fixed height over the road.
    const yL = Math.min(ground(half), stage.ys[i] + 1.5);
    const yR = Math.min(ground(-half), stage.ys[i] + 1.5);
    const crown = stage.ys[i] + ARCH_TOP;
    const place = (off: number, y: number, along: number, s: number) => {
      const m = new THREE.Mesh(geos[Math.floor(rng() * 3)], mat);
      m.position.set(x0 + px * off + stage.dxs[i] * (along + rng() - 0.5), y, z0 + pz * off + stage.dzs[i] * (along + rng() - 0.5));
      m.rotation.set((rng() - 0.5) * 0.5, rng() * 6.28, (rng() - 0.5) * 0.5);
      m.scale.set(s, s * 1.2, s);
      root.add(m);
    };
    const N = 22;
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI;
      const off = Math.cos(a) * half;
      const foot = 1 - Math.sin(a);
      // From the foot's own ground up to the crown.
      const base = lerp(yR, yL, (Math.cos(a) + 1) / 2);
      const y = base + (crown - base) * Math.pow(Math.sin(a), 0.7) - 0.9;
      const s = 1.25 + foot * 0.9 + rng() * 0.35;
      for (const along of foot > 0.55 ? [-1.1, 1.1] : [0]) place(off, y, along, s);
    }
    // The fin running on from each foot, its crest following the ground.
    for (const side of [-1, 1])
      for (let k = 1; k <= 5; k++) {
        const off = side * (half + k * 2.6 + rng() * 1.5);
        place(off, ground(off) - 1.1 - rng() * 0.6, (rng() - 0.5) * 2.2, 1.3 + rng() * 0.7);
      }
  }
}
