// The small things of a Japanese street and the props of the Japanese
// plots (nipponLayout.ts JpProp): vending machines, potted plants, bicycles,
// post boxes, A-boards,
// guard rails, paper-lantern strings, gas lamps, manholes, and
// the temple's great torii, walls, approach and censer; a farm's vegetable
// rows, the onsen's steam field (yubatake), stone-lined water channels.
// Drawn in the prop's frame (gb.at set by the caller: origin at the prop's
// centre on the pad, +z toward the road) into the town kit's builders.

import { SURF } from './atlas';
import { beam, rope } from './highlandMesh';
import { stream } from './noise';
import type { Plot } from './fabric';
import { mixc, mul, SNOW } from './nipponHouses';
import type { PropPart } from './townKit';
import { toWorld } from './townKit';
import type { Kit } from './townKitMesh';
import { settings } from './settings';

const FIX_SALT = 0x2e9b47c1;
const VEND = [0xd8302a, 0xe8e8e8, 0x1e6ac0, 0x3aa05a, 0xe8b02a, 0x2a2a30, 0xe86a2a];
const pick = <T>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)];

/** Is there a little more to draw (high graphics)? */
function rich(): boolean {
  return settings.graphics === 'high';
}

/** A drinks machine at local (x, 0, z) facing +z. */
export function vendingMachine(k: Kit, x: number, z: number, hex: number): void {
  const { gb, win, night } = k;
  gb.surf = SURF.METAL;
  gb.box(x, 0.92, z, 0.95, 1.84, 0.76, hex);
  win.surf = SURF.GLASS;
  win.box(x, 1.3, z + 0.4, 0.78, 0.8, 0.04, night ? 0xfff4c8 : 0xdce6ec);
  gb.surf = SURF.PLASTER;
  for (let i = 0; i < 3; i++) gb.box(x - 0.24 + i * 0.24, 0.82, z + 0.4, 0.18, 0.1, 0.04, pick(stream(Math.round(x * 100) + i, FIX_SALT), VEND));
  gb.surf = SURF.METAL;
  gb.box(x, 0.36, z + 0.4, 0.72, 0.16, 0.05, 0x30343a);
}

/** A bicycle, side on (along x). */
function bicycle(k: Kit, x: number, z: number, r: () => number): void {
  const { gb } = k;
  const col = pick(r, [0xc8c8c8, 0x2a2a30, 0xc83a2a, 0x2a5aa8, 0xe8e0c8, 0x3a8a4a]);
  gb.surf = SURF.STEEL;
  for (const s of [-1, 1]) {
    // A wheel: an octagon of thin bars.
    const cx = x + s * 0.55;
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const a1 = ((i + 1) / 8) * Math.PI * 2;
      beam(gb, { x: cx + Math.cos(a0) * 0.33, y: 0.34 + Math.sin(a0) * 0.33, z }, { x: cx + Math.cos(a1) * 0.33, y: 0.34 + Math.sin(a1) * 0.33, z }, 0.04, 0x1e1e20);
    }
  }
  beam(gb, { x: x - 0.55, y: 0.34, z }, { x: x - 0.05, y: 0.8, z }, 0.05, col);
  beam(gb, { x: x - 0.05, y: 0.8, z }, { x: x + 0.45, y: 0.86, z }, 0.05, col);
  beam(gb, { x: x - 0.05, y: 0.8, z }, { x: x + 0.05, y: 0.34, z }, 0.05, col);
  beam(gb, { x: x + 0.55, y: 0.34, z }, { x: x + 0.45, y: 1.0, z }, 0.05, col);
  gb.box(x + 0.45, 1.02, z, 0.08, 0.04, 0.5, 0x2a2a2e);
  gb.box(x - 0.08, 0.92, z, 0.24, 0.06, 0.14, 0x1e1e20);
  // A basket at the front on most.
  if (r() < 0.6) gb.box(x + 0.62, 0.92, z, 0.34, 0.24, 0.3, 0x8a8e90);
}

/** A row of potted plants by the door. */
function pots(k: Kit, q: PropPart, r: () => number): void {
  const { gb, b } = k;
  const n = Math.max(1, Math.round(q.w / 0.5));
  const spring = (b.season ?? 'spring') === 'spring';
  for (let i = 0; i < n; i++) {
    const x = -q.w / 2 + (i + 0.5) * (q.w / n);
    const ph = 0.25 + r() * 0.2;
    gb.surf = SURF.CONCRETE;
    gb.cylinder(x, 0, 0.16 + r() * 0.06, 0, ph, pick(r, [0x8a5a3a, 0x6a6e70, 0x3a4a6a, 0xa86a4a]), 0, 0, 6);
    gb.surf = SURF.GRAIN;
    const leaf = mixc(b.leafColor, 0x3a6a2a, 0.4);
    gb.cylinder(x, 0, 0.22, ph, ph + 0.25 + r() * 0.3, leaf, 0.15, mul(leaf, 1.15), 6);
    if (spring && r() < 0.5) gb.box(x, ph + 0.45, 0, 0.18, 0.12, 0.18, pick(r, [0xe85a8a, 0xf0d040, 0xe8e8f0]));
  }
}

/** A paper-lantern string along the fronts, from post to post (onsen streets). */
function chochin(k: Kit, q: PropPart, r: () => number): void {
  const { gb, win, night } = k;
  const L = q.w;
  const y = q.h;
  gb.surf = SURF.TIMBER;
  for (const s of [-1, 1]) gb.box((s * L) / 2, y / 2, 0, 0.12, y + 0.2, 0.12, 0x3a2a20);
  rope(gb, { x: -L / 2, y: y, z: 0 }, { x: L / 2, y: y, z: 0 }, 0.25, 0.03, 0x1e1e20, 6);
  const n = Math.max(2, Math.floor(L / 1.3));
  const red = r() < 0.5;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = -L / 2 + t * L;
    const sag = 0.25 * 4 * t * (1 - t);
    const hex = night ? (red ? 0xff7040 : 0xffe0a0) : red ? 0xd8402a : 0xf0e8d8;
    win.surf = SURF.GLASS;
    win.box(x, y - sag - 0.35, 0, 0.32, 0.42, 0.32, hex);
    gb.surf = SURF.GRAIN;
    gb.box(x, y - sag - 0.1, 0, 0.22, 0.06, 0.22, 0x1e1a18);
    gb.box(x, y - sag - 0.6, 0, 0.22, 0.06, 0.22, 0x1e1a18);
  }
}

/** A gas-lamp style street light (onsen). */
export function gasLamp(k: Kit): void {
  const { gb, win, night } = k;
  gb.surf = SURF.STEEL;
  gb.cylinder(0, 0, 0.1, 0, 3.0, 0x2a2a2e, 0, 0, 8);
  gb.box(0, 0.15, 0, 0.4, 0.3, 0.4, 0x2a2a2e);
  win.surf = SURF.GLASS;
  win.box(0, 3.3, 0, 0.42, 0.55, 0.42, night ? 0xffe0a0 : 0xe8e4d8);
  gb.box(0, 3.62, 0, 0.6, 0.1, 0.6, 0x2a2a2e);
  gb.cylinder(0, 0, 0.2, 3.67, 3.75, 0x2a2a2e, 0.18, 0x2a2a2e, 6);
}

/** A big vermilion torii facing +z, `w` between the pillars and `h` tall, its parts scaled to its size. */
export function bigTorii(k: Kit, w: number, h: number, paint?: number): void {
  const { gb } = k;
  const s = Math.max(1, w / 4.2);
  const col = paint ?? 0xd0361e;
  const black = 0x1e1a18;
  gb.surf = SURF.TIMBER;
  for (const sx of [-1, 1]) {
    gb.cylinder((sx * w) / 2, 0, 0.32 * s, 0, h, col, 0, col, 10);
    gb.cylinder((sx * w) / 2, 0, 0.4 * s, 0, 0.6 * s, black, 0, black, 10);
  }
  // Nuki (tie beam) through both pillars, a plaque between it and the top.
  gb.box(0, h - 1.25 * s, 0, w + 0.9 * s, 0.32 * s, 0.32 * s, col);
  gb.box(0, h - 0.32 * s, 0, w + 1.1 * s, 0.32 * s, 0.4 * s, col);
  gb.box(0, h + 0.12 * s, 0, w + 1.8 * s, 0.36 * s, 0.55 * s, black);
  for (const sx of [-1, 1]) {
    gb.box(sx * (w / 2 + 0.95 * s), h + 0.3 * s, 0, 0.6 * s, 0.24 * s, 0.55 * s, black);
    gb.box(sx * (w / 2 + 1.2 * s), h + 0.45 * s, 0, 0.35 * s, 0.22 * s, 0.5 * s, black);
  }
  gb.box(0, h - 0.8 * s, 0, 0.28 * s, 0.7 * s, 0.24 * s, col);
  gb.surf = SURF.GRAIN;
  gb.box(0, h - 0.8 * s, 0.14 * s, 0.9 * s, 1.1 * s, 0.1 * s, black);
  k.win.surf = SURF.GLASS;
  k.win.box(0, h - 0.8 * s, 0.2 * s, 0.64 * s, 0.84 * s, 0.03, 0xd8b04a);
  // Stone bases.
  gb.surf = SURF.STONE;
  for (const sx of [-1, 1]) gb.box((sx * w) / 2, 0.15, 0, 1.2 * s, 0.3, 1.2 * s, 0x9a968a);
}

/** A plastered temple wall with a tile cap, along whichever axis is longer. */
function dobei(k: Kit, q: PropPart): void {
  const { gb } = k;
  const alongX = q.w >= q.d;
  const L = alongX ? q.w : q.d;
  const sx = alongX ? L : 0.4;
  const sz = alongX ? 0.4 : L;
  gb.surf = SURF.DRYSTONE;
  gb.box(0, 0.3, 0, sx + 0.04, 0.6, sz + 0.04, 0x8a867c);
  gb.surf = SURF.PLASTER;
  gb.box(0, 0.6 + (q.h - 0.9) / 2, 0, sx, q.h - 0.9, sz, 0xf0ece0);
  // Five white lines on the plaster (a temple of rank), drawn as thin bands.
  gb.surf = SURF.TIMBER;
  for (let i = 0; i < 3; i++) {
    const y = q.h - 0.55 - i * 0.18;
    gb.box(0, y, 0, sx + 0.02, 0.05, sz + 0.02, 0xd8b04a);
  }
  gb.surf = k.b.groundKind === 'snow' ? SURF.SNOW : SURF.TILES;
  const cap = k.b.groundKind === 'snow' ? SNOW : 0x3e444c;
  gb.box(0, q.h - 0.12, 0, alongX ? sx + 0.2 : 0.8, 0.24, alongX ? 0.8 : sz + 0.2, cap);
  gb.box(0, q.h + 0.05, 0, alongX ? sx + 0.2 : 0.2, 0.14, alongX ? 0.2 : sz + 0.2, mul(cap, 0.75));
}

/** The onsen's hot-water field: a stone-edged pool of milky green water, rows of wooden troughs, a rail round it. */
function yubatake(k: Kit, q: PropPart): void {
  const { gb, win, night } = k;
  const { w, d } = q;
  gb.surf = SURF.DRYSTONE;
  gb.box(0, 0.25, d / 2 - 0.3, w, 0.5, 0.6, 0x8a867c);
  gb.box(0, 0.25, -d / 2 + 0.3, w, 0.5, 0.6, 0x8a867c);
  for (const s of [-1, 1]) gb.box((s * w) / 2 - s * 0.3, 0.25, 0, 0.6, 0.5, d - 1.2, 0x8a867c);
  win.surf = SURF.GLASS;
  win.quad([-w / 2 + 0.6, 0.12, d / 2 - 0.6], [w / 2 - 0.6, 0.12, d / 2 - 0.6], [w / 2 - 0.6, 0.12, -d / 2 + 0.6], [-w / 2 + 0.6, 0.12, -d / 2 + 0.6], night ? 0x4a8a7a : 0x9ad8c0);
  // The troughs run down the field, raised on legs, the water in them pale with minerals.
  gb.surf = SURF.BOARDS;
  const n = Math.max(3, Math.floor((w - 2) / 1.4));
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + 1.2 + (i + 0.5) * ((w - 2.4) / n);
    gb.box(x, 0.75, 0, 0.7, 0.3, d - 1.6, 0x8a6a48);
    win.surf = SURF.GLASS;
    win.box(x, 0.91, 0, 0.5, 0.03, d - 1.8, night ? 0x5aa08a : 0xc0ecd8);
    gb.surf = SURF.BOARDS;
    for (let z = -d / 2 + 1.2; z < d / 2 - 1; z += 2.2) gb.box(x, 0.3, z, 0.12, 0.6, 0.12, 0x5a4a38);
  }
  // A wooden rail round it.
  gb.surf = SURF.TIMBER;
  for (const s of [-1, 1]) {
    gb.box(0, 1.0, s * (d / 2 - 0.1), w, 0.1, 0.1, 0x6a4a34);
    gb.box(s * (w / 2 - 0.1), 1.0, 0, 0.1, 0.1, d, 0x6a4a34);
  }
  for (let x = -w / 2; x <= w / 2 + 0.01; x += w / Math.max(2, Math.round(w / 2))) for (const s of [-1, 1]) gb.box(x, 0.55, s * (d / 2 - 0.1), 0.12, 1.0, 0.12, 0x6a4a34);
}

/** A stone-lined water channel along the prop's long axis (z). */
function channel(k: Kit, q: PropPart): void {
  const { gb, win, b } = k;
  gb.surf = SURF.DRYSTONE;
  for (const s of [-1, 1]) gb.box((s * q.w) / 2 - s * 0.1, 0.12, 0, 0.2, 0.3, q.d, 0x8a867c);
  win.surf = SURF.GLASS;
  const sky = mixc(b.skyHorizon, b.skyTop, 0.4);
  win.quad([-q.w / 2 + 0.2, 0.06, q.d / 2], [q.w / 2 - 0.2, 0.06, q.d / 2], [q.w / 2 - 0.2, 0.06, -q.d / 2], [-q.w / 2 + 0.2, 0.06, -q.d / 2], b.night ? mul(sky, 0.5) : mixc(sky, 0x6a8a8a, 0.4));
}

/** Rows of vegetables (a kitchen garden). */
function veg(k: Kit, q: PropPart, r: () => number): void {
  const { gb, b } = k;
  gb.surf = SURF.GRAIN;
  const soil = mixc(b.groundColor, 0x4a3a28, 0.5);
  gb.box(0, 0.06, 0, q.w, 0.12, q.d, soil);
  if (b.groundKind === 'snow') return;
  const rows = Math.max(2, Math.floor(q.w / 0.9));
  const leaf = mixc(b.leafColor, 0x4a8a2a, 0.5);
  for (let i = 0; i < rows; i++) {
    const x = -q.w / 2 + (i + 0.5) * (q.w / rows);
    gb.box(x, 0.22, 0, 0.36, 0.22 + r() * 0.2, q.d - 0.4, mul(leaf, 0.85 + r() * 0.3));
  }
}

/** A white tubular guard rail along x (footpath edge). */
function guardRail(k: Kit, q: PropPart): void {
  const { gb } = k;
  gb.surf = SURF.STEEL;
  const n = Math.max(1, Math.round(q.w / 2));
  for (let i = 0; i <= n; i++) gb.box(-q.w / 2 + (i * q.w) / n, 0.4, 0, 0.07, 0.8, 0.07, 0xe8e8e4);
  // Reflective caps on the end posts.
  gb.glow = true;
  for (const x of [-q.w / 2, q.w / 2]) gb.box(x, 0.86, 0, 0.11, 0.11, 0.11, 0xf58a14);
  gb.glow = false;
  gb.box(0, 0.78, 0, q.w, 0.07, 0.07, 0xe8e8e4);
  gb.box(0, 0.45, 0, q.w, 0.06, 0.06, 0xe8e8e4);
}

/** Is the 'mailbox' of this seed the red post box (else a mail box on a stick)? */
export function isPostBox(seed: number): boolean {
  return stream(seed, FIX_SALT)() < 0.4;
}

/** Draws a Japanese prop. Returns false for a kind it does not know. */
export function drawFixture(k: Kit, p: Plot, q: PropPart): boolean {
  const { gb, win, night } = k;
  const r = stream(q.seed, FIX_SALT);
  switch (q.kind) {
    case 'vend': {
      const n = Math.max(1, Math.round(q.w / 1.0));
      for (let i = 0; i < n; i++) vendingMachine(k, -q.w / 2 + 0.5 + i * 1.0, 0, pick(r, VEND));
      return true;
    }
    case 'pots':
      if (rich()) pots(k, q, r);
      return true;
    case 'bike':
      if (rich()) bicycle(k, 0, 0, r);
      return true;
    case 'bikes': {
      gb.surf = SURF.METAL;
      gb.box(0, 2.1, 0, q.w, 0.06, q.d, 0x8a9a9a);
      for (const s of [-1, 1]) gb.box((s * q.w) / 2, 1.05, -q.d / 2 + 0.1, 0.08, 2.1, 0.08, 0x6a6e70);
      if (rich()) for (let i = 0; i < Math.floor(q.w / 0.6); i++) if (r() < 0.7) {
        gb.at(0, 0, 0, 0);
        const c = toWorld(p.x, p.z, p.rot, q.lx - q.w / 2 + 0.3 + i * 0.6, q.lz);
        gb.at(c.x, p.y + 0.03, c.z, p.rot + Math.PI / 2);
        bicycle(k, 0, 0, r);
      }
      return true;
    }
    case 'mailbox':
      gb.surf = SURF.METAL;
      if (r() < 0.4) {
        // The red post box.
        gb.box(0, 0.3, 0, 0.3, 0.6, 0.3, 0x3a3a3a);
        gb.box(0, 0.95, 0, 0.42, 0.75, 0.38, 0xc8281e);
        gb.box(0, 1.36, 0, 0.48, 0.08, 0.44, 0xa8201a);
      } else {
        gb.box(0, 0.55, 0, 0.08, 1.1, 0.08, 0x6a6e70);
        gb.box(0, 1.2, 0, 0.36, 0.3, 0.24, pick(r, [0x9aa0a4, 0x3a3e42, 0xc8b888]));
      }
      return true;
    case 'aboard': {
      if (!rich()) return true;
      const hex = pick(r, [0x2a2a2e, 0xe8e0d0, 0x3a5a3a]);
      gb.surf = SURF.BOARDS;
      gb.quad([-0.28, 0, 0.25], [0.28, 0, 0.25], [0.28, 0.95, 0.02], [-0.28, 0.95, 0.02], hex);
      gb.quad([0.28, 0, -0.25], [-0.28, 0, -0.25], [-0.28, 0.95, -0.02], [0.28, 0.95, -0.02], hex);
      gb.surf = SURF.PLASTER;
      gb.quad([-0.2, 0.25, 0.22], [0.2, 0.25, 0.22], [0.2, 0.8, 0.06], [-0.2, 0.8, 0.06], pick(r, [0xf0e8d8, 0xe8c040, 0xd84a3a]));
      return true;
    }
    case 'lantern': {
      // Stone lantern (tōrō); at an inn's door, a paper one on a stand some of the time.
      const s = q.h / 1.9;
      gb.surf = SURF.DRYSTONE;
      const stone = 0x8e8a80;
      gb.box(0, 0.1 * s, 0, 0.7 * s, 0.2 * s, 0.7 * s, stone);
      gb.cylinder(0, 0, 0.14 * s, 0.2 * s, 1.0 * s, mul(stone, 0.95), 0, 0, 6);
      gb.box(0, 1.05 * s, 0, 0.62 * s, 0.1 * s, 0.62 * s, mul(stone, 1.08));
      gb.box(0, 1.35 * s, 0, 0.42 * s, 0.5 * s, 0.42 * s, mul(stone, 0.85));
      win.surf = SURF.GLASS;
      win.box(0, 1.35 * s, 0, 0.3 * s, 0.3 * s, 0.46 * s, night ? 0xffb860 : 0x6a6a60);
      win.box(0, 1.35 * s, 0, 0.46 * s, 0.3 * s, 0.3 * s, night ? 0xffb860 : 0x6a6a60);
      gb.cylinder(0, 0, 0.5 * s, 1.6 * s, 1.76 * s, mul(stone, 1.05), 0.34 * s, mul(stone, 0.95), 6);
      return true;
    }
    case 'chochin':
      chochin(k, q, r);
      return true;
    case 'rail':
      guardRail(k, q);
      return true;
    case 'torii':
      bigTorii(k, q.w - 1.6, q.h);
      return true;
    case 'pillar':
      return true;
    case 'dobei':
      dobei(k, q);
      return true;
    case 'path': {
      // Stone slabs from the torii to the hall.
      gb.surf = SURF.STONE;
      const n = Math.max(1, Math.floor(q.d / 1.1));
      for (let i = 0; i < n; i++) gb.box(0, 0.05, -q.d / 2 + (i + 0.5) * (q.d / n), q.w, 0.1, q.d / n - 0.08, i % 2 ? 0xa8a49a : 0x9a968c);
      return true;
    }
    case 'censer': {
      gb.surf = SURF.STONE;
      gb.box(0, 0.3, 0, 1.2, 0.6, 1.2, 0x9a968a);
      gb.surf = SURF.METAL;
      gb.cylinder(0, 0, 0.45, 0.6, 1.1, 0x4a4a3a, 0, 0, 10);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box(sx * 0.2, 1.25, sz * 0.2, 0.08, 0.3, 0.08, 0x3a3a2e);
      gb.flaredRoof(0.35, 0.35, 1.4, 0.3, 0.2, 0.15, 0x3a3a2e, 0x3a3a2e);
      return true;
    }
    case 'veg':
      veg(k, q, r);
      return true;
    case 'hokora': {
      // A wayside shrine: a little gabled box on a stone stand, a red bib on the Jizō beside it.
      gb.surf = SURF.DRYSTONE;
      gb.box(0, 0.3, 0, 0.9, 0.6, 0.8, 0x8a867c);
      gb.surf = SURF.BOARDS;
      gb.box(0, 0.95, 0, 0.6, 0.7, 0.5, 0x8a6a48);
      win.surf = SURF.GLASS;
      win.box(0, 0.95, 0.26, 0.3, 0.4, 0.03, night ? 0xffa850 : 0x2a2018);
      gb.surf = k.b.groundKind === 'snow' ? SURF.SNOW : SURF.TILES;
      gb.flaredRoof(0.32, 0.28, 1.3, 0.3, 0.2, 0.15, k.b.groundKind === 'snow' ? SNOW : 0x4a5a5a);
      gb.surf = SURF.STONE;
      gb.box(0.5 * (q.w > 0.9 ? 1 : -1), 0.3, 0.2, 0.24, 0.6, 0.2, 0x9a968a);
      gb.surf = SURF.PLASTER;
      gb.box(0.5 * (q.w > 0.9 ? 1 : -1), 0.42, 0.31, 0.22, 0.14, 0.03, 0xc8301e);
      return true;
    }
    case 'yubatake':
      yubatake(k, q);
      return true;
    case 'channel':
      channel(k, q);
      return true;
    case 'paysign':
      gb.surf = SURF.STEEL;
      gb.cylinder(0, 0, 0.07, 0, 3.0, 0x9a9e9e, 0, 0, 6);
      gb.surf = SURF.PLASTER;
      gb.box(0, 2.7, 0.06, 0.9, 0.9, 0.06, 0xf0d030);
      gb.box(0, 2.7, 0.1, 0.5, 0.6, 0.02, 0x1e4aa8);
      gb.surf = SURF.METAL;
      gb.box(0.5, 0.65, 0, 0.45, 1.3, 0.4, 0xd8d8d0);
      return true;
    // japan-towns-2
    case 'bwall': {
      // A garden wall: grey block (some with a hedge on top), stone-faced, or rendered with a tile cap.
      const alongX = q.w >= q.d;
      const L = alongX ? q.w : q.d;
      const sx = alongX ? L : 0.18;
      const sz = alongX ? 0.18 : L;
      const v = q.seed % 4;
      const low = v === 1 ? 0.7 : q.h;
      gb.surf = v === 2 ? SURF.DRYSTONE : v === 3 ? SURF.PLASTER : SURF.CONCRETE;
      const col = v === 2 ? 0x7a766c : v === 3 ? 0xe0d8c4 : 0xb4b0a6;
      gb.box(0, low / 2, 0, sx, low, sz, col);
      if (v === 0 || v === 1) for (let y = 0.2; y < low; y += 0.2) gb.box(0, y, 0, sx + 0.01, 0.015, sz + 0.01, 0x8a867c);
      gb.surf = v === 3 ? SURF.TILES : SURF.CONCRETE;
      gb.box(0, low + 0.04, 0, sx + 0.06, 0.08, sz + 0.06, v === 3 ? 0x3e444c : 0xa8a49a);
      if (v === 1) {
        gb.surf = SURF.SHINGLE;
        gb.box(0, low + 0.4, 0, sx, 0.65, sz + 0.25, k.b.groundKind === 'snow' ? 0xe8ecef : 0x3a5a2a);
      }
      return true;
    }
    case 'laundry': {
      gb.surf = SURF.STEEL;
      for (const s of [-1, 1]) {
        gb.box((s * q.w) / 2, 0.9, 0, 0.05, 1.8, 0.05, 0x9aa0a4);
        gb.box((s * q.w) / 2, 1.8, 0, 0.05, 0.05, 0.5, 0x9aa0a4);
      }
      for (const z of [-0.2, 0.2]) gb.box(0, 1.82, z, q.w, 0.03, 0.03, 0xc8ccd0);
      gb.surf = SURF.PLASTER;
      const cols = [0xe8d0d8, 0xc0d8e8, 0xe8e0b8, 0xffffff, 0x9ab8d8, 0xe8a8a0, 0x8ab88a];
      for (let x = -q.w / 2 + 0.25; x < q.w / 2 - 0.3; x += 0.42) if (r() < 0.7) gb.box(x, 1.5, r() < 0.5 ? -0.2 : 0.2, 0.36, 0.55 + r() * 0.3, 0.03, cols[Math.floor(r() * cols.length)]);
      return true;
    }
    case 'bin': {
      const n = Math.max(2, Math.round(q.w / 0.62));
      gb.surf = SURF.METAL;
      for (let i = 0; i < n; i++) {
        const x = -q.w / 2 + (i + 0.5) * (q.w / n);
        gb.box(x, 0.5, 0, q.w / n - 0.06, 1.0, q.d, 0xd8dcd8);
        gb.box(x, 0.85, q.d / 2 + 0.01, 0.22, 0.12, 0.02, [0x2a78d0, 0x3aa05a, 0xd83a30, 0xf0c030][i % 4]);
      }
      return true;
    }
    case 'atm': {
      gb.surf = SURF.METAL;
      gb.box(0, q.h / 2, 0, q.w, q.h, q.d, 0x4a5a6a);
      k.win.surf = SURF.GLASS;
      k.win.box(0, q.h - 0.3, q.d / 2 + 0.02, q.w - 0.1, 0.35, 0.03, k.night ? 0xffffff : 0xe8e8e0);
      k.win.box(0, 1.2, q.d / 2 + 0.02, 0.5, 0.35, 0.03, k.night ? 0xa8d8ff : 0x3a5a7a);
      return true;
    }
    case 'nobori': {
      // Tall narrow flags on poles, spread along the span.
      const n = Math.max(2, Math.min(6, q.seed > 0 && q.seed < 7 ? q.seed : Math.round(q.w / 1.4)));
      const cols = [0xd83a30, 0x2a78d0, 0xf0c030, 0x3aa05a, 0xe86aa0, 0xf07a1e];
      for (let i = 0; i < n; i++) {
        const x = n === 1 ? 0 : -q.w / 2 + (i * q.w) / (n - 1);
        gb.surf = SURF.STEEL;
        gb.box(x, q.h / 2, 0, 0.04, q.h, 0.04, 0xc8ccd0);
        gb.surf = SURF.PLASTER;
        gb.box(x + 0.27, q.h - 1.05, 0, 0.5, 1.7, 0.02, cols[(i + (q.seed % 3)) % cols.length]);
      }
      return true;
    }
    case 'pylon': {
      gb.surf = SURF.STEEL;
      gb.box(0, q.h / 2 - 0.6, 0, 0.25, q.h - 1.2, 0.25, 0x9aa0a4);
      k.win.surf = SURF.GLASS;
      k.win.box(0, q.h - 0.6, 0, 1.4, 1.2, 0.3, k.night ? 0xffffff : 0xf0f0ec);
      return true;
    }
    case 'otorii': {
      // The great temple's single torii: pillar centres 0.72 h apart (nipponLayout.ts grandTemple).
      const v = q.seed % 20;
      bigTorii(k, q.h * 0.72, q.h, v < 12 ? undefined : v < 17 ? 0x7a5a3e : 0x4a4e48);
      return true;
    }
    default:
      return false;
  }
}

void beam;
