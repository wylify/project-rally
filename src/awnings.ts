// Market stalls, awnings and canopies of the industrial towns (package V1): cloth with a thickness, a hanging
// edge and closed sides, on posts or on brackets. Drawn at the builder's current pose.

import { SURF } from './atlas';
import { mul } from './industryParts';
import type { GB } from './structures';
import type { V3 } from './townKitMesh';

/** Striped cloth sloping from (y1, z1) at the back down to (y0, z0) in front, `w` wide round x, with its hanging edge. */
function cloth(gb: GB, x: number, w: number, y1: number, z1: number, y0: number, z0: number, a: number, b: number): void {
  gb.surf = SURF.PLASTER;
  const n = Math.max(3, Math.round(w / 0.45));
  const T = 0.05;
  const DROP = 0.24;
  for (let i = 0; i < n; i++) {
    const xa = x - w / 2 + (i * w) / n;
    const xb = x - w / 2 + ((i + 1) * w) / n;
    const hex = i % 2 ? b : a;
    gb.quad([xa, y0, z0], [xb, y0, z0], [xb, y1, z1], [xa, y1, z1], hex);
    gb.quad([xa, y1 - T, z1], [xb, y1 - T, z1], [xb, y0 - T, z0], [xa, y0 - T, z0], mul(hex, 0.6));
    // The edge hangs, each strip cut to a point.
    const m = (xa + xb) / 2;
    gb.quad([xa, y0, z0], [xb, y0, z0], [xb, y0 - DROP, z0 + 0.02], [xa, y0 - DROP, z0 + 0.02], mul(hex, 0.92));
    gb.tri([xa, y0 - DROP, z0 + 0.02], [xb, y0 - DROP, z0 + 0.02], [m, y0 - DROP - 0.09, z0 + 0.02], mul(hex, 0.92));
  }
  for (const s of [-1, 1]) {
    const e = x + (s * w) / 2;
    const hex = mul(s < 0 || n % 2 ? a : b, 0.82);
    gb.quad([e, y1, z1], [e, y0, z0], [e, y0 - DROP, z0 + 0.02], [e, y1 - DROP, z1], hex);
  }
}

/** A stall at its own origin (front +z), `w` wide and `d` deep: a counter with crates under a cloth on four posts. */
export function marketStall(gb: GB, w: number, d: number, colour: number, goods: number[]): void {
  const front = 2.15;
  const back = 2.55;
  const f = d / 2 - 0.12;
  gb.surf = SURF.TIMBER;
  // Its posts go up to the cloth where they stand.
  const under = (z: number) => front + ((back - front) * (d / 2 + 0.18 - z)) / (d + 0.23) - 0.03;
  const [hf, hb] = [under(f), under(-f)];
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 0.1);
    gb.box(x, hf / 2, f, 0.08, hf, 0.08, 0x6a4e34);
    gb.box(x, hb / 2, -f, 0.08, hb, 0.08, 0x6a4e34);
    // Its rails: along the side at the top, and a brace.
    gb.box(x, 0.35, 0, 0.05, 0.07, 2 * f, 0x5e452e);
  }
  gb.box(0, hf - 0.06, f, w - 0.2, 0.07, 0.06, 0x5e452e);
  gb.box(0, hb - 0.06, -f, w - 0.2, 0.07, 0.06, 0x5e452e);
  // The counter: a boarded front, a top standing over it, a shelf's worth of shade behind.
  const c = f - 0.35;
  gb.box(0, 0.445, c, w - 0.3, 0.89, 0.06, 0x8a6a44);
  for (const s of [-1, 1]) gb.box(s * (w / 2 - 0.18), 0.445, c - 0.3, 0.05, 0.89, 0.6, 0x7a5c3a);
  gb.box(0, 0.88, c - 0.28, w - 0.16, 0.08, 0.86, 0x9a7a50);
  // Boxes of ice and fish on it, their contents a little proud of the rim.
  const n = goods.length;
  goods.forEach((hex, i) => {
    const x = ((i + 0.5) / n - 0.5) * (w - 0.5);
    gb.surf = SURF.PLASTER;
    gb.box(x, 1.02, c - 0.28, (w - 0.5) / n - 0.14, 0.2, 0.6, hex);
    gb.surf = SURF.GRAIN;
    gb.box(x, 1.12, c - 0.28, (w - 0.5) / n - 0.26, 0.08, 0.48, i % 2 ? 0x9fb4c0 : 0xdfe8ec);
  });
  cloth(gb, 0, w + 0.2, back, -d / 2 - 0.05, front, d / 2 + 0.18, colour, 0xe8e8e0);
}

/** An awning on a wall at z, over x: its cloth rolled out `d` m, on two arms. */
export function wallAwning(gb: GB, x: number, y: number, z: number, w: number, d: number, colour: number, second = 0xe8e4d8): void {
  gb.surf = SURF.STEEL;
  gb.box(x, y + 0.04, z + 0.08, w + 0.1, 0.16, 0.16, 0x4a4c50);
  for (const s of [-1, 1]) arm(gb, x + s * (w / 2 - 0.12), [y - 0.75, z + 0.02], [y - 0.42, z + d - 0.05]);
  cloth(gb, x, w, y, z + 0.1, y - 0.42, z + d, colour, second);
}

/** A flat canopy on a wall at z: a slab with a facing, held by ties from above. */
export function slabCanopy(gb: GB, x: number, y: number, z: number, w: number, d: number, facing: number): void {
  gb.surf = SURF.CONCRETE;
  gb.box(x, y, z + d / 2 - 0.05, w, 0.18, d + 0.1, 0x8a8e92, 0x6a6c6e);
  gb.surf = SURF.METAL;
  gb.box(x, y + 0.02, z + d + 0.02, w + 0.08, 0.34, 0.07, facing);
  for (const s of [-1, 1]) gb.box(x + s * (w / 2 + 0.01), y + 0.02, z + d / 2, 0.07, 0.34, d + 0.04, facing);
  gb.surf = SURF.STEEL;
  const n = Math.max(2, Math.round(w / 3));
  for (let i = 0; i < n; i++) arm(gb, x + ((i + 0.5) / n - 0.5) * (w - 0.4), [y + 0.85, z], [y + 0.12, z + d - 0.2]);
}

/** A thin bar in the plane across a wall, from [y, z] to [y, z]. */
function arm(gb: GB, x: number, a: [number, number], b: [number, number]): void {
  const t = 0.03;
  const p = (q: [number, number], sx: number, sy: number): V3 => [x + sx * t, q[0] + sy * t, q[1]];
  for (const [u, v] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]] as const) gb.quad(p(a, u[0], u[1]), p(a, v[0], v[1]), p(b, v[0], v[1]), p(b, u[0], u[1]), 0x4a4c50);
}
