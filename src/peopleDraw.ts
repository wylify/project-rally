// How the people who step aside (peopleAside.ts) are drawn: spectators are
// instances (their matrices are rewritten), onsen guests are vertex runs of one
// merged mesh per stretch (their vertices are).

import * as THREE from 'three';

export interface InstanceRef {
  mesh: THREE.InstancedMesh;
  index: number;
}

/** How far anyone strays from home (bounding spheres are grown by it). */
const STRAY = 10;

/** `draw` for one person made of instances (body, jacket) that stand at the same spot. */
export function drawInstances(parts: InstanceRef[]): (dx: number, dz: number, dy: number, turn: number) => void {
  const home = parts.map((p) => {
    const m = new THREE.Matrix4();
    p.mesh.getMatrixAt(p.index, m);
    if (!p.mesh.userData.strayed) {
      p.mesh.userData.strayed = true;
      p.mesh.computeBoundingSphere();
      p.mesh.boundingSphere!.radius += STRAY;
    }
    return m;
  });
  return (dx, dz, dy, turn) => {
    for (let k = 0; k < parts.length; k++) {
      const { mesh, index } = parts[k];
      const h = home[k].elements;
      // (A turn about the vertical through the person's own spot, then the move.)
      tmp.makeRotationY(turn);
      tmp2.copy(home[k]).setPosition(0, 0, 0);
      tmp.multiply(tmp2).setPosition(h[12] + dx, h[13] + dy, h[14] + dz);
      mesh.setMatrixAt(index, tmp);
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
}
const tmp = new THREE.Matrix4();
const tmp2 = new THREE.Matrix4();

/** `draw` for the vertex run [start, start+count) of a merged mesh, turned about (cx, cz). */
export function drawRange(geo: THREE.BufferGeometry, start: number, count: number, cx: number, cz: number): (dx: number, dz: number, dy: number, turn: number) => void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const nor = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const P = (pos.array as Float32Array).slice(start * 3, (start + count) * 3);
  const N = nor ? (nor.array as Float32Array).slice(start * 3, (start + count) * 3) : null;
  return (dx, dz, dy, turn) => {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const a = pos.array as Float32Array;
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i] - cx;
      const z = P[i + 2] - cz;
      a[start * 3 + i] = cx + dx + x * c + z * s;
      a[start * 3 + i + 1] = P[i + 1] + dy;
      a[start * 3 + i + 2] = cz + dz - x * s + z * c;
    }
    pos.addUpdateRange(start * 3, count * 3);
    pos.needsUpdate = true;
    if (nor && N) {
      const b = nor.array as Float32Array;
      for (let i = 0; i < N.length; i += 3) {
        b[start * 3 + i] = N[i] * c + N[i + 2] * s;
        b[start * 3 + i + 2] = N[i + 2] * c - N[i] * s;
      }
      nor.addUpdateRange(start * 3, count * 3);
      nor.needsUpdate = true;
    }
  };
}

/** Keeps the CPU copy of a merged people mesh and gives it room to stray in. */
export function keepForPeople(geo: THREE.BufferGeometry): void {
  geo.userData.keep = true;
  (geo.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  geo.computeBoundingSphere();
  geo.boundingSphere!.radius += STRAY;
}
