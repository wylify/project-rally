// Shape rules shared by the fixed stages and the endless track: how wide the
// road is along its length, and where the trees stand. Nothing here may follow
// the road or a field at a fixed distance, or it reads as a planted row.

import { clamp, fbm, lerp, smoothstep } from './noise';

/** Half width at the gantries (start, splits, finish), which are a fixed size. */
const GANTRY_HALF = 3.6;

/** Road half width at sample `i`: long swells between tight and open
 *  stretches with a shorter wobble on top. [w0, w1] is the stage's typical
 *  range; pinches and wide spots go a bit beyond it. */
export function roadHalfAt(i: number, seed: number, w0: number, w1: number): number {
  const lo = Math.max(2.55, w0 - 0.45);
  const hi = Math.min(4.9, w1 + 0.7);
  const k = 0.47 + fbm(i / 210, 1.3, seed + 51, 2) * 0.85 + fbm(i / 62, 5.9, seed + 57, 2) * 0.65;
  return lerp(lo, hi, clamp(k, 0, 1));
}

/** Eases width `w` at sample `i` to the gantry width around sample `mark`. */
export function easeToGantry(w: number, i: number, mark: number): number {
  return lerp(w, GANTRY_HALF, smoothstep(55, 12, Math.abs(i - mark)));
}

/** Gantry width from the run-up to just past the start line, then free. */
export function easeFromStart(w: number, i: number, start: number): number {
  return lerp(w, GANTRY_HALF, smoothstep(55, 12, i - start));
}

/** Scatters trees (and rocks) beside the road from sample `from` to `to`, in
 *  loose groves with gaps between them. The near edge of the woods wanders in
 *  and out. `put` gets a position along the road and metres beyond its edge. */
export function scatterRoadside(
  rng: () => number,
  seed: number,
  spacing: number,
  from: number,
  to: number,
  put: (s: number, side: number, off: number) => void,
): void {
  const MIN = 4.3;
  for (let s = from + rng() * spacing; s < to; s += spacing * (0.3 + rng() * 1.4)) {
    for (const side of [-1, 1]) {
      const grove = smoothstep(-0.3, 0.25, fbm(s / 48, side * 7.3, seed + 91, 2));
      if (rng() > 0.2 + 0.7 * grove) continue;
      const edge = MIN + Math.max(0, fbm(s / 34, side * 3.1 + 11, seed + 93, 2) + 0.15) * 15;
      const at = s + (rng() - 0.5) * spacing * 1.8;
      const off = edge + rng() * rng() * 3 + Math.pow(rng(), 1.7) * 30;
      put(at, side, off);
      // Companions bunched around it.
      for (let c = Math.floor(rng() * grove * 2.6); c > 0; c--) put(at + (rng() - 0.5) * 11, side, Math.max(MIN, off + (rng() - 0.4) * 8));
    }
  }
}

/** How close to the road the background forest comes at (x, z). */
export function forestEdgeAt(seed: number, x: number, z: number): number {
  return 10.5 + 14 * smoothstep(-0.35, 0.35, fbm(x / 26, z / 26, seed + 97, 2));
}

/** 0..1 noise that roughens the outline of clearings (fields, villages). */
export function ragAt(seed: number, x: number, z: number): number {
  return smoothstep(-0.4, 0.4, fbm(x / 19, z / 19, seed + 101, 2));
}
