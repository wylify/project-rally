// Things that move beside the road: gulls over the shore, flocks of sheep that
// trot out of the way, and a television helicopter following the car. Purely
// for looks (nothing collides), for stages and endless alike.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { mulberry32 } from './noise';
import { retroMaterial } from './retro';
import type { Track } from './stage';
import { GB } from './structures';

const GRAZING = new Set(['farmland', 'moor', 'alpine', 'lakes', 'coast']);
/** A flock may stand every so many metres of road. */
const FLOCK_EVERY = 420;

interface Sheep {
  mesh: THREE.Mesh;
  heading: number;
  speed: number;
  phase: number;
}

function sheepGeometry(dark: boolean): THREE.BufferGeometry {
  const gb = new GB();
  const wool = dark ? 0x6a6058 : 0xe6e2d8;
  gb.at(0, 0, 0, 0);
  gb.box(0, 0.62, 0, 0.62, 0.55, 1.0, wool);
  gb.box(0, 0.86, 0.6, 0.3, 0.32, 0.36, 0x2a2624);
  for (const x of [-0.2, 0.2]) for (const z of [-0.34, 0.34]) gb.box(x, 0.18, z, 0.11, 0.36, 0.11, 0x2a2624);
  return gb.geometry()!;
}

export class Life {
  readonly root = new THREE.Group();
  private mat = retroMaterial({ side: THREE.DoubleSide });
  private sheepGeos = [sheepGeometry(false), sheepGeometry(true)];
  private flocks = new Map<number, Sheep[]>();
  private gulls: { body: THREE.Group; wings: THREE.Mesh[]; r: number; a: number; w: number; h: number; dz: number; phase: number }[] = [];
  private wingGeo: THREE.BufferGeometry | null = null;
  private heli: THREE.Group | null = null;
  private rotors: THREE.Mesh[] = [];
  private heliPos = new THREE.Vector3();
  private t = 0;
  private gullCentre = { z: 0, x: 0 };

  constructor(
    private track: Track,
    private b: Biome,
    private seed: number,
  ) {
    if (track.coast && !b.night) this.makeGulls();
    if (!b.night && !b.precip && b.fogFar > 700) this.makeHelicopter();
  }

  private makeGulls(): void {
    const wing = new THREE.BufferGeometry();
    // One wing, hinged on the body: flapped by turning it.
    wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.18, 0.95, 0, -0.12, 0, 0, -0.16], 3));
    wing.setAttribute('color', new THREE.Float32BufferAttribute([0.92, 0.93, 0.95, 0.55, 0.57, 0.62, 0.92, 0.93, 0.95], 3));
    wing.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(6), 2));
    wing.computeVertexNormals();
    this.wingGeo = wing;
    const rng = mulberry32(this.seed + 41);
    for (let k = 0; k < 16; k++) {
      const body = new THREE.Group();
      const wings = [new THREE.Mesh(wing, this.mat), new THREE.Mesh(wing, this.mat)];
      wings[1].scale.x = -1;
      body.add(...wings);
      body.scale.setScalar(0.8 + rng() * 0.5);
      this.root.add(body);
      this.gulls.push({ body, wings, r: 6 + rng() * 22, a: rng() * 6.28, w: (0.25 + rng() * 0.35) * (rng() < 0.5 ? -1 : 1), h: 7 + rng() * 16, dz: (k % 3) * 90 - 60 + rng() * 40, phase: rng() * 6.28 });
    }
  }

  private makeHelicopter(): void {
    const g = new THREE.Group();
    const gb = new GB();
    gb.at(0, 0, 0, 0);
    gb.box(0, 0, 0.2, 1.6, 1.4, 2.6, 0xd83a2a, 0xf0efe8);
    gb.box(0, 0.05, 1.7, 1.3, 0.9, 0.6, 0x24344a);
    gb.box(0, 0.25, -2.6, 0.35, 0.4, 3.2, 0xd83a2a);
    gb.box(0, 0.8, -4.1, 0.12, 1.2, 0.6, 0xf0efe8);
    gb.box(0, 0.95, 0.2, 0.2, 0.5, 0.2, 0x2a2a2e);
    for (const x of [-0.8, 0.8]) {
      gb.box(x, -1.15, 0.3, 0.12, 0.12, 2.8, 0x2a2a2e);
      gb.box(x * 0.85, -0.9, 0.3, 0.08, 0.5, 0.08, 0x2a2a2e);
    }
    g.add(new THREE.Mesh(gb.geometry()!, this.mat));
    const blades = new GB();
    blades.at(0, 0, 0, 0);
    blades.box(0, 0, 0, 7.6, 0.04, 0.24, 0x30303a);
    blades.box(0, 0, 0, 0.24, 0.04, 7.6, 0x30303a);
    const main = new THREE.Mesh(blades.geometry()!, this.mat);
    main.position.set(0, 1.25, 0.2);
    const tail = new THREE.Mesh(blades.geometry()!, this.mat);
    tail.position.set(0.25, 0.4, -4.1);
    tail.rotation.z = Math.PI / 2;
    tail.scale.setScalar(0.17);
    g.add(main, tail);
    this.rotors = [main, tail];
    this.heli = g;
    this.heliPos.set(NaN, 0, 0);
    this.root.add(g);
  }

  /** Builds flocks near the car and drops those left behind. */
  private manageFlocks(index: number): void {
    if (!GRAZING.has(this.b.id) || this.b.night) return;
    const tr = this.track;
    const mid = Math.floor(index / FLOCK_EVERY);
    for (const [k, flock] of this.flocks)
      if (Math.abs(k - mid) > 2) {
        for (const s of flock) this.root.remove(s.mesh);
        this.flocks.delete(k);
      }
    for (let k = mid - 1; k <= mid + 2; k++) {
      if (k < 0 || this.flocks.has(k)) continue;
      const rng = mulberry32(this.seed * 5 + k * 977);
      const flock: Sheep[] = [];
      this.flocks.set(k, flock);
      const i = Math.floor(k * FLOCK_EVERY + rng() * FLOCK_EVERY);
      if (rng() > 0.55 || i < 120 || i >= tr.length - 60) continue;
      const side = rng() < 0.5 ? -1 : 1;
      const off = 14 + rng() * 18;
      const cx = tr.xs[i] - tr.dzs[i] * side * off;
      const cz = tr.zs[i] + tr.dxs[i] * side * off;
      for (let n = 4 + Math.floor(rng() * 7); n > 0; n--) {
        const x = cx + (rng() - 0.5) * 14;
        const z = cz + (rng() - 0.5) * 14;
        if (tr.distanceToRoad(x, z) < 9 || !this.standable(x, z)) continue;
        const mesh = new THREE.Mesh(this.sheepGeos[rng() < 0.08 ? 1 : 0], this.mat);
        mesh.position.set(x, tr.heightAt(x, z), z);
        mesh.scale.setScalar(0.85 + rng() * 0.3);
        const heading = rng() * 6.28;
        mesh.rotation.y = heading;
        this.root.add(mesh);
        flock.push({ mesh, heading, speed: 0, phase: rng() * 6.28 });
      }
    }
  }

  private standable(x: number, z: number): boolean {
    const tr = this.track;
    const y = tr.heightAt(x, z);
    if (tr.waterLevel !== null && y < tr.waterLevel + 0.6) return false;
    return Math.abs(tr.heightAt(x + 2, z) - y) < 1.4 && Math.abs(tr.heightAt(x, z + 2) - y) < 1.4;
  }

  update(dt: number, index: number, car: THREE.Vector3, camera: THREE.Vector3): void {
    const tr = this.track;
    this.t += dt;
    this.manageFlocks(index);
    for (const flock of this.flocks.values())
      for (const s of flock) {
        const p = s.mesh.position;
        const dx = p.x - car.x;
        const dz = p.z - car.z;
        const d = Math.hypot(dx, dz);
        if (d < 18) {
          // Startled: trot directly away.
          s.heading = Math.atan2(dx, dz) + Math.sin(this.t + s.phase) * 0.4;
          s.speed = 5;
        } else s.speed = Math.max(0, s.speed - dt * 4);
        if (s.speed > 0) {
          const nx = p.x + Math.sin(s.heading) * s.speed * dt;
          const nz = p.z + Math.cos(s.heading) * s.speed * dt;
          if (tr.distanceToRoad(nx, nz) > 6 && this.standable(nx, nz)) p.set(nx, tr.heightAt(nx, nz) + Math.abs(Math.sin(this.t * 11 + s.phase)) * 0.09, nz);
          s.mesh.rotation.y = s.heading;
        }
        // Grazing: the odd nod.
        s.mesh.rotation.x = s.speed > 0 ? 0 : Math.max(0, Math.sin(this.t * 0.7 + s.phase * 3)) * 0.16;
      }

    const coast = tr.coast;
    if (coast && this.gulls.length) {
      // The flock keeps to the shore abreast of the camera, catching up when left behind.
      if (Math.abs(this.gullCentre.z - camera.z) > 260 || this.gullCentre.x === 0) {
        this.gullCentre.z = camera.z;
        this.gullCentre.x = coast.shoreX(camera.z);
      }
      for (const g of this.gulls) {
        g.a += g.w * dt;
        const z = this.gullCentre.z + g.dz + Math.sin(g.a) * g.r;
        g.body.position.set(coast.shoreX(this.gullCentre.z + g.dz) + Math.cos(g.a) * g.r, g.h + Math.sin(this.t * 0.6 + g.phase) * 1.5, z);
        g.body.rotation.y = -g.a + (g.w > 0 ? 0 : Math.PI);
        // Flap in bursts, glide in between.
        const flap = Math.sin(this.t * 0.9 + g.phase) > 0.2 ? Math.sin(this.t * 9 + g.phase) * 0.55 : 0.12;
        g.wings[0].rotation.z = flap;
        g.wings[1].rotation.z = -flap;
      }
    }

    if (this.heli) {
      const a = this.t * 0.11;
      const tx = car.x + Math.cos(a) * 55;
      const tz = car.z + Math.sin(a) * 55;
      const ty = Math.max(car.y + 30, tr.heightAt(tx, tz) + 22);
      if (Number.isNaN(this.heliPos.x)) this.heliPos.set(tx, ty, tz);
      const k = 1 - Math.exp(-dt * 0.7);
      this.heliPos.x += (tx - this.heliPos.x) * k;
      this.heliPos.y += (ty - this.heliPos.y) * k;
      this.heliPos.z += (tz - this.heliPos.z) * k;
      this.heli.position.copy(this.heliPos);
      // Nose toward the car it is filming, tipped forward a little.
      this.heli.rotation.set(0.08, Math.atan2(car.x - this.heliPos.x, car.z - this.heliPos.z), 0, 'YXZ');
      this.rotors[0].rotation.y += dt * 31;
      this.rotors[1].rotation.x += dt * 43;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
    for (const g of this.sheepGeos) g.dispose();
    this.wingGeo?.dispose();
    this.mat.dispose();
  }
}
