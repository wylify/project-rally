// Dev-only demo of the trail route markings (marks.html), drawn with the game's
// own pipeline. Not part of the production build.
// ?view=orbit|far|drive|near|over|road  ?t=<seconds to start at>  ?biome=<base colours: rally biome id>
// ?fog=<uFogFar>  ?still (freeze the camera)  ?knock (drive a car through the first gate)

import * as THREE from 'three';
import { BIOMES } from '../biomes';
import { Drape, onGround, strip } from '../ground';
import type { DV, HeightSource } from '../ground';
import { knock } from '../knock';
import { valueNoise } from '../noise';
import { RetroPipeline, retroMaterial, retroUniforms } from '../retro';
import type { Track } from '../stage';
import { buildSky } from '../stageMesh';
import type { Inst } from '../stageMesh';
import type { Vehicle } from '../vehicle';
import { TRAIL_BIOMES } from './biomes';
import { buildBrokenBushes, buildCairns, buildFlags, buildGateSticks } from './marks';
import type { RoadLine, Stick } from './marks';
import { SmokeField } from './smoke';
import { tyreTrackGeometry, tyreTrackMaterial, tyreTrackMesh } from './tyreTracks';
import type { TrackPoint } from './tyreTracks';
import type { Gate } from './types';
import { BUGGY_GEOMETRY } from './vehicle';

THREE.ColorManagement.enabled = false;

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
renderer.info.autoReset = false;
const pipeline = new RetroPipeline();
pipeline.verticalRes = 480;

const base = BIOMES.find((b) => b.id === (params.get('biome') ?? 'desert')) ?? BIOMES[0];
retroUniforms.uFogColor.value.set(base.fog);
retroUniforms.uFogNear.value = 40;
retroUniforms.uFogFar.value = Number(params.get('fog') ?? 450);
retroUniforms.uSunColor.value.set(base.sun);
retroUniforms.uAmbient.value.set(base.ambient);
retroUniforms.uGroundAmb.value.set(base.groundAmb);
retroUniforms.uSkyTop.value.set(base.skyTop);
retroUniforms.uSkyHorizon.value.set(base.skyHorizon);
retroUniforms.uSunDir.value.set(0.4, 0.7, -0.5).normalize();

const scene = new THREE.Scene();
const sky = buildSky(base);
scene.add(sky);

// ---------------------------------------------------------------- ground
// The same 2.5 m grid and diagonals as the game, so draping is exact.
const CELL = 2.5;
const noise01 = (x: number, z: number, seed: number) => valueNoise(x, z, seed) * 0.5 + 0.5;
const bump = (x: number, z: number) => noise01(x / 34, z / 34, 11) * 4 + noise01(x / 9, z / 9, 23) * 0.9 - 2;
const grid = (i: number, j: number) => bump(i * CELL, j * CELL);
function heightAt(x: number, z: number): number {
  const i = Math.floor(x / CELL);
  const j = Math.floor(z / CELL);
  const tx = x / CELL - i;
  const tz = z / CELL - j;
  if (tx + tz <= 1) return grid(i, j) + (grid(i + 1, j) - grid(i, j)) * tx + (grid(i, j + 1) - grid(i, j)) * tz;
  const d = grid(i + 1, j + 1);
  return d + (grid(i, j + 1) - d) * (1 - tx) + (grid(i + 1, j) - d) * (1 - tz);
}
const normal = new THREE.Vector3();
const source: HeightSource = {
  heightAt,
  normalAt(x, z, out) {
    normal.set(bump(x - CELL, z) - bump(x + CELL, z), 2 * CELL, bump(x, z - CELL) - bump(x, z + CELL)).normalize();
    out.x = normal.x;
    out.y = normal.y;
    out.z = normal.z;
  },
};

{
  const i0 = -90;
  const i1 = 90;
  const j0 = -90;
  const j1 = 160;
  const nx = i1 - i0 + 1;
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  const n = { x: 0, y: 1, z: 0 };
  const sand = new THREE.Color(0xb59a6e);
  const scrub = new THREE.Color(0x8c8458);
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const x = i * CELL;
      const z = j * CELL;
      pos.push(x, grid(i, j), z);
      source.normalAt(x, z, n);
      nor.push(n.x, n.y, n.z);
      c.copy(sand).lerp(scrub, noise01(x / 21, z / 21, 5)).multiplyScalar(0.9 + noise01(x / 3.3, z / 3.3, 9) * 0.2);
      col.push(c.r, c.g, c.b);
    }
  for (let j = 0; j < j1 - j0; j++)
    for (let i = 0; i < i1 - i0; i++) {
      const a = j * nx + i;
      idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  scene.add(new THREE.Mesh(g, onGround(retroMaterial(), 0)));
}

// ---------------------------------------------------------------- the route
// 1 m samples along a curving line running toward +z.
const road: RoadLine & { xs: number[]; zs: number[]; dxs: number[]; dzs: number[] } = { xs: [], zs: [], dxs: [], dzs: [] };
{
  let x = 0;
  let z = -170;
  for (let s = 0; s <= 500; s++) {
    const heading = Math.sin(s / 55) * 0.55 + Math.sin(s / 23 + 2) * 0.16;
    const dx = Math.sin(heading);
    const dz = Math.cos(heading);
    road.xs.push(x);
    road.zs.push(z);
    road.dxs.push(dx);
    road.dzs.push(dz);
    x += dx;
    z += dz;
  }
}
/** Point `off` metres to the driver's right of sample i. */
const beside = (i: number, off: number): TrackPoint => ({ x: road.xs[i] - road.dzs[i] * off, z: road.zs[i] + road.dxs[i] * off });
const lineFrom = (a: number, b: number, off: (i: number) => number = () => 0): TrackPoint[] => {
  const out: TrackPoint[] = [];
  for (let i = a; i <= b; i += 2) out.push(beside(i, off(i)));
  return out;
};

// A stretch of road ribbon, to see the tracks lie over it as well as over bare ground.
{
  const drape = new Drape(source, 0.03, [3], 0.018);
  const c = new THREE.Color(0x8a8078);
  const row = (i: number): DV[] => [-4, -2, 0, 2, 4].map((o) => ({ ...beside(i, o), a: [c.r, c.g, c.b] }));
  for (let i = 90; i < 150; i += 2) strip(drape, row(i), row(i + 2));
  const g = drape.geometry(['color']);
  scene.add(new THREE.Mesh(g, onGround(retroMaterial(), 2)));
}

// ---------------------------------------------------------------- marks
const groups = { tracks: new THREE.Group(), sticks: new THREE.Group(), smoke: new THREE.Group(), cairns: new THREE.Group(), flags: new THREE.Group(), bushes: new THREE.Group() };
scene.add(...Object.values(groups));

// Tyre tracks: the line everyone took, a fainter older set, and a trap that cuts a corner.
const trackMat = tyreTrackMaterial();
for (const [points, opts] of [
  [lineFrom(0, 500, (i) => Math.sin(i / 40) * 1.2), { seed: 3 }],
  [lineFrom(0, 500, (i) => 2.4 + Math.sin(i / 31 + 1) * 1.8), { seed: 8, strength: 0.6, gaps: 0.35 }],
  [[beside(150, -0.5), beside(170, -9), beside(195, -14), beside(220, -8), beside(240, -1)], { seed: 12, strength: 0.8 }],
] as const) {
  const g = tyreTrackGeometry(points, source, opts);
  if (g) groups.tracks.add(tyreTrackMesh(g, trackMat));
}

// One gate in each landscape's colours (the first at sample 180), and a warning gate.
const sticks: Stick[] = [];
const gateAt = [180, 245, 315, 385];
TRAIL_BIOMES.slice(0, 4).forEach((b, k) => {
  const gates: Gate[] = [{ index: gateAt[k], half: 4, warn: false }];
  if (k === 0) gates.push({ index: 213, half: 3.4, warn: true });
  sticks.push(...buildGateSticks(groups.sticks, gates, road, heightAt, b.smoke));
});
const smoke = new SmokeField();
// One mesh here; a game builds one per piece.
smoke.build(groups.smoke, sticks);

const placed = (i: number, off: number, rot = 0, s = 1): Inst => {
  const p = beside(i, off);
  return { x: p.x, z: p.z, y: heightAt(p.x, p.z), rot: Math.atan2(road.dxs[i], road.dzs[i]) + rot, s };
};
const cairns: Inst[] = [];
for (let i = 150; i <= 290; i += 14) cairns.push(placed(i, i % 28 ? 5.2 : -5.2, i, 0.85 + (i % 5) * 0.08));
buildCairns(groups.cairns, cairns);
const flags: Inst[] = [];
for (let i = 157; i <= 300; i += 11) flags.push(placed(i, i % 2 ? -3.6 : 3.6, -Math.PI / 2));
buildFlags(groups.flags, flags);
const bushes: Inst[] = [];
for (let i = 152; i <= 300; i += 5) bushes.push(placed(i, (i % 2 ? -1 : 1) * (2.9 + (i % 7) * 0.2), ((i % 3) - 1) * 0.3, 0.9 + (i % 4) * 0.12));
buildBrokenBushes(groups.bushes, bushes);

// ---------------------------------------------------------------- draw calls per type
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 4000);
function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  pipeline.resize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}

/** Draw calls and triangles of each group, measured by drawing it alone. */
function measure(): string[] {
  // Builder calls behind each group: draw calls should equal this.
  const builds = (g: THREE.Group) => `(${g.children.length} build${g.children.length > 1 ? 's' : ''})`;
  const target = new THREE.WebGLRenderTarget(64, 64);
  const only = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-600, 600, 600, -600, 1, 2000);
  cam.position.set(0, 800, 40);
  cam.lookAt(0, 0, 40);
  const out: string[] = [];
  for (const [name, group] of Object.entries(groups)) {
    only.add(group);
    renderer.info.reset();
    renderer.setRenderTarget(target);
    renderer.render(only, cam);
    out.push(`${name.padEnd(7)} ${String(renderer.info.render.calls).padStart(2)} calls  ${String(renderer.info.render.triangles).padStart(6)} tris  ${builds(group)}`);
    scene.add(group);
  }
  renderer.setRenderTarget(null);
  target.dispose();
  return out;
}

// ---------------------------------------------------------------- views
type View = 'orbit' | 'far' | 'drive' | 'near' | 'over' | 'road';
let view = (params.get('view') ?? 'orbit') as View;
let time = Number(params.get('t') ?? 0);
let frozen = params.has('still');

const target = new THREE.Vector3();
function look(i: number, ahead: number, up: number): void {
  const p = beside(i, 0);
  const q = beside(ahead, 0);
  camera.position.set(p.x, heightAt(p.x, p.z) + up, p.z);
  camera.lookAt(target.set(q.x, heightAt(q.x, q.z) + 2.5, q.z));
}
function aim(): void {
  if (view === 'far') {
    // 160 m short of the first gate.
    look(20, 180, 4);
  } else if (view === 'road') {
    // Low over the road ribbon, where z-fighting would show.
    look(96, 118, 2.6);
    camera.lookAt(target.set(road.xs[110], heightAt(road.xs[110], road.zs[110]), road.zs[110]));
  } else if (view === 'drive') look(164, 215, 2.2);
  else if (view === 'near') look(168, 184, 2.4);
  else if (view === 'over') {
    const p = beside(182, 0);
    camera.position.set(p.x + 16, heightAt(p.x, p.z) + 22, p.z - 22);
    camera.lookAt(target.set(p.x, heightAt(p.x, p.z), p.z + 8));
  } else {
    const p = beside(215, 0);
    const a = time * 0.09 + 3.6;
    camera.position.set(p.x + Math.sin(a) * 62, heightAt(p.x, p.z) + 20, p.z + Math.cos(a) * 62);
    camera.lookAt(target.set(p.x, heightAt(p.x, p.z) + 2, p.z));
  }
  camera.updateMatrixWorld();
  sky.position.copy(camera.position);
}

// ---------------------------------------------------------------- knock test
// A stand-in car driven through the right-hand stick of the first gate.
let car: Vehicle | null = null;
const ground = { heightAt, level: NaN } as unknown as Track;
function startKnock(): void {
  knock.reset();
  const stick = sticks.find((s) => s.gate.index === 180 && s.side === 'right')!;
  const dir = new THREE.Vector3(road.dxs[180], 0, road.dzs[180]);
  car = {
    p: new THREE.Vector3(stick.x, stick.y + 0.6, stick.z).addScaledVector(dir, -5),
    v: dir.clone().multiplyScalar(11),
    q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(dir.x, dir.z)),
    up: new THREE.Vector3(0, 1, 0),
    params: { mass: 1500 },
    geometry: BUGGY_GEOMETRY,
    impact: 0,
    hits: [],
  } as unknown as Vehicle;
}
let knockTime = 0;
function stepKnock(dt: number): void {
  if (!car) return;
  knockTime += dt;
  if (knockTime < 1.2) {
    car.p.addScaledVector(car.v, dt);
    car.p.y = heightAt(car.p.x, car.p.z) + 0.6;
  } else car.v.set(0, 0, 0);
  knock.update(dt, car, ground);
}

// ---------------------------------------------------------------- controls
const bar = document.getElementById('bar')!;
const buttons = new Map<View, HTMLButtonElement>();
const add = (label: string, action: () => void) => {
  const el = document.createElement('button');
  el.textContent = label;
  el.onclick = action;
  bar.appendChild(el);
  return el;
};
const show = (v: View) => {
  view = v;
  buttons.forEach((el, k) => el.classList.toggle('on', k === v));
};
for (const v of ['orbit', 'far', 'drive', 'near', 'over', 'road'] as const) buttons.set(v, add(v.toUpperCase(), () => show(v)));
const freeze = add('FREEZE CAMERA', () => freeze.classList.toggle('on', (frozen = !frozen)));
add('KNOCK A STICK', () => {
  knockTime = 0;
  startKnock();
});
add('STAND UP', () => {
  car = null;
  knock.reset();
});
show(view);
freeze.classList.toggle('on', frozen);
addEventListener('resize', resize);

resize();
const perType = measure();
const info = document.getElementById('info')!;
if (params.has('knock')) startKnock();

let last = performance.now();
function step(dt: number): void {
  if (!frozen) time += dt;
  retroUniforms.uTime.value += dt;
  stepKnock(dt);
  aim();
  smoke.update(camera.position, dt);
  renderer.info.reset();
  pipeline.render(renderer, scene, camera);
}
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  step(dt);
  const r = renderer.info.render;
  info.textContent = [
    `frame   ${r.calls} calls  ${r.triangles} tris  (all, with sky, ground and upscale)`,
    ...perType,
    `smoke animating: ${smoke.animated.length} of ${sticks.length} columns`,
  ].join('\n');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For checking from the browser console.
Object.assign(window, { marks: { step, smoke, sticks, camera, groups, perType, show, startKnock, renderer } });
