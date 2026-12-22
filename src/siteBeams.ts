// Light in halls: soft shafts of sun slanting in through roof glass, holes and
// windows with dust drifting in them and a bright patch where they land, and
// at night the cones under hanging lamps.
//
// A shaft is a box in space (an opening pushed along the sun's rays). Its
// shader follows the view ray through the box and adds up a density that is
// nothing at the sides, thins out toward the floor and never has an edge; the
// sum is a polynomial along the ray, so four samples give it exactly, without
// banding or noise. From inside the box the same sum starts at the camera.

import * as THREE from 'three';
import { retroUniforms } from './retro';
import { CELL, lanesOf, roofPoint } from './siteKitPlan';
import type { SitePlan } from './siteKitPlan';
import { add, cross, dot, len, norm, sub } from './siteSkin';
import type { V } from './siteSkin';
import { TH, wallFrame } from './siteShell';
import type { SiteEnv } from './siteShell';
import type { SiteLane } from './siteTypes';

/** A shaft or cone: `c` the middle of its opening, `u` and `v` half its width and height, `d` its way (with length). */
/** The space light may fill: its middle on the floor, the way it runs, half its width and length, the walls' height. */
export interface Room {
  o: V;
  a: V;
  hw: number;
  hl: number;
  h: number;
}

export interface Beam {
  room?: Room;
  c: V;
  u: V;
  v: V;
  d: V;
  /** Strength: sun beams about 1. Under 0: a lamp's cone. */
  k: number;
}

/** A bright patch on a floor or wall: its middle, half axes and normal. */
export interface Patch {
  room?: Room;
  c: V;
  u: V;
  v: V;
  n: V;
  k: number;
  lamp: boolean;
}

/** The sun as halls see it: never lower than this, or its shafts would skim along under the roof. */
const LOWEST = 0.36;

export function sunFor(env: SiteEnv): V {
  const s = norm(env.sunDir);
  return s[1] >= LOWEST ? s : norm([s[0], LOWEST * (Math.hypot(s[0], s[2]) / 0.94 || 1), s[2]]);
}

const MOST = 26;

/** Shafts and patches of a hall, in its own frame. `rot`: how the building is turned. */
export function beamsOf(p: SitePlan, env: SiteEnv, rot: number): { beams: Beam[]; patches: Patch[] } {
  const beams: Beam[] = [];
  const patches: Patch[] = [];
  const { b } = p;
  if (env.night || env.dull) {
    // Hanging lamps throw soft cones; by day in dull weather only a hint of them.
    const k = env.night ? 1 : 0.35;
    for (const [x, y, z] of p.lamps) {
      const r = Math.min(4.6, y * 0.5);
      let floor = 0;
      for (const q of b.decks) if (Math.abs(x - q.x) < q.w / 2 && Math.abs(z - q.z) < q.d / 2) floor = Math.max(floor, (q.y0 + q.y1) / 2);
      if (y - floor < 1.5) continue;
      beams.push({ c: [x, y - 0.05, z], u: [r, 0, 0], v: [0, 0, r], d: [0, floor - y + 0.1, 0], k: -k });
      patches.push({ c: [x, floor + 0.05, z], u: [r * 1.15, 0, 0], v: [0, 0, r * 1.15], n: [0, 1, 0], k: 0.55 * k, lamp: true });
    }
    return { beams, patches };
  }
  const s = sunFor(env);
  // The sun in the building's frame.
  const [c, q] = [Math.cos(rot), Math.sin(rot)];
  const S: V = [s[0] * c - s[2] * q, s[1], s[0] * q + s[2] * c];
  const [hw, hd] = [b.w / 2 - TH, b.d / 2 - TH];
  const cast = (o: V, u: V, v: V, n: V, k: number) => {
    const face = dot(n, S);
    if (face < 0.08) return;
    // How far to the floor, a deck or a wall.
    let t = o[1] / S[1];
    let hit: V = [0, 1, 0];
    let lift = 0.05;
    const walls: [number, V][] = [
      [S[0] > 0 ? (o[0] + hw) / S[0] : S[0] < 0 ? (hw - o[0]) / -S[0] : 1e9, [Math.sign(S[0]), 0, 0]],
      [S[2] > 0 ? (o[2] + hd) / S[2] : S[2] < 0 ? (hd - o[2]) / -S[2] : 1e9, [0, 0, Math.sign(S[2])]],
    ];
    for (const [w, m] of walls) if (w < t && w > 0) [t, hit, lift] = [w, m, 0.08];
    for (const g of b.decks) {
      const y = Math.max(g.y0, g.y1);
      const td = (o[1] - y) / S[1];
      if (td <= 0.5 || td >= t) continue;
      const [x, z] = [o[0] - S[0] * td, o[2] - S[2] * td];
      if (Math.abs(x - g.x) < g.w / 2 && Math.abs(z - g.z) < g.d / 2 && g.y0 === g.y1) [t, hit, lift] = [td, [0, 1, 0], 0.05];
    }
    if (t < 1.2) return;
    const end = add(o, S, -t);
    beams.push({ c: o, u, v, d: add([0, 0, 0], S, -t), k: k * Math.min(1, 0.35 + face) });
    // The opening's outline where the rays land.
    const flat = (a: V): V => sub(a, add([0, 0, 0], S, dot(a, hit) / dot(S, hit)));
    const [pu, pv] = [flat(u), flat(v)];
    const kk = Math.min(1, 9 / (len(pu) * len(pv) + 1));
    patches.push({ c: add(end, hit, lift), u: pu, v: pv, n: hit, k: k * (0.75 + 0.9 * kk) * (hit[1] ? 1 : 0.7), lamp: false });
  };
  const D = roofPoint(p, 1, 0, 0);
  const A = roofPoint(p, 0, 0, 1);
  p.prof.forEach((g, j) => {
    for (let i = 0; i + 1 < p.ts.length; i++) {
      const state = p.cells[j][i];
      if (state !== CELL.GLASS && state !== CELL.HOLE) continue;
      const o = roofPoint(p, (g.s0 + g.s1) / 2, (g.y0 + g.y1) / 2 - 0.05, (p.ts[i] + p.ts[i + 1]) / 2);
      const m = state === CELL.HOLE ? 0.36 : 0.5;
      const u = add([0, 0, 0], A, (p.ts[i + 1] - p.ts[i]) * m * 0.94);
      const v: V = [D[0] * (g.s1 - g.s0) * m, (g.y1 - g.y0) * m, D[2] * (g.s1 - g.s0) * m];
      let n = norm(cross(u, v));
      if (g.face) {
        const out = p.b.roof === 'saw' ? -1 : g.y1 > g.y0 ? -1 : 1;
        n = [D[0] * out, 0, D[2] * out];
      } else if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
      cast(o, u, v, n, state === CELL.HOLE ? 0.95 : 0.8);
    }
  });
  for (const w of p.walls) {
    const f = wallFrame(b.w, b.d, w.side);
    const open = (u0: number, u1: number, y0: number, y1: number, k: number) => cast(f.at((u0 + u1) / 2, (y0 + y1) / 2, -TH), add([0, 0, 0], f.r, ((u1 - u0) / 2) * 0.9), [0, ((y1 - y0) / 2) * 0.9, 0], f.n, k);
    for (const q2 of w.cells) if (q2.y1 > 3) open(q2.u0, q2.u1, q2.y0, q2.y1, 0.6);
    for (const h of w.holes) if (!h.door || h.door.road) open(h.u0, h.u1, Math.max(0.2, h.y0), h.y1, h.door ? 0.5 : 0.8);
  }
  // Only the strongest when there are too many, spread over the hall.
  const size = (m: Beam) => m.k * len(cross(m.u, m.v)) * (m.v[1] > 0 && Math.abs(m.u[1]) < 1e-6 && Math.hypot(m.v[0], m.v[2]) < 1e-6 ? 0.45 : 1);
  if (beams.length > MOST) {
    const keep = beams.map((m, i) => [size(m), i]).sort((x, y) => y[0] - x[0]).slice(0, MOST).map((x) => x[1]).sort((x, y) => x - y);
    return { beams: keep.map((i) => beams[i]), patches: keep.map((i) => patches[i]) };
  }
  return { beams, patches };
}

// ------------------------------------------------------------------ meshes

let boxGeo: THREE.BufferGeometry | null = null;
let quadGeo: THREE.BufferGeometry | null = null;

const beamVertex = /* glsl */ `
  attribute vec3 iC;
  attribute vec3 iU;
  attribute vec3 iV;
  attribute vec3 iD;
  attribute float iK;
  attribute vec2 iRoom;
  attribute vec4 iFrame;
  varying vec3 vAt;
  varying vec3 vCam;
  varying vec4 vRay;
  varying vec2 vRoom;
  varying vec3 vWorld;
  varying float vK;
  varying float vIn;
  varying float vLen;
  void main() {
    vK = iK;
    // Position in the box: across -1..1, along 0..1.
    vec3 q = vec3(position.xy, position.z);
    vec4 w = modelMatrix * vec4(iC + iU * q.x + iV * q.y + iD * q.z, 1.0);
    vWorld = w.xyz;
    vAt = q;
    // The camera in the same coordinates (Cramer's rule on the skewed box).
    vec3 eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    // The ray across and along the hall, from its middle.
    vec2 r0 = eye.xz - iFrame.xy, r1 = iC.xz + iU.xz * q.x + iV.xz * q.y + iD.xz * q.z - iFrame.xy;
    vec2 al = iFrame.zw, ac = vec2(al.y, -al.x);
    vRay = vec4(dot(r0, ac), dot(r0, al), dot(r1, ac), dot(r1, al));
    vRoom = iRoom;
    vec3 cam = eye - iC;
    vec3 vd = cross(iV, iD);
    float det = dot(iU, vd);
    vCam = vec3(dot(cam, vd), dot(iU, cross(cam, iD)), dot(iU, cross(iV, cam))) / det;
    vLen = length(iD);
    // Just outside counts as inside: the near plane would cut the front faces open.
    vec3 room = vec3(1.2 / length(iU), 1.2 / length(iV), 1.2 / vLen);
    vec3 lo = step(vec3(-1.0, -1.0, 0.0) - room, vCam) * step(vCam, vec3(1.0) + room);
    vIn = lo.x * lo.y * lo.z;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const beamFragment = /* glsl */ `
  uniform vec3 uBeam;
  uniform vec3 uLamp;
  uniform float uTime;
  varying vec3 vAt;
  varying vec3 vCam;
  varying vec3 vWorld;
  varying vec4 vRay;
  varying vec2 vRoom;
  varying float vK;
  varying float vIn;
  varying float vLen;
  float bh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float bn(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(bh(i), bh(i + vec3(1, 0, 0)), f.x), mix(bh(i + vec3(0, 1, 0)), bh(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(bh(i + vec3(0, 0, 1)), bh(i + vec3(1, 0, 1)), f.x), mix(bh(i + vec3(0, 1, 1)), bh(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float dens(vec3 q) {
    if (vK < 0.0) {
      // A lamp's cone: narrow under the lamp, wide and faint at the floor.
      float w = 0.1 + 0.9 * q.z;
      float r = dot(q.xy, q.xy) / (w * w);
      float a = max(0.0, 1.0 - r);
      return a * a * (1.0 - q.z) * (1.0 - q.z) * (0.8 / (0.2 + w));
    }
    vec2 s = max(vec2(0.0), 1.0 - q.xy * q.xy);
    return s.x * s.y * (1.0 - q.z) * (0.35 + 0.65 * smoothstep(0.0, 0.12, q.z)) * (1.0 - 0.45 * q.z);
  }
  void main() {
    // Front faces from outside, back faces from within.
    if ((vIn > 0.5) == gl_FrontFacing) discard;
    vec3 dir = vAt - vCam;
    // Where the ray enters and leaves the box; it is at vAt when t = 1.
    vec3 lo = vec3(-1.0, -1.0, 0.0), hi = vec3(1.0);
    vec3 inv = 1.0 / (dir + step(abs(dir), vec3(1e-5)) * 1e-5);
    vec3 a = (lo - vCam) * inv, b = (hi - vCam) * inv;
    vec3 n = min(a, b), f = max(a, b);
    // And never beyond the hall's own walls.
    vec2 go = vRay.zw - vRay.xy;
    vec2 ig = 1.0 / (go + step(abs(go), vec2(1e-5)) * 1e-5);
    vec2 g0 = (-vRoom - vRay.xy) * ig, g1 = (vRoom - vRay.xy) * ig;
    vec2 gn = min(g0, g1), gf = max(g0, g1);
    float t0 = max(max(max(n.x, n.y), max(n.z, 0.0)), max(gn.x, gn.y));
    float t1 = min(min(f.x, min(f.y, f.z)), min(gf.x, gf.y));
    if (t1 <= t0) discard;
    float metres = length(vWorld - cameraPosition) * (t1 - t0);
    float h = 0.5 * (t1 - t0), m = 0.5 * (t1 + t0);
    float sum;
    if (vK < 0.0) {
      sum = 0.0;
      for (int i = 0; i < 10; i++) sum += dens(vCam + dir * (m + h * ((float(i) + 0.5) / 5.0 - 1.0)));
      sum /= 10.0;
    } else {
      sum = 0.3478548 * (dens(vCam + dir * (m - h * 0.8611363)) + dens(vCam + dir * (m + h * 0.8611363)))
        + 0.6521452 * (dens(vCam + dir * (m - h * 0.3399810)) + dens(vCam + dir * (m + h * 0.3399810)));
      sum *= 0.5;
    }
    // Dust: slow swells of thicker and thinner air.
    vec3 w = mix(cameraPosition, vWorld, m);
    float dust = 0.72 + 0.4 * bn(w * 0.55 + vec3(uTime * 0.05, -uTime * 0.035, uTime * 0.03)) + 0.16 * bn(w * 2.1 + vec3(-uTime * 0.09, uTime * 0.05, uTime * 0.07));
    // Standing in it, it is all around rather than ahead.
    vec2 e = clamp(1.0 - abs(vCam.xy), 0.0, 1.0);
    float within = smoothstep(0.0, 0.5, min(e.x, e.y)) * step(0.0, vCam.z) * step(vCam.z, 1.0);
    float amount = 1.0 - exp(-sum * metres * (vK < 0.0 ? 0.5 : 0.3));
    vec3 c = (vK < 0.0 ? uLamp * -vK : uBeam * vK) * amount * dust * (1.0 - 0.55 * within);
    float far = 1.0 - smoothstep(60.0, 130.0, length(vWorld - cameraPosition));
    // A box that sticks out through a wall would shine over it from outside.
    vec2 past = abs(vRay.zw) - vRoom;
    if (vIn < 0.5) far *= 1.0 - smoothstep(0.0, 0.5, max(past.x, past.y));
    gl_FragColor = vec4(c * far, 1.0);
  }
`;

const patchVertex = /* glsl */ `
  attribute vec3 iC;
  attribute vec3 iU;
  attribute vec3 iV;
  attribute float iK;
  attribute vec3 iA;
  attribute vec3 iB;
  varying vec2 vAt;
  varying vec2 vSize;
  varying vec2 vEnd;
  varying float vK;
  varying vec3 vWorld;
  void main() {
    vK = iK;
    vAt = position.xy;
    vEnd = vec2(dot(iA, vec3(vAt, 1.0)), dot(iB, vec3(vAt, 1.0)));
    vSize = vec2(length(iU), length(iV));
    vec4 w = modelMatrix * vec4(iC + iU * position.x + iV * position.y, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const patchFragment = /* glsl */ `
  uniform vec3 uBeam;
  uniform vec3 uLamp;
  varying vec2 vAt;
  varying vec2 vSize;
  varying vec2 vEnd;
  varying float vK;
  varying vec3 vWorld;
  void main() {
    // The floor or wall it lies on ends here.
    if (max(abs(vEnd.x), abs(vEnd.y)) > 1.0) discard;
    float dist = length(vWorld - cameraPosition);
    float k;
    if (vK < 0.0) {
      float a = max(0.0, 1.0 - dot(vAt, vAt));
      k = a * a * -vK;
    } else {
      // Soft all round, with the shade of the glazing bars in it while they can still be told apart.
      vec2 e = smoothstep(vec2(0.0), min(vec2(0.55), vec2(0.9) / vSize), 1.0 - abs(vAt));
      vec2 q = vAt * vSize / 1.1;
      vec2 bars = smoothstep(0.02, 0.16, abs(fract(q) - 0.5) );
      float near = 1.0 - smoothstep(0.1, 0.45, max(fwidth(q.x), fwidth(q.y)));
      k = e.x * e.y * mix(0.86, 0.6 + 0.4 * bars.x * bars.y, near) * vK;
    }
    vec3 c = (vK < 0.0 ? uLamp : uBeam) * k * (1.0 - smoothstep(90.0, 160.0, dist));
    gl_FragColor = vec4(c, 1.0);
  }
`;

/** Colour of the sun's shafts and of the lamps (set by `lightBeams`). */
const beamUniforms = { uBeam: { value: new THREE.Vector3(1, 0.9, 0.7) }, uLamp: { value: new THREE.Vector3(1, 0.8, 0.5) }, uTime: retroUniforms.uTime };
let beamMat: THREE.ShaderMaterial | null = null;
let patchMat: THREE.ShaderMaterial | null = null;

/** Colours the shafts for the stage's light. */
export function lightBeams(env: SiteEnv): void {
  const m = Math.max(env.sun[0], env.sun[1], env.sun[2], 0.01);
  // Low suns are orange already; keep some white in it, or the hall turns to rust.
  const w = (i: number) => (env.sun[i] / m) * 0.78 + 0.2;
  const k = 0.75 + 0.4 * Math.min(1, m);
  beamUniforms.uBeam.value.set(w(0) * k, w(1) * k, w(2) * k);
  beamUniforms.uLamp.value.set(1, 0.8, 0.52).multiplyScalar(env.night ? 1 : 0.5);
}

function instanced(base: THREE.BufferGeometry, list: { c: V; u: V; v: V; d?: V; n?: V; k: number; room: Room }[]): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.getAttribute('position'));
  const put = (name: string, f: (m: (typeof list)[number]) => number[], n: number) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(f)), n));
  put('iC', (m) => m.c, 3);
  put('iU', (m) => m.u, 3);
  put('iV', (m) => m.v, 3);
  if (list[0].d) {
    put('iD', (m) => m.d!, 3);
    put('iRoom', (m) => [m.room.hw, m.room.hl], 2);
    put('iFrame', (m) => [m.room.o[0], m.room.o[2], m.room.a[0], m.room.a[2]], 4);
  }
  if (list[0].n) {
    // Where the floor or wall under a patch ends, as a share of the way there (-1 to 1) over the patch.
    const over = (m: (typeof list)[number], dir: V, mid: number, half: number) => [dot(m.u, dir) / half, dot(m.v, dir) / half, (dot(sub(m.c, m.room.o), dir) - mid) / half];
    const side = (m: (typeof list)[number]): V => [m.room.a[2], 0, -m.room.a[0]];
    put('iA', (m) => (m.n![1] > 0.5 || Math.abs(dot(m.n!, m.room.a)) > 0.7 ? over(m, side(m), 0, m.room.hw) : over(m, m.room.a, 0, m.room.hl)), 3);
    put('iB', (m) => (m.n![1] > 0.5 ? over(m, m.room.a, 0, m.room.hl) : over(m, [0, 1, 0], m.room.h / 2, m.room.h / 2)), 3);
  }
  put('iK', (m) => [m.k], 1);
  g.instanceCount = list.length;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const m of list)
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const e of m.d ? [0, 1] : [0]) box.expandByPoint(v.set(...add(add(add(m.c, m.u, a), m.v, b), m.d ?? [0, 0, 0], e)));
  g.boundingBox = box;
  g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  return g;
}

let shadeMat: THREE.ShaderMaterial | null = null;
let lampMat: THREE.ShaderMaterial | null = null;
/** Times lamplight on the ground is laid over itself. */
export const LAMP_LAYERS = 3;
/** By how much lamps bring up the road in a hall, at most. */
const NIGHT_MOST = 1.5;

/** Lamplight on the ground: brings up the picture under it (colour 1 doubles it), gone in the distance. */
export function lampMaterial(): THREE.ShaderMaterial {
  lampMat ??= new THREE.ShaderMaterial({
    vertexShader: 'attribute vec3 color; varying vec3 vC; varying float vD; void main() { vC = color; vec4 p = modelViewMatrix * vec4(position, 1.0); vD = -p.z; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'varying vec3 vC; varying float vD; void main() { gl_FragColor = vec4(vC * (1.0 - smoothstep(110.0, 230.0, vD)), 1.0); }',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -160,
  });
  return lampMat;
}

/**
 * The road is drawn by the stage as if under open sky. This lays the hall's
 * shade over the lane: a ribbon that darkens what is under it to the light
 * worked out for that spot. At night it is the lamps that are missing: the
 * ribbon brings the road up to their light instead.
 */
export function laneShade(p: SitePlan, env: SiteEnv, light: (q: V, n: V) => V): THREE.Mesh[] {
  return lanesOf(p.b).map((l) => shadeOf(p.b, l.pts, env, light)).filter((m) => m !== null);
}

function shadeOf(b: SitePlan['b'], pts: SiteLane['pts'], env: SiteEnv, light: (q: V, n: V) => V): THREE.Mesh | null {
  const across = 6;
  const rows: [V, number][][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, c] = [pts[i], pts[i + 1]];
    const n = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.z - a.z) / 2.5));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n;
      // Sideways at a joint: halfway between the two legs.
      const [f, g] = [pts[Math.max(0, k === 0 ? i - 1 : i)], pts[Math.min(pts.length - 1, k === n ? i + 2 : i + 1)]];
      const l = Math.hypot(g.x - f.x, g.z - f.z) || 1;
      const [nx, nz] = [(g.z - f.z) / l, -(g.x - f.x) / l];
      const [x, y, z, h] = [a.x + (c.x - a.x) * t, a.y + (c.y - a.y) * t, a.z + (c.z - a.z) * t, a.road !== undefined ? a.road + ((c.road ?? a.road) - a.road) * t + (env.night ? -0.3 : 0.15) : a.half + (c.half - a.half) * t + 0.5];
      rows.push(Array.from({ length: across + 1 }, (_, q) => {
        const o = ((q / across) * 2 - 1) * h;
        const P: V = [x + nx * o, y + 0.05, z + nz * o];
        // Out of the doors the shade ends within a step.
        const out = Math.max(Math.abs(P[0]) - b.w / 2 + 0.3, Math.abs(P[2]) - b.d / 2 + 0.3, 0);
        return [P, Math.min(1, out / 0.6)];
      }));
    }
  }
  return shadeRibbon(rows, env, light);
}

/** Shade over rows of points just above the ground; with each point how far it is out in the open (0 to 1). */
export function shadeRibbon(rows: [V, number][][], env: SiteEnv, light: (q: V, n: V) => V): THREE.Mesh | null {
  if (rows.length < 2) return null;
  const s = norm(env.sunDir);
  const open = [0, 1, 2].map((i) => env.ambient[i] + env.sun[i] * Math.max(0, s[1]));
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const w = rows[0].length;
  // (A layer can at most double what it lies on.)
  const layers = env.night ? LAMP_LAYERS : 1;
  for (let layer = 0; layer < layers; layer++) {
    const o = pos.length / 3;
    rows.forEach((row, i) => {
      for (const [P, e] of row) {
        const L = light([P[0], P[1] + 0.1, P[2]], [0, 1, 0]);
        pos.push(...P);
        const k = L.map((v, j) => (v / open[j]) * (1 - e) + e);
        // At night no more than so much of it, in the lamps' own colour: headlights and pale concrete must not burn out.
        const f = (NIGHT_MOST * (1 - e)) / Math.max(NIGHT_MOST, ...k);
        for (const v of k) col.push(env.night ? Math.min(1, Math.pow(Math.max(1, 1 + v * f * 0.7), 1 / layers) - 1) : Math.min(1, v));
      }
      if (i) for (let q = 0; q + 1 < w; q++) {
        const e = o + i * w + q;
        idx.push(e - w, e, e + 1, e - w, e + 1, e - w + 1);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  shadeMat ??= new THREE.ShaderMaterial({
    vertexShader: 'attribute vec3 color; varying vec3 vC; void main() { vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0); }',
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -120,
  });
  const m = new THREE.Mesh(g, env.night ? lampMaterial() : shadeMat);
  m.renderOrder = 2;
  return m;
}

/** The shafts and patches as two meshes (two draw calls), in the frame they were made in. `all`: the room of those that name none. */
export function beamMeshes(beams: Beam[], patches: Patch[], all?: Room): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  if (!boxGeo) {
    boxGeo = new THREE.BoxGeometry(2, 2, 1).translate(0, 0, 0.5);
    quadGeo = new THREE.PlaneGeometry(2, 2);
  }
  if (patches.length) {
    // Brightens what lies under it by its own colour, so the floor's pattern stays.
    patchMat ??= new THREE.ShaderMaterial({ uniforms: beamUniforms, vertexShader: patchVertex, fragmentShader: patchFragment, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -160 });
    const m = new THREE.Mesh(instanced(quadGeo!, patches.map((q) => ({ c: q.c, u: dot(cross(q.u, q.v), q.n) < 0 ? ([-q.u[0], -q.u[1], -q.u[2]] as V) : q.u, v: q.v, n: q.n, k: q.lamp ? -q.k : q.k * 1.5, room: q.room ?? all! }))), patchMat);
    m.renderOrder = 3;
    out.push(m);
  }
  if (beams.length) {
    // Boxes made left-handed by their axes would swap front and back faces.
    const fixed = beams.map((m) => ({ ...m, room: m.room ?? all!, u: dot(cross(m.u, m.v), m.d) < 0 ? ([-m.u[0], -m.u[1], -m.u[2]] as V) : m.u }));
    beamMat ??= new THREE.ShaderMaterial({ uniforms: beamUniforms, vertexShader: beamVertex, fragmentShader: beamFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor });
    beamMat.forceSinglePass = true;
    const m = new THREE.Mesh(instanced(boxGeo, fixed), beamMat);
    m.renderOrder = 6;
    out.push(m);
  }
  return out;
}

