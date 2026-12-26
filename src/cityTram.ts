// Trams of the Hong Kong stages: narrow double-deckers of our own on two tracks
// beside the avenue, behind a railing (the strip: `TRAM` in cityHill.ts). They
// come out of one side street, run along the avenue with stops, and leave by
// another; the driven road never meets a track. Everything about where they are
// follows from the time alone, so nothing can drift or collide.

import * as THREE from 'three';
import { SURF, surfaceAtlas } from './atlas';
import { WHITE, artSheet, flatRect } from './cityArt';
import type { CityPlan, CityStreet } from './cityBlocks';
import { TRAM } from './cityHill';
import { Sheet } from './cityHouses';
import { onStreet } from './cityStreets';
import { Drape, onGround, type DV } from './ground';
import { clamp, lerp, mulberry32 } from './noise';
import { glowCard } from './onsenGlow';
import { movingLamps, type PassLamp } from './passLights';
import { retroMaterial } from './retro';
import type { Stage } from './stage';
import { GB } from './structures';

type V3 = [number, number, number];

export const TRAM_L = 8.6;
export const TRAM_W = 2;
export const TRAM_H = 4.35;
const GAUGE = 0.53;
const TOP_SPEED = 9;
const DWELL = 13;
/** Seconds from one tram to the next on a track. */
const EVERY = 36;
const TICK = 0.25;
const WIRE = 5.6;

export interface TramPath {
  /** A point every metre. */
  x: number[];
  y: number[];
  z: number[];
  /** Way along it in metres at every TICK of a tram's journey. */
  at: Float32Array;
  /** Metres along it where trams stand. */
  stops: number[];
}
export interface TramPlan {
  /** The near track (the road's own way) and the far one. */
  paths: [TramPath, TramPath];
  /** Seconds the far track's timetable is shifted by: so that two trams never meet on a corner. */
  shift: number;
  /** Road samples: the two side streets' mouths, and the stops. */
  a: number;
  b: number;
  stops: number[];
  streets: [CityStreet, CityStreet];
}

interface Host {
  xs: number[];
  ys: number[];
  zs: number[];
  dxs: number[];
  dzs: number[];
  hw: Float32Array;
}

/** `o` metres out from the road's right edge at sample i. */
const beside = (r: Host, i: number, o: number): [number, number] => [r.xs[i] - r.dzs[i] * (r.hw[i] + o), r.zs[i] + r.dxs[i] * (r.hw[i] + o)];

/** The two tracks, or null if no fitting pair of side streets leads off. */
export function planTrams(road: Host, plan: CityPlan, zone: [number, number]): TramPlan | null {
  const all = plan.streets.flatMap((s) => s.mouths.filter((m) => m.side === 1 && m.i > zone[0] + 66 && m.i < zone[1] - 66 && s.half >= 2.6).map((m) => ({ s, m })));
  // (Far enough in for a tram to be out of sight, and no steps.)
  const fit = all.filter(({ s, m }) => {
    const L = s.at[s.at.length - 1];
    const long = m.way > 0 ? L - m.d : m.d;
    return long > 28 && !s.stairs.some(([p, q]) => (m.way > 0 ? p < m.d + 50 : q > m.d - 50));
  }).sort((p, q) => p.m.i - q.m.i);
  if (fit.length < 2) return null;
  const [A, B] = [fit[0], fit[fit.length - 1]];
  if (B.m.i - A.m.i < 300) return null;
  const down = ({ s, m }: (typeof fit)[number], o: number): [number, number][] => {
    // Outward from its mouth; `o` to the right of that way.
    const L = s.at[s.at.length - 1];
    const long = Math.min(m.way > 0 ? L - m.d : m.d, 95) - 3;
    const out: [number, number][] = [];
    for (let d = 0; d <= long; d++) {
      const p = onStreet(s, m.d + m.way * d, o * m.way);
      out.push([p.x, p.z]);
    }
    return out;
  };
  const along = (o: number, a: number, b: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = a; i <= b; i++) out.push(beside(road, i, o));
    return out;
  };
  // (Which half of a street each takes: so that the tracks never cross. The near one turns in a wider curve.)
  const apart = (s: CityStreet) => clamp(s.half - 1.15, 1.45, 2.5);
  const near = [...down(A, apart(A.s)).reverse(), ...along(TRAM.near, A.m.i, B.m.i), ...down(B, -apart(B.s))];
  const far = [...down(B, apart(B.s)).reverse(), ...along(TRAM.far, A.m.i, B.m.i).reverse(), ...down(A, -apart(A.s))];
  const span = B.m.i - A.m.i;
  const stops = [0.3, 0.68].map((f) => Math.round(A.m.i + span * f));
  const path = (raw: [number, number][], r: number): TramPath => {
    const p = rounded(even(raw), r);
    const x = p.map((q) => q[0]);
    const z = p.map((q) => q[1]);
    const h = p.map((q) => plan.ground(q[0], q[1]));
    // (Rides over small unevenness.)
    const y = h.map((_, k) => {
      let [s, n] = [0, 0];
      for (let d = -4; d <= 4; d++) if (h[k + d] !== undefined) [s, n] = [s + h[k + d], n + 1];
      return s / n + 0.07;
    });
    const at = stops.map((i) => {
      let [best, k0] = [Infinity, 0];
      const [sx, sz] = beside(road, i, 5);
      for (let k = 0; k < x.length; k++) {
        const d = (x[k] - sx) ** 2 + (z[k] - sz) ** 2;
        if (d < best) [best, k0] = [d, k];
      }
      return k0;
    }).sort((p2, q2) => p2 - q2);
    return { x, y, z, stops: at, at: journey(x, z, at) };
  };
  const paths: [TramPath, TramPath] = [path(near, 11), path(far, 7)];
  return { paths, shift: shiftFor(paths), a: A.m.i, b: B.m.i, stops, streets: [A.s, B.s] };
}

/** The shift of the far track's timetable that keeps trams furthest apart (it repeats every EVERY seconds). */
function shiftFor(paths: [TramPath, TramPath]): number {
  const o: TramPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, v: 0, s: 0 };
  // Three points of each body at every half second of a round.
  const seen = paths.map((p) => Array.from({ length: EVERY * 2 }, (_, t) => {
    const out: number[] = [];
    for (let k = 0; k < 30; k++) if (poseAt(p, t / 2, k, o)) for (const u of [-3, 0, 3]) out.push(o.x + Math.sin(o.yaw) * u, o.z + Math.cos(o.yaw) * u);
    return out;
  }));
  let [best, at] = [-1, 0];
  for (let s = 0; s < EVERY; s++) {
    let near = 1e9;
    for (let t = 0; t < EVERY * 2; t++) {
      const [a, b] = [seen[0][t], seen[1][(t + s * 2) % (EVERY * 2)]];
      for (let i = 0; i < a.length; i += 2) for (let j = 0; j < b.length; j += 2) near = Math.min(near, (a[i] - b[j]) ** 2 + (a[i + 1] - b[j + 1]) ** 2);
    }
    if (near > best + 0.01) [best, at] = [near, s];
  }
  return at;
}

/** The same line with a point every metre. */
function even(p: [number, number][]): [number, number][] {
  const out: [number, number][] = [p[0]];
  let left = 1;
  for (let k = 1; k < p.length; k++) {
    let [ax, az] = p[k - 1];
    const [bx, bz] = p[k];
    let l = Math.hypot(bx - ax, bz - az);
    while (l >= left) {
      [ax, az] = [lerp(ax, bx, left / l), lerp(az, bz, left / l)];
      out.push([ax, az]);
      l = Math.hypot(bx - ax, bz - az);
      left = 1;
    }
    left -= l;
  }
  return out;
}
/** Corners drawn round, `r` metres either way. */
function rounded(p: [number, number][], r: number): [number, number][] {
  let q = p;
  for (const w of [r, 3]) {
    const s = q;
    q = s.map((_, k) => {
      const m = Math.min(w, k, s.length - 1 - k);
      let [x, z] = [0, 0];
      for (let d = -m; d <= m; d++) [x, z] = [x + s[k + d][0], z + s[k + d][1]];
      return [x / (2 * m + 1), z / (2 * m + 1)];
    });
  }
  return even(q);
}

/** Where a tram is at every TICK: gently off and up to the stops, slowly round the corners. */
function journey(x: number[], z: number[], stops: number[]): Float32Array {
  const n = x.length;
  const most = new Float32Array(n).fill(TOP_SPEED);
  for (let k = 4; k < n - 4; k++) {
    const h = (i: number) => Math.atan2(x[i + 2] - x[i - 2], z[i + 2] - z[i - 2]);
    const t = Math.abs(Math.atan2(Math.sin(h(k + 2) - h(k - 2)), Math.cos(h(k + 2) - h(k - 2)))) / 4;
    most[k] = Math.min(TOP_SPEED, Math.sqrt(0.7 / Math.max(t, 1e-4)));
  }
  for (const s of stops) most[s] = 0;
  for (let k = n - 2; k >= 0; k--) most[k] = Math.min(most[k], Math.sqrt(most[k + 1] ** 2 + 2 * 0.8));
  const out: number[] = [];
  let [s, v, wait] = [0, 4, 0];
  let next = 0;
  while (s < n - 1.5) {
    out.push(s);
    if (wait > 0) {
      wait -= TICK;
      continue;
    }
    if (next < stops.length && stops[next] - s < 0.4) {
      s = stops[next++];
      [v, wait] = [0, DWELL];
      continue;
    }
    const limit = Math.max(0.5, next < stops.length ? Math.min(most[Math.floor(s)] || TOP_SPEED, Math.sqrt(2 * 0.8 * Math.max(0.05, stops[next] - s))) : most[Math.min(n - 1, Math.floor(s) + 1)] || TOP_SPEED);
    v = Math.min(limit, v + 0.8 * TICK);
    s += v * TICK;
  }
  return Float32Array.from(out);
}

export interface TramPose {
  x: number;
  y: number;
  z: number;
  /** Way it looks, its pitch, speed (m/s), and the metre of its path. */
  yaw: number;
  pitch: number;
  v: number;
  s: number;
}
/** Tram k (0, 1, ..) of a path at time t, or null while it is out of the city. */
export function poseAt(p: TramPath, t: number, k: number, out: TramPose): TramPose | null {
  const round = Math.ceil((p.at.length * TICK) / EVERY);
  if (k >= round) return null;
  const u = ((((t + k * EVERY) % (round * EVERY)) + round * EVERY) % (round * EVERY)) / TICK;
  const i = Math.floor(u);
  if (i + 1 >= p.at.length) return null;
  const s = lerp(p.at[i], p.at[i + 1], u - i);
  // Both bogies on the track.
  const on = (d: number): V3 => {
    const q = clamp(s + d, 0, p.x.length - 1.001);
    const j = Math.floor(q);
    return [lerp(p.x[j], p.x[j + 1], q - j), lerp(p.y[j], p.y[j + 1], q - j), lerp(p.z[j], p.z[j + 1], q - j)];
  };
  const [f, b] = [on(2.4), on(-2.4)];
  out.x = (f[0] + b[0]) / 2;
  out.y = (f[1] + b[1]) / 2;
  out.z = (f[2] + b[2]) / 2;
  out.yaw = Math.atan2(f[0] - b[0], f[2] - b[2]);
  out.pitch = Math.atan2(f[1] - b[1], Math.hypot(f[0] - b[0], f[2] - b[2]) || 1);
  out.v = (p.at[i + 1] - p.at[i]) / TICK;
  out.s = s;
  return out;
}

// ------------------------------------------------------------------ what stands still

const BED = 0x7d7870;
const RAIL = 0x9aa2a8;
const GREEN = 0x2f5a4c;

/** Tracks, island, stops, wires and railings. */
export function addTramway(root: THREE.Object3D, stage: Stage, night: boolean): void {
  const plan = stage.city;
  const T = plan?.trams;
  if (!plan || !T) return;
  const g = plan.ground;
  const col = new THREE.Color();
  const vert = (x: number, z: number, hex: number): DV => {
    col.setHex(hex);
    return { x, z, a: [col.r, col.g, col.b, x / 2, z / 2, hex === RAIL ? SURF.STEEL : SURF.STONE] };
  };
  const bed = new Drape(stage, 0.05, [3, 2, 1], 0.012);
  const rails = new Drape(stage, 0.062, [3, 2, 1], 0.012);
  const strip = (d: Drape, p: TramPath, o0: number, o1: number, hex: number, S: number) => {
    const at = (k: number, o: number): [number, number] => {
      const [a, b] = [Math.max(0, k - 1), Math.min(p.x.length - 1, k + 1)];
      const [dx, dz] = [p.x[b] - p.x[a], p.z[b] - p.z[a]];
      const l = Math.hypot(dx, dz) || 1;
      return [p.x[k] - (dz / l) * o, p.z[k] + (dx / l) * o];
    };
    for (let k = 0; k < p.x.length - 1; k += S) {
      const e = Math.min(p.x.length - 1, k + S);
      d.level = p.y[k] + 0.5;
      const v = [at(k, o0), at(k, o1), at(e, o1), at(e, o0)].map(([x, z]) => vert(x, z, hex));
      d.tri(v[0], v[1], v[2]);
      d.tri(v[0], v[2], v[3]);
    }
  };
  for (const p of T.paths) {
    strip(bed, p, -1.2, 1.2, BED, 3);
    for (const s of [-1, 1]) strip(rails, p, s * GAUGE - 0.06, s * GAUGE + 0.06, RAIL, 3);
  }
  const lay = (d: Drape, layer: number, shine: number) => {
    if (d.idx.length) root.add(new THREE.Mesh(d.geometry(['color', 'uv', 'aCell']), onGround(retroMaterial({ atlas: surfaceAtlas(), reflect: shine, spec: shine, gloss: 40, street: true }), layer)));
  };
  lay(bed, 3.9, 0.05 + (stage.biome.wet ?? 0) * 0.3);
  lay(rails, 4.1, 0.35);

  // Solid things in stretches of their own, so that those out of view cost nothing.
  const SPAN = 130;
  const P = (i: number, o: number, h: number): V3 => {
    const [x, z] = beside(stage, clamp(i, 0, stage.length - 1), o);
    return [x, g(x, z) + h, z];
  };
  const [za, zb] = plan.hill!.wish.tram;
  // The railing stands on the car's wall line, wherever that is not the house fronts.
  const line = (i: number) => stage.walls!.right[clamp(i, 0, stage.length - 1)] - stage.hw[clamp(i, 0, stage.length - 1)];
  const shut = (i: number) => plan.front![1][i] - stage.walls!.right[i] < 0.2;
  const art = new Sheet();
  const lit = new GB();
  for (let from = za; from < zb; from += SPAN) {
    const to = Math.min(zb, from + SPAN);
    const gb = new GB();
    const band = (i: number, j: number, o: number, h0: number, h1: number, t: number, hex: number, surf: typeof SURF.STEEL | typeof SURF.CONCRETE, p = 0) => {
      gb.surf = surf;
      const e = o + p;
      gb.quadW(P(j, e, h0), P(i, o, h0), P(i, o, h1), P(j, e, h1), hex, 1);
      gb.quadW(P(i, o + t, h0), P(j, e + t, h0), P(j, e + t, h1), P(i, o + t, h1), hex, 0.85);
      gb.paveW(P(i, o, h1), P(i, o + t, h1), P(j, e + t, h1), P(j, e, h1), hex);
    };
    const post = (i: number, o: number, w: number, h: number, hex: number) => {
      const [x, y, z] = P(i, o, 0);
      gb.at(x, y, z, Math.atan2(stage.dxs[i], stage.dzs[i]));
      gb.surf = SURF.STEEL;
      gb.box(0, h / 2, 0, w, h, w, hex);
    };
    for (let i = from; i < to; i += 3) {
      const j = Math.min(zb, i + 3);
      // Beside the road: a kerb stone with a green railing on it.
      // (Metre by metre where it leaves the fronts: the wall curves there.)
      const S = i < za + 36 || j > zb - 36 ? 1 : 3;
      for (let k = i; k < j; k += S) {
        if (shut(k) && shut(k + S)) continue;
        const [o, p] = [line(k), line(k + S) - line(k)];
        band(k, k + S, o + 0.14, -0.1, 0.34, 0.24, 0xa8a49a, SURF.CONCRETE, p);
        for (const h of [0.6, 1.02]) band(k, k + S, o + 0.19, h, h + 0.07, 0.06, GREEN, SURF.STEEL, p);
      }
      if (!shut(i)) post(i, line(i) + 0.22, 0.08, 1.12, GREEN);
      // On the far side of the tracks, but for the streets they turn into.
      if (i > T.a + 13 && j < T.b - 13) {
        for (const h of [0.55, 0.98]) band(i, j, TRAM.fence, h, h + 0.06, 0.05, GREEN, SURF.STEEL);
        post(i, TRAM.fence + 0.03, 0.07, 1.04, GREEN);
        const [e0, e1] = TRAM.island;
        band(i, j, e0, -0.1, 0.2, e1 - e0, 0x9c988e, SURF.CONCRETE);
      }
    }
    // Poles on the island, an arm to either wire.
    for (let i = T.a + 24; i < T.b - 14; i += 30) {
      if (i < from || i >= to || T.stops.some((s) => Math.abs(s - i) < 9)) continue;
      post(i, 4.9, 0.16, 6.3, 0x4a5a54);
      const [x, y, z] = P(i, 4.9, 0);
      gb.at(x, y, z, Math.atan2(stage.dxs[i], stage.dzs[i]));
      gb.box(0, WIRE + 0.28, 0, TRAM.far - TRAM.near + 0.5, 0.08, 0.08, 0x4a5a54);
      if (night) {
        lit.at(x, y, z, Math.atan2(stage.dxs[i], stage.dzs[i]));
        lit.box(0, 6.25, 0, 0.5, 0.12, 0.5, 0xffc070);
        const R = 5;
        const c = (u: number, v: number): V3 => [x + u * R, g(x + u * R, z + v * R) + 0.09, z + v * R];
        glowCard([c(-1, 1), c(1, 1), c(1, -1), c(-1, -1)], 0xffb860, 0.3);
      }
    }
    for (const s of T.stops) if (s >= from && s < to) stop(gb, art, lit, stage, plan, s, night);
    const geo = gb.geometry();
    if (geo) root.add(new THREE.Mesh(geo, retroMaterial({ atlas: surfaceAtlas(), street: true })));
  }
  // The wires, seen from below and the side.
  const wires = new GB();
  wires.surf = SURF.STEEL;
  for (const p of T.paths)
    for (let k = 0; k < p.x.length - 1; k += 10) {
      const e = Math.min(p.x.length - 1, k + 10);
      const [a, b]: V3[] = [[p.x[k], p.y[k] + WIRE, p.z[k]], [p.x[e], p.y[e] + WIRE, p.z[e]]];
      const up = (v: V3): V3 => [v[0], v[1] + 0.05, v[2]];
      wires.quadW(a, b, up(b), up(a), 0x2a2e30);
      wires.quadW(b, a, up(a), up(b), 0x2a2e30);
    }
  const w = wires.geometry();
  if (w) root.add(new THREE.Mesh(w, retroMaterial({ atlas: surfaceAtlas() })));
  bright(art, lit);
  const a = art.geometry(false);
  if (a) root.add(new THREE.Mesh(a, retroMaterial({ map: artSheet('hongkong'), texGain: 1, self: { value: night ? 0.95 : 0.12 } })));
}

/** A stop on the island: a long roof on posts, a seat, a lit sign at each end. */
function stop(gb: GB, art: Sheet, lit: GB, stage: Stage, plan: CityPlan, i: number, night: boolean): void {
  const [x, z] = beside(stage, i, 4.9);
  const y = plan.ground(x, z) + 0.2;
  const rot = Math.atan2(stage.dxs[i], stage.dzs[i]);
  gb.at(x, y, z, rot);
  gb.surf = SURF.STEEL;
  for (const u of [-5, 0, 5]) gb.box(0, 1.3, u, 0.12, 2.6, 0.12, GREEN);
  gb.surf = SURF.METAL;
  gb.box(0, 2.68, 0, 1.7, 0.14, 12.6, 0x3c6a5a);
  gb.box(0, 2.8, 0, 0.9, 0.12, 12, 0xd8d4c4);
  gb.surf = SURF.TIMBER;
  for (const u of [-2.6, 2.6]) gb.box(0, 0.48, u, 0.42, 0.07, 2.6, 0x7a5a3a);
  lit.at(x, y, z, rot);
  lit.box(0, 2.58, 0, 0.3, 0.05, 11, night ? 0xfff0d0 : 0xd0d0c8);
  for (const s of [-1, 1]) {
    const [dx, dz] = [Math.sin(rot) * s, Math.cos(rot) * s];
    const [cx, cz] = [x + dx * 6.35, z + dz * 6.35];
    const q = (u: number, h: number): V3 => [cx + dz * u, y + h, cz - dx * u];
    art.quad([q(-0.8, 2.86), q(0.8, 2.86), q(0.8, 3.26), q(-0.8, 3.26)], [dx, 0, dz], flatRect(s > 0 ? 3 : 9), 0xffffff);
  }
  if (night) {
    const R = 6.5;
    const c = (u: number, v: number): V3 => [x + u * R, plan.ground(x + u * R, z + v * R) + 0.24, z + v * R];
    glowCard([c(-1, 1), c(1, 1), c(1, -1), c(-1, -1)], 0xfff0d0, 0.4);
  }
}

/** Triangles of plain colour onto the art sheet's white corner. */
export function bright(art: Sheet, win: GB): void {
  const p = win.pos;
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz] = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2], p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
    const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    const o = art.pos.length / 3;
    for (let k = 0; k < 9; k++) {
      art.pos.push(p[i + k]);
      art.nor.push(n[k % 3] / l);
      art.col.push(win.col[i + k]);
    }
    art.uv.push(...WHITE, ...WHITE, ...WHITE);
    art.cell.push(0, 0, 0);
    art.idx.push(o, o + 1, o + 2);
  }
}

// ------------------------------------------------------------------ the trams

/** Paints, laid over a pale body: bottle green, plum, ferry blue, orange, cream. */
const PAINTS = [0x3f7a5e, 0x8a3a5a, 0x3a6a9c, 0xd0783a, 0xd8cfa8];

/** Two looks (their advertisements differ), nose to +z, on the rails at y = 0: body, and what shines. */
function tramShape(k: number, night: boolean): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const g = new GB();
  const w = TRAM_W / 2;
  const l = TRAM_L / 2;
  const [PALE, TRIM, GLASS, DARK] = [0xf0eee6, 0xb8b4a8, 0x1c2630, 0x2a2c30];
  // A storey: its outline narrows at both ends.
  const storey = (y0: number, y1: number, in0: number, long: number, hex: number) => {
    const ring: [number, number][] = [[w - in0, long - 0.55], [w * 0.62, long], [-w * 0.62, long], [-(w - in0), long - 0.55], [-(w - in0), -(long - 0.55)], [-w * 0.62, -long], [w * 0.62, -long], [w - in0, -(long - 0.55)]];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      g.quad([q[0], y0, q[1]], [p[0], y0, p[1]], [p[0], y1, p[1]], [q[0], y1, q[1]], hex, 1);
    });
    for (let i = 1; i + 1 < ring.length; i++) g.tri([ring[0][0], y1, ring[0][1]], [ring[i + 1][0], y1, ring[i + 1][1]], [ring[i][0], y1, ring[i][1]], hex, 1);
  };
  g.surf = SURF.STEEL;
  g.box(0, 0.32, 0, 1.5, 0.4, 4.4, DARK);
  g.surf = SURF.PLASTER;
  storey(0.36, 2.3, 0, l, PALE);
  storey(2.3, 4.12, 0.03, l - 0.12, PALE);
  storey(4.12, 4.34, 0.16, l - 0.4, TRIM);
  g.box(0, 2.3, 0, TRAM_W + 0.05, 0.08, TRAM_L - 1.1, TRIM);
  // Windows: both decks, sides and ends.
  g.surf = SURF.GLASS;
  const glass = (gb: GB, hex: number, out: number) => {
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const z = -3.05 + i * 1.22;
        if (!(i === 0 && s < 0)) gb.box(s * (w + out), 1.62, z, 0.02, 0.86, 1.04, hex);
        gb.box(s * (w - 0.03 + out), 3.46, z, 0.02, 0.82, 1.04, hex);
      }
      gb.box(0, 1.62, s * (l + out), w * 1.12, 0.9, 0.02, hex);
      gb.box(0, 3.42, s * (l - 0.12 + out), w * 1.12, 0.86, 0.02, hex);
    }
  };
  glass(g, GLASS, 0.004);
  // The door at the back, on the pavement's side.
  g.box(-(w + 0.012), 1.25, -3.05, 0.02, 1.7, 0.9, 0x3a3e44);
  g.surf = SURF.STEEL;
  g.box(0, 4.75, -0.6, 0.06, 0.9, 0.06, DARK);
  g.box(0, 5.32, -1.1, 0.05, 0.05, 1.7, DARK);
  for (const s of [-1, 1]) for (const z of [1.3, -1.3]) g.box(s * 0.72, 0.3, z, 0.12, 0.6, 0.62, DARK);
  const art = new Sheet();
  const win = new GB();
  win.surf = SURF.GLASS;
  if (night) glass(win, 0xffe2a8, 0.012);
  for (const s of [-1, 1]) {
    // Lamps, and a number box over the screen.
    win.box(0, 0.86, s * (l + 0.02), 0.26, 0.24, 0.03, s > 0 ? (night ? 0xfff4d8 : 0xd8d8d0) : 0xb02018);
    win.box(0, 2.24, s * (l + 0.03), 0.9, 0.22, 0.04, night ? 0xffd890 : 0xe0dcc8);
    // Advertisements between the decks and under the lower windows.
    const q = (z: number, y: number): V3 => [s * (w + 0.035), y, z * -s];
    for (const [i, z] of [-1.75, 1.75].entries()) art.quad([q(z - 1.62, 2.36), q(z + 1.62, 2.36), q(z + 1.62, 3.0), q(z - 1.62, 3.0)], [s, 0, 0], flatRect((k * 5 + i * 3 + (s > 0 ? 1 : 6)) % 16), 0xffffff);
  }
  bright(art, win);
  return [g.geometry()!, art.geometry(false)!];
}

/** The tram nearest the car, for its sound (sound/trackside.ts). */
export const tramNear = { on: false, x: 0, z: 0, d: 1e9, v: 0, id: 0 };

export class Trams {
  readonly root = new THREE.Group();
  private meshes: { body: THREE.InstancedMesh; shine: THREE.InstancedMesh }[] = [];
  private t: number;
  private pose: TramPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, v: 0, s: 0 };
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private one = new THREE.Vector3(1, 1, 1);
  private p = new THREE.Vector3();
  private paint = new THREE.Color();
  private lamps: PassLamp[] = [];

  constructor(
    private plan: TramPlan,
    seed: number,
    private night: boolean,
    private far: number,
  ) {
    this.t = mulberry32(seed)() * 500;
    const body = retroMaterial({ atlas: surfaceAtlas(), reflect: 0.12, spec: 0.2, gloss: 40, street: true });
    const shine = retroMaterial({ map: artSheet('hongkong'), texGain: 1, self: { value: night ? 0.9 : 0.1 } });
    for (let k = 0; k < 2; k++) {
      const [a, b] = tramShape(k, night);
      const mk = (g: THREE.BufferGeometry, m: THREE.Material) => {
        const i = new THREE.InstancedMesh(g, m, 6);
        i.count = 0;
        i.frustumCulled = false;
        i.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.root.add(i);
        return i;
      };
      const set = { body: mk(a, body), shine: mk(b, shine) };
      for (let i = 0; i < 6; i++) set.body.setColorAt(i, this.paint.setHex(0xffffff));
      this.meshes.push(set);
    }
    if (night) for (let i = 0; i < 6; i++) this.lamps.push({ x: 0, y: -1e3, z: 0, soft: 7, c: [6, 4.9, 3.2] });
    movingLamps.length = 0;
    movingLamps.push(...this.lamps);
  }

  /** Moves them on, and shows those near enough: at most six, the nearest. */
  update(dt: number, car: { x: number; z: number }): void {
    this.t += dt;
    const near: { d: number; k: number; path: number }[] = [];
    tramNear.on = false;
    tramNear.d = 1e9;
    for (let path = 0; path < 2; path++)
      for (let k = 0; k < 30; k++) {
        const o = poseAt(this.plan.paths[path], this.t + path * this.plan.shift, k, this.pose);
        if (!o) continue;
        const d = Math.hypot(o.x - car.x, o.z - car.z);
        if (d < this.far) near.push({ d, k, path });
        if (d < tramNear.d) Object.assign(tramNear, { on: true, x: o.x, z: o.z, d, v: o.v, id: k * 2 + path });
      }
    near.sort((a, b) => a.d - b.d);
    near.length = Math.min(6, near.length);
    const n = [0, 0];
    near.forEach((c, i) => {
      const o = poseAt(this.plan.paths[c.path], this.t + c.path * this.plan.shift, c.k, this.pose)!;
      const id = c.k * 2 + c.path;
      const set = this.meshes[id % 2];
      this.m.compose(this.p.set(o.x, o.y, o.z), this.q.setFromEuler(this.e.set(-o.pitch, o.yaw, 0)), this.one);
      set.body.setMatrixAt(n[id % 2], this.m);
      set.shine.setMatrixAt(n[id % 2], this.m);
      set.body.setColorAt(n[id % 2]++, this.paint.setHex(PAINTS[(c.k * 3 + c.path) % PAINTS.length]).lerp(new THREE.Color(1, 1, 1), 0.12));
      if (this.night) Object.assign(this.lamps[i], { x: o.x, y: o.y + 2, z: o.z });
    });
    for (let i = near.length; i < this.lamps.length; i++) this.lamps[i].y = -1e3;
    this.meshes.forEach((s, k) => {
      for (const i of [s.body, s.shine]) {
        i.count = n[k];
        i.visible = n[k] > 0;
        i.instanceMatrix.needsUpdate = true;
      }
      s.body.instanceColor!.needsUpdate = true;
    });
  }

  dispose(): void {
    movingLamps.length = 0;
    tramNear.on = false;
    for (const s of this.meshes) for (const i of [s.body, s.shine]) {
      i.geometry.dispose();
      i.dispose();
    }
  }
}
