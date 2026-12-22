// What guards the outside of a tight corner in the industrial lands, in place
// of straw bales: stacks of old tires, or concrete blocks (stage.ts and
// endless.ts put them out as props `tires` and `block`).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Prop } from './stage';
import { colorGeo, instanced } from './stageMesh';

/** Five tires on top of each other, a little askew, one band painted white. */
export function tireGeometry(): THREE.BufferGeometry {
  // Half a tire's outline: tread, shoulder, side, and into the hole.
  const side = [[0.5, 0], [0.585, 0.045], [0.6, 0.12], [0.585, 0.185], [0.5, 0.225], [0.32, 0.205]].map(([r, y]) => new THREE.Vector2(r, y));
  return mergeGeometries([0, 1, 2, 3, 4].map((k) => {
    const t = new THREE.LatheGeometry(side, 11).toNonIndexed().rotateY(k * 0.4).translate(((k * 7) % 5) * 0.025 - 0.05, k * 0.226, ((k * 3) % 5) * 0.025 - 0.05);
    t.computeVertexNormals();
    return colorGeo(t, k === 3 ? 0xd8d6d0 : k % 2 ? 0x2a2b30 : 0x232429);
  }))!;
}

/** A concrete block with its edges knocked off, red and white across its face. */
export function blockGeometry(): THREE.BufferGeometry {
  const lying = (w: number, h: number, l: number, cut: number, z: number, hex: number) => {
    const a = w / 2;
    const o = new THREE.Shape([[-a, 0], [a, 0], [a, h - cut], [a - cut, h], [cut - a, h], [-a, h - cut]].map(([x, y]) => new THREE.Vector2(x, y)));
    return colorGeo(new THREE.ExtrudeGeometry(o, { depth: l, bevelEnabled: false }).translate(0, 0, z), hex);
  };
  return mergeGeometries([
    ...[0xc2402e, 0xe6e2d6, 0xc2402e].map((hex, k) => lying(0.8, 0.9, 0.7, 0.1, -1.05 + k * 0.7, hex)),
    // A darker foot, and the two lifting eyes.
    lying(0.86, 0.2, 2.14, 0.05, -1.07, 0x8e8a80),
    ...[-0.6, 0.6].map((z) => colorGeo(new THREE.BoxGeometry(0.06, 0.1, 0.2).toNonIndexed().translate(0, 0.94, z), 0x3a3634)),
  ])!;
}

export function addStacks(root: THREE.Object3D, props: Prop[], y: (x: number, z: number) => number, cell: number, kit: { tires: THREE.BufferGeometry; block: THREE.BufferGeometry; mat: THREE.Material }): void {
  for (const kind of ['tires', 'block'] as const) {
    const list = props.filter((p) => p.kind === kind).map((p) => ({ x: p.x, z: p.z, y: y(p.x, p.z) - 0.05, rot: p.rot, s: 1, bright: 0.88 + (p.seed % 7) * 0.03 }));
    if (list.length) instanced(root, kit[kind], kit.mat, list, cell);
  }
}
