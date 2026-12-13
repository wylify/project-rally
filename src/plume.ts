// Standing steam and smoke: hot springs and bath houses (nippon.ts), chimneys,
// cooling towers, vents and flares (industrySky.ts). The technique of the
// trail's smoke gates (trail/smoke.ts): each plume is one instanced,
// camera-facing ribbon that widens as it rises and bends with the wind, with a
// soft puff texture churning up it, so there are no card edges. It is lit by
// the sun and sky and hazed like the land. All motion is on the GPU (nothing
// to do per frame), one draw call per stretch of road however many plumes.

import * as THREE from 'three';
import { retroCommon, retroUniforms } from './retro';
import { settings } from './settings';

export interface Plume {
  /** The mouth it comes out of. */
  x: number;
  y: number;
  z: number;
  kind: 'steam' | 'smoke';
  /** How high it climbs (m). */
  h: number;
  /** Half width at the mouth and at the top (m). */
  r0: number;
  r1: number;
  /** How far down wind the top is carried (m). */
  drift: number;
  /** Colour at the mouth and at the top. */
  low: number;
  high: number;
  /** Opacity of its thickest part. */
  alpha: number;
  /** How fast it churns upward (m/s, near the mouth). */
  speed: number;
  /** Not drawn beyond this (m). */
  far: number;
  /** Light from below after dark (lamps, windows, furnaces), 0 = none. */
  glow?: number;
}

/** Rows of quads up a plume, for the bend. */
const ROWS = 12;
/** Which way the air moves, over the ground (also the petals' and the trees' rough heading). */
const WIND = new THREE.Vector2(1, 0.35).normalize();

const wind = { value: WIND };
/** 0 on a hot day, 1 in a hard frost: steam thickens in the cold. */
const cold = { value: 0.5 };

/** The air temperature of the sector being driven (°C). */
export function setPlumeAir(tempC: number): void {
  cold.value = Math.min(1, Math.max(0, (22 - tempC) / 24));
}

/** Lumpy puffs that tile both ways (cellular noise): red is the big billows,
 *  green their finer crumbs. */
function puffTexture(): THREE.DataTexture {
  const S = 128;
  const hash = (x: number, y: number, k: number) => {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1103515245);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  // Distance to the nearest of one point per cell, turned inside out: round lumps.
  const lumps = (u: number, v: number, n: number, k: number) => {
    const x = u * n;
    const y = v * n;
    let best = 9;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const cx = Math.floor(x) + i;
        const cy = Math.floor(y) + j;
        const wx = ((cx % n) + n) % n;
        const wy = ((cy % n) + n) % n;
        best = Math.min(best, Math.hypot(cx + hash(wx, wy, k) - x, cy + hash(wx, wy, k + 1) - y));
      }
    return Math.max(0, 1 - best);
  };
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const v = y / S;
      const big = lumps(u, v, 4, 11) * 0.62 + lumps(u, v, 8, 23) * 0.38;
      const small = lumps(u, v, 9, 37) * 0.6 + lumps(u, v, 18, 41) * 0.4;
      const i = (y * S + x) * 4;
      data[i] = Math.min(255, big * 330);
      data[i + 1] = Math.min(255, small * 330);
      data[i + 3] = 255;
    }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const vertex = /* glsl */ `
  uniform float uTime;
  uniform vec2 uPlumeWind;
  uniform float uCold;
  attribute vec3 aBase;
  attribute vec4 aShape; // height, half width at mouth and top, drift
  attribute vec4 aLow;   // colour, opacity
  attribute vec4 aHigh;  // colour, 1 = steam
  attribute vec4 aMore;  // speed, far, glow, seed
  varying vec3 vUv;      // across -1..1, up 0..1, texture run
  varying vec4 vColor;
  varying vec3 vWorld;
  varying vec3 vRight;
  varying vec3 vFront;
  varying float vSeed;
  varying float vGlow;
  varying float vSteam;

  void main() {
    float h = position.y;
    float seed = aMore.w;
    float steam = aHigh.w;
    float height = aShape.x * mix(1.0, mix(0.75, 1.2, uCold), steam);
    // Gusts: the lean swells and swings a little, each plume on its own.
    float gust = 0.8 + 0.3 * sin(uTime * 0.31 + seed * 40.0) * sin(uTime * 0.17 + seed * 17.0);
    float swing = 0.22 * sin(uTime * 0.11 + seed * 23.0);
    vec2 w = vec2(uPlumeWind.x - uPlumeWind.y * swing, uPlumeWind.y + uPlumeWind.x * swing) * aShape.w * gust;
    // A slow snake that travels up it.
    float t = uTime * aMore.x / height;
    float snake = (sin(h * 7.0 - t * 5.0 + seed * 30.0) * 0.6 + sin(h * 13.0 - t * 8.0 + seed * 11.0) * 0.3) * h;
    vec3 base = aBase;
    float h2 = min(h + 0.05, 1.0);
    float h1 = h2 - 0.05;
    // Rising fast at first, then laid over by the wind.
    vec3 p = base + vec3(w.x * pow(h, 1.7), height * pow(h, 0.82), w.y * pow(h, 1.7));
    vec3 ahead = vec3(w.x * (pow(h2, 1.7) - pow(h1, 1.7)), height * (pow(h2, 0.82) - pow(h1, 0.82)), w.y * (pow(h2, 1.7) - pow(h1, 1.7)));
    vec3 along = normalize(ahead);
    vec3 toCam = normalize(cameraPosition - p);
    vec3 right = cross(along, toCam);
    float len = length(right);
    // Looked at down its own length: any level direction will do.
    right = len > 0.05 ? right / len : normalize(vec3(-toCam.z, 0.0, toCam.x));
    // Billows: it swells and pinches as they go up.
    float swell = 1.0 + 0.2 * sin(h * 11.0 - t * 11.0 + seed * 50.0) + 0.12 * sin(h * 23.0 - t * 19.0 + seed * 80.0);
    float wide = mix(aShape.y, aShape.z, pow(h, 0.8)) * swell;
    float dist = length(cameraPosition - base);
    // Gone beyond its range.
    float on = 1.0 - smoothstep(aMore.y * 0.8, aMore.y, dist);
    p += right * (position.x * wide + snake * aShape.z * 0.25) * step(0.001, on);
    vUv = vec3(position.x, h, height / (3.0 * (aShape.y + aShape.z)));
    float thick = mix(1.0, mix(0.75, 1.3, uCold), steam);
    vColor = vec4(mix(aLow.rgb, aHigh.rgb, smoothstep(0.05, 0.8, h)), aLow.a * thick * on);
    vWorld = p;
    vRight = right;
    vFront = normalize(cross(right, along));
    if (dot(vFront, toCam) < 0.0) vFront = -vFront;
    vSeed = seed + fract(t * 0.001);
    vGlow = aMore.z;
    vSteam = steam;
    // The texture's run up it, at the plume's own pace.
    vUv.z = h * vUv.z - uTime * aMore.x / (3.0 * (aShape.y + aShape.z));
    gl_Position = on > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uAmbient;
  uniform float uNight;
  varying vec3 vUv;
  varying vec4 vColor;
  varying vec3 vWorld;
  varying vec3 vRight;
  varying vec3 vFront;
  varying float vSeed;
  varying float vGlow;
  varying float vSteam;

  void main() {
    float x = vUv.x;
    float h = vUv.y;
    vec2 uv = vec2(x * 0.34 + vSeed, vUv.z + vSeed * 7.0);
    float big = texture2D(uMap, uv).r;
    #ifdef LOW
      float d = big;
    #else
      // A second, finer layer running faster, so it churns instead of sliding.
      float fine = texture2D(uMap, uv * vec2(1.9, 1.7) + vec2(0.37, vUv.z * 0.6)).g;
      float d = big * 0.65 + fine * 0.35;
    #endif
    // Round across, ragged at the sides, breaking into separate puffs higher up.
    float round = 1.0 - x * x;
    float body = smoothstep(0.02, 0.75, round * 1.15 + (d - 0.55) * (1.1 + 1.1 * h) - 0.22 - 0.22 * h);
    float alpha = body * (1.0 - smoothstep(0.92, 1.0, abs(x)));
    alpha *= smoothstep(0.0, 0.1, h) * (1.0 - smoothstep(0.45, 1.0, h + (0.5 - big) * 0.35));
    alpha *= vColor.a * (0.75 + 0.45 * d);
    vec3 to = vWorld - cameraPosition;
    float dist = length(to);
    // Thin out when the camera is about to pass through it.
    alpha *= smoothstep(1.5, 9.0, dist);
    if (alpha < 0.015) discard;

    // Lit as a round body: the sun on one flank, the sky above, a floor so it
    // still shows after dark.
    vec3 N = normalize(vRight * x * 0.9 + vFront * sqrt(max(0.0, 1.0 - x * x * 0.81)) + vec3(0.0, 0.35, 0.0));
    float diff = dot(N, uSunDir) * 0.45 + 0.55;
    vec3 light = clamp(uAmbient * 1.05 + uSunColor * (0.22 + 0.62 * diff), vec3(0.2), vec3(1.12));
    // Water vapour is white whatever the hour: it takes less of the light's tint.
    light = mix(light, vec3(min(1.04, dot(light, vec3(0.33)) * 1.14)), 0.55 * vSteam);
    // Lumps: their crowns catch the light, the folds between stay shaded.
    vec3 c = vColor.rgb * light * (0.72 + 0.55 * d);
    // The sun behind it shines through the thin edges.
    vec3 V = to / max(dist, 0.001);
    c += uSunColor * pow(max(dot(V, uSunDir), 0.0), 5.0) * (1.0 - body) * 0.45;
    // Lamps and windows under it after dark.
    c += vec3(1.0, 0.66, 0.36) * vGlow * uNight * (1.0 - h) * (1.0 - h) * (0.6 + 0.6 * d) * 0.5;

    float f = fogAmount(dist, vWorld.y);
    c = mix(c, fogColorFor(V), f);
    c = cloudOver(c, vWorld, dist);
    alpha *= 1.0 - smoothstep(1.6, 2.0, max(dist - uFogNear, 0.0) / uFogFar);
    gl_FragColor = vec4(c, alpha);
  }
`;

let texture: THREE.DataTexture | null = null;
const materials: (THREE.ShaderMaterial | null)[] = [null, null];

/** One material for all plumes (a cheaper one, a single texture read, below HIGH graphics). */
function material(low: boolean): THREE.ShaderMaterial {
  texture ??= puffTexture();
  return (materials[low ? 1 : 0] ??= new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms, uMap: { value: texture }, uPlumeWind: wind, uCold: cold },
    defines: low ? { LOW: '' } : {},
    vertexShader: retroCommon + vertex,
    fragmentShader: retroCommon + fragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
}

let strip: { pos: THREE.Float32BufferAttribute; idx: number[] } | null = null;
const col = new THREE.Color();

/** All the plumes of a stretch in one mesh (its geometry is its own, to be
 *  disposed with the stretch; the material is shared). Null when it has none. */
export function plumeMesh(plumes: readonly Plume[]): THREE.Mesh | null {
  if (!plumes.length) return null;
  if (!strip) {
    const pos: number[] = [];
    const idx: number[] = [];
    for (let r = 0; r <= ROWS; r++) pos.push(-1, r / ROWS, 0, 1, r / ROWS, 0);
    for (let r = 0; r < ROWS; r++) idx.push(r * 2, r * 2 + 1, r * 2 + 2, r * 2 + 1, r * 2 + 3, r * 2 + 2);
    strip = { pos: new THREE.Float32BufferAttribute(pos, 3), idx };
  }
  const n = plumes.length;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', strip.pos.clone());
  geo.setIndex(strip.idx);
  geo.instanceCount = n;
  const base = new Float32Array(n * 3);
  const shape = new Float32Array(n * 4);
  const low = new Float32Array(n * 4);
  const high = new Float32Array(n * 4);
  const more = new Float32Array(n * 4);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  let reach = 0;
  plumes.forEach((p, i) => {
    base.set([p.x, p.y, p.z], i * 3);
    shape.set([p.h, p.r0, p.r1, p.drift], i * 4);
    col.setHex(p.low, THREE.LinearSRGBColorSpace);
    low.set([col.r, col.g, col.b, p.alpha], i * 4);
    col.setHex(p.high, THREE.LinearSRGBColorSpace);
    high.set([col.r, col.g, col.b, p.kind === 'steam' ? 1 : 0], i * 4);
    // A different moment of the churn for each, from where it stands.
    const seed = Math.abs(Math.sin(p.x * 12.9898 + p.z * 78.233 + p.y) * 43758.5453) % 1;
    more.set([p.speed, p.far, p.glow ?? 0, seed], i * 4);
    box.expandByPoint(v.set(p.x, p.y, p.z));
    box.expandByPoint(v.set(p.x, p.y + p.h * 1.2, p.z));
    reach = Math.max(reach, p.drift * 1.4 + p.r1 * 1.6);
  });
  geo.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 3));
  geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 4));
  geo.setAttribute('aLow', new THREE.InstancedBufferAttribute(low, 4));
  geo.setAttribute('aHigh', new THREE.InstancedBufferAttribute(high, 4));
  geo.setAttribute('aMore', new THREE.InstancedBufferAttribute(more, 4));
  // The shader spreads them past their mouths.
  geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  geo.boundingSphere.radius += reach;
  const mesh = new THREE.Mesh(geo, material(settings.graphics !== 'high'));
  mesh.renderOrder = 5;
  return mesh;
}
