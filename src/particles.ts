// Soft round dust/snow puffs — a pooled point cloud.

import * as THREE from 'three';
import { retroUniforms } from './retro';

const MAX = 600;

export class Dust {
  points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private size = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private next = 0;
  private geo = new THREE.BufferGeometry();

  constructor(color: number) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uFogColor: retroUniforms.uFogColor, uScale: { value: 240 } },
      vertexShader: /* glsl */ `
        attribute float aSize; attribute float aAlpha;
        uniform float uScale;
        varying float vA;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_Position = projectionMatrix * mv;
          // Cap the size and fade puffs right next to the camera (inside views).
          gl_PointSize = min(aSize * uScale / -mv.z, uScale * 0.18);
          vA = aAlpha * smoothstep(1.2, 4.0, -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vA;
        void main(){
          if (vA <= 0.01) discard;
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d) * 4.0;
          if (r > 1.0) discard;
          // Soft puff, lit from above.
          float shade = 0.82 + 0.3 * (0.5 - gl_PointCoord.y);
          gl_FragColor = vec4(uColor * shade, vA * (1.0 - r) * 1.3);
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
  }

  set color(c: number) {
    ((this.points.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color).set(c);
  }

  setScale(verticalRes: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = verticalRes;
  }

  /** `lift` > 1 throws it higher (water). */
  emit(p: THREE.Vector3, v: THREE.Vector3, amount: number, lift = 1): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = p.x + (Math.random() - 0.5) * 0.4;
    this.pos[i * 3 + 1] = p.y + 0.1;
    this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.4;
    this.vel[i * 3] = v.x * 0.25 + (Math.random() - 0.5) * 2;
    this.vel[i * 3 + 1] = (0.8 + Math.random() * 1.6) * lift;
    this.vel[i * 3 + 2] = v.z * 0.25 + (Math.random() - 0.5) * 2;
    this.life[i] = 1;
    this.size[i] = 0.3 + amount * 0.5;
  }

  clear(): void {
    this.life.fill(0);
    this.alpha.fill(0);
  }

  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt * 0.7;
      const k = i * 3;
      this.vel[k] *= 1 - dt * 1.5;
      this.vel[k + 1] = this.vel[k + 1] * (1 - dt * 2) + dt * 0.3;
      this.vel[k + 2] *= 1 - dt * 1.5;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] += dt * 1.1;
      this.alpha[i] = Math.max(0, this.life[i]) * 0.45;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}
