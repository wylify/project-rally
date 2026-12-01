// Draws a stage's set pieces: the water of its fords, tunnels and rock arches.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { ARCH_TOP, CREEK_N, CREEK_STEP, FORD_HALF, TUNNEL_WALL, creekDir, creekLevel } from './features';
import type { Ford, RoadLike, Span } from './features';
import { fbm, lerp, mulberry32 } from './noise';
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

/** A ford's water: flat over every bit of the pool by the road that lies
 *  below its level, then a ribbon down each creek at its own level. */
function fordWater(stage: RoadLike, f: Ford): THREE.BufferGeometry | null {
  const CELL = 1.25;
  const t = new Tris();
  const reach = f.pool + 3;
  const under = (x: number, z: number) => stage.groundAt(x, z) < f.level;
  const box = Math.max(reach, FORD_HALF) + 2;
  for (let z = Math.floor((f.cz - box) / CELL) * CELL; z < f.cz + box; z += CELL)
    for (let x = Math.floor((f.cx - box) / CELL) * CELL; x < f.cx + box; x += CELL) {
      const ex = x + CELL / 2 - f.cx;
      const ez = z + CELL / 2 - f.cz;
      if (Math.abs(ex * f.dx + ez * f.dz) > FORD_HALF || Math.abs(ex * f.dz - ez * f.dx) > reach) continue;
      // Only over the road's dip and the creek's own bed, never low ground beside it.
      if (Number.isNaN(creekLevel(f, x + CELL / 2, z + CELL / 2))) continue;
      if (!under(x, z) && !under(x + CELL, z) && !under(x, z + CELL) && !under(x + CELL, z + CELL)) continue;
      t.quad([x, f.level, z], [x, f.level, z + CELL], [x + CELL, f.level, z + CELL], [x + CELL, f.level, z], 0xffffff);
    }
  // The creek either side, from just inside the pool to where it runs out.
  for (const side of [-1, 1]) {
    let prev: number[][] | null = null;
    for (let k = 0; k <= CREEK_N; k++) {
      const idx = CREEK_N + side * k;
      if (k * CREEK_STEP < f.pool - 2) continue;
      const hw = f.half[idx];
      if (hw <= 0.05) break;
      const u = creekDir(f, idx);
      // Tucked into the banks a little.
      const w = hw + 0.3;
      const y = f.lvl[idx];
      const row = [
        [f.px[idx] - u.z * w, y, f.pz[idx] + u.x * w],
        [f.px[idx] + u.z * w, y, f.pz[idx] - u.x * w],
      ];
      if (prev) t.quad(prev[0], row[0], row[1], prev[1], 0xffffff);
      prev = row;
    }
  }
  return t.geometry();
}

export function addFords(root: THREE.Object3D, stage: RoadLike, fords: Ford[]): void {
  const b = stage.biome;
  if (!fords.length) return;
  const color = new THREE.Color(b.water?.color ?? 0x2a4a58).lerp(new THREE.Color(b.roadColor), 0.3);
  // See-through, so the road shows under the water.
  const mat = retroMaterial({ opacity: 0.62, side: THREE.DoubleSide, reflect: 0.55, spec: 0.9, gloss: 90 });
  for (const f of fords) {
    const geo = fordWater(stage, f);
    if (!geo) continue;
    const n = geo.getAttribute('position').count;
    const col = geo.getAttribute('color') as THREE.BufferAttribute;
    const nor = geo.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < n; i++) {
      col.setXYZ(i, color.r, color.g, color.b);
      nor.setXYZ(i, 0, 1, 0);
    }
    root.add(new THREE.Mesh(geo, mat));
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
