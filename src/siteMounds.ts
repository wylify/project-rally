// Piles of loose goods and faces of cut rock (yards, halls, pits), as rounded
// grids with blended shading and colours that change from point to point,
// instead of a few flat faces each with a shade of its own.

import { smoothstep, valueNoise as signed } from './noise';
import { ST } from './siteTiles';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';

const TAU = Math.PI * 2;
/** Even noise from 0 to 1. */
const valueNoise = (x: number, y: number, seed: number): number => signed(x, y, seed) * 0.5 + 0.5;
/** Blend of two colours. */
function blend(a: number, b: number, t: number): number {
  const f = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (f(16) << 16) | (f(8) << 8) | f(0);
}
/** How high loose goods lie at `k` of the way out (0 top, 1 foot): straight slopes, a worn top, a foot that runs out. */
const slope = (k: number): number => {
  const c = 0.2;
  const y = (Math.sqrt(1 + c * c) - Math.sqrt(k * k + c * c)) / (Math.sqrt(1 + c * c) - c);
  return y * (1 - 0.22 * smoothstep(0.55, 1, k));
};

/** What fell and rolled to the foot of it: a few blunt stones within the ellipse a x b. */
function stones(sk: Skin, a: number, b: number, n: number, size: number, r: () => number, hex: number): void {
  for (let i = 0; i < n; i++) {
    const t = r() * TAU;
    const k = 0.82 + r() * 0.16;
    const s = size * (0.45 + r() * 0.75);
    const [x, z] = [Math.cos(t) * a * k, Math.sin(t) * b * k];
    const top: V = [x + (r() - 0.5) * s * 0.4, s * (0.75 + r() * 0.35), z + (r() - 0.5) * s * 0.4];
    const ring = Array.from({ length: 5 }, (_, q): V => [x + Math.cos((q / 5) * TAU + t) * s * (0.6 + r() * 0.35), s * 0.24, z + Math.sin((q / 5) * TAU + t) * s * (0.6 + r() * 0.35)]);
    for (let q = 0; q < 5; q++) {
      const [p, o] = [ring[q], ring[(q + 1) % 5]];
      const m: V = [p[0] + o[0] - 2 * x, s * 0.5, p[2] + o[2] - 2 * z];
      sk.set(ST.RUBBLE, shade(hex, 0.86 + r() * 0.3)).poly([p, o, top], m);
      sk.poly([[p[0], -0.2, p[2]], [o[0], -0.2, o[2]], o, p], [m[0], 0, m[2]]);
    }
  }
}

/** A heap as tipped: slopes as steep as it lies, runnels down them, a top a little off its middle. */
export function heap(sk: Skin, w: number, h: number, d: number, r: () => number, tile: number, hex: number): void {
  const size = Math.max(w, d);
  const n = size > 7 ? 22 : size > 3.6 ? 16 : 10;
  const rows = size > 7 ? 7 : size > 3.6 ? 5 : 4;
  const s = Math.floor(r() * 9973);
  const [ox, oz, turn] = [(r() - 0.5) * 0.24 * w, (r() - 0.5) * 0.24 * d, r() * TAU];
  const cell = Math.max(1.1, size * 0.2);
  const P: V[][] = [];
  const C: number[][] = [];
  for (let j = 0; j <= rows; j++) {
    const k = 1 - j / rows;
    P.push([]);
    C.push([]);
    for (let i = 0; i <= n; i++) {
      const a = ((i % n) / n) * TAU;
      // (Its outline: two slow waves, so it is round nowhere and has corners nowhere.)
      const out = 0.9 + 0.055 * Math.sin(a * 2 + turn) + 0.045 * Math.sin(a * 3 - turn * 2);
      const x = Math.cos(a) * k * out * (w / 2) + ox * (1 - k);
      const z = Math.sin(a) * k * out * (d / 2) + oz * (1 - k);
      const lump = valueNoise(x / cell + 40, z / cell + 40, s) - 0.5;
      const run = (valueNoise(i % n, 3, s + 5) - 0.5) * Math.sin(k * Math.PI);
      const y = j === 0 ? -0.12 : h * Math.max(0.02, slope(k) * (0.94 + lump * 0.22) + run * 0.09);
      P[j].push([x, y, z]);
      // Damp and dark at the foot and in the runnels, dry and pale on the shoulders.
      C[j].push(shade(hex, (0.8 + 0.24 * smoothstep(0, 0.6, 1 - k)) * (1 + lump * 0.3 + run * 0.5)));
    }
  }
  sk.set(tile, hex).blanket(P, C, true);
  if (size > 4 && tile === ST.RUBBLE) stones(sk, w * 0.46, d * 0.46, Math.min(9, Math.round(size)), Math.min(0.75, 0.2 + size * 0.045), r, hex);
}

/** A heap as long as it likes: tipped load beside load, so its crest rises and dips; its ends run out round. */
export function ridge(sk: Skin, w: number, h: number, d: number, r: () => number, hex: number): void {
  const s = Math.floor(r() * 9973);
  const n = Math.max(6, Math.round(d / 2.6));
  const across = [-1, -0.8, -0.56, -0.3, 0, 0.3, 0.56, 0.8, 1];
  const e = Math.min(d / 2, w * 0.62);
  const P: V[][] = [];
  const C: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const z = (i / n - 0.5) * d;
    const q = Math.min(1, (d / 2 - Math.abs(z)) / e);
    const end = Math.sqrt(Math.max(0, 1 - (1 - q) * (1 - q)));
    const load = 0.86 + 0.2 * (valueNoise(z / 5 + 60, 1, s) - 0.5) + 0.07 * Math.sin((z / 6.2) * TAU + s);
    const bend = (valueNoise(z / 9 + 60, 7, s) - 0.5) * 0.16 * w * end;
    P.push([]);
    C.push([]);
    for (const k of across) {
      const a = Math.abs(k);
      const wide = (w / 2) * (0.12 + 0.88 * end) * (0.94 + 0.06 * Math.sin(z * 0.7 + s + Math.sign(k)));
      const lump = valueNoise(k * 2.4 + 20, z / 2.3 + 60, s + 3) - 0.5;
      const foot = a === 1 || i === 0 || i === n;
      P[i].push([k * wide + bend * (1 - a), foot ? -0.12 : Math.max(0.05, h * slope(a) * (0.1 + 0.9 * end) * (load + lump * 0.16)), z]);
      C[i].push(shade(hex, (0.8 + 0.24 * smoothstep(0, 0.6, 1 - a)) * (1 + lump * 0.32)));
    }
  }
  sk.set(ST.RUBBLE, hex).blanket(P, C, true);
}

/** What a crag's seed tells besides its shape: another one stands against its +x (1) or -x end (2). */
export const cragJoins = (seed: number): number => Math.floor(seed / 320) % 4;

/**
 * A cut face of rock along the way (front +z): beds of stone with ledges between, cracks down them, rubble at the
 * foot, turf hanging over the edge and a slope down behind. Joined ends keep their height, free ones run out round.
 */
export function crag(sk: Skin, L: number, h: number, d: number, seed: number, stone: number, turf: number): void {
  const s = seed % 977;
  const join = cragJoins(seed);
  const nu = Math.max(5, Math.round(L / 1.7));
  // Beds of uneven thickness; at each ledge two rows, the upper set back.
  const beds = Math.max(2, Math.round(h / 2.4));
  const lines: [number, number][] = [[-0.08, 0]];
  let y = 0;
  for (let b = 0; b < beds; b++) {
    const thick = (0.75 + 0.5 * valueNoise(b * 3.1, 9, s)) / beds;
    lines.push([y + thick * 0.45, b], [y + thick * 0.92, b]);
    y += thick;
    if (b < beds - 1) lines.push([y, b + 1]);
  }
  const all = lines[lines.length - 1][0];
  const free = (u: number, i: number) => {
    const q = smoothstep(0, Math.min(6.5, L * 0.42), u);
    return join & i ? 0.9 + 0.1 * q : 0.3 + 0.7 * q;
  };
  const P: V[][] = [];
  const C: number[][] = [];
  const ends = Array.from({ length: nu + 1 }, (_, i) => free(L * (1 - i / nu), 1) * free((L * i) / nu, 2));
  for (const [t0, b] of lines) {
    const t = t0 / all;
    P.push([]);
    C.push([]);
    for (let i = 0; i <= nu; i++) {
      const x = (i / nu - 0.5) * L;
      const e = ends[i];
      const top = h * e * (0.86 + 0.24 * valueNoise(x / 4 + 50, 1, s));
      // (Broken along upright cracks: whole blocks stand out or lie back, each bed its own.)
      const block = valueNoise(Math.floor((x + b * 1.3) / 3.4) + 50, b * 2.7, s + 11) - 0.5;
      const rough = valueNoise(x / 1.3 + 50, t * h * 0.8 + 9, s + 7) - 0.5;
      const z = d / 2 - 0.3 - b * (0.75 / Math.max(1, beds - 1)) * Math.min(1.6, d * 0.2) - t * h * 0.1 + block * 0.85 + rough * 0.6 - (1 - e) * d * 0.36;
      P[P.length - 1].push([x, t0 < 0 ? -0.8 : top * t + rough * 0.25, Math.min(d / 2, z)]);
      const crack = Math.abs(((x + b * 1.3) / 3.4) % 1) < 0.18 ? 0.84 : 1;
      const bed = 0.9 + 0.2 * valueNoise(b * 5.3, 2, s);
      const wet = 1 - 0.2 * smoothstep(0.6, 0.85, valueNoise(x / 2.2 + 50, 30, s)) * (1 - t * 0.5);
      C[C.length - 1].push(blend(shade(stone, bed * crack * wet * (0.92 + rough * 0.3) * (t0 < 0.05 ? 0.8 : 1)), turf, 0.45 * smoothstep(0.8, 1, t) * valueNoise(x / 1.6 + 50, 44, s)));
    }
  }
  // Rock keeps some of its edges: half the shading of its faces, half blended.
  sk.set(ST.RUBBLE, stone).blanket(P, C, false, 'xy');
  // Over the edge: turf, hanging a little, then down to the land behind.
  const edge = P[P.length - 1];
  const T: V[][] = [[], [], [], [], []];
  const K: number[][] = [[], [], [], [], []];
  edge.forEach((f, i) => {
    const hang = valueNoise(f[0] / 1.5 + 50, 60, s);
    const deep = f[2] + d / 2;
    const lump = valueNoise(f[0] / 3 + 50, 70, s);
    const row: V[] = [
      [f[0], f[1] - 0.12 - hang * 0.75, f[2] + 0.14],
      [f[0], f[1] + 0.24, f[2] + 0.06],
      [f[0], f[1] + 0.45 + lump * 0.5, f[2] - deep * 0.3],
      [f[0], f[1] * 0.62 + lump * 0.4, f[2] - deep * 0.66],
      [f[0], -1, -d / 2],
    ];
    row.forEach((p, j) => {
      T[j].push(p);
      K[j].push(shade(turf, (j === 0 ? 0.7 : 0.88) + 0.3 * valueNoise(p[0] / 1.9 + 50, p[2] / 1.9 + 50, s + 21)));
    });
  });
  sk.set(ST.CONC, turf).blanket(T, K, true);
  // Its ends, shut.
  for (const [i, e] of [[0, -1], [nu, 1]] as const) {
    const back = [...T.slice(1).map((q) => q[i])];
    const rim: V[] = [...P.map((q) => q[i]), ...back];
    const mid: V = [rim[0][0], h * 0.2, 0];
    sk.set(ST.RUBBLE, shade(stone, 0.8));
    for (let q = 0; q < rim.length - 1; q++) sk.poly([rim[q], rim[q + 1], mid], [e, 0.05, 0]);
  }
  // Rubble at its foot.
  const at = Math.round(L / 2.4);
  for (let q = 0; q < at; q++) {
    const u = valueNoise(q * 7.3, 81, s);
    const i = Math.min(nu, Math.round(((q + 0.2 + u * 0.6) / at) * nu));
    const g = 0.3 + 0.75 * valueNoise(q * 3.7, 90, s);
    const f = P[1][i];
    const z = Math.min(d / 2 - g * 0.3, f[2] + g * 0.35);
    const c = (a: number): V => [f[0] + Math.cos(a) * g * 0.8, -0.1, z + Math.sin(a) * g * 0.6];
    const tip: V = [f[0] + (u - 0.5) * g * 0.6, g * 0.8, z - g * 0.15];
    for (let m = 0; m < 5; m++) sk.set(ST.RUBBLE, shade(stone, 0.8 + 0.06 * m)).poly([c((m / 5) * TAU + u * 6), c(((m + 1) / 5) * TAU + u * 6), tip], [Math.cos(((m + 0.5) / 5) * TAU + u * 6), 0.4, Math.sin(((m + 0.5) / 5) * TAU + u * 6)]);
  }
}
