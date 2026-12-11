// Mud as drawn (mud.ts has the pools themselves):
//
//  - mudGeometry / mudMaterial: the pools, draped on the ground like the road
//    ribbon (ground.ts Drape), all of a track's (or a streamed piece's) in one
//    mesh: one draw call. Like the tyre tracks they are multiplied into the
//    frame, so the ground under them keeps its own texture, light, shadow and
//    headlights and only turns to mud: dark, rutted, with a wet sheen and
//    standing water in the deepest middles.
//  - MudTracks: the dark, wet prints a car leaves for a while after a pool.
//  - MudCoat: mud building up on a car's body and wheels, and drying off.

import * as THREE from 'three';
import { Drape, ROAD_LIFT, onGround } from './ground';
import type { DV, HeightSource } from './ground';
import { clamp } from './noise';
import { mudEdge } from './mud';
import type { MudPatch } from './mud';
import { mudUniforms, retroCommon, retroUniforms } from './retro';

/** Rings of a pool, as a share of its edge (the last, past the edge, fades out). */
const RINGS = [0.5, 0.8, 1.0, 1.14];
/** Coverage at each ring (1 in the middle). */
const COVER = [1, 0.92, 0.55, 0];
const SEGS = 18;
/** Wet mud is darker than the same earth dry: at most this bright over the
 *  ground, unless its landscape says otherwise (MudLand.dark). */
const WET = 0.86;
/** How much of the mud's colour shift over the ground's is kept (the rest an even darkening). */
const SHIFT = 0.7;
/** Ground may bend this far under a triangle before it is cut up. */
const BEND = 0.02;

const tone = new THREE.Color();
const under = new THREE.Color();

/**
 * The pools as one draped geometry (null if none). `underColor` is the colour
 * of the ground a pool lies on (the road's or the land's): the pool's colour
 * is turned into a multiplier of it, so mud reads as mud on any ground.
 */
export function mudGeometry(src: HeightSource, patches: readonly MudPatch[], underColor: (p: MudPatch) => number): THREE.BufferGeometry | null {
  if (!patches.length) return null;
  // (Just above the road ribbon, under the tyre tracks.)
  const drape = new Drape(src, ROAD_LIFT + 0.01, [4, 3], BEND);
  for (const p of patches) {
    // Mud over the ground's colour, a little darker still where it is deep.
    tone.setHex(p.color);
    under.setHex(underColor(p));
    // A channel may brighten (brown mud on a dark green forest floor needs
    // more red than the floor has), but the pool as a whole stays darker than
    // the ground: wet, even where the ground is itself mud.
    const t: [number, number, number] = [
      clamp(tone.r / Math.max(0.04, under.r), 0.3, 1.45),
      clamp(tone.g / Math.max(0.04, under.g), 0.24, 1.35),
      clamp(tone.b / Math.max(0.04, under.b), 0.2, 1.25),
    ];
    // (Only ever warmer: a ground that is greener or bluer in its texture
    // than its colour says would otherwise turn the mud purple.)
    t[1] = Math.min(t[1], t[0]);
    t[2] = Math.min(t[2], t[1]);
    // (And not too far from an even darkening: over bright green grass the
    // shift alone would turn a brown mud orange.)
    const even = (t[0] + t[1] + t[2]) / 3;
    for (let c = 0; c < 3; c++) t[c] = even + (t[c] - even) * SHIFT;
    const lum = 0.3 * under.r + 0.59 * under.g + 0.11 * under.b;
    const got = 0.3 * under.r * t[0] + 0.59 * under.g * t[1] + 0.11 * under.b * t[2];
    // (Never brighter than `dark` of the ground; a mud darker than that keeps
    // its own colour, not darkened again.)
    const k = Math.min(1, ((p.dark ?? WET) * lum) / Math.max(1e-4, got));
    t[0] *= k;
    t[1] *= k;
    t[2] *= k;
    const deep = clamp(p.depth / 0.3, 0, 1);
    const vert = (x: number, z: number, cover: number): DV => {
      const ex = x - p.x;
      const ez = z - p.z;
      // (Along and across the pool in metres: ruts run along it.)
      return { x, z, a: [ex * p.s + ez * p.c, ex * p.c - ez * p.s, cover, deep, t[0], t[1], t[2]] };
    };
    const centre = vert(p.x, p.z, 1);
    const rings: DV[][] = RINGS.map((k, r) =>
      Array.from({ length: SEGS }, (_, s) => {
        const e = mudEdge(p, (s / SEGS) * Math.PI * 2, k);
        return vert(e.x, e.z, COVER[r]);
      }),
    );
    for (let s = 0; s < SEGS; s++) {
      const n = (s + 1) % SEGS;
      // (Wound to face up.)
      drape.tri(centre, rings[0][s], rings[0][n]);
      for (let r = 0; r + 1 < RINGS.length; r++) {
        drape.tri(rings[r][s], rings[r + 1][s], rings[r][n]);
        drape.tri(rings[r][n], rings[r + 1][s], rings[r + 1][n]);
      }
    }
  }
  return drape.idx.length ? drape.geometry(['aMud', 'aTone']) : null;
}

const vertex = /* glsl */ `
  attribute vec4 aMud;
  attribute vec3 aTone;
  varying vec4 vMud;
  varying vec3 vTone;
  varying vec3 vNormal;
  varying vec3 vWorld;
  void main() {
    vMud = aMud;
    vTone = aTone;
    vNormal = normal;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uAmbient;
  varying vec4 vMud;
  varying vec3 vTone;
  varying vec3 vNormal;
  varying vec3 vWorld;
  float mhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float mnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mhash(i), mhash(i + vec2(1, 0)), f.x), mix(mhash(i + vec2(0, 1)), mhash(i + vec2(1, 1)), f.x), f.y);
  }
  float bump(float x, float c, float w) { float t = clamp(1.0 - abs(x - c) / w, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
  void main() {
    vec2 q = vWorld.xz;
    float n = mnoise(q * 0.8) * 0.6 + mnoise(q * 3.3) * 0.4;
    // A soft, ragged edge: wet earth seeping out into the ground around.
    float cover = smoothstep(0.08, 0.6, vMud.z + (n - 0.5) * 0.45);
    // Two ruts along it where the wheels went through, with lips of churned
    // mud beside them; clods and puddled hollows in between.
    float across = abs(vMud.y + sin(vMud.x * 0.6) * 0.18);
    float rut = bump(across, 0.82, 0.3) * smoothstep(0.35, 0.8, vMud.z);
    float lip = bump(across, 1.2, 0.22) * smoothstep(0.35, 0.8, vMud.z);
    float clods = mnoise(q * 6.0);
    vec3 m = vTone * (1.0 - 0.42 * rut + 0.22 * lip) * (0.85 + 0.3 * clods);
    // Standing water in the deep middle (and in the ruts): the sky and sun on it.
    float wet = clamp(smoothstep(0.6, 0.95, vMud.z + (n - 0.5) * 0.3) * (0.35 + 0.65 * vMud.w) + rut * 0.35, 0.0, 1.0);
    vec3 nr = normalize(vNormal);
    vec3 v = normalize(cameraPosition - vWorld);
    float sun = dot(uSunColor, vec3(0.333));
    float spec = pow(max(dot(reflect(-v, nr), uSunDir), 0.0), 48.0) * sun;
    float fres = pow(1.0 - max(dot(v, nr), 0.0), 4.0);
    // (The sky on the water: brighter the flatter it is seen.)
    vec3 sky = skyColor(reflect(-v, nr));
    float skyLum = dot(sky, vec3(0.333));
    m *= 1.0 - 0.15 * wet;
    m += (0.1 + 0.9 * wet) * (spec * 1.6 + (0.12 + fres) * 0.55 * skyLum);
    m = mix(vec3(1.0), min(m, vec3(1.95)), cover);
    float dist = length(vWorld - cameraPosition);
    float seen = 1.0 - fogAmount(dist, vWorld.y);
    if (uCloudOn > 0.0) seen *= clamp((cloudOver(vec3(1.0), vWorld, dist) - cloudOver(vec3(0.0), vWorld, dist)).g, 0.0, 1.0);
    // Multiplied into the frame twice over (see the blending): grey leaves it alone.
    gl_FragColor = vec4(mix(vec3(1.0), m, seen) * 0.5, 1.0);
  }
`;

/** The material for `mudGeometry` (one per stage or view; share it). */
export function mudMaterial(): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms },
    vertexShader: vertex,
    fragmentShader: retroCommon + fragment,
    transparent: true,
    depthWrite: false,
    // frame * colour * 2: below grey darkens, above lightens.
    blending: THREE.CustomBlending,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.SrcColorFactor,
  });
  // In front of the ground and the road ribbon, under the tyre tracks.
  return onGround(m, 3);
}

/** The geometry as a mesh, drawn before the other see-through things. */
export function mudMesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -0.6;
  return mesh;
}

// ---------------------------------------------------------------- after a pool

/** Most prints kept (each a short quad behind one wheel); the oldest go first. */
const PRINTS = 480;
/** A print is laid every this many metres a wheel rolls. */
const PRINT_STEP = 0.6;
/** Mud on a tyre wears off over about this many metres (to 1/e). */
const PRINT_WEAR = 14;
/** Prints fade out over this many seconds. */
const PRINT_LIFE = 50;

const printVertex = /* glsl */ `
  attribute vec2 aPrint;
  varying vec2 vPrint;
  varying vec3 vWorld;
  void main() {
    vPrint = aPrint;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const printFragment = /* glsl */ `
  uniform vec3 uTone;
  uniform float uNow;
  varying vec2 vPrint;
  varying vec3 vWorld;
  void main() {
    float k = vPrint.x * (1.0 - smoothstep(${(PRINT_LIFE * 0.4).toFixed(1)}, ${PRINT_LIFE.toFixed(1)}, uNow - vPrint.y));
    if (k <= 0.004) discard;
    float dist = length(vWorld - cameraPosition);
    float seen = 1.0 - fogAmount(dist, vWorld.y);
    gl_FragColor = vec4(mix(vec3(1.0), uTone, k * seen) * 0.5, 1.0);
  }
`;

/** What the effects need of the car. */
interface MudCar {
  speed: number;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  wheels: { contact: boolean; mud: number; slide: number; contactPoint: THREE.Vector3; surface: { name: string } | null }[];
}

/** What the effects need of the road. */
interface MudGround {
  heightAt(x: number, z: number): number;
}

/** Something that throws particles (particles.ts Dust). */
interface Spray {
  points: THREE.Points;
  emit(p: THREE.Vector3, v: THREE.Vector3, amount: number, lift?: number): void;
  update(dt: number): void;
  clear(): void;
  set color(c: number);
}

/**
 * The player's car in mud: clods thrown from the wheels, dark wet prints for
 * a while after a pool, and mud building up on the body (retro.ts
 * `mudUniforms`), drying off slowly. One mesh and one particle cloud, both
 * hidden (no draw call) when there is nothing to show.
 */
const UP = new THREE.Vector3();

export class MudFx {
  readonly root = new THREE.Group();
  /** How muddy the car is, 0..1. */
  coat = 0;
  private prints: THREE.Mesh;
  private pos = new Float32Array(PRINTS * 4 * 3);
  private att = new Float32Array(PRINTS * 4 * 2);
  private next = 0;
  private laid = 0;
  private lastLaid = -1e9;
  private sprayLast = -1e9;
  private time = 0;
  /** Mud on each tyre, 0..1, and where it last left a print. */
  private wet = [0, 0, 0, 0];
  private last: (THREE.Vector3 | null)[] = [null, null, null, null];
  private mat: THREE.ShaderMaterial;

  constructor(
    private spray: Spray,
    /** Width of a print (m). */
    public width = 0.22,
  ) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aPrint', new THREE.BufferAttribute(this.att, 2).setUsage(THREE.DynamicDrawUsage));
    const idx = new Uint16Array(PRINTS * 6);
    for (let q = 0; q < PRINTS; q++) idx.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3], q * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = onGround(
      new THREE.ShaderMaterial({
        uniforms: { ...retroUniforms, uTone: { value: new THREE.Color(0.5, 0.42, 0.34) }, uNow: { value: 0 } },
        vertexShader: printVertex,
        fragmentShader: retroCommon + printFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.SrcColorFactor,
      }),
      4,
    );
    this.prints = new THREE.Mesh(g, this.mat);
    this.prints.frustumCulled = false;
    this.prints.renderOrder = -0.4;
    this.prints.visible = false;
    this.root.add(this.prints, spray.points);
    spray.points.visible = false;
  }

  /** The colour of this landscape's mud (prints, spray and the coat). */
  setColor(hex: number): void {
    const c = new THREE.Color(hex);
    // (On the car it dries lighter than it lies in the pool.)
    mudUniforms.uMudCol.value.copy(c).multiplyScalar(1.7).lerp(new THREE.Color(0x8a7458), 0.35);
    this.spray.color = new THREE.Color(hex).multiplyScalar(1.5).getHex();
    // (Prints are multiplied in: about the mud's darkness over a light ground.)
    (this.mat.uniforms.uTone.value as THREE.Color).copy(c).multiplyScalar(1.6).lerp(new THREE.Color(1, 1, 1), 0.4);
  }

  /** A fresh start: clean car, no prints. */
  reset(): void {
    this.coat = 0;
    mudUniforms.uMud.value = 0;
    this.wet.fill(0);
    this.last.fill(null);
    this.att.fill(0);
    const aa = this.prints.geometry.getAttribute('aPrint') as THREE.BufferAttribute;
    aa.clearUpdateRanges();
    aa.needsUpdate = true;
    this.prints.visible = false;
    this.spray.clear();
    this.spray.points.visible = false;
    this.lastLaid = this.sprayLast = -1e9;
  }

  update(dt: number, car: MudCar, ground: MudGround): void {
    this.time += dt;
    const sp = car.speed;
    let inMud = 0;
    for (let i = 0; i < car.wheels.length && i < 4; i++) {
      const w = car.wheels[i];
      const here = w.contact && w.mud > 0;
      if (here) {
        inMud += Math.min(1, w.mud / 0.2);
        this.wet[i] = 1;
        this.last[i] = null;
        // Clods off the tread: more the faster it turns (and spins).
        const rate = (Math.min(1, sp / 12) * 0.75 + w.slide * 0.6) * dt * 60;
        if (Math.random() < rate) {
          this.spray.emit(w.contactPoint, car.v, 0.35 + Math.random() * 0.35, 0.7 + Math.min(1.3, sp / 14));
          this.sprayLast = this.time;
        }
        continue;
      }
      if (!w.contact || this.wet[i] < 0.03) {
        if (!w.contact) this.last[i] = null;
        continue;
      }
      // Out of the mud: a little flung off at speed, and prints for a while.
      if (sp > 9 && Math.random() < this.wet[i] * 0.25 * dt * 60) {
        this.spray.emit(w.contactPoint, car.v, 0.2, 0.6);
        this.sprayLast = this.time;
      }
      const p = w.contactPoint;
      const prev = this.last[i];
      if (!prev) {
        this.last[i] = p.clone();
        continue;
      }
      const d = Math.hypot(p.x - prev.x, p.z - prev.z);
      if (d < PRINT_STEP) continue;
      if (d < 3) this.lay(prev, p, this.wet[i], ground);
      this.wet[i] *= Math.exp(-d / PRINT_WEAR);
      prev.copy(p);
    }
    // The coat builds up in the mud (faster, the faster through it) and dries
    // off and falls away slowly.
    if (inMud > 0) this.coat = Math.min(1, this.coat + dt * inMud * (0.02 + Math.min(1, sp / 20) * 0.09));
    else this.coat = Math.max(0, this.coat - dt * 0.0025);
    mudUniforms.uMud.value = this.coat;
    // The plane under the car, tilted with it, that the mud climbs up from:
    // through the tyres' contact points (a little above) along the car's up.
    if (car.wheels.length) {
      const up = UP.set(0, 1, 0).applyQuaternion(car.q);
      let d = 0;
      for (const w of car.wheels) d += up.dot(w.contactPoint);
      mudUniforms.uMudY.value.set(up.x, up.y, up.z, d / car.wheels.length + 0.05);
    }
    this.mat.uniforms.uNow.value = this.time;
    this.prints.visible = this.laid > 0 && this.time - this.lastLaid < PRINT_LIFE;
    const live = this.time - this.sprayLast < 1.6;
    this.spray.points.visible = live;
    if (live) this.spray.update(dt);
  }

  /** A print from a to b, `k` strong. */
  private lay(a: THREE.Vector3, b: THREE.Vector3, k: number, ground: MudGround): void {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const sx = (-dz / l) * this.width * 0.5;
    const sz = (dx / l) * this.width * 0.5;
    const q = this.next;
    this.next = (this.next + 1) % PRINTS;
    this.laid = Math.min(PRINTS, this.laid + 1);
    this.lastLaid = this.time;
    const pts = [a.x + sx, a.z + sz, a.x - sx, a.z - sz, b.x + sx, b.z + sz, b.x - sx, b.z - sz];
    for (let v = 0; v < 4; v++) {
      const x = pts[v * 2];
      const z = pts[v * 2 + 1];
      const h = ground.heightAt(x, z);
      const o = (q * 4 + v) * 3;
      this.pos[o] = x;
      this.pos[o + 1] = (Number.isFinite(h) ? h : v < 2 ? a.y : b.y) + ROAD_LIFT + 0.02;
      this.pos[o + 2] = z;
      // (Strength, and when it was laid.)
      this.att[(q * 4 + v) * 2] = clamp(k, 0, 1) * 0.7;
      this.att[(q * 4 + v) * 2 + 1] = this.time;
    }
    const g = this.prints.geometry;
    const pa = g.getAttribute('position') as THREE.BufferAttribute;
    const aa = g.getAttribute('aPrint') as THREE.BufferAttribute;
    // (The renderer uploads just these and clears the ranges.)
    pa.addUpdateRange(q * 12, 12);
    aa.addUpdateRange(q * 8, 8);
    pa.needsUpdate = true;
    aa.needsUpdate = true;
  }
}
