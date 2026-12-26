// What of the city can be seen from the road at all. From an eye every few metres
// rays go out on the map; each meets walls one behind the other, and whatever does
// not rise over everything nearer is hidden. Buildings nobody sees are taken out,
// faces nobody sees are not drawn, and ground is laid only where it shows.

import type { CityPart } from './cityKit';

const RAYS = 720;
const FAR = 340;
/** Eyes stand this high over the road: the highest of the driving cameras. */
const EYE = 4.6;
/** Cells the shown ground is kept in (m). */
export const CELL = 5;

/** Something that hides what is behind it and is no building: a sound barrier, a hill. */
export interface Screen {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  top: number;
  /** It hangs over the ground: nothing to whoever looks from lower than this. */
  base?: number;
}

interface Road {
  xs: number[];
  ys: number[];
  zs: number[];
  dxs: number[];
  dzs: number[];
  hw: Float32Array;
  length: number;
}

/** Marks what is seen (`seen`, `under`, `roof` of the parts); returns where ground shows. `farAt`: how far each sample looks. */
export function look(road: Road, parts: CityPart[], up: (i: number) => boolean, box: [number, number, number, number], screens: Screen[] = [], farAt?: (i: number) => number): (x: number, z: number) => boolean {
  interface Side {
    x: number;
    z: number;
    nx: number;
    nz: number;
    half: number;
    top: number;
    base: number;
    part: CityPart | null;
    f: number;
  }
  const sides: Side[] = [];
  for (const p of parts) p.faces.forEach((f, k) => sides.push({ x: f.x, z: f.z, nx: f.nx, nz: f.nz, half: f.half, top: p.y + p.h, base: -Infinity, part: p, f: k }));
  for (const s of screens) {
    const l = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1;
    const [nx, nz] = [-(s.z1 - s.z0) / l, (s.x1 - s.x0) / l];
    for (const m of [1, -1]) sides.push({ x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2, nx: nx * m, nz: nz * m, half: l / 2, top: s.top, base: s.base ?? -Infinity, part: null, f: -1 });
  }
  // By place, in squares.
  const S = 60;
  const cells = new Map<number, number[]>();
  sides.forEach((s, k) => {
    const key = (Math.floor(s.x / S) + 5000) * 10000 + Math.floor(s.z / S) + 5000;
    const c = cells.get(key);
    if (c) c.push(k);
    else cells.set(key, [k]);
  });
  const nx = Math.ceil((box[1] - box[0]) / CELL) + 1;
  const nz = Math.ceil((box[3] - box[2]) / CELL) + 1;
  const shown = new Uint8Array(nx * nz);
  const rx = new Float64Array(RAYS);
  const rz = new Float64Array(RAYS);
  for (let r = 0; r < RAYS; r++) [rx[r], rz[r]] = [Math.sin((r / RAYS) * Math.PI * 2), Math.cos((r / RAYS) * Math.PI * 2)];
  const rays: { d: number; s: Side }[][] = Array.from({ length: RAYS }, () => []);
  for (let i = 4, k = 0; i < road.length - 2; i += up(i) ? 12 : 8, k++) {
    const o = (k % 2 ? 0.6 : -0.6) * road.hw[i];
    const [ex, ey, ez] = [road.xs[i] - road.dzs[i] * o, road.ys[i] + EYE, road.zs[i] + road.dxs[i] * o];
    for (const l of rays) l.length = 0;
    const FROM = farAt?.(i) ?? FAR;
    const R = Math.ceil(FROM / S);
    const [ca, cb] = [Math.floor(ex / S), Math.floor(ez / S)];
    for (let a = -R; a <= R; a++)
      for (let b = -R; b <= R; b++)
        for (const q of cells.get((ca + a + 5000) * 10000 + cb + b + 5000) ?? []) {
          const s = sides[q];
          if (ey < s.base) continue;
          const [dx, dz] = [s.x - ex, s.z - ez];
          const away = dx * s.nx + dz * s.nz;
          if (away >= -0.01 || dx * dx + dz * dz > FROM * FROM) continue;
          const a0 = Math.atan2(dx + s.nz * s.half, dz - s.nx * s.half);
          const a1 = Math.atan2(dx - s.nz * s.half, dz + s.nx * s.half);
          let by = a1 - a0;
          if (by > Math.PI) by -= Math.PI * 2;
          if (by < -Math.PI) by += Math.PI * 2;
          const lo = (by < 0 ? a1 : a0) * (RAYS / (Math.PI * 2));
          const hi = lo + Math.abs(by) * (RAYS / (Math.PI * 2));
          for (let r = Math.ceil(lo); r <= hi; r++) {
            const m = ((r % RAYS) + RAYS) % RAYS;
            const c = rx[m] * s.nx + rz[m] * s.nz;
            if (c < -1e-6) rays[m].push({ d: away / c, s });
          }
        }
    const reach = up(i) ? 260 : 200;
    for (let r = 0; r < RAYS; r++) {
      const list = rays[r].sort((p, q) => p.d - q.d);
      // The steepest line of sight still blocked, as rise per metre.
      let hor = -Infinity;
      let open = reach;
      for (const { d, s } of list) {
        const t = (s.top - ey) / d;
        if (t > hor + 0.001) {
          const p = s.part;
          if (p) {
            const f = p.faces[s.f];
            f.seen = true;
            f.under = Math.min(f.under, ey + hor * d);
            if (t < 0) p.roof = true;
          }
          hor = t;
        }
        if (hor >= 0) {
          open = Math.min(open, d);
          // (Nothing here is taller than this over what blocks it.)
          if (hor > 3) break;
        }
      }
      for (let d = 0; d <= open + 1; d += 2.5) {
        const a = Math.floor((ex + rx[r] * d - box[0]) / CELL);
        const b = Math.floor((ez + rz[r] * d - box[2]) / CELL);
        if (a >= 0 && b >= 0 && a < nx && b < nz) shown[b * nx + a] = 1;
      }
    }
  }
  return (x, z) => {
    const [a, b] = [Math.floor((x - box[0]) / CELL), Math.floor((z - box[2]) / CELL)];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (shown[(b + j) * nx + a + i]) return true;
    return false;
  };
}
