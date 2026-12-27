// The factory building kit (package L1, docs/industry-rework-plan.md): draws a
// `SiteBuilding` (siteTypes.ts) outside and inside, in five looks.
//
//   const env = envOf(biome);
//   const site = new SiteMesh(building, env);   // site.group into the scene
//   site.update(camera.position);               // once a frame: picks the detail
//   siteSolids(building);                       // siteKitPlan.ts: what a car hits
//
// How it hangs together: siteKitPlan.ts works out where everything goes,
// siteShell.ts draws walls and roof, siteInside.ts structure and contents,
// siteBeams.ts the light, siteArt.ts paints the tiles. Light indoors is worked
// out once per corner from the roof glass, windows, doors and lamps.
// Handover: docs/industry-handover/l1.md.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { retroMaterial } from './retro';
import { settings } from './settings';
import { siteAtlas, siteSheet } from './siteArt';
import { beamMeshes, beamsOf, laneShade, lightBeams } from './siteBeams';
import type { Patch } from './siteBeams';
import { drawAisle, drawDecks, drawItems, drawLamps, drawStructure } from './siteInside';
import { Ground } from './siteGround';
import { CELL, roofPoint, sitePlan } from './siteKitPlan';
import type { Item, SitePlan } from './siteKitPlan';
import { SLAB, isWorks, levelsOf, openingsIn } from './siteLevels';
import { TH, drawFloor, drawRoof, drawWalls, wallFrame } from './siteShell';
import type { SiteEnv } from './siteShell';
import { Skin, len } from './siteSkin';
import type { LightAt, V } from './siteSkin';
import { drawFloors, drawHung, drawStoreys, inlaysOf, lampOn, roomAt } from './siteStoreys';
import type { Inlay } from './siteStoreys';
import './siteTypeItems';
import type { SiteArea, SiteBuilding } from './siteTypes';
import { areaOf } from './sunPatches';
import { shaftsOf } from './sunShafts';
import type { Shaft } from './sunShafts';

export type { SiteEnv };
export { siteSolids, sitePlan } from './siteKitPlan';

const rgb = (hex: number): V => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

/** What the kit needs to know of a stage's light, weather and season. */
export function envOf(b: Biome): SiteEnv {
  const sun = rgb(b.sun);
  return {
    night: !!b.night,
    // (As weather.ts dims shadows: cloudy, fog and precipitation, not a clear day with many clouds.)
    dull: !b.night && ((b.shadow ?? 1) < 0.5 || Math.max(...sun) < 0.32),
    sunDir: [b.sunDir[0], b.sunDir[1], b.sunDir[2]],
    sun,
    ambient: rgb(b.ambient),
    ground: rgb(b.groundAmb),
    snow: b.groundKind === 'snow',
    wet: (b.wet ?? 0) > 0.3,
    bare: !!b.bareTrees,
    leaf: b.leafColor,
    leaf2: b.birchLeaf,
    low: settings.graphics !== 'high',
  };
}

// ------------------------------------------------------------------ materials

const night = { value: new THREE.Vector2(0, 0) };
let skinMat: THREE.ShaderMaterial | null = null;
let decalMat: THREE.ShaderMaterial | null = null;
let aisleMat: THREE.ShaderMaterial | null = null;

/** What lies over a road's edge in a hall: the road is drawn as if nearer (`onGround`), so this has to be too, more so than the road and less than the light on it. */
function aisleMaterial(env: SiteEnv): THREE.ShaderMaterial {
  const { skin } = siteMaterials(env);
  if (!aisleMat) {
    aisleMat = retroMaterial({ atlas: siteAtlas().map, site: { glow: siteAtlas().glow, night } });
    aisleMat.polygonOffset = true;
    aisleMat.polygonOffsetFactor = -3.5;
    aisleMat.polygonOffsetUnits = -100;
  }
  aisleMat.uniforms.uMap.value = skin.uniforms.uMap.value;
  aisleMat.uniforms.uMap2.value = skin.uniforms.uMap2.value;
  return aisleMat;
}

/** The two materials everything of the kit is drawn with: tiles, and cut-out pictures. */
export function siteMaterials(env: SiteEnv): { skin: THREE.ShaderMaterial; decal: THREE.ShaderMaterial } {
  const a = siteAtlas();
  const sheet = siteSheet(env.leaf, env.leaf2, env.bare);
  skinMat ??= retroMaterial({ atlas: a.map, site: { glow: a.glow, night } });
  if (!decalMat) {
    decalMat = retroMaterial({ map: sheet, alphaTest: true, side: THREE.DoubleSide, site: { glow: null, night }, texGain: 1.1 });
    decalMat.polygonOffset = true;
    decalMat.polygonOffsetFactor = -2;
    decalMat.polygonOffsetUnits = -2;
  }
  skinMat.uniforms.uMap.value = a.map;
  skinMat.uniforms.uMap2.value = a.glow;
  decalMat.uniforms.uMap.value = sheet;
  night.value.set(env.night ? 1.05 : env.dull ? 0.3 : 0, env.night ? 0.45 : 0.25);
  lightBeams(env);
  return { skin: skinMat, decal: decalMat };
}

/** Adds a skin's and a cut-out sheet's meshes to `g`; returns how many triangles they have. */
export function addSkins(g: THREE.Object3D, env: SiteEnv, skin: Skin, decals: Skin): number {
  const m = siteMaterials(env);
  for (const [s, mat] of [[skin, m.skin], [decals, m.decal]] as const) {
    const geo = s.geometry();
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, mat);
    // After the pools of lamplight on the ground (sitePaving.ts), which would else shine through the foot of a wall.
    mesh.renderOrder = 1;
    g.add(mesh);
  }
  return skin.triangles + decals.triangles;
}

/** Adds what lies almost flush on the paving, which is drawn as if nearer than it is and would cover it from afar. */
export function addFlat(g: THREE.Object3D, env: SiteEnv, skin: Skin): void {
  const geo = skin.geometry();
  if (geo) g.add(new THREE.Mesh(geo, aisleMaterial(env)));
}

// ------------------------------------------------------------------ light indoors

export interface Lamp {
  p: V;
  /** The way it shines. Zero: all round. */
  d: V;
  c: V;
  /** Softens it close by. */
  r2: number;
}

/** The light inside a building at a point with a normal, in its own frame. */
export function indoorLight(p: SitePlan, env: SiteEnv, patches: Patch[]): LightAt {
  const { b } = p;
  const works = isWorks(b);
  // In a building with floors every storey has a list of its own: nothing shines through a slab.
  const levels = levelsOf(b);
  const lists: Lamp[][] = levels.map(() => []);
  const L = { push: (l: Lamp) => lists[works ? roomAt(b, l.p[1]) : 0].push(l) };
  const sky = skyIn(env);
  const push = (q: V, d: V, area: number, c: V, k: number) => L.push({ p: q, d, c: [c[0] * area * k, c[1] * area * k, c[2] * area * k], r2: area * 0.5 + 3 });
  // Roof glass and holes, two bays to a light in long halls.
  const step = p.ts.length > 12 ? 2 : 1;
  p.prof.forEach((g, j) => {
    const h = Math.hypot(g.s1 - g.s0, g.y1 - g.y0);
    for (let i = 0; i + 1 < p.ts.length; i += step) {
      let open = 0;
      const to = Math.min(p.ts.length - 1, i + step);
      for (let e = i; e < to; e++) open += [0, 0.8, 0.5, 1.1][p.cells[j][e]] * (p.ts[e + 1] - p.ts[e]) * h;
      if (open > 0) push(roofPoint(p, (g.s0 + g.s1) / 2, (g.y0 + g.y1) / 2, (p.ts[i] + p.ts[to]) / 2), [0, -1, 0], open, sky, 0.55);
    }
  });
  void CELL;
  for (const w of p.walls) {
    const f = wallFrame(b.w, b.d, w.side);
    const into: V = [-f.n[0], 0, -f.n[2]];
    // Windows of a wall in groups of three.
    // (Of a wall with many small ones, in larger groups: every light costs.)
    const glass = w.cells.filter((c) => c.fill === undefined);
    const many = glass.length > 18 ? 6 : 3;
    for (let i = 0; i < glass.length; i += many) {
      const q = glass.slice(i, i + many);
      const area = q.reduce((s, c) => s + (c.u1 - c.u0) * (c.y1 - c.y0), 0);
      push(f.at(q.reduce((s, c) => s + c.u0 + c.u1, 0) / (2 * q.length), q.reduce((s, c) => s + c.y0 + c.y1, 0) / (2 * q.length), -TH), into, area, sky, 0.38);
    }
    for (const h of w.holes) if (!h.door || h.door.road) push(f.at((h.u0 + h.u1) / 2, (h.y0 + h.y1) / 2, -TH), into, (h.u1 - h.u0) * (h.y1 - h.y0), sky, 0.5);
  }
  // Sunlight thrown back from where the shafts land.
  if (!env.night && !env.dull)
    for (const q of patches) {
      const area = Math.min(40, 4 * Math.abs(len(q.u) * len(q.v)));
      push([q.c[0] + q.n[0] * 0.4, q.c[1] + q.n[1] * 0.4, q.c[2] + q.n[2] * 0.4], q.n, area * q.k, env.sun, 0.075);
    }
  if (works)
    for (const h of p.hung ?? []) {
      if (!lampOn(p, env, h.level)) continue;
      // Under a low ceiling a lamp is close: weaker and wider. By day it only fills in what the windows leave.
      const low = levels[h.level].top < Infinity;
      const k = env.night ? (levels[h.level].y < -0.5 ? 0.42 : low ? 0.62 : 1) : env.dull ? (low ? 0.42 : 0.24) : levels[h.level].y < -0.5 ? 0.36 : 0.52;
      L.push({ p: [h.x, h.y - 0.1, h.z], d: [0, -1, 0], c: [44 * k, 34.5 * k, 22 * k], r2: low ? 7 : 8 });
    }
  else if (env.night || env.dull) for (const [x, y, z] of p.lamps) L.push({ p: [x, y - 0.1, z], d: [0, -1, 0], c: env.night ? [44, 34, 21] : [9, 7.4, 5.2], r2: 8 });
  // Fire.
  for (const i of p.inside) {
    const glow = GLOW[i.k];
    if (glow && works) {
      const [c, s2] = [Math.cos(i.rot), Math.sin(i.rot)];
      for (const [u, v, w, r, g, bl] of glow(i)) L.push({ p: [i.x + u * c + w * s2, i.y + v, i.z - u * s2 + w * c], d: [0, 0, 0], c: [r, g, bl], r2: 4 });
    } else if (i.k === 'furnace') L.push({ p: [i.x + Math.sin(i.rot) * (i.d / 2 + 0.5), i.y + 1.6, i.z + Math.cos(i.rot) * (i.d / 2 + 0.5)], d: [Math.sin(i.rot), 0.1, Math.cos(i.rot)], c: [15, 6, 1.6], r2: 5 });
    else if (i.k === 'ladle') L.push({ p: [i.x, i.y + i.h + 0.4, i.z], d: [0, 0, 0], c: [15, 6.4, 1.8], r2: 5 });
    else if (i.k === 'mill') L.push({ p: [i.x, i.y + 1.8, i.z], d: [0, 0, 0], c: [6, 2.2, 0.6], r2: 4 });
  }
  for (const [x, y, z, k] of b.fires ?? []) L.push({ p: [x, y, z], d: [0, 0, 0], c: [30 * k, 12.5 * k, 3.4 * k], r2: 9 });
  if (!works) return lightOf(env, lists[0]);
  // From the roof down: each opening gives the floor below it what light there is on the floor it is in.
  const at: ((q: V, n: V) => V)[] = [];
  for (let i = levels.length - 1; i >= 0; i--) {
    for (const o of i + 1 < levels.length ? openingsIn(b, i + 1) : []) {
      const [x, z] = o.pts.reduce((m, q) => [m[0] + q[0] / o.pts.length, m[1] + q[1] / o.pts.length], [0, 0]);
      const a = Math.min(30, Math.abs(areaOf(o.pts)));
      const c = at[i + 1]([x, o.y + 1.5, z], [0, 1, 0]);
      lists[i].push({ p: [x, o.y - SLAB, z], d: [0, -1, 0], c: [c[0] * a * 0.24, c[1] * a * 0.24, c[2] * a * 0.24], r2: a * 0.5 + 3 });
    }
    // What comes from all round: little under a floor, least in a basement.
    const roof = levels[i].top === Infinity;
    at[i] = lightOf(env, lists[i], levels[i].y < -0.5 ? 0.5 : roof ? 1 : 0.72);
  }
  // (Beside a ladle or under a lamp it gets bright, never blown out.)
  const soft = (v: number) => (v < 0.8 ? v : 0.8 + (v - 0.8) / (1 + (v - 0.8) * 1.3));
  return (q, n) => {
    const c = at[roomAt(b, q[1])](q, n);
    return [soft(c[0]), soft(c[1]), soft(c[2])];
  };
}

/** Things that glow, of the types' own machines: spots in their frames (across, up, forward) and how strongly, in red, green and blue. */
const GLOW: Record<string, (i: Item) => [number, number, number, number, number, number][]> = {
  billets: () => [[0, 1.4, 0, 6, 2.3, 0.6]],
  mould: (i) => (i.seed % 5 < 2 ? [[0, 1.2, 0, 2.4, 1, 0.3]] : []),
  cupola: (i) => [[0, 1.6, i.d / 2 + 0.4, 12, 5, 1.4]],
  boilerwall: (i) => [[-i.w * 0.25, 1.5, i.d / 2 + 0.3, 8, 3.4, 0.9], [i.w * 0.25, 1.5, i.d / 2 + 0.3, 8, 3.4, 0.9]],
  kilntube: (i) => [[-i.w / 2 - 0.6, i.h - 2.4, 0, 12, 5, 1.5]],
  glassfurnace: (i) => [0, 1, 2, 3].map((k) => [Math.cos(k * 1.5708) * (i.w * 0.4 + 0.7), 1.8, Math.sin(k * 1.5708) * (i.w * 0.4 + 0.7), 8.5, 4.6, 1.5]),
  lehr: (i) => [[-i.w / 2 - 0.4, 1.1, 0, 5, 2.1, 0.6]],
};

/** The light of the sky as it gets indoors. */
export const skyIn = (env: SiteEnv): V => (env.night ? [env.ambient[0] * 0.8, env.ambient[1] * 0.8, env.ambient[2] * 0.9] : [env.ambient[0] + env.sun[0] * 0.18, env.ambient[1] + env.sun[1] * 0.18, env.ambient[2] + env.sun[2] * 0.18]);

/** Side of the cells the lamps are sorted into (m), and the light a lamp must give somewhere in one to be reckoned point by point. */
const LIGHT_CELL = 6;
const LIGHT_LEAST = 0.012;

/** While `out` is set, whoever asks for the light at a spot leaves here which lamps and openings give it: ten numbers each in `A`,
 *  `near` the places of those close by, `q` and `n` the spot and the normal asked for in the building's frame (hallCover.ts). */
export const lightProbe: { out: { q: V; n: V; A: Float64Array; near: Int32Array }[] | null } = { out: null };

/** Light at a point from a list of openings, lamps and fires, with a little from everywhere. Lamps far off count once for a whole cell. */
export function lightOf(env: SiteEnv, L: Lamp[], all = 1): (q: V, n: V) => V {
  const sky = skyIn(env);
  const base = (env.night ? 0.32 : 0.42) * all;
  // Ten numbers a lamp: place, direction, colour, softness.
  const A = new Float64Array(L.flatMap((l) => [...l.p, ...l.d, ...l.c, l.r2]));
  const cells = new Map<number, { near: Int32Array; far: V }>();
  const reach = (LIGHT_CELL * Math.sqrt(3)) / 2;
  const cellOf = (x: number, y: number, z: number) => {
    const [i, j, k] = [Math.floor(x / LIGHT_CELL), Math.floor(y / LIGHT_CELL), Math.floor(z / LIGHT_CELL)];
    const id = ((i + 512) * 1024 + j + 512) * 1024 + k + 512;
    let e = cells.get(id);
    if (e) return e;
    const near: number[] = [];
    const far: V = [0, 0, 0];
    const [cx, cy, cz] = [(i + 0.5) * LIGHT_CELL, (j + 0.5) * LIGHT_CELL, (k + 0.5) * LIGHT_CELL];
    for (let o = 0; o < A.length; o += 10) {
      const [vx, vy, vz] = [A[o] - cx, A[o + 1] - cy, A[o + 2] - cz];
      const d = Math.hypot(vx, vy, vz);
      if (d > 60 + reach) continue;
      const m = Math.max(A[o + 6], A[o + 7], A[o + 8]);
      if (d < 60 - reach && m / (Math.max(0, d - reach) ** 2 + A[o + 9]) < LIGHT_LEAST) {
        const out = A[o + 3] || A[o + 4] || A[o + 5] ? Math.max(0, -(vx * A[o + 3] + vy * A[o + 4] + vz * A[o + 5]) / (d || 1)) * 0.85 + 0.1 : 0.7;
        // (Facing it as much as not: what a surface gets on average.)
        const f = (0.44 * out) / (d * d + A[o + 9]);
        for (let c = 0; c < 3; c++) far[c] += A[o + 6 + c] * f;
      } else near.push(o);
    }
    cells.set(id, (e = { near: Int32Array.from(near), far }));
    return e;
  };
  return (q, n) => {
    const [x, y, z] = q;
    const { near, far } = cellOf(x, y, z);
    lightProbe.out?.push({ q, n, A, near });
    // A little light from everywhere, less toward the floor's corners and the roof's underside.
    const up = (0.82 + 0.18 * n[1]) * base;
    let r = sky[0] * up + far[0];
    let g = sky[1] * up + far[1];
    let u = sky[2] * up + far[2];
    for (let i = 0; i < near.length; i++) {
      const o = near[i];
      const vx = A[o] - x;
      const vy = A[o + 1] - y;
      const vz = A[o + 2] - z;
      const d2 = vx * vx + vy * vy + vz * vz;
      if (d2 > 3600) continue;
      const d = Math.sqrt(d2) || 1;
      const face = Math.max(0, (vx * n[0] + vy * n[1] + vz * n[2]) / d) * 0.75 + 0.25;
      const [dx, dy, dz] = [A[o + 3], A[o + 4], A[o + 5]];
      const out = dx || dy || dz ? Math.max(0, -(vx * dx + vy * dy + vz * dz) / d) * 0.85 + 0.1 : 0.7;
      const k = (face * out) / (d2 + A[o + 9]);
      r += A[o + 6] * k;
      g += A[o + 7] * k;
      u += A[o + 8] * k;
    }
    // Bright spots roll off instead of burning out.
    const m = Math.max(r, g, u);
    const f = m > 0.9 ? (0.9 + 0.5 * (1 - Math.exp(-(m - 0.9) / 0.5))) / m : 1;
    return [r * f, g * f, u * f];
  };
}

// ------------------------------------------------------------------ a building

/** Up to how far each level of detail is drawn (m from the building's edge). */
export const SITE_LOD = [85, 260];

export interface Smoke {
  x: number;
  y: number;
  z: number;
  r: number;
  kind: 'smoke' | 'steam' | 'flare';
}

type FloorsOf = { ground: Ground; inlays: Inlay[] };

/** Draws one level of detail into two skins, in the building's own frame. */
export function drawSite(b: SiteBuilding, env: SiteEnv, lod: number, sk: Skin, dec: Skin, light: LightAt, smoke: Smoke[] = [], floors?: FloorsOf): void {
  for (const f of siteSteps(b, env, lod, sk, dec, light, smoke, floors)) f();
}

/** The same in parts of a few milliseconds each, to be run in turn. */
function siteSteps(b: SiteBuilding, env: SiteEnv, lod: number, sk: Skin, dec: Skin, light: LightAt, smoke: Smoke[], floors?: FloorsOf, over?: Skin): (() => void)[] {
  const p = sitePlan(b);
  // Buildings nobody drives through are not looked into: no inside at all.
  const open = b.lane !== null || b.doors.some((d) => d.road) || b.look === 'ruin';
  // (Unless one sees in from outside, between the posts of an open side: then walls, roof, floor and structure, bare.)
  const seen = !open && p.walls.some((w) => w.holes.some((h) => !h.door));
  const inner = open || seen ? light : null;
  const pen = { p, sk, dec, env, light: inner, smoke };
  const steps = [() => drawWalls(p, sk, dec, env, lod, inner), () => drawRoof(p, sk, env, lod, inner)];
  const items = (list: Item[]) => {
    for (let i = 0; i < list.length; i += 45) steps.push(() => drawItems(pen, list.slice(i, i + 45), true));
  };
  if (inner && lod < 2 && isWorks(b)) {
    if (floors) steps.push(() => drawFloors(pen, floors.ground, floors.inlays, lod === 0));
    steps.push(() => drawStoreys(pen, lod === 0), () => drawDecks(pen, lod === 0));
    if (lod === 0) {
      for (let i = 0; i < p.ts.length; i += 12) steps.push(() => drawStructure(pen, i, i + 12));
      steps.push(() => drawHung(pen));
      items(seen ? p.inside.filter((i) => i.solid && i.h > 1.2) : p.inside);
    } else if (open) items(p.inside.filter((i) => i.solid && i.h > 2.4 && i.w * i.h > 9 && !env.low));
  } else if (inner && lod < 2) {
    steps.push(() => (drawFloor(p, sk, inner, lod), over && drawAisle({ ...pen, sk: over }), drawDecks(pen, lod === 0)));
    if (lod === 0) {
      steps.push(() => (drawStructure(pen), drawLamps(pen)));
      items(seen ? p.inside.filter((i) => i.solid && i.h > 1.2) : p.inside);
    } else if (open) items(p.inside.filter((i) => i.solid && i.h > 2 && !env.low));
  }
  // Far off only what makes the outline.
  steps.push(() => drawItems(pen, lod === 0 ? p.outside : p.outside.filter((i) => (lod === 1 ? i.h > 2.4 : TALL.has(i.k) || (i.k === 'tree' && i.seed % 2 === 0))), false));
  return steps;
}

/** What still counts in a building's outline far off. */
const TALL = new Set(['stack', 'annex', 'coalbridge', 'preheater', 'silo', 'headhouse', 'stairtower', 'cone', 'kilnout', 'rooftube', 'icetower', 'sawcyclone', 'watertank', 'boilerhouse', 'dome', 'dryshed', 'burner']);

/** One building with its levels of detail; add `group` to the scene and call `update` once a frame. */
export class SiteMesh {
  readonly group = new THREE.Group();
  /** Chimney mouths, in world coordinates. */
  readonly smoke: Smoke[] = [];
  /** Triangles of each level built so far. */
  readonly triangles: number[] = [];
  private readonly levels: (THREE.Group | null)[] = [null, null, null];
  private readonly light: LightAt;
  private readonly beams: THREE.Mesh[];
  /** Where the sun falls in, in the world. */
  readonly shafts: Shaft[];

  private readonly inlays: Inlay[];

  /** `areas`: ground of the works lying in it (those with its id as `inside`), for buildings with `floors`. */
  constructor(readonly b: SiteBuilding, private readonly env: SiteEnv, areas: SiteArea[] = []) {
    this.inlays = isWorks(b) ? inlaysOf(b, areas) : [];
    const p = sitePlan(b);
    const { beams, patches } = b.lane || b.look === 'ruin' || b.doors.some((d) => d.road) ? beamsOf(p, env, b.rot) : { beams: [], patches: [] };
    this.light = indoorLight(p, env, patches);
    this.shafts = env.night || env.dull ? [] : shaftsOf(beams, b.x, b.y, b.z, b.rot);
    this.beams = beamMeshes(beams, patches, { o: [0, 0, 0], a: [0, 0, 1], hw: b.w / 2 - TH * 0.5, hl: b.d / 2 - TH * 0.5, h: b.h });
    this.beams.unshift(...laneShade(p, env, this.light!));
    this.group.position.set(b.x, b.y, b.z);
    this.group.rotation.y = b.rot;
    for (const m of this.beams) this.group.add(m);
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    const near: Smoke[] = [];
    this.build(2, near);
    for (const q of near) this.smoke.push({ ...q, x: b.x + q.x * c + q.z * s, y: b.y + q.y, z: b.z - q.x * s + q.z * c });
  }

  /** The light indoors at a point with a normal, both in the world. */
  lightAt(p: V, n: V): V {
    const { b } = this;
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    const [dx, dz] = [p[0] - b.x, p[2] - b.z];
    return this.light!([dx * c - dz * s, p[1] - b.y, dx * s + dz * c], [n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c]);
  }

  private build(lod: number, smoke: Smoke[] = []): THREE.Group {
    this.begin(lod, smoke);
    for (;;) {
      const g = this.advance(lod);
      if (g) return g;
    }
  }

  /** Levels being made, part by part. */
  private readonly due: ({ sk: Skin; dec: Skin; ground: Ground; over: Skin; steps: (() => void)[]; g: THREE.Group; meshes: number } | null)[] = [null, null, null];

  private begin(lod: number, smoke: Smoke[] = []): void {
    if (this.due[lod]) return;
    const [sk, dec, ground, over] = [new Skin(), new Skin(), new Ground(), new Skin()];
    this.due[lod] = { sk, dec, ground, over, g: new THREE.Group(), meshes: 0, steps: siteSteps(this.b, this.env, lod, sk, dec, this.light, smoke, { ground, inlays: this.inlays }, over) };
  }

  /** Does the next part of a level; the last one makes its meshes. */
  private advance(lod: number): THREE.Group | null {
    const due = this.due[lod]!;
    const step = due.steps.shift();
    if (step) return step(), null;
    const { sk, dec, ground, over, g } = due;
    // Its meshes one after the other too: a great hall's take as long as any other part of it.
    if (due.meshes++ === 0) return void addSkins(g, this.env, sk, new Skin()), null;
    if (due.meshes === 2) {
      addSkins(g, this.env, new Skin(), dec);
      const slab = over.geometry();
      if (slab) g.add(new THREE.Mesh(slab, aisleMaterial(this.env)));
      return null;
    }
    this.due[lod] = null;
    this.triangles[lod] = sk.triangles + dec.triangles + ground.triangles + over.triangles;
    if (ground.triangles) g.add(...ground.meshes(this.env, true));
    g.visible = false;
    this.levels[lod] = g;
    this.group.add(g);
    return g;
  }

  /** Builds a level ahead of time, so that nothing has to be made while driving up to it. False if it was there. */
  prepare(...lods: number[]): boolean {
    const due = lods.filter((l) => !this.levels[l]);
    for (const l of due) this.build(l);
    return due.length > 0;
  }

  /** One part (a few milliseconds) of making a level ahead of time. False once it is there. */
  prepareStep(lod: number): boolean {
    if (this.levels[lod]) return false;
    this.begin(lod);
    this.advance(lod);
    return true;
  }

  /** Whether this building is part of a generated works: made in parts, with a coarser level shown until they are done. */
  private get parts(): boolean {
    return isWorks(this.b);
  }

  /** Its distance when last asked, for sorting. */
  gone = 0;

  /** How far a spot is from its walls (m). */
  distance(q: { x: number; z: number }): number {
    const { b } = this;
    const [dx, dz] = [q.x - b.x, q.z - b.z];
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.w / 2), Math.max(0, Math.abs(dx * s + dz * c) - b.d / 2));
  }

  /** Shows the level of detail that suits the camera; builds at most one a call (of a works building: one part). */
  update(camera: { x: number; z: number }, build = true): void {
    const d = this.distance(camera);
    const k = this.env.low ? 0.65 : 1;
    const want = d < SITE_LOD[0] * k ? 0 : d < SITE_LOD[1] * k ? 1 : 2;
    const make = (l: number) => (this.parts ? this.prepareStep(l) : this.build(l));
    if (!build && this.levels[2]) void 0;
    else if (!this.levels[want]) make(want);
    else if (d < SITE_LOD[want === 2 ? 1 : 0] * k * 1.35 && want > 0 && !this.levels[want - 1]) make(want - 1);
    const shown = this.levels[want] ? want : this.levels.findIndex((g, i) => g && i > want);
    this.levels.forEach((g, i) => g && (g.visible = i === shown));
    for (const m of this.beams) m.visible = d < (m.renderOrder === 6 ? 130 : 160);
  }

  dispose(): void {
    this.group.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    this.group.removeFromParent();
  }
}
