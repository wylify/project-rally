// Dev-only model viewer (garage.html), rendered with the game's own pipeline.
// ?car=<id>&yaw=<deg>  one car · ?sheet  contact sheet of the whole garage.
// It is not part of the production build.

import * as THREE from 'three';
import { BIOMES } from './biomes';
import { CARS } from './cars/specs';
import { CarModel } from './cars/model';
import { RetroPipeline, retroMaterial, retroUniforms } from './retro';
import { buildSky, colorGeo } from './stageMesh';

THREE.ColorManagement.enabled = false;

const params = new URLSearchParams(location.search);
const sheetMode = params.has('sheet');
const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
const pipeline = new RetroPipeline();
pipeline.glow = 0.2;

const b = BIOMES[0];
retroUniforms.uFogColor.value.set(b.fog);
retroUniforms.uFogNear.value = 40;
retroUniforms.uFogFar.value = 600;
retroUniforms.uSunColor.value.set(b.sun);
retroUniforms.uAmbient.value.set(b.ambient);
retroUniforms.uGroundAmb.value.set(b.groundAmb);
retroUniforms.uSkyTop.value.set(b.skyTop);
retroUniforms.uSkyHorizon.value.set(b.skyHorizon);
retroUniforms.uSunDir.value.set(0.55, 0.65, 0.5).normalize();

const scene = new THREE.Scene();
scene.add(buildSky(b));
const ground = new THREE.Mesh(colorGeo(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), 0x8a7356), retroMaterial());
ground.position.y = -0.58;
scene.add(ground);

const models = CARS.map((spec) => {
  const m = new CarModel(spec);
  m.updateRigid(new THREE.Vector3(), new THREE.Quaternion(), 0);
  m.shadow!.position.y = -0.56;
  m.root.visible = false;
  scene.add(m.root);
  return m;
});

const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 2000);
/** Camera orbiting the car; yaw 0 looks at the nose. */
function aim(yaw: number, pitch: number, dist: number): void {
  camera.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist + 0.1, Math.cos(yaw) * Math.cos(pitch) * dist);
  camera.lookAt(0, 0.08, 0);
  camera.updateMatrixWorld();
}

function draw(width: number, height: number): void {
  renderer.setSize(width, height, false);
  pipeline.resize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  pipeline.render(renderer, scene, camera);
}

/** One row per car: front three-quarter, side, rear three-quarter. */
function drawSheet(): void {
  document.body.classList.add('sheet');
  const sheet = document.getElementById('sheet') as HTMLCanvasElement;
  const cw = 640;
  const ch = 400;
  const perRow = 3;
  sheet.width = cw * perRow;
  sheet.height = ch * CARS.length;
  const ctx = sheet.getContext('2d')!;
  const views = [
    { yaw: 38, pitch: 14, dist: 8.2 },
    { yaw: 90, pitch: 4, dist: 8.2 },
    { yaw: 218, pitch: 18, dist: 8.2 },
  ];
  pipeline.verticalRes = ch;
  models.forEach((m, row) => {
    m.root.visible = true;
    views.forEach((view, col) => {
      aim(THREE.MathUtils.degToRad(view.yaw), THREE.MathUtils.degToRad(view.pitch), view.dist);
      draw(cw, ch);
      ctx.drawImage(canvas, col * cw, row * ch);
    });
    m.root.visible = false;
    ctx.font = '900 italic 28px "Arial Black", Arial';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#fff';
    const label = `${row + 1}. ${m.spec.name}`;
    ctx.strokeText(label, 16, row * ch + 38);
    ctx.fillText(label, 16, row * ch + 38);
    ctx.font = '900 15px "Arial Black", Arial';
    ctx.fillStyle = '#ffd24a';
    ctx.strokeText(m.spec.blurb.toUpperCase(), 16, row * ch + 60);
    ctx.fillText(m.spec.blurb.toUpperCase(), 16, row * ch + 60);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, row * ch, sheet.width, 2);
  });
}

function runViewer(): void {
  let index = Math.max(0, CARS.findIndex((c) => c.id === params.get('car')));
  let yaw = THREE.MathUtils.degToRad(Number(params.get('yaw') ?? 38));
  let pitch = THREE.MathUtils.degToRad(Number(params.get('pitch') ?? 13));
  let spin = !params.has('yaw');
  let night = false;
  let braking = false;
  const bar = document.getElementById('bar')!;

  const show = (i: number) => {
    index = (i + CARS.length) % CARS.length;
    models.forEach((m, k) => (m.root.visible = k === index));
    const m = models[index];
    document.getElementById('name')!.textContent = m.spec.name;
    document.getElementById('blurb')!.textContent = m.spec.blurb.toUpperCase();
    document.getElementById('info')!.textContent = `${index + 1}/${CARS.length} · ${m.triangles} triangles · drag to rotate · ← → to switch`;
    buttons.forEach((el, k) => el.classList.toggle('on', k === index));
  };

  const add = (label: string, action: (el: HTMLButtonElement) => void) => {
    const el = document.createElement('button');
    el.textContent = label;
    el.onclick = () => action(el);
    bar.appendChild(el);
    return el;
  };
  const buttons = CARS.map((c, i) => add(c.name, () => show(i)));
  add('SPIN', (el) => el.classList.toggle('on', (spin = !spin))).classList.toggle('on', spin);
  add('LIGHTS', (el) => el.classList.toggle('on', (night = !night)));
  add('BRAKE', (el) => el.classList.toggle('on', (braking = !braking)));
  add('CONTACT SHEET', () => (location.search = '?sheet'));

  addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') show(index + 1);
    if (e.key === 'ArrowLeft') show(index - 1);
  });
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY };
    spin = false;
  });
  addEventListener('pointerup', () => (drag = null));
  addEventListener('pointermove', (e) => {
    if (!drag) return;
    yaw -= (e.clientX - drag.x) * 0.008;
    pitch = Math.min(1.3, Math.max(0, pitch + (e.clientY - drag.y) * 0.005));
    drag = { x: e.clientX, y: e.clientY };
  });

  show(index);
  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (spin) yaw += dt * 0.5;
    retroUniforms.uTime.value += dt;
    const m = models[index];
    m.lightsOn = night;
    m.braking = braking;
    // Stay far enough back for narrow screens.
    aim(yaw, pitch, Math.max(8.6, 13 / (innerWidth / innerHeight)));
    draw(innerWidth, innerHeight);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

if (sheetMode) drawSheet();
else runViewer();
