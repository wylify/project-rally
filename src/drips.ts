// Drops falling off a wet car: a handful of small points, not drawn while there are none.

import * as THREE from 'three';
import { retroCommon, retroUniforms } from './retro';

const MAX = 48;

export class Drips {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(MAX * 3).fill(-1e4);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly left = new Float32Array(MAX);
  private next = 0;
  private live = false;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...retroUniforms },
        vertexShader: `uniform vec2 uSnapRes; varying float vSeen; void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float s = 0.03 * uSnapRes.y / max(-mv.z, 0.3);
          gl_PointSize = clamp(s, 1.0, 5.0);
          vSeen = min(1.0, s);
        }`,
        fragmentShader: `${retroCommon} uniform vec3 uAmbient; varying float vSeen; void main() { gl_FragColor = vec4(uSkyHorizon * 0.7 + uAmbient * 0.35, 0.75 * vSeen); }`,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 3;
  }

  /** One lets go at (x, y, z) in the world, carried on at `v` for a moment. */
  fall(p: THREE.Vector3, v: THREE.Vector3): void {
    const i = this.next;
    this.next = (i + 1) % MAX;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x * 0.9, v.y * 0.5, v.z * 0.9], i * 3);
    this.left[i] = 0.45;
    this.live = true;
  }

  clear(): void {
    this.left.fill(0);
    this.pos.fill(-1e4);
    this.live = this.points.visible = false;
  }

  update(dt: number): void {
    this.points.visible = this.live;
    if (!this.live) return;
    this.live = false;
    for (let i = 0; i < MAX; i++) {
      if (this.left[i] <= 0) continue;
      this.left[i] -= dt;
      const k = i * 3;
      if (this.left[i] <= 0) {
        this.pos[k + 1] = -1e4;
        continue;
      }
      this.live = true;
      this.vel[k] *= 1 - Math.min(1, dt * 3);
      this.vel[k + 2] *= 1 - Math.min(1, dt * 3);
      this.vel[k + 1] -= 9.8 * dt;
      for (let c = 0; c < 3; c++) this.pos[k + c] += this.vel[k + c] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
