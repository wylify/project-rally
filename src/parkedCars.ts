// The parked cars of the era-2 towns: original low-poly models (no real makes),
// drawn into the town kit's merged meshes (paint and glass into `gb`, lamps into
// the unlit `win`, so they glow at night), so they cost no draw calls of their
// own. Every model stays inside the CAR_W x CAR_L footprint the colliders and
// the placement test use (townKit.ts). Front is +z.

import { SURF } from './atlas';
import type { Family } from './biomes';
import { stream } from './noise';
import type { GB } from './structures';

const MODEL_SALT = 0x5d3c8b17;

export type CarModel = 'keiWagon' | 'keiVan' | 'keiTruck' | 'hatch' | 'minivan' | 'taxi' | 'delivery' | 'pickup';

const JAPAN: [CarModel, number][] = [['keiWagon', 24], ['keiVan', 12], ['keiTruck', 12], ['hatch', 22], ['minivan', 16], ['taxi', 7], ['delivery', 7]];
const INDUSTRY: [CarModel, number][] = [['delivery', 24], ['pickup', 26], ['keiTruck', 18], ['keiVan', 14], ['hatch', 18]];

// White, pearl, silver, black, grey, pale blue, pale pink, mint, cream.
const SOFT = [0xeeeeea, 0xeeeeea, 0xe4e0d4, 0xb8bcc2, 0xb8bcc2, 0x26282c, 0x6e747a, 0x9fc4dc, 0xe4b8bc, 0xb4d8c4, 0xe8dcb0];
const WORK = [0xe6e6e0, 0xe6e6e0, 0xaeb2b6, 0x6a6e72, 0x4a6488, 0x8e3c30, 0xb89a3a];

const GLASS = 0x1c2630;
const BUMPER = 0x2c2e32;
const HEAD = [0xd8dcd8, 0xfff2c8];
const TAIL = [0xa82820, 0xff3a2a];

export interface CarPick {
  model: CarModel;
  paint: number;
}

/** What stands at (x, z): the same model and colour whenever the stretch is built. */
export function pickCar(x: number, z: number, fam: Family): CarPick {
  const r = stream((Math.round(x * 7) * 73856093) ^ (Math.round(z * 7) * 19349663), MODEL_SALT);
  const list = fam === 'japan' ? JAPAN : INDUSTRY;
  let v = r() * list.reduce((a, [, w]) => a + w, 0);
  let model = list[0][0];
  for (const [m, w] of list) {
    model = m;
    v -= w;
    if (v < 0) break;
  }
  const cols = fam === 'japan' ? SOFT : WORK;
  let paint = cols[Math.floor(r() * cols.length)];
  if (model === 'taxi') paint = [0x1e2024, 0x1f4a36, 0xe0b028][Math.floor(r() * 3)];
  if (model === 'delivery' && fam === 'japan') paint = 0xeeeeea;
  if (model === 'keiTruck') paint = r() < 0.75 ? 0xeeeeea : 0xb8bcc2;
  return { model, paint };
}

/** A side profile run across the car: at `y0` it spans za..zb, at `y1` zc..zd, with its own half widths. */
function shell(g: GB, y0: number, y1: number, za: number, zb: number, zc: number, zd: number, w0: number, w1: number, hex: number): void {
  g.quad([-w0, y0, zb], [w0, y0, zb], [w1, y1, zd], [-w1, y1, zd], hex); // front
  g.quad([w0, y0, za], [-w0, y0, za], [-w1, y1, zc], [w1, y1, zc], hex, 0.92); // back
  g.quad([-w0, y0, za], [-w0, y0, zb], [-w1, y1, zd], [-w1, y1, zc], hex, 0.95); // left
  g.quad([w0, y0, zb], [w0, y0, za], [w1, y1, zc], [w1, y1, zd], hex, 0.95); // right
  g.quad([-w1, y1, zd], [w1, y1, zd], [w1, y1, zc], [-w1, y1, zc], hex); // top
}

/** The glasshouse: dark panes all round, the roof in paint, pillars at `pillars` (z). */
function cabin(g: GB, y0: number, y1: number, za: number, zb: number, zc: number, zd: number, w: number, paint: number, pillars: number[]): void {
  g.surf = SURF.GLASS;
  shell(g, y0, y1, za, zb, zc, zd, w, w - 0.07, GLASS);
  g.surf = SURF.PLASTER;
  g.box(0, y1 + 0.045, (zc + zd) / 2, (w - 0.05) * 2, 0.11, zd - zc + 0.08, paint);
  const m = (y0 + y1) / 2;
  for (const s of [-1, 1]) {
    for (const z of pillars) g.box(s * (w - 0.035), m, z, 0.045, y1 - y0, 0.09, paint);
    // Corner posts follow the slope of the screens.
    shell2(g, s * (w - 0.02), y0, y1, za, zc, paint);
    shell2(g, s * (w - 0.02), y0, y1, zb - 0.08, zd - 0.08, paint);
  }
}

/** A thin sloped post at side x, from (y0, z0..z0+0.08) to (y1, z1..z1+0.08). */
function shell2(g: GB, x: number, y0: number, y1: number, z0: number, z1: number, hex: number): void {
  const x1 = x - Math.sign(x) * 0.07;
  const o = Math.sign(x) * 0.01;
  const a: [number, number, number] = [x + o, y0, z0];
  const b: [number, number, number] = [x + o, y0, z0 + 0.08];
  const c: [number, number, number] = [x1 + o, y1, z1 + 0.08];
  const d: [number, number, number] = [x1 + o, y1, z1];
  if (x > 0) g.quad(b, a, d, c, hex);
  else g.quad(a, b, c, d, hex);
}

function wheels(g: GB, half: number, zf: number, zr: number, r: number): void {
  for (const sx of [-1, 1])
    for (const z of [zf, zr]) {
      const x = sx * (half - 0.08);
      g.surf = SURF.GRAIN;
      // A hexagon-ish tyre from three boxes, and a hub cap.
      g.box(x, r, z, 0.22, r * 2, r * 1.1, 0x141416);
      g.box(x, r, z, 0.215, r * 1.1, r * 2, 0x141416);
      g.box(x, r, z, 0.21, r * 1.6, r * 1.6, 0x18181a);
      g.surf = SURF.PLASTER;
      g.box(x + sx * 0.115, r, z, 0.02, r, r, 0xb8bcc0);
    }
}

/** Lamps, bumpers, plates and mirrors, common to all. `zf`/`zr`: the two ends. */
function trim(g: GB, win: GB, night: boolean, half: number, zf: number, zr: number, ly: number, plate: number, mirrorZ: number, mirrorY: number): void {
  const n = night ? 1 : 0;
  g.surf = SURF.PLASTER;
  g.box(0, 0.4, zf - 0.04, half * 2 + 0.04, 0.2, 0.14, BUMPER);
  g.box(0, 0.4, zr + 0.04, half * 2 + 0.04, 0.2, 0.14, BUMPER);
  for (const s of [-1, 1]) g.box(s * (half + 0.07), mirrorY, mirrorZ, 0.14, 0.14, 0.08, BUMPER);
  g.box(0, ly - 0.02, zf + 0.012, half * 0.7, 0.14, 0.02, BUMPER); // grille
  // Number plates: white on private cars, yellow on kei, green on taxis and vans for hire.
  g.surf = SURF.PLASTER;
  for (const z of [zf + 0.04, zr - 0.04]) {
    g.box(0, 0.44, z, 0.36, 0.17, 0.015, plate);
    g.box(0, 0.44, z + Math.sign(z) * 0.012, 0.22, 0.05, 0.004, plate === 0x2a6a4a ? 0xe8e8e8 : 0x2a3438);
  }
  win.surf = SURF.GLASS;
  for (const s of [-1, 1]) {
    win.box(s * (half - 0.2), ly, zf + 0.015, 0.24, 0.14, 0.03, HEAD[n]);
    win.box(s * (half - 0.13), ly + 0.04, zr - 0.015, 0.14, 0.24, 0.03, TAIL[n]);
  }
}

/** One car at the builders' current pose (`at` set by the caller: origin on the ground, front +z). */
export function drawCar(g: GB, win: GB, night: boolean, c: CarPick): void {
  const p = c.paint;
  const kei = c.model === 'keiWagon' || c.model === 'keiVan' || c.model === 'keiTruck';
  const plate = kei ? 0xe8c430 : c.model === 'taxi' || c.model === 'delivery' ? 0x2a6a4a : 0xf0f0ec;
  g.surf = SURF.PLASTER;
  switch (c.model) {
    case 'keiWagon': {
      // Tall and boxy, a stub of a bonnet.
      shell(g, 0.3, 0.95, -1.75, 1.75, -1.75, 1.72, 0.74, 0.74, p);
      g.box(0, 0.94, 1.45, 1.46, 0.08, 0.55, p);
      cabin(g, 0.97, 1.68, -1.73, 1.2, -1.68, 0.85, 0.73, p, [-0.95, 0.05]);
      wheels(g, 0.76, 1.22, -1.2, 0.29);
      trim(g, win, night, 0.74, 1.77, -1.77, 0.76, plate, 1.05, 1.06);
      break;
    }
    case 'keiVan': {
      // A one-box: the screen rises almost from the nose.
      shell(g, 0.32, 1.0, -1.75, 1.75, -1.75, 1.72, 0.74, 0.74, p);
      cabin(g, 1.02, 1.83, -1.74, 1.68, -1.71, 1.32, 0.73, p, [-1.05, -0.1, 0.75]);
      g.surf = SURF.PLASTER;
      for (const s of [-1, 1]) g.box(s * 0.75, 0.82, -0.45, 0.02, 0.05, 1.4, 0x4a4c50); // the sliding door's rail
      wheels(g, 0.76, 1.25, -1.2, 0.29);
      trim(g, win, night, 0.74, 1.77, -1.77, 0.76, plate, 1.45, 1.12);
      break;
    }
    case 'keiTruck': {
      // A flat cab over the front wheels, an open bed behind.
      shell(g, 0.34, 0.95, 0.45, 1.75, 0.45, 1.72, 0.74, 0.74, p);
      cabin(g, 0.97, 1.74, 0.5, 1.68, 0.52, 1.45, 0.73, p, [0.62]);
      g.surf = SURF.PLASTER;
      g.box(0, 0.5, -0.7, 1.3, 0.14, 2.2, 0x3a3c40);
      g.box(0, 0.68, -0.68, 1.5, 0.1, 2.18, 0x8a8e92); // the bed
      for (const s of [-1, 1]) g.box(s * 0.73, 0.88, -0.68, 0.05, 0.32, 2.18, p);
      g.box(0, 0.88, -1.76, 1.5, 0.32, 0.05, p);
      g.box(0, 1.0, 0.36, 1.46, 0.56, 0.05, 0x6a6e72); // guard frame behind the cab
      wheels(g, 0.76, 1.25, -1.15, 0.29);
      trim(g, win, night, 0.74, 1.77, -1.78, 0.72, plate, 1.5, 1.1);
      break;
    }
    case 'hatch':
    case 'taxi': {
      const taxi = c.model === 'taxi';
      const half = 0.84;
      shell(g, 0.3, 0.92, -1.95, 1.98, -1.95, 1.9, half, half - 0.02, p);
      if (taxi) {
        // The tall, upright body of a city cab.
        cabin(g, 0.93, 1.66, -1.75, 1.05, -1.62, 0.68, 0.81, p, [-0.95, -0.05]);
        g.surf = SURF.PLASTER;
        g.box(0, 1.79, -0.3, 0.3, 0.05, 0.2, BUMPER);
        win.surf = SURF.GLASS;
        win.box(0, 1.89, -0.3, 0.38, 0.16, 0.18, night ? 0x9affb0 : 0xe8f0d8);
        g.surf = SURF.PLASTER;
        for (const s of [-1, 1]) g.box(s * (half + 0.005), 0.72, -0.2, 0.012, 0.09, 2.2, p === 0x1e2024 ? 0xd8b038 : 0xe8e8e4);
      } else cabin(g, 0.93, 1.52, -1.92, 0.95, -1.6, 0.35, 0.8, p, [-1.1, -0.2]);
      wheels(g, 0.88, 1.3, -1.3, 0.31);
      trim(g, win, night, half, 1.99, -1.97, 0.72, plate, 0.85, 1.02);
      break;
    }
    case 'minivan': {
      const half = 0.86;
      shell(g, 0.3, 0.98, -2.0, 2.0, -2.0, 1.92, half, half - 0.02, p);
      cabin(g, 1.0, 1.76, -1.98, 1.3, -1.86, 0.6, 0.83, p, [-1.2, -0.25, 0.55]);
      g.surf = SURF.PLASTER;
      for (const s of [-1, 1]) {
        g.box(s * (half + 0.005), 0.86, -1.05, 0.015, 0.05, 1.5, 0x4a4c50);
        g.box(s * (half + 0.01), 0.82, -0.32, 0.02, 0.05, 0.18, 0xd0d4d8);
      }
      wheels(g, 0.9, 1.35, -1.35, 0.32);
      trim(g, win, night, half, 2.02, -2.02, 0.76, plate, 1.1, 1.08);
      break;
    }
    case 'delivery': {
      const half = 0.85;
      // The cab, then a tall closed box.
      shell(g, 0.34, 1.05, 0.55, 2.0, 0.55, 1.95, half - 0.04, half - 0.06, p);
      cabin(g, 1.07, 1.8, 0.62, 1.92, 0.65, 1.6, 0.79, p, [1.05]);
      g.surf = SURF.PLASTER;
      g.box(0, 0.48, -0.7, 1.4, 0.18, 2.5, 0x3a3c40);
      g.box(0, 1.34, -0.72, half * 2, 1.5, 2.5, p);
      g.surf = SURF.PLASTER;
      for (const s of [-1, 1]) {
        g.box(s * (half + 0.006), 1.2, -0.72, 0.012, 0.2, 2.5, 0x3a8a5a);
        g.box(s * (half + 0.006), 1.42, -0.72, 0.012, 0.07, 2.5, 0xe0a030);
      }
      g.box(0, 1.34, -1.976, 0.03, 1.4, 0.01, 0x8a8e92); // the rear doors' seam
      wheels(g, 0.88, 1.35, -1.25, 0.32);
      trim(g, win, night, half - 0.04, 2.01, -1.99, 0.78, plate, 1.6, 1.2);
      break;
    }
    case 'pickup': {
      const half = 0.86;
      shell(g, 0.36, 0.98, -2.02, 2.0, -2.02, 1.95, half, half - 0.02, p);
      cabin(g, 1.0, 1.7, -0.35, 1.05, -0.3, 0.6, 0.82, p, [0.3]);
      g.surf = SURF.PLASTER;
      for (const s of [-1, 1]) g.box(s * (half - 0.06), 1.1, -1.2, 0.08, 0.26, 1.62, p);
      g.box(0, 1.1, -1.98, half * 2 - 0.05, 0.26, 0.08, p);
      g.box(0, 0.995, -1.18, half * 2 - 0.2, 0.02, 1.56, 0x3a3c40);
      wheels(g, 0.9, 1.32, -1.32, 0.36);
      trim(g, win, night, half, 2.02, -2.04, 0.78, plate, 0.95, 1.1);
      break;
    }
  }
}
