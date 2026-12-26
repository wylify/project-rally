// The houses of the onsen street (nipponOld.ts `onsenPlot`): ryokan of two to
// four timber storeys (`yado`) and small shops (`mise`), drawn into the town
// kit's merged builders in the part's own frame (origin at the footprint's
// centre, +z the street). White plaster between dark posts, wide bands of
// paper windows, railed balconies on every floor, eaves between the floors,
// roofs that differ from house to house (gables along and to the street, hips
// with a cross gable, a lantern room on the ridge, a corner turret), a curved
// porch with noren, tall lit signs.
//
// Kept cheap: a face is drawn as flat pieces on the wall's plane (`Face`) with
// no hidden sides, houses wall to wall leave their party walls plain
// (`Plot.free`), and the rows behind are plain boxes with windows.
//
// Two streams: one for the shape, one for which windows are lit, so a house is
// the same by day and by night. In winter all of it lies under deep snow
// (`deepSnow`; only here, the rest of Japan keeps its light dusting).

import { SURF, type Surf } from './atlas';
import type { Biome } from './biomes';
import type { OnsenLook } from './districts';
import type { Plot } from './fabric';
import { mixc, mul } from './nipponHouses';
import { stream } from './noise';
import { evening, groundPool, pool } from './onsenGlow';
import { settings } from './settings';
import type { GB } from './structures';
import type { BuildingPart } from './townKit';
import type { Kit } from './townKitMesh';

const SHAPE_SALT = 0x3f27a9c1;
const LIGHT_SALT = 0x61d80b57;
/** What was added later (blinds, wall finishes, dressed sides), so the shapes stay as they were. */
const DRESS_SALT = 0x4be2917d;

type V3 = [number, number, number];
/** A wall as a plane: u along it (from its middle), y up, o out of it. */
type Face = (u: number, y: number, o: number) => V3;

const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length)];
const range = (r: () => number, a: number, b: number) => a + r() * (b - a);
/** The full detail; LOW and ULTRA LOW leave out most balusters and slats, crossbars, glyphs and icicles. */
const rich = () => settings.graphics === 'high';

const WOOD = [0x4a3224, 0x3c2a20, 0x563a28, 0x33251d, 0x6a4830];
const PLASTER = [0xf2ecde, 0xeae0cc, 0xf4f0e6, 0xe4d4b4];
const TILE = [0x3c4248, 0x343a42, 0x474a4e, 0x2e363e];
const RUST = [0x6a4a3a, 0x5a5650, 0x4a5a58, 0x7a5844];
const NOREN = [0x1f3a6a, 0x8a1f1f, 0x22303e, 0xe8e0d0, 0x5a2a4a, 0x2a4a34];
const SIGN = [0xfff0d0, 0xffe4b0, 0xfff4e0, 0xf8d8a8];
const WARM = [0xffbe62, 0xffac4a, 0xffd084, 0xffb858, 0xff9e42];
const SNOW_TOP = 0xf4f7fb;
const SNOW_EDGE = 0xdfe8f2;

/** Onsen streets lie under deep snow in winter. */
export function deepSnow(b: Biome): boolean {
  return b.groundKind === 'snow';
}

/** The deep snow's colours: white on top, blue in its shade; its lips warm over the lamps in the evening. */
export interface Snow {
  top: number;
  edge: number;
  /** Lips and heaps right by the lamps. */
  lamp: number;
  k: number;
  ke: number;
  kl: number;
}
export function snowOf(b: Biome): Snow | null {
  if (!deepSnow(b)) return null;
  const ev = evening(b);
  // (The night's light is a tenth of the day's and deep blue: snow keeps more of it than anything else, and
  // stays paler than the sky.)
  const n = Math.max(0, ev - 0.5) * 2;
  const k = 1.1 + 0.86 * n;
  return {
    top: mixc(0xfbfcff, 0xffe6c0, n),
    edge: mixc(0xd6e4f8, 0xf0dcc4, n),
    lamp: ev >= 0.3 ? 0xffb670 : 0xd6e4f8,
    k,
    ke: k * 0.94,
    kl: ev >= 0.3 ? 1 + 4.2 * n + 0.8 * ev : k * 0.94,
  };
}

/**
 * Snow lying along a line from A to B (rails, posts, kerbs, parapets, benches), `half` wide each way and
 * `th` deep: bulging a little over what carries it, round on top and at the ends. `world`: the points
 * are the world's, not the builder's frame's.
 */
export function snowRoll(g: GB, S: Snow, A: V3, B: V3, half: number, th: number, world = false, ends = true, fine = rich() && half > 0.3): void {
  g.surf = SURF.SNOW;
  const dx = B[0] - A[0];
  const dz = B[2] - A[2];
  const l = Math.hypot(dx, dz) || 1;
  const ux = dx / l;
  const uz = dz / l;
  const cut = ends ? Math.min(half * 0.55, l * 0.3) : 0;
  const prof = fine
    ? [[1, 0, 0], [1.14, 0.42, 0], [0.62, 1, 1], [-0.62, 1, 1], [-1.14, 0.42, 0], [-1, 0, 0]]
    : [[1.08, 0, 0], [0.62, 1, 1], [-0.62, 1, 1], [-1.08, 0, 0]];
  const at = (P: V3, s: number) => prof.map(([a, y, c]): V3 => [P[0] - uz * a * half + ux * s * c * cut, P[1] + y * th, P[2] + ux * a * half + uz * s * c * cut]);
  const a = at(A, 1);
  const b = at(B, -1);
  const q = (p0: V3, p1: V3, p2: V3, p3: V3, hex: number, k: number) => (world ? g.quadW(p0, p1, p2, p3, hex, k) : g.quad(p0, p1, p2, p3, hex, k));
  const n = prof.length;
  for (let i = 0; i + 1 < n; i++) {
    const low = i === 0 || i === n - 2;
    q(a[i], b[i], b[i + 1], a[i + 1], low ? S.edge : S.top, low ? S.ke : S.k);
  }
  if (!ends) return;
  for (let i = 0; i < n / 2 - 1; i++) {
    const j = n - 1 - i;
    q(b[i], b[j], b[j - 1], b[i + 1], i ? S.top : S.edge, i ? S.k : S.ke);
    q(a[j], a[i], a[i + 1], a[j - 1], i ? S.top : S.edge, i ? S.k : S.ke);
  }
}
/** A round cap of snow on something `w` × `d` whose top is at y. */
export function snowCap(g: GB, S: Snow, x: number, y: number, z: number, w: number, d: number, th: number): void {
  if (w >= d) snowRoll(g, S, [x - w / 2, y, z], [x + w / 2, y, z], d / 2, th);
  else snowRoll(g, S, [x, y, z - d / 2], [x, y, z + d / 2], w / 2, th);
}

// ------------------------------------------------------------------ pieces on a wall

function rect(g: GB, f: Face, u0: number, y0: number, u1: number, y1: number, o: number, hex: number, k = 1): void {
  g.quad(f(u0, y0, o), f(u1, y0, o), f(u1, y1, o), f(u0, y1, o), hex, k);
}
/** A beam along the wall: front, top and underside. */
function hbar(g: GB, f: Face, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, hex: number, top = hex): void {
  rect(g, f, u0, y0, u1, y1, o1, hex);
  g.quad(f(u0, y1, o1), f(u1, y1, o1), f(u1, y1, o0), f(u0, y1, o0), top, 1);
  g.quad(f(u0, y0, o0), f(u1, y0, o0), f(u1, y0, o1), f(u0, y0, o1), hex, 0.6);
}
/** A post on the wall: front and both sides. */
function vbar(g: GB, f: Face, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, hex: number): void {
  rect(g, f, u0, y0, u1, y1, o1, hex);
  g.quad(f(u0, y0, o0), f(u0, y0, o1), f(u0, y1, o1), f(u0, y1, o0), hex, 0.88);
  g.quad(f(u1, y0, o1), f(u1, y0, o0), f(u1, y1, o0), f(u1, y1, o1), hex, 0.88);
}

/** How the edge of a snow sheet swells and thins along the eave (about 0.8 to 1.2). */
const lump = (u: number) => 1 + 0.13 * Math.sin(u * 2.3) + 0.08 * Math.sin(u * 5.1 + 1);

/**
 * Snow lying on a slope from (yIn, oIn) down to (yOut, oOut): thick, its edge swelling over the eave and
 * hanging a little below it, icicles under it. `lamp`: lanterns hang right under it.
 */
function snowSlab(g: GB, S: Snow, f: Face, u0: number, u1: number, yIn: number, oIn: number, yOut: number, oOut: number, th: number, r: () => number, lamp = false): void {
  g.surf = SURF.SNOW;
  const n = rich() ? Math.max(1, Math.round((u1 - u0) / 3.2)) : 1;
  const prof = (u: number): V3[] => {
    const m = n > 1 ? lump(u + yOut * 3) : 1;
    return [f(u, yOut - th * 0.3 * m, oOut - 0.03), f(u, yOut + th * 0.12, oOut + th * 0.42 * m), f(u, yOut + th * 0.62, oOut + th * 0.4 * m), f(u, yOut + th * 1.02, oOut), f(u, yIn + th, oIn)];
  };
  let a = prof(u0);
  const first = a;
  for (let i = 1; i <= n; i++) {
    const b = prof(u0 + ((u1 - u0) * i) / n);
    for (let j = 0; j < 4; j++) g.quad(a[j], b[j], b[j + 1], a[j + 1], j < 2 && lamp ? S.lamp : j < 2 ? S.edge : S.top, j === 0 ? (lamp ? S.kl : S.ke * 0.92) : j === 1 ? (lamp ? S.ke + (S.kl - S.ke) * 0.35 : S.ke) : S.k);
    a = b;
  }
  for (const [e, u] of [[first, u0], [a, u1]] as const) {
    g.quad(e[0], e[3], e[4], f(u, yIn, oIn), S.edge, S.ke);
    g.quad(e[0], e[1], e[2], e[3], S.edge, S.ke);
  }
  if (!rich()) return;
  // Icicles: a few long, most short, in bunches.
  g.surf = SURF.GRAIN;
  for (let u = u0 + 0.15; u < u1 - 0.1; u += 0.36 + r() * 0.8) {
    const l = 0.12 + r() * r() * 0.55;
    g.tri(f(u - 0.035, yOut - th * 0.15, oOut - 0.02), f(u, yOut - th * 0.15 - l, oOut - 0.02), f(u + 0.035, yOut - th * 0.15, oOut - 0.02), 0xc8dcec);
  }
}

/** A tiled eave over a floor, sloping out from (y, 0) to `out`, its rafters' dark underside showing. */
function eave(k: Kit, f: Face, u0: number, u1: number, y: number, out: number, drop: number, roof: number, snow: Snow | null, r: () => number, lamp = false): void {
  const { gb } = k;
  gb.surf = SURF.TILES;
  gb.quad(f(u0, y - drop, out), f(u1, y - drop, out), f(u1, y, 0), f(u0, y, 0), roof);
  gb.surf = SURF.TIMBER;
  gb.quad(f(u0, y - 0.1, 0), f(u1, y - 0.1, 0), f(u1, y - drop - 0.1, out), f(u0, y - drop - 0.1, out), 0x2c201a);
  rect(gb, f, u0, y - drop - 0.1, u1, y - drop + 0.02, out, mul(roof, 0.55));
  if (snow) snowSlab(gb, snow, f, u0, u1, y, 0, y - drop, out, 0.4, r, lamp);
}

/** Which windows are lit: rooms of two or three bays together, not each pane for itself. */
interface Lamps {
  ev: number;
  l: () => number;
}
function room(L: Lamps, on: number): number {
  const x = L.l();
  const hue = pick(L.l, WARM);
  const dim = 0.72 + L.l() * 0.28;
  if (L.ev < 0.3) return x < 0.5 ? mul(0x9c9480, dim + 0.1) : x < 0.75 ? 0x5a564e : 0x2c2a2a;
  if (x < on * (0.6 + 0.4 * L.ev)) return mul(hue, dim);
  // (Someone went to bed: a faint glow from the passage, or dark.)
  return x < on + (1 - on) * 0.5 ? 0x5e3a1c : 0x1c1a1e;
}

/** A band of paper windows (shoji) in a frame: one glowing sheet, thin muntins over it. */
function shoji(k: Kit, f: Face, u0: number, u1: number, y0: number, y1: number, o: number, light: number, wood: number): void {
  const { gb, win } = k;
  win.surf = SURF.PLASTER;
  // Brighter toward the lamp inside, low in the pane.
  const m = y0 + (y1 - y0) * 0.45;
  rect(win, f, u0, y0, u1, m, o, light);
  rect(win, f, u0, m, u1, y1, o, light, 0.86);
  gb.surf = SURF.TIMBER;
  const n = Math.max(1, Math.round((u1 - u0) / 0.9));
  const wide = 0.07;
  for (let i = 1; i < n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    rect(gb, f, u - wide / 2, y0, u + wide / 2, y1, o + 0.03, wood, 0.9);
  }
  if (!rich()) return;
  // A low wooden panel, a crossbar at eye level.
  rect(gb, f, u0, y0, u1, y0 + (y1 - y0) * 0.16, o + 0.025, wood, 1.05);
  const c = y0 + (y1 - y0) * 0.6;
  rect(gb, f, u0, c - 0.025, u1, c + 0.025, o + 0.028, wood, 0.9);
}

/** Close vertical slats before a lit opening (ground floors). */
function slats(k: Kit, f: Face, u0: number, u1: number, y0: number, y1: number, o: number, light: number, wood: number): void {
  const { gb, win } = k;
  win.surf = SURF.PLASTER;
  rect(win, f, u0, y0, u1, y1, o, light, 0.9);
  gb.surf = SURF.TIMBER;
  const n = Math.max(3, Math.round((u1 - u0) / (rich() ? 0.33 : 0.5)));
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    rect(gb, f, u - 0.045, y0, u + 0.045, y1, o + 0.05, wood, 0.92);
  }
  rect(gb, f, u0, y0 + (y1 - y0) * 0.5 - 0.04, u1, y0 + (y1 - y0) * 0.5 + 0.04, o + 0.055, wood);
}

/** A balcony: deck, rail, balusters (or a boarded parapet), posts up to the eave over it. */
function gallery(k: Kit, f: Face, u0: number, u1: number, y: number, out: number, up: number, wood: number, boarded: boolean, snow: Snow | null): void {
  const { gb } = k;
  gb.surf = SURF.BOARDS;
  hbar(gb, f, u0, u1, y - 0.1, y + 0.04, 0, out, mul(wood, 1.15));
  gb.surf = SURF.TIMBER;
  hbar(gb, f, u0, u1, y + 0.88, y + 0.96, out - 0.09, out, wood);
  if (snow) {
    // (f may be any wall of the house: A and B in the order that keeps the roll the right way round.)
    snowRoll(gb, snow, f(u0, y + 0.95, out - 0.045), f(u1, y + 0.95, out - 0.045), 0.1, 0.2, false, true, false);
    gb.surf = SURF.TIMBER;
  }
  if (boarded) {
    gb.surf = SURF.BOARDS;
    rect(gb, f, u0, y + 0.1, u1, y + 0.72, out - 0.03, mul(wood, 1.3));
  } else {
    rect(gb, f, u0, y + 0.16, u1, y + 0.22, out - 0.03, wood);
    const n = Math.max(2, Math.round((u1 - u0) / (rich() ? 0.42 : 0.9)));
    for (let i = 0; i <= n; i++) {
      const u = u0 + 0.03 + ((u1 - u0 - 0.06) * i) / n;
      rect(gb, f, u - 0.03, y, u + 0.03, y + 0.9, out - 0.045, wood);
    }
  }
  // The ends of the rail.
  for (const u of [u0, u1]) gb.quad(f(u, y + 0.1, 0), f(u, y + 0.1, out), f(u, y + 0.92, out), f(u, y + 0.92, 0), wood, 0.85);
  const m = Math.max(1, Math.round((u1 - u0) / 3.6));
  for (let i = 0; i <= m; i++) {
    const u = u0 + 0.05 + ((u1 - u0 - 0.1) * i) / m;
    vbar(gb, f, u - 0.05, u + 0.05, y, y + up, out - 0.1, out, wood);
  }
}

/** Brush strokes that look like writing and say nothing, down a lit board `w` wide from y1. */
function glyphs(g: GB, f: Face, u: number, y0: number, y1: number, w: number, o: number, r: () => number): void {
  g.surf = SURF.GRAIN;
  const c = w * 0.78;
  const ink = 0x1e1614;
  for (let y = y1 - c * 0.7; y > y0 + c * 0.5; y -= c * 1.18) {
    const bar = (a0: number, b0: number, a1: number, b1: number) => rect(g, f, u + (a0 - 0.5) * c, y + (b0 - 0.5) * c, u + (a1 - 0.5) * c, y + (b1 - 0.5) * c, o, ink);
    const t = 0.13;
    bar(0.05 + r() * 0.15, 0.78, 0.95, 0.78 + t);
    bar(0.45, 0.05, 0.45 + t, 0.98);
    if (r() < 0.7) bar(0.1, 0.42, 0.9, 0.42 + t);
    bar(0.02, 0.05 + r() * 0.1, r() < 0.5 ? 0.98 : 0.4, 0.17 + r() * 0.05);
    if (r() < 0.6) bar(0.12, 0.1, 0.12 + t, 0.5);
    if (r() < 0.6) bar(0.78, 0.1, 0.78 + t, 0.62);
  }
}

/** A tall lit sign standing out from the wall at u, from y0 to y1. */
function bladeSign(k: Kit, f: Face, u: number, y0: number, y1: number, o: number, r: () => number): void {
  const { gb, win } = k;
  const ev = evening(k.b);
  const w = 0.62;
  const t = 0.13;
  const hex = pick(r, SIGN);
  const lit = ev >= 0.3 ? mixc(hex, 0xe0a050, 0.45) : mixc(hex, 0x9a9282, 0.6);
  win.surf = SURF.PLASTER;
  const c = o + 0.12 + w / 2;
  // The two broad sides face up and down the street.
  const L: Face = (a, y, b) => f(u - t - b, y, c + a);
  const R: Face = (a, y, b) => f(u + t + b, y, c - a);
  for (const s of [L, R]) {
    rect(win, s, -w / 2, y0, w / 2, y1, 0, lit);
    if (rich()) glyphs(gb, s, 0, y0, y1, w, 0.02, stream(Math.floor(r() * 1e9), SHAPE_SALT));
  }
  gb.surf = SURF.TIMBER;
  hbar(gb, (a, y, b) => f(u + a, y, b), -t - 0.03, t + 0.03, y1, y1 + 0.09, o, c + w / 2 + 0.05, 0x2a1e18);
  hbar(gb, (a, y, b) => f(u + a, y, b), -t - 0.03, t + 0.03, y0 - 0.09, y0, o, c + w / 2 + 0.05, 0x2a1e18);
  rect(win, (a, y, b) => f(u + a, y, c + w / 2 + b), -t, y0, t, y1, 0, lit, 0.9);
}

/** A small paper lantern: four glowing sides, a dark cap and foot. */
export function paperLamp(k: Pick<Kit, 'gb' | 'win' | 'b'>, x: number, y: number, z: number, red: boolean, s = 1): void {
  const { gb, win } = k;
  const on = evening(k.b) >= 0.3;
  const hex = red ? (on ? 0xf0582c : 0xc83a2a) : on ? 0xf4bc6e : 0xc8bca4;
  win.surf = SURF.PLASTER;
  const w = 0.17 * s;
  const h = 0.27 * s;
  const P: [number, number][] = [[-w, -w], [w, -w], [w, w], [-w, w]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = P[i];
    const [bx, bz] = P[(i + 1) % 4];
    // Brightest low, where the flame is, fading up the paper.
    const kk = i % 2 ? 1 : 0.92;
    const m = y - h * 0.1;
    win.quad([x + ax, y - h, z + az], [x + bx, y - h, z + bz], [x + bx, m, z + bz], [x + ax, m, z + az], hex, kk);
    win.quad([x + ax, m, z + az], [x + bx, m, z + bz], [x + bx, y + h, z + bz], [x + ax, y + h, z + az], hex, kk * (on ? 0.68 : 0.94));
  }
  gb.surf = SURF.GRAIN;
  for (const s1 of [-1, 1]) gb.quad([x - w * 0.8, y + s1 * h * 1.02, z + w * 0.8], [x + w * 0.8, y + s1 * h * 1.02, z + w * 0.8], [x + w * 0.8, y + s1 * h * 1.02, z - w * 0.8], [x - w * 0.8, y + s1 * h * 1.02, z - w * 0.8], 0x1e1a18);
}

// ------------------------------------------------------------------ roofs

/** A roof over [x0, x1] × [z0, z1] with its eaves at y: hipped, sagging slopes, corners turned up a little. */
function hip(g: GB, x0: number, x1: number, z0: number, z1: number, y: number, rise: number, curl: number, hex: number, surf: Surf, lift = 0, k = 1): void {
  g.surf = surf;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const hx = (x1 - x0) / 2;
  const hz = (z1 - z0) / 2;
  const m = Math.min(hx, hz);
  const ring = (t: number): V3[] => {
    const a = hx - m * t;
    const b = hz - m * t;
    const yy = y + lift + rise * Math.pow(t, 1.45);
    const up = curl * (1 - t) * (1 - t);
    const out: V3[] = [];
    const side = (ax: number, az: number, bx: number, bz: number) => {
      for (const u of [0, 0.3, 0.7]) out.push([cx + ax + (bx - ax) * u, yy + (u ? 0 : up), cz + az + (bz - az) * u]);
    };
    side(-a, b, a, b);
    side(a, b, a, -b);
    side(a, -b, -a, -b);
    side(-a, -b, -a, b);
    return out;
  };
  const R = [ring(0), ring(0.45), ring(1)];
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 12; i++) {
      const n = (i + 1) % 12;
      g.quad(R[j][i], R[j][n], R[j + 1][n], R[j + 1][i], hex, Math.floor(i / 3) % 2 ? 0.88 * k : k);
    }
}

interface RoofLook {
  tile: number;
  soffit: number;
  snow: Snow | null;
  r: () => number;
}

/** A tiled hip roof with its dark soffit, ridge and end tiles; thick snow over it in winter. */
function hipRoof(g: GB, x0: number, x1: number, z0: number, z1: number, y: number, rise: number, over: number, L: RoofLook): void {
  const a = [x0 - over, x1 + over, z0 - over, z1 + over] as const;
  hip(g, ...a, y, rise, 0.28, L.tile, SURF.TILES);
  g.surf = SURF.TIMBER;
  g.quad([a[0], y - 0.03, a[2]], [a[1], y - 0.03, a[2]], [a[1], y - 0.03, a[3]], [a[0], y - 0.03, a[3]], L.soffit);
  rim(g, a[0], a[1], a[2], a[3], y - 0.12, y + 0.05, 0, mul(L.tile, 0.55));
  const hx = (a[1] - a[0]) / 2;
  const hz = (a[3] - a[2]) / 2;
  const len = Math.abs(hx - hz);
  if (L.snow) {
    const th = Math.min(0.62, 0.3 + rise * 0.16);
    snowRim(g, L.snow, a[0], a[1], a[2], a[3], y, th, L.r);
    hip(g, ...a, y, rise * 0.94, 0, L.snow.top, SURF.SNOW, th, L.snow.k);
    return;
  }
  g.surf = SURF.TILES;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const alongX = hx > hz;
  if (len > 0.3) {
    g.box(cx, y + rise + 0.12, cz, alongX ? 2 * len + 0.3 : 0.3, 0.3, alongX ? 0.3 : 2 * len + 0.3, mul(L.tile, 0.8));
    for (const s of [-1, 1]) g.box(cx + (alongX ? s * (len + 0.1) : 0), y + rise + 0.32, cz + (alongX ? 0 : s * (len + 0.1)), 0.3, 0.55, 0.3, mul(L.tile, 0.7));
  } else g.box(cx, y + rise + 0.2, cz, 0.26, 0.7, 0.26, mul(L.tile, 0.7));
}

/** The four upright faces round a rectangle. */
function rim(g: GB, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, out: number, hex: number): void {
  const a = x0 - out;
  const b = x1 + out;
  const c = z0 - out;
  const d = z1 + out;
  g.quad([a, y0, d], [b, y0, d], [b, y1, d], [a, y1, d], hex);
  g.quad([b, y0, d], [b, y0, c], [b, y1, c], [b, y1, d], hex, 0.92);
  g.quad([b, y0, c], [a, y0, c], [a, y1, c], [b, y1, c], hex, 0.86);
  g.quad([a, y0, c], [a, y0, d], [a, y1, d], [a, y1, c], hex, 0.92);
}

/** The soft edge of the snow round an eave, and icicles along the front. */
function snowRim(g: GB, S: Snow, x0: number, x1: number, z0: number, z1: number, y: number, th: number, r: () => number): void {
  g.surf = SURF.SNOW;
  const R = ([[-0.12, 0], [0.12 * th, 0.36 * th], [0.62 * th, 0.36 * th], [th, 0]] as const).map(([dy, o]): V3[] => [[x0 - o, y + dy, z1 + o], [x1 + o, y + dy, z1 + o], [x1 + o, y + dy, z0 - o], [x0 - o, y + dy, z0 - o]]);
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      g.quad(R[j][i], R[j][n], R[j + 1][n], R[j + 1][i], j === 2 ? S.top : S.edge, (j === 2 ? S.k : S.ke * (j ? 1 : 0.92)) * (i ? 0.95 : 1));
    }
  if (!rich()) return;
  g.surf = SURF.GRAIN;
  for (let x = x0 + 0.2; x < x1; x += 0.4 + r() * 0.9) {
    const l = 0.15 + r() * r() * 0.7;
    g.tri([x - 0.04, y - 0.05, z1 + 0.06], [x, y - 0.05 - l, z1 + 0.06], [x + 0.04, y - 0.05, z1 + 0.06], 0xc8dcec);
  }
}

/**
 * A gable roof over [x0, x1] × [z0, z1]: the ridge along x, or toward the street with its timbered
 * gable (a small lit window in it) facing the road.
 */
function gableRoof(k: Kit, x0: number, x1: number, z0: number, z1: number, y: number, rise: number, over: number, side: number, ridgeX: boolean, wall: number, wood: number, light: number, L: RoofLook): void {
  const { gb: g, win } = k;
  const S = (ridgeX ? z1 - z0 : x1 - x0) / 2;
  const A = (ridgeX ? x1 - x0 : z1 - z0) / 2;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  // a along the ridge, b across it (+b toward the street, or toward +x).
  const P = (a: number, yy: number, b: number): V3 => (ridgeX ? [cx + a, yy, cz + b] : [cx + b, yy, cz + a]);
  const q = (a: V3, b: V3, c: V3, d: V3, hex: number, kk = 1) => (ridgeX ? g.quad(a, b, c, d, hex, kk) : g.quad(d, c, b, a, hex, kk));
  const ye = y - (over * rise) / S;
  const E = A + side;
  const top = y + rise;
  g.surf = SURF.TILES;
  q(P(-E, ye, S + over), P(E, ye, S + over), P(E, top, 0), P(-E, top, 0), L.tile);
  q(P(E, ye, -S - over), P(-E, ye, -S - over), P(-E, top, 0), P(E, top, 0), L.tile, 0.86);
  // The soffit, and boards at the eaves and the verges.
  g.surf = SURF.TIMBER;
  for (const s of [-1, 1]) {
    q(P(-E, ye - 0.14, s * (S + over)), P(E, ye - 0.14, s * (S + over)), P(E, ye + 0.02, s * (S + over)), P(-E, ye + 0.02, s * (S + over)), mul(L.tile, 0.5));
    q(P(-E, ye - 0.14, s * (S + over)), P(E, ye - 0.14, s * (S + over)), P(E, y - 0.12, s * S), P(-E, y - 0.12, s * S), L.soffit);
  }
  for (const s of [-1, 1])
    for (const t of [-1, 1]) {
      const a = P(s * E, ye, t * (S + over));
      const b = P(s * E, top, 0);
      g.quad(a, b, [b[0], b[1] - 0.26, b[2]], [a[0], a[1] - 0.26, a[2]], wood, 0.95);
    }
  g.surf = SURF.PLASTER;
  for (const s of [-1, 1]) g.tri(P(s * A, y, S), P(s * A, y, -S), P(s * A, top, 0), wall, 0.96);
  if (ridgeX && rise > 1) {
    // The side gables: a beam at their foot, a post and struts.
    g.surf = SURF.TIMBER;
    for (const s of [-1, 1]) {
      const f: Face = (u, yy, o) => [cx + s * (A + o), yy, cz - s * u];
      rect(g, f, -S, y - 0.1, S, y + 0.08, 0.04, wood);
      rect(g, f, -0.08, y, 0.08, top - 0.12, 0.04, wood);
      rect(g, f, -S * 0.5, y + rise * 0.42, S * 0.5, y + rise * 0.5, 0.035, wood);
    }
  }
  if (!ridgeX) {
    // The gable to the street: tie beam, king post, struts, a lit lattice window.
    const f: Face = (u, yy, o) => [cx + u, yy, z1 + o];
    g.surf = SURF.TIMBER;
    rect(g, f, -S, y - 0.1, S, y + 0.14, 0.05, wood);
    rect(g, f, -0.09, y, 0.09, top - 0.15, 0.05, wood);
    const m = y + rise * 0.45;
    rect(g, f, -S * 0.52, m - 0.07, S * 0.52, m + 0.07, 0.045, wood);
    win.surf = SURF.PLASTER;
    rect(win, f, -S * 0.3, y + 0.3, S * 0.3, m - 0.16, 0.03, light);
    g.surf = SURF.TIMBER;
    for (const u of [-0.3, -0.15, 0.15, 0.3]) rect(g, f, u * S - 0.03, y + 0.3, u * S + 0.03, m - 0.16, 0.055, wood);
  }
  if (L.snow) {
    const th = Math.min(0.6, 0.3 + S * 0.09);
    const T = L.snow;
    g.surf = SURF.SNOW;
    const e = E + 0.1;
    // The ridge is rounded off: a shoulder either side of it.
    const sh = Math.min(0.5, S * 0.3);
    const ys = top - (sh * (top - ye)) / (S + over) + th;
    for (const s of [-1, 1]) {
      const kk = s > 0 ? 1 : 0.93;
      const Q = (a: V3, b: V3, c: V3, d: V3, hex: number, m: number) => (s > 0 ? q(a, b, c, d, hex, m) : q(b, a, d, c, hex, m));
      const O = S + over;
      Q(P(-e, ye + th, s * O), P(e, ye + th, s * O), P(e, ys, s * sh), P(-e, ys, s * sh), T.top, T.k * kk);
      Q(P(-e, ys, s * sh), P(e, ys, s * sh), P(e, ys + 0.07, 0), P(-e, ys + 0.07, 0), T.top, T.k);
      // The lip: swelling out over the eave and hanging below it.
      const n = rich() && ridgeX && s > 0 ? Math.max(1, Math.round(e / 1.1)) : 1;
      const lip = (a: number): V3[] => {
        const m = n > 1 ? lump(a) : 1;
        return [P(a, ye - 0.16 * m, s * (O + 0.02)), P(a, ye + th * 0.12, s * (O + th * 0.38 * m)), P(a, ye + th * 0.62, s * (O + th * 0.36 * m)), P(a, ye + th, s * O)];
      };
      let a = lip(-e);
      for (let i = 1; i <= n; i++) {
        const b = lip(-e + (2 * e * i) / n);
        for (let j = 0; j < 3; j++) Q(a[j], b[j], b[j + 1], a[j + 1], j === 2 ? T.top : T.edge, (j === 2 ? T.k : T.ke * (j ? 1 : 0.92)) * kk);
        a = b;
      }
      for (const t of [-1, 1]) {
        const c = lip(t * e);
        g.quad(c[0], c[3], P(t * e, ys, s * sh), P(t * e, top - 0.1, 0), T.edge, T.ke);
        g.quad(c[0], c[1], c[2], c[3], T.edge, T.ke);
        g.tri(P(t * e, ys, s * sh), P(t * e, ys + 0.07, 0), P(t * e, top - 0.1, 0), T.edge, T.ke);
      }
    }
    if (rich() && ridgeX) {
      g.surf = SURF.GRAIN;
      for (let a = -A; a < A; a += 0.4 + L.r() * 0.85) {
        const l = 0.15 + L.r() * L.r() * 0.7;
        g.tri(P(a - 0.04, ye - 0.05, S + over + 0.02), P(a, ye - 0.05 - l, S + over + 0.02), P(a + 0.04, ye - 0.05, S + over + 0.02), 0xc8dcec);
      }
    }
    return;
  }
  g.surf = SURF.TILES;
  const c = P(0, top + 0.08, 0);
  g.box(c[0], c[1], c[2], ridgeX ? 2 * E : 0.3, 0.24, ridgeX ? 0.3 : 2 * E, mul(L.tile, 0.78));
  for (const s of [-1, 1]) {
    const e = P(s * E, top + 0.2, 0);
    g.box(e[0], e[1], e[2], 0.3, 0.46, 0.3, mul(L.tile, 0.65));
  }
}

/** How far the stones under a porch's posts reach down (m). */
const FOOTING = 1.9;

/** A curved porch roof (karahafu) over the door: bell-shaped to the street, on two posts. */
function karahafu(k: Kit, u: number, zf: number, w: number, out: number, y: number, wood: number, tile: number, snow: Snow | null, r: () => number): void {
  const { gb: g } = k;
  const n = rich() ? 10 : 6;
  const prof = (t: number) => y + 0.62 * Math.pow(0.5 + 0.5 * Math.cos(Math.PI * t), 0.8) + 0.16 * Math.pow(Math.abs(t), 5);
  const X = (t: number) => u + (t * w) / 2;
  for (let i = 0; i < n; i++) {
    const a = -1 + (2 * i) / n;
    const b = -1 + (2 * (i + 1)) / n;
    const ya = prof(a);
    const yb = prof(b);
    g.surf = SURF.TILES;
    g.quad([X(a), ya + 0.1, zf + out], [X(b), yb + 0.1, zf + out], [X(b), yb + 0.1, zf], [X(a), ya + 0.1, zf], tile);
    g.surf = SURF.TIMBER;
    // The carved bargeboard, a gilt line under it, and the ceiling.
    g.quad([X(a), ya - 0.16, zf + out + 0.03], [X(b), yb - 0.16, zf + out + 0.03], [X(b), yb + 0.12, zf + out + 0.03], [X(a), ya + 0.12, zf + out + 0.03], wood);
    g.quad([X(a), ya - 0.2, zf + out + 0.02], [X(b), yb - 0.2, zf + out + 0.02], [X(b), yb - 0.15, zf + out + 0.02], [X(a), ya - 0.15, zf + out + 0.02], 0xb89048);
    g.quad([X(a), ya - 0.1, zf], [X(b), yb - 0.1, zf], [X(b), yb - 0.1, zf + out], [X(a), ya - 0.1, zf + out], mul(wood, 1.2));
    if (snow) {
      g.surf = SURF.SNOW;
      const m = (o: number, h: number, t: number, yy: number): V3 => [X(t) + t * 0.06, yy + h, zf + out + o];
      const lip: [number, number][] = [[0.04, 0.02], [0.2, 0.2], [0.16, 0.44], [-0.04, 0.6]];
      for (let j = 0; j < 3; j++) g.quad(m(...lip[j], a, ya), m(...lip[j], b, yb), m(...lip[j + 1], b, yb), m(...lip[j + 1], a, ya), j === 2 ? snow.top : j ? snow.edge : snow.lamp, j === 2 ? snow.k : j ? snow.ke : snow.kl);
      g.quad(m(-0.04, 0.6, a, ya), m(-0.04, 0.6, b, yb), [X(b), yb + 0.62, zf], [X(a), ya + 0.62, zf], snow.top, snow.k);
      for (const [t, yy, i0] of [[a, ya, 0], [b, yb, n - 1]] as const) if (i === i0) g.quad(m(0.04, 0.02, t, yy), m(-0.04, 0.6, t, yy), [X(t), yy + 0.62, zf], [X(t), yy, zf], snow.edge, snow.ke);
    }
  }
  void r;
  // The pendant in the middle, the beam across, the posts on their stones.
  g.surf = SURF.TIMBER;
  g.box(u, y + 0.3, zf + out + 0.06, 0.34, 0.36, 0.06, 0xb89048);
  g.box(u, y - 0.08, zf + out - 0.12, w - 0.3, 0.2, 0.16, wood);
  for (const s of [-1, 1]) {
    g.box(u + s * (w / 2 - 0.28), y / 2, zf + out - 0.12, 0.17, y, 0.17, wood);
    g.surf = SURF.STONE;
    // (Down into the ground: before the house it may lie lower than its floor.)
    g.box(u + s * (w / 2 - 0.28), 0.24 - FOOTING / 2, zf + out - 0.12, 0.34, FOOTING, 0.34, 0x9a948a);
    g.surf = SURF.TIMBER;
  }
}

/** A sliding door aglow behind a noren in three strips. */
function entrance(k: Kit, f: Face, u: number, w: number, noren: number, light: number, wood: number): void {
  const { gb, win } = k;
  win.surf = SURF.PLASTER;
  rect(win, f, u - w / 2, 0.12, u + w / 2, 2.15, 0.03, light);
  gb.surf = SURF.TIMBER;
  for (const s of [-1, 0, 1]) rect(gb, f, u + (s * w) / 2 - 0.05, 0.1, u + (s * w) / 2 + 0.05, 2.2, 0.06, wood);
  rect(gb, f, u - w / 2, 0.1, u + w / 2, 0.42, 0.05, wood);
  hbar(gb, f, u - w / 2 - 0.1, u + w / 2 + 0.1, 2.16, 2.3, 0, 0.2, wood);
  gb.surf = SURF.PLASTER;
  for (let i = 0; i < 3; i++) {
    const a = u - w / 2 + (i * w) / 3 + 0.03;
    rect(gb, f, a, 1.45, a + w / 3 - 0.06, 2.16, 0.18, noren);
  }
  // A crest on the middle strip.
  rect(gb, f, u - 0.13, 1.68, u + 0.13, 1.94, 0.19, noren === 0xe8e0d0 ? 0x2a2a30 : 0xf0e8d8);
}

// ------------------------------------------------------------------ the houses

/** Wall finishes: the house's own plaster (0 here), dark boards, ochre, clay red, tea green. */
const FINISH: ('own' | 'boards' | number)[] = ['own', 'boards', 0xd8b880, 'own', 0xb87a5c, 'boards', 'own', 0xb4b496];

/** The streams of a house, its lamps and its colours. */
function setUp(k: Kit, p: Plot, bp: BuildingPart, look: OnsenLook) {
  const r = stream(bp.seed, SHAPE_SALT);
  const lamps: Lamps = { ev: evening(k.b), l: stream(bp.seed, LIGHT_SALT) };
  const wood = pick(r, WOOD);
  const plaster = look === 'village' && r() < 0.4 ? 0xd8c8a4 : pick(r, PLASTER);
  const tile = look === 'village' && r() < 0.55 ? pick(r, RUST) : pick(r, TILE);
  // The walls' finish goes round by turns along the row, so neighbours differ.
  const dress = stream(bp.seed, DRESS_SALT);
  const f = FINISH[(p.id + Math.floor((bp.lx + p.w / 2) / 4.2)) % FINISH.length];
  const boards = f === 'boards';
  return { r, dress, lamps, wood, plaster: boards ? mul(wood, 1.55) : typeof f === 'number' ? f : plaster, boards, tile, snow: snowOf(k.b) };
}

/** The bare box of a house: plaster to the street, boards behind and low on the sides, a stone foot. */
function shell(k: Kit, w: number, d: number, h: number, plaster: number, wood: number, low: number, boards: boolean): void {
  const { gb } = k;
  const F: [Face, number][] = [
    [(u, y, o) => [w / 2 + o, y, -u], d],
    [(u, y, o) => [-w / 2 - o, y, u], d],
    [(u, y, o) => [-u, y, -d / 2 - o], w],
  ];
  gb.surf = boards ? SURF.BOARDS : SURF.PLASTER;
  rect(gb, (u, y, o) => [u, y, d / 2 + o], -w / 2, 0, w / 2, h, 0, plaster);
  for (const [f, L] of F) {
    gb.surf = SURF.BOARDS;
    rect(gb, f, -L / 2, 0, L / 2, low, 0, mul(wood, 1.25));
    gb.surf = boards ? SURF.BOARDS : SURF.PLASTER;
    rect(gb, f, -L / 2, low, L / 2, h, 0, mul(plaster, 0.92));
  }
  gb.surf = SURF.STONE;
  rect(gb, (u, y, o) => [u, y, d / 2 + o], -w / 2, 0, w / 2, 0.32, 0.05, 0x8a857a);
}

/**
 * Side and back walls: storey beams and posts always, and on tall houses a window at the top, over the neighbour's
 * roof. `seen` 1: windows too, drawn flat (backs of the front row; none on the ground floor). 3: the same on
 * every floor (the rows behind: they stand free, up the slopes too). 2: a wall beside open ground: windows under their own little
 * roofs, some shuttered or with blinds, an eave over the ground floor, a downpipe, firewood or a rack below.
 */
function plainWall(k: Kit, f: Face, L: number, floors: [number, number][], h: number, wood: number, seen: 0 | 1 | 2 | 3, lamps: Lamps, tile: number, snow: Snow | null, r: () => number): void {
  const { gb, win } = k;
  gb.surf = SURF.TIMBER;
  for (const [, y1] of floors) rect(gb, f, -L / 2, y1 - 0.12, L / 2, y1 + 0.08, 0.03, wood);
  const n = Math.max(2, Math.round(L / 3.2));
  for (let i = 0; i <= n; i++) {
    const u = -L / 2 + 0.08 + ((L - 0.16) * i) / n;
    rect(gb, f, u - 0.08, 0, u + 0.08, h, 0.035, wood);
  }
  if (!seen) {
    if (floors.length < 3) return;
    const [y0, y1] = floors[floors.length - 1];
    const u = (r() - 0.5) * L * 0.4;
    win.surf = SURF.PLASTER;
    rect(win, f, u - 0.55, y0 + 1.0, u + 0.55, y1 - 0.7, 0.03, room(lamps, 0.5));
    gb.surf = SURF.TIMBER;
    rect(gb, f, u - 0.04, y0 + 1.0, u + 0.04, y1 - 0.7, 0.05, wood);
    return;
  }
  const full = seen === 2 && rich();
  floors.forEach(([y0, y1], j) => {
    // (Behind the front row the ground floor is hidden.)
    if (seen === 1 && j === 0) return;
    gb.surf = SURF.TIMBER;
    // A rail at sill height ties the frame.
    if (y1 - y0 > 2.2) rect(gb, f, -L / 2, y0 + 0.78, L / 2, y0 + 0.88, 0.03, wood);
    // (One window on every floor at least.)
    const must = Math.floor(r() * n);
    for (let i = 0; i < n; i++) {
      const x = r();
      if ((i !== must && x < (seen === 2 ? 0.18 : j === 0 ? 0.6 : 0.42)) || y1 - y0 < 2.2) continue;
      const u = -L / 2 + (L * (i + 0.5)) / n;
      const ww = Math.min(x < 0.45 ? 0.9 : 1.7, L / n - 0.6);
      if (ww < 0.5) continue;
      const a = y0 + 0.95;
      const b = y1 - 0.6;
      win.surf = SURF.PLASTER;
      rect(win, f, u - ww / 2, a, u + ww / 2, b, 0.03, room(lamps, seen === 2 ? 0.62 : 0.5));
      gb.surf = SURF.TIMBER;
      rect(gb, f, u - 0.035, a, u + 0.035, b, 0.05, wood);
      if (!full) continue;
      const m = (a + b) / 2;
      rect(gb, f, u - ww / 2, m - 0.03, u + ww / 2, m + 0.03, 0.045, wood);
      hbar(gb, f, u - ww / 2 - 0.14, u + ww / 2 + 0.14, b, b + 0.09, 0, 0.3, wood);
      hbar(gb, f, u - ww / 2 - 0.08, u + ww / 2 + 0.08, a - 0.09, a, 0, 0.12, wood);
      if (snow) snowRoll(gb, snow, f(u - ww / 2 - 0.14, b + 0.08, 0.16), f(u + ww / 2 + 0.14, b + 0.08, 0.16), 0.15, 0.16, false, true, false);
      const y = r();
      if (y < 0.3) {
        // A blind, half let down.
        gb.surf = SURF.GRAIN;
        rect(gb, f, u - ww / 2, b - (b - a) * (0.35 + 0.3 * r()), u + ww / 2, b, 0.14, 0xb09a62);
      } else if (y < 0.6 && L / n - ww > 1.2) {
        // The box its shutters slide into.
        gb.surf = SURF.BOARDS;
        vbar(gb, f, u + ww / 2 + 0.03, u + ww / 2 + 0.55, a, b, 0, 0.14, mul(wood, 1.4));
      }
    }
  });
  if (seen !== 2) return;
  if (floors.length > 1) eave(k, f, -L / 2 + 0.05, L / 2 - 0.05, floors[0][1] + 0.02, 0.75, 0.3, tile, snow, r);
  // The downpipe, from the roof's gutter.
  gb.surf = SURF.METAL;
  vbar(gb, f, -L / 2 + 0.3, -L / 2 + 0.4, 0, h, 0.02, 0.13, 0x6a4a38);
  if (!rich()) return;
  // Along the foot: firewood under its board, or a bamboo rack.
  const w = Math.min(L * 0.3, 2.6);
  const u = (r() - 0.5) * (L - w - 1.4);
  if (r() < 0.55) {
    gb.surf = SURF.GRAIN;
    hbar(gb, f, u - w / 2, u + w / 2, 0.1, 1.15, 0, 0.42, 0x8a6a48);
    for (let y = 0.3; y < 1.1; y += 0.22) rect(gb, f, u - w / 2, y, u + w / 2, y + 0.05, 0.43, 0x4a3626);
    if (snow) snowRoll(gb, snow, f(u - w / 2, 1.14, 0.22), f(u + w / 2, 1.14, 0.22), 0.24, 0.24);
  } else {
    gb.surf = SURF.TIMBER;
    rect(gb, f, u - w / 2, 0.1, u + w / 2, 1.75, 0.16, 0xb09a5e);
    for (const y of [0.45, 1.4]) rect(gb, f, u - w / 2, y, u + w / 2, y + 0.08, 0.18, 0x4a3a24);
  }
}

/** A ryokan. `full`: in the front row; else a plain house with lit windows. */
function yado(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb, win } = k;
  const look = p.look ?? 'grand';
  const { r, dress, lamps, wood, plaster, boards, tile, snow } = setUp(k, p, bp, look);
  const { w, d, h } = bp;
  const n = Math.max(2, Math.round(h / 3.05));
  const g = Math.min(3.3, h / n + 0.25);
  const fh = (h - g) / (n - 1);
  const floors: [number, number][] = Array.from({ length: n }, (_, i) => (i ? [g + (i - 1) * fh, g + i * fh] : [0, g]));
  const front: Face = (u, y, o) => [u, y, d / 2 + o];
  const L: RoofLook = { tile, soffit: 0x2c201a, snow, r };
  shell(k, w, d, h, plaster, wood, g * 0.9, boards);
  const roofKind = r();
  const light = room(lamps, 0.7);
  if (!full) {
    behind(k, w, d, h, floors, wood, lamps, tile, snow, dress);
    if (roofKind < 0.6) gableRoof(k, -w / 2, w / 2, -d / 2, d / 2, h, Math.min(2.2, d * 0.2), 0.7, 0.25, true, plaster, wood, light, L);
    else hipRoof(gb, -w / 2, w / 2, -d / 2, d / 2, h, Math.min(w, d) * 0.3, 0.7, L);
    return;
  }
  // ---- the frame
  const turret = look !== 'village' && w > 8 && n >= 3 && r() < 0.4 ? (r() < 0.5 ? -1 : 1) : 0;
  const tw = turret ? 2.9 : 0;
  // (The turret takes one end of the front; everything else keeps to the rest.)
  const u0 = turret < 0 ? -w / 2 + tw : -w / 2;
  const u1 = turret > 0 ? w / 2 - tw : w / 2;
  const W = u1 - u0;
  const bays = Math.max(2, Math.round(W / 1.95));
  const bw = W / bays;
  gb.surf = SURF.TIMBER;
  for (let i = 0; i <= bays; i++) {
    const u = Math.max(-w / 2 + 0.09, Math.min(w / 2 - 0.09, u0 + i * bw));
    vbar(gb, front, u - 0.09, u + 0.09, 0, h, 0, 0.09, wood);
  }
  for (const [, y1] of floors) hbar(gb, front, u0, u1, y1 - 0.24, y1 - 0.04, 0, 0.11, wood);
  // ---- the ground floor: the door, slatted windows
  const doorBay = turret ? (turret > 0 ? 0 : bays - 1) : Math.floor(range(r, 0.2, 0.8) * bays);
  const du = u0 + (doorBay + 0.5) * bw;
  const dw = Math.min(1.9, bw - 0.3);
  const noren = pick(r, NOREN);
  const hall = lamps.ev < 0.3 ? 0x40342a : pick(lamps.l, WARM);
  entrance(k, front, du, dw, noren, hall, wood);
  for (let i = 0; i < bays; i++) {
    if (i === doorBay) continue;
    const a = u0 + i * bw + 0.16;
    const b = u0 + (i + 1) * bw - 0.16;
    const kind = r();
    if (kind < 0.6) slats(k, front, a, b, 0.55, g - 0.75, 0.03, room(lamps, 0.85), wood);
    else shoji(k, front, a, b, 0.4, g - 0.7, 0.03, room(lamps, 0.85), wood);
  }
  // ---- the floors above
  const style = r();
  const boarded = r() < 0.3;
  // Bamboo blinds hung between the balcony's posts, on some houses; a red rail on a few.
  const blinds = dress() < 0.35;
  const rail = dress() < 0.14 ? 0x8a3626 : wood;
  for (let j = 1; j < n; j++) {
    const [y0, y1] = floors[j];
    const top = j === n - 1;
    // Balconies on most floors: across the whole front, or before the middle bays.
    const full_ = style < 0.6 || (style < 0.85 && j % 2 === 1);
    const has = look === 'village' ? r() < 0.6 : full_ || r() < 0.4;
    const inset = full_ ? 0 : bw * Math.min(1, Math.floor(bays / 4));
    const deck = 0.95;
    // Rooms of two or three bays each.
    let i = 0;
    while (i < bays) {
      const m = Math.min(bays - i, 1 + Math.floor(r() * 2.6));
      const c = room(lamps, 0.72);
      const plain = r() < 0.12;
      for (let q = i; q < i + m; q++) {
        const a = u0 + q * bw + 0.13;
        const b = u0 + (q + 1) * bw - 0.13;
        if (plain && m === 1) {
          // A bay of plaster with a small round window.
          win.surf = SURF.PLASTER;
          rect(win, front, (a + b) / 2 - 0.4, y0 + 1.0, (a + b) / 2 + 0.4, y0 + 1.8, 0.03, c);
          gb.surf = SURF.TIMBER;
          rect(gb, front, (a + b) / 2 - 0.03, y0 + 1.0, (a + b) / 2 + 0.03, y0 + 1.8, 0.05, wood);
          continue;
        }
        shoji(k, front, a, b, y0 + (has ? 0.12 : 0.7), y1 - 0.62, 0.03, c, wood);
      }
      i += m;
    }
    // The eave under this floor, the balcony on it.
    if (has) gallery(k, front, u0 + inset + 0.02, u1 - inset - 0.02, y0 + 0.02, deck, top ? y1 - y0 + 0.1 : y1 - y0 - 0.42, rail, boarded, snow);
    if (has && blinds) {
      gb.surf = SURF.GRAIN;
      for (let q = Math.round(inset / bw); q < bays - Math.round(inset / bw); q++) if (dress() < 0.4) rect(gb, front, u0 + q * bw + 0.1, y1 - 0.45 - 0.5 - 0.7 * dress(), u0 + (q + 1) * bw - 0.1, y1 - 0.45, deck - 0.12, 0xb09a62);
    }
    eave(k, front, u0 - (turret < 0 ? 0 : 0.02), u1 + (turret > 0 ? 0 : 0.02), y0 - 0.14, has ? (j === 1 ? 1.3 : 0.55) : 0.8, j === 1 ? 0.42 : 0.24, tile, snow, r, j === 1);
    // Lanterns under the first eave.
    if (j === 1 && rich()) {
      const red = r() < 0.3;
      const m = Math.max(1, Math.round(W / 2.6));
      for (let q = 0; q < m; q++) {
        const u = u0 + ((q + 0.5) * W) / m;
        if (Math.abs(u - du) > 1.7) paperLamp(k, u, y0 - 0.92, d / 2 + 0.95, red);
      }
    }
  }
  // ---- the corner turret: a storey higher, windows round it, its own hip roof
  if (turret) {
    const x0 = turret > 0 ? w / 2 - tw : -w / 2;
    const x1 = x0 + tw;
    const o = 0.55;
    const th = h + 2.3;
    const F: Face = (u, y, q) => [(x0 + x1) / 2 + u, y, d / 2 + o + q];
    const inner: Face = turret > 0 ? (u, y, q) => [x0 - q, y, d / 2 + o - tw / 2 + u] : (u, y, q) => [x1 + q, y, d / 2 + o - tw / 2 - u];
    const outer: Face = turret > 0 ? (u, y, q) => [x1 + q, y, d / 2 + o - tw / 2 - u] : (u, y, q) => [x0 - q, y, d / 2 + o - tw / 2 + u];
    const back: Face = (u, y, q) => [(x0 + x1) / 2 - u, y, d / 2 + o - tw - q];
    gb.surf = SURF.PLASTER;
    rect(gb, F, -tw / 2, 0, tw / 2, th, 0, plaster);
    rect(gb, inner, -tw / 2, 0, tw / 2, th, 0, plaster);
    rect(gb, outer, -tw / 2, 0, tw / 2, th, 0, plaster);
    rect(gb, back, -tw / 2, h, tw / 2, th, 0, plaster);
    gb.surf = SURF.TIMBER;
    for (const s of [-1, 1]) vbar(gb, F, (s * tw) / 2 - 0.1, (s * tw) / 2 + 0.1, 0, th, -0.05, 0.08, wood);
    const levels: [number, number][] = [...floors, [h, th]];
    levels.forEach(([y0, y1], j) => {
      gb.surf = SURF.TIMBER;
      hbar(gb, F, -tw / 2, tw / 2, y1 - 0.2, y1, 0, 0.12, wood);
      const c = room(lamps, j === n ? 0.95 : 0.75);
      const y = y0 + (j ? 0.65 : 0.55);
      if (j === 0) slats(k, F, -tw / 2 + 0.25, tw / 2 - 0.25, y, y1 - 0.6, 0.03, c, wood);
      else shoji(k, F, -tw / 2 + 0.22, tw / 2 - 0.22, y, y1 - 0.42, 0.03, c, wood);
      if (j === n) for (const s of [inner, outer, back]) shoji(k, s, -tw / 2 + 0.3, tw / 2 - 0.3, y, y1 - 0.42, 0.03, c, wood);
      if (j && j < n) eave(k, F, -tw / 2 - 0.05, tw / 2 + 0.05, y0 - 0.1, 0.5, 0.24, tile, snow, r);
    });
    hipRoof(gb, x0, x1, d / 2 + o - tw, d / 2 + o, th, 1.25, 0.65, L);
  }
  // ---- the roof
  const over = 1.0;
  const zf = d / 2 + 0.25;
  if (look === 'village' || roofKind < 0.32) gableRoof(k, -w / 2, w / 2, -d / 2, zf, h, Math.min(2.5, d * 0.2), over, 0.12, true, plaster, wood, light, L);
  else if (roofKind < 0.6 && w < 11) gableRoof(k, -w / 2, w / 2, -d / 2, zf, h, w * 0.3, 0.35, over, false, plaster, wood, light, L);
  else {
    const rise = Math.min(w, d) * 0.28;
    hipRoof(gb, -w / 2 + 0.35, w / 2 - 0.35, -d / 2, zf, h, rise, over - 0.25, L);
    const x = r();
    if (x < 0.55) {
      // A cross gable out of the front slope.
      const gw = Math.min(W * 0.55, 4.6);
      const gu = (u0 + u1) / 2;
      gableRoof(k, gu - gw / 2, gu + gw / 2, 0, zf + 0.35, h + 0.12, gw * 0.36, 0.3, 0.3, false, plaster, wood, room(lamps, 0.8), L);
    } else if (look === 'grand') {
      // A lantern room riding the ridge, lit on all sides.
      const s = 1.55;
      const y0 = h + rise * 0.7;
      const y1 = y0 + 2.3;
      const cz = (zf - d / 2) / 2;
      gb.surf = SURF.PLASTER;
      rim(gb, -s, s, cz - s, cz + s, y0, y1, 0, plaster);
      const c = lamps.ev < 0.3 ? 0x9c9480 : pick(lamps.l, WARM);
      const sides: Face[] = [(u, y, o) => [u, y, cz + s + o], (u, y, o) => [s + o, y, cz - u], (u, y, o) => [-u, y, cz - s - o], (u, y, o) => [-s - o, y, cz + u]];
      for (const f of sides) shoji(k, f, -s + 0.2, s - 0.2, y1 - 1.35, y1 - 0.25, 0.03, c, wood);
      gb.surf = SURF.TIMBER;
      rim(gb, -s, s, cz - s, cz + s, y1 - 1.55, y1 - 1.38, 0.1, wood);
      hipRoof(gb, -s, s, cz - s, cz + s, y1, 0.95, 0.55, L);
    }
  }
  // ---- sides and back
  const right: Face = (u, y, o) => [w / 2 + o, y, -u];
  const left: Face = (u, y, o) => [-w / 2 - o, y, u];
  const free = freeEnds(p, bp);
  plainWall(k, right, d, floors, h, wood, free.right ? 2 : 0, lamps, tile, snow, dress);
  plainWall(k, left, d, floors, h, wood, free.left ? 2 : 0, lamps, tile, snow, dress);
  plainWall(k, (u, y, o) => [-u, y, -d / 2 - o], w, floors, h, wood, 1, lamps, tile, snow, dress);
  // ---- porch, signs, light on the step
  const porch = look !== 'village' && r() < (look === 'grand' ? 0.75 : 0.4);
  const zd = d / 2;
  if (porch) karahafu(k, du, zd, dw + 1.3, 1.25, 2.55, wood, tile, snow, r);
  for (const s of [-1, 1]) paperLamp(k, du + s * (dw / 2 + 0.36), 1.95, zd + (porch ? 1.1 : 0.4), look !== 'village' && r() < 0.35, 1.15);
  if (r() < (look === 'village' ? 0.45 : 0.75)) {
    const su = (du > (u0 + u1) / 2 ? u0 : u1) + (du > (u0 + u1) / 2 ? 0.35 : -0.35);
    const y = g + 0.35;
    bladeSign(k, front, su, y, Math.min(h - 0.5, y + range(r, 2.2, 3.4)), 1.0, r);
  }
  warm(k, du, zd, dw, g, porch);
}

/**
 * A house in the rows behind, all round: it is seen over the front row, up a slope, across the creek or a hairpin.
 * Its street side has a boarded foot, a door and a small eave (`lift`: how far that face stands out of the box).
 */
export function behind(k: Kit, w: number, d: number, h: number, floors: [number, number][], wood: number, lamps: Lamps, tile: number, snow: Snow | null, r: () => number, lift = 0): void {
  plainWall(k, (u, y, o) => [w / 2 + o, y, -u], d, floors, h, wood, 3, lamps, tile, snow, r);
  plainWall(k, (u, y, o) => [-w / 2 - o, y, u], d, floors, h, wood, 3, lamps, tile, snow, r);
  plainWall(k, (u, y, o) => [-u, y, -d / 2 - o], w, floors, h, wood, 3, lamps, tile, snow, r);
  const { gb } = k;
  const f: Face = (u, y, o) => [u, y, d / 2 + lift + o];
  gb.surf = SURF.BOARDS;
  rect(gb, f, -w / 2, 0, w / 2, 0.95, 0.02, mul(wood, 1.25));
  plainWall(k, f, w, floors, h, wood, 3, lamps, tile, snow, r);
  const dx = (r() - 0.5) * (w - 1.8);
  gb.surf = SURF.BOARDS;
  rect(gb, f, dx - 0.65, 0.1, dx + 0.65, 2.1, 0.06, mul(wood, 0.8));
  if (floors.length < 2) return;
  const y = floors[0][1];
  gb.surf = snow ? SURF.SNOW : SURF.TILES;
  gb.quad(f(-w / 2, y - 0.35, 0.8), f(w / 2, y - 0.35, 0.8), f(w / 2, y + 0.05, 0), f(-w / 2, y + 0.05, 0), snow ? snow.top : tile, snow ? snow.k : 1);
  rect(gb, f, -w / 2, y - (snow ? 0.55 : 0.45), w / 2, y - 0.35, 0.8, snow ? snow.edge : mul(tile, 0.55), snow ? snow.ke : 1);
}
/** The same for a house of the old town and festival streets (nipponOldMesh.ts), whose storeys part at `split`. */
export function dressBehind(k: Kit, bp: BuildingPart, split: number, wood: number, tile: number): void {
  const r = stream(bp.seed, DRESS_SALT);
  const lamps: Lamps = { ev: evening(k.b), l: stream(bp.seed, LIGHT_SALT) };
  behind(k, bp.w, bp.d, bp.h, bp.h - split > 1.2 ? [[0, split], [split, bp.h]] : [[0, bp.h]], wood, lamps, tile, null, r, 0.05);
}

/** Which side walls of a house are seen: the plot's free ends, for its outermost houses. */
function freeEnds(p: Plot, bp: BuildingPart): { left: boolean; right: boolean } {
  // (Local +x points back along the road on the right-hand side: fabric.ts `corner`.)
  const plus = p.side > 0 ? 2 : 1;
  const minus = p.side > 0 ? 1 : 2;
  const f = p.free ?? 3;
  return { right: bp.lx + bp.w / 2 > p.w / 2 - 0.6 && !!(f & plus), left: bp.lx - bp.w / 2 < -p.w / 2 + 0.6 && !!(f & minus) };
}

/** The warm light out of a door: a pool on the paving before it and on the wall round it. */
function warm(k: Kit, u: number, zf: number, w: number, g: number, porch: boolean): void {
  if (evening(k.b) < 0.3) return;
  const { gb } = k;
  const c = gb.world([u, 0.1, zf + 1.5]);
  groundPool(c[0], c[1], c[2], 3.2, 0xff9434, porch ? 0.44 : 0.36);
  const W = (a: number, y: number, o: number) => gb.world([a, y, zf + o]);
  const e = w / 2 + 1.7;
  pool([W(u - e, 0, 0.12), W(u + e, 0, 0.12), W(u + e, g + 0.7, 0.12), W(u - e, g + 0.7, 0.12)], 0xff9434, 0.28);
}

/** A small shop: an open front with goods under an eave or a striped awning, living rooms above. */
function mise(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb, win } = k;
  const look = p.look ?? 'grand';
  const { r, dress, lamps, wood, plaster, boards, tile, snow } = setUp(k, p, bp, look);
  const { w, d, h } = bp;
  const one = h < 4.6;
  const g = one ? h : 3.0;
  const floors: [number, number][] = one ? [[0, h]] : [[0, g], [g, h]];
  const front: Face = (u, y, o) => [u, y, d / 2 + o];
  const L: RoofLook = { tile, soffit: 0x2c201a, snow, r };
  shell(k, w, d, h, plaster, wood, g * 0.9, boards);
  const light = room(lamps, 0.7);
  const ridgeX = r() < 0.55;
  if (full) {
    const open = lamps.ev < 0.3 ? 0x4a3c2e : mul(pick(lamps.l, WARM), 0.62);
    // The shop: a lit room behind the counter, shelves, goods in rows of colour.
    win.surf = SURF.PLASTER;
    rect(win, front, -w / 2 + 0.25, 0.75, w / 2 - 0.25, 2.3, 0.02, open);
    gb.surf = SURF.TIMBER;
    rect(gb, front, -w / 2 + 0.25, 1.5, w / 2 - 0.25, 1.56, 0.04, wood);
    gb.surf = SURF.PLASTER;
    const goods = [0xc8402a, 0xe8c050, 0x4a7a4a, 0xe8e0d0, 0x3a5a8a, 0xd88a4a];
    const m = Math.max(3, Math.round(w / 0.55));
    for (let i = 0; i < m; i++) {
      const a = -w / 2 + 0.35 + ((w - 0.7) * i) / m;
      if (r() < 0.8) rect(gb, front, a, 1.56, a + 0.34, 1.62 + r() * 0.3, 0.05, pick(r, goods));
      if (rich()) hbar(gb, front, a, a + (w - 0.7) / m - 0.06, 0.74, 0.88 + r() * 0.12, 0.05, 0.5, pick(r, goods));
    }
    gb.surf = SURF.BOARDS;
    hbar(gb, front, -w / 2 + 0.2, w / 2 - 0.2, 0.05, 0.74, 0, 0.52, mul(wood, 1.4));
    gb.surf = SURF.TIMBER;
    for (const s of [-1, 1]) vbar(gb, front, s * (w / 2 - 0.1) - 0.1, s * (w / 2 - 0.1) + 0.1, 0, h, 0, 0.12, wood);
    hbar(gb, front, -w / 2, w / 2, 2.3, 2.5, 0, 0.14, wood);
    if (r() < 0.45) {
      // A striped awning.
      const a = pick(r, [0xa83428, 0x2a4a7a, 0x2f6a4a, 0xc88a3a]);
      const s = Math.max(3, Math.round(w / 0.6));
      gb.surf = SURF.PLASTER;
      for (let i = 0; i < s; i++) {
        const x0 = -w / 2 + 0.1 + ((w - 0.2) * i) / s;
        const x1 = -w / 2 + 0.1 + ((w - 0.2) * (i + 1)) / s;
        gb.quad(front(x0, 2.25, 1.15), front(x1, 2.25, 1.15), front(x1, 2.75, 0.1), front(x0, 2.75, 0.1), i % 2 ? a : 0xeee6d6);
        rect(gb, front, x0, 2.05, x1, 2.25, 1.15, i % 2 ? a : 0xeee6d6, 0.92);
      }
      if (snow) snowSlab(gb, snow, front, -w / 2 + 0.1, w / 2 - 0.1, 2.75, 0.1, 2.25, 1.15, 0.34, r, true);
    } else if (!one) eave(k, front, -w / 2, w / 2, 2.95, 1.05, 0.4, tile, snow, r, true);
    for (const s of [-1, 1]) paperLamp(k, s * (w / 2 - 0.45), 1.95, d / 2 + 0.9, r() < 0.5);
    if (!one) {
      // Upstairs: a band of windows, a flower rail now and then.
      const a = -w / 2 + 0.35;
      const b = w / 2 - 0.35;
      const c = room(lamps, 0.6);
      if (r() < 0.6) shoji(k, front, a, b, g + 0.75, h - 0.55, 0.03, c, wood);
      else slats(k, front, a, b, g + 0.75, h - 0.55, 0.03, c, wood);
      gb.surf = SURF.TIMBER;
      hbar(gb, front, a - 0.1, b + 0.1, g + 0.62, g + 0.75, 0, 0.2, wood);
      hbar(gb, front, -w / 2, w / 2, h - 0.3, h - 0.1, 0, 0.1, wood);
      if (r() < 0.5) bladeSign(k, front, (r() < 0.5 ? -1 : 1) * (w / 2 - 0.3), g + 0.3, h - 0.25, 0.1, r);
    }
    warm(k, 0, d / 2, w - 1.4, g, false);
    const free = freeEnds(p, bp);
    plainWall(k, (u, y, o) => [w / 2 + o, y, -u], d, floors, h, wood, free.right ? 2 : 0, lamps, tile, snow, dress);
    plainWall(k, (u, y, o) => [-w / 2 - o, y, u], d, floors, h, wood, free.left ? 2 : 0, lamps, tile, snow, dress);
    plainWall(k, (u, y, o) => [-u, y, -d / 2 - o], w, floors, h, wood, 1, lamps, tile, snow, dress);
  } else {
    behind(k, w, d, h, floors, wood, lamps, tile, snow, dress);
  }
  if (ridgeX) gableRoof(k, -w / 2, w / 2, -d / 2, d / 2, h, Math.min(1.9, d * 0.18), 0.75, 0.1, true, plaster, wood, light, L);
  else gableRoof(k, -w / 2, w / 2, -d / 2, d / 2, h, w * 0.32, 0.25, 0.75, false, plaster, wood, light, L);
}

/** Draws a house of the onsen street. */
export function drawOnsenHouse(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  if (bp.jp === 'mise') mise(k, p, bp, full);
  else yado(k, p, bp, full);
}

export { hbar, rect, snowSlab, vbar, SNOW_EDGE, SNOW_TOP, type Face };
