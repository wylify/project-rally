// The industrial lands' air (WP3): smoke from chimneys, steam from cooling
// towers and vents and a flare's black wisp (soft plumes, plume.ts), and the distant skyline of chimneys, cooling towers, cranes, pylons
// and gasholders that stands on the horizon beyond the terrain's detail.

import * as THREE from 'three';
import { SURF } from './atlas';
import type { Biome } from './biomes';
import { plumeMesh } from './plume';
import type { Plume } from './plume';
import { GB } from './structures';
import { frustum, mul, lowGraphics } from './industryParts';
import type { Fx, SmokeSource } from './industryParts';
import type { SetRoad, StretchCtx } from './setpieces';
import type { Kit } from './townKitMesh';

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

/** A distant thing: coarse, dark, and mixed toward the fog so it sits in the haze. */
function haze(biome: Biome, hex: number, t: number): number {
  return new THREE.Color(hex).lerp(new THREE.Color(biome.fog), t).getHex();
}

function farChimney(gb: GB, x: number, y: number, z: number, h: number, r: number, hex: number): void {
  frustum(gb, x, z, r, r * 0.62, y, y + h, hex, 8);
  frustum(gb, x, z, r * 0.62 + 0.1, r * 0.62 + 0.1, y + h * 0.9, y + h, mul(hex, 1.45), 8);
}

function coolingTower(gb: GB, x: number, y: number, z: number, h: number, r: number, hex: number): void {
  // A hyperbolic shell: wide foot, a waist about two thirds up, flaring a little at the lip.
  const prof = (t: number) => r * (1 - 0.32 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.8) + 0.06 * t);
  const N = 5;
  for (let s = 0; s < N; s++) frustum(gb, x, z, prof(s / N), prof((s + 1) / N), y + (s / N) * h, y + ((s + 1) / N) * h, mul(hex, 0.92 + 0.08 * (s % 2)), 12);
}

function farCrane(gb: GB, x: number, y: number, z: number, h: number, yaw: number, hex: number): void {
  gb.at(x, y, z, yaw);
  gb.box(-10, h / 2, 0, 1.6, h, 1.6, hex);
  gb.box(10, h / 2, 0, 1.6, h, 1.6, hex);
  gb.box(0, h, 0, 24, 2, 2, hex);
  gb.box(8, h + 1.5, 0, 56, 1.4, 1.6, hex);
  gb.box(-24, h + 1, 0, 12, 2, 2, mul(hex, 0.8));
}

function pylon(gb: GB, x: number, y: number, z: number, h: number, yaw: number, hex: number): void {
  gb.at(x, y, z, yaw);
  gb.cylinder(0, 0, 3, 0, h * 0.5, hex, h * 0.5, hex, 4);
  gb.box(0, h * 0.78, 0, 26, 0.9, 0.9, hex);
  gb.box(0, h * 0.62, 0, 20, 0.8, 0.8, hex);
}

function gasHolder(gb: GB, x: number, y: number, z: number, r: number, h: number, hex: number): void {
  frustum(gb, x, z, r, r, y, y + h, hex, 14);
  frustum(gb, x, z, r, r * 0.9, y + h, y + h + 2, mul(hex, 1.2), 14, mul(hex, 1.1));
  for (let a = 0; a < 6; a++) gb.box(x + Math.cos((a / 6) * 6.283) * (r + 1), y + h / 2 + 8, z + Math.sin((a / 6) * 6.283) * (r + 1), 1.2, h + 14, 1.2, mul(hex, 0.7));
}

function silos(gb: GB, x: number, y: number, z: number, hex: number): void {
  for (let a = 0; a < 5; a++) frustum(gb, x + a * 10, z + (a % 2) * 3, 4.6, 4.6, y, y + 32 + (a % 3) * 4, mul(hex, 0.9 + 0.05 * a), 8, mul(hex, 0.8));
  gb.at(x, y, z, 0);
  gb.box(20, 36, 1.5, 48, 2.5, 2.5, mul(hex, 0.75));
}

/**
 * The skyline of a stretch, as far from the road as the fog lets it be seen:
 * more of it where the works are dense, a lone chimney or pylon over open
 * land. Silhouettes with no windows or fittings (but a red light on top at
 * night), mixed toward the fog colour.
 */
export function skyline(k: Kit, fx: Fx, ctx: StretchCtx, roadIn: SetRoad, density: (i: number) => number): void {
  const road = roadIn;
  const mid = (ctx.a + ctx.e) >> 1;
  const d = density(mid);
  const r = ctx.rng;
  let n = d < 0.15 ? (r() < 0.35 ? 1 : 0) : 1 + Math.floor(d * 2.5 + r());
  if (lowGraphics()) n = Math.min(n, 1);
  if (!n) return;
  const { gb, win, night, b } = k;
  const tint = (hex: number) => haze(b, hex, 0.52);
  const water = road.waterLevel;
  for (let q = 0; q < n; q++) {
    const i = Math.floor(ctx.a + r() * (ctx.e - ctx.a));
    const side = r() < 0.5 ? -1 : 1;
    const off = 260 + r() * 380;
    const x = road.xs[i] - road.dzs[i] * side * off;
    const z = road.zs[i] + road.dxs[i] * side * off;
    const g = road.heightAt(x, z);
    // Not out on the sea, and well clear of any other leg of the road.
    if (water !== null && g < water + 1.2) continue;
    if (road.distanceToRoad(x, z) < 200) continue;
    // Keep the foot well in the ground: the terrain far off may be rough.
    const y = Math.max(g, road.ys[i] - 25) - 4;
    const pick = r();
    gb.surf = SURF.CONCRETE;
    const dark = tint(0x5a5e64);
    const mid2 = tint(0x6e7276);
    if (pick < 0.3) {
      const h = 80 + r() * 60;
      farChimney(gb, x, y, z, h + 4, 3.2 + r() * 1.5, mid2);
      fx.smoke.push({ x, y: y + h + 5, z, r: 2.2, kind: 'smoke' });
      if (night) win.box(x, y + h + 6, z, 1.4, 1.4, 1.4, 0xff2a1a);
      // A second, shorter one beside it.
      if (r() < 0.6) farChimney(gb, x + 22, y, z + 10, h * 0.7, 3, dark);
    } else if (pick < 0.5) {
      const h = 85 + r() * 25;
      coolingTower(gb, x, y, z, h, 21 + r() * 5, mid2);
      coolingTower(gb, x + 62, y, z + 14, h * 0.95, 21, dark);
      fx.smoke.push({ x: x, y: y + h, z, r: 7, kind: 'steam' });
    } else if (pick < 0.68) {
      farCrane(gb, x, y, z, 50 + r() * 14, r() * 6.28, tint(0x7a5a4a));
      if (night) win.box(x, y + 70, z, 1.4, 1.4, 1.4, 0xff2a1a);
    } else if (pick < 0.8) {
      for (let p = 0; p < 3; p++) pylon(gb, x + p * 140, y, z + p * 30, 44, Math.atan2(30, 140) + Math.PI / 2, dark);
    } else if (pick < 0.9) gasHolder(gb, x, y, z, 26 + r() * 8, 28, tint(0x6a7074));
    else silos(gb, x, y, z, tint(0x8a8e92));
  }
  gb.surf = SURF.GRAIN;
}
