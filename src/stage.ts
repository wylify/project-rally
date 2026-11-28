// Stage data: a procedurally generated point-to-point road (arcs + straights),
// a heightfield with the road carved into it, surfaces, and roadside obstacles.
// Physics and rendering both read from the same heightfield, so what you see is
// what the wheels hit.

import { Biome, Surface } from './biomes';
import { clamp, fbm, lerp, mulberry32, smoothstep, valueNoise } from './noise';

export const ROAD_HALF = 3.7;
const CELL = 2.5;
const STAMP_RADIUS = 42;

export interface Obstacle {
  x: number;
  z: number;
  r: number;
  kind: 'tree' | 'rock' | 'bale' | 'person';
  scale: number;
}

/** Non-physical (or simple) trackside dressing placed by the stage. */
export interface Prop {
  kind: 'chevron' | 'bale' | 'spectator' | 'tapePost' | 'board';
  x: number;
  z: number;
  rot: number; // yaw: the prop's +z faces this heading
  dir?: -1 | 1; // chevrons: arrow direction
  seed: number;
}

export interface PaceNote {
  index: number; // sample index where the corner starts
  dir: -1 | 1; // -1 left, 1 right
  severity: number; // 1 (hairpin) .. 6 (flat-out kink)
  length: number;
}

export interface SurfaceSample {
  surface: Surface;
  onRoad: boolean;
  dist: number;
}

/** What the car, camera and game loop need from a road: the fixed Stage and
 *  the streamed endless track both provide it. Indices are centreline samples
 *  (1 m apart). */
export interface Track {
  readonly biome: Biome;
  xs: number[];
  zs: number[];
  ys: number[];
  dxs: number[];
  dzs: number[];
  readonly length: number;
  notes: PaceNote[];
  startIndex: number;
  finishIndex: number;
  checkpoints: number[];
  waterLevel: number | null;
  heightAt(x: number, z: number): number;
  physicsHeightAt(x: number, z: number, bumpiness: number): number;
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void;
  distanceToRoad(x: number, z: number): number;
  surfaceAt(x: number, z: number): SurfaceSample;
  nearestIndex(x: number, z: number): number;
  obstaclesNear(x: number, z: number, out: Obstacle[]): Obstacle[];
}

/** Background forest density 0..1 (dense patches with clearings). */
export function forestAtFor(b: Biome, x: number, z: number): number {
  const f = b.forest;
  if (f <= 0) return 0;
  const n = fbm(x / 210, z / 210, b.seed + 77, 3);
  return smoothstep(0.02, 0.2, n) * f;
}

/** Base rolling terrain of a biome. */
export function terrainRawFor(b: Biome, x: number, z: number): number {
  const s = b.seed;
  let hgt = fbm(x / 260, z / 260, s, 5) * b.hilliness;
  hgt += Math.abs(fbm(x / 90, z / 90, s + 99, 3)) * b.hilliness * 0.25;
  return hgt;
}

/** Distant landscape: base terrain plus mountain ranges that grow with the
 *  distance `out` beyond the playable area. */
export function farHeightFor(b: Biome, x: number, z: number, out: number, base = terrainRawFor(b, x, z)): number {
  let h = base;
  const k = smoothstep(0, 750, out);
  if (k <= 0) return h;
  if (b.mesas) {
    // Flat-topped buttes with steep sides.
    const m = fbm(x / 520, z / 520, b.seed + 300, 4) * 0.5 + 0.5;
    const steps = 3;
    const q = m * steps;
    const t = (Math.floor(q) + smoothstep(0.75, 0.95, q - Math.floor(q))) / steps;
    h += t * b.mountains * k;
  } else {
    const r = 1 - Math.abs(fbm(x / 700, z / 700, b.seed + 300, 5));
    const m = fbm(x / 1500, z / 1500, b.seed + 311, 2) * 0.5 + 0.6;
    h += (r * r * 0.9 + 0.1) * m * b.mountains * k;
  }
  return h;
}

/** Icy patch on the road here? (`amount` 0 = none) */
export function iceAtFor(seed: number, amount: number, x: number, z: number): boolean {
  if (amount <= 0) return false;
  return fbm(x / 9, z / 9, seed + 99, 2) > 0.45 - amount * 0.9;
}

export class Stage implements Track {
  readonly biome: Biome;
  // Centreline, sampled every 1 m.
  xs: number[] = [];
  zs: number[] = [];
  ys: number[] = [];
  dxs: number[] = [];
  dzs: number[] = [];
  notes: PaceNote[] = [];
  get length(): number {
    return this.xs.length;
  }

  // Heightfield
  ox = 0;
  oz = 0;
  nx = 0;
  nz = 0;
  height!: Float32Array;
  dist!: Float32Array;
  nearest!: Int32Array;

  obstacles: Obstacle[] = [];
  props: Prop[] = [];
  /** Tape lines (pairs of world points) in front of spectator areas. */
  tapes: [number, number, number, number][] = [];
  waterLevel: number | null = null;
  private obsGrid = new Map<number, Obstacle[]>();

  startIndex = 25;
  finishIndex = 0;
  checkpoints: number[] = [];

  constructor(biome: Biome) {
    this.biome = biome;
    this.generateCentreline();
    this.computeRoadHeights();
    this.buildHeightfield();
    this.finishIndex = this.length - 40;
    const span = this.finishIndex - this.startIndex;
    this.checkpoints = [0.25, 0.5, 0.75].map((f) => Math.round(this.startIndex + span * f));
    this.computeWater();
    this.placeProps();
    this.placeObstacles();
  }

  /** Background forest density 0..1 (dense patches with clearings). */
  forestAt(x: number, z: number): number {
    return forestAtFor(this.biome, x, z);
  }

  /** Height of the distant landscape: the base terrain plus mountain ranges
   *  that grow with the distance `out` beyond the playable area. */
  farHeight(x: number, z: number, out: number): number {
    return farHeightFor(this.biome, x, z, out);
  }

  // ---------------------------------------------------------------- water
  private computeWater(): void {
    if (!this.biome.water) return;
    const hs: number[] = [];
    for (let k = 0; k < this.height.length; k += 37) hs.push(this.height[k]);
    hs.sort((a, b) => a - b);
    let minRoad = Infinity;
    for (const y of this.ys) minRoad = Math.min(minRoad, y);
    this.waterLevel = Math.min(hs[Math.floor(hs.length * this.biome.water.level)], minRoad - 3);
  }

  // ---------------------------------------------------------------- props
  private placeProps(): void {
    const rng = mulberry32(this.biome.seed * 13 + 5);
    const n = this.length;
    const sideOf = (i: number, side: number, off: number) => ({
      x: this.xs[i] - this.dzs[i] * side * off,
      z: this.zs[i] + this.dxs[i] * side * off,
    });
    const headingTo = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);
    const clearOf = (x: number, z: number, min: number) => this.distanceToRoad(x, z) >= min;
    let crowdToggle = 0;
    for (const note of this.notes) {
      if (note.index < this.startIndex + 60 || note.index > this.finishIndex - 30) continue;
      const mid = clamp(note.index + Math.floor(note.length / 2), 0, n - 1);
      const outside = -note.dir; // `side` +1 is the driver's right
      if (note.severity <= 3) {
        // Chevron boards on the outside, facing the approaching car.
        for (const k of [-10, 0, 10]) {
          const i = clamp(mid + k, 0, n - 1);
          const p = sideOf(i, outside, ROAD_HALF + 2.4);
          if (!clearOf(p.x, p.z, ROAD_HALF + 1.8)) continue;
          const back = clamp(i - 28, 0, n - 1);
          this.props.push({ kind: 'chevron', ...p, rot: headingTo(p.x, p.z, this.xs[back], this.zs[back]), dir: note.dir, seed: i });
        }
      }
      if (note.severity <= 2) {
        // Straw bales lining the outside of tight corners.
        for (let k = -12; k <= 12; k += 2.4) {
          const i = clamp(Math.round(mid + k), 0, n - 1);
          const p = sideOf(i, outside, ROAD_HALF + 1.5);
          if (!clearOf(p.x, p.z, ROAD_HALF + 1.0)) continue;
          const rot = Math.atan2(this.dxs[i], this.dzs[i]);
          this.props.push({ kind: 'bale', ...p, rot, seed: i });
          this.addObstacle({ ...p, r: 0.6, kind: 'bale', scale: 1 });
        }
      }
      if (note.severity <= 4 && crowdToggle++ % 2 === 0) this.crowd(mid, note.dir, 14 + Math.floor(rng() * 10), rng);
    }
    // Crowd and boards around the start.
    this.crowd(this.startIndex + 6, 1, 18, rng);
    this.crowd(this.startIndex + 6, -1, 18, rng);
    this.crowd(this.finishIndex - 4, 1, 14, rng);
    for (let i = this.startIndex + 18; i < this.startIndex + 70; i += 9)
      for (const side of [-1, 1]) {
        const p = sideOf(i, side, ROAD_HALF + 3.2);
        if (!clearOf(p.x, p.z, ROAD_HALF + 2.5)) continue;
        this.props.push({ kind: 'board', ...p, rot: Math.atan2(this.xs[i] - p.x, this.zs[i] - p.z), seed: i });
      }
  }

  /** A group of spectators behind a tape line, on one side of index `i`. */
  private crowd(i: number, side: number, count: number, rng: () => number): void {
    const n = this.length;
    const span = 9 + count * 0.5;
    const tapeOff = ROAD_HALF + 5.5;
    let prev: { x: number; z: number } | null = null;
    for (let k = -span; k <= span; k += 3) {
      const j = clamp(Math.round(i + k), 0, n - 1);
      const x = this.xs[j] - this.dzs[j] * side * tapeOff;
      const z = this.zs[j] + this.dxs[j] * side * tapeOff;
      if (this.distanceToRoad(x, z) < tapeOff - 0.8) {
        prev = null;
        continue;
      }
      this.props.push({ kind: 'tapePost', x, z, rot: 0, seed: j });
      if (prev) this.tapes.push([prev.x, prev.z, x, z]);
      prev = { x, z };
    }
    for (let c = 0; c < count; c++) {
      const j = clamp(Math.round(i + (rng() * 2 - 1) * span), 0, n - 1);
      const off = tapeOff + 1.2 + rng() * 4.5;
      const x = this.xs[j] - this.dzs[j] * side * off + (rng() - 0.5);
      const z = this.zs[j] + this.dxs[j] * side * off + (rng() - 0.5);
      if (this.distanceToRoad(x, z) < tapeOff + 0.8) continue;
      if (this.waterLevel !== null && this.heightAt(x, z) < this.waterLevel + 0.3) continue;
      // Face roughly toward the road.
      const rot = Math.atan2(this.xs[j] - x, this.zs[j] - z) + (rng() - 0.5) * 0.8;
      this.props.push({ kind: 'spectator', x, z, rot, seed: Math.floor(rng() * 1e6) });
      this.addObstacle({ x, z, r: 0.3, kind: 'person', scale: 1 });
    }
  }

  // ---------------------------------------------------------------- centreline
  private generateCentreline(): void {
    const rng = mulberry32(this.biome.seed);
    const target = 2600;
    const conflictR = 75;
    const hash = new Map<number, number[]>();
    const key = (x: number, z: number) => (Math.floor(x / 50) + 1000) * 4096 + (Math.floor(z / 50) + 1000);

    let x = 0;
    let z = 0;
    let h = 0;
    const meanDir = 0;
    const xs = this.xs;
    const zs = this.zs;
    const headings: number[] = [];

    const conflicts = (px: number, pz: number, idx: number): boolean => {
      const cx = Math.floor(px / 50);
      const cz = Math.floor(pz / 50);
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) {
          const list = hash.get((cx + i + 1000) * 4096 + (cz + j + 1000));
          if (!list) continue;
          for (const k of list) {
            if (k > idx - 160) continue;
            const ddx = xs[k] - px;
            const ddz = zs[k] - pz;
            if (ddx * ddx + ddz * ddz < conflictR * conflictR) return true;
          }
        }
      return false;
    };

    const push = (px: number, pz: number, ph: number) => {
      const idx = xs.length;
      xs.push(px);
      zs.push(pz);
      headings.push(ph);
      const k = key(px, pz);
      let l = hash.get(k);
      if (!l) hash.set(k, (l = []));
      l.push(idx);
    };

    const popTo = (n: number) => {
      while (xs.length > n) {
        const idx = xs.length - 1;
        const l = hash.get(key(xs[idx], zs[idx]));
        if (l) l.pop();
        xs.pop();
        zs.pop();
        headings.pop();
      }
    };

    // Run-up straight.
    for (let i = 0; i < 80; i++) {
      push(x, z, h);
      x += Math.sin(h);
      z += Math.cos(h);
    }

    let fails = 0;
    let lastDir = 1;
    while (xs.length < target && fails < 400) {
      const startLen = xs.length;
      const sx = x;
      const sz = z;
      const sh = h;

      // Pick a segment: straight then corner.
      const straight = rng() < 0.25 ? 10 + rng() * 30 : 30 + rng() * 140;
      const roll = rng();
      let radius: number;
      let angle: number;
      if (roll < 0.09) {
        radius = 11 + rng() * 6; // hairpin
        angle = (150 + rng() * 30) * (Math.PI / 180);
      } else if (roll < 0.4) {
        radius = 20 + rng() * 25; // tight
        angle = (40 + rng() * 70) * (Math.PI / 180);
      } else if (roll < 0.75) {
        radius = 45 + rng() * 50; // medium
        angle = (25 + rng() * 60) * (Math.PI / 180);
      } else {
        radius = 100 + rng() * 140; // fast
        angle = (15 + rng() * 35) * (Math.PI / 180);
      }
      // Bias turning back toward the mean direction so the stage travels outward.
      let dir: number;
      const drift = h - meanDir;
      if (Math.abs(drift) > 1.2) dir = drift > 0 ? -1 : 1;
      else dir = rng() < 0.5 + (lastDir === 1 ? -0.15 : 0.15) ? 1 : -1;
      if (fails > 0 && fails % 2 === 1) dir = -dir;

      let ok = true;
      for (let s = 0; s < straight && ok; s++) {
        push(x, z, h);
        x += Math.sin(h);
        z += Math.cos(h);
        if (conflicts(x, z, xs.length)) ok = false;
      }
      const cornerStart = xs.length;
      const steps = Math.round(angle * radius);
      for (let s = 0; s < steps && ok; s++) {
        push(x, z, h);
        h += dir / radius;
        x += Math.sin(h);
        z += Math.cos(h);
        if (conflicts(x, z, xs.length)) ok = false;
      }
      if (!ok) {
        popTo(startLen);
        x = sx;
        z = sz;
        h = sh;
        fails++;
        continue;
      }
      fails = 0;
      lastDir = dir;
      // Pace note: severity from radius, rally style 1 (hairpin) .. 6 (fast).
      const sev = radius < 18 ? 1 : radius < 30 ? 2 : radius < 45 ? 3 : radius < 70 ? 4 : radius < 110 ? 5 : 6;
      // Heading increasing turns the road toward +x, which is the driver's LEFT
      // (car right = -x), so a positive `dir` is a left-hander.
      this.notes.push({ index: cornerStart, dir: -dir as -1 | 1, severity: sev, length: steps });
    }
    // Run-out straight.
    for (let i = 0; i < 90; i++) {
      push(x, z, h);
      x += Math.sin(h);
      z += Math.cos(h);
    }
    for (const hd of headings) {
      this.dxs.push(Math.sin(hd));
      this.dzs.push(Math.cos(hd));
    }
  }

  terrainRaw(x: number, z: number): number {
    return terrainRawFor(this.biome, x, z);
  }

  private computeRoadHeights(): void {
    const n = this.length;
    let ys = new Array<number>(n);
    for (let i = 0; i < n; i++) ys[i] = this.terrainRaw(this.xs[i], this.zs[i]);
    // Smooth along the road (box blur x3 ≈ gaussian).
    const blur = (src: number[], r: number) => {
      const out = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        let c = 0;
        for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) {
          sum += src[k];
          c++;
        }
        out[i] = sum / c;
      }
      return out;
    };
    ys = blur(blur(blur(ys, 22), 22), 12);
    // Limit grade to ~11 % so it stays drivable, then re-smooth for crests.
    const maxGrade = 0.09;
    for (let i = 1; i < n; i++) ys[i] = clamp(ys[i], ys[i - 1] - maxGrade, ys[i - 1] + maxGrade);
    for (let i = n - 2; i >= 0; i--) ys[i] = clamp(ys[i], ys[i + 1] - maxGrade, ys[i + 1] + maxGrade);
    ys = blur(blur(blur(ys, 28), 28), 20);
    // Flatten the start and finish areas.
    const s0 = ys[this.startIndex];
    for (let i = 0; i < this.startIndex + 70; i++) ys[i] = lerp(s0, ys[i], smoothstep(this.startIndex, this.startIndex + 70, i));
    this.ys = ys;
  }

  // ---------------------------------------------------------------- heightfield
  private buildHeightfield(): void {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (let i = 0; i < this.length; i++) {
      minX = Math.min(minX, this.xs[i]);
      maxX = Math.max(maxX, this.xs[i]);
      minZ = Math.min(minZ, this.zs[i]);
      maxZ = Math.max(maxZ, this.zs[i]);
    }
    const margin = 300;
    this.ox = Math.floor((minX - margin) / CELL) * CELL;
    this.oz = Math.floor((minZ - margin) / CELL) * CELL;
    this.nx = Math.ceil((maxX + margin - this.ox) / CELL) + 1;
    this.nz = Math.ceil((maxZ + margin - this.oz) / CELL) + 1;
    const N = this.nx * this.nz;
    this.height = new Float32Array(N);
    this.dist = new Float32Array(N).fill(1e9);
    this.nearest = new Int32Array(N).fill(-1);

    const rc = Math.ceil(STAMP_RADIUS / CELL);
    for (let i = 0; i < this.length; i++) {
      const px = this.xs[i];
      const pz = this.zs[i];
      const ci = Math.round((px - this.ox) / CELL);
      const cj = Math.round((pz - this.oz) / CELL);
      for (let dj = -rc; dj <= rc; dj++) {
        const j = cj + dj;
        if (j < 0 || j >= this.nz) continue;
        for (let di = -rc; di <= rc; di++) {
          const ii = ci + di;
          if (ii < 0 || ii >= this.nx) continue;
          const wx = this.ox + ii * CELL - px;
          const wz = this.oz + j * CELL - pz;
          const d = Math.sqrt(wx * wx + wz * wz);
          if (d > STAMP_RADIUS) continue;
          const idx = j * this.nx + ii;
          if (d < this.dist[idx]) {
            this.dist[idx] = d;
            this.nearest[idx] = i;
          }
        }
      }
    }

    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const idx = j * this.nx + i;
        const x = this.ox + i * CELL;
        const z = this.oz + j * CELL;
        let t = this.terrainRaw(x, z);
        const n = this.nearest[idx];
        if (n >= 0) {
          // Project onto the road tangent for a smooth height and a true
          // perpendicular distance (the 1 m sampling would leave steps).
          const ex = x - this.xs[n];
          const ez = z - this.zs[n];
          const along = ex * this.dxs[n] + ez * this.dzs[n];
          const perp = Math.abs(ex * this.dzs[n] - ez * this.dxs[n]);
          const n2 = clamp(n + (along >= 0 ? 1 : -1), 0, this.length - 1);
          const ry = n2 === n ? this.ys[n] : lerp(this.ys[n], this.ys[n2], Math.min(1, Math.abs(along)));
          const d = Math.min(this.dist[idx], perp + 0.0);
          this.dist[idx] = d;
          // Raise/lower terrain smoothly toward the road; shallow ditch beside it.
          const w = smoothstep(ROAD_HALF + 2.5, STAMP_RADIUS - 6, d);
          const ditch = -0.55 * Math.exp(-(((d - (ROAD_HALF + 2.6)) / 1.3) ** 2));
          t = lerp(ry, t, w) + ditch * (1 - w);
        }
        this.height[idx] = t;
      }
    }
  }

  private cellSample(arr: Float32Array, x: number, z: number): number {
    const fx = (x - this.ox) / CELL;
    const fz = (z - this.oz) / CELL;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= this.nx - 1 || j >= this.nz - 1) return NaN;
    const tx = fx - i;
    const tz = fz - j;
    const a = arr[j * this.nx + i];
    const b = arr[j * this.nx + i + 1];
    const c = arr[(j + 1) * this.nx + i];
    const d = arr[(j + 1) * this.nx + i + 1];
    // Match the mesh triangulation (diagonal from (i,j+1) to (i+1,j)).
    if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
    return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }

  /** Height of the rendered ground at (x, z). */
  heightAt(x: number, z: number): number {
    const h = this.cellSample(this.height, x, z);
    return Number.isNaN(h) ? this.terrainRaw(x, z) : h;
  }

  /** Height the wheels feel: ground plus small surface bumps. */
  physicsHeightAt(x: number, z: number, bumpiness: number): number {
    return this.heightAt(x, z) + valueNoise(x * 0.35, z * 0.35, 7) * bumpiness * 0.45;
  }

  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void {
    const e = 0.6;
    const hl = this.heightAt(x - e, z);
    const hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e);
    const hu = this.heightAt(x, z + e);
    let nx = hl - hr;
    let ny = 2 * e;
    let nz = hd - hu;
    const l = Math.hypot(nx, ny, nz);
    out.x = nx / l;
    out.y = ny / l;
    out.z = nz / l;
  }

  distanceToRoad(x: number, z: number): number {
    const d = this.cellSample(this.dist, x, z);
    return Number.isNaN(d) || d > 1e8 ? 1e9 : d;
  }

  surfaceAt(x: number, z: number): SurfaceSample {
    const d = this.distanceToRoad(x, z);
    const onRoad = d < ROAD_HALF + 0.3;
    const ice = this.biome.ice;
    if (onRoad && ice && this.iceAt(x, z)) return { surface: ice.surface, onRoad, dist: d };
    return { surface: onRoad ? this.biome.road : this.biome.verge, onRoad, dist: d };
  }

  /** Icy patch on the road here? (only when it freezes) */
  iceAt(x: number, z: number): boolean {
    return iceAtFor(this.biome.seed, this.biome.ice?.amount ?? 0, x, z);
  }

  /** Nearest centreline sample index, or -1 if far from the road. */
  nearestIndex(x: number, z: number): number {
    const i = Math.round((x - this.ox) / CELL);
    const j = Math.round((z - this.oz) / CELL);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return this.nearest[j * this.nx + i];
  }

  // ---------------------------------------------------------------- obstacles
  private placeObstacles(): void {
    const rng = mulberry32(this.biome.seed * 7 + 3);
    const b = this.biome;
    const spacing = 10 / Math.max(0.05, b.treeDensity);
    for (let s = 0; s < this.length; s += spacing * (0.5 + rng())) {
      const i = Math.floor(s);
      for (const side of [-1, 1]) {
        if (rng() > 0.85) continue;
        // Cluster close to the road with a long tail outward.
        const off = ROAD_HALF + 4.5 + Math.pow(rng(), 1.8) * 34;
        const nxp = -this.dzs[i] * side;
        const nzp = this.dxs[i] * side;
        const x = this.xs[i] + nxp * off + (rng() - 0.5) * 4;
        const z = this.zs[i] + nzp * off + (rng() - 0.5) * 4;
        if (this.distanceToRoad(x, z) < ROAD_HALF + 4) continue;
        if (!this.freeSpot(x, z, 2.2)) continue;
        const isRock = rng() < (b.id === 'desert' ? 0.55 : 0.12);
        const scale = 0.7 + rng() * 0.8;
        this.addObstacle({ x, z, r: isRock ? 1.1 * scale : 0.35 * scale, kind: isRock ? 'rock' : 'tree', scale });
      }
    }
    // Background scenery (no collision importance, but registered anyway).
    for (let k = 0; k < 900 * b.treeDensity; k++) {
      const i = Math.floor(rng() * this.length);
      const side = rng() < 0.5 ? -1 : 1;
      const off = 40 + rng() * 140;
      const x = this.xs[i] - this.dzs[i] * side * off;
      const z = this.zs[i] + this.dxs[i] * side * off;
      if (this.distanceToRoad(x, z) < 30) continue;
      if (!this.freeSpot(x, z, 2)) continue;
      const scale = 0.8 + rng() * 1.0;
      const isRock = rng() < (b.id === 'desert' ? 0.5 : 0.08);
      this.addObstacle({ x, z, r: isRock ? 1.1 * scale : 0.35 * scale, kind: isRock ? 'rock' : 'tree', scale });
    }
  }

  /** Dry land with nothing else standing within `r`. */
  freeSpot(x: number, z: number, r: number): boolean {
    if (this.waterLevel !== null && this.heightAt(x, z) < this.waterLevel + 0.4) return false;
    for (const o of this.obstaclesNear(x, z, this.tmpObs)) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (r + o.r) ** 2) return false;
    return true;
  }
  private tmpObs: Obstacle[] = [];

  private addObstacle(o: Obstacle): void {
    this.obstacles.push(o);
    const k = this.obsKey(Math.floor(o.x / 10), Math.floor(o.z / 10));
    let l = this.obsGrid.get(k);
    if (!l) this.obsGrid.set(k, (l = []));
    l.push(o);
  }

  private obsKey(i: number, j: number): number {
    return (i + 5000) * 10000 + (j + 5000);
  }

  obstaclesNear(x: number, z: number, out: Obstacle[]): Obstacle[] {
    out.length = 0;
    const ci = Math.floor(x / 10);
    const cj = Math.floor(z / 10);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const l = this.obsGrid.get(this.obsKey(ci + i, cj + j));
        if (l) for (const o of l) out.push(o);
      }
    return out;
  }
}
