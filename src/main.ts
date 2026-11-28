// Game shell: menus, stage lifecycle, fixed-timestep loop with interpolation,
// HUD, ghosts, co-driver calls and the tuning panel.

import * as THREE from 'three';
import GUI from 'lil-gui';
import { BIOMES, Biome } from './biomes';
import { Stage } from './stage';
import { buildSky, buildStageScene } from './stageMesh';
import { RetroPipeline, retroUniforms } from './retro';
import { Vehicle, defaultParams, DriveInput } from './vehicle';
import { CarMesh, LIVERIES } from './carMesh';
import { CAM_LABEL, CAM_MODES, CamMode, ChaseCamera } from './camera';
import { Input } from './input';
import { CarAudio } from './audio';
import { Dust } from './particles';
import { CHANGELOG, VERSION, markSeen, unseenReleases } from './version';
import type { Release } from './version';
import { Precip } from './precip';
import { TIMES, TIME_LABEL, WEATHERS, WEATHER_LABEL, applyConditions, conditionsFor, randomConditions } from './weather';
import type { Conditions, TimeOfDay, Weather } from './weather';
import { GhostRecorder, loadBest, sampleGhost, saveBest, BestRun } from './ghost';
import { BindingDetector, REMAP_STEPS, clearMapping, describeBinding, firstPad, padName, saveMapping } from './gamepad';
import { PadMapping, saveSettings, settings, TouchSteer } from './settings';
import { canInstall, install, onInstallChange } from './install';
import { applyUpdate, initServiceWorker, onUpdateReady, updateAvailable } from './update';
import { exportSave, importSave, isPersisted, requestPersistence } from './save';

THREE.ColorManagement.enabled = false;

const PHYSICS_HZ = 120;
const DT = 1 / PHYSICS_HZ;

type State = 'menu' | 'countdown' | 'running' | 'finished' | 'paused';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function fmt(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

function fmtDelta(d: number): string {
  return (d < 0 ? '−' : '+') + Math.abs(d).toFixed(2);
}

// ------------------------------------------------------------------ renderer
const canvas = $<HTMLCanvasElement>('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
const pipeline = new RetroPipeline();
const scene = new THREE.Scene();
const chase = new ChaseCamera(innerWidth / innerHeight);
const input = new Input();
const audio = new CarAudio();

function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  pipeline.resize(innerWidth, innerHeight);
  chase.camera.aspect = innerWidth / innerHeight;
  chase.camera.updateProjectionMatrix();
  dust.setScale(pipeline.verticalRes * 0.85);
  precip.setScale(pipeline.verticalRes);
}

// ------------------------------------------------------------------ world state
let state: State = 'menu';
let stage: Stage | null = null;
let stageGroup: THREE.Group | null = null;
let sky: THREE.Mesh | null = null;
const car = new Vehicle();
// One mesh per livery so each biome can use a colour that stands out.
const carMeshes = LIVERIES.map((l) => new CarMesh(l));
let carMesh = carMeshes[0];
const BIOME_LIVERY: Record<string, number> = { forest: 0, alpine: 2, desert: 1 };
const ghostMesh = new CarMesh({ body: 0x8fe0ff, stripe: 0xffffff, accent: 0x8fe0ff }, 0.4);
ghostMesh.root.visible = false;
const dust = new Dust(0xc8b090);
for (const m of carMeshes) {
  m.root.visible = false;
  scene.add(m.root);
}
const precip = new Precip();
scene.add(ghostMesh.root, dust.points, precip.points);
let cond: Conditions | null = null;
let world: Biome = BIOMES[0]; // the current biome as dressed for the conditions

let raceTime = 0;
let countdown = 0;
let progress = 0;
let lastGood = 0;
let splitIdx = 0;
let splits: number[] = [];
let splitMsgTimer = 0;
let best: BestRun | null = null;
let stuckTimer = 0;
let waterTimer = 0;
let voiceOn = true;
let lastCalled = -1;
const recorder = new GhostRecorder();
const prevP = new THREE.Vector3();
const prevQ = new THREE.Quaternion();
const renderP = new THREE.Vector3();
const renderQ = new THREE.Quaternion();
const ghostQ = new THREE.Quaternion(); // separate, so the ghost never overwrites the car's pose
let acc = 0;
let currentBiome: Biome = BIOMES[0];

function disposeGroup(g: THREE.Object3D): void {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
}

// Graphics presets: render height, scenery density and glow.
const GFX = {
  high: { res: 448, density: 1, glow: 0.35, label: 'HIGH' },
  low: { res: 320, density: 0.45, glow: 0, label: 'LOW (faster)' },
} as const;

function applyGraphics(rebuild: boolean): void {
  const g = GFX[settings.graphics];
  pipeline.verticalRes = g.res;
  pipeline.glow = g.glow;
  retroCfg.resolution = g.res;
  resize();
  if (rebuild && stage && stageGroup) {
    scene.remove(stageGroup);
    disposeGroup(stageGroup);
    stageGroup = buildStageScene(stage, g.density);
    scene.add(stageGroup);
  }
}

/** Conditions for a run from the menu choices (rolling any RANDOM ones). */
function pickConditions(b: Biome): Conditions {
  const r = randomConditions(b);
  const time = settings.timeOfDay === 'random' ? r.time : (settings.timeOfDay as TimeOfDay);
  const weather = settings.weather === 'random' ? r.weather : (settings.weather as Weather);
  return conditionsFor(b, time, weather);
}

function loadStage(b: Biome): void {
  if (stageGroup) {
    scene.remove(stageGroup);
    disposeGroup(stageGroup);
  }
  if (sky) {
    scene.remove(sky);
    disposeGroup(sky);
  }
  currentBiome = b; // the undressed biome: records and NEXT STAGE use it
  carMesh.root.visible = false;
  carMesh = carMeshes[BIOME_LIVERY[b.id] ?? 0];
  carMesh.root.visible = true;
  cond = pickConditions(b);
  const base = b;
  b = world = applyConditions(base, cond);
  stage = new Stage(b);
  stageGroup = buildStageScene(stage, GFX[settings.graphics].density);
  scene.add(stageGroup);
  sky = buildSky(b);
  retroUniforms.uNight.value = b.night ? 1 : 0;
  retroUniforms.uHead.value = 0;
  carMeshes.forEach((m) => (m.lightsOn = (b.headlights ?? 0) > 0));
  precip.set(b.precip ?? null, new THREE.Color(b.fog).lerp(new THREE.Color(0xffffff), b.night ? 0.15 : 0.45));
  scene.add(sky);
  retroUniforms.uFogColor.value.set(b.fog);
  retroUniforms.uFogNear.value = b.fogNear;
  retroUniforms.uFogFar.value = b.fogFar;
  retroUniforms.uSunColor.value.set(b.sun);
  retroUniforms.uAmbient.value.set(b.ambient);
  retroUniforms.uGroundAmb.value.set(b.groundAmb);
  retroUniforms.uSkyTop.value.set(b.skyTop);
  retroUniforms.uSkyHorizon.value.set(b.skyHorizon);
  retroUniforms.uSunDir.value.set(...b.sunDir).normalize();
  renderer.setClearColor(b.fog);
  chase.camera.far = b.fogFar * 2.4;
  chase.camera.updateProjectionMatrix();
  dust.color = new THREE.Color(b.roadColor).lerp(new THREE.Color(0xffffff), 0.3).getHex();
  $('stageName').innerHTML = `${b.name.toUpperCase()} · ${((stage.finishIndex - stage.startIndex) / 1000).toFixed(2)} KM<br><span class="cond">${cond.label} · ${cond.grip}</span>`;
  const prog = $('progress');
  prog.querySelectorAll('b').forEach((e) => e.remove());
  for (const c of stage.checkpoints) {
    const m = document.createElement('b');
    m.style.left = `${((c - stage.startIndex) / (stage.finishIndex - stage.startIndex)) * 100}%`;
    prog.appendChild(m);
  }
}

/** iOS only grants motion access from a tap, and again after each reload. */
function askTilt(): void {
  if (input.source !== 'touch') return;
  if (settings.touchSteer === 'tilt') void input.touch.requestTilt();
  goFullscreen();
}

/** On phones in a browser tab (not installed), use the whole screen in landscape. */
function goFullscreen(): void {
  const standalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
  const el = document.documentElement;
  if (standalone || document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => {});
}
let tiltWarned = false;

function startRun(): void {
  if (!stage) return;
  askTilt();
  tiltWarned = false;
  car.reset(stage, stage.startIndex);
  prevP.copy(car.p);
  prevQ.copy(car.q);
  chase.snap();
  dust.clear();
  raceTime = 0;
  countdown = 3.2;
  progress = lastGood = stage.startIndex;
  splitIdx = 0;
  splits = [];
  splitMsgTimer = 0;
  lastCalled = -1;
  stuckTimer = 0;
  best = loadBest(currentBiome.id);
  recorder.reset();
  state = 'countdown';
  acc = 0;
  showOverlay(null);
  $('hud').classList.remove('hidden');
  $('split').textContent = '';
  audio.start();
}

// ------------------------------------------------------------------ menus
interface MenuItem {
  label: string;
  sub?: string;
  action: () => void;
}
let menuItems: MenuItem[] = [];
let menuSel = 0;
let menuEl: HTMLElement | null = null;

type OverlayId = 'menu' | 'pause' | 'results' | 'settings' | 'remap' | 'whatsnew';
function showOverlay(id: OverlayId | null): void {
  for (const o of ['menu', 'pause', 'results', 'settings', 'remap', 'whatsnew']) $(o).classList.toggle('hidden', o !== id);
  updateTouchVisibility();
}

/** Back action for the current sub-menu (settings), if any. */
let menuBack: (() => void) | null = null;

function setMenu(container: HTMLElement, items: MenuItem[], sel = 0): void {
  menuItems = items;
  menuSel = Math.min(sel, items.length - 1);
  menuEl = container;
  renderMenu();
}

function renderMenu(): void {
  if (!menuEl) return;
  menuEl.innerHTML = '';
  menuItems.forEach((it, i) => {
    const d = document.createElement('div');
    d.className = 'item';
    d.innerHTML = `<span>${it.label}</span><small>${it.sub ?? ''}</small>`;
    d.onmouseenter = () => {
      menuSel = i;
      highlightMenu();
    };
    d.onclick = () => it.action();
    menuEl!.appendChild(d);
  });
  highlightMenu();
}

function highlightMenu(): void {
  menuEl?.querySelectorAll('.item').forEach((e, i) => {
    e.classList.toggle('sel', i === menuSel);
    if (i === menuSel) e.scrollIntoView({ block: 'nearest' });
  });
}

/** Release notes screen; `back` returns to where it was opened from. */
function openWhatsNew(releases: Release[], back: () => void): void {
  menuBack = back;
  showOverlay('whatsnew');
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  $('whatsNewBody').innerHTML = releases
    .map((r) => `<div class="release"><h3>v${r.version} · ${esc(r.title)}</h3><div class="date">${r.date}</div><ul>${r.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>`)
    .join('');
  markSeen();
  setMenu($('whatsNewList'), [{ label: 'CONTINUE', action: back }]);
}

function reopenMain(label: string): void {
  openMainMenu(label);
}

/** Forecast shown under each stage in the menu. */
function forecast(b: Biome): string {
  if (settings.timeOfDay === 'random' || settings.weather === 'random') return 'random conditions';
  const c = conditionsFor(b, settings.timeOfDay as TimeOfDay, settings.weather as Weather);
  return `${c.tempC}°C ${c.precip ? c.precip.toUpperCase() : ''} · ${c.grip}`.replace('  ', ' ');
}

function openMainMenu(sel: number | string = 0): void {
  state = 'menu';
  menuBack = null;
  $('hud').classList.add('hidden');
  showOverlay('menu');
  updateHelp();
  const stages: MenuItem[] = BIOMES.map((b) => {
      const bst = loadBest(b.id);
      return {
        label: b.name.toUpperCase(),
        sub: `${bst ? `best ${fmt(bst.time)}` : 'no time set'} · ${forecast(b)}`,
        action: () => {
          askTilt(); // first, while still inside the tap (iOS requirement)
          void requestPersistence(); // inside a tap too, for browsers that ask the player
          loadStage(b);
          startRun();
        },
      };
    });
  stages.push(
    {
      label: 'TIME OF DAY',
      sub: settings.timeOfDay === 'random' ? 'RANDOM' : TIME_LABEL[settings.timeOfDay as TimeOfDay],
      action: () => {
        settings.timeOfDay = cycle<string>([...TIMES, 'random'], settings.timeOfDay);
        saveSettings();
        reopenMain('TIME OF DAY');
      },
    },
    {
      label: 'WEATHER',
      sub: settings.weather === 'random' ? 'RANDOM' : WEATHER_LABEL[settings.weather as Weather],
      action: () => {
        settings.weather = cycle<string>([...WEATHERS, 'random'], settings.weather);
        saveSettings();
        reopenMain('WEATHER');
      },
    },
    { label: 'SETTINGS', sub: 'controls', action: () => openSettings(openMainMenu) },
    { label: "WHAT'S NEW", sub: `v${VERSION}`, action: () => openWhatsNew(CHANGELOG.slice(0, 3), () => openMainMenu("WHAT'S NEW")) },
  );
  const update = updateAvailable();
  if (update)
    stages.push({
      label: 'UPDATE READY',
      sub: `restart into ${update}`,
      action: () => {
        toast('Updating…');
        applyUpdate();
      },
    });
  if (canInstall()) {
    stages.push({
      label: 'INSTALL APP',
      sub: 'play offline, full screen',
      action: () => {
        void install().then((msg) => {
          if (msg) toast(msg);
          if (state === 'menu') reopenMain(canInstall() ? 'INSTALL APP' : "WHAT'S NEW");
        });
      },
    });
  }
  setMenu($('stageList'), stages, typeof sel === 'string' ? Math.max(0, stages.findIndex((i) => i.label === sel)) : sel);
}

function openPause(): void {
  state = 'paused';
  menuBack = resume;
  input.touch.release();
  showOverlay('pause');
  setMenu($('pauseList'), [
    { label: 'RESUME', action: resume },
    { label: 'RESTART STAGE', action: startRun },
    { label: 'SETTINGS', action: () => openSettings(openPause) },
    { label: 'QUIT TO MENU', action: openMainMenu },
  ]);
}

let pausedFrom: State = 'running';
function resume(): void {
  state = pausedFrom;
  menuBack = null;
  showOverlay(null);
}

// ------------------------------------------------------------------ settings
const STEER_LABEL: Record<TouchSteer, string> = { drag: 'DRAG', buttons: 'BUTTONS', tilt: 'TILT' };
const CURVES: [number, string][] = [
  [1, 'LINEAR'],
  [1.35, 'SMOOTH'],
  [1.8, 'PRECISE'],
];
const cycle = <T,>(list: T[], cur: T): T => list[(list.indexOf(cur) + 1) % list.length];

function openSettings(back: () => void, sel: number | string = 0): void {
  menuBack = back;
  showOverlay('settings');
  const pad = firstPad();
  const reopen = (label: string) => () => openSettings(back, label);
  const items: MenuItem[] = [
    {
      label: 'CAMERA',
      sub: CAM_LABEL[chase.mode],
      action: () => {
        setCamera(CAM_MODES[(CAM_MODES.indexOf(chase.mode) + 1) % CAM_MODES.length], false);
        reopen('CAMERA')();
      },
    },
    {
      label: 'GRAPHICS',
      sub: GFX[settings.graphics].label,
      action: () => {
        settings.graphics = settings.graphics === 'high' ? 'low' : 'high';
        saveSettings();
        applyGraphics(true);
        reopen('GRAPHICS')();
      },
    },
    {
      label: 'OVERSTEER ASSIST',
      sub: settings.driftAssist ? 'ON (arcade)' : 'OFF (sim)',
      action: () => {
        settings.driftAssist = !settings.driftAssist;
        applyDriftSetting();
        saveSettings();
        reopen('OVERSTEER ASSIST')();
      },
    },
    {
      label: 'TOUCH STEERING',
      sub: STEER_LABEL[settings.touchSteer],
      action: async () => {
        settings.touchSteer = cycle<TouchSteer>(['drag', 'buttons', 'tilt'], settings.touchSteer);
        if (settings.touchSteer === 'tilt') await input.touch.requestTilt();
        input.touch.applyMode();
        saveSettings();
        reopen('TOUCH STEERING')();
      },
    },
    {
      label: 'AUTO ACCELERATE',
      sub: settings.autoAccelerate ? 'ON (touch)' : 'OFF',
      action: () => {
        settings.autoAccelerate = !settings.autoAccelerate;
        saveSettings();
        reopen('AUTO ACCELERATE')();
      },
    },
    {
      label: 'TOUCH SENSITIVITY',
      sub: `${Math.round(settings.touchSensitivity * 100)}%`,
      action: () => {
        settings.touchSensitivity = cycle([0.7, 0.85, 1, 1.15, 1.3], settings.touchSensitivity);
        saveSettings();
        reopen('TOUCH SENSITIVITY')();
      },
    },
    {
      label: 'STICK DEADZONE',
      sub: `${Math.round(settings.padDeadzone * 100)}%`,
      action: () => {
        settings.padDeadzone = cycle([0.03, 0.06, 0.08, 0.12, 0.16], settings.padDeadzone);
        saveSettings();
        reopen('STICK DEADZONE')();
      },
    },
    {
      label: 'STEERING RESPONSE',
      sub: (CURVES.find((c) => c[0] === settings.padCurve) ?? CURVES[1])[1],
      action: () => {
        const i = CURVES.findIndex((c) => c[0] === settings.padCurve);
        settings.padCurve = CURVES[(i + 1) % CURVES.length][0];
        saveSettings();
        reopen('STEERING RESPONSE')();
      },
    },
    {
      label: 'VIBRATION',
      sub: settings.rumble ? 'ON' : 'OFF',
      action: () => {
        settings.rumble = !settings.rumble;
        saveSettings();
        if (settings.rumble) input.pad.rumble(0.6, 0.6, 200);
        reopen('VIBRATION')();
      },
    },
    {
      label: 'REMAP CONTROLLER',
      sub: pad ? padName(pad) : 'none connected',
      action: () => {
        if (pad) startRemap(back);
        else toast('Connect a controller and press any button');
      },
    },
  ];
  if (pad && settings.padMappings[pad.id])
    items.push({
      label: 'RESET CONTROLLER MAPPING',
      action: () => {
        clearMapping(pad);
        toast('Controller mapping reset');
        reopen('REMAP CONTROLLER')(); // the reset item disappears once used
      },
    });
  items.push(
    {
      label: 'BACK UP PROGRESS',
      sub: isPersisted() ? 'to a file · kept on device' : 'to a file',
      action: () => void exportSave().then(toast),
    },
    {
      label: 'RESTORE PROGRESS',
      sub: 'from a backup file',
      action: () =>
        void importSave().then((msg) => {
          if (msg) toast(msg);
        }),
    },
    { label: 'BACK', action: back },
  );
  const idx = typeof sel === 'string' ? Math.max(0, items.findIndex((i) => i.label === sel)) : sel;
  setMenu($('settingsList'), items, idx);
}

function setCamera(m: CamMode, announce = true): void {
  chase.setMode(m);
  settings.camera = chase.mode;
  saveSettings();
  if (announce) toast(`CAMERA: ${CAM_LABEL[chase.mode]}`);
}

function applyDriftSetting(): void {
  car.params.driftAssist = settings.driftAssist ? Math.max(0.01, car.params.driftAssist || defaultParams.driftAssist) : 0;
  gui.controllersRecursive().forEach((c) => c.updateDisplay());
}

// ------------------------------------------------------------------ controller remap
interface RemapState {
  pad: Gamepad;
  detector: BindingDetector | null;
  delay: number;
  step: number;
  mapping: PadMapping;
  back: () => void;
}
let remap: RemapState | null = null;

function startRemap(back: () => void): void {
  const pad = firstPad();
  if (!pad) return;
  remap = { pad, detector: null, delay: 0.6, step: 0, mapping: {}, back };
  showOverlay('remap');
  $('remapPad').textContent = padName(pad);
  setMenu($('remapList'), [
    { label: 'SKIP THIS STEP', action: () => remapAdvance(undefined) },
    { label: 'CANCEL', action: endRemap },
  ]);
  renderRemap('');
}

function renderRemap(note: string): void {
  if (!remap) return;
  const st = REMAP_STEPS[remap.step];
  $('remapPrompt').textContent = st ? st.prompt : 'Saved!';
  $('remapStep').textContent = st ? `STEP ${remap.step + 1} / ${REMAP_STEPS.length}` : '';
  $('remapNote').textContent = note;
}

function remapAdvance(b: PadMapping[keyof PadMapping]): void {
  if (!remap) return;
  const key = REMAP_STEPS[remap.step].key;
  if (b) remap.mapping[key] = b;
  remap.step++;
  remap.detector?.next();
  if (remap.step >= REMAP_STEPS.length) {
    saveMapping(remap.pad, remap.mapping);
    const parts = REMAP_STEPS.map((s) => `${s.key}: ${describeBinding(remap!.mapping[s.key])}`).join(' · ');
    toast('Controller saved — ' + parts);
    endRemap();
    return;
  }
  renderRemap(b ? `${key}: ${describeBinding(b)}` : `${key}: kept default`);
}

function endRemap(): void {
  const back = remap?.back ?? openMainMenu;
  remap = null;
  openSettings(back, 'REMAP CONTROLLER');
}

function updateRemap(dt: number): void {
  if (!remap) return;
  if (remap.delay > 0) {
    // Let go of the button that opened this screen before reading the pad.
    remap.delay -= dt;
    if (remap.delay <= 0) {
      remap.detector = new BindingDetector(remap.pad);
      remap.detector.next();
    }
    return;
  }
  const b = remap.detector!.poll(dt);
  if (!b) return;
  if (REMAP_STEPS[remap.step].key === 'steer' && b.kind === 'button') {
    renderRemap('Steering needs a stick or wheel (an axis), not a button. Try again.');
    remap.detector!.next();
    return;
  }
  remapAdvance(b);
}

// ------------------------------------------------------------------ toasts & help
let toastTimer = 0;
function toast(msg: string): void {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  toastTimer = 3.5;
}

function updateHelp(): void {
  $('helpKeys').classList.toggle('hidden', input.source === 'touch');
  $('helpTouch').classList.toggle('hidden', input.source !== 'touch');
}

function updateTouchVisibility(): void {
  const racing = state === 'countdown' || state === 'running';
  const anyOverlay = ['menu', 'pause', 'results', 'settings', 'remap'].some((o) => !$(o).classList.contains('hidden'));
  input.touch.setVisible(input.source === 'touch' && racing && !anyOverlay);
  document.body.classList.toggle('touch', input.source === 'touch');
}

input.onSourceChange = () => {
  updateHelp();
  updateTouchVisibility();
};
input.pad.onConnect = (name, connected) => {
  toast(connected ? `Controller connected: ${name}` : `Controller disconnected: ${name}`);
  if (!$('settings').classList.contains('hidden') && menuBack) openSettings(menuBack, menuSel);
};

function finishRun(): void {
  state = 'finished';
  const time = raceTime;
  const isRecord = !best || time < best.time;
  if (isRecord) saveBest(currentBiome.id, { time, splits: [...splits], frames: recorder.frames });
  setTimeout(() => {
    if (state !== 'finished') return;
    showOverlay('results');
    $('resTitle').textContent = `${currentBiome.name.toUpperCase()} — COMPLETE`;
    $('resRecord').classList.toggle('hidden', !isRecord);
    const rows: string[] = [];
    splits.forEach((s, i) => {
      const d = best?.splits[i] !== undefined ? ` <small>(${fmtDelta(s - best.splits[i])})</small>` : '';
      rows.push(`<div><span>SPLIT ${i + 1}</span><span>${fmt(s)}${d}</span></div>`);
    });
    rows.push(`<div><span>FINAL</span><span>${fmt(time)}</span></div>`);
    if (best) rows.push(`<div><span>PREVIOUS BEST</span><span>${fmt(best.time)}</span></div>`);
    $('resBody').innerHTML = rows.join('');
    setMenu($('resList'), [
      { label: 'RETRY', action: startRun },
      { label: 'NEXT STAGE', action: () => { loadStage(BIOMES[(BIOMES.indexOf(currentBiome) + 1) % BIOMES.length]); startRun(); } },
      { label: 'MENU', action: openMainMenu },
    ]);
  }, 1500);
}

function menuInput(): void {
  if (input.consume('ArrowUp', 'KeyW', 'nav:up')) {
    menuSel = (menuSel + menuItems.length - 1) % menuItems.length;
    highlightMenu();
  }
  if (input.consume('ArrowDown', 'KeyS', 'nav:down')) {
    menuSel = (menuSel + 1) % menuItems.length;
    highlightMenu();
  }
  if (input.consume('Enter', 'Space', 'pad:0', 'pad:9')) menuItems[menuSel]?.action();
  else if (input.consume('Escape', 'KeyP', 'pad:1', 'touch:pause') && menuBack) menuBack();
}

// ------------------------------------------------------------------ co-driver
const SEV = ['', 'HAIRPIN', '2', '3', '4', '5', '6'];
function noteText(sev: number, dir: number): string {
  return sev === 1 ? `${dir < 0 ? 'LEFT' : 'RIGHT'} HAIRPIN` : `${dir < 0 ? 'LEFT' : 'RIGHT'} ${SEV[sev]}`;
}
function speak(text: string): void {
  if (!voiceOn || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text.toLowerCase().replace('6', 'six').replace('hairpin', 'hairpin'));
  u.rate = 1.35;
  u.pitch = 0.9;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}

// ------------------------------------------------------------------ tuning panel
const gui = new GUI({ title: 'Tuning (T)' });
gui.hide();
const P = car.params;
const fH = gui.addFolder('Handling');
fH.add(P, 'gripScale', 0.5, 1.6, 0.01);
fH.add(P, 'countersteer', 0, 1.5, 0.01).name('countersteer assist');
fH.add(P, 'yawAssist', 0, 1.5, 0.01).name('stability assist');
fH.add(P, 'maxDriftAngle', 0.3, 1.2, 0.01).name('max drift angle');
fH.add(P, 'rearGrip', 0.8, 1.3, 0.01).name('rear grip');
fH.add(P, 'brakeAssist', 0, 1.2, 0.01).name('brake assist (g)');
fH.add(P, 'handbrakeGrip', 0.1, 1, 0.01);
fH.add(P, 'maxSteer', 0.2, 0.9, 0.01);
fH.add(P, 'highSpeedSteer', 0.15, 1, 0.01);
fH.add(P, 'steerRate', 1, 8, 0.1);
fH.add(P, 'frontDrive', 0, 1, 0.01).name('front torque split');
fH.add(P, 'brakeBias', 0.3, 0.8, 0.01);
fH.add(P, 'brakeForce', 2000, 12000, 100);
fH.add(P, 'loadSensitivity', 0, 0.3, 0.01);
const fD = gui.addFolder('Oversteer assist');
fD.add(P, 'driftAssist', 0, 1.5, 0.01).name('strength (0 = off)');
fD.add(P, 'driftAngle', 0.1, 0.8, 0.01).name('max slide angle (rad)');
fD.add(P, 'driftCarve', 0, 1.6, 0.01).name('turn while sliding');
const fC = gui.addFolder('Camera');
fC.add(chase, 'bonnetSway', 0, 1, 0.01).name('bonnet sway');
fC.add(chase, 'horizonLevel', 0, 0.6, 0.01).name('bonnet horizon level');
const fS = gui.addFolder('Suspension');
fS.add(P, 'springK', 15000, 70000, 500);
fS.add(P, 'damper', 1000, 8000, 50);
fS.add(P, 'antiRoll', 0, 30000, 500);
fS.add(P, 'bodyDamping', 0, 30, 0.5);
fS.add(P, 'rollover', 0, 2, 0.05);
fS.add(P, 'rollCentre', 0, 1, 0.01);
fS.close();
const fE = gui.addFolder('Engine & aero');
fE.add(P, 'peakTorque', 120, 500, 5);
fE.add(P, 'finalDrive', 3, 6.5, 0.05);
fE.add(P, 'drag', 0.1, 1, 0.01);
fE.add(P, 'downforce', 0, 3, 0.05);
fE.close();
const retroCfg = { resolution: 448, vertexSnap: false, affineTextures: true, dither: true, colorDepth: 64, glow: 0.35, camera: 'chase' };
const fR = gui.addFolder('Retro look');
fR.add(retroCfg, 'resolution', { '240p (PS1)': 240, '320p': 320, '448p (PS2)': 448, native: 0 }).onChange((v: number) => {
  pipeline.verticalRes = v === 0 ? innerHeight : v;
  resize();
});
fR.add(retroCfg, 'vertexSnap').onChange((v: boolean) => (retroUniforms.uSnap.value = v ? 1 : 0));
fR.add(retroCfg, 'affineTextures').onChange((v: boolean) => (retroUniforms.uAffine.value = v ? 1 : 0));
fR.add(retroCfg, 'dither').onChange((v: boolean) => (pipeline.dither = v));
fR.add(retroCfg, 'colorDepth', { '15-bit': 32, '18-bit': 64, '12-bit': 16, '24-bit': 256 }).onChange((v: number) => (pipeline.colorDepth = v));
fR.add(retroCfg, 'glow', 0, 1, 0.05).onChange((v: number) => (pipeline.glow = v));
const actions = {
  resetDefaults: () => {
    Object.assign(P, defaultParams);
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  },
  copyValues: () => {
    const s = JSON.stringify(P, null, 2);
    void navigator.clipboard?.writeText(s);
    console.log(s);
  },
};
gui.add(actions, 'resetDefaults').name('reset to defaults');
gui.add(actions, 'copyValues').name('copy values (JSON)');
const debugEl = $('debug');

// ------------------------------------------------------------------ simulation
const holdInput: DriveInput = { steer: 0, throttle: 0, brake: 1, handbrake: 0, hold: true };

function simStep(inp: DriveInput): void {
  if (!stage) return;
  prevP.copy(car.p);
  prevQ.copy(car.q);
  let use = inp;
  if (state === 'countdown') {
    holdInput.throttle = inp.throttle;
    holdInput.steer = inp.steer;
    use = holdInput;
  } else if (state === 'finished') {
    use = holdInput;
  }
  car.step(DT, use, stage);

  if (state === 'running') {
    raceTime += DT;
    recorder.record(DT, car.p, car.q);
  }
  const idx = stage.nearestIndex(car.p.x, car.p.z);
  if (idx >= 0 && Math.abs(idx - progress) < 150) {
    progress = idx;
    if (stage.surfaceAt(car.p.x, car.p.z).onRoad && car.up.y > 0.7) lastGood = idx;
  }
  if (state === 'running') {
    while (splitIdx < stage.checkpoints.length && progress >= stage.checkpoints[splitIdx] && progress - stage.checkpoints[splitIdx] < 40) {
      splits.push(raceTime);
      const el = $('split');
      const prevBest = best?.splits[splitIdx];
      if (prevBest !== undefined) {
        const d = raceTime - prevBest;
        el.textContent = `SPLIT ${splitIdx + 1}  ${fmtDelta(d)}`;
        el.className = 'split ' + (d < 0 ? 'good' : 'bad');
      } else {
        el.textContent = `SPLIT ${splitIdx + 1}  ${fmt(raceTime)}`;
        el.className = 'split';
      }
      splitMsgTimer = 4;
      splitIdx++;
    }
    if (progress >= stage.finishIndex && splitIdx === stage.checkpoints.length) finishRun();
  }
}

function resetToRoad(): void {
  if (!stage) return;
  car.reset(stage, Math.max(stage.startIndex, lastGood - 4));
  prevP.copy(car.p);
  prevQ.copy(car.q);
  chase.snap();
}

/** Tells the player once per run if tilt steering gets no sensor data. */
function checkTilt(): void {
  if (
    state === 'running' && raceTime > 1.5 && !tiltWarned && settings.touchSteer === 'tilt' &&
    input.source === 'touch' && !input.touch.tiltAvailable
  ) {
    tiltWarned = true;
    toast(
      window.isSecureContext
        ? 'No tilt data: allow Motion & Orientation access, or pick another steering mode in Settings'
        : 'Tilt needs the https:// address',
    );
  }
}

// ------------------------------------------------------------------ main loop
let last = performance.now();
let fpsAcc = 0;
let fpsFrames = 0;
let fps = 0;
const tmpV = new THREE.Vector3();
const delta = new THREE.Vector3();

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  retroUniforms.uTime.value = (now / 1000) % 3600;
  last = now;
  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc > 0.5) {
    fps = Math.round(fpsFrames / fpsAcc);
    fpsAcc = 0;
    fpsFrames = 0;
  }

  const inp = input.update(dt);
  if (input.consume('KeyT')) gui._hidden ? (gui.show(), debugEl.classList.remove('hidden')) : (gui.hide(), debugEl.classList.add('hidden'));
  if (input.consume('KeyM')) audio.setMuted(!audio.muted);
  if (input.consume('KeyV')) voiceOn = !voiceOn;
  if (input.consume('KeyC', 'pad:4', 'touch:cam')) setCamera(CAM_MODES[(CAM_MODES.indexOf(chase.mode) + 1) % CAM_MODES.length]);
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $('toast').classList.add('hidden');

  if (remap) {
    updateRemap(dt);
    // Only explicit skip/cancel from keyboard or taps while remapping.
    if (input.consume('Escape')) endRemap();
  } else if (state === 'menu' || state === 'paused') {
    menuInput();
  } else if (state === 'finished' && !$('results').classList.contains('hidden')) {
    menuInput();
  } else if (input.consume('Escape', 'KeyP', 'pad:9', 'touch:pause')) {
    pausedFrom = state;
    openPause();
  }
  if ((state === 'running' || state === 'countdown') && input.consume('KeyR', 'pad:3', 'touch:reset')) resetToRoad();
  updateTouchVisibility();
  checkTilt();

  const simulating = stage && (state === 'running' || state === 'countdown' || state === 'finished');
  if (simulating && stage) {
    if (state === 'countdown') {
      const before = Math.ceil(countdown - 0.2);
      countdown -= dt;
      const after = Math.ceil(countdown - 0.2);
      $('center').textContent = countdown > 0.2 ? String(after) : 'GO!';
      if (after !== before && after > 0) speak(String(after));
      if (countdown <= 0.2) {
        state = 'running';
        speak('go');
      }
    } else if (state === 'running' && raceTime > 1 && $('center').textContent === 'GO!') {
      $('center').textContent = '';
    }
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 24) {
      simStep(inp);
      acc -= DT;
      steps++;
    }
    if (steps === 24) acc = 0;
  }

  if (stage && state !== 'menu') {
    // Interpolate between the last two physics states for smooth rendering.
    const alpha = state === 'paused' ? 1 : acc / DT;
    renderP.lerpVectors(prevP, car.p, alpha);
    renderQ.slerpQuaternions(prevQ, car.q, alpha);
    delta.subVectors(renderP, car.p);
    for (const w of car.wheels) w.wheelPos.add(delta);
    carMesh.update({ p: renderP, q: renderQ }, car.wheels);
    carMesh.updateShadow(stage, renderP, renderQ);
    carMesh.braking = inp.brake > 0.15 && car.forwardSpeed > 0.5;
    for (const w of car.wheels) w.wheelPos.sub(delta);

    // Ghost
    ghostMesh.root.visible = false;
    if (best && best.frames.length && (state === 'running' || state === 'finished')) {
      if (sampleGhost(best.frames, raceTime + (state === 'running' ? acc : 0), tmpV, ghostQ)) {
        ghostMesh.updateRigid(tmpV, ghostQ, raceTime * 30);
        ghostMesh.root.visible = tmpV.distanceTo(car.p) > 3;
      }
    }

    // Dust
    if (state !== 'paused') {
      let slide = 0;
      let rough = 0;
      let soft = false;
      for (const w of car.wheels) {
        slide = Math.max(slide, w.contact ? w.slide : 0);
        if (w.contact && w.surface) {
          rough += w.surface.bumpiness;
          if (!w.onRoad) soft = true;
          const loose = w.onRoad ? 0.5 : 1;
          // Wet ground throws far less dust.
          const rate = (w.slide * 1.4 + Math.min(1, car.speed / 30) * 0.35 * loose) * dt * 60 * (1 - 0.75 * (world.wet ?? 0));
          if (Math.random() < rate) dust.emit(w.contactPoint, car.v, w.slide);
        }
      }
      dust.update(dt);
      audio.update(car.rpm, car.throttleOut, car.speed, slide, rough / 4, soft);
      if (car.impact > 2) {
        audio.impact(car.impact);
        input.pad.rumble(Math.min(1, car.impact / 8), 0.6, 220);
        car.impact = 1.9;
      } else if (state === 'running' && car.speed > 3) {
        // Light texture rumble: stronger off-road and while sliding.
        const off = soft ? 0.25 : 0.06;
        const amt = Math.min(1, car.speed / 30) * off + slide * 0.2;
        if (amt > 0.05) input.pad.rumble(amt * 0.4, amt, 120);
      }
      chase.update(dt, car, stage, rough * 10, { p: renderP, q: renderQ });
    }

    // Upside down / stuck hint
    // Driven into a lake: put the car back on the road.
    if (state === 'running' && stage.waterLevel !== null && car.p.y < stage.waterLevel - 0.2) {
      waterTimer += dt;
      if (waterTimer > 0.7) {
        waterTimer = 0;
        resetToRoad();
      }
    } else waterTimer = 0;
    const stuck = car.up.y < 0.3 || (state === 'running' && car.speed < 1 && stage.distanceToRoad(car.p.x, car.p.z) > 8);
    stuckTimer = stuck ? stuckTimer + dt : 0;
    $('hint').textContent = stuckTimer > 1.5 ? 'PRESS R / Y TO RESET' : '';

    updateHud(dt);
    if (sky) sky.position.copy(chase.camera.position);
    precip.update(chase.camera.position);
    // Headlights: a cone from the front of the drawn car, angled slightly down.
    const hl = world.headlights ?? 0;
    retroUniforms.uHead.value = hl;
    if (hl > 0) {
      const f = tmpV.set(0, -0.08, 1).applyQuaternion(renderQ).normalize();
      retroUniforms.uHeadDir.value.copy(f);
      retroUniforms.uHeadPos.value.copy(renderP).addScaledVector(f, 2.2).add(tmpV.set(0, 0.15, 0));
    }
  }

  if (stage) pipeline.render(renderer, scene, chase.camera);
  else {
    renderer.setClearColor(0x101420);
    renderer.clear();
  }

  if (!gui._hidden && stage) {
    const wl = car.wheels.map((w) => (w.load / 1000).toFixed(1).padStart(4)).join(' ');
    debugEl.textContent =
      `fps ${fps}\nslip ${(car.slipAngle * 57.3).toFixed(1)}°  steer ${(car.steerAngle * 57.3).toFixed(1)}°\n` +
      `loads kN [FL FR RL RR] ${wl}\nrpm ${car.rpm.toFixed(0)} gear ${car.gearLabel}\n` +
      `surface ${car.wheels[0].surface?.name ?? '-'}  idx ${progress}/${stage.length}`;
  }
  input.endFrame();
}

function updateHud(dt: number): void {
  if (!stage) return;
  $('time').textContent = fmt(raceTime);
  $('speed').textContent = String(Math.round(car.kmh));
  $('gear').textContent = car.gearLabel;
  $('rpm').style.width = `${Math.min(100, (car.rpm / car.params.redline) * 100)}%`;
  const f = Math.max(0, Math.min(1, (progress - stage.startIndex) / (stage.finishIndex - stage.startIndex)));
  ($('progress').firstElementChild as HTMLElement).style.width = `${f * 100}%`;
  if (splitMsgTimer > 0) {
    splitMsgTimer -= dt;
    if (splitMsgTimer <= 0) $('split').textContent = '';
  }
  const drift = $('drift');
  if (car.drifting && state === 'running' && Math.abs(car.slipAngle) > 0.17) {
    drift.textContent = `SLIDE ${Math.round(Math.abs(car.slipAngle) * 57.3)}°`;
    drift.classList.remove('hidden');
  } else drift.classList.add('hidden');
  // Next pace note within ~150 m.
  const note = stage.notes.find((n) => n.index + 10 > progress && n.index < progress + 150);
  const el = $('note');
  if (note && state !== 'finished') {
    const dist = Math.max(0, note.index - progress);
    const arrow = note.dir < 0 ? '◀' : '▶';
    el.innerHTML = `<span class="arrow">${arrow}</span><span>${noteText(note.severity, note.dir)}</span><span class="dist">${dist > 5 ? dist + 'm' : ''}</span>`;
    // Call it ~3 s ahead.
    const callDist = Math.max(45, car.speed * 3);
    if (state === 'running' && dist < callDist && lastCalled !== note.index) {
      lastCalled = note.index;
      speak(noteText(note.severity, note.dir));
    }
  } else el.innerHTML = '';
}

addEventListener('resize', resize);
applyGraphics(false);
applyDriftSetting();
chase.setMode(settings.camera as CamMode);
$('version').textContent = `v${VERSION}`;
openMainMenu();
{
  const fresh = unseenReleases();
  if (fresh.length) openWhatsNew(fresh, openMainMenu);
  else markSeen();
}
requestAnimationFrame(frame);

// Handy for debugging from the console.
(window as unknown as { game: unknown }).game = { car, input, warp(i: number) { progress = lastGood = i + 4; resetToRoad(); }, get raceTime() { return raceTime; }, get progress() { return progress; }, get stage() { return stage; }, get carMesh() { return carMesh; }, pipeline, chase, get state() { return state; } };

// Show or hide the INSTALL APP menu item as the browser's install prompt comes and goes.
onInstallChange(() => {
  if (state === 'menu' && menuEl === $('stageList')) openMainMenu(menuItems[menuSel]?.label ?? 0);
});

// A new build downloaded in the background: tell the player, never switch by ourselves.
onUpdateReady((v) => {
  toast(`Update ${v} ready · install it from the main menu`);
  if (state === 'menu' && menuEl === $('stageList')) openMainMenu(menuItems[menuSel]?.label ?? 0);
});

// Ask the browser to keep progress when the device runs low on space.
void requestPersistence();

// Offline / installable app support (production builds only).
initServiceWorker();
