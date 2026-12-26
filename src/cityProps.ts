// What stands in the megacity's streets (cityKit.ts plans it): closures at the
// side streets, lamps, utility poles and wires, crossings, and small things on
// the pavements that the car can knock over. Everything but the small things
// stands on or behind the wall line the car cannot pass.

import { SURF } from './atlas';
import { BOARD, boardRect } from './cityArt';
import { leaning } from './cityCars';
import { at, drum, slopeAt, type Frame, type Sink } from './cityHouses';
import type { CityKit, CityLamp, Closure, SmallKind, SmallThing } from './cityKit';
import { registerKnockKind } from './knock';
import { glowCard, streak } from './onsenGlow';
import type { Stage } from './stage';
import type { GB } from './structures';

type V3 = [number, number, number];

registerKnockKind('cityCone', { r: 0.24, h: 0.72, mass: 3, fling: 1.25, boom: 0.6 });
registerKnockKind('cityCrates', { r: 0.42, h: 0.95, mass: 18, fling: 0.9 });
registerKnockKind('cityAboard', { r: 0.3, h: 1, mass: 7, fling: 1.15 });
registerKnockKind('cityPlant', { r: 0.3, h: 1.1, mass: 14, fling: 0.9 });
registerKnockKind('cityBags', { r: 0.4, h: 0.6, mass: 9, fling: 1 });
registerKnockKind('cityStools', { r: 0.42, h: 0.8, mass: 8, fling: 1.15 });
export const SMALL_KNOCK: Record<SmallKind, string> = { cone: 'cityCone', crates: 'cityCrates', aboard: 'cityAboard', plant: 'cityPlant', bags: 'cityBags', stools: 'cityStools' };

const STEEL = 0x5a6064;

/** A run of fence between two points of the wall line, drawn by `part` along local x from -l/2 to l/2, back at -z. */
function along(gb: GB, a: V3, b: V3, part: (l: number) => void): void {
  const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
  const l = Math.hypot(dx, dz) || 1;
  const k = (b[1] - a[1]) / (l * l);
  leaning([gb], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.atan2(-dz, dx), dx * k, dz * k, () => part(l));
}

export function drawClosure(k: Sink, stage: Stage, c: Closure): void {
  const edge = stage.city?.front?.[c.side < 0 ? 0 : 1] ?? (c.side < 0 ? stage.walls!.left : stage.walls!.right);
  const g = k.gb;
  const deck = !!stage.express?.on((c.a + c.b) >> 1);
  const p = (i: number): V3 => {
    const x = stage.xs[i] - stage.dzs[i] * c.side * (edge[i] + 0.2);
    const z = stage.zs[i] + stage.dxs[i] * c.side * (edge[i] + 0.2);
    return [x, deck ? stage.ys[i] : k.ground(x, z), z];
  };
  // Behind the line: local +z points out when the run goes with the road on side +1... so step the way that does.
  let n = 0;
  for (let i = c.a; i < c.b; n++) {
    const j = Math.min(c.b, i + 2);
    const [a, b] = [p(i), p(j)];
    i = j;
    if (c.district === 'old' || c.district === 'upper') {
      // Low, of dark wood between stone posts.
      along(g, a, b, (l) => {
        g.surf = SURF.STONE;
        g.box(-l / 2, 0.4, 0, 0.2, 1.3, 0.2, 0x8e887c);
        g.surf = SURF.TIMBER;
        for (const y of [0.4, 0.78]) g.box(0, y, 0, l, 0.1, 0.08, 0x4a3426);
        for (let u = -l / 2 + 0.3; u < l / 2 - 0.1; u += 0.34) g.box(u, 0.5, 0, 0.07, 0.86, 0.06, 0x3a2a20);
      });
    } else if (c.at !== 'mouth') {
      // Plain rails, as along any kerb: silver in one city, white in the other.
      const hex = k.city === 'hongkong' ? 0xa8b0b0 : 0xe4e4de;
      along(g, a, b, (l) => {
        g.surf = SURF.STEEL;
        for (const y of [0.45, 1.02]) g.box(0, y, 0, l + 0.04, 0.07, 0.07, hex);
        g.box(-l / 2, 0.35, 0, 0.08, 1.4, 0.08, hex);
        if (k.city === 'hongkong') for (let u = -l / 2 + 0.33; u < l / 2 - 0.1; u += 0.33) g.box(u, 0.7, 0, 0.035, 0.6, 0.035, hex);
        else g.box(0, 0.74, 0, l, 0.2, 0.03, hex);
        g.surf = SURF.CONCRETE;
        g.box(0, 0, 0, l + 0.04, 0.3, 0.3, 0x9a968e);
      });
    } else if (c.look === 0) {
      // Plastic barriers, red and white by turns.
      along(g, a, b, (l) => {
        g.surf = SURF.PLASTER;
        const hex = n % 2 ? 0xeceae2 : 0xd0402a;
        g.box(0, 0.1, 0, l - 0.05, 0.5, 0.5, hex);
        g.box(0, 0.65, 0, l - 0.05, 0.7, 0.26, hex);
        g.glow = true;
        g.box(0, 0.78, 0, l * 0.6, 0.12, 0.28, n % 2 ? 0xd0402a : 0xf4f2ea);
        g.glow = false;
      });
    } else if (c.look === 1) {
      // Concrete blocks with a striped rail on them.
      along(g, a, b, (l) => {
        g.surf = SURF.CONCRETE;
        g.box(0, 0.05, 0, l - 0.04, 0.6, 0.56, 0xa8a49c);
        g.box(0, 0.55, 0, l - 0.04, 0.5, 0.24, 0xb0aca4);
        g.surf = SURF.PLASTER;
        g.glow = true;
        for (let s = 0; s < 4; s++) g.box(-l / 2 + ((s + 0.5) * l) / 4, 0.98, 0, l / 4, 0.18, 0.08, s % 2 ? 0x24262a : 0xf0b820);
        g.glow = false;
      });
    } else {
      // Site hoarding, waist high, striped on top.
      along(g, a, b, (l) => {
        g.surf = SURF.METAL;
        g.box(0, 0.4, 0, l, 1.2, 0.07, n % 2 ? 0xe8b428 : 0xe8e4d8);
        g.surf = SURF.STEEL;
        g.box(0, 1.04, 0, l + 0.03, 0.08, 0.1, STEEL);
        g.box(-l / 2, 0.4, 0, 0.1, 1.3, 0.12, STEEL);
      });
    }
  }
  if (c.at !== 'mouth' || deck || c.district === 'old') return;
  // The notice, just behind it, facing the road.
  const f: Frame = { x: c.x + c.nx * 0.75, z: c.z + c.nz * 0.75, nx: -c.nx, nz: -c.nz };
  const y = k.ground(f.x, f.z);
  const w = Math.min(1.5, c.half * 0.5);
  g.at(f.x, y, f.z, Math.atan2(f.nx, f.nz));
  g.surf = SURF.STEEL;
  for (const s of [-1, 1]) g.box(s * w * 0.8, 1.1, -0.06, 0.08, 2.5, 0.08, STEEL);
  g.box(0, 1.35 + w / 2, -0.02, w * 2 + 0.1, w + 0.1, 0.05, 0x8a8e90);
  k.art.quad([at(f, -w, y + 1.35, 0.02), at(f, w, y + 1.35, 0.02), at(f, w, y + 1.35 + w, 0.02), at(f, -w, y + 1.35 + w, 0.02)], [f.nx, 0, f.nz], boardRect(BOARD.CLOSED), 0xffffff);
}

export function drawLamp(k: Sink, win: GB, l: CityLamp, lit: boolean, groundY: (x: number, z: number) => number): void {
  const g = k.gb;
  g.at(l.x, l.y, l.z, Math.atan2(l.dx, l.dz));
  g.surf = SURF.STEEL;
  const hex = k.city === 'hongkong' ? 0x8a9294 : 0x5a6a64;
  if (!l.wall) {
    g.box(0, 0.35, 0, 0.26, 0.9, 0.26, hex);
    g.box(0, l.h / 2 - 0.3, 0, 0.13, l.h + 0.6, 0.13, hex);
  } else g.box(0, l.h - 0.1, 0.02, 0.16, 0.6, 0.12, hex);
  g.box(0, l.h, l.arm / 2, 0.08, 0.08, l.arm, hex);
  g.box(0, l.h + 0.02, l.arm + 0.1, 0.3, 0.12, 0.86, hex);
  const warm = k.city === 'tokyo' ? 0xffe0b0 : 0xffb860;
  win.at(l.x, l.y, l.z, Math.atan2(l.dx, l.dz));
  win.surf = SURF.GLASS;
  win.box(0, l.h - 0.07, l.arm + 0.1, 0.24, 0.07, 0.74, lit ? warm : 0xd0d0cc);
  const [cx, cz] = [l.x + l.dx * (l.arm + 0.1), l.z + l.dz * (l.arm + 0.1)];
  const R = l.wall ? 4 : 5.5;
  // (Tokyo's lamps light the street from side to side; their pools meet.)
  if (k.neon) lightOn(k, cx, cz, 10.5, 0xffb468, 0.3, groundY);
  else lightOn(k, cx, cz, R, warm, l.wall ? 0.3 : 0.4, groundY);
}

/** A lamp's pool on whatever slope lies under it, and its image if that is wet. */
export function lightOn(k: Pick<Sink, 'wet'>, x: number, z: number, R: number, hex: number, a: number, groundY: (x: number, z: number) => number, lift = 0.05): void {
  const c = (sx: number, sz: number): V3 => [x + sx * R, groundY(x + sx * R, z + sz * R) + lift, z + sz * R];
  glowCard([c(-1, 1), c(1, 1), c(1, -1), c(-1, -1)], hex, a);
  if (k.wet > 0.15) streak(x, groundY(x, z) + lift, z, 0.55, 14, hex, 0.55 * k.wet, slopeAt(groundY, x, z));
}

export function drawPole(k: Sink, kit: CityKit, i: number): void {
  const p = kit.poles[i];
  const g = k.gb;
  const rot = Math.atan2(p.dx, p.dz);
  g.at(p.x, p.y, p.z, rot);
  g.surf = SURF.CONCRETE;
  drum(g, 0, 0, 0.15, -0.5, p.h, 0xa09c94, 6, 0, 0xa09c94);
  g.surf = SURF.STEEL;
  for (const y of [p.h - 0.5, p.h - 1.3]) g.box(0, y, 0, 1.5, 0.08, 0.08, STEEL);
  if (i % 2) {
    drum(g, 0.42, 0, 0.24, p.h - 2.9, p.h - 2, 0x8a9294, 7, 0, 0x8a9294);
    g.box(0.2, p.h - 2.4, 0, 0.3, 0.08, 0.1, STEEL);
  }
  if (p.next < 0) return;
  const q = kit.poles[p.next];
  for (const [o, h, sag] of [[-0.68, 0.42, 0.5], [0.68, 0.42, 0.55], [-0.5, 1.22, 0.7], [0.5, 1.22, 0.62], [0.05, 2.6, 0.9]]) {
    const P = (t: number): V3 => [p.x + p.dz * o + (q.x + q.dz * o - p.x - p.dz * o) * t, p.y + p.h - h + (q.y + q.h - p.y - p.h) * t - sag * 4 * t * (1 - t), p.z - p.dx * o + (q.z - q.dx * o - p.z + p.dx * o) * t];
    for (let s = 0; s < 4; s++) {
      const [a, b] = [P(s / 4), P((s + 1) / 4)];
      const t = h > 2 ? 0.035 : 0.018;
      const up: [V3, V3, V3, V3] = [[a[0], a[1] - t, a[2]], [b[0], b[1] - t, b[2]], [b[0], b[1] + t, b[2]], [a[0], a[1] + t, a[2]]];
      g.quadW(...up, 0x1c1e22);
      g.quadW(up[1], up[0], up[3], up[2], 0x1c1e22);
      const flat: [V3, V3, V3, V3] = [[a[0] - p.dz * t, a[1], a[2] + p.dx * t], [a[0] + p.dz * t, a[1], a[2] - p.dx * t], [b[0] + p.dz * t, b[1], b[2] - p.dx * t], [b[0] - p.dz * t, b[1], b[2] + p.dx * t]];
      g.quadW(flat[3], flat[2], flat[1], flat[0], 0x1c1e22);
    }
  }
}

/** One small thing at the builder's pose; what it stands for is in cityKit.ts. */
export function drawSmall(g: GB, t: SmallThing, seed: number): void {
  g.at(t.x, t.y + 0.03, t.z, t.rot);
  const q = (seed * 0.6180339) % 1;
  switch (t.kind) {
    case 'cone':
      g.surf = SURF.GRAIN;
      g.box(0, 0.03, 0, 0.4, 0.06, 0.4, 0x2a2a2c);
      g.surf = SURF.PLASTER;
      drum(g, 0, 0, 0.15, 0.06, 0.07, 0xe0501e, 8, 0.63, 0xe0501e);
      break;
    case 'crates': {
      const cols = [0x2a6ab0, 0xd8a82a, 0xc8402c, 0x3a8a5a];
      g.surf = SURF.BOARDS;
      g.box(0, 0.16, 0, 0.62, 0.3, 0.44, cols[Math.floor(q * 4)]);
      g.box(0.03, 0.48, 0.01, 0.62, 0.3, 0.44, cols[Math.floor(q * 9) % 4]);
      if (q > 0.5) g.box(-0.02, 0.8, 0, 0.6, 0.28, 0.42, 0xb89868);
      break;
    }
    case 'aboard':
      g.surf = SURF.PLASTER;
      for (const s of [1, -1]) g.quad([-0.28 * s, 0, 0.24 * s], [0.28 * s, 0, 0.24 * s], [0.28 * s, 0.95, 0.03 * s], [-0.28 * s, 0.95, 0.03 * s], [0xf0c030, 0xd8402a, 0xf0ece0, 0x2a5a8a][Math.floor(q * 4)]);
      for (const s of [1, -1]) g.quad([-0.2 * s, 0.3, 0.195 * s], [0.2 * s, 0.3, 0.195 * s], [0.2 * s, 0.8, 0.085 * s], [-0.2 * s, 0.8, 0.085 * s], q > 0.5 ? 0xf8f4e8 : 0x2c2c30);
      g.quad([0.28, 0, 0.24], [0.28, 0, -0.24], [0.28, 0.95, -0.03], [0.28, 0.95, 0.03], 0x3a3a3c);
      g.quad([-0.28, 0, -0.24], [-0.28, 0, 0.24], [-0.28, 0.95, 0.03], [-0.28, 0.95, -0.03], 0x3a3a3c);
      break;
    case 'plant':
      g.surf = SURF.PLASTER;
      drum(g, 0, 0, 0.2, 0, 0.36, 0xa05a3a, 8, 0, 0x3a2c20);
      g.surf = SURF.GRAIN;
      drum(g, 0, 0, 0.3, 0.42, 0.62, 0x4a8038, 7, 0.5, 0x5a9244);
      drum(g, 0.08, 0.05, 0.2, 0.3, 0.45, 0x3c6c30, 6, 0.2, 0x3c6c30);
      break;
    case 'bags':
      g.surf = SURF.GRAIN;
      drum(g, -0.16, 0, 0.24, 0, 0.26, 0x26282c, 7, 0.24, 0x26282c);
      drum(g, 0.2, 0.08, 0.2, 0, 0.2, q > 0.5 ? 0x2c4a6a : 0x303236, 7, 0.22, 0x303236);
      break;
    default: // A folding table and stools.
      g.surf = SURF.PLASTER;
      drum(g, 0, 0, 0.36, 0.7, 0.75, 0xd8d4c8, 9, 0, 0xe0dcd0);
      g.surf = SURF.STEEL;
      g.box(0, 0.35, 0, 0.07, 0.7, 0.07, STEEL);
      g.surf = SURF.PLASTER;
      for (const s of [-1, 1]) drum(g, s * 0.42, 0.05, 0.14, 0, 0.42, q > 0.5 ? 0xc8382a : 0x2a7a9a, 7, 0, q > 0.5 ? 0xd84a3a : 0x3a8aaa);
  }
}
