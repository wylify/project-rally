// Falling rain or snow: a box of particles that wraps around the camera.
// All motion happens in the vertex shader, so there's no per-frame CPU work.

import * as THREE from 'three';
import { retroUniforms } from './retro';

/** Sideways drift (m/s) of rain and of snow; petals.ts shares the wind. */
export const RAIN_DRIFT = 1.2;
export const SNOW_DRIFT = 0.6;

/** A box nothing falls into: centre, turn (as the kit's: across the front, then out of it), half its sides, height of the roof. */
export interface DryBox {
  x: number;
  z: number;
  rot: number;
  hw: number;
  hd: number;
  top: number;
}
const DRY = 6;

const N = 2600;
const BOX = new THREE.Vector3(36, 22, 36);

export class Precip {
  points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private readonly dryAt = Array.from({ length: DRY }, () => new THREE.Vector4(0, 0, 1, 0));
  private anyDry = false;
  private readonly drySize = Array.from({ length: DRY }, () => new THREE.Vector3(-1, -1, -1e4));

  constructor() {
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * BOX.x;
      pos[i * 3 + 1] = (Math.random() - 0.5) * BOX.y;
      pos[i * 3 + 2] = (Math.random() - 0.5) * BOX.z;
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: retroUniforms.uTime,
        uCam: { value: new THREE.Vector3() },
        uBox: { value: BOX },
        uSnow: { value: 0 },
        uScale: { value: 448 },
        uColor: { value: new THREE.Color(0xc8d0d8) },
        uDensity: { value: 1 },
        uDryAt: { value: this.dryAt },
        uDrySize: { value: this.drySize },
      },
      vertexShader: /* glsl */ `
        uniform float uTime, uSnow, uScale, uDensity;
        uniform vec3 uCam, uBox;
        uniform vec4 uDryAt[${DRY}];
        uniform vec3 uDrySize[${DRY}];
        attribute float aSeed;
        varying float vA;
        void main() {
          vec3 p = position;
          float fall = mix(13.0, 1.3, uSnow) * (0.8 + 0.4 * aSeed);
          p.y -= uTime * fall;
          // Snow drifts and flutters; rain falls with a slight slant.
          p.x += uTime * mix(${RAIN_DRIFT.toFixed(1)}, ${SNOW_DRIFT.toFixed(1)}, uSnow) + uSnow * sin(uTime * 1.3 + aSeed * 40.0) * 0.6;
          p.z += uSnow * cos(uTime * 1.1 + aSeed * 23.0) * 0.6;
          p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          // Capped size and a fade near the lens, so close drops don't become blobs.
          gl_PointSize = min(mix(0.55, 0.13, uSnow) * uScale / max(d, 0.5), uScale * mix(0.05, 0.016, uSnow));
          vA = smoothstep(1.5, 4.0, d) * (1.0 - smoothstep(12.0, 18.0, d)) * step(aSeed, uDensity);
          // Under a roof it is dry.
          for (int i = 0; i < ${DRY}; i++) {
            vec2 o = p.xz - uDryAt[i].xy;
            vec2 q = abs(vec2(o.x * uDryAt[i].z - o.y * uDryAt[i].w, o.x * uDryAt[i].w + o.y * uDryAt[i].z));
            if (q.x < uDrySize[i].x && q.y < uDrySize[i].y && p.y < uDrySize[i].z) vA = 0.0;
          }
        }`,
      fragmentShader: /* glsl */ `
        uniform float uSnow;
        uniform vec3 uColor;
        varying float vA;
        void main() {
          if (vA <= 0.01) discard;
          vec2 q = gl_PointCoord - 0.5;
          float a;
          if (uSnow > 0.5) a = 1.0 - smoothstep(0.2, 0.5, length(q));
          else a = (1.0 - smoothstep(0.02, 0.07, abs(q.x))) * (1.0 - smoothstep(0.35, 0.5, abs(q.y)));
          a *= vA * mix(0.45, 0.9, uSnow);
          if (a < 0.02) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 2;
  }

  /** `kind` null hides it. `color` should roughly match the scene light. */
  set(kind: 'rain' | 'snow' | null, color: THREE.Color): void {
    this.points.visible = kind !== null;
    this.mat.uniforms.uSnow.value = kind === 'snow' ? 1 : 0;
    this.mat.uniforms.uDensity.value = kind === 'snow' ? 0.75 : 1;
    (this.mat.uniforms.uColor.value as THREE.Color).copy(color);
  }

  /** 0..1 of the full density (fading weather in and out). */
  setAmount(k: number): void {
    const full = this.mat.uniforms.uSnow.value > 0.5 ? 0.75 : 1;
    this.mat.uniforms.uDensity.value = full * Math.max(0, Math.min(1, k));
  }

  /** The roofs near (x, z) out of `boxes`; true if that point is under one of them. */
  setDry(boxes: readonly DryBox[], x: number, y: number, z: number): boolean {
    if (!boxes.length && !this.anyDry) return false;
    this.anyDry = boxes.length > 0;
    let n = 0;
    let under = false;
    for (const b of boxes) {
      if (n >= DRY) break;
      if (Math.hypot(b.x - x, b.z - z) > Math.hypot(b.hw, b.hd) + BOX.x * 0.71) continue;
      const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
      this.dryAt[n].set(b.x, b.z, c, s);
      this.drySize[n++].set(b.hw, b.hd, b.top);
      const [dx, dz] = [x - b.x, z - b.z];
      if (Math.abs(dx * c - dz * s) < b.hw && Math.abs(dx * s + dz * c) < b.hd && y < b.top) under = true;
    }
    while (n < DRY) this.drySize[n++].set(-1, -1, -1e4);
    return under;
  }

  setScale(verticalRes: number): void {
    this.mat.uniforms.uScale.value = verticalRes;
  }

  update(cam: THREE.Vector3): void {
    (this.mat.uniforms.uCam.value as THREE.Vector3).copy(cam);
  }
}
