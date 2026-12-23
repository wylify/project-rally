// What a Japanese side street leads to (package V2, planned by japanStreets.ts), drawn into a stretch's own
// builders: a wayside shrine behind its torii, a square with a tree and drinks machines, a coin car park, a
// roofed gate in a plastered wall, the garden wall at the end of a lane. And the houses along the street.

import { SURF } from './atlas';
import type { Home, Street } from './fabric';
import { drawJapanese, gable, mul } from './nipponHouses';
import { bigTorii, vendingMachine } from './nipponFixtures';
import { stoneLantern } from './nipponMesh';
import { hokora } from './nipponSites';
import { gardenTrees } from './nipponTrees';
import { drawCar, pickCar } from './parkedCars';
import { axisOf, levelAt, onAxis } from './sideStreets';
import type { BuildingPart } from './townKit';
import type { Kit } from './townKitMesh';

const SNOW = 0xe8eef4;

/** Houses down both sides of each side street and round its end, and what stands there. */
export function* streetHouses(k: Kit, streets: Street[]): Generator<void, void, void> {
  for (const s of streets) {
    if (s.run?.drop || !s.homes) continue;
    for (const h of s.homes) {
      home(k, h);
      yield;
    }
    end(k, s);
    yield;
  }
}

function home(k: Kit, h: Home): void {
  // At the street's own level and a step up from its pavement: cut into the land, or on a base over it.
  let low = h.y;
  for (const a of [-0.5, 0, 0.5])
    for (const b of [-0.5, 0.5]) low = Math.min(low, k.ground(h.x + a * h.w * Math.cos(h.rot) + b * h.d * Math.sin(h.rot), h.z - a * h.w * Math.sin(h.rot) + b * h.d * Math.cos(h.rot)));
  const foot = low - 0.5;
  k.gb.at(h.x, foot, h.z, h.rot);
  k.gb.surf = SURF.DRYSTONE;
  k.gb.box(0, (h.y - foot) / 2, 0, h.w + 0.1, h.y - foot, h.d + 0.1, mul(0x8a867c, 0.95));
  const bp: BuildingPart = { lx: 0, lz: 0, w: h.w - 0.05, d: h.d, h: h.h, roof: 'gable', seed: h.seed, jp: h.jp };
  k.gb.at(h.x, h.y + 0.03, h.z, h.rot);
  k.win.at(h.x, h.y + 0.03, h.z, h.rot);
  drawJapanese(k, bp, true);
}

/** A plastered wall on a stone foot, with a tile cap: along local x, `w` wide and `h` high. */
function wall(k: Kit, x: number, w: number, h: number): void {
  const { gb } = k;
  const snow = k.b.groundKind === 'snow';
  gb.surf = SURF.DRYSTONE;
  gb.box(x, 0.1, 0, w, 1.0, 0.44, 0x8a867c);
  gb.surf = SURF.PLASTER;
  gb.box(x, 0.6 + (h - 0.6) / 2, 0, w, h - 0.6, 0.36, 0xe8e2d2);
  gb.surf = snow ? SURF.SNOW : SURF.TILES;
  const cap = snow ? SNOW : 0x3e444c;
  gb.box(x, h + 0.08, 0, w + 0.1, 0.2, 0.8, cap);
  gb.box(x, h + 0.24, 0, w + 0.1, 0.14, 0.24, mul(cap, 0.8));
}

function end(k: Kit, s: Street): void {
  const { gb, win, night } = k;
  const h = s.mouth!.head;
  const q = axisOf(s);
  const y = levelAt(s.run!, h.t);
  const winter = k.b.groundKind === 'snow';
  // Local +z looks back down the street.
  const rot = Math.atan2(-q.ux, -q.uz);
  const set = (t: number, off = 0, up = 0, turn = 0) => {
    const c = onAxis(q, h.t + t, off);
    gb.at(c.x, y + up, c.z, rot + turn);
    win.at(c.x, y + up, c.z, rot + turn);
    return c;
  };
  for (const t of s.trees ?? []) gardenTrees.push({ ...t });
  for (const c of s.cars ?? []) {
    gb.at(c.x, c.y, c.z, c.rot);
    win.at(c.x, c.y, c.z, c.rot);
    drawCar(gb, win, night, pickCar(c.x, c.z, 'japan'));
  }
  if (h.tail) {
    const e = s.solids![0];
    const base = e.y1 - 2;
    gb.at(e.x, base, e.z, e.rot);
    wall(k, 0, e.hw * 2, 1.8);
    // A garden door in it.
    gb.surf = SURF.TIMBER;
    gb.box(0, 0.95, -0.22, 1.1, 1.9, 0.08, 0x5a4230);
    return;
  }
  if (h.kind === 'mon') {
    set(1.2);
    for (const g of [-1, 1]) wall(k, g * (2.1 + (h.hw - 2.1) / 2), h.hw - 2.1, 2);
    gb.surf = SURF.TIMBER;
    for (const g of [-1, 1]) {
      gb.box(g * 1.85, 1.45, 0.1, 0.34, 3.1, 0.34, 0x4a382a);
      gb.box(g * 0.86, 1.2, -0.05, 1.6, 2.5, 0.1, 0x6a5038);
      for (const u of [0.5, 1.2, 1.95]) gb.box(g * 0.86, u, 0.03, 1.6, 0.1, 0.06, 0x3a2c22);
      gb.surf = SURF.STONE;
      gb.box(g * 1.85, 0.06, 0.1, 0.6, 0.3, 0.6, 0x9a968a);
      gb.surf = SURF.TIMBER;
    }
    gb.box(0, 2.75, 0.1, 5, 0.3, 0.36, 0x4a382a);
    gable(gb, 5, 1.5, 3, 0.75, 0.35, 0.3, true, winter ? SNOW : 0x3e444c, winter ? SURF.SNOW : SURF.TILES, 0x6a5038, SURF.TIMBER);
    win.surf = SURF.GLASS;
    for (const g of [-1, 1]) win.box(g * 1.35, 2.35, 0.42, 0.3, 0.44, 0.3, night ? 0xffd890 : 0xf0e8d8);
    return;
  }
  if (h.kind === 'shrine') {
    set(1.4);
    bigTorii(k, 4.2, 4.1);
    // A low terrace with three steps, the shrine on it, lanterns either side of the way.
    set(h.d - 3.2);
    gb.surf = SURF.DRYSTONE;
    gb.box(0, 0.2, 0, 4.4, 0.8, 4.4, 0x8a867c, 0x9a968c);
    gb.surf = SURF.STONE;
    for (const [n, up] of [[1, 0.4], [2, 0.2]]) gb.box(0, up / 2 - 0.05, 2.2 + n * 0.34 - 0.17, 2, up + 0.1, 0.36, 0x9a968a);
    const c = onAxis(q, h.t + h.d - 3.2, 0);
    hokora(gb, win, c.x, y + 0.6, c.z, rot, night, winter);
    for (const t of [5, 9]) {
      set(t);
      for (const g of [-1, 1]) stoneLantern(gb, win, g * 2.6, 0, 0, night, 1);
    }
    return;
  }
  if (h.kind === 'plaza') {
    // The tree in a stone ring, a bench before it, machines and a water basin at the side.
    set(h.d / 2);
    gb.surf = SURF.DRYSTONE;
    gb.cylinder(0, 0, 1.9, -0.2, 0.42, 0x8e8a80, 0, 0x8e8a80, 12);
    gb.surf = winter ? SURF.SNOW : SURF.GRAIN;
    gb.cylinder(0, 0, 1.6, 0.4, 0.5, winter ? SNOW : mul(k.b.grassColor, 0.85), 0, winter ? SNOW : mul(k.b.grassColor, 0.9), 12);
    gb.surf = SURF.TIMBER;
    gb.box(0, 0.45, 2.7, 2, 0.08, 0.45, 0x8a6a48);
    for (const g of [-1, 1]) gb.box(g * 0.8, 0.2, 2.7, 0.1, 0.45, 0.4, 0x5a4230);
    stoneLantern(gb, win, -2.6, 0, 1.6, night, 1.1);
    set(h.d - 1.1, 0);
    vendingMachine(k, 0.6, 0, 0xd83a30);
    vendingMachine(k, -0.6, 0, 0x2a6ac0);
    return;
  }
  // The car park: a low wall behind the bays, the machine and its yellow sign by the way in.
  set(h.d - 0.3);
  gb.surf = SURF.CONCRETE;
  gb.box(0, 0.35, 0, h.hw * 2, 1.1, 0.24, 0xa8a49a);
  set(3, -h.hw + 0.7);
  gb.surf = SURF.METAL;
  gb.box(0, 0.75, 0, 0.6, 1.5, 0.5, 0xe8e4da);
  win.surf = SURF.GLASS;
  win.box(0, 1.15, 0.27, 0.4, 0.3, 0.03, night ? 0xbfe0ff : 0x3a4a58);
  gb.surf = SURF.STEEL;
  gb.cylinder(0, -0.6, 0.07, 0, 3.4, 0x8a8e92, 0, 0, 6);
  win.surf = SURF.GLASS;
  win.box(0, 3.3, -0.6, 1.1, 1.1, 0.16, night ? 0xffd830 : 0xf0c020);
  gb.surf = SURF.PLASTER;
  gb.box(-0.16, 3.3, -0.5, 0.13, 0.7, 0.04, 0x20242a);
  gb.box(0.06, 3.58, -0.5, 0.44, 0.13, 0.04, 0x20242a);
  gb.box(0.22, 3.43, -0.5, 0.13, 0.34, 0.04, 0x20242a);
  gb.box(0.06, 3.27, -0.5, 0.44, 0.13, 0.04, 0x20242a);
}
