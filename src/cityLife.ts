// What moves in a megacity: Hong Kong's trams, and the coloured light of its
// streets, which climbs the hill with the car and goes out in the forest.

import * as THREE from 'three';
import { HK_GLOW } from './cityMesh';
import { Trams, tramNear } from './cityTram';
import { clamp, lerp, smoothstep } from './noise';
import { evening } from './onsenGlow';
import { cityNight, retroUniforms, streetGlow } from './retro';
import type { Stage } from './stage';

/** Haze over the streets of a hill city on a clear day (m). */
const STREET_SIGHT = 760;
/** ...and how far the ground itself can be seen between the houses. */
const STREET_REACH = 430;

export class CityLife {
  readonly root = new THREE.Group();
  private trams: Trams | null = null;
  private lit: number;
  /** How far one sees on the mountain, and how far that has opened (0..1). */
  private far: number;
  private open = -1;

  constructor(
    private stage: Stage,
    private scene: THREE.Object3D,
  ) {
    const plan = stage.city!;
    this.lit = evening(stage.biome);
    this.far = stage.biome.fogFar;
    if (plan.trams) {
      this.trams = new Trams(plan.trams, stage.spec.seed, this.lit > 0.3, Math.min(520, stage.biome.fogFar));
      this.root.add(this.trams.root);
    } else tramNear.on = false;
  }

  update(dt: number, i: number, car: { x: number; z: number }): void {
    this.trams?.update(dt, car);
    const plan = this.stage.city!;
    if (!plan.hill) return;
    this.sight(dt, i);
    this.hide(car);
    if (this.lit <= 0.3) return;
    // Among houses it lies on the street the car is in; out in the green it is the city's below.
    const high = plan.districts[clamp(i, 0, plan.districts.length - 1)] === 'upper';
    const to = high ? plan.y : this.stage.ys[clamp(i, 0, this.stage.length - 1)];
    const v = streetGlow.value;
    const k = Math.min(1, dt * 0.8);
    v.x += (HK_GLOW * (high ? 2 : 1) * this.lit * this.lit - v.x) * k;
    // (And its windows burn brighter against the dark.)
    cityNight.value.x += (this.lit * (high ? 1.5 : 1.25) - cityNight.value.x) * k;
    v.y += (to - v.y) * k;
  }

  /** Down in the streets, where houses close every view, the haze stands nearer, so that less has to be drawn. */
  private sight(dt: number, i: number): void {
    const to = smoothstep(26, 62, this.stage.ys[clamp(i, 0, this.stage.length - 1)] - this.stage.city!.y);
    const was = this.open;
    this.open = was < 0 ? to : was + clamp(to - was, -dt * 0.25, dt * 0.25);
    if (this.open === was) return;
    const b = this.stage.biome;
    const next = Math.min(this.far, lerp(STREET_SIGHT, this.far, this.open));
    // (The share of it the graphics setting shows stays the same.)
    retroUniforms.uFogFar.value *= next / b.fogFar;
    b.fogFar = next;
  }

  private hidAt = [1e9, 1e9, -1];
  /** Land, paving, trees, road and (sooner) people and other small things further off than one can see from here are not drawn: down in the streets that is near. */
  private hide(car: { x: number; z: number }): void {
    const w = this.hidAt;
    if (Math.abs(car.x - w[0]) + Math.abs(car.z - w[1]) < 12 && Math.abs(this.open - w[2]) < 0.05) return;
    this.hidAt = [car.x, car.z, this.open];
    const to = lerp(STREET_REACH, Math.min(720, this.far), this.open);
    for (const o of this.scene.children) {
      // (From above, signs and balconies are small sooner than along a street.)
      if (o instanceof THREE.LOD && o.levels.length > 1) {
        const l = o.levels[1];
        const far = (o.userData.far ??= l.distance) as number;
        // (Never so near that something beside the road is missing: a square is 160 m wide.)
        l.distance = Math.max(Math.min(far, 250), far * lerp(1, 0.5, this.open));
        continue;
      }
      // (A piece of land is a group: its ground and its skirt.)
      const m = (o instanceof THREE.Group ? (o.children[0] ?? o) : o) as THREE.InstancedMesh;
      if (!m.isMesh || !(m.material instanceof THREE.ShaderMaterial)) continue;
      const D = m.material.defines;
      if (!('TERRAIN' in D || 'ROAD_EDGE' in D || m.isInstancedMesh || m.name === 'city paving')) continue;
      if (!m.isInstancedMesh && !m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const ball = m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere;
      if (!ball || ball.radius > 600) continue;
      o.visible = Math.hypot(ball.center.x - car.x, ball.center.z - car.z) < (m.isInstancedMesh && !('CARDS' in D) ? Math.min(to, 260) : 'TERRAIN' in D ? Math.min(to, 520) : to) + ball.radius;
    }
  }

  dispose(): void {
    this.trams?.dispose();
  }
}
