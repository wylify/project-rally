// Life in the era-2 landscapes (WP5): pigeons in towns and halls and gulls on
// the Docklands quay, sitting about until the car comes close and then lifting
// off; and sparks from a machine that is still running in a steelworks hall at
// night. Cosmetic: none of it collides. Everything is a few instanced meshes or
// one Points object; every roll is a `stream` of its own
// (`SALT`), so older lands keep their draws. docs/biome-handover/wp5-life.md.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { densityAt, districtAt } from './districts';
import { clamp, smoothstep, stream } from './noise';
import { retroMaterial, retroUniforms } from './retro';
import { STRETCH } from './setpieces';
import type { SetRoad } from './setpieces';
import { settings } from './settings';
import { GB } from './structures';
import { HALL_ROOF, HALL_WALL } from './yards';

const SALT = 0x2c9f41d7;
const SPARK_SALT = 0x4d17c92b;

/** Birds at most (pigeons and gulls together); fewer on the low graphics settings. */
const BIRDS = 96;
const TRIGGER = 15;

const lowGfx = () => settings.graphics !== 'high';

interface Bird {
  x: number;
  y: number;
  z: number;
  /** Where it sat (a hall bird stays under the roof for its first seconds). */
  y0: number;
  kind: 0 | 1;
  state: 0 | 1;
  yaw: number;
  /** Seconds since it took off, counting from its own delay (negative: still waiting). */
  t: number;
  speed: number;
  turn: number;
  scale: number;
  phase: number;
  tint: number;
  hall: boolean;
}

interface Flock {
  x: number;
  z: number;
  /** Heading of the road there, for a hall flock to fly out along it. */
  dx: number;
  dz: number;
  hall: boolean;
  fired: boolean;
  birds: Bird[];
}

/**
 * A shape for birds from triangles [x, y, z] with a grey each. Every face takes its light from above, also those
 * seen from below: against the sky a bird is a pale or grey shape then, not a black speck.
 */
function birdGeo(tris: [number, number, number][][], greys: number[]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const n = tris.length * 3;
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(2), 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(greys.flatMap((g) => Array(9).fill(g)), 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [0, 1, 0]).flat(), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return geo;
}

/** Body, head, bill and fanned tail, nose to +z. */
function birdBody(): THREE.BufferGeometry {
  const tris: [number, number, number][][] = [];
  const greys: number[] = [];
  // Rings from tail to bill: z, height, half width.
  const rings = [[-0.24, 0.1, 0.025], [-0.08, 0.1, 0.085], [0.1, 0.11, 0.09], [0.2, 0.15, 0.05], [0.27, 0.17, 0.055], [0.36, 0.15, 0.008]];
  for (let j = 0; j < rings.length - 1; j++)
    for (let i = 0; i < 6; i++) {
      const p = (q: number, k: number): [number, number, number] => [Math.cos((k / 6) * 6.2832) * rings[q][2], rings[q][1] + Math.sin((k / 6) * 6.2832) * rings[q][2], rings[q][0]];
      const g = (i < 3 ? 1 : 0.9) * (j === 4 ? 0.55 : 1);
      tris.push([p(j, i), p(j, i + 1), p(j + 1, i)], [p(j + 1, i), p(j, i + 1), p(j + 1, i + 1)]);
      greys.push(g, g);
    }
  const tail: [number, number, number][] = [[0, 0.1, -0.18], [0.11, 0.09, -0.44], [-0.11, 0.09, -0.44]];
  tris.push(tail, [tail[0], tail[2], tail[1]]);
  greys.push(0.85, 0.8);
  return birdGeo(tris, greys);
}

/** A wing to the side `s` with a bend at the wrist and a dark tip, seen from above and below. */
function birdWing(s: 1 | -1): THREE.BufferGeometry {
  const at = (x: number, y: number, z: number): [number, number, number] => [x * s, y + 0.12, z];
  const [a, b, c, d, e] = [at(0.05, 0, 0.15), at(0.05, 0, -0.12), at(0.45, 0.07, 0.2), at(0.45, 0.07, -0.08), at(1, 0, -0.1)];
  const m = at(0.76, 0.035, 0.05);
  const k = at(0.76, 0.035, -0.09);
  const tris: [number, number, number][][] = [];
  const greys: number[] = [];
  for (const [t, g] of [[[a, c, b], 1], [[b, c, d], 0.94], [[c, m, d], 0.96], [[d, m, k], 0.9], [[m, e, k], 0.42]] as [[number, number, number][], number][]) {
    tris.push(t, [t[0], t[2], t[1]]);
    greys.push(g, g * 0.92);
  }
  return birdGeo(tris, greys);
}

export class Era2Life {
  readonly root = new THREE.Group();
  private mat = retroMaterial();
  private bodyGeo: THREE.BufferGeometry;
  private wingGeos: THREE.BufferGeometry[];
  private body: THREE.InstancedMesh;
  private wingL: THREE.InstancedMesh;
  private wingR: THREE.InstancedMesh;
  private flocks = new Map<number, Flock[]>();
  private t = 0;
  private last = new THREE.Vector3(NaN, 0, 0);
  private speed = 0;
  // Sparks.
  private sparks: THREE.Points | null = null;
  private sparkMat: THREE.ShaderMaterial | null = null;
  private machines: THREE.Mesh[] = [];
  private machineGeo: THREE.BufferGeometry | null = null;
  private sparkScan = 0;
  private srcs: { x: number; y: number; z: number; rot: number }[] = [];

  constructor(
    private road: SetRoad,
    _b: Biome,
    private seed: number,
  ) {
    this.bodyGeo = birdBody();
    this.wingGeos = [birdWing(1), birdWing(-1)];
    const mk = (geo: THREE.BufferGeometry) => {
      const m = new THREE.InstancedMesh(geo, this.mat, BIRDS);
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(m);
      return m;
    };
    this.body = mk(this.bodyGeo);
    this.wingL = mk(this.wingGeos[1]);
    this.wingR = mk(this.wingGeos[0]);
  }

  private biomeAt(i: number): Biome {
    const r = this.road;
    return r.biomeAt ? r.biomeAt(clamp(i, 0, r.length - 1)) : r.biome;
  }

  update(dt: number, index: number, car: THREE.Vector3, cam: THREE.Vector3): void {
    this.t += dt;
    if (Number.isNaN(this.last.x)) this.last.copy(car);
    this.speed = Math.hypot(car.x - this.last.x, car.z - this.last.z) / Math.max(dt, 1e-3);
    this.last.copy(car);
    const i = clamp(Math.floor(index), 0, this.road.length - 1);
    const b = this.biomeAt(i);
    this.manageFlocks(i, car);
    this.stepBirds(dt, car, cam);
    if (b.family === 'industrial') {
      if (b.night) this.stepSparks(dt, i, cam);
      else this.hideSparks();
    } else {
      this.hideSparks();
    }
  }

  // ---------------------------------------------------------------- birds

  /** Builds the flocks of stretches near the car and drops those left behind. */
  private manageFlocks(i: number, car: THREE.Vector3): void {
    const mid = Math.floor(i / STRETCH);
    for (const k of [...this.flocks.keys()]) if (k < mid - 1 || k > mid + 3) this.flocks.delete(k);
    for (let k = Math.max(0, mid - 1); k <= mid + 2; k++) {
      if (this.flocks.has(k)) continue;
      if ((k + 1) * STRETCH + 120 > this.road.length && this.road.length < this.road.finishIndex) continue;
      this.flocks.set(k, this.makeFlocks(k));
    }
    void car;
  }

  private makeFlocks(k: number): Flock[] {
    const r = this.road;
    const rng = stream(((this.seed * 2654435761) ^ (k * 40503 + 29)) >>> 0, SALT);
    const a = Math.max(r.startIndex, k * STRETCH);
    const e = Math.min(r.finishIndex, (k + 1) * STRETCH, r.length - 1);
    const out: Flock[] = [];
    if (e - a < 40) return out;
    const b = this.biomeAt((a + e) >> 1);
    if (b.family !== 'industrial' && b.family !== 'japan') return out;
    if (b.night) return out;
    const dens = (i: number) => ({ d: densityAt(r.fullnessAt ? r.fullnessAt(i) : (r.fullness ?? null), i) });
    const half = (i: number) => (r.halfAt ? r.halfAt(i) : 3.7);
    const coast = r.coast as unknown as { side: 1 | -1; shoreX(z: number): number } | null | undefined;
    const water = r.waterLevel;
    const tries = 14;
    let towns = 0;
    let quays = 0;
    // Pigeons about the town, at a few spots in a stretch; gulls on the quay of Docklands.
    for (let n = 0; n < tries && towns < (lowGfx() ? 2 : 3) + 2 && out.length < 5; n++) {
      const i = Math.floor(a + 10 + rng() * (e - a - 20));
      const bi = this.biomeAt(i);
      const dd = dens(i).d;
      const side = rng() < 0.5 ? -1 : 1;
      const inHall = r.yards?.halls.find((h) => i >= h.a + 4 && i <= h.b - 4);
      if (coast && bi.id === 'docks' && dd >= 0.2 && quays < 2 && rng() < 0.7) {
        const gap = (coast.shoreX(r.zs[i]) - r.xs[i]) * coast.side;
        if (gap > 16 && gap < 260) {
          const z = r.zs[i] + (rng() - 0.5) * 40;
          const x = coast.shoreX(z) - coast.side * (1.1 + rng() * 1.2);
          const y = Math.max(r.heightAt(x, z), (water ?? -Infinity) + 1.4) + 0.02;
          out.push(this.flock(x, y, z, 0, 0, false, 1, 2 + Math.floor(rng() * 4), rng));
          quays++;
          continue;
        }
      }
      if ((inHall || dd >= 0.35) && towns < (lowGfx() ? 2 : 3)) {
        const off = half(i) + (inHall ? 1.8 + rng() * 1.2 : 2 + rng() * 4);
        const x = r.xs[i] - r.dzs[i] * side * off;
        const z = r.zs[i] + r.dxs[i] * side * off;
        if (r.distanceToRoad(x, z) < half(i) + 0.8) continue;
        if (!inHall && water !== null && r.heightAt(x, z) < water + 0.5) continue;
        out.push(this.flock(x, inHall ? r.ys[i] + 0.02 : r.heightAt(x, z) + 0.02, z, r.dxs[i], r.dzs[i], !!inHall, 0, 3 + Math.floor(rng() * 5), rng));
        towns++;
      }
    }
    void towns;
    return out;
  }

  private flock(x: number, y: number, z: number, dx: number, dz: number, hall: boolean, kind: 0 | 1, n: number, rng: () => number): Flock {
    const birds: Bird[] = [];
    const tints = kind ? [0xf2f2f4, 0xe6e8ec] : [0x8d909a, 0x6e707a, 0xa6a6ae, 0x7a7d86];
    for (let j = 0; j < n; j++) {
      const bx = x + (rng() - 0.5) * 2.6;
      const bz = z + (rng() - 0.5) * 2.6;
      birds.push({ x: bx, y, z: bz, y0: y, kind, state: 0, yaw: rng() * Math.PI * 2, t: 0, speed: 0, turn: 0, scale: kind ? 0.62 + rng() * 0.1 : 0.34 + rng() * 0.05, phase: rng() * 6.28, tint: tints[Math.floor(rng() * tints.length)], hall });
    }
    return { x, z, dx, dz, hall, fired: false, birds };
  }

  private stepBirds(dt: number, car: THREE.Vector3, cam: THREE.Vector3): void {
    const trig = TRIGGER + Math.min(14, this.speed * 0.45);
    let n = 0;
    const m = new THREE.Matrix4();
    const mb = new THREE.Matrix4();
    const mw = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler(0, 0, 0, 'YXZ');
    const p = new THREE.Vector3();
    const one = new THREE.Vector3();
    const c = new THREE.Color();
    for (const flocks of this.flocks.values())
      for (const f of flocks) {
        if (!f.fired && (f.x - car.x) ** 2 + (f.z - car.z) ** 2 < trig * trig) {
          f.fired = true;
          // Away from the car; a hall flock flies out along the road, away from it.
          const away = Math.atan2(f.x - car.x, f.z - car.z);
          const along = f.hall ? (f.dx * (f.x - car.x) + f.dz * (f.z - car.z) >= 0 ? Math.atan2(f.dx, f.dz) : Math.atan2(-f.dx, -f.dz)) : away;
          for (const bd of f.birds) {
            bd.state = 1;
            bd.t = -Math.random() * 0.35;
            bd.yaw = along + (Math.random() - 0.5) * 1.1;
            bd.turn = bd.kind ? (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.25) : (Math.random() - 0.5) * 0.5;
          }
        }
        for (const bd of f.birds) {
          if (bd.state === 1) {
            bd.t += dt;
            if (bd.t > 16) {
              bd.state = 0;
              bd.scale = 0;
              continue;
            }
            if (bd.t > 0) {
              bd.speed = Math.min(bd.kind ? 7 : 9.5, bd.speed + dt * 14);
              bd.yaw += bd.turn * dt * (bd.kind ? 1 : 0.4);
              bd.x += Math.sin(bd.yaw) * bd.speed * dt;
              bd.z += Math.cos(bd.yaw) * bd.speed * dt;
              const climb = Math.max(0.25, 3.4 * (1 - bd.t / 3.5));
              bd.y += climb * dt;
              // Under a hall's roof until it is out of the doors.
              if (bd.hall && bd.t < 3) bd.y = Math.min(bd.y, bd.y0 + HALL_ROOF - 2.2);
            }
          }
          if (bd.scale <= 0 || n >= BIRDS) continue;
          // Far off a bird is a speck or two of the picture: it shrinks away before it gets there.
          const far = Math.hypot(bd.x - cam.x, bd.y - cam.y, bd.z - cam.z);
          const near = 1 - smoothstep(bd.kind ? 75 : 45, bd.kind ? 110 : 65, far);
          if (near < 0.05) continue;
          const flying = bd.state === 1 && bd.t > 0;
          const climbing = flying ? Math.min(0.5, Math.max(0, 1 - bd.t / 3.5) * 0.5) : 0;
          e.set(bd.yaw, -climbing, flying ? Math.sin(bd.t * 3 + bd.phase) * 0.12 + bd.turn * 0.3 : 0);
          q.setFromEuler(e);
          p.set(bd.x, bd.y + (flying ? 0 : 0), bd.z);
          one.setScalar(bd.scale * near);
          mb.compose(p, q, one);
          this.body.setMatrixAt(n, mb);
          // Wings: beating while it climbs, gliding now and then; folded while it sits.
          let flap: number;
          let span: number;
          if (!flying) {
            flap = -1.15;
            span = 0.55;
          } else {
            const beat = bd.kind ? Math.sin(bd.t * 7 + bd.phase) : Math.sin(bd.t * 22 + bd.phase);
            const glide = bd.kind && bd.t > 3 && Math.sin(bd.t * 0.8 + bd.phase * 3) > 0.1;
            flap = glide ? 0.12 : beat * 0.75;
            span = 1;
          }
          mw.makeRotationZ(flap);
          m.copy(mb).multiply(mw).multiply(mw.makeScale(span, span, span));
          this.wingR.setMatrixAt(n, m);
          mw.makeRotationZ(-flap);
          m.copy(mb).multiply(mw).multiply(mw.makeScale(span, span, span));
          this.wingL.setMatrixAt(n, m);
          c.setHex(bd.tint);
          this.body.setColorAt(n, c);
          this.wingL.setColorAt(n, c);
          this.wingR.setColorAt(n, c);
          n++;
        }
      }
    for (const mesh of [this.body, this.wingL, this.wingR]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  // ---------------------------------------------------------------- sparks

  private ensureSparks(): void {
    if (this.sparks) return;
    const N = 160;
    const seeds = new Float32Array(N * 4);
    const pos = new Float32Array(N * 3);
    const rng = stream(this.seed >>> 0, SPARK_SALT);
    for (let k = 0; k < N; k++) {
      seeds[k * 4] = k % 2; // which source
      seeds[k * 4 + 1] = rng();
      seeds[k * 4 + 2] = rng();
      seeds[k * 4 + 3] = rng();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    this.sparkMat = new THREE.ShaderMaterial({
      uniforms: { uTime: retroUniforms.uTime, uSrc: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] }, uDir: { value: [new THREE.Vector2(0, 1), new THREE.Vector2(0, 1)] }, uScale: { value: 320 } },
      vertexShader: /* glsl */ `
        uniform float uTime, uScale;
        uniform vec4 uSrc[2];
        uniform vec2 uDir[2];
        attribute vec4 aSeed;
        varying float vHeat;
        void main() {
          int s = int(aSeed.x + 0.5);
          vec4 src = s == 0 ? uSrc[0] : uSrc[1];
          vec2 dir = s == 0 ? uDir[0] : uDir[1];
          float period = 0.9 + aSeed.y * 0.7;
          float u = mod(uTime + aSeed.z * period + float(s) * 0.37, period);
          // A burst, then a pause.
          float age = u;
          float live = step(age, 0.62) * src.w;
          float a = aSeed.z * 6.2832 + aSeed.y * 40.0;
          float sp = 1.4 + aSeed.w * 4.2;
          vec3 v = vec3(cos(a) * sp * 0.7 + dir.x * 2.2, 1.6 + aSeed.y * 3.2, sin(a) * sp * 0.7 + dir.y * 2.2);
          vec3 p = src.xyz + v * age + vec3(0.0, -4.9 * age * age, 0.0);
          float floorY = src.y - 1.0;
          if (p.y < floorY) p.y = floorY + (floorY - p.y) * 0.3;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = max(-mv.z, 0.5);
          gl_PointSize = clamp(uScale * 0.02 / d * 10.0, 2.2, 8.0) * live;
          vHeat = 1.0 - age / 0.62;
          if (live < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vHeat;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          if (dot(q, q) > 0.25) discard;
          vec3 hot = mix(vec3(1.0, 0.35, 0.05), vec3(1.0, 0.92, 0.55), clamp(vHeat * 1.3, 0.0, 1.0));
          gl_FragColor = vec4(hot * (0.8 + vHeat), clamp(vHeat * 1.6, 0.0, 1.0));
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparks = new THREE.Points(geo, this.sparkMat);
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 3;
    this.root.add(this.sparks);
    const gb = new GB();
    gb.at(0, 0, 0, 0);
    gb.box(0, 0.45, 0, 1.5, 0.9, 0.8, 0x3a3e44);
    gb.box(0, 1.1, -0.1, 0.9, 0.5, 0.6, 0x555a62);
    gb.box(0.15, 1.0, 0.45, 0.3, 0.3, 0.3, 0xe08a30);
    gb.box(-0.5, 1.45, -0.1, 0.12, 0.6, 0.12, 0x2a2c30);
    this.machineGeo = gb.geometry();
    for (let k = 0; k < 2; k++) {
      const mesh = new THREE.Mesh(this.machineGeo!, this.mat);
      mesh.visible = false;
      this.machines.push(mesh);
      this.root.add(mesh);
    }
  }

  /** The two nearest steelworks halls with a machine running in them. */
  private stepSparks(dt: number, i: number, cam: THREE.Vector3): void {
    const yards = this.road.yards;
    if (!yards?.halls.length) {
      this.hideSparks();
      return;
    }
    this.sparkScan -= dt;
    if (this.sparkScan <= 0) {
      this.sparkScan = 0.8;
      this.srcs.length = 0;
      const r = this.road;
      const cand: { d: number; x: number; y: number; z: number; rot: number }[] = [];
      for (const h of yards.halls) {
        const mid = (h.a + h.b) >> 1;
        if (Math.abs(mid - i) > 260) continue;
        const f = r.fullnessAt ? r.fullnessAt(mid) : (r.fullness ?? null);
        const kind = f ? districtAt(f, mid)?.kind : null;
        const rng = stream(((h.a * 977) ^ this.seed) >>> 0, SPARK_SALT);
        const roll = rng();
        if (!(kind === 'steelworks' || (kind === 'scrapyard' && roll < 0.5))) continue;
        const side = rng() < 0.5 ? -1 : 1;
        const half = r.halfAt ? r.halfAt(mid) : 4.2;
        const off = half + 1.6;
        const x = r.xs[mid] - r.dzs[mid] * side * off;
        const z = r.zs[mid] + r.dxs[mid] * side * off;
        cand.push({ d: (x - cam.x) ** 2 + (z - cam.z) ** 2, x, y: r.ys[mid], z, rot: Math.atan2(r.dxs[mid], r.dzs[mid]) });
      }
      cand.sort((p, q) => p.d - q.d);
      for (const c of cand.slice(0, 2)) if (c.d < 220 * 220) this.srcs.push(c);
    }
    if (!this.srcs.length) {
      this.hideSparks();
      return;
    }
    this.ensureSparks();
    const u = this.sparkMat!.uniforms;
    for (let k = 0; k < 2; k++) {
      const s = this.srcs[k];
      (u.uSrc.value[k] as THREE.Vector4).set(s ? s.x : 0, s ? s.y + 1.2 : 0, s ? s.z : 0, s ? 1 : 0);
      this.machines[k].visible = !!s;
      if (s) {
        this.machines[k].position.set(s.x, s.y, s.z);
        this.machines[k].rotation.y = s.rot;
      }
    }
    this.sparks!.visible = true;
    u.uScale.value = settings.graphics === 'ultra' ? 240 : 320;
  }

  private hideSparks(): void {
    if (this.sparks) this.sparks.visible = false;
    for (const m of this.machines) m.visible = false;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== this.bodyGeo && !this.wingGeos.includes(m.geometry)) m.geometry.dispose();
    });
    this.bodyGeo.dispose();
    for (const g of this.wingGeos) g.dispose();
    this.mat.dispose();
    this.sparkMat?.dispose();
    this.machineGeo?.dispose();
    void HALL_WALL;
  }
}
