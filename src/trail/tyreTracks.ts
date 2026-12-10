// Tyre tracks earlier cars left: a pair of prints along a line, draped on the
// ground like the road ribbon (ground.ts Drape). They come and go: short
// patches where the ground took a print, long stretches where it didn't, each
// wheel a little on its own. Some stretches are ruts pressed into the surface:
// the shader shades a groove and the lips of earth beside it from the sun, and
// fine tread ridges close up, all on the same flat strip (no extra geometry).
//
// They are multiplied into the frame at twice the strength (grey leaves it
// alone), so they can darken a print and light up a lip, on any surface, and
// take the ground's own light, shadow and headlights.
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
  /** Strength here, 0..1, times the whole track's (default 1): a track can
   *  fade in and out along its length. */
  w?: number;
}

export interface TyreTrackOptions {
  /** Width of one wheel's print (m); the strip is wider, for the lips of a rut. */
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
  /** Length scale of the patches and the gaps between them (m): smaller is
   *  choppier. */
  patch?: number;
  /** How much of the length is pressed in as ruts, 0..1 (soft ground more). */
  ruts?: number;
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
function resample(line: readonly TrackPoint[], step: number): { x: number; z: number; dx: number; dz: number; s: number; w: number }[] {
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
    const w0 = line[k].w ?? 1;
    return { x: line[k].x + (line[k + 1].x - line[k].x) * t, z: line[k].z + (line[k + 1].z - line[k].z) * t, w: w0 + ((line[k + 1].w ?? 1) - w0) * t };
  };
  const out = [];
  for (let i = 0; i <= n; i++) {
    const s = (i / n) * length;
    const p = at(s);
    const a = at(Math.max(0, s - step / 2));
    const b = at(Math.min(length, s + step / 2));
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    out.push({ x: p.x, z: p.z, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len, s, w: p.w ?? 1 });
  }
  return out;
}

/** Across one wheel's strip: -1..1, the print in the middle, the lips outside it. */
const ACROSS = [-1, -0.4, 0.4, 1];
/** Where the print ends across the strip (|u|); the lips are outside it. */
const EDGE = 0.45;

/**
 * Both wheel tracks along `line` as one geometry: `position`, the ground's
 * `normal`, `aTrack` (across -1..1, metres along, strength, rut depth) and
 * `aSide` (the unit vector across, x and z). `ground` is a Track (or anything
 * with heightAt and normalAt), or just a height function.
 * Returns null for a line with no length, or one that faded away completely.
 */
export function tyreTrackGeometry(line: readonly TrackPoint[], ground: HeightSource | ((x: number, z: number) => number), opts: TyreTrackOptions = {}): THREE.BufferGeometry | null {
  const { width = 0.5, gauge = WHEEL_GAP, strength = 1, step = 2, wander = 0.18, gaps = 0.18, patch = 11, ruts = 0.35, seed = 1, s0 = 0, s1, fadeStart = 6, fadeEnd = 6 } = opts;
  if (line.length < 2) return null;
  const pts = resample(line, step);
  if (!pts.length) return null;
  const length = pts[pts.length - 1].s;
  const stretch = s1 === undefined ? 1 : (s1 - s0) / length;
  const source = typeof ground === 'function' ? flatSource(ground) : ground;
  const drape = new Drape(source, LIFT, [4, 2], BEND);
  const prev: (DV[] | null)[] = [null, null];
  // (valueNoise runs -1..1.)
  const noise01 = (x: number, y: number) => valueNoise(x, y, seed) * 0.5 + 0.5;
  // The noise bunches around the middle: where to cut it to lose about `gaps` of the length.
  const cut = 0.12 + gaps * 1.1;
  const half = width / 2 / EDGE;
  for (const p of pts) {
    const s = s0 + p.s * stretch;
    const drift = valueNoise(s / 17, 0.5, seed) * wander;
    let ends = 1;
    if (fadeStart > 0) ends *= smoothstep(0, fadeStart, p.s);
    if (fadeEnd > 0) ends *= smoothstep(0, fadeEnd, length - p.s);
    // Where the ground took a print at all (both wheels), and where it is a rut.
    const pair = noise01(s / patch, 31) * 0.75 + noise01(s / (patch * 0.37), 43) * 0.25;
    const rut = Math.min(1, ruts * 1.6) * smoothstep(0.62 - ruts * 0.5, 0.78 - ruts * 0.4, noise01(s / 23, 77)) * 0.85 + 0.15;
    for (let w = 0; w < 2; w++) {
      // (-dz, dx) points to the driver's right.
      const off = (w === 0 ? -1 : 1) * (gauge / 2) + drift + valueNoise(s / 6, 7.5 + w * 9, seed) * 0.07;
      // Each wheel also comes and goes a little on its own: harder ground takes less of a print.
      const n = pair * 0.72 + noise01(s / (patch * 0.45), 57 + w * 5) * 0.28;
      const keep = gaps > 0 ? smoothstep(cut - 0.07, cut + 0.07, n) : 1;
      const dark = strength * p.w * ends * keep * (0.6 + 0.4 * noise01(s / 3.1, 91 + w));
      const row: DV[] = ACROSS.map((u) => ({
        x: p.x - p.dz * (off + u * half),
        z: p.z + p.dx * (off + u * half),
        a: [u, s, dark, rut, -p.dz, p.dx],
      }));
      const last = prev[w];
      // Nothing to draw where both ends have faded out.
      if (last && (dark > 0.01 || last[0].a[2] > 0.01)) strip(drape, last, row);
      prev[w] = row;
    }
  }
  if (!drape.idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(drape.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(drape.nor, 3));
  g.setAttribute('aTrack', new THREE.Float32BufferAttribute(drape.attr[0], 4));
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(drape.attr[1], 2));
  g.setIndex(drape.idx);
  g.computeBoundingSphere();
  return g;
}

const vertex = /* glsl */ `
  attribute vec4 aTrack;
  attribute vec2 aSide;
  varying vec4 vTrack;
  varying vec2 vSide;
  varying vec3 vNormal;
  varying vec3 vWorld;
  void main() {
    vTrack = aTrack;
    vSide = aSide;
    vNormal = normal;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uTone;
  uniform vec3 uAmbient;
  varying vec4 vTrack;
  varying vec2 vSide;
  varying vec3 vNormal;
  varying vec3 vWorld;
  // A bump of width w around c, 0..1.
  float bump(float x, float c, float w) { float t = clamp(1.0 - abs(x - c) / w, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  void main() {
    float u = vTrack.x;
    float a = abs(u);
    float s = vTrack.y;
    float dark = clamp(vTrack.z, 0.0, 1.0);
    float rut = vTrack.w * dark;
    // The print: where the tyre pressed, with a soft, slightly ragged edge.
    float print = 1.0 - smoothstep(0.36, 0.5, a + sin(s * 2.3 + u * 3.0) * 0.03);
    // Tread ridges across it, about 30 cm apart, gone where they would shimmer.
    float fw = fwidth(s);
    float tread = (0.5 + 0.5 * cos(s * 20.0 + a * 4.0)) * (1.0 - smoothstep(0.06, 0.16, fw));
    // A rut seen across: a groove the width of the print, its walls rising to
    // a lip of pushed-up earth each side. The slope tilts the ground normal.
    float slope = (bump(a, 0.45, 0.12) * 2.0 - bump(a, 0.76, 0.22) * 1.1) * sign(u);
    slope += (tread - 0.5) * 0.35 * print;
    vec3 n0 = normalize(vNormal);
    vec3 n = normalize(n0 - vec3(vSide.x, 0.0, vSide.y) * slope * (0.15 + rut * 1.1));
    // Lit like the ground: the change in sunlight against the light it already has.
    float sun = dot(uSunColor, vec3(0.333));
    float flatLit = sun * max(dot(n0, uSunDir), 0.0) + dot(uAmbient, vec3(0.333));
    float shade = 1.0 + sun * (max(dot(n, uSunDir), 0.0) - max(dot(n0, uSunDir), 0.0)) / max(flatLit, 0.08);
    // Lips of loose earth catch a little more light; the floor of a rut is
    // packed and damp, darker than a mere print.
    shade *= 1.0 + bump(a, 0.7, 0.22) * rut * 0.12;
    vec3 m = mix(vec3(1.0), uTone, dark * print * (0.78 + 0.22 * tread) * (0.75 + 0.35 * rut)) * clamp(shade, 0.55, 1.5);
    float dist = length(vWorld - cameraPosition);
    // The print fades into the haze (and any cloud) with the ground it is on.
    float seen = 1.0 - fogAmount(dist, vWorld.y);
    if (uCloudOn > 0.0) seen *= clamp((cloudOver(vec3(1.0), vWorld, dist) - cloudOver(vec3(0.0), vWorld, dist)).g, 0.0, 1.0);
    // Multiplied into the frame twice over (see the blending): grey leaves it alone.
    gl_FragColor = vec4(mix(vec3(1.0), m, seen) * 0.5, 1.0);
  }
`;

/**
 * The material for `tyreTrackGeometry`; make one and share it. `tone` is what
 * the ground is multiplied by in the middle of a full-strength print.
 */
export function tyreTrackMaterial(tone = 0x76685a): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms, uTone: { value: new THREE.Color(tone) } },
    vertexShader: vertex,
    fragmentShader: retroCommon + fragment,
    transparent: true,
    depthWrite: false,
    // frame * colour * 2: below grey darkens, above lightens.
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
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
