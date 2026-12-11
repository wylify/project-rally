// Trail route markings that stand on the ground: smoke sticks (knock-down
// posts with a smoke canister) and the natural marks (cairns, route flags,
// broken bushes). All geometry is made in code and shared; every builder call
// adds one InstancedMesh per type under `owner`. The smoke itself is smoke.ts,
// tyre tracks are tyreTracks.ts.
//
// The geometries and materials here are shared for the whole run: whoever
// throws a group away must not dispose them (see `marksShared`).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { knock, registerKnockKind } from '../knock';
import type { Part } from '../knock';
import { mulberry32 } from '../noise';
import { retroMaterial } from '../retro';
import { colorGeo } from '../stageMesh';
import type { Inst } from '../stageMesh';
import { gateFacing } from './gates';
import type { Gate, TrailBiome } from './types';

/** Height of a smoke stick, canister included (m). */
export const STICK_HEIGHT = 1.6;
/** Where its smoke comes out, above the ground (m). */
export const SMOKE_BASE = 1.55;

// Sized like a roadside marker post, a little taller.
registerKnockKind('smokeStick', { r: 0.1, h: STICK_HEIGHT, mass: 3, fling: 1.1 });

/** The road under the gates: TrailTrack (or any Track) fits. */
export interface RoadLine {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  /** Unit heading per sample. */
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
}

/** One stick as placed. `smoke.ts` takes these as they are. */
export interface Stick {
  x: number;
  y: number;
  z: number;
  /** Smoke and canister colour. */
  color: number;
  /** Which stick of its gate, seen by a driver coming along the route. */
  side: 'left' | 'right';
  gate: Gate;
  /** The standing copy in the instanced mesh (its matrix goes to zero when knocked over). */
  part: Part;
  /** Its smoke's lean on through the gate (smoke.ts). */
  leanX: number;
  leanZ: number;
}

/** How far a route gate's smoke leans on through it, per unit of wind (smoke.ts LEAN). */
const SMOKE_ON = 0.45;

// ------------------------------------------------------------------ shared kit

interface Kit {
  mat: THREE.ShaderMaterial;
  cloth: THREE.ShaderMaterial;
  stick: THREE.BufferGeometry;
  /** The finish's sticks: chequered boards on both faces. */
  finishStick: THREE.BufferGeometry;
  /** Coloured copies of the stick, for knocked-over ones (a loose mesh has no instance colour). */
  loose: Map<number, THREE.BufferGeometry>;
  cairn: THREE.BufferGeometry;
  flag: THREE.BufferGeometry;
  bush: THREE.BufferGeometry;
}

let kit: Kit | null = null;

function marksKit(): Kit {
  if (kit) return kit;
  return (kit = {
    mat: retroMaterial({ spec: 0.15, gloss: 20 }),
    cloth: retroMaterial({ side: THREE.DoubleSide }),
    stick: stickGeometry(),
    finishStick: finishStickGeometry(),
    loose: new Map(),
    cairn: cairnGeometry(),
    flag: flagGeometry(),
    bush: bushGeometry(),
  });
}

/** Everything here that outlives the groups it is drawn in. A view that
 *  disposes its groups (EndlessView.disposeObj) must skip these. */
export function marksShared(): (THREE.BufferGeometry | THREE.Material)[] {
  const k = marksKit();
  return [k.mat, k.cloth, k.stick, k.finishStick, k.cairn, k.flag, k.bush, ...k.loose.values()];
}

/** All of `list` in one InstancedMesh under `owner` (stageMesh's `instanced`
 *  splits by cell, which can mean several draw calls for one short stretch). */
function oneMesh(owner: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, list: Inst[]): Part[] {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();
  list.forEach((it, i) => {
    q.setFromAxisAngle(up, it.rot);
    mesh.setMatrixAt(i, m4.compose(p.set(it.x, it.y, it.z), q, s.set(it.s, it.s * (it.sy ?? 1), it.s)));
    mesh.setColorAt(i, it.tint ?? c.setScalar(it.bright ?? 1));
  });
  mesh.computeBoundingSphere();
  owner.add(mesh);
  return list.map((_, index) => ({ mesh, index }));
}

// ------------------------------------------------------------------ smoke sticks

/** Post and canister as one piece, base at the origin. The canister is white,
 *  so the instance colour paints it; the dark post barely takes the tint.
 *  A board on the post faces the way in (local -z: sticks stand turned to
 *  their gate's facing), painted the stick's colour; its back is dark, so a
 *  gate seen from the wrong side shows two dark boards and no colour but the
 *  canisters. */
function stickGeometry(): THREE.BufferGeometry {
  const board = (color: number, z: number, turn: number) => colorGeo(new THREE.PlaneGeometry(0.9, 0.56).rotateY(turn).translate(0, 0.66, z), color);
  return mergeGeometries([board(0xffffff, -0.062, Math.PI), board(0x26231f, -0.05, 0), ...postAndCanister()])!;
}

/** As stickGeometry, with a bigger chequered flag board facing both ways. */
function finishStickGeometry(): THREE.BufferGeometry {
  const COLS = 4;
  const ROWS = 3;
  const SQ = 0.26;
  const parts: THREE.BufferGeometry[] = [];
  for (const [z, turn] of [[-0.062, Math.PI], [-0.05, 0]])
    for (let c = 0; c < COLS; c++)
      for (let r = 0; r < ROWS; r++) {
        const x = (c - (COLS - 1) / 2) * SQ;
        const y = 0.66 + (r - (ROWS - 1) / 2) * SQ;
        parts.push(colorGeo(new THREE.PlaneGeometry(SQ, SQ).rotateY(turn).translate(x, y, z), (c + r) % 2 ? 0xf4f4f0 : 0x121214));
      }
  return mergeGeometries([...parts, ...postAndCanister()])!;
}

function postAndCanister(): THREE.BufferGeometry[] {
  return [
    colorGeo(new THREE.BoxGeometry(0.09, 1.3, 0.09).translate(0, 0.65, 0), 0x6a5844),
    // A band under the canister shows the colour even after the smoke thins.
    colorGeo(new THREE.BoxGeometry(0.12, 0.16, 0.12).translate(0, 1.04, 0), 0xd8d8d8),
    colorGeo(new THREE.CylinderGeometry(0.12, 0.12, 0.28, 7).translate(0, 1.42, 0), 0xffffff),
    colorGeo(new THREE.CylinderGeometry(0.065, 0.09, 0.05, 7).translate(0, 1.585, 0), 0x303030),
  ];
}

/** The stick geometry with `color` baked into its vertices. */
function looseStick(color: number): THREE.BufferGeometry {
  const k = marksKit();
  let g = k.loose.get(color);
  if (!g) {
    g = k.stick.clone();
    const c = g.getAttribute('color') as THREE.BufferAttribute;
    const tint = new THREE.Color(color);
    for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tint.r, c.getY(i) * tint.g, c.getZ(i) * tint.b);
    k.loose.set(color, g);
  }
  return g;
}

/**
 * What knock.ts is given for one stick: it hides the standing instance through
 * this, and builds the tumbling copy from this geometry and material, which is
 * how that copy keeps its colour without a draw call per colour for the
 * standing ones.
 */
function knockPart(im: THREE.InstancedMesh, index: number, geometry: THREE.BufferGeometry): Part {
  const proxy = {
    geometry,
    material: im.material,
    instanceMatrix: im.instanceMatrix,
    setMatrixAt: (i: number, m: THREE.Matrix4) => im.setMatrixAt(i, m),
  };
  return { mesh: proxy as unknown as THREE.Mesh, index };
}

/**
 * Stands a stick on each side of every gate and registers them as knock-downs.
 * `owner` must sit at the origin (knock.ts); `knock.forget(owner)` drops them.
 * Adds one InstancedMesh (one draw call) whatever the number of gates.
 * `palette` is TrailBiome.smoke: [left, right, warning].
 */
export function buildGateSticks(owner: THREE.Object3D, gates: readonly Gate[], road: RoadLine, ground: (x: number, z: number) => number, palette: TrailBiome['smoke']): Stick[] {
  if (!gates.length) return [];
  const [left, right, warn] = palette;
  const list: (Inst & { color: number; side: Stick['side']; gate: Gate })[] = [];
  for (const gate of gates) {
    const i = gate.index;
    const [dx, dz] = gateFacing(road, gate);
    // (-dz, dx) points to the driver's right.
    for (const [side, k] of [['left', -1], ['right', 1]] as const) {
      const x = road.xs[i] - dz * k * gate.half;
      const z = road.zs[i] + dx * k * gate.half;
      const color = gate.warn ? warn : side === 'left' ? left : right;
      list.push({ x, z, y: ground(x, z), rot: Math.atan2(dx, dz), s: 1, tint: new THREE.Color(color), color, side, gate });
    }
  }
  const k = marksKit();
  const refs = oneMesh(owner, k.stick, k.mat, list);
  return list.map((it, i) => {
    const part = refs[i];
    knock.add(owner, 'smokeStick', it, [knockPart(part.mesh as THREE.InstancedMesh, part.index, looseStick(it.color))]);
    // (A route gate's smoke drifts on through it, away from the way in.)
    const [fx, fz] = gateFacing(road, it.gate);
    const on = it.gate.warn ? 0 : SMOKE_ON;
    return { x: it.x, y: it.y, z: it.z, color: it.color, side: it.side, gate: it.gate, part, leanX: fx * on, leanZ: fz * on };
  });
}

/**
 * The finish: a smoke gate of its own, sticks with chequered boards and smoke
 * in one `color`, standing on sample `index` square to the trail, `half` out
 * each side. Returns what
 * smoke.ts takes. (Only the look: where the run ends is mode.ts's.)
 */
export function buildFinishSticks(owner: THREE.Object3D, index: number, half: number, road: RoadLine, ground: (x: number, z: number) => number, color: number) {
  const [dx, dz] = gateFacing(road, { index, half, warn: false });
  const list: Inst[] = [-1, 1].map((k) => {
    const x = road.xs[index] - dz * k * half;
    const z = road.zs[index] + dx * k * half;
    return { x, z, y: ground(x, z), rot: Math.atan2(dx, dz), s: 1.15 };
  });
  const k = marksKit();
  const refs = oneMesh(owner, k.finishStick, k.mat, list);
  return list.map((it, i) => {
    const part = knockPart(refs[i].mesh as THREE.InstancedMesh, refs[i].index, k.finishStick);
    knock.add(owner, 'smokeStick', it, [part]);
    return { x: it.x, y: it.y, z: it.z, color, part: refs[i], leanX: dx * SMOKE_ON, leanZ: dz * SMOKE_ON };
  });
}

// ------------------------------------------------------------------ natural marks

/** A knobbly, flattened stone. */
function stone(rng: () => number, r: number, y: number, color: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 0);
  const p = g.getAttribute('position');
  // The corners repeat per face: the same corner must move the same way.
  const bumps = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let k = bumps.get(key);
    if (k === undefined) bumps.set(key, (k = 0.75 + rng() * 0.45));
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.55, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  g.rotateY(rng() * Math.PI * 2);
  g.translate((rng() - 0.5) * r * 0.25, y, (rng() - 0.5) * r * 0.25);
  return colorGeo(g, color);
}

/** Cairns are drawn this much bigger than their stones are built, so they
 *  read beside a single track from the car. */
const CAIRN_SCALE = 1.4;

/** About 1.25 m of stacked stones with a pale one on top. */
function cairnGeometry(): THREE.BufferGeometry {
  const rng = mulberry32(4177);
  return mergeGeometries([
    stone(rng, 0.38, 0.14, 0x8a8478),
    stone(rng, 0.3, 0.37, 0x9c958a),
    stone(rng, 0.23, 0.55, 0x7c776e),
    stone(rng, 0.17, 0.7, 0xa8a296),
    stone(rng, 0.12, 0.83, 0xd8d2c4),
    stone(rng, 0.13, 0.06, 0x7c776e).translate(0.36, 0, 0.12),
  ])!.scale(CAIRN_SCALE, CAIRN_SCALE, CAIRN_SCALE);
}

/** A thin pole with a small pennant. White cloth: the instance colour paints it. */
function flagGeometry(): THREE.BufferGeometry {
  const cloth = new THREE.BufferGeometry();
  // prettier-ignore
  cloth.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 1.35, 0,  0.26, 1.29, 0.03,  0, 1.07, 0,
    0.26, 1.29, 0.03,  0.5, 1.2, -0.02,  0, 1.07, 0,
  ], 3));
  cloth.computeVertexNormals();
  return mergeGeometries([
    colorGeo(new THREE.BoxGeometry(0.035, 1.38, 0.035).translate(0, 0.69, 0), 0x4a4038),
    colorGeo(cloth, 0xffffff),
  ])!;
}

/**
 * A bush something drove through: stems and leaves pushed over toward +z, a
 * few snapped stubs showing pale wood. About 1.4 m long, under 0.45 m high.
 */
function bushGeometry(): THREE.BufferGeometry {
  const rng = mulberry32(9031);
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const c = new THREE.Color();
  const tri = (a: number[], b: number[], d: number[], hex: number, shade = 1) => {
    c.set(hex).multiplyScalar(shade);
    for (const v of [a, b, d]) {
      pos.push(...v);
      col.push(c.r, c.g, c.b);
      nor.push(0, 1, 0); // lit like the ground it lies on
    }
  };
  // Flattened stems, fanning out toward +z, each with leaves along it.
  for (let s = 0; s < 11; s++) {
    const a = (rng() - 0.5) * 1.9;
    const len = 0.55 + rng() * 0.6;
    const lift = 0.06 + rng() * 0.3;
    const x0 = (rng() - 0.5) * 0.25;
    const z0 = -0.35 + rng() * 0.2;
    const tip = [x0 + Math.sin(a) * len, lift * (0.4 + rng() * 0.6), z0 + Math.cos(a) * len];
    tri([x0 - 0.025, 0.04, z0], [x0 + 0.025, 0.04, z0], tip, 0x5a4630);
    for (let l = 0; l < 3; l++) {
      const t = 0.35 + 0.3 * l;
      const p = [x0 + (tip[0] - x0) * t, 0.04 + (tip[1] - 0.04) * t, z0 + (tip[2] - z0) * t];
      const w = 0.09 + rng() * 0.09;
      const green = rng() < 0.3 ? 0x8a8a3a : 0x4e6a2a;
      tri([p[0] - w, p[1], p[2]], [p[0], p[1] + 0.05, p[2] + w * 1.4], [p[0] + w, p[1] - 0.01, p[2]], green, 0.85 + rng() * 0.35);
    }
  }
  // Snapped stubs at the back, pale where they broke.
  for (let s = 0; s < 5; s++) {
    const x = (rng() - 0.5) * 0.7;
    const z = -0.4 + (rng() - 0.5) * 0.3;
    const h = 0.18 + rng() * 0.22;
    const lean = (rng() - 0.5) * 0.14;
    const top = [x + lean, h, z + 0.07];
    tri([x - 0.03, 0, z], [x + 0.03, 0, z], top, 0x5a4630);
    tri([top[0] - 0.025, h - 0.07, top[2] - 0.015], [top[0] + 0.025, h - 0.07, top[2] - 0.015], [top[0], h + 0.05, top[2]], 0xe0c890);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

/** Cairns at `at` (y on the ground). One InstancedMesh; returns each one's part, in order. */
export function buildCairns(owner: THREE.Object3D, at: Inst[]): Part[] {
  const k = marksKit();
  return at.length ? oneMesh(owner, k.cairn, k.mat, at) : [];
}

/** Route flags; `color` paints the cloth of those without their own `tint`.
 *  The pennant flies toward local +x. One InstancedMesh. */
export function buildFlags(owner: THREE.Object3D, at: Inst[], color = 0xff5a1a): Part[] {
  if (!at.length) return [];
  const k = marksKit();
  const tint = new THREE.Color(color);
  return oneMesh(owner, k.flag, k.cloth, at.map((it) => ({ ...it, tint: it.tint ?? tint })));
}

/** Broken bushes, pushed over toward local +z: turn each one (`rot` =
 *  atan2(dx, dz)) to lie the way the cars went. One InstancedMesh. */
export function buildBrokenBushes(owner: THREE.Object3D, at: Inst[]): Part[] {
  const k = marksKit();
  return at.length ? oneMesh(owner, k.bush, k.cloth, at) : [];
}
