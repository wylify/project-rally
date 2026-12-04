// The car's shadow on the ground: a soft one under the body, sized to how the
// car is turned, and a darker patch under each tyre that is touching down.
// Everything is one mesh in world space whose vertices follow the ground.

import * as THREE from 'three';
import { retroUniforms } from '../retro';
import { WHEEL_R, WHEEL_X } from './shape';

/** What the shadow needs to know about the ground. */
export interface ShadowGround {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void;
}

/** Vertices across and along each patch. */
const BODY = [5, 7] as const;
const TYRE = [3, 3] as const;
/** Half width and half height of the body as a box, and its middle above the car's origin. */
const HALF_W = WHEEL_X + 0.12;
const HALF_H = 0.55;
const MID_Y = 0.1;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class CarShadow {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private alpha: THREE.BufferAttribute;
  private halfL: number;
  private midZ: number;
  private axes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private mid = new THREE.Vector3();
  private n = { x: 0, y: 1, z: 0 };

  constructor(zMin: number, zMax: number) {
    this.halfL = (zMax - zMin) / 2;
    this.midZ = (zMax + zMin) / 2;
    const uv: number[] = [];
    const kind: number[] = [];
    const idx: number[] = [];
    const patch = ([w, h]: readonly [number, number], k: number) => {
      const first = uv.length / 2;
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          uv.push(i / (w - 1), j / (h - 1));
          kind.push(k);
        }
      for (let j = 0; j < h - 1; j++)
        for (let i = 0; i < w - 1; i++) {
          const a = first + j * w + i;
          idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
        }
    };
    patch(BODY, 0);
    for (let k = 0; k < 4; k++) patch(TYRE, 1);
    const count = kind.length;
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.alpha = new THREE.BufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.pos);
    geo.setAttribute('aAlpha', this.alpha);
    geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const material = new THREE.ShaderMaterial({
      uniforms: { uNight: retroUniforms.uNight },
      vertexShader: `attribute float aAlpha; attribute float aKind; varying vec2 vUv; varying float vAlpha; varying float vKind;
        void main(){ vUv = uv; vAlpha = aAlpha; vKind = aKind; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      // A soft rounded rectangle for the body, a soft disc for a tyre.
      // At night there is little sky light to shade, and the car's own lamps
      // reach in under it, so the body's shadow is much fainter.
      fragmentShader: `uniform float uNight; varying vec2 vUv; varying float vAlpha; varying float vKind;
        void main(){
          vec2 d = abs(vUv * 2.0 - 1.0);
          float shape = vKind < 0.5 ? 1.0 - smoothstep(0.66, 1.0, pow(pow(d.x, 4.0) + pow(d.y, 4.0), 0.25)) : 1.0 - smoothstep(0.35, 1.0, length(d));
          float night = vKind < 0.5 ? 1.0 - 0.6 * uNight : 1.0;
          gl_FragColor = vec4(0.0, 0.0, 0.0, shape * vAlpha * night);
        }`,
      // Blended, but drawn with the solid things: after the ground (render
      // order 1) and before the car (2), so the car is always drawn over it.
      // Drawn last, the lifted shadow hid the bottom of the tyres.
      transparent: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -16,
    });
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;
  }

  update(ground: ShadowGround, p: THREE.Vector3, q: THREE.Quaternion, wheels: THREE.Object3D[]): void {
    const [right, up, fwd] = this.axes;
    right.set(1, 0, 0).applyQuaternion(q);
    up.set(0, 1, 0).applyQuaternion(q);
    fwd.set(0, 0, 1).applyQuaternion(q);
    const mid = this.mid.set(0, MID_Y, this.midZ).applyQuaternion(q).add(p);
    const gy = ground.heightAt(mid.x, mid.z);
    this.mesh.visible = !Number.isNaN(gy);
    if (!this.mesh.visible) return;

    // Lay the body shadow along the car's heading on the ground (or, standing
    // on its nose, along whatever still points sideways).
    const head = Math.hypot(fwd.x, fwd.z) > 0.35 ? fwd : up;
    const len = Math.hypot(head.x, head.z) || 1;
    const ax = head.x / len;
    const az = head.z / len;
    // The box's reach along the heading, across it, and downwards.
    const halves = [HALF_W, HALF_H, this.halfL];
    let along = 0;
    let across = 0;
    let below = 0;
    this.axes.forEach((axis, k) => {
      along += Math.abs(axis.x * ax + axis.z * az) * halves[k];
      across += Math.abs(axis.x * az - axis.z * ax) * halves[k];
      below += Math.abs(axis.y) * halves[k];
    });
    // Higher up, the shadow spreads and fades.
    const clear = Math.max(0, mid.y - below - gy);
    const spread = 1 + Math.min(4, clear) * 0.1;
    const body = 0.7 * (1 - 0.85 * smooth(0.1, 3, clear)) * (1 - smooth(3, 9, clear));
    let v = this.patch(ground, 0, BODY, mid.x, mid.z, ax, az, (across * 1.28 + 0.16) * spread, (along * 1.1 + 0.18) * spread, 0.05, body);

    // Tyres: only while upright and close to the ground.
    ground.normalAt(mid.x, mid.z, this.n);
    const upright = smooth(0.45, 0.85, up.x * this.n.x + up.y * this.n.y + up.z * this.n.z);
    const flat = Math.hypot(fwd.x, fwd.z) || 1;
    for (const wheel of wheels) {
      const c = wheel.position;
      const gap = Math.max(0, c.y - WHEEL_R - ground.heightAt(c.x, c.z));
      const touch = (1 - smooth(0.04, 0.4, gap)) * upright;
      const grow = 1 + Math.min(0.4, gap);
      v = this.patch(ground, v, TYRE, c.x, c.z, fwd.x / flat, fwd.z / flat, 0.3 * grow, 0.48 * grow, 0.06, 0.72 * touch);
    }
    this.pos.needsUpdate = true;
    this.alpha.needsUpdate = true;
  }

  /** Writes one patch from vertex `v`; returns the next free vertex. */
  private patch(ground: ShadowGround, v: number, [w, h]: readonly [number, number], cx: number, cz: number, ax: number, az: number, halfW: number, halfL: number, lift: number, alpha: number): number {
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const s = ((i / (w - 1)) * 2 - 1) * halfW;
        const t = ((j / (h - 1)) * 2 - 1) * halfL;
        const x = cx + ax * t + az * s;
        const z = cz + az * t - ax * s;
        this.pos.setXYZ(v, x, ground.heightAt(x, z) + lift, z);
        this.alpha.setX(v, alpha);
        v++;
      }
    return v;
  }
}
