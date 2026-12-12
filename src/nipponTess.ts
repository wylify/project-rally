// Why textures on Japanese walls and roofs "swam" as the car came closer:
// the retro shader maps textures affinely by default (PS1 style, retro.ts
// `uAffine`), which interpolates UVs linearly on the screen instead of in
// perspective. On a big triangle seen at a slant (a 15 m wall drawn as two
// triangles) the texture bends along the triangle's diagonal, and the bend
// changes as the camera moves: boards lean, tile rows wave. The PS1 cure is
// the one used here: no big triangles. After a stretch is built, every merged
// mesh of the Japanese look is cut so no triangle edge is longer than `max`
// metres; the error of affine mapping shrinks with the triangle's size on
// screen, so the texture stays put. Only the Japanese family's meshes pass
// through here: nothing else changes.

import * as THREE from 'three';
import { settings } from './settings';

/** The longest edge a triangle may keep, by graphics setting. */
export function tessEdge(): number {
  return settings.graphics === 'high' ? 3.4 : 6;
}

/**
 * A non-indexed geometry with every triangle split into n² smaller ones
 * (n from its longest edge). Attributes are interpolated linearly, which is
 * exact for the flat, per-face UVs and colours the builders write.
 */
export function tessellate(g: THREE.BufferGeometry, max = tessEdge()): THREE.BufferGeometry {
  if (g.index) return g;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const names = Object.keys(g.attributes).filter((n) => n !== 'normal');
  const src = names.map((n) => g.getAttribute(n) as THREE.BufferAttribute);
  const tris = pos.count / 3;
  // First pass: how many triangles come out.
  const cuts = new Uint8Array(tris);
  let total = 0;
  const p = pos.array as ArrayLike<number>;
  const len = (a: number, b: number) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  for (let t = 0; t < tris; t++) {
    const a = t * 3;
    const l = Math.max(len(a, a + 1), len(a + 1, a + 2), len(a + 2, a));
    // Long thin slivers (wires, trims) bend too little to see: cut by area as well.
    const ex = p[a * 3 + 3] - p[a * 3], ey = p[a * 3 + 4] - p[a * 3 + 1], ez = p[a * 3 + 5] - p[a * 3 + 2];
    const fx = p[a * 3 + 6] - p[a * 3], fy = p[a * 3 + 7] - p[a * 3 + 1], fz = p[a * 3 + 8] - p[a * 3 + 2];
    const area2 = Math.hypot(ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx);
    const n = Math.min(12, Math.max(1, Math.ceil(l / max), 1), Math.max(1, Math.ceil((Math.sqrt(area2) / max) * 1.5)));
    cuts[t] = n;
    total += n * n;
  }
  if (total === tris) return g;
  const out = src.map((s) => new Float32Array(total * 3 * s.itemSize));
  let o = 0;
  const put = (t: number, u: number, v: number) => {
    // Barycentric (1-u-v, u, v) of triangle t's corners.
    const w = 1 - u - v;
    for (let k = 0; k < src.length; k++) {
      const s = src[k];
      const arr = s.array as ArrayLike<number>;
      const sz = s.itemSize;
      const i0 = t * 3 * sz;
      const dst = out[k];
      for (let c = 0; c < sz; c++) dst[o * sz + c] = arr[i0 + c] * w + arr[i0 + sz + c] * u + arr[i0 + 2 * sz + c] * v;
    }
    o++;
  };
  for (let t = 0; t < tris; t++) {
    const n = cuts[t];
    if (n === 1) {
      put(t, 0, 0);
      put(t, 1, 0);
      put(t, 0, 1);
      continue;
    }
    const s = 1 / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n - i; j++) {
        // Upright small triangle, same winding as the big one.
        put(t, i * s, j * s);
        put(t, (i + 1) * s, j * s);
        put(t, i * s, (j + 1) * s);
        if (j < n - i - 1) {
          put(t, (i + 1) * s, j * s);
          put(t, (i + 1) * s, (j + 1) * s);
          put(t, i * s, (j + 1) * s);
        }
      }
  }
  const ng = new THREE.BufferGeometry();
  names.forEach((name, k) => {
    const a = new THREE.Float32BufferAttribute(out[k], src[k].itemSize);
    ng.setAttribute(name, a);
  });
  ng.computeVertexNormals();
  ng.computeBoundingSphere();
  g.dispose();
  return ng;
}

/** Every merged (not instanced, not shared) mesh under `root`, tessellated in place. */
export function tessellateGroup(root: THREE.Object3D, max = tessEdge()): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh || o.userData.shared) return;
    m.geometry = tessellate(m.geometry, max);
  });
}
