// The TRAIL menu's backdrop: four dioramas, one per trail landscape, built by
// the rally scene builder (menuScene.ts) with its road turned off, and dressed
// here as a place a trail goes through:
//
//  - the trail's tracks, the parked buggy's own pair curving in to where it
//    stands, and an older pair that leaves them;
//  - a small camp round the buggy (campProps.ts);
//  - smoke-stick gates, one ahead and one already passed, with their smoke;
//  - cairns, flags and broken bushes;
//  - the landscape's own things: boulders, scrub, pools, logs, tufts.
//
// The buggy itself is parked by the game (main.ts syncParkedCar). It is turned
// here: the menu camera circles it, so each scene parks it three-quarter on to
// wherever the camera is when the scene is built.
//
// Everything made for a scene is let go again when the backdrop throws it away
// (root.userData.onDispose); the shared materials and the mark geometries stay.
//
// A new trail landscape needs one entry in TRAIL_MENU_SCENES and one in DRESS.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD_LIFT, onGround } from '../ground';
import { knock } from '../knock';
import type { SceneDresser, SceneLand, SceneSpec } from '../menuScene';
import { retroMaterial } from '../retro';
import { colorGeo, crossCard, instanced, rockGeometry } from '../stageMesh';
import type { Inst } from '../stageMesh';
import * as T from '../textures';
import { TRAIL_BIOMES } from './biomes';
import { CAMP, campGeometry, campPoint } from './campProps';
import { buildBrokenBushes, buildCairns, buildFlags, buildGateSticks } from './marks';
import { buggyKit } from './mode';
import { SmokeField } from './smoke';
import { tyreTrackGeometry, tyreTrackMaterial, tyreTrackMesh } from './tyreTracks';

export const TRAIL_MENU_SCENES: SceneSpec[] = [
  { name: 'DESERT TRAIL', biome: 'desert', season: 'summer', turn: 0.35, shape: 's', dip: 2, seed: 101, offRoad: { half: 2.1, wear: 0.7, soil: 0xdcb890 } },
  { name: 'MOORLAND TRAIL', biome: 'moor', season: 'summer', turn: -0.45, shape: 'u', dip: 5, seed: 113, offRoad: { half: 1.5, wear: 0.75, soil: 0x6a5238 } },
  { name: 'ALPINE TRAIL', biome: 'alpine', season: 'summer', turn: 0.5, shape: 's', dip: -9, seed: 127, offRoad: { half: 1.5, wear: 0.95, soil: 0xb09a7c } },
  { name: 'JUNGLE TRAIL', biome: 'jungle', season: 'summer', turn: -0.4, shape: 'u', dip: 4, seed: 139, offRoad: { half: 1.7, wear: 0.9, soil: 0x8a4a28 } },
];

/** Where the gates stand along the trail (m ahead of the buggy) and half their width. */
const GATES = [
  { z: 12.5, half: 3.3, warn: false },
  { z: -24, half: 3.6, warn: false },
  { z: 52, half: 4, warn: true },
];

/** How dark the tracks print: dark ground shows them stronger than sand. */
const PRINT: Record<string, number> = { desert: 0.9, moor: 0.6, alpine: 0.65, jungle: 0.55 };

/** Smoke of the menu scenes (animated by `menuSmokeUpdate`). */
let smoke: SmokeField | null = null;
let trackMat: THREE.ShaderMaterial | null = null;

/** The menu camera's bearing from the buggy, as last seen (it starts at this one). */
let bearing = 0.95;
/** The buggy shows its right front corner: this much nose-right of the camera (rad). */
const THREE_QUARTER = 0.75;

function seeCamera(camera: THREE.Vector3): void {
  // (Before the first frame is drawn the camera still sits at the middle.)
  if (camera.x || camera.z) bearing = Math.atan2(camera.x, camera.z);
}

/** Keeps the menu scene's smoke moving. */
export function menuSmokeUpdate(camera: THREE.Vector3, dt: number): void {
  seeCamera(camera);
  smoke?.update(camera, dt);
}

/** What one scene's dressing works with. */
interface Ctx {
  group: THREE.Group;
  land: SceneLand;
  half: number;
  rnd: () => number;
  quality: number;
  seed: number;
  grassColor: number;
  rockColor: number;
  owned: THREE.Texture[];
  /** Geometries and materials made for this scene alone. */
  mine: Set<{ dispose(): void }>;
  /** Where the camp's things stand, `[x, z, room]`: nothing else goes there. */
  camp: [number, number, number][];
}

/** Whether something `r` metres round at this point would be in the camp's way. */
function inCamp(c: Ctx, x: number, z: number, r: number): boolean {
  return c.camp.some(([cx, cz, room]) => Math.hypot(x - cx, z - cz) < room + r);
}

/** The same for a place given as `z` along the trail and `off` beside it. */
const clear = (c: Ctx, z: number, off: number, r: number) => !inCamp(c, c.land.road.x(z) + off, z, r);

function keep<M extends { dispose(): void }>(c: Ctx, x: M): M {
  c.mine.add(x);
  return x;
}

/** A point `off` metres to the side of the trail at `z`, on the ground. */
function beside(c: Ctx, z: number, off: number): { x: number; y: number; z: number } {
  const x = c.land.road.x(z) + off;
  return { x, y: c.land.height(x, z), z };
}

const either = (c: Ctx) => (c.rnd() < 0.5 ? -1 : 1);

/**
 * `n` places scattered beside the trail: z within `along` of the buggy,
 * between `near` and `far` from the worn strip's edge (bunched near it).
 */
function scatter(c: Ctx, n: number, along: number, near: number, far: number, size: () => number, sink = 0): Inst[] {
  const out: Inst[] = [];
  const count = Math.round(n * c.quality);
  for (let k = 0; k < count * 3 && out.length < count; k++) {
    const z = (c.rnd() * 2 - 1) * along;
    const p = beside(c, z, either(c) * (c.half + near + Math.pow(c.rnd(), 1.4) * (far - near)));
    const s = size();
    // Nothing big where the camera circles (a tall screen's goes out to 25 m).
    const r = Math.hypot(p.x, p.z);
    if (r < 3.5 || (s > 1 && r < 27) || inCamp(c, p.x, p.z, s * 0.8)) continue;
    out.push({ x: p.x, y: p.y - sink * s, z: p.z, rot: c.rnd() * Math.PI * 2, s, bright: 0.8 + c.rnd() * 0.35 });
  }
  return out;
}

/** Boulders and loose stones. `s` 1 is about 2.5 m across. */
function rocks(c: Ctx, color: number, lists: Inst[][]): void {
  const list = lists.flat();
  if (!list.length) return;
  const tex = T.rockTexture(10);
  c.owned.push(tex);
  instanced(c.group, keep(c, rockGeometry(c.seed, color)), keep(c, retroMaterial({ map: tex, texGain: 1.6 })), list, 4000);
}

/** Tufts of grass or heather, crossed cards. */
function tufts(c: Ctx, color: number, list: Inst[], flowers?: number[]): void {
  if (!list.length) return;
  const tex = T.tuftCard(c.seed + 3, color, !!flowers, flowers);
  c.owned.push(tex);
  const mat = keep(c, retroMaterial({ map: tex, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1.4 }));
  instanced(c.group, keep(c, crossCard(0.8, 0.5, 2)), mat, list, 4000);
}

/** The strip left standing between a two-track's ruts (clear of the buggy). */
function middleStrip(c: Ctx, n: number): Inst[] {
  const out: Inst[] = [];
  for (let k = 0; k < n * c.quality; k++) {
    const z = (c.rnd() * 2 - 1) * 55;
    if (Math.abs(z) < 3.2) continue;
    const p = beside(c, z, (c.rnd() - 0.5) * 0.55 + trackWander(z));
    out.push({ ...p, y: p.y - 0.04, rot: c.rnd() * 3.14, s: 0.35 + c.rnd() * 0.35, sy: 0.7, bright: 0.65 + c.rnd() * 0.3 });
  }
  return out;
}

/** Shallow puddles in an irregular outline, `[z, off, radius]` each. */
function pools(c: Ctx, color: number, at: [number, number, number][]): void {
  const parts = at.filter(([z, off, r]) => clear(c, z, off, r)).map(([z, off, r]) => {
    const g = new THREE.CircleGeometry(1, 11).rotateX(-Math.PI / 2);
    const p = g.getAttribute('position');
    const wobble = Array.from({ length: 11 }, () => 0.65 + c.rnd() * 0.5);
    // (Vertex 0 is the middle; the last repeats the first of the rim.)
    for (let i = 1; i < p.count; i++) p.setXYZ(i, p.getX(i) * wobble[(i - 1) % 11], 0, p.getZ(i) * wobble[(i - 1) % 11]);
    const at = beside(c, z, off);
    return colorGeo(g.scale(r * 0.75, 1, r).rotateY(c.land.road.heading(z)), color).translate(at.x, at.y + 0.012, at.z);
  });
  if (!parts.length) return;
  const geo = mergeGeometries(parts);
  if (!geo) return;
  const mesh = new THREE.Mesh(keep(c, geo), keep(c, onGround(retroMaterial({ reflect: 0.22, spec: 0.35, gloss: 40 }), 2)));
  c.group.add(mesh);
}

/** Fallen trunks beside the trail, `[z, off, turn, length]` each. */
function logs(c: Ctx, at: [number, number, number, number][]): void {
  const parts = at.filter(([z, off, , len]) => clear(c, z, off, len / 2)).map(([z, off, turn, len]) => {
    const p = beside(c, z, off);
    const r = 0.24 + c.rnd() * 0.1;
    const trunk = colorGeo(new THREE.CylinderGeometry(r * 0.85, r, len, 7, 1, true).rotateZ(Math.PI / 2), 0x5a4432);
    const ends = [-1, 1].map((k) => colorGeo(new THREE.CircleGeometry(k < 0 ? r : r * 0.85, 7).rotateY((k * Math.PI) / 2).translate((k * len) / 2, 0, 0), 0xb89468));
    const moss = colorGeo(new THREE.BoxGeometry(len * 0.45, 0.06, r * 1.1).translate(len * 0.1, r * 0.93, 0), 0x4a6a2a);
    return mergeGeometries([trunk, ...ends, moss])!.rotateY(turn).translate(p.x, p.y + r * 0.8, p.z);
  });
  if (!parts.length) return;
  const geo = mergeGeometries(parts);
  if (geo) c.group.add(new THREE.Mesh(keep(c, geo), keep(c, retroMaterial())));
}

/** Cairns at `[z, off, size]`. */
function cairns(c: Ctx, at: [number, number, number][]): void {
  buildCairns(
    c.group,
    at.filter(([z, off]) => clear(c, z, off, 0.6)).map(([z, off, s]) => ({ ...beside(c, z, off), rot: c.rnd() * Math.PI * 2, s })),
  );
}

/** Route flags at `[z, off]`, their pennants flying across the trail. */
function flags(c: Ctx, color: number, at: [number, number][]): void {
  buildFlags(
    c.group,
    at.filter(([z, off]) => clear(c, z, off, 0.3)).map(([z, off]) => ({ ...beside(c, z, off), rot: c.land.road.heading(z) + (off > 0 ? Math.PI : 0), s: 1.1 })),
    color,
  );
}

/** Bushes something drove through, lying the way the cars went. */
function broken(c: Ctx, at: [number, number, number][]): void {
  buildBrokenBushes(
    c.group,
    at.filter(([z, off]) => clear(c, z, off, 0.9)).map(([z, off, s]) => ({ ...beside(c, z, off), rot: c.land.road.heading(z) + (c.rnd() - 0.5) * 0.6, s })),
  );
}

/**
 * The buggy's own tracks: off the trail behind it and round into the way it is
 * parked, ending under its front wheels.
 */
function arrival(land: SceneLand, yaw: number): { x: number; z: number }[] {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  // Come along the trail from whichever end is behind the buggy.
  const h0 = land.road.heading(0);
  const way = fx * Math.sin(h0) + fz * Math.cos(h0) < 0 ? -1 : 1;
  const z0 = -way * 17;
  const h = land.road.heading(z0);
  const x0 = land.road.x(z0) + trackWander(z0);
  const p = [
    [x0, z0],
    [x0 + way * Math.sin(h) * 8, z0 + way * Math.cos(h) * 8],
    [-fx * 7, -fz * 7],
    [fx * 1.4, fz * 1.4],
  ];
  return Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
    return { x: w.reduce((a, k, j) => a + k * p[j][0], 0), z: w.reduce((a, k, j) => a + k * p[j][1], 0) };
  });
}

/**
 * The camp, as one mesh. Drawing it also turns the parked buggy to `yaw` (the
 * game parks it facing along z, and may swap the model while a scene is up).
 * Returns what turns the buggy back, for runs.
 */
function pitchCamp(c: Ctx, biome: string, yaw: number): () => void {
  let turned: THREE.Object3D | null = null;
  const geo = campGeometry(biome, yaw, (x, z) => c.land.height(x, z));
  if (geo) {
    const mesh = new THREE.Mesh(keep(c, geo), keep(c, retroMaterial()));
    // Always drawn, and before the car.
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    mesh.onBeforeRender = (_renderer, scene, camera) => {
      seeCamera(camera.position);
      const car = buggyKit().model.root;
      // (Not while the rally car is parked and this scene is fading out.)
      if (car.parent !== scene || car.rotation.y === yaw) return;
      car.rotation.y = yaw;
      car.updateMatrixWorld(true);
      turned = car;
    };
    c.group.add(mesh);
  }
  return () => {
    if (turned) turned.rotation.y = 0;
  };
}

/** Each landscape's own dressing. `warn` is its warning colour (flags). */
const DRESS: Record<string, (c: Ctx, warn: number) => void> = {
  desert(c, warn) {
    const h = c.half;
    flags(c, warn, [[6, -h - 1.6], [24, h + 2.2], [38, -h - 2.6], [-12, h + 1.8], [-40, -h - 2]]);
    cairns(c, [[-6, -h - 2.2, 0.9], [19, -h - 1.4, 1.1]]);
    broken(c, [[3, h + 1.6, 1.1], [10, -h - 2.4, 0.9], [-9, -h - 1.3, 1], [17, h + 0.9, 1.2], [31, -h - 0.8, 1]]);
    rocks(c, c.rockColor, [
      // Pebbles, then low boulders, then stacks further out.
      scatter(c, 170, 55, 0.3, 14, () => 0.06 + c.rnd() * 0.12, 0.3),
      scatter(c, 28, 45, 2.5, 22, () => 0.25 + c.rnd() * 0.5, 0.4),
      scatter(c, 14, 120, 18, 70, () => 1.6 + c.rnd() * 2.6, 0.45),
    ]);
    tufts(c, 0xb89a58, scatter(c, 100, 45, 0.5, 15, () => 0.5 + c.rnd() * 0.7, 0.05));
  },
  moor(c, warn) {
    const h = c.half;
    cairns(c, [[5.5, -h - 1.3, 1.25], [-11, h + 1.7, 1], [26, h + 1.2, 0.9], [41, -h - 1.4, 1.1]]);
    flags(c, warn, [[20, -h - 1.8], [-33, -h - 1.6]]);
    broken(c, [[8, h + 0.9, 0.8], [-15, -h - 0.9, 0.9]]);
    // Peat pools beside the trail, one across a rut.
    pools(c, 0x26333a, [[3, h + 3.4, 2.1], [-7, -h - 3, 1.7], [18, -h - 3.8, 2.6], [8.5, 0.85, 0.8], [-18, h + 2.8, 2]]);
    rocks(c, c.rockColor, [
      scatter(c, 70, 50, 0.6, 14, () => 0.08 + c.rnd() * 0.16, 0.3),
      scatter(c, 18, 55, 4, 26, () => 0.35 + c.rnd() * 0.55, 0.4),
      scatter(c, 8, 110, 20, 60, () => 1.1 + c.rnd() * 1.5, 0.45),
    ]);
    tufts(c, c.grassColor, middleStrip(c, 130));
    // Heather in flower.
    tufts(c, 0x6a5a40, scatter(c, 260, 40, 0.4, 13, () => 0.6 + c.rnd() * 0.6, 0.05), [0x9a4a9a, 0xb06ab0, 0x7a3a7a]);
  },
  alpine(c, warn) {
    const h = c.half;
    cairns(c, [[4.5, h + 1.2, 1.3], [-8, -h - 1.4, 1.1], [18, -h - 1.1, 1], [30, h + 1.3, 1.2], [-34, h + 1.2, 1]]);
    flags(c, warn, [[44, -h - 1.2], [-15, h + 1.5]]);
    rocks(c, 0x8c8a8e, [
      // Scree up to the very edge of the lane, and boulders to thread between.
      scatter(c, 320, 45, 0.1, 10, () => 0.05 + c.rnd() * 0.16, 0.25),
      scatter(c, 46, 45, 1.2, 16, () => 0.25 + c.rnd() * 0.6, 0.35),
      scatter(c, 30, 110, 12, 55, () => 1.3 + c.rnd() * 2.8, 0.35),
      // A few stones on the lane itself.
      [[7.5, -0.15], [15, 1.1], [-6.5, 0.2], [23, -0.9]].map(([z, off]) => ({ ...beside(c, z, off), rot: c.rnd() * 6.28, s: 0.1 + c.rnd() * 0.07, sy: 0.8, bright: 1 })),
    ]);
    tufts(c, c.grassColor, middleStrip(c, 70));
    tufts(c, c.grassColor, scatter(c, 120, 38, 0.5, 12, () => 0.5 + c.rnd() * 0.5, 0.05), [0xf2f2f2, 0xf2d23a]);
  },
  jungle(c, warn) {
    const h = c.half;
    broken(c, [[4, h + 0.8, 1.3], [8, -h - 0.9, 1.1], [-5, -h - 0.8, 1.2], [-12, h + 1, 1.4], [17, h + 0.7, 1.2], [23, -h - 1, 1.3]]);
    flags(c, warn, [[6.5, h + 1.5], [30, -h - 1.3], [-31, h + 1.4]]);
    cairns(c, [[-7.5, h + 1.9, 0.9]]);
    // Mud water standing in the ruts and beside them.
    pools(c, 0x5a4630, [[6.5, 0.85, 1.1], [10.5, -0.9, 0.8], [-8, -0.85, 1.3], [20, 0.5, 1.5], [1, h + 2.4, 1.4]]);
    logs(c, [[7, -h - 3.1, 1.2, 4.5], [-10, h + 3.4, -0.9, 3.8], [21, h + 2.6, 1.75, 5]]);
    rocks(c, c.rockColor, [scatter(c, 40, 45, 0.5, 12, () => 0.08 + c.rnd() * 0.2, 0.35), scatter(c, 8, 60, 6, 30, () => 0.5 + c.rnd() * 0.6, 0.45)]);
    tufts(c, c.grassColor, middleStrip(c, 100));
    // Ferns crowding the lane.
    tufts(c, 0x3a8a2a, scatter(c, 420, 40, 0.3, 11, () => 0.8 + c.rnd() * 1, 0.08));
  },
};

/** Sideways drift of the tracks: nothing where the buggy stands in them. */
function trackWander(z: number): number {
  return 0.35 * Math.sin(z / 19);
}

export const trailSceneDresser: SceneDresser = ({ spec, biome, land, root, owned, rnd, quality }) => {
  const tb = TRAIL_BIOMES.find((b) => b.base === spec.biome) ?? TRAIL_BIOMES[0];
  const group = new THREE.Group();
  root.add(group);
  const yaw = bearing + THREE_QUARTER;
  const c: Ctx = {
    group,
    land,
    half: spec.offRoad?.half ?? 2,
    rnd,
    quality,
    seed: spec.seed,
    grassColor: biome.grassColor,
    rockColor: biome.rockColor,
    owned,
    mine: new Set(),
    camp: (Object.keys(CAMP) as (keyof typeof CAMP)[]).map((name) => [...campPoint(name, yaw), CAMP[name].r]),
  };

  // Earlier cars' tracks. (The strips lie a road's lift above what they are
  // given, and here there is no road: give them the ground less that.)
  trackMat ??= tyreTrackMaterial();
  const under = (x: number, z: number) => land.height(x, z) - ROAD_LIFT;
  const track = (from: number, to: number, off: (z: number) => number, opts: Parameters<typeof tyreTrackGeometry>[2]) => {
    const line: { x: number; z: number }[] = [];
    for (let z = from; z <= to; z += 2) line.push({ x: land.road.x(z) + off(z), z });
    const g = tyreTrackGeometry(line, under, opts);
    if (g) group.add(tyreTrackMesh(keep(c, g), trackMat!));
  };
  const strength = PRINT[spec.biome] ?? 0.7;
  track(-90, 90, trackWander, { seed: spec.seed, strength, gaps: 0.08, fadeStart: 20, fadeEnd: 20 });
  // An older pair that wanders out of the gate: not the way to go.
  const stray = (z: number) => trackWander(z) - Math.min(5, Math.max(0, z - 4) ** 2 / 55);
  track(-30, 34, stray, { seed: spec.seed + 7, strength: strength * 0.7, gaps: 0.2 });
  const own = tyreTrackGeometry(arrival(land, yaw), under, { seed: spec.seed + 13, strength, gauge: 1.9, step: 1, wander: 0.04, gaps: 0, fadeStart: 6, fadeEnd: 0.8 });
  if (own) group.add(tyreTrackMesh(keep(c, own), trackMat));

  // Smoke gates.
  const sticks = GATES.flatMap((g) => {
    const h = land.road.heading(g.z);
    const road = { xs: [land.road.x(g.z)], zs: [g.z], dxs: [Math.sin(h)], dzs: [Math.cos(h)] };
    return buildGateSticks(group, [{ index: 0, half: g.half, warn: g.warn }], road, (x, z) => land.height(x, z), tb.smoke);
  });
  smoke ??= new SmokeField();
  smoke.build(group, sticks);

  (DRESS[spec.biome] ?? DRESS.desert)(c, tb.smoke[2]);

  const strikeCamp = pitchCamp(c, spec.biome, yaw);

  root.userData.onDispose = () => {
    strikeCamp();
    knock.forget(group);
    root.remove(group);
    // Frees the instance buffers, and takes the columns out of the smoke field.
    group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
    for (const x of c.mine) x.dispose();
  };
};

/** For checks from the console: how many smoke meshes the menu holds. */
export function menuSmokeCount(): number {
  return smoke ? (smoke as unknown as { columns: Map<unknown, unknown> }).columns.size : 0;
}
