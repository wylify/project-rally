// Cacti that fall over: the car (trail buggy or rally) knocks a cactus down
// instead of stopping dead against it (playtest: "cacti should be knocked over when user
// runs into it and car loses some speed and can be damaged").
//
//  - TrailTrack, EndlessTrack and stageMesh flag every cactus obstacle `knock`,
//    so the car's own obstacle test leaves it alone; the views hand each cactus
//    card to knock.ts, which tests the car against it and hides the standing instance (zero matrix);
//  - the hit (this file, knock.ts's `breaks` hook): the car loses 4-10% of its
//    speed (about what a big bush costs), takes a knock on the nose (a small
//    dent at 50 km/h, a real one from 90) and the off-road sound plays the
//    crash through it, with the crack of the trunk;
//  - the fall: a copy of the card whips over from its base, away from the car,
//    bounces, settles and lies there until a restart. Copies are drawn by one small
//    pooled InstancedMesh per card material (no draw call while none is down).
//

import * as THREE from 'three';
import { registerKnockKind } from '../knock';
import type { Part } from '../knock';
import type { Vehicle } from '../vehicle';
import { cactusKnock } from '../sound/offroad';
import { crossCard } from '../stageMesh';

/** Fallen cacti drawn at most per card material (the oldest stands up again). */
const POOL = 16;
/** Card height of a cactus at scale 1 (TREE_DIM), and where its mass sits. */
const HEIGHT = 5.4;
/** Speed share lost: least for a small cactus hit slowly, most for a big one hit
 *  fast. In line with pushing through a big bush (playtest: 15-30% was too much). */
const LOSS_MIN = 0.03;
const LOSS_SIZE = 0.02;
const LOSS_FAST = 0.05;
/** The fall: how much quicker than a free-falling pole (playtest: too slow), the
 *  share of its swing each bounce keeps, and the swing too slow to bounce (rad/s). */
const FALL_GRAVITY = 2.2;
const BOUNCE = 0.26;
const SETTLE = 0.8;
/** Closing speed of the knock on the nose, per m/s of car speed (damage.ts, 'post'). */
const DENT = 0.42;

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const m4 = new THREE.Matrix4();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const va = new THREE.Vector3();
const vs = new THREE.Vector3();
const axis = new THREE.Vector3();
const col = new THREE.Color();

/** What one cactus hit did (benches read it). */
export interface CactusHit {
  before: number;
  after: number;
  scale: number;
}

/** Speed share a cactus of scale `s` takes from a car at `sp` m/s. */
export function cactusLoss(s: number, sp: number): number {
  return LOSS_MIN + LOSS_SIZE * clamp01((s - 0.7) / 0.7) + LOSS_FAST * clamp01((sp - 8) / 17);
}

interface Pool {
  mesh: THREE.InstancedMesh;
  card: THREE.InstancedBufferAttribute;
  dim: THREE.InstancedBufferAttribute;
  next: number;
}

interface Fall {
  pool: Pool;
  index: number;
  base: THREE.Vector3;
  /** Unit direction it falls (flat). */
  dx: number;
  dz: number;
  rot: number;
  s: number;
  theta: number;
  omega: number;
  /** Lying angle (the ground under its top may be higher or lower). */
  rest: number;
  slide: number;
  moving: boolean;
}

export class CactusFalls {
  private root: THREE.Object3D | null = null;
  private ground: ((x: number, z: number) => number) | null = null;
  private pools = new Map<THREE.Material, Pool>();
  private falls: Fall[] = [];
  /** Where cacti are down, so a rebuilt tile keeps them down. */
  private down = new Set<string>();
  private last = -1;
  /** The last hit (benches). */
  lastHit: CactusHit | null = null;

  attach(root: THREE.Object3D, ground: (x: number, z: number) => number): void {
    this.detach();
    this.root = root;
    this.ground = ground;
  }

  detach(): void {
    for (const p of this.pools.values()) {
      p.mesh.removeFromParent();
      p.mesh.geometry.dispose();
    }
    this.pools.clear();
    this.falls.length = 0;
    this.down.clear();
    this.root = null;
    this.ground = null;
  }

  /** A restart: every cactus stands again. */
  clear(): void {
    for (const p of this.pools.values()) {
      for (let i = 0; i < POOL; i++) p.mesh.setMatrixAt(i, ZERO);
      p.mesh.instanceMatrix.needsUpdate = true;
      p.mesh.visible = false;
      p.next = 0;
    }
    this.falls.length = 0;
    this.down.clear();
    this.lastHit = null;
  }

  /** Tree cards were drawn under `group`: their cacti become knockable
   *  (those already knocked down stay down). */
  register(group: THREE.Object3D, all: { x: number; y: number; z: number; rot: number; s: number; sp?: string }[], meshes: THREE.InstancedMesh[], add: (owner: THREE.Object3D, at: { x: number; y: number; z: number; rot: number; s: number }, parts: Part[]) => void): void {
    for (const mesh of meshes) {
      const g = mesh.userData.cards as number[] | undefined;
      if (!g) continue;
      let hid = false;
      g.forEach((li, i) => {
        const it = all[li];
        if (it.sp !== 'cactus') return;
        if (this.down.has(key(it.x, it.z))) {
          mesh.setMatrixAt(i, ZERO);
          hid = true;
        } else add(group, { x: it.x, y: it.y, z: it.z, rot: it.rot, s: it.s }, [{ mesh, index: i }]);
      });
      if (hid) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** knock.ts: the car hit the cactus standing at `at`. */
  hit(at: { x: number; y: number; z: number; rot: number; s: number; parts: Part[] }, car: Vehicle): void {
    const sp = Math.hypot(car.v.x, car.v.z);
    // The car: speed lost, a knock on the nose, the sound.
    const loss = cactusLoss(at.s, sp);
    car.v.x -= car.v.x * loss;
    car.v.z -= car.v.z * loss;
    this.lastHit = { before: sp, after: sp * (1 - loss), scale: at.s };
    if (sp > 3 && car.hits.length < 32) {
      const inv = qa.copy(car.q).invert();
      const rel = va.set(at.x - car.p.x, 0, at.z - car.p.z).applyQuaternion(inv);
      const { halfW, halfL } = car.geometry;
      // On the nose where it was struck (a cactus is met head on, almost always).
      const x = Math.max(-halfW, Math.min(halfW, rel.x));
      car.hits.push({ x, y: 0.1, z: Math.max(halfL, 1.2), nx: 0, ny: 0, nz: -1, speed: sp * DENT * (0.8 + 0.25 * at.s), kind: 'post' });
    }
    cactusKnock(clamp01(sp / 25) * clamp01(0.5 + 0.4 * at.s));
    this.down.add(key(at.x, at.z));
    // The fall: away from the car, from its base.
    const part = at.parts[0];
    if (!part || !this.root || !this.ground) return;
    const d = sp > 0.5 ? 1 / sp : 0;
    this.fall(at, part.mesh as THREE.InstancedMesh, part.index, sp > 0.5 ? car.v.x * d : 0, sp > 0.5 ? car.v.z * d : 1, sp);
  }

  private fall(at: { x: number; y: number; z: number; rot: number; s: number }, src: THREE.InstancedMesh, si: number, dx: number, dz: number, sp: number): void {
    const pool = this.poolFor(src);
    const i = pool.next;
    pool.next = (pool.next + 1) % POOL;
    const old = this.falls.findIndex((f) => f.pool === pool && f.index === i);
    if (old >= 0) this.falls.splice(old, 1);
    const sc = src.geometry.getAttribute('aCard') as THREE.InstancedBufferAttribute;
    const sd = src.geometry.getAttribute('aDim') as THREE.InstancedBufferAttribute;
    pool.card.setXYZW(i, sc.getX(si), sc.getY(si), sc.getZ(si), sc.getW(si));
    pool.dim.setXYZ(i, sd.getX(si), sd.getY(si), 0);
    pool.card.needsUpdate = true;
    pool.dim.needsUpdate = true;
    if (src.instanceColor) pool.mesh.setColorAt(i, col.fromBufferAttribute(src.instanceColor, si));
    else pool.mesh.setColorAt(i, col.setScalar(1));
    pool.mesh.instanceColor!.needsUpdate = true;
    // It lies along the ground: higher ground under its top stops it sooner.
    const L = HEIGHT * at.s * 0.85;
    const g0 = this.ground!(at.x, at.z);
    const g1 = this.ground!(at.x + dx * L, at.z + dz * L);
    const rest = Math.PI / 2 - Math.atan2(g1 - g0, L) - 0.05;
    this.falls.push({
      pool,
      index: i,
      base: new THREE.Vector3(at.x, at.y, at.z),
      dx,
      dz,
      rot: at.rot,
      s: at.s,
      theta: 0.02,
      // Struck low, it starts to tip at once; a fast car topples it quicker.
      omega: Math.min(4.5, 2 + sp * 0.11),
      rest: Math.max(0.6, Math.min(1.9, rest)),
      slide: Math.min(4, sp * 0.15),
      moving: true,
    });
    pool.mesh.visible = true;
    this.pose(this.falls[this.falls.length - 1]);
  }

  private poolFor(src: THREE.InstancedMesh): Pool {
    const mat = src.material as THREE.Material;
    let p = this.pools.get(mat);
    if (p) return p;
    // The same three-plane card, with room for POOL fallen ones.
    const geo = crossCard(1, 1, 3);
    const card = new THREE.InstancedBufferAttribute(new Float32Array(POOL * 4), 4);
    const dim = new THREE.InstancedBufferAttribute(new Float32Array(POOL * 3), 3);
    card.setUsage(THREE.DynamicDrawUsage);
    dim.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCard', card);
    geo.setAttribute('aDim', dim);
    const mesh = new THREE.InstancedMesh(geo, mat, POOL);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    for (let i = 0; i < POOL; i++) {
      mesh.setMatrixAt(i, ZERO);
      mesh.setColorAt(i, col.setScalar(1));
    }
    mesh.visible = false;
    this.root!.add(mesh);
    p = { mesh, card, dim, next: 0 };
    this.pools.set(mat, p);
    return p;
  }

  /** Once a frame. Clock-driven, so it needs no time step from the caller. */
  update(): void {
    const now = performance.now() / 1000;
    const dt = this.last < 0 ? 0 : Math.min(0.05, now - this.last);
    this.last = now;
    if (!(dt > 0)) return;
    for (const f of this.falls) {
      if (!f.moving) continue;
      // A pole falling from its base: angular acceleration (3g / 2L) sin(theta).
      const L = HEIGHT * f.s * 0.85;
      f.omega += ((FALL_GRAVITY * 1.5 * 9.81) / L) * Math.sin(f.theta) * dt;
      f.theta += f.omega * dt;
      if (f.slide > 0) {
        f.base.x += f.dx * f.slide * dt;
        f.base.z += f.dz * f.slide * dt;
        f.slide = Math.max(0, f.slide - 8 * dt);
        f.base.y = this.ground ? this.ground(f.base.x, f.base.z) - 0.1 : f.base.y;
      }
      if (f.theta >= f.rest) {
        f.theta = f.rest;
        // A bounce off the ground, a smaller one, then it lies still.
        if (f.omega > SETTLE) f.omega *= -BOUNCE;
        else {
          f.omega = 0;
          f.moving = false;
        }
      }
      this.pose(f);
    }
  }

  private pose(f: Fall): void {
    axis.set(f.dz, 0, -f.dx); // up x (dx, 0, dz): tips the top towards (dx, dz)
    qa.setFromAxisAngle(axis, f.theta);
    qb.setFromAxisAngle(UP, f.rot);
    qa.multiply(qb);
    f.pool.mesh.setMatrixAt(f.index, m4.compose(f.base, qa, vs.setScalar(f.s)));
    f.pool.mesh.instanceMatrix.needsUpdate = true;
  }
}

const key = (x: number, z: number) => `${Math.round(x * 10)},${Math.round(z * 10)}`;

/** The run's fallen cacti (TrailView attaches them to its world). */
export const cacti = new CactusFalls();

// r and h per unit of scale (the obstacle's r is 0.35 * scale). No mass of its
// own for knock.ts to take speed with: the hit above does that, and no crash
// sound (impact under 2): the off-road sound has a cactus of its own.
registerKnockKind('cactus', { r: 0.35, h: 4.6, mass: 0, fling: 0, impact: 0, breaks: (at, car) => cacti.hit(at, car), reset: () => cacti.clear() });
