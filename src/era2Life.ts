// Life in the era-2 landscapes (WP5): pigeons in towns and halls and gulls on
// the Docklands quay, sitting about until the car comes close and then lifting
// off; a freight train on a railway line some way off the road; and sparks from
// a machine that is still running in a steelworks hall at night. Cosmetic: none
// of it collides, and the train never comes near the road. Everything is a few
// instanced meshes or one Points object; every roll is a `stream` of its own
// (`SALT`), so older lands keep their draws. docs/biome-handover/wp5-life.md.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { densityAt, districtAt } from './districts';
import { clamp, stream } from './noise';
import { retroMaterial, retroUniforms } from './retro';
import { STRETCH } from './setpieces';
import type { SetRoad } from './setpieces';
import { settings } from './settings';
import { GB } from './structures';
import { HALL_ROOF, HALL_WALL } from './yards';

const SALT = 0x2c9f41d7;
const TRAIN_SALT = 0x61b8e3a5;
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

interface Rail {
  mesh: THREE.Mesh;
  w0: number;
  w1: number;
  side: number;
  off: number;
}

interface TrainRun {
  head: number;
  dir: 1 | -1;
  speed: number;
  t: number;
  units: number;
}

export class Era2Life {
  readonly root = new THREE.Group();
  private mat = retroMaterial({ side: THREE.DoubleSide });
  private bodyGeo: THREE.BufferGeometry;
  private wingGeo: THREE.BufferGeometry;
  private body: THREE.InstancedMesh;
  private wingL: THREE.InstancedMesh;
  private wingR: THREE.InstancedMesh;
  private flocks = new Map<number, Flock[]>();
  private t = 0;
  private last = new THREE.Vector3(NaN, 0, 0);
  private speed = 0;
  // Train.
  private rail: Rail | null = null;
  private trainWait = 14;
  private run: TrainRun | null = null;
  private loco: THREE.Mesh;
  private wagons: THREE.InstancedMesh;
  private trainRng: () => number;
  private railMat = retroMaterial({ side: THREE.DoubleSide });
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
    const gb = new GB();
    gb.at(0, 0, 0, 0);
    gb.box(0, 0.1, 0, 0.13, 0.12, 0.3, 0xffffff);
    gb.box(0, 0.17, 0.2, 0.08, 0.08, 0.1, 0xffffff);
    gb.box(0, 0.06, -0.24, 0.07, 0.03, 0.2, 0xdddddd);
    this.bodyGeo = gb.geometry()!;
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.18, 0.95, 0, -0.12, 0, 0, -0.16], 3));
    wing.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 0.5, 0.5, 0.55, 1, 1, 1], 3));
    wing.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(6), 2));
    wing.computeVertexNormals();
    this.wingGeo = wing;
    const mk = (geo: THREE.BufferGeometry) => {
      const m = new THREE.InstancedMesh(geo, this.mat, BIRDS);
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(m);
      return m;
    };
    this.body = mk(this.bodyGeo);
    this.wingL = mk(wing);
    this.wingR = mk(wing);
    this.trainRng = stream(seed >>> 0, TRAIN_SALT);
    this.loco = new THREE.Mesh(locoGeometry(), this.railMat);
    this.loco.visible = false;
    this.loco.frustumCulled = false;
    this.wagons = new THREE.InstancedMesh(wagonGeometry(), this.railMat, 16);
    this.wagons.count = 0;
    this.wagons.frustumCulled = false;
    this.root.add(this.loco, this.wagons);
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
    this.stepBirds(dt, car);
    if (b.family === 'industrial') {
      this.stepTrain(dt, i, b);
      if (b.night) this.stepSparks(dt, i, cam);
      else this.hideSparks();
    } else {
      this.hideTrain();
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

  private stepBirds(dt: number, car: THREE.Vector3): void {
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
          const flying = bd.state === 1 && bd.t > 0;
          const climbing = flying ? Math.min(0.5, Math.max(0, 1 - bd.t / 3.5) * 0.5) : 0;
          e.set(bd.yaw, -climbing, flying ? Math.sin(bd.t * 3 + bd.phase) * 0.12 + bd.turn * 0.3 : 0);
          q.setFromEuler(e);
          p.set(bd.x, bd.y + (flying ? 0 : 0), bd.z);
          one.setScalar(bd.scale);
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
          const s = bd.scale * span;
          mw.makeRotationZ(flap);
          m.copy(mb).multiply(mw).multiply(mw.makeScale(span, span, span));
          this.wingR.setMatrixAt(n, m);
          mw.makeRotationZ(-flap);
          m.copy(mb).multiply(mw).multiply(mw.makeScale(-span, span, span));
          this.wingL.setMatrixAt(n, m);
          void s;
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

  // ---------------------------------------------------------------- the railway

  /** A point of the line beside the road at fractional sample u. */
  private railAt(u: number, out: THREE.Vector3): void {
    const r = this.road;
    const R = this.rail!;
    const i = clamp(Math.floor(u), 0, r.length - 2);
    const f = clamp(u - i, 0, 1);
    const x0 = r.xs[i] - r.dzs[i] * R.side * R.off;
    const z0 = r.zs[i] + r.dxs[i] * R.side * R.off;
    const x1 = r.xs[i + 1] - r.dzs[i + 1] * R.side * R.off;
    const z1 = r.zs[i + 1] + r.dxs[i + 1] * R.side * R.off;
    const x = x0 + (x1 - x0) * f;
    const z = z0 + (z1 - z0) * f;
    const wl = r.waterLevel;
    out.set(x, Math.max(r.heightAt(x, z), wl === null ? -Infinity : wl + 0.5) + 0.14, z);
  }

  /** The track along road samples [w0, w1): ballast, two rails and sleepers, on whichever side and distance is smoothest. */
  private buildRail(w0: number): void {
    const r = this.road;
    const w1 = Math.min(r.length - 2, w0 + 800);
    const rng = stream(((this.seed ^ (w0 * 31)) >>> 0), TRAIN_SALT ^ 0x55);
    let best = { side: 1, off: 110, cost: Infinity };
    for (const side of [-1, 1])
      for (const off of [88, 104, 124, 150]) {
        let cost = rng() * 4;
        let prev = NaN;
        const wl = r.waterLevel;
        for (let i = w0; i < w1; i += 20) {
          const x = r.xs[i] - r.dzs[i] * side * off;
          const z = r.zs[i] + r.dxs[i] * side * off;
          const h = r.heightAt(x, z);
          if (!Number.isNaN(prev)) cost += Math.abs(h - prev);
          if (wl !== null && h < wl + 0.5) cost += 12;
          prev = h;
        }
        if (cost < best.cost) best = { side, off, cost };
      }
    this.rail?.mesh.removeFromParent();
    this.rail?.mesh.geometry.dispose();
    const gb = new GB();
    gb.at(0, 0, 0, 0);
    const v = new THREE.Vector3();
    const R = (this.rail = { mesh: null as unknown as THREE.Mesh, w0, w1, side: best.side, off: best.off });
    const P: THREE.Vector3[] = [];
    for (let u = w0; u <= w1; u += 2) {
      this.railAt(u, v);
      P.push(v.clone());
    }
    const hw = 1.7;
    for (let k = 0; k + 1 < P.length; k++) {
      const a = P[k];
      const b2 = P[k + 1];
      const tx = b2.x - a.x;
      const tz = b2.z - a.z;
      const l = Math.hypot(tx, tz) || 1;
      const nx = -tz / l;
      const nz = tx / l;
      const at = (p: THREE.Vector3, o: number, dy = 0): [number, number, number] => [p.x + nx * o, p.y + dy, p.z + nz * o];
      gb.quad(at(a, -hw, -0.08), at(b2, -hw, -0.08), at(b2, hw, -0.08), at(a, hw, -0.08), 0x6f675c);
      // A sleeper across every other segment; the rails along every one.
      if (k % 2 === 0) gb.quad(at(a, -1.1, 0.03), at(a, 1.1, 0.03), [a.x + tx * 0.25 + nx * 1.1, a.y + 0.03, a.z + tz * 0.25 + nz * 1.1], [a.x + tx * 0.25 - nx * 1.1, a.y + 0.03, a.z + tz * 0.25 - nz * 1.1], 0x3c3228);
      for (const o of [-0.72, 0.72]) gb.quad(at(a, o - 0.06, 0.1), at(b2, o - 0.06, 0.1), at(b2, o + 0.06, 0.1), at(a, o + 0.06, 0.1), 0x8a8e94);
    }
    const geo = gb.geometry();
    if (!geo) return;
    R.mesh = new THREE.Mesh(geo, this.railMat);
    R.mesh.frustumCulled = false;
    this.root.add(R.mesh);
  }

  private stepTrain(dt: number, i: number, b: Biome): void {
    void b;
    const r = this.road;
    // The line is rebuilt when the car leaves the stretch it was laid for.
    if (!this.rail || i < this.rail.w0 + 120 || i > this.rail.w1 - 260) {
      if (!this.run) this.buildRail(Math.max(0, Math.floor((i - 300) / 400) * 400));
      if (this.rail && (i < this.rail.w0 - 40 || i > this.rail.w1)) this.buildRail(Math.max(0, Math.floor((i - 300) / 400) * 400));
    }
    if (!this.run) {
      this.trainWait -= dt;
      if (this.trainWait > 0 || !this.rail?.mesh) return;
      const rng = this.trainRng;
      const dir: 1 | -1 = rng() < 0.5 ? 1 : -1;
      const head = clamp(i + (dir > 0 ? -170 : 330), this.rail.w0 + 20, this.rail.w1 - 20);
      this.run = { head, dir, speed: 13 + rng() * 6, t: 0, units: 9 + Math.floor(rng() * 7) };
      this.trainWait = 60 + rng() * 60;
    }
    const run = this.run;
    if (!run || !this.rail) return;
    run.t += dt;
    run.head += run.dir * run.speed * dt;
    const R = this.rail;
    const tail = run.head - run.dir * (run.units + 1) * 14.2;
    // Over once the whole train is past the end of the line, or far from the car.
    if ((run.dir > 0 && tail > R.w1 - 8) || (run.dir < 0 && tail < R.w0 + 8) || Math.abs(run.head - i) > 520 || run.t > 80) {
      this.hideTrain();
      this.run = null;
      return;
    }
    void r;
    const a = new THREE.Vector3();
    const c = new THREE.Vector3();
    const place = (u: number, len: number): { p: THREE.Vector3; yaw: number; pitch: number } => {
      this.railAt(u - run.dir * len * 0.5, a);
      this.railAt(u + run.dir * len * 0.5, c);
      const dx = c.x - a.x;
      const dz = c.z - a.z;
      return { p: a.clone().add(c).multiplyScalar(0.5), yaw: Math.atan2(dx, dz), pitch: -Math.atan2(c.y - a.y, Math.hypot(dx, dz)) };
    };
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler(0, 0, 0, 'YXZ');
    const one = new THREE.Vector3(1, 1, 1);
    const L = place(run.head - run.dir * 8, 15);
    e.set(L.pitch, L.yaw, 0);
    q.setFromEuler(e);
    this.loco.position.copy(L.p);
    this.loco.quaternion.copy(q);
    this.loco.visible = true;
    const cols = [0x7a3a2a, 0x3a5a46, 0x6a6a70, 0x8a6a2a, 0x2a4a6a, 0x5a2a2a];
    const col = new THREE.Color();
    for (let k = 0; k < run.units; k++) {
      const u = run.head - run.dir * (16.5 + k * 14.2 + 7);
      const W = place(u, 12.5);
      e.set(W.pitch, W.yaw, 0);
      q.setFromEuler(e);
      m.compose(W.p, q, one);
      this.wagons.setMatrixAt(k, m);
      this.wagons.setColorAt(k, col.setHex(cols[(k * 5 + Math.floor(R.w0 / 400)) % cols.length]));
    }
    this.wagons.count = run.units;
    this.wagons.instanceMatrix.needsUpdate = true;
    if (this.wagons.instanceColor) this.wagons.instanceColor.needsUpdate = true;
  }

  private hideTrain(): void {
    this.loco.visible = false;
    this.wagons.count = 0;
    if (this.run) this.run = null;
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
      if (m.geometry && m.geometry !== this.bodyGeo && m.geometry !== this.wingGeo) m.geometry.dispose();
    });
    this.bodyGeo.dispose();
    this.wingGeo.dispose();
    this.mat.dispose();
    this.railMat.dispose();
    this.sparkMat?.dispose();
    this.machineGeo?.dispose();
    void HALL_WALL;
  }
}

function locoGeometry(): THREE.BufferGeometry {
  const gb = new GB();
  gb.at(0, 0, 0, 0);
  gb.box(0, 0.55, 0, 3.0, 0.7, 15, 0x2a2c30);
  gb.box(0, 2.1, -1.5, 3.1, 2.4, 11, 0xc4582a);
  gb.box(0, 2.9, 4.4, 3.0, 3.4, 3.6, 0xc4582a);
  gb.box(0, 4.0, 4.4, 3.1, 0.25, 3.8, 0x2a2c30);
  gb.box(0, 2.9, 6.25, 2.2, 1.2, 0.1, 0x20262e);
  gb.box(0, 3.55, -6.2, 1.2, 0.7, 1.4, 0x2a2c30);
  return gb.geometry()!;
}

function wagonGeometry(): THREE.BufferGeometry {
  const gb = new GB();
  gb.at(0, 0, 0, 0);
  gb.box(0, 0.5, 0, 2.8, 0.5, 12.5, 0x2a2c30);
  gb.box(0, 2.1, 0, 3.0, 2.8, 12.2, 0xffffff);
  gb.box(0, 3.65, 0, 2.7, 0.3, 12.2, 0xb0b0b0);
  return gb.geometry()!;
}
