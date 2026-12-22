// The factory kit (siteKit.ts) in the existing industrial lands: buildings of
// the town plots drawn with it, workers' houses, blast furnaces and chimneys
// on plots, all into one pair of merged meshes per 250 m stretch.
//
// A plot's building keeps its footprint (townKit.ts `layoutPlot`): that box is
// its collider. So these buildings are `plain`: nothing leans on them, except
// the loading dock, which is a solid prop of the plot (industryPlots.ts).

import type { Biome } from './biomes';
import type { Plot } from './fabric';
import { dockOf } from './industryPlots';
import { stream } from './noise';
import type { SiteEnv, Smoke } from './siteKit';
import { drawSite, envOf } from './siteKit';
import { drawItems } from './siteInside';
import { sitePlan } from './siteKitPlan';
import { blastFurnace, chimney } from './siteLandmarks';
import { Skin, shade } from './siteSkin';
import type { V } from './siteSkin';
import { ST } from './siteTiles';
import type { BuildingLook, SiteBuilding, SiteDoor, SiteRoof } from './siteTypes';
import { STOREY, toWorld } from './townKit';
import type { BuildingPart } from './townKit';

const PLOT_SALT = 0x61c4e8d5;

const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];
const ONE = (): V => [1, 1, 1];

/** What one stretch draws with the kit. */
export interface KitPen {
  env: SiteEnv;
  sk: Skin;
  dec: Skin;
}

export const kitPen = (b: Biome): KitPen => ({ env: envOf(b), sk: new Skin(), dec: new Skin() });

// ------------------------------------------------------------------ factory buildings on plots

/** Which looks a district is built in, the common ones several times. */
const LOOKS: Record<string, BuildingLook[]> = {
  steelworks: ['steel', 'steel', 'brick', 'concrete', 'steel', 'brick'],
  warehouses: ['brick', 'steel', 'concrete', 'modern', 'brick', 'steel'],
  scrapyard: ['steel', 'ruin', 'brick', 'steel'],
  railyard: ['brick', 'brick', 'concrete', 'steel', 'ruin'],
  containers: ['modern', 'steel', 'concrete', 'steel'],
  quay: ['brick', 'steel', 'brick', 'concrete'],
  drydock: ['steel', 'brick', 'steel', 'concrete'],
  fishmarket: ['brick'],
  other: ['brick', 'steel', 'concrete', 'modern', 'steel', 'brick', 'ruin'],
};

/** The building of a plot as the kit wants it. `force`: a look it must have. */
export function plotSite(p: Plot, bp: BuildingPart, force?: BuildingLook): SiteBuilding {
  const r = stream(bp.seed, PLOT_SALT);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  const small = bp.w < 14;
  let look = force ?? pick(LOOKS[p.district ?? 'other'] ?? LOOKS.other, r());
  if (small && look === 'ruin') look = 'brick';
  const care = look === 'modern' ? 0.95 : look === 'ruin' ? 0.3 + r() * 0.3 : 0.4 + r() * 0.5;
  const large = bp.w > 24 && bp.d > 16;
  const h = large && p.district === 'steelworks' ? Math.max(bp.h, 8.5) : bp.h;
  const q = r();
  let roof: SiteRoof = bp.roof === 'saw' ? 'saw' : bp.roof === 'flat' ? 'flat' : 'gable';
  if (large && roof !== 'saw' && q < 0.45) roof = 'monitor';
  if (look === 'modern') roof = q < 0.3 ? 'saw' : 'flat';
  else if (roof === 'flat' && look !== 'concrete' && q > 0.3) roof = 'gable';
  if (roof === 'saw' && bp.w < 13) roof = 'gable';
  // Roller doors to the street, clear of a loading dock.
  const doors: SiteDoor[] = [];
  const dock = dockOf(p, bp);
  const dw = Math.min(small ? 3 : 4, bp.w * 0.4);
  const dh = Math.min(small ? 2.8 : h > 8 ? 5.2 : 4, h - 0.7);
  const n = small ? 1 : Math.max(1, Math.min(4, Math.floor((bp.w - 3) / 9)));
  for (let i = 0; i < n; i++) {
    const at = small ? (r() - 0.5) * (bp.w - dw - 1.6) : ((i + 0.5) / n - 0.5) * (bp.w - 2) + (r() - 0.5) * 1.5;
    const far = dock ? Math.abs(at - dock.at) - dock.w / 2 - dw / 2 : 9;
    if (far > 0.7 && Math.abs(at) + dw / 2 < bp.w / 2 - 0.5 && (i === 0 || r() < 0.75)) doors.push({ side: 0, at, w: dw, h: dh, y: 0, road: false });
  }
  if (bp.d > 12 && r() < 0.5) doors.push({ side: r() < 0.5 ? 1 : 3, at: (r() - 0.5) * (bp.d - 6), w: 3.4, h: Math.min(3.8, h - 0.7), y: 0, road: false });
  return { id: p.id, x: c.x, y: p.y + 0.03, z: c.z, rot: p.rot, w: bp.w, d: bp.d, h, look, roof, storeys: h > 7 && (look === 'brick' || look === 'concrete' || look === 'modern') && !large ? Math.round(h / STOREY) : 1, care, working: false, doors, decks: [], lane: null, plain: true, seed: bp.seed };
}

/** Draws a plot's building with the kit: with all its trim in the front row, plainer behind. */
export function drawPlotSite(pen: KitPen, b: SiteBuilding, full: boolean): void {
  for (const s of [pen.sk, pen.dec]) s.base(b.x, b.y, b.z, b.rot);
  // (Ruins are seen into: a good deal more to draw, so the big ones do without the finest trim.)
  drawSite(b, pen.env, full ? (b.look === 'ruin' && b.w * b.d > 500 ? 1 : 0) : 1, pen.sk, pen.dec, ONE);
  for (const s of [pen.sk, pen.dec]) s.base();
}

/** The loading dock before a plot's building. */
export function drawPlotDock(pen: KitPen, p: Plot, bp: BuildingPart): void {
  const dock = dockOf(p, bp);
  if (!dock) return;
  const b = plotSite(p, bp);
  for (const s of [pen.sk, pen.dec]) s.base(b.x, b.y, b.z, b.rot);
  drawItems({ p: sitePlan(b), sk: pen.sk, dec: pen.dec, env: pen.env, light: null, smoke: [] }, [{ k: 'dock', x: dock.at, y: 0, z: bp.d / 2 + dock.d / 2 + 0.03, rot: 0, w: dock.w, h: 4.9, d: dock.d, solid: true, seed: bp.seed }], false);
  for (const s of [pen.sk, pen.dec]) s.base();
}

// ------------------------------------------------------------------ steelworks

/** A chimney rising out of a hall's corner, from the ground up, inside its footprint. */
export function plotChimney(pen: KitPen, b: SiteBuilding, r: () => number, smoke: Smoke[]): void {
  const brick = r() < 0.6;
  const h = b.h + 24 + r() * 26;
  const R = 1.7 + h * 0.012;
  const [x, z] = [(r() < 0.5 ? -1 : 1) * (b.w / 2 - R - 0.7), -b.d * 0.28];
  const { sk } = pen;
  sk.base(b.x, b.y, b.z, b.rot);
  chimney(sk, x, 0, z, h, R, { kind: brick ? 'brick' : 'concrete', hex: brick ? pick([0x9a5442, 0xa8664a, 0x8a4438], r()) : 0xa8a69e, rings: !brick && r() < 0.6 });
  sk.base();
  const q = toWorld(b.x, b.z, b.rot, x, z);
  smoke.push({ x: q.x, y: b.y + h + 0.4, z: q.z, r: R * 0.66, kind: 'smoke' });
}

/** Whether a plot's building is a blast furnace instead of a hall. */
export const furnacePlot = (p: Plot, bp: BuildingPart): boolean => p.district === 'steelworks' && bp.w >= 34 && bp.d >= 21 && stream(bp.seed, PLOT_SALT ^ 0x55)() < 0.4;

/** A blast furnace on its own walled platform, which is as large as the plot's building would be. */
export function plotFurnace(pen: KitPen, p: Plot, bp: BuildingPart, smoke: Smoke[]): void {
  const { sk, env } = pen;
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  const k = Math.min((bp.w - 2) / 54, (bp.d - 2) / 35.5, 1.05);
  sk.base(c.x, p.y + 0.03, c.z, p.rot);
  sk.set(ST.CONC, 0x98948a);
  sk.box(0, 0.3, 0, bp.w, 2.2, bp.d);
  sk.set(ST.STEEL, 0xc89a30);
  // A railing round the platform's edge.
  const [w, d] = [bp.w / 2 - 0.15, bp.d / 2 - 0.15];
  for (const [a, b] of [[[-w, -d], [w, -d]], [[w, -d], [w, d]], [[w, d], [-w, d]], [[-w, d], [-w, -d]]]) {
    const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.4);
    for (const y of [1.95, 2.45]) sk.beam([a[0], y, a[1]], [b[0], y, b[1]], 0.07);
    for (let i = 0; i < n; i++) sk.beam([a[0] + ((b[0] - a[0]) * i) / n, 1.4, a[1] + ((b[1] - a[1]) * i) / n], [a[0] + ((b[0] - a[0]) * i) / n, 2.45, a[1] + ((b[1] - a[1]) * i) / n], 0.08);
  }
  // It fills x -27..25 and z -13..21 at full size: set it in the middle.
  const at = toWorld(c.x, c.z, p.rot, 1.5 * k, -4 * k);
  sk.base(at.x, p.y + 1.43, at.z, p.rot);
  blastFurnace(sk, 46 * k, env.night);
  sk.base();
  smoke.push({ x: at.x, y: p.y + 1.4 + 46 * k, z: at.z, r: 1.6 * k, kind: 'smoke' });
  const s = toWorld(at.x, at.z, p.rot, -24 * k, 18 * k);
  smoke.push({ x: s.x, y: p.y + 1.6 + 46 * k, z: s.z, r: 1.3 * k, kind: 'steam' });
}

// ------------------------------------------------------------------ workers' houses

const HOUSE = [0xb0573e, 0xa8664a, 0x9a4c38, 0xc08a5c, 0xb87858];
const PAINTED = [0xe0d4b8, 0xc8d0c4, 0xd8b8a0, 0xb8c4cc];
const DOORS = [0x2a5a7a, 0x8a2f2f, 0x2f6a46, 0xc89a3a, 0x3f4448, 0x6a4a7a];

/** One house of a brick terrace. Returns where its chimneys smoke (in the world) and where its door is. */
export function terraceHouse(pen: KitPen, p: Plot, bp: BuildingPart, full: boolean): { pots: V[]; door: number } {
  const { sk, env } = pen;
  const r = stream(bp.seed, PLOT_SALT ^ 0x2f1);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  const { w, d, h } = bp;
  // A street is of one brick, a touch lighter or darker from house to house; here and there one is painted.
  const street = stream(p.i >> 6, PLOT_SALT)();
  const brick = r() < 0.14 ? pick(PAINTED, r()) : shade(pick(HOUSE, street), 0.9 + r() * 0.2);
  const trim = pick([0xe0dccc, 0xcfc4a8, 0xb8ac90], street * 3 % 1);
  const stone = env.snow ? 0xf2f6fa : trim;
  sk.base(c.x, p.y + 0.03, c.z, p.rot);
  sk.light = null;
  const storeys = Math.max(1, Math.round(h / STOREY));
  const sh = h / storeys;
  const n = Math.max(1, Math.round(w / 4.4));
  const bw = w / n;
  const doorBay = r() < 0.5 ? 0 : n - 1;
  const doorX = -w / 2 + bw * (doorBay + 0.5) - (n > 1 ? 0 : bw * 0.22) * (r() < 0.5 ? 1 : -1);
  const u0 = (bp.seed % 61) * 7;
  for (const sd of [1, -1]) {
    const z = (sd * d) / 2;
    const face = (x0: number, x1: number, y0: number, y1: number, uv?: [number, number][]) => sk.poly([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [0, 0, sd], uv);
    sk.set(ST.BRICK, brick);
    face(-w / 2, w / 2, -0.8, 0.02);
    for (let s = 0; s < storeys; s++)
      for (let i = 0; i < n; i++) {
        const [x0, y0] = [-w / 2 + bw * i, sh * s];
        const door = sd > 0 && s === 0 && i === doorBay;
        // Each bay is one window tile of its own number, so that each is lit or dark by itself.
        const [a, b] = [u0 + i * 2 + (sd > 0 ? 0 : 9), s * 3 + (bp.seed % 7)];
        sk.set(door ? ST.BRICK : ST.SEGM, brick);
        face(x0, x0 + bw, y0, y0 + sh, door ? undefined : [[a, b], [a + 1, b], [a + 1, b + 1], [a, b + 1]]);
      }
    if (!full) continue;
    // String courses between the storeys and a dentil under the eaves.
    sk.set(ST.CONC, stone);
    for (let s = 1; s < storeys; s++) sk.box(0, sh * s, z + sd * 0.05, w, 0.16, 0.1, 0);
    sk.set(ST.BRICK, shade(brick, 0.82));
    sk.box(0, h - 0.16, z + sd * 0.09, w, 0.24, 0.18, 0);
  }
  // The roof, its ridge along the street, on top of the gables.
  const over = 0.35;
  const pitch = 0.62;
  const yr = h + (d / 2) * pitch;
  const slate = env.snow ? 0xf2f6fa : pick([0x6a7078, 0x7a6a60, 0x5f6a74, 0x8c5a48], street * 7 % 1);
  for (const sd of [1, -1]) {
    sk.set(ST.BRICK, shade(brick, 0.95));
    const x = (sd * w) / 2;
    sk.poly([[x, -0.8, -d / 2], [x, -0.8, d / 2], [x, h, d / 2], [x, h, -d / 2]], [sd, 0, 0]);
    sk.poly([[x, h, -d / 2], [x, h, d / 2], [x, yr, 0]], [sd, 0, 0]);
    const [z, y] = [sd * (d / 2 + over), h - over * pitch];
    sk.set(env.snow ? ST.CONC : ST.SLATE, slate);
    sk.poly([[-w / 2 - 0.06, y + 0.14, z], [w / 2 + 0.06, y + 0.14, z], [w / 2 + 0.06, yr + 0.14, 0], [-w / 2 - 0.06, yr + 0.14, 0]], [0, 1, sd * 0.6]);
    sk.set(ST.STEEL, 0x4a4e50);
    sk.box(0, y + 0.06, z, w + 0.12, 0.18, 0.14, 0);
    for (const e of [-1, 1]) sk.beam([e * (w / 2 + 0.03), y + 0.06, z], [e * (w / 2 + 0.03), yr + 0.06, 0], 0.08, 0.2);
  }
  // Chimney stacks astride the ridge at the party walls, their pots standing on them.
  const pots: V[] = [];
  for (const sd of [-1, 1]) {
    if (r() < 0.25) continue;
    const [x, top] = [sd * (w / 2 - 0.5), yr + 1.15];
    sk.set(ST.BRICK, shade(brick, 0.86));
    sk.box(x, (h + top) / 2, 0, 0.7, top - h, 1.1);
    sk.set(ST.CONC, stone);
    sk.box(x, top + 0.07, 0, 0.84, 0.16, 1.24, 0);
    sk.set(ST.BRICK, 0xc87850);
    for (const z of [-0.3, 0.3]) sk.tube([x, top + 0.13, z], [x, top + 0.68, z], 0.15, 0.12, 6, 1);
    const q = toWorld(c.x, c.z, p.rot, x, 0);
    pots.push([q.x, p.y + top + 0.85, q.z]);
  }
  if (full) {
    // Door, step and a slab over it on brackets; an attic window in some roofs.
    const z = d / 2;
    sk.set(ST.CONC, stone);
    sk.box(doorX, 1.18, z + 0.03, 1.36, 2.5, 0.06, 0);
    sk.box(doorX, 0.1, z + 0.4, 1.5, 0.22, 0.8, 0);
    sk.set(ST.WOOD, pick(DOORS, r()));
    sk.box(doorX, 1.1, z + 0.07, 0.98, 2.0, 0.06, 0);
    sk.glow = env.night && r() < 0.5 ? [1.5, 1.1, 0.6] : null;
    sk.set(ST.GLAZE, 0xffffff);
    sk.box(doorX, 2.24, z + 0.07, 0.98, 0.22, 0.05, 0);
    sk.glow = null;
    sk.set(ST.SLATE, slate);
    sk.box(doorX, 2.56, z + 0.36, 1.7, 0.1, 0.72, 0);
    sk.set(ST.STEEL, 0x3a3e40);
    for (const e of [-0.72, 0.72]) sk.beam([doorX + e, 2.15, z + 0.04], [doorX + e, 2.52, z + 0.6], 0.07);
    if (r() < 0.35) {
      const [x, y, zz] = [(r() - 0.5) * (w - 3.4), h + (d / 2) * pitch * 0.45, (d / 2) * 0.55];
      sk.set(ST.WOOD, shade(trim, 0.9));
      sk.box(x, y + 0.4, zz - 0.5, 1.3, 1.5, 1.6, 0);
      sk.glow = env.night && r() < 0.6 ? [1.5, 1.1, 0.6] : null;
      sk.set(ST.GLAZE, 0xffffff);
      sk.poly([[x - 0.45, y, zz + 0.32], [x + 0.45, y, zz + 0.32], [x + 0.45, y + 0.95, zz + 0.32], [x - 0.45, y + 0.95, zz + 0.32]], [0, 0, 1]);
      sk.glow = null;
      sk.set(env.snow ? ST.CONC : ST.SLATE, slate);
      sk.box(x, y + 1.2, zz - 0.45, 1.55, 0.12, 1.8, 0);
    }
  }
  sk.base();
  return { pots, door: doorX };
}
