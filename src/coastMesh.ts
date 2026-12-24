// What the seaside adds to the world: surf along the waterline, parasols on the
// beaches, boats offshore and a lighthouse. Shared by stages and endless.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SEA_LEVEL } from './coast';
import type { Coast } from './coast';
import { fbm, mulberry32 } from './noise';
import { retroMaterial } from './retro';

function paint(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function surfMaterial(opacity: number): THREE.ShaderMaterial {
  return retroMaterial({ opacity, side: THREE.DoubleSide });
}

/**
 * Foam where the ground meets the sea, for z in [z0, z1]: a strip on the
 * waterline and a thinner breaking wave a little way out.
 */
export function surfGeometry(coast: Coast, heightAt: (x: number, z: number) => number, z0: number, z1: number, skip?: (x: number, z: number) => boolean): THREE.BufferGeometry | null {
  const STEP = 4;
  const edge: number[] = [];
  for (let z = z0; z <= z1 + 0.01; z += STEP) {
    // March out from the land until the ground goes under.
    const x0 = coast.shoreX(z);
    let d = 16;
    while (d > -16 && heightAt(x0 - coast.side * d, z) > SEA_LEVEL + 0.03) d -= 0.7;
    edge.push(x0 - coast.side * d);
  }
  const pos: number[] = [];
  const band = (k: number, from: number, to: number, y: number) => {
    const za = z0 + k * STEP;
    const zb = za + STEP;
    // Ragged, never quite the same width twice.
    const wa = 0.65 + fbm(za / 9, 2.2, 41, 2) * 0.7;
    const wb = 0.65 + fbm(zb / 9, 2.2, 41, 2) * 0.7;
    const at = (x: number, off: number) => x + coast.side * off;
    const a0 = at(edge[k], from * wa);
    const a1 = at(edge[k], to * wa);
    const b0 = at(edge[k + 1], from * wb);
    const b1 = at(edge[k + 1], to * wb);
    pos.push(a0, y, za, b0, y, zb, a1, y, za, b0, y, zb, b1, y, zb, a1, y, za);
  };
  for (let k = 0; k < edge.length - 1; k++) {
    // (Not in a harbor's own water.)
    if (skip?.(edge[k], z0 + k * STEP)) continue;
    band(k, -0.8, 2.2, SEA_LEVEL + 0.07);
    if (fbm((z0 + k * STEP) / 40, 6.6, 43, 2) > -0.05) band(k, 6, 7.3, SEA_LEVEL + 0.06);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = pos.length / 3;
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.computeBoundingSphere();
  return paint(g, 0xeef6f6);
}

const CANOPY = [0xd8302a, 0x1f6ab0, 0xf2c21a, 0xe86a1a, 0x2e8a6a];

/** A parasol with a towel beside it. */
export function parasol(seed: number): THREE.BufferGeometry {
  const color = CANOPY[seed % CANOPY.length];
  const pole = paint(new THREE.CylinderGeometry(0.04, 0.04, 2, 5).translate(0, 1, 0), 0xe8e8e8);
  const top = paint(new THREE.ConeGeometry(1.25, 0.45, 8, 1, true).translate(0, 2.1, 0), color);
  const towel = paint(new THREE.BoxGeometry(0.8, 0.05, 1.7).translate(1.3, 0.06, 0.2), CANOPY[(seed >> 3) % CANOPY.length]);
  return mergeGeometries([pole, top, towel])!;
}

/** A small sailing boat, base at the waterline, bow along +z. */
export function boat(seed: number): THREE.BufferGeometry {
  const hull = paint(new THREE.BoxGeometry(1.8, 0.8, 5).translate(0, 0.25, 0), seed % 2 ? 0xe8e6e0 : 0x2a4a7a);
  const bow = paint(new THREE.CylinderGeometry(0.02, 1.25, 1.8, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4).scale(1, 0.42, 1).translate(0, 0.25, 3.4), seed % 2 ? 0xe8e6e0 : 0x2a4a7a);
  const mast = paint(new THREE.BoxGeometry(0.1, 6, 0.1).translate(0, 3.4, 0.4), 0x6a5a48);
  const sail = new THREE.BufferGeometry();
  sail.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.2, 0.3, 0, 6.2, 0.3, 0, 1.2, -2.4, 0, 1.2, 0.5, 0, 5.4, 0.5, 0, 1.2, 2.6], 3));
  sail.computeVertexNormals();
  sail.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(12), 2));
  return mergeGeometries([hull, bow, mast, paint(sail, seed % 3 === 0 ? 0xd85a3a : 0xf6f2e8)])!;
}

/** Red and white lighthouse, base at y = 0; `lamp` is the glazed top. */
export function lighthouse(): { body: THREE.BufferGeometry; lamp: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [paint(new THREE.CylinderGeometry(2.7, 3, 2.4, 10).translate(0, -0.2, 0), 0x8a8478)];
  const H = 3.1;
  for (let k = 0; k < 4; k++) {
    const r0 = 2.1 - k * 0.24;
    parts.push(paint(new THREE.CylinderGeometry(r0 - 0.24, r0, H, 10).translate(0, 1 + H * (k + 0.5), 0), k % 2 ? 0xc8302a : 0xf2efe8));
  }
  const top = 1 + H * 4;
  parts.push(paint(new THREE.CylinderGeometry(1.75, 1.75, 0.3, 10).translate(0, top + 0.15, 0), 0x2a2a2e));
  parts.push(paint(new THREE.ConeGeometry(1.35, 1, 10).translate(0, top + 2.2, 0), 0xc8302a));
  const lamp = paint(new THREE.CylinderGeometry(0.95, 0.95, 1.4, 10).translate(0, top + 1, 0), 0xffe6a8);
  return { body: mergeGeometries(parts)!, lamp };
}

/** Boats at anchor or under sail off the shore between z0 and z1. */
export function fleet(root: THREE.Object3D, coast: Coast, seed: number, z0: number, z1: number, skip?: (x: number, z: number) => boolean): void {
  const rng = mulberry32(seed);
  const mat = retroMaterial({ side: THREE.DoubleSide });
  for (let z = z0 + rng() * 200; z < z1; z += 160 + rng() * 380) {
    const mesh = new THREE.Mesh(boat(Math.floor(rng() * 1000)), mat);
    mesh.position.set(coast.shoreX(z) + coast.side * (35 + rng() * 160), SEA_LEVEL, z);
    mesh.rotation.y = rng() * Math.PI * 2;
    mesh.scale.setScalar(0.85 + rng() * 0.6);
    if (skip?.(mesh.position.x, z)) continue;
    root.add(mesh);
  }
}
