// Tyre tracks earlier cars left: a pair of dark strips along a line, draped on
// the ground like the road ribbon (ground.ts Drape), with soft edges, a slight
// wander and gaps. They darken whatever is under them (multiply blending), so
// they take the ground's own light, shadow and headlights on any surface.
//
// One merged geometry (one draw call) per call.

import * as THREE from 'three';
import { Drape, ROAD_LIFT, onGround, strip } from '../ground';
import type { DV, HeightSource } from '../ground';
import { smoothstep, valueNoise } from '../noise';
import { retroCommon, retroUniforms } from '../retro';

/** Distance between the two wheel tracks, centre to centre (m). */
export const WHEEL_GAP = 1.8;

/** Drawn just above the road ribbon. */
const LIFT = ROAD_LIFT + 0.015;
/** How far the ground may bend under a triangle before it is cut up (below the lift over the ground). */
const BEND = 0.018;

export interface TrackPoint {
  x: number;
  z: number;
}

export interface TyreTrackOptions {
  /** Width of one wheel's strip, soft edges included (m). */
  width?: number;
  /** Distance between the wheel centres (m). */
  gauge?: number;
  /** Strength 0..1 (older tracks fainter). */
  strength?: number;
  /** Distance between cross-sections (m). */
  step?: number;
  /** Sideways wander of the pair (m). */
  wander?: number;
  /** Share of the length that has faded away, 0..1. */
  gaps?: number;
  seed?: number;
  /** Distance along the whole track at the first and last point (default 0 and
   *  the line's length). Pieces of one long track built with the same seed,
   *  each pinned by these (say its first and last centreline sample), join up. */
  s0?: number;
  s1?: number;
  /** Length over which each end fades out (m); 0 where another piece carries on. */
  fadeStart?: number;
  fadeEnd?: number;
}

/** A ground that only knows its height: the lighting normal is not used here. */
export function flatSource(y: (x: number, z: number) => number): HeightSource {
  return {
    heightAt: y,
    normalAt: (_x, _z, out) => {
      out.x = 0;
      out.y = 1;
      out.z = 0;
    },
  };
}

/** Points every `step` metres along the polyline, with the unit heading there. */
function resample(line: readonly TrackPoint[], step: number): { x: number; z: number; dx: number; dz: number; s: number }[] {
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
  const length = along[along.length - 1];
  if (!(length > 0.01)) return [];
  const n = Math.max(1, Math.round(length / step));
  let k = 0;
  const at = (s: number): TrackPoint => {
    while (k < line.length - 2 && along[k + 1] < s) k++;
    while (k > 0 && along[k] > s) k--;
    const t = (s - along[k]) / Math.max(1e-6, along[k + 1] - along[k]);
    return { x: line[k].x + (line[k + 1].x - line[k].x) * t, z: line[k].z + (line[k + 1].z - line[k].z) * t };
  };
  const out = [];
  for (let i = 0; i <= n; i++) {
    const s = (i / n) * length;
    const p = at(s);
    const a = at(Math.max(0, s - step / 2));
    const b = at(Math.min(length, s + step / 2));
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    out.push({ x: p.x, z: p.z, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len, s });
  }
  return out;
}

/**
 * Both wheel tracks along `line` as one geometry with attributes `position` and
 * `aDark` (0 at the soft edges and in the gaps). `ground` is a Track (or
 * anything with heightAt and normalAt), or just a height function.
 * Returns null for a line with no length.
 */
export function tyreTrackGeometry(line: readonly TrackPoint[], ground: HeightSource | ((x: number, z: number) => number), opts: TyreTrackOptions = {}): THREE.BufferGeometry | null {
  const { width = 0.55, gauge = WHEEL_GAP, strength = 1, step = 2, wander = 0.18, gaps = 0.18, seed = 1, s0 = 0, s1, fadeStart = 6, fadeEnd = 6 } = opts;
  if (line.length < 2) return null;
  const pts = resample(line, step);
  if (!pts.length) return null;
  const length = pts[pts.length - 1].s;
  const stretch = s1 === undefined ? 1 : (s1 - s0) / length;
  const source = typeof ground === 'function' ? flatSource(ground) : ground;
  const drape = new Drape(source, LIFT, [1], BEND);
  const prev: (DV[] | null)[] = [null, null];
  // (valueNoise runs -1..1.)
  const noise01 = (x: number, y: number) => valueNoise(x, y, seed) * 0.5 + 0.5;
  // The noise bunches around the middle: where to cut it to lose about `gaps` of the length.
  const cut = 0.12 + gaps * 1.1;
  for (const p of pts) {
    const s = s0 + p.s * stretch;
    const drift = valueNoise(s / 17, 0.5, seed) * wander;
    let ends = 1;
    if (fadeStart > 0) ends *= smoothstep(0, fadeStart, p.s);
    if (fadeEnd > 0) ends *= smoothstep(0, fadeEnd, length - p.s);
    for (let w = 0; w < 2; w++) {
      // (-dz, dx) points to the driver's right.
      const off = (w === 0 ? -1 : 1) * (gauge / 2) + drift + valueNoise(s / 6, 7.5 + w * 9, seed) * 0.07;
      // Each wheel fades on its own: harder ground takes less of a print.
      const n = noise01(s / 11, 31 + w * 5) * 0.7 + noise01(s / 4.3, 57 + w * 5) * 0.3;
      const keep = gaps > 0 ? smoothstep(cut - 0.08, cut + 0.08, n) : 1;
      const dark = strength * ends * keep * (0.75 + 0.25 * noise01(s / 2.5, 91 + w));
      const row: DV[] = [-0.5, -0.18, 0.18, 0.5].map((u, c) => ({
        x: p.x - p.dz * (off + u * width),
        z: p.z + p.dx * (off + u * width),
        a: [c === 0 || c === 3 ? 0 : dark],
      }));
      const last = prev[w];
      // Nothing to draw where both ends have faded out.
      if (last && (dark > 0.01 || last[1].a[0] > 0.01)) strip(drape, last, row);
      prev[w] = row;
    }
  }
  if (!drape.idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(drape.pos, 3));
  g.setAttribute('aDark', new THREE.Float32BufferAttribute(drape.attr[0], 1));
  g.setIndex(drape.idx);
  g.computeBoundingSphere();
  return g;
}

const vertex = /* glsl */ `
  attribute float aDark;
  varying float vDark;
  varying vec3 vWorld;
  void main() {
    vDark = aDark;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uTone;
  varying float vDark;
  varying vec3 vWorld;
  void main() {
    float dist = length(vWorld - cameraPosition);
    // The print fades into the haze (and any cloud) with the ground it is on.
    float seen = 1.0 - fogAmount(dist, vWorld.y);
    if (uCloudOn > 0.0) seen *= clamp((cloudOver(vec3(1.0), vWorld, dist) - cloudOver(vec3(0.0), vWorld, dist)).g, 0.0, 1.0);
    // Multiplied into the frame: white leaves it alone.
    gl_FragColor = vec4(mix(vec3(1.0), uTone, clamp(vDark, 0.0, 1.0) * seen), 1.0);
  }
`;

/**
 * The material for `tyreTrackGeometry`; make one and share it. `tone` is what
 * the ground is multiplied by in the middle of a full-strength track.
 */
export function tyreTrackMaterial(tone = 0x76685a): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms, uTone: { value: new THREE.Color(tone) } },
    vertexShader: vertex,
    fragmentShader: retroCommon + fragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
  });
  // In front of the ground (layer 1) and the road ribbon (layer 2).
  return onGround(m, 3);
}

/** The geometry as a mesh, drawn before the other see-through things (smoke). */
export function tyreTrackMesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -0.5;
  return mesh;
}
