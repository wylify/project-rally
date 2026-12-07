// Life and landmarks of the cloud lands, along any road (stages and endless
// runs alike), built stretch by stretch a little ahead of the car from the
// road's own seed and dropped behind it: marker poles, stone switchbacks, shrines, prayer flags, viewpoints, lodges, a cable
// car, waterfalls, footbridges, terraced tea, masts and observatories on the
// heights, landslides that leave the road
// loose, rock falls that come down onto it as the car approaches, herds of
// llamas and goats, big birds circling over the cloud, and wisps of cloud
// streaming over the road at the layer's edge.
//
// Nothing here changes a road that is not in a cloud land.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { cloudDensity } from './cloud';
import type { CloudLayer } from './cloud';
import { clamp, mulberry32, smoothstep } from './noise';
import { retroMaterial } from './retro';
import type { Track } from './stage';
import { GB } from './structures';
import {
  cabinGeometry,
  cableStation,
  cableTower,
  flagLine,
  footbridge,
  goatGeometry,
  llamaGeometry,
  lodge,
  markerPole,
  mast,
  observatory,
  scree,
  shrine,
  soarBody,
  soarWing,
  terraceRows,
  viewpoint,
  warningSign,
  waterfallMaterial,
  wispMaterial,
} from './highlandMesh';
import type { P3 } from './highlandMesh';

/** A road as this module sees it: the Track, and what Stage and EndlessTrack add. */
type Road = Track & { halfAt?(i: number): number; biomeAt?(i: number): Biome; loose?: [number, number][] };

/** Length of road (m) each stretch of set pieces covers. */
const STRETCH = 250;
/** Marker poles stand this far apart along each edge. */
const POLE_EVERY = 18;

interface Animal {
  mesh: THREE.Mesh;
  heading: number;
  speed: number;
  phase: number;
}

interface Falling {
  mesh: THREE.Mesh;
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: number;
  resting: boolean;
  kicked: number;
}

/** A slope where rocks come down as the car approaches. */
interface FallSite {
  i: number;
  side: number;
  fired: boolean;
  rocks: Falling[];
}

interface Cable {
  /** The loop the cabins ride: up one cable and back down the other. */
  pts: THREE.Vector3[];
  len: number[];
  total: number;
  cabins: THREE.Mesh[];
  heading: number[];
}

interface Stretch {
  group: THREE.Group;
  herd: Animal[];
  falls: FallSite[];
  cables: Cable[];
  loose: [number, number][];
}

interface Bird {
  body: THREE.Group;
  wings: THREE.Mesh[];
  r: number;
  a: number;
  w: number;
  dy: number;
  phase: number;
}

const WISPS = 48;

export class Highland {
  readonly root = new THREE.Group();
  private mat = retroMaterial({ side: THREE.DoubleSide });
  private water = waterfallMaterial();
  private stretches = new Map<number, Stretch | null>();
  private llama = [llamaGeometry(0xece6da), llamaGeometry(0x8a5a3a), llamaGeometry(0x3a3230)];
  private goat = [goatGeometry(0xe2dcd0), goatGeometry(0x9a7e5e)];
  private cabin = [cabinGeometry(0xd83a2a), cabinGeometry(0xe8c020)];
  private rockGeo: THREE.BufferGeometry;
  private birds: Bird[] = [];
  private birdCentre = new THREE.Vector3(NaN, 0, 0);
  private wing = soarWing();
  private bodyGeo = soarBody();
  private wisp: THREE.Mesh | null = null;
  private wispState = Array.from({ length: WISPS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vz: 0, life: 0, max: 1, size: 1 }));
  private wind: { x: number; z: number };
  private t = 0;
  private rng: () => number;
  /** What has been placed, and where (for checks and debugging). */
  readonly placed: { kind: string; x: number; z: number }[] = [];

  private mark(kind: string, x: number, z: number): void {
    if (this.placed.length < 2000) this.placed.push({ kind, x, z });
  }

  constructor(
    private road: Road,
    private b: Biome,
    private seed: number,
  ) {
    const g = new GB();
    g.at(0, 0, 0, 0);
    g.box(0, 0, 0, 0.9, 0.7, 0.8, 0x7a766e, 0x8a867e);
    g.at(0.15, 0.2, 0.1, 0.7);
    g.box(0, 0, 0, 0.6, 0.5, 0.7, 0x6e6a64);
    this.rockGeo = g.geometry()!;
    this.rng = mulberry32(seed * 13 + 5);
    const a = this.rng() * Math.PI * 2;
    this.wind = { x: Math.cos(a) * 2.2, z: Math.sin(a) * 2.2 };
    this.makeWisps();
    if (!b.night) this.makeBirds();
    // The first stretches now, so their shaders compile with the rest of the world.
    this.manage(road.startIndex);
  }

  /** Is the road at sample i in a cloud land? */
  private biomeAt(i: number): Biome {
    return this.road.biomeAt ? this.road.biomeAt(clamp(i, 0, this.road.length - 1)) : this.road.biome;
  }

  private half(i: number): number {
    return this.road.halfAt ? this.road.halfAt(clamp(i, 0, this.road.length - 1)) : 3.7;
  }

  /** The point `off` m to one side (+1 right, -1 left) of road sample i. */
  private side(i: number, side: number, off: number): { x: number; z: number } {
    const r = this.road;
    return { x: r.xs[i] - r.dzs[i] * side * off, z: r.zs[i] + r.dxs[i] * side * off };
  }

  private dry(x: number, z: number): boolean {
    const w = this.road.waterLevel;
    return w === null || this.road.heightAt(x, z) > w + 0.8;
  }

  /** Builds the stretches ahead and drops those left behind. */
  private manage(index: number): void {
    const mid = Math.floor(index / STRETCH);
    for (const [k, s] of this.stretches)
      if (k < mid - 1 || k > mid + 6) {
        if (s) this.drop(s);
        this.stretches.delete(k);
      }
    for (let k = mid - 1; k <= mid + 5; k++) {
      if (k < 0 || this.stretches.has(k)) continue;
      // Endless roads: wait until the road through it is laid.
      if ((k + 1) * STRETCH + 120 > this.road.length && this.road.length < this.road.finishIndex) continue;
      this.stretches.set(k, this.build(k));
    }
  }

  private drop(s: Stretch): void {
    this.root.remove(s.group);
    s.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && !m.userData.shared) m.geometry.dispose();
    });
    if (this.road.loose && s.loose.length) this.road.loose = this.road.loose.filter((l) => !s.loose.includes(l));
  }

  // ---------------------------------------------------------------- placing a stretch
  private build(k: number): Stretch | null {
    const r = this.road;
    const a = Math.max(r.startIndex - 60, k * STRETCH);
    const e = Math.min(r.finishIndex + 60, (k + 1) * STRETCH, r.length - 1);
    if (e - a < 40) return null;
    const midI = (a + e) >> 1;
    const bm = this.biomeAt(midI);
    if (!bm.cloud) return null;
    const layer = r.cloudAt?.(midI) ?? null;
    const rng = mulberry32((this.seed * 2654435761) ^ (k * 40503 + 17));
    const s: Stretch = { group: new THREE.Group(), herd: [], falls: [], cables: [], loose: [] };
    const gb = new GB();
    const taken: { x: number; z: number; r: number }[] = [];
    const free = (x: number, z: number, rad: number) => !taken.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < (t.r + rad) ** 2);
    const take = (x: number, z: number, rad: number) => taken.push({ x, z, r: rad });
    const pick = (lo = a + 10, hi = e - 10) => Math.floor(lo + rng() * Math.max(1, hi - lo));

    this.poles(gb, a, e, take);
    this.stoneBends(gb, a, e, take);

    // Rock falls: a steep slope above the road; a warning sign before it.
    if (rng() < 0.4) {
      const i = pick();
      const side = this.uphill(i, 35, 5);
      if (side) {
        s.falls.push({ i, side, fired: false, rocks: [] });
        this.mark('rockfall', r.xs[i], r.zs[i]);
        this.sign(gb, i - 70, side, take);
      }
    }
    // A landslide: scree over the verge and a loose stretch of road.
    if (rng() < 0.2) {
      const i = pick(a + 20, e - 50);
      const side = this.uphill(i + 15, 30, 4);
      if (side) this.landslide(gb, i, side, rng, s, take);
    }
    if (rng() < 0.3) this.wayShrine(gb, pick(), rng() < 0.5 ? -1 : 1, rng, free, take);
    if (rng() < 0.35) this.flags(gb, a, e, rng, free, take);
    if (rng() < 0.35) this.lookout(gb, a, e, layer, free, take);
    if (rng() < 0.1) this.mountainLodge(gb, pick(), rng, free, take);
    if (rng() < 0.12) this.cableCar(gb, pick(a + 40, e - 40), rng, s, free, take);
    if (rng() < 0.45) for (let t = 0; t < 8 && !this.waterfall(s, pick(), rng, free, take); t++);
    if (rng() < 0.3) this.ropeBridge(gb, pick(), rng, free, take);
    // Tea grows on the slopes in and under the cloud, where there is forest land.
    if (bm.forest > 0.5 && rng() < 0.3) this.terraces(gb, pick(), rng, layer, free, take);
    if (rng() < 0.22) this.summit(gb, midI, rng, layer, take);
    if (rng() < 0.4) this.herd(s, pick(), rng, bm);

    const geo = gb.geometry();
    if (geo) s.group.add(new THREE.Mesh(geo, this.mat));
    for (const c of s.cables) for (const m of c.cabins) s.group.add(m);
    this.root.add(s.group);
    if (s.loose.length) r.loose = [...(r.loose ?? []), ...s.loose];
    return s;
  }

  /** Which side (+1 / -1) the ground rises `rise` m within `off` m of the road at i, if either. */
  private uphill(i: number, off: number, rise: number): number {
    const r = this.road;
    const y = r.ys[i];
    let best = 0;
    let side = 0;
    for (const sd of [-1, 1]) {
      const p = this.side(i, sd, this.half(i) + off);
      const q = this.side(i, sd, this.half(i) + off * 2);
      const d = Math.min(r.heightAt(p.x, p.z) - y, (r.heightAt(q.x, q.z) - y) / 2);
      if (d > rise && d > best) {
        best = d;
        side = sd;
      }
    }
    return side;
  }

  /** Is (x, z) the road's own verge at sample i: right beside it, not on a bridge or in a tunnel? */
  private verge(i: number, x: number, z: number, off: number): boolean {
    const r = this.road;
    if (Math.abs(r.distanceToRoad(x, z) - off) > 0.7) return false;
    if (Math.abs(r.heightAt(x, z) - r.ys[i]) > 1.8) return false;
    return !(r.ceilingAt && r.ceilingAt(x, z) < 1e5);
  }

  private poles(gb: GB, a: number, e: number, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    for (let i = Math.ceil(a / POLE_EVERY) * POLE_EVERY; i < e; i += POLE_EVERY) {
      if (i < r.startIndex + 10 || i > r.finishIndex - 10) continue;
      for (const sd of [-1, 1]) {
        const off = this.half(i) + 1.15;
        const p = this.side(i, sd, off);
        if (!this.verge(i, p.x, p.z, off)) continue;
        markerPole(gb, p.x, r.heightAt(p.x, p.z), p.z, Math.atan2(r.dxs[i], r.dzs[i]));
        take(p.x, p.z, 0.6);
      }
    }
  }

  /** Heading change (rad, signed) over `span` samples either side of i. */
  private turnAt(i: number, span: number): number {
    const r = this.road;
    const p = clamp(i - span, 0, r.length - 1);
    const q = clamp(i + span, 0, r.length - 1);
    let d = Math.atan2(r.dxs[q], r.dzs[q]) - Math.atan2(r.dxs[p], r.dzs[p]);
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  /**
   * Stone switchbacks: at each hairpin, a dry-stone retaining face holds up the outside where the land
   * falls away (its top just under the road's edge, nothing to drive into),
   * and stone cross-drains are set into the road on the way in and out.
   * No random numbers: the hairpins are the road's own.
   */
  private stoneBends(gb: GB, a: number, e: number, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    const SPAN = 18;
    for (let i = a; i < e; i += 3) {
      if (i < r.startIndex + 30 || i > r.finishIndex - 30) continue;
      const turn = Math.abs(this.turnAt(i, SPAN));
      // The apex: a hairpin's sharpest point within 30 samples either way.
      if (turn < 1.7 || Math.abs(this.turnAt(i - 3, SPAN)) > turn || Math.abs(this.turnAt(i + 3, SPAN)) >= turn) continue;
      // The inside of the bend lies nearer the road before and after it.
      const before = clamp(i - 24, 0, r.length - 1);
      const after = clamp(i + 24, 0, r.length - 1);
      const near = (sd: number) => {
        const p = this.side(i, sd, 6);
        return Math.hypot(p.x - r.xs[before], p.z - r.zs[before]) + Math.hypot(p.x - r.xs[after], p.z - r.zs[after]);
      };
      const inside = near(1) < near(-1) ? 1 : -1;
      this.retaining(gb, i - 22, i + 22, -inside);
      for (const j of [i - 34, i + 34]) this.crossDrain(gb, j);
      take(r.xs[i], r.zs[i], 4);
      this.mark('switchback', r.xs[i], r.zs[i]);
    }
  }

  /** A dry-stone face under the road's outer edge where the land drops away. */
  private retaining(gb: GB, i0: number, i1: number, sd: number): void {
    const r = this.road;
    const STEP = 3;
    for (let j = Math.max(0, i0); j < Math.min(i1, r.length - STEP); j += STEP) {
      const off = this.half(j) + 0.35;
      const p = this.side(j, sd, off);
      const q = this.side(j + STEP, sd, this.half(j + STEP) + 0.35);
      const out = this.side(j, sd, off + 1.5);
      const ground = r.heightAt(out.x, out.z);
      const top = r.ys[j] - 0.08;
      if (top - ground < 0.6 || (r.ceilingAt && r.ceilingAt(p.x, p.z) < 1e5)) continue;
      const h = Math.min(6, top - ground + 0.6);
      const len = Math.hypot(q.x - p.x, q.z - p.z) + 0.15;
      gb.at((p.x + q.x) / 2, top, (p.z + q.z) / 2, Math.atan2(q.x - p.x, q.z - p.z));
      // Courses of stone: a darker band every other block.
      const k = (j / STEP) & 1;
      gb.box(0, -h / 2, 0, 0.7, h, len, k ? 0x86806f : 0x787263, 0x958f80);
      gb.box(0, -h * 0.35, 0.01, 0.74, 0.18, len * 0.96, 0x625d52);
    }
  }

  /** A stone bar set across the road to turn the rain off it. */
  private crossDrain(gb: GB, j: number): void {
    const r = this.road;
    if (j < r.startIndex || j > r.finishIndex || j >= r.length) return;
    if (r.ceilingAt && r.ceilingAt(r.xs[j], r.zs[j]) < 1e5) return;
    const w = this.half(j) * 2 + 0.4;
    gb.at(r.xs[j], r.ys[j], r.zs[j], Math.atan2(r.dxs[j], r.dzs[j]));
    gb.box(0, 0.03, 0, w, 0.09, 0.36, 0x6e695e, 0x8c8678);
  }

  private sign(gb: GB, i: number, side: number, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    if (i < r.startIndex + 20) return;
    // Facing the oncoming car, on the right of the road.
    const sd = side;
    const off = this.half(i) + 2;
    const p = this.side(i, sd, off);
    if (!this.verge(i, p.x, p.z, off)) return;
    warningSign(gb, p.x, r.heightAt(p.x, p.z), p.z, Math.atan2(r.dxs[i], r.dzs[i]) + Math.PI);
    take(p.x, p.z, 1);
  }

  private landslide(gb: GB, i: number, side: number, rng: () => number, s: Stretch, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    const len = 26 + Math.floor(rng() * 20);
    const rocks: { x: number; y: number; z: number; s: number; rot: number }[] = [];
    for (let k = 0; k < len * 3; k++) {
      const j = i + Math.floor(rng() * len);
      // Most of it heaped on the verge and up the slope; a scatter over the road.
      const onRoad = rng() < 0.25;
      const off = onRoad ? (rng() * 2 - 0.4) * this.half(j) : this.half(j) + 0.3 + rng() * rng() * 14;
      const p = this.side(j, side, off);
      const sz = onRoad ? 0.1 + rng() * 0.16 : 0.3 + rng() * 0.9;
      rocks.push({ x: p.x, y: r.heightAt(p.x, p.z) - sz * 0.1, z: p.z, s: sz, rot: rng() * 6.28 });
    }
    scree(gb, rocks, 0x7a7468);
    this.sign(gb, i - 70, side, take);
    s.loose.push([i, i + len]);
    this.mark('landslide', r.xs[i], r.zs[i]);
    const m = this.side(i + (len >> 1), side, this.half(i) + 6);
    take(m.x, m.z, len / 2);
  }

  private wayShrine(gb: GB, i: number, sd: number, rng: () => number, free: (x: number, z: number, r: number) => boolean, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    const off = this.half(i) + 3.2;
    const p = this.side(i, sd, off);
    if (!this.verge(i, p.x, p.z, off) || !free(p.x, p.z, 2)) return;
    shrine(gb, p.x, r.heightAt(p.x, p.z) - 0.05, p.z, Math.atan2(r.xs[i] - p.x, r.zs[i] - p.z), Math.floor(rng() * 9));
    this.mark('shrine', p.x, p.z);
    take(p.x, p.z, 2);
  }

  /** Prayer flags strung over the road at its highest point in the stretch, or along the verge. */
  private flags(gb: GB, a: number, e: number, rng: () => number, free: (x: number, z: number, r: number) => boolean, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    let top = a + 10;
    for (let i = a + 10; i < e - 10; i += 3) if (r.ys[i] > r.ys[top]) top = i;
    const seed = Math.floor(rng() * 5);
    if (rng() < 0.6) {
      const off = this.half(top) + 2.4;
      const p = this.side(top, -1, off);
      const q = this.side(top, 1, off);
      if (!this.verge(top, p.x, p.z, off) || !this.verge(top, q.x, q.z, off) || !free(p.x, p.z, 1) || !free(q.x, q.z, 1)) return;
      const gp = r.heightAt(p.x, p.z);
      const gq = r.heightAt(q.x, q.z);
      // High enough over the road that the car passes well under the sag.
      const y = r.ys[top] + 6.2;
      flagLine(gb, { x: p.x, y, z: p.z }, { x: q.x, y, z: q.z }, gp, gq, seed);
      this.mark('flags', p.x, p.z);
      take(p.x, p.z, 1);
      take(q.x, q.z, 1);
      return;
    }
    const sd = rng() < 0.5 ? -1 : 1;
    const j = Math.min(e - 1, top + 22);
    const off = this.half(top) + 4;
    const p = this.side(top, sd, off);
    const q = this.side(j, sd, off);
    if (!this.verge(top, p.x, p.z, off) || !this.verge(j, q.x, q.z, off) || !free(p.x, p.z, 2) || !free(q.x, q.z, 2)) return;
    const gp = r.heightAt(p.x, p.z);
    const gq = r.heightAt(q.x, q.z);
    flagLine(gb, { x: p.x, y: gp + 3.2, z: p.z }, { x: q.x, y: gq + 3.2, z: q.z }, gp, gq, seed);
    this.mark('flags', p.x, p.z);
    take(p.x, p.z, 1.5);
    take(q.x, q.z, 1.5);
  }

  /** A lay-by where the land drops away beside the road, best over the cloud. */
  private lookout(gb: GB, a: number, e: number, layer: CloudLayer | null, free: (x: number, z: number, r: number) => boolean, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    let best: { i: number; sd: number; score: number } | null = null;
    for (let i = a + 20; i < e - 20; i += 6) {
      if (i < r.startIndex + 60 || i > r.finishIndex - 60) continue;
      for (const sd of [-1, 1]) {
        const h = this.half(i);
        const near = this.side(i, sd, h + 5);
        const far = this.side(i, sd, h + 35);
        const yNear = r.heightAt(near.x, near.z);
        const drop = r.ys[i] - r.heightAt(far.x, far.z);
        if (Math.abs(yNear - r.ys[i]) > 1.6 || drop < 9 || !this.verge(i, near.x, near.z, h + 5)) continue;
        const score = drop + (layer && r.ys[i] > layer.top + 10 ? 40 : 0);
        if (!best || score > best.score) best = { i, sd, score };
      }
    }
    if (!best) return;
    const { i, sd } = best;
    const h = this.half(i);
    const c = this.side(i, sd, h + 4);
    if (!free(c.x, c.z, 8)) return;
    // Local frame: lx along the road, lz out from its edge.
    const at = (lx: number, lz: number): P3 => {
      const j = clamp(Math.round(i + lx), 0, r.length - 1);
      const p = this.side(j, sd, this.half(j) + 1.2 + lz);
      return { x: p.x, y: 0, z: p.z };
    };
    const ground = (lx: number, lz: number) => {
      const p = at(lx, lz);
      const j = clamp(Math.round(i + lx), 0, r.length - 1);
      // Level with the road at its edge, the ground's own beyond (never under it).
      return Math.max(r.heightAt(p.x, p.z), r.ys[j] - lz * 0.15);
    };
    viewpoint(gb, at, ground);
    this.mark('viewpoint', c.x, c.z);
    take(c.x, c.z, 9);
  }

  private mountainLodge(gb: GB, i: number, rng: () => number, free: (x: number, z: number, r: number) => boolean, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    for (let tries = 0; tries < 6; tries++) {
      const sd = rng() < 0.5 ? -1 : 1;
      const off = this.half(i) + 22 + rng() * 22;
      const p = this.side(i, sd, off);
      if (!free(p.x, p.z, 12) || r.distanceToRoad(p.x, p.z) < off - 3 || !this.dry(p.x, p.z)) continue;
      const rot = Math.atan2(r.xs[i] - p.x, r.zs[i] - p.z);
      const ca = Math.cos(rot);
      const sa = Math.sin(rot);
      const hs: number[] = [];
      for (const [lx, lz] of [
        [-8, -6],
        [8, -6],
        [8, 6],
        [-8, 6],
        [0, 0],
      ])
        hs.push(r.heightAt(p.x + lx * ca + lz * sa, p.z - lx * sa + lz * ca));
      const hi = Math.max(...hs);
      const lo = Math.min(...hs);
      if (hi - lo > 6) continue;
      lodge(gb, p.x, hi, p.z, rot, hi - lo + 0.3, !!this.b.night);
      this.mark('lodge', p.x, p.z);
      take(p.x, p.z, 13);
      return;
    }
  }

  /** A cable car across the road: valley to peak, or peak to peak, the cabins riding the loop. */
  private cableCar(gb: GB, i: number, rng: () => number, s: Stretch, free: (x: number, z: number, r: number) => boolean, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    const ux = -r.dzs[i];
    const uz = r.dxs[i];
    const l0 = 160 + rng() * 140;
    const l1 = 160 + rng() * 200;
    // Askew to the road a little.
    const tw = (rng() - 0.5) * 0.6;
    const dx = ux * Math.cos(tw) - uz * Math.sin(tw);
    const dz = ux * Math.sin(tw) + uz * Math.cos(tw);
    const A = { x: r.xs[i] - dx * l0, z: r.zs[i] - dz * l0 };
    const B = { x: r.xs[i] + dx * l1, z: r.zs[i] + dz * l1 };
    for (const p of [A, B]) if (r.distanceToRoad(p.x, p.z) < 40 || !this.dry(p.x, p.z) || !free(p.x, p.z, 10)) return;
    const yA = r.heightAt(A.x, A.z);
    const yB = r.heightAt(B.x, B.z);
    // Worth it where one end climbs well above the other, or both stand high.
    if (Math.abs(yA - yB) < 30 && Math.min(yA, yB) < r.ys[i] + 25) return;
    const L = l0 + l1;
    const at = (t: number) => ({ x: A.x + (B.x - A.x) * t, z: A.z + (B.z - A.z) * t });
    // Towers, clear of the road, then raised until the cable clears the land and the road.
    const ts = [0];
    const n = Math.max(2, Math.round(L / 110));
    for (let k = 1; k < n; k++) {
      let t = k / n;
      const p = at(t);
      if (r.distanceToRoad(p.x, p.z) < 18) t += (30 / L) * (t * L < l0 ? -1 : 1);
      ts.push(t);
    }
    ts.push(1);
    const ground = ts.map((t) => {
      const p = at(t);
      return r.heightAt(p.x, p.z);
    });
    const tops = ts.map((t, k) => (k === 0 ? yA + 7 : k === ts.length - 1 ? yB + 7 : ground[k] + 16));
    for (let pass = 0; pass < 6; pass++)
      for (let k = 0; k < ts.length - 1; k++)
        for (let q = 1; q < 10; q++) {
          const t = ts[k] + ((ts[k + 1] - ts[k]) * q) / 10;
          const p = at(t);
          const y = tops[k] + ((tops[k + 1] - tops[k]) * q) / 10;
          const need = Math.max(r.heightAt(p.x, p.z) + 9, r.distanceToRoad(p.x, p.z) < 12 ? r.ys[r.nearestIndex(p.x, p.z)] + 22 : -Infinity);
          if (y < need) {
            if (k > 0) tops[k] += need - y;
            if (k + 1 < ts.length - 1) tops[k + 1] += need - y;
          }
        }
    const rot = Math.atan2(dx, dz);
    for (let k = 1; k < ts.length - 1; k++) {
      const p = at(ts[k]);
      cableTower(gb, p.x, ground[k], p.z, tops[k], rot + Math.PI / 2);
    }
    for (const [p, y, end] of [
      [A, yA, 0],
      [B, yB, 1],
    ] as const) {
      cableStation(gb, p.x, y, p.z, rot + (end ? Math.PI : 0), 3);
      take(p.x, p.z, 10);
    }
    // The two cables, 3 m either side of the line; the loop runs up one and down the other.
    const sx = -dz * 3;
    const sz = dx * 3;
    const line = (sgn: number) => ts.map((t, k) => new THREE.Vector3(at(t).x + sx * sgn, tops[k], at(t).z + sz * sgn));
    const up = line(1);
    const down = line(-1).reverse();
    for (const pts of [up, down]) for (let k = 0; k < pts.length - 1; k++) beamCable(gb, pts[k], pts[k + 1]);
    const loop = [...up, ...down];
    const len = [0];
    for (let k = 1; k < loop.length; k++) len.push(len[k - 1] + loop[k].distanceTo(loop[k - 1]));
    const total = len[len.length - 1] + loop[0].distanceTo(loop[loop.length - 1]);
    const cabins: THREE.Mesh[] = [];
    const geo = this.cabin[rng() < 0.5 ? 0 : 1];
    const count = Math.max(4, Math.round(total / 120));
    for (let c = 0; c < count; c++) {
      const m = new THREE.Mesh(geo, this.mat);
      m.userData.shared = true;
      m.userData.s = (c / count) * total;
      cabins.push(m);
    }
    s.cables.push({ pts: loop, len, total, cabins, heading: [] });
    this.mark('cablecar', r.xs[i], r.zs[i]);
    // Keep set pieces off the line where it crosses near the road.
    const mid = at(l0 / L);
    take(mid.x, mid.z, 6);
  }

  /**
   * A mountain stream coming down to the road: traced from a spring high on
   * the slope along the steepest way down (so it gathers in the hollows and
   * leaps where the slope steepens), draped over the ground, white where it
   * falls and clear where it runs, ending in a pool where the land is flat.
   */
  private waterfall(s: Stretch, i: number, rng: () => number, free: (x: number, z: number, r: number) => boolean, take: (x: number, z: number, r: number) => void): boolean {
    const r = this.road;
    const sd = this.uphill(i, 30, 8);
    if (!sd) return false;
    const h = this.half(i);
    const H = (x: number, z: number) => r.heightAt(x, z);
    // Toward the road from the uphill side, at sample i.
    const tx = r.dzs[i] * sd;
    const tz = -r.dxs[i] * sd;
    const spring = this.side(i, sd, h + 45 + rng() * 40);
    const path: P3[] = [];
    let x = spring.x;
    let z = spring.z;
    let dx = tx;
    let dz = tz;
    const STEP = 1.2;
    for (let n = 0; n < 220; n++) {
      const y = H(x, z);
      path.push({ x, y, z });
      if (r.distanceToRoad(x, z) < h + 3.5) break;
      // Downhill, keeping some of its way (water carries on) and a little pull toward the road.
      const gx = H(x + 1.5, z) - H(x - 1.5, z);
      const gz = H(x, z + 1.5) - H(x, z - 1.5);
      const gl = Math.hypot(gx, gz);
      let nx = dx * 0.35 + tx * 0.15 + (gl > 0.02 ? (-gx / gl) * 0.6 : 0);
      let nz = dz * 0.35 + tz * 0.15 + (gl > 0.02 ? (-gz / gl) * 0.6 : 0);
      const nl = Math.hypot(nx, nz) || 1;
      dx = nx / nl;
      dz = nz / nl;
      x += dx * STEP;
      z += dz * STEP;
      // Water does not climb.
      if (H(x, z) > y + 0.15) return false;
    }
    const n0 = path.length;
    if (n0 < 20 || r.distanceToRoad(path[n0 - 1].x, path[n0 - 1].z) > h + 4.5) return false;
    // The sample of road the stream comes down to.
    const end = path[n0 - 1];
    let j = i;
    let bd = Infinity;
    for (let k = Math.max(0, i - 60); k < Math.min(r.length, i + 60); k++) {
      const d = (r.xs[k] - end.x) ** 2 + (r.zs[k] - end.z) ** 2;
      if (d < bd) {
        bd = d;
        j = k;
      }
    }
    if (j < r.startIndex + 20 || j > r.finishIndex - 20) return false;
    const foot = this.side(j, sd, this.half(j) + 4);
    if (!this.verge(j, foot.x, foot.z, this.half(j) + 4) || !free(foot.x, foot.z, 5)) return false;
    if (path.some((p) => !this.dry(p.x, p.z) || (r.ceilingAt && r.ceilingAt(p.x, p.z) < 1e5))) return false;
    // Smooth its line, then measure it.
    for (let pass = 0; pass < 3; pass++)
      for (let k = 1; k < n0 - 1; k++) {
        path[k].x = (path[k - 1].x + path[k].x * 2 + path[k + 1].x) / 4;
        path[k].z = (path[k - 1].z + path[k].z * 2 + path[k + 1].z) / 4;
      }
    for (const p of path) p.y = H(p.x, p.z);
    if (path[0].y - end.y < 12) return false;
    // Steepness of each step (rise over run), and the steepest stretch: a real fall somewhere.
    const steep: number[] = path.map((p, k) => {
      const a = path[Math.max(0, k - 2)];
      const b = path[Math.min(n0 - 1, k + 2)];
      return (a.y - b.y) / Math.max(0.5, Math.hypot(a.x - b.x, a.z - b.z));
    });
    if (Math.max(...steep) < 0.9) return false;

    // The ribbon: three vertices across (draped on the ground), as wide as the water's spread.
    const LIFT = 0.3;
    const pos: number[] = [];
    const uv: number[] = [];
    const flow: number[] = [];
    const idx: number[] = [];
    let travel = 0;
    const phase = rng() * 10;
    for (let k = 0; k < n0; k++) {
      const p = path[k];
      const a = path[Math.max(0, k - 1)];
      const b = path[Math.min(n0 - 1, k + 1)];
      let fx = b.x - a.x;
      let fz = b.z - a.z;
      const fl = Math.hypot(fx, fz) || 1;
      fx /= fl;
      fz /= fl;
      const st = clamp(steep[k], 0, 2);
      const t = k / (n0 - 1);
      // From a trickle at the spring, spreading where it falls, gathering where it runs.
      const grow = smoothstep(0, 0.25, t);
      const wob = 0.85 + 0.3 * Math.sin(k * 0.45 + phase) * Math.sin(k * 0.17 + phase * 2);
      const w = (0.35 + grow * (0.55 + 1.0 * smoothstep(0.3, 1.4, st))) * wob;
      // Travel time down to here: the shader runs its streaks by it, so they race down the falls.
      if (k > 0) travel += Math.hypot(p.x - path[k - 1].x, p.y - path[k - 1].y, p.z - path[k - 1].z) / (1.5 + 4 * st);
      const foam = Math.max(smoothstep(0.6, 1.4, st), smoothstep(n0 - 6, n0 - 1, k), clamp((steep[Math.min(n0 - 1, k + 3)] - st) * 1.5, 0, 1));
      for (const c of [-1, 0, 1]) {
        const ex = p.x - fz * w * c;
        const ez = p.z + fx * w * c;
        pos.push(ex, H(ex, ez) + LIFT, ez);
        uv.push((c + 1) / 2, travel);
        flow.push(clamp(st / 1.4, 0, 1), foam * (1 - Math.abs(c) * 0.3), 1 - smoothstep(0, 0.08, t));
      }
      if (k < n0 - 1) {
        const o = k * 3;
        for (const q of [0, 1]) idx.push(o + q, o + q + 1, o + q + 4, o + q, o + q + 4, o + q + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 3));
    geo.setIndex(idx);
    const fall = new THREE.Mesh(geo, this.water);
    fall.renderOrder = 2;
    s.group.add(fall);

    const gb = new GB();
    // A pool at the foot, only where the land is flat enough to hold one.
    const rim: number[] = [];
    for (let k = 0; k < 10; k++) rim.push(H(end.x + Math.cos((k / 10) * Math.PI * 2) * 2.4, end.z + Math.sin((k / 10) * Math.PI * 2) * 2.4));
    const lo = Math.min(...rim);
    if (Math.max(...rim) - lo < 0.9 && Math.abs(H(end.x, end.z) - lo) < 0.6) {
      const py = Math.max(lo, H(end.x, end.z)) + 0.08;
      for (let k = 0; k < 12; k++) {
        const a0 = (k / 12) * Math.PI * 2;
        const a1 = ((k + 1) / 12) * Math.PI * 2;
        const r0 = 2.3 + Math.sin(k * 2.1 + phase) * 0.3;
        const r1 = 2.3 + Math.sin((k + 1) * 2.1 + phase) * 0.3;
        gb.triW([end.x, py, end.z], [end.x + Math.cos(a1) * r1, py, end.z + Math.sin(a1) * r1], [end.x + Math.cos(a0) * r0, py, end.z + Math.sin(a0) * r0], 0x2f4e56);
      }
    }
    // Wet, mossy boulders along its banks, biggest where it falls.
    const rocks: { x: number; y: number; z: number; s: number; rot: number }[] = [];
    for (let k = 0; k < 22; k++) {
      const m = Math.floor(rng() * n0);
      const p = path[m];
      const a = path[Math.max(0, m - 1)];
      const b = path[Math.min(n0 - 1, m + 1)];
      const fl = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const off = (rng() < 0.5 ? -1 : 1) * (1.4 + clamp(steep[m], 0, 2) * 1.1 + rng() * 1.5);
      const rx = p.x - ((b.z - a.z) / fl) * off;
      const rz = p.z + ((b.x - a.x) / fl) * off;
      const sz = 0.5 + rng() * (0.6 + clamp(steep[m], 0, 1.5));
      rocks.push({ x: rx, y: H(rx, rz) - sz * 0.3, z: rz, s: sz, rot: rng() * 6.28 });
    }
    scree(gb, rocks, 0x4e5a48);
    const g = gb.geometry();
    if (g) s.group.add(new THREE.Mesh(g, this.mat));
    take(foot.x, foot.z, 6);
    take(end.x, end.z, 4);
    this.mark('waterfall', end.x, end.z);
    return true;
  }

  /** A rope footbridge over a gully near the road: a search of spans for one with a dip under it. */
  private ropeBridge(gb: GB, i: number, rng: () => number, free: (x: number, z: number, r: number) => boolean, take: (x: number, z: number, r: number) => void): boolean {
    const r = this.road;
    for (let t = 0; t < 40; t++) {
      const sd = rng() < 0.5 ? -1 : 1;
      const A = this.side(i, sd, this.half(i) + 20 + rng() * 90);
      const a = rng() * Math.PI * 2;
      const L = 28 + rng() * 34;
      const B = { x: A.x + Math.cos(a) * L, z: A.z + Math.sin(a) * L };
      const yA = r.heightAt(A.x, A.z);
      const yB = r.heightAt(B.x, B.z);
      if (Math.abs(yA - yB) > 6 || !this.dry(A.x, A.z) || !this.dry(B.x, B.z)) continue;
      let low = Infinity;
      let near = Infinity;
      for (let u = 0.15; u <= 0.85; u += 0.1) {
        const x = A.x + (B.x - A.x) * u;
        const z = A.z + (B.z - A.z) * u;
        low = Math.min(low, r.heightAt(x, z));
        near = Math.min(near, r.distanceToRoad(x, z));
      }
      near = Math.min(near, r.distanceToRoad(A.x, A.z), r.distanceToRoad(B.x, B.z));
      if (low > Math.min(yA, yB) - 4 || near < 16) continue;
      const mx = (A.x + B.x) / 2;
      const mz = (A.z + B.z) / 2;
      if (!free(mx, mz, L / 2)) continue;
      footbridge(gb, { x: A.x, y: yA + 0.3, z: A.z }, { x: B.x, y: yB + 0.3, z: B.z });
      this.mark('footbridge', mx, mz);
      take(mx, mz, L / 2);
      return true;
    }
    return false;
  }

  /** Rows of tea along a slope's contours. */
  private terraces(gb: GB, i: number, rng: () => number, layer: CloudLayer | null, free: (x: number, z: number, r: number) => boolean, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    const sd = rng() < 0.5 ? -1 : 1;
    const c = this.side(i, sd, this.half(i) + 45 + rng() * 40);
    if (!free(c.x, c.z, 40)) return;
    if (layer && r.heightAt(c.x, c.z) > layer.top + 30) return;
    const ax = r.dxs[i];
    const az = r.dzs[i];
    const spots: P3[] = [];
    const band = 3.2;
    for (let u = -36; u <= 36 && spots.length < 420; u += 2.2)
      for (let v = -26; v <= 26 && spots.length < 420; v += 2.2) {
        const x = c.x + ax * u - az * v;
        const z = c.z + az * u + ax * v;
        const y = r.heightAt(x, z);
        const g = Math.hypot(r.heightAt(x + 1, z) - y, r.heightAt(x, z + 1) - y);
        if (g < 0.12 || g > 0.75 || !this.dry(x, z) || r.distanceToRoad(x, z) < this.half(i) + 14) continue;
        // On the contour bands only: rows that follow the slope round.
        if (((y % band) + band) % band > 1.0) continue;
        spots.push({ x, y, z });
      }
    if (spots.length < 40) return;
    terraceRows(gb, spots, Math.floor(rng() * 1e6));
    this.mark('terraces', c.x, c.z);
    take(c.x, c.z, 40);
  }

  /** A radio mast or an observatory on the highest ground in view, over the cloud. */
  private summit(gb: GB, i: number, rng: () => number, layer: CloudLayer | null, take: (x: number, z: number, r: number) => void): void {
    const r = this.road;
    const bear = rng() * Math.PI * 2;
    let best: { x: number; z: number; y: number } | null = null;
    for (let k = 0; k < 36; k++) {
      const a = bear + (rng() - 0.5) * 1.6;
      const d = 160 + rng() * 340;
      const x = r.xs[i] + Math.cos(a) * d;
      const z = r.zs[i] + Math.sin(a) * d;
      const y = r.heightAt(x, z);
      if (!best || y > best.y) best = { x, z, y };
    }
    if (!best || best.y < r.ys[i] + 25 || (layer && best.y < layer.top + 40) || r.distanceToRoad(best.x, best.z) < 60) return;
    if (rng() < 0.6) {
      mast(gb, best.x, best.y - 0.5, best.z, 42 + rng() * 20);
      this.mark('mast', best.x, best.z);
    } else {
      observatory(gb, best.x, best.y - 0.8, best.z, rng() * 6.28);
      this.mark('observatory', best.x, best.z);
    }
    take(best.x, best.z, 15);
  }

  /** A herd grazing near the road: llamas, or goats up on the bare slopes. */
  private herd(s: Stretch, i: number, rng: () => number, bm: Biome): void {
    const r = this.road;
    const goats = bm.forest < 0.3 ? rng() < 0.5 : rng() < 0.15;
    const sd = rng() < 0.5 ? -1 : 1;
    const c = this.side(i, sd, this.half(i) + 14 + rng() * 16);
    this.mark(goats ? 'goats' : 'llamas', c.x, c.z);
    for (let n = 3 + Math.floor(rng() * 5); n > 0; n--) {
      const x = c.x + (rng() - 0.5) * 16;
      const z = c.z + (rng() - 0.5) * 16;
      if (r.distanceToRoad(x, z) < 8 || !this.standable(x, z)) continue;
      const geo = goats ? this.goat[rng() < 0.7 ? 0 : 1] : this.llama[Math.floor(rng() * 3)];
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.userData.shared = true;
      mesh.position.set(x, r.heightAt(x, z), z);
      mesh.scale.setScalar(0.9 + rng() * 0.2);
      const heading = rng() * 6.28;
      mesh.rotation.y = heading;
      s.group.add(mesh);
      s.herd.push({ mesh, heading, speed: 0, phase: rng() * 6.28 });
    }
  }

  private standable(x: number, z: number): boolean {
    const r = this.road;
    const y = r.heightAt(x, z);
    if (!this.dry(x, z)) return false;
    return Math.abs(r.heightAt(x + 2, z) - y) < 1.6 && Math.abs(r.heightAt(x, z + 2) - y) < 1.6;
  }

  // ---------------------------------------------------------------- birds and cloud
  private makeBirds(): void {
    const rng = mulberry32(this.seed + 77);
    for (let k = 0; k < 4; k++) {
      const body = new THREE.Group();
      body.add(new THREE.Mesh(this.bodyGeo, this.mat));
      const wings = [new THREE.Mesh(this.wing, this.mat), new THREE.Mesh(this.wing, this.mat)];
      wings[1].scale.x = -1;
      body.add(...wings);
      body.visible = false;
      this.root.add(body);
      this.birds.push({ body, wings, r: 25 + rng() * 40, a: rng() * 6.28, w: (0.12 + rng() * 0.1) * (rng() < 0.5 ? -1 : 1), dy: rng() * 25, phase: rng() * 6.28 });
    }
  }

  private makeWisps(): void {
    const g = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1);
    g.index = plane.index;
    g.setAttribute('position', plane.getAttribute('position'));
    g.setAttribute('uv', plane.getAttribute('uv'));
    g.setAttribute('aWisp', new THREE.InstancedBufferAttribute(new Float32Array(WISPS * 4), 4));
    g.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(WISPS), 1));
    g.instanceCount = WISPS;
    const m = new THREE.Mesh(g, wispMaterial());
    m.frustumCulled = false;
    m.renderOrder = 3;
    this.wisp = m;
    this.root.add(m);
  }

  /** Wisps stream over the road at the cloud's edge and drift past inside it. */
  private updateWisps(dt: number, index: number, camera: THREE.Vector3, layer: CloudLayer | null): void {
    if (!this.wisp) return;
    const g = this.wisp.geometry as THREE.InstancedBufferGeometry;
    const at = g.getAttribute('aWisp') as THREE.InstancedBufferAttribute;
    const sz = g.getAttribute('aSize') as THREE.InstancedBufferAttribute;
    const r = this.road;
    let amount = 0;
    if (layer) {
      const edge = 1 - smoothstep(4, 30, Math.abs(camera.y - layer.top));
      const under = 1 - smoothstep(4, 24, Math.abs(camera.y - layer.base));
      amount = Math.max(edge, under * 0.7, cloudDensity(layer, camera.y) * 0.8);
    }
    for (let k = 0; k < WISPS; k++) {
      const w = this.wispState[k];
      w.life -= dt;
      if (w.life <= 0) {
        if (!layer || this.rng() > amount) {
          at.setW(k, 0);
          w.life = 0.3 + this.rng();
          continue;
        }
        // Somewhere over the road ahead, at the cloud's top or around the camera inside it.
        const i = clamp(index + 15 + Math.floor(this.rng() * 90), 0, r.length - 1);
        const across = (this.rng() - 0.5) * 50;
        w.x = r.xs[i] - r.dzs[i] * across;
        w.z = r.zs[i] + r.dxs[i] * across;
        const inside = cloudDensity(layer, camera.y) > 0.5;
        w.y = inside ? camera.y + (this.rng() - 0.3) * 8 : (Math.abs(camera.y - layer.base) < Math.abs(camera.y - layer.top) ? layer.base : layer.top) + (this.rng() - 0.4) * 8;
        w.y = Math.max(w.y, r.heightAt(w.x, w.z) + 1.5);
        w.vx = this.wind.x * (0.6 + this.rng() * 0.8);
        w.vz = this.wind.z * (0.6 + this.rng() * 0.8);
        w.max = w.life = 6 + this.rng() * 8;
        w.size = 6 + this.rng() * 12;
      }
      w.x += w.vx * dt;
      w.z += w.vz * dt;
      const t = w.life / w.max;
      at.setXYZW(k, w.x, w.y, w.z, smoothstep(0, 0.25, t) * smoothstep(1, 0.7, t) * Math.max(0.25, amount));
      sz.setX(k, w.size);
    }
    at.needsUpdate = true;
    sz.needsUpdate = true;
  }

  /** Big birds circling over the valleys, below the car when it is up over the cloud. */
  private updateBirds(dt: number, index: number, camera: THREE.Vector3, layer: CloudLayer | null): void {
    if (!this.birds.length) return;
    const r = this.road;
    const show = !!layer && camera.y > layer.top + 20;
    for (const b of this.birds) b.body.visible = show;
    if (!show || !layer) return;
    if (Number.isNaN(this.birdCentre.x) || this.birdCentre.distanceTo(camera) > 420) {
      // Over lower ground ahead, to one side.
      const i = clamp(index + 160, 0, r.length - 1);
      let best = { x: r.xs[i], z: r.zs[i], y: Infinity };
      for (const sd of [-1, 1])
        for (const off of [60, 110]) {
          const p = this.side(i, sd, off);
          const y = r.heightAt(p.x, p.z);
          if (y < best.y) best = { x: p.x, z: p.z, y };
        }
      this.birdCentre.set(best.x, Math.min(camera.y - 18, Math.max(layer.top + 14, best.y + 30)), best.z);
    }
    for (const b of this.birds) {
      b.a += b.w * dt;
      const x = this.birdCentre.x + Math.cos(b.a) * b.r;
      const z = this.birdCentre.z + Math.sin(b.a) * b.r;
      b.body.position.set(x, this.birdCentre.y + b.dy * 0.6 + Math.sin(this.t * 0.4 + b.phase) * 2, z);
      b.body.rotation.set(0, -b.a + (b.w > 0 ? 0 : Math.PI), b.w > 0 ? 0.25 : -0.25, 'YXZ');
      // Mostly soaring; now and then a few slow beats.
      const flap = Math.sin(this.t * 0.3 + b.phase) > 0.85 ? Math.sin(this.t * 4 + b.phase) * 0.35 : 0.06;
      b.wings[0].rotation.z = flap;
      b.wings[1].rotation.z = -flap;
    }
  }

  // ---------------------------------------------------------------- each frame
  /** Moves everything along; returns how many fallen rocks the car hit this frame. */
  update(dt: number, index: number, car: THREE.Vector3, carV: THREE.Vector3, camera: THREE.Vector3): number {
    const r = this.road;
    this.t += dt;
    this.manage(index);
    const layer = r.cloudAt?.(index) ?? null;
    this.updateWisps(dt, index, camera, layer);
    this.updateBirds(dt, index, camera, layer);
    let hits = 0;
    for (const s of this.stretches.values()) {
      if (!s) continue;
      for (const a of s.herd) this.graze(a, dt, car);
      for (const c of s.cables) this.ride(c, dt);
      for (const f of s.falls) hits += this.fall(s, f, dt, index, car, carV);
    }
    return hits;
  }

  private graze(s: Animal, dt: number, car: THREE.Vector3): void {
    const r = this.road;
    const p = s.mesh.position;
    const dx = p.x - car.x;
    const dz = p.z - car.z;
    if (Math.hypot(dx, dz) < 20) {
      s.heading = Math.atan2(dx, dz) + Math.sin(this.t + s.phase) * 0.4;
      s.speed = 4.5;
    } else s.speed = Math.max(0, s.speed - dt * 3);
    if (s.speed > 0) {
      const nx = p.x + Math.sin(s.heading) * s.speed * dt;
      const nz = p.z + Math.cos(s.heading) * s.speed * dt;
      if (r.distanceToRoad(nx, nz) > 6 && this.standable(nx, nz)) p.set(nx, r.heightAt(nx, nz) + Math.abs(Math.sin(this.t * 9 + s.phase)) * 0.1, nz);
      s.mesh.rotation.y = s.heading;
    }
    s.mesh.rotation.x = s.speed > 0 ? 0 : Math.max(0, Math.sin(this.t * 0.6 + s.phase * 3)) * 0.2;
  }

  private ride(c: Cable, dt: number): void {
    const n = c.pts.length;
    for (const m of c.cabins) {
      const s = (m.userData.s = ((m.userData.s as number) + dt * 4.5) % c.total);
      let k = 0;
      while (k < n - 1 && c.len[k + 1] < s) k++;
      const a = c.pts[k];
      const b = c.pts[(k + 1) % n];
      const seg = k < n - 1 ? c.len[k + 1] - c.len[k] : c.total - c.len[n - 1];
      const t = seg > 0 ? (s - c.len[k]) / seg : 0;
      m.position.lerpVectors(a, b, t);
      m.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    }
  }

  /** Rocks tumbling down onto the road as the car comes; the car shoves aside those it hits. */
  private fall(s: Stretch, f: FallSite, dt: number, index: number, car: THREE.Vector3, carV: THREE.Vector3): number {
    const r = this.road;
    if (!f.fired) {
      if (index < f.i - 110 || index > f.i - 50) return 0;
      f.fired = true;
      const rng = mulberry32(f.i * 7 + 3);
      for (let k = 4 + Math.floor(rng() * 5); k > 0; k--) {
        const j = clamp(f.i + Math.floor((rng() - 0.5) * 24), 0, r.length - 1);
        const p = this.side(j, f.side, this.half(j) + 22 + rng() * 18);
        const rad = 0.12 + rng() * 0.14;
        const mesh = new THREE.Mesh(this.rockGeo, this.mat);
        mesh.userData.shared = true;
        mesh.scale.setScalar(rad / 0.45);
        const pos = new THREE.Vector3(p.x, r.heightAt(p.x, p.z) + 2 + rng() * 5, p.z);
        mesh.position.copy(pos);
        s.group.add(mesh);
        // Off the slope toward the road.
        const sp = 7 + rng() * 4;
        const v = new THREE.Vector3(r.dzs[j] * f.side * sp, 1 + rng() * 2, -r.dxs[j] * f.side * sp);
        f.rocks.push({ mesh, p: pos, v, r: rad, resting: false, kicked: 0 });
      }
    }
    let hits = 0;
    const n = { x: 0, y: 1, z: 0 };
    for (const k of f.rocks) {
      k.kicked = Math.max(0, k.kicked - dt);
      const dx = k.p.x - car.x;
      const dz = k.p.z - car.z;
      if (k.kicked <= 0 && dx * dx + dz * dz < (k.r + 1.2) ** 2 && Math.abs(k.p.y - car.y) < 1.6 && carV.lengthSq() > 4) {
        // Knocked on, a little up and away from the car.
        const d = Math.hypot(dx, dz) || 1;
        k.v.set(carV.x * 1.1 + (dx / d) * 2, 2 + Math.random() * 1.5, carV.z * 1.1 + (dz / d) * 2);
        k.resting = false;
        k.kicked = 0.6;
        hits++;
      }
      if (k.resting) continue;
      k.v.y -= 9.8 * dt;
      k.p.addScaledVector(k.v, dt);
      const g = r.heightAt(k.p.x, k.p.z);
      if (k.p.y - k.r < g) {
        k.p.y = g + k.r;
        r.normalAt(k.p.x, k.p.z, n);
        const vn = k.v.x * n.x + k.v.y * n.y + k.v.z * n.z;
        if (vn < 0) {
          k.v.x -= 1.3 * vn * n.x;
          k.v.y -= 1.3 * vn * n.y;
          k.v.z -= 1.3 * vn * n.z;
        }
        // Rolling on: a little friction, more once it is slow.
        k.v.multiplyScalar(Math.max(0, 1 - (k.v.lengthSq() < 4 ? 2.5 : 0.5) * dt));
        if (k.v.lengthSq() < 0.15 && n.y > 0.9) k.resting = true;
      }
      k.mesh.position.copy(k.p);
      k.mesh.rotation.x += k.v.length() * dt / k.r;
    }
    return hits;
  }

  dispose(): void {
    for (const s of this.stretches.values()) if (s) this.drop(s);
    this.stretches.clear();
    this.root.removeFromParent();
    for (const g of [...this.llama, ...this.goat, ...this.cabin, this.rockGeo, this.wing, this.bodyGeo]) g.dispose();
    if (this.wisp) {
      this.wisp.geometry.dispose();
      (this.wisp.material as THREE.Material).dispose();
    }
    this.mat.dispose();
    this.water.dispose();
    this.road.loose = [];
  }
}

/** A haul cable between two tower tops. */
function beamCable(gb: GB, a: THREE.Vector3, b: THREE.Vector3): void {
  const n = Math.max(2, Math.round(a.distanceTo(b) / 20));
  const sag = a.distanceTo(b) * 0.025;
  let prev: P3 = { x: a.x, y: a.y, z: a.z };
  for (let k = 1; k <= n; k++) {
    const t = k / n;
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), z: a.z + (b.z - a.z) * t };
    beamSeg(gb, prev, p);
    prev = p;
  }
}

function beamSeg(gb: GB, a: P3, b: P3): void {
  // A thin dark line (two crossed strips read as a cable from any side).
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  const sx = (-dz / l) * 0.05;
  const sz = (dx / l) * 0.05;
  gb.quadW([a.x - sx, a.y, a.z - sz], [b.x - sx, b.y, b.z - sz], [b.x + sx, b.y, b.z + sz], [a.x + sx, a.y, a.z + sz], 0x2a2a2e);
  gb.quadW([a.x, a.y - 0.05, a.z], [b.x, b.y - 0.05, b.z], [b.x, b.y + 0.05, b.z], [a.x, a.y + 0.05, a.z], 0x2a2a2e);
}
