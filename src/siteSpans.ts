// The decks and tunnels of a generated works in the open (worksSpans.ts), drawn:
// girders, cross beams, posts and bracing; ceilings, portals and lamps, and the
// light under ground. One way of building them to a works.

import { ROAD_LIFT } from './ground';
import { FILM } from './siteGround';
import type { Ground } from './siteGround';
import { lightOf } from './siteKit';
import type { Lamp, SiteEnv } from './siteKit';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import { ST } from './siteTiles';
import { SPAN, inTunnel } from './worksSpans';
import type { Spans, Tunnel } from './worksSpans';

type Only = (x: number, z: number) => boolean;

/** Every so many metres of tunnel hangs a lamp, by turns left and right. */
const LAMPS = 9;

const spot = (t: Tunnel, u: number, y: number, v: number): V => {
  const [c, s] = [Math.cos(t.rot), Math.sin(t.rot)];
  return [t.x + u * c + v * s, y, t.z - u * s + v * c];
};
const lampsOf = (t: Tunnel): V[] => {
  const n = Math.max(2, Math.round((t.hl * 2) / LAMPS));
  return Array.from({ length: n }, (_, k) => spot(t, (k % 2 ? 1 : -1) * (t.hw - 0.5), t.y1 - 0.5, -t.hl + (t.hl * 2 * (k + 0.5)) / n));
};

/** The light in the tunnels: lamps, and what comes in at both ends. Out of them [-1, 0, 0], as the open sky is written. */
export function tunnelLight(spans: Spans, env: SiteEnv): ((p: V, n: V) => V) | null {
  if (!spans.tunnels.length) return null;
  const all = spans.tunnels.map((t) => {
    const L: Lamp[] = lampsOf(t).map((p) => ({ p, d: [0, -1, 0], c: [19, 14.5, 9], r2: 6 }));
    const sky: V = [env.ambient[0] + env.sun[0] * 0.3, env.ambient[1] + env.sun[1] * 0.3, env.ambient[2] + env.sun[2] * 0.3];
    for (const e of [-1, 1]) {
      const into = spot(t, 0, 0, -e);
      L.push({ p: spot(t, 0, (t.y0 + t.y1) / 2, e * t.hl), d: [into[0] - t.x, 0, into[2] - t.z], c: [sky[0] * 22, sky[1] * 22, sky[2] * 22], r2: 14 });
    }
    return { t, f: lightOf(env, L, 0.55) };
  });
  return (p, n) => {
    for (const { t, f } of all) if (inTunnel(t, p[0], p[1], p[2], 0.45)) return f(p, n);
    return [-1, 0, 0];
  };
}

export function drawSpans(sk: Skin, ground: Ground, s: Spans, seed: number, near: boolean, only: Only, light: ((p: V, n: V) => V) | null): void {
  const way = seed % 3;
  const paint = [0x6a7a80, 0xa8a498, 0x8a5a44][way];
  const [tile, dark] = way === 1 ? [ST.CONC, 0x98948a] : [ST.STEEL, shade(paint, 0.72)];
  for (const a of s.decks) {
    const m = a.poly.reduce((q, p) => [q[0] + p[0] / a.poly.length, q[1] + p[1] / a.poly.length], [0, 0]);
    if (!only(m[0], m[1])) continue;
    const y = (x: number, z: number) => a.y + a.gx * (x - a.poly[0][0]) + a.gz * (z - a.poly[0][1]);
    sk.set(way === 1 ? ST.CONC : ST.SHEET, way === 1 ? 0x8c887e : 0x6e7274).poly(a.poly.map(([x, z]): V => [x, y(x, z) - 0.3, z]), [0, -1, 0]);
    if (!near) continue;
    // Beams across, under it: parallel to its shorter sides.
    const [p, q, r] = a.poly;
    const [l0, l1] = [Math.hypot(q[0] - p[0], q[1] - p[1]), Math.hypot(r[0] - q[0], r[1] - q[1])];
    const slope = Math.abs(a.gx) + Math.abs(a.gz) > 1e-4;
    const alongPQ = slope ? Math.abs(y(...q) - y(...p)) > Math.abs(y(...r) - y(...q)) : l0 > l1;
    const [o, u, v] = alongPQ ? [p, q, a.poly[3] ?? r] : [q, r, p];
    const n = Math.max(1, Math.round((alongPQ ? l0 : l1) / 2.6));
    sk.set(tile, dark);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const c: [number, number] = [o[0] + (u[0] - o[0]) * t, o[1] + (u[1] - o[1]) * t];
      const e: [number, number] = [c[0] + v[0] - o[0], c[1] + v[1] - o[1]];
      sk.beam([c[0], y(...c) - 0.42, c[1]], [e[0], y(...e) - 0.42, e[1]], 0.16, 0.24);
    }
  }
  for (const g of s.girders) {
    if (!only((g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2)) continue;
    const N: V = [g.n[0], 0, g.n[1]];
    const L = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
    const P = (t: number, up: number, out: number): V => [g.a[0] + (g.b[0] - g.a[0]) * t + g.n[0] * out, g.ya + (g.yb - g.ya) * t + up, g.a[1] + (g.b[1] - g.a[1]) * t + g.n[1] * out];
    const face = (up0: number, up1: number, out: number, sg = 1) => sk.poly([P(0, up0, out), P(1, up0, out), P(1, up1, out), P(0, up1, out)], [N[0] * sg, 0, N[2] * sg]);
    sk.set(way === 1 ? ST.CONC : ST.STEEL, paint);
    face(-SPAN, ROAD_LIFT, 0.02);
    if (near) face(-SPAN, -0.3, -0.12, -1);
    // Its flanges.
    sk.set(way === 1 ? ST.CONC : ST.STEEL, shade(paint, 1.12)).poly([P(0, 0.05, -0.1), P(1, 0.05, -0.1), P(1, 0.05, 0.14), P(0, 0.05, 0.14)], [0, 1, 0]);
    sk.poly([P(0, -SPAN, -0.18), P(1, -SPAN, -0.18), P(1, -SPAN, 0.14), P(0, -SPAN, 0.14)], [0, -1, 0]);
    face(-0.06, 0.05, 0.14);
    if (near && way !== 1) {
      const n = Math.max(1, Math.round(L / 1.7));
      sk.set(ST.STEEL, shade(paint, 0.86));
      for (let k = 0; k <= n; k++) sk.beam(P(k / n, -SPAN, 0.07), P(k / n, 0, 0.07), 0.08, 0.1);
    }
    // Where the way leads off its end: black and yellow, to be seen in time.
    if (g.lip) {
      const n = Math.max(2, Math.round(L / 0.9));
      const rot = Math.atan2(g.n[0], g.n[1]);
      for (let k = 0; k < n; k++) {
        const hex = k % 2 ? 0x1c1c1e : 0xe8b820;
        sk.set(ST.PANEL, hex).poly([P(k / n, -0.5, 0.05), P((k + 1) / n, -0.5, 0.05), P((k + 1) / n, 0, 0.05), P(k / n, 0, 0.05)], N);
        const m = P((k + 0.5) / n, 0, -0.45);
        ground.patch(FILM.PAINT, m[0], m[2], L / n + 0.02, 0.7, rot, () => m[1], 1, hex, undefined, 0.02);
      }
    }
  }
  for (const p of s.posts) {
    if (!only(p.x, p.z)) continue;
    const H = p.y1 - p.y0;
    const rot = Math.atan2(p.n[0], p.n[1]);
    sk.at(p.x, p.y0, p.z, rot);
    if (way === 1) sk.set(ST.CONC, 0xaaa69a).box(0, H / 2 - 0.2, 0, 0.6, H + 0.4, 0.6, 12);
    else {
      sk.set(ST.STEEL, paint);
      if (near) {
        sk.box(0, H / 2, 0, 0.1, H, 0.3, 12);
        for (const o of [-1, 1]) sk.box(0, H / 2, o * 0.17, 0.34, H, 0.05, 12);
      } else sk.box(0, H / 2, 0, 0.3, H, 0.34, 12);
      if (near && H > 2.6) sk.beam([0, H - 1.2, 0.1], [0, H - 0.05, 1.2], 0.12);
    }
    if (near) {
      sk.set(ST.CONC, 0x8e8a80).box(0, 0.12, 0, 0.8, 0.5, 0.8);
      sk.set(ST.STEEL, 0xe0b428).box(0, 1.1, 0, way === 1 ? 0.63 : 0.38, 0.8, way === 1 ? 0.63 : 0.42, 12);
    }
    sk.at();
  }
  // Braces between posts that face each other.
  if (near && way !== 1)
    s.posts.forEach((p, i) => {
      if (!only(p.x, p.z)) return;
      const q = s.posts.find((o, j) => j > i && p.n[0] * o.n[0] + p.n[1] * o.n[1] < -0.9 && Math.abs((o.x - p.x) * p.n[1] - (o.z - p.z) * p.n[0]) < 1.5 && Math.hypot(o.x - p.x, o.z - p.z) < 11 && Math.abs(o.y1 - p.y1) < 0.8);
      if (!q || p.y1 - p.y0 < 2.5) return;
      sk.set(ST.STEEL, shade(paint, 0.9)).beam([p.x, p.y1 - 0.15, p.z], [q.x, q.y1 - 0.15, q.z], 0.2, 0.3);
    });
  // ---- tunnels
  const old = sk.light;
  for (const t of s.tunnels) {
    if (!only(t.x, t.z)) continue;
    sk.light = light;
    const cut = sk.cut;
    sk.cut = near ? 2.4 : 6;
    sk.set(ST.CONC, 0x9a968a).poly([spot(t, -t.hw, t.y1, -t.hl), spot(t, t.hw, t.y1, -t.hl), spot(t, t.hw, t.y1, t.hl), spot(t, -t.hw, t.y1, t.hl)], [0, -1, 0]);
    sk.cut = cut;
    if (near) {
      const n = Math.max(1, Math.round((t.hl * 2) / 4.5));
      sk.set(ST.CONC, 0x868278);
      for (let k = 1; k < n; k++) {
        const v = -t.hl + (t.hl * 2 * k) / n;
        sk.beam(spot(t, -t.hw, t.y1 - 0.12, v), spot(t, t.hw, t.y1 - 0.12, v), 0.4, 0.24);
        for (const u of [-1, 1]) sk.beam(spot(t, u * (t.hw - 0.12), t.y0 - 0.1, v), spot(t, u * (t.hw - 0.12), t.y1, v), 0.4, 0.24);
      }
      // A pipe and a cable tray along the walls.
      sk.set(ST.SEAM, 0xa86a4a).tube(spot(t, t.hw - 0.34, t.y1 - 0.42, -t.hl), spot(t, t.hw - 0.34, t.y1 - 0.42, t.hl), 0.13, 0.13, 7);
      sk.set(ST.STEEL, 0x6a7074).beam(spot(t, -t.hw + 0.3, t.y1 - 0.36, -t.hl), spot(t, -t.hw + 0.3, t.y1 - 0.36, t.hl), 0.34, 0.06);
      for (const p of lampsOf(t)) {
        sk.set(ST.STEEL, 0x3a4044).box(p[0], p[1] + 0.2, p[2], 0.34, 0.16, 0.34, 0);
        sk.glow = [2.5, 2, 1.25];
        sk.set(ST.PANEL, 0xfff0d0).box(p[0], p[1] + 0.05, p[2], 0.24, 0.16, 0.24, 4);
        sk.glow = null;
      }
    }
    sk.light = old;
    // Its mouths: a lintel in warning stripes.
    for (const e of [-1, 1]) {
      const n = 10;
      const out = spot(t, 0, 0, e);
      for (let k = 0; k < n; k++) {
        const [u0, u1] = [-t.hw + (t.hw * 2 * k) / n, -t.hw + (t.hw * 2 * (k + 1)) / n];
        const v = e * (t.hl + 0.03);
        sk.set(ST.PANEL, k % 2 ? 0x26262a : 0xe0b428).poly([spot(t, u0, t.y1 - 0.02, v), spot(t, u1, t.y1 - 0.02, v), spot(t, u1, t.y1 + 0.42, v), spot(t, u0, t.y1 + 0.42, v)], [out[0] - t.x, 0, out[2] - t.z]);
      }
    }
  }
  sk.light = old;
}
