// Rally tyre marks on loose ground: where the road is painted with brake streaks
// and a worn line (gravel, dirt, mud, snow), earlier cars also leave short ruts
// and scuffs, drawn like the trail's tyre tracks (trail/tyreTracks.ts). Tarmac
// keeps its black marks only. Meshes only, nothing the car or the stage
// generation reads.
//
// One mesh per CHUNK of road that has any, not drawn from further than SEEN
// away, so it costs a draw call or two.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HeightSource } from './ground';
import { tyreTrackGeometry, tyreTrackMaterial, tyreTrackMesh } from './trail/tyreTracks';
import type { TrackPoint } from './trail/tyreTracks';

/** Road per mesh (m), and the distance past a mesh's edge it is still drawn. */
const CHUNK = 300;
const SEEN = 130;
/** Brake streak or worn line this strong leaves ruts. */
const FROM = 0.15;
/** What is left of the painted brake streaks on loose ground (tarmac: 0.32). */
export const LOOSE_BRAKE = 0.2;

export interface RutRoad extends HeightSource {
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  /** Unit heading per sample. */
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
}

export interface RutSample {
  brake: number;
  cut: number;
  /** Half width of the road. */
  hw: number;
}

/** The material for the ruts: snow takes a cool print, earth a brown one. */
export function wearRutMaterial(snow: boolean): THREE.ShaderMaterial {
  return tyreTrackMaterial(snow ? 0x8d96a6 : 0x76685a);
}

/**
 * Ruts for road samples [from, to), added under `group`. `at` gives a sample's
 * wear, or null where the road takes no print (tarmac, towns, bridges...).
 */
export function addWearRuts(group: THREE.Object3D, road: RutRoad, from: number, to: number, at: (i: number) => RutSample | null, material: THREE.Material, seed: number): void {
  for (let a = from; a < to; a += CHUNK) {
    const b = Math.min(to, a + CHUNK);
    const parts: THREE.BufferGeometry[] = [];
    let line: TrackPoint[] = [];
    let start = a;
    const flush = () => {
      if (line.length > 2) {
        const g = tyreTrackGeometry(line, road, { seed: seed + start, gauge: 1.55, width: 0.46, gaps: 0.25, patch: 6, ruts: 0.8, strength: 0.95, step: 2, wander: 0.4, fadeStart: 2, fadeEnd: 2 });
        if (g) parts.push(g);
      }
      line = [];
    };
    for (let i = a; i < b; i += 3) {
      const w = at(i);
      const k = w ? Math.max(w.brake, Math.abs(w.cut)) : 0;
      if (!w || k < FROM) {
        flush();
        continue;
      }
      if (!line.length) start = i;
      // Towards the inside of the corner, where the worn line runs.
      const off = -w.cut * w.hw * 0.5;
      line.push({ x: road.xs[i] - road.dzs[i] * off, z: road.zs[i] + road.dxs[i] * off, w: Math.min(1, 0.35 + k) });
    }
    flush();
    if (!parts.length) continue;
    const geo = parts.length > 1 ? mergeGeometries(parts)! : parts[0];
    geo.computeBoundingSphere();
    const { center, radius } = geo.boundingSphere!;
    const mesh = tyreTrackMesh(geo, material);
    mesh.position.copy(center).negate();
    const lod = new THREE.LOD();
    lod.position.copy(center);
    lod.addLevel(mesh, 0);
    lod.addLevel(new THREE.Object3D(), radius + SEEN);
    lod.userData.detail = true;
    group.add(lod);
  }
}
