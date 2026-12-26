// What moves in a megacity: Hong Kong's trams, and the coloured light of its
// streets, which climbs the hill with the car and goes out in the forest.

import * as THREE from 'three';
import { HK_GLOW } from './cityMesh';
import { Trams, tramNear } from './cityTram';
import { clamp } from './noise';
import { evening } from './onsenGlow';
import { cityNight, streetGlow } from './retro';
import type { Stage } from './stage';

export class CityLife {
  readonly root = new THREE.Group();
  private trams: Trams | null = null;
  private lit: number;

  constructor(private stage: Stage) {
    const plan = stage.city!;
    this.lit = evening(stage.biome);
    if (plan.trams) {
      this.trams = new Trams(plan.trams, stage.spec.seed, this.lit > 0.3, Math.min(520, stage.biome.fogFar));
      this.root.add(this.trams.root);
    } else tramNear.on = false;
  }

  update(dt: number, i: number, car: { x: number; z: number }): void {
    this.trams?.update(dt, car);
    const plan = this.stage.city!;
    if (!plan.hill || this.lit <= 0.3) return;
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

  dispose(): void {
    this.trams?.dispose();
  }
}
