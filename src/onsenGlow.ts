// Lamplight of the onsen street that is not a real light: warm pools on the
// paving and the walls under lamps and porches, and the glow streaks of lamps
// and lit windows mirrored in the creek and on wet stone. The houses and the
// street (onsenHouses.ts, nipponStreet.ts) collect them while a stretch is
// built; nippon.ts draws them as one see-through mesh, one draw call per stretch.
// Nothing here costs a light or a second look at the scene: every card is a
// quad with a soft picture made in the shader.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { passLamp } from './passLights';
import { retroCommon, retroUniforms } from './retro';

type V3 = [number, number, number];

interface Card {
  p: [V3, V3, V3, V3];
  hex: number;
  /** Strength at full evening, about 0..1. */
  a: number;
  /** 0: a round pool on a wall; 1: a streak standing in water or wet stone (wobbles, breaks up); 2: a pool on the ground;
   *  3: a small lamp or reflector facing the eye, never smaller than a pixel or two, so it does not flicker far off. */
  kind: 0 | 1 | 2 | 3;
  /** Which part of the soft picture the corners show (default: all of it, -1..1). */
  at?: [number, number][];
}

/** The stretch being built collects them here. */
export const glowCards: Card[] = [];

const LEVEL: [number, number] = [0, 0];

/** How far lamps are lit (weather.ts `evening`). */
export function evening(b: Biome): number {
  return b.night ? 1 : (b.evening ?? 0);
}

/** A pool of light lying on the ground round (x, y, z), `r` m wide each way. */
export function groundPool(x: number, y: number, z: number, r: number, hex: number, a: number): void {
  glowCards.push({ p: [[x - r, y, z + r], [x + r, y, z + r], [x + r, y, z - r], [x - r, y, z - r]], hex, a, kind: 2 });
}

/** The same on ground that slopes, by its corners in turn. */
export function glowCard(p: [V3, V3, V3, V3], hex: number, a: number): void {
  glowCards.push({ p, hex, a, kind: 2 });
}

/** One piece of a pool that bends with the road: its corners, and their places in the soft picture (-1..1). */
export function glowPiece(p: [V3, V3, V3, V3], at: [number, number][], hex: number, a: number, ground = true): void {
  glowCards.push({ p, hex, a, kind: ground ? 2 : 0, at });
}

/** A marker light, `r` m across the glow. */
export function marker(x: number, y: number, z: number, r: number, hex: number, a: number): void {
  glowCards.push({ p: [[-r, 0, r], [r, 0, r], [r, 0, r], [-r, 0, r]], hex, a, kind: 3 });
  streakAt.push([x, y, z]);
  streakSlope.push(LEVEL);
}

/** A pool on any plane, by its corners in turn. */
export function pool(p: [V3, V3, V3, V3], hex: number, a: number): void {
  glowCards.push({ p, hex, a, kind: 0 });
}

/**
 * The reflection of a light at (x, z), on a level surface at height y: a streak lying on it from under
 * the light toward the camera. Which way that is only the shader knows, so the card is a point drawn
 * out there: `len` long and `w` wide. `slope`: how the surface rises along world x and z.
 */
export function streak(x: number, y: number, z: number, w: number, len: number, hex: number, a: number, slope: [number, number] = LEVEL): void {
  const p: V3 = [x, y, z];
  glowCards.push({ p: [[-w, 0, len], [w, 1, len], [w, 1, len], [-w, 0, len]], hex, a, kind: 1 });
  streakAt.push(p);
  streakSlope.push(slope);
}
const streakAt: V3[] = [];
/** Rise of the surface per metre along world x and z. */
const streakSlope: [number, number][] = [];

const vertex = /* glsl */ `
  attribute vec3 color;
  attribute vec2 aAt;
  attribute float aKind;
  attribute vec3 aRoot;
  attribute vec2 aSize;
  attribute vec2 aSlope;
  varying vec3 vCol;
  varying vec2 vAt;
  varying float vKind;
  varying vec3 vWorld;
  uniform vec2 uSnapRes;
  void main() {
    vCol = color;
    vAt = aAt;
    vKind = aKind;
    vec3 w = position;
    if (aKind > 0.5 && aKind < 1.5) {
      // Laid out on the surface from under the light toward the eye.
      vec2 d = cameraPosition.xz - aRoot.xz;
      float l = max(length(d), 0.01);
      d /= l;
      float t = aAt.y * 0.5 + 0.5;
      float len = min(aSize.y, l * 0.55);
      w = vec3(aRoot.x + d.x * len * t - d.y * aAt.x * aSize.x * (1.0 + t * 0.7), aRoot.y, aRoot.z + d.y * len * t + d.x * aAt.x * aSize.x * (1.0 + t * 0.7));
      w.y += dot(w.xz - aRoot.xz, aSlope);
    }
    if (aKind > 2.5) {
      vec3 e = cameraPosition - aRoot;
      float l = max(length(e), 0.01);
      vec3 side = normalize(vec3(e.z, 0.0, -e.x) + vec3(1e-4, 0.0, 0.0));
      vec3 up = cross(e / l, side);
      // At least two pixels each way (the picture is some 240 or more high), a touch nearer than what it is fixed to.
      float r = max(aSize.x, l * 0.0075);
      w = aRoot + side * aAt.x * r + up * aAt.y * r + e / l * 0.15;
    }
    vWorld = w;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
    if (aKind > 0.5 && aKind < 2.5) {
      // Light falls on whatever lies there: walks, steps, snow. So the card is tested as if it lay LIFT
      // higher (same place on the screen), and does not end in a line where it dips under a raised edge.
      float lift = aKind > 1.5 ? 0.18 : 0.1;
      float f = clamp(lift / max(cameraPosition.y - w.y, 0.01), 0.0, 0.7);
      vec4 q = projectionMatrix * viewMatrix * vec4(mix(w, cameraPosition, f), 1.0);
      if (gl_Position.w > 0.1 && q.w > 0.05) gl_Position.z = q.z / q.w * gl_Position.w;
    }
  }
`;
const fragment = /* glsl */ `
  uniform float uTime;
  uniform float uPower;
  varying vec3 vCol;
  varying vec2 vAt;
  varying float vKind;
  varying vec3 vWorld;
  void main() {
    float a;
    if (vKind > 0.5 && vKind < 1.5) {
      float t = vAt.y * 0.5 + 0.5;
      // Ripples bend the streak and break it into bars.
      float x = vAt.x + 0.22 * sin(vWorld.x * 3.1 + vWorld.z * 2.3 + uTime * 1.7) + 0.13 * sin(vWorld.z * 7.3 - vWorld.x * 5.1 - uTime * 2.6);
      float bars = 0.62 + 0.38 * sin((vWorld.x + vWorld.z) * 6.0 + uTime * 2.2 + sin(vWorld.x * 2.1 - uTime) * 1.5);
      a = max(0.0, 1.0 - x * x * 1.6);
      a *= a * smoothstep(0.0, 0.06, t) * pow(1.0 - t, 1.3) * bars * 1.3;
    } else if (vKind > 2.5) {
      float d = min(1.0, dot(vAt, vAt));
      a = (1.0 - d) * (1.0 - d) * 0.6 + exp(-d * 14.0);
    } else {
      // Bright in the middle without a core, running out softly to nothing.
      float d = min(1.0, dot(vAt, vAt));
      a = (1.0 - d) * (1.0 - d) * (1.0 - 0.35 * exp(-d * 9.0));
    }
    float dist = length(vWorld - cameraPosition);
    a *= (1.0 - fogAmount(dist, vWorld.y)) * uPower;
    gl_FragColor = vec4(vCol * a, 1.0);
  }
`;

let mat: THREE.ShaderMaterial | null = null;
const power = { value: 1 };

/** Everything collected since the last call as one mesh, or null (also by day). */
export function glowMesh(b: Biome): THREE.Mesh | null {
  const cards = glowCards.splice(0);
  const roots = streakAt.splice(0);
  const slopes = streakSlope.splice(0);
  const ev = evening(b);
  if (!cards.length || ev < 0.3) return null;
  power.value = ev >= 1 ? 1 : ev * 0.7;
  // The lamps these pools belong to shine on the car as well: over a pool on the ground, at one on a wall.
  for (const q of cards) {
    if (q.kind !== 0 && q.kind !== 2) continue;
    const [x, y, z] = [0, 1, 2].map((k) => (q.p[0][k] + q.p[1][k] + q.p[2][k] + q.p[3][k]) / 4);
    const wide = Math.min(6, Math.hypot(q.p[2][0] - q.p[0][0], q.p[2][1] - q.p[0][1], q.p[2][2] - q.p[0][2]) / 2.8);
    if (wide > 0.7) passLamp(x, y + (q.kind === 2 ? 1.6 + wide * 0.55 : 0), z, q.hex, q.a * power.value * 1.7, 2 + wide * wide * 0.4);
  }
  const n = cards.length;
  const pos = new Float32Array(n * 12);
  const col = new Float32Array(n * 12);
  const at = new Float32Array(n * 8);
  const kind = new Float32Array(n * 4);
  const root = new Float32Array(n * 12);
  const size = new Float32Array(n * 8);
  const slope = new Float32Array(n * 8);
  const idx: number[] = [];
  const c = new THREE.Color();
  const Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  let s = 0;
  cards.forEach((q, i) => {
    c.setHex(q.hex).multiplyScalar(q.a);
    const rooted = q.kind === 1 || q.kind === 3;
    const g = rooted ? slopes[s] : null;
    const r = rooted ? roots[s++] : null;
    for (let k = 0; k < 4; k++) {
      const o = i * 4 + k;
      // (A streak's corners are only known in the shader: its root stands for them in the bounds.)
      pos.set(r ?? q.p[k], o * 3);
      col.set([c.r, c.g, c.b], o * 3);
      at.set(q.at?.[k] ?? Q[k], o * 2);
      kind[o] = q.kind;
      if (r) {
        root.set(r, o * 3);
        size.set([q.p[1][0], q.p[0][2]], o * 2);
        slope.set(g!, o * 2);
      }
    }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aAt', new THREE.BufferAttribute(at, 2));
  g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  g.setAttribute('aRoot', new THREE.BufferAttribute(root, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 2));
  g.setAttribute('aSlope', new THREE.BufferAttribute(slope, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.boundingSphere!.radius += 8;
  mat ??= new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms, uPower: power },
    vertexShader: retroCommon + vertex,
    fragmentShader: retroCommon + fragment,
    transparent: true,
    depthWrite: false,
    // ("Screen": light adds up toward white but never blows out, however many pools overlap.)
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcColorFactor,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(g, mat);
  // After the water and the road, before the steam.
  mesh.renderOrder = 1;
  mesh.userData.keepMaterial = true;
  return mesh;
}
