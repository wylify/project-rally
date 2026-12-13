// Set pieces of Japan's districts that stand by themselves (WP4): the castle
// on its hill, a lone hokora shrine, a boathouse with its pier and swan
// boats, a bus stop, scarecrows, convex corner mirrors and chevron signs,
// picnic mats, persimmon trees and a flight of shrine steps. Each draws into
// a GB at world positions; nippon.ts decides where.

import type { LooseList } from './looseProps';
import { toWorld } from './townKit';
import * as THREE from 'three';
import { SURF } from './atlas';
import { lantern } from './asianMesh';
import { GB } from './structures';
import { blob, jizo, stoneLantern, torii, vending } from './nipponMesh';
import { gardenTrees } from './nipponTrees';
import { flightBox, townLog } from './townKit';

type V3 = [number, number, number];

const mul = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k).getHex();
const SNOW = 0xeef2f6;
const WHITE = 0xf0ece2;
const BLACKTILE = 0x2e3236;

/**
 * A castle keep (tenshu) on a stepped stone base: the base rings of dry stone
 * leaning in, three storeys of white plaster under black-tiled eaves, gables
 * on every tier and gilded fish (shachi) on the top ridge. `base` is the
 * height of the stonework over the ground it stands on (the wall comes down
 * `down` further). Local frame at (x, y, z) turned by `rot`; y is the top of the base.
 */
export function castle(gb: GB, win: GB, x: number, y: number, z: number, rot: number, down: number, night: boolean, winter: boolean): void {
  gb.at(x, y, z, rot);
  win.at(x, y, z, rot);
  const stone = 0x8e8a80;
  // The stone base (ishigaki), battered: wide at the foot, narrower at the top.
  gb.surf = SURF.DRYSTONE;
  const foot = 15 + down * 0.5;
  const steps = 4;
  for (let s = 0; s < steps; s++) {
    const t = s / steps;
    const w = foot - t * (foot - 11.5);
    const y0 = -down + (down * s) / steps;
    gb.box(0, y0 + down / steps / 2 + (s === 0 ? -0.3 : 0), 0, w, down / steps + (s === 0 ? 0.6 : 0.02), w * 0.88, mul(stone, 0.9 + 0.05 * s));
  }
  gb.box(0, 0.12, 0, 11.8, 0.3, 10.6, mul(stone, 1.08));
  const roofCol = winter ? SNOW : BLACKTILE;
  // Three storeys, each smaller, each under its own eaves.
  const sizes: [number, number][] = [[10, 8.4], [7.6, 6.2], [5.2, 4.2]];
  let yy = 0.3;
  for (let t = 0; t < sizes.length; t++) {
    const [w, d] = sizes[t];
    const h = t === 0 ? 4.4 : 3.6;
    gb.surf = SURF.PLASTER;
    gb.box(0, yy + h / 2, 0, w, h, d, WHITE);
    // Black timber band under the eaves and window lattices.
    gb.surf = SURF.TIMBER;
    gb.box(0, yy + h - 0.25, 0, w + 0.1, 0.4, d + 0.1, 0x2a2420);
    win.surf = SURF.GLASS;
    const n = Math.max(2, Math.round(w / 2.6));
    for (let i = 0; i < n; i++) {
      const a = (i - (n - 1) / 2) * (w / n);
      for (const sz of [-1, 1]) {
        win.box(a, yy + h * 0.52, sz * (d / 2 + 0.03), 1.0, 1.1, 0.04, night ? 0xffc468 : 0x2a2420);
        gb.box(a, yy + h * 0.52, sz * (d / 2 + 0.06), 1.3, 0.12, 0.06, 0x2a2420);
      }
    }
    gb.surf = winter ? SURF.SNOW : SURF.TILES;
    gb.flaredRoof(w / 2, d / 2, yy + h, t === 2 ? 3.6 : 1.5, 1.7, 0.9, roofCol, winter ? SNOW : 0x1e2226);
    // A gabled dormer on the front of the lower two roofs (karahafu).
    if (t < 2) {
      gb.surf = SURF.PLASTER;
      gb.box(0, yy + h + 0.9, d / 2 + 0.4, 2.6, 1.5, 1.6, WHITE);
      gb.surf = winter ? SURF.SNOW : SURF.TILES;
      gb.flaredRoof(1.5, 0.9, yy + h + 1.65, 0.8, 0.35, 0.3, roofCol);
    }
    yy += h + (t === 2 ? 0 : 1.5);
  }
  // The shachi: gilded fish at both ends of the top ridge.
  gb.surf = SURF.STEEL;
  const top = yy + 3.6 + 0.4;
  for (const s of [-1, 1]) {
    gb.box(s * 2.2, top, 0, 0.4, 1.1, 0.4, 0xc8a040);
    gb.box(s * 2.2, top + 0.7, 0.1, 0.3, 0.5, 0.5, 0xc8a040);
  }
  // A wall round the base with a gate, to hold the thing together visually.
  gb.surf = SURF.PLASTER;
  const R = foot / 2 + 1.4;
  for (const s of [-1, 1]) {
    gb.box(0, 0.7, s * (R + 0.4), R * 2 + 1, 1.4, 0.4, WHITE);
    gb.box(s * (R + 0.4), 0.7, 0, 0.4, 1.4, R * 2 + 1, WHITE);
  }
}

/** A hokora: a tiny wayside shrine on a stone stand, with a torii in front. */
export function hokora(gb: GB, win: GB, x: number, y: number, z: number, rot: number, night: boolean, winter: boolean): void {
  torii(gb, x + Math.sin(rot) * 3.2, y, z + Math.cos(rot) * 3.2, rot, 2.4, 3.0);
  gb.at(x, y, z, rot);
  win.at(x, y, z, rot);
  gb.surf = SURF.DRYSTONE;
  gb.box(0, 0.35, 0, 1.6, 0.7, 1.4, 0x8a867c);
  gb.surf = SURF.BOARDS;
  gb.box(0, 1.35, 0, 1.1, 1.2, 0.9, 0x8a6a48);
  win.surf = SURF.GLASS;
  win.box(0, 1.3, 0.46, 0.5, 0.7, 0.03, night ? 0xffa850 : 0x2a2018);
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  gb.flaredRoof(0.55, 0.45, 1.95, 0.5, 0.45, 0.3, winter ? SNOW : 0x4a5a5a);
  stoneLantern(gb, win, -1.3, 0, 1.4, night, 0.8);
  stoneLantern(gb, win, 1.3, 0, 1.4, night, 0.8);
}

/** A shrine's steps up a slope: stone treads with low cheeks, lanterns at the top, a torii at the foot. */
export function shrineSteps(gb: GB, win: GB, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, night: boolean, ground?: (x: number, z: number) => number): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz) || 1;
  const nx = (-dz / len) * 1.3;
  const nz = (dx / len) * 1.3;
  const n = Math.max(4, Math.ceil(Math.abs(y1 - y0) / 0.2));
  const sides: { x: number; z: number; y: number }[] = [];
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.DRYSTONE;
  const hex = 0x8e8a80;
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const yt = y0 + (y1 - y0) * t1;
    const P = (t: number, s: number, y: number): V3 => [x0 + dx * t + nx * s, y, z0 + dz * t + nz * s];
    gb.quadW(P(t0, -1, yt), P(t0, 1, yt), P(t1, 1, yt), P(t1, -1, yt), hex);
    gb.quadW(P(t0, -1, y0 + (y1 - y0) * t0 - 0.2), P(t0, 1, y0 + (y1 - y0) * t0 - 0.2), P(t0, 1, yt), P(t0, -1, yt), mul(hex, 0.82));
    for (const s of [-1, 1]) {
      // (Town-layout-4: the cheeks go down to the slope under them, never short of it.)
      const lo = (t: number) => {
        const q = P(t, s * 1.12, 0);
        return Math.min(yt - 0.9, ground ? ground(q[0], q[2]) - 0.15 : yt - 0.9);
      };
      const b0 = lo(t0);
      const b1 = lo(t1);
      gb.quadW(P(t0, s * 1.12, b0), P(t1, s * 1.12, b1), P(t1, s * 1.12, yt + 0.12), P(t0, s * 1.12, yt + 0.12), mul(hex, 0.9));
      if (townLog.on) sides.push({ x: P(t0, s * 1.12, 0)[0], z: P(t0, s * 1.12, 0)[2], y: b0 }, { x: P(t1, s * 1.12, 0)[0], z: P(t1, s * 1.12, 0)[2], y: b1 });
    }
  }
  if (townLog.on) {
    townLog.flights.push({ kind: 'shrine', foot: { x: x0, z: z0, ax: nx * 1.12, az: nz * 1.12, y: y0, bottom: y0 - 0.2 }, top: { x: x1, z: z1, ax: nx * 1.12, az: nz * 1.12, y: y1, bottom: y1 - 0.9 }, sides });
    townLog.things.push({ kind: 'flight', box: flightBox({ x: x0, z: z0 }, { x: x1, z: z1 }, 1.3), plots: [] });
    townLog.things.push({ kind: 'gate', box: { x: x0 - (dx / len) * 1.0, z: z0 - (dz / len) * 1.0, rot: Math.atan2(dx, dz), hw: 3.6 / 2 + 0.5, hd: 0.5 }, plots: [] });
  }
  for (const s of [-1, 1]) stoneLantern(gb, win, x1 + nx * s * 1.1, y1, z1 + nz * s * 1.1, night, 1);
  torii(gb, x0 - (dx / len) * 1.0, y0, z0 - (dz / len) * 1.0, Math.atan2(dx, dz) + Math.PI, 3.6, 4.0);
}

/** A boathouse on stilts with a pier running out over the water, facing +z. */
export function boathouse(gb: GB, win: GB, x: number, y: number, z: number, rot: number, water: number, pier: number, night: boolean, winter: boolean): void {
  gb.at(x, y, z, rot);
  win.at(x, y, z, rot);
  gb.surf = SURF.TIMBER;
  // The house on its stone footing.
  gb.box(0, 0.25, 0, 7.2, 0.5, 5.2, 0x7a7a74);
  gb.surf = SURF.BOARDS;
  gb.box(0, 2.1, 0, 6.6, 3.2, 4.6, 0x7a4a30);
  gb.surf = SURF.PLASTER;
  gb.box(0, 2.9, 2.32, 6.62, 1.1, 0.04, 0xe8e0cc);
  win.surf = SURF.GLASS;
  win.box(-2.0, 1.7, 2.33, 1.2, 1.2, 0.04, night ? 0xffcf80 : 0x2a2a28);
  win.box(2.0, 1.7, 2.33, 1.2, 1.2, 0.04, night ? 0xffcf80 : 0x2a2a28);
  gb.surf = SURF.BOARDS;
  gb.box(0, 1.2, 2.33, 1.4, 2.2, 0.08, 0x3a2a20);
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  gb.flaredRoof(3.3, 2.3, 3.7, 1.7, 0.9, 0.5, winter ? SNOW : 0x3e444c);
  lantern(gb, -1.7, 2.7, 2.7, night);
  // The pier: planks on posts that stand in the water.
  gb.surf = SURF.BOARDS;
  const top = water + 0.55;
  gb.box(0, top, 2.6 + pier / 2, 2.2, 0.14, pier, 0x8a6a48);
  gb.surf = SURF.TIMBER;
  for (let s = 0; s <= Math.round(pier / 2.4); s++) for (const sx of [-1, 1]) gb.box(sx * 1.05, (top - 1.6 - Math.max(0, y - water)) / 2 + 0.2, 2.6 + s * 2.4, 0.2, top + 1.6 + Math.max(0, y - water) - 0.4, 0.2, 0x4a3a2c);
  void blob;
}

/** A swan boat: a white hull, a swan's neck and head over the bow, a bench behind. Facing +z. */
export function swanBoat(): THREE.BufferGeometry {
  const g = new GB();
  g.at(0, 0, 0, 0);
  g.surf = SURF.METAL;
  g.box(0, 0.35, 0, 1.4, 0.7, 2.6, 0xf4f2ee);
  g.box(0, 0.35, 1.5, 0.9, 0.5, 0.7, 0xf4f2ee);
  g.box(0, 0.95, -0.1, 1.5, 0.12, 1.5, 0xf4f2ee);
  g.surf = SURF.PLASTER;
  g.box(0, 1.2, 1.35, 0.3, 1.0, 0.3, 0xf8f6f2);
  g.box(0, 1.8, 1.55, 0.3, 0.3, 0.55, 0xf8f6f2);
  g.box(0, 1.78, 1.9, 0.12, 0.1, 0.3, 0xe86a1a);
  for (const s of [-1, 1]) g.box(s * 0.78, 0.8, -0.2, 0.1, 0.5, 1.2, 0xe8e8e4);
  g.box(0, 0.8, -0.9, 1.0, 0.4, 0.4, 0xd88aa0);
  return g.geometry()!;
}

/** A bus stop: a roofed shelter with a bench and a timetable pole, a vending machine beside it, facing +z. */
export function busStop(gb: GB, win: GB, x: number, y: number, z: number, rot: number, vend: number, night: boolean, loose?: LooseList): void {
  gb.at(x, y, z, rot);
  win.at(x, y, z, rot);
  gb.surf = SURF.STEEL;
  for (const sx of [-1, 1]) gb.box(sx * 1.5, 1.3, -0.5, 0.1, 2.6, 0.1, 0x6a7078);
  gb.surf = SURF.METAL;
  gb.box(0, 2.7, -0.2, 3.4, 0.14, 1.6, 0x4a6a8a);
  win.surf = SURF.GLASS;
  win.box(0, 1.4, -0.9, 2.9, 1.8, 0.04, night ? 0xfff0c0 : 0x607078);
  gb.surf = SURF.TIMBER;
  gb.box(0, 0.5, -0.65, 2.4, 0.1, 0.5, 0x8a6a48);
  // The timetable pole and the machine can be knocked over; the shelter stands.
  const sign = toWorld(x, z, rot, 2.8, 0.2);
  const post = () => {
    gb.at(x, y, z, rot);
    gb.surf = SURF.STEEL;
    gb.cylinder(2.8, 0.2, 0.05, 0, 2.6, 0x6a7078, 0, 0, 6);
    gb.surf = SURF.METAL;
    gb.box(2.8, 2.5, 0.2, 0.7, 0.5, 0.08, 0xe8e8e0);
  };
  const v = toWorld(x, z, rot, -2.7, -0.1);
  const machine = () => vending(gb, win, v.x, y, v.z, rot, vend, night);
  if (loose) {
    loose.mark('signPole', sign.x, y, sign.z, rot, [gb], post);
    loose.mark('vending', v.x, y, v.z, rot, [gb, win], machine);
  } else {
    post();
    machine();
  }
}

/** A scarecrow on a stake, in a straw hat and rags. */
export function scarecrow(gb: GB, x: number, y: number, z: number, rot: number, season: string): void {
  gb.at(x, y, z, rot);
  gb.surf = SURF.TIMBER;
  gb.box(0, 0.9, 0, 0.1, 1.8, 0.1, 0x6a4a30);
  gb.box(0, 1.35, 0, 1.4, 0.09, 0.09, 0x6a4a30);
  gb.surf = SURF.PLASTER;
  gb.box(0, 1.1, 0, 0.5, 0.8, 0.22, season === 'autumn' ? 0xb0553a : 0x3a5a8a);
  gb.box(0, 1.7, 0, 0.3, 0.3, 0.28, 0xe8d0a0);
  gb.surf = SURF.GRAIN;
  gb.cylinder(0, 0, 0.5, 1.86, 1.9, 0xc8a850, 0.28, 0xb89a40, 8);
  for (const s of [-1, 1]) gb.box(s * 0.7, 1.1, 0, 0.16, 0.5, 0.05, 0x3a5a8a);
}

const ORANGE = 0xe06a14;

/** One round convex dish at height y, turned `turn` from the pole's facing: an orange rim and back, the glass bulging out. */
function mirrorDish(gb: GB, y: number, turn: number, r: number): void {
  const N = 14;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  // A point of the dish: (u across, v up, w out of its face).
  const at = (u: number, v: number, w: number): V3 => [u * c + w * s, y + v, -u * s + w * c];
  const ring = (i: number, rr: number, w: number): V3 => at(Math.cos((i / N) * Math.PI * 2) * rr, Math.sin((i / N) * Math.PI * 2) * rr, w);
  for (let i = 0; i < N; i++) {
    const top = Math.sin(((i + 0.5) / N) * Math.PI * 2);
    gb.surf = SURF.PLASTER;
    // The back, then the hood round the glass.
    gb.tri(at(0, 0, 0.04), ring(i + 1, r * 1.16, 0.08), ring(i, r * 1.16, 0.08), mul(ORANGE, 0.7));
    gb.quad(ring(i, r * 1.16, 0.08), ring(i + 1, r * 1.16, 0.08), ring(i + 1, r * 0.98, 0.17), ring(i, r * 0.98, 0.17), ORANGE);
    // The glass in two rings, so it reads as a dome: sky above, the dark road below.
    const sky = top > -0.15;
    gb.quad(ring(i, r * 0.98, 0.15), ring(i + 1, r * 0.98, 0.15), ring(i + 1, r * 0.55, 0.23), ring(i, r * 0.55, 0.23), sky ? 0x9fc0d8 : 0x55646a);
    gb.tri(at(0, 0, 0.26), ring(i, r * 0.55, 0.23), ring(i + 1, r * 0.55, 0.23), sky ? 0xc6dcea : 0x74848a);
  }
  // The glint.
  gb.quad(at(-r * 0.5, r * 0.2, 0.27), at(-r * 0.32, r * 0.08, 0.27), at(-r * 0.12, r * 0.42, 0.27), at(-r * 0.3, r * 0.52, 0.27), 0xffffff);
}

/** A corner mirror: a convex round dish on an orange pole, facing `rot`; `two` for a junction (one dish each way, as Japan has them). */
export function cornerMirror(gb: GB, x: number, y: number, z: number, rot: number, two = false): void {
  gb.at(x, y, z, rot);
  gb.surf = SURF.PLASTER;
  gb.cylinder(0, 0, 0.065, -0.3, two ? 3.35 : 3.05, ORANGE, 0, 0, 8);
  if (two) {
    mirrorDish(gb, 3.3, 0.65, 0.42);
    mirrorDish(gb, 2.45, -0.65, 0.42);
  } else mirrorDish(gb, 3.05, 0, 0.5);
}

/** A chevron sign: black arrows on yellow, on two posts, turned to face `rot`. `left`: the arrow points left. */
export function chevron(gb: GB, x: number, y: number, z: number, rot: number, left: boolean): void {
  gb.at(x, y, z, rot);
  gb.surf = SURF.STEEL;
  for (const sx of [-0.4, 0.4]) gb.box(sx, 0.7, 0, 0.07, 1.4, 0.07, 0x6a6e72);
  gb.surf = SURF.METAL;
  gb.box(0, 1.55, 0.04, 1.2, 0.8, 0.05, 0xf0c818);
  gb.surf = SURF.GRAIN;
  const s = left ? -1 : 1;
  for (const o of [-0.16, 0.16]) {
    gb.quad([o - 0.12 * s, 1.95, 0.07], [o + 0.1 * s, 1.55, 0.07], [o - 0.12 * s, 1.15, 0.07], [o - 0.12 * s - 0.1 * s, 1.15, 0.07], 0x1a1a1c);
    gb.quad([o - 0.12 * s, 1.95, 0.07], [o - 0.12 * s - 0.1 * s, 1.95, 0.07], [o + 0.1 * s - 0.1 * s, 1.55, 0.07], [o + 0.1 * s, 1.55, 0.07], 0x1a1a1c);
  }
}

/** A hanami mat with a cooler box, some food and a couple of people sitting on it. */
export function picnic(gb: GB, x: number, y: number, z: number, rot: number, r: () => number): void {
  gb.at(x, y, z, rot);
  gb.surf = SURF.PLASTER;
  const mat = [0x2a5aa8, 0xc8402a, 0x3a8a4a, 0x8a4aa0][Math.floor(r() * 4)];
  gb.box(0, 0.03, 0, 3, 0.06, 2.4, mat);
  gb.box(0, 0.065, 0, 2.6, 0.02, 2.0, mul(mat, 1.4));
  gb.surf = SURF.METAL;
  gb.box(-0.6, 0.25, 0.1, 0.6, 0.35, 0.4, 0xe8e8e4);
  gb.surf = SURF.PLASTER;
  for (let i = 0; i < 3; i++) gb.box(0.3 + i * 0.35, 0.12, -0.2, 0.3, 0.12, 0.3, [0xe8c030, 0xd83a30, 0xe8e0d0][i]);
  // People: a body and a head, in spring colours.
  const n = 1 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const px = -1.0 + i * 0.9 + (r() - 0.5) * 0.3;
    const pz = 0.65 + (r() - 0.5) * 0.3;
    gb.surf = SURF.PLASTER;
    gb.box(px, 0.5, pz, 0.38, 0.55, 0.3, [0xe08aa0, 0x3a6aa0, 0xe8e0d0, 0xe8a030, 0x6a8a4a][Math.floor(r() * 5)]);
    gb.surf = SURF.GRAIN;
    gb.box(px, 0.9, pz, 0.24, 0.26, 0.24, 0xe8c8a0);
  }
}

/** A persimmon tree: bare in winter, bright fruit hanging through autumn and after. */
export function persimmon(gb: GB, x: number, y: number, z: number, season: string, r: () => number): void {
  gb.at(x, y, z, 0);
  // The tree itself is drawn from the tree cards (nippon.ts); the fruit hangs in it.
  gardenTrees.push({ x, y, z, h: 5.2, kind: 'maple' });
  const fruit = season === 'autumn' || season === 'winter';
  if (fruit) for (let i = 0; i < 9; i++) blob(gb, (r() - 0.5) * 3.2, 2.8 + r() * 1.5, (r() - 0.5) * 3.0, 0.22, 0xf08a1e, 0xd0600e, 1, 5);
}

/** Moss on the ground: a few flat dark-green patches. */
export function moss(gb: GB, x: number, y: number, z: number, r: () => number): void {
  gb.at(x, y, z, 0);
  gb.surf = SURF.GRAIN;
  const c = [0x3a6a30, 0x2e5a2a, 0x4a7a38];
  for (let i = 0; i < 3; i++) {
    const cx = (r() - 0.5) * 2.4;
    const cz = (r() - 0.5) * 2.4;
    const rr = 0.7 + r() * 1.1;
    gb.quad([cx - rr, 0.06, cz - rr * 0.8], [cx + rr, 0.06, cz - rr * 0.6], [cx + rr * 0.8, 0.06, cz + rr], [cx - rr * 0.7, 0.06, cz + rr * 0.9], c[i % 3]);
  }
}

export { jizo };
