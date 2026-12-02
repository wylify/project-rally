// East Asian buildings for the Bamboo Hills: houses under curved tile roofs,
// temple halls on stone platforms, pagodas, market stalls, paper lanterns and
// the painted gateways over a village street. All drawn into a GB like the
// other buildings, from flat-shaded coloured triangles.

import * as THREE from 'three';
import { SURF } from './atlas';
import type { Biome } from './biomes';
import { mulberry32 } from './noise';
import { marketPlan, templePlan } from './asian';
import type { Landmark } from './features';
import type { Decor } from './stage';
import type { GB } from './structures';
import { seatY } from './structures';

const SNOW = 0xeef2f6;
/** Lacquer red of columns, doors and gates. */
export const RED = 0xa8281e;
const GOLD = 0xc8a040;
const TILE = 0x464c52;
const PAPER = 0xd8302a;

const snowy = (b: Biome) => b.groundKind === 'snow';

/** A town house: white walls on a stone plinth, dark timber posts and lintel, a curved tile roof. */
export function asianHouse(gb: GB, win: GB, w: number, d: number, h: number, seed: number, b: Biome, night: boolean): void {
  const r = mulberry32(seed);
  const winter = snowy(b);
  const wood = r() < 0.3;
  const wall = wood ? 0x8a4a30 : [0xece6d8, 0xe2dccc, 0xd8ccb4][Math.floor(r() * 3)];
  const post = 0x4a2a20;
  const roof = winter ? SNOW : r() < 0.2 ? 0x3e5a4a : TILE;
  gb.surf = SURF.STONE;
  gb.box(0, -0.45, 0, w + 0.3, 1.8, d + 0.3, 0x7a7a74);
  gb.surf = wood ? SURF.BOARDS : SURF.PLASTER;
  gb.box(0, h / 2 + 0.2, 0, w, h, d, wall);
  gb.surf = SURF.TIMBER;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * w) / 2, h / 2 + 0.2, (sz * d) / 2, 0.26, h, 0.26, post);
  for (const sz of [-1, 1]) gb.box(0, h + 0.05, (sz * d) / 2, w + 0.1, 0.3, 0.12, post);
  // A second floor gets an eave of its own half way up.
  if (h > 4.6) gb.flaredRoof(w / 2, d / 2, h * 0.5, 0.7, 0.6, 0.25, roof);
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  gb.flaredRoof(w / 2, d / 2, h + 0.2, Math.min(w, d) * 0.32, 0.8, 0.55, roof, winter ? SNOW : 0x2e3236);
  // Lattice windows and a red double door.
  const lit = () => (night ? (r() < 0.7 ? 0xffc870 : 0x3a3a40) : 0x2e2a26);
  const rows = h > 4.6 ? [1.6, h * 0.5 + 1.5] : [1.6];
  for (const sz of [1, -1])
    for (const wy of rows) {
      const n = Math.max(1, Math.floor(w / 2.6));
      for (let k = 0; k < n; k++) {
        const wx = (k - (n - 1) / 2) * (w / n);
        if (sz > 0 && wy === rows[0] && Math.abs(wx) < 1.2) continue;
        win.surf = SURF.GLASS;
        win.box(wx, wy, sz * (d / 2 + 0.03), 1.1, 0.9, 0.04, lit());
        gb.surf = SURF.TIMBER;
        gb.box(wx, wy, sz * (d / 2 + 0.06), 1.3, 0.1, 0.05, post);
        gb.box(wx, wy, sz * (d / 2 + 0.06), 0.08, 0.9, 0.05, post);
        for (const e of [-1, 1]) gb.box(wx, wy + e * 0.5, sz * (d / 2 + 0.05), 1.3, 0.1, 0.06, post);
      }
    }
  gb.surf = SURF.BOARDS;
  gb.box(0, 1.25, d / 2 + 0.04, 1.6, 2.1, 0.08, RED);
  gb.surf = SURF.GRAIN;
  gb.box(0, 2.5, d / 2 + 0.06, 1.9, 0.32, 0.06, 0x1e1a18);
  // Red lanterns either side of the door.
  for (const s of [-1, 1]) lantern(gb, s * 1.35, 2.15, d / 2 + 0.35, night);
}

/** A paper lantern hanging at local (x, y, z): a red drum with dark caps. */
export function lantern(gb: GB, x: number, y: number, z: number, night = false, hex = PAPER): void {
  gb.surf = SURF.PLASTER;
  gb.cylinder(x, z, 0.24, y - 0.22, y + 0.22, night ? 0xff6a3a : hex, 0, hex, 6);
  gb.surf = SURF.GRAIN;
  gb.cylinder(x, z, 0.15, y + 0.22, y + 0.3, 0x2a2220, 0, 0x2a2220, 6);
  gb.cylinder(x, z, 0.15, y - 0.3, y - 0.22, 0x2a2220, 0, 0x2a2220, 6);
  gb.box(x, y - 0.42, z, 0.04, 0.2, 0.04, GOLD);
}

/**
 * A temple hall: up a flight of steps onto a stone platform, red columns
 * round a veranda, and two tiers of curved roof. Local space; the platform
 * top is at y = 1.
 */
export function templeHall(gb: GB, win: GB, w: number, d: number, h: number, b: Biome, night: boolean, roofHex = 0x3a4640): void {
  const winter = snowy(b);
  const roof = winter ? SNOW : roofHex;
  const ridge = winter ? SNOW : GOLD;
  const stone = 0x9a968a;
  gb.surf = SURF.STONE;
  gb.box(0, -0.2, 0, w + 2, 2.4, d + 2, stone);
  // Steps up the front, inside the footprint the collider knows (d/2 + 2.4).
  for (let k = 0; k < 4; k++) {
    const top = 0.25 * (k + 1);
    gb.box(0, (top - 1.2) / 2, d / 2 + 2.2 - k * 0.35, 3.4, top + 1.2, 0.36, new THREE.Color(stone).multiplyScalar(0.92).getHex());
  }
  // Walls set back inside the colonnade.
  gb.surf = SURF.BOARDS;
  gb.box(0, 1 + h / 2, 0, w - 1.4, h, d - 1.4, 0x8a2a20);
  // Columns all round.
  gb.surf = SURF.TIMBER;
  const nx = Math.max(2, Math.round(w / 2.6));
  const nz = Math.max(2, Math.round(d / 2.6));
  for (let i = 0; i <= nx; i++)
    for (const sz of [-1, 1]) gb.box(-w / 2 + (i * w) / nx, 1 + h / 2, (sz * d) / 2, 0.42, h, 0.42, RED);
  for (let i = 1; i < nz; i++) for (const sx of [-1, 1]) gb.box((sx * w) / 2, 1 + h / 2, -d / 2 + (i * d) / nz, 0.42, h, 0.42, RED);
  // Painted beams under the eaves: green and blue.
  gb.surf = SURF.GRAIN;
  for (const sz of [-1, 1]) gb.box(0, 1 + h - 0.25, (sz * d) / 2, w + 0.5, 0.5, 0.5, 0x2e6a5a);
  for (const sx of [-1, 1]) gb.box((sx * w) / 2, 1 + h - 0.25, 0, 0.5, 0.5, d + 0.5, 0x2e6a5a);
  // Lattice doors across the front, lit within at night.
  const glow = night ? 0xffb060 : 0x3a2420;
  for (let i = 0; i < nx; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / nx;
    win.surf = SURF.GLASS;
    win.box(x, 1 + h * 0.42, (d - 1.4) / 2 + 0.03, (w / nx) * 0.7, h * 0.75, 0.04, glow);
    gb.surf = SURF.TIMBER;
    for (let ly = 1 + h * 0.1; ly < 1 + h * 0.8; ly += 0.45) gb.box(x, ly, (d - 1.4) / 2 + 0.06, (w / nx) * 0.7, 0.06, 0.05, 0x6a2018);
  }
  // Two tiers of roof, the upper over a clerestory.
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  gb.flaredRoof(w / 2, d / 2, 1 + h, 1.1, 1.6, 0.8, roof, ridge);
  gb.surf = SURF.BOARDS;
  gb.box(0, 1 + h + 1.3, 0, w * 0.68, 1.8, d * 0.62, 0x8a2a20);
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  gb.flaredRoof(w * 0.34, d * 0.31, 1 + h + 2.1, Math.min(w, d) * 0.3, 1.5, 1.0, roof, ridge);
  // Lanterns along the veranda.
  for (let i = 0; i < nx; i++) lantern(gb, -w / 2 + ((i + 0.5) * w) / nx, 1 + h - 1.1, d / 2 + 0.3, night);
}

/**
 * A pagoda: tier on tier, each a little smaller, each under its own curved
 * eaves, a gilt spire on top. Local space from the ground; `s` is the width
 * of the lowest storey.
 */
export function pagoda(gb: GB, win: GB, s: number, tiers: number, b: Biome, seed: number, night: boolean): number {
  const r = mulberry32(seed);
  const winter = snowy(b);
  const body = r() < 0.5 ? 0xe8e2d4 : 0x9a3a28;
  const roof = winter ? SNOW : r() < 0.3 ? 0x2e5a48 : TILE;
  gb.surf = SURF.STONE;
  gb.box(0, -0.3, 0, s + 3, 2, s + 3, 0x8a867c);
  gb.box(0, 1, 0, s + 1.6, 0.6, s + 1.6, 0x9a968a);
  let y = 1.3;
  for (let t = 0; t < tiers; t++) {
    const w = s * (1 - t * 0.075);
    const th = t === 0 ? 4 : 2.8 - t * 0.06;
    gb.surf = body === 0xe8e2d4 ? SURF.PLASTER : SURF.BOARDS;
    gb.box(0, y + th / 2, 0, w, th, w, body);
    gb.surf = SURF.TIMBER;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * w) / 2, y + th / 2, (sz * w) / 2, 0.3, th, 0.3, RED);
    // An arched opening on every face, dark (lit on some at night).
    const lit = night && r() < 0.5 ? 0xffb060 : 0x24201e;
    for (let f = 0; f < 4; f++) {
      const c = Math.cos((f * Math.PI) / 2);
      const sn = Math.sin((f * Math.PI) / 2);
      win.surf = SURF.GLASS;
      win.box(sn * (w / 2 + 0.03), y + th * 0.45, c * (w / 2 + 0.03), c !== 0 ? 0.9 : 0.04, th * 0.5, sn !== 0 ? 0.9 : 0.04, lit);
    }
    gb.surf = winter ? SURF.SNOW : SURF.TILES;
    gb.flaredRoof(w / 2, w / 2, y + th, w * 0.18, 1.25 - t * 0.05, 0.7, roof, roof);
    y += th + w * 0.12;
  }
  // The spire: stacked gilt rings on a mast.
  gb.surf = SURF.STEEL;
  gb.cylinder(0, 0, 0.18, y - 0.5, y + 5.5, GOLD, 0, GOLD, 6);
  for (let k = 0; k < 6; k++) gb.cylinder(0, 0, 0.6 - k * 0.07, y + 0.8 + k * 0.6, y + 1.0 + k * 0.6, GOLD, 0, GOLD, 8);
  gb.cylinder(0, 0, 0.3, y + 4.8, y + 5.1, GOLD, 0.8, GOLD, 8);
  return y + 6;
}

/** A market stall: a trestle of goods under a striped awning, a lantern hung from it. */
export function stall(gb: GB, w: number, d: number, seed: number, night: boolean, winter: boolean): void {
  const r = mulberry32(seed);
  const awn = [0xc82a22, 0x2a5aa8, 0xe8b820, 0x2e8a4a, 0xe86a1a][Math.floor(r() * 5)];
  const h = 2.4;
  gb.surf = SURF.STEEL;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * (w - 0.2)) / 2, (sz > 0 ? h : h + 0.4) / 2, (sz * (d - 0.2)) / 2, 0.08, sz > 0 ? h : h + 0.4, 0.08, 0x5a5a5e);
  // Awning sloping down to the front (the road), in stripes.
  gb.surf = SURF.PLASTER;
  const n = Math.max(3, Math.round(w / 0.5));
  for (let k = 0; k < n; k++) {
    const x0 = -w / 2 - 0.2 + ((w + 0.4) * k) / n;
    const x1 = -w / 2 - 0.2 + ((w + 0.4) * (k + 1)) / n;
    const c = winter ? SNOW : k % 2 ? awn : 0xf2eee6;
    gb.quad([x0, h - 0.1, d / 2 + 0.4], [x1, h - 0.1, d / 2 + 0.4], [x1, h + 0.5, -d / 2], [x0, h + 0.5, -d / 2], c);
    gb.quad([x0, h - 0.1, d / 2 + 0.4], [x1, h - 0.1, d / 2 + 0.4], [x1, h - 0.4, d / 2 + 0.42], [x0, h - 0.4, d / 2 + 0.42], k % 2 ? awn : 0xf2eee6);
  }
  // The table and what is for sale on it: fruit, greens, chillies, crates.
  gb.surf = SURF.BOARDS;
  gb.box(0, 0.85, d * 0.15, w - 0.3, 0.1, d * 0.55, 0x7a5a3a);
  for (const sx of [-1, 1]) gb.box(sx * (w / 2 - 0.3), 0.42, d * 0.15, 0.08, 0.84, d * 0.5, 0x5a4030);
  const goods = [0xf08a20, 0x5aa83a, 0xd82a1e, 0xe8d040, 0x8a3a6a, 0xa86a3a];
  for (let x = -w / 2 + 0.45; x < w / 2 - 0.3; x += 0.55) {
    gb.surf = SURF.GRAIN;
    const c = goods[Math.floor(r() * goods.length)];
    gb.box(x, 0.98, d * 0.15 + (r() - 0.5) * 0.2, 0.46, 0.18, 0.42, c, new THREE.Color(c).multiplyScalar(1.1).getHex());
  }
  gb.surf = SURF.BOARDS;
  gb.box(w * 0.25, 0.25, -d * 0.3, 0.6, 0.5, 0.45, 0x8a6a40);
  lantern(gb, 0, h - 0.6, d / 2 + 0.2, night);
}

/** A painted gateway over the street: red columns, a carved lintel and a little roof. Local x spans the road. */
export function gateway(gb: GB, span: number, b: Biome, night: boolean): void {
  const winter = snowy(b);
  const H = 6.2;
  gb.surf = SURF.STONE;
  for (const s of [-1, 1]) gb.box((s * span) / 2, 0, 0, 1.0, 1.0, 1.0, 0x8a867c);
  gb.surf = SURF.TIMBER;
  for (const s of [-1, 1]) gb.box((s * span) / 2, H / 2, 0, 0.5, H, 0.5, RED);
  gb.box(0, H - 1.4, 0, span + 1.2, 0.4, 0.45, RED);
  gb.surf = SURF.GRAIN;
  gb.box(0, H - 0.6, 0, span + 1.6, 1.0, 0.5, 0x2e6a5a);
  gb.box(0, H - 0.9, 0.26, 2.4, 0.9, 0.06, GOLD);
  gb.box(0, H - 0.9, 0.3, 2.0, 0.6, 0.04, 0x1e3a6a);
  gb.surf = winter ? SURF.SNOW : SURF.TILES;
  gb.flaredRoof(span / 2 + 0.8, 0.35, H - 0.1, 0.8, 0.6, 0.55, winter ? SNOW : TILE, winter ? SNOW : 0x2e3236);
  for (const s of [-1, 1]) lantern(gb, (s * span) / 2 - s * 1.4, H - 2.2, 0, night);
}

/** Gateways and lantern strings across the street. */
export function addDecor(gb: GB, list: Decor[], b: Biome, groundAt: (x: number, z: number) => number, night: boolean): void {
  for (const d of list) {
    const span = Math.hypot(d.x1 - d.x0, d.z1 - d.z0);
    const ux = (d.x1 - d.x0) / span;
    const uz = (d.z1 - d.z0) / span;
    // Local +x runs from the first end to the second.
    const rot = Math.atan2(-uz, ux);
    const y0 = groundAt(d.x0, d.z0);
    const y1 = groundAt(d.x1, d.z1);
    if (d.kind === 'gate') {
      gb.at((d.x0 + d.x1) / 2, Math.min(y0, y1), (d.z0 + d.z1) / 2, rot);
      gateway(gb, span, b, night);
      continue;
    }
    // Two red poles and a sagging line of lanterns between them.
    const H = 5.8;
    gb.surf = SURF.TIMBER;
    gb.at(d.x0, y0, d.z0, rot);
    gb.box(0, H / 2, 0, 0.16, H, 0.16, RED);
    gb.at(d.x1, y1, d.z1, rot);
    gb.box(0, H / 2, 0, 0.16, H, 0.16, RED);
    gb.at(d.x0, y0, d.z0, rot);
    const n = Math.max(2, Math.round(span / 1.4));
    const yAt = (t: number) => (y1 - y0) * t + H - 0.15 - Math.sin(t * Math.PI) * 0.8;
    gb.surf = SURF.STEEL;
    for (let k = 0; k < n; k++) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      const a: [number, number, number] = [t0 * span, yAt(t0), 0];
      const c: [number, number, number] = [t1 * span, yAt(t1), 0];
      gb.quad(a, c, [c[0], c[1] - 0.04, 0], [a[0], a[1] - 0.04, 0], 0x2a2a2a);
    }
    const colours = [PAPER, PAPER, PAPER, 0xe8b820];
    for (let k = 1; k < n; k++) {
      const t = k / n;
      lantern(gb, t * span, yAt(t) - 0.45, 0, night, colours[(k + d.seed) % colours.length]);
    }
  }
}

/** A pagoda, temple courtyard or roadside market seen from the road. */
export function asianLandmark(gb: GB, win: GB, m: Landmark, b: Biome, groundAt: (x: number, z: number) => number): void {
  const night = !!b.night;
  if (m.kind === 'pagoda') {
    const py = seatY(groundAt, m.x, m.z, 4) - 0.3;
    gb.at(m.x, py, m.z, m.rot);
    win.at(m.x, py, m.z, m.rot);
    pagoda(gb, win, 6.5, 5 + (m.seed % 3), b, m.seed, night);
    return;
  }
  if (m.kind === 'market') {
    const p = marketPlan(m);
    for (const s of p.stalls) {
      gb.at(s.x, groundAt(s.x, s.z), s.z, s.rot);
      stall(gb, s.w, s.d, m.seed + Math.round(s.x * 7), night, snowy(b));
    }
    addDecor(gb, [{ kind: 'lanterns', ...p.lanterns, seed: m.seed }], b, groundAt, night);
    return;
  }
  const p = templePlan(m);
  p.halls.forEach((h, k) => {
    const y = seatY(groundAt, h.x, h.z, Math.min(h.w, h.d) / 2) - 0.2;
    gb.at(h.x, y, h.z, h.rot);
    win.at(h.x, y, h.z, h.rot);
    templeHall(gb, win, h.w, h.d, h.h, b, night, k === 0 && m.seed % 3 === 0 ? 0xb88a2a : 0x3a4640);
  });
  // Ochre walls with a tiled coping, stepping with the ground.
  const winter = snowy(b);
  for (const s of p.walls) {
    const L = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
    const n = Math.max(1, Math.ceil(L / 4));
    const rot = Math.atan2(-(s.z1 - s.z0) / L, (s.x1 - s.x0) / L);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = s.x0 + (s.x1 - s.x0) * t;
      const z = s.z0 + (s.z1 - s.z0) * t;
      gb.at(x, groundAt(x, z), z, rot);
      gb.surf = SURF.PLASTER;
      gb.box(0, 0.3, 0, L / n + 0.05, 3.6, 0.6, 0xb8643a);
      gb.surf = winter ? SURF.SNOW : SURF.TILES;
      gb.box(0, 2.2, 0, L / n + 0.05, 0.25, 1.0, winter ? SNOW : TILE);
    }
  }
  addDecor(gb, [{ kind: 'gate', ...p.gate, seed: m.seed }], b, groundAt, night);
  // A bronze incense burner in the court.
  const by = groundAt(p.burner.x, p.burner.z);
  gb.at(p.burner.x, by, p.burner.z, m.rot);
  gb.surf = SURF.STEEL;
  gb.cylinder(0, 0, 0.7, 0.3, 1.2, 0x5a4a30, 0, 0x5a4a30, 8);
  for (const s of [-1, 1]) gb.box(s * 0.75, 1.2, 0, 0.12, 0.4, 0.3, 0x5a4a30);
  gb.cylinder(0, 0, 0.5, 1.2, 1.25, 0x4a3a28, 0.6, 0x4a3a28, 8);
  for (const [x, z] of [[0.4, 0.4], [-0.4, 0.4], [0, -0.5]]) gb.box(x, 0.15, z, 0.15, 0.3, 0.15, 0x4a3a28);
}
