// Smoke columns over the smoke sticks. Not particles: each column is one
// instanced, camera-facing ribbon that widens upward and leans with the wind,
// with a small code-made puff texture scrolling up it. Each column has its own
// clock; only the few nearest the camera have theirs advanced, so the rest
// hold a still frame and carry on from it when the car gets there.
//
// One draw call per `SmokeField.build` call.

import * as THREE from 'three';
import type { Part } from '../knock';
import { mulberry32 } from '../noise';
import { retroCommon, retroUniforms } from '../retro';
import { makeCanvas, toTexture } from '../textures';
import { SMOKE_BASE } from './marks';

/** Columns animated at once (the nearest to the camera). */
export const SMOKE_ANIMATED = 6;
/** Height of a column (m). */
export const SMOKE_HEIGHT = 11;
/** How long the smoke in the air hangs on once its stick is knocked down (s). */
export const SMOKE_FADE = 1.7;

/** How far the smoke left in the air climbs over SMOKE_FADE (m): its source
 *  gone, the whole of it moves on up, off the stick. */
const LIFT = 5.5;
/** Rows of quads up a column, for the bend. */
const ROWS = 6;
/** Half widths at the bottom and the top (m). */
const W0 = 0.16;
const W1 = 1.7;
/** Sideways drift at the top, per unit of wind (m). */
const LEAN = 3;

export interface SmokeColumnAt {
  /** Foot of the stick (on the ground). */
  x: number;
  y: number;
  z: number;
  color: number;
  /** The stick under it: knocked over, it stops smoking, and the smoke already
   *  up drifts off and fades. */
  part?: Part;
  /** Its own lean on the ground (m at the top, per LEAN), besides the wind:
   *  a gate's smoke drifts on through it, away from the way in. */
  leanX?: number;
  leanZ?: number;
}

/** Puffs on a strip that tiles upward: alpha is density, red is how lit. */
function smokeTexture(): THREE.CanvasTexture {
  const W = 64;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const rng = mulberry32(5521);
  const puff = (x: number, y: number, r: number, grey: number, a: number) => {
    // Drawn again a tile above and below, so it wraps.
    for (const dy of [-H, 0, H]) {
      const g = ctx.createRadialGradient(x, y + dy, 0, x, y + dy, r);
      const v = Math.round(grey);
      g.addColorStop(0, `rgba(${v},${v},${v},${a})`);
      g.addColorStop(0.6, `rgba(${v},${v},${v},${a * 0.7})`);
      g.addColorStop(1, `rgba(${v},${v},${v},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y + dy - r, r * 2, r * 2);
    }
  };
  // A dense core, then lumps of lighter and darker smoke over it.
  for (let y = 0; y < H; y += 14) puff(W / 2 + (rng() - 0.5) * 8, y, 25, 170, 0.8);
  for (let i = 0; i < 90; i++) {
    const r = 8 + rng() * 12;
    const x = r + rng() * (W - 2 * r);
    puff(x, rng() * H, r, rng() < 0.5 ? 110 + rng() * 40 : 215 + rng() * 40, 0.5);
  }
  const t = toTexture(c);
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.userData.keep = true;
  return t;
}

const vertex = /* glsl */ `
  uniform vec2 uSmokeWind;
  attribute float aClock;
  attribute float aSeed;
  attribute vec2 aLean;
  attribute float aGone;
  varying float vGone;
  varying vec2 vUv;
  varying float vSeed;
  varying float vClock;
  varying vec3 vColor;
  varying vec3 vWorld;
  void main() {
    float h = position.y;
    vec3 base = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    // 0 once the stick's smoke has all gone.
    float on = length(instanceMatrix[0].xyz);
    vec2 to = cameraPosition.xz - base.xz;
    float flat2 = max(length(to), 0.001);
    vec2 right = vec2(to.y, -to.x) / flat2;
    // Far off, a column is drawn fatter so it still reads as the route sign.
    float far = 1.0 + 0.9 * smoothstep(60.0, 220.0, flat2);
    // Cut off from its stick: the lower end draws out thin while the rest
    // spreads as it goes.
    float t = aGone / ${SMOKE_FADE.toFixed(2)};
    float thin = mix(1.0, mix(0.35, 1.0, smoothstep(0.05, 0.7, h)), smoothstep(0.0, 0.4, t));
    float w = mix(${W0.toFixed(2)}, ${W1.toFixed(2)}, pow(h, 0.7)) * far * on * thin * (1.0 + t * h * 1.1);
    float wob = (sin(aClock * 1.3 + aSeed * 40.0 - h * 5.0) * 0.45 + sin(aClock * 2.2 + aSeed * 17.0 - h * 11.0) * 0.2) * h;
    vec2 drift = (uSmokeWind + aLean) * ${LEAN.toFixed(2)} * pow(h, 1.6);
    vec3 world = base;
    world.y += ${SMOKE_BASE.toFixed(2)} + h * ${SMOKE_HEIGHT.toFixed(2)} * on;
    // (The top is caught by the wind more than the bottom.)
    world.xz += (drift + uSmokeWind * aGone * (0.8 + 2.6 * h) + right * (position.x * w + wob * (1.0 + t))) * on;
    world.y += t * ${LIFT.toFixed(2)} * on;
    vGone = aGone;
    vUv = vec2(position.x * 0.5 + 0.5, h);
    vSeed = aSeed;
    vClock = aClock;
    vColor = instanceColor;
    vWorld = world;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uAmbient;
  uniform float uFogShare;
  varying vec2 vUv;
  varying float vGone;
  varying float vSeed;
  varying float vClock;
  varying vec3 vColor;
  varying vec3 vWorld;
  void main() {
    float h = vUv.y;
    // Two samples rising at different speeds, so it churns instead of sliding.
    vec4 a = texture2D(uMap, vec2(vUv.x, h * 1.5 - vClock * 0.34 + vSeed));
    vec4 b = texture2D(uMap, vec2(1.0 - vUv.x, h * 2.7 - vClock * 0.52 + vSeed * 3.7));
    float x = vUv.x * 2.0 - 1.0;
    // Soft sides, ragged where the puffs are thin.
    float side = 1.0 - smoothstep(0.35, 1.0, abs(x) + (0.5 - b.a) * 0.5);
    float body = smoothstep(0.05, 0.75, a.a * 0.7 + b.a * 0.5);
    float rise = smoothstep(0.0, 0.025, h) * (1.0 - smoothstep(0.55, 1.0, h + (0.5 - a.a) * 0.3));
    float dist = length(vWorld - cameraPosition);
    float alpha = side * rise * mix(0.55, 1.0, body) * mix(1.0, 0.7, h);
    // No new smoke from a downed stick: what is left (h is still where each
    // bit of it was) thins away from the bottom, raggedly, and the whole of it
    // dissolves.
    if (vGone > 0.0) {
      float t = vGone / ${SMOKE_FADE.toFixed(2)};
      float front = t * 0.65 - 0.2 * (1.0 - smoothstep(0.0, 0.3, t));
      alpha *= smoothstep(front, front + 0.3, h + (b.a - 0.5) * 0.35);
      // Holes open in it as it goes.
      alpha *= mix(1.0, smoothstep(0.1, 0.8, body + 0.25 - 0.25 * t), t);
      alpha *= 1.0 - smoothstep(0.2, 1.0, t);
    }
    // Thin out when the camera is about to pass through it.
    alpha *= smoothstep(1.0, 5.0, dist);
    if (alpha < 0.02) discard;

    // Lit by the day, with a floor so the colour still reads at night.
    vec3 light = clamp(uAmbient + uSunColor * 0.65, vec3(0.45), vec3(1.15));
    float shade = 0.72 + 0.5 * (a.r * 0.6 + b.r * 0.4) - 0.1 * x * sign(uSunDir.x);
    vec3 c = vColor * shade * light;
    c = mix(c, vec3(0.92) * light, 0.16 * h);

    // The retro haze, held back a little (it is a signal), but complete before
    // the far clip like everything else.
    vec3 V = (vWorld - cameraPosition) / max(dist, 0.001);
    float t = max(dist - uFogNear, 0.0) / uFogFar;
    float share = mix(uFogShare, 1.0, smoothstep(1.2, 1.9, t));
    float f = fogAmount(dist, vWorld.y);
    c = mix(c, fogColorFor(V), f * share);
    c = cloudOver(c, vWorld, dist);
    alpha *= 1.0 - smoothstep(1.6, 2.0, t);
    gl_FragColor = vec4(c, alpha);
  }
`;

interface Column {
  mesh: THREE.InstancedMesh;
  index: number;
  x: number;
  y: number;
  z: number;
  part?: Part;
  clock: THREE.InstancedBufferAttribute;
  gone: THREE.InstancedBufferAttribute;
  out: boolean;
}

/** All the smoke of a run. Build columns per group of sticks; call `update` once a frame. */
export class SmokeField {
  readonly material: THREE.ShaderMaterial;
  /** Wind on the ground plane, 0..~1.5: which way and how much the columns lean. */
  readonly wind = new THREE.Vector2(0.55, 0.25);
  private columns = new Map<THREE.InstancedMesh, Column[]>();
  private near: Column[] = [];
  private nearD = new Float64Array(SMOKE_ANIMATED);
  private quad: THREE.BufferGeometry;
  private count = 0;

  /** `map` replaces the canvas texture (headless checks have no canvas). */
  constructor(map?: THREE.Texture) {
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...retroUniforms, uMap: { value: map ?? smokeTexture() }, uSmokeWind: { value: this.wind }, uFogShare: { value: 0.65 } },
      vertexShader: retroCommon + vertex,
      fragmentShader: retroCommon + fragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pos: number[] = [];
    const idx: number[] = [];
    for (let r = 0; r <= ROWS; r++) pos.push(-1, r / ROWS, 0, 1, r / ROWS, 0);
    for (let r = 0; r < ROWS; r++) idx.push(r * 2, r * 2 + 1, r * 2 + 2, r * 2 + 1, r * 2 + 3, r * 2 + 2);
    this.quad = new THREE.BufferGeometry();
    this.quad.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.quad.setIndex(idx);
  }

  /** Material to keep when a view disposes the groups the columns are in
   *  (their geometries are per mesh and should be disposed). */
  get shared(): THREE.Material[] {
    return [this.material];
  }

  /**
   * One column per entry, as one InstancedMesh added to `owner` (at the
   * origin). Disposing the mesh (InstancedMesh.dispose) takes its columns out
   * of the field.
   */
  build(owner: THREE.Object3D, at: readonly SmokeColumnAt[]): THREE.InstancedMesh | null {
    if (!at.length) return null;
    // Its own copy of the quad: the per-column attributes live on the geometry.
    const geo = this.quad.clone();
    const clock = new THREE.InstancedBufferAttribute(new Float32Array(at.length), 1);
    clock.setUsage(THREE.DynamicDrawUsage);
    const gone = new THREE.InstancedBufferAttribute(new Float32Array(at.length), 1);
    gone.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aGone', gone);
    const seed = new Float32Array(at.length);
    const lean = new Float32Array(at.length * 2);
    geo.setAttribute('aClock', clock);
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1));
    geo.setAttribute('aLean', new THREE.InstancedBufferAttribute(lean, 2));
    const mesh = new THREE.InstancedMesh(geo, this.material, at.length);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const box = new THREE.Box3();
    const list: Column[] = at.map((s, i) => {
      // A different still frame for each.
      const r = (this.count++ * 0.618034) % 1;
      seed[i] = r;
      lean[i * 2] = s.leanX ?? 0;
      lean[i * 2 + 1] = s.leanZ ?? 0;
      clock.setX(i, r * 20);
      mesh.setMatrixAt(i, m.makeTranslation(s.x, s.y, s.z));
      mesh.setColorAt(i, c.set(s.color));
      box.expandByPoint(new THREE.Vector3(s.x, s.y, s.z));
      box.expandByPoint(new THREE.Vector3(s.x, s.y + SMOKE_BASE + SMOKE_HEIGHT, s.z));
      return { mesh, index: i, x: s.x, y: s.y, z: s.z, part: s.part, clock, gone, out: false };
    });
    // The shader widens and leans them past their instance points.
    mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    mesh.boundingSphere.radius += W1 * 2 + LEAN * 1.5 + LIFT;
    this.columns.set(mesh, list);
    mesh.addEventListener('dispose', () => {
      this.columns.delete(mesh);
      geo.dispose();
    });
    owner.add(mesh);
    return mesh;
  }

  /**
   * Once a frame: advances the clocks of the SMOKE_ANIMATED columns nearest the
   * camera, and fades out those whose stick is knocked over (back on a restart).
   */
  update(camera: { x: number; y: number; z: number }, dt: number): void {
    const near = this.near;
    const d = this.nearD;
    near.length = 0;
    for (const list of this.columns.values())
      for (const col of list) {
        if (col.part) this.follow(col, dt);
        if (col.out) continue;
        const q = (col.x - camera.x) ** 2 + (col.z - camera.z) ** 2;
        if (near.length === SMOKE_ANIMATED && q >= d[SMOKE_ANIMATED - 1]) continue;
        // Insert into the short sorted list.
        let k = Math.min(near.length, SMOKE_ANIMATED - 1);
        while (k > 0 && d[k - 1] > q) {
          d[k] = d[k - 1];
          near[k] = near[k - 1];
          k--;
        }
        d[k] = q;
        near[k] = col;
      }
    for (const col of near) {
      col.clock.setX(col.index, col.clock.getX(col.index) + dt);
      col.clock.needsUpdate = true;
    }
  }

  /** The columns animated by the last `update` (for tests and the demo). */
  get animated(): readonly { x: number; y: number; z: number }[] {
    return this.near;
  }

  /** knock.ts hides a standing stick with a zero matrix: its smoke is cut off
   *  and fades over SMOKE_FADE, then the column is not drawn. */
  private follow(col: Column, dt: number): void {
    const part = col.part!;
    const out = (part.mesh as THREE.InstancedMesh).instanceMatrix.array[part.index * 16 + 5] === 0;
    const i = col.index;
    let gone = col.gone.getX(i);
    if (out) {
      if (gone >= SMOKE_FADE) return void (col.out = true);
      // (Never 0 while down, so the shader knows.)
      gone = Math.min(SMOKE_FADE, gone + Math.max(dt, 1e-4));
      col.clock.setX(i, col.clock.getX(i) + dt);
      col.clock.needsUpdate = true;
      col.gone.setX(i, gone);
      col.gone.needsUpdate = true;
      col.out = true;
      if (gone >= SMOKE_FADE) this.place(col, false);
    } else if (col.out) {
      col.out = false;
      col.gone.setX(i, 0);
      col.gone.needsUpdate = true;
      this.place(col, true);
    }
  }

  private place(col: Column, on: boolean): void {
    const m = new THREE.Matrix4();
    if (!on) m.makeScale(0, 0, 0).setPosition(col.x, col.y, col.z);
    else m.makeTranslation(col.x, col.y, col.z);
    col.mesh.setMatrixAt(col.index, m);
    col.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [...this.columns.keys()]) mesh.dispose();
    this.quad.dispose();
    (this.material.uniforms.uMap.value as THREE.Texture).dispose();
    this.material.dispose();
  }
}
