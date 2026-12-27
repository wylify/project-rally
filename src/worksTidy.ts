// The markers of a works, tidied up once everything stands: no line of them runs through a truck, a stack or a
// tower (what stands there stops a car just as well), none sticks out past the one it meets, none lies on another.
// Nothing here opens a way: a line is only cut where something else is solid.

import type { SiteMarker } from './siteTypes';

type P3 = [number, number, number];
/** Finest step along a line, shortest piece worth keeping, longest end trimmed back to a line it crosses (m). */
const [STEP, SHORT, STUB] = [0.25, 0.9, 1.6];
/** How near a line comes to what stands there: both are as thick as they are (m). */
export const BESIDE = 0.32;
/** How far a wall may stick out past a line of loose barriers, and the gap those leave where it runs on (m). */
const [PAST, GAP] = [6, 0.55];
/** How near a line lies on another of its direction (m). */
const ON = 1.1;

/** Lines that spring from one wall beside each other: how long the needless one is at most, how near the other begins, how far apart they point (cosine), how long a scrap on its end is at most. */
const [FAN, ROOT, SPREAD, SCRAP] = [7, 3.6, 0.7, 3.5];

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
const reach = (p: P3, s: Seg): number => {
  const [dx, dz] = [p[0] - s.a[0], p[2] - s.a[2]];
  const t = Math.max(0, Math.min(s.L, dx * s.ux + dz * s.uz));
  return Math.hypot(dx - s.ux * t, dz - s.uz * t);
};
const mix = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** `real`: the same markers at their real heights. `taken`: does something solid stand at (x, z), at height y? */
export function tidyMarkers<M extends SiteMarker>(markers: readonly M[], real: readonly SiteMarker[], taken: (x: number, y: number, z: number) => boolean): M[] {
  const out: M[] = [];
  /** The same at their real heights. */
  const outUp: (readonly P3[])[] = [];
  const kept: Seg[] = [];
  const hard = real.map((m, i) => (m.solid ? segsOf(m.pts, i) : [])).flat();
  const loose = real.map((m, i) => (m.kind === 'plastic' && !m.solid ? segsOf(m.pts, i) : [])).flat();
  const order = markers.map((_, k) => k).sort((a, b) => Number(markers[a].kind === 'plastic' && !markers[a].solid) - Number(markers[b].kind === 'plastic' && !markers[b].solid));
  order.forEach((k) => {
    const m = markers[k];
    const up = real[k].pts;
    if (m.kind === 'board') {
      const c = mix(up[0], up[up.length - 1], 0.5);
      if (!taken(c[0], c[1], c[2])) out.push(m), outUp.push(up);
      return;
    }
    // (A bank of rubble runs on into whatever it meets.)
    if (m.kind === 'berm' || m.pts.length < 2) {
      out.push(m), outUp.push(up);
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
      if (m.kind === 'plastic' && !m.solid)
        for (const s of kept) {
          const [dx, dz] = [p[0] - s.a[0], p[2] - s.a[2]];
          const t = Math.max(0, Math.min(s.L, dx * s.ux + dz * s.uz));
          if (Math.hypot(dx - s.ux * t, dz - s.uz * t) < GAP && Math.abs(p[1] - s.a[1]) < 0.6) return false;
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
      // (Loose barriers bound the way: what of a wall sticks out through them bars nothing, unless it meets something there.)
      if (m.solid && s && !hard.some((o) => o.m !== k && Math.abs(o.a[1] - from[1]) < 0.6 && reach(from, o) < 0.8) && ![0, 1, 2, 3, 4, 5, 6, 7].some((q) => taken(from[0] + Math.cos(q * 0.785) * 0.8, from[1], from[2] + Math.sin(q * 0.785) * 0.8)))
        for (const o of loose) {
          const det = s.ux * o.uz - s.uz * o.ux;
          if (Math.abs(det) < 0.35 || Math.abs(o.a[1] - from[1]) > 0.6) continue;
          const [dx, dz] = [o.a[0] - from[0], o.a[2] - from[2]];
          const [t, u] = [(dx * o.uz - dz * o.ux) / det, (dx * s.uz - dz * s.ux) / det];
          if (t > 0.1 && t < Math.min(PAST, s.L * 0.6) && u > 0 && u < o.L) cut = Math.max(cut, t + GAP);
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
      out.push(m), outUp.push(up);
      if (m.solid) kept.push(...segsOf(up, k));
      return;
    }
    for (const [l, s] of pieces) {
      if (segsOf(s, k).reduce((d, q) => d + q.L, 0) < SHORT) continue;
      out.push({ ...m, pts: l }), outUp.push(s);
      if (m.solid) kept.push(...segsOf(s, k));
    }
  });
  return unfan(out, outUp);
}

/** Without the short lines that spring from a wall right beside a longer one of nearly their direction: behind them is only the corner between the two. */
function unfan<M extends SiteMarker>(list: M[], up: readonly (readonly P3[])[]): M[] {
  const lines = list.map((m, i) => (m.solid && m.kind !== 'berm' && m.pts.length > 1 ? { i, segs: segsOf(up[i], i) } : null)).filter((l) => l && l.segs.length) as { i: number; segs: Seg[] }[];
  const len = new Map(lines.map((l) => [l.i, l.segs.reduce((d, q) => d + q.L, 0)]));
  const gone = new Set<number>();
  const near = (p: P3, s: Seg): number => {
    const [dx, dz] = [p[0] - s.a[0], p[2] - s.a[2]];
    const t = Math.max(0, Math.min(s.L, dx * s.ux + dz * s.uz));
    return Math.hypot(dx - s.ux * t, dz - s.uz * t);
  };
  /** Its two ends, each with the direction away from it. */
  const ends = (i: number) => {
    const u = up[i];
    return ([[0, u.length - 1], [u.length - 1, 0]] as const).map(([a, b]) => {
      const L = Math.hypot(u[b][0] - u[a][0], u[b][2] - u[a][2]) || 1;
      return { p: u[a], x: (u[b][0] - u[a][0]) / L, z: (u[b][2] - u[a][2]) / L };
    });
  };
  for (const { i } of [...lines].sort((a, b) => len.get(a.i)! - len.get(b.i)!)) {
    const mine = len.get(i)!;
    if (mine > FAN) break;
    const [e0, e1] = ends(i);
    for (const [e, tip] of [[e0, e1], [e1, e0]]) {
      const others = lines.filter((o) => o.i !== i && !gone.has(o.i) && Math.abs(up[o.i][0][1] - e.p[1]) < 1);
      // (An end that meets something closes a gap there; a scrap hanging on it goes along with it.)
      const met = others.filter((o) => o.segs.some((s) => near(tip.p, s) < 0.6));
      const scrap = (o: { i: number }) => len.get(o.i)! < SCRAP && ends(o.i).some((q) => !lines.some((l) => l.i !== o.i && l.i !== i && !gone.has(l.i) && l.segs.some((s) => near(q.p, s) < 0.6)) && Math.hypot(q.p[0] - tip.p[0], q.p[2] - tip.p[2]) > 0.6);
      if (!met.every(scrap)) continue;
      const beside = others.find((o) => len.get(o.i)! > mine && ends(o.i).some((q) => Math.hypot(q.p[0] - e.p[0], q.p[2] - e.p[2]) < ROOT && q.x * e.x + q.z * e.z > SPREAD));
      if (!beside || !others.some((o) => o !== beside && o.segs.some((s) => near(e.p, s) < ROOT / 2 && Math.abs(s.ux * e.x + s.uz * e.z) < 0.97))) continue;
      gone.add(i);
      for (const o of met) gone.add(o.i);
      break;
    }
  }
  return gone.size ? list.filter((_, i) => !gone.has(i)) : list;
}
