// Dev-only viewer for the trail car, the Baja Bug (buggy.html), rendered like garage.html.
// The buggy orbits while each wheel cycles through its full suspension travel,
// spinning and steering. Not part of the production build.
//   ?yaw=<deg> &pitch=<deg>  a still view · ?travel=<0..1>  hold the springs
//   (0 droop, 1 bump) · ?steer=<rad> · ?knock  cracked screens · ?damage  crashed
//   · ?lights · ?low  ULTRA LOW
//   ?sheet  four fixed views in one picture.
//   ?livery=<index or id>  one of BUGGY_LIVERIES (also the LIVERY button, which
//   repaints in place) · ?liveries  every livery in one picture ·
//   ?number=0-99  a racing number on every livery (else each one's own).

import * as THREE from 'three';
import { BIOMES } from '../biomes';
import { CarModel } from '../cars/model';
import { CARS } from '../cars/specs';
import { Damage } from '../damage';
import { RetroPipeline, retroMaterial, retroUniforms } from '../retro';
import { buildSky, colorGeo } from '../stageMesh';
import { setHalfTextures } from '../textures';
import type { WheelState } from '../vehicle';
import { BUGGY_LAYOUT, BUGGY_LIVERIES, BuggyModel } from './buggy';
import { BuggyWreck } from './buggyGlass';

THREE.ColorManagement.enabled = false;

const params = new URLSearchParams(location.search);
const num = (key: string) => (params.has(key) ? Number(params.get(key)) : null);
const low = params.has('low');
setHalfTextures(low);

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
const pipeline = new RetroPipeline();
pipeline.glow = 0.2;
pipeline.verticalRes = 480;

const biome = BIOMES[0];
retroUniforms.uFogColor.value.set(biome.fog);
retroUniforms.uFogNear.value = 40;
retroUniforms.uFogFar.value = 600;
retroUniforms.uSunColor.value.set(biome.sun);
retroUniforms.uAmbient.value.set(biome.ambient);
retroUniforms.uGroundAmb.value.set(biome.groundAmb);
retroUniforms.uSkyTop.value.set(biome.skyTop);
retroUniforms.uSkyHorizon.value.set(biome.skyHorizon);
retroUniforms.uSunDir.value.set(0.55, 0.65, 0.5).normalize();

const scene = new THREE.Scene();
scene.add(buildSky(biome));
const ground = new THREE.Mesh(colorGeo(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), 0x8a7356), retroMaterial());
scene.add(ground);

let livery = Math.max(0, BUGGY_LIVERIES.findIndex((l, i) => [l.id, String(i)].includes(params.get('livery') ?? '')));
const model = new BuggyModel(BUGGY_LIVERIES[livery].colors);
// ?number=0-99 (else each livery's own).
const pickedNumber = params.has('number') ? Number(params.get('number')) : null;
const wearNumber = () => model.setNumber(pickedNumber ?? BUGGY_LIVERIES[livery].number);
wearNumber();
scene.add(model.root);

// The same counter for both, so the budget compares like with like.
const rally = CARS.map((spec) => ({ name: spec.name, tris: new CarModel(spec).triangles })).sort((a, b) => b.tris - a.tris);
const budget = Math.floor(rally[0].tris * 1.3);
const report = `baja bug ${model.triangles} triangles · heaviest rally car ${rally[0].name} ${rally[0].tris} · budget ${budget}${low ? ' (ULTRA LOW)' : ''}`;
console.log(report);

const wreck = new BuggyWreck(model);
const damage = new Damage();
/** A light blow over the windscreen and one over the rear window: both crack. */
function knock(): void {
  for (const [x, z] of [[0.35, 0.55], [-0.3, -1.35]]) {
    damage.tick(1);
    damage.apply([{ x, y: 0.9, z, nx: 0, ny: -1, nz: 0, speed: 8, kind: 'tree' }]);
  }
  wreck.apply(damage);
}
function crash(): void {
  const hit = (x: number, y: number, z: number, nx: number, nz: number) => {
    damage.tick(1);
    damage.apply([{ x, y, z, nx, ny: 0, nz, speed: 22, kind: 'tree' }]);
  };
  hit(0.4, 0, 2, 0, -1);
  hit(-0.3, 0, -2, 0, 1);
  hit(0.9, 0, 0.3, -1, 0);
  hit(0.1, 0.9, -0.1, 0, 0);
  const off = wreck.apply(damage);
  console.log(`broke off: ${off.map((p) => p.mesh?.name ?? 'glass').join(', ')}`);
}

const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 2000);
function aim(yaw: number, pitch: number, dist: number): void {
  camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
  camera.lookAt(0, -0.05, 0);
  camera.updateMatrixWorld();
}

const L = BUGGY_LAYOUT;
const wheels = [0, 1, 2, 3].map((i) => ({ wheelPos: new THREE.Vector3(), steer: 0, spin: 0, front: i < 2 }));
const body = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
let floor = 0;
const flat = {
  heightAt: () => floor,
  normalAt: (_x: number, _z: number, out: { x: number; y: number; z: number }) => {
    out.x = out.z = 0;
    out.y = 1;
  },
};

/** Poses the wheels as the physics would: `travel` 0 = full droop, 1 = full bump. */
function pose(travel: (i: number) => number, steer: number, spin: number): void {
  wheels.forEach((w, i) => {
    // As vehicle.ts: from `restLength` below the mount up to 0.02 m below it.
    const drop = L.restLength - travel(i) * (L.restLength - 0.02);
    w.wheelPos.set(i % 2 ? -L.mountX : L.mountX, L.mountY - drop, w.front ? L.frontZ : L.rearZ);
    w.steer = w.front ? steer : 0;
    w.spin = spin;
  });
  model.update(body, wheels as unknown as WheelState[]);
  model.updateShadow(flat, body.p, body.q);
}

function draw(w: number, h: number): void {
  renderer.setSize(w, h, false);
  pipeline.resize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  pipeline.render(renderer, scene, camera);
}

/** `travel` of a buggy standing still. */
const rest = (L.restLength - L.restDrop) / (L.restLength - 0.02);

const state = {
  spin: !params.has('yaw'),
  cycle: !params.has('travel'),
  lights: params.has('lights'),
  brake: false,
};
let yaw = THREE.MathUtils.degToRad(num('yaw') ?? 38);
let pitch = THREE.MathUtils.degToRad(num('pitch') ?? 13);
const info = document.getElementById('info')!;
const title = () => {
  document.getElementById('name')!.textContent = 'BAJA BUG';
  document.getElementById('blurb')!.textContent = `${BUGGY_LIVERIES[livery].name} · LONG TRAVEL · FLAT FOUR`;
};
title();
if (params.has('knock')) knock();
if (params.has('damage')) crash();

const bar = document.getElementById('bar')!;
const add = (label: string, action: () => void, on?: () => boolean) => {
  const el = document.createElement('button');
  el.textContent = label;
  const mark = () => on && el.classList.toggle('on', on());
  el.onclick = () => {
    action();
    mark();
  };
  mark();
  bar.appendChild(el);
};
add('ORBIT', () => (state.spin = !state.spin), () => state.spin);
add('SUSPENSION', () => (state.cycle = !state.cycle), () => state.cycle);
add('LIGHTS', () => (state.lights = !state.lights), () => state.lights);
add('BRAKE', () => (state.brake = !state.brake), () => state.brake);
add('LIVERY', () => {
  livery = (livery + 1) % BUGGY_LIVERIES.length;
  model.setColors(BUGGY_LIVERIES[livery].colors);
  wearNumber();
  title();
});
add('KNOCK', knock);
add('CRASH', crash);
add('REPAIR', () => {
  damage.reset();
  wreck.repair();
});
add(low ? 'FULL DETAIL' : 'ULTRA LOW', () => (location.search = low ? '' : '?low'));
add('SHEET', () => (location.search = `?sheet&livery=${livery}`));
add('LIVERIES', () => (location.search = '?liveries'));

let drag: { x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY };
  state.spin = false;
});
addEventListener('pointerup', () => (drag = null));
addEventListener('pointermove', (e) => {
  if (!drag) return;
  yaw -= (e.clientX - drag.x) * 0.008;
  pitch = Math.min(1.3, Math.max(0, pitch + (e.clientY - drag.y) * 0.005));
  drag = { x: e.clientX, y: e.clientY };
});

/** The ground under the tyres at `travel` (while cycling: under full droop). */
function setFloor(travel: number): void {
  floor = L.mountY - L.restLength + travel * (L.restLength - 0.02) - L.wheelRadius;
  ground.position.y = floor;
}

/** Four fixed views: front three-quarter, side, rear three-quarter, from above. */
function sheet(): void {
  document.body.classList.add('sheet');
  const out = document.getElementById('sheet') as HTMLCanvasElement;
  const cw = 640;
  const ch = 420;
  out.width = cw * 2;
  out.height = ch * 2;
  const ctx = out.getContext('2d')!;
  setFloor(rest);
  pose(() => rest, num('steer') ?? 0.25, 0.3);
  model.lightsOn = state.lights;
  [[38, 14], [90, 3], [222, 20], [0.1, 62]].forEach(([y, p], i) => {
    aim(THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(p), 11);
    draw(cw, ch);
    ctx.drawImage(canvas, (i % 2) * cw, Math.floor(i / 2) * ch);
  });
  ctx.font = '900 18px "Arial Black", Arial';
  ctx.fillStyle = '#fff';
  ctx.fillText(report, 12, 24);
}

/** Every livery, front and rear three-quarter, repainting the one model. */
function liveries(): void {
  document.body.classList.add('sheet');
  const out = document.getElementById('sheet') as HTMLCanvasElement;
  const cw = 640;
  const ch = 360;
  out.width = cw * 2;
  out.height = ch * BUGGY_LIVERIES.length;
  const ctx = out.getContext('2d')!;
  setFloor(rest);
  pose(() => rest, 0.25, 0.3);
  model.lightsOn = state.lights;
  BUGGY_LIVERIES.forEach((l, row) => {
    model.setColors(l.colors);
    model.setNumber(pickedNumber ?? l.number);
    [[36, 14], [214, 20]].forEach(([y, p], col) => {
      aim(THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(p), 10);
      draw(cw, ch);
      ctx.drawImage(canvas, col * cw, row * ch);
    });
    ctx.font = '900 22px "Arial Black", Arial';
    ctx.fillStyle = '#fff';
    ctx.fillText(l.name, 14, row * ch + 30);
  });
}

let time = 0;
let spin = 0;
let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.spin) yaw += dt * 0.4;
  if (state.cycle) {
    time += dt;
    spin += dt * 4;
  }
  retroUniforms.uTime.value += dt;
  wreck.update(dt, state.cycle ? 12 : 0);
  const held = num('travel') ?? rest;
  setFloor(state.cycle ? 0 : held);
  // Each corner on its own phase, so droop and bump show side by side.
  pose((i) => (state.cycle ? 0.5 - 0.5 * Math.cos(time * 2 + (i * Math.PI) / 2) : held), num('steer') ?? (state.cycle ? Math.sin(time * 0.9) * 0.55 : 0), spin);
  model.lightsOn = state.lights;
  model.braking = state.brake;
  info.textContent = `${report} · drag to rotate`;
  aim(yaw, pitch, Math.max(10.5, 15 / (innerWidth / innerHeight)));
  draw(innerWidth, innerHeight);
  requestAnimationFrame(frame);
}

if (params.has('liveries')) liveries();
else if (params.has('sheet')) sheet();
else requestAnimationFrame(frame);

// For checks from the console.
Object.assign(window, { buggy: { model, wheels, damage, wreck, pose, rally, liveries: BUGGY_LIVERIES } });
