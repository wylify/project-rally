// Guests in yukata strolling through the onsen street: alone or in pairs, on
// the far walk, on the footbridges and before the inns; a short coat (hanten)
// over the yukata in winter, paper umbrellas in rain and snow, more of them
// toward the evening. Simple figures like the stage's spectators and, like
// them, nothing a car can hit; one mesh per stretch, whose vertices move as
// they stroll and step out of the car's way (peopleAside.ts). Only where the
// ground is even, off the road, clear of the creek and of the things laid out
// (nipponStreet.ts says what is taken).

import * as THREE from 'three';
import { surfaceAtlas } from './atlas';
import { people, type GroupSpec, type PeopleWorld } from './peopleAside';
import { drawRange, keepForPeople } from './peopleDraw';
import { retroMaterial } from './retro';

import { SURF } from './atlas';
import type { Biome } from './biomes';
import { mul } from './nipponHouses';
import { stream } from './noise';
import { evening } from './onsenGlow';
import { deepSnow, SNOW_EDGE } from './onsenHouses';
import { settings } from './settings';
import { GB } from './structures';

const PEOPLE_SALT = 0x19c5e4b7;

type V3 = [number, number, number];
const CLOTH = [0x2f4274, 0xe8e2d4, 0xb84a58, 0x46688e, 0xdc98a4, 0x5e4470, 0xc89a4a, 0x356050, 0xd8ccd0, 0x3a4456];
const SASH = [0xb83a2e, 0xd8b048, 0x2a2a34, 0xd88498, 0x3a5a7a];
const COAT = [0x24344e, 0x5a2430, 0x3a3630, 0x2e4a40];
const PAPER = [0xc03a30, 0xe4d6b4, 0x5a3a6a, 0x2f5a78, 0xd8a040];
const SKIN = [0xe0b492, 0xd8a888, 0xc89878];
const HAIR = [0x1e1a18, 0x2a201a, 0x6a6460];

/** How many of the places for guests are taken: by the hour and the weather. */
export function crowd(b: Biome): number {
  const n = 0.45 + 0.45 * Math.min(1, evening(b) * 1.4) - (b.precip === 'rain' ? 0.2 : 0);
  return settings.graphics === 'high' ? n : settings.graphics === 'low' ? n * 0.5 : n * 0.2;
}

let mat: THREE.Material | null = null;

/** The guests of one stretch of street. */
export class Guests {
  private gb = new GB();
  readonly made: { start: number; count: number; spec: Omit<GroupSpec, 'draw' | 'owner'> }[] = [];

  /** One or two guests at (x, z) walking toward `yaw`; `ground` the floor under them. */
  add(b: Biome, x: number, z: number, yaw: number, ground: (x: number, z: number) => number, seed: number, deck?: GroupSpec['deck']): void {
    const gb = this.gb;
    const start = gb.pos.length / 3;
    const members: { x: number; z: number }[] = [];
    const r = stream(seed, PEOPLE_SALT);
    const pair = r() < 0.6;
    const under = !!b.precip && r() < 0.85;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    if (!pair) {
      guest(gb, b, x, ground(x, z), z, yaw, r, under);
      members.push({ x, z });
    } else
      for (const e of [-1, 1]) {
        const d = 0.31 * e;
        const f = (r() - 0.5) * 0.2;
        const px = x + d * c + f * s;
        const pz = z - d * s + f * c;
        // (They lean a little to one another; one umbrella for both.)
        guest(gb, b, px, ground(px, pz), pz, yaw - e * (0.1 + r() * 0.25), r, under && e > 0, e > 0 ? -0.24 : 0);
        members.push({ x: px, z: pz });
      }
    const stroll = !deck && (seed >>> 3) % 5 < 2;
    this.made.push({ start, count: gb.pos.length / 3 - start, spec: { members, ground, yaw, guest: true, stroll, deck } });
  }

  /** Puts them in the stretch's group and hands them to the ones who step aside. */
  finish(group: THREE.Group, world: PeopleWorld): void {
    const geo = this.gb.geometry();
    if (!geo) return;
    keepForPeople(geo);
    mat ??= retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas() });
    group.add(new THREE.Mesh(geo, mat));
    for (const m of this.made) {
      const n = m.spec.members.length;
      const cx = m.spec.members.reduce((t, p) => t + p.x, 0) / n;
      const cz = m.spec.members.reduce((t, p) => t + p.z, 0) / n;
      people.add({ ...m.spec, owner: group, draw: drawRange(geo, m.start, m.count, cx, cz) }, world);
    }
  }
}

function guest(gb: GB, b: Biome, x: number, y: number, z: number, yaw: number, r: () => number, umbrella: boolean, shift = 0): void {
  const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const k = 0.93 + r() * 0.13;
  const cloth = pick(CLOTH);
  const winter = deepSnow(b);
  const coat = winter ? pick(COAT) : 0;
  const skin = pick(SKIN);
  const hair = pick(HAIR);
  const step = 0.1 + r() * 0.08;
  gb.at(x, y, z, yaw);
  // A four-sided tapering piece from y0 to y1; `lean` moves its foot forward.
  const taper = (y0: number, y1: number, w0: number, d0: number, w1: number, d1: number, hex: number, cx = 0, z0 = 0, z1 = 0) => {
    const ring = (yy: number, w: number, d: number, zz: number): V3[] => [
      [(cx - w / 2) * k, yy * k, (zz - d / 2) * k],
      [(cx + w / 2) * k, yy * k, (zz - d / 2) * k],
      [(cx + w / 2) * k, yy * k, (zz + d / 2) * k],
      [(cx - w / 2) * k, yy * k, (zz + d / 2) * k],
    ];
    const A = ring(y0, w0, d0, z0);
    const B = ring(y1, w1, d1, z1);
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      gb.quad(A[n], A[i], B[i], B[n], hex, i % 2 ? 0.9 : 1);
    }
  };
  gb.surf = SURF.PLASTER;
  // Feet on wooden clogs, one before the other; the robe to the ankles, the sash, the shoulders.
  for (const e of [-1, 1]) gb.box(e * 0.09 * k, 0.05 * k, e * step * k, 0.1 * k, 0.1 * k, 0.24 * k, 0x3a2a20);
  taper(0.12, 0.98, 0.36, 0.34, 0.36, 0.25, cloth, 0, 0.02, 0);
  taper(0.96, 1.12, 0.38, 0.27, 0.38, 0.27, pick(SASH));
  taper(1.1, 1.46, 0.36, 0.25, 0.44, 0.24, mul(cloth, 1.05));
  gb.quad([-0.22 * k, 1.46 * k, 0.12 * k], [0.22 * k, 1.46 * k, 0.12 * k], [0.22 * k, 1.46 * k, -0.12 * k], [-0.22 * k, 1.46 * k, -0.12 * k], cloth);
  if (winter) taper(0.78, 1.48, 0.52, 0.37, 0.48, 0.28, coat);
  // Wide sleeves; the hand with the umbrella is raised.
  const sleeve = winter ? coat : mul(cloth, 0.95);
  for (const e of [-1, 1]) {
    if (umbrella && e < 0) taper(1.05, 1.44, 0.15, 0.2, 0.13, 0.18, sleeve, -0.27, 0.16, 0);
    else taper(0.82, 1.44, 0.17, 0.26, 0.13, 0.18, sleeve, e * 0.28, e * step * 0.5, 0);
  }
  gb.box(0, 1.6 * k, 0.01, 0.2 * k, 0.24 * k, 0.21 * k, skin);
  gb.box(0, 1.7 * k, -0.02 * k, 0.24 * k, 0.12 * k, 0.24 * k, hair);
  if (r() < 0.5) gb.box(0, 1.78 * k, -0.08 * k, 0.12 * k, 0.12 * k, 0.12 * k, hair);
  if (umbrella) {
    // A paper umbrella: eight ribs, the top white in snow.
    const paper = pick(PAPER);
    const cx = -0.16 + shift;
    const top = 2.18 * k;
    gb.surf = SURF.TIMBER;
    gb.box(-0.2, 1.62 * k, 0.16, 0.03, 1.1 * k, 0.03, 0x6a5030);
    gb.surf = SURF.PLASTER;
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = ((i + 1) / n) * Math.PI * 2;
      const R = 0.66;
      const A: V3 = [cx + Math.sin(a) * R, top - 0.26, 0.08 + Math.cos(a) * R];
      const C: V3 = [cx + Math.sin(c) * R, top - 0.26, 0.08 + Math.cos(c) * R];
      gb.tri(A, C, [cx, top, 0.08], b.precip === 'snow' && i % 3 ? SNOW_EDGE : paper, i % 2 ? 0.9 : 1);
    }
  }
  gb.at(0, 0, 0, 0);
}
