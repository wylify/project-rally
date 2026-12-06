// Memory savers for small devices (1 GB phones and Chromebooks).

import * as THREE from 'three';

/** Geometry smaller than this keeps its CPU copy: not worth the bookkeeping. */
const MIN_BYTES = 8 * 1024;

const drop = function (this: THREE.BufferAttribute) {
  (this as { array: unknown }).array = null;
};

function bytes(g: THREE.BufferGeometry): number {
  let b = g.index?.array?.byteLength ?? 0;
  for (const a of Object.values(g.attributes)) b += (a as THREE.BufferAttribute).array?.byteLength ?? 0;
  return b;
}

/** The id the next geometry will get: geometry made from now on has an id at least this. */
export function nextGeometryId(): number {
  const g = new THREE.BufferGeometry();
  const id = g.id;
  g.dispose();
  return id + 1;
}

/**
 * Lets go of the CPU copy of scenery geometry once it is on the graphics card,
 * for big merged meshes (road, water, buildings, walls...) that never change
 * and are never read back. Left alone: instanced meshes (their pieces are
 * shared prototypes), geometry used by more than one mesh, geometry made
 * before `since` (it may be cached), anything listed in `keep`, and buffers
 * that are updated while driving (dynamic ones).
 *
 * The geometry can't be uploaded again afterwards, so after a lost graphics
 * context the scenery has to be built again (see `onContextRestored` in main).
 */
export function releaseSceneryAfterUpload(root: THREE.Object3D, since: number, keep?: Set<unknown>): number {
  const uses = new Map<THREE.BufferGeometry, number>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    // Instanced meshes: the piece is a shared prototype.
    uses.set(m.geometry, (uses.get(m.geometry) ?? 0) + ((o as THREE.InstancedMesh).isInstancedMesh ? 2 : 1));
  });
  let freed = 0;
  for (const [g, n] of uses) {
    if (n !== 1 || g.id < since || keep?.has(g) || g.userData.keep) continue;
    const attrs = Object.values(g.attributes) as THREE.BufferAttribute[];
    if (!attrs.length || attrs.some((a) => !a.isBufferAttribute || !a.array || a.usage === THREE.DynamicDrawUsage)) continue;
    if (g.index && !g.index.array) continue;
    const b = bytes(g);
    if (b < MIN_BYTES) continue;
    // Culling and knocked-over props need the bounds: work them out while the data is here.
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!g.boundingBox) g.computeBoundingBox();
    for (const a of attrs) a.onUpload(drop);
    g.index?.onUpload(drop);
    freed += b;
  }
  return freed;
}
