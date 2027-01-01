// Turns Stage data into the world: blended-texture terrain (with a far,
// low-detail ring of mountains), lakes, the road ribbon, forests of
// alpha-cut tree cards, grass and flowers that sway, rocks, rally dressing
// (chevrons, bales, spectators behind tape), gantries and the sky dome.

import { passLamp } from './passLights';
import { FineMesh, pavingAt, type FineCell } from './stonePaving';
import { addCut, type CutCell } from './worksCut';
import { hasLines, RoadLines, type LineRow } from './roadLines';
import { addVistas } from './vistaMesh';
import { addEnds } from './endsMesh';
import * as THREE from 'three';
import { addWarnings } from './warnSigns';
import { addCity } from './cityMesh';
import type { DeckLayer, RoadWalls } from './expressway';
import { addSites } from './siteScene';
import { siteDirt } from './sitePaving';
import { addPits, groundTint, pitLook, waterSheet } from './sitePitMesh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD_HALF, ROCKINESS, SHRUB_SOFT, Stage } from './stage';
import { cacti } from './trail/cactus';
import { LOOSE_BRAKE, addWearRuts, wearRutMaterial } from './wearRuts';
import type { Bridge, Obstacle, Prop } from './stage';
import type { River } from './river';
import { knock } from './knock';
import { people as aside } from './peopleAside';
import { drawInstances, type InstanceRef } from './peopleDraw';
import type { Part } from './knock';
import { forestEdgeAt } from './scenery';
import type { Biome } from './biomes';
import { retroMaterial, skyMaterial } from './retro';
import { clamp, fbm, mulberry32, smoothstep } from './noise';
import * as T from './textures';
import { BLOCK, Drape, ROAD_LIFT, RUT, blockStep, blockTriangles, onGround, sampleGrid, strip, vergeSection } from './ground';
import type { DV } from './ground';
import { SEA_LEVEL } from './coast';
import { fleet, lighthouse, parasol, surfGeometry, surfMaterial } from './coastMesh';
import { DECK_LOOK, ROAD_LOOK, landmarkClear, sealed } from './features';
import { inStreet, pavedBoxes, pavedSide, pavedTown } from './kerbRuns';
import { addStacks, blockGeometry, tireGeometry } from './cornerStacks';
import { addArches, addFords, addTunnels, fordBlocks } from './featureMesh';
import { addLandmarks } from './landmarkMesh';
import { addDecor } from './asianMesh';
import { GB, addBridge, addBuilding, addPuddle, addRail, footing, paletteFor } from './structures';
import { surfaceAtlas } from './atlas';
import { japanSnow, mapleCards, roadSide, sakuraCards, sakuraShape, setTreeRoad, snowBamboo, snowBushes, sugiCards, willowShape, type SakuraKind } from './nipponTrees';
import { alongCreek, noGrowth } from './nipponStream';
import { settings } from './settings';
import { mudGeometry, mudMaterial, mudMesh } from './mudMesh';
import { buildJungleKit, footMatrices, jungleAsCards, type JungleKit } from './jungleTree';

const CHUNK = 96; // cells per terrain chunk side (a multiple of BLOCK): big, as each chunk is a draw call
const CELL = 2.5;
const FAR_CELL = 25;
/** Trees and bushes are drawn in groups this big (m). */
const TREE_CELL = 400;

interface TerrainChunk {
  /** Centre of the chunk. */
  x: number;
  z: number;
  /** Builds the chunk in steps, so one can be spread over several frames. */
  build: () => Generator<void, THREE.Group, void>;
}

/** A chunk centred this close to the car (m) is built at once if it is still missing. */
const MUST_BUILD = 320;
/** Ground is streamed at least this far out (m), so chunks have time to be built before they are needed. */
const MIN_STREAM = 480;
/** Built this much before it is shown (m; less than any slack below): the fine ground of a stone street takes a phone seconds. */
const AHEAD = 100;

/**
 * The detailed stage ground, streamed: chunks are built as the car comes
 * within reach and let go once it is well past, so a long stage costs no more
 * memory than the stretch in view.
 */
export class TerrainStream {
  private live = new Map<number, THREE.Group>();
  /** Built, and not in reach yet. */
  private waiting = new Set<number>();
  /** The chunk being built, a few steps each frame. */
  private job: { k: number; steps: Generator<void, THREE.Group, void> } | null = null;

  constructor(
    private readonly root: THREE.Group,
    private readonly chunks: TerrainChunk[],
    private readonly radius: number,
    /** Chunks are let go this far beyond the radius. */
    private readonly slack = 250,
  ) {}

  /** Pieces along the whole stage, each hidden while it lies farther off than `far` (they are drawn call by call). */
  private pieces: { mesh: THREE.Mesh; x: number; z: number; far: number }[] = [];
  private seenFrom = [NaN, NaN];

  /** V1: trees, bushes, road and verge under `root` are drawn only out to the solid haze, where the ground ends too,
   *  and small ones only while they are more than half a dot of the picture. */
  hideFar(root: THREE.Object3D, haze: number): void {
    for (const o of root.children) {
      const mesh = o as THREE.InstancedMesh;
      const strip = mesh.isMesh && mesh.material instanceof THREE.ShaderMaterial && ('ROAD_EDGE' in mesh.material.defines || 'TERRAIN' in mesh.material.defines);
      if (!mesh.isInstancedMesh && !strip) continue;
      const ball = mesh.isInstancedMesh ? mesh.boundingSphere : mesh.geometry.boundingSphere;
      if (!ball || ball.radius > 600) continue;
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      const size = mesh.isInstancedMesh && !mesh.geometry.attributes.aCard ? mesh.geometry.boundingSphere!.radius : Infinity;
      this.pieces.push({ mesh, x: ball.center.x, z: ball.center.z, far: Math.min(haze, Math.max(700, size * 1100)) + ball.radius });
    }
  }

  private hide(x: number, z: number): void {
    if (Math.hypot(x - this.seenFrom[0], z - this.seenFrom[1]) < 8) return;
    this.seenFrom = [x, z];
    for (const p of this.pieces) p.mesh.visible = (p.x - x) ** 2 + (p.z - z) ** 2 < p.far ** 2;
  }

  /** Everything in reach of (x, z), at once (before the start). */
  prime(x: number, z: number): void {
    this.update(x, z, Infinity);
  }

  /** Drops chunks well out of reach and spends about `ms` on the nearest coming into it. */
  update(x: number, z: number, ms = 2): void {
    if (this.pieces.length) this.hide(x, z);
    const r2 = this.radius ** 2;
    const drop2 = (this.radius + this.slack) ** 2;
    const must2 = Math.min(MUST_BUILD, this.radius) ** 2;
    const d2 = (c: TerrainChunk) => (c.x - x) ** 2 + (c.z - z) ** 2;
    for (const [k, g] of this.live) {
      if (d2(this.chunks[k]) < drop2) continue;
      this.root.remove(g);
      g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      this.live.delete(k);
      this.waiting.delete(k);
    }
    if (this.job && d2(this.chunks[this.job.k]) >= drop2) this.job = null;
    // Right around the car (after a restart or a reset far along) nothing may wait.
    for (let k = 0; k < this.chunks.length; k++) {
      if (this.live.has(k) || d2(this.chunks[k]) > must2) continue;
      if (this.job?.k !== k) this.finish(k, this.chunks[k].build());
      else {
        this.finish(k, this.job.steps);
        this.job = null;
      }
    }
    for (const k of this.waiting) {
      if (d2(this.chunks[k]) >= r2) continue;
      this.waiting.delete(k);
      this.root.add(this.live.get(k)!);
    }
    // (Not before the start: nothing more to wait for there.)
    const from2 = ms === Infinity ? r2 : (this.radius + AHEAD) ** 2;
    const start = performance.now();
    for (;;) {
      if (!this.job) {
        let best = -1;
        let bd = from2;
        for (let k = 0; k < this.chunks.length; k++) {
          if (this.live.has(k)) continue;
          const d = d2(this.chunks[k]);
          if (d < bd) {
            bd = d;
            best = k;
          }
        }
        if (best < 0) return;
        this.job = { k: best, steps: this.chunks[best].build() };
      }
      const step = this.job.steps.next();
      if (step.done) {
        this.add(this.job.k, step.value, d2(this.chunks[this.job.k]) < r2);
        this.job = null;
      }
      // More time for one that is getting close.
      const near = this.job ? d2(this.chunks[this.job.k]) : Infinity;
      const more = near < (MUST_BUILD + 40) ** 2 ? 7 : near < (MUST_BUILD + 110) ** 2 ? 4 : near < r2 ? 2 : 1;
      if (performance.now() - start >= ms * more) return;
    }
  }

  /** Runs the rest of a chunk's steps now. */
  private finish(k: number, steps: Generator<void, THREE.Group, void>): void {
    let step = steps.next();
    while (!step.done) step = steps.next();
    this.add(k, step.value);
  }

  private add(k: number, g: THREE.Group, show = true): void {
    this.live.set(k, g);
    if (show) this.root.add(g);
    else this.waiting.add(k);
  }

  /** Chunks built now / chunks with ground in them. */
  get stats(): { live: number; total: number } {
    return { live: this.live.size, total: this.chunks.length };
  }
}

/** Trees (ULTRA LOW) are kept only this close to the road (m). */
const TREE_REACH = 75;

/**
 * Distance to the road on a coarse grid of terrain blocks (BLOCK cells each).
 * The stage's own distance field stops 42 m out; this one covers the stage.
 */
function roadDistance(stage: Stage): { d: Float32Array; at(x: number, z: number): number } {
  const bnx = Math.ceil((stage.nx - 1) / BLOCK);
  const bnz = Math.ceil((stage.nz - 1) / BLOCK);
  const d = new Float32Array(bnx * bnz).fill(1e9);
  for (let j = 0; j < stage.nz; j++)
    for (let i = 0; i < stage.nx; i++) {
      const v = stage.dist[j * stage.nx + i];
      if (v > 1e8) continue;
      const k = Math.min(bnz - 1, Math.floor(j / BLOCK)) * bnx + Math.min(bnx - 1, Math.floor(i / BLOCK));
      if (v < d[k]) d[k] = v;
    }
  // (Under the raised road too: it is not in the ground's own distances.)
  for (const up of stage.decks?.parts ?? [])
    for (let i = up.a; i <= up.b; i += 5) d[Math.floor((stage.zs[i] - stage.oz) / CELL / BLOCK) * bnx + Math.floor((stage.xs[i] - stage.ox) / CELL / BLOCK)] = 0;
  // Two-pass chamfer: each block is at most a step (or a diagonal) further than its neighbour.
  const s = BLOCK * CELL;
  const s2 = s * Math.SQRT2;
  for (let j = 0; j < bnz; j++)
    for (let i = 0; i < bnx; i++) {
      const k = j * bnx + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + s);
      if (j > 0) {
        v = Math.min(v, d[k - bnx] + s);
        if (i > 0) v = Math.min(v, d[k - bnx - 1] + s2);
        if (i < bnx - 1) v = Math.min(v, d[k - bnx + 1] + s2);
      }
      d[k] = v;
    }
  for (let j = bnz - 1; j >= 0; j--)
    for (let i = bnx - 1; i >= 0; i--) {
      const k = j * bnx + i;
      let v = d[k];
      if (i < bnx - 1) v = Math.min(v, d[k + 1] + s);
      if (j < bnz - 1) {
        v = Math.min(v, d[k + bnx] + s);
        if (i < bnx - 1) v = Math.min(v, d[k + bnx + 1] + s2);
        if (i > 0) v = Math.min(v, d[k + bnx - 1] + s2);
      }
      d[k] = v;
    }
  return {
    d,
    at(x: number, z: number): number {
      const i = Math.floor((x - stage.ox) / s);
      const j = Math.floor((z - stage.oz) / s);
      if (i < 0 || j < 0 || i >= bnx || j >= bnz) return 1e9;
      return d[j * bnx + i];
    },
  };
}

/**
 * Lets go of the CPU copy of a geometry once it is on the graphics card: the
 * terrain never changes and nothing reads it back, so this only saves memory.
 * (Only for geometry made for this one mesh, never shared or cached.)
 */
function releaseAfterUpload(geo: THREE.BufferGeometry): void {
  const drop = function (this: THREE.BufferAttribute) {
    (this as { array: unknown }).array = null;
  };
  if (!geo.boundingBox) geo.computeBoundingBox(); // (For src/hidden.ts.)
  for (const a of Object.values(geo.attributes)) (a as THREE.BufferAttribute).onUpload(drop);
  geo.index?.onUpload(drop);
}

export function colorGeo(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

/** Crossed vertical cards; normals lean away from the trunk for rounded shading. */
export function crossCard(w: number, h: number, planes = 3): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = new THREE.Vector3();
  for (let k = 0; k < planes; k++) {
    const a = (k * Math.PI) / planes;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const base = pos.length / 3;
    for (const [s, v] of [
      [-1, 0],
      [1, 0],
      [-1, 1],
      [1, 1],
    ]) {
      pos.push((cx * s * w) / 2, v * h, (cz * s * w) / 2);
      n.set(cx * s * 0.9, v * 0.9 - 0.2, cz * s * 0.9).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push((s + 1) / 2, v);
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return colorGeo(g, 0xffffff);
}

export interface Inst {
  x: number;
  y: number;
  z: number;
  rot: number;
  s: number;
  sy?: number;
  tint?: THREE.Color;
  bright?: number;
}

/** Instanced meshes split into spatial cells so they can be frustum-culled. */
export function instanced(root: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, list: Inst[], cell = 160): Part[] {
  const groups = new Map<number, number[]>();
  list.forEach((it, i) => {
    const k = (Math.floor(it.x / cell) + 500) * 1000 + Math.floor(it.z / cell) + 500;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(i);
  });
  // Where each item of `list` was drawn.
  const refs: Part[] = new Array(list.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  for (const g of groups.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, g.length);
    g.forEach((li, i) => {
      const it = list[li];
      refs[li] = { mesh, index: i };
      q.setFromAxisAngle(up, it.rot);
      s.set(it.s, it.s * (it.sy ?? 1), it.s);
      p.set(it.x, it.y, it.z);
      mesh.setMatrixAt(i, m4.compose(p, q, s));
      if (it.tint) mesh.setColorAt(i, it.tint);
      else mesh.setColorAt(i, c.setScalar(it.bright ?? 1));
    });
    mesh.computeBoundingSphere();
    root.add(mesh);
  }
  return refs;
}

/** Places `geo` at each transform and merges into one geometry. */
export function placeMerged(geo: THREE.BufferGeometry, xs: { x: number; y: number; z: number; rot: number; s?: number }[]): THREE.BufferGeometry | null {
  if (!xs.length) return null;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const parts = xs.map((t) => {
    q.setFromAxisAngle(up, t.rot);
    return geo.clone().applyMatrix4(m4.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3().setScalar(t.s ?? 1)));
  });
  return mergeGeometries(parts);
}

export type Species = 'pine' | 'leafy' | 'birch' | 'cactus' | 'shrub' | 'palm' | 'cypress' | 'jungle' | 'bamboo' | 'sakura' | 'sugi';

/** A tree drawn from the shared card texture: which card, and how it sways. */
export interface CardInst extends Inst {
  card: [number, number, number, number];
  w: number;
  h: number;
  wind: number;
  /** A garden tree: a sakura that keeps the field shape and is not turned to the road. */
  free?: boolean;
  /** A willow (nipponTrees.ts `willowShape`), bare branches with or without snow on them. */
  willow?: { snow: boolean; road: boolean; bare: boolean };
}

/** Keeps each sakura shape's instances apart from the cards and each other. */
const SAKURA_KEY: Record<SakuraKind, number> = { arch: 1e9, field: 2e9, far: 3e9 };

/** A three-plane cross card one metre wide and high, for the card shader to size. */
let unitCard: THREE.BufferGeometry | null = null;

/**
 * Trees of every kind in one draw call per cell: each instance carries its
 * card's place in the shared texture, its size and its sway.
 */
export function instancedCards(root: THREE.Object3D, mat: THREE.Material, list: CardInst[], cell: number, byRoad = true): THREE.InstancedMesh[] {
  unitCard ??= crossCard(1, 1, 3);
  const groups = new Map<number, number[]>();
  // Japan's sakura have a shape of their own (nipponTrees.ts), and the one
  // beside the road is turned to reach over it: which shape, and how turned.
  const kinds: (SakuraKind | null)[] = [];
  const yaws: number[] = [];
  list.forEach((it, i) => {
    let k = (Math.floor(it.x / cell) + 500) * 1000 + Math.floor(it.z / cell) + 500;
    if (it.w === TREE_DIM.sakura[0] && it.h === TREE_DIM.sakura[1]) {
      // A garden tree (`free`) is always the field shape, so they all share one mesh per cell.
      const { kind, yaw } = byRoad && !it.free ? roadSide(it.x, it.y, it.z) : { kind: 'field' as const, yaw: null };
      kinds[i] = kind;
      if (yaw !== null) yaws[i] = yaw + (((it.rot * 7.13) % 1) - 0.5) * 0.45;
      // Coarser cells for these, so three shapes don't mean three times the draw calls.
      k = (Math.floor(it.x / (cell * 2)) + 500) * 1000 + Math.floor(it.z / (cell * 2)) + 500 + SAKURA_KEY[kind];
    }
    if (it.willow) k += it.willow.road ? 5e9 : 4e9;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(i);
  });
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  const out: THREE.InstancedMesh[] = [];
  for (const g of groups.values()) {
    const kind = kinds[g[0]] ?? null;
    const low = settings.graphics !== 'high';
    const willow = list[g[0]].willow;
    const geo = (willow ? willowShape(low, willow.snow, willow.road, willow.bare) : kind ? sakuraShape(kind, low) : unitCard).clone();
    const card = new Float32Array(g.length * 4);
    const dim = new Float32Array(g.length * 3);
    const mesh = new THREE.InstancedMesh(geo, mat, g.length);
    g.forEach((li, i) => {
      const it = list[li];
      q.setFromAxisAngle(up, yaws[li] ?? it.rot);
      // Every other sakura is mirrored across its reach: two trees from one.
      sc.set(it.s, it.s * (it.sy ?? 1), (kind || willow) && Math.abs(it.rot * 3.7) % 1 < 0.5 ? -it.s : it.s);
      p.set(it.x, it.y, it.z);
      mesh.setMatrixAt(i, m4.compose(p, q, sc));
      mesh.setColorAt(i, it.tint ?? c.setScalar(it.bright ?? 1));
      card.set(it.card, i * 4);
      dim[i * 3] = it.w;
      dim[i * 3 + 1] = it.h;
      dim[i * 3 + 2] = it.wind;
    });
    geo.setAttribute('aCard', new THREE.InstancedBufferAttribute(card, 4));
    geo.setAttribute('aDim', new THREE.InstancedBufferAttribute(dim, 3));
    // Bounds big enough for the tallest card (the unit card itself is 1 m).
    let top = 1;
    for (const li of g) top = Math.max(top, list[li].h * list[li].s * (list[li].sy ?? 1), list[li].w * list[li].s);
    if (kind) top *= 1.35; // the limbs reach past the card
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), top);
    mesh.computeBoundingSphere();
    root.add(mesh);
    // Which of `list` each instance draws (knock-down trees find theirs).
    mesh.userData.cards = g;
    out.push(mesh);
  }
  return out;
}

/** Jungle giants are real meshes: three shape variants, trunk and crown drawn instanced per cell. */
export function instancedJungle(root: THREE.Object3D, kit: JungleKit, list: Inst[], cell: number, ground: (x: number, z: number) => number): void {
  for (let v = 0; v < kit.trunks.length; v++) {
    const part = list.filter((_, i) => i % kit.trunks.length === v);
    if (!part.length) continue;
    instanced(root, kit.trunks[v], kit.trunkMat, part, cell);
    instanced(root, kit.crowns[v], kit.crownMat, part, cell);
    const lia = kit.lianas[v];
    if (lia) instanced(root, lia, kit.lianaMat, part, cell);
  }
  jungleFeet(root, kit, list, cell, ground);
}

/** The buttresses and roots under those trees, laid on the ground: one draw per cell. */
function jungleFeet(root: THREE.Object3D, kit: JungleKit, list: Inst[], cell: number, ground: (x: number, z: number) => number): void {
  const cells = new Map<number, { m: THREE.Matrix4[]; bright: number[] }>();
  const tree = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  list.forEach((it, i) => {
    const k = (Math.floor(it.x / cell) + 500) * 1000 + Math.floor(it.z / cell) + 500;
    let g = cells.get(k);
    if (!g) cells.set(k, (g = { m: [], bright: [] }));
    tree.compose(p.set(it.x, it.y, it.z), q.setFromAxisAngle(up, it.rot), s.set(it.s, it.s * (it.sy ?? 1), it.s));
    footMatrices(kit.footings[i % kit.footings.length], tree, ground, g.m);
    while (g.bright.length < g.m.length) g.bright.push(it.bright ?? 1);
  });
  const c = new THREE.Color();
  for (const g of cells.values()) {
    const mesh = new THREE.InstancedMesh(kit.foot, kit.trunkMat, g.m.length);
    g.m.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.setScalar(g.bright[i]));
    });
    mesh.computeBoundingSphere();
    root.add(mesh);
  }
}

/** Sway of each kind of tree in the wind. */
export const TREE_WIND: Record<Species, number> = { pine: 0.35, leafy: 0.35, birch: 0.35, cactus: 0, shrub: 0.35, palm: 0.55, cypress: 0.35, jungle: 0.35, bamboo: 0.6, sakura: 0.3, sugi: 0.25 };

/** Bamboo stays green through the year. */
export const BAMBOO = [0x6aa83a, 0x4a8a2a];

export const TREE_DIM: Record<Species, [number, number]> = {
  pine: [5.2, 9.8],
  leafy: [6.4, 8.6],
  birch: [4.6, 9.0],
  cactus: [2.6, 5.4],
  shrub: [2.6, 1.7],
  palm: [6.6, 9.4],
  cypress: [2.4, 11.5],
  jungle: [13, 19],
  bamboo: [7.5, 13],
  sakura: [9.6, 8.6],
  sugi: [3.6, 17],
};

/** Kinds of tree in the order their cards are packed. */
const CARD_ORDER: Species[] = ['pine', 'leafy', 'birch', 'cactus', 'palm', 'cypress', 'jungle', 'bamboo', 'shrub', 'sakura', 'sugi'];

/** The card pictures (variants) of one kind of tree, coloured for the biome. */
export function treeCardTextures(b: Biome, sp: Species): THREE.Texture[] {
  const cards: Record<Species, () => THREE.Texture[]> = {
    pine: () => [
      T.pineCard(b.seed + 1, b.treeColor, b.treeColor2, b.trunkColor, b.snowCaps),
      T.pineCard(b.seed + 2, b.treeColor2, b.treeColor, b.trunkColor, b.snowCaps),
    ],
    leafy: () => (b.family === 'japan' ? mapleCards(b) : T.broadleafCards(b, false)),
    sakura: () => sakuraCards(b),
    sugi: () => sugiCards(b),
    birch: () => T.broadleafCards(b, true),
    cactus: () => [T.cactusCard(b.seed + 6)],
    palm: () => [T.palmCard(b.seed + 10, b.treeColor, b.trunkColor), T.palmCard(b.seed + 11, b.treeColor2, b.trunkColor)],
    cypress: () => [T.cypressCard(b.seed + 12, b.treeColor, b.treeColor2, b.trunkColor, !!b.snowCaps), T.cypressCard(b.seed + 13, b.treeColor2, b.treeColor, b.trunkColor, !!b.snowCaps)],
    jungle: () => [T.jungleCard(b.seed + 14, b.leafColor, b.leafColor2, b.trunkColor), T.jungleCard(b.seed + 15, b.leafColor2, b.leafColor, b.trunkColor)],
    bamboo: () => japanSnow(b) ? snowBamboo(b) : [T.bambooCard(b.seed + 16, BAMBOO[0], BAMBOO[1]), T.bambooCard(b.seed + 17, BAMBOO[1], BAMBOO[0])],
    shrub: () => japanSnow(b) ? snowBushes(b) : [T.shrubCard(b.seed + 7, 0x6a7040, true), T.shrubCard(b.seed + 8, 0x7a7a48, true)],
  };
  return cards[sp]();
}

/** A lumpy boulder (unit-ish size, base at y≈0). */
export function rockGeometry(seed: number, color: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1.3, 1);
  const p = g.getAttribute('position');
  const uvs = new Float32Array(p.count * 2);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.75 + (fbm(v.x * 0.9 + seed, v.z * 0.9, seed, 2) * 0.5 + 0.5) * 0.5;
    v.multiplyScalar(k);
    v.y *= 0.65;
    p.setXYZ(i, v.x, v.y + 0.35, v.z);
    uvs[i * 2] = (v.x + v.z) * 0.35;
    uvs[i * 2 + 1] = v.y * 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return colorGeo(g, color);
}

/** Start / split / finish gantry across the road, facing the approaching car
 *  once placed at a centreline point with yaw atan2(dx, dz) + PI. */
const GANTRY_W = ROAD_HALF * 2 + 2.4;

export function gantryGroup(color: number, label: string, w = GANTRY_W): THREE.Group {
  const g = new THREE.Group();
  const post = colorGeo(new THREE.BoxGeometry(0.4, 5, 0.4).translate(0, 2.5, 0), 0x333338);
  const beam = colorGeo(new THREE.BoxGeometry(w, 1.1, 0.3).translate(0, 5, 0), color);
  const mat = retroMaterial({ spec: 0.3, gloss: 30 });
  const l = new THREE.Mesh(post, mat);
  l.position.x = -w / 2;
  const r = new THREE.Mesh(post, mat);
  r.position.x = w / 2;
  g.add(l, r, new THREE.Mesh(beam, mat));
  const hex = '#' + new THREE.Color(color).getHexString();
  const tex = T.bannerTexture(label, hex);
  const sign = new THREE.Mesh(
    colorGeo(new THREE.PlaneGeometry(w * 0.9, 0.9).translate(0, 5, 0.17), 0xffffff),
    retroMaterial({ map: tex, unlit: true, side: THREE.DoubleSide, texGain: 1 }),
  );
  g.add(sign);
  return g;
}

/** A split where no gantry fits (up on a deck, in a hall): a board on a post at either side, on what the road runs between.
 *  Behind the edge a car is held at, so nothing knocks them over. */
function splitBoards(root: THREE.Object3D, stage: Stage, i: number, color: number, label: string): void {
  const mat = retroMaterial({ spec: 0.3, gloss: 30 });
  const face = retroMaterial({ map: T.splitTexture(label, '#' + new THREE.Color(color).getHexString()), unlit: true, texGain: 1 });
  for (const side of [-1, 1] as const) {
    const p = stage.sideOf(i, side, (side > 0 ? stage.walls!.right : stage.walls!.left)[i] + 0.3);
    // The board reaches away from the road. (Seen by the one who comes up to it, right is right.)
    const out = side * 0.3;
    const g = new THREE.Group();
    g.position.set(p.x, stage.ys[i], p.z);
    g.rotation.y = Math.atan2(stage.dxs[i], stage.dzs[i]) + Math.PI;
    g.add(new THREE.Mesh(colorGeo(new THREE.BoxGeometry(0.14, 3.1, 0.14).translate(0, 1.3, 0), 0x333338), mat));
    g.add(new THREE.Mesh(colorGeo(new THREE.BoxGeometry(1.46, 1.5, 0.08).translate(out, 2.25, 0.11), color), mat));
    g.add(new THREE.Mesh(colorGeo(new THREE.PlaneGeometry(1.4, 1.44).translate(out, 2.25, 0.16), 0xffffff), face));
    root.add(g);
  }
}

interface GantryRoad {
  xs: ArrayLike<number>;
  ys: ArrayLike<number>;
  zs: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
  groundAt(x: number, z: number): number;
  bridges?: Bridge[];
  walls?: RoadWalls | null;
  decks?: DeckLayer | null;
}

/** Puts a gantry across the road at `index`, knockable by its legs or its beam.
 *  On a bridge it is bolted to the deck's sides; elsewhere, where the land falls
 *  away beside the road, its legs stand on piers. `root` sits at the origin. */
export function placeGantry(root: THREE.Object3D, road: GantryRoad, index: number, color: number, label: string): THREE.Group {
  const br = road.bridges?.find((b) => Math.abs(b.i - index) <= b.half + 1);
  // Just outside the slab (which is 0.45 m wider than the driving width).
  // Between solid walls its legs stand against them; on a raised road, outside the parapets.
  const up = !!road.decks?.on(index);
  const width = road.walls && !road.walls.open(index) ? (road.walls.right[index] + (up ? 0.6 : -0.4)) * 2 : br ? (br.deck + 0.65) * 2 : GANTRY_W;
  const g = gantryGroup(color, label, width);
  g.position.set(road.xs[index], road.ys[index], road.zs[index]);
  g.rotation.y = Math.atan2(road.dxs[index], road.dzs[index]) + Math.PI;
  root.add(g);
  const parts = g.children.map((c) => {
    c.updateMatrix();
    return { mesh: c as THREE.Mesh, index: -1, local: c.matrix.clone() };
  });
  const w = width / 2;
  knock.add(root, 'gate', { x: g.position.x, y: g.position.y, z: g.position.z, rot: g.rotation.y, s: 1 }, parts, [{ x: -w, z: 0 }, { x: w, z: 0 }]);
  // What carries the legs stays put when the gate is knocked off it.
  const footMat = retroMaterial({ spec: 0.1, gloss: 20 });
  for (const side of [-w, w]) {
    let depth: number;
    if (up) depth = 1.2;
    else if (br) {
      // A bracket down the side of the girder.
      depth = br.half > 100 ? 1.9 : br.half > 26 ? 1.35 : 0.9;
    } else {
      const x = g.position.x + side * Math.cos(g.rotation.y);
      const z = g.position.z - side * Math.sin(g.rotation.y);
      let low = Infinity;
      for (const [ox, oz] of [[0, 0], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) low = Math.min(low, road.groundAt(x + ox, z + oz));
      const drop = g.position.y - low;
      if (drop < 0.05) continue;
      depth = drop + 0.3;
    }
    const size = br || up ? 0.5 : 0.6;
    const foot = new THREE.Mesh(colorGeo(new THREE.BoxGeometry(size, depth, size).translate(0, -depth / 2, 0), br || up ? 0x333338 : 0x8a8884), footMat);
    foot.position.x = side;
    g.add(foot);
  }
  return g;
}

/** A river's water: a ribbon along its centre line at the water level, its
 *  edges tucked into the banks so every shore runs into the ground. */
function riverGeometry(river: River, color: number): THREE.BufferGeometry | null {
  const pts = river.pts;
  if (pts.length < 2) return null;
  const SEG = 6;
  const pos: number[] = [];
  const row = (k: number): number[] => {
    const p = pts[k];
    const hw = river.surfaceHalf(k);
    const out: number[] = [];
    for (let c = 0; c <= SEG; c++) {
      const o = (c / SEG - 0.5) * 2 * hw;
      out.push(p.x - p.dz * o, p.level, p.z + p.dx * o);
    }
    return out;
  };
  let a = row(0);
  for (let k = 1; k < pts.length; k++) {
    const b = row(k);
    for (let c = 0; c < SEG; c++) {
      const i = c * 3;
      const j = i + 3;
      // Wound to face up.
      pos.push(a[i], a[i + 1], a[i + 2], a[j], a[j + 1], a[j + 2], b[i], b[i + 1], b[i + 2]);
      pos.push(a[j], a[j + 1], a[j + 2], b[j], b[j + 1], b[j + 2], b[i], b[i + 1], b[i + 2]);
    }
    a = b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return colorGeo(geo, color);
}

export function buildStageScene(stage: Stage, quality = 1, reach = 1): THREE.Group {
  const root = new THREE.Group();
  const b = stage.biome;
  setTreeRoad(stage);
  // Detailed ground only in a corridor along the road: the rest of the
  // stage's rectangle (most of it) is left to the coarse far land.
  const nearReach = reach < 1 ? 110 : 260;
  const road = roadDistance(stage);
  const rng = mulberry32(b.seed * 17 + 1);
  const sun = new THREE.Vector3(...b.sunDir).normalize();
  const water = stage.waterLevel;
  const dry = (x: number, z: number, margin = 0.4) => water === null || stage.heightAt(x, z) > water + margin;

  // ---------------------------------------------------------------- vegetation lists
  const speciesList = (Object.keys(b.species) as Species[]).filter((k) => (b.species[k] ?? 0) > 0);
  const weights = speciesList.map((k) => b.species[k] ?? 0);
  const wsum = weights.reduce((a, c) => a + c, 0);
  const pick = (r: number): Species => {
    let acc = 0;
    for (let i = 0; i < speciesList.length; i++) {
      acc += weights[i] / wsum;
      if (r <= acc) return speciesList[i];
    }
    return speciesList[speciesList.length - 1];
  };
  const coast = stage.coast;
  const sandAt = (x: number, z: number) => (coast ? coast.sandAt(x, z) : 0);
  const trees: (Inst & { sp: Species })[] = [];
  for (const o of stage.obstacles) {
    if (o.kind !== 'tree') continue;
    const h = ((o.x * 13.1 + o.z * 7.7) % 1 + 1) % 1;
    const sp = (o.sp as Species | undefined) ?? (b.species.palm && sandAt(o.x, o.z) > 0.4 ? 'palm' : pick(h));
    // What is drawn is what the car meets: bushes give way, cacti fall over.
    if (sp === 'shrub') o.soft = SHRUB_SOFT;
    else if (sp === 'cactus') o.knock = true;
    trees.push({ x: o.x, z: o.z, y: stage.heightAt(o.x, o.z) - 0.15, rot: h * 6.28, s: o.scale, sp, bright: 0.85 + h * 0.3 });
  }
  /** Inside a tunnel cutting, a stream or a landmark: nothing grows here. */
  const clearSpot = (x: number, z: number): boolean => {
    if (stage.fords.length && stage.inFord(x, z)) return true;
    if (noGrowth(stage, x, z)) return true;
    if (stage.sites.length && stage.siteOn(x, z, 4 + fbm(x / 9, z / 9, 77, 3) * 7)) return true;
    if ((stage.pads.length && stage.padAt(x, z) > 0) || stage.onJunction(x, z, 2.5)) return true;
    if (stage.ski && stage.pisteDist(x, z) < stage.ski.half + 10) return true;
    if (stage.aqueducts.length && stage.underAqueduct(x, z, 3)) return true;
    if (stage.rivers.length && stage.wetAt(x, z, 0.5)) return true;
    if (stage.crossings.length && stage.bridges.some((br) => br.over !== undefined && (x - br.cx) ** 2 + (z - br.cz) ** 2 < (br.half + 8) ** 2)) return true;
    if (stage.tunnels.length) {
      const i = stage.nearestIndex(x, z);
      if (i >= 0 && stage.tunnelIdx(i, 4) && stage.distanceToRoad(x, z) < 24) return true;
    }
    return stage.landmarks.some((m) => (x - m.x) ** 2 + (z - m.z) ** 2 < landmarkClear(m) ** 2);
  };
  // Everything scattered below gets a collider too (bushes soft, cacti knocked over).
  const solids: Obstacle[] = [];
  const solid = (x: number, z: number, s: number, sp: Species) => {
    solids.push({ x, z, r: 0.35 * s, kind: 'tree', scale: s, sp, ...(sp === 'shrub' ? { soft: SHRUB_SOFT } : sp === 'cactus' ? { knock: true } : {}) });
  };
  // Background forest: dense patches with clearings.
  const W = (stage.nx - 1) * CELL;
  const H = (stage.nz - 1) * CELL;
  const bgCount = Math.round(12000 * b.forest * quality);
  const nrm = { x: 0, y: 1, z: 0 };
  for (let k = 0, placed = 0; k < bgCount * 6 && placed < bgCount; k++) {
    const x = stage.ox + rng() * W;
    const z = stage.oz + rng() * H;
    const f = stage.forestAt(x, z);
    if (rng() > f * 0.98 + 0.006) continue;
    if (stage.distanceToRoad(x, z) < forestEdgeAt(b.seed, x, z) || clearSpot(x, z)) continue;
    stage.normalAt(x, z, nrm);
    if (nrm.y < 0.8 || !dry(x, z)) continue;
    const r = rng();
    const sp: Species = b.species.pine ? (r < 0.8 ? 'pine' : pick(rng())) : pick(r);
    const s = 0.85 + rng() * 0.75;
    trees.push({ x, z, y: stage.heightAt(x, z) - 0.15, rot: rng() * 6.28, s, sp, bright: 0.75 + rng() * 0.35 });
    solid(x, z, s, sp);
    placed++;
  }
  // Desert / open scrub scattered everywhere.
  if (b.species.shrub || b.species.cactus) {
    const n = Math.round(3200 * quality);
    for (let k = 0; k < n; k++) {
      const x = stage.ox + rng() * W;
      const z = stage.oz + rng() * H;
      if (stage.clearance(x, z) < 5 || !dry(x, z) || stage.fieldAt(x, z) || stage.inTown(x, z, 40) || sandAt(x, z) > 0.5 || clearSpot(x, z)) continue;
      const it = { x, z, y: stage.heightAt(x, z) - 0.1, rot: rng() * 6.28, s: 0.7 + rng() * 0.7, sp: pick(rng()), bright: 0.8 + rng() * 0.3 };
      trees.push(it);
      solid(x, z, it.s, it.sp);
    }
  }

  // Palms dotted along the back of the beaches.
  if (coast && b.species.palm) {
    for (let z = stage.oz; z < stage.oz + H; z += 3) {
      if (rng() > 0.3 * quality) continue;
      const x = coast.shoreX(z) - coast.side * (13 + rng() * 34);
      if (x < stage.ox || x > stage.ox + W || coast.cliffAt(z) > 0.35 || stage.clearance(x, z) < 6 || !dry(x, z) || stage.inTown(x, z, 30)) continue;
      const it = { x, z, y: stage.heightAt(x, z) - 0.15, rot: rng() * 6.28, s: 0.75 + rng() * 0.6, sp: 'palm' as const, bright: 0.85 + rng() * 0.3 };
      trees.push(it);
      solid(x, z, it.s, 'palm');
    }
  }
  if (reach < 1) {
    // Short view (ULTRA LOW): trees well off the road are left out; the far
    // land is already darker where the forest stands.
    const keep = (x: number, z: number) => road.at(x, z) < TREE_REACH;
    let n = 0;
    for (const t of trees) if (keep(t.x, t.z)) trees[n++] = t;
    trees.length = n;
    n = 0;
    for (const o of solids) if (keep(o.x, o.z)) solids[n++] = o;
    solids.length = n;
  }
  stage.setSceneryColliders(solids);

  // ---------------------------------------------------------------- shadow field
  // Soft tree/prop shadows baked into the ground colour.
  const shade = new Float32Array(stage.nx * stage.nz).fill(1);
  const sunOff = new THREE.Vector2(-sun.x, -sun.z).multiplyScalar(1 / Math.max(0.2, sun.y));
  const shadowK = b.shadow ?? 1;
  const addShadow = (x: number, z: number, r: number, height: number, k0: number) => {
    const k = Math.min(0.9, k0 * shadowK);
    const cx = x + sunOff.x * Math.min(14, height * 0.45);
    const cz = z + sunOff.y * Math.min(14, height * 0.45);
    const i0 = Math.floor((cx - r - stage.ox) / CELL);
    const j0 = Math.floor((cz - r - stage.oz) / CELL);
    const i1 = Math.ceil((cx + r - stage.ox) / CELL);
    const j1 = Math.ceil((cz + r - stage.oz) / CELL);
    for (let j = Math.max(0, j0); j <= Math.min(stage.nz - 1, j1); j++)
      for (let i = Math.max(0, i0); i <= Math.min(stage.nx - 1, i1); i++) {
        const dx = stage.ox + i * CELL - cx;
        const dz = stage.oz + j * CELL - cz;
        const d = Math.sqrt(dx * dx + dz * dz) / r;
        if (d >= 1) continue;
        const idx = j * stage.nx + i;
        shade[idx] = Math.max(0.42, shade[idx] * (1 - k * (1 - d * d)));
      }
  };
  for (const t of trees) {
    const [w, h] = TREE_DIM[t.sp];
    addShadow(t.x, t.z, w * 0.5 * t.s, h * t.s, t.sp === 'shrub' ? 0.3 : b.bareTrees && (t.sp === 'leafy' || t.sp === 'birch') ? 0.22 : 0.4);
  }
  for (const o of stage.obstacles) if (o.kind === 'rock') addShadow(o.x, o.z, 1.6 * o.scale, 1.2, 0.35);
  for (const p of stage.props) if (p.kind === 'spectator' || p.kind === 'bale' || p.kind === 'roundBale') addShadow(p.x, p.z, 1, 1.5, 0.25);
  for (const bd of stage.buildings) addShadow(bd.x, bd.z, Math.max(bd.w, bd.d) * 0.6, bd.h + 2, 0.45);
  const shadeAt = (x: number, z: number) => {
    const i = Math.round((x - stage.ox) / CELL);
    const j = Math.round((z - stage.oz) / CELL);
    if (i < 0 || j < 0 || i >= stage.nx || j >= stage.nz) return 1;
    return shade[j * stage.nx + i];
  };

  // ---------------------------------------------------------------- terrain colours
  const ca = new THREE.Color(b.groundColor);
  const cb = new THREE.Color(b.groundColor2);
  const c3 = new THREE.Color(b.groundColor3);
  const rock = new THREE.Color(b.rockColor);
  const verge = new THREE.Color(b.roadColor2).lerp(ca, 0.45);
  /** The paved ground of an industrial site (sites.ts). */
  // (Bluer than it looks: it is laid over the land's own warm ground picture. Swept snow in winter.)
  const yardCol = new THREE.Color(b.groundKind === 'snow' || b.season === 'winter' ? 0xa9aba8 : 0x8a8274);
  const floor = b.groundKind === 'snow' ? ca.clone().multiplyScalar(0.88) : new THREE.Color(b.treeColor2).lerp(ca, 0.45).multiplyScalar(0.85);
  const white = new THREE.Color(0xf4f7fa);
  const shore = new THREE.Color(b.roadColor).lerp(ca, 0.3);
  // Pale and bright, so a beach reads apart from the earth of the road.
  const sand = new THREE.Color(b.sandColor ?? 0xd0bc8c).multiplyScalar(1.2);
  if (b.groundKind === 'snow') sand.lerp(new THREE.Color(0xdee4ec), 0.6);
  const wetSand = sand.clone().multiplyScalar(0.7);
  const mud = new THREE.Color(b.roadColor2).lerp(ca, 0.25).multiplyScalar(0.62);
  const gravel = new THREE.Color(b.roadColor).lerp(sand, 0.35).multiplyScalar(1.05);
  if (b.groundKind === 'snow') {
    mud.lerp(new THREE.Color(0xdee4ec), 0.45);
    gravel.lerp(new THREE.Color(0xdee4ec), 0.6);
  }
  const fc1 = new THREE.Color(b.fieldColor);
  const fc2 = new THREE.Color(b.fieldColor2);
  // Second crop: rapeseed in spring, green fodder in summer.
  const fc3 = new THREE.Color(b.season === 'spring' ? 0xe0cc30 : b.season === 'summer' ? 0x6e9a3a : b.fieldColor2);
  const pasture = new THREE.Color(b.grassColor).lerp(ca, 0.5);
  const vineSoil = new THREE.Color(b.groundKind === 'snow' ? 0xd8dde4 : 0x9a7a52);
  const yard = new THREE.Color(b.groundKind === 'snow' ? 0xd8dde4 : 0x8e8676);
  const pave = new THREE.Color(b.groundKind === 'snow' ? 0xc8ced6 : 0x9a968e);
  const lerpN = (a: number, c: number, t: number) => a + (c - a) * t;
  // Exposed rock: how readily the land shows its bones, and where its high ground is.
  const rocky = ROCKINESS[b.id] ?? 0.5;
  const highs = Float32Array.from(stage.height).sort();
  const hiY = highs[Math.floor(highs.length * 0.85)];
  const topY = Math.max(hiY + 10, highs[highs.length - 1]);
  const rockDark = rock.clone().multiplyScalar(0.72);
  const rockPale = rock.clone().lerp(new THREE.Color(0xd8d4cc), 0.25);
  // High up, steep ground is bare rock, pale grey-beige rather than earth.
  const loY = highs[Math.floor(highs.length * 0.15)];
  const midY = Math.max(loY + 1, highs[Math.floor(highs.length * 0.55)]);
  const highRock = b.highRock ?? 1;
  const altitude = (y: number) => (highRock > 0 ? smoothstep(loY, midY, y) * highRock : 0);
  // (Cool: the grade warms sunlit ground, which turns it grey-beige on screen.)
  const rockHigh = rock.clone().lerp(new THREE.Color(0x94a0b4), 0.9);
  const rockHighDark = rockHigh.clone().multiplyScalar(0.74);
  const rockHighPale = rockHigh.clone().lerp(new THREE.Color(0xdcd8d0), 0.3);
  const rockNow = new THREE.Color();
  const toneNow = new THREE.Color();
  /** 0..1 bare rock: steep faces, crests and high ground, outcrops in rocky
   *  country; soil stays in the hollows. `curv` > 0 where the ground is convex. */
  const rockAt = (x: number, z: number, y: number, ny: number, curv: number, d: number, hw: number): number => {
    // The slope where rock takes over wanders, so faces break up into outcrops and grassy gullies.
    // (Rocky country bares its rock on gentler slopes: ~28° in the Alps, ~36° on farmland.)
    const thr = 0.78 + 0.1 * rocky + 0.06 * fbm(x / 45, z / 45, b.seed + 77, 3) + 0.1 * altitude(y);
    let r = smoothstep(thr, thr - 0.06, ny);
    const sloped = smoothstep(0.985, 0.9, ny);
    // Crests and the lips of cuts are bare; hollows hold soil.
    // (Not the lips of the road's own ditches.)
    r += smoothstep(0.015, 0.09, curv) * sloped * (0.35 + 0.5 * rocky) * smoothstep(hw + 6, hw + 14, d);
    // (High up, the foot of a cut face is rock too.)
    r -= smoothstep(0.015, 0.08, -curv) * 0.45 * (1 - 0.7 * altitude(y));
    // Outcrops and slabs on gentler slopes in rocky country.
    r += rocky * smoothstep(0.66, 0.74, fbm(x / 26, z / 26, b.seed + 79, 3) * 0.5 + 0.5) * sloped;
    // The high ground is barer.
    r += smoothstep(hiY, topY, y) * sloped * 0.5 * rocky;
    // Bare or not: a short transition, so rock reads as rock, not as olive grass.
    const bare = smoothstep(0.25, 0.75, clamp(r, 0, 1));
    // High up a face is all rock, not rock showing through grass.
    const a = altitude(y);
    return a > 0 ? Math.min(1, bare * (1 + 0.6 * a)) : bare;
  };
  const tmpBed = new THREE.Color();
  let stoneTint: THREE.Color | null = null;
  /** Writes the ground colour into `out` and returns [rockMix, dirtMix]. */
  const groundAt = (x: number, z: number, y: number, ny: number, d: number, out: THREE.Color, hw = ROAD_HALF, curv = 0): [number, number] => {
    const n = fbm(x / 30, z / 30, b.seed + 5, 2) * 0.5 + 0.5;
    out.copy(ca).lerp(cb, n);
    out.lerp(c3, smoothstep(-0.05, 0.45, fbm(x / 260, z / 260, b.seed + 21, 3)) * 0.7);
    const f = stage.forestAt(x, z);
    if (f > 0) out.lerp(floor, f * 0.6);
    let steep = rockAt(x, z, y, ny, curv, d, hw);
    // Rock in bands and blocks of its own tone, not one flat grey.
    const alt = altitude(y);
    out.lerp(alt > 0 ? rockNow.copy(rock).lerp(rockHigh, alt) : rock, steep);
    const tone = fbm(x / 9, y / 3.5 + z / 23, b.seed + 81, 2);
    const toned = tone > 0 ? (alt > 0 ? toneNow.copy(rockPale).lerp(rockHighPale, alt) : rockPale) : alt > 0 ? toneNow.copy(rockDark).lerp(rockHighDark, alt) : rockDark;
    out.lerp(toned, steep * Math.min(1, Math.abs(tone) * 1.6) * 0.6);
    // High up, slopes not quite steep enough to be bare are stony: grey scree
    // with rock showing through, not grass.
    const scree = alt * smoothstep(0.97, 0.86, ny) * (1 - steep) * (1 - Math.min(1, f * 1.5));
    if (scree > 0) {
      out.lerp(rockNow.copy(rock).lerp(rockHigh, alt), scree * 0.6);
      steep = Math.max(steep, scree * 0.55);
    }
    if (y > b.snowLine) out.lerp(white, smoothstep(b.snowLine, b.snowLine + 50, y) * (1 - steep * 0.45));
    if (!coast && water !== null && y < water + 1.5) out.lerp(shore, smoothstep(water + 1.5, water + 0.2, y) * 0.8);
    // (No loose earth on the high rock.)
    let dirt = smoothstep(0.25, 0.6, fbm(x / 14, z / 14, b.seed + 41, 2)) * 0.35 * (1 - steep * alt);
    const rv = stage.rivers.length ? stage.riverLook(x, z) : null;
    if (rv) {
      // Dark wet earth at the water's edge, pale gravel on the inside of bends.
      out.lerp(mud, rv.mud * 0.75 * (1 - steep * 0.5));
      out.lerp(gravel, rv.bar * 0.85);
      dirt = Math.max(dirt, rv.mud * 0.8, rv.bar);
    }
    if (coast) {
      // Sand on the beaches and the sea bed, dark where the waves reach.
      const k = coast.sandAt(x, z) * (1 - steep) * smoothstep(SEA_LEVEL + 5.5, SEA_LEVEL + 3, y);
      out.lerp(sand, k);
      out.lerp(wetSand, smoothstep(SEA_LEVEL + 0.55, SEA_LEVEL + 0.15, y) * (1 - steep * 0.6));
      // The dirt texture is neutral: the grass one would turn sand olive.
      dirt = lerpN(dirt, 0.9, k);
      steep *= 1 - k;
    }
    const fld = d < 200 ? stage.fieldAt(x, z) : null;
    if (fld) {
      // Strips of crop (or furrows) running along the field.
      const across = -(x - fld.cx) * fld.uz + (z - fld.cz) * fld.ux;
      const band = Math.sin(across * ((Math.PI * 2) / 6.5)) * 0.5 + 0.5;
      if (fld.kind === 3) out.copy(vineSoil).lerp(pasture, band * 0.55);
      else if (fld.kind === 2) out.copy(pasture);
      else out.copy(fld.kind === 1 ? fc3 : fc1).lerp(fc2, band * (fld.kind === 1 ? 0.25 : 0.45));
      out.multiplyScalar(0.92 + fbm(x / 20, z / 20, b.seed + 3, 2) * 0.12);
      dirt = fld.kind === 2 ? 0.1 : fld.kind === 3 ? 0.8 - band * 0.5 : 0.55 * band;
      steep = 0;
    }
    // The ski run: groomed snow in long corduroy stripes.
    if (stage.ski) {
      const pd = stage.pisteDist(x, z);
      const k = smoothstep(stage.ski.half + 3, stage.ski.half - 2, pd);
      if (k > 0) {
        out.lerp(white, k * 0.85).multiplyScalar(1 - k * 0.06 * (Math.sin((x * 0.7 + z * 0.7) * 1.3) * 0.5 + 0.5));
        dirt *= 1 - k;
        steep *= 1 - k;
      }
    }
    // Gravel aprons of the service park and the stop control.
    if (stage.pads.length && d < 80) {
      const k = stage.padAt(x, z);
      if (k > 0) {
        out.lerp(gravel, k * 0.85);
        dirt = Math.max(dirt, k);
        steep *= 1 - k;
      }
    }
    if (stage.town && d < hw + 18 && stage.inTown(x, z, hw + 18)) {
      out.lerp(yard, 0.45);
      if (d < hw + 3) out.lerp(pave, 0.8);
      dirt = Math.max(dirt, 0.5);
    }
    // Industrial sites: trodden dirt and gravel under the broken edges of their paving, out past the fence.
    if (stage.sites.length) {
      const pit = stage.pitAt(x, z, 0.25);
      if (pit) {
        // Bare rock in beds of their own colours; the benches dusty and pale, the way rolled darker.
        const q = pitLook(pit, b);
        const face = smoothstep(0.93, 0.8, ny);
        const bed = y / q.bed + fbm(x / 70, z / 70, b.seed + 63, 2) * 0.8 + (x * q.dip[0] + z * q.dip[1]);
        const i = Math.floor(bed);
        const mixed = q.beds[((i % q.beds.length) + q.beds.length) % q.beds.length];
        out.copy(q.flat).multiplyScalar(0.94 + fbm(x / 12, z / 12, b.seed + 65, 3) * 0.2);
        out.lerp(tmpBed.copy(mixed).multiplyScalar(0.86 + fbm(x / 4, y / 1.4 + z / 6, b.seed + 67, 2) * 0.36), face);
        // (Rubble darkens the foot of a face, damp the lowest ground.)
        if (curv < 0) out.multiplyScalar(1 - 0.16 * smoothstep(0, 0.12, -curv));
        out.lerp(q.way, smoothstep(hw + 2.5, hw + 0.3, d) * (1 - face) * 0.55);
        stoneTint ??= groundTint(ground.map);
        out.setRGB(out.r / stoneTint.r, out.g / stoneTint.g, out.b / stoneTint.b);
        // (Snow on the benches is the land's own, trodden and blown thin.)
        const snow = b.groundKind === 'snow' ? (1 - face) * smoothstep(hw + 0.5, hw + 4, d) * (0.62 + fbm(x / 15, z / 15, b.seed + 69, 2) * 0.4) : 0;
        if (snow > 0) out.lerp(white, Math.min(1, snow)).multiplyScalar(1 - snow * 0.12);
        return [face, (1 - face) * (0.95 - Math.max(0, snow) * 0.75)];
      }
      const k = siteDirt(stage, x, z);
      if (k > 0) {
        out.lerp(yardCol, k * (b.groundKind === 'snow' ? 0.3 : 0.92)).multiplyScalar(1 + fbm(x / 11, z / 11, b.seed + 61, 2) * 0.14 * k);
        dirt = Math.max(dirt, b.groundKind === 'snow' ? k * 0.35 : k);
        steep *= 1 - k;
        if (stage.siteOn(x, z)) return [steep, dirt];
      }
    }
    if (d < hw + 4) {
      // (Not up a cut face high in the mountains: that is rock to the road's edge.)
      const v = smoothstep(hw + 4, hw + 1, d) * (alt > 0 ? lerpN(1, smoothstep(0.5, 0.85, ny), alt) : 1);
      out.lerp(verge, v);
      dirt = Math.max(dirt, v * 0.95);
      steep *= 1 - v;
    }
    return [steep, dirt];
  };

  const ground = {
    map: T.groundTexture(b.groundKind, b.seed),
    texGain: 1.65,
    terrain: { map2: T.dirtTexture(b.seed + 2), map3: T.rockTexture(b.seed + 3) },
  };
  const terrainMat = retroMaterial(ground);

  // ---------------------------------------------------------------- terrain (near)
  // Built a chunk at a time around the car (TerrainStream): only the ground in
  // view range is ever in memory, and each chunk only as fine as it needs.
  const tmp = new THREE.Color();
  const { nx, nz } = stage;
  const bnx = Math.ceil((nx - 1) / BLOCK);
  const bnz = Math.ceil((nz - 1) / BLOCK);
  // (A city that is only an expressway has no land of its own: highwayMesh.ts lays a floor.)
  const noLand = !!stage.city?.floor;
  const drawn = (bi: number, bj: number) => !noLand && bi >= 0 && bj >= 0 && bi < bnx && bj < bnz && road.d[bj * bnx + bi] < nearReach;
  // Blocks on the corridor's edge stay at full detail, so the skirt meets them exactly.
  const onEdge = (bi: number, bj: number) => !drawn(bi - 1, bj) || !drawn(bi + 1, bj) || !drawn(bi, bj - 1) || !drawn(bi, bj + 1);
  const steps = new Int8Array(bnx * bnz).fill(-1);
  // Ground under and beside the fords' water keeps every vertex.
  if (stage.fords.length) fordBlocks(stage.fords, stage.ox, stage.oz, BLOCK * CELL, bnx, bnz, (bi, bj) => (steps[bj * bnx + bi] = 1));
  const loose = reach < 1 ? 2 : 1;
  const skirtMat = retroMaterial({ side: THREE.DoubleSide });
  const skirtCol = new THREE.Color(b.groundColor2).multiplyScalar(0.8).getHex();
  const cellNrm = { x: 0, y: 1, z: 0 };
  /** Ground look at grid vertex (i, j): normal into nor[n*3], colour into col[n*3], mix into mix[n*2]. */
  const lookTmp = new THREE.Color(); // its own: callers may hold `tmp`
  const cellLook = (i: number, j: number, nor: Float32Array | null, col: Float32Array, mix: Float32Array, n: number): void => {
    const H = stage.height;
    const e = 2;
    const g = j * nx + i;
    const x = stage.ox + i * CELL;
    const z = stage.oz + j * CELL;
    // (The ground under a raised road, wherever the car is just now.)
    const was = stage.level;
    if (stage.decks) stage.level = NaN;
    stage.normalAt(x, z, cellNrm);
    // Normals are undefined past the outermost row.
    const ok = Number.isFinite(cellNrm.y);
    const ny = ok ? cellNrm.y : 1;
    if (nor) {
      nor[n * 3] = ok ? cellNrm.x : 0;
      nor[n * 3 + 1] = ny;
      nor[n * 3 + 2] = ok ? cellNrm.z : 0;
    }
    const ni = stage.nearest[g];
    // Convexity over a few cells: + on crests and edges, - in hollows.
    const curv = i >= e && j >= e && i < nx - e && j < nz - e ? (4 * H[g] - H[g - e] - H[g + e] - H[g - e * nx] - H[g + e * nx]) / (e * CELL) ** 2 * 4 : 0;
    const [m0, m1] = groundAt(x, z, H[g], ny, stage.dist[g], lookTmp, ni >= 0 ? stage.hw[ni] : ROAD_HALF, curv);
    stage.level = was;
    lookTmp.multiplyScalar(shade[g]);
    col[n * 3] = lookTmp.r;
    col[n * 3 + 1] = lookTmp.g;
    col[n * 3 + 2] = lookTmp.b;
    mix[n * 2] = m0;
    mix[n * 2 + 1] = m1;
  };
  /** The cells of block (bi, bj) drawn finer, if any (worked out once: neighbouring chunks ask too). */
  const fineBlocks = new Map<number, (FineCell | CutCell | null)[] | null>();
  const fineOf = (bi: number, bj: number): (FineCell | CutCell | null)[] | null => fineBlocks.get(bj * bnx + bi) ?? null;
  /** Works the block out for `fineOf`, a cell a step: one alone may take some milliseconds. */
  const makeFine = function* (bi: number, bj: number): Generator<void, void, void> {
    // (Or cut open over what a works has dug.)
    const [F, W] = [stage.fineGround, stage.worksCut];
    const key = bj * bnx + bi;
    if ((!F && !W) || fineBlocks.has(key)) return;
    const l: (FineCell | CutCell | null)[] = [];
    const gi = Math.round(stage.ox / CELL) + bi * BLOCK;
    const gj = Math.round(stage.oz / CELL) + bj * BLOCK;
    for (let j = 0; j < BLOCK; j++)
      for (let i = 0; i < BLOCK; i++) {
        if (bi * BLOCK + i >= nx - 1 || bj * BLOCK + j >= nz - 1) l.push(null);
        else l.push(W?.cell(gi + i, gj + j) ?? (F ? yield* F.cellSteps(gi + i, gj + j) : null));
        yield;
      }
    fineBlocks.set(key, l.some((c) => c) ? l : null);
  };
  // (Blocks under a town's paving: at full detail, however far from the road. Merged cells came up through it.)
  const under = stage.fabric ? pavedBoxes(stage.fabric, stage) : [];
  const underPaving = under.length ? new Uint8Array(bnx * bnz) : null;
  for (const q of under)
    for (let j = Math.max(0, Math.floor((q.z0 - stage.oz) / CELL / BLOCK)); j <= Math.min(bnz - 1, Math.floor((q.z1 - stage.oz) / CELL / BLOCK)); j++)
      for (let i = Math.max(0, Math.floor((q.x0 - stage.ox) / CELL / BLOCK)); i <= Math.min(bnx - 1, Math.floor((q.x1 - stage.ox) / CELL / BLOCK)); i++) underPaving![j * bnx + i] = 1;
  const buildChunk = function* (ci: number, cj: number): Generator<void, THREE.Group, void> {
    const out = new THREE.Group();
    // The chunk plus a block all round, so the neighbours' steps are known too.
    const wi0 = Math.max(0, ci - BLOCK);
    const wj0 = Math.max(0, cj - BLOCK);
    const lnx = Math.min(nx - 1, ci + CHUNK + BLOCK) - wi0 + 1;
    const lnz = Math.min(nz - 1, cj + CHUNK + BLOCK) - wj0 + 1;
    const ln = lnx * lnz;
    const height = new Float32Array(ln);
    const dist = new Float32Array(ln);
    const gNor = new Float32Array(ln * 3);
    const gCol = new Float32Array(ln * 3);
    const gMix = new Float32Array(ln * 2);
    const H = stage.height;
    for (let lj = 0; lj < lnz; lj++) {
      for (let li = 0; li < lnx; li++) {
        const i = wi0 + li;
        const j = wj0 + lj;
        const g = j * nx + i;
        const l = lj * lnx + li;
        height[l] = stage.meshY ? stage.meshY(stage.ox + i * CELL, stage.oz + j * CELL, H[g]) : H[g];
        dist[l] = stage.dist[g];
        cellLook(i, j, gNor, gCol, gMix, l);
      }
      yield;
    }
    const grid = { nx: lnx, nz: lnz, height, col: gCol, nor: gNor, mix: gMix, dist };
    // Under a stone street's paving and creeks: cells drawn finer (stonePaving.ts), in blocks at full detail.
    const stepAt = (bi: number, bj: number): number => {
      if (bi < 0 || bj < 0 || bi >= bnx || bj >= bnz) return 1;
      const k = bj * bnx + bi;
      if (steps[k] < 0) steps[k] = !drawn(bi, bj) || onEdge(bi, bj) || fineOf(bi, bj) || underPaving?.[k] ? 1 : blockStep(grid, bi * BLOCK - wi0, bj * BLOCK - wj0, loose);
      return steps[k];
    };
    const full: number[] = [];
    const fine = stage.fineGround || stage.worksCut ? new FineMesh() : null;
    for (let j = cj; j < Math.min(cj + CHUNK, nz - 1); j += BLOCK) {
      for (let i = ci; i < Math.min(ci + CHUNK, nx - 1); i += BLOCK) {
        const bi = i / BLOCK;
        const bj = j / BLOCK;
        if (!drawn(bi, bj)) continue;
        // (What `stepAt` asks below, in its order: a cell's pieces are laid as it is worked out.)
        if (fine)
          for (const [ai, aj] of [[bi, bj], [bi - 1, bj], [bi + 1, bj], [bi, bj - 1], [bi, bj + 1]])
            if (ai >= 0 && aj >= 0 && ai < bnx && aj < bnz && (aj * bnx + ai === bj * bnx + bi || (steps[aj * bnx + ai] < 0 && drawn(ai, aj) && !onEdge(ai, aj)))) yield* makeFine(ai, aj);
        const own = fine && fineOf(bi, bj);
        if (own)
          own.forEach((c, k) => {
            const li = i - wi0 + (k % BLOCK);
            const lj = j - wj0 + Math.floor(k / BLOCK);
            const v = lj * lnx + li;
            if (c && 'pieces' in c) addCut(fine, c, stage.ox + (wi0 + li) * CELL, stage.oz + (wj0 + lj) * CELL, [v, v + 1, v + lnx, v + lnx + 1], grid);
            else if (c) fine.add(c, stage.ox + (wi0 + li) * CELL, stage.oz + (wj0 + lj) * CELL, [v, v + 1, v + lnx, v + lnx + 1], grid);
          });
        blockTriangles(full, lnx, i - wi0, j - wj0, Math.min(BLOCK, nx - 1 - i), Math.min(BLOCK, nz - 1 - j), stepAt(bi, bj), [stepAt(bi - 1, bj), stepAt(bi + 1, bj), stepAt(bi, bj - 1), stepAt(bi, bj + 1)], own ? (p, q) => !!own[(q - j + wj0) * BLOCK + p - i + wi0] : undefined);
      }
      yield;
    }
    const more = fine ? fine.pos.length / 3 : 0;
    if (full.length || more) {
      // Keep only the vertices the triangles use. (Typed arrays rather than a
      // Map: chunks are built while driving, and their garbage adds up.)
      const local = new Int32Array(ln).fill(-1);
      const used = new Int32Array(ln);
      let nUsed = 0;
      const extra = fine && more ? fine.idx : [];
      const idx = ln + more > 65535 ? new Uint32Array(full.length + extra.length) : new Uint16Array(full.length + extra.length);
      for (let t = 0; t < full.length; t++) {
        const l = full[t];
        let k = local[l];
        if (k < 0) {
          k = local[l] = nUsed;
          used[nUsed++] = l;
        }
        idx[t] = k;
      }
      const pos = new Float32Array((nUsed + more) * 3);
      const nor = new Float32Array((nUsed + more) * 3);
      const col = new Float32Array((nUsed + more) * 3);
      const mix = new Float32Array((nUsed + more) * 2);
      for (let k = 0; k < nUsed; k++) {
        const l = used[k];
        pos[k * 3] = stage.ox + (wi0 + (l % lnx)) * CELL;
        pos[k * 3 + 1] = height[l];
        pos[k * 3 + 2] = stage.oz + (wj0 + Math.floor(l / lnx)) * CELL;
        for (let c = 0; c < 3; c++) {
          nor[k * 3 + c] = gNor[l * 3 + c];
          col[k * 3 + c] = gCol[l * 3 + c];
        }
        mix[k * 2] = gMix[l * 2];
        mix[k * 2 + 1] = gMix[l * 2 + 1];
      }
      if (fine && more) {
        pos.set(fine.pos, nUsed * 3);
        nor.set(fine.nor, nUsed * 3);
        col.set(fine.col, nUsed * 3);
        mix.set(fine.mix, nUsed * 2);
        for (let t = 0; t < extra.length; t++) idx[full.length + t] = nUsed + extra[t];
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 2));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((nUsed + more) * 2), 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeBoundingSphere();
      releaseAfterUpload(geo);
      out.add(new THREE.Mesh(geo, terrainMat));
      yield;
    }
    // Skirt along the corridor's edge so no gap shows where the far land meets it.
    const sp: number[] = [];
    const edge = (i0: number, j0: number, di: number, dj: number, n: number) => {
      for (let k = 0; k < n; k++) {
        const ia = i0 + di * k;
        const ja = j0 + dj * k;
        const ib = ia + di;
        const jb = ja + dj;
        const xa = stage.ox + ia * CELL;
        const za = stage.oz + ja * CELL;
        const xb = stage.ox + ib * CELL;
        const zb = stage.oz + jb * CELL;
        const ya = H[ja * nx + ia];
        const yb = H[jb * nx + ib];
        sp.push(xa, ya, za, xb, yb, zb, xa, ya - 12, za, xb, yb, zb, xb, yb - 12, zb, xa, ya - 12, za);
      }
    };
    for (let j = cj; j < Math.min(cj + CHUNK, nz - 1); j += BLOCK)
      for (let i = ci; i < Math.min(ci + CHUNK, nx - 1); i += BLOCK) {
        const bi = i / BLOCK;
        const bj = j / BLOCK;
        if (!drawn(bi, bj)) continue;
        const w = Math.min(BLOCK, nx - 1 - i);
        const h = Math.min(BLOCK, nz - 1 - j);
        if (!drawn(bi, bj - 1)) edge(i, j, 1, 0, w);
        if (!drawn(bi, bj + 1)) edge(i, j + h, 1, 0, w);
        if (!drawn(bi - 1, bj)) edge(i, j, 0, 1, h);
        if (!drawn(bi + 1, bj)) edge(i + w, j, 0, 1, h);
      }
    if (sp.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
      const n = sp.length / 3;
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      colorGeo(geo, skirtCol);
      geo.setAttribute('aMix', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      geo.computeBoundingSphere();
      releaseAfterUpload(geo);
      out.add(new THREE.Mesh(geo, skirtMat));
    }
    return out;
  };
  {
    const list: TerrainChunk[] = [];
    for (let cj = 0; cj < nz - 1; cj += CHUNK)
      for (let ci = 0; ci < nx - 1; ci += CHUNK) {
        let any = false;
        for (let bj = cj / BLOCK; !any && bj < Math.min(bnz, (cj + CHUNK) / BLOCK); bj++)
          for (let bi = ci / BLOCK; !any && bi < Math.min(bnx, (ci + CHUNK) / BLOCK); bi++) any = drawn(bi, bj);
        if (any) list.push({ x: stage.ox + (ci + CHUNK / 2) * CELL, z: stage.oz + (cj + CHUNK / 2) * CELL, build: () => buildChunk(ci, cj) });
      }
    // Out to where the haze is all but solid, plus the reach of a chunk's corner.
    const terrain = new TerrainStream(root, list, Math.max(MIN_STREAM, b.fogFar * reach * 1.6 + CHUNK * CELL * 0.71), reach < 1 ? 120 : 250);
    terrain.prime(stage.xs[stage.startIndex], stage.zs[stage.startIndex]);
    root.userData.terrain = terrain;
  }

  // ---------------------------------------------------------------- terrain (far ring)
  // Out to beyond the haze distance; mountains grow with distance from the stage.
  const x0 = stage.ox;
  const z0 = stage.oz;
  const x1 = stage.ox + W;
  const z1 = stage.oz + H;
  const ext = b.fogFar * 2 * reach;
  const fx0 = Math.floor((x0 - ext) / FAR_CELL) * FAR_CELL;
  const fz0 = Math.floor((z0 - ext) / FAR_CELL) * FAR_CELL;
  const fnx = Math.ceil((x1 + ext - fx0) / FAR_CELL) + 1;
  const fnz = Math.ceil((z1 + ext - fz0) / FAR_CELL) + 1;
  if (!noLand) {
    const hs = new Float32Array(fnx * fnz);
    const inside = new Uint8Array(fnx * fnz);
    for (let j = 0; j < fnz; j++)
      for (let i = 0; i < fnx; i++) {
        const x = fx0 + i * FAR_CELL;
        const z = fz0 + j * FAR_CELL;
        const dx = Math.max(x0 - x, 0, x - x1);
        const dz = Math.max(z0 - z, 0, z - z1);
        const out = Math.hypot(dx, dz);
        const k = j * fnx + i;
        if (x > x0 && x < x1 && z > z0 && z < z1) {
          // Under the detailed corridor it hides 3 m down; out past it, it is the ground.
          const d = road.at(x, z);
          inside[k] = d < nearReach - 40 ? 1 : 0;
          hs[k] = stage.heightAt(x, z) - 3 * (1 - smoothstep(nearReach - 40, nearReach + 30, d));
        } else hs[k] = stage.farHeight(x, z, out);
      }
    // Big chunks: the far land is cheap to draw, but every chunk costs a draw call.
    const CH = 48;
    for (let cj = 0; cj < fnz - 1; cj += CH)
      for (let ci = 0; ci < fnx - 1; ci += CH) {
        const w = Math.min(CH, fnx - 1 - ci);
        const h = Math.min(CH, fnz - 1 - cj);
        const vx = w + 1;
        const vz = h + 1;
        const pos = new Float32Array(vx * vz * 3);
        const nor = new Float32Array(vx * vz * 3);
        const col = new Float32Array(vx * vz * 3);
        const mix = new Float32Array(vx * vz * 2);
        const idx: number[] = [];
        const nv = new THREE.Vector3();
        for (let j = 0; j < vz; j++)
          for (let i = 0; i < vx; i++) {
            const gi = ci + i;
            const gj = cj + j;
            const x = fx0 + gi * FAR_CELL;
            const z = fz0 + gj * FAR_CELL;
            const g = gj * fnx + gi;
            const y = hs[g];
            const hl = hs[gj * fnx + Math.max(0, gi - 1)];
            const hr = hs[gj * fnx + Math.min(fnx - 1, gi + 1)];
            const hd = hs[Math.max(0, gj - 1) * fnx + gi];
            const hu = hs[Math.min(fnz - 1, gj + 1) * fnx + gi];
            nv.set(hl - hr, 2 * FAR_CELL, hd - hu).normalize();
            const k = (j * vx + i) * 3;
            pos[k] = x;
            pos[k + 1] = y;
            pos[k + 2] = z;
            nor[k] = nv.x;
            nor[k + 1] = nv.y;
            nor[k + 2] = nv.z;
            const curv = (4 * y - hl - hr - hd - hu) / FAR_CELL ** 2 * 4;
            const [m0, m1] = groundAt(x, z, y, nv.y, 1e9, tmp, ROAD_HALF, curv);
            // Distant forest patches read as darker ground.
            const f = stage.forestAt(x, z);
            if (f > 0) tmp.lerp(new THREE.Color(b.treeColor), f * 0.7 * (b.groundKind === 'snow' ? 0.6 : 1));
            col[k] = tmp.r;
            col[k + 1] = tmp.g;
            col[k + 2] = tmp.b;
            mix[(j * vx + i) * 2] = m0;
            mix[(j * vx + i) * 2 + 1] = m1;
          }
        for (let j = 0; j < h; j++)
          for (let i = 0; i < w; i++) {
            const g = (cj + j) * fnx + ci + i;
            if (inside[g] && inside[g + 1] && inside[g + fnx] && inside[g + fnx + 1]) continue;
            const a = j * vx + i;
            idx.push(a, a + vx, a + 1, a + 1, a + vx, a + vx + 1);
          }
        if (!idx.length) continue;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 2));
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vx * vz * 2), 2));
        geo.setIndex(idx);
        geo.computeBoundingSphere();
        releaseAfterUpload(geo);
        root.add(new THREE.Mesh(geo, terrainMat));
      }
  }

  // ---------------------------------------------------------------- water
  if (water !== null && b.water) {
    // (Open over a quarry that goes below it. Its corners are measured from the middle, as the plain sheet's are.)
    const [cx, cz, hx, hz] = [fx0 + (fnx * FAR_CELL) / 2, fz0 + (fnz * FAR_CELL) / 2, (fnx * FAR_CELL) / 2, (fnz * FAR_CELL) / 2];
    const open = stage.dryRows();
    const sheet = open.length ? waterSheet(-hx, hx, -hz, hz, open.map(([p, q, z]) => [p - cx, q - cx, z - cz])) : new THREE.PlaneGeometry(fnx * FAR_CELL, fnz * FAR_CELL).rotateX(-Math.PI / 2);
    const geo = colorGeo(sheet, b.water.color);
    const m = new THREE.Mesh(geo, retroMaterial({ water: true, gloss: b.water.ice ? 0.15 : 1 }));
    m.position.set(fx0 + (fnx * FAR_CELL) / 2, water, fz0 + (fnz * FAR_CELL) / 2);
    root.add(m);
  }

  // ---------------------------------------------------------------- road ribbon
  {
    const step = 2;
    const rows = Math.floor((stage.length - 1) / step) + 1;
    const C = 7;
    const verts: DV[] = [];
    const rc = new THREE.Color(b.roadColor);
    const rc2 = new THREE.Color(b.roadColor2);
    const iceCol = new THREE.Color(0xb8cede);
    const grassCol = new THREE.Color(b.grassColor).lerp(verge, 0.35);
    const brokenCol = new THREE.Color(b.roadColor2).multiplyScalar(0.78);
    const tarmacCol = new THREE.Color(b.roadKind === 'snow' ? b.roadColor : 0x5c5c60);
    const leafCol = new THREE.Color(b.season === 'autumn' ? 0xa0582a : 0xd8c8a0);
    const pal = paletteFor(b);
    const surfA = new THREE.Color();
    const surfB = new THREE.Color();
    const blend = new THREE.Color();
    const deckCol = new THREE.Color();
    const dirtCol = new THREE.Color(b.roadColor).multiplyScalar(0.85);
    const slushCol = new THREE.Color(0xd0d4da);
    const bridgeAtRow = (i: number) => stage.bridges.find((br) => Math.abs(br.i - i) <= br.half + 1);
    const rural = b.roadKind === 'gravel' || b.roadKind === 'hardpack';
    // Loose roads wear two darker wheel tracks.
    const rut = b.roadKind === 'tarmac' ? 1 : RUT;
    const inTown = (i: number) => !!stage.town && i >= stage.town[0] && i <= stage.town[1];
    const onBridge = (i: number) => stage.bridges.some((br) => Math.abs(br.i - i) <= br.half + 1);
    const overGap = (i: number) => stage.bridges.some((br) => Math.abs(br.i - i) <= br.half - 2);
    void pal;
    // Painted lines (era-2 lands): into the ribbon's own meshes, on the paved parts.
    const lines = hasLines(b) ? new RoadLines(stage, () => (stage.fabric ? [stage.fabric] : [])) : null;
    const lineRows: LineRow[] = [];
    for (let r = 0; r < rows; r++) {
      const i = r * step;
      const px = stage.xs[i];
      const pz = stage.zs[i];
      const sx = -stage.dzs[i];
      const sz = stage.dxs[i];
      const hw = stage.hw[i];
      // Ragged edges: the loose verge wanders in and out a little.
      const jl = fbm(i / 9, 1.1, b.seed + 71, 2) * 0.5;
      const jr = fbm(i / 9, 4.7, b.seed + 71, 2) * 0.5;
      const half = hw + 0.9;
      const cols = [-(half + jl), -(hw + jl * 0.35), -hw * 0.45, 0, hw * 0.45, hw + jr * 0.35, half + jr];
      const town = inTown(i);
      const bridge = onBridge(i);
      // Surface changes: blend the colour over a few metres either side.
      const kind = stage.roadKindAt(i);
      if (kind) {
        surfA.setHex(0);
        surfB.setHex(0);
        for (const d of [-6, -2, 2, 6]) {
          const look = ROAD_LOOK[stage.roadKindAt(Math.max(0, i + d)) ?? kind];
          const dim = b.road.grip < 0.75 ? 0.82 : 1;
          surfA.add(blend.setHex(look.color).multiplyScalar(0.25 * dim));
          surfB.add(blend.setHex(look.color2).multiplyScalar(0.25 * dim));
        }
      }
      const tunnel = stage.tunnelIdx(i);
      // Grass up the middle of narrow lanes, fading in as the road tightens.
      const lane = rural && !town && !bridge ? smoothstep(3.3, 2.9, hw) : 0;
      const rough = stage.rough[i];
      // Bridge decks are narrower than the road and its loose edges: keep on them.
      const deckHalf = bridge ? Math.min(...stage.bridges.filter((br) => Math.abs(br.i - i) <= br.half + 1).map((br) => br.deck)) + 0.35 : Infinity;
      if (bridge) cols.forEach((o, c) => (cols[c] = Math.max(-deckHalf, Math.min(deckHalf, o))));
      for (let c = 0; c < C; c++) {
        const x = px + sx * cols[c];
        const z = pz + sz * cols[c];
        const edge = c === 0 || c === C - 1;
        const n = fbm(x / 12, z / 12, b.seed + 11, 2) * 0.5 + 0.5;
        tmp.copy(kind ? surfA : rc).lerp(kind ? surfB : rc2, n);
        if (town) tmp.lerp(tarmacCol, 0.85);
        if (bridge) {
          // Paved, with whatever the weather and the land have left on it:
          // least in the wheel tracks, most against the parapets.
          deckCol.setHex(DECK_LOOK[bridgeAtRow(i)!.paved]).multiplyScalar(0.94 + 0.12 * n);
          const cover = edge ? 1 : c === 1 || c === C - 2 ? 0.9 : c === 3 ? 0.65 : 0.3;
          const patch = smoothstep(-0.35, 0.45, fbm(x / 4, z / 4, b.seed + 19, 2));
          if (b.roadKind === 'snow') deckCol.lerp(tmp, 0.55 + 0.4 * cover);
          else {
            if (b.wet) deckCol.multiplyScalar(1 - 0.28 * b.wet);
            if (b.precip === 'snow') deckCol.lerp(slushCol, (0.2 + 0.6 * cover) * (0.5 + 0.5 * patch));
            else if (b.roadKind !== 'tarmac') deckCol.lerp(dirtCol, (b.precip === 'rain' || (b.damp ?? 0) > 0.3 ? 1 : 0.8) * cover * (0.6 + 0.4 * patch));
          }
          tmp.copy(deckCol);
        }
        if (edge && !bridge) tmp.lerp(verge, 0.7);
        else if (stage.iceAt(x, z)) tmp.lerp(iceCol, 0.5);
        else if (bridge) {
          if ((b.leaves ?? 0) > 0) tmp.lerp(leafCol, (b.leaves ?? 0) * 0.35 * smoothstep(0.05, 0.5, fbm(x / 5, z / 5, b.seed + 17, 2)) * (c === 3 ? 0.4 : 1));
        } else if (!town) {
          // Broken, patched stretches and fallen leaves / dust.
          if (rough > 0.4) tmp.lerp(brokenCol, (rough - 0.4) * 0.9 * (fbm(x / 3, z / 3, b.seed + 13, 2) * 0.5 + 0.5));
          if ((b.leaves ?? 0) > 0) tmp.lerp(leafCol, (b.leaves ?? 0) * 0.45 * smoothstep(0.05, 0.5, fbm(x / 5, z / 5, b.seed + 17, 2)) * (c === 3 ? 0.4 : 1));
          if (lane && c === 3) tmp.lerp(grassCol, 0.6 * lane);
        }
        // The loose edge darkens toward the verge.
        if (!bridge && (c === 1 || c === C - 2)) tmp.lerp(verge, 0.22);
        if ((c === 2 || c === 4) && !town && !bridge) tmp.multiplyScalar(kind === 'tarmac' ? 1 : rut);
        // Brake streaks in the wheel tracks before slow corners, and the line worn through them.
        if (!town && !bridge && stage.brake) {
          if (c === 2 || c === 4) tmp.multiplyScalar(1 - ((kind ?? b.roadKind) === 'tarmac' ? 0.32 : LOOSE_BRAKE) * stage.brake[i]);
          const cut = stage.cut[i];
          const loose = (kind ?? b.roadKind) !== 'tarmac';
          if (cut !== 0 && loose) {
            const inside = cut > 0 ? 1 : 5;
            const outside = cut > 0 ? 5 : 1;
            if (c === inside || c === (cut > 0 ? 2 : 4)) tmp.multiplyScalar(1 - 0.18 * Math.abs(cut));
            // Loose stones thrown to the outside.
            if (c === outside) tmp.lerp(rc2, 0.35 * Math.abs(cut)).multiplyScalar(1 + 0.12 * Math.abs(cut));
          }
        }
        if (tunnel) tmp.multiplyScalar(0.45);
        tmp.multiplyScalar(shadeAt(x, z));
        verts.push({ x, z, a: [tmp.r, tmp.g, tmp.b, (cols[c] + half) / (2 * half), i / 18] });
      }
      if (lines) lineRows.push({ i, x: px, z: pz, sx, sz, hw, rgb: verts[verts.length - 4].a, shade: shadeAt(px, pz) * (tunnel ? 0.45 : 1), reach: deckHalf - 0.35 });
    }
    // Wet roads (and ice) pick up sky reflections; tarmac most of all.
    const tarmac = b.roadKind === 'tarmac';
    const sheen = Math.max((b.wet ?? 0) * (tarmac ? 0.5 : 0.35), b.ice ? 0.12 : 0, tarmac ? 0.05 : 0);
    const roadMat = onGround(retroMaterial({ map: T.roadTexture(b.seed + 1, b.roadKind), texGain: 1.65, roadEdge: !stage.city, reflect: sheen, spec: sheen * 1.4 + (tarmac ? 0.1 : 0), gloss: 40 }), 2);
    const townMat = stage.town && !tarmac && b.roadKind !== 'snow' ? onGround(retroMaterial({ map: T.roadTexture(b.seed + 2, 'tarmac'), texGain: 1.65, roadEdge: true, reflect: Math.max(0.05, (b.wet ?? 0) * 0.5), spec: 0.12 + (b.wet ?? 0) * 0.6, gloss: 40 }), 2) : roadMat;
    const piece = 60; // rows per mesh: each is a draw call
    const kindMats = new Map<string, THREE.Material>();
    // A deck is paved right to its sides: no loose, broken edge.
    const kindMat = (k: keyof typeof ROAD_LOOK, deck = false) => {
      const key = deck ? 'deck' : k;
      let m = kindMats.get(key);
      if (!m) {
        const paved = sealed(k);
        const wet = (b.wet ?? 0) * (paved ? 0.5 : 0.3);
        kindMats.set(key, (m = onGround(retroMaterial({ map: T.roadTexture(b.seed + 3, ROAD_LOOK[k].texture), texGain: 1.65, roadEdge: !deck, reflect: Math.max(wet, paved ? 0.05 : 0.0001), spec: wet * 1.4 + (paved ? 0.12 : 0.0001), gloss: 40 }), 2)));
      }
      return m;
    };
    // Pieces of the ribbon end where the surface changes.
    const cuts = new Set<number>([0, rows - 1]);
    for (let r = piece; r < rows - 1; r += piece) cuts.add(r);
    for (const pv of stage.paving) cuts.add(Math.max(0, Math.min(rows - 1, Math.round(pv.from / step))));
    // ...and where it runs on to a bridge deck and off it again.
    // ...and where it leaves the ground for a raised road, drawn apart (cityMesh.ts).
    // ...or a works, whose floors are its road (worksScene.ts).
    const raised = (r: number) => !!stage.decks?.parts.some((e) => r * step >= e.a - 1 && (r + 1) * step <= e.b + 1) || stage.onWorks(r * step + 1);
    for (let r = 1; r < rows; r++) if (raised(r) !== raised(r - 1)) cuts.add(r);
    for (let r = 1; r < rows; r++) if (onBridge(r * step) !== onBridge((r - 1) * step)) cuts.add(onBridge(r * step) ? r : r - 1);
    const ends = [...cuts].sort((p, q) => p - q);
    for (let e = 0; e < ends.length - 1; e++) {
      const r0 = ends[e];
      const r1 = ends[e + 1];
      if (raised(r0)) continue;
      const drape = new Drape(stage, ROAD_LIFT, [3, 2], 0.018);
      for (let r = r0; r < r1; r++) {
        // Over the gap the road rides the deck; at the ends the ground carries it.
        const deck = overGap(r * step) || overGap((r + 1) * step);
        // Under an overpass, the road below it.
        drape.level = stage.ys[r * step] + 0.5;
        for (let c = 0; c < C - 1; c++) {
          const a = verts[r * C + c];
          const b2 = verts[r * C + c + 1];
          const cc = verts[(r + 1) * C + c];
          const d = verts[(r + 1) * C + c + 1];
          if (deck) {
            // Bridge decks are not part of the ground grid.
            // Same lift as the draped road, or the step between them shows.
            drape.flat(a, b2, cc, 0.03);
            drape.flat(b2, d, cc, 0.03);
          } else {
            drape.tri(a, b2, cc);
            drape.tri(b2, d, cc);
          }
        }
        if (lines && (stage.roadKindAt(r * step) ?? b.roadKind) === 'tarmac' && !stage.pavedAt?.(r * step)) lines.paint(drape, b, lineRows[r], lineRows[r + 1], deck ? 0.03 + 0.012 : undefined);
      }
      const midI = ((r0 + r1) >> 1) * step;
      const mk = stage.roadKindAt(midI);
      // Decks wear the paved texture (their colour says tarmac or concrete); snow covers them.
      const decked = onBridge(r0 * step) && onBridge(r1 * step) && b.roadKind !== 'snow';
      root.add(new THREE.Mesh(drape.geometry(['color', 'uv']), decked ? kindMat('tarmac', true) : inTown(midI) ? townMat : mk ? kindMat(mk) : roadMat));
    }

    // ---- verge: a band that follows the road edge, through the ditch and into
    // the surrounding ground, where it matches the terrain exactly.
    const vergeMat = onGround(retroMaterial(ground), 1);
    // The ground's look at the cells the verge meets, worked out as needed
    // (the terrain itself is built later, a chunk at a time).
    const looks = new Map<number, number>();
    let lCol = new Float32Array(3 * 4096);
    let lMix = new Float32Array(2 * 4096);
    const lookIdx = (i: number, j: number): number => {
      const g = j * nx + i;
      let k = looks.get(g);
      if (k === undefined) {
        k = looks.size;
        if (k * 3 >= lCol.length) {
          const c = new Float32Array(lCol.length * 2);
          c.set(lCol);
          lCol = c;
          const m = new Float32Array(lMix.length * 2);
          m.set(lMix);
          lMix = m;
        }
        cellLook(i, j, null, lCol, lMix, k);
        looks.set(g, k);
      }
      return k;
    };
    const fromGrid = (x: number, z: number): number[] => {
      const fx = (x - stage.ox) / CELL;
      const fz = (z - stage.oz) / CELL;
      const i = Math.floor(fx);
      const j = Math.floor(fz);
      const q = [lookIdx(i, j), lookIdx(i + 1, j), lookIdx(i, j + 1), lookIdx(i + 1, j + 1)];
      const at = (arr: Float32Array, n: number, k: number) => sampleGrid([arr[q[0] * n + k], arr[q[1] * n + k], arr[q[2] * n + k], arr[q[3] * n + k]], 1, 0, 2, fx - i, fz - j);
      return [at(lCol, 3, 0), at(lCol, 3, 1), at(lCol, 3, 2), at(lMix, 2, 0), at(lMix, 2, 1)];
    };
    const vergeRow = (r: number, side: number): DV[] => {
      const i = r * step;
      const hw = stage.hw[i];
      const half = hw + 0.9 + fbm(i / 9, side < 0 ? 1.1 : 4.7, b.seed + 71, 2) * 0.5;
      const at = (off: number): [number, number] => [stage.xs[i] - stage.dzs[i] * off * side, stage.zs[i] + stage.dxs[i] * off * side];
      tmp.copy(stage.siteOf(i) ? yardCol : verge).multiplyScalar(shadeAt(...at(half)));
      return vergeSection(side, hw, half, fbm(i / 5, side * 3.3, b.seed + 73, 2) * 0.35, at, fromGrid, tmp);
    };
    for (const side of [-1, 1]) {
      for (let r0 = 0; r0 < rows - 1; r0 += piece) {
        const drape = new Drape(stage, 0.012, [3, 2]);
        let prev = vergeRow(r0, side);
        for (let r = r0; r < Math.min(rows - 1, r0 + piece); r++) {
          const next = vergeRow(r + 1, side);
          const i = r * step;
          drape.level = stage.ys[i] + 0.5;
          if (!stage.city && !stage.siteOf(i) && !stage.siteOf(i + step) && !onBridge(i) && !onBridge(i + step) && !inTown(i) && !stage.tunnelIdx(i) && !alongCreek(stage, prev, next) && !((stage.fabric?.kerbs || stage.fabric?.fronts) && pavedSide(stage.fabric, side, i, i + step))) strip(drape, prev, next);
          prev = next;
        }
        if (drape.idx.length) root.add(new THREE.Mesh(drape.geometry(['color', 'aMix']), vergeMat));
      }
    }
  }

  // ---------------------------------------------------------------- brake ruts
  {
    const loose = (i: number) => !sealed(stage.roadKindAt(i) ?? b.roadKind);
    addWearRuts(root, stage, 0, stage.length - 1, (i) => {
      if (!loose(i) || stage.tunnelIdx(i) || (stage.town && i >= stage.town[0] && i <= stage.town[1]) || stage.bridges.some((br) => Math.abs(br.i - i) <= br.half + 1)) return null;
      return { brake: stage.brake[i], cut: stage.cut[i], hw: stage.hw[i] };
    }, wearRutMaterial(b.roadKind === 'snow'), b.seed);
  }

  // (V1: nothing grows on the pavements and side streets of the industrial towns.)
  // (P1: nor in Japan: on its fronts, side streets and stone streets, half a tuft's width past their edges.)
  const jp = b.family === 'japan';
  const bare = (b.family === 'industrial' || b.family === 'japan') && stage.fabric ? (x: number, z: number) => pavedTown(stage.fabric!, stage, stage.fabricIndex.plotsNear(x, z, 16), x, z, jp ? 0.35 : 0) || (jp && !!stage.pavedAt && !Number.isNaN(pavingAt(stage, x, z))) : null;

  // ---------------------------------------------------------------- trees & bushes
  {
    // Every kind of tree, and the undergrowth, from one shared texture: one
    // draw call per cell however mixed the woods.
    const texs: THREE.Texture[] = [];
    const cardsOf = new Map<Species, number[]>();
    for (const sp of CARD_ORDER) {
      if (sp === 'jungle' && !jungleAsCards()) continue;
      if (!trees.some((t) => t.sp === sp)) continue;
      const own = treeCardTextures(b, sp);
      cardsOf.set(sp, own.map((_, k) => texs.length + k));
      texs.push(...own);
    }
    const bushCard = texs.length;
    texs.push(japanSnow(b) ? snowBushes(b)[0] : T.shrubCard(b.seed + 9, b.groundKind === 'snow' ? 0x3a4a3a : b.season === 'autumn' ? 0x7a6a2a : 0x46682a, false));
    const atlas = T.packCards(texs);
    for (const t of texs) t.dispose();
    const cardMat = retroMaterial({ map: atlas.tex, cards: true, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1 });
    const all: CardInst[] = [];
    const seen = new Map<Species, number>();
    const giants: Inst[] = [];
    for (const t of trees) {
      if (t.sp === 'jungle' && !jungleAsCards()) {
        giants.push(t);
        continue;
      }
      const own = cardsOf.get(t.sp)!;
      // Alternate the variants, as each used to be drawn from its own list.
      const n = seen.get(t.sp) ?? 0;
      seen.set(t.sp, n + 1);
      const [w, h] = TREE_DIM[t.sp];
      all.push({ ...t, card: atlas.rects[own[n % own.length]], w, h, wind: TREE_WIND[t.sp] });
    }
    // Small undergrowth bushes along forest edges.
    if (b.species.leafy || b.species.pine || stage.rails.some((rl) => rl.kind === 'hedge')) {
      const list: Inst[] = [];
      const n = b.species.leafy || b.species.pine ? Math.round(1800 * quality * (b.groundKind === 'snow' ? 0.4 : 1)) : 0;
      for (let k = 0; k < n; k++) {
        const i = Math.floor(rng() * stage.length);
        const side = rng() < 0.5 ? -1 : 1;
        const off = stage.halfAt(i) + 3 + Math.pow(rng(), 1.3) * 40;
        const x = stage.xs[i] - stage.dzs[i] * side * off + (rng() - 0.5) * 3;
        const z = stage.zs[i] + stage.dxs[i] * side * off + (rng() - 0.5) * 3;
        if (stage.clearance(x, z) < 2.5 || !dry(x, z) || stage.fieldAt(x, z) || stage.inTown(x, z, 20) || sandAt(x, z) > 0.3 || clearSpot(x, z) || bare?.(x, z)) continue;
        list.push({ x, z, y: stage.heightAt(x, z) - 0.1, rot: rng() * 6.28, s: 0.6 + rng() * 0.7, bright: 0.75 + rng() * 0.35 });
      }
      // Hedgerows along some field edges.
      for (const rl of stage.rails) {
        if (rl.kind !== 'hedge') continue;
        for (let k = 0; k < rl.pts.length; k++) {
          const p = rl.pts[k];
          list.push({ x: p.x, z: p.z, y: stage.heightAt(p.x, p.z) - 0.15, rot: rng() * 6.28, s: 1.05 + rng() * 0.35, sy: 1.2 + rng() * 0.3, bright: 0.7 + rng() * 0.25 });
        }
      }
      for (const it of list) all.push({ ...it, card: atlas.rects[bushCard], w: 2.4, h: 1.6, wind: 0.6 });
    }
    // Big cells: a tree is a handful of triangles, a draw call is what costs.
    const cards = instancedCards(root, cardMat, all, TREE_CELL);
    // (`trees` carry their species; the undergrowth added since does not.)
    cacti.attach(root, (x, z) => stage.heightAt(x, z));
    cacti.register(root, all, cards, (owner, at, parts) => knock.add(owner, 'cactus', at, parts));
    if (giants.length) instancedJungle(root, buildJungleKit(b), giants, TREE_CELL, (x, z) => stage.heightAt(x, z));
  }

  // ---------------------------------------------------------------- grass & flowers
  {
    const n = Math.round(18000 * quality * b.grass);
    const plain: Inst[] = [];
    const flowery: Inst[] = [];
    for (let k = 0; k < n; k++) {
      const i = Math.floor(rng() * stage.length);
      const side = rng() < 0.5 ? -1 : 1;
      const far = rng() < 0.3;
      const off = stage.halfAt(i) + 0.8 + (far ? 10 + rng() * 50 : Math.pow(rng(), 1.7) * 14);
      const x = stage.xs[i] - stage.dzs[i] * side * off + (rng() - 0.5) * 2;
      const z = stage.zs[i] + stage.dxs[i] * side * off + (rng() - 0.5) * 2;
      if (stage.clearance(x, z) < 0.6 || !dry(x, z, 0.2) || rng() < sandAt(x, z) * 0.95 || clearSpot(x, z)) continue;
      const fld = stage.fieldAt(x, z);
      if (fld && fld.kind !== 2) continue;
      if (stage.town && stage.inTown(x, z, stage.halfAt(i) + 4)) continue;
      stage.normalAt(x, z, nrm);
      if (nrm.y < 0.75) continue;
      // Thin out under dense forest.
      if (rng() < stage.forestAt(x, z) * 0.6) continue;
      if (bare?.(x, z)) continue;
      const it = { x, z, y: stage.heightAt(x, z) - 0.05, rot: rng() * 3.14, s: 0.6 + rng() * 0.8, sy: 0.7 + rng() * 0.6, bright: 0.62 + rng() * 0.35 };
      if (b.flowers && rng() < 0.18) flowery.push(it);
      else plain.push(it);
    }
    const geo = crossCard(0.8, 0.5, 2);
    const mk = (flowers: boolean, seed: number) =>
      retroMaterial({ map: T.tuftCard(seed, b.grassColor, flowers, b.flowerColors, b.groundKind === 'snow'), alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1.6 });
    instanced(root, geo, mk(false, b.seed + 31), plain, 120);
    if (flowery.length) instanced(root, geo, mk(true, b.seed + 32), flowery, 120);

    // Vineyards: rows of vines on their wires, green in summer, gold in autumn, bare in winter.
    const vineyards = stage.fields.filter((f) => f.kind === 3);
    if (vineyards.length) {
      const vines: Inst[] = [];
      const cap = Math.round(24000 * quality);
      for (const f of vineyards) {
        const nxs = -f.uz;
        const nzs = f.ux;
        for (let u = -f.hd + 1.5; u < f.hd - 1; u += 2.8)
          for (let t = -f.hl + 1; t < f.hl - 1 && vines.length < cap; t += quality < 0.7 ? 1.9 : 1.3) {
            const x = f.cx + f.ux * t + nxs * u;
            const z = f.cz + f.uz * t + nzs * u;
            vines.push({ x, z, y: stage.heightAt(x, z) - 0.05, rot: Math.atan2(f.ux, f.uz) + (rng() - 0.5) * 0.3, s: 0.62 + rng() * 0.12, sy: 0.85 + rng() * 0.2, bright: 0.8 + rng() * 0.3 });
          }
      }
      const leaf = b.groundKind === 'snow' || b.season === 'winter' ? 0x5a4636 : b.season === 'autumn' ? 0xc0782a : b.season === 'spring' ? 0x7aa83a : 0x4e7e2a;
      instanced(root, crossCard(2.4, 1.6, 2), retroMaterial({ map: T.shrubCard(b.seed + 35, leaf, b.season === 'winter'), alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 0.4 }), vines, TREE_CELL);
    }

    // Crops standing in rows on the fields (not after harvest or under snow).
    const growing = b.groundKind !== 'snow' && b.season !== 'autumn';
    if (growing && stage.fields.length) {
      const crops: Inst[] = [];
      const crops2: Inst[] = [];
      const cap = Math.round(36000 * quality);
      const spacing = quality < 0.7 ? 2.2 : 1.5;
      for (const f of stage.fields) {
        if (f.kind >= 2) continue;
        const nxs = -f.uz;
        const nzs = f.ux;
        for (let u = -f.hd + 1; u < f.hd - 1 && crops.length + crops2.length < cap; u += 3.25) {
          for (let t = -f.hl + 1; t < f.hl - 1; t += spacing) {
            const x = f.cx + f.ux * (t + (rng() - 0.5) * 0.6) + nxs * (u + (rng() - 0.5) * 0.5);
            const z = f.cz + f.uz * (t + (rng() - 0.5) * 0.6) + nzs * (u + (rng() - 0.5) * 0.5);
            const it = { x, z, y: stage.heightAt(x, z) - 0.05, rot: rng() * 3.14, s: 1.3 + rng() * 0.4, sy: 1.2 + rng() * 0.5, bright: 0.75 + rng() * 0.3 };
            (f.kind === 1 ? crops2 : crops).push(it);
          }
        }
      }
      const cropMat = (hex: number, seed: number) => retroMaterial({ map: T.tuftCard(seed, hex, false, undefined, b.groundKind === 'snow'), alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1.2 });
      if (crops.length) instanced(root, geo, cropMat(b.fieldColor, b.seed + 33), crops, 240);
      if (crops2.length) instanced(root, geo, cropMat(b.season === 'spring' ? 0xe8d43a : 0x78a03c, b.seed + 34), crops2, 240);
    }
  }

  // ---------------------------------------------------------------- rocks
  {
    const rockGeo = (seed: number) => rockGeometry(seed, b.rockColor);
    const mat = retroMaterial({ map: T.rockTexture(b.seed + 50), texGain: 1.6 });
    const big: Inst[] = [];
    for (const o of stage.obstacles)
      if (o.kind === 'rock') big.push({ x: o.x, z: o.z, y: stage.heightAt(o.x, o.z) - 0.3, rot: (o.x * 1.7) % 6.28, s: o.scale, bright: 0.85 + ((o.z * 3.1) % 1 + 1) % 1 * 0.3 });
    // Pebbles and small stones in the verge (no collision).
    const small: Inst[] = [];
    const ns = stage.city ? 0 : Math.round(1400 * quality * (b.groundKind === 'snow' ? 0.3 : 1));
    for (let k = 0; k < ns; k++) {
      const i = Math.floor(rng() * stage.length);
      const side = rng() < 0.5 ? -1 : 1;
      const off = stage.halfAt(i) + 1.2 + rng() * 9;
      const x = stage.xs[i] - stage.dzs[i] * side * off;
      const z = stage.zs[i] + stage.dxs[i] * side * off;
      if (stage.clearance(x, z) < 1 || stage.tunnelIdx(i, 3)) continue;
      small.push({ x, z, y: stage.heightAt(x, z) - 0.2, rot: rng() * 6.28, s: 0.12 + rng() * 0.25, bright: 0.8 + rng() * 0.4 });
    }
    instanced(root, rockGeo(1), mat, big.filter((_, i) => i % 2 === 0));
    instanced(root, rockGeo(7), mat, big.filter((_, i) => i % 2 === 1));
    instanced(root, rockGeo(3), mat, small);
  }

  // ---------------------------------------------------------------- marker poles
  {
    const poleGeo = colorGeo(new THREE.BoxGeometry(0.12, 1.2, 0.12).translate(0, 0.6, 0), 0xf2f2f2);
    const tipGeo = colorGeo(new THREE.BoxGeometry(0.14, 0.25, 0.14).translate(0, 1.15, 0), 0xd83a2a);
    const refl = colorGeo(new THREE.BoxGeometry(0.15, 0.08, 0.15).translate(0, 0.9, 0), 0x202020);
    const geo = mergeGeometries([poleGeo, tipGeo, refl])!;
    const list: Inst[] = [];
    for (let i = 10; i < stage.length; i += 16) {
      if (stage.city) break; // its walls show where the road runs
      if (stage.siteOf(i, 6)) continue; // as do a site's
      if (stage.town && i > stage.town[0] - 10 && i < stage.town[1] + 10) continue;
      if (stage.bridges.some((br) => Math.abs(br.i - i) < br.half + 4) || stage.tunnelIdx(i, 4)) continue;
      for (const side of [-1, 1]) {
        const off = stage.hw[i] + 1.4;
        const x = stage.xs[i] - stage.dzs[i] * side * off;
        const z = stage.zs[i] + stage.dxs[i] * side * off;
        if (noGrowth(stage, x, z) || inStreet(stage.fabric, stage, x, z)) continue;
        list.push({ x, z, y: stage.heightAt(x, z), rot: 0, s: 1 });
      }
    }
    const refs = instanced(root, geo, retroMaterial(), list, 300);
    list.forEach((it, i) => knock.add(root, 'marker', it, [refs[i]]));
  }

  // ---------------------------------------------------------------- rally dressing
  {
    const groundY = (x: number, z: number) => stage.heightAt(x, z);
    const props = stage.props;
    // Chevron boards
    const board = new THREE.PlaneGeometry(1.7, 0.8).translate(0, 1.25, 0.06);
    const boardL = board.clone();
    const uvL = boardL.getAttribute('uv');
    for (let i = 0; i < uvL.count; i++) uvL.setX(i, 1 - uvL.getX(i));
    const chevMat = retroMaterial({ map: T.chevronTexture(), texGain: 1, side: THREE.DoubleSide, retro: true });
    const plainMat = retroMaterial();
    const postGeo = mergeGeometries([
      colorGeo(new THREE.BoxGeometry(0.08, 1.6, 0.08).translate(-0.6, 0.8, 0), 0x3a3a3a),
      colorGeo(new THREE.BoxGeometry(0.08, 1.6, 0.08).translate(0.6, 0.8, 0), 0x3a3a3a),
    ])!;
    const at = (p: Prop, s = 1): Inst => ({ x: p.x, y: p.y ?? groundY(p.x, p.z), z: p.z, rot: p.rot, s });
    for (const [dir, g] of [
      [1, board],
      [-1, boardL],
    ] as const) {
      const list = props.filter((p) => p.kind === 'chevron' && p.dir === dir).map((p) => at(p));
      if (!list.length) continue;
      const faces = instanced(root, colorGeo(g, 0xffffff), chevMat, list, 300);
      const posts = instanced(root, postGeo, plainMat, list, 300);
      list.forEach((it, i) => knock.add(root, 'chevron', it, [faces[i], posts[i]]));
    }

    // Warnings in towns and before side streets (warnSigns.ts).
    if (!stage.city) addWarnings(root, { road: stage, lo: stage.startIndex + 20, hi: stage.finishIndex, notes: stage.notes, fabrics: stage.fabric ? [stage.fabric] : [], town: stage.town, props, rails: stage.rails });

    // Start-area boards
    const boards = props.filter((p) => p.kind === 'board').map((p) => at(p, 1.6));
    if (boards.length) {
      const bgeo = colorGeo(new THREE.PlaneGeometry(2.4, 0.6).translate(0, 1.55 / 1.6 + 0.4, 0.07), 0xffffff);
      const banners = instanced(root, bgeo, retroMaterial({ map: T.bannerTexture('PROJECT RALLY', '#1f3c8a', '#f2c21a'), texGain: 1, side: THREE.DoubleSide }), boards, 300);
      const posts = instanced(root, postGeo, plainMat, boards, 300);
      boards.forEach((it, i) => knock.add(root, 'board', it, [banners[i], posts[i]]));
    }

    addStacks(root, props, groundY, 300, { tires: tireGeometry(), block: blockGeometry(), mat: plainMat });
    // Straw bales
    const bales = props.filter((p) => p.kind === 'bale').map((p) => ({ x: p.x, z: p.z, y: groundY(p.x, p.z) - 0.05, rot: p.rot, s: 1, bright: 0.85 + (p.seed % 7) * 0.04 }));
    if (bales.length) {
      const g = colorGeo(new THREE.CylinderGeometry(0.62, 0.62, 1.25, 10).rotateX(Math.PI / 2).translate(0, 0.6, 0), 0xd8c07a);
      instanced(root, g, retroMaterial({ map: T.strawTexture(b.seed + 60), texGain: 1.6 }), bales, 300);
    }

    // Spectators: clothes take the instance colour; heads/legs stay natural.
    const people = props.filter((p) => p.kind === 'spectator');
    if (people.length) {
      const legs = colorGeo(new THREE.BoxGeometry(0.36, 0.82, 0.22).translate(0, 0.41, 0), 0x2a3040);
      const head = colorGeo(new THREE.BoxGeometry(0.24, 0.26, 0.24).translate(0, 1.6, 0), 0xd8a888);
      const hair = colorGeo(new THREE.BoxGeometry(0.26, 0.08, 0.26).translate(0, 1.74, 0), 0x3a2a1a);
      const rest = mergeGeometries([legs, head, hair])!;
      const torso = colorGeo(new THREE.BoxGeometry(0.46, 0.62, 0.28).translate(0, 1.13, 0), 0xffffff);
      const armsDown = mergeGeometries([
        colorGeo(new THREE.BoxGeometry(0.12, 0.58, 0.14).translate(0.3, 1.12, 0), 0xffffff),
        colorGeo(new THREE.BoxGeometry(0.12, 0.58, 0.14).translate(-0.3, 1.12, 0), 0xffffff),
      ])!;
      const armsUp = mergeGeometries([
        colorGeo(new THREE.BoxGeometry(0.12, 0.6, 0.14).translate(0.3, 1.7, 0), 0xffffff),
        colorGeo(new THREE.BoxGeometry(0.12, 0.58, 0.14).translate(-0.3, 1.12, 0), 0xffffff),
      ])!;
      const jackets = [0xc8202a, 0x1f4aa0, 0xf2c21a, 0x2e8a4a, 0xe8e4da, 0x222222, 0xe86a1a, 0x7a3a9a];
      const restList: Inst[] = [];
      const down: Inst[] = [];
      const up: Inst[] = [];
      for (const p of people) {
        const s = 0.92 + (p.seed % 13) / 13 * 0.16;
        const base = { x: p.x, z: p.z, y: groundY(p.x, p.z), rot: p.rot, s };
        restList.push({ ...base, bright: 0.85 + (p.seed % 5) * 0.05 });
        const it = { ...base, tint: new THREE.Color(jackets[p.seed % jackets.length]) };
        (p.seed % 4 === 0 ? up : down).push(it);
      }
      const mat = retroMaterial();
      const bodies = instanced(root, rest, mat, restList, 300);
      const downs = instanced(root, mergeGeometries([torso, armsDown])!, mat, down, 300);
      const ups = up.length ? instanced(root, mergeGeometries([torso.clone(), armsUp])!, mat, up, 300) : [];
      // (They step out of the car's way: peopleAside.ts.)
      let d = 0;
      let u = 0;
      people.forEach((p, i) => {
        const top = p.seed % 4 === 0 ? ups[u++] : downs[d++];
        aside.add({ owner: root, members: [{ x: p.x, z: p.z }], ground: groundY, yaw: p.rot, draw: drawInstances([bodies[i], top] as InstanceRef[]) });
      });
    }

    // Tape posts and red/white tape
    const tposts = props.filter((p) => p.kind === 'tapePost').map((p) => ({ x: p.x, z: p.z, y: groundY(p.x, p.z), rot: 0, s: 1 }));
    if (tposts.length) {
      const refs = instanced(root, colorGeo(new THREE.BoxGeometry(0.05, 1.0, 0.05).translate(0, 0.5, 0), 0x666666), retroMaterial(), tposts, 300);
      tposts.forEach((it, i) => knock.add(root, 'tapePost', it, [refs[i]]));
    }
    knock.tapeMesh(root, stage.tapes, groundY, retroMaterial({ side: THREE.DoubleSide }));
  }

  // ---------------------------------------------------------------- buildings, barriers, bridges, puddles
  {
    const night = !!b.night;
    const gb = new GB();
    const win = new GB();
    const metal = new GB();
    for (const bd of stage.buildings) {
      const f = footing(stage, bd);
      addBuilding(gb, win, bd, b, f.y, night, f.drop);
    }
    if (stage.decor.length) addDecor(gb, stage.decor, b, (x, z) => stage.groundAt(x, z), night);
    stage.rails.forEach((rl, k) => addRail(gb, metal, rl, stage, b, k * 31 + 7));
    for (const br of stage.bridges) addBridge(gb, br, b, (x, z) => stage.groundAt(x, z));
    const add = (g: GB, mat: THREE.Material) => {
      const geo = g.geometry();
      if (geo) root.add(new THREE.Mesh(geo, mat));
    };
    const atlas = surfaceAtlas();
    add(gb, retroMaterial({ side: THREE.DoubleSide, atlas }));
    add(win, retroMaterial({ unlit: true, side: THREE.DoubleSide, atlas, texGain: night ? 1.6 : 1.9 }));
    add(metal, retroMaterial({ side: THREE.DoubleSide, reflect: 0.25, spec: 0.7, gloss: 30, atlas }));
    // Rivers under the bridges (dry beds where the land has no water).
    if (b.water)
      for (const rv of stage.rivers) {
        if (rv.dry) continue;
        const geo = riverGeometry(rv, b.water.color);
        if (geo) root.add(new THREE.Mesh(geo, retroMaterial({ water: true, gloss: b.water.ice ? 0.15 : 0.8 })));
      }
    addPits(root, stage);
    // Puddles: murky water that reflects the sky (or ice when it freezes).
    if (stage.puddles.length) {
      const pg = new Drape(stage, 0.045, [3]);
      const frozen = !!(b.ice && b.ice.amount > 0);
      const hex = frozen ? 0xa8bccc : new THREE.Color(b.roadColor2).multiplyScalar(0.55).getHex();
      for (const p of stage.puddles) addPuddle(pg, p, hex);
      root.add(new THREE.Mesh(pg.geometry(['color']), onGround(retroMaterial({ water: true, gloss: frozen ? 0.05 : 0.35 }), 3)));
    }
    // Mud in the dips (mud.ts): one mesh for the stage.
    if (stage.mud.count) {
      const geo = mudGeometry(stage, stage.mud.patches, (p) => (p.on ? b.roadColor : b.groundColor));
      if (geo) root.add(mudMesh(geo, mudMaterial()));
    }
    // Round bales on the fields (some wrapped in plastic).
    const rb = stage.props.filter((p) => p.kind === 'roundBale');
    if (rb.length) {
      const g = colorGeo(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 12).rotateZ(Math.PI / 2).translate(0, 0.72, 0), 0xffffff);
      const wraps = [0xd8c07a, 0xd8c07a, 0xd8c07a, 0xe8eae6, 0x2a2a2a];
      const list = rb.map((p) => ({ x: p.x, z: p.z, y: stage.heightAt(p.x, p.z) - 0.05, rot: p.rot, s: 1, tint: new THREE.Color(wraps[p.seed % wraps.length]).multiplyScalar(0.85 + (p.seed % 7) * 0.03) }));
      instanced(root, g, retroMaterial({ map: T.strawTexture(b.seed + 61), texGain: 1.25 }), list, 300);
    }
    // Street lamps (lit at night) and village name boards.
    const lamps = stage.props.filter((p) => p.kind === 'lamp');
    if (lamps.length) {
      const pole = mergeGeometries([
        colorGeo(new THREE.BoxGeometry(0.14, 5, 0.14).translate(0, 2.5, 0), 0x3a3a3e),
        colorGeo(new THREE.BoxGeometry(0.1, 0.1, 1.4).translate(0, 4.9, -0.6), 0x3a3a3e),
      ])!;
      const head = colorGeo(new THREE.BoxGeometry(0.35, 0.18, 0.5).translate(0, 4.78, -1.2), night ? 0xffe2a0 : 0x9a9a9a);
      const list = lamps.map((p) => {
        // Arm reaches over the road.
        const i = stage.nearestIndex(p.x, p.z);
        const rot = i >= 0 ? Math.atan2(p.x - stage.xs[i], p.z - stage.zs[i]) : p.rot;
        return { x: p.x, z: p.z, y: stage.heightAt(p.x, p.z), rot, s: 1 };
      });
      if (night) for (const l of list) passLamp(l.x - Math.sin(l.rot) * 1.2, l.y + 4.7, l.z - Math.cos(l.rot) * 1.2, 0xffd890, 0.9);
      const poles = instanced(root, pole, retroMaterial(), list, 300);
      const heads = instanced(root, head, retroMaterial({ unlit: night }), list, 300);
      list.forEach((it, i) => knock.add(root, 'lamp', it, [poles[i], heads[i]]));
    }
    const signs = stage.props.filter((p) => p.kind === 'sign');
    if (signs.length) {
      const name = villageName(stage.spec.seed);
      const list = signs.map((p) => ({ x: p.x, y: stage.heightAt(p.x, p.z), z: p.z, rot: p.rot, s: 1 }));
      const faces = instanced(root, colorGeo(new THREE.PlaneGeometry(2.2, 0.7).translate(0, 1.7, 0.05), 0xffffff), retroMaterial({ map: T.bannerTexture(name, '#f2c21a', '#111', 192, 48), texGain: 1, side: THREE.DoubleSide }), list, 300);
      const posts = instanced(root, colorGeo(new THREE.BoxGeometry(0.1, 2.0, 0.1).translate(0, 1.0, 0), 0x5a5a5e), retroMaterial(), list, 300);
      list.forEach((it, i) => knock.add(root, 'sign', it, [faces[i], posts[i]]));
    }
  }

  // ---------------------------------------------------------------- seaside
  if (coast) {
    const surfMat = surfMaterial(0.72);
    for (let z = stage.oz; z < stage.oz + H - 4; z += 240) {
      const geo = surfGeometry(coast, (x, zz) => stage.groundAt(x, zz), z, Math.min(z + 240, stage.oz + H - 4), (x, zz) => stage.harborAt(x, zz, 4));
      if (geo) root.add(new THREE.Mesh(geo, surfMat));
    }
    fleet(root, coast, b.seed + 91, stage.oz, stage.oz + H, (x, zz) => stage.harborAt(x, zz, 20));
    const mat = retroMaterial({ side: THREE.DoubleSide });
    for (const p of stage.props) {
      if (p.kind !== 'umbrella') continue;
      const m = new THREE.Mesh(parasol(p.seed), mat);
      m.position.set(p.x, stage.heightAt(p.x, p.z), p.z);
      m.rotation.y = p.rot;
      root.add(m);
      knock.add(root, 'umbrella', { x: p.x, y: m.position.y, z: p.z, rot: p.rot, s: 1 }, [{ mesh: m, index: -1 }]);
    }
    const lh = stage.lighthouse;
    if (lh) {
      const { body, lamp } = lighthouse();
      const y = stage.heightAt(lh.x, lh.z);
      for (const m of [new THREE.Mesh(body, retroMaterial()), new THREE.Mesh(lamp, retroMaterial({ unlit: true }))]) {
        m.position.set(lh.x, y, lh.z);
        root.add(m);
      }
    }
  }

  // ---------------------------------------------------------------- set pieces and landmarks
  addFords(root, stage, stage.fords, (x, z) => {
    const bi = Math.floor((x - stage.ox) / (BLOCK * CELL));
    const bj = Math.floor((z - stage.oz) / (BLOCK * CELL));
    return drawn(bi, bj) && !onEdge(bi, bj);
  });
  addEnds(root, stage);
  addVistas(root, stage);
  addTunnels(root, stage, stage.tunnels);
  addArches(root, stage, stage.arches, rockGeometry, retroMaterial({ map: T.rockTexture(b.seed + 52), texGain: 1.6 }), b);
  // Things that move (windmill sails) are listed for the game loop to turn.
  root.userData.spinners = addLandmarks(root, stage, stage.landmarks);

  addCity(root, stage, quality < 0.7 ? (T.halfTextures() ? 2 : 1) : 0);
  // (Their detail is picked once a frame: main.ts.)
  root.userData.sites = addSites(root, stage);
  if (b.family === 'industrial') (root.userData.terrain as TerrainStream | undefined)?.hideFar(root, b.fogFar * reach * 1.6);

  // ---------------------------------------------------------------- gantries
  const gantry = (index: number, color: number, label: string) => placeGantry(root, stage, index, color, label);
  gantry(stage.startIndex, 0x2a7a3a, 'START');
  stage.checkpoints.forEach((c, i) => (stage.splitMarks[i] === 'boards' ? splitBoards(root, stage, c, 0x2a4a9a, `SPLIT ${i + 1}`) : gantry(c, 0x2a4a9a, `SPLIT ${i + 1}`)));
  gantry(stage.finishIndex, 0xb02a2a, 'FINISH');

  return root;
}

/** A made-up village name from a seed. */
export function villageName(seed: number): string {
  const r = mulberry32(seed * 3 + 1);
  const a = ['KAL', 'BRO', 'VIL', 'MOR', 'SAN', 'LUN', 'HAV', 'TOR', 'BEL', 'ORS', 'GRA', 'FEL'];
  const m = ['', 'LA', 'VE', 'RI', 'AN', 'DE', 'O'];
  const e = ['BY', 'TON', 'VIK', 'DAL', 'ENZ', 'ERA', 'HOLM', 'FORD', 'ILLE', 'STAD'];
  const p = (l: string[]) => l[Math.floor(r() * l.length)];
  return p(a) + p(m) + p(e);
}

export function buildSky(b: Biome): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMaterial(b.cloudiness, b.cloudColor));
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}
