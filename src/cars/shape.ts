// The curves that define a body, shared by the mesh builder and the painter.

import type { CarSpec, P2 } from './specs';

export const WHEEL_Z = [1.27, -1.25];
export const WHEEL_X = 0.79;
export const WHEEL_R = 0.33;
export const WHEEL_Y = -0.25;
export const ARCH_R = 0.405;
export const FLOOR = -0.36;
/** How far inside the body side the windows start. */
export const SHOULDER_IN = 0.085;

export interface Extents {
  zMin: number;
  zMax: number;
}

export const extentsOf = (s: CarSpec): Extents => ({ zMin: s.profile[0][0], zMax: s.profile[s.profile.length - 1][0] });

/** Monotone cubic interpolation: smooth curves that never overshoot the keys. */
export function pchip(keys: readonly number[][], col: number, z: number): number {
  const n = keys.length;
  if (z <= keys[0][0]) return keys[0][col];
  if (z >= keys[n - 1][0]) return keys[n - 1][col];
  let i = 0;
  while (z > keys[i + 1][0]) i++;
  const slope = (k: number) => (keys[k + 1][col] - keys[k][col]) / (keys[k + 1][0] - keys[k][0]);
  const tangent = (k: number) => {
    if (k === 0) return slope(0);
    if (k === n - 1) return slope(n - 2);
    const a = slope(k - 1);
    const b = slope(k);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = keys[i + 1][0] - keys[i][0];
  const t = (z - keys[i][0]) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * keys[i][col] + (t3 - 2 * t2 + t) * h * tangent(i) + (-2 * t3 + 3 * t2) * keys[i + 1][col] + (t3 - t2) * h * tangent(i + 1);
}

export function section(s: CarSpec, z: number): { belt: number; deck: number; hw: number; sill: number } {
  return { belt: pchip(s.profile, 1, z), deck: pchip(s.profile, 2, z), hw: pchip(s.profile, 3, z), sill: pchip(s.profile, 4, z) };
}

/** Extra width over a wheel at z. */
export function flareAt(s: CarSpec, z: number): number {
  let f = 0;
  const r = s.archR ?? ARCH_R;
  for (const wz of WHEEL_Z) {
    const d = Math.abs(z - wz);
    const t = s.boxFlares ? (r + 0.13 - d) / 0.07 : (r + 0.28 - d) / 0.3;
    const k = Math.min(1, Math.max(0, t));
    f = Math.max(f, k * k * (3 - 2 * k));
  }
  return f * s.flare;
}

/** Lower edge of the body side: the sill, cut up into the wheel arches. */
export function lowEdge(s: CarSpec, z: number): number {
  let y = section(s, z).sill;
  const r = s.archR ?? ARCH_R;
  for (const wz of WHEEL_Z) {
    const d = z - wz;
    if (Math.abs(d) < r) y = Math.max(y, WHEEL_Y + Math.sqrt(r * r - d * d));
  }
  return y;
}

/** Height of the greenhouse silhouette at z (never below the belt). */
export function roofLine(s: CarSpec, z: number): number {
  const line: P2[] = s.cabin.line;
  const belt = section(s, z).belt;
  if (z <= line[0][0] || z >= line[line.length - 1][0]) return belt;
  return Math.max(belt, pchip(line, 1, z));
}

/** Half-width of the greenhouse's upper edge at z. */
export function roofHalf(s: CarSpec, z: number): number {
  const { belt, hw } = section(s, z);
  const base = hw - SHOULDER_IN;
  const top = Math.max(...s.cabin.line.map((p) => p[1]));
  const t = Math.min(1, Math.max(0, (roofLine(s, z) - belt) / (top - belt)));
  return base + (s.cabin.roofHalfW - base) * Math.pow(t, s.tumble ?? 0.9);
}

export const cabinRange = (s: CarSpec): P2 => [s.cabin.line[0][0], s.cabin.line[s.cabin.line.length - 1][0]];
