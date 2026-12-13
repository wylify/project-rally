// What makes the guard rails show up, above all at night: a marked terminal at
// both ends of every run (a rounded nose on steel, a striped reflector panel on
// a post) and round reflectors every few metres along it. Painted in the land's
// own colours: red and white in Europe, yellow and black in the industrial
// lands, and in Japan yellow and black ends with white posts carrying round
// orange reflectors between them.
//
// Looks only: nothing here collides, and there are no random rolls, so no
// landscape is generated any differently. The reflective faces are built with
// `gb.glow` (retro.ts): the headlights light them far beyond their reach.

import type { Biome } from './biomes';
import type { Rail } from './stage';
import { SURF } from './atlas';
import type { GB } from './structures';

type V3 = [number, number, number];

/** Ends of a run that carry on into another run (an endless road laid in pieces): [start, end]. */
export const railJoins = new WeakMap<Rail, [boolean, boolean]>();

/** The road the rail stands beside. */
export interface TrimRoad {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  nearestIndex(x: number, z: number): number;
}

export type RoadStyle = 'europe' | 'japan' | 'industrial';
export const roadStyle = (b: Biome): RoadStyle => (b.family === 'japan' ? 'japan' : b.family === 'industrial' ? 'industrial' : 'europe');

const YELLOW = 0xf2c010;
const BLACK = 0x17171a;
const RED = 0xd42a20;
const WHITE = 0xf4f2ea;
const ORANGE = 0xf58a14;
const POST = 0x5a5a5e;

/** The panel colours of a land's terminals and markers. */
export const panelColours = (style: RoadStyle): [number, number] => (style === 'europe' ? [RED, WHITE] : [YELLOW, BLACK]);

/** A polygon cut to the side of a line where u + v is above (or below) `at`. */
function cut(poly: [number, number][], at: number, above: boolean): [number, number][] {
  const out: [number, number][] = [];
  const d = (p: [number, number]) => (above ? p[0] + p[1] - at : at - p[0] - p[1]);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = d(a);
    const db = d(b);
    if (da >= 0) out.push(a);
    if (da * db < 0) out.push([a[0] + ((b[0] - a[0]) * da) / (da - db), a[1] + ((b[1] - a[1]) * da) / (da - db)]);
  }
  return out;
}

/**
 * A striped reflector panel standing upright, its foot middle at (x, y, z),
 * its width along the unit (ux, uz): the stripes run down towards +(ux, uz),
 * the side to pass.
 */
export function chevronPanel(gb: GB, x: number, y: number, z: number, ux: number, uz: number, w: number, h: number, colours: [number, number]): void {
  const was = gb.glow;
  const surf = gb.surf;
  gb.glow = true;
  gb.surf = SURF.PLASTER;
  const step = 0.15;
  const rect: [number, number][] = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]];
  for (let k = 0, at = -w / 2; at < w / 2 + h; k++, at += step) {
    const p = cut(cut(rect, at, true), at + step, false);
    const P = ([u, v]: [number, number]): V3 => [x + ux * u, y + v, z + uz * u];
    for (let i = 1; i + 1 < p.length; i++) gb.triW(P(p[0]), P(p[i]), P(p[i + 1]), colours[k % 2]);
  }
  gb.glow = was;
  gb.surf = surf;
}

/** A round reflector (an octagon), facing along the unit (nx, nz). */
export function reflector(gb: GB, x: number, y: number, z: number, nx: number, nz: number, r: number, hex: number): void {
  const was = gb.glow;
  const surf = gb.surf;
  gb.glow = true;
  gb.surf = SURF.PLASTER;
  const P = (k: number): V3 => {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    return [x + nz * Math.cos(a) * r, y + Math.sin(a) * r, z - nx * Math.cos(a) * r];
  };
  for (let k = 1; k < 7; k++) gb.triW(P(0), P(k), P(k + 1), hex);
  gb.glow = was;
  gb.surf = surf;
}

/** Height of each kind of rail, and how far its face stands off its line. */
const SHAPE = {
  armco: { top: 0.8, face: 0.06, y: 0.6 },
  wood: { top: 0.94, face: 0.09, y: 0.88 },
  fence: { top: 0.94, face: 0.09, y: 0.88 },
  wall: { top: 1.05, face: 0.34, y: 0.58 },
};

/** Spacing of the reflectors along a run (m); Japan's posts stand further apart. */
const EVERY = 4;
const EVERY_POST = 6;

/** Ends and reflectors for one run already drawn along `pts` (heights included). */
export function railTrim(gb: GB, rail: Rail, kind: keyof typeof SHAPE, pts: { x: number; y: number; z: number }[], road: TrimRoad, b: Biome): void {
  const style = roadStyle(b);
  const sh = SHAPE[kind];
  const n = pts.length;
  gb.at(0, 0, 0, 0);
  /** At (x, z), going (tx, tz): the unit towards the road, and which side of the road this is. */
  const facing = (x: number, z: number, tx: number, tz: number) => {
    const i = road.nearestIndex(x, z);
    if (i < 0) return { ix: -tz, iz: tx, side: 1 };
    const k = Math.max(0, Math.min(road.xs.length - 2, i));
    const dx = road.xs[k + 1] - road.xs[k];
    const dz = road.zs[k + 1] - road.zs[k];
    const flip = -tz * (road.xs[i] - x) + tx * (road.zs[i] - z) < 0 ? -1 : 1;
    const side = (x - road.xs[i]) * -dz + (z - road.zs[i]) * dx < 0 ? -1 : 1;
    return { ix: -tz * flip, iz: tx * flip, side };
  };

  // Along the run.
  const every = style === 'japan' ? EVERY_POST : EVERY;
  let next = every / 2;
  let run = 0;
  for (let s = 0; s < n - 1; s++) {
    const a = pts[s];
    const c = pts[s + 1];
    const len = Math.hypot(c.x - a.x, c.z - a.z);
    if (len < 1e-3) continue;
    const tx = (c.x - a.x) / len;
    const tz = (c.z - a.z) / len;
    for (; next <= run + len; next += every) {
      const t = (next - run) / len;
      const x = a.x + (c.x - a.x) * t;
      const y = a.y + (c.y - a.y) * t;
      const z = a.z + (c.z - a.z) * t;
      const f = facing(x, z, tx, tz);
      // Turned towards the traffic coming up the road, and a little inwards.
      const l = Math.hypot(f.ix * 0.6 - tx, f.iz * 0.6 - tz) || 1;
      const nx = (f.ix * 0.6 - tx) / l;
      const nz = (f.iz * 0.6 - tz) / l;
      if (style === 'japan') {
        // A white post just behind the rail, its round orange eye above it.
        const px = x - f.ix * (sh.face + 0.08);
        const pz = z - f.iz * (sh.face + 0.08);
        const top = sh.top + 0.38;
        gb.surf = SURF.PLASTER;
        gb.box(px, y + (top - 0.3) / 2, pz, 0.07, top + 0.3, 0.07, WHITE);
        reflector(gb, px + nx * 0.06, y + top, pz + nz * 0.06, nx, nz, 0.085, ORANGE);
      } else {
        const hex = style === 'industrial' ? YELLOW : f.side > 0 ? RED : WHITE;
        reflector(gb, x + f.ix * sh.face, y + sh.y, z + f.iz * sh.face, nx, nz, 0.075, hex);
      }
    }
    run += len;
  }

  // The two ends.
  const joined = railJoins.get(rail);
  const colours = panelColours(style);
  for (const [at, from, end] of [[0, 1, 0], [n - 1, n - 2, 1]]) {
    if (joined?.[end]) continue;
    const p = pts[at];
    const q = pts[from];
    const len = Math.hypot(p.x - q.x, p.z - q.z) || 1;
    // Outwards, past the end.
    const ox = (p.x - q.x) / len;
    const oz = (p.z - q.z) / len;
    const f = facing(p.x, p.z, ox, oz);
    if (kind === 'armco') {
      // The rounded nose of the steel.
      gb.surf = SURF.STEEL;
      gb.cylinder(p.x, p.z, 0.15, p.y + 0.4, p.y + 0.8, 0xc4c8cc, 0, 0xc4c8cc, 8);
    }
    const out = kind === 'wall' ? 0.12 : 0.22;
    const x = p.x + ox * out;
    const z = p.z + oz * out;
    gb.surf = SURF.STEEL;
    gb.box(x + ox * 0.03, p.y + 0.2, z + oz * 0.03, 0.08, 1.1, 0.08, POST);
    // Just in front of the post, towards whoever meets the end.
    const face = end === 0 ? 0.08 : -0.02;
    chevronPanel(gb, x + ox * face, p.y + 0.68, z + oz * face, f.ix, f.iz, 0.4, 0.66, colours);
  }
}
