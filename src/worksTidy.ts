// The markers of a works, tidied up once everything stands: no line of them runs through a truck, a stack or a
// tower (what stands there stops a car just as well), none sticks out past the one it meets, none lies on another.
// Nothing here opens a way: a line is only cut where something else is solid.

import type { SiteMarker } from './siteTypes';

type P3 = [number, number, number];
/** Finest step along a line, shortest piece worth keeping, longest end trimmed back to a line it crosses (m). */
const [STEP, SHORT, STUB] = [0.25, 0.9, 1.6];
/** How near a line lies on another of its direction (m). */
const ON = 1.1;

interface Seg { a: P3; ux: number; uz: number; L: number; m: number }
const segsOf = (pts: readonly P3[], m: number): Seg[] => {
  const out: Seg[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (L > 0.05) out.push({ a, ux: (b[0] - a[0]) / L, uz: (b[2] - a[2]) / L, L, m });
  }
  return out;
};
const mix = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** `real`: the same markers at their real heights. `taken`: does something solid stand at (x, z), at height y? */
export function tidyMarkers<M extends SiteMarker>(markers: readonly M[], real: readonly SiteMarker[], taken: (x: number, y: number, z: number) => boolean): M[] {
  const out: M[] = [];
  const kept: Seg[] = [];
  const hard = real.map((m, i) => (m.solid ? segsOf(m.pts, i) : [])).flat();
  markers.forEach((m, k) => {
    const up = real[k].pts;
    if (m.kind === 'board') {
      const c = mix(up[0], up[up.length - 1], 0.5);
      if (!taken(c[0], c[1], c[2])) out.push(m);
      return;
    }
    // (A bank of rubble runs on into whatever it meets.)
    if (m.kind === 'berm' || m.pts.length < 2) {
      out.push(m);
      if (m.solid) kept.push(...segsOf(up, k));
      return;
    }
    const free = (p: P3, ux: number, uz: number): boolean => {
      if (taken(p[0], p[1], p[2])) return false;
      if (m.solid)
        for (const s of kept) {
          if (Math.abs(ux * s.ux + uz * s.uz) < 0.96) continue;
          const [dx, dz] = [p[0] - s.a[0], p[2] - s.a[2]];
          const t = dx * s.ux + dz * s.uz;
          if (t >= 0 && t <= s.L && Math.abs(dx * s.uz - dz * s.ux) < ON && Math.abs(p[1] - s.a[1]) < 0.4) return false;
        }
      return true;
    };
    // How much of its first and last length sticks out past a line across it.
    const stub = (from: P3, to: P3): number => {
      const [s] = segsOf([from, to], k);
      let cut = 0;
      if (m.solid && s)
        for (const o of hard) {
          const det = s.ux * o.uz - s.uz * o.ux;
          if (o.m === k || Math.abs(det) < 0.35 || Math.abs(o.a[1] - from[1]) > 0.6) continue;
          const [dx, dz] = [o.a[0] - from[0], o.a[2] - from[2]];
          const [t, u] = [(dx * o.uz - dz * o.ux) / det, (dx * s.uz - dz * s.ux) / det];
          if (t > 0.1 && t < Math.min(STUB, s.L - SHORT) && u > 0.3 && u < o.L - 0.3) cut = Math.max(cut, t);
        }
      return cut;
    };
    const last = up.length - 1;
    const [head, tail] = [stub(up[0], up[1]), stub(up[last], up[last - 1])];
    let [line, seen]: [P3[], P3[]] = [[], []];
    let whole = true;
    const pieces: [P3[], P3[]][] = [];
    const flush = () => {
      if (line.length > 1) pieces.push([line, seen]);
      [line, seen] = [[], []];
    };
    for (let i = 1; i <= last; i++) {
      const [a, b] = [up[i - 1], up[i]];
      const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (L < 0.05) continue;
      const n = Math.max(1, Math.ceil(L / STEP));
      for (let q = 0; q < n; q++) {
        const [t0, t1] = [q / n, (q + 1) / n];
        const ok = !(i === 1 && t0 * L < head) && !(i === last && (1 - t1) * L < tail) && free(mix(a, b, (t0 + t1) / 2), (b[0] - a[0]) / L, (b[2] - a[2]) / L);
        if (!ok) {
          whole = false;
          flush();
          continue;
        }
        const put = (t: number) => (line.push(mix(m.pts[i - 1], m.pts[i], t)), seen.push(mix(a, b, t)));
        if (!line.length) put(t0);
        // (Straight on: only its end moves.)
        else if (q > 0 && line.length > 1) line.pop(), seen.pop();
        put(t1);
      }
    }
    flush();
    if (whole) {
      out.push(m);
      if (m.solid) kept.push(...segsOf(up, k));
      return;
    }
    for (const [l, s] of pieces) {
      if (segsOf(s, k).reduce((d, q) => d + q.L, 0) < SHORT) continue;
      out.push({ ...m, pts: l });
      if (m.solid) kept.push(...segsOf(s, k));
    }
  });
  return out;
}
