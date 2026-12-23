// The industrial lands' air (WP3): smoke from chimneys, steam from cooling
// towers and vents and a flare's black wisp (soft plumes, plume.ts), and the distant skyline of chimneys, cooling towers, cranes, pylons
// and gasholders that stands on the horizon beyond the terrain's detail.

import type * as THREE from 'three';
import { plumeMesh } from './plume';
import type { Plume } from './plume';
import { lowGraphics } from './industryParts';
import type { SmokeSource, Solid } from './industryParts';
import { stream } from './noise';
import type { SetRoad, StretchCtx } from './setpieces';
import type { SiteEnv } from './siteKit';
import { chimney, coolingTower, gantry, gasHolder, pylon, silos } from './siteLandmarks';
import { Skin } from './siteSkin';
import type { V } from './siteSkin';
import { ST } from './siteTiles';

const SKY_SALT = 0x4b1e93d7;

const LIGHT = 0xffffff;

/** The plumes of one source: what it gives off, sized from the mouth's radius. */
function plumesOf(src: SmokeSource, out: Plume[], low: boolean): void {
  const { x, y, z, r, kind } = src;
  const at = { x, y, z };
  if (kind === 'flare') {
    // A flare's black wisp, above the flame.
    out.push({ ...at, kind: 'smoke', h: 14, r0: 0.4, r1: 2.6, drift: 11, low: 0x1c1a19, high: 0x55524f, alpha: 0.62, speed: 3, far: 900, glow: 0.5 });
  } else if (kind === 'steam') {
    // Cooling towers (wide mouth) throw up a whole cloud; vents a small white jet.
    const big = r > 3;
    const h = big ? 44 + r * 6 : 10 + r * 6;
    const p: Plume = { ...at, y: y - (big ? 4 : 0.3), kind: 'steam', h, r0: r * (big ? 2 : 0.9), r1: big ? r * 4.8 : r * 3 + 1.8, drift: h * (big ? 0.8 : 0.6), low: big ? 0xc4cad2 : 0xe4e8ec, high: big ? 0xe6e9ee : LIGHT, alpha: big ? 0.92 : 0.7, speed: big ? 4 : 2.6, far: big ? 1500 : 500, glow: 0.45 };
    out.push(p);
    if (big && !low) out.push({ ...p, x: x + r * 0.6, z: z - r * 0.4, h: h * 0.75, r1: p.r1 * 0.85, drift: h, alpha: 0.7, speed: 3 });
  } else {
    // Chimneys: dark and sooty at the mouth, paling and spreading down wind.
    const house = r < 0.6;
    const h = house ? 8 : 14 + r * 13;
    const p: Plume = { ...at, y: y - 0.4, kind: 'smoke', h, r0: r * 0.9 + 0.15, r1: house ? 1.7 : r * 6 + 3.5, drift: h * 1.25, low: house ? 0x6a6764 : 0x34312f, high: house ? 0xb4b2b0 : 0x96928e, alpha: house ? 0.6 : 0.9, speed: house ? 1.6 : 4, far: r > 2 ? 1500 : house ? 260 : 900, glow: house ? 0.15 : 0.3 };
    out.push(p);
    // A second, looser strand gives the big ones depth.
    if (!house && !low) out.push({ ...p, y: y + r, h: h * 0.82, r1: p.r1 * 0.75, drift: h * 1.55, low: 0x48443f, alpha: 0.6, speed: 5 });
  }
}

/** One mesh with all the plumes of a stretch's sources; null when it has none. */
export function smokeFor(group: THREE.Group, sources: SmokeSource[]): void {
  const plumes: Plume[] = [];
  const low = lowGraphics();
  for (const src of sources) plumesOf(src, plumes, low);
  const mesh = plumeMesh(plumes);
  if (mesh) group.add(mesh);
}

// ------------------------------------------------------------------ skyline

/** A big thing of the skyline: where it stands and how far it reaches round its foot. */
export interface Landmark {
  x: number;
  z: number;
  R: number;
}

/** Room every landmark keeps from any part of the road, beyond its own reach (m). */
export const ROOM = 85;
/** How near its edge may come before the car needs something to hit there. */
const REACH = 170;

/** Whether the road between two samples keeps `d` metres away from (x, z). */
export function roadClear(road: SetRoad, x: number, z: number, d: number, from = 0, to = road.length): boolean {
  const near = d * d;
  for (let i = from; i < to; i += 3) if ((road.xs[i] - x) ** 2 + (road.zs[i] - z) ** 2 < near) return false;
  return true;
}

/**
 * The skyline of a stretch: more of it where the works are dense, a lone
 * chimney or pylon over open land. Each thing is checked against the whole
 * road laid so far (not only the part near by), the plots and what stands
 * already, gets a footing on uneven ground, and is solid where a car could
 * get to it. `put` takes each one with its smoke, for endless roads, which
 * may still come to where it stands; elsewhere all go `into` one skin.
 */
export function* skyline(env: SiteEnv, ctx: StretchCtx, road: SetRoad, density: (i: number) => number, stand: Landmark[], into: Skin | null, open: boolean, solid: Solid, put: (at: Landmark, sk: Skin, smoke: SmokeSource[], lights: V[]) => void): Generator<void, void, void> {
  const mid = (ctx.a + ctx.e) >> 1;
  const d = density(mid);
  const r = stream(ctx.k * 6151 + 29, SKY_SALT ^ Math.floor(ctx.rng() * 1e9));
  let n = d < 0.15 ? (r() < 0.35 ? 1 : 0) : 1 + Math.floor(d * 2.5 + r());
  if (lowGraphics()) n = Math.min(n, 1);
  const water = road.waterLevel;
  const plots = road.fabric?.plots ?? ctx.fabric.plots;
  /** Height of the ground for something reaching R around (x, z), or null where it cannot stand. */
  const site = (x: number, z: number, R: number, gap: number): { y: number; low: number } | null => {
    if (!roadClear(road, x, z, R + gap)) return null;
    if (stand.some((s) => Math.hypot(s.x - x, s.z - z) < s.R + R + 25)) return null;
    if (plots.some((p) => Math.hypot(p.x - x, p.z - z) < R + Math.hypot(p.w, p.d) / 2 + 4)) return null;
    let [lo, hi] = [1e9, -1e9];
    for (let k = 0; k <= 8; k++) {
      const g = road.heightAt(x + (k ? Math.cos(k * 0.7854) * R : 0), z + (k ? Math.sin(k * 0.7854) * R : 0));
      [lo, hi] = [Math.min(lo, g), Math.max(hi, g)];
    }
    if (water !== null && lo < water + 1.2) return null;
    return hi - lo > Math.max(5, R * 0.45) ? null : { y: hi + 0.2, low: lo };
  };
  /** Colliders round the foot. */
  const ring = (x: number, z: number, R: number, h: number) => {
    if (open || roadClear(road, x, z, R + REACH)) return;
    if (R < 3.5) return solid(x, z, R, h);
    const m = Math.ceil((R * 6.283) / 4);
    for (let k = 0; k < m; k++) solid(x + Math.cos((k / m) * 6.283) * (R - 2), z + Math.sin((k / m) * 6.283) * (R - 2), 2.4, h);
  };
  for (let q = 0; q < n; q++) {
    const what = r();
    const [s1, s2, s3] = [r(), r(), r()];
    for (let t = 0; t < 6; t++) {
      yield;
      const i = Math.floor(ctx.a + r() * (ctx.e - ctx.a));
      const side = r() < 0.5 ? -1 : 1;
      const off = (open ? 270 : 130) + r() * (open ? 330 : 400);
      const x = road.xs[i] - road.dzs[i] * side * off;
      const z = road.zs[i] + road.dxs[i] * side * off;
      const gap = open ? 170 : ROOM;
      const sk = into ?? new Skin();
      const smoke: SmokeSource[] = [];
      const lights: V[] = [];
      // Beyond a few hundred metres only the outline counts.
      const far = roadClear(road, x, z, 300) || lowGraphics();
      /** One round thing of radius R beside (x, z), on a footing down to the lowest ground under it; false where it has no room. */
      const one = (dx: number, dz: number, R: number, h: number, draw: (x: number, y: number, z: number) => void): boolean => {
        const at = site(x + dx, z + dz, R, gap);
        if (!at) return false;
        sk.set(ST.CONC, 0x8e8c86);
        sk.turned(x + dx, z + dz, [[R * 1.06, at.low - 3], [R * 1.06, at.y + 0.3], [R * 0.5, at.y + 0.35]], far ? 10 : 18);
        draw(x + dx, at.y, z + dz);
        ring(x + dx, z + dz, R * 1.06, h);
        return true;
      };
      let R = 0;
      if (what < 0.32) {
        const h = 62 + s1 * 60;
        const look = { kind: s2 < 0.5 ? 'brick' : 'concrete', hex: s2 < 0.5 ? 0xa0604a : 0xb0aca2, rings: s2 > 0.6, far } as const;
        const stack = (dx: number, dz: number, f: number) => one(dx, dz, (3 + s1 * 1.6) * f, h * f, (a, y, b) => {
          chimney(sk, a, y, b, h * f, (3 + s1 * 1.6) * f, look);
          smoke.push({ x: a, y: y + h * f + 0.5, z: b, r: 2.1 * f, kind: 'smoke' });
          if (env.night) lights.push([a, y + h * f + 1, b]);
        });
        if (!stack(0, 0, 1)) continue;
        R = 5;
        if (s3 < 0.6 && stack(20, 9, 0.72)) R = 27;
      } else if (what < 0.52) {
        const [h, Rt] = [74 + s1 * 26, 25 + s1 * 6];
        const tower = (dx: number, dz: number, f: number) => one(dx, dz, Rt * f * 1.04, h * f, (a, y, b) => {
          coolingTower(sk, a, y, b, h * f, Rt * f, s2 < 0.5 ? 0xb8b2a6 : 0xaaa8a2, far);
          smoke.push({ x: a, y: y + h * f, z: b, r: Rt * 0.3 * f, kind: 'steam' });
        });
        if (!tower(0, 0, 1)) continue;
        R = Rt;
        if (s3 < 0.75 && tower(Rt * 2.5, 12, 0.94)) R = Rt * 3.6;
      } else if (what < 0.68) {
        const [h, yaw, hex] = [38 + s1 * 14, s2 * 6.28, [0xb8603c, 0x4f7a94, 0xc89a3c, 0x6a7a6a][Math.floor(s3 * 4)]];
        const at = site(x, z, 34, gap);
        if (!at) continue;
        R = 34;
        sk.base(x, (at.y + at.low) / 2, z, yaw);
        // (Its legs go down as far as the ground does.)
        sk.set(ST.CONC, 0x8e8c86);
        for (const e of [-13, 13]) sk.box(e, (at.low - at.y) / 2 - 1.2, 0, 4, at.y - at.low + 4, h * 0.56);
        gantry(sk, 26, h, 24, hex, far);
        sk.base();
        for (const e of [-13, 13]) for (const f of [-0.2, 0, 0.2]) if (!open && !roadClear(road, x, z, R + REACH)) solid(x + e * Math.cos(yaw) + f * h * Math.sin(yaw), z - e * Math.sin(yaw) + f * h * Math.cos(yaw), 2, 12);
        if (env.night) lights.push([x, (at.y + at.low) / 2 + h + 4, z]);
      } else if (what < 0.8) {
        // A line of pylons, each where there is room for it.
        const yaw = s1 * 6.28;
        let got = 0;
        for (const e of [-1, 0, 1]) {
          const [a, b] = [x + Math.sin(yaw) * 120 * e, z + Math.cos(yaw) * 120 * e];
          const at = site(a, b, 5, gap);
          if (!at) continue;
          sk.base(a, at.low + 0.5, b, yaw);
          pylon(sk, 40, 0x7a8288);
          sk.base();
          ring(a, b, 4, 30);
          got++;
        }
        if (!got) continue;
        R = got > 1 ? 125 : 6;
      } else if (what < 0.9) {
        const [Rg, h] = [17 + s1 * 9, 24 + s1 * 10];
        if (!one(0, 0, Rg * 1.08, h, (a, y, b) => gasHolder(sk, a, y, b, Rg, h, s2 < 0.5 ? 0x7f9488 : 0x9a7a62, 0.35 + s3 * 0.6, far))) continue;
        R = Rg * 1.1;
      } else {
        const at = site(x, z, 24, gap);
        if (!at) continue;
        R = 24;
        const yaw = s2 * 6.28;
        sk.base(x, at.low + 0.3, z, yaw);
        silos(sk, 5, 4.3, 30 + s1 * 10, 0xc4bca8, far);
        sk.base();
        if (!open && !roadClear(road, x, z, R + REACH)) for (let e = -3; e <= 2; e++) solid(x + e * 8.9 * Math.cos(yaw), z - e * 8.9 * Math.sin(yaw), 4.4, 30);
      }
      const at = { x, z, R };
      stand.push(at);
      put(at, sk, smoke, lights);
      break;
    }
  }
}
