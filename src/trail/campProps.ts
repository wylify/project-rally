// The camp beside the parked Baja Bug in the trail menu scenes: jerry cans, a
// spare tyre leaning on something, a tool roll or toolbox, a folding chair and
// a small tarp. All plain vertex-coloured shapes, merged into one geometry.
//
// Places are in the bug's own frame: +z out of its nose, +x to its left. The
// menu camera starts off the front right corner (-x, +z) and circles towards
// the left side, so nothing stands in front of the nose.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colorGeo } from '../stageMesh';

type Parts = THREE.BufferGeometry[];

type ItemName = 'spare' | 'cans' | 'tools' | 'chair' | 'tarp';

/** Where each thing stands: x, z, its own turn (rad) and the room it takes (m). */
export const CAMP: Record<ItemName, { x: number; z: number; turn: number; r: number }> = {
  spare: { x: -2.15, z: -0.35, turn: -1.1, r: 0.8 },
  cans: { x: -2.55, z: 0.95, turn: -0.9, r: 0.6 },
  tools: { x: -1.65, z: 2.35, turn: -0.45, r: 0.7 },
  chair: { x: 2.55, z: 0.9, turn: -1.25, r: 0.6 },
  tarp: { x: 2.7, z: -1.3, turn: 0.25, r: 1.1 },
};

interface CampLook {
  can: number;
  canvas: number;
  tarp: number;
  /** What the spare leans on. */
  rest: 'crate' | 'rock' | 'stump';
  restColor: number;
  tools: 'roll' | 'box';
}

const LOOKS: Record<string, CampLook> = {
  desert: { can: 0xc9a25a, canvas: 0x4a6a8a, tarp: 0x8a7a52, rest: 'crate', restColor: 0x9a7448, tools: 'roll' },
  moor: { can: 0x566a34, canvas: 0xa8482e, tarp: 0x3e5a4a, rest: 'rock', restColor: 0x6e6a62, tools: 'box' },
  alpine: { can: 0xb4342a, canvas: 0x2e5a8a, tarp: 0xc86a24, rest: 'rock', restColor: 0x8c8a8e, tools: 'box' },
  jungle: { can: 0x4e6030, canvas: 0xb8a060, tarp: 0x2a6a8a, rest: 'stump', restColor: 0x5a4432, tools: 'roll' },
};

const box = (w: number, h: number, d: number, color: number) => colorGeo(new THREE.BoxGeometry(w, h, d), color);

/** A square rod from one point to another. */
function rod(a: [number, number, number], b: [number, number, number], r: number, color: number): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a);
  const way = new THREE.Vector3(...b).sub(from);
  const g = box(r, way.length(), r, color);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize()));
  const mid = from.addScaledVector(way, 0.5);
  return g.translate(mid.x, mid.y, mid.z);
}

/** A jerry can standing at `x`, its face to ±z. */
function jerryCan(color: number, x: number, z: number, turn: number): Parts {
  const dark = new THREE.Color(color).multiplyScalar(0.55).getHex();
  const parts: Parts = [box(0.36, 0.44, 0.17, color).translate(0, 0.22, 0)];
  for (const s of [-1, 1]) {
    // The pressed cross on each face.
    for (const k of [-1, 1]) parts.push(box(0.035, 0.42, 0.012, dark).rotateZ(k * 0.68).translate(0, 0.21, s * 0.09));
    parts.push(box(0.03, 0.07, 0.05, dark).translate(-0.05 + s * 0.09, 0.47, 0));
  }
  parts.push(box(0.23, 0.035, 0.05, dark).translate(-0.05, 0.52, 0));
  parts.push(colorGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 6), 0x2a2a2a).rotateZ(-0.5).translate(0.14, 0.47, 0));
  return parts.map((g) => g.rotateY(turn).translate(x, 0, z));
}

/** The spare, leaning back (towards -z) against whatever the landscape has. */
function spareTyre(look: CampLook): Parts {
  const lean = 0.3;
  const wheel: Parts = [
    colorGeo(new THREE.TorusGeometry(0.34, 0.15, 6, 14), 0x1c1c1e),
    colorGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.17, 10).rotateX(Math.PI / 2), 0xd8d4c8),
    colorGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.2, 8).rotateX(Math.PI / 2), 0x3a3a3c),
  ];
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    wheel.push(box(0.12, 0.06, 0.27, 0x101012).rotateZ(a).translate(-Math.sin(a) * 0.48, Math.cos(a) * 0.48, 0));
  }
  const parts = wheel.map((g) => g.translate(0, 0.5, 0).rotateX(-lean));
  if (look.rest === 'crate') {
    parts.push(box(0.8, 0.55, 0.55, look.restColor).translate(0, 0.27, -0.6));
    for (const y of [0.06, 0.48]) parts.push(box(0.84, 0.07, 0.59, 0x6a4a2a).translate(0, y, -0.6));
  } else if (look.rest === 'rock') {
    parts.push(colorGeo(new THREE.DodecahedronGeometry(0.5, 0), look.restColor).scale(1.15, 0.85, 0.8).rotateY(0.5).translate(0, 0.22, -0.68));
  } else {
    parts.push(colorGeo(new THREE.CylinderGeometry(0.3, 0.37, 0.65, 8, 1, true), look.restColor).translate(0, 0.28, -0.62));
    parts.push(colorGeo(new THREE.CircleGeometry(0.3, 8).rotateX(-Math.PI / 2), 0xb89468).translate(0, 0.605, -0.62));
  }
  return parts;
}

/** An unrolled tool roll with spanners in it, and the loose end still rolled. */
function toolRoll(): Parts {
  const parts: Parts = [box(0.95, 0.03, 0.55, 0x7a6440).translate(0, 0.025, 0)];
  parts.push(colorGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.55, 8).rotateX(Math.PI / 2), 0x66522f).translate(0.52, 0.08, 0));
  for (let k = 0; k < 6; k++) {
    const x = -0.37 + k * 0.14;
    const len = 0.42 - k * 0.035;
    parts.push(box(0.035, 0.025, len, 0xc8ccd0).translate(x, 0.05, 0));
    parts.push(box(0.085, 0.027, 0.07, 0xc8ccd0).translate(x, 0.05, len / 2));
  }
  // The pocket flap across them, and a mallet beside the roll.
  parts.push(box(0.92, 0.03, 0.15, 0x8a744c).translate(-0.01, 0.065, -0.1));
  parts.push(rod([-0.55, 0.04, 0.32], [-0.1, 0.04, 0.42], 0.04, 0xb89468));
  parts.push(box(0.1, 0.09, 0.2, 0x3a3a3c).rotateY(1.35).translate(-0.58, 0.055, 0.31));
  return parts;
}

/** An open red toolbox with a couple of spanners lying by it. */
function toolBox(): Parts {
  const red = 0xb4342a;
  const parts: Parts = [box(0.62, 0.24, 0.28, red).translate(0, 0.12, 0)];
  parts.push(box(0.56, 0.01, 0.23, 0x2a2a2a).translate(0, 0.245, 0));
  // The lid, tipped back.
  parts.push(box(0.62, 0.06, 0.29, red).translate(0, 0, -0.145).rotateX(1.85).translate(0, 0.25, -0.14));
  parts.push(box(0.14, 0.05, 0.05, 0xc8ccd0).translate(-0.12, 0.26, 0.02));
  parts.push(rod([0.05, 0.25, -0.05], [0.27, 0.36, 0.08], 0.035, 0xc8ccd0));
  for (const [x, z, turn] of [
    [0.1, 0.34, 1.2],
    [-0.28, 0.38, 0.4],
  ]) {
    parts.push(box(0.04, 0.025, 0.34, 0xc8ccd0).rotateY(turn).translate(x, 0.02, z));
    parts.push(box(0.09, 0.027, 0.07, 0xc8ccd0).translate(0, 0, 0.17).rotateY(turn).translate(x, 0.02, z));
  }
  return parts;
}

/** A folding chair facing +z: a canvas seat and back on two crossed pairs of legs. */
function chair(canvas: number): Parts {
  const steel = 0x9a9ea4;
  const parts: Parts = [box(0.55, 0.04, 0.46, canvas).translate(0, 0.47, 0)];
  parts.push(box(0.55, 0.3, 0.035, canvas).translate(0, 0.82, -0.29));
  for (const x of [-0.29, 0.29]) {
    parts.push(rod([x, 0, 0.27], [x, 0.48, -0.23], 0.035, steel));
    parts.push(rod([x, 0, -0.27], [x, 0.48, 0.23], 0.035, steel));
    parts.push(rod([x, 0.47, -0.21], [x, 0.98, -0.31], 0.035, steel));
    // Arm rest and its post.
    parts.push(rod([x, 0.64, -0.24], [x, 0.64, 0.23], 0.05, 0x2a2a2a));
    parts.push(rod([x, 0.47, 0.22], [x, 0.64, 0.22], 0.03, steel));
  }
  return parts;
}

/** A small groundsheet, a little rucked, with a rolled bed and a box on it. */
function tarp(color: number): Parts {
  const sheet = new THREE.PlaneGeometry(1.7, 1.3, 4, 3).rotateX(-Math.PI / 2);
  const p = sheet.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, 0.03 + 0.025 * Math.abs(Math.sin(i * 2.3)));
  sheet.computeVertexNormals();
  const roll = 0x5a5e44;
  return [
    colorGeo(sheet, color),
    colorGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.8, 9), roll).rotateX(Math.PI / 2).translate(0.45, 0.2, 0),
    ...[-0.22, 0.22].map((z) => colorGeo(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 9, 1, true), 0x2a2a2a).rotateX(Math.PI / 2).translate(0.45, 0.2, z)),
    box(0.42, 0.26, 0.3, 0x9aa0a6).rotateY(0.3).translate(-0.3, 0.18, -0.2),
    box(0.44, 0.06, 0.32, 0x3a3e44).rotateY(0.3).translate(-0.3, 0.33, -0.2),
  ];
}

/**
 * The whole camp as one geometry, in the scene's own coordinates. `yaw` is the
 * way the bug is parked; `ground` gives the height under a point.
 */
export function campGeometry(biome: string, yaw: number, ground: (x: number, z: number) => number): THREE.BufferGeometry | null {
  const look = LOOKS[biome] ?? LOOKS.desert;
  const items: Record<ItemName, Parts> = {
    spare: spareTyre(look),
    cans: [...jerryCan(look.can, -0.22, 0, 0.1), ...jerryCan(look.can, 0.2, 0.05, -0.25)],
    tools: look.tools === 'roll' ? toolRoll() : toolBox(),
    chair: chair(look.canvas),
    tarp: tarp(look.tarp),
  };
  const parts = (Object.keys(items) as ItemName[]).flatMap((name) => {
    const at = CAMP[name];
    const [x, z] = campPoint(name, yaw);
    return items[name].map((g) => g.rotateY(at.turn + yaw).translate(x, ground(x, z), z));
  });
  return mergeGeometries(parts);
}

/** Where a thing of the camp ends up in the scene, with the bug parked at `yaw`. */
export function campPoint(name: ItemName, yaw: number): [number, number] {
  const { x, z } = CAMP[name];
  return [x * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - x * Math.sin(yaw)];
}
