// Falling blossom: petals that come off sakura crowns near the camera, drift
// down slowly on the wind with a flutter, and are lifted off the ground again
// by the car's wheels. One instanced draw call (a quad per petal, turned to
// face the camera in the vertex shader); the motion of each petal is kept on
// the CPU because the car and the ground push it about.
//
// Only in blossom lands (`biome.blossom`) in spring, spawned only within
// SPAWN_R of the camera and only under crowns: roadside sakura of the land's
// own scatter (obstacles) and the sakura the Japanese set pieces plant
// (nippon.ts, `crownsNear`). Same wind as precip.ts (its drift) and the same
// retro light and fog as the rest of the world. docs/new-biomes-plan.md §2.4.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { retroUniforms } from './retro';
import { RAIN_DRIFT } from './precip';
import type { Obstacle } from './stage';
import type { SetRoad } from './setpieces';
import { stream } from './noise';

const SALT = 0x7e3b9a15;
/** Petals at most, by graphics setting (ULTRA LOW: none) and on phones. */
export const PETALS = { high: 1500, low: 500, ultra: 0, touch: 500 } as const;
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
  readonly mesh: THREE.Mesh;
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
          c = vec2(c.x * sq * ca - c.y * sa, c.x * sq * sa + c.y * ca) * vec2(1.0, 1.35);
          vec4 mv0 = viewMatrix * vec4(aPos, 1.0);
          float d = -mv0.z;
          // Never thinner than about a pixel and a half (the picture is low resolution).
          float size = max(aInfo.y, 1.7 * d / max(projectionMatrix[1][1] * uScale * 0.5, 1.0));
          vec4 mv;
          if (laid > 0.5) mv = viewMatrix * vec4(aPos + vec3(c.x, 0.0, c.y) * size, 1.0);
          else { mv = mv0; mv.xy += c * size; }
          gl_Position = projectionMatrix * mv;
          vUv = position.xy + 0.5;
          vMix = fract(ph * 7.31);
          vFog = smoothstep(uFogNear, uFogFar, d);
          vA = aInfo.w * smoothstep(0.6, 1.8, d) * (1.0 - smoothstep(48.0, 70.0, d));
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uA, uB, uAmbient, uSunColor, uFogColor;
        uniform float uNight;
        varying vec2 vUv;
        varying float vA, vMix, vFog;
        void main() {
          if (vA <= 0.02) discard;
          vec2 q = (vUv - 0.5) * vec2(1.0, 1.15);
          float r = length(q);
          if (r > 0.5) discard;
          vec3 col = mix(uA, uB, vMix) * min(uAmbient + uSunColor * 0.32, vec3(0.97));
          col = mix(col, uFogColor, vFog * 0.8);
          gl_FragColor = vec4(col, vA);
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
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
  }

  detach(): void {
    this.road = null;
    this.source = null;
    this.crowns.length = 0;
    this.seen.clear();
    for (let i = 0; i < PETALS.high; i++) this.free(i);
    this.alive = 0;
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
    this.on = false;
  }

  /** Less when it rains, none in snow (`amount` 0..1 from the weather). */
  setWeather(kind: 'rain' | 'snow' | null): void {
    this.amount = kind === 'snow' ? 0 : kind === 'rain' ? 0.4 : 1;
  }

  /** A wheel at `p` on ground that moves with `v`: lifts the petals lying near it (dust.ts's hook). */
  kick(p: THREE.Vector3, v: THREE.Vector3): void {
    if (!this.active || this.alive === 0) return;
    const sp = Math.hypot(v.x, v.z);
    if (sp < 2.5) return;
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
      this.mesh.visible = false;
      return;
    }
    this.t += dt;
    this.frame++;
    const i0 = Math.max(0, Math.min(road.length - 1, Math.floor(index)));
    const b = road.biomeAt ? road.biomeAt(i0) : road.biome;
    this.on = !!b.blossom && (b.season ?? 'spring') === 'spring' && this.amount > 0;
    if (!this.on && this.alive === 0) {
      this.mesh.visible = false;
      return;
    }
    if (b.blossom) {
      (this.mat.uniforms.uA.value as THREE.Color).setHex(b.blossom.color);
      (this.mat.uniforms.uB.value as THREE.Color).setHex(b.blossom.color2).lerp(WHITE, 0.2);
    }
    this.scan(dt, cam, b);
    this.spawn(dt);
    this.step(dt, cam);
    this.mesh.visible = !roofed && this.alive > 0;
    this.geo.instanceCount = this.max;
    this.posAttr.needsUpdate = true;
    this.infoAttr.needsUpdate = true;
  }

  // ---------------------------------------------------------------- crowns

  /** The crowns near the camera: about once a second, or when it has moved on. */
  private scan(dt: number, cam: THREE.Vector3, b: Biome): void {
    this.rescan -= dt;
    const moved = Math.hypot(cam.x - this.scanAt.x, cam.z - this.scanAt.z);
    if (this.rescan > 0 && !(moved > 14)) return;
    this.rescan = 1;
    this.scanAt.x = cam.x;
    this.scanAt.z = cam.z;
    const road = this.road!;
    const out = this.crowns;
    out.length = 0;
    this.seen.clear();
    if (!this.on) return;
    for (let dx = -SPAWN_R; dx <= SPAWN_R; dx += 30)
      for (let dz = -SPAWN_R; dz <= SPAWN_R; dz += 30) {
        for (const o of road.obstaclesNear(cam.x + dx, cam.z + dz, this.obs)) {
          if (o.kind !== 'tree' || this.seen.has(o)) continue;
          this.seen.add(o);
          if ((o.x - cam.x) ** 2 + (o.z - cam.z) ** 2 > SPAWN_R * SPAWN_R) continue;
          if (speciesOf(o, b) !== 'sakura') continue;
          out.push({ x: o.x, z: o.z, y: road.heightAt(o.x, o.z), s: o.scale });
        }
      }
    if (this.source) {
      const t = this.tmpCrowns;
      t.length = 0;
      this.source.crownsNear(cam.x, cam.z, SPAWN_R, t);
      for (const c of t) out.push(c);
    }
  }

  // ---------------------------------------------------------------- petals

  private free(i: number): void {
    if (this.state[i] !== FREE) this.alive--;
    this.state[i] = FREE;
    this.info[i * 4 + 3] = 0;
    this.pos[i * 3 + 1] = -9999;
  }

  private recount(): void {
    let n = 0;
    for (let i = 0; i < PETALS.high; i++) if (this.state[i] !== FREE) n++;
    this.alive = n;
  }

  private spawn(dt: number): void {
    const crowns = this.crowns;
    if (!this.on || crowns.length === 0 || this.cap === 0) return;
    const road = this.road!;
    // About 40 petals in the air per crown, up to the budget; refreshed over ~11 s.
    const want = Math.min(this.max * this.amount, crowns.length * 40);
    const short = want - this.alive;
    if (short <= 0) return;
    // A fast fill when the sky is empty, then a steady trickle.
    this.spawnDebt += Math.min(short, (want / 11 + (this.alive < want * 0.3 ? want * 0.5 : 0)) * dt);
    let n = Math.floor(this.spawnDebt);
    this.spawnDebt -= n;
    const first = this.alive < want * 0.15;
    while (n-- > 0) {
      let i = -1;
      for (let k = 0; k < this.max; k++) {
        const j = (this.cursor + k) % this.max;
        if (this.state[j] === FREE) {
          i = j;
          this.cursor = (j + 1) % this.max;
          break;
        }
      }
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
      const j = i * 3;
      this.pos[j] = x;
      this.pos[j + 1] = Math.max(y, gy + 0.2);
      this.pos[j + 2] = z;
      this.vel[j] = this.vel[j + 2] = 0;
      this.vel[j + 1] = -0.3;
      this.ground[i] = gy;
      this.state[i] = FALL;
      this.alive++;
      this.ttl[i] = 0;
      const k = i * 4;
      this.info[k] = this.rng();
      this.info[k + 1] = 0.12 + this.rng() * 0.07;
      this.info[k + 2] = 0;
      this.info[k + 3] = 1;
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
      if ((x - cam.x) ** 2 + (z - cam.z) ** 2 > R2) {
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
      // The ground under it, a few petals a frame.
      if ((i + this.frame) % 8 === 0) this.ground[i] = road.heightAt(x, z);
      // Drift with the wind, swaying across it with a flutter, sinking slowly.
      const fl = 1.2 + ph * 1.6;
      const sx = Math.sin(t * fl + ph * 40) * 0.42;
      const sz = Math.cos(t * fl * 0.83 + ph * 23) * 0.42;
      const fall = 0.42 + 0.3 * ph + 0.18 * Math.abs(Math.sin(t * fl * 1.9 + ph * 9));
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
  }
}

const WHITE = new THREE.Color(0xffffff);

/** The retro world's light and fog, shared by reference so the petals follow the time of day. */
function pickUniforms(): Record<string, THREE.IUniform> {
  const u = retroUniforms;
  return { uTime: u.uTime, uAmbient: u.uAmbient, uSunColor: u.uSunColor, uFogColor: u.uFogColor, uFogNear: u.uFogNear, uFogFar: u.uFogFar, uNight: u.uNight };
}
