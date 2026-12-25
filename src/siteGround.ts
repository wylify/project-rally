// The ground of generated works (siteTypes.ts `SiteWorks`): floors of twelve
// kinds, by the metre and never stretched, loose ones creeping over the edge
// of firm ones, and what lies on them: oil, water, dust, worn paint, the shade
// at the foot of walls and machines, and the marks tires leave along the way.
// Used for the floors inside buildings (siteStoreys.ts) and for the open
// ground between them (`drawAreas`). Two materials for all of it.

import * as THREE from 'three';
import { ROAD_LIFT } from './ground';
import { stream } from './noise';
import { retroMaterial } from './retro';
import { FLOOR_SIZE, LOOSE, groundTexture, layerOf } from './siteGroundArt';
import { gridded } from './siteLevels';
import type { SiteEnv } from './siteShell';
import type { LightAt, V } from './siteSkin';
import type { SiteArea, SiteWorks } from './siteTypes';
import { areaOf, within } from './sunPatches';

export { MORE, layerOf } from './siteGroundArt';

type P2 = [number, number];

/** What can lie on a floor. */
export const FILM = { OIL: 0, WATER: 1, DUST: 2, WEAR: 3, SHADE: 4, PAINT: 5, GRIME: 6 } as const;

/** Builds floors and films into two meshes, in the frame set by `at`. */
export class Ground {
  private readonly a = { pos: [] as number[], nor: [] as number[], col: [] as number[], uv: [] as number[], fl: [] as number[], lit: [] as number[], idx: [] as number[] };
  private readonly b = { pos: [] as number[], nor: [] as number[], col: [] as number[], uv: [] as number[], fl: [] as number[], lit: [] as number[], idx: [] as number[] };
  light: LightAt = null;
  /** Colour over all floors: the dust of a works, over 1 where it is pale. */
  wash: readonly [number, number, number] | null = null;
  private o: [number, number, number, number, number] = [0, 0, 0, 1, 0];

  /** The frame of what follows, as in `Skin`. */
  at(x = 0, y = 0, z = 0, rot = 0): this {
    this.o = [x, y, z, Math.cos(rot), Math.sin(rot)];
    return this;
  }

  get triangles(): number {
    return (this.a.idx.length + this.b.idx.length) / 3;
  }

  /** Corner positions of the floors so far (for the check scripts). */
  get corners(): readonly number[] {
    return this.a.pos;
  }

  get faces(): readonly number[] {
    return this.a.idx;
  }

  private put(m: Ground['a'], p: V, n: V, hex: number, u: number, v: number, k: number, e: number): void {
    const [ox, oy, oz, c, s] = this.o;
    const w: V = [ox + p[0] * c + p[2] * s, oy + p[1], oz - p[0] * s + p[2] * c];
    const N: V = [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
    m.pos.push(...w);
    m.nor.push(...N);
    const q = m === this.a ? this.wash : null;
    m.col.push((((hex >> 16) & 255) / 255) * (q?.[0] ?? 1), (((hex >> 8) & 255) / 255) * (q?.[1] ?? 1), ((hex & 255) / 255) * (q?.[2] ?? 1));
    m.uv.push(u, v);
    m.fl.push(k, e);
    const l = this.light ? this.light(w, N) : null;
    if (l) m.lit.push(...l);
    else m.lit.push(-1, 0, 0);
  }

  /** A flat convex piece of floor facing up; `edge`: how far it is broken away at each corner; `turn` lays the pattern the other way. */
  floor(pts: V[], layer: number, hex = 0xffffff, edge?: number[], turn = false): void {
    const m = this.a;
    const n = normalOf(pts);
    const z = FLOOR_SIZE[layer];
    const first = m.pos.length / 3;
    const steep = Math.sqrt(1 + (n[2] / n[1]) ** 2);
    pts.forEach((p, i) => (turn ? this.put(m, p, n, hex, (p[2] * steep) / z, p[0] / z, layer, edge?.[i] ?? 0) : this.put(m, p, n, hex, p[0] / z, (p[2] * steep) / z, layer, edge?.[i] ?? 0)));
    fan(m.idx, first, pts);
  }

  /** A film on a floor: corners, and where each lies in it (-1 to 1 both ways). */
  film(pts: V[], uv: P2[], kind: number, much: number, hex = 0): void {
    const m = this.b;
    const n = normalOf(pts);
    const first = m.pos.length / 3;
    pts.forEach((p, i) => this.put(m, p, n, hex, uv[i][0], uv[i][1], kind, much));
    fan(m.idx, first, pts);
  }

  /** A turned rectangle of film at (x, z), cut to the outlines in `on` (left out: whole). `y`: height at a spot. */
  patch(kind: number, x: number, z: number, w: number, d: number, rot: number, y: (x: number, z: number) => number, much: number, hex = 0, on?: P2[][], lift = 0.014): void {
    const [c, s] = [Math.cos(rot), Math.sin(rot)];
    const box: P2[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + (i * w * c + j * d * s) / 2, z + (-i * w * s + j * d * c) / 2] as P2);
    for (const poly of on ? on.map((q) => within(box, q)).filter((q) => q.length) : [box])
      this.film(poly.map(([a, b]) => [a, y(a, b) + ROAD_LIFT + lift, b] as V), poly.map(([a, b]) => [((a - x) * c - (b - z) * s) / (w / 2), ((a - x) * s + (b - z) * c) / (d / 2)] as P2), kind, much, hex);
  }

  /** The floors and the films as meshes. */
  meshes(env: SiteEnv, indoors = false): THREE.Mesh[] {
    const mats = groundMaterials(env, indoors);
    const out: THREE.Mesh[] = [];
    [this.a, this.b].forEach((m, i) => {
      if (!m.idx.length) return;
      const g = new THREE.BufferGeometry();
      const f = (name: string, a: number[], n: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
      f('position', m.pos, 3);
      f('normal', m.nor, 3);
      f('color', m.col, 3);
      f('uv', m.uv, 2);
      f('aFloor', m.fl, 2);
      f('aLight', m.lit, 3);
      g.setIndex(m.idx);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mats[i]);
      // Films before the pools of light, which are laid over a finished floor.
      mesh.renderOrder = i ? 1.5 : 0;
      out.push(mesh);
    });
    return out;
  }
}

function normalOf(p: V[]): V {
  // (Newell's way: thin corners do no harm.)
  let [x, y, z] = [0, 0, 0];
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  });
  const l = (Math.hypot(x, y, z) || 1) * (y < 0 ? -1 : 1);
  return [x / l, y / l, z / l];
}

/** A convex outline as triangles seen from above. */
function fan(idx: number[], o: number, p: V[]): void {
  let s = 0;
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length];
    s += a[0] * b[2] - b[0] * a[2];
  });
  for (let i = 1; i + 1 < p.length; i++) s < 0 ? idx.push(o, o + i, o + i + 1) : idx.push(o, o + i + 1, o + i);
}

const state = { value: new THREE.Vector2(0, 0) };
const mats: ([THREE.ShaderMaterial, THREE.ShaderMaterial] | null)[] = [null, null];
const night = { value: new THREE.Vector2(0, 0) };

/**
 * Floors and what lies on them. Outdoors both are pulled toward the eye by their slope too, to stay over the terrain.
 * Not in buildings (`indoors`): a storey seen edge-on has a slope without end, and would shine through the outer wall.
 */
export function groundMaterials(env: SiteEnv, indoors = false): [THREE.ShaderMaterial, THREE.ShaderMaterial] {
  const site = { glow: null, night };
  const k = indoors ? 1 : 0;
  const pull = (m: THREE.ShaderMaterial, slope: number, units: number) => {
    m.polygonOffset = true;
    m.polygonOffsetFactor = indoors ? 0 : -slope;
    m.polygonOffsetUnits = -units;
    return m;
  };
  if (!mats[k]) {
    // (Seen from below as well: it closes the hair-thin seams of the ceiling under it.)
    // (Under the lamps' and the sun's patches, over the terrain.)
    const floor = pull(retroMaterial({ side: THREE.DoubleSide, site, ground: { floors: groundTexture(), state } }), 1, 8);
    const film = pull(retroMaterial({ site, ground: { floors: null, state } }), 3, 80);
    film.transparent = true;
    film.depthWrite = false;
    mats[k] = [floor, film];
  }
  state.value.set(env.wet ? 1 : 0, env.snow ? 0.94 : 0);
  return mats[k]!;
}

// ------------------------------------------------------------------ areas

/** An area's height at a spot. */
export const areaY = (a: SiteArea, x: number, z: number): number => a.y + a.gx * (x - a.poly[0][0]) + a.gz * (z - a.poly[0][1]);

/** Any simple outline as convex pieces. */
export function convexParts(poly: P2[]): P2[][] {
  const s = Math.sign(areaOf(poly)) || 1;
  const bent = poly.some((p, i) => {
    const [a, b] = [poly[(i + poly.length - 1) % poly.length], poly[(i + 1) % poly.length]];
    return s * ((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) < -1e-6;
  });
  if (!bent) return [poly];
  const v = poly.map((p) => new THREE.Vector2(p[0], p[1]));
  return THREE.ShapeUtils.triangulateShape(v, []).map((t) => t.map((i) => poly[i]));
}

/** The way the pattern of an area lies: along its longest side. */
export function headingOf(poly: P2[]): number {
  let [most, a] = [0, 0];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > most + 0.01) [most, a] = [l, Math.atan2(q[0] - p[0], q[1] - p[1])];
  });
  return a;
}

const FILMS = { oil: [FILM.OIL, 0x15130f], water: [FILM.WATER, 0x2c3134], dust: [FILM.DUST, 0xb8ad98] } as const;

/** A shade for each floor so that two of one kind next to each other are not the same slab of concrete. */
const TINTS = [0xffffff, 0xf4efe4, 0xe6e8ea, 0xf0e2d2, 0xe0dcd4, 0xf8f4f0];

/** Whether a side of an outline comes within `d` of a spot. */
const reaches = (a: P2, b: P2, p: P2, d: number): boolean => {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t) < d;
};

const near = (a: P2, b: P2, p: P2, gap: number): boolean => {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const l = Math.hypot(dx, dz) || 1;
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (l * l);
  return t > -0.02 && t < 1.02 && Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / l < gap;
};

export interface AreaOptions {
  /** Only what has its middle here is drawn: works are built in parts. */
  only?: (x: number, z: number) => boolean;
  /** The buildings, whose own floors take the areas inside them. Their heading is the pattern's. */
  heading?: number;
  /** The light on it, where it lies under ground. */
  lightAt?: LightAt;
  skip?: (a: SiteArea) => boolean;
}

/** Draws the open ground of a works. */
export function drawAreas(g: Ground, w: SiteWorks, seed: number, o: AreaOptions = {}): void {
  const list = w.areas.filter((a) => a.inside < 0 && !o.skip?.(a));
  for (const a of list) {
    g.light = (a.level ?? 0) < 0 ? o.lightAt ?? null : null;
    const r = stream(seed + a.id * 131, 0x2f6b);
    const layer = layerOf(a.kind);
    const rot = o.heading ?? headingOf(a.poly);
    // (Loose ground is one heap wherever it lies: no seams between its areas.)
    const tint = LOOSE[layer] ? TINTS[(seed + layer) % TINTS.length] : TINTS[Math.floor(r() * TINTS.length)];
    const [ox, oz] = a.poly[0];
    const [c, s] = [Math.cos(rot), Math.sin(rot)];
    // Everything in the pattern's own frame, about the first corner.
    const into = ([x, z]: P2): P2 => [(x - ox) * c - (z - oz) * s, (x - ox) * s + (z - oz) * c];
    const back = ([x, z]: P2): P2 => [ox + x * c + z * s, oz - x * s + z * c];
    const y = (x: number, z: number) => {
      const [p, q] = back([x, z]);
      return areaY(a, p, q);
    };
    g.at(ox, 0, oz, rot);
    const mine = (pts: P2[]) => {
      if (!o.only) return true;
      const m = back([pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length]);
      return o.only(m[0], m[1]);
    };
    const lay = (pts: P2[], up: number): V[] => pts.map(([x, z]) => [x, y(x, z) + ROAD_LIFT + up, z]);
    const parts = convexParts(a.poly.map(into));
    for (const poly of gridded(parts, g.light ? 3 : 24)) if (mine(poly)) g.floor(lay(poly, 0), layer, tint);
    // ---- its edges: loose ground runs out over what is firmer, firm ground breaks off into the grass
    const turn = Math.sign(areaOf(a.poly)) || 1;
    a.poly.forEach((p, i) => {
      const q = a.poly[(i + 1) % a.poly.length];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (L < 0.3 || (a.level ?? 0) !== 0) return;
      const out: P2 = [((q[1] - p[1]) / L) * turn, (-(q[0] - p[0]) / L) * turn];
      const n = Math.max(1, Math.round(L / 6));
      for (let k = 0; k < n; k++) {
        const at = (t: number, off: number): P2 => [p[0] + (q[0] - p[0]) * t + out[0] * off, p[1] + (q[1] - p[1]) * t + out[1] * off];
        const m = at((k + 0.5) / n, 0);
        // (Hardly any of it lies in the patch asked for: that first, as wide as it may turn out.)
        const strip = (wide: number) => [at(k / n, -0.02), at((k + 1) / n, -0.02), at((k + 1) / n, wide), at(k / n, wide)].map(into);
        if (o.only && !mine(strip(0.7 + LOOSE[layer] * 0.12)) && !mine(strip(1.1 + LOOSE[layer] * 0.16))) continue;
        const over = w.areas.find((b) => b !== a && b.poly.some((e, j) => near(e, b.poly[(j + 1) % b.poly.length], m, 0.12)));
        const drop = w.steps.some((st) => st.pts.some((e, j) => j > 0 && near(st.pts[j - 1], e, m, 0.6)));
        if (drop) continue;
        if (over && (over.inside >= 0 || Math.abs(areaY(over, m[0], m[1]) - areaY(a, m[0], m[1])) > 0.12 || LOOSE[layer] <= LOOSE[layerOf(over.kind)])) continue;
        const wide = over ? 0.7 + LOOSE[layer] * 0.12 : 1.1 + LOOSE[layer] * 0.16;
        const own = strip(wide);
        const e1 = over ? 0.86 : 0.94;
        if (mine(own)) g.floor(own.map(([x, z], j) => [x, y(x, z) + ROAD_LIFT + (over ? 0.012 : j > 1 ? -0.03 : 0.004), z] as V), layer, tint, [0.02, 0.02, e1, e1]);
      }
    });
    // ---- what lies on it
    for (const f of a.films) {
      const [x, z] = into([f.x, f.z]);
      const [kind, hex] = FILMS[f.kind];
      const [deep, turn] = [f.r * (1.3 + r() * 0.7), r() * 3];
      if (!mine([[x, z]])) continue;
      g.patch(kind, x, z, f.r * 2, deep, turn, y, Math.min(1, 0.3 + f.k * 0.7), hex, parts);
      // Over the border too, on to ground that lies level with this.
      for (const b of list) if (b !== a && b.poly.some((p, i) => reaches(p, b.poly[(i + 1) % b.poly.length], [f.x, f.z], f.r)) && Math.abs(areaY(b, f.x, f.z) - areaY(a, f.x, f.z)) < 0.04 && Math.abs(b.gx - a.gx) + Math.abs(b.gz - a.gz) < 0.004)
        g.patch(kind, x, z, f.r * 2, deep, turn, y, Math.min(1, 0.3 + f.k * 0.7), hex, convexParts(b.poly.map(into)));
    }
  }
  g.light = null;
  g.at();
}

/** Marks of tires along the driven line. `lightAt`: the light on a spot indoors, or null in the open. */
export function drawWear(g: Ground, wear: SiteWorks['wear'], o: { only?: (x: number, z: number) => boolean; lightAt?: LightAt; loose?: (x: number, y: number, z: number) => boolean } = {}): void {
  g.at();
  const rows: { p: V; s: V; k: number }[] = [];
  for (let i = 0; i < wear.length; i++) {
    const [a, b] = [wear[Math.max(0, i - 1)], wear[Math.min(wear.length - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    rows.push({ p: [wear[i][0], wear[i][1], wear[i][2]], s: [(b[2] - a[2]) / l, 0, -(b[0] - a[0]) / l], k: wear[i][3] });
  }
  const half = 1.5;
  for (let i = 0; i + 1 < rows.length; i++) {
    const [a, b] = [rows[i], rows[i + 1]];
    const l = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]);
    if (l < 0.05 || l > 30 || Math.max(a.k, b.k) < 0.03) continue;
    if (o.only && !o.only((a.p[0] + b.p[0]) / 2, (a.p[2] + b.p[2]) / 2)) continue;
    const at = (q: typeof a, sd: number): V => [q.p[0] + q.s[0] * sd * half, q.p[1] + ROAD_LIFT + 0.018, q.p[2] + q.s[2] * sd * half];
    g.light = o.lightAt ?? null;
    g.film([at(a, -1), at(a, 1), at(b, 1), at(b, -1)], [[-1, 0], [1, 0], [1, 0], [-1, 0]], FILM.WEAR, 0.52 * ((a.k + b.k) / 2), o.loose?.(...a.p) ? 0x3a2f22 : 0x1c1a18);
  }
  g.light = null;
}
