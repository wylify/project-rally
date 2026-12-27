// The cars of works, ports and ships: the towns' low-poly models (parkedCars.ts), drawn into the
// factory kit's meshes and lit as everything there is.

import { SURF } from './atlas';
import { drawCar, type CarModel } from './parkedCars';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import { ST } from './siteTiles';
import type { GB } from './structures';

const MODELS: [CarModel, number][] = [['hatch', 9], ['minivan', 5], ['pickup', 4], ['kei4x4', 2], ['delivery', 2]];
const PAINT = [0x9a2f2a, 0x2e4a72, 0xc8c8c2, 0x3a3e42, 0x5a7a62, 0xc0a052, 0x7a8a96, 0xe4e0d4, 0x8e5a3a, 0x4f8a94];
const SNOW = 0xf2f6fa;

/** Where and how large: middle, a quarter turn across, and its size against the model's. */
export interface CarPlace { x?: number; y?: number; z?: number; across?: 0 | 1 | -1; size?: V }

/** What the models draw with, laid into a skin instead. */
class Into {
  surf: number = SURF.GRAIN;
  constructor(private sk: Skin, private snow: boolean, private o: Required<CarPlace>) {}
  private p(q: V): V {
    const { x, y, z, across, size } = this.o;
    const [a, b, c] = [q[0] * size[0], q[1] * size[1], q[2] * size[2]];
    return across ? [x + c * across, y + b, z - a * across] : [x + a, y + b, z + c];
  }
  tri(a: V, b: V, c: V, hex: number, k = 1): void {
    const [p, q, r] = [this.p(a), this.p(b), this.p(c)];
    const [e, f] = [[q[0] - p[0], q[1] - p[1], q[2] - p[2]], [r[0] - p[0], r[1] - p[1], r[2] - p[2]]];
    const n: V = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const len = Math.hypot(...n);
    if (len < 1e-6) return;
    const white = this.snow && n[1] / len > 0.86 && p[1] > this.o.y + 0.6;
    this.sk.set(this.surf === SURF.PLASTER ? ST.PANEL : ST.STEEL, white ? SNOW : shade(hex, 0.55 + k * 0.45)).poly([p, q, r], n);
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, hex: number): void {
    const [a, b, c] = [w / 2, h / 2, d / 2];
    const at = (i: number, j: number, k: number): V => [x + i * a, y + j * b, z + k * c];
    for (const s of [-1, 1]) {
      for (const [p, q, r, t] of [
        [at(s, -1, -1), at(s, 1, -1), at(s, 1, 1), at(s, -1, 1)],
        [at(-1, -1, s), at(-1, 1, s), at(1, 1, s), at(1, -1, s)],
        ...(s > 0 ? [[at(-1, 1, -1), at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1)]] : []),
      ]) s > 0 ? (this.tri(p, q, r, hex), this.tri(p, r, t, hex)) : (this.tri(p, r, q, hex), this.tri(p, t, r, hex));
    }
  }
}

/** A parked car, its front at +z, in the skin's frame. */
export function parkedCar(sk: Skin, r: () => number, snow: boolean, at: CarPlace = {}, model?: CarModel): void {
  let v = r() * MODELS.reduce((a, [, w]) => a + w, 0);
  const paint = PAINT[Math.floor(r() * PAINT.length)];
  const kind = model ?? (MODELS.find(([, w]) => (v -= w) < 0) ?? MODELS[0])[0];
  const g = new Into(sk, snow, { x: 0, y: 0, z: 0, across: 0, size: [1, 1, 1], ...at }) as unknown as GB;
  drawCar(g, g, false, { model: kind, paint: kind === 'delivery' ? 0xe4e0d4 : paint });
}
