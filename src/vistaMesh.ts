// Big things seen from the road: Roman aqueducts striding across valleys, a
// walled town on a distant hilltop, and a ski run with its chairlift.
// Flat-shaded stone, plaster and steel merged into a few meshes.

import * as THREE from 'three';
import { pagoda } from './asianMesh';
import { SURF, surfaceAtlas } from './atlas';
import type { Biome } from './biomes';
import { eastAsian } from './biomes';
import { Drape, onGround } from './ground';
import type { DV, HeightSource } from './ground';
import { mulberry32 } from './noise';
import { retroMaterial } from './retro';
import type { Aqueduct, Building, SkiRun, Stage } from './stage';
import { GB, addBuilding, seatY } from './structures';
import * as T from './textures';

type V3 = [number, number, number];

/** What the big things stand on: the fixed stage or the endless road. */
export interface VistaGround extends HeightSource {
  readonly biome: Biome;
  /** The terrain (not bridge decks). */
  groundAt(x: number, z: number): number;
  /** Metres beyond the edge of the nearest road. */
  clearance(x: number, z: number): number;
}

export interface Hilltop {
  x: number;
  z: number;
  y: number;
  r: number;
  seed: number;
}

/** Arches over a row of piers, two tiers where it stands tall, a channel along the top. */
function aqueduct(gb: GB, stage: VistaGround, a: Aqueduct): void {
  const b = stage.biome;
  const rng = mulberry32(a.seed);
  const stone = new THREE.Color(0xc8b48c).lerp(new THREE.Color(b.rockColor), 0.3).getHex();
  const dark = new THREE.Color(stone).multiplyScalar(0.82).getHex();
  const snow = b.groundKind === 'snow';
  const D = 3.4; // thickness across
  const PW = 2.6; // pier width along
  const top = a.top;
  const ground = (t: number) => stage.groundAt(a.ax + a.ux * t, a.az + a.uz * t);
  gb.at(a.ax, 0, a.az, Math.atan2(-a.uz, a.ux));
  gb.surf = SURF.STONE;
  const piers = a.piers;
  const footOf = (t: number) => Math.min(ground(t - PW / 2), ground(t), ground(t + PW / 2)) - 1.2;
  let tall = 0;
  for (const t of piers) tall = Math.max(tall, top - footOf(t));
  const two = tall > 24;
  const T1 = two ? top - 10 : top - 1.6; // top of the lower arcade
  // One arcade: piers at `ts`, arches of the bays between them, its top at T.
  const arcade = (ts: number[], base: (t: number) => number, T: number, pw: number, crown: number) => {
    for (const t of ts) gb.box(t, (base(t) + T) / 2, 0, pw, T - base(t), D, stone);
    for (let k = 0; k < ts.length - 1; k++) {
      const t0 = ts[k] + pw / 2;
      const t1 = ts[k + 1] - pw / 2;
      const ra = (t1 - t0) / 2;
      const cy = T - crown - ra;
      const floor = Math.max(base(ts[k]), base(ts[k + 1])) + 1.2;
      if (cy < floor) {
        // Too low for an arch: a solid wall.
        gb.box((t0 + t1) / 2, (floor - 1.2 + T) / 2, 0, t1 - t0, T - floor + 1.2, D, stone);
        continue;
      }
      const cx = (t0 + t1) / 2;
      const N = 8;
      const pt = (j: number, z: number): V3 => {
        const ang = Math.PI - (j / N) * Math.PI;
        return [cx + Math.cos(ang) * ra, cy + Math.sin(ang) * ra, z];
      };
      for (let j = 0; j < N; j++) {
        for (const z of [-D / 2, D / 2]) {
          const p = pt(j, z);
          const q = pt(j + 1, z);
          // Spandrel: from the arch up to the top.
          gb.quad(p, q, [q[0], T, z], [p[0], T, z], stone, z > 0 ? 1 : 0.9);
        }
        // Underside of the arch.
        gb.quad(pt(j, -D / 2), pt(j + 1, -D / 2), pt(j + 1, D / 2), pt(j, D / 2), dark);
      }
    }
    // A cornice along the top.
    gb.box((ts[0] + ts[ts.length - 1]) / 2, T + 0.15, 0, ts[ts.length - 1] - ts[0] + pw, 0.3, D + 0.4, dark, snow ? 0xeef2f6 : dark);
  };
  arcade(piers, footOf, T1, PW, 1.0);
  if (two) {
    // A second arcade of smaller arches, twice as many.
    const up: number[] = [];
    for (let k = 0; k < piers.length; k++) {
      up.push(piers[k]);
      if (k < piers.length - 1) up.push((piers[k] + piers[k + 1]) / 2);
    }
    arcade(up, () => T1 + 0.3, top - 1.6, PW * 0.75, 0.8);
  }
  // Abutments: solid from the first and last pier into the hillside.
  for (const [from, to] of [[0, piers[0] - PW / 2], [piers[piers.length - 1] + PW / 2, a.len]]) {
    for (let t = from; t < to; t += 3) {
      const w = Math.min(3, to - t);
      const g = Math.min(ground(t), ground(t + w)) - 1;
      if (g < top - 1.6) gb.box(t + w / 2, (g + top - 1.6) / 2, 0, w, top - 1.6 - g, D, stone);
    }
  }
  // The water channel: walls and a capping on top.
  for (const z of [-D / 2 + 0.3, D / 2 - 0.3]) gb.box(a.len / 2, top - 0.8, z, a.len, 1.6, 0.6, stone, snow ? 0xeef2f6 : stone);
  gb.box(a.len / 2, top - 1.55, 0, a.len, 0.1, D - 1.2, 0x7a8a7a);
  void rng;
}

/** A walled town on a hilltop: houses packed round a church with its bell tower. */
function hilltopTown(gb: GB, win: GB, b: Biome, t: Hilltop): void {
  const rng = mulberry32(t.seed);
  const night = !!b.night;
  const y = t.y - 0.4;
  const stone = new THREE.Color(b.rockColor).lerp(new THREE.Color(0xb8a888), 0.5).getHex();
  // Houses on a jittered grid inside the walls, bigger than life so they read from afar.
  const placed: { x: number; z: number; r: number }[] = [];
  const add = (bd: Building) => {
    addBuilding(gb, win, bd, b, y, night, 6);
    placed.push({ x: bd.x, z: bd.z, r: Math.max(bd.w, bd.d) * 0.6 });
  };
  // The church and its campanile in the middle.
  const rot0 = rng() * 6.28;
  add({ kind: 'church', x: t.x, z: t.z, rot: rot0, w: 10, d: 18, h: 9, seed: Math.floor(rng() * 1e6) });
  const cx = t.x + Math.cos(rot0) * 8;
  const cz = t.z - Math.sin(rot0) * 8;
  if (eastAsian(b)) {
    // A pagoda over the temple roofs instead of a bell tower.
    gb.at(cx, y, cz, rot0);
    win.at(cx, y, cz, rot0);
    pagoda(gb, win, 7, 7, b, t.seed, night);
  } else {
  gb.at(cx, y, cz, rot0);
  gb.surf = SURF.STONE;
  gb.box(0, 13, 0, 4.4, 26, 4.4, stone);
  gb.box(0, 26.4, 0, 5, 0.8, 5, new THREE.Color(stone).multiplyScalar(0.85).getHex());
  gb.surf = SURF.TILES;
  gb.cylinder(0, 0, 3.2, 26.8, 26.8, b.houseStyle === 'stone' || b.houseStyle === 'nordic' ? 0x3e4248 : 0xb05a32, 5.5, b.houseStyle === 'stone' || b.houseStyle === 'nordic' ? 0x3e4248 : 0xb05a32, 4);
  }
  placed.push({ x: cx, z: cz, r: 4 });
  for (let k = 0; k < 160 && placed.length < 46; k++) {
    const ang = rng() * Math.PI * 2;
    const rr = t.r * Math.sqrt(0.08 + rng() * 0.8);
    const x = t.x + Math.cos(ang) * rr;
    const z = t.z + Math.sin(ang) * rr;
    const w = 8 + rng() * 5;
    const d = 7 + rng() * 4;
    if (placed.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + Math.max(w, d) * 0.55) ** 2)) continue;
    // Facing the centre, more or less: lanes run round the hill.
    add({ kind: 'house', x, z, rot: Math.atan2(t.x - x, t.z - z) + (rng() - 0.5) * 0.6, w, d, h: 6 + rng() * 5, seed: Math.floor(rng() * 1e6) });
  }
  // The town wall, with square towers.
  const R = t.r + 4;
  const segs = 28;
  for (let k = 0; k < segs; k++) {
    const a0 = (k / segs) * Math.PI * 2;
    const a1 = ((k + 1) / segs) * Math.PI * 2;
    const x0 = t.x + Math.cos(a0) * R;
    const z0 = t.z + Math.sin(a0) * R;
    const x1 = t.x + Math.cos(a1) * R;
    const z1 = t.z + Math.sin(a1) * R;
    const len = Math.hypot(x1 - x0, z1 - z0);
    gb.at((x0 + x1) / 2, y - 3, (z0 + z1) / 2, Math.atan2(z0 - z1, x1 - x0));
    gb.surf = SURF.STONE;
    gb.box(0, 3, 0, len + 0.3, 6, 1.6, stone);
    if (k % 5 === 0) gb.box(0, 5, 0, 5, 10, 5, stone);
  }
}

/** Chairlift pylons, cables and chairs; marker poles down the run; nets along the road. */
function skiRun(gb: GB, metal: GB, stage: VistaGround, s: SkiRun): void {
  const { lift } = s;
  const L = Math.hypot(lift.x1 - lift.x0, lift.z1 - lift.z0);
  const ux = (lift.x1 - lift.x0) / L;
  const uz = (lift.z1 - lift.z0) / L;
  const rot = Math.atan2(-uz, ux); // local +x along the lift
  const H = 10;
  // Supports from the bottom station, over each pylon, to the top station.
  const supports: V3[] = [[lift.x0, stage.groundAt(lift.x0, lift.z0) + 5, lift.z0]];
  for (const p of lift.pylons) supports.push([p.x, stage.groundAt(p.x, p.z) + H, p.z]);
  supports.push([lift.x1, stage.groundAt(lift.x1, lift.z1) + 5, lift.z1]);
  metal.surf = SURF.STEEL;
  for (const p of lift.pylons) {
    const g = stage.groundAt(p.x, p.z);
    metal.at(p.x, g, p.z, rot);
    metal.box(0, H / 2 - 0.5, 0, 0.7, H + 1, 0.7, 0x8a8e94);
    metal.box(0, H - 0.1, 0, 0.5, 0.4, 5.2, 0x5a5e64);
    metal.box(0, H + 0.6, 0, 0.2, 1.2, 0.2, 0x8a8e94);
  }
  // Two cables (up one side, down the other), with chairs hanging every 16 m.
  for (const side of [-2.2, 2.2]) {
    const off = (v: V3): V3 => [v[0] - uz * side, v[1] - 0.25, v[2] + ux * side];
    for (let k = 0; k < supports.length - 1; k++) {
      const a = off(supports[k]);
      const c = off(supports[k + 1]);
      const len = Math.hypot(c[0] - a[0], c[2] - a[2]);
      metal.at((a[0] + c[0]) / 2, 0, (a[2] + c[2]) / 2, rot);
      // A cable sags a little between towers.
      const N = Math.max(2, Math.round(len / 12));
      for (let j = 0; j < N; j++) {
        const f0 = j / N;
        const f1 = (j + 1) / N;
        const y0 = a[1] + (c[1] - a[1]) * f0 - Math.sin(f0 * Math.PI) * len * 0.02;
        const y1 = a[1] + (c[1] - a[1]) * f1 - Math.sin(f1 * Math.PI) * len * 0.02;
        const x0 = -len / 2 + len * f0;
        const x1 = -len / 2 + len * f1;
        metal.quad([x0, y0, -0.04], [x1, y1, -0.04], [x1, y1 + 0.08, 0.04], [x0, y0 + 0.08, 0.04], 0x2a2a2e);
        if (j % 2 === (side > 0 ? 0 : 1)) {
          const xm = (x0 + x1) / 2;
          const ym = (y0 + y1) / 2;
          metal.box(xm, ym - 1.1, 0, 0.06, 2.2, 0.06, 0x3a3a3e);
          metal.box(xm, ym - 2.3, 0, 0.6, 0.12, 1.6, side > 0 ? 0x2a5a9a : 0xc8302a);
          metal.box(xm - 0.3, ym - 1.95, 0, 0.1, 0.6, 1.6, side > 0 ? 0x2a5a9a : 0xc8302a);
        }
      }
    }
  }
  // Orange and black marker poles down both edges of the run.
  gb.surf = SURF.PLASTER;
  for (let k = 0; k < s.pts.length - 1; k += 3) {
    const p = s.pts[k];
    const q = s.pts[k + 1];
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const l = Math.hypot(dx, dz) || 1;
    for (const side of [-1, 1]) {
      const x = p.x - (dz / l) * side * (s.half + 0.5);
      const z = p.z + (dx / l) * side * (s.half + 0.5);
      if (stage.clearance(x, z) < 3) continue;
      const g = stage.groundAt(x, z);
      gb.at(x, g, z, 0);
      gb.box(0, 0.7, 0, 0.08, 1.4, 0.08, 0xe8702a);
      gb.box(0, 1.25, 0, 0.09, 0.3, 0.09, 0x1c1c1e);
    }
  }
  // Safety nets.
  for (const line of s.nets)
    for (let k = 0; k < line.length - 1; k++) {
      const a = line[k];
      const c = line[k + 1];
      const ya = stage.groundAt(a.x, a.z);
      const yc = stage.groundAt(c.x, c.z);
      gb.quadW([a.x, ya + 0.2, a.z], [c.x, yc + 0.2, c.z], [c.x, yc + 1.3, c.z], [a.x, ya + 1.3, a.z], 0xf06a1a);
      gb.at(a.x, ya, a.z, 0);
      gb.box(0, 0.7, 0, 0.06, 1.4, 0.06, 0x3a3a3e);
    }
}

/** Snow fences, snow cannons and a piste basher. */
function pisteKit(gb: GB, metal: GB, g: VistaGround, s: SkiRun): void {
  // Brown slatted fences: a post at every point, four slats between.
  gb.surf = SURF.BOARDS;
  for (const line of s.fences)
    for (let k = 0; k < line.length; k++) {
      const a = line[k];
      const ya = g.groundAt(a.x, a.z) - 0.2;
      gb.at(a.x, ya, a.z, 0);
      gb.box(0, 0.9, 0, 0.12, 1.8, 0.12, 0x5a3e28);
      if (k === line.length - 1) continue;
      const c = line[k + 1];
      const yc = g.groundAt(c.x, c.z) - 0.2;
      for (let j = 0; j < 4; j++) {
        const lo = 0.35 + j * 0.38;
        gb.quadW([a.x, ya + lo, a.z], [c.x, yc + lo, c.z], [c.x, yc + lo + 0.2, c.z], [a.x, ya + lo + 0.2, a.z], 0x7a5434);
      }
    }
  // Snow cannons: a pole with a fan barrel on top, aimed across the run.
  for (const c of s.cannons) {
    const y = g.groundAt(c.x, c.z);
    metal.surf = SURF.STEEL;
    metal.at(c.x, y, c.z, c.rot);
    metal.box(0, 2.4, 0, 0.18, 4.8, 0.18, 0x9a9ea4);
    metal.box(0, 4.85, 0.25, 0.9, 0.9, 1.1, 0x3a3e44);
    metal.box(0, 4.85, 0.85, 1.05, 1.05, 0.12, 0xf2c21a);
    metal.box(0, 0.25, 0, 0.7, 0.5, 0.7, 0x5a5e64);
  }
  // The piste basher: red, on wide black tracks, its blade down in front.
  const p = s.groomer;
  if (p) {
    const y = g.groundAt(p.x, p.z);
    metal.surf = SURF.METAL;
    metal.at(p.x, y, p.z, p.rot);
    for (const side of [-1.45, 1.45]) metal.box(side, 0.55, 0, 1.1, 1.1, 4.6, 0x1c1c1e);
    metal.box(0, 1.35, -0.3, 2.3, 0.9, 3.4, 0xc8202a);
    metal.box(0, 2.25, 0.4, 2.0, 1.0, 1.6, 0xc8202a);
    metal.surf = SURF.GLASS;
    metal.box(0, 2.3, 0.45, 2.04, 0.7, 1.4, 0x28323e);
    metal.surf = SURF.STEEL;
    metal.box(0, 0.7, 2.75, 4.4, 1.0, 0.25, 0xb8bcc2);
    metal.box(0, 0.45, -2.6, 3.4, 0.6, 0.9, 0x6a6e74);
    metal.box(0.7, 3.0, 0.4, 0.15, 0.25, 0.15, 0xf2a01a);
  }
}

/** The groomed snow of the run: corduroy lanes down the fall line, laid on the ground. */
function corduroy(root: THREE.Object3D, g: VistaGround, s: SkiRun): void {
  const drape = new Drape(g, 0.025, [3, 2], 0.015);
  const C = 9;
  const col = new THREE.Color(g.biome.night ? 0xc8d4e8 : 0xf4f8ff);
  let along = 0;
  const row = (k: number): (DV | null)[] => {
    const p = s.pts[k];
    const q = s.pts[Math.min(s.pts.length - 1, k + 1)];
    const r = s.pts[Math.max(0, k - 1)];
    const dx = q.x - r.x;
    const dz = q.z - r.z;
    const l = Math.hypot(dx, dz) || 1;
    if (k > 0) along += Math.hypot(p.x - s.pts[k - 1].x, p.z - s.pts[k - 1].z);
    const out: (DV | null)[] = [];
    for (let c = 0; c < C; c++) {
      const o = -s.half + (2 * s.half * c) / (C - 1);
      const x = p.x - (dz / l) * o;
      const z = p.z + (dx / l) * o;
      // Not on the road, nor its verges.
      if (g.clearance(x, z) < 2.5) {
        out.push(null);
        continue;
      }
      // Softer toward the untouched edges.
      const k2 = 1 - Math.abs(o) / s.half;
      out.push({ x, z, a: [col.r, col.g, col.b * (0.98 + 0.02 * k2), (o + s.half) / 5, along / 7] });
    }
    return out;
  };
  let prev = row(0);
  for (let k = 1; k < s.pts.length; k++) {
    const next = row(k);
    for (let c = 0; c < C - 1; c++) {
      const a = prev[c];
      const b = prev[c + 1];
      const d = next[c];
      const e = next[c + 1];
      if (a && b && d) drape.tri(a, b, d);
      if (b && e && d) drape.tri(b, e, d);
    }
    prev = next;
  }
  if (!drape.idx.length) return;
  const mat = onGround(retroMaterial({ map: T.corduroyTexture(), texGain: 0.98, side: THREE.DoubleSide }), 1);
  root.add(new THREE.Mesh(drape.geometry(['color', 'uv']), mat));
}

export interface Vistas {
  aqueducts: Aqueduct[];
  hilltop: Hilltop | null;
  ski: SkiRun | null;
}

/** Meshes for aqueducts, a hilltop town and a ski run standing on `g`. */
export function vistaMeshes(root: THREE.Object3D, g: VistaGround, v: Vistas, stations = false): void {
  if (!v.aqueducts.length && !v.hilltop && !v.ski) return;
  const gb = new GB();
  const win = new GB();
  const metal = new GB();
  for (const a of v.aqueducts) aqueduct(gb, g, a);
  if (v.hilltop) hilltopTown(gb, win, g.biome, v.hilltop);
  if (v.ski) {
    skiRun(gb, metal, g, v.ski);
    pisteKit(gb, metal, g, v.ski);
    corduroy(root, g, v.ski);
    // Where the stage has no buildings of its own: the lift stations.
    if (stations) {
      const l = v.ski.lift;
      const rot = Math.atan2(l.x1 - l.x0, l.z1 - l.z0);
      for (const [x, z] of [[l.x0, l.z0], [l.x1, l.z1]]) addBuilding(gb, win, { kind: 'shed', x, z, rot, w: 7, d: 9, h: 4.2, seed: Math.round(x * 7 + z) }, g.biome, g.groundAt(x, z), !!g.biome.night, g.groundAt(x, z) - seatY(g.groundAt, x, z, 5.7));
    }
  }
  const atlas = surfaceAtlas();
  const add = (gg: GB, mat: THREE.Material) => {
    const geo = gg.geometry();
    if (geo) root.add(new THREE.Mesh(geo, mat));
  };
  add(gb, retroMaterial({ side: THREE.DoubleSide, atlas }));
  add(win, retroMaterial({ unlit: true, side: THREE.DoubleSide, atlas, texGain: g.biome.night ? 1.6 : 1.9 }));
  add(metal, retroMaterial({ side: THREE.DoubleSide, reflect: 0.2, spec: 0.6, gloss: 30, atlas }));
}

/** Adds the stage's aqueducts, hilltop town and ski run. */
export function addVistas(root: THREE.Object3D, stage: Stage): void {
  vistaMeshes(root, stage, stage);
}
