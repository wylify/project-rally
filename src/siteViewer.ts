// Dev-only viewer of the factory kit (sites.html), drawn with the game's own
// pipeline. Not part of the production build.
// ?b=<sample number>  ?view=orbit|drive|street|inside  ?time=morning|noon|golden|sunset|night
// ?weather=clear|cloudy|fog|precip  ?season=summer|winter|...  ?biome=ironworks|docks  ?still
// Drag to turn, wheel to move closer; in DRIVE the camera follows the building's lane as the game's does.

import * as THREE from 'three';
import { BIOMES } from './biomes';
import type { Season } from './biomes';
import { onGround } from './ground';
import { Precip } from './precip';
import { RetroPipeline, retroMaterial, retroUniforms } from './retro';
import { applySeason } from './seasons';
import { SiteMesh, envOf, siteSolids } from './siteKit';
import { lanesOf } from './siteKitPlan';
import { isWorks } from './siteLevels';
import { deepHall, layout, sampleWorks, samples, typeSamples } from './siteSamples';
import { WorksMesh, worksLoose, worksSolids } from './siteWorksMesh';
import { knock } from './knock';
import type { SiteBuilding, SiteWorks } from './siteTypes';
import { without } from './sunPatches';
import { coolingTower, blastFurnace, chimney, gantry, gasHolder, pylon, silos } from './siteLandmarks';
import { Skin } from './siteSkin';
import { addSkins } from './siteKit';
import { Industry } from './industry';
import { Stage } from './stage';
import { buildSky, buildStageScene } from './stageMesh';
import { specById, withLevels } from './tracks';
import { applyConditions, conditionsFor } from './weather';
import type { TimeOfDay, Weather } from './weather';

THREE.ColorManagement.enabled = false;

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
renderer.info.autoReset = false;
const pipeline = new RetroPipeline();
pipeline.verticalRes = Number(params.get('res') ?? 320);
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 2600);
const set = params.get('set') ?? 'old';
/** A whole works: the one made by hand, or one written out as JSON (`?set=works&file=...`: a SiteWorks with `buildings`). */
let whole: { works: SiteWorks; buildings: SiteBuilding[] } | null = null;
if (set === 'works') {
  const file = params.get('file');
  if (file) {
    const q = await (await fetch(file)).json();
    whole = { works: q, buildings: q.buildings };
  } else whole = sampleWorks();
}
/** A real stage (`?set=stage&id=trial-steelworks`), looked at along its road with `sites.way`. */
let real: Stage | null = null;
let pieces: Industry | null = null;
let lastAt = -1e9;
const list = set === 'stage' ? [samples()[0]] : whole ? whole.buildings : set === 'types' ? layout([deepHall(0), ...typeSamples(2)], 6) : layout(samples());

type View = 'orbit' | 'drive' | 'street' | 'inside';
const state = {
  b: Number(params.get('b') ?? 0),
  view: (params.get('view') ?? 'orbit') as View,
  time: (params.get('time') ?? 'morning') as TimeOfDay,
  weather: (params.get('weather') ?? 'clear') as Weather,
  season: (params.get('season') ?? 'summer') as Season,
  yaw: 0.7,
  pitch: 0.32,
  dist: 62,
  at: 0,
  still: params.has('still'),
  solids: false,
};

let scene = new THREE.Scene();
let sites: SiteMesh[] = [];
let works: WorksMesh | null = null;
let sky: THREE.Object3D;
const precip = new Precip();
let raining = false;

const solidMesh = new THREE.Group();

function build(): void {
  works?.dispose();
  works = null;
  for (const s of sites) s.dispose();
  scene = new THREE.Scene();
  const spec = set === 'stage' ? withLevels(specById(params.get('id') ?? 'trial-steelworks')!) : null;
  const raw = applySeason(BIOMES.find((b) => b.id === (spec?.biome ?? params.get('biome') ?? 'ironworks'))!, state.season);
  const b = applyConditions(raw, conditionsFor(raw, state.time, state.weather));
  const u = retroUniforms;
  u.uNight.value = b.night ? 1 : 0;
  u.uFogColor.value.set(b.fog);
  u.uFogNear.value = b.fogNear;
  u.uFogFar.value = b.fogFar;
  u.uSunColor.value.set(b.sun);
  u.uAmbient.value.set(b.ambient);
  u.uGroundAmb.value.set(b.groundAmb);
  u.uSkyTop.value.set(b.skyTop);
  u.uSkyHorizon.value.set(b.skyHorizon);
  u.uSunDir.value.set(...b.sunDir).normalize();
  u.uHead.value = b.headlights ?? 0;
  renderer.setClearColor(b.fog);
  pipeline.setLight(b.sun, b.ambient, b.night ? 0 : Math.max(0.15, 1 - b.cloudiness * 0.8) * (b.groundKind === 'snow' ? 0.5 : 1));
  sky = buildSky(b);
  scene.add(sky);
  if (spec) {
    knock.clear();
    real = new Stage(b, spec);
    const g = buildStageScene(real);
    pieces = new Industry(real, b, spec.seed);
    scene.add(g, pieces.root);
    sites = [];
    raining = !!b.precip;
    precip.set(b.precip ?? null, new THREE.Color(b.fog).lerp(new THREE.Color(0xffffff), 0.3));
    if (raining) scene.add(precip.points);
    return;
  }
  const env = envOf(b);
  const t0 = performance.now();
  if (whole) {
    works = new WorksMesh(whole.works, whole.buildings, env, { knock });
    scene.add(works.group);
    works.ready();
    sites = whole.buildings.map((b) => works!.halls.find((h) => h.b === b)!);
  } else sites = list.map((q) => new SiteMesh(q, env));
  times.first = performance.now() - t0;
  if (!whole) for (const s of sites) scene.add(s.group);
  // Ground, and a road along every lane.
  const flat = (w: number, d: number, x: number, z: number, y: number, hex: number, layer: number) => {
    const g = new THREE.PlaneGeometry(w, d, Math.ceil(w / 30), Math.ceil(d / 30)).rotateX(-Math.PI / 2).translate(x, y, z);
    const c = new THREE.Color(hex);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat(), 3));
    scene.add(new THREE.Mesh(g, onGround(retroMaterial(), layer)));
  };
  // (Cut away over basements.)
  let earth: [number, number][][] = [[[-800, -1000], [800, -1000], [800, 600], [-800, 600]]];
  for (const q of list) if (q.basement) earth = without(earth, [[q.x - q.w / 2, q.z - q.d / 2], [q.x + q.w / 2, q.z - q.d / 2], [q.x + q.w / 2, q.z + q.d / 2], [q.x - q.w / 2, q.z + q.d / 2]]);
  // (A works brings its own ground: only the country round it, well below.)
  if (whole) earth = [];
  if (whole) flat(1600, 1600, 0, 0, Math.min(...whole.works.areas.map((a) => a.y)) - 6, b.groundKind === 'snow' ? 0xe8eef4 : b.groundColor, 0);
  for (const o of earth) {
    const [xs, zs] = [o.map((e) => e[0]), o.map((e) => e[1])];
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    flat(x1 - x0, z1 - z0, (x0 + x1) / 2, (z0 + z1) / 2, -0.06, b.groundKind === 'snow' ? 0xe8eef4 : b.groundColor, 0);
  }
  for (const q of list) {
    if (!q.lane || isWorks(q)) continue;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const pts = lanesOf(q).flatMap((l, i) => l.pts.slice(i ? 1 : 0).map((p) => ({ ...p })));
    const [first, last] = [pts[0], pts[pts.length - 1]];
    pts.unshift({ ...first, z: first.z - 40 });
    if (last.y < 0.1) pts.push({ ...last, z: last.z + 40 });
    pts.forEach((p, i) => {
      const [a, c] = [pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]];
      const l = Math.hypot(c.x - a.x, c.z - a.z) || 1;
      const [nx, nz] = [(c.z - a.z) / l, -(c.x - a.x) / l];
      for (const sd of [-1, 1]) {
        pos.push(q.x + p.x + nx * sd * p.half, q.y + p.y + 0.04, q.z + p.z + nz * sd * p.half);
        col.push(0.33, 0.33, 0.35);
      }
      if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, onGround(retroMaterial({ side: THREE.DoubleSide }), 1)));
  }
  // Landmarks at the far end, near enough to look at.
  const [sk, dec] = [new Skin(), new Skin()];
  const z = whole ? 420 : 150;
  coolingTower(sk, -260, 0, z, 95, 34, 0xb8b4aa);
  coolingTower(sk, -170, 0, z + 20, 88, 32, 0xa8a69e, true);
  chimney(sk, -110, 0, z, 90, 4.4, { kind: 'concrete', hex: 0xb0aca4, rings: true, seg: 16 });
  chimney(sk, -92, 0, z, 46, 2.6, { kind: 'brick', hex: 0x9a5440, base: 6.6 });
  gasHolder(sk, -40, 0, z, 24, 34, 0x7f97a0);
  sk.at(30, 0, z, 0);
  blastFurnace(sk, 46, env.night);
  sk.at(100, 0, z, 0);
  gantry(sk, 30, 26, 22, 0x3f7a9a);
  sk.at(160, 0, z, 0.4);
  pylon(sk, 44, 0x7a8084);
  sk.at(200, 0, z, 0);
  silos(sk, 5, 4.6, 26, 0xc0bcb0);
  addSkins(scene, env, sk, dec);
  raining = !!b.precip;
  precip.set(b.precip ?? null, new THREE.Color(b.fog).lerp(new THREE.Color(0xffffff), b.night ? 0.15 : 0.45));
  if (raining) scene.add(precip.points);
  if (state.solids) showSolids();
  scene.add(solidMesh);
}

function showSolids(): void {
  solidMesh.clear();
  const s = whole ? worksSolids(whole.works, whole.buildings) : siteSolids(list[state.b]);
  for (const q of s) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(q.hw * 2, q.y1 - q.y0, q.hd * 2), new THREE.MeshBasicMaterial({ color: 0xff40a0, wireframe: true }));
    m.position.set(q.x, (q.y0 + q.y1) / 2, q.z);
    m.rotation.y = q.rot;
    solidMesh.add(m);
  }
}

/** A point `s` metres along a building's lane, from 45 m before it, in the world. */
function along(s: number): THREE.Vector3 {
  const q = list[state.b];
  const pts = q.lane ? lanesOf(q).flatMap((l) => l.pts).map((p) => new THREE.Vector3(p.x, p.y, p.z)) : [new THREE.Vector3(0, 0, -q.d / 2), new THREE.Vector3(0, 0, q.d / 2)];
  pts.unshift(pts[0].clone().add(new THREE.Vector3(0, 0, -45)));
  pts.push(pts[pts.length - 1].clone().add(new THREE.Vector3(0, 0, 30)));
  for (let i = 0; i + 1 < pts.length; i++) {
    const l = pts[i].distanceTo(pts[i + 1]);
    if (s <= l || i + 2 === pts.length) return pts[i].clone().lerp(pts[i + 1], Math.min(1, s / l)).add(new THREE.Vector3(q.x, q.y, q.z));
    s -= l;
  }
  return pts[0];
}

function aim(): void {
  const q = list[state.b];
  if (state.view === 'drive') {
    const c = along(state.at);
    const from = along(Math.max(0, state.at - 5.4));
    camera.position.set(from.x, from.y + 2.1, from.z);
    camera.lookAt(c.x, c.y + 1.1, c.z);
    const u = retroUniforms;
    u.uHeadPos.value.set(c.x, c.y + 0.7, c.z);
    u.uHeadDir.value.copy(c).sub(from).normalize();
    u.uHeadSide.value.set(u.uHeadDir.value.z, 0, -u.uHeadDir.value.x);
    return;
  }
  const r = state.view === 'inside' ? 0.01 : state.dist;
  const y = state.view === 'inside' ? 2 + state.dist * 0.04 : q.h * 0.42;
  const [cp, sp] = [Math.cos(state.pitch), Math.sin(state.pitch)];
  camera.position.set(q.x + Math.sin(state.yaw) * cp * r, Math.max(1, q.y + y + sp * r), q.z + Math.cos(state.yaw) * cp * r);
  camera.lookAt(q.x - (state.view === 'inside' ? Math.sin(state.yaw) : 0), q.y + y - (state.view === 'inside' ? state.pitch - 0.3 : 0), q.z - (state.view === 'inside' ? Math.cos(state.yaw) : 0));
  if (state.view === 'street') {
    camera.position.set(q.x + 38, 2.4, q.z + 60);
    camera.lookAt(q.x - 30 * Math.sin(state.yaw), 4, q.z - 60);
  }
}

const times = { first: 0 };
const bar = document.getElementById('bar')!;
const info = document.getElementById('info')!;
const button = (label: () => string, act: () => void) => {
  const e = document.createElement('button');
  const paint = () => (e.textContent = label());
  e.onclick = () => (act(), document.querySelectorAll('#bar button').forEach((q) => (q as unknown as { paint(): void }).paint()));
  (e as unknown as { paint(): void }).paint = paint;
  paint();
  bar.append(e);
};
const next = <T>(a: readonly T[], v: T): T => a[(a.indexOf(v) + 1) % a.length];
button(() => '◀', () => (state.b = (state.b + list.length - 1) % list.length));
button(() => `${(list[state.b].type ?? '').toUpperCase()} ${list[state.b].look.toUpperCase()} · ${list[state.b].roof.toUpperCase()} (${state.b})`, () => {});
button(() => '▶', () => (state.b = (state.b + 1) % list.length));
button(() => `VIEW: ${state.view.toUpperCase()}`, () => (state.view = next(['orbit', 'drive', 'inside', 'street'] as const, state.view)));
button(() => state.time.toUpperCase(), () => ((state.time = next(['morning', 'noon', 'golden', 'sunset', 'night'] as const, state.time)), build()));
button(() => state.weather.toUpperCase(), () => ((state.weather = next(['clear', 'cloudy', 'fog', 'precip'] as const, state.weather)), build()));
button(() => state.season.toUpperCase(), () => ((state.season = next(['summer', 'winter', 'autumn'] as Season[], state.season)), build()));
button(() => (state.solids ? 'COLLIDERS ON' : 'COLLIDERS'), () => ((state.solids = !state.solids), state.solids ? showSolids() : solidMesh.clear()));

let drag = false;
canvas.onpointerdown = (e) => ((drag = true), canvas.setPointerCapture(e.pointerId));
canvas.onpointerup = () => (drag = false);
canvas.onpointermove = (e) => {
  if (!drag) return;
  state.yaw -= e.movementX * 0.006;
  state.pitch = Math.max(-0.4, Math.min(1.4, state.pitch + e.movementY * 0.005));
};
canvas.onwheel = (e) => (state.dist = Math.max(4, Math.min(500, state.dist * (1 + Math.sign(e.deltaY) * 0.09))));

function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  pipeline.resize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
build();

let fixed: number[] | null = null;
let count = [0, 0];
function step(dt: number): void {
  retroUniforms.uTime.value += dt;
  if (state.view === 'drive' && !state.still) state.at = (state.at + dt * 13) % 160;
  if (fixed) {
    camera.position.set(fixed[0], fixed[1], fixed[2]);
    camera.lookAt(fixed[3], fixed[4], fixed[5]);
  } else aim();
  sky.position.copy(camera.position);
  if (real) {
    const g = scene.children.find((c) => c.userData.terrain);
    g?.userData.terrain.prime(camera.position.x, camera.position.z);
    while (g?.userData.sites?.ready());
    g?.userData.sites?.update(camera.position);
    let [at, best] = [0, Infinity];
    for (let i = 0; i < real.xs.length; i += 4) {
      const d = (real.xs[i] - camera.position.x) ** 2 + (real.zs[i] - camera.position.z) ** 2;
      if (d < best) [at, best] = [i, d];
    }
    // (Its stretches are made a little in each frame: enough of them for a picture at once.)
    if (Math.abs(at - lastAt) > 40) for (let k = 0; k < 400; k++) pieces?.update(0, at, camera.position);
    lastAt = at;
    pieces?.update(0.016, at, camera.position);
  }
  if (works) works.update(camera.position);
  else for (const s of sites) s.update(camera.position);
  if (raining) precip.update(camera.position);
  renderer.info.reset();
  pipeline.render(renderer, scene, camera);
  count = [renderer.info.render.calls, renderer.info.render.triangles];
}
let last = performance.now();
function frame(now: number): void {
  step(Math.min(0.05, (now - last) / 1000));
  last = now;
  const s = sites[state.b] ?? { triangles: [] };
  info.textContent = `${count[0]} calls  ${count[1]} tris in view\nthis one: near ${s.triangles[0] ?? '-'}  mid ${s.triangles[1] ?? '-'}  far ${s.triangles[2] ?? '-'} tris`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// For scripts driving the page.
Object.assign(window, {
  sites: {
    state, list, step, build, renderer, camera,
    get meshes() { return sites; },
    get works() { return works; },
    get whole() { return whole; },
    get real() { return real; },
    worksLoose,
    get count() { return count; },
    get times() { return times; },
    /** Looks from one point at another (building `b`'s own frame, all unturned here), and draws. */
    look(b: number, v: number[] | null, n = 3) {
      state.b = b;
      const q = whole || real ? { x: 0, y: 0, z: 0 } : list[b];
      fixed = v && [v[0] + q.x, v[1] + q.y, v[2] + q.z, v[3] + q.x, v[4] + q.y, v[5] + q.z];
      if (v && whole) for (const h of sites) (Math.hypot(h.b.x - v[0], h.b.z - v[2]) < 110) && h.prepare(0);
      else if (v && !real) sites[b].prepare(0);
      for (let i = 0; i < n; i++) step(0.016);
      return [...count];
    },
    shot() { step(0); return canvas.toDataURL('image/jpeg', 0.92); },
    /** Looks along the way of a works from `at` (0-1), as the car's camera does. */
    way(at: number) {
      const W = real ? Array.from(real.xs, (x, k) => [x, real!.ys[k], real!.zs[k]]) : whole!.works.wear;
      const i = Math.min(W.length - 12, Math.round(at * W.length));
      let [k, d] = [i, 0];
      while (k > 0 && d < 5.4) d += Math.hypot(W[k][0] - W[k - 1][0], W[k][2] - W[k - 1][2]), k--;
      let [f, e] = [i, 0];
      while (f + 1 < W.length && e < 7) e += Math.hypot(W[f + 1][0] - W[f][0], W[f + 1][2] - W[f][2]), f++;
      return [W[k][0], W[k][1] + 2.2, W[k][2], W[f][0], W[f][1] + 0.9, W[f][2]];
    },
    /** Many looks on one sheet, `cols` side by side, each `w` pixels wide. */
    sheet(shots: { b: number; v: number[]; t?: string }[], cols = 3, w = 640) {
      const h = Math.round((w * canvas.height) / canvas.width);
      const out = document.createElement('canvas');
      [out.width, out.height] = [cols * w, Math.ceil(shots.length / cols) * h];
      const g = out.getContext('2d')!;
      g.font = 'bold 15px Arial';
      shots.forEach((q, i) => {
        this.look(q.b, q.v);
        const [x, y] = [(i % cols) * w, Math.floor(i / cols) * h];
        g.drawImage(canvas, x, y, w, h);
        g.fillStyle = '#000';
        g.fillText(q.t ?? '', x + 7, y + 19);
        g.fillStyle = '#fff';
        g.fillText(q.t ?? '', x + 6, y + 18);
      });
      return out.toDataURL('image/jpeg', 0.88);
    },
    /** Changes light, weather or season and builds everything again. */
    set(o: Partial<typeof state>) { Object.assign(state, o); build(); },
  },
});
