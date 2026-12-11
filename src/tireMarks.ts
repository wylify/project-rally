// Tyre marks the player's car leaves on the ground: dark skids on tarmac,
// soft tread tracks in gravel, dirt, sand, grass and snow.
//
// Cheap on purpose: one mesh, one draw call, a ring buffer of short quads laid
// behind each wheel as it rolls (the oldest are overwritten). The quads are
// draped on the ground at lay time (no per-frame work), carry their own
// strength and expiry in vertex attributes (so fading costs nothing on the
// CPU) and are multiplied into the frame, like the mud prints (mudMesh.ts):
// the ground under a mark keeps its own texture, light and shadow and just
// turns darker or cooler. Marks feather in and out with the tyre's slip, and
// fade at the edges across the tread.
//
// Nothing here is read by the physics. Off (hidden, nothing laid) on ULTRA LOW.

import * as THREE from 'three';
import { ROAD_LIFT, onGround } from './ground';
import { clamp } from './noise';
import { retroCommon, retroUniforms } from './retro';
import { classify } from './tires';
import type { Surface } from './biomes';

/** Quads kept (each a short strip behind one wheel); the oldest go first. */
const QUADS = 2400;
/** A quad is laid every this many metres a wheel travels. */
const STEP = 0.75;
/** Further than this in one go is a jump or a reset, not a mark. */
const BREAK = 3.5;
/** Marks fade over their last this many seconds. */
const FADE = 14;
/** Below this strength nothing is laid. */
const MIN = 0.03;

const vertex = /* glsl */ `
  attribute vec4 aMark;   // strength, expires at, across (-1..1), along (m)
  attribute vec4 aTone;   // colour multiplied in at full strength, tread amount
  varying vec4 vMark;
  varying vec4 vTone;
  varying vec3 vWorld;
  void main() {
    vMark = aMark;
    vTone = aTone;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const fragment = /* glsl */ `
  uniform float uNow;
  varying vec4 vMark;
  varying vec4 vTone;
  varying vec3 vWorld;
  void main() {
    float k = vMark.x * (1.0 - smoothstep(0.5, 1.0, abs(vMark.z))) * smoothstep(0.0, ${FADE.toFixed(1)}, vMark.y - uNow);
    // Tread blocks in a herringbone, only where the ground takes a print.
    float chevron = step(0.5, fract((vMark.w + abs(vMark.z) * 0.25) * 2.6));
    k *= 1.0 - vTone.w * 0.4 * chevron;
    if (k <= 0.004) discard;
    float seen = 1.0 - fogAmount(length(vWorld - cameraPosition), vWorld.y);
    gl_FragColor = vec4(mix(vec3(1.0), vTone.rgb, k * seen) * 0.5, 1.0);
  }
`;

/** What a mark looks like on one kind of ground. */
interface Style {
  /** Strength of the plain tread track while rolling (0: none), and of a skid. */
  roll: number;
  skid: number;
  /** Colour multiplied into the ground at full strength. */
  tone: THREE.Color;
  /** How much of the mark is tread blocks rather than a smear. */
  tread: number;
  /** Width scale (soft ground is cut wider). */
  wide: number;
  /** Seconds it lasts. */
  life: number;
}

const rgb = (r: number, g: number, b: number) => new THREE.Color(r, g, b);
const TARMAC: Style = { roll: 0, skid: 0.9, tone: rgb(0.3, 0.3, 0.32), tread: 0, wide: 1, life: 80 };
const WET_TARMAC: Style = { roll: 0.1, skid: 0.4, tone: rgb(0.45, 0.45, 0.48), tread: 0.3, wide: 1, life: 14 };
const LOOSE: Style = { roll: 0.2, skid: 0.6, tone: rgb(0.62, 0.55, 0.48), tread: 0.7, wide: 1.05, life: 45 };
const GRASS: Style = { roll: 0.16, skid: 0.5, tone: rgb(0.7, 0.76, 0.58), tread: 0.35, wide: 1.1, life: 30 };
const SAND: Style = { roll: 0.3, skid: 0.55, tone: rgb(0.78, 0.7, 0.56), tread: 0.8, wide: 1.2, life: 40 };
const SNOW: Style = { roll: 0.5, skid: 0.7, tone: rgb(0.68, 0.74, 0.88), tread: 0.8, wide: 1.2, life: 60 };
const ICE: Style = { roll: 0, skid: 0.3, tone: rgb(0.8, 0.84, 0.92), tread: 0, wide: 1, life: 30 };
const MUDDY: Style = { roll: 0.3, skid: 0.65, tone: rgb(0.5, 0.42, 0.34), tread: 0.7, wide: 1.1, life: 45 };

/** The mark style for a surface, or null where the ground takes none (water, mud pools: mudMesh.ts). */
export function markStyle(s: Surface): Style | null {
  if (s.name === 'puddle' || s.name === 'mud pool') return null;
  const { cls, wet } = classify(s);
  switch (cls) {
    case 'tarmac':
      return wet > 0.6 ? WET_TARMAC : TARMAC;
    case 'wetTarmac':
      return WET_TARMAC;
    case 'ice':
      return ICE;
    case 'snow':
      return SNOW;
    case 'sand':
      return SAND;
    case 'mud':
      return /grass|moss/.test(s.name) ? GRASS : MUDDY;
    default:
      return /grass|scrub|undergrowth/.test(s.name) ? GRASS : LOOSE;
  }
}

/** What the marks need of the car. */
interface MarkCar {
  speed: number;
  wheels: { contact: boolean; slide: number; onRoad: boolean; depth: number; contactPoint: THREE.Vector3; surface: Surface | null; mud?: number }[];
}

/** What the marks need of the ground. */
interface MarkGround {
  heightAt(x: number, z: number): number;
}

export class TireMarks {
  readonly mesh: THREE.Mesh;
  private pos = new Float32Array(QUADS * 4 * 3);
  private mark = new Float32Array(QUADS * 4 * 4);
  private tone = new Float32Array(QUADS * 4 * 4);
  private next = 0;
  private laid = 0;
  private time = 0;
  private lastExpiry = -1e9;
  private mat: THREE.ShaderMaterial;
  private on = true;
  /** Per wheel: where the last quad ended, how strong it was and the distance along the stroke. */
  private last: (THREE.Vector3 | null)[] = [null, null, null, null];
  private lastK = [0, 0, 0, 0];
  private along = [0, 0, 0, 0];

  constructor(
    /** Width of a mark (m). */
    public width = 0.24,
  ) {
    const g = new THREE.BufferGeometry();
    const dyn = (a: Float32Array, n: number) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', dyn(this.pos, 3));
    g.setAttribute('aMark', dyn(this.mark, 4));
    g.setAttribute('aTone', dyn(this.tone, 4));
    const idx = new Uint16Array(QUADS * 6);
    for (let q = 0; q < QUADS; q++) idx.set([q * 4, q * 4 + 2, q * 4 + 1, q * 4 + 1, q * 4 + 2, q * 4 + 3], q * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = onGround(
      new THREE.ShaderMaterial({
        uniforms: { ...retroUniforms, uNow: { value: 0 } },
        vertexShader: vertex,
        fragmentShader: retroCommon + fragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.SrcColorFactor,
      }),
      3,
    );
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -0.45;
    this.mesh.visible = false;
  }

  /** Off (ULTRA LOW): nothing is laid and nothing is drawn. Turning it off clears the marks. */
  get enabled(): boolean {
    return this.on;
  }
  set enabled(v: boolean) {
    if (v === this.on) return;
    this.on = v;
    if (!v) this.reset();
  }

  /** A fresh start: no marks. */
  reset(): void {
    this.mark.fill(0);
    const a = this.mesh.geometry.getAttribute('aMark') as THREE.BufferAttribute;
    a.clearUpdateRanges();
    a.needsUpdate = true;
    this.mesh.visible = false;
    this.laid = this.next = 0;
    this.lastExpiry = -1e9;
    this.last.fill(null);
    this.lastK.fill(0);
  }

  update(dt: number, car: MarkCar, ground: MarkGround): void {
    if (!this.on) return;
    this.time += dt;
    for (let i = 0; i < car.wheels.length && i < 4; i++) {
      const w = car.wheels[i];
      const s = w.contact && w.surface && !w.depth && !w.mud ? markStyle(w.surface) : null;
      if (!s) {
        this.last[i] = null;
        continue;
      }
      // How hard this tyre marks: a slide always does, rolling only on ground
      // that takes a print. The front tyres mark only in a slide: on a
      // straight the rears roll in their tracks, and two passes would double them.
      const slide = clamp((w.slide - 0.22) / 0.5, 0, 1);
      const roll = i < 2 ? 0 : s.roll * clamp(car.speed / 4, 0, 1);
      const k = Math.max(roll, slide * s.skid);
      const p = w.contactPoint;
      const prev = this.last[i];
      if (!prev) {
        this.last[i] = p.clone();
        this.lastK[i] = 0;
        this.along[i] = 0;
        continue;
      }
      const d = Math.hypot(p.x - prev.x, p.z - prev.z);
      if (d < STEP) continue;
      if (d < BREAK && (k > MIN || this.lastK[i] > MIN)) this.lay(i, prev, p, this.lastK[i], k, s, ground);
      else this.along[i] = 0;
      this.lastK[i] = k;
      prev.copy(p);
    }
    this.mat.uniforms.uNow.value = this.time;
    this.mesh.visible = this.laid > 0 && this.time < this.lastExpiry;
  }

  /** A mark from a to b, `k0` strong at a and `k1` at b. */
  private lay(wheel: number, a: THREE.Vector3, b: THREE.Vector3, k0: number, k1: number, s: Style, ground: MarkGround): void {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    const half = this.width * 0.5 * s.wide;
    const sx = (-dz / l) * half;
    const sz = (dx / l) * half;
    const q = this.next;
    this.next = (this.next + 1) % QUADS;
    this.laid = Math.min(QUADS, this.laid + 1);
    const expiry = this.time + s.life;
    this.lastExpiry = Math.max(this.lastExpiry, expiry);
    const x0 = this.along[wheel];
    this.along[wheel] = x0 + l;
    const pts = [a.x + sx, a.z + sz, a.x - sx, a.z - sz, b.x + sx, b.z + sz, b.x - sx, b.z - sz];
    for (let v = 0; v < 4; v++) {
      const x = pts[v * 2];
      const z = pts[v * 2 + 1];
      const h = ground.heightAt(x, z);
      const o = q * 4 + v;
      this.pos[o * 3] = x;
      this.pos[o * 3 + 1] = (Number.isFinite(h) ? h : v < 2 ? a.y : b.y) + ROAD_LIFT + 0.02;
      this.pos[o * 3 + 2] = z;
      const end = v >= 2;
      this.mark[o * 4] = end ? k1 : k0;
      this.mark[o * 4 + 1] = expiry;
      this.mark[o * 4 + 2] = v % 2 ? 1 : -1;
      this.mark[o * 4 + 3] = end ? x0 + l : x0;
      this.tone[o * 4] = s.tone.r;
      this.tone[o * 4 + 1] = s.tone.g;
      this.tone[o * 4 + 2] = s.tone.b;
      this.tone[o * 4 + 3] = s.tread;
    }
    const g = this.mesh.geometry;
    const touch = (name: string, n: number) => {
      const at = g.getAttribute(name) as THREE.BufferAttribute;
      // (The renderer uploads just these and clears the ranges.)
      at.addUpdateRange(q * 4 * n, 4 * n);
      at.needsUpdate = true;
    };
    touch('position', 3);
    touch('aMark', 4);
    touch('aTone', 4);
  }
}
