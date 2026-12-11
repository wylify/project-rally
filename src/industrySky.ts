// The industrial lands' air (WP3): smoke columns from chimneys, steam from
// vents and a flare's black wisp (instanced puffs that drift with a steady
// wind), and the distant skyline of chimneys, cooling towers, cranes, pylons
// and gasholders that stands on the horizon beyond the terrain's detail.

import * as THREE from 'three';
import { SURF, surfaceAtlas } from './atlas';
import type { Biome } from './biomes';
import { retroMaterial } from './retro';
import { GB } from './structures';
import { sharedMat, frustum, mul, lowGraphics } from './industryParts';
import type { Fx, SmokeSource } from './industryParts';
import type { SetRoad, StretchCtx } from './setpieces';
import type { Kit } from './townKitMesh';

/** Puffs of one source. */
const PUFFS = { smoke: 8, steam: 6, flare: 5 } as const;
const WIND = { x: 1.0, z: 0.35 };

let puffGeo: THREE.BufferGeometry | null = null;
function puffGeometry(): THREE.BufferGeometry {
  if (puffGeo) return puffGeo;
  const g = new GB();
  g.at(0, 0, 0, 0);
  g.surf = SURF.GRAIN;
  // A lumpy blob: two prisms and a cap, white so the instance colour paints it.
  g.cylinder(0, 0, 0.8, -0.5, 0, 0xffffff, 0, 0xffffff, 7);
  g.cylinder(0, 0, 0.8, 0, 0.45, 0xffffff, 0.5, 0xf0f0f0, 7);
  g.cylinder(0.25, 0.1, 0.5, -0.3, 0.2, 0xe8e8e8, 0.55, 0xe0e0e0, 6);
  puffGeo = g.geometry()!;
  return puffGeo;
}

export interface Smoke {
  mesh: THREE.InstancedMesh;
  sources: SmokeSource[];
  per: number[];
  base: number[];
  phase: number[];
}

const col = new THREE.Color();
const m4 = new THREE.Matrix4();
const q0 = new THREE.Quaternion();
const v = new THREE.Vector3();
const sc = new THREE.Vector3();

/** One instanced mesh with all the puffs of a stretch's sources; null when it has none. */
export function smokeFor(group: THREE.Group, sources: SmokeSource[], biome: Biome): Smoke | null {
  void biome;
  if (!sources.length) return null;
  const per = sources.map((s) => PUFFS[s.kind]);
  const total = per.reduce((a, b) => a + b, 0);
  const mat = sharedMat('smoke', () => retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas(), opacity: 0.6 }));
  const mesh = new THREE.InstancedMesh(puffGeometry(), mat, total);
  mesh.userData.shared = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  const base: number[] = [];
  let n = 0;
  for (const p of per) {
    base.push(n);
    n += p;
  }
  const phase = sources.map((s) => ((Math.round(s.x * 3) * 31 + Math.round(s.z * 5) * 17) % 97) / 97);
  const s: Smoke = { mesh, sources, per, base, phase };
  tickSmoke(s, 0, 0, null);
  group.add(mesh);
  return s;
}

const LIFE = { smoke: [26, 24], steam: [11, 7], flare: [7, 5] } as const;

/** Moves the puffs on: they rise, grow, lighten and thin out as they drift down wind. */
export function tickSmoke(s: Smoke, time: number, _dt: number, camera: THREE.Vector3 | null): void {
  const { mesh, sources } = s;
  for (let k = 0; k < sources.length; k++) {
    const src = sources[k];
    if (camera && Math.abs(camera.x - src.x) + Math.abs(camera.z - src.z) > 900) continue;
    const [H, secs] = LIFE[src.kind];
    const n = s.per[k];
    for (let j = 0; j < n; j++) {
      const t = (((time / secs) + s.phase[k] + j / n) % 1 + 1) % 1;
      const grow = src.kind === 'flare' ? 1.4 : src.kind === 'steam' ? 1.2 : 1.6;
      const size = src.r * (0.7 + t * (src.kind === 'smoke' ? 7 : 4.5)) * grow * (1 - Math.max(0, (t - 0.8) / 0.2));
      const rise = t * H;
      v.set(src.x + WIND.x * t * t * H * 0.9, src.y + rise, src.z + WIND.z * t * t * H * 0.9);
      m4.compose(v, q0, sc.set(size, size * 0.8, size));
      mesh.setMatrixAt(s.base[k] + j, m4);
      // Dark at the mouth, paling as it spreads (steam is white from the start).
      const g = src.kind === 'steam' ? 0.95 - t * 0.1 : src.kind === 'flare' ? 0.18 + t * 0.2 : 0.22 + t * 0.55;
      mesh.setColorAt(s.base[k] + j, col.setRGB(g, g * 0.98, g * 0.96));
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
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
