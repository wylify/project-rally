// Small things of the onsen street, in their own frame like nipponOldMesh.ts's:
// twin-headed gas lamps, bamboo screens lit from below, steam boxes, planters.
// Drawn in deep snow in winter. `lampPost` is also the street's own lamp
// (nipponStreet.ts).

import { SURF } from './atlas';
import type { Plot } from './fabric';
import { mul } from './nipponHouses';
import { stream } from './noise';
import { evening, groundPool, pool } from './onsenGlow';
import { paperLamp, snowCap, snowOf } from './onsenHouses';
import { settings } from './settings';
import type { PropPart } from './townKit';
import type { Kit } from './townKitMesh';

const PROP_SALT = 0x2a90c7e3;
const IRON = 0x2a2a2e;
const rich = () => settings.graphics === 'high';

/** A gas lamp with two heads on arms along local x (Ginzan), or one on top; a pool of light round its foot. */
export function lampPost(k: Pick<Kit, 'gb' | 'win' | 'b'>, x: number, y: number, z: number, twin: boolean): void {
  const { gb, win } = k;
  const ev = evening(k.b);
  const snow = snowOf(k.b);
  gb.surf = SURF.STEEL;
  gb.cylinder(x, z, 0.075, y, y + 3.1, IRON, 0, 0, 5);
  gb.box(x, y + 0.22, z, 0.32, 0.44, 0.32, IRON);
  const head = (hx: number, hy: number) => {
    // A glass that widens upward, four sides, under a peaked iron cap.
    const a = 0.12;
    const b = 0.21;
    const P: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    win.surf = SURF.PLASTER;
    gb.surf = SURF.STEEL;
    for (let i = 0; i < 4; i++) {
      const [px, pz] = P[i];
      const [qx, qz] = P[(i + 1) % 4];
      win.quad([hx + px * a, hy, z + pz * a], [hx + qx * a, hy, z + qz * a], [hx + qx * b, hy + 0.46, z + qz * b], [hx + px * b, hy + 0.46, z + pz * b], ev >= 0.3 ? 0xf2be74 : 0xb4b2a6);
      // The mantle in it, a small bright heart.
      if (ev >= 0.3) win.quad([hx + px * 0.17, hy + 0.12, z + pz * 0.17], [hx + qx * 0.17, hy + 0.12, z + qz * 0.17], [hx + qx * 0.19, hy + 0.27, z + qz * 0.19], [hx + px * 0.19, hy + 0.27, z + pz * 0.19], 0xffe6b4);
      gb.tri([hx + px * 0.27, hy + 0.46, z + pz * 0.27], [hx + qx * 0.27, hy + 0.46, z + qz * 0.27], [hx, hy + 0.76, z], IRON);
      if (snow) {
        // A round cap sitting on the hood.
        gb.surf = SURF.SNOW;
        const R = (r: number, y: number, sx: number, sz: number): [number, number, number] => [hx + sx * r, hy + y, z + sz * r];
        gb.quad(R(0.27, 0.47, px, pz), R(0.27, 0.47, qx, qz), R(0.31, 0.62, qx, qz), R(0.31, 0.62, px, pz), snow.lamp, snow.kl);
        gb.quad(R(0.31, 0.62, px, pz), R(0.31, 0.62, qx, qz), R(0.17, 0.86, qx, qz), R(0.17, 0.86, px, pz), snow.top, snow.k);
        gb.tri(R(0.17, 0.86, px, pz), R(0.17, 0.86, qx, qz), [hx, hy + 0.95, z], snow.top, snow.k);
        gb.surf = SURF.STEEL;
      }
    }
  };
  if (twin) {
    gb.box(x, y + 3.02, z, 1.15, 0.06, 0.06, IRON);
    for (const s of [-1, 1]) {
      gb.quad([x, y + 2.6, z + 0.02], [x + s * 0.55, y + 3.0, z + 0.02], [x + s * 0.55, y + 3.06, z + 0.02], [x, y + 2.68, z + 0.02], IRON);
      head(x + s * 0.55, y + 3.06);
    }
    gb.cylinder(x, z, 0.05, y + 3.05, y + 3.4, IRON, 0.12, IRON, 5);
  } else head(x, y + 3.1);
  if (ev >= 0.3) {
    const c = gb.world([x, y + 0.1, z]);
    groundPool(c[0], c[1], c[2], 5.0, 0xffa850, 0.34);
    groundPool(c[0], c[1] + 0.02, c[2], 2.4, 0xffb868, 0.16);
  }
}

/** A low light on a creek's kerb: a small stone house with a glowing window (kept dim: it stands by the road). */
export function kerbLight(k: Pick<Kit, 'gb' | 'win' | 'b'>, x: number, y: number, z: number): void {
  const { gb, win } = k;
  const on = evening(k.b) >= 0.3;
  gb.surf = SURF.STONE;
  gb.box(x, y + 0.07, z, 0.26, 0.14, 0.26, 0x8a847a);
  win.surf = SURF.PLASTER;
  const w = 0.1;
  const P: [number, number][] = [[-w, -w], [w, -w], [w, w], [-w, w]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = P[i];
    const [bx, bz] = P[(i + 1) % 4];
    win.quad([x + ax, y + 0.14, z + az], [x + bx, y + 0.14, z + bz], [x + bx, y + 0.34, z + bz], [x + ax, y + 0.34, z + az], on ? 0xe8a050 : 0xb8b0a0);
  }
  gb.quad([x - 0.19, y + 0.35, z + 0.19], [x + 0.19, y + 0.35, z + 0.19], [x + 0.19, y + 0.35, z - 0.19], [x - 0.19, y + 0.35, z - 0.19], 0x7a746a);
  const snow = snowOf(k.b);
  if (snow) snowCap(gb, snow, x, y + 0.35, z, 0.38, 0.38, 0.24);
}

export type WalkThing = 'bench' | 'barrels' | 'planter' | 'stall' | 'steambox';
/** Length along the walk of each (m); none is deeper than 1.1. */
export const WALK_LEN: Record<WalkThing, number> = { bench: 1.7, barrels: 1.8, planter: 1.2, stall: 2.6, steambox: 1.5 };

/** Something on the outer edge of a far walk, in the builder's frame (local z toward the creek). */
export function walkThing(k: Pick<Kit, 'gb' | 'win' | 'b'>, kind: WalkThing, r: () => number): void {
  const { gb, win } = k;
  const ev = evening(k.b);
  const snow = snowOf(k.b);
  const cap = (x: number, y: number, z: number, w: number, d: number, h = 0.28) => {
    if (snow) snowCap(gb, snow, x, y, z, w, d, h);
  };
  switch (kind) {
    case 'bench':
      gb.surf = SURF.BOARDS;
      gb.box(0, 0.42, 0, 1.6, 0.08, 0.5, 0x6a4a30);
      for (const s of [-1, 1]) gb.box(s * 0.65, 0.19, 0, 0.1, 0.38, 0.42, 0x3a2a20);
      if (snow) cap(0, 0.46, 0, 1.64, 0.54, 0.32);
      else {
        gb.surf = SURF.PLASTER;
        gb.box(0, 0.475, 0, 1.2, 0.03, 0.52, 0xb0302a);
      }
      break;
    case 'barrels':
      gb.surf = SURF.PLASTER;
      for (let i = 0; i < 3; i++) gb.cylinder((i - 1) * 0.58, 0, 0.27, 0, 0.56, 0xe0d4b8, 0, 0, 7);
      for (let i = 0; i < 2; i++) gb.cylinder((i - 0.5) * 0.58, 0, 0.27, 0.57, 1.12, 0xe8dcc0, 0, 0, 7);
      for (let i = 0; i < 3; i++) gb.quad([(i - 1) * 0.58 - 0.15, 0.16, 0.28], [(i - 1) * 0.58 + 0.15, 0.16, 0.28], [(i - 1) * 0.58 + 0.15, 0.42, 0.28], [(i - 1) * 0.58 - 0.15, 0.42, 0.28], [0xb0302a, 0x1f3a6a, 0x2a2a30][Math.floor(r() * 3)]);
      cap(0, 1.12, 0, 1.0, 0.5);
      break;
    case 'planter':
      drawPlanter(k, 1.1, 0.45, r);
      break;
    case 'steambox':
      drawSteamBox(k, 1.3, 0.6);
      break;
    case 'stall': {
      // A shallow stall: counter with goods, a lit board behind, a striped awning toward the walk.
      const w = 2.4;
      const a = [0xa83428, 0x2a4a7a, 0x2f6a4a, 0xc88a3a][Math.floor(r() * 4)];
      gb.surf = SURF.BOARDS;
      gb.box(0, 0.42, 0.1, w, 0.84, 0.5, 0x7a5a3c);
      gb.surf = SURF.PLASTER;
      for (let i = 0; i < 5; i++) gb.box(-0.95 + i * 0.47, 0.9, 0.1, 0.36, 0.12 + r() * 0.1, 0.36, [0xe8c050, 0xc8402a, 0xe8e0d0, 0x5a8a4a, 0x8a5a3a][Math.floor(r() * 5)]);
      win.surf = SURF.PLASTER;
      win.quad([-w / 2, 0.95, -0.4], [w / 2, 0.95, -0.4], [w / 2, 1.95, -0.4], [-w / 2, 1.95, -0.4], ev >= 0.3 ? 0xd8923c : 0x5a4a38);
      gb.surf = SURF.TIMBER;
      for (const x of [-1, 1]) for (const z of [-0.42, 0.5]) gb.box((x * w) / 2, 1.05, z, 0.07, 2.1, 0.07, 0x4a3628);
      gb.surf = SURF.PLASTER;
      for (let i = 0; i < 5; i++) {
        const x0 = -w / 2 - 0.1 + (i * (w + 0.2)) / 5;
        const x1 = x0 + (w + 0.2) / 5;
        gb.quad([x0, 2.0, 0.75], [x1, 2.0, 0.75], [x1, 2.4, -0.5], [x0, 2.4, -0.5], i % 2 ? 0xeee6d6 : a);
        gb.quad([x0, 1.84, 0.75], [x1, 1.84, 0.75], [x1, 2.0, 0.75], [x0, 2.0, 0.75], i % 2 ? 0xeee6d6 : a, 0.9);
      }
      if (snow) {
        gb.surf = SURF.SNOW;
        const e = w / 2 + 0.14;
        const L: [number, number][] = [[1.94, 0.78], [2.1, 0.92], [2.28, 0.9], [2.38, 0.72], [2.72, -0.5]];
        for (let i = 0; i < 4; i++) gb.quad([-e, ...L[i]], [e, ...L[i]], [e, ...L[i + 1]], [-e, ...L[i + 1]], i > 1 ? snow.top : i ? snow.edge : snow.lamp, i > 1 ? snow.k : i ? snow.ke : snow.kl);
        for (const s of [-1, 1]) gb.quad([s * e, 1.94, 0.78], [s * e, 2.38, 0.72], [s * e, 2.72, -0.5], [s * e, 2.36, -0.5], snow.edge, snow.ke);
      }
      paperLamp(k, -w / 2 + 0.2, 1.6, 0.7, true);
      paperLamp(k, w / 2 - 0.2, 1.6, 0.7, true);
      if (ev >= 0.3) {
        const c = gb.world([0, 0.1, 1.1]);
        groundPool(c[0], c[1], c[2], 2.6, 0xff9c44, 0.3);
      }
      break;
    }
  }
}

/** Draws a prop of the onsen street. Returns false for a kind it leaves to the old quarters' own. */
export function drawOnsenProp(k: Kit, p: Plot, q: PropPart): boolean {
  const { gb, win } = k;
  const r = stream(q.seed, PROP_SALT);
  const ev = evening(k.b);
  const snow = snowOf(k.b);
  void p;
  switch (q.kind as string) {
    case 'gaslamp':
      lampPost(k, 0, 0, 0, p.look !== 'village');
      return true;
    case 'screen': {
      // Split bamboo tied to rails under a small roof, a lamp at its foot.
      const h = q.h;
      gb.surf = SURF.TIMBER;
      gb.box(0, h / 2, 0, q.w, h, 0.08, 0xb09a5e);
      for (const y of [0.45, h * 0.55, h - 0.2]) gb.box(0, y, 0.06, q.w, 0.08, 0.06, 0x4a3a24);
      gb.surf = SURF.TILES;
      gb.box(0, h + 0.08, 0, q.w, 0.14, 0.5, 0x3a3e44);
      if (snow) snowCap(gb, snow, 0, h + 0.14, 0, q.w, 0.6, 0.42);
      win.surf = SURF.PLASTER;
      win.box(0, 0.16, 0.35, 0.3, 0.2, 0.16, ev >= 0.3 ? 0xffcc80 : 0xd8d0bc);
      if (ev >= 0.3) {
        const e = Math.max(q.w / 2, 0.8);
        pool([gb.world([-e, -0.9, 0.12]), gb.world([e, -0.9, 0.12]), gb.world([e, h * 0.95, 0.12]), gb.world([-e, h * 0.95, 0.12])], 0xffa850, 0.5);
      }
      return true;
    }
    case 'steambox':
      drawSteamBox(k, q.w, q.d);
      return true;
    case 'planter':
      drawPlanter(k, q.w, q.d, r);
      return true;
    default:
      return false;
  }
}

/** A wooden box over the hot pipe, eggs and greens steaming in it, its lid ajar; pipes into the ground. */
function drawSteamBox(k: Pick<Kit, 'gb'>, w: number, d: number): void {
  const { gb } = k;
  gb.surf = SURF.STONE;
  gb.box(0, 0.2, 0, w + 0.2, 0.4, d + 0.15, 0x86817a);
  gb.surf = SURF.BOARDS;
  gb.box(0, 0.62, 0, w, 0.45, d, 0x8a6a48);
  gb.quad([-w / 2, 0.9, d / 2], [w * 0.3, 0.9, d / 2], [w * 0.3, 1.12, -d / 2], [-w / 2, 1.12, -d / 2], 0xa08058);
  gb.surf = SURF.METAL;
  gb.box(w / 2 + 0.12, 0.5, 0, 0.09, 1.0, 0.09, 0x9a5a3a);
  gb.box(w / 2 - 0.1, 0.98, 0, 0.5, 0.08, 0.08, 0x9a5a3a);
}

function drawPlanter(k: Pick<Kit, 'gb' | 'b'>, w: number, d: number, r: () => number): void {
  const { gb } = k;
  const snow = snowOf(k.b);
  gb.surf = SURF.BOARDS;
  gb.box(0, 0.2, 0, w, 0.4, d, 0x5a4230);
  const leaf = k.b.season === 'autumn' ? 0x9a5a2a : k.b.season === 'winter' ? 0x3a5a3a : 0x4a7a36;
  const n = rich() ? 3 : 1;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * (w / n);
    const s = 0.3 + r() * 0.22;
    const c = mul(leaf, 0.85 + r() * 0.3);
    gb.surf = SURF.GRAIN;
    gb.box(x, 0.4 + s * 0.6, 0, s, s * 1.2, s * 0.9, c, leaf);
    if (snow) snowCap(gb, snow, x, 0.4 + s * 1.15, 0, s * 1.15, s * 1.05, 0.2);
  }
}
