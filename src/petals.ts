// Falling blossom and the petals it leaves. Three things, all only in blossom
// lands (`biome.blossom`) in spring and only near sakura: roadside sakura of
// the land's own scatter (obstacles) and those the Japanese set pieces plant
// (nippon.ts, `crownsNear`).
//
//  - Petals shed by the crowns, coming down on the wind.
//  - Petals adrift in the air ahead of the camera, across the road: a car at
//    speed passes a crown long before its petals reach the road, so without
//    these the air in front of the windscreen is empty.
//  - What has already fallen: banks of petals along the verges under the
//    trees and a scatter of them on the road (petalCarpet.ts).
//
// The petals in the air are one instanced draw call (a quad per petal, turned
// to face the camera in the vertex shader); the motion of each is kept on the
// CPU because the car and the ground push it about. Same wind as precip.ts
// (its drift) and the same retro light and fog as the rest of the world.
// Visual only: nothing here is felt by the car. docs/new-biomes-plan.md §2.4.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { retroUniforms } from './retro';
import { RAIN_DRIFT } from './precip';
import type { Obstacle } from './stage';
import type { SetRoad } from './setpieces';
import { stream } from './noise';
import { PetalCarpet } from './petalCarpet';

const SALT = 0x7e3b9a15;
/** Petals in the air at most, by graphics setting (ULTRA LOW: none) and on phones. */
export const PETALS = { high: 1500, low: 500, ultra: 0, touch: 500 } as const;
/** Of those, how many drift in the air ahead of the camera where sakura stand. */
const ADRIFT = { high: 260, low: 100 };
/** Seconds a new petal takes to fade in, so none pops into view. */
const FADE_IN = 1.8;
/** The box they drift in: metres ahead of the camera, to each side, and up from the road. */
const BOX_AHEAD = 42;
const BOX_SIDE = 11;
const BOX_UP = 6;
/** Crowns this close to the camera shed petals (m); petals die beyond DIE_R. */
const SPAWN_R = 60;
const DIE_R = 76;
/** A sakura card is 9.6 x 8.6 m at scale 1 (stageMesh `TREE_DIM`). */
const CROWN_R = 3.9;
const CROWN_H = 8.6;
const FREE = 0;
const FALL = 1;
const LAID = 2;

/** One crown a petal may come from. */
export interface Crown {
  x: number;
  z: number;
  /** Ground under it. */
  y: number;
  s: number;
}

/** Something that knows sakura the road's own scatter does not (nippon.ts). */
export interface CrownSource {
  crownsNear(x: number, z: number, r: number, out: Crown[]): void;
}

/** The mean wind (m/s) at time t: precip.ts's drift, gusting like the trees' sway (retro.ts). */
export function windAt(t: number, out: { x: number; z: number }): void {
  const gust = 0.55 + 0.45 * Math.sin(t * 0.23) * Math.sin(t * 0.37);
  out.x = RAIN_DRIFT * 0.55 * (0.45 + gust);
  out.z = 0.25 * Math.sin(t * 0.11 + 1.3) * gust;
}

/** The species of a roadside tree of a stage (stageMesh.ts picks it from where it stands), or its own. */
function speciesOf(o: Obstacle, b: Biome): string | undefined {
  if (o.sp) return o.sp;
  const list = (Object.keys(b.species) as (keyof Biome['species'])[]).filter((k) => (b.species[k] ?? 0) > 0);
  let sum = 0;
  for (const k of list) sum += b.species[k] ?? 0;
  const h = (((o.x * 13.1 + o.z * 7.7) % 1) + 1) % 1;
  let acc = 0;
  for (const k of list) {
    acc += (b.species[k] ?? 0) / sum;
    if (h <= acc) return k;
  }
  return list[list.length - 1];
}

export class Petals {
  /** Everything it draws. */
  readonly mesh = new THREE.Group();
  private air: THREE.Mesh;
  private carpet = new PetalCarpet();
  private geo: THREE.InstancedBufferGeometry;
  private mat: THREE.ShaderMaterial;
  private max = 0;
  private cap = 0;
  private pos: Float32Array;
  private info: Float32Array;
  private posAttr: THREE.InstancedBufferAttribute;
  private infoAttr: THREE.InstancedBufferAttribute;
  // CPU state, per petal.
  private vel: Float32Array;
  private state: Uint8Array;
  private ground: Float32Array;
  private ttl: Float32Array;
  private alive = 0;
  private cursor = 0;

  private road: SetRoad | null = null;
  private source: CrownSource | null = null;
  private crowns: Crown[] = [];
  private tmpCrowns: Crown[] = [];
  private seen = new Set<Obstacle>();
  private obs: Obstacle[] = [];
  private rescan = 0;
  private scanAt = { x: NaN, z: NaN };
  private on = false;
  private amount = 1;
  private t = 0;
  private frame = 0;
  private rng = stream(1, SALT);
  /** 1: adrift ahead of the camera, 0: shed by a crown. */
  private adrift = new Uint8Array(PETALS.high);
  private adriftN = 0;
  /** How much blossom there is about, 0..1. */
  private near = 0;
  private last = { x: NaN, z: NaN };
  private vx = 0;
  private vz = 0;
  private fwd = { x: 0, z: 1 };
  private kicked = 0;
  private wind = { x: 0, z: 0 };
  private spawnDebt = 0;

  constructor() {
    const hi = PETALS.high;
    this.pos = new Float32Array(hi * 3);
    this.info = new Float32Array(hi * 4);
    this.vel = new Float32Array(hi * 3);
    this.state = new Uint8Array(hi);
    this.ground = new Float32Array(hi);
    this.ttl = new Float32Array(hi);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.posAttr = new THREE.InstancedBufferAttribute(this.pos, 3);
    this.infoAttr = new THREE.InstancedBufferAttribute(this.info, 4);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.infoAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aPos', this.posAttr);
    this.geo.setAttribute('aInfo', this.infoAttr);
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        ...pickUniforms(),
        uScale: { value: 320 },
        uA: { value: new THREE.Color(0xf4b8cc) },
        uB: { value: new THREE.Color(0xfce4ec) },
        uC: { value: new THREE.Color(0xe87aa4) },
      },
      vertexShader: /* glsl */ `
        uniform float uTime, uScale, uFogNear, uFogFar;
        attribute vec3 aPos;
        attribute vec4 aInfo; // phase, size, laid (1: flat on the ground), alpha
        varying vec2 vUv;
        varying float vA, vMix, vFog;
        void main() {
          float ph = aInfo.x;
          float laid = aInfo.z;
          vec2 c = position.xy;
          // Tumbling: squashed along one axis as it turns over, spinning as it falls.
          float sq = mix(0.3 + 0.7 * abs(cos(uTime * (2.2 + ph * 2.5) + ph * 17.0)), 1.0, laid);
          float ang = ph * 6.2832 + uTime * (1.2 + ph * 2.0) * (1.0 - laid);
          float ca = cos(ang), sa = sin(ang);
          c = vec2(c.x * sq * ca - c.y * sa, c.x * sq * sa + c.y * ca) * vec2(1.0, 1.3);
          vec4 mv0 = viewMatrix * vec4(aPos, 1.0);
          float d = -mv0.z;
          // Never thinner than about a pixel and a half (the picture is low resolution).
          float size = max(aInfo.y, 2.4 * d / max(projectionMatrix[1][1] * uScale * 0.5, 1.0));
          vec4 mv;
          if (laid > 0.5) mv = viewMatrix * vec4(aPos + vec3(c.x, 0.0, c.y) * size, 1.0);
          else { mv = mv0; mv.xy += c * size; }
          gl_Position = projectionMatrix * mv;
          vUv = position.xy + 0.5;
          vMix = fract(ph * 7.31);
          vFog = smoothstep(uFogNear, uFogFar, d);
          vA = aInfo.w * smoothstep(2.5, 7.0, d) * (1.0 - smoothstep(42.0, 62.0, d));
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uA, uB, uC, uAmbient, uSunColor, uFogColor;
        uniform float uNight;
        varying vec2 vUv;
        varying float vA, vMix, vFog;
        void main() {
          if (vA <= 0.02) discard;
          // A petal: round at the tip with a notch in it, pointed at the foot.
          vec2 q = vUv - 0.5;
          float w = 0.5 * sqrt(max(0.0, 1.0 - 4.0 * q.y * q.y)) * (0.78 + 0.44 * q.y);
          if (abs(q.x) > w || q.y > 0.36 + abs(q.x) * 0.7) discard;
          vec3 pale = mix(uA, uB, clamp(vMix * 2.0, 0.0, 1.0));
          vec3 col = vMix > 0.6 ? mix(uA, uC, (vMix - 0.6) * 2.5) : pale;
          col *= 0.88 + 0.22 * vUv.y;
          col *= clamp(uAmbient * 1.1 + uSunColor * 0.45 + 0.08, vec3(0.0), vec3(1.05));
          col = mix(col, uFogColor, vFog * 0.8);
          gl_FragColor = vec4(col, vA);
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.air = new THREE.Mesh(this.geo, this.mat);
    this.air.frustumCulled = false;
    this.air.renderOrder = 2;
    this.air.visible = false;
    this.mesh.add(this.air, this.carpet.root);
  }

  /** True while it is making petals (a blossom land in spring, and not switched off). */
  get active(): boolean {
    return this.on && this.cap > 0;
  }

  /** `graphics`: the game's setting; `touch`: a phone or tablet. */
  setQuality(graphics: 'high' | 'low' | 'ultra', touch: boolean): void {
    this.cap = Math.min(graphics === 'ultra' ? 0 : graphics === 'low' || touch ? PETALS.touch : PETALS.high, PETALS.high);
    this.max = this.cap;
    for (let i = this.cap; i < PETALS.high; i++) this.free(i);
    this.recount();
    this.carpet.setDetail(this.cap === 0 ? 0 : this.cap >= PETALS.high ? 1 : 0.45);
  }

  setScale(verticalRes: number): void {
    this.mat.uniforms.uScale.value = verticalRes;
  }

  /** A new road: `source` knows the sakura the road's scatter does not. */
  attach(road: SetRoad, source: CrownSource | null): void {
    this.detach();
    this.road = road;
    this.source = source;
    this.rng = stream((road.biome?.seed ?? 1) >>> 0, SALT);
    this.scanAt.x = NaN;
    this.last.x = NaN;
    this.carpet.attach(road, (x, z, r, out) => this.gather(x, z, r, out));
  }

  detach(): void {
    this.road = null;
    this.source = null;
    this.crowns.length = 0;
    this.seen.clear();
    for (let i = 0; i < PETALS.high; i++) this.free(i);
    this.alive = 0;
    this.adriftN = 0;
    this.near = 0;
    this.geo.instanceCount = 0;
    this.air.visible = false;
    this.carpet.detach();
    this.on = false;
  }

  /** Less when it rains, none in snow (`amount` 0..1 from the weather). */
  setWeather(kind: 'rain' | 'snow' | null): void {
    this.amount = kind === 'snow' ? 0 : kind === 'rain' ? 0.4 : 1;
  }

  /** A wheel at `p` on ground that moves with `v`: lifts the petals lying near it (dust.ts's hook). */
  kick(p: THREE.Vector3, v: THREE.Vector3): void {
    if (!this.active) return;
    const sp = Math.hypot(v.x, v.z);
    if (sp < 2.5) return;
    // Through the petals lying on a road under sakura: a few more go up.
    this.kicked += this.near * Math.min(1, sp / 25) * 0.35;
    while (this.kicked >= 1) {
      this.kicked--;
      const i = this.take();
      if (i < 0) break;
      const x = p.x + (this.rng() - 0.5) * 0.8;
      const z = p.z + (this.rng() - 0.5) * 0.8;
      this.born(i, x, p.y + 0.1, z, p.y, 1, 0.7);
      const j = i * 3;
      this.vel[j] = v.x * (0.2 + 0.3 * this.rng()) + (this.rng() - 0.5) * 3;
      this.vel[j + 1] = 1.2 + this.rng() * 2.2;
      this.vel[j + 2] = v.z * (0.2 + 0.3 * this.rng()) + (this.rng() - 0.5) * 3;
    }
    if (this.alive === 0) return;
    const R = 1.9 + Math.min(1.6, sp * 0.06);
    const R2 = R * R;
    const n = this.max;
    for (let i = 0; i < n; i++) {
      if (this.state[i] === FREE) continue;
      const dx = this.pos[i * 3] - p.x;
      const dz = this.pos[i * 3 + 2] - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > R2) continue;
      const dy = this.pos[i * 3 + 1] - p.y;
      if (dy > 2.4 || dy < -0.6) continue;
      const k = 1 - Math.sqrt(d2) / R;
      const j = i * 3;
      const d = Math.sqrt(d2) || 1;
      // Up, along the car's way and out to the side, with a turn of chance.
      this.vel[j] = v.x * 0.32 * k + (dx / d) * sp * 0.1 * k + (this.rng() - 0.5) * 1.6;
      this.vel[j + 1] = (1.1 + sp * 0.07) * k * (0.6 + this.rng() * 0.8);
      this.vel[j + 2] = v.z * 0.32 * k + (dz / d) * sp * 0.1 * k + (this.rng() - 0.5) * 1.6;
      if (this.state[i] === LAID) {
        this.state[i] = FALL;
        this.info[i * 4 + 2] = 0;
        this.ttl[i] = 6 + this.rng() * 4;
      }
      this.pos[j + 1] = Math.max(this.pos[j + 1], this.ground[i] + 0.08);
    }
  }

  update(dt: number, cam: THREE.Vector3, index: number, roofed: boolean): void {
    const road = this.road;
    if (!road || this.cap === 0) {
      this.air.visible = false;
      return;
    }
    this.t += dt;
    this.frame++;
    const i0 = Math.max(0, Math.min(road.length - 1, Math.floor(index)));
    const b = road.biomeAt ? road.biomeAt(i0) : road.biome;
    this.on = !!b.blossom && (b.season ?? 'spring') === 'spring' && this.amount > 0;
    const spring = !!b.blossom && (b.season ?? 'spring') === 'spring';
    this.carpet.update(i0, spring, b);
    if (!this.on && this.alive === 0) {
      this.air.visible = false;
      return;
    }
    if (b.blossom) {
      (this.mat.uniforms.uC.value as THREE.Color).setHex(b.blossom.color2).lerp(DEEP, 0.4);
      (this.mat.uniforms.uA.value as THREE.Color).setHex(b.blossom.color);
      (this.mat.uniforms.uB.value as THREE.Color).setHex(b.blossom.color2).lerp(WHITE, 0.2);
    }
    this.heading(dt, cam, i0);
    this.scan(dt, cam);
    this.spawn(dt);
    this.drift(dt, cam, i0);
    this.step(dt, cam);
    this.air.visible = !roofed && this.alive > 0;
    this.geo.instanceCount = this.max;
    this.posAttr.needsUpdate = true;
    this.infoAttr.needsUpdate = true;
  }

  /** Which way the camera is going, or the road where it stands still. */
  private heading(dt: number, cam: THREE.Vector3, i: number): void {
    let dx = cam.x - this.last.x;
    let dz = cam.z - this.last.z;
    // (A first frame or a jump, a reset to the road: not a speed.)
    if (!(dx * dx + dz * dz < 100)) dx = dz = 0;
    this.last.x = cam.x;
    this.last.z = cam.z;
    const k = Math.min(1, dt * 4);
    this.vx += (dx / Math.max(dt, 1e-3) - this.vx) * k;
    this.vz += (dz / Math.max(dt, 1e-3) - this.vz) * k;
    const road = this.road!;
    const sp = Math.hypot(this.vx, this.vz);
    let x = this.vx;
    let z = this.vz;
    if (sp < 4) {
      const j = Math.min(road.length - 1, i + 8);
      x = road.xs[j] - road.xs[i];
      z = road.zs[j] - road.zs[i];
    }
    const l = Math.hypot(x, z) || 1;
    this.fwd.x = x / l;
    this.fwd.z = z / l;
  }

  // ---------------------------------------------------------------- crowns

  /** The sakura within `r` m of (x, z). */
  private gather(x: number, z: number, r: number, out: Crown[]): void {
    const road = this.road!;
    const i = Math.max(0, road.nearestIndex(x, z));
    const b = road.biomeAt ? road.biomeAt(i) : road.biome;
    this.seen.clear();
    const R = Math.ceil(r / 24) * 24;
    for (let dx = -R; dx <= R; dx += 24)
      for (let dz = -R; dz <= R; dz += 24) {
        for (const o of road.obstaclesNear(x + dx, z + dz, this.obs)) {
          if (o.kind !== 'tree' || this.seen.has(o)) continue;
          this.seen.add(o);
          if ((o.x - x) ** 2 + (o.z - z) ** 2 > r * r) continue;
          if (speciesOf(o, b) !== 'sakura') continue;
          out.push({ x: o.x, z: o.z, y: road.heightAt(o.x, o.z), s: o.scale });
        }
      }
    if (this.source) {
      const t = this.tmpCrowns;
      t.length = 0;
      this.source.crownsNear(x, z, r, t);
      for (const c of t) out.push(c);
    }
  }

  /** The crowns near the camera: about once a second, or when it has moved on. */
  private scan(dt: number, cam: THREE.Vector3): void {
    this.rescan -= dt;
    const moved = Math.hypot(cam.x - this.scanAt.x, cam.z - this.scanAt.z);
    if (this.rescan > 0 && !(moved > 14)) return;
    this.rescan = 1;
    this.scanAt.x = cam.x;
    this.scanAt.z = cam.z;
    this.crowns.length = 0;
    if (!this.on) return;
    this.gather(cam.x, cam.z, SPAWN_R, this.crowns);
  }

  // ---------------------------------------------------------------- petals

  private free(i: number): void {
    if (this.state[i] !== FREE) {
      this.alive--;
      if (this.adrift[i]) this.adriftN--;
    }
    this.adrift[i] = 0;
    this.state[i] = FREE;
    this.info[i * 4 + 3] = 0;
    this.pos[i * 3 + 1] = -9999;
  }

  private recount(): void {
    let n = 0;
    let a = 0;
    for (let i = 0; i < PETALS.high; i++)
      if (this.state[i] !== FREE) {
        n++;
        if (this.adrift[i]) a++;
      }
    this.alive = n;
    this.adriftN = a;
  }

  /** A free slot, or -1. */
  private take(): number {
    for (let k = 0; k < this.max; k++) {
      const j = (this.cursor + k) % this.max;
      if (this.state[j] === FREE) {
        this.cursor = (j + 1) % this.max;
        return j;
      }
    }
    return -1;
  }

  /** Puts a petal into the air at (x, y, z) over ground at `gy`. */
  private born(i: number, x: number, y: number, z: number, gy: number, adrift: number, alpha = 0): void {
    const j = i * 3;
    this.pos[j] = x;
    this.pos[j + 1] = Math.max(y, gy + 0.05);
    this.pos[j + 2] = z;
    this.vel[j] = this.vel[j + 2] = 0;
    this.vel[j + 1] = -0.3;
    this.ground[i] = gy;
    this.state[i] = FALL;
    this.alive++;
    this.adrift[i] = adrift;
    this.adriftN += adrift;
    this.ttl[i] = 0;
    const k = i * 4;
    this.info[k] = this.rng();
    this.info[k + 1] = 0.11 + this.rng() * 0.09;
    this.info[k + 2] = 0;
    this.info[k + 3] = alpha;
  }

  /** Petals shed by the crowns about. */
  private spawn(dt: number): void {
    const crowns = this.crowns;
    if (!this.on || crowns.length === 0 || this.cap === 0) return;
    const road = this.road!;
    // About 30 in the air per crown, up to what the drift leaves; refreshed over ~11 s.
    const room = this.max - (this.cap >= PETALS.high ? ADRIFT.high : ADRIFT.low);
    const want = Math.min(room * this.amount, crowns.length * 30);
    const shed = this.alive - this.adriftN;
    const short = want - shed;
    if (short <= 0) return;
    // A fast fill when the sky is empty, then a steady trickle.
    this.spawnDebt += Math.min(short, (want / 11 + (shed < want * 0.3 ? want * 0.5 : 0)) * dt);
    let n = Math.floor(this.spawnDebt);
    this.spawnDebt -= n;
    const first = shed < want * 0.15;
    while (n-- > 0) {
      const i = this.take();
      if (i < 0) return;
      const c = crowns[Math.floor(this.rng() * crowns.length)];
      const a = this.rng() * Math.PI * 2;
      const rr = Math.sqrt(this.rng()) * CROWN_R * c.s;
      const x = c.x + Math.cos(a) * rr;
      const z = c.z + Math.sin(a) * rr;
      // From the crown's own height down; the first fill is spread over the fall.
      let y = c.y + CROWN_H * c.s * (0.45 + this.rng() * 0.45);
      const gy = road.heightAt(x, z);
      if (first) y = gy + (y - gy) * this.rng();
      this.born(i, x, y, z, gy, 0);
    }
  }

  /** Keeps the air ahead of the camera full of petals where sakura are near. */
  private drift(dt: number, cam: THREE.Vector3, index: number): void {
    const fx = this.fwd.x;
    const fz = this.fwd.z;
    // How much blossom: crowns about the road a little way ahead.
    const ax = cam.x + fx * 18;
    const az = cam.z + fz * 18;
    let n = 0;
    if (this.on) for (const c of this.crowns) if ((c.x - ax) ** 2 + (c.z - az) ** 2 < 28 * 28) n++;
    const near = Math.min(1, n / 6);
    this.near += (near - this.near) * Math.min(1, dt * 2);
    const want = Math.round((this.cap >= PETALS.high ? ADRIFT.high : ADRIFT.low) * near * this.amount);
    let short = want - this.adriftN;
    if (short <= 0) return;
    const road = this.road!;
    const speed = Math.hypot(this.vx, this.vz);
    // Standing still: anywhere in the box. Driving on: from its far half, where
    // the haze and the fade-in hide them, so none appears out of nothing in
    // front of the car. A few a frame, so the air fills gradually.
    const far = speed > 4 ? 0.55 : 0;
    short = Math.min(short, Math.max(1, Math.round(want * dt * 0.8)));
    const y0 = road.ys[index];
    while (short-- > 0) {
      const i = this.take();
      if (i < 0) return;
      const d = 2 + (far + this.rng() * (1 - far)) * BOX_AHEAD;
      const side = (this.rng() * 2 - 1) * BOX_SIDE;
      const x = cam.x + fx * d - fz * side;
      const z = cam.z + fz * d + fx * side;
      const gy = Math.abs(side) < 5 ? y0 + (road.ys[Math.min(road.length - 1, index + Math.round(d))] - y0) : road.heightAt(x, z);
      this.born(i, x, gy + 0.2 + Math.pow(this.rng(), 0.85) * BOX_UP, z, gy, 1);
    }
  }

  private step(dt: number, cam: THREE.Vector3): void {
    windAt(this.t, this.wind);
    const wx = this.wind.x;
    const wz = this.wind.z;
    const road = this.road!;
    const relax = Math.min(1, dt * 2.2);
    const t = this.t;
    const n = this.max;
    const R2 = DIE_R * DIE_R;
    for (let i = 0; i < n; i++) {
      const s = this.state[i];
      if (s === FREE) continue;
      const j = i * 3;
      const k = i * 4;
      const ph = this.info[k];
      let x = this.pos[j];
      let y = this.pos[j + 1];
      let z = this.pos[j + 2];
      // (A drifting petal left behind the camera makes room for one ahead.)
      if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > R2 || (this.adrift[i] && (x - cam.x) * this.fwd.x + (z - cam.z) * this.fwd.z < -5)) {
        this.free(i);
        continue;
      }
      if (s === LAID) {
        // Lies a while, then fades.
        this.ttl[i] -= dt;
        this.info[k + 3] = Math.min(1, Math.max(0, this.ttl[i] / 1.5));
        if (this.ttl[i] <= 0) this.free(i);
        continue;
      }
      // Fading in after it is born (or kicked up off the ground).
      if (this.info[k + 3] < 1) this.info[k + 3] = Math.min(1, this.info[k + 3] + dt / FADE_IN);
      // The ground under it, a few petals a frame.
      if ((i + this.frame) % 8 === 0) this.ground[i] = road.heightAt(x, z);
      // Drift with the wind, swaying across it with a flutter, sinking slowly.
      const fl = 1.2 + ph * 1.6;
      const sx = Math.sin(t * fl + ph * 40) * 0.42;
      const sz = Math.cos(t * fl * 0.83 + ph * 23) * 0.42;
      // (Those adrift are caught up on the air and barely sink.)
      const fall = (0.42 + 0.3 * ph + 0.18 * Math.abs(Math.sin(t * fl * 1.9 + ph * 9))) * (this.adrift[i] ? 0.55 : 1);
      const gust = 0.7 + 0.6 * ph;
      this.vel[j] += (wx * gust + sx - this.vel[j]) * relax;
      this.vel[j + 1] += (-fall - this.vel[j + 1]) * relax;
      this.vel[j + 2] += (wz * gust + sz - this.vel[j + 2]) * relax;
      x += this.vel[j] * dt;
      y += this.vel[j + 1] * dt;
      z += this.vel[j + 2] * dt;
      if (y <= this.ground[i] + 0.03) {
        y = this.ground[i] + 0.04;
        this.state[i] = LAID;
        this.info[k + 2] = 1;
        this.ttl[i] = 4 + this.rng() * 8;
        this.vel[j] = this.vel[j + 1] = this.vel[j + 2] = 0;
      }
      this.pos[j] = x;
      this.pos[j + 1] = y;
      this.pos[j + 2] = z;
    }
  }

  dispose(): void {
    this.detach();
    this.geo.dispose();
    this.mat.dispose();
    this.carpet.dispose();
  }
}

const WHITE = new THREE.Color(0xffffff);
const DEEP = new THREE.Color(0xd0406e);

/** The retro world's light and fog, shared by reference so the petals follow the time of day. */
function pickUniforms(): Record<string, THREE.IUniform> {
  const u = retroUniforms;
  return { uTime: u.uTime, uAmbient: u.uAmbient, uSunColor: u.uSunColor, uFogColor: u.uFogColor, uFogNear: u.uFogNear, uFogFar: u.uFogFar, uNight: u.uNight };
}
