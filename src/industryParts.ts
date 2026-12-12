// Small shapes and shared materials of the industrial look (WP3). Everything
// draws into the town kit's merged builders (`Kit.gb`: lit, `win`: unlit,
// `metal`: shiny) or into a stretch's `Fx` (the few things that move or glow
// on their own: flickering tubes, flames, light shafts, smoke).

import * as THREE from 'three';
import { SURF, surfaceAtlas } from './atlas';
import { retroMaterial } from './retro';
import { settings } from './settings';
import { GB } from './structures';
import type { P3 } from './highlandMesh';
import { beam } from './highlandMesh';
import { mul } from './townKitMesh';
import type { V3 } from './townKitMesh';

export { mul };
export type { V3 };

// ------------------------------------------------------------------ colours

export const RUST = [0x8a4a2a, 0x7a3e22, 0x9a5a30, 0x6a3a22];
export const BRICK_RED = [0x8a4a3a, 0x7e4236, 0x94523c, 0x6e3a30, 0x9a6a4a];
export const SHEET = [0x7a8288, 0x8a8e8a, 0x6a7a84, 0x9a8a6a, 0x7a6a5a];
export const STEEL_GREY = 0x6a6e72;
export const SAFETY = 0xe8c020;
/** Graffiti colours: loud paint on grey walls. */
export const PAINT = [0xe8348a, 0x30c0e0, 0xf0d020, 0x80d040, 0xf06020, 0x9a50e0, 0xf0f0f0];

/** A point in the frame of a road: `s` metres to the side (+1 side as `SetPieces.side`), `up` over the road. */
export interface Frame {
  xs: ArrayLike<number>;
  ys: ArrayLike<number>;
  zs: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
}

export const framePoint = (r: Frame, i: number, s: number, up: number): V3 => [r.xs[i] - r.dzs[i] * s, r.ys[i] + up, r.zs[i] + r.dxs[i] * s];
export const yawOf = (r: Frame, i: number): number => Math.atan2(r.dxs[i], r.dzs[i]);

// ------------------------------------------------------------------ shapes

/** A cone-frustum (or cylinder) standing at (cx, cz) from y0 to y1, radius r0 at the foot and r1 at the top. */
export function frustum(gb: GB, cx: number, cz: number, r0: number, r1: number, y0: number, y1: number, hex: number, seg = 10, cap?: number): void {
  for (let k = 0; k < seg; k++) {
    const a0 = (k / seg) * Math.PI * 2;
    const a1 = ((k + 1) / seg) * Math.PI * 2;
    const shade = 0.82 + 0.18 * Math.cos(a0 + 0.4 - 0.8);
    const p0: V3 = [cx + Math.cos(a0) * r0, y0, cz + Math.sin(a0) * r0];
    const p1: V3 = [cx + Math.cos(a1) * r0, y0, cz + Math.sin(a1) * r0];
    const q1: V3 = [cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1];
    const q0: V3 = [cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1];
    gb.quad(p0, p1, q1, q0, hex, shade);
    if (cap !== undefined) gb.tri(q0, q1, [cx, y1, cz], cap, 1);
  }
}

/** A flat panel in a vertical plane: from `a` to `b` along the ground, `y0`..`y1` tall. */
export function panel(gb: GB, a: P3, b: P3, y0: number, y1: number, hex: number, k = 1): void {
  gb.quadW([a.x, a.y + y0, a.z], [b.x, b.y + y0, b.z], [b.x, b.y + y1, b.z], [a.x, a.y + y1, a.z], hex, k);
}

/** A slanted bar in a vertical plane (local frame): from (x0, y0) to (x1, y1) at depth z, `t` thick. */
export function bar(gb: GB, x0: number, y0: number, x1: number, y1: number, z: number, t: number, hex: number): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l = Math.hypot(dx, dy) || 1;
  const nx = (-dy / l) * (t / 2);
  const ny = (dx / l) * (t / 2);
  gb.quad([x0 - nx, y0 - ny, z], [x1 - nx, y1 - ny, z], [x1 + nx, y1 + ny, z], [x0 + nx, y0 + ny, z], hex);
}

/** A wall panel with rust streaks and a patch or two of paint: for the front of sheds and halls (local frame, z = the face). */
export function weather(gb: GB, r: () => number, w: number, h: number, z: number, y0 = 0, graffiti = 0.3, rust = 0.8): void {
  gb.surf = SURF.METAL;
  const n = Math.floor(w / 5);
  for (let i = 0; i < n; i++) {
    if (r() > rust) continue;
    const x = (r() - 0.5) * (w - 1.5);
    const sh = 0.8 + r() * Math.min(3.2, h * 0.5);
    gb.quad([x - 0.3, y0 + h - 0.05, z], [x + 0.3, y0 + h - 0.05, z], [x + 0.18, y0 + h - sh, z], [x - 0.18, y0 + h - sh, z], RUST[Math.floor(r() * RUST.length)]);
  }
  if (r() < graffiti && w > 6) {
    gb.surf = SURF.PLASTER;
    const x = (r() - 0.5) * (w - 5);
    const gw = 2.2 + r() * 2.6;
    const gh = 1.1 + r() * 1.0;
    const gy = y0 + 0.5 + r() * Math.max(0.1, Math.min(1.2, h - gh - 1));
    const c0 = PAINT[Math.floor(r() * PAINT.length)];
    gb.quad([x - gw / 2, gy, z + 0.01], [x + gw / 2, gy, z + 0.01], [x + gw / 2, gy + gh, z + 0.01], [x - gw / 2, gy + gh, z + 0.01], mul(0x2a2c30, 1));
    // A tag: a few bold strokes in loud paint over a dark panel.
    for (let s = 0; s < 4; s++) {
      const sx = x - gw / 2 + 0.25 + r() * (gw - 0.8);
      const c = s === 0 ? c0 : PAINT[Math.floor(r() * PAINT.length)];
      bar(gb, sx, gy + 0.2 + r() * 0.2, sx + (r() - 0.3) * 0.9, gy + gh - 0.2 - r() * 0.2, z + 0.02, 0.15 + r() * 0.1, c);
    }
  }
}

// ------------------------------------------------------------------ a stretch's own things (Fx)

export interface SmokeSource {
  x: number;
  y: number;
  z: number;
  /** Chimney mouth radius (m). */
  r: number;
  kind: 'smoke' | 'steam' | 'flare';
}

/** What a stretch collects while it is drawn, beyond the town kit's builders. */
export interface Fx {
  /** Unlit and steadily bright at night (tubes, flames): flickers as a whole. */
  glow: GB;
  /** Translucent light shafts. */
  shafts: GB;
  smoke: SmokeSource[];
  cones: { x: number; y: number; z: number }[];
  /** Parts of cranes that turn on their mast (WP5): drawn about the mast axis at (x, y, z), turned by `rot`, swung by `amp` rad. */
  swing: Swing[];
}

export interface Swing {
  x: number;
  y: number;
  z: number;
  rot: number;
  amp: number;
  /** Seconds for one swing there and back. */
  period: number;
  phase: number;
  gb: GB;
}

export const newFx = (): Fx => ({ glow: new GB(), shafts: new GB(), smoke: [], cones: [], swing: [] });

// ------------------------------------------------------------------ materials (shared, never disposed)

const mats = new Map<string, THREE.ShaderMaterial>();
export function sharedMat(key: string, make: () => THREE.ShaderMaterial): THREE.ShaderMaterial {
  let m = mats.get(key);
  if (!m) mats.set(key, (m = make()));
  return m;
}

/** Flickering things: tubes, flames, furnace glow. Its `uTexGain` is animated by `flicker()`. */
export const glowMaterial = () => sharedMat('glow', () => retroMaterial({ unlit: true, side: THREE.DoubleSide, atlas: surfaceAtlas(), texGain: 1.6 }));
/** Light shafts: unlit, see-through. */
export const shaftMaterial = () => sharedMat('shaft', () => retroMaterial({ unlit: true, side: THREE.DoubleSide, atlas: surfaceAtlas(), texGain: 1.7, opacity: 0.16 }));
export const smokeMaterial = () => sharedMat('smoke', () => retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas(), opacity: 0.62 }));

/** Moves the flicker of every glowing thing on (called once a frame). */
export function flicker(time: number): void {
  const m = mats.get('glow');
  if (!m) return;
  // A mains buzz with the odd stutter, as a fluorescent tube in a dead hall.
  const stutter = Math.sin(time * 37) * Math.sin(time * 11.3) > 0.82 ? 0.45 : 1;
  m.uniforms.uTexGain.value = 1.45 * stutter + 0.15 * Math.sin(time * 7.7);
}

export { beam };

/** Lower graphics settings draw less of the extras (machinery, skyline, cargo), as the kit drops its third row. */
/** The car hits something round at (x, z): radius, height above the ground (WP7; added once per stretch). */
export type Solid = (x: number, z: number, r: number, h: number) => void;

export const lowGraphics = (): boolean => settings.graphics !== 'high';
