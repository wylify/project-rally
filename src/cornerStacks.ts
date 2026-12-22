// What guards the outside of a tight corner in the industrial lands, in place
// of straw bales: stacks of old tires, or concrete blocks (stage.ts and
// endless.ts put them out as props `tires` and `block`).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Prop } from './stage';
import { colorGeo, instanced } from './stageMesh';

/** Five tires on top of each other, one band painted white. */
export function tireGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 5; k++) parts.push(colorGeo(new THREE.CylinderGeometry(0.58, 0.58, 0.19, 9, 1, false).rotateY(k * 0.4).translate((k % 2) * 0.04 - 0.02, 0.1 + k * 0.23, 0), k === 3 ? 0xd8d6d0 : 0x24252a));
  parts.push(colorGeo(new THREE.CylinderGeometry(0.46, 0.46, 1.08, 8).translate(0, 0.54, 0), 0x121316));
  return mergeGeometries(parts)!;
}

export function blockGeometry(): THREE.BufferGeometry {
  return mergeGeometries([
    colorGeo(new THREE.BoxGeometry(0.8, 0.9, 2.1).translate(0, 0.45, 0), 0xa09c92),
    colorGeo(new THREE.BoxGeometry(0.82, 0.24, 0.7).translate(0, 0.62, 0), 0xb8452e),
  ])!;
}

export function addStacks(root: THREE.Object3D, props: Prop[], y: (x: number, z: number) => number, cell: number, kit: { tires: THREE.BufferGeometry; block: THREE.BufferGeometry; mat: THREE.Material }): void {
  for (const kind of ['tires', 'block'] as const) {
    const list = props.filter((p) => p.kind === kind).map((p) => ({ x: p.x, z: p.z, y: y(p.x, p.z) - 0.05, rot: p.rot, s: 1, bright: 0.88 + (p.seed % 7) * 0.03 }));
    if (list.length) instanced(root, kit[kind], kit.mat, list, cell);
  }
}
