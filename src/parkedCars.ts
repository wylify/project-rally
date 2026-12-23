// The parked cars of the era-2 towns: original low-poly models (no real makes),
// lofted from a side profile and a few cross-sections, so the bonnet and screens
// slope, the glasshouse tucks in, the shoulders and roof edges are chamfered and the
// ends round off. They are drawn into the town kit's merged meshes (paint and glass
// into `gb`, lamps into the unlit `win`, so they glow at night): no draw calls of
// their own. Every model stays inside the CAR_W x CAR_L footprint the colliders and
// the placement test use (townKit.ts). Front is +z. About 600 triangles a car on
// HIGH, about 270 below it.

import { SURF } from './atlas';
import type { Surf } from './atlas';
import type { Family } from './biomes';
import { stream } from './noise';
import { settings } from './settings';
import type { GB } from './structures';

const MODEL_SALT = 0x5d3c8b17;

export type CarModel = 'keiWagon' | 'keiVan' | 'keiTruck' | 'kei4x4' | 'hatch' | 'minivan' | 'taxi' | 'delivery' | 'pickup';

// (The draws of a spot are the same whatever the list holds: a model never takes a roll of its own.)
const JAPAN: [CarModel, number][] = [['keiWagon', 22], ['keiVan', 10], ['keiTruck', 11], ['kei4x4', 7], ['hatch', 20], ['minivan', 14], ['taxi', 7], ['delivery', 7]];
const INDUSTRY: [CarModel, number][] = [['delivery', 24], ['pickup', 26], ['keiTruck', 16], ['keiVan', 12], ['kei4x4', 6], ['hatch', 16]];

// White, pearl, silver, black, grey, pale blue, pale pink, mint, cream.
const SOFT = [0xeeeeea, 0xeeeeea, 0xe4e0d4, 0xb8bcc2, 0xb8bcc2, 0x26282c, 0x6e747a, 0x9fc4dc, 0xe4b8bc, 0xb4d8c4, 0xe8dcb0];
const WORK = [0xe6e6e0, 0xe6e6e0, 0xaeb2b6, 0x6a6e72, 0x4a6488, 0x8e3c30, 0xb89a3a];

const GLASS = 0x1c2630;
const BUMPER = 0x2c2e32;
const SILL = 0x2a2c30;
const HEAD = [0xd8dcd8, 0xfff2c8];
const TAIL = [0xa82820, 0xff3a2a];

export interface CarPick {
  model: CarModel;
  paint: number;
}

/** What stands at (x, z): the same model and colour whenever the stretch is built. */
export function pickCar(x: number, z: number, fam: Family): CarPick {
  const r = stream((Math.round(x * 7) * 73856093) ^ (Math.round(z * 7) * 19349663), MODEL_SALT);
  const list = fam === 'japan' ? JAPAN : INDUSTRY;
  let v = r() * list.reduce((a, [, w]) => a + w, 0);
  let model = list[0][0];
  for (const [m, w] of list) {
    model = m;
    v -= w;
    if (v < 0) break;
  }
  const cols = fam === 'japan' ? SOFT : WORK;
  let paint = cols[Math.floor(r() * cols.length)];
  if (model === 'taxi') paint = [0x1e2024, 0x1f4a36, 0xe0b028][Math.floor(r() * 3)];
  if (model === 'delivery' && fam === 'japan') paint = 0xeeeeea;
  if (model === 'keiTruck') paint = r() < 0.75 ? 0xeeeeea : 0xb8bcc2;
  if (model === 'kei4x4') paint = [0x3a5a40, 0xe8e4d4, 0xb8a47a, 0x6e747a][Math.floor(r() * 4)];
  return { model, paint };
}

// ------------------------------------------------------------------ lofting

type V3 = [number, number, number];
type Pt = [number, number];
export type Paint = [number, Surf];

/** A cross-section at z: the right half of its outline (x >= 0), from the underside's middle up over the side to the top's middle. */
export interface Station {
  z: number;
  p: Pt[];
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A triangle turned to face away from `from` (a point inside the solid), lit by its slope. */
function facet(g: GB, a: V3, b: V3, c: V3, from: V3, col: Paint): void {
  const n = cross(sub(b, a), sub(c, a));
  const len = Math.hypot(n[0], n[1], n[2]);
  if (len < 1e-7) return;
  const mid: V3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
  const out = n[0] * (mid[0] - from[0]) + n[1] * (mid[1] - from[1]) + n[2] * (mid[2] - from[2]) >= 0;
  const ny = (out ? n[1] : -n[1]) / len;
  // Tops catch the light, undersides and flanks sit darker.
  const k = ny >= 0 ? 0.84 + 0.16 * ny : 0.7;
  g.surf = col[1];
  if (out) g.tri(a, b, c, col[0], k);
  else g.tri(a, c, b, col[0], k);
}

function quad(g: GB, a: V3, b: V3, c: V3, d: V3, from: V3, col: Paint): void {
  facet(g, a, b, c, from, col);
  facet(g, a, c, d, from, col);
}

/** The outline of a station, both sides: right half bottom to top, then the left half back down. */
function ring(s: Station): V3[] {
  const r = s.p.map(([x, y]): V3 => [x, y, s.z]);
  const l = [...s.p].reverse().map(([x, y]): V3 => [-x, y, s.z]);
  return [...r, ...l];
}

/** Skins the stations (rear to front); `col(segment, edge)` paints a face, `edge` counting the right half from the underside. */
export function loft(g: GB, sts: Station[], col: (seg: number, edge: number) => Paint, caps: [boolean, boolean] = [true, true]): void {
  const rings = sts.map(ring);
  const n = rings[0].length;
  const half = sts[0].p.length;
  const centre = (r: V3[], z: number): V3 => {
    let y = 0;
    for (const p of r) y += p[1];
    return [0, y / r.length, z];
  };
  for (let s = 0; s + 1 < rings.length; s++) {
    const a = rings[s];
    const b = rings[s + 1];
    const from = centre(a.concat(b), (sts[s].z + sts[s + 1].z) / 2);
    for (let e = 0; e < n; e++) {
      const f = (e + 1) % n;
      // Edges of the left half share the colour of their mirror image.
      const edge = e < half - 1 ? e : 2 * half - 2 - e;
      if (edge < 0 || e === half - 1 || e === n - 1) continue;
      quad(g, a[e], a[f], b[f], b[e], from, col(s, edge));
    }
  }
  const cap = (r: V3[], z: number, dir: number, c: Paint) => {
    const mid = centre(r, z);
    const from: V3 = [0, mid[1], z - dir];
    for (let e = 1; e < n - 1; e++) facet(g, r[0], r[e], r[e + 1], from, c);
  };
  if (caps[0]) cap(rings[0], sts[0].z, 1, [SILL, SURF.GRAIN]);
  if (caps[1]) cap(rings[rings.length - 1], sts[sts.length - 1].z, -1, [SILL, SURF.GRAIN]);
}

const hi = (): boolean => settings.graphics === 'high';

// ------------------------------------------------------------------ the body

/** One station of the lower body: bottom `b`, deck `d`, half width `w`; chamfered sill and shoulder. */
function lowerStation(z: number, b: number, d: number, w: number, sh: number): Station {
  const sk = Math.min(0.12, (d - b) * 0.25);
  const y1 = b + sk;
  const y2 = Math.max(y1 + 0.02, d - sh - 0.04);
  const s = Math.min(sh, w * 0.4);
  return { z, p: [[0, b], [Math.max(0.02, w - sk - 0.02), b], [w, y1], [w, y2], [Math.max(0.02, w - s), d], [0, d + 0.012]] };
}

/** [z, deck, width scale?], rear to front; the ends are rounded off by three more stations each. */
type DeckKey = [number, number, number?];

export interface Body {
  sts: Station[];
  deckAt: (z: number) => number;
  wAt: (z: number) => number;
}

export function lower(w: number, b: number, keys: DeckKey[], zr: number, zf: number, round = 1, sh = 0.09): Body {
  const at = (z: number, d: number, k = 1): Pt3 => [z, b, d, w * k];
  const st: Pt3[] = [];
  const first = keys[0];
  const last = keys[keys.length - 1];
  // Rounded rear: three steps in from the end, the last one the end face.
  const rr = (z0: number, dir: number, d: number, k: number) => [
    at(z0 + dir * 0.16, d - 0.01 * round, k * (1 - 0.015 * round)),
    at(z0 + dir * 0.07, d - 0.05 * round, k * (1 - 0.08 * round)),
    at(z0, d - 0.13 * round, k * (1 - 0.3 * round)),
  ];
  const endR = rr(zr, 1, first[1], first[2] ?? 1).reverse();
  for (const e of endR) st.push([e[0], e[1] + (e === endR[0] ? 0.07 * round : e === endR[1] ? 0.02 * round : 0), e[2], e[3]]);
  for (const [z, d, k] of keys) st.push(at(z, d, k ?? 1));
  const endF = rr(zf, -1, last[1], last[2] ?? 1);
  for (const e of endF.reverse()) st.push([e[0], e[1] + (e === endF[0] ? 0.07 * round : e === endF[1] ? 0.02 * round : 0), e[2], e[3]]);
  const sts = st.map(([z, bb, d, ww]) => lowerStation(z, bb, d, ww, sh));
  const interp = (f: (s: Pt3) => number) => (z: number) => {
    if (z <= st[0][0]) return f(st[0]);
    for (let i = 0; i + 1 < st.length; i++) if (z <= st[i + 1][0]) return f(st[i]) + ((f(st[i + 1]) - f(st[i])) * (z - st[i][0])) / (st[i + 1][0] - st[i][0] || 1);
    return f(st[st.length - 1]);
  };
  return { sts, deckAt: interp((s) => s[2]), wAt: interp((s) => s[3]) };
}
type Pt3 = [number, number, number, number];

/** Thins a body's stations on lower graphics: only the rounding of its ends. (V1: the ones between carry the
 *  deck the glasshouse, cab and bed stand on: without them there were gaps under those.) */
export function thin<T>(a: T[]): T[] {
  return hi() ? a : a.filter((_, i) => i !== 1 && i !== a.length - 2);
}

/** The glasshouse over a body: `keys` are [z, roof height] (the first and last stand on the deck), segments painted by `sides` and `tops` ('g' glass, 'p' paint). */
export function cabin(g: GB, body: Body, keys: Pt[], sides: string, tops: string, wTop: number, paint: number, camber = 0.03): void {
  const sts: Station[] = keys.map(([z, y], i) => {
    const base = body.deckAt(z) - 0.01;
    const wb = Math.max(0.2, body.wAt(z) - 0.1);
    const top = i === 0 || i === keys.length - 1 ? Math.max(y, base) : y;
    const wt = Math.min(wb - 0.02, wTop);
    return { z, p: [[0, base], [wb, base], [wt + 0.02, top - 0.07], [wt - 0.07, top], [0, top + camber]] };
  });
  const gl: Paint = [GLASS, SURF.GLASS];
  const pa: Paint = [paint, SURF.PLASTER];
  loft(g, sts, (seg, e) => {
    if (e === 0) return [SILL, SURF.GRAIN];
    if (e === 1) return sides[seg] === 'g' ? gl : pa;
    // The roof's edge and top: glass over a screen, paint over the roof.
    return tops[seg] === 'g' ? gl : pa;
  }, [false, false]);
}

// ------------------------------------------------------------------ the details

/** A flat plan shape (x, z points) standing between two heights. */
export function prism(g: GB, poly: Pt[], y0: number, y1: number, hex: number, surf: Surf = SURF.GRAIN): void {
  const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length;
  const cz = poly.reduce((a, p) => a + p[1], 0) / poly.length;
  const from: V3 = [cx, (y0 + y1) / 2, cz];
  const c: Paint = [hex, surf];
  for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i];
    const [x1, z1] = poly[(i + 1) % poly.length];
    quad(g, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], from, c);
    facet(g, [x0, y1, z0], [x1, y1, z1], [cx, y1, cz], from, c);
  }
}

/** A round plate standing across x (or z) with `n` sides, centred (cx, cy, cz), radius r, thick `t`. */
function disc(g: GB, axis: 'x' | 'z', cx: number, cy: number, cz: number, r: number, t: number, n: number, hex: number, side = 1, rimHex = hex): void {
  const at = (a: number, rr: number, o: number): V3 => {
    const u = Math.cos(a) * rr;
    const v = Math.sin(a) * rr;
    return axis === 'x' ? [cx + o, cy + v, cz + u] : [cx + u, cy + v, cz + o];
  };
  const from: V3 = axis === 'x' ? [cx - side, cy, cz] : [cx, cy, cz - side];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    if (t > 0) quad(g, at(a0, r, 0), at(a1, r, 0), at(a1, r, t), at(a0, r, t), from, [rimHex, SURF.GRAIN]);
    facet(g, at(a0, r, t), at(a1, r, t), at(0, 0, t), [cx, cy, cz], [hex, SURF.GRAIN]);
  }
}

/** Wheels with dark arches behind them; tyres a little proud of the body side. */
export function wheels(g: GB, w: number, b: number, zs: number[], r: number, n: number, arch: boolean, flare = 0): void {
  for (const sx of [-1, 1])
    for (const z of zs) {
      const x1 = sx * (w + 0.03 + flare);
      if (arch) {
        // The dark hollow of the arch on the body side (flat at the sill), the lip over it.
        const pts: V3[] = [];
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI;
          pts.push([sx * (w + 0.006 + flare), Math.max(b + 0.04, r + Math.sin(a) * (r + 0.08)), z + Math.cos(a) * (r + 0.09)]);
        }
        for (let i = 0; i + 1 < pts.length; i++) facet(g, pts[i], pts[i + 1], [pts[0][0], b + 0.04, z], [pts[0][0] - sx, r, z], [0x0c0c0e, SURF.GRAIN]);
      }
      // The tyre: an n-sided drum across x, its outer face and a hub.
      const x0 = x1 - sx * 0.27;
      const ring = (a: number, o: number, rr = r): V3 => [o, r + Math.sin(a) * rr, z + Math.cos(a) * rr];
      const inside: V3 = [x0, r, z];
      for (let i = 0; i < n; i++) {
        // (V1: a corner at the bottom, on the ground, however few there are.)
        const a0 = (i / n - 0.25) * Math.PI * 2;
        const a1 = ((i + 1) / n - 0.25) * Math.PI * 2;
        quad(g, ring(a0, x0), ring(a1, x0), ring(a1, x1), ring(a0, x1), inside, [0x141416, SURF.GRAIN]);
        facet(g, ring(a0, x1), ring(a1, x1), ring(0, x1, 0), inside, [0x1c1c1e, SURF.GRAIN]);
        if (arch) facet(g, ring(a0, x1 + sx * 0.004, r * 0.58), ring(a1, x1 + sx * 0.004, r * 0.58), ring(0, x1 + sx * 0.004, 0), inside, [0xb8bcc0, SURF.PLASTER]);
      }
    }
}

/** Lamp, plate and bumper at one end: `z` of the end face, its half width, the deck and sill there. */
export function ends(g: GB, win: GB, night: boolean, w: number, b: number, d: number, plate: number, front: boolean, zf: number, hasPlate = true): void {
  const s = front ? 1 : -1;
  const we = w * 0.7;
  const n = night ? 1 : 0;
  // The bumper wraps the corners.
  const bz = zf + s * 0.025;
  prism(g, [[-(we - 0.02), bz], [we - 0.02, bz], [w + 0.015, zf - s * 0.2], [-(w + 0.015), zf - s * 0.2]], b + 0.06, b + 0.27, BUMPER);
  const lampY = Math.max(b + 0.36, d - 0.2);
  win.surf = SURF.GLASS;
  for (const sx of [-1, 1]) {
    if (front) win.box(sx * (we - 0.13), lampY, zf + 0.012, 0.22, 0.12, 0.03, HEAD[n]);
    else win.box(sx * (we - 0.1), lampY - 0.02, zf - 0.012, 0.16, 0.2, 0.03, TAIL[n]);
  }
  if (front) {
    g.surf = SURF.GRAIN;
    g.box(0, lampY - 0.01, zf + 0.008, we * 0.7, 0.1, 0.02, BUMPER);
  }
  if (!hasPlate) return;
  g.surf = SURF.PLASTER;
  g.box(0, b + 0.2 + 0.01, bz + s * 0.016, 0.36, 0.17, 0.012, plate);
  g.box(0, b + 0.21, bz + s * 0.024, 0.22, 0.05, 0.004, plate === 0x2a6a4a ? 0xe8e8e8 : 0x2a3438);
}

/** Mirrors and door seams. */
export function sideDetail(g: GB, w: number, b: number, body: Body, mirrorZ: number, seams: number[], paint: number): void {
  const d = body.deckAt(mirrorZ);
  g.surf = SURF.PLASTER;
  for (const sx of [-1, 1]) {
    g.box(sx * (w + 0.06), d + 0.16, mirrorZ, 0.12, 0.13, 0.07, paint);
    g.surf = SURF.GRAIN;
    if (hi())
      for (const z of seams) {
        const dd = body.deckAt(z);
        g.box(sx * (w + 0.006), (b + 0.14 + dd - 0.03) / 2, z, 0.012, dd - b - 0.17, 0.018, SILL);
      }
    g.surf = SURF.PLASTER;
  }
}

// ------------------------------------------------------------------ the models

/** One car at the builders' current pose (`at` set by the caller: origin on the ground, front +z). */
export function drawCar(g: GB, win: GB, night: boolean, c: CarPick): void {
  const p = c.paint;
  const rich = hi();
  const paint: (seg: number, edge: number) => Paint = (_s, e) => (e <= 1 ? [SILL, SURF.GRAIN] : [p, SURF.PLASTER]);
  const skin = (body: Body) => loft(g, thin(body.sts), paint, [true, true]);
  switch (c.model) {
    case 'keiWagon': {
      const w = 0.74;
      const body = lower(w, 0.3, [[-1.58, 0.97], [-0.9, 0.96], [0.95, 0.96], [1.3, 0.9, 0.99]], -1.76, 1.76);
      skin(body);
      cabin(g, body, [[1.12, 0], [0.5, 1.7], [-0.12, 1.7], [-0.25, 1.7], [-1.45, 1.69], [-1.58, 1.66], [-1.72, 0]], 'ggpgpg', 'gppppg', 0.62, p);
      wheels(g, w, 0.3, [1.1, -1.1], 0.29, rich ? 8 : 6, true);
      ends(g, win, night, w, 0.3, 0.96, 0xe8c430, true, 1.76);
      ends(g, win, night, w, 0.3, 0.96, 0xe8c430, false, -1.76);
      sideDetail(g, w, 0.3, body, 1.1, [-0.2, 0.52], p);
      break;
    }
    case 'keiVan': {
      const w = 0.74;
      const body = lower(w, 0.32, [[-1.6, 1.0], [-0.9, 1.0], [0.9, 1.0], [1.3, 0.92, 0.99]], -1.76, 1.76);
      skin(body);
      cabin(g, body, [[1.22, 0], [0.5, 1.84], [-0.05, 1.84], [-0.15, 1.84], [-1.58, 1.83], [-1.74, 0]], 'ggpppp', 'gppppp', 0.64, p, 0.035);
      wheels(g, w, 0.32, [1.12, -1.12], 0.29, rich ? 8 : 6, true);
      ends(g, win, night, w, 0.32, 1.0, 0xe8c430, true, 1.76);
      ends(g, win, night, w, 0.32, 1.0, 0xe8c430, false, -1.76);
      sideDetail(g, w, 0.32, body, 1.0, [-0.1, 0.55], p);
      break;
    }
    case 'keiTruck': {
      const w = 0.74;
      // A low flat bed behind, the cab over the front wheels.
      const body = lower(w, 0.34, [[-1.58, 0.68], [0.36, 0.68], [0.42, 0.96, 1], [1.3, 0.94, 0.99]], -1.76, 1.76);
      skin(body);
      cabin(g, body, [[1.3, 0], [0.98, 1.72], [0.58, 1.72], [0.46, 1.7], [0.42, 0]], 'ggpp', 'gppp', 0.62, p);
      // The bed: sideboards and a tailgate, a dark floor.
      g.surf = SURF.PLASTER;
      for (const sx of [-1, 1]) g.box(sx * (w - 0.03), 0.84, -0.58, 0.05, 0.3, 2.32, p);
      g.box(0, 0.84, -1.7, 2 * w - 0.06, 0.3, 0.05, p);
      g.surf = SURF.GRAIN;
      g.box(0, 0.7, -0.58, 2 * w - 0.12, 0.02, 2.2, 0x6a6e72);
      g.box(0, 1.1, 0.36, 2 * w - 0.12, 0.5, 0.05, 0x5a5e62);
      wheels(g, w, 0.34, [1.15, -1.1], 0.29, rich ? 8 : 6, true);
      ends(g, win, night, w, 0.34, 0.96, 0xe8c430, true, 1.76);
      ends(g, win, night, w, 0.34, 0.68, 0xe8c430, false, -1.76);
      sideDetail(g, w, 0.34, body, 1.0, [0.52], p);
      break;
    }
    case 'kei4x4': {
      // Square and upright, high on its springs, flared arches, a spare on the tailgate.
      const w = 0.74;
      const b = 0.42;
      const body = lower(w, b, [[-1.56, 1.04], [-0.9, 1.03], [0.95, 1.02], [1.45, 0.98, 0.99]], -1.7, 1.7, 0.6, 0.08);
      skin(body);
      cabin(g, body, [[0.95, 0], [0.82, 1.72], [-0.2, 1.72], [-0.3, 1.72], [-1.42, 1.71], [-1.56, 1.7], [-1.62, 0]], 'ggpgpg', 'gppppg', 0.64, p, 0.02);
      wheels(g, w, b, [1.1, -1.05], 0.34, rich ? 8 : 6, true, 0.06);
      if (rich)
        for (const sx of [-1, 1])
          for (const z of [1.1, -1.05]) {
            g.surf = SURF.GRAIN;
            g.box(sx * (w + 0.04), 0.62, z, 0.1, 0.05, 0.8, 0x2a2c30);
          }
      ends(g, win, night, w, b, 1.0, 0xe8c430, true, 1.7);
      ends(g, win, night, w, b, 1.04, 0xe8c430, false, -1.7, false);
      disc(g, 'z', 0, 1.0, -1.7 - 0.12, 0.34, 0.13, rich ? 8 : 6, 0x1c1c1e, -1, 0x141416);
      sideDetail(g, w, b, body, 0.95, [-0.25], p);
      break;
    }
    case 'hatch':
    case 'taxi': {
      const taxi = c.model === 'taxi';
      const w = 0.84;
      const body = lower(w, 0.3, taxi ? [[-1.75, 0.94], [-1.0, 0.95], [0.9, 0.94], [1.55, 0.84, 0.99]] : [[-1.7, 0.92], [-1.0, 0.92], [0.85, 0.9], [1.55, 0.8, 0.99]], -1.98, 1.98);
      skin(body);
      if (taxi) {
        cabin(g, body, [[1.1, 0], [0.5, 1.64], [-0.15, 1.65], [-0.28, 1.65], [-1.35, 1.64], [-1.48, 1.62], [-1.9, 0]], 'ggpgpg', 'gppppg', 0.72, p);
        g.surf = SURF.PLASTER;
        g.box(0, 1.8, -0.3, 0.34, 0.1, 0.2, 0xe8e8e0);
        win.surf = SURF.GLASS;
        win.box(0, 1.86, -0.3, 0.36, 0.06, 0.22, night ? 0x9affb0 : 0xe8f0d8);
        for (const sx of [-1, 1]) g.box(sx * (w + 0.006), 0.66, -0.2, 0.012, 0.08, 2.3, p === 0x1e2024 ? 0xd8b038 : 0xe8e8e4);
      } else cabin(g, body, [[1.08, 0], [0.22, 1.5], [-0.95, 1.52], [-1.1, 1.5], [-1.9, 0]], 'ggpg', 'gppg', 0.7, p);
      wheels(g, w, 0.3, [1.3, -1.3], 0.31, rich ? 8 : 6, true);
      const pl = taxi ? 0x2a6a4a : 0xf0f0ec;
      ends(g, win, night, w, 0.3, 0.84, pl, true, 1.98);
      ends(g, win, night, w, 0.3, 0.92, pl, false, -1.98);
      sideDetail(g, w, 0.3, body, 0.95, taxi ? [-0.2, 0.5] : [-0.1, 0.45], p);
      break;
    }
    case 'minivan': {
      const w = 0.86;
      const body = lower(w, 0.3, [[-1.82, 0.98], [-1.0, 0.98], [1.0, 0.95], [1.6, 0.84, 0.99]], -2.0, 2.0);
      skin(body);
      cabin(g, body, [[1.4, 0], [0.62, 1.78], [-0.5, 1.78], [-0.62, 1.78], [-1.45, 1.77], [-1.57, 1.76], [-1.96, 0]], 'ggpgpg', 'gppppg', 0.74, p);
      g.surf = SURF.GRAIN;
      for (const sx of [-1, 1]) g.box(sx * (w + 0.008), 0.86, -0.2, 0.014, 0.05, 1.55, 0x4a4c50);
      wheels(g, w, 0.3, [1.35, -1.35], 0.32, rich ? 8 : 6, true);
      ends(g, win, night, w, 0.3, 0.84, 0xf0f0ec, true, 2.0);
      ends(g, win, night, w, 0.3, 0.98, 0xf0f0ec, false, -2.0);
      sideDetail(g, w, 0.3, body, 1.1, [-0.05, 0.62], p);
      break;
    }
    case 'delivery': {
      const w = 0.85;
      // The cab, then a tall closed box with rounded corners.
      const body = lower(w, 0.34, [[0.55, 1.0], [1.2, 1.0], [1.62, 0.9, 0.99]], 0.5, 2.0, 1);
      skin(body);
      cabin(g, body, [[1.6, 0], [1.14, 1.82], [0.78, 1.82], [0.55, 0], ], 'ggp', 'gpp', 0.76, p);
      const bw = w * 0.98;
      const bs: Station[] = [
        mk(-1.98, 0.85, 2.0, bw * 0.78, 0.1),
        mk(-1.93, 0.8, 2.12, bw * 0.92, 0.1),
        mk(-1.84, 0.74, 2.2, bw * 0.98, 0.1),
        mk(-1.2, 0.72, 2.24, bw, 0.1),
        mk(0.5, 0.72, 2.24, bw, 0.1),
      ];
      // (V1) Its chassis, from behind the cab to the tail: the box used to hang over the wheels with nothing between.
      const under = [mk(-1.95, 0.4, 0.8, bw * 0.94, 0.03), mk(-1.86, 0.34, 0.8, bw * 0.985, 0.03), mk(0.62, 0.34, 0.8, bw * 0.985, 0.03)];
      loft(g, under, () => [SILL, SURF.GRAIN], [true, true]);
      loft(g, thin(bs), (s, e) => (e <= 1 ? [SILL, SURF.GRAIN] : [p, SURF.PLASTER]), [true, true]);
      // A stripe along the box and the seam of its rear doors.
      g.surf = SURF.PLASTER;
      for (const sx of [-1, 1]) {
        g.box(sx * (bw + 0.006), 1.28, -0.7, 0.012, 0.2, 2.6, 0x3a8a5a);
        g.box(sx * (bw + 0.006), 1.5, -0.7, 0.012, 0.06, 2.6, 0xe0a030);
      }
      g.surf = SURF.GRAIN;
      g.box(0, 1.5, -2.0, 0.02, 1.2, 0.01, 0x8a8e92);
      wheels(g, w, 0.34, [1.35, -1.2], 0.32, rich ? 8 : 6, true);
      ends(g, win, night, w, 0.34, 0.96, 0x2a6a4a, true, 2.0);
      ends(g, win, night, bw, 0.34, 1.08, 0x2a6a4a, false, -1.99);
      sideDetail(g, w, 0.34, body, 1.3, [1.0], p);
      break;
    }
    case 'pickup': {
      const w = 0.86;
      const body = lower(w, 0.36, [[-1.85, 0.97], [-0.3, 0.97], [0.95, 0.97], [1.55, 0.86, 0.99]], -2.02, 2.02);
      skin(body);
      cabin(g, body, [[1.02, 0], [0.4, 1.64], [-0.12, 1.64], [-0.34, 0.97]], 'ggp', 'gpp', 0.72, p);
      // The open bed: a dark floor inside the rims, a tailgate seam.
      g.surf = SURF.GRAIN;
      prism(g, [[-(w - 0.13), -1.88], [w - 0.13, -1.88], [w - 0.13, -0.42], [-(w - 0.13), -0.42]], 0.93, 0.975, 0x3a3c40);
      g.box(0, 0.7, -2.03, 2 * w - 0.2, 0.01, 0.01, SILL);
      wheels(g, w, 0.36, [1.32, -1.32], 0.36, rich ? 8 : 6, true);
      ends(g, win, night, w, 0.36, 0.97, 0xf0f0ec, true, 2.02);
      ends(g, win, night, w, 0.36, 0.97, 0xf0f0ec, false, -2.02);
      sideDetail(g, w, 0.36, body, 0.95, [-0.2], p);
      break;
    }
  }
}

/** A plain box-section station (for the van's box): chamfered shoulders. */
export function mk(z: number, b: number, d: number, w: number, sh: number): Station {
  return lowerStation(z, b, d, w, sh);
}
