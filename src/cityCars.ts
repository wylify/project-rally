// Parked vehicles of the megacities: a boxy cab and a small bus of each city's
// own, in its own colours, lofted like the towns' parked cars (parkedCars.ts),
// whose vans and pickup they stand among. No real makes, liveries or names.
// Front is +z; origin on the ground.

import { SURF } from './atlas';
import type { City } from './cityArt';
import type { CityVehicle } from './cityKit';
import { cabin, drawCar, ends, loft, lower, mk, sideDetail, thin, wheels, type Paint } from './parkedCars';
import type { GB } from './structures';

const SILL = 0x2a2c30;
const GLASS = 0x1c2630;

/** [body, roof] of the cabs: mustard with a cream roof, white with a teal one, deep blue; plum with a pale top, orange. */
const CABS: Record<City, [number, number][]> = {
  tokyo: [[0xd8a520, 0xf0e8d0], [0xe8e8e2, 0x2a8a88], [0x24407c, 0x24407c], [0xd8a520, 0xf0e8d0]],
  hongkong: [[0x7c2a52, 0xdcdcd8], [0x7c2a52, 0xdcdcd8], [0xd86a2a, 0xdcdcd8]],
};
/** [body, band and roof] of the small buses. */
const BUSES: Record<City, [number, number][]> = {
  tokyo: [[0xe8e6da, 0xd0562c], [0xe8e6da, 0x3a7a58]],
  hongkong: [[0xece4c8, 0x1f8a8a], [0xece4c8, 0xc8782a]],
};

/** Boxes and lofts drawn at (x, y, z, rot), then leant with the ground: `gx`, `gz` its rise per metre. */
export function leaning(gbs: GB[], x: number, y: number, z: number, rot: number, gx: number, gz: number, draw: () => void): void {
  const n = gbs.map((g) => g.pos.length);
  for (const g of gbs) g.at(x, y, z, rot);
  draw();
  if (!gx && !gz) return;
  gbs.forEach((g, k) => {
    for (let i = n[k]; i < g.pos.length; i += 3) g.pos[i + 1] += (g.pos[i] - x) * gx + (g.pos[i + 2] - z) * gz;
  });
}

/** `plain`: a tenth of the triangles, for those far down a side street and those on the move. */
export function drawVehicle(g: GB, win: GB, night: boolean, city: City, v: CityVehicle, plain = false): void {
  leaning([g, win], v.x, v.y + 0.01, v.z, v.rot, v.gx, v.gz, () => {
    if (plain) simple(g, win, night, city, v);
    else if (v.model === 'cab') cab(g, win, night, city, v.seed);
    else if (v.model === 'minibus') minibus(g, win, night, city, v.seed);
    else {
      const paint = [0xe8e8e2, 0xb8bcc2, 0x6a88a8, 0x8a9a7a, 0xc8b890][v.seed % 5];
      drawCar(g, win, night, { model: v.model === 'van' ? 'delivery' : v.model === 'lightVan' ? 'keiVan' : 'pickup', paint });
    }
  });
}

/** Half width, half length, height of the lower body, and of the roof; the cabin from, to, and drawn in at the top. */
const PLAIN: Record<CityVehicle['model'], [number, number, number, number, number, number, number]> = {
  cab: [0.85, 2.28, 0.92, 1.44, -1.5, 1, 0.13],
  van: [0.95, 2.45, 1.05, 2.05, -2.4, 1.75, 0.06],
  lightVan: [0.73, 1.65, 0.95, 1.85, -1.62, 1.3, 0.06],
  pickup: [0.84, 2.4, 0.95, 1.6, -0.5, 1.1, 0.1],
  minibus: [0.98, 3.2, 1.3, 2.44, -3.15, 2.9, 0.05],
};
/** Two boxes, a band of glass, wheels as dark flats, lamps: 44 triangles. */
function simple(g: GB, win: GB, night: boolean, city: City, v: CityVehicle): void {
  const [w, l, h, top, a, b, inn] = PLAIN[v.model];
  const [body, roof] = v.model === 'cab' ? CABS[city][v.seed % CABS[city].length] : v.model === 'minibus' ? BUSES[city][v.seed % BUSES[city].length] : ((p: number) => [p, p])([0xe8e8e2, 0xb8bcc2, 0x6a88a8, 0x8a9a7a, 0xc8b890][v.seed % 5]);
  const shell = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, t0: number, t1: number, side: number, ends: number, lid: number) => {
    g.quad([-x0, y0, z1], [x0, y0, z1], [x1, y1, t1], [-x1, y1, t1], ends);
    g.quad([x0, y0, z0], [-x0, y0, z0], [-x1, y1, t0], [x1, y1, t0], ends);
    g.quad([x0, y0, z1], [x0, y0, z0], [x1, y1, t0], [x1, y1, t1], side, 0.95);
    g.quad([-x0, y0, z0], [-x0, y0, z1], [-x1, y1, t1], [-x1, y1, t0], side, 0.95);
    g.quad([-x1, y1, t1], [x1, y1, t1], [x1, y1, t0], [-x1, y1, t0], lid);
  };
  g.surf = SURF.PLASTER;
  shell(w, w, 0.3, h, -l, l, -l, l, body, body, body);
  const lean = Math.min(0.5, (top - h) * 0.8);
  shell(w - 0.02, w - inn, h, top, a, b, a + (v.model === 'cab' ? 0.35 : 0.05), b - lean, GLASS, GLASS, roof);
  // (Vans are closed at the back: a panel over the glass.)
  if (v.model === 'van' || v.model === 'lightVan') for (const s of [-1, 1]) {
    const x = s * (w - inn / 2 + 0.01);
    const q: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]] = [[x, h, b - 1.2], [x, h, a], [x, top, a + 0.05], [x, top, b - 1.2]];
    if (s < 0) q.reverse();
    g.quad(...q, body, 0.95);
  }
  g.surf = SURF.GRAIN;
  for (const s of [-1, 1]) for (const z of [l * 0.62, -l * 0.62]) {
    const x = s * (w + 0.01);
    const q: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]] = [[x, 0, z + 0.31], [x, 0, z - 0.31], [x, 0.6, z - 0.31], [x, 0.6, z + 0.31]];
    if (s < 0) q.reverse();
    g.quad(...q, 0x1a1b1d);
  }
  win.surf = SURF.GLASS;
  for (const s of [-1, 1]) {
    const [x0, x1] = [s * w * 0.72 - 0.16, s * w * 0.72 + 0.16];
    win.quad([x0, 0.62, l + 0.01], [x1, 0.62, l + 0.01], [x1, 0.8, l + 0.01], [x0, 0.8, l + 0.01], night ? 0x9a9484 : 0xe4e4dc);
    win.quad([x1, 0.66, -l - 0.01], [x0, 0.66, -l - 0.01], [x0, 0.82, -l - 0.01], [x1, 0.82, -l - 0.01], night ? 0x5a1a16 : 0xa82a22);
  }
}

function cab(g: GB, win: GB, night: boolean, city: City, seed: number): void {
  const [p, top] = CABS[city][seed % CABS[city].length];
  const w = 0.85;
  // Square-cut: flat bonnet and boot at almost one height, upright screens.
  const body = lower(w, 0.3, [[-2.0, 0.9], [-1.2, 0.92], [0.9, 0.92], [1.95, 0.87]], -2.28, 2.28, 0.45, 0.06);
  loft(g, thin(body.sts), (_s, e): Paint => (e <= 1 ? [SILL, SURF.GRAIN] : [p, SURF.PLASTER]));
  cabin(g, body, [[1.0, 0], [0.55, 1.42], [-0.2, 1.44], [-0.3, 1.44], [-1.05, 1.43], [-1.15, 1.42], [-1.5, 0]], 'ggpgpg', 'gppppg', 0.72, top, 0.02);
  wheels(g, w, 0.3, [1.4, -1.38], 0.31, 8, true);
  ends(g, win, night, w, 0.3, 0.88, 0xf0f0ec, true, 2.28);
  ends(g, win, night, w, 0.3, 0.9, 0xf0f0ec, false, -2.28);
  sideDetail(g, w, 0.3, body, 0.95, [-0.22, 0.5], p);
  g.surf = SURF.STEEL;
  for (const s of [-1, 1]) g.box(s * (w + 0.008), 0.62, -0.05, 0.014, 0.05, 3.4, 0xb8bcc0);
  g.surf = SURF.PLASTER;
  g.box(0, 1.5, 0, 0.5, 0.05, 0.2, 0x3a3c40);
  win.surf = SURF.GLASS;
  win.box(0, 1.6, 0, 0.46, 0.16, 0.18, night ? (city === 'tokyo' ? 0xffc860 : 0xfff0c0) : 0xe8e4d4);
}

function minibus(g: GB, win: GB, night: boolean, city: City, seed: number): void {
  const [p, band] = BUSES[city][seed % BUSES[city].length];
  const w = 0.98;
  const shell = [mk(-3.2, 0.45, 2.2, w * 0.92, 0.12), mk(-3.1, 0.36, 2.42, w, 0.14), mk(-1.5, 0.34, 2.46, w, 0.14), mk(1.8, 0.34, 2.46, w, 0.14), mk(2.75, 0.34, 2.36, w, 0.16), mk(3.1, 0.38, 1.5, w * 0.98, 0.1), mk(3.2, 0.46, 1.25, w * 0.92, 0.08)];
  loft(g, shell, (_s, e): Paint => (e <= 1 ? [SILL, SURF.GRAIN] : e >= 3 ? [band, SURF.PLASTER] : [p, SURF.PLASTER]));
  // Windows down the sides, the screen, a band of colour under them, the door.
  g.surf = SURF.GLASS;
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) g.box(s * (w + 0.004), 1.72, -2.55 + i * 1.05, 0.02, 0.72, 0.92, GLASS);
    g.surf = SURF.PLASTER;
    g.box(s * (w + 0.004), 1.14, -0.15, 0.02, 0.24, 5.7, band);
    g.surf = SURF.GLASS;
  }
  g.box(-(w + 0.012), 1.3, 2.35, 0.02, 1.6, 0.72, GLASS);
  g.quad([-w * 0.86, 1.52, 3.12], [w * 0.86, 1.52, 3.12], [w * 0.8, 2.24, 2.83], [-w * 0.8, 2.24, 2.83], GLASS);
  g.box(0, 1.85, -3.2, w * 1.5, 0.6, 0.03, GLASS);
  // Where it goes, over the screen (a number, no name).
  win.surf = SURF.GLASS;
  win.box(0, 2.44, 2.55, 0.9, 0.2, 0.3, night ? 0xffd890 : 0xd8d4c4);
  if (night) for (const s of [-1, 1]) win.box(s * (w + 0.006), 2.02, -0.4, 0.02, 0.06, 4.4, 0xffe8b8);
  wheels(g, w, 0.34, [2.05, -2.0], 0.36, 8, true);
  ends(g, win, night, w, 0.38, 1.2, 0xf0f0ec, true, 3.18);
  ends(g, win, night, w, 0.4, 1.3, 0xf0f0ec, false, -3.2);
}
