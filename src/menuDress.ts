// Dressing for the rally menu scenes of the era-2 lands (WP7): a few cues so
// they read as what they are. Docklands: a quay edge, stacked containers, a
// gantry crane. Rust Yards: brick fronts and a chimney. The two Japanese
// lands: a torii, stone lanterns and a house. The meshes are the set pieces'
// own builders (torii, stoneLantern, gantry, frustum) in one merged mesh each;
// the randomness is the scene's visual `rnd`, never a game stream.

import * as THREE from 'three';
import { SURF, surfaceAtlas } from './atlas';
import { gantry } from './industryHarbour';
import { BRICK_RED, frustum, mul } from './industryParts';
import type { SceneDresser, SceneLand } from './menuScene';
import { stoneLantern, torii } from './nipponMesh';
import { retroMaterial } from './retro';
import { GB } from './structures';
import type { Kit } from './townKitMesh';

const SNOW = 0xeef2f6;

/** Where `d` metres beside the road at distance `z` is, and which way a thing facing the road looks. */
function spot(land: SceneLand, z: number, side: number, d: number): { x: number; y: number; z: number; face: number; h: number } {
  const h = land.road.heading(z);
  const x = land.road.x(z) + (side * d) / Math.max(0.5, Math.cos(h));
  return { x, y: land.height(x, z), z, face: h - (side * Math.PI) / 2, h };
}

function put(root: THREE.Group, gb: GB, win?: GB): void {
  const atlas = surfaceAtlas();
  for (const [g, glass] of [[gb, false], [win, true]] as const) {
    const geo = g?.geometry();
    if (!geo) continue;
    root.add(new THREE.Mesh(geo, retroMaterial({ side: THREE.DoubleSide, atlas, ...(glass ? { unlit: true, texGain: 1.9 } : {}) })));
  }
}

const pick = <T>(rnd: () => number, a: T[]): T => a[Math.floor(rnd() * a.length)];

/** A row of brick terrace fronts with a chimney stack behind. */
function ironworks(land: SceneLand, gb: GB, win: GB, rnd: () => number, snow: boolean): void {
  const side = rnd() < 0.5 ? -1 : 1;
  let z = -34 + rnd() * 4;
  for (let n = 0; n < 6; n++) {
    const w = 7 + rnd() * 3;
    const h = 7 + Math.floor(rnd() * 2) * 3;
    const s = spot(land, z + w / 2, side, 40);
    gb.at(s.x, s.y - 0.3, s.z, s.face);
    const brick = pick(rnd, BRICK_RED);
    gb.surf = SURF.BRICK;
    gb.box(0, h / 2 + 0.3, 0, w - 0.1, h + 0.6, 9, brick);
    gb.surf = SURF.SLATE;
    gb.roof(w - 0.1, 9, 2.2, 0.5, 0.25, snow ? SNOW : 0x4a4c50, brick, { roof: snow ? SURF.SNOW : SURF.SLATE, gable: SURF.BRICK });
    gb.surf = SURF.BRICK;
    gb.box(w * 0.3, h + 2.4, -2, 0.9, 2.2, 0.9, mul(brick, 0.85));
    win.at(s.x, s.y - 0.3, s.z, s.face);
    for (let storey = 0; storey < h / 3; storey++) for (const wx of [-w * 0.27, w * 0.27]) {
      win.surf = SURF.GLASS;
      win.box(wx, 2.0 + storey * 3, 4.54, 1.1, 1.5, 0.04, 0x2a323c);
      gb.surf = SURF.CONCRETE;
      gb.box(wx, 1.2 + storey * 3, 4.56, 1.5, 0.14, 0.14, 0x9a968c);
    }
    gb.surf = SURF.BOARDS;
    gb.box(0, 1.1, 4.56, 1.2, 2.2, 0.1, pick(rnd, [0x3a4a5a, 0x6a2a20, 0x2a4a3a]));
    z += w;
  }
  // The chimney: tapering brick, a cap and two bands.
  const c = spot(land, 6 + rnd() * 8, side, 62);
  gb.at(0, 0, 0, 0);
  gb.surf = SURF.BRICK;
  const H = 30;
  frustum(gb, c.x, c.z, 2.2, 1.35, c.y - 0.5, c.y + H, 0x8a4a3a, 12);
  gb.surf = SURF.CONCRETE;
  frustum(gb, c.x, c.z, 1.6, 1.6, c.y + H - 0.6, c.y + H, 0x5a5a5c, 12);
  for (const [a, b] of [[0.8, 0.88], [0.92, 1.0]]) frustum(gb, c.x, c.z, 2.2 - 0.85 * b + 0.03, 2.2 - 0.85 * a + 0.03, c.y + H * a, c.y + H * b, 0xc8302a, 12);
}

/** A quay edge along the sea side, a few stacks of containers and a gantry crane. */
function harbour(land: SceneLand & { water?: number | null }, spec: { sea?: number }, gb: GB, win: GB, rnd: () => number): void {
  const sd = spec.sea ?? 1;
  const water = (land as unknown as { water: number | null }).water ?? -6;
  const out0 = 9;
  const W = 17;
  const yq = land.height(land.road.x(0) + sd * out0, 0) - 0.15;
  const step = 10;
  const colours = [0x2a5a9a, 0xb03a2a, 0xd8c23a, 0x3a7a4a, 0xc8c8c4, 0xd0702a, 0x6a3a8a];
  for (let z = -120; z < 120; z += step) {
    const m = spot(land, z + step / 2, sd, out0 + W / 2);
    const rot = m.h;
    gb.at(m.x, 0, m.z, rot);
    // Deck, its edge band and the wall face down to the water.
    gb.surf = SURF.CONCRETE;
    gb.box(0, yq - 0.5, 0, W, 1, step + 0.05, 0x8c8a84);
    gb.box(sd * (W / 2 - 0.25), yq + 0.02, 0, 0.5, 0.06, step + 0.05, (z / step) % 2 ? 0xe8c020 : 0x2a2a28);
    gb.box(sd * (W / 2 - 0.2), (yq + water - 3) / 2, 0, 0.4, yq - water + 3, step + 0.05, 0x7a7a76);
    if (z % 40 === 0) {
      gb.surf = SURF.STEEL;
      gb.cylinder(sd * (W / 2 - 1), 0, 0.28, yq, yq + 0.55, 0x2a2a2e, 0, 0, 8);
    }
  }
  // Container stacks along the land side of the deck.
  for (let z = -90; z < 100; z += 12 + rnd() * 8) {
    if (z > -42 && z < 4) continue;
    const m = spot(land, z, sd, out0 + 4.5);
    const rows = 2 + Math.floor(rnd() * 3);
    const high = 1 + Math.floor(rnd() * 3);
    gb.at(m.x, yq, m.z, m.h);
    gb.surf = SURF.METAL;
    for (let r = 0; r < rows; r++) for (let h = 0; h < high; h++) {
      const col = pick(rnd, colours);
      gb.box(sd * (r % 2 ? 0.2 : 0), 1.3 + h * 2.6, r * 2.5 - rows * 1.25, 2.45, 2.55, 12, mul(col, 0.8 + rnd() * 0.3));
    }
  }
  // A quay crane over the edge.
  const cz = -27;
  const e = land.road.x(cz);
  const k = { gb, win, night: false } as unknown as Kit;
  const rot = -sd * (Math.PI / 2) + land.road.heading(cz);
  gantry(k, rnd, cz, yq, sd, () => e + (sd * (out0 + 3.5)) / Math.cos(land.road.heading(cz)), water, rot);
  gb.at(0, 0, 0, 0);
}

/** A torii over a path off the road, a pair of stone lanterns, and a house. */
function shrine(land: SceneLand, gb: GB, win: GB, rnd: () => number, snow: boolean): void {
  const side = rnd() < 0.5 ? -1 : 1;
  const t = spot(land, 5 + rnd() * 2, side, 10);
  torii(gb, t.x, t.y, t.z, t.face, 4.2, 5);
  for (const lz of [-1, 1]) {
    const q = spot(land, t.z + lz * 4.2, side, 9);
    stoneLantern(gb, win, q.x, q.y, q.z, false, 1.2);
  }
  // A town house, plaster below, a flared tile roof.
  const hz = -13 - rnd() * 4;
  const s = spot(land, hz, side, 24);
  const w = 9;
  const d = 7;
  const h = 6.4;
  const wall = pick(rnd, [0xe4dccc, 0xd8ccb4, 0xc8b89a]);
  gb.at(s.x, s.y - 0.2, s.z, s.face);
  win.at(s.x, s.y - 0.2, s.z, s.face);
  gb.surf = SURF.STONE;
  gb.box(0, 0.3, 0, w + 0.1, 0.6, d + 0.1, 0x7a7a74);
  gb.surf = SURF.PLASTER;
  gb.box(0, h / 2 + 0.3, 0, w, h, d, wall);
  gb.surf = SURF.TIMBER;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box((sx * w) / 2, h / 2 + 0.3, (sz * d) / 2, 0.22, h, 0.22, 0x3a2c22);
  gb.box(0, 3.5, d / 2 + 0.05, w + 0.1, 0.2, 0.1, 0x3a2c22);
  gb.surf = snow ? SURF.SNOW : SURF.TILES;
  gb.flaredRoof(w / 2, d / 2, h + 0.3, 2.2, 1.1, 0.5, snow ? SNOW : 0x3e444c);
  win.surf = SURF.GLASS;
  for (const [wx, wy] of [[-2.8, 1.9], [2.8, 1.9], [-2.8, 5.0], [0, 5.0], [2.8, 5.0]]) win.box(wx, wy, d / 2 + 0.04, 1.5, 1.4, 0.04, 0x383a3a);
  gb.surf = SURF.BOARDS;
  gb.box(0, 1.4, d / 2 + 0.06, 1.2, 2.2, 0.1, 0x4a3224);
}

export const rallySceneDresser: SceneDresser = ({ spec, biome, land, root, rnd }) => {
  const fam = biome.family;
  if (!fam) return;
  const gb = new GB();
  const win = new GB();
  const snow = biome.groundKind === 'snow';
  if (fam === 'japan') shrine(land, gb, win, rnd, snow);
  else if (spec.sea) harbour(land, spec, gb, win, rnd);
  else ironworks(land, gb, win, rnd, snow);
  put(root, gb, win);
};
