// Fire from the tailpipe, one flash for each bang the engine makes, with a
// burst of orange light on the road and the scenery behind the car.

import * as THREE from 'three';
import { retroUniforms } from './retro';
import type { CarModel } from './cars/model';

/** Bangs softer than this are heard but not seen. */
const VISIBLE = 0.3;
/** The most tailpipes any car has. */
const MAX_PIPES = 4;

function flameTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 64;
  const g = c.getContext('2d')!;
  // Pipe end at the bottom of the card, tongue towards the top.
  const blob = (y: number, rx: number, ry: number, stops: [number, string][]) => {
    g.save();
    g.translate(16, y);
    g.scale(rx, ry);
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [at, colour] of stops) r.addColorStop(at, colour);
    g.fillStyle = r;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  g.globalCompositeOperation = 'lighter';
  blob(38, 13, 26, [[0, 'rgba(255,85,10,0.9)'], [0.6, 'rgba(220,30,0,0.45)'], [1, 'rgba(120,0,0,0)']]);
  blob(47, 8, 16, [[0, 'rgba(255,200,95,1)'], [1, 'rgba(255,90,0,0)']]);
  blob(55, 5, 8, [[0, 'rgba(200,220,255,1)'], [1, 'rgba(90,110,255,0)']]);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class Flames {
  /** Exported so its shader can be compiled before a run (see `warmShaders`). */
  readonly root = new THREE.Group();
  private life = 0;
  private duration = 0.1;
  private strength = 0;
  private pending = 0;
  private speed = new THREE.Vector3();

  constructor() {
    const material = new THREE.MeshBasicMaterial({ map: flameTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    // Two crossed cards reaching back from the pipe.
    const card = new THREE.PlaneGeometry(0.3, 0.75).translate(0, 0.32, 0).rotateX(-Math.PI / 2);
    // And a round bloom, seen when looking straight up the pipe.
    const bloom = new THREE.CircleGeometry(0.14, 10);
    for (let n = 0; n < MAX_PIPES; n++) {
      const fire = new THREE.Group();
      for (const roll of [0, Math.PI / 2]) {
        const m = new THREE.Mesh(card, material);
        m.rotation.z = roll;
        fire.add(m);
      }
      fire.add(new THREE.Mesh(bloom, material));
      this.root.add(fire);
    }
    this.root.visible = false;
  }

  bang(strength: number): void {
    if (strength >= VISIBLE) this.pending = Math.max(this.pending, strength);
  }

  /** Puts out the fire and its light. */
  clear(): void {
    this.life = this.pending = 0;
    this.root.visible = false;
    retroUniforms.uFlame.value = 0;
  }

  update(dt: number, car: CarModel, p: THREE.Vector3, q: THREE.Quaternion, velocity: THREE.Vector3): void {
    // One flame a pipe; most cars have only the one.
    const pipes = car.pipes?.length ? car.pipes : [car.exhaust];
    if (this.root.parent !== car.body) {
      car.body.add(this.root);
      this.root.children.forEach((fire, n) => {
        fire.visible = n < pipes.length;
        if (n < pipes.length) fire.position.copy(pipes[n]);
      });
    }
    if (this.pending) {
      this.strength = Math.min(1.4, this.pending);
      this.duration = this.life = 0.06 + this.strength * 0.07;
      this.pending = 0;
    }
    this.life -= dt;
    if (this.life <= 0) {
      this.root.visible = false;
      retroUniforms.uFlame.value = 0;
      return;
    }
    const fade = this.life / this.duration;
    const flicker = 0.75 + Math.random() * 0.5;
    const size = (0.45 + this.strength * 0.75) * (0.55 + 0.45 * fade) * flicker;
    // At speed the airflow draws the flame out.
    const stretch = 1 + Math.min(0.5, this.speed.copy(velocity).length() / 80);
    // Each pipe spits a little differently; several together are each smaller.
    const share = pipes.length > 1 ? 0.65 : 1;
    for (let n = 0; n < pipes.length; n++) {
      const fire = this.root.children[n];
      const own = size * share * (pipes.length > 1 ? 0.75 + Math.random() * 0.5 : 1);
      fire.scale.set(own, own, own * stretch);
      fire.rotation.z = Math.random() * Math.PI;
    }
    this.root.visible = true;
    retroUniforms.uFlame.value = this.strength * fade * flicker;
    retroUniforms.uFlamePos.value.set(car.exhaust.x, car.exhaust.y + 0.1, car.exhaust.z - 0.45).applyQuaternion(q).add(p);
  }
}
