// Game shell: menus, stage lifecycle, fixed-timestep loop with interpolation,
// HUD, ghosts, co-driver calls and the tuning panel.

import './channel'; // first: the dev build keeps its saves apart
import { DEV, DEV_LABEL, TRIALS } from './channel';
import './migrate'; // then: moves progress saved under the old name
import * as THREE from 'three';
import GUI from 'lil-gui';
import { BIOMES, Biome, ERA, ORIGINAL, newerBiome } from './biomes';
import { creekWater } from './nipponStream';
import { Stage } from './stage';
import type { Obstacle, PaceNote, Track, TrackSpec } from './stage';
import type { RailCrossing } from './yards';
import { CHAMPIONSHIPS, RIVALS, STAGE_LEVELS, TRACKS, TRIAL_TRACKS, biomeById, describeSpec, isTrial, referenceTime, rivalTime, specById, specFromSeed, withLevels } from './tracks';
import { HAIRPIN_LABEL, HAIRPIN_STYLES, HILL_LEVELS, LEVELS, TWIST_LEVELS, decodeLevels, encodeLevels, hillLabel, rangeLabel, rateRoad, twistLabel } from './levels';
import type { Level } from './levels';
import type { Championship } from './tracks';
import { SEASONS, SEASON_LABEL, applySeason, nativeSeason, snowedIn } from './seasons';
import type { Season } from './biomes';
import { afterPaint, isBusy, isSettling, settle, whileBusy } from './busy';
import { buildSky, buildStageScene, TerrainStream } from './stageMesh';
import { BIOME_MIN_SECTORS, EndlessTrack, biomeCanChange, biomeEvery } from './endless';
import { Highland } from './highland';
import { Industry } from './industry';
import { Nippon } from './nippon';
import { setPlumeAir } from './plume';
import type { SetPieces } from './setpieces';
import type { EndlessConfig } from './endless';
import { EndlessView } from './endlessMesh';
import { RetroPipeline, cloudSeaMaterial, retroUniforms } from './retro';
import { Vehicle, defaultParams, DriveInput } from './vehicle';
import { Minimap } from './minimap';
import { halfTextures, setHalfTextures } from './textures';
import { nextGeometryId, releaseSceneryAfterUpload, warmShaders } from './memory';
import { Life } from './life';
import { drawPreview } from './preview';
import { CarModel } from './cars/model';
import { GhostModel } from './cars/ghostModel';
import { buggyGhost } from './trail/ghost';
import { CARS, carById } from './cars/specs';
import type { CarSpec } from './cars/specs';
import { Wreck } from './cars/wreck';
import { Debris } from './cars/debris';
import { knock } from './knock';
import { people } from './peopleAside';
import { cacti } from './trail/cactus';
import { Damage, noEffects } from './damage';
import type { DamageMode } from './damage';
import { CAM_LABEL, CAM_MODES, CamMode, ChaseCamera } from './camera';
import { Input } from './input';
import { CarAudio } from './audio';
import { Flames } from './flames';
import { BUG_ENGINE } from './sound/profiles';
import { Dust } from './particles';
import { MudFx } from './mudMesh';
import { TireMarks } from './tireMarks';
import { CHANGELOG, VERSION, markSeen, unseenReleases } from './version';
import type { Release } from './version';
import { Precip } from './precip';
import { WayFollower } from './worksProgress';
import type { SiteScene } from './siteScene';
import { HallCover } from './hallCover';
import { CarLook } from './carLook';
import { forgetLamps } from './passLights';
import type { CoveredRoad } from './hallCover';
import { SITE_KINDS } from './sites';
import { Petals } from './petals';
import { hillAir } from './cityHill';
import { CityLife } from './cityLife';
import { Era2Life } from './era2Life';
import { RailClank } from './railClank';
import { HudLayout } from './hudLayout';
import { TIMES, TIME_LABEL, WEATHERS, WEATHER_LABEL, applyConditions, conditionsFor, randomConditions } from './weather';
import type { Conditions, TimeOfDay, Weather } from './weather';
import { GhostRecorder, deleteBest, deleteChampionships, deleteStageTimes, loadBest, sampleGhost, saveBest, BestRun } from './ghost';
import { bindingsFor, firstPad, padName } from './gamepad';
import { bindingName } from './padArt';
import { ControllerMenu } from './controllerMenu';
import { capabilitiesHtml, detectCapabilities } from './capabilities';
import { MinimapPos, NotePos, type TrailArrowPos, saveSettings, Settings, settings, TouchSteer } from './settings';
import { canInstall, install, isIOS, onInstallChange } from './install';
import { canFullscreen, enterFullscreen, exitFullscreen, inFullscreen, installedApp, applyOrientation, onFullscreenChange, orientationHeld, shownFullscreen, viewSize } from './fullscreen';
import { applyUpdate, initServiceWorker, onUpdateReady, updateAvailable } from './update';
import { exportSave, importSave, isPersisted, requestPersistence } from './save';
import { initBackGuard, warnBeforeLeaving } from './back';
import { isSaved, loadSaved, removeEntry, renameEntry, saveEntry } from './library';
import { ERA_CODE, MAX_KM, PARAMS, buildSpec, choicesOf, decodeBuild, encodeBuild, findSeed, parseShareCode, randomBuild, shareCode, trimBuild, withEra, worksCode, worksWishOf } from './builder';
import type { Build, Param } from './builder';
import { askCode } from './codeEntry';
import type { Saved, SavedRoute } from './library';
import { TIRES, TIRE_SPECS, rateTires, recommendTire } from './tires';
import { MenuBackdrop, PARK_Y } from './menuScene';
import type { TireId } from './tires';
import { RALLY_GEOMETRY } from './vehicle';
import { MENU_SCENES } from './menuScene';
import { rallySceneDresser } from './menuDress';
import { makeBuggy, makeRallyCar } from './trail/vehicle';
import { DEFAULT_HANDBRAKE, HANDBRAKES, handbrakeId } from './handbrake';
import type { HandbrakeId } from './handbrake';
import { TrailTuning, TUNE_GROUPS, REAR_ENGINE_PRESET } from './trail/tuning';
import type { TrailTrack } from './trail/track';
import { tipped, onSideOrRoof, rightInPlace } from './trail/recover';
import type { TrailView } from './trail/view';
import type { TrailSpec } from './trail/types';
import { carryWheels, putWheelsBack } from './wheelPose';
import * as trail from './trail/mode';
import { BUGGY_LIVERIES, chosenLivery, chosenNumber, previewLivery, validNumber, wearChosenLivery } from './trail/bugPaint';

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
// Everything 3D is drawn into the pipeline's low-resolution target; the canvas
// only takes the finished picture, so it needs no depth or stencil buffer.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(1);
const pipeline = new RetroPipeline();
const scene = new THREE.Scene();
const chase = new ChaseCamera(viewSize().w / viewSize().h);
const input = new Input();
const audio = new CarAudio();
const applyVolumes = () => audio.setVolumes({ master: settings.volume, engine: settings.engineVolume, effects: settings.effectsVolume });
applyVolumes();
const flames = new Flames();
audio.onBang = (strength) => flames.bang(strength);

/** The size last drawn at: browsers (iOS most of all) repeat resize events, and
 *  each new size costs fresh drawing buffers. */
let sizedAs = '';
function resize(): void {
  // The picture's size, not the window's: system and browser bars that come
  // and go leave it alone (see viewSize).
  const { w, h } = viewSize();
  const as = `${w}x${h}@${pipeline.verticalRes}`;
  if (as === sizedAs) return;
  sizedAs = as;
  pipeline.resize(w, h);
  // The canvas is as big as the picture (CSS stretches it, pixelated): a full
  // screen drawing buffer would hold the same pixels at many times the memory.
  renderer.setSize(pipeline.target.width, pipeline.target.height, false);
  chase.camera.aspect = w / h;
  chase.camera.updateProjectionMatrix();
  // Particles are sized by the picture's height (in portrait, more rows than the setting).
  const rows = pipeline.target.height;
  dust.setScale(rows * 0.85);
  smoke.setScale(rows * 0.85);
  spray.setScale(rows * 0.85);
  mudSpray.setScale(rows * 0.85);
  precip.setScale(rows);
  petals.setScale(rows);
}

// ------------------------------------------------------------------ world state
let state: State = 'menu';
let stage: Track | null = null;
/** The endless (procedural) run, when that mode is being played. */
let endless: { track: EndlessTrack; view: EndlessView; cfg: EndlessConfig; trail: TrailSpec | null } | null = null;
/** The trail run being driven (its gates), and where its menus go back to. */
let trailRun: trail.TrailRun | null = null;
let trailBack: () => void = () => openMainMenu();
let trailHud: trail.TrailHud | null = null;
let stageGroup: THREE.Group | null = null;
let sky: THREE.Mesh | null = null;
const car = new Vehicle();
const dust = new Dust(0xc8b090);
const smoke = new Dust(0x3c3c42);
/** Water thrown up by the wheels. */
const spray = new Dust(0xe2f0f4);
/** Gulls, sheep and the helicopter of the loaded world. */
let life: Life | null = null;
let highland: Highland | null = null;
/** Era-2 set pieces (industry.ts, nippon.ts) of the road being driven. */
let setPieces: SetPieces[] = [];
/** Birds, a train and sparks of the era-2 lands (era2Life.ts). */
let era2Life: Era2Life | null = null;
/** Trams and street light of a megacity (cityLife.ts). */
let cityLife: CityLife | null = null;
const railClank = new RailClank();
/** Is the car under the roof of a hall or a rock shed (era-2 lands: their sound rings hollow)? */
function coveredByYard(): boolean {
  if ((stage as Stage | null)?.sites?.length && Number.isFinite(stage!.ceilingAt?.(car.p.x, car.p.z) ?? Infinity)) return true;
  const y = (stage as { yards?: { halls: unknown[]; sheds: unknown[] } | null } | null)?.yards;
  if (!y || (!y.halls.length && !y.sheds.length) || !stage) return false;
  return Number.isFinite(stage.ceilingAt?.(car.p.x, car.p.z) ?? Infinity);
}
let boomCool = 0;
const boomObs: Obstacle[] = [];
let wasRoofed = false;
/** Industrial halls: dry inside, and darker on the car. */
let hallCover: HallCover | null = null;
const precip = new Precip();
/** Falling blossom (petals.ts): Japan in spring. */
const petals = new Petals();
const debris = new Debris();
scene.add(dust.points, spray.points, smoke.points, precip.points, debris.root, petals.mesh);
/** Mud: clods off the wheels, wet prints after a pool, the car's coat (mudMesh.ts). */
const mudSpray = new Dust(0x6a5038);
const mudFx = new MudFx(mudSpray);
let mudColor = -1;
/** Rain, dust, shade and passing lamps on the car (carLook.ts). */
const carLook = new CarLook();
/** Endless: how much of the full rain or snow falls (it fades across the sectors). */
let rainShare = 1;
carLook.setGraphics(settings.graphics);
scene.add(mudFx.root, carLook.drips.points);
/** Tyre marks on the ground (tireMarks.ts); off on ULTRA LOW. */
const tireMarks = new TireMarks();
scene.add(tireMarks.mesh);

/** Set when the device check picked ULTRA LOW for this device (told on the home page). */
let autoUltra = false;
{
  // Once per device: weak hardware or a missing technology starts on ULTRA LOW.
  // After that the player's choice stands.
  const caps = detectCapabilities();
  if (!settings.gfxChecked) {
    settings.gfxChecked = true;
    if ((caps.missing.length || caps.weak.some((c) => c.name === 'Processor' || c.name === 'Memory')) && settings.graphics !== 'ultra') {
      settings.graphics = 'ultra';
      autoUltra = true;
    }
    saveSettings();
  }
}
// Before anything is painted: ULTRA LOW paints textures (the cars' too) at half size.
setHalfTextures(settings.graphics === 'ultra');

// ------------------------------------------------------------------ cars
// Models are built when first needed and then kept.
const garageCars = new Map<string, { model: CarModel; wreck: Wreck }>();
/** The racing number being tried on the car picker (undefined: the picker is shut). */
let triedNumber: number | null | undefined;
/** The number a rally car wears: the player's pick, else its own. */
const rallyNumber = (spec: CarSpec): number => validNumber(triedNumber === undefined ? settings.rallyNumber : triedNumber) ?? spec.number;
/** On while the car picker is up: its cars are built with full-size textures
 *  even on ULTRA LOW, and built again for the road as it closes. */
let showroomDetail = false;
/** Builds or repaints a car at the detail the screen up now wants. */
function atCarDetail<T>(make: () => T): T {
  const half = halfTextures();
  if (showroomDetail) setHalfTextures(false);
  try {
    return make();
  } finally {
    setHalfTextures(half);
  }
}
function setShowroomDetail(on: boolean): void {
  if (on === showroomDetail) return;
  showroomDetail = on;
  if (halfTextures()) rebuildCars();
}
function garageCar(spec: CarSpec): { model: CarModel; wreck: Wreck } {
  let c = garageCars.get(spec.id);
  if (!c) {
    c = atCarDetail(() => {
      const model = new CarModel(spec);
      return { model, wreck: new Wreck(model) };
    });
    garageCars.set(spec.id, c);
  }
  const { model } = c;
  atCarDetail(() => model.setNumber(rallyNumber(spec)));
  return c;
}

/** Lets go of built cars other than `keep`: each holds its geometry and a
 *  painted texture. ULTRA LOW does it while browsing the garage too; on every
 *  level it is done once the menus close (`always`), as no other car is seen
 *  while driving. Building one again takes ~0.1 s, when the garage reopens. */
function evictCars(keep: CarModel[], always = false): void {
  if (!always && settings.graphics !== 'ultra') return;
  for (const [id, c] of garageCars) {
    if (keep.includes(c.model)) continue;
    c.model.root.removeFromParent();
    disposeGroup(c.model.root);
    garageCars.delete(id);
  }
}

let carSpec = carById(settings.car);
let carMesh = garageCar(carSpec).model;
let wreck = garageCar(carSpec).wreck;
const rallyGhost = new GhostModel(); // one shape, whatever rally car is driven
let ghostMesh = rallyGhost;
carMesh.root.visible = false;
scene.add(carMesh.root, ghostMesh.root);

const damage = new Damage();
let shownDamage = -1;

/** Fixes everything and sweeps up the bits. */
function repairCar(): void {
  damage.reset();
  shownDamage = damage.version;
  flames.clear();
  wreck.repair();
  car.hits.length = 0;
  car.effects = noEffects();
  debris.clear();
  smoke.clear();
  spray.clear();
  // (Serviced: washed as well.)
  mudFx.reset();
  carLook.reset();
  tireMarks.reset();
  updateDamageHud();
}

/** Puts a car in the scene in place of the current one. */
function showCar(spec: CarSpec): void {
  if (spec === carSpec) return;
  repairCar();
  scene.remove(carMesh.root);
  // Per-car handling: put back what the old car changed, then apply the new.
  for (const k of Object.keys(carSpec.tuning) as (keyof typeof defaultParams)[]) car.params[k] = defaultParams[k];
  Object.assign(car.params, spec.tuning);
  car.updateInertia();
  carSpec = spec;
  audio.setCar(spec.id);
  ({ model: carMesh, wreck } = garageCar(spec));
  carMesh.root.visible = false;
  scene.add(carMesh.root);
}
/** Driving the trail buggy (true) or the chosen rally car. */
let inBuggy = false;
/** Live tuning overrides of the trail bug (T panel; src/trail/tuning.ts). */
const trailTune = new TrailTuning();
/** This run was driven with tuning overrides (trail) or another handbrake (rally) at some point: not a record. */
let runTuned = false;
/** The version in use: the one chosen in the T panel; the buggy always has the default. */
const handbrakeInUse = (): HandbrakeId => (inBuggy ? DEFAULT_HANDBRAKE : handbrakeId(settings.handbrake));
/** Its braking (g): the T panel's slider, which goes with the chosen version. */
const handbrakeBrake = (): number => {
  const id = handbrakeInUse();
  return settings.handbrakeBrake >= 0 && id === handbrakeId(settings.handbrake) ? settings.handbrakeBrake : HANDBRAKES[id].drag;
};
/** Another version or another strength than the default: no record. */
const otherHandbrake = (): boolean => handbrakeInUse() !== DEFAULT_HANDBRAKE || handbrakeBrake() !== HANDBRAKES[DEFAULT_HANDBRAKE].drag;
/** Shows the T panel's trail or rally knobs (set up with the panel). */
let syncTuningPanel: (() => void) | null = null;
/** The HUD's badge: on while the bug has overrides, or for a rally run that keeps no record. */
function updateTunedBadge(): void {
  const el = $('tuned');
  el.classList.toggle('hidden', !(inBuggy ? trailTune.active || otherHandbrake() : runTuned || otherHandbrake()));
  const id = handbrakeInUse();
  const which = id === DEFAULT_HANDBRAKE ? `${handbrakeBrake().toFixed(2)} G` : HANDBRAKES[id].name.toUpperCase();
  el.textContent = inBuggy ? 'TUNED' : otherHandbrake() ? `HANDBRAKE: ${which} · NO RECORD` : 'NO RECORD';
  el.title = inBuggy ? 'Tuning overrides are on (T panel): runs are not saved as records' : 'Driven with another handbrake (T panel): this run is not saved as a record or ghost';
}
/** Gives the car the handbrake set in the T panel. */
function applyHandbrake(): void {
  car.handbrake = { ...HANDBRAKES[handbrakeInUse()], drag: handbrakeBrake() };
}
/** Puts the buggy (trail) or the rally car in the scene and under the physics. */
function useVehicle(buggy: boolean): void {
  if (buggy === inBuggy) return;
  repairCar();
  scene.remove(carMesh.root, ghostMesh.root);
  ghostMesh.root.visible = false;
  ghostMesh = buggy ? buggyGhost() : rallyGhost;
  scene.add(ghostMesh.root);
  inBuggy = buggy;
  // Wider tyres, wider prints.
  mudFx.width = buggy ? 0.3 : 0.22;
  tireMarks.width = buggy ? 0.34 : 0.24;
  if (buggy) {
    ({ model: carMesh, wreck } = trail.buggyKit());
    makeBuggy(car);
    trailTune.apply(car);
    applyHandbrake();
  } else {
    ({ model: carMesh, wreck } = garageCar(carSpec));
    makeRallyCar(car, RALLY_GEOMETRY);
    Object.assign(car.params, carSpec.tuning);
    applyHandbrake();
    car.updateInertia();
  }
  carMesh.root.position.y = 0;
  audio.setOffroad(buggy);
  audio.setCar(buggy ? BUG_ENGINE : carSpec.id);
  chase.setPreset(buggy ? 'trail' : 'rally');
  carMesh.root.visible = false;
  scene.add(carMesh.root);
  syncTuningPanel?.();
  updateTunedBadge();
}
/** Cars are built for one detail level: into or out of ULTRA LOW, build them again. */
function rebuildCars(): void {
  const { visible } = carMesh.root;
  for (const c of garageCars.values()) {
    c.model.root.removeFromParent();
    disposeGroup(c.model.root);
  }
  garageCars.clear();
  const bk = atCarDetail(() => trail.rebuildBuggy(disposeGroup));
  ({ model: carMesh, wreck } = inBuggy ? bk : garageCar(carSpec));
  carMesh.root.visible = visible;
  scene.add(carMesh.root);
  // The damage so far, without throwing the lost pieces off a second time.
  wreck.apply(damage);
  shownDamage = damage.version;
}
let cond: Conditions | null = null;
let world: Biome = BIOMES[0]; // the current biome as dressed for the conditions

let raceTime = 0;
let countdown = 0;
let progress = 0;
const follower = new WayFollower();
let lastGood = 0;
let splitIdx = 0;
let splits: number[] = [];
let splitMsgTimer = 0;
let best: BestRun | null = null;
let stuckTimer = 0;
/** How long the car has lain on its side or roof (recover.ts `tipped`). */
let tippedTimer = 0;
let waterTimer = 0;
let lastCalled = -1;
const recorder = new GhostRecorder();
const prevP = new THREE.Vector3();
const prevQ = new THREE.Quaternion();
const renderP = new THREE.Vector3();
const renderQ = new THREE.Quaternion();
const ghostQ = new THREE.Quaternion(); // separate, so the ghost never overwrites the car's pose
let acc = 0;
/** The stage being driven (fixed stages; null in endless). */
let currentSpec: TrackSpec = TRACKS[0];
/** Championship round in progress, if any. */
let champRun: { champ: Championship; round: number } | null = null;
let maxProgress = 0;
let offTrackTimer = 0;
let lastSector = -1;
/** Biome leg the HUD last showed (endless runs that change biome). */
let lastLeg = -1;
let resets = 0;

/** Frees a stage's or sky's geometry, materials and textures. */
function disposeGroup(g: THREE.Object3D): void {
  const free = (mat: THREE.Material) => {
    // A material does not take its textures with it (shared ones are marked to keep).
    for (const u of Object.values((mat as THREE.ShaderMaterial).uniforms ?? {})) {
      const tex = u.value as THREE.Texture | null;
      if (tex?.isTexture && !tex.userData.keep) tex.dispose();
    }
    mat.dispose();
  };
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach(free);
    else if (mat) free(mat);
  });
}

// Graphics presets: render height, scenery density and glow.
const GFX = {
  high: { res: 320, density: 1, glow: 0.3, fog: 1, label: 'HIGH' },
  low: { res: 320, density: 0.45, glow: 0, fog: 1, label: 'LOW (faster)' },
  // Weak hardware: fewer pixels and a much shorter view, so less is drawn, built and held in memory.
  ultra: { res: 240, density: 0.45, glow: 0, fog: 0.4, label: 'ULTRA LOW (240p, very short view)' },
} as const;
const GFX_ORDER = ['high', 'low', 'ultra'] as const;

/** Fog is never pulled in closer than this (m), so corners can still be read in fog and snow. */
const MIN_VIEW = 130;

/** Share of a biome's view distance drawn at the current graphics setting. */
function viewShare(fogFar: number): number {
  return Math.max(GFX[settings.graphics].fog, Math.min(1, MIN_VIEW / fogFar));
}

/** Lines drawn: the chosen resolution, or the graphics setting's own. */
function renderHeight(): number {
  return settings.resolution === 'auto' ? GFX[settings.graphics].res : Number(settings.resolution);
}

function resolutionLabel(): string {
  return settings.resolution === 'auto' ? `AUTO · ${renderHeight()}p` : `${renderHeight()}p`;
}

function applyGraphics(rebuild: boolean): void {
  const g = GFX[settings.graphics];
  const wasHalf = halfTextures();
  setHalfTextures(settings.graphics === 'ultra');
  if (halfTextures() !== wasHalf) rebuildCars();
  audio.lowRate = settings.graphics === 'ultra';
  tireMarks.enabled = settings.graphics !== 'ultra';
  petals.setQuality(settings.graphics, input.handheld);
  carLook.setGraphics(settings.graphics);
  pipeline.verticalRes = renderHeight();
  pipeline.glow = g.glow;
  pipeline.setSkipHidden(settings.skipHidden, renderer);
  retroCfg.resolution = renderHeight();
  resize();
  // In the menus the backdrop has the light; the world gets its own back when they close.
  if (backdrop.active) backdrop.refreshLook();
  else if (world) applyLook(world);
  if (rebuild && endless) {
    endless.view.quality = g.density;
    endless.view.setReach(viewShare(endless.track.base.fogFar));
    endless.view.clearViews();
    endless.view.prime(progress, car.p.x, car.p.z);
  } else if (rebuild && stage instanceof Stage && stageGroup) {
    scene.remove(stageGroup);
    disposeGroup(stageGroup);
    knock.clear();
    stageGroup = stageScene(stage);
    scene.add(stageGroup);
  }
}

/** A stage's scenery at the current graphics setting. The big merged meshes
 *  let go of their CPU copy once drawn (see `releaseSceneryAfterUpload`). */
function stageScene(st: Stage): THREE.Group {
  const since = nextGeometryId();
  const g = buildStageScene(st, GFX[settings.graphics].density, viewShare(st.biome.fogFar));
  releaseSceneryAfterUpload(g, since);
  return g;
}

/** Conditions for a run from the menu choices (rolling any RANDOM ones). */
function pickConditions(b: Biome): Conditions {
  const r = randomConditions(b);
  const time = settings.stageTime === 'random' ? r.time : (settings.stageTime as TimeOfDay);
  const weather = settings.stageWeather === 'random' ? r.weather : (settings.stageWeather as Weather);
  return conditionsFor(b, time, weather);
}

/** Removes the current stage or endless run from the scene. */
function unloadWorld(): void {
  forgetLamps();
  knock.clear();
  life?.dispose();
  life = null;
  petals.detach();
  era2Life?.dispose();
  if (cityLife) {
    scene.remove(cityLife.root);
    cityLife.dispose();
    cityLife = null;
  }
  hallCover = null;
  era2Life = null;
  highland?.dispose();
  highland = null;
  for (const s of setPieces) {
    scene.remove(s.root);
    s.dispose();
  }
  setPieces = [];
  if (stageGroup) {
    scene.remove(stageGroup);
    disposeGroup(stageGroup);
    stageGroup = null;
  }
  if (endless) {
    endless.view.dispose();
    scene.remove(endless.view.root);
    endless = null;
  }
  if (sky) {
    scene.remove(sky);
    disposeGroup(sky);
    sky = null;
  }
}

/** The light and fog of a (dressed) biome in the shared shader settings
 *  (the world and the menu backdrop both use them). */
function setLook(b: Biome): void {
  retroUniforms.uNight.value = b.night ? 1 : 0;
  setPlumeAir(b.airTemp ?? 12);
  retroUniforms.uFogColor.value.set(b.fog);
  const fog = viewShare(b.fogFar);
  retroUniforms.uFogNear.value = b.fogNear * fog;
  retroUniforms.uFogFar.value = b.fogFar * fog;
  retroUniforms.uSunColor.value.set(b.sun);
  retroUniforms.uAmbient.value.set(b.ambient);
  retroUniforms.uGroundAmb.value.set(b.groundAmb);
  retroUniforms.uSkyTop.value.set(b.skyTop);
  retroUniforms.uSkyHorizon.value.set(b.skyHorizon);
  retroUniforms.uSunDir.value.set(...b.sunDir).normalize();
  renderer.setClearColor(b.fog);
  // Golden grade on clear days; cloud and fresh snow keep it cool and clean.
  pipeline.setLight(b.sun, b.ambient, b.night ? 0 : Math.max(0.15, 1 - b.cloudiness * 0.8) * (b.groundKind === 'snow' ? 0.5 : 1));
}

// ------------------------------------------------------------------ the sea of cloud
const cloudSea = new THREE.Mesh(new THREE.CircleGeometry(1, 64, 0, Math.PI * 2).rotateX(-Math.PI / 2), cloudSeaMaterial());
cloudSea.frustumCulled = false;
cloudSea.visible = false;
scene.add(cloudSea);
/** The layer as shown: eased toward the one under the car, faded in and out across biome changes. */
const cloudNow = { on: 0, base: 0, top: 0, set: false };

/** The sea of cloud where the car is, into the shaders; `snap` skips the easing (a new road, a reset). */
function updateCloud(dt: number, snap = false): void {
  const l = stage?.cloudAt?.(progress) ?? null;
  const k = snap ? 1 : 1 - Math.exp(-dt * 0.6);
  cloudNow.on += ((l ? 1 : 0) - cloudNow.on) * k;
  if (l) {
    if (!cloudNow.set || snap) Object.assign(cloudNow, { base: l.base, top: l.top, set: true });
    cloudNow.base += (l.base - cloudNow.base) * k;
    cloudNow.top += (l.top - cloudNow.top) * k;
  }
  const u = retroUniforms;
  const on = cloudNow.on > 0.01 ? cloudNow.on : 0;
  u.uCloudOn.value = on;
  u.uCloudBase.value = cloudNow.base;
  u.uCloudTop.value = cloudNow.top;
  // Its top takes the sunlight (and the night); inside and under it, the haze's own grey.
  u.uCloudLit.value.set(world.cloudColor).multiply(tmpColor.set(world.sun)).lerp(tmpColor.set(world.fog), world.night ? 0.6 : 0.12);
  u.uCloudShade.value.set(world.fog).multiplyScalar(0.96);
  const cam = chase.camera.position;
  const r = chase.camera.far * 0.95;
  cloudSea.visible = on > 0 && cam.y > cloudNow.top + 6;
  cloudSea.position.set(cam.x, cloudNow.top, cam.z);
  cloudSea.scale.set(r, 1, r);
}
const tmpColor = new THREE.Color();

/** Light, fog, sky and weather effects for a (dressed) biome. */
function applyLook(b: Biome): void {
  world = b;
  setLook(b);
  const fog = viewShare(b.fogFar);
  if (chase.camera.far !== b.fogFar * fog * 2.4) {
    chase.camera.far = b.fogFar * fog * 2.4;
    chase.camera.updateProjectionMatrix();
  }
  carMesh.lightsOn = (b.headlights ?? 0) > 0;
  if (sky) {
    const u = (sky.material as THREE.ShaderMaterial).uniforms;
    u.uCloud.value = b.cloudiness;
    (u.uCloudColor.value as THREE.Color).set(b.cloudColor);
  }
}

const cA = new THREE.Color();
const cB = new THREE.Color();
/** Hex colour between a and b. */
function mixHex(a: number, b: number, t: number): number {
  return cA.setHex(a).lerp(cB.setHex(b), t).getHex();
}

/** A biome look part-way between two sectors' conditions (lighting only). */
function blendLook(a: Biome, b: Biome, t: number): Biome {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const n = (x: number, y: number) => x + (y - x) * t;
  const sd = new THREE.Vector3(...a.sunDir).lerp(new THREE.Vector3(...b.sunDir), t).normalize();
  return {
    ...(t < 0.5 ? a : b),
    fog: mixHex(a.fog, b.fog, t),
    fogNear: n(a.fogNear, b.fogNear),
    fogFar: n(a.fogFar, b.fogFar),
    sun: mixHex(a.sun, b.sun, t),
    ambient: mixHex(a.ambient, b.ambient, t),
    groundAmb: mixHex(a.groundAmb, b.groundAmb, t),
    skyTop: mixHex(a.skyTop, b.skyTop, t),
    skyHorizon: mixHex(a.skyHorizon, b.skyHorizon, t),
    sunDir: [sd.x, sd.y, sd.z],
    cloudiness: n(a.cloudiness, b.cloudiness),
    cloudColor: mixHex(a.cloudColor, b.cloudColor, t),
    headlights: n(a.headlights ?? 0, b.headlights ?? 0),
    wet: n(a.wet ?? 0, b.wet ?? 0),
    airTemp: n(a.airTemp ?? 12, b.airTemp ?? 12),
    night: t < 0.5 ? a.night : b.night,
  };
}

const mixTmp = { k0: 0, k1: 0, t: 0 };
let precipKind: 'rain' | 'snow' | null | undefined;
/** Endless runs: blend light and weather to the car's place on the road. */
const legTmp = { n0: 0, n1: 0, t: 0 };
const precipShare = new Map<'rain' | 'snow' | null, number>();
function updateEndlessLook(): void {
  if (!endless) return;
  const tr = endless.track;
  // The light changes over a wider stretch than the ground colours.
  const m = tr.mixAt(progress, mixTmp, 1.6);
  // Across a biome change too: four corners, (sector, biome) each.
  const l = tr.legMixAt(progress, legTmp);
  const corners: [Biome, number][] = [
    [tr.dressedAt(m.k0, l.n0), (1 - m.t) * (1 - l.t)],
    [tr.dressedAt(m.k1, l.n0), m.t * (1 - l.t)],
    [tr.dressedAt(m.k0, l.n1), (1 - m.t) * l.t],
    [tr.dressedAt(m.k1, l.n1), m.t * l.t],
  ];
  const side = (a: number) => blendLook(corners[a][0], corners[a + 1][0], m.t);
  const look = l.n0 === l.n1 ? side(0) : blendLook(side(0), side(2), l.t);
  applyLook(look);
  retroUniforms.uNight.value = corners.reduce((s, [b, w]) => s + (b.night ? w : 0), 0);
  // Rain / snow fades out and in across the boundary.
  precipShare.clear();
  for (const [b, w] of corners) precipShare.set(b.precip ?? null, (precipShare.get(b.precip ?? null) ?? 0) + w);
  let kind: 'rain' | 'snow' | null = null;
  let share = -1;
  for (const [k, w] of precipShare)
    if (w > share) {
      share = w;
      kind = k;
    }
  const amount = precipShare.size === 1 ? 1 : Math.max(0, share * 2 - 1);
  if (kind !== precipKind) {
    precipKind = kind;
    precip.set(kind, new THREE.Color(look.fog).lerp(new THREE.Color(0xffffff), look.night ? 0.15 : 0.45));
  }
  precip.setAmount(amount);
  rainShare = amount;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The biome of a spec, dressed for its season. */
function seasoned(spec: TrackSpec): Biome {
  const b = applySeason(biomeById(spec.biome), spec.season);
  return spec.pace === 'onsen' ? snowedIn(b) : b;
}

/** The conditions a stage run will have (rolling any RANDOM menu choices). */
function stageConditions(spec: TrackSpec, fixed?: { time: TimeOfDay; weather: Weather }): Conditions {
  const base = seasoned(spec);
  if (fixed) return conditionsFor(base, fixed.time, fixed.weather);
  if (!spec.time || !spec.weather) return pickConditions(base);
  // A stage with a time and weather of its own keeps them where the menu leaves them open.
  return conditionsFor(base, settings.stageTime === 'random' ? spec.time : (settings.stageTime as TimeOfDay), settings.stageWeather === 'random' ? spec.weather : (settings.stageWeather as Weather));
}

function loadTrack(spec: TrackSpec, fixed?: { time: TimeOfDay; weather: Weather }, pre?: Conditions): void {
  unloadWorld();
  useVehicle(false);
  currentSpec = spec;
  const base = seasoned(spec);
  carMesh.root.visible = true;
  cond = pre ?? stageConditions(spec, fixed);
  const b = applyConditions(base, cond);
  if (spec.route?.hill) hillAir(b);
  const st = new Stage(b, spec);
  stage = st;
  stageGroup = stageScene(st);
  scene.add(stageGroup);
  if (st.sites.length || st.yards?.halls.length) hallCover = new HallCover(st, (stageGroup.userData.sites as SiteScene | null) ?? null);
  life = new Life(st, b, spec.seed);
  scene.add(life.root);
  if (b.cloud) {
    highland = new Highland(st, b, spec.seed);
    scene.add(highland.root);
  }
  addSetPieces(st, b, spec.seed, false);
  sky = buildSky(b);
  scene.add(sky);
  applyLook(b);
  retroUniforms.uHead.value = 0;
  retroUniforms.uTail.value = 0;
  precipKind = undefined;
  precip.set(b.precip ?? null, new THREE.Color(b.fog).lerp(new THREE.Color(0xffffff), b.night ? 0.15 : 0.45));
  dust.color = new THREE.Color(b.roadColor).lerp(new THREE.Color(0xffffff), 0.3).getHex();
  const round = champRun ? `ROUND ${champRun.round + 1}/${champRun.champ.stages.length} · ` : '';
  $('stageName').innerHTML = `${round}${spec.name.toUpperCase()} · ${((st.finishIndex - st.startIndex) / 1000).toFixed(2)} KM<br><span class="cond">${SEASON_LABEL[spec.season]} · ${cond.label} · ${cond.grip} · ${TIRE_SPECS[tire].name} TIRES</span>`;
  setProgressMarks(st.checkpoints.map((c) => (c - st.startIndex) / (st.finishIndex - st.startIndex)));
  warmShaders(renderer, scene, chase.camera, [carMesh.root, ghostMesh.root, flames.root]);
}

/** The era-2 set pieces a road needs: of its own family, or of every family
 *  when the run may pass into one (`changing`). */
function addSetPieces(road: ConstructorParameters<typeof Industry>[0], b: Biome, seed: number, changing: boolean): void {
  if (b.family === 'industrial' || changing) setPieces.push(new Industry(road, b, seed));
  if (b.family === 'japan' || changing) setPieces.push(new Nippon(road, b, seed));
  for (const s of setPieces) scene.add(s.root);
  if ((b.family && b.family !== 'megacity') || changing) {
    era2Life = new Era2Life(road, b, seed);
    scene.add(era2Life.root);
  }
  if (road instanceof Stage && road.city?.hill) {
    cityLife = new CityLife(road, stageGroup!);
    scene.add(cityLife.root);
  }
  petals.attach(road, (setPieces.find((s) => s instanceof Nippon) as Nippon | undefined) ?? null);
}

function setProgressMarks(fracs: number[]): void {
  const prog = $('progress');
  prog.querySelectorAll('b').forEach((e) => e.remove());
  for (const f of fracs) {
    const m = document.createElement('b');
    m.style.left = `${f * 100}%`;
    prog.appendChild(m);
  }
}

// ------------------------------------------------------------------ endless mode
/** An endless run from the RALLY BUILDER's choices, shared with its stages:
 *  landscape and season (AUTO: one picked by the run's seed), time, weather
 *  and road rating. */
function endlessConfig(seed: number): EndlessConfig {
  const b = builderChoices();
  const base = b.B !== undefined && BIOMES[b.B] ? BIOMES[b.B] : (newerBiome(seed >>> 0, ERA) ?? ORIGINAL[Math.abs(seed) % ORIGINAL.length]);
  return {
    biome: applySeason(base, b.S !== undefined && SEASONS[b.S] ? SEASONS[b.S] : nativeSeason(base)),
    seed,
    time: settings.stageTime as TimeOfDay | 'random',
    weather: settings.stageWeather as Weather | 'random',
    lengthKm: settings.endlessLength,
    sectorKm: settings.endlessSector,
    changing: settings.endlessChanging,
    biomeKm: settings.endlessBiomeKm,
    weatherRate: WEATHER_RATE[settings.endlessWeatherRate] ?? 1,
    levels: { twist: settings.stageTwist, hills: settings.stageHills, hairpins: settings.stageHairpins },
    era: ERA,
    ...worksChoice(worksCode(b)),
  };
}

/** The choices about works ("N2T1") as an endless run takes them. */
function worksChoice(code: string): Pick<EndlessConfig, 'works' | 'worksCode'> {
  const works = worksWishOf(decodeBuild(code));
  return works ? { works, worksCode: code } : {};
}

/** Record key: per biome and length (any route counts). */
function endlessKey(cfg: EndlessConfig): string {
  const b = cfg.biome;
  const ss = b.season && b.season !== nativeSeason(biomeById(b.id)) ? `:${b.season}` : '';
  const every = biomeEvery(b, cfg.biomeKm, cfg.sectorKm, cfg.era ?? 0);
  const wr = cfg.changing && (cfg.weatherRate ?? 1) !== 1 ? `:wx${cfg.weatherRate}` : '';
  const hs = (every ? `:biome${every}` : '') + wr + (cfg.levels ? `:r${encodeLevels(cfg.levels)}` : '') + (cfg.worksCode && (SITE_KINDS[b.id] || every) ? `:${cfg.worksCode}` : '');
  return cfg.lengthKm > 0 ? `endless:${b.id}:${cfg.lengthKm}${ss}${hs}` : `endless-dist:${b.id}${ss}${hs}`;
}

/** An endless rally run, or a trail run (from its spec). */
function loadEndless(src: EndlessConfig | TrailSpec): void {
  unloadWorld();
  const spec = 'id' in src ? src : null;
  useVehicle(!!spec);
  carMesh.root.visible = true;
  const track = spec ? trail.trailTrack(spec, trailPicked) : new EndlessTrack(src as EndlessConfig);
  const view = spec ? trail.trailView(track as TrailTrack, GFX[settings.graphics].density, viewShare(track.base.fogFar)) : new EndlessView(track, GFX[settings.graphics].density, viewShare(track.base.fogFar));
  const cfg = track.cfg;
  endless = { track, view, cfg, trail: spec };
  stage = track;
  scene.add(view.root);
  view.prime(track.startIndex, track.xs[track.startIndex], track.zs[track.startIndex]);
  if (view.sites) {
    // (The first works, or as much of it as the cover has time for.)
    const at = { x: track.xs[track.startIndex], y: track.ys[track.startIndex], z: track.zs[track.startIndex] };
    const until = performance.now() + 1500;
    while (performance.now() < until && !view.sites.update(track.startIndex, at, 60));
    view.sites.prepare(at, 400);
    hallCover = new HallCover({ biome: track.base, sites: [] } as unknown as CoveredRoad, view.sites);
  }
  const b = track.dressedFor(0);
  life = new Life(track, b, cfg.seed % 100003);
  scene.add(life.root);
  // Cloud lands at the start, or perhaps along the way.
  if (b.cloud || (cfg.biomeKm && (cfg.era ?? 0) > 0)) {
    highland = new Highland(track, b, cfg.seed % 100003);
    scene.add(highland.root);
  }
  if (!spec) addSetPieces(track, b, cfg.seed % 100003, !!cfg.biomeKm && (cfg.era ?? 0) >= 2);
  sky = buildSky(b);
  scene.add(sky);
  precipKind = undefined;
  progress = track.startIndex;
  updateEndlessLook();
  retroUniforms.uHead.value = 0;
  retroUniforms.uTail.value = 0;
  dust.color = new THREE.Color(b.roadColor).lerp(new THREE.Color(0xffffff), 0.3).getHex();
  cond = track.condFor(0);
  lastSector = -1;
  lastLeg = -1;
  updateEndlessLabel();
  const tr = track;
  // (A trail has no sectors: its gates are marked once known, trailGatesWork.)
  if (Number.isFinite(tr.finishIndex) && !spec) setProgressMarks(tr.checkpoints.map((c) => (c - tr.startIndex) / (tr.finishIndex - tr.startIndex)));
  else setProgressMarks([]);
  // Compile every shader now rather than mid-run.
  warmShaders(renderer, scene, chase.camera, [carMesh.root, ghostMesh.root, flames.root]);
}

/** Top-right label: biome, sector, distance and the sector's conditions. */
function updateEndlessLabel(): void {
  if (!endless) return;
  const tr = endless.track;
  const at = Math.max(progress, tr.startIndex);
  const k = tr.sectorOf(at);
  const leg = tr.legAt(at);
  if (k === lastSector && leg === lastLeg) return;
  const announce = lastSector >= 0;
  const newBiome = announce && leg !== lastLeg;
  lastSector = k;
  lastLeg = leg;
  const c = tr.condAt(k, leg);
  const name = (endless.trail?.name ?? tr.legBiome(leg).name).toUpperCase();
  const total = Number.isFinite(tr.finishIndex) ? `${endless.cfg.lengthKm} KM` : 'ENDLESS';
  const of = Number.isFinite(tr.sectorCount) ? `/${tr.sectorCount}` : '';
  // (Trails have no sectors: the smoke gates split them.)
  const sector = endless.trail ? '' : `SECTOR ${k + 1}${of} · `;
  const tyres = endless.trail ? 'BUGGY' : `${TIRE_SPECS[tire].name} TIRES`;
  $('stageName').innerHTML = `${name} · ${total} · ${sector}<span id="km"></span><br><span class="cond">${c.label} · ${c.grip} · ${tyres}</span>`;
  lastKm = -1;
  if (newBiome) dust.color = new THREE.Color(tr.dressedAt(k, leg).roadColor).lerp(new THREE.Color(0xffffff), 0.3).getHex();
  if (announce && state === 'running' && !endless.trail) toast(newBiome ? `${name} · ${c.label} · ${c.grip}` : `SECTOR ${k + 1}${of} · ${c.label} · ${c.grip}`);
}

/** iOS only grants motion access from a tap, and again after each reload. */
function askTilt(): void {
  if (input.source === 'touch' && settings.touchSteer === 'tilt') void input.touch.requestTilt();
  raceFullscreen();
}

/** Full screen as a run starts: always or never once the player has chosen with
 *  FULL SCREEN; until then, only on touch screens in a browser tab. Phones are
 *  held in landscape. */
function raceFullscreen(): void {
  const touch = input.handheld;
  if (settings.fullscreen === 'off') return;
  if (settings.fullscreen === 'auto' && (!touch || installedApp())) return;
  if (shownFullscreen()) return;
  void enterFullscreen();
}

/** What the FULL SCREEN row says. */
function fullscreenLabel(): string {
  if (inFullscreen()) return 'ON';
  if (shownFullscreen()) return 'ON (set by the app or browser)';
  if (!canFullscreen()) return installedApp() ? 'not available in this app' : 'not available in this browser';
  if (settings.fullscreen === 'on') return 'OFF · back on when a race starts';
  if (settings.fullscreen === 'auto' && input.handheld && !installedApp()) return 'OFF · on when a race starts';
  return 'OFF';
}

/** Set while the player leaves full screen with a button: that is no reason to pause. */
let leavingFullscreen = false;

function toggleFullscreen(): void {
  if (inFullscreen()) {
    leavingFullscreen = true;
    settings.fullscreen = 'off';
    saveSettings();
    exitFullscreen();
  } else if (shownFullscreen()) {
    toast('Already full screen. In a desktop browser, F11 leaves it');
  } else if (!canFullscreen()) {
    toast(fullscreenHelp());
  } else {
    void enterFullscreen().then((ok) => {
      // Controller buttons don't count as the tap or key press browsers want.
      if (!ok) return toast('The browser only goes full screen from a click, tap or key press');
      settings.fullscreen = 'on';
      saveSettings();
      redrawFullscreenRow();
    });
  }
}

/** Why there is no full screen here, and what comes closest. */
function fullscreenHelp(): string {
  if (!isIOS()) return 'This browser has no full screen mode';
  return installedApp() ? 'iOS keeps its status bar: this is as full as it gets' : 'For no browser bars: Share, then "Add to Home Screen"';
}

/** What the ORIENTATION row says: the choice, and why the screen still turns if it does. */
function orientationLabel(): string {
  const pref = settings.orientation;
  if (pref === 'auto') return 'BOTH · turns with the device';
  const name = pref.toUpperCase();
  if (orientationHeld()) return name;
  const o = screen.orientation as (ScreenOrientation & { lock?: unknown }) | undefined;
  if (isIOS() || !o?.lock) return `${name} · this device turns freely, hold it ${pref === 'landscape' ? 'sideways' : 'upright'}`;
  if (!inFullscreen() && !installedApp()) return `${name} · held in full screen`;
  return `${name} · this browser won't hold it`;
}

/** FULL SCREEN at a menu panel's top right, opposite BACK; left out where
 *  there is nothing to switch (Settings says why). */
function placeFullscreenButton(list: HTMLElement): void {
  const panel = list.closest('.panel');
  panel?.querySelector('.fsbtn')?.remove();
  if (!panel || !canFullscreen() || shownFullscreen()) return;
  const fs = document.createElement('button');
  fs.type = 'button';
  fs.className = 'fsbtn';
  fs.textContent = inFullscreen() ? 'EXIT FULL SCREEN' : '⛶ FULL SCREEN';
  fs.onclick = () => toggleFullscreen();
  panel.prepend(fs);
}

/** The ⛶ buttons on the driving screen: in the HUD, and among the touch buttons. */
const driveFsButtons = [...document.querySelectorAll<HTMLButtonElement>('.drivefs')];
for (const b of driveFsButtons) {
  // Never focused: Space and Enter belong to the car.
  b.onpointerdown = (e) => e.preventDefault();
  // On the click itself: browsers grant full screen only from the tap.
  b.onclick = () => toggleFullscreen();
}
function syncDriveFsButtons(): void {
  const offered = canFullscreen() && !shownFullscreen();
  for (const b of driveFsButtons) {
    b.classList.toggle('hidden', !offered);
    b.classList.toggle('on', inFullscreen());
    b.setAttribute('aria-label', inFullscreen() ? 'Exit full screen' : 'Full screen');
    b.title = b.getAttribute('aria-label')!;
  }
}

/** Menus that show the full screen state are drawn again when it changes. */
function redrawFullscreenRow(): void {
  if (!$('settings').classList.contains('hidden') && menuBack) openSettings(menuBack, menuSel);
  else if (state === 'menu' && !$('menu').classList.contains('hidden')) openMainMenu(menuItems[menuSel]?.label ?? 0);
}
let tiltWarned = false;

function startRun(): void {
  if (!stage) return;
  askTilt();
  tiltWarned = false;
  if (endless && maxProgress > endless.track.startIndex + 400) {
    // Retry: the start area has been streamed out, rebuild the same route.
    loadEndless(endless.trail ?? endless.cfg);
  }
  if (!stage) return;
  repairCar();
  // (The buggy runs on its own all-round knobblies.)
  car.tire = endless?.trail ? 'allround' : tire;
  trailRun = endless?.trail ? new trail.TrailRun(endless.track as TrailTrack) : null;
  runTuned = otherHandbrake() || (!!trailRun && trailTune.active);
  updateTunedBadge();
  if (trailRun && !trailHud) {
    trailHud = new trail.TrailHud();
  }
  trailHud?.show(!!trailRun);
  // (Behind the loading cover: most trails have their gate total by the start.)
  trailGatesWork(800);
  applyMinimap();
  knock.reset();
  car.reset(stage, stage.startIndex);
  prevP.copy(car.p);
  prevQ.copy(car.q);
  chase.snap();
  dust.clear();
  raceTime = 0;
  countdown = 3.2;
  progress = lastGood = maxProgress = stage.startIndex;
  updateCloud(0, true);
  wrongWayTime = 0;
  wrongWayShown = false;
  offTrackTimer = 0;
  resets = 0;
  lastSector = -1;
  updateEndlessLabel();
  splitIdx = 0;
  splits = [];
  splitMsgTimer = 0;
  lastCalled = -1;
  lastOnsen = -1;
  onsenShown = 0;
  stuckTimer = tippedTimer = 0;
  best = endless?.trail ? trail.loadTrailBest(endless.trail) : endless ? loadBest(endlessKey(endless.cfg)) : isTrial(currentSpec) ? null : loadBest(currentSpec.id);
  recorder.reset();
  chase.recentre();
  state = 'countdown';
  acc = 0;
  showOverlay(null);
  $('hud').classList.remove('hidden');
  $('split').textContent = '';
  audio.setCar(inBuggy ? BUG_ENGINE : carSpec.id);
  audio.start();
}

/** startRun, behind the loading cover when the endless route has to be rebuilt first. */
function retry(): void {
  if (!endless || maxProgress <= endless.track.startIndex + 400) return startRun();
  askTilt(); // first, while still inside the tap (iOS requirement)
  whileBusy('REBUILDING THE ROAD…', startRun, true);
}

// ------------------------------------------------------------------ menus
interface MenuItem {
  label: string;
  sub?: string;
  action: () => void;
  /** Shows a 0..1 slider; left and right move it. */
  slider?: { get: () => number; set: (v: number) => void };
  /** A value stepped with left and right (and the ◀ ▶ buttons on the row). */
  step?: (dir: -1 | 1) => void;
  /** A heading drawn above the row when it starts a new group. */
  group?: string;
  /** Marks a row whose value was chosen (not left on AUTO). */
  chosen?: boolean;
  /** Shown in the menu's hint line (if it has one) while the row is selected. */
  hint?: string;
  /** Puts the row back to AUTO: a small ✕ by its value (shown while chosen). */
  reset?: () => void;
  /** Drawn as a button at the panel's top right (not a row); Y or R on a keyboard or pad. */
  corner?: boolean;
  /** Small buttons after the value (stepper rows). */
  buttons?: { label: string; title: string; action: () => void }[];
  /** A stepper that keeps stepping while left / right or its ◀ ▶ are held. */
  hold?: boolean;
  /** Every value as its own button, in place of a stepper's ◀ ▶. */
  choices?: { labels: string[]; at: number; pick: (i: number) => void };
  /** The screen's confirm button (also the pad's START). */
  primary?: boolean;
}
let menuItems: MenuItem[] = [];
let menuSel = 0;
let menuEl: HTMLElement | null = null;
let menuCorner: (() => void) | null = null;

type OverlayId = 'menu' | 'pause' | 'results' | 'settings' | 'controller' | 'whatsnew' | 'list' | 'cars' | 'builder';
const OVERLAYS: OverlayId[] = ['menu', 'pause', 'results', 'settings', 'controller', 'whatsnew', 'list', 'cars', 'builder'];
function showOverlay(id: OverlayId | null): void {
  if (id !== 'cars') closeShowroom();
  focus.wait = 0; // where the car fits changes with the menu
  for (const o of OVERLAYS) $(o).classList.toggle('hidden', o !== id);
  updateTouchVisibility();
}

/** Back action for the current sub-menu (settings), if any. */
let menuBack: (() => void) | null = null;

function setMenu(container: HTMLElement, items: MenuItem[], sel = 0): void {
  // BACK is not a row: it is a button at the panel's top left (and Esc / B).
  const backAt = items.findIndex((it) => it.label === 'BACK');
  const back = backAt >= 0 ? items[backAt] : null;
  if (back) {
    items = items.filter((_, i) => i !== backAt);
    if (sel > backAt) sel--;
    menuBack = back.action;
  }
  // A corner item is a button at the top right, opposite BACK.
  const cornerAt = items.findIndex((it) => it.corner);
  const corner = cornerAt >= 0 ? items[cornerAt] : null;
  if (corner) {
    items = items.filter((_, i) => i !== cornerAt);
    if (sel > cornerAt) sel--;
  }
  menuCorner = corner ? corner.action : null;
  // The same menu drawn again (a value changed): its row stays where it was on screen.
  const oldRow = menuEl === container ? container.querySelectorAll<HTMLElement>('.item')[menuSel] : undefined;
  const oldLabel = menuItems[menuSel]?.label;
  const oldTop = oldRow?.offsetParent ? oldRow.getBoundingClientRect().top : null;
  menuItems = items;
  menuSel = Math.max(0, Math.min(sel, items.length - 1));
  menuEl = container;
  const panel = container.closest('.panel');
  panel?.querySelector('.backbtn')?.remove();
  panel?.querySelector('.cornerbtn')?.remove();
  if (corner && panel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'backbtn cornerbtn';
    btn.textContent = corner.label;
    btn.title = corner.sub ?? '';
    btn.onclick = () => corner.action();
    // First in the title row so the float sits on its line.
    const title = panel.querySelector(':scope > h2');
    if (title) title.prepend(btn);
    else panel.prepend(btn);
  }
  if (back && panel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'backbtn';
    btn.textContent = '◀ BACK';
    btn.setAttribute('aria-label', 'Back');
    btn.onclick = () => back.action();
    // In the title row when there is one, else on a line of its own.
    const title = panel.querySelector(':scope > h2');
    if (title) title.prepend(btn);
    else panel.prepend(btn);
  }
  renderMenu(false);
  // From the top when the first row is picked, so any text above the rows is
  // read first (a controller scrolls on down to them); else to the row.
  const sc = menuScroller();
  const row = menuEl.querySelectorAll<HTMLElement>('.item')[menuSel];
  if (sc && row && oldTop !== null && items[menuSel]?.label === oldLabel) sc.scrollTop += row.getBoundingClientRect().top - oldTop;
  else if (sc && menuSel === 0) sc.scrollTop = 0;
  else row?.scrollIntoView({ block: 'nearest' });
}

function renderMenu(scroll = true): void {
  if (!menuEl) return;
  menuEl.innerHTML = '';
  let group: string | undefined;
  menuItems.forEach((it, i) => {
    if (it.group && it.group !== group) {
      const h = document.createElement('div');
      h.className = 'group';
      h.textContent = it.group;
      menuEl!.appendChild(h);
    }
    group = it.group;
    const d = document.createElement('div');
    d.className = `item${it.chosen ? ' chosen' : ''}${it.primary ? ' primary' : ''}`;
    d.innerHTML = `<span>${it.label}</span><small>${it.sub ?? ''}</small>`;
    // A row with a value is changed by its own controls: a click or tap on the
    // rest of it only selects it. (Enter and the pad's A still step it on.)
    const holds = !!(it.step || it.slider || it.choices);
    d.tabIndex = 0;
    d.setAttribute('role', holds ? 'group' : 'button');
    if (holds) d.setAttribute('aria-label', `${it.label}: ${d.querySelector('small')!.textContent}`);
    const select = () => {
      if (menuSel === i) return;
      menuSel = i;
      highlightMenu(false);
    };
    // (Movement, not mouseenter: a menu redrawn under a resting pointer must not take the selection.)
    d.onpointermove = select;
    d.onpointerdown = select;
    d.onfocus = select;
    d.onclick = () => (holds ? select() : it.action());
    if (it.slider) addSlider(d, it.label, it.slider);
    if (it.choices) addChoices(d, it.label, it.choices);
    else if (it.step) addStepper(d, it);
    menuEl!.appendChild(d);
  });
  highlightMenu(scroll);
}

/** ◀ ▶ buttons around a row's value, for mouse and touch. */
function addStepper(row: HTMLElement, it: MenuItem): void {
  const { label, step } = it as MenuItem & { step: (dir: -1 | 1) => void };
  const box = row.querySelector('small')!;
  box.classList.add('stepper');
  row.classList.add('stepped');
  const value = document.createElement('span');
  value.className = 'val';
  value.innerHTML = `<span>${box.innerHTML}</span>`;
  box.innerHTML = '';
  const arrow = (dir: -1 | 1) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.textContent = dir < 0 ? '◀' : '▶';
    b.setAttribute('aria-label', `${label}: ${dir < 0 ? 'previous' : 'next'}`);
    b.onclick = (e) => {
      e.stopPropagation();
      if (!heldArrow.ran) step(dir);
    };
    if (it.hold) {
      b.onpointerdown = () => holdArrow(step, dir);
      b.oncontextmenu = (e) => e.preventDefault();
    }
    return b;
  };
  box.append(arrow(-1), value, arrow(1));
  const button = (text: string, title: string, cls: string, act: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.className = cls;
    b.textContent = text;
    b.title = title;
    b.setAttribute('aria-label', `${label}: ${title}`);
    b.onclick = (e) => {
      e.stopPropagation();
      act();
    };
    return b;
  };
  // Extra buttons go before the arrows, so every row's arrows line up.
  const extras = document.createElement('span');
  extras.className = 'extras';
  if (it.reset) extras.append(button('✕', 'back to AUTO', `reset${it.chosen ? '' : ' off'}`, it.reset));
  for (const x of it.buttons ?? []) extras.append(button(x.label, x.title, 'act', x.action));
  if (!extras.childElementCount) return;
  row.classList.add('has-extras');
  box.prepend(extras);
}

/** One button per value, the current one marked. */
function addChoices(row: HTMLElement, label: string, choices: NonNullable<MenuItem['choices']>): void {
  const box = row.querySelector('small')!;
  box.className = 'choices';
  box.innerHTML = '';
  choices.labels.forEach((text, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.textContent = text;
    b.setAttribute('aria-label', `${label}: ${text}`);
    b.setAttribute('aria-pressed', String(i === choices.at));
    b.onclick = (e) => {
      e.stopPropagation();
      if (i !== choices.at) choices.pick(i);
    };
    box.append(b);
  });
}

/** A ◀ or ▶ held down on a `hold` row: after a moment it steps on its own,
 *  faster the longer it is held, until let go anywhere. (The row is redrawn
 *  under the finger, so the click it would end in is skipped once it ran.) */
const heldArrow = { timer: 0, ran: false };
function holdArrow(step: (dir: -1 | 1) => void, dir: -1 | 1): void {
  clearTimeout(heldArrow.timer);
  heldArrow.ran = false;
  const t0 = performance.now();
  const tick = () => {
    heldArrow.ran = true;
    step(dir);
    heldArrow.timer = setTimeout(tick, performance.now() - t0 > 1500 ? 45 : 95);
  };
  heldArrow.timer = setTimeout(tick, 380);
  const stop = () => {
    clearTimeout(heldArrow.timer);
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
    // After the click this release ends in, if any.
    setTimeout(() => (heldArrow.ran = false));
  };
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
}

/** Left / right held on a `hold` row (keys or pad): the same run. */
const heldSide = { dir: 0, since: 0, next: 0 };
function holdSide(row: MenuItem | undefined): void {
  const dir = row?.hold && row.step ? input.sideHeld : 0;
  const now = performance.now();
  if (dir !== heldSide.dir) Object.assign(heldSide, { dir, since: now, next: now + 380 });
  else if (dir && now >= heldSide.next) {
    heldSide.next = now + (now - heldSide.since > 1500 ? 45 : 95);
    row!.step!(dir as -1 | 1);
  }
}

function addSlider(row: HTMLElement, label: string, slider: NonNullable<MenuItem['slider']>): void {
  const box = row.querySelector('small')!;
  box.className = 'slider';
  const range = document.createElement('input');
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.step = '5';
  range.value = String(Math.round(slider.get() * 100));
  range.tabIndex = -1;
  range.setAttribute('aria-label', label);
  const value = document.createElement('span');
  value.textContent = `${range.value}%`;
  range.oninput = () => {
    slider.set(Number(range.value) / 100);
    // The setting may clamp (minimap opacity stops at 20%).
    range.value = String(Math.round(slider.get() * 100));
    value.textContent = `${range.value}%`;
  };
  // Dragging it isn't a press on the row; arrows are handled by the menu.
  range.onclick = (e) => e.stopPropagation();
  range.onkeydown = (e) => e.preventDefault();
  range.onpointerup = () => range.blur();
  box.append(range, value);
}

/** Playing with a controller (no keyboard to type with, no pointer to tap). */
const padMode = () => input.source === 'gamepad';

let pendingConfirm: { key: string; until: number } | null = null;
/** confirm(), or with a controller: press the same row again within 4 s. */
function confirmAction(key: string, question: string): boolean {
  if (!padMode()) return confirm(question);
  const now = performance.now();
  if (pendingConfirm?.key === key && now < pendingConfirm.until) {
    pendingConfirm = null;
    return true;
  }
  pendingConfirm = { key, until: now + 4000 };
  toast(`${question} Press again to confirm`);
  return false;
}

function highlightMenu(scroll = true): void {
  menuEl?.querySelectorAll('.item').forEach((e, i) => {
    e.classList.toggle('sel', i === menuSel);
    if (scroll && i === menuSel) e.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    // Keyboard focus follows the selection (never taken from a button or a text box).
    const at = document.activeElement;
    if (i === menuSel && (!at || at === document.body || at.classList.contains('item'))) (e as HTMLElement).focus({ preventScroll: true });
  });
  const hint = menuEl?.closest('.panel')?.querySelector<HTMLElement>('.menuhint');
  if (hint) {
    const it = menuItems[menuSel];
    const pad = padMode() ? [it?.reset && it.chosen ? 'X: back to AUTO' : '', $('builder').classList.contains('hidden') ? '' : 'Y: copy code · LB: save'].filter(Boolean).join(' · ') : '';
    hint.textContent = [it?.hint ?? '', pad].filter(Boolean).join(' · ');
  }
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
function forecast(spec: TrackSpec): string {
  const own = !!spec.time && !!spec.weather;
  if (!own && (settings.stageTime === 'random' || settings.stageWeather === 'random')) return 'random weather';
  const c = stageConditions(spec);
  if (own) return `${c.label} · ${c.grip}`;
  return `${c.tempC}°C ${c.precip ? c.precip.toUpperCase() : ''} · ${c.grip}`.replace('  ', ' ');
}

function openMainMenu(sel: number | string = 0): void {
  state = 'menu';
  menuBack = null;
  $('hud').classList.add('hidden');
  showOverlay('menu');
  updateHelp();
  showCapWarning();
  placeFullscreenButton($('stageList'));
  const isTrail = settings.menuMode === 'trail';
  const modeRow: MenuItem = {
    label: 'GAME',
    choices: { labels: ['RALLY', 'TRAIL'], at: isTrail ? 1 : 0, pick: (i) => setMenuMode(i ? 'trail' : 'rally') },
    step: () => setMenuMode(isTrail ? 'rally' : 'trail'),
    action: () => setMenuMode(isTrail ? 'rally' : 'trail'),
    hint: isTrail ? 'off-road in the buggy: smoke gates, jumps and open ground' : 'stages, championships and endless roads',
  };
  const stages: MenuItem[] = [modeRow];
  if (isTrail) stages.push({ label: 'BUGGY', sub: `${chosenLivery().name} · #${chosenNumber()}`, action: () => openBuggyMenu() }, ...trail.trailMenuItems(trailHost));
  else {
    stages.push(
      { label: 'CAR', sub: `${carSpec.name} · #${rallyNumber(carSpec)}`, action: () => openCarMenu() },
      { label: 'STAGES', sub: `${TRACKS.length} ready-made stages · pick one and set a time`, action: () => openStageList() },
      { label: 'CHAMPIONSHIP', sub: `${CHAMPIONSHIPS.length} series of stages against rival drivers`, action: () => openChampList() },
      { label: 'RALLY BUILDER', sub: `make your own stage (up to ${MAX_KM} km), or drive an endless road`, action: () => openBuilder() },
    );
    const mine = loadSaved().length;
    stages.push({ label: 'SAVED STAGES', sub: mine ? `${mine} saved · stages and endless routes you kept` : 'stages and routes you save in the RALLY BUILDER show up here', action: () => openSavedList() });
  }
  stages.push(
    { label: 'SETTINGS', sub: 'controls, sound, graphics and more', action: () => openSettings(openMainMenu) },
    { label: 'DEVICE CHECK', sub: 'what your device and browser support', action: () => openBrowserInfo(() => openMainMenu('DEVICE CHECK')) },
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
      sub: isIOS() ? 'play offline, without the browser bars' : 'play offline, in its own window or full screen',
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

/** RALLY / TRAIL: the main menu's items, its backdrop and the vehicle all follow (remembered). */
function setMenuMode(mode: 'rally' | 'trail'): void {
  switchMenuMode(mode);
  openMainMenu('GAME');
}

/** Switches the game (remembered) without opening a menu: setMenuMode, and a
 *  share code of the other game typed into a builder. */
function switchMenuMode(mode: 'rally' | 'trail'): void {
  if (settings.menuMode !== mode) {
    settings.menuMode = mode;
    saveSettings();
    // A run of the other game kept for RETRY is let go.
    unloadWorld();
    stage = null;
    useVehicle(false);
  }
  applyBackdropScenes();
}

function applyBackdropScenes(): void {
  if (settings.menuMode === 'trail') backdrop.setScenes(trail.TRAIL_MENU_SCENES, trail.trailSceneDresser);
  else backdrop.setScenes(MENU_SCENES, rallySceneDresser);
}

/** TIME OF DAY and WEATHER rows for the single-stage screens. RANDOM rolls
 *  what suits each stage's biome and season. */
function conditionItems(reopen: (label: string) => void, group?: string): MenuItem[] {
  const timeStep = (d: -1 | 1) => {
    settings.stageTime = stepIn<string>(['random', ...TIMES], settings.stageTime, d);
    saveSettings();
    reopen('TIME OF DAY');
  };
  const weatherStep = (d: -1 | 1) => {
    settings.stageWeather = stepIn<string>(['random', ...WEATHERS], settings.stageWeather, d);
    saveSettings();
    reopen('WEATHER');
  };
  return [
    {
      label: 'TIME OF DAY',
      sub: settings.stageTime === 'random' ? 'RANDOM' : TIME_LABEL[settings.stageTime as TimeOfDay],
      group,
      hint: 'the light the stage is driven in',
      chosen: settings.stageTime !== 'random',
      reset: () => {
        settings.stageTime = 'random';
        saveSettings();
        reopen('TIME OF DAY');
      },
      step: timeStep,
      action: () => timeStep(1),
    },
    {
      label: 'WEATHER',
      sub: settings.stageWeather === 'random' ? 'RANDOM · suits the place and season' : WEATHER_LABEL[settings.stageWeather as Weather],
      group,
      hint: 'rain, snow and fog change the grip',
      chosen: settings.stageWeather !== 'random',
      reset: () => {
        settings.stageWeather = 'random';
        saveSettings();
        reopen('WEATHER');
      },
      step: weatherStep,
      action: () => weatherStep(1),
    },
  ];
}

/** Home-page note when the device lacks something the game needs or wants. */
function showCapWarning(): void {
  const caps = detectCapabilities();
  const el = $('capWarn');
  const bad = caps.missing.length > 0;
  const auto = autoUltra && settings.graphics === 'ultra' ? ' Graphics were set to ULTRA LOW for this device (change in SETTINGS).' : '';
  if (!bad && !caps.weak.length) return el.classList.add('hidden');
  el.classList.remove('hidden');
  el.classList.toggle('bad', bad);
  const names = (bad ? caps.missing : caps.weak).map((c) => c.name.replace(/ \(.*\)/, '')).join(', ');
  el.textContent = bad
    ? `⚠ Missing: ${names}. The game may not run or will be very slow — see BROWSER INFO.${auto}`
    : auto
      ? `⚠ Your device may struggle (${names}).${auto}`
      : `⚠ Your device may struggle (${names}). Try SETTINGS → GRAPHICS: ULTRA LOW.`;
}

/** Checklist of what the browser and device support. */
function openBrowserInfo(back: () => void, sel: string = 'BACK'): void {
  const caps = detectCapabilities();
  const sub = caps.missing.length
    ? 'something the game needs is missing — see the notes below'
    : caps.weak.length
      ? 'the game runs here; ULTRA LOW graphics will help it run smoothly'
      : 'everything the game needs is here';
  const items: MenuItem[] = [
    optionItem('GRAPHICS', GFX[settings.graphics].label, GFX_ORDER, settings.graphics, (v) => {
      settings.graphics = v;
      saveSettings();
      whileBusy('APPLYING GRAPHICS…', () => {
        applyGraphics(true);
        openBrowserInfo(back, 'GRAPHICS');
      });
    }),
    { label: 'BACK', action: back },
  ];
  const prev = state; // may be opened from the pause menu
  openList('BROWSER INFO', sub, capabilitiesHtml(caps), items, back, sel);
  state = prev;
}

/** Generic list screen (stages, seed, championship). */
function openList(title: string, sub: string, body: string, items: MenuItem[], back: () => void, sel: number | string = 0): void {
  state = 'menu';
  menuBack = back;
  showOverlay('list');
  $('listTitle').textContent = title;
  $('listSub').textContent = sub;
  $('listBody').innerHTML = body;
  const idx = typeof sel === 'string' ? Math.max(0, items.findIndex((i) => i.label === sel)) : sel;
  setMenu($('listItems'), items, idx);
}

/** Conditions are known first, then the tyres, then the run starts. */
function startStage(spec: TrackSpec, fixed?: { time: TimeOfDay; weather: Weather }, back: () => void = () => openMainMenu()): void {
  const c = stageConditions(spec, fixed);
  const dressed = applyConditions(seasoned(spec), c);
  openTireMenu(spec.name.toUpperCase(), `${SEASON_LABEL[spec.season]} · ${c.label} · ${c.grip}`, [dressed], () => {
    askTilt(); // first, while still inside the tap (iOS requirement)
    void requestPersistence(); // inside a tap too, for browsers that ask the player
    whileBusy('BUILDING THE STAGE…', () => {
      loadTrack(spec, fixed, c);
      startRun();
    }, true);
  }, back);
}

/** Endless: the route is built first so every sector's weather is known. */
function startEndless(cfg: EndlessConfig, back: () => void = () => openBuilder('START')): void {
  whileBusy('BUILDING THE ROAD…', () => {
    loadEndless(cfg);
    const tr = endless!.track;
    const n = Math.min(Number.isFinite(tr.sectorCount) ? tr.sectorCount : 6, 12);
    // Each sector in the biome it mostly runs through.
    const legOf = (k: number) => tr.legAt(tr.startIndex + Math.round((k + 0.5) * tr.sectorLen));
    const sectors = Array.from({ length: n }, (_, k) => tr.dressedAt(k, legOf(k)));
    const conds = [...new Set(Array.from({ length: n }, (_, k) => { const c = tr.condAt(k, legOf(k)); return `${c.label} · ${c.grip}`; }))];
    const what = conds.length === 1 ? conds[0] : `${conds[0]} · then ${conds.length - 1} more condition${conds.length > 2 ? 's' : ''}${Number.isFinite(tr.sectorCount) ? '' : ' (first sectors)'}`;
    // The biomes ahead (those the run reaches, the first few on a forever run).
    const ahead = !tr.switching ? 0 : Number.isFinite(tr.finishIndex) ? Math.min(3, Math.floor((tr.finishIndex - tr.startIndex - 300) / tr.legLen)) : 3;
    const lands = ahead > 0 ? ` · THEN ${Array.from({ length: ahead }, (_, i) => tr.legBiome(i + 1).name.toUpperCase()).join(', ')}${ahead === 3 ? '…' : ''}` : '';
    openTireMenu(`${tr.base.name.toUpperCase()}${lands}`, what, sectors, () => {
      askTilt();
      void requestPersistence();
      // (The road is there, but nothing of it has been drawn yet.)
      whileBusy('GETTING READY…', startRun, true);
    }, back);
  });
}

/** Fitted tyres; kept between runs (retry keeps them). */
let tire: TireId = 'allround';

function openTireMenu(title: string, conditions: string, dressed: Biome[], go: () => void, back: () => void): void {
  const ratings = rateTires(dressed);
  const rec = recommendTire(ratings);
  const pct = (v: number) => { const p = Math.round((v - 1) * 100); return p === 0 ? '±0%' : `${p > 0 ? '+' : ''}${p}%`; };
  const surfaces = [...new Set(dressed.flatMap((b) => [b.road.name, ...(b.ice && b.ice.amount > 0 ? ['ice patches'] : [])]))].join(', ');
  const body = `<p class="sub">${conditions}</p><p class="sub">surface: ${surfaces}</p>`;
  // Picking a set only marks it: START drives off.
  const show = (picked: TireId, sel: number) => {
    const items: MenuItem[] = TIRES.map((id, i) => ({
      label: `${TIRE_SPECS[id].name}${id === rec ? ' ★ RECOMMENDED' : ''}`,
      sub: `${pct(ratings[id])} grip here · ${TIRE_SPECS[id].blurb}`,
      chosen: id === picked,
      action: () => show(id, i),
    }));
    items.push({
      label: 'START',
      sub: `on ${TIRE_SPECS[picked].name}`,
      primary: true,
      action: () => {
        tire = picked;
        go();
      },
    });
    items.push({ label: 'BACK', action: back });
    openList(`${title} · TIRES`, 'pick tires for these conditions · ★ = best match', body, items, back, sel);
  };
  show(rec, TIRES.length); // (START is ready under the thumb, on the best match)
}

// ------------------------------------------------------------------ road levels
/** A stage on rated roads, built to its twistiness and elevation levels. */
const onRoads = (spec: TrackSpec) => withLevels(spec);
const stageSpecs = () => TRACKS.map(onRoads);
/** Everything chosen in the RALLY BUILDER, as the player set it. */
const builderChoices = (): Build => decodeBuild(settings.stageBuild);
/** The stage of the builder's seed, with its choices and the levels chosen there.
 *  Choices the seed rolls by itself are left out, so its id stays the seed's own. */
function seededSpec(): TrackSpec {
  const spec = buildSpec(settings.stageSeed, trimBuild(settings.stageSeed, builderChoices()));
  return withLevels(spec, { twist: settings.stageTwist, hills: settings.stageHills, hairpins: settings.stageHairpins });
}
/** The builder code in a seeded stage's id ("L65J4" of "seed:1234+L65J4~34t"). */
const buildOf = (spec: TrackSpec) => spec.id.split('~')[0].slice(5).split('+')[1] ?? '';
/** The levels in a rated id that differ from the stage's own ("34t"), if any. */
function chosenLevels(spec: TrackSpec): string | undefined {
  return spec.levels && spec.id !== withLevels(specById(spec.id.split('~')[0])).id ? spec.id.split('~')[1] : undefined;
}
/** A saved seed: with its chosen levels, else its own. */
function savedSpecOf(s: { seed: number; name: string; levels?: string; build?: string }): TrackSpec {
  const spec = s.build ? buildSpec(s.seed, decodeBuild(s.build)) : specFromSeed(s.seed);
  return { ...(s.levels ? withLevels(spec, decodeLevels(s.levels)) : onRoads(spec)), name: s.name };
}

/** Rows that step a level through AUTO and 1..5, and the hairpin width. */
function levelItems(prefix: 'stage', reopen: (label: string) => void, auto: string | ((what: 'twist' | 'hills') => string), group?: string): MenuItem[] {
  const twist = `${prefix}Twist` as const;
  const hills = `${prefix}Hills` as const;
  const pins = `${prefix}Hairpins` as const;
  const autoOf = (what: 'twist' | 'hills') => (typeof auto === 'string' ? auto : auto(what));
  const row = (label: string, sub: string, chosen: boolean, hint: string, change: (dir: -1 | 1) => void): MenuItem => {
    const step = (dir: -1 | 1) => {
      change(dir);
      saveSettings();
      reopen(label);
    };
    const reset = (key: typeof twist | typeof hills | typeof pins) => () => {
      (settings as unknown as Record<string, unknown>)[key] = key === pins ? 'mixed' : 0;
      saveSettings();
      reopen(label);
    };
    return { label, sub, group, chosen, hint, step, action: () => step(1), reset: reset(label === 'TWISTINESS' ? twist : label === 'ELEVATION' ? hills : pins) };
  };
  const t = settings[twist] as Level;
  const h = settings[hills] as Level;
  return [
    row('TWISTINESS', t ? `${twistLabel(t)} · ${TWIST_LEVELS[t].blurb}` : autoOf('twist'), !!t, 'T1 long straights and sweepers … T5 hairpins and tight twisty stuff', (d) => (settings[twist] = (settings[twist] + d + 6) % 6)),
    row('ELEVATION', h ? `${hillLabel(h)} · ${HILL_LEVELS[h].blurb}` : autoOf('hills'), !!h, 'E1 flat … E5 big ridges, long steep pitches and blind crests', (d) => (settings[hills] = (settings[hills] + d + 6) % 6)),
    row('HAIRPINS', HAIRPIN_LABEL[settings[pins]], settings[pins] !== 'mixed', 'how wide the hairpins are', (d) => (settings[pins] = stepIn(HAIRPIN_STYLES, settings[pins], d))),
  ];
}

/** Rows under a preview: how the road that was built rates. */
function ratingRows(st: Stage): string {
  const r = rateRoad(st);
  const notes = st.notes.filter((n) => !n.kind && n.index >= st.startIndex && n.index <= st.finishIndex);
  const count = (f: (n: PaceNote) => boolean) => notes.filter(f).length;
  const pins = ([['OPEN', count((n) => n.bend === 'open')], ['REGULAR', count((n) => n.shape === 'hairpin' && !n.bend)], ['TIGHT', count((n) => n.bend === 'tight')]] as const).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(' · ');
  const row = (a: string, b: string) => `<div><span>${a}</span><span>${b}</span></div>`;
  return [
    row('TWISTINESS', `${twistLabel(r.twist)} <small>${Math.round(r.turning)}°/KM</small>`),
    row('ELEVATION', `${hillLabel(r.hills)} <small>${Math.round(r.climbing)} M/KM</small>`),
    row('HAIRPINS', pins || 'NONE'),
    row('ACUTE TURNS', String(count((n) => n.shape === 'acute') || 'NONE')),
  ].join('');
}

/** The rating scales and what every stage on the list rates. */
function openRatingGuide(back: () => void): void {
  const row = (a: string, b: string) => `<div><span>${a}</span><span>${b}</span></div>`;
  const head = (a: string, b: string) => `<div class="head"><span>${a}</span><span>${b}</span></div>`;
  const body = [
    head('TWISTINESS', 'TURNING PER KM'),
    ...LEVELS.map((l) => row(`${twistLabel(l)} <small>${TWIST_LEVELS[l].blurb}</small>`, rangeLabel(TWIST_LEVELS, l, '°'))),
    head('ELEVATION', 'CLIMB + DROP PER KM'),
    ...LEVELS.map((l) => row(`${hillLabel(l)} <small>${HILL_LEVELS[l].blurb}</small>`, rangeLabel(HILL_LEVELS, l, 'M'))),
    head('STAGE', 'RATING'),
    ...TRACKS.map((t) => withLevels(t))
      .map((s) => ({ s, l: s.levels ?? decodeLevels((STAGE_LEVELS[s.id] ?? [3, 2]).join('') + 'm') }))
      .sort((a, b) => a.l.twist - b.l.twist || a.l.hills - b.l.hills)
      .map(({ s, l }) => row(s.name.toUpperCase(), `T${l.twist} · E${l.hills}`)),
  ].join('');
  openList('RATING GUIDE', 'twistiness T1–T5 · elevation E1–E5', body, [{ label: 'BACK', action: back }], back);
  // The scales are at the top; only BACK below is selectable.
  const panel = $('listBody').closest('.panel');
  if (panel) panel.scrollTop = 0;
}

function openStageList(sel: number | string = 0): void {
  champRun = null;
  const items: MenuItem[] = stageSpecs().map((t) => {
    const bst = loadBest(t.id);
    return {
      label: t.name.toUpperCase(),
      sub: `${biomeById(t.biome).name} · ${describeSpec(t)} · ${bst ? `best ${fmt(bst.time)}` : forecast(t)}`,
      action: () => openStagePage(t),
    };
  });
  // Conditions first, then a heading before the stages themselves.
    items.forEach((it) => (it.group = 'STAGES'));
  // Being tried out: never in a release build.
  if (TRIALS) for (const t of TRIAL_TRACKS.map(onRoads)) items.push({ label: t.name.toUpperCase(), sub: `${biomeById(t.biome).name} · ${describeSpec(t)} · no times kept`, group: 'TEST', action: () => openStagePage(t) });
  items.unshift(...conditionItems((label) => openStageList(label), 'CONDITIONS'));
  items.push({ label: 'RATING GUIDE ▶', sub: 'what T1–T5 and E1–E5 mean', corner: true, action: () => openRatingGuide(() => openStageList(0)) });
  items.push({ label: 'BACK', action: () => openMainMenu('STAGES') });
  openList('STAGES', 'TIME OF DAY and WEATHER apply to every stage', '', items, () => openMainMenu('STAGES'), sel);
}

const previewCanvas = '<div class="pbox"><canvas class="preview"></canvas></div>';
/** Filled in with the road's rating once the preview has built the stage. */
const ratingSlot = '<div class="rating"></div>';
/** Stages built for the preview, kept so that going back and forth is quick. */
const previews = new Map<string, Stage>();
function showPreview(spec: TrackSpec, root: HTMLElement = $('listBody'), done?: () => void): void {
  const canvas = root.querySelector<HTMLCanvasElement>('canvas.preview');
  if (!canvas) return;
  const box = canvas.parentElement!;
  box.classList.toggle('loading', !previews.has(spec.id));
  // After the menu has appeared: building the stage takes a moment.
  afterPaint(() => {
    if (!canvas.isConnected) return;
    try {
      let st = previews.get(spec.id);
      if (!st) {
        // Kept to a few, and fewer when they are long (builder stages reach 12 km).
        let km = 0;
        for (const p of previews.values()) km += p.length / 1000;
        for (const k of previews.keys()) {
          if (previews.size < 24 && km < 40) break;
          km -= previews.get(k)!.length / 1000;
          previews.delete(k);
        }
        previews.set(spec.id, (st = new Stage(seasoned(spec), spec)));
      }
      drawPreview(canvas, st);
      const slot = root.querySelector<HTMLElement>('.rating');
      if (slot) slot.innerHTML = ratingRows(st);
      done?.();
    } finally {
      box.classList.remove('loading');
    }
  });
}

/** RESET TIME beside a stage's map: forgets its best time and ghost, once confirmed. */
function resetTimeItem(spec: TrackSpec, after: () => void): MenuItem {
  const bst = loadBest(spec.id);
  return {
    label: 'RESET TIME',
    sub: bst ? `clears best ${fmt(bst.time)} and its ghost` : 'no record yet',
    hint: 'forgets your time and ghost car on this stage',
    action: () => {
      if (!loadBest(spec.id)) return toast('No time to reset on this stage');
      if (!confirmAction(`reset:${spec.id}`, `Reset your time and ghost car on ${spec.name}? This cannot be undone.`)) return;
      deleteBest(spec.id);
      toast('Time and ghost reset');
      after();
    },
  };
}

/** The screen before a stage starts, rally or trail: what it is like, its
 *  map, and START. */
function openStartPage(title: string, sub: string, body: string, start: { sub: string; action: () => void }, more: MenuItem[], back: () => void, sel: number | string = 0): void {
  openList(title, sub, body + previewCanvas, [{ label: 'START', sub: start.sub, primary: true, action: start.action }, ...more, { label: 'BACK', action: back }], back, sel);
}

/** One stage before starting it: what it is like, and its map. */
function openStagePage(t: TrackSpec, sel: number | string = 0): void {
  const bst = isTrial(t) ? null : loadBest(t.id);
  const back = () => openStageList(t.name.toUpperCase());
  openStartPage(t.name.toUpperCase(), `${biomeById(t.biome).name} · ${describeSpec(t)} · ${bst ? `best ${fmt(bst.time)}` : isTrial(t) ? 'no times kept' : 'no record yet'}`, ratingSlot,
    { sub: forecast(t), action: () => startStage(t, undefined, () => openStagePage(t)) },
    isTrial(t) ? [] : [resetTimeItem(t, () => openStagePage(t, 'RESET TIME'))], back, sel);
  showPreview(t);
}

/** The same screen before a trail. RANDOM conditions are rolled here, as the
 *  rally rolls them at START, so the ones shown are the ones driven. */
function openTrailPage(spec: TrailSpec, back: () => void): void {
  champRun = null;
  const info = trail.trailPageInfo(spec, fmt);
  const rolled = pickConditions(info.base);
  const c = conditionsFor(info.base, spec.build?.time ?? rolled.time, spec.build?.weather ?? rolled.weather);
  const conditions = `${SEASON_LABEL[info.base.season!]} · ${c.label} · ${c.grip}${spec.build?.changing ? ' · THEN CHANGING' : ''}`;
  const forever = spec.lengthKm === 0;
  const body = `<p class="sub" id="trailPageGates">${forever ? 'SMOKE GATES ALL THE WAY' : 'COUNTING SMOKE GATES…'}</p><p class="sub">${conditions}</p>${info.choices ? `<p class="sub">${info.choices}</p>` : ''}<p class="sub">${info.best}</p>`;
  openStartPage(spec.name.toUpperCase(), info.line, body,
    { sub: `${c.label} · ${c.grip}`, action: () => startTrail(spec, back, { time: c.time, weather: c.weather }) },
    [], back);
  const canvas = $('listBody').querySelector<HTMLCanvasElement>('canvas.preview')!;
  const box = canvas.parentElement!;
  if (forever) return box.remove(); // no end, so no map and no count
  box.classList.add('loading');
  trail.trailOutline(spec, () => canvas.isConnected, (track) => {
    box.classList.remove('loading');
    $('trailPageGates').textContent = `${track.gates.length} SMOKE GATES`;
    drawPreview(canvas, track);
  });
}

// ------------------------------------------------------------------ stage builder
/** RALLY BUILDER: a seed, the choices made about its stage, and its map. */
function openBuilder(sel: number | string = 0): void {
  champRun = null;
  state = 'menu';
  menuBack = () => openMainMenu('RALLY BUILDER');
  showOverlay('builder');
  renderBuilder(sel);
}

/** Saves the builder's choices and draws it again with `label` selected. */
/** `newest`: a new seed, rolled with the newest landscapes; else the seed keeps its era. */
function setChoices(b: Build, label: string, newest = false): void {
  const era = newest ? ERA : (builderChoices()[ERA_CODE] ?? 0);
  settings.stageBuild = encodeBuild({ ...choicesOf(b), ...(era ? { [ERA_CODE]: era } : {}) });
  saveSettings();
  renderBuilder(label);
}

/** How many choices the player has made in the builder (MORE set pieces is how it starts). */
const madeChoices = (b: Build): number => Object.keys(b).filter((c) => !(c === 'G' && b.G === 1)).length + [settings.stageTwist, settings.stageHills].filter(Boolean).length + (settings.stageHairpins !== 'mixed' ? 1 : 0);

/** Takes a seed or a shared code into the builder; false if it is neither. `keep`: a plain seed leaves the choices made there as they are. */
function enterCode(text: string, keep = false): boolean {
  const c = parseShareCode(text);
  if (!c) return false;
  // (Only a number, typed among choices made here: they stay.)
  if (keep && /^\s*\d+\s*$/.test(text) && madeChoices(choicesOf(builderChoices()))) {
    settings.stageSeed = c.seed;
    saveSettings();
    toast(`Seed ${c.seed} with your choices · RESET ALL for the seed's own stage`);
    return true;
  }
  settings.stageSeed = c.seed;
  settings.stageBuild = encodeBuild(c.build);
  const l = c.levels ? decodeLevels(c.levels) : null;
  settings.stageTwist = l?.twist ?? 0;
  settings.stageHills = l?.hills ?? 0;
  settings.stageHairpins = l?.hairpins ?? 'mixed';
  saveSettings();
  return true;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

let builderTimer = 0;
// A turned or resized screen: draw the map again at its new size.
addEventListener('resize', () => {
  if ($('builder').classList.contains('hidden')) return;
  clearTimeout(builderTimer);
  builderTimer = window.setTimeout(() => showPreview(seededSpec(), $('builder').querySelector<HTMLElement>('.bside')!), 200);
});
function renderBuilder(sel: number | string = 0): void {
  const seed = settings.stageSeed;
  const all = builderChoices();
  const choices = choicesOf(all);
  const trimmed = trimBuild(seed, all);
  const forced = choicesOf(trimmed);
  const spec = seededSpec();
  const levels = chosenLevels(spec);
  const code = shareCode(seed, trimmed, levels);
  const bst = loadBest(spec.id);
  const nChosen = madeChoices(choices);
  const own = Object.keys(choices).length - Object.keys(forced).length;

  // The side: what was built.
  const row = (a: string, b: string) => `<div><span>${a}</span><span>${b}</span></div>`;
  $('builderCode').textContent = code;
  $('builderCodeNote').textContent = Object.keys(forced).length
    ? `seed ${seed} + ${Object.keys(forced).length} choice${Object.keys(forced).length > 1 ? 's' : ''} forced${own ? ` · ${own} rolled by the seed itself` : ''}`
    : Object.keys(choices).length
      ? `seed ${seed} · it rolls all your choices by itself`
      : `seed ${seed} · everything the seed's own`;
  $('builderSum').innerHTML = [
    row('LANDSCAPE', `${biomeById(spec.biome).name.toUpperCase()} · ${SEASON_LABEL[spec.season]}`),
    row('LENGTH', `${(spec.length / 1000).toFixed(2)} KM`),
    row('CHARACTER', `<small>${describeSpec(spec).split(' · ').slice(2).join(' · ')}</small>`),
    row('BEST', bst ? fmt(bst.time) : '—'),
  ].join('');
  $('builderTitle').textContent = spec.name.toUpperCase();

  const reopen = (label: string) => renderBuilder(label);
  const paramItem = (p: Param): MenuItem => {
    const v = choices[p.code];
    // (Only what this landscape has; an endless road may pass through any.)
    const lands = settings.buildMode !== 'endless' ? [spec.biome] : choices.B !== undefined && !settings.endlessBiomeKm ? [BIOMES[choices.B].id] : (p.lands ?? []);
    const values: (number | undefined)[] = [undefined, ...p.options.filter((o) => !p.has || o.v === v || lands.some((l) => p.has!(l, o.v))).map((o) => o.v)];
    const step = (dir: -1 | 1) => {
      const next = values[(values.indexOf(v) + dir + values.length) % values.length];
      const b = { ...choices };
      if (next === undefined) delete b[p.code];
      else b[p.code] = next;
      setChoices(b, p.label);
    };
    const chosen = v !== undefined;
    return {
      label: p.label,
      sub: chosen ? p.options.find((o) => o.v === v)!.label : `AUTO · ${p.show(spec)}`,
      group: p.group,
      chosen,
      hint: `${p.hint} · ◀ ▶ to change${chosen ? '' : " · AUTO: the seed's own"}`,
      step,
      action: () => step(1),
      reset: () => {
        const b = { ...choices };
        delete b[p.code];
        setChoices(b, p.label);
      },
    };
  };
  const seedStep = (dir: -1 | 1) => {
    settings.stageSeed = (seed + dir + 2 ** 31) % 2 ** 31;
    saveSettings();
    reopen('SEED');
  };
  const savedItem = saveSeedItem(spec, () => reopen('SEED'));
  $('builderCopy').onclick = () => void copyText(code).then((ok) => (ok ? toast(`Copied ${code}`) : padMode() ? toast(`Stage code: ${code}`) : prompt('Stage code:', code)));
  $('builderSave').textContent = savedItem.sub?.startsWith('saved') ? 'SAVED · RENAME' : 'SAVE';
  $('builderSave').onclick = savedItem.action;
  const own2 = withLevels(specById(spec.id.split('~')[0])).levels;
  const endless = settings.buildMode === 'endless';
  const modeItem: MenuItem = {
    label: 'MODE',
    sub: endless ? 'ENDLESS ROAD' : 'ONE STAGE',
    hint: 'ONE STAGE: a fixed stage you can share by its code · ENDLESS ROAD: a new road each run, in sectors',
    step: () => {
      settings.buildMode = endless ? 'stage' : 'endless';
      saveSettings();
      reopen('MODE');
    },
    action: () => modeItem.step!(1),
  };
  $('builder').classList.toggle('endless', endless);
  if (endless) {
    renderEndlessBuilder(sel, modeItem, paramItem, reopen);
    return;
  }
  const typeCode = async () => {
    const v = await askCode('Seed or stage code (e.g. 1234 or 1234+L65J4)', code);
    // (Cancelled, or the builder was left while the box was open.)
    if (v === null || $('builder').classList.contains('hidden')) return;
    if (enterCode(v, true)) return reopen('START');
    // (A TRAIL- code: the game switches to TRAIL and opens it there.)
    if (!trail.parseTrailCode(v)) return toast('Not a seed or a stage code');
    switchMenuMode('trail');
    trail.openTrailCode(trailHost, v);
    toast('A trail code: switched to TRAIL');
  };
  $('builderEnter').onclick = () => void typeCode();
  const items: MenuItem[] = [
    { label: 'START', primary: true, sub: `${forecast(spec)}${bst ? ` · best ${fmt(bst.time)}` : ''}`, hint: 'drive this stage', action: () => startStage(spec, undefined, () => openBuilder('START')) },
    modeItem,
    {
      label: 'NEW STAGE',
      sub: nChosen ? 'find a new seed that fits your choices' : 'roll a new random seed',
      hint: 'looks through thousands of seeds for one that already has most of your choices, then builds the rest in',
      action: () => whileBusy('FINDING A STAGE…', () => {
        const b = withEra(choices);
        settings.stageSeed = findSeed(b);
        setChoices(b, 'NEW STAGE', true);
      }),
    },
    { label: 'SEED', sub: String(seed), hint: '◀ ▶ step through seeds · TYPE to enter or paste a seed or a code', step: seedStep, buttons: padMode() ? [] : [{ label: 'TYPE', title: 'type or paste a seed or a code', action: () => void typeCode() }], action: () => {
      if (padMode()) return toast('◀ ▶ steps through seeds · typing a code needs a keyboard or the screen');
      void typeCode();
    } },
    {
      label: 'SURPRISE ME',
      sub: 'random choices and a random seed',
      hint: 'rolls a few of the choices below for you',
      action: () => whileBusy('FINDING A STAGE…', () => {
        const s0 = Math.floor(Math.random() * 1e6);
        const b = withEra({ G: 1, ...randomBuild(s0) });
        settings.stageSeed = findSeed(b);
        setChoices(b, 'SURPRISE ME', true);
      }),
    },
    {
      label: 'RESET ALL',
      sub: nChosen ? `${nChosen} chosen · set them all back to AUTO` : 'everything is on AUTO',
      hint: 'every choice back to AUTO (set pieces stay on MORE)',
      action: () => {
        settings.stageTwist = 0;
        settings.stageHills = 0;
        settings.stageHairpins = 'mixed';
        setChoices({ G: 1 }, 'RESET ALL');
      },
    },
    resetTimeItem(spec, () => reopen('RESET TIME')),
    ...conditionItems(reopen, 'CONDITIONS'),
    ...PARAMS.filter((p) => p.group === 'WHERE').map(paramItem),
    ...PARAMS.filter((p) => p.group === 'ROUTE').map(paramItem),
    ...levelItems('stage', reopen, (what) => `AUTO · ${own2 ? (what === 'twist' ? twistLabel(own2.twist) : hillLabel(own2.hills)) : "the seed's own"}`, 'ROAD RATING'),
    ...PARAMS.filter((p) => p.group !== 'WHERE' && p.group !== 'ROUTE' && (!p.lands || p.lands.includes(spec.biome) || choices[p.code] !== undefined)).map(paramItem),
    { label: 'BACK', action: () => openMainMenu('RALLY BUILDER') },
  ];
  const idx = typeof sel === 'string' ? Math.max(0, items.findIndex((i) => i.label === sel)) : sel;
  setMenu($('builderList'), items, idx);

  // The map: after a moment, so stepping through values stays quick.
  const side = $('builder').querySelector<HTMLElement>('.bside')!;
  side.classList.add('building');
  side.querySelector('.pbox')!.classList.toggle('loading', !previews.has(spec.id));
  clearTimeout(builderTimer);
  builderTimer = window.setTimeout(() => {
    if ($('builder').classList.contains('hidden')) return;
    showPreview(spec, side, () => side.classList.remove('building'));
  }, previews.has(spec.id) ? 0 : 260);
}

/** The builder's ENDLESS ROAD mode: the shared choices, and the run's own. */
function renderEndlessBuilder(sel: number | string, modeItem: MenuItem, paramItem: (p: Param) => MenuItem, reopen: (label: string) => void): void {
  const choices = builderChoices();
  const land = choices.B !== undefined ? BIOMES[choices.B] : undefined;
  const cfg = endlessConfig(0);
  const len = settings.endlessLength;
  const bst = land ? loadBest(endlessKey(cfg)) : undefined;
  const record = !land ? 'records are kept per landscape' : bst ? (len > 0 ? `best ${fmt(bst.time)}` : `best ${(bst.time / 1000).toFixed(1)} km`) : 'no record yet';
  const row = (a: string, b: string) => `<div><span>${a}</span><span>${b}</span></div>`;
  $('builderTitle').textContent = 'ENDLESS ROAD';
  $('builderSum').innerHTML = [
    row('LANDSCAPE', land ? `${land.name.toUpperCase()} · ${SEASON_LABEL[cfg.biome.season ?? nativeSeason(land)]}` : 'A DIFFERENT ONE EACH RUN'),
    row('LENGTH', kmLabel(len)),
    row('SECTORS', `EVERY ${kmLabel(settings.endlessSector)}`),
    row('CONDITIONS', settings.endlessChanging ? 'CHANGE EACH SECTOR' : 'STAY THE SAME'),
    row('BEST', land ? (bst ? (len > 0 ? fmt(bst.time) : `${(bst.time / 1000).toFixed(1)} KM`) : '—') : '<small>pick a landscape</small>'),
  ].join('');
  const set = (label: string, f: () => void) => () => {
    f();
    saveSettings();
    reopen(label);
  };
  const nearest = (list: readonly number[], v: number) => (list.includes(v) ? v : list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)));
  const rate = settings.endlessChanging ? settings.endlessWeatherRate : 'off';
  const RATES = ['off', 'rare', 'normal', 'often'];
  const p = (code: string) => PARAMS.find((x) => x.code === code)!;
  const where = (code: string, auto: string): MenuItem => {
    const it = paramItem(p(code));
    return it.chosen ? it : { ...it, sub: auto };
  };
  const items: MenuItem[] = [
    { label: 'START', primary: true, sub: `a new road · ${record}`, hint: 'drive a new endless road with these settings', action: () => startEndless(endlessConfig((Math.random() * 2 ** 31) | 0)) },
    modeItem,
    {
      label: 'RESET ALL',
      sub: 'every setting back to its default',
      hint: 'landscape, season, conditions, road rating, works and the run settings',
      action: () => {
        settings.stageTwist = 0;
        settings.stageHills = 0;
        settings.stageHairpins = 'mixed';
        settings.stageTime = 'random';
        settings.stageWeather = 'random';
        settings.endlessLength = 10;
        settings.endlessSector = 2;
        settings.endlessChanging = true;
        settings.endlessWeatherRate = 'normal';
        settings.endlessBiomeKm = 0;
        const b = { ...choices };
        delete b.B;
        delete b.S;
        delete b.N;
        delete b.T;
        setChoices(b, 'RESET ALL');
      },
    },
    ...conditionItems(reopen, 'CONDITIONS').map((it) => ({ ...it, label: it.label, hint: `${it.hint} · at the start` })),
    {
      label: 'WEATHER CHANGES',
      sub: rate === 'off' ? 'OFF · STAYS THE SAME' : WEATHER_RATE_LABEL[rate],
      group: 'CONDITIONS',
      hint: 'how often the weather turns from one sector to the next',
      chosen: rate !== 'normal',
      reset: set('WEATHER CHANGES', () => {
        settings.endlessChanging = true;
        settings.endlessWeatherRate = 'normal';
      }),
      step: (d) =>
        set('WEATHER CHANGES', () => {
          const next = stepIn(RATES, rate, d);
          settings.endlessChanging = next !== 'off';
          if (next !== 'off') settings.endlessWeatherRate = next;
        })(),
      action: () => items.find((i) => i.label === 'WEATHER CHANGES')!.step!(1),
    },
    where('B', 'AUTO · NEW EACH RUN'),
    where('S', land ? `AUTO · ${SEASON_LABEL[nativeSeason(land)]} (ITS USUAL)` : 'AUTO · THE USUAL ONE'),
    {
      label: 'LANDSCAPE CHANGES',
      sub: land ? biomeChangeLabel(cfg.biome) : settings.endlessBiomeKm ? `EVERY ${settings.endlessBiomeKm} KM` : 'OFF',
      group: 'WHERE',
      hint: 'drive from one landscape into the next, mostly through a tunnel',
      chosen: settings.endlessBiomeKm !== 0,
      reset: set('LANDSCAPE CHANGES', () => (settings.endlessBiomeKm = 0)),
      step: (d) => set('LANDSCAPE CHANGES', () => (settings.endlessBiomeKm = stepIn(BIOME_EVERY, settings.endlessBiomeKm, d)))(),
      action: () => set('LANDSCAPE CHANGES', () => (settings.endlessBiomeKm = cycle(BIOME_EVERY, settings.endlessBiomeKm)))(),
    },
    {
      label: 'LENGTH',
      sub: kmLabel(len),
      group: 'ROUTE',
      hint: 'how far the run goes · FOREVER: drive as far as you can',
      chosen: len !== 10,
      reset: set('LENGTH', () => (settings.endlessLength = 10)),
      step: (d) => set('LENGTH', () => (settings.endlessLength = stepIn(ENDLESS_LENGTHS, nearest(ENDLESS_LENGTHS, len), d)))(),
      action: () => set('LENGTH', () => (settings.endlessLength = cycle(ENDLESS_LENGTHS, settings.endlessLength)))(),
    },
    {
      label: 'SECTOR LENGTH',
      sub: kmLabel(settings.endlessSector),
      group: 'ROUTE',
      hint: 'a split time and a change of conditions after each sector',
      chosen: settings.endlessSector !== 2,
      reset: set('SECTOR LENGTH', () => (settings.endlessSector = 2)),
      step: (d) => set('SECTOR LENGTH', () => (settings.endlessSector = stepIn(SECTOR_LENGTHS, nearest(SECTOR_LENGTHS, settings.endlessSector), d)))(),
      action: () => set('SECTOR LENGTH', () => (settings.endlessSector = cycle(SECTOR_LENGTHS, settings.endlessSector)))(),
    },
    ...levelItems('stage', reopen, 'AUTO · A NEW ONE EACH ROAD', 'ROAD RATING'),
    ...(!land || SITE_KINDS[land.id] || settings.endlessBiomeKm || worksCode(choices) ? [where('N', 'AUTO · AS THE ROAD HAS IT'), where('T', 'AUTO · MIXED')] : []).map((it) => (settings.endlessSector < 1 ? { ...it, hint: 'works need sectors of 1 km or longer' } : it)),
    { label: 'BACK', action: () => openMainMenu('RALLY BUILDER') },
  ];
  const idx = typeof sel === 'string' ? Math.max(0, items.findIndex((i) => i.label === sel)) : sel;
  setMenu($('builderList'), items, idx);
  clearTimeout(builderTimer);
}

// ------------------------------------------------------------------ my stages
/** Asks for a name; null if cancelled. */
function askName(current: string): string | null {
  // A controller cannot type: the name it suggests is kept.
  if (padMode()) return current;
  const v = prompt('Name:', current);
  if (v === null) return null;
  const name = v.trim().slice(0, 40);
  return name || current;
}

/** SAVE STAGE for a seeded stage (or SAVED, to rename it). */
function saveSeedItem(spec: TrackSpec, after: () => void): MenuItem {
  const seed = spec.seed;
  const levels = chosenLevels(spec);
  const build = buildOf(spec);
  const key = `seed:${seed}${build ? `+${build}` : ''}${levels ? `~${levels}` : ''}`;
  const saved = isSaved(key);
  return {
    label: 'SAVE STAGE',
    sub: saved ? 'saved in SAVED STAGES · rename' : 'keep it in SAVED STAGES',
    action: () => {
      const name = askName(saved ? (loadSaved().find((s) => s.key === key)?.name ?? spec.name) : spec.name);
      if (name === null) return;
      toast(saveEntry({ kind: 'seed', key, seed, name, saved: new Date().toISOString(), ...(levels ? { levels } : {}), ...(build ? { build } : {}) }) ? `Saved as ${name}` : 'Could not save: storage is full');
      after();
    },
  };
}

/** The route of an endless run, to save. */
function routeOf(cfg: EndlessConfig): SavedRoute {
  const b = cfg.biome;
  return {
    kind: 'endless',
    key: `endless:${b.id}:${b.season}:${cfg.seed}:${cfg.lengthKm}:0${cfg.biomeKm ? `:b${cfg.biomeKm}` : ''}${(cfg.weatherRate ?? 1) !== 1 ? `:w${cfg.weatherRate}` : ''}${cfg.levels ? `:r${encodeLevels(cfg.levels)}` : ''}${cfg.era ? `:e${cfg.era}` : ''}${cfg.worksCode ? `:${cfg.worksCode}` : ''}`,
    name: `${b.name} ${cfg.lengthKm > 0 ? `${cfg.lengthKm} km` : 'forever'}`,
    saved: new Date().toISOString(),
    seed: cfg.seed,
    biome: b.id,
    season: b.season ?? nativeSeason(biomeById(b.id)),
    lengthKm: cfg.lengthKm,
    sectorKm: cfg.sectorKm,
    changing: cfg.changing,
    time: cfg.time,
    weather: cfg.weather,
    biomeKm: cfg.biomeKm ?? 0,
    weatherRate: cfg.weatherRate ?? 1,
    ...(cfg.levels ? { levels: encodeLevels(cfg.levels) } : {}),
    ...(cfg.era ? { era: cfg.era } : {}),
    ...(cfg.worksCode ? { works: cfg.worksCode } : {}),
  };
}

function routeConfig(r: SavedRoute): EndlessConfig {
  const base = biomeById(r.biome);
  return {
    biome: applySeason(base, (SEASONS as string[]).includes(r.season) ? (r.season as Season) : nativeSeason(base)),
    seed: r.seed,
    time: r.time as TimeOfDay | 'random',
    weather: r.weather as Weather | 'random',
    lengthKm: r.lengthKm,
    sectorKm: r.sectorKm,
    changing: r.changing,
    biomeKm: r.biomeKm ?? 0,
    weatherRate: r.weatherRate ?? 1,
    levels: r.levels ? decodeLevels(r.levels) : { twist: 0, hills: 0, hairpins: 'mixed' },
    era: r.era ?? 0,
    ...worksChoice(r.works ?? ''),
  };
}

/** "T4 TWISTY · AUTO ELEVATION" for a rated endless route's levels. */
function describeRouteLevels(code: string): string {
  const l = decodeLevels(code);
  return [l.twist ? twistLabel(l.twist as Level) : 'AUTO TWISTINESS', l.hills ? hillLabel(l.hills as Level) : 'AUTO ELEVATION', ...(l.hairpins === 'mixed' ? [] : [`${l.hairpins.toUpperCase()} HAIRPINS`])].join(' · ');
}

function describeSaved(s: Saved): string {
  if (s.kind === 'seed') {
    const spec = savedSpecOf(s);
    const bst = loadBest(spec.id);
    return `${biomeById(spec.biome).name} · ${describeSpec(spec)} · ${s.build ? `code ${s.seed}+${s.build}` : `seed ${s.seed}`}${bst ? ` · best ${fmt(bst.time)}` : ''}`;
  }
  const b = biomeById(s.biome);
  return `ENDLESS · ${b.name} · ${SEASON_LABEL[s.season as Season] ?? ''} · ${s.lengthKm > 0 ? `${s.lengthKm} KM` : 'FOREVER'}${s.levels ? ` · ${describeRouteLevels(s.levels)}` : ''}${s.biomeKm && biomeEvery(b, s.biomeKm, s.sectorKm) ? ` · NEW BIOME EVERY ${biomeEvery(b, s.biomeKm, s.sectorKm)} KM` : ''} · route ${s.seed}`;
}

function openSavedList(sel: number | string = 0): void {
  champRun = null;
  const list = loadSaved();
  const items: MenuItem[] = list.map((s) => ({ label: s.name.toUpperCase(), sub: describeSaved(s), action: () => openSavedPage(s) }));
  items.push({ label: 'BACK', action: () => openMainMenu('SAVED STAGES') });
  openList('SAVED STAGES', list.length ? 'stages and routes you saved · the same every time' : 'nothing saved yet: use SAVE STAGE in the RALLY BUILDER, or SAVE ROUTE after an endless run', '', items, () => openMainMenu('SAVED STAGES'), sel);
}

function openSavedPage(s: Saved, sel: number | string = 0): void {
  const back = () => openSavedList(s.name.toUpperCase());
  const spec = s.kind === 'seed' ? savedSpecOf(s) : null;
  const start: MenuItem =
    s.kind === 'seed'
      ? { label: 'START', primary: true, sub: forecast(spec!), action: () => startStage(spec!) }
      : {
          label: 'START',
          primary: true,
          sub: 'the same route as when you saved it',
          action: () => startEndless(routeConfig(s), () => openSavedPage(s)),
        };
  const items: MenuItem[] = [
    start,
    ...(spec ? [resetTimeItem(spec, () => openSavedPage(s, 'RESET TIME'))] : []),
    {
      label: 'RENAME',
      action: () => {
        const name = askName(s.name);
        if (name === null) return;
        renameEntry(s.key, name);
        openSavedPage({ ...s, name });
      },
    },
    {
      label: 'DELETE',
      sub: 'remove it from SAVED STAGES (records are kept)',
      action: () => {
        if (!confirmAction(`delete:${s.key}`, `Remove "${s.name}" from SAVED STAGES?`)) return;
        removeEntry(s.key);
        openSavedList();
      },
    },
    ...(s.kind === 'seed' ? conditionItems(() => openSavedPage(s)) : []),
    { label: 'BACK', action: back },
  ];
  openList(s.name.toUpperCase(), describeSaved(s), s.kind === 'seed' ? ratingSlot + previewCanvas : '', items, back, sel);
  if (spec) showPreview(spec);
}

// ------------------------------------------------------------------ menu backdrop & car picker
/** Behind every menu: a car parked on a road somewhere, the camera circling it. */
const backdrop = new MenuBackdrop(renderer, pipeline, (b) => {
  setLook(b);
  carLook.parked(b);
  retroUniforms.uHead.value = 0;
  retroUniforms.uTail.value = 0;
});
const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
/** The car picker: open, and which car (or, for the trail buggy, which colourway) is being looked at. */
const garage = { open: false, index: 0, bug: false };

/** A moving backdrop, or a still picture (ULTRA LOW and reduced motion, unless chosen). */
function menuSceneLive(): boolean {
  if (settings.menuScene !== 'auto') return settings.menuScene === 'live';
  return settings.graphics !== 'ultra' && !reducedMotion?.matches;
}

const MENU_SCENE_LABEL: Record<Settings['menuScene'], string> = { auto: 'AUTO', live: 'MOVING SCENE', static: 'STILL PICTURE' };
function menuSceneLabel(): string {
  const now = menuSceneLive() ? 'MOVING SCENE' : 'STILL PICTURE';
  return settings.menuScene === 'auto' ? `AUTO · ${now}` : MENU_SCENE_LABEL[settings.menuScene];
}

/** Parks the car to show (the one in the picker, else the player's) on the backdrop's road. */
function syncParkedCar(): void {
  const buggy = settings.menuMode === 'trail' && (!garage.open || garage.bug);
  const { model, wreck: w } = buggy ? trail.buggyKit() : garageCar(garage.open ? CARS[garage.index] : carSpec);
  if (backdrop.carModel !== model || model.root.parent !== backdrop.scene) {
    w.repair();
    model.updateRigid(new THREE.Vector3(), new THREE.Quaternion(), 0);
    // (The buggy stands taller: lift it onto the road.)
    model.root.position.y = buggy ? trail.buggyLift(PARK_Y) : 0;
    model.restShadow(buggy ? PARK_Y - model.root.position.y : PARK_Y);
    // Flip-up lamps are shown open while the car is on show.
    model.lightsOn = !buggy && !!(model as CarModel).spec.coach;
    model.braking = false;
    model.root.visible = true;
    backdrop.setCar(model);
    evictCars([model, carMesh]);
  }
  // The player's car belongs in the world when it isn't the one parked.
  if (carMesh !== model && carMesh.root.parent !== scene) {
    carMesh.root.visible = false;
    scene.add(carMesh.root);
  }
}

/** The menus closed: the world (if any) is drawn again and the backdrop's scenery is freed. */
function leaveBackdrop(): void {
  backdrop.deactivate(true);
  evictCars([carMesh], true);
  carMesh.root.position.y = 0;
  if (carMesh.root.parent !== scene) scene.add(carMesh.root);
  carMesh.root.visible = !!stage;
  if (stage) applyLook(world);
  document.body.classList.remove('scenic');
}

/** Where the car should sit on screen: in the room the open menu leaves. */
const focus = { x: 0, y: 0, wait: 0 };
function menuFocus(dt: number): void {
  if ((focus.wait -= dt) > 0) return;
  focus.wait = 0.2;
  const W = innerWidth;
  const H = innerHeight;
  focus.x = W / 2;
  focus.y = H * (garage.open ? 0.5 : 0.56);
  const panel = document.querySelector('.overlay:not(.hidden) .panel');
  if (!panel) return;
  const r = panel.getBoundingClientRect();
  if (W - r.right >= W * 0.3) focus.x = (r.right + W) / 2;
  else if (r.top >= H * 0.3) focus.y = r.top / 2;
  else if (H - r.bottom >= H * 0.3) focus.y = (r.bottom + H) / 2;
}

function previewCar(index: number): void {
  garage.index = (index + CARS.length) % CARS.length;
  const spec = CARS[garage.index];
  garageCar(spec);
  // (The car's name sits between the arrows of its row, so not up here too.)
  $('carName').textContent = 'RALLY CAR';
  $('carBlurb').textContent = `${garage.index + 1}/${CARS.length} · ${spec.blurb} · ${spec.driver}`;
}

/** The picker's rows, for rally's cars and the trail buggy alike: ◀ ▶ step
 *  through what there is, the racing number on it, and the button that keeps
 *  what is shown. */
function setPickerMenu(p: {
  label: 'CAR' | 'COLOR';
  name: string;
  step: (dir: number) => void;
  keep: () => void;
  /** The number it wears with none picked. */
  own: number;
  /** The picked number (null: none). Read afresh: a held ◀ ▶ keeps calling the row it was pressed on. */
  pick: () => number | null;
  setPick: (n: number | null) => void;
  back: () => void;
}, sel: number): void {
  const shown = () => validNumber(p.pick()) ?? p.own;
  const random = () => p.setPick((shown() + 1 + Math.floor(Math.random() * 99)) % 100);
  const type = () => {
    const v = prompt('Racing number (0-99):', String(shown()));
    if (v === null) return;
    const n = validNumber(Number(v.trim()));
    if (v.trim() && n !== null) p.setPick(n);
    else toast('A number from 0 to 99');
  };
  setMenu($('carList'), [
    { label: p.label, sub: p.name, step: p.step, action: () => p.step(1) },
    {
      // Hold ◀ ▶ to run.
      label: 'NUMBER',
      sub: String(shown()),
      hold: true,
      chosen: p.pick() !== null,
      step: (d) => p.setPick((shown() + d + 100) % 100),
      // (A controller cannot type: there A rolls one.)
      buttons: [...(padMode() ? [] : [{ label: 'TYPE', title: 'type a number', action: type }]), { label: 'RND', title: 'a random number', action: random }],
      reset: () => p.setPick(null),
      action: () => (padMode() ? random() : type()),
    },
    { label: p.label === 'CAR' ? 'SELECT CAR' : 'SELECT COLOR', sub: padMode() ? 'or press START' : '', primary: true, action: p.keep },
    { label: 'BACK', action: p.back },
  ], sel);
}

function openCarMenu(sel = 0): void {
  state = 'menu';
  menuBack = () => openMainMenu('CAR');
  showOverlay('cars');
  if (!garage.open) {
    garage.open = true;
    triedNumber = validNumber(settings.rallyNumber);
    setShowroomDetail(true);
    previewCar(CARS.indexOf(carSpec));
  }
  setPickerMenu({
    label: 'CAR',
    name: CARS[garage.index].name,
    step: (d) => {
      previewCar(garage.index + d);
      openCarMenu(0);
    },
    keep: () => {
      const spec = CARS[garage.index];
      settings.car = spec.id;
      settings.rallyNumber = triedNumber ?? null;
      saveSettings();
      closeShowroom();
      // A run left behind the menu belongs to the old car: clear it away.
      if (spec !== carSpec) unloadWorld();
      if (spec !== carSpec) stage = null;
      showCar(spec);
      openMainMenu('CAR');
    },
    own: CARS[garage.index].number,
    pick: () => triedNumber ?? null,
    setPick: (n) => {
      triedNumber = n;
      previewCar(garage.index);
      openCarMenu(1);
    },
    back: () => openMainMenu('CAR'),
  }, sel);
}

/** Leaves the car picker (the player's own car goes back on the road). */
function closeShowroom(): void {
  if (!garage.open) return;
  // The buggy goes back to the colors it was chosen in, the car to its number.
  const bug = garage.bug;
  garage.open = garage.bug = false;
  triedNumber = undefined;
  setShowroomDetail(false);
  if (bug) wearChosenLivery();
  else garageCar(carSpec);
}

// ------------------------------------------------------------------ the trail buggy's colors
// The car picker's turntable, with the one buggy repainted in each colourway.
/** The racing number picked on the turntable (null: each colourway's own). */
let bugPick: number | null = null;
function previewBug(index: number): void {
  garage.index = (index + BUGGY_LIVERIES.length) % BUGGY_LIVERIES.length;
  const l = BUGGY_LIVERIES[garage.index];
  previewLivery(garage.index, bugPick);
  // (The color's name sits between the arrows of its row, so not up here too.)
  $('carName').textContent = 'BAJA BUG';
  $('carBlurb').textContent = `${garage.index + 1}/${BUGGY_LIVERIES.length} · ${l.blurb}`;
}

function openBuggyMenu(sel = 0): void {
  state = 'menu';
  menuBack = () => openMainMenu('BUGGY');
  showOverlay('cars');
  if (!garage.open) {
    garage.open = garage.bug = true;
    bugPick = validNumber(settings.trailBuggyNumber);
    setShowroomDetail(true);
    previewBug(settings.trailBuggyColor);
  }
  setPickerMenu({
    label: 'COLOR',
    name: BUGGY_LIVERIES[garage.index].name,
    step: (d) => {
      previewBug(garage.index + d);
      openBuggyMenu(0);
    },
    keep: () => {
      settings.trailBuggyColor = garage.index;
      settings.trailBuggyNumber = bugPick;
      saveSettings();
      closeShowroom();
      openMainMenu('BUGGY');
    },
    own: BUGGY_LIVERIES[garage.index].number,
    pick: () => bugPick,
    setPick: (n) => {
      bugPick = n;
      previewBug(garage.index);
      openBuggyMenu(1);
    },
    back: () => openMainMenu('BUGGY'),
  }, sel);
}

// ------------------------------------------------------------------ damage
const DAMAGE_LABEL: Record<DamageMode, string> = { full: 'ON (looks and handling)', visual: 'LOOKS ONLY', off: 'OFF' };

/** Takes the knocks from the last physics step. */
function takeHits(): void {
  damage.tick(DT);
  if (!car.hits.length) return;
  damage.engineAt = inBuggy ? 'rear' : (carSpec.engine ?? 'front');
  if (settings.damage !== 'off' && (state === 'running' || state === 'finished')) damage.apply(car.hits);
  car.hits.length = 0;
}

const hurtColour = (v: number) => (v < 0.05 ? '#c8d0da' : v < 0.35 ? '#ffd23a' : v < 0.7 ? '#ff8a2a' : '#ff3a2a');

function updateDamageHud(): void {
  $('damage').classList.toggle('hidden', !damage.any);
  for (const zone of ['front', 'left', 'roof', 'right', 'rear'] as const) document.getElementById(`dmg-${zone}`)!.setAttribute('fill', hurtColour(damage[zone]));
  const notes: string[] = [];
  if (settings.damage === 'full') {
    if (damage.engine > 0.35) notes.push('ENGINE');
    if (Math.abs(damage.steering) > 0.25) notes.push('STEERING');
    if (damage.susp.some((s) => s > 0.4)) notes.push('SUSPENSION');
  }
  $('dmgText').innerHTML = notes.join('<br>');
}

/** Bends the drawn car to match, and throws off whatever just broke. */
function showDamage(dt: number): void {
  if (!stage) return;
  if (shownDamage !== damage.version) {
    shownDamage = damage.version;
    let smashed = false;
    for (const piece of wreck.apply(damage)) {
      if (piece.glass) {
        smashed = true;
        debris.glass(piece.at.applyQuaternion(renderQ).add(renderP), car.v);
      } else if (piece.mesh) debris.panel(piece.mesh, renderP, renderQ, car.v);
    }
    if (smashed) audio.glass();
    updateDamageHud();
  }
  if (state === 'paused') return;
  wreck.update(dt, car.speed);
  debris.update(dt, stage);
  // A hurt engine smokes.
  if (damage.engine > 0.55 && Math.random() < dt * 30 * damage.engine) {
    smokeAt.copy(carMesh.smokeVent).applyQuaternion(renderQ).add(renderP);
    smoke.emit(smokeAt, car.v, 0.4);
  }
  smoke.update(dt);
}
const smokeAt = new THREE.Vector3();

// ------------------------------------------------------------------ championship
interface ChampSave {
  /** Rounds driven with another handbrake (T panel): their total is no record. */
  other?: number[];
  times: number[]; // player's time per finished round
  refs: number[]; // reference pace per finished round (for the rivals)
}
/** Championships on rated roads (records kept apart from the old roads' ones). */
const champId = (c: Championship) => `${c.id}~rated`;
const champKey = (c: Championship) => `project-rally:champ:${champId(c)}`;
const champSpec = (id: string) => onRoads(specById(id));
function loadChamp(c: Championship): ChampSave {
  try {
    const v = JSON.parse(localStorage.getItem(champKey(c)) ?? 'null') as ChampSave | null;
    if (v && Array.isArray(v.times) && Array.isArray(v.refs)) return v;
  } catch {
    /* ignore */
  }
  return { times: [], refs: [] };
}
function saveChamp(c: Championship, v: ChampSave): void {
  try {
    localStorage.setItem(champKey(c), JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

/** Standings after the finished rounds: player and rivals by total time. */
function standings(c: Championship, cs: ChampSave): { name: string; total: number; me: boolean }[] {
  const rows = [{ name: 'YOU', total: cs.times.reduce((a, t) => a + t, 0), me: true }];
  RIVALS.forEach((r, k) => rows.push({ name: r.name, total: cs.refs.reduce((a, ref, i) => a + rivalTime(ref, k, c.id, i), 0), me: false }));
  return rows.sort((a, b) => a.total - b.total);
}

function standingsHtml(c: Championship, cs: ChampSave, leaderGap = true): string {
  if (!cs.times.length) return '';
  const rows = standings(c, cs);
  const lead = rows[0].total;
  return (
    `<div class="head"><span>POS · DRIVER</span><span>TOTAL</span></div>` +
    rows.map((r, i) => `<div class="${r.me ? 'me' : ''}"><span>${i + 1}. ${r.name}</span><span>${fmt(r.total)}${leaderGap && i > 0 ? ` <small>+${(r.total - lead).toFixed(1)}</small>` : ''}</span></div>`).join('')
  );
}

function openChampList(sel: number | string = 0): void {
  champRun = null;
  const items: MenuItem[] = CHAMPIONSHIPS.map((c) => {
    const cs = loadChamp(c);
    return {
      label: c.name.toUpperCase(),
      sub: cs.times.length >= c.stages.length ? 'finished' : cs.times.length ? `round ${cs.times.length + 1}/${c.stages.length}` : `${c.stages.length} rounds`,
      action: () => openChampMenu(c),
    };
  });
  items.push({ label: 'BACK', action: () => openMainMenu('CHAMPIONSHIP') });
  openList('CHAMPIONSHIPS', 'times add up across the rounds', '', items, () => openMainMenu('CHAMPIONSHIP'), sel);
}

function openChampMenu(c: Championship, sel: number | string = 0): void {
  champRun = null;
  const cs = loadChamp(c);
  const done = cs.times.length >= c.stages.length;
  const next = Math.min(cs.times.length, c.stages.length - 1);
  const rec = loadBest(`champ:${champId(c)}`);
  const rounds = c.stages
    .map((r, i) => {
      const spec = champSpec(r.spec);
      const t = cs.times[i];
      return `<div class="${i === cs.times.length ? 'me' : ''}"><span>${i + 1}. ${r.title} · ${spec.name.toUpperCase()} <small>${TIME_LABEL[r.time]} · ${WEATHER_LABEL[r.weather]}</small></span><span>${t !== undefined ? fmt(t) : '—'}</span></div>`;
    })
    .join('');
  const body = rounds + (done ? '' : previewCanvas) + (cs.times.length ? `<br>${standingsHtml(c, cs)}` : '');
  const items: MenuItem[] = [];
  if (!done) {
    const r = c.stages[next];
    const spec = champSpec(r.spec);
    items.push({ primary: true, label: cs.times.length ? `ROUND ${next + 1}: ${r.title}` : 'START CHAMPIONSHIP', sub: `${spec.name} · ${describeSpec(spec)}`, action: () => startChampRound(c, next) });
    // The record of the stage on the map; the championship's own round times stay.
    items.push(resetTimeItem(spec, () => openChampMenu(c, 'RESET TIME')));
  }
  if (cs.times.length)
    items.push({
      label: done ? 'NEW CHAMPIONSHIP' : 'RESTART CHAMPIONSHIP',
      sub: 'clears this attempt',
      action: () => {
        saveChamp(c, { times: [], refs: [] });
        openChampMenu(c);
      },
    });
  const back = () => openChampList(c.name.toUpperCase());
  items.push({ label: 'BACK', action: back });
  openList(c.name.toUpperCase(), `${c.blurb} · record ${rec ? fmt(rec.time) : '—'}`, body, items, back, sel);
  if (!done) showPreview(champSpec(c.stages[next].spec));
}

function startChampRound(c: Championship, round: number): void {
  const r = c.stages[round];
  champRun = { champ: c, round };
  startStage(champSpec(r.spec), { time: r.time, weather: r.weather });
}

/** Endless lengths to step through (km; 0 = forever). */
const ENDLESS_LENGTHS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40, 50, 75, 100, 0];
const SECTOR_LENGTHS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
/** Km between biome changes (0 = off); never more often than every other sector. */
const BIOME_EVERY = [0, 3, 5, 10, 20];
/** Weather change rates: odds of a change at each sector boundary, relative to normal. */
const WEATHER_RATE: Record<string, number> = { off: 0, rare: 0.4, normal: 1, often: 1.8 };
const WEATHER_RATE_LABEL: Record<string, string> = { off: 'OFF · WEATHER STAYS', rare: 'RARE', normal: 'NORMAL', often: 'OFTEN' };

function biomeChangeLabel(b: Biome): string {
  const km = settings.endlessBiomeKm;
  if (!km) return 'OFF · THE BIOME STAYS';
  if (!biomeCanChange(b)) return `EVERY ${km} KM · NOT FROM THE COAST: IT STAYS`;
  const every = biomeEvery(b, km, settings.endlessSector);
  const why = every > km ? ` (MIN ${BIOME_MIN_SECTORS} SECTORS)` : '';
  const short = settings.endlessLength > 0 && every >= settings.endlessLength ? ' · LONGER THAN THE RUN' : ' · MOSTLY VIA A TUNNEL';
  return `EVERY ${every} KM${why}${short}`;
}
const kmLabel = (km: number) => (km === 0 ? 'FOREVER' : `${km} KM`);

function openPause(): void {
  state = 'paused';
  menuBack = resume;
  input.touch.release();
  showOverlay('pause');
  const items: MenuItem[] = [
    { label: 'RESUME', action: resume },
    { label: endless ? 'RESTART RUN' : 'RESTART STAGE', action: retry },
  ];
  if (endless && !Number.isFinite(endless.track.finishIndex) && pausedFrom === 'running') items.push({ label: 'END RUN', sub: 'see your distance', action: () => finishRun() });
  items.push({ label: 'SETTINGS', action: () => openSettings(openPause) }, { label: 'QUIT TO MENU', action: () => (endless?.trail ? trailBack() : endless ? openBuilder() : champRun ? openChampMenu(champRun.champ) : openMainMenu()) });
  setMenu($('pauseList'), items);
  placeFullscreenButton($('pauseList'));
}

let pausedFrom: State = 'running';
function resume(): void {
  state = pausedFrom;
  menuBack = null;
  showOverlay(null);
}

// ------------------------------------------------------------------ settings
const STEER_LABEL: Record<TouchSteer, string> = { drag: 'DRAG', buttons: 'BUTTONS', tilt: 'TILT' };
const VOLUME_ROWS = [
  ['MASTER', 'volume'],
  ['ENGINE', 'engineVolume'],
  ['EFFECTS', 'effectsVolume'],
  ['CO-DRIVER', 'voiceVolume'],
] as const;

function openSound(back: () => void, sel = 0): void {
  const toSettings = () => openSettings(back, 'SOUND');
  menuBack = toSettings;
  showOverlay('settings');
  const items: MenuItem[] = VOLUME_ROWS.map(([label, key]) => {
    const set = (v: number) => {
      settings[key] = Math.round(Math.min(1, Math.max(0, v)) * 20) / 20;
      saveSettings();
      applyVolumes();
    };
    return {
      label,
      slider: { get: () => settings[key], set },
      // Select steps up and wraps, for buttons without left and right.
      action: () => {
        set(settings[key] >= 1 ? 0 : settings[key] + 0.1);
        renderMenu();
      },
    };
  });
  items.push({ label: 'BACK', action: toSettings });
  setMenu($('settingsList'), items, sel);
}
const cycle = <T,>(list: T[], cur: T): T => list[(list.indexOf(cur) + 1) % list.length];
/** A setting with ◀ ▶ through its values (Enter and the pad's A: the next one). */
function optionItem<T>(label: string, sub: string, values: readonly T[], cur: T, set: (v: T) => void): MenuItem {
  const step = (dir: -1 | 1) => set(stepIn(values, cur, dir));
  return { label, sub, step, action: () => step(1) };
}
/** The next (or previous) one in a list, going round. */
function stepIn<T>(list: readonly T[], cur: T, dir: -1 | 1): T {
  return list[(list.indexOf(cur) + dir + list.length) % list.length];
}

const MINIMAP_SIZES: [number, string][] = [
  [0.7, 'SMALL'],
  [1, 'MEDIUM'],
  [1.3, 'LARGE'],
  [1.6, 'EXTRA LARGE'],
];
const MINIMAP_POS: [MinimapPos, string][] = [
  ['top', 'TOP'],
  ['top-left', 'TOP LEFT'],
  ['top-right', 'TOP RIGHT'],
  ['bottom', 'BOTTOM'],
  ['bottom-left', 'BOTTOM LEFT'],
  ['bottom-right', 'BOTTOM RIGHT'],
];
const sizeLabel = () => MINIMAP_SIZES.find(([v]) => v === settings.minimapSize)?.[1] ?? `${Math.round(settings.minimapSize * 100)}%`;
const posLabel = () => MINIMAP_POS.find(([v]) => v === settings.minimapPos)?.[1] ?? 'TOP';

const hudLayout = new HudLayout();

/** Size, spot and opacity of the minimap from the settings. */
function applyMinimap(): void {
  const c = $('minimap');
  c.style.setProperty('--mm-scale', String(settings.minimapSize));
  c.style.opacity = String(settings.minimapOpacity);
  c.dataset.pos = settings.minimapPos;
  // Trail runs: hidden unless turned on (NAVIGATION → MINIMAP IN TRAIL).
  c.classList.toggle('hidden', !minimapShown());
  hudLayout.schedule();
}
/** Whether the minimap is drawn: always on rally runs, by its setting on trails. */
function minimapShown(): boolean {
  return !trailRun || settings.trailMinimap;
}
applyMinimap();

const NOTE_SIZES: [number, string][] = [
  [0.75, 'SMALL'],
  [1, 'MEDIUM'],
  [1.3, 'LARGE'],
  [1.6, 'EXTRA LARGE'],
];
const NOTE_POS: [NotePos, string][] = [
  ['bottom-left', 'BOTTOM LEFT'],
  ['bottom', 'BOTTOM'],
  ['middle', 'MIDDLE'],
  ['top-left', 'TOP LEFT'],
];
const noteSizeLabel = () => NOTE_SIZES.find(([v]) => v === settings.noteSize)?.[1] ?? `${Math.round(settings.noteSize * 100)}%`;
const notePosLabel = () => NOTE_POS.find(([v]) => v === settings.notePos)?.[1] ?? 'BOTTOM LEFT';

/** Size and spot of the co-driver calls from the settings. */
function applyNoteStyle(): void {
  $('noteBox').dataset.pos = settings.notePos;
  $('note').style.setProperty('--ns', String(settings.noteSize));
  hudLayout.schedule();
}
applyNoteStyle();

function openNoteSettings(back: () => void, sel: number | string = 0): void {
  const toSettings = () => openSettings(back, 'CO-DRIVER CALLS');
  const reopen = (label: string) => () => openNoteSettings(back, label);
  menuBack = toSettings;
  showOverlay('settings');
  const items: MenuItem[] = [
    optionItem('TEXT SIZE', noteSizeLabel(), NOTE_SIZES.map(([v]) => v), settings.noteSize, (v) => {
      settings.noteSize = v;
      saveSettings();
      applyNoteStyle();
      reopen('TEXT SIZE')();
    }),
    optionItem('POSITION', notePosLabel(), NOTE_POS.map(([v]) => v), settings.notePos, (v) => {
      settings.notePos = v;
      saveSettings();
      applyNoteStyle();
      reopen('POSITION')();
    }),
    { label: 'BACK', action: toSettings },
  ];
  setMenu($('settingsList'), items, typeof sel === 'string' ? Math.max(0, items.findIndex((i) => i.label === sel)) : sel);
}

function openMinimapSettings(back: () => void, sel: number | string = 0): void {
  const toSettings = () => openSettings(back, 'MINIMAP');
  const reopen = (label: string) => () => openMinimapSettings(back, label);
  menuBack = toSettings;
  showOverlay('settings');
  const setOpacity = (v: number) => {
    settings.minimapOpacity = Math.round(Math.min(1, Math.max(0.2, v)) * 20) / 20;
    saveSettings();
    applyMinimap();
  };
  const items: MenuItem[] = [];
  items.push(
    optionItem('SIZE', sizeLabel(), MINIMAP_SIZES.map(([v]) => v), settings.minimapSize, (v) => {
      settings.minimapSize = v;
      saveSettings();
      applyMinimap();
      reopen('SIZE')();
    }),
    optionItem('POSITION', posLabel(), MINIMAP_POS.map(([v]) => v), settings.minimapPos, (v) => {
      settings.minimapPos = v;
      saveSettings();
      applyMinimap();
      reopen('POSITION')();
    }),
    {
      label: 'OPACITY',
      slider: { get: () => settings.minimapOpacity, set: setOpacity },
      // Select steps up and wraps, for buttons without left and right.
      action: () => {
        setOpacity(settings.minimapOpacity >= 1 ? 0.2 : settings.minimapOpacity + 0.1);
        renderMenu();
      },
    },
    { label: 'BACK', action: toSettings },
  );
  setMenu($('settingsList'), items, typeof sel === 'string' ? Math.max(0, items.findIndex((i) => i.label === sel)) : sel);
}

const ARROW_POS: [TrailArrowPos, string][] = [['top', 'TOP'], ...NOTE_POS];
const arrowPosLabel = () => ARROW_POS.find(([v]) => v === settings.trailArrowPos)?.[1] ?? 'TOP';
const arrowSizeLabel = () => NOTE_SIZES.find(([v]) => v === settings.trailArrowSize)?.[1] ?? `${Math.round(settings.trailArrowSize * 100)}%`;

/** Trail only: the arrow to the next gate, its distance and the minimap. */
function openNavSettings(back: () => void, sel: number | string = 0): void {
  const toSettings = () => openSettings(back, 'NAVIGATION');
  menuBack = toSettings;
  showOverlay('settings');
  const row = <T,>(label: string, sub: string, values: readonly T[], cur: T, set: (v: T) => void) =>
    optionItem(label, sub, values, cur, (v) => {
      set(v);
      saveSettings();
      trailHud?.applyNav();
      applyMinimap();
      openNavSettings(back, label);
    });
  const onOff = [false, true];
  const items: MenuItem[] = [
    row('ARROW', settings.trailArrow ? 'ON' : 'OFF', onOff, settings.trailArrow, (v) => (settings.trailArrow = v)),
    row('ARROW POSITION', arrowPosLabel(), ARROW_POS.map(([v]) => v), settings.trailArrowPos, (v) => (settings.trailArrowPos = v)),
    row('ARROW SIZE', arrowSizeLabel(), NOTE_SIZES.map(([v]) => v), settings.trailArrowSize, (v) => (settings.trailArrowSize = v)),
    row('DISTANCE', settings.trailDistance ? 'ON' : 'OFF', onOff, settings.trailDistance, (v) => (settings.trailDistance = v)),
    row('MINIMAP IN TRAIL', settings.trailMinimap ? 'ON' : 'OFF', onOff, settings.trailMinimap, (v) => (settings.trailMinimap = v)),
    { label: 'BACK', action: toSettings },
  ];
  setMenu($('settingsList'), items, typeof sel === 'string' ? Math.max(0, items.findIndex((i) => i.label === sel)) : sel);
}

function openSettings(back: () => void, sel: number | string = 0): void {
  menuBack = back;
  showOverlay('settings');
  const pad = firstPad();
  const reopen = (label: string) => () => openSettings(back, label);
  // Not from the pause menu: the stage being driven keeps its road.
  const items: MenuItem[] = [
    { label: 'SOUND', sub: settings.volume ? `${Math.round(settings.volume * 100)}%` : 'OFF', action: () => openSound(back) },
    {
      label: 'MINIMAP',
      sub: `${(settings.menuMode === 'trail' || trailRun) && !settings.trailMinimap ? 'OFF IN TRAIL · ' : ''}${sizeLabel()} · ${posLabel()} · ${Math.round(settings.minimapOpacity * 100)}%`,
      action: () => openMinimapSettings(back),
    },
    // Trail only: rally players never see it.
    ...(settings.menuMode === 'trail' || trailRun
      ? [{
          label: 'NAVIGATION',
          sub: `${settings.trailArrow ? `ARROW ${arrowPosLabel()}` : 'ARROW OFF'} · ${settings.trailDistance ? 'DISTANCE' : 'NO DISTANCE'} · ${settings.trailMinimap ? 'MINIMAP' : 'NO MINIMAP'}`,
          action: () => openNavSettings(back),
        }]
      : []),
    {
      label: 'CO-DRIVER CALLS',
      sub: `${noteSizeLabel()} · ${notePosLabel()}`,
      action: () => openNoteSettings(back),
    },
    optionItem('CO-DRIVER VOICE', settings.voice ? 'ON' : 'OFF · CALLS ON SCREEN ONLY', [false, true], settings.voice, (v) => {
      setVoice(v);
      reopen('CO-DRIVER VOICE')();
    }),
    optionItem('CAMERA', CAM_LABEL[chase.mode], CAM_MODES, chase.mode, (v) => {
      setCamera(v, false);
      reopen('CAMERA')();
    }),
    optionItem('FULL SCREEN', fullscreenLabel(), [0], 0, toggleFullscreen),
    optionItem<Settings['orientation']>('ORIENTATION', orientationLabel(), ['auto', 'landscape', 'portrait'], settings.orientation, (v) => {
      settings.orientation = v;
      saveSettings();
      void applyOrientation(settings.orientation).then(reopen('ORIENTATION'));
    }),
    optionItem('GRAPHICS', GFX[settings.graphics].label, GFX_ORDER, settings.graphics, (v) => {
      settings.graphics = v;
      saveSettings();
      whileBusy('APPLYING GRAPHICS…', () => {
        applyGraphics(true);
        reopen('GRAPHICS')();
      });
    }),
    optionItem<Settings['resolution']>('RESOLUTION', resolutionLabel(), ['auto', '320', '240', '200'], settings.resolution, (v) => {
      settings.resolution = v;
      saveSettings();
      applyGraphics(false);
      reopen('RESOLUTION')();
    }),
    optionItem('HIDDEN SCENERY', settings.skipHidden ? 'SKIPPED (test)' : 'DRAWN', [false, true], settings.skipHidden, (v) => {
      settings.skipHidden = v;
      saveSettings();
      applyGraphics(false);
      reopen('HIDDEN SCENERY')();
    }),
    optionItem<Settings['menuScene']>('MENU BACKGROUND', menuSceneLabel(), ['auto', 'live', 'static'], settings.menuScene, (v) => {
      settings.menuScene = v;
      saveSettings();
      reopen('MENU BACKGROUND')();
    }),
    optionItem<Settings['fpsLimit']>('FPS LIMIT', FPS_LIMIT_LABEL[settings.fpsLimit], ['auto', 'off', '60', '30'], settings.fpsLimit, (v) => {
      settings.fpsLimit = v;
      saveSettings();
      reopen('FPS LIMIT')();
    }),
    optionItem('SHOW FPS', settings.showFps ? 'ON' : 'OFF', [false, true], settings.showFps, (v) => {
      settings.showFps = v;
      saveSettings();
      applyFps();
      reopen('SHOW FPS')();
    }),
    {
      label: 'BROWSER INFO',
      sub: 'what your device and browser support',
      action: () => openBrowserInfo(reopen('BROWSER INFO')),
    },
    optionItem('OVERSTEER ASSIST', settings.driftAssist ? 'ON (arcade)' : 'OFF (sim)', [false, true], settings.driftAssist, (v) => {
      settings.driftAssist = v;
      applyDriftSetting();
      saveSettings();
      reopen('OVERSTEER ASSIST')();
    }),
    optionItem('AUTO RESET', settings.autoReset ? 'ON (back to the road when far off it)' : 'OFF', [false, true], settings.autoReset, (v) => {
      settings.autoReset = v;
      saveSettings();
      reopen('AUTO RESET')();
    }),
    optionItem<DamageMode>('DAMAGE', DAMAGE_LABEL[settings.damage], ['full', 'visual', 'off'], settings.damage, (v) => {
      settings.damage = v;
      saveSettings();
      if (settings.damage === 'off') repairCar();
      else updateDamageHud();
      reopen('DAMAGE')();
    }),
    optionItem<TouchSteer>('TOUCH STEERING', STEER_LABEL[settings.touchSteer], ['drag', 'buttons', 'tilt'], settings.touchSteer, async (v) => {
      settings.touchSteer = v;
      if (settings.touchSteer === 'tilt') await input.touch.requestTilt();
      input.touch.applyMode();
      saveSettings();
      reopen('TOUCH STEERING')();
    }),
    optionItem('AUTO ACCELERATE', settings.autoAccelerate ? 'ON (touch)' : 'OFF', [false, true], settings.autoAccelerate, (v) => {
      settings.autoAccelerate = v;
      saveSettings();
      reopen('AUTO ACCELERATE')();
    }),
    optionItem('TOUCH SENSITIVITY', `${Math.round(settings.touchSensitivity * 100)}%`, [0.7, 0.85, 1, 1.15, 1.3], settings.touchSensitivity, (v) => {
      settings.touchSensitivity = v;
      saveSettings();
      reopen('TOUCH SENSITIVITY')();
    }),
    optionItem<Settings['touchButtons']>('TOUCH MENU BUTTONS', settings.touchButtons === 'bottom' ? 'BOTTOM (top if no room)' : 'TOP', ['bottom', 'top'], settings.touchButtons, (v) => {
      settings.touchButtons = v;
      saveSettings();
      hudLayout.schedule();
      reopen('TOUCH MENU BUTTONS')();
    }),
    {
      label: 'CONTROLLER',
      sub: pad ? `${padName(pad)} · bindings, sticks, camera` : 'bindings, sticks, camera, vibration',
      action: () => controllerMenu.open(() => openSettings(back, 'CONTROLLER')),
    },
  ];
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
    {
      label: 'RESET STAGE TIMES',
      sub: 'every stage and endless time and ghost car',
      action: () => {
        if (!confirmAction('reset:stages', 'Reset ALL stage and endless times and ghost cars? This cannot be undone.')) return;
        deleteStageTimes();
        best = null; // from the pause menu: the run being driven loses its ghost too
        toast('Stage times and ghosts reset');
        reopen('RESET STAGE TIMES')();
      },
    },
    {
      label: 'RESET CHAMPIONSHIPS',
      sub: 'progress, round times and championship records',
      action: () => {
        if (!confirmAction('reset:champs', 'Reset ALL championship progress and records? This cannot be undone.')) return;
        deleteChampionships();
        champRun = null; // from the pause menu: the round being driven no longer counts
        toast('Championships reset');
        reopen('RESET CHAMPIONSHIPS')();
      },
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

// ------------------------------------------------------------------ controller
const controllerMenu = new ControllerMenu({
  show: () => showOverlay('controller'),
  setMenu: (container, items, sel) => setMenu(container, items, sel),
  setBack: (back) => (menuBack = back),
  toast: (msg) => toast(msg),
  rumble: (strong, weak, ms) => input.pad.rumble(strong, weak, ms),
});
const controllerOpen = () => !$('controller').classList.contains('hidden');

/** The camera stick as it turns the menu scene (not southpaw's, which is the
 *  left stick and moves through the menus). */
function menuStick(): { x: number; y: number } {
  const p = input.pad.state;
  if (settings.padLayout === 'southpaw') return { x: 0, y: 0 };
  // Up and down scroll a long menu instead of tilting the view behind it.
  return { x: p.lookX, y: menuScroller() ? 0 : p.lookY };
}

/** The key and button that put the car back on the road. */
function resetHint(): string {
  const pad = input.source === 'gamepad' ? firstPad() : null;
  if (!pad) return 'PRESS R TO RESET';
  const b = bindingsFor(pad, 'reset')[0];
  return b ? `PRESS ${bindingName(b, pad)} TO RESET` : 'PRESS R TO RESET';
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
  const anyOverlay = OVERLAYS.filter((o) => o !== 'whatsnew').some((o) => !$(o).classList.contains('hidden'));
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
  if (controllerOpen()) controllerMenu.refresh();
};

/** In the results of a run with another handbrake. */
const NO_RECORD_ROW = '<div><span>OTHER HANDBRAKE</span><span>NO RECORD</span></div>';

function finishRun(): void {
  if (trailRun && endless?.trail) return finishTrail(endless.trail, trailRun);
  state = 'finished';
  const time = raceTime;
  const tr = endless?.track;
  const forever = !!tr && !Number.isFinite(tr.finishIndex);
  const dist = Math.max(0, progress - (stage?.startIndex ?? 0));
  const key = endless ? endlessKey(endless.cfg) : currentSpec.id;
  // Forever runs keep the longest distance (stored in the time field).
  // (A stage being tried out keeps no time and no ghost.)
  const trial = !endless && isTrial(currentSpec);
  // (Nor does a run with another handbrake.)
  const tuned = runTuned;
  const isRecord = trial || tuned ? false : forever ? !best || dist > best.time : !best || time < best.time;
  if (isRecord) saveBest(key, forever ? { time: dist, splits: [], frames: [] } : { time, splits: [...splits], frames: endless ? [] : recorder.frames });
  // Championship: bank the round.
  const cr = champRun;
  let champDone = false;
  let champRecord = false;
  if (cr && stage instanceof Stage) {
    const cs = loadChamp(cr.champ);
    cs.times[cr.round] = time;
    cs.refs[cr.round] = referenceTime(stage);
    cs.times.length = cs.refs.length = cr.round + 1;
    cs.other = (cs.other ?? []).filter((r) => r < cr.round);
    if (tuned) cs.other.push(cr.round);
    saveChamp(cr.champ, cs);
    if (cr.round === cr.champ.stages.length - 1) {
      champDone = true;
      const total = cs.times.reduce((a, t) => a + t, 0);
      const prev = loadBest(`champ:${champId(cr.champ)}`);
      if (!cs.other.length && (!prev || total < prev.time)) {
        champRecord = true;
        saveBest(`champ:${champId(cr.champ)}`, { time: total, splits: [...cs.times], frames: [] });
      }
    }
  }
  setTimeout(() => {
    if (state !== 'finished') return;
    showOverlay('results');
    if (cr) return champResults(cr, time, isRecord, champDone, champRecord, tuned);
    const name = endless ? `${endless.track.base.name.toUpperCase()} ${forever ? 'ENDLESS' : `${endless.cfg.lengthKm} KM`}` : currentSpec.name.toUpperCase();
    $('resTitle').textContent = `${name} — ${forever ? 'RUN OVER' : 'COMPLETE'}`;
    $('resRecord').textContent = forever ? '★ NEW DISTANCE RECORD ★' : '★ NEW STAGE RECORD ★';
    $('resRecord').classList.toggle('hidden', !isRecord);
    const rows: string[] = [];
    // Long endless runs: only the last few sectors.
    splits.forEach((s, i) => {
      if (i < splits.length - 8) return;
      const d = best?.splits[i] !== undefined ? ` <small>(${fmtDelta(s - best.splits[i])})</small>` : '';
      rows.push(`<div><span>${endless ? 'SECTOR' : 'SPLIT'} ${i + 1}</span><span>${fmt(s)}${d}</span></div>`);
    });
    if (forever) {
      rows.push(`<div><span>DISTANCE</span><span>${(dist / 1000).toFixed(2)} KM</span></div>`);
      rows.push(`<div><span>TIME</span><span>${fmt(time)}</span></div>`);
      rows.push(`<div><span>AVERAGE</span><span>${time > 1 ? Math.round((dist / time) * 3.6) : 0} KM/H</span></div>`);
      if (best) rows.push(`<div><span>PREVIOUS BEST</span><span>${(best.time / 1000).toFixed(2)} KM</span></div>`);
    } else {
      rows.push(`<div><span>FINAL</span><span>${fmt(time)}</span></div>`);
      if (best) rows.push(`<div><span>PREVIOUS BEST</span><span>${fmt(best.time)}</span></div>`);
    }
    if (damage.any) rows.push(`<div><span>CAR DAMAGE</span><span>${Math.max(1, Math.round(damage.total * 100))}%</span></div>`);
    if (endless && resets) rows.push(`<div><span>RESETS</span><span>${resets}</span></div>`);
    if (tuned) rows.push(NO_RECORD_ROW);
    $('resBody').innerHTML = rows.join('');
    if (endless) {
      const cfg = endless.cfg;
      setMenu($('resList'), [
        { label: 'RETRY', sub: 'same route', action: retry },
        {
          label: 'SAVE ROUTE',
          sub: isSaved(routeOf(cfg).key) ? 'saved in SAVED STAGES' : 'keep this route in SAVED STAGES',
          action: () => {
            const r = routeOf(cfg);
            const name = askName(loadSaved().find((x) => x.key === r.key)?.name ?? r.name);
            if (name === null) return;
            toast(saveEntry({ ...r, name }) ? `Saved as ${name}` : 'Could not save: storage is full');
          },
        },
        { label: 'NEW ROUTE', action: () => startEndless({ ...cfg, seed: (Math.random() * 2 ** 31) | 0 }) },
        { label: 'MENU', action: () => openBuilder() },
      ]);
    } else
      setMenu($('resList'), [
        { label: 'RETRY', action: retry },
        ...(currentSpec.id.startsWith('seed:')
          ? [saveSeedItem(currentSpec, () => {}), { label: 'NEXT SEED', action: () => { settings.stageSeed = (settings.stageSeed + 1) % 2 ** 31; saveSettings(); startStage(seededSpec(), undefined, () => openBuilder()); } }]
          : [nextStageItem()]),
        { label: 'MENU', action: () => (currentSpec.id.startsWith('seed:') ? openBuilder() : openStageList(currentSpec.name.toUpperCase())) },
      ]);
  }, 1500);
}

/** End of a trail run (every gate passed): the record and the trail results. */
function finishTrail(spec: TrailSpec, run: trail.TrailRun): void {
  state = 'finished';
  const result: trail.TrailResult = { spec, run, time: raceTime, dist: Math.max(0, progress - (stage?.startIndex ?? 0)), frames: recorder.frames, resets, damage: damage.any ? damage.total : 0 };
  // Driven with tuning overrides (T panel): shown, but never banked as a record or ghost.
  const tuned = runTuned;
  const { best: prev, record } = tuned ? { best: trail.loadTrailBest(spec), record: false } : trail.bankTrailResult(result);
  setTimeout(() => {
    if (state !== 'finished') return;
    showOverlay('results');
    const forever = spec.lengthKm === 0;
    $('resTitle').textContent = `${spec.name.toUpperCase()} — ${forever ? 'RUN OVER' : 'COMPLETE'}`;
    $('resRecord').textContent = forever ? '★ NEW DISTANCE RECORD ★' : '★ NEW TRAIL RECORD ★';
    $('resRecord').classList.toggle('hidden', !record);
    $('resBody').innerHTML = trail.trailResultRows(result, prev, fmt).join('') + (tuned ? '<div><span>TUNED CAR</span><span>NOT SAVED AS A RECORD</span></div>' : '');
    setMenu($('resList'), trail.trailResultItems(trailHost, spec, retry, trailBack));
  }, 1500);
}

/** What the trail menus (src/trail/mode.ts) use of the game's menus. */
const trailHost: trail.TrailMenuHost<MenuItem> = {
  item: (label, action, sub, extra) => ({ label, action, sub, ...extra }),
  stepper: (label, value, step, action, hint, extra) => ({ label, sub: value, step, action: action ?? (() => step(1)), hint, ...extra }),
  openList,
  openMain: (sel) => openMainMenu(sel ?? 0),
  start: (spec, back) => openTrailPage(spec, back),
  conditionItems,
  toast,
  askName,
  copy: copyText,
  confirm: confirmAction,
  padMode,
  fmt,
  rallyCode: (text) => {
    if (!enterCode(text)) return false;
    switchMenuMode('rally');
    openBuilder('START');
    toast('A rally code: switched to RALLY');
    return true;
  },
};

/** The conditions the trail's pre-stage screen showed, for the run (and its
 *  retries). */
let trailPicked: { time: TimeOfDay; weather: Weather } | undefined;

/** A trail run: built behind the loading cover, then straight to the start. */
function startTrail(spec: TrailSpec, back: () => void, picked?: { time: TimeOfDay; weather: Weather }): void {
  trailBack = back;
  trailPicked = picked;
  askTilt(); // first, while still inside the tap (iOS requirement)
  void requestPersistence();
  whileBusy('BUILDING THE TRAIL…', () => {
    loadEndless(spec);
    startRun();
  }, true);
}

function nextStageItem(): MenuItem {
  const at = TRACKS.findIndex((t) => t.id === currentSpec.id.split('~')[0]);
  const nx = onRoads(TRACKS[(at + 1) % TRACKS.length]);
  return { label: 'NEXT STAGE', sub: nx.name, action: () => startStage(nx, undefined, () => openStageList(nx.name.toUpperCase())) };
}

/** Results of a championship round: stage classification and the overall standings. */
function champResults(cr: { champ: Championship; round: number }, time: number, stageRecord: boolean, done: boolean, record: boolean, tuned: boolean): void {
  const c = cr.champ;
  const cs = loadChamp(c);
  const ref = cs.refs[cr.round];
  const stageRows = [{ name: 'YOU', t: time, me: true }, ...RIVALS.map((r, k) => ({ name: r.name, t: rivalTime(ref, k, c.id, cr.round), me: false }))].sort((a, b) => a.t - b.t);
  const pos = stageRows.findIndex((r) => r.me) + 1;
  const overall = standings(c, cs);
  const opos = overall.findIndex((r) => r.me) + 1;
  const ord = (n: number) => `${n}${n === 1 ? 'ST' : n === 2 ? 'ND' : n === 3 ? 'RD' : 'TH'}`;
  $('resTitle').textContent = done ? `${c.name.toUpperCase()} — FINAL` : `ROUND ${cr.round + 1} · ${c.stages[cr.round].title} — ${currentSpec.name.toUpperCase()}`;
  $('resRecord').textContent = done ? (opos === 1 ? '★ CHAMPION ★' : `FINISHED ${ord(opos)} OVERALL`) + (record ? ' · NEW RECORD TOTAL' : '') : stageRecord ? '★ NEW STAGE RECORD ★' : `${ord(pos)} ON THE STAGE`;
  $('resRecord').classList.remove('hidden');
  const lead = stageRows[0].t;
  const rows = [
    `<div class="head"><span>STAGE</span><span>${fmt(time)}</span></div>`,
    ...stageRows.slice(0, 4).map((r, i) => `<div class="${r.me ? 'me' : ''}"><span>${i + 1}. ${r.name}</span><span>${fmt(r.t)}${i ? ` <small>+${(r.t - lead).toFixed(1)}</small>` : ''}</span></div>`),
    pos > 4 ? `<div class="me"><span>${pos}. YOU</span><span>${fmt(time)} <small>+${(time - lead).toFixed(1)}</small></span></div>` : '',
    `<div class="head" style="margin-top:8px"><span>OVERALL AFTER ROUND ${cr.round + 1}</span><span>${ord(opos)}</span></div>`,
    standingsHtml(c, cs).replace(/^<div class="head">.*?<\/div>/, ''),
    tuned ? NO_RECORD_ROW : '',
  ];
  $('resBody').innerHTML = `<div class="standings">${rows.join('')}</div>`;
  const items: MenuItem[] = [];
  if (!done) items.push({ label: `NEXT: ROUND ${cr.round + 2}`, sub: `${c.stages[cr.round + 1].title} · ${champSpec(c.stages[cr.round + 1].spec).name}`, action: () => startChampRound(c, cr.round + 1) });
  items.push({ label: 'RETRY ROUND', sub: 'replaces this time', action: () => startChampRound(c, cr.round) });
  items.push({ label: 'CHAMPIONSHIP', action: () => openChampMenu(c) });
  setMenu($('resList'), items);
}

/** The box the current menu scrolls in (the panel, or the builder's list). */
function menuScroller(): HTMLElement | null {
  for (let e = menuEl; e; e = e.parentElement) {
    const oy = getComputedStyle(e).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && e.scrollHeight > e.clientHeight + 1) return e;
    if (e.classList.contains('overlay')) break;
  }
  return null;
}

/**
 * Up or down in a menu, for keys and controllers. Text between the rows (a
 * guide, release notes, results) is never jumped over: where the next row is
 * more than a page away, the menu scrolls a page toward it first, and past the
 * last row it scrolls on to the end before wrapping round.
 */
function menuMove(dir: -1 | 1): void {
  // Tabbed to BACK or the like: moving on goes back to the rows.
  if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  const sc = menuScroller();
  const rows = menuEl ? [...menuEl.querySelectorAll<HTMLElement>('.item')] : [];
  const n = menuItems.length;
  if (!sc) {
    if (n) menuSel = (menuSel + dir + n) % n;
    return highlightMenu();
  }
  const box = sc.getBoundingClientRect();
  // The title row stays stuck over the top of the list on small screens.
  const head = sc.querySelector<HTMLElement>(':scope > h2');
  const top = box.top + (head && getComputedStyle(head).position === 'sticky' ? head.offsetHeight : 0);
  const page = Math.max(60, (box.bottom - top) * 0.7);
  const next = rows[menuSel + dir];
  if (next) {
    const r = next.getBoundingClientRect();
    if (dir > 0 ? r.bottom <= box.bottom + page : r.top >= top - page) {
      menuSel += dir;
      return highlightMenu();
    }
  }
  const atEnd = dir > 0 ? sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2 : sc.scrollTop <= 1;
  if (!atEnd) {
    // (A short leftover goes with this page, not a press of its own.)
    const left = dir > 0 ? sc.scrollHeight - sc.clientHeight - sc.scrollTop : sc.scrollTop;
    sc.scrollBy({ top: dir * (left <= page * 1.3 ? left : page), behavior: 'smooth' });
    return;
  }
  if (!n) return;
  // At the end: round to the other end of the list.
  menuSel = dir > 0 ? 0 : n - 1;
  sc.scrollTo({ top: dir > 0 ? 0 : sc.scrollHeight, behavior: 'smooth' });
  highlightMenu(false);
}

/** The right stick scrolls a long menu (seconds `dt`); true if it did. */
function menuStickScroll(dt: number): boolean {
  // (lookY is up-positive, and may be inverted for the camera: menus scroll
  // the way the stick is pushed.)
  const y = -input.pad.state.lookY * (settings.padInvertY ? -1 : 1);
  if (Math.abs(y) < 0.25) return false;
  // In the builder side by side, the stick reads the column under the map.
  const side = $('builder').classList.contains('hidden') ? null : $('builder').querySelector<HTMLElement>('.bside');
  const sc = side && side.scrollHeight > side.clientHeight + 1 ? side : menuScroller();
  if (!sc) return false;
  sc.scrollTop += Math.sign(y) * (Math.abs(y) - 0.2) * 1100 * dt;
  return true;
}

function menuInput(): void {
  if (input.consume('ArrowUp', 'KeyW', 'nav:up')) menuMove(-1);
  if (input.consume('ArrowDown', 'KeyS', 'nav:down')) menuMove(1);
  const slider = menuItems[menuSel]?.slider;
  const side = input.consume('ArrowLeft', 'KeyA', 'nav:left') ? -1 : input.consume('ArrowRight', 'KeyD', 'nav:right') ? 1 : 0;
  if (slider && side) {
    slider.set(slider.get() + side * 0.1);
    renderMenu();
  }
  const step = menuItems[menuSel]?.step;
  if (step && side) step(side as -1 | 1);
  holdSide(menuItems[menuSel]);
  // X (or Delete): this row back to AUTO. In the builder, Y copies the code and LB saves.
  const reset = menuItems[menuSel]?.reset;
  if (input.consume('pad:2', 'Delete', 'Backspace') && reset && menuItems[menuSel]?.chosen) reset();
  if (!$('builder').classList.contains('hidden')) {
    if (input.consume('pad:3')) $('builderCopy').click();
    if (input.consume('pad:4')) $('builderSave').click();
  }
  if (menuCorner && input.consume('KeyR', 'pad:3')) menuCorner();
  const primary = menuItems.find((it) => it.primary);
  if (primary && input.consume('pad:9')) primary.action();
  else if (input.consume('Enter', 'Space', 'pad:0', 'pad:9')) menuItems[menuSel]?.action();
  else if (input.consume('Escape', 'KeyP', 'pad:1', 'touch:pause', ...(state === 'paused' ? ['act:pause'] : []))) {
    // (The results have no back of their own: it is the last row, as the system "back" does.)
    if (state === 'finished') goBack();
    else menuBack?.();
  }
}

/** The system or browser "back": up one level in menus, pause while driving. */
function goBack(): void {
  if (isBusy()) return;
  if (controllerMenu.busy) controllerMenu.cancel();
  else if (state === 'menu' || state === 'paused') menuBack?.();
  else if (state === 'finished') {
    // The last item on the results screen leads out of it.
    if (!$('results').classList.contains('hidden')) menuItems[menuItems.length - 1]?.action();
  } else {
    pausedFrom = state;
    openPause();
  }
}

const carState = { x: 0, z: 0, vx: 0, vz: 0, fx: 0, fz: 1, halfW: 0.9, halfL: 2.1 };

// ------------------------------------------------------------------ co-driver
const SEV = ['', '1', '2', '3', '4', '5', '6'];
const KIND_CALL: Record<NonNullable<PaceNote['kind']>, string> = { jump: 'JUMP! KEEP STRAIGHT', crest: 'OVER CREST', bridge: 'NARROW BRIDGE', village: 'VILLAGE, TARMAC', narrows: 'NARROWS', ford: 'WATER SPLASH', tunnel: 'TUNNEL', hall: 'INTO HALL', rails: 'OVER RAILS', ramp: 'RAMP', torii: 'THROUGH TORII', shed: 'ROCK SHED', gate: 'THROUGH GATE', quay: 'QUAY, FLAT OUT', onsen: 'ONSEN TOWN', ski: 'SKI CROSSING, CAUTION', tarmac: 'ONTO TARMAC', gravel: 'ONTO GRAVEL', sand: 'ONTO SAND', concrete: 'ONTO CONCRETE', cobbles: 'ONTO COBBLES' };
function noteText(n: PaceNote): string {
  if (n.kind) return n.extra ?? KIND_CALL[n.kind];
  const side = n.dir < 0 ? 'LEFT' : 'RIGHT';
  let call: string;
  if (n.shape === 'hairpin') call = `${n.bend ? `${n.bend.toUpperCase()} ` : ''}${side} HAIRPIN`;
  else if (n.shape === 'acute') call = `${side} ACUTE`;
  else if (n.shape === 'square') call = `${side} SQUARE`;
  else if (n.shape === 'tightens' && n.entry) call = `${side} ${SEV[n.entry]} TIGHTENS ${SEV[n.severity]}`;
  else if (n.shape === 'opens') call = `${side} ${SEV[n.severity]} OPENS`;
  else call = `${side} ${SEV[n.severity]}`;
  if (n.long && n.shape !== 'hairpin') call += ' LONG';
  if (n.crest) call = `OVER CREST, ${call}`;
  if (n.extra) call += ` ${n.extra}`;
  if (n.into && intoNeeded(n)) call += ' INTO';
  return call;
}

/**
 * "INTO" only when the two calls come straight after each other: the next
 * corner is called within ~2 s of this one at the current speed.
 */
function intoNeeded(n: PaceNote): boolean {
  const gap = Math.max(35, car.speed * 2);
  const ahead = endless ? endless.track.notesIn(n.index + 1, n.index + gap + 1) : stage?.notes.filter((x) => x.index > n.index && x.index <= n.index + gap);
  return !!ahead?.some((x) => !x.kind);
}
/** Co-driver voice on or off (saved). Off, calls are only shown on screen. */
function setVoice(on: boolean): void {
  settings.voice = on;
  saveSettings();
  if (!on && 'speechSynthesis' in window) speechSynthesis.cancel();
}
function speak(text: string): void {
  // Off (or silent): the device's speech engine is never woken.
  if (!settings.voice || !settings.voiceVolume || !settings.volume || !('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text.toLowerCase().replace('6', 'six').replace('hairpin', 'hairpin').replace('torii', 'toree'));
  u.rate = 1.35;
  u.pitch = 0.9;
  u.volume = settings.volume * settings.voiceVolume;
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
fH.add(P, 'turnAssist', 0, 1.2, 0.01).name('turn assist (g)');
fH.add(P, 'frontBite', 0, 1, 0.01).name('front bite');
fH.add(P, 'powerUndersteer', 0, 1, 0.01).name('power understeer');
fH.add(P, 'maxSteer', 0.2, 0.9, 0.01);
fH.add(P, 'highSpeedSteer', 0.15, 1, 0.01);
fH.add(P, 'steerRate', 1, 8, 0.1);
fH.add(P, 'frontDrive', 0, 1, 0.01).name('front torque split');
fH.add(P, 'brakeBias', 0.3, 0.8, 0.01);
fH.add(P, 'brakeForce', 2000, 12000, 100);
fH.add(P, 'loadSensitivity', 0, 0.3, 0.01);
const fB = gui.addFolder('Handbrake');
const handChoice = fB
  .add({ version: handbrakeId(settings.handbrake) }, 'version', {
    'Firmer (default)': 'firmer',
    Rally: 'rally',
    Arcade: 'arcade',
  })
  .onChange((id: HandbrakeId) => {
    settings.handbrake = id;
    settings.handbrakeBrake = -1;
    handbrakeChanged();
    toast(`HANDBRAKE: ${HANDBRAKES[id].name.toUpperCase()}${otherHandbrake() ? ' · RUNS ARE NOT SAVED AS RECORDS' : ''}`);
  });
fB.domElement.title = 'Braking: the pull\'s own braking going straight; it lets go as you steer or slide. Firmer: as before with more braking. Rally: brakes harder, cuts the engine, the swing builds while held, a short pull keeps speed. Arcade: stops and swings at once. Runs with any version but Firmer, or another braking value, are not saved as records or ghosts.';
const brakeKnob = { braking: handbrakeBrake() };
const brakeSlider = fB
  .add(brakeKnob, 'braking', 0, 0.9, 0.01)
  .name('braking (g)')
  .onChange((g: number) => {
    // (Back at the version's own number, it counts as not set.)
    settings.handbrakeBrake = g === HANDBRAKES[handbrakeId(settings.handbrake)].drag ? -1 : g;
    handbrakeChanged();
  });
/** After the T panel's handbrake knobs: the car, the record flag, the badge. */
function handbrakeChanged(): void {
  saveSettings();
  applyHandbrake();
  const tuned = otherHandbrake() || (!!trailRun && trailTune.active);
  runTuned = state === 'countdown' ? tuned : runTuned || tuned;
  brakeKnob.braking = handbrakeBrake();
  brakeSlider.updateDisplay();
  updateTunedBadge();
}
const fD = gui.addFolder('Oversteer assist');
fD.add(P, 'driftAssist', 0, 1.5, 0.01).name('strength (0 = off)');
fD.add(P, 'driftAngle', 0.1, 0.8, 0.01).name('max slide angle (rad)');
fD.add(P, 'driftCarve', 0, 1.6, 0.01).name('turn while sliding');
const fC = gui.addFolder('Camera');
fC.add(chase, 'bonnetSway', 0, 1, 0.01).name('hood sway');
fC.add(chase, 'horizonLevel', 0, 0.6, 0.01).name('hood horizon level');
const fS = gui.addFolder('Suspension');
fS.add(P, 'springK', 15000, 70000, 500);
fS.add(P, 'damper', 1000, 8000, 50);
fS.add(P, 'reboundRatio', 1, 3, 0.05).name('rebound ratio');
fS.add(P, 'airGravity', 1, 2, 0.05).name('air gravity');
fS.add(P, 'antiRoll', 0, 30000, 500);
fS.add(P, 'bodyDamping', 0, 30, 0.5);
fS.add(P, 'rollover', 0, 2, 0.05);
fS.add(P, 'rollCentre', 0, 1, 0.01).name('roll center');
fS.close();
const fE = gui.addFolder('Engine & aero');
fE.add(P, 'peakTorque', 120, 500, 5);
fE.add(P, 'finalDrive', 3, 6.5, 0.05);
fE.add(P, 'drag', 0.1, 1, 0.01);
fE.add(P, 'downforce', 0, 3, 0.05);
fE.close();
const retroCfg = { resolution: 320, vertexSnap: false, affineTextures: false, dither: true, colorDepth: 64, glow: 0.3, grade: 1, camera: 'chase' };
const fR = gui.addFolder('Retro look');
fR.add(retroCfg, 'resolution', { '200p': 200, '240p (PS1)': 240, '320p': 320, '448p (PS2)': 448, native: 0 }).onChange((v: number) => {
  pipeline.verticalRes = v === 0 ? viewSize().h : v;
  resize();
});
fR.add(retroCfg, 'vertexSnap').onChange((v: boolean) => (retroUniforms.uSnap.value = v ? 1 : 0));
fR.add(retroCfg, 'affineTextures').onChange((v: boolean) => (retroUniforms.uAffine.value = v ? 1 : 0));
fR.add(retroCfg, 'dither').onChange((v: boolean) => (pipeline.dither = v));
fR.add(retroCfg, 'colorDepth', { '15-bit': 32, '18-bit': 64, '12-bit': 16, '24-bit': 256 }).onChange((v: number) => (pipeline.colorDepth = v));
fR.add(retroCfg, 'glow', 0, 1, 0.05).onChange((v: number) => (pipeline.glow = v));
fR.add(retroCfg, 'grade', 0, 2, 0.05).onChange((v: number) => (pipeline.grade = v));
const actions = {
  resetDefaults: () => {
    Object.assign(P, defaultParams);
    handChoice.setValue(DEFAULT_HANDBRAKE); // (also drops the braking slider's value)
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  },
  copyValues: () => {
    const s = JSON.stringify(P, null, 2);
    void navigator.clipboard?.writeText(s);
    console.log(s);
  },
};
const rallyOnly = [fH, handChoice, fD, fS, fE, gui.add(actions, 'resetDefaults').name('reset to defaults'), gui.add(actions, 'copyValues').name('copy values (JSON)')];

// Trail: the bug's own knobs in place of the rally ones (src/trail/tuning.ts).
const fT = gui.addFolder('Trail Baja Bug (tuning override)');
const tuneCtrls: { key: keyof typeof trailTune.values; c: ReturnType<typeof fT.add> }[] = [];
/** Marks the knobs set away from their defaults, and the HUD badge. */
function tunedChanged(): void {
  for (const { key, c } of tuneCtrls) {
    c.updateDisplay();
    c.domElement.classList.toggle('tuned', trailTune.values[key] !== trailTune.defaults[key]);
  }
  if (trailRun && trailTune.active) runTuned = true;
  updateTunedBadge();
}
const tuneActions = {
  reset: () => {
    trailTune.reset(inBuggy ? car : null);
    if (inBuggy) applyDriftSetting();
    tunedChanged();
    toast('TRAIL TUNING: DEFAULTS');
  },
  copy: () => {
    const text = trailTune.copyText();
    console.log(text);
    void copyText(text).then((ok) => {
      if (!ok) {
        // (No clipboard on plain http or in some embedded views: the old way, then by hand.)
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try {
          ok = document.execCommand('copy');
        } catch {
          ok = false;
        }
        ta.remove();
      }
      if (ok) toast('TUNING COPIED');
      else prompt('Copy these tuning values:', text);
    });
  },
  rearEngine: () => {
    trailTune.preset(inBuggy ? car : null, REAR_ENGINE_PRESET);
    if (inBuggy) applyDriftSetting();
    tunedChanged();
    toast('TRAIL TUNING: REAR-ENGINE START');
  },
};
fT.add(tuneActions, 'reset').name('RESET TO DEFAULTS');
fT.add(tuneActions, 'copy').name('COPY VALUES');
fT.add(tuneActions, 'rearEngine').name('try: rear-engine starting point');
for (const g of TUNE_GROUPS) {
  const f = fT.addFolder(g.name);
  f.domElement.title = g.about;
  for (const kn of g.knobs) {
    const def = trailTune.defaults[kn.key];
    const c = f
      .add(trailTune.values, kn.key, kn.min, kn.max, kn.step)
      .name(`${kn.label} (${+def.toFixed(3)})`)
      .onChange(() => {
        if (inBuggy) trailTune.set(car, kn.key);
        else trailTune.save(); // (kept for the next trail run)
        tunedChanged();
      });
    tuneCtrls.push({ key: kn.key, c });
  }
  f.close();
}
gui.$children.prepend(fT.domElement);
syncTuningPanel = () => {
  for (const x of rallyOnly) inBuggy ? x.hide() : x.show();
  inBuggy ? fT.show() : fT.hide();
  gui.domElement.classList.toggle('trail', inBuggy);
  tunedChanged();
};
syncTuningPanel();
const debugEl = $('debug');
const fpsEl = $('fps');
/** Debug line: how much of the stage's detailed ground is built right now. */
function terrainStats(): string {
  const t = stageGroup?.userData.terrain as TerrainStream | undefined;
  return t ? `\nterrain chunks ${t.stats.live}/${t.stats.total}` : '';
}
const FPS_LIMIT_LABEL: Record<Settings['fpsLimit'], string> = {
  auto: 'AUTO (30 on ULTRA LOW, else off)',
  off: 'OFF',
  '60': '60 FPS',
  '30': '30 FPS (smoother on weak devices, saves battery)',
};
/** Frames per second to draw at most, 0 for no cap. */
function fpsCap(): number {
  const l = settings.fpsLimit === 'auto' ? (settings.graphics === 'ultra' ? '30' : 'off') : settings.fpsLimit;
  return l === 'off' ? 0 : Number(l);
}
let lastDraw = 0;
function applyFps(): void {
  fpsEl.classList.toggle('hidden', !settings.showFps);
}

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
    holdInput.throttle = 0;
    use = holdInput;
  }
  if (settings.damage === 'full') damage.effects(car.effects);
  else car.effects = noEffects();
  car.step(DT, use, stage);
  knock.update(DT, car, stage);
  // A hit cone or barrel booms (era-2 yards).
  boomCool -= DT;
  if (knock.boom > 0) {
    audio.boom(knock.boom);
    knock.boom = 0;
    boomCool = 0.25;
  } else if (car.impact > 2 && boomCool <= 0 && (stage as { yards?: unknown }).yards) {
    for (const o of stage.obstaclesNear(car.p.x, car.p.z, boomObs))
      if (o.boom && (o.x - car.p.x) ** 2 + (o.z - car.p.z) ** 2 < (o.r + 3.1) ** 2) {
        audio.boom(Math.min(1, car.impact / 8) * o.boom);
        boomCool = 0.4;
        break;
      }
  }
  cacti.update();
  takeHits();

  if (state === 'running') {
    raceTime += DT;
    recorder.record(DT, car.p, car.q);
  }
  if (trailRun) {
    // Trail: followed off the trail too (any route between gates is allowed).
    progress = trailRun.follow(car.p.x, car.p.z, progress);
    if (progress > maxProgress) maxProgress = progress;
    if (stage.surfaceAt(car.p.x, car.p.z).onRoad && car.up.y > 0.7) lastGood = progress;
  } else {
  // (A works' way folds over and beside itself, and may be left and joined again: worksProgress.ts.)
  const works = stage.sites?.length && WayFollower.near(stage, progress) ? follower : null;
  const idx = works ? works.step(stage, car, progress, DT) : stage.nearestIndex(car.p.x, car.p.z);
  if (idx >= 0 && (works || Math.abs(idx - progress) < 150)) {
    progress = idx;
    if (progress > maxProgress) maxProgress = progress;
    if (stage.surfaceAt(car.p.x, car.p.z).onRoad && car.up.y > 0.7 && (!works || works.off < 9)) lastGood = idx;
  }
  }
  if (state === 'running') checkWrongWay();
  if (state === 'running' && trailRun) {
    // The car's move this step, through the next gate or not (prevP is where it was).
    if (trailRun.step(prevP, car.p, raceTime)) showGateTime(trailRun);
    // No sector splits on a trail: the smoke gates are its checkpoints, and
    // the finish counts only once all are passed (the hint says so).
    if ((progress >= stage.finishIndex || trailRun.crossedFinish(prevP, car.p)) && trailRun.canFinish()) finishRun();
  } else if (state === 'running') {
    while (splitIdx < stage.checkpoints.length && progress >= stage.checkpoints[splitIdx] && (progress - stage.checkpoints[splitIdx] < 40 || !!stage.sites?.length)) {
      splits.push(raceTime);
      const el = $('split');
      const prevBest = best?.splits[splitIdx];
      if (prevBest !== undefined) {
        const d = raceTime - prevBest;
        el.textContent = `${endless ? 'SECTOR' : 'SPLIT'} ${splitIdx + 1}  ${fmtDelta(d)}`;
        el.className = 'split ' + (d < 0 ? 'good' : 'bad');
      } else {
        el.textContent = `${endless ? 'SECTOR' : 'SPLIT'} ${splitIdx + 1}  ${fmt(raceTime)}`;
        el.className = 'split';
      }
      splitMsgTimer = 4;
      splitIdx++;
    }
    if (progress >= stage.finishIndex && splitIdx >= stage.checkpoints.length) finishRun();
  }
}

/** A trail gate driven through: the time against the record's at the same gate. */
function showGateTime(run: trail.TrailRun): void {
  const k = run.passed - 1;
  const gates = (best as trail.TrailBest | null)?.gates;
  // (Only against a record with the same gates: older ones left the orange gates out.)
  const prev = gates && run.total !== null && gates.length === run.total ? gates[k] : undefined;
  if (prev === undefined) return;
  const d = run.times[k] - prev;
  const el = $('split');
  el.textContent = `GATE ${k + 1}  ${fmtDelta(d)}`;
  el.className = 'split ' + (d < 0 ? 'good' : 'bad');
  splitMsgTimer = 4;
}

/** Trail: works on the gate total for up to `budgetMs` until it is known
 *  (trail.trailGateList), then marks the gates on the progress bar. */
function trailGatesWork(budgetMs: number): void {
  if (!trailRun || trailRun.total !== null || !endless?.trail) return;
  const list = trail.trailGateList(endless.trail, budgetMs);
  if (!list) return;
  trailRun.total = list.length;
  const tr = endless.track;
  setProgressMarks(list.map((i) => (i - tr.startIndex) / (tr.finishIndex - tr.startIndex)));
}

/** Puts the car back on the road. Rally: where it last drove on the road.
 *  Trail: onto the nearest point of the trail (or sample `at`), facing along
 *  it, never past the next gate still to pass. */
function resetToRoad(at?: number): void {
  if (!stage) return;
  offTrackTimer = 0;
  stuckTimer = tippedTimer = 0;
  if (trailRun) progress = lastGood = trailRun.reset(car, at ?? trailRun.nearest(car.p.x, car.p.z, progress));
  else car.reset(stage, Math.max(stage.startIndex, lastGood - 4));
  afterTeleport();
}

/** Trail: a car on its side or roof set back on its wheels where it lies,
 *  facing the same way, nudged clear of rocks, trees, water and steep ground
 *  (trail/recover.ts); onto the trail when there's nowhere clear near it. */
function rightCar(): void {
  if (!stage || !trailRun) return;
  // (Never set down further past the next gate than it lay.)
  if (!rightInPlace(trailRun.track, car, trailRun.nextGate())) return resetToRoad();
  offTrackTimer = 0;
  stuckTimer = tippedTimer = 0;
  afterTeleport();
}

/** After the car is moved: no false landing, gate crossing or camera swoop. */
function afterTeleport(): void {
  audio.resetOffroad();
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
const tmpBodyP = new THREE.Vector3();

function frame(now: number): void {
  requestAnimationFrame(frame);
  const cap = fpsCap();
  if (cap) {
    // Skip display refreshes until the next slot; the small slack keeps a
    // 60 Hz screen at an even 30 instead of dropping to 20.
    const interval = 1000 / cap;
    if (now - lastDraw < interval - 3) return;
    lastDraw = Math.max(lastDraw + interval, now - interval);
  }
  settle(now - last);
  const dt = Math.min(0.1, (now - last) / 1000);
  retroUniforms.uTime.value = (now / 1000) % 3600;
  last = now;
  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc > 0.5) {
    fps = Math.round(fpsFrames / fpsAcc);
    if (settings.showFps) fpsEl.textContent = `${fps} FPS`;
    fpsAcc = 0;
    fpsFrames = 0;
  }

  // Behind the loading cover: nothing moves, and presses are dropped.
  if (isBusy()) {
    input.endFrame();
    if (!isSettling()) return;
  }

  const inp = input.update(dt);
  if (state !== 'menu') {
    (stageGroup?.userData.terrain as TerrainStream | undefined)?.update(car.p.x, car.p.z);
    const sites = stageGroup?.userData.sites as SiteScene | null | undefined;
    if (state === 'countdown') sites?.ready(car.p, 9);
    sites?.update(chase.camera.position);
  }
  if (input.consume('KeyT')) gui._hidden ? (gui.show(), debugEl.classList.remove('hidden')) : (gui.hide(), debugEl.classList.add('hidden'));
  if (input.consume('KeyM')) audio.setMuted(!audio.muted);
  if (input.consume('KeyV')) setVoice(!settings.voice);
  const driving = state === 'running' || state === 'countdown';
  if (driving && input.consume('act:voice')) {
    setVoice(!settings.voice);
    toast(`CO-DRIVER VOICE ${settings.voice ? 'ON' : 'OFF'}`);
  }
  if (input.consume('act:recentre')) chase.recentre();
  if (input.consume('KeyC', 'touch:cam', ...(driving ? ['act:camera'] : []))) setCamera(CAM_MODES[(CAM_MODES.indexOf(chase.mode) + 1) % CAM_MODES.length]);
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $('toast').classList.add('hidden');

  if (controllerMenu.busy) {
    // Only taps, clicks and ESC while binding or testing.
    if (input.consume('Escape')) controllerMenu.cancel();
  } else if (state === 'menu' || state === 'paused') {
    menuStickScroll(dt);
    menuInput();
  } else if (state === 'finished' && !$('results').classList.contains('hidden')) {
    menuStickScroll(dt);
    menuInput();
  } else if (input.consume('Escape', 'KeyP', 'act:pause', 'touch:pause')) {
    pausedFrom = state;
    openPause();
  }
  // (Not on the frame a menu press resumed the game.)
  if (driving && (state === 'running' || state === 'countdown') && input.consume('KeyR', 'act:reset', 'touch:reset')) {
    // Trail: a car on its side or roof is righted where it lies; otherwise back onto the trail.
    if (trailRun && onSideOrRoof(car)) rightCar();
    else resetToRoad();
  }
  if (controllerOpen()) controllerMenu.update(dt);
  updateTouchVisibility();
  checkTilt();
  audio.setActive(!document.hidden && !controllerOpen() && state !== 'menu' && state !== 'paused');

  const simulating = stage && (state === 'running' || state === 'countdown' || state === 'finished');
  if (simulating && stage) {
    if (state === 'countdown') {
      const before = Math.ceil(countdown - 0.2);
      if (!isSettling()) countdown -= dt;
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

  if (endless) {
    // Stream scenery within a small per-frame budget; more if it falls behind.
    const tr = endless.track;
    // (Short views build less far ahead, so "behind" starts closer.)
    const behind = tr.placedTo < Math.min(progress + Math.min(500, endless.view.ahead - 100), tr.final - 2);
    const t0 = performance.now();
    // (Trail: a gate still to pass stays built however far on the car goes.)
    if (trailRun) endless.view.keepFrom = trailRun.keepFrom();
    endless.view.update(progress,car.p.x, car.p.z, chase.camera.position.x, chase.camera.position.z, t0 + (behind ? 14 : state === 'running' || state === 'countdown' ? 2.5 : 6));
    const works = endless.view.sites;
    if (works) {
      works.update(progress, chase.camera.position, behind ? 1.5 : state === 'running' ? 3 : 8);
      if (state === 'countdown') works.prepare(car.p, 6);
      hallCover?.keep(tr.sites ?? []);
    }
    // (In the menus the backdrop has the light.)
    if (state !== 'menu') updateEndlessLook();
    updateEndlessLabel();
  }

  if (stage && state !== 'menu') {
    // Interpolate between the last two physics states for smooth rendering.
    const alpha = state === 'paused' ? 1 : acc / DT;
    renderP.lerpVectors(prevP, car.p, alpha);
    renderQ.slerpQuaternions(prevQ, car.q, alpha);
    // The wheels go with the body exactly (see wheelPose.ts).
    carryWheels(car.wheels, prevP, prevQ, renderP, renderQ);
    // (A tuned bug's centre of mass may sit off the model's own centre.)
    const off = inBuggy ? trailTune.bodyOffset : null;
    const bodyP = off && (off.y || off.z) ? tmpBodyP.set(0, off.y, off.z).applyQuaternion(renderQ).add(renderP) : renderP;
    carMesh.update({ p: bodyP, q: renderQ }, car.wheels);
    carMesh.updateShadow(stage, bodyP, renderQ);
    carMesh.braking = inp.brake > 0.15 && car.forwardSpeed > 0.5;
    putWheelsBack(car.wheels);

    showDamage(dt);
    if (state !== 'paused') flames.update(dt, carMesh, renderP, renderQ, car.v);

    // Ghost: stays on screen when it is close to (or overlapping) the car,
    // only fading a little so the player's car still reads clearly.
    ghostMesh.root.visible = false;
    if (best && best.frames.length && (state === 'running' || state === 'finished')) {
      if (sampleGhost(best.frames, raceTime + (state === 'running' ? acc : 0), tmpV, ghostQ)) {
        ghostMesh.place(tmpV, ghostQ);
        ghostMesh.root.visible = true;
        ghostMesh.opacity = 0.2 + 0.2 * smoothstep(1.5, 9, tmpV.distanceTo(renderP));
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
          // (Mud throws its own: mudFx below.)
          if (w.surface.name === 'mud pool') continue;
          if (w.surface.name === 'puddle') {
            // Two sheets of spray from each wheel, more the faster it goes.
            if (car.speed > 2 && Math.random() < Math.min(1, car.speed / 18) * 0.7) spray.emit(w.contactPoint, car.v, Math.random() * 0.35 * Math.min(1, car.speed / 22), 1.2 + Math.min(2.4, car.speed / 9));
            continue;
          }
          petals.kick(w.contactPoint, car.v);
          // Wet ground throws far less dust.
          const rate = (w.slide * 1.4 + Math.min(1, car.speed / 30) * 0.35 * loose) * dt * 60 * (1 - 0.75 * (world.wet ?? 0));
          if (Math.random() < rate) dust.emit(w.contactPoint, car.v, w.slide);
        }
      }
      dust.update(dt);
      spray.update(dt);
      // The landscape's mud colour, from the first pool there is.
      const firstMud = stage.mud?.count ? stage.mud.patches[0].color : stage.biome.mud?.color ?? -1;
      if (firstMud !== mudColor && firstMud >= 0) mudFx.setColor((mudColor = firstMud));
      mudFx.update(dt, car, stage);
      tireMarks.update(dt, car, stage);
      if (life) life.update(dt, progress, renderP, chase.camera.position);
      // Fallen rocks the car runs into take a little of its speed.
      if (highland) car.v.multiplyScalar(Math.pow(0.95, highland.update(dt, progress, renderP, car.v, chase.camera.position)));
      for (const s of setPieces) s.update(dt, progress, chase.camera.position);
      era2Life?.update(dt, progress, renderP, chase.camera.position);
      cityLife?.update(dt, progress, renderP);
      // People get out of the car's way (peopleAside.ts).
      {
        const q = renderQ;
        const fx = 2 * (q.x * q.z + q.w * q.y);
        const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
        const l = Math.hypot(fx, fz) || 1;
        carState.x = renderP.x;
        carState.z = renderP.z;
        carState.vx = car.v.x;
        carState.vz = car.v.z;
        carState.fx = fx / l;
        carState.fz = fz / l;
        carState.halfW = car.geometry.halfW;
        carState.halfL = car.geometry.halfL;
        people.update(dt, carState, stage);
      }
      // Windmill sails.
      endless?.view.animate(dt);
      if (endless?.trail) (endless.view as TrailView).smoke.update(chase.camera.position, dt);
      for (const wheel of (stageGroup?.userData.spinners as THREE.Object3D[] | undefined) ?? []) wheel.rotation.z += dt * 0.7;
      railClank.update(dt, car, (stage as { yards?: { rails: RailCrossing[] } | null }).yards?.rails, (s, w) => audio.clank(s, w));
      audio.update(dt, car, {
        trackside: {
          covered: coveredByYard(),
          stage,
          index: progress,
          x: car.p.x,
          y: car.p.y,
          z: car.p.z,
          vx: car.v.x,
          vz: car.v.z,
          // The car's +x is its left.
          leftX: 1 - 2 * (car.q.y * car.q.y + car.q.z * car.q.z),
          leftZ: 2 * (car.q.x * car.q.z - car.q.w * car.q.y),
        },
        launch: state === 'countdown',
        handbrake: inp.handbrake > 0.1 && state === 'running',
        camera: chase.mode,
        wet: world.wet ?? 0,
        precip: endless ? (precipKind ?? null) : (cond?.precip ?? null),
        engineDamage: settings.damage === 'full' ? damage.engine : 0,
      });
      if (car.impact > 2) {
        // Anything harder than the light knock drowns it out: full volume.
        audio.impact(car.impact, car.impact > car.softImpact ? 1 : car.softVolume);
        car.softImpact = 0;
        input.pad.rumble(Math.min(1, car.impact / 8), 0.6, 220);
        car.impact = 1.9;
      } else if (state === 'running' && car.speed > 3) {
        // Light texture rumble: stronger off-road and while sliding.
        const off = soft ? 0.25 : 0.06;
        const amt = Math.min(1, car.speed / 30) * off + slide * 0.2;
        if (amt > 0.05) input.pad.rumble(amt * 0.4, amt, 120);
      }
      chase.lookIn.x = input.look.x;
      chase.lookIn.y = input.look.y;
      chase.orbitIn.x = input.orbit.x;
      chase.orbitIn.y = input.orbit.y;
      chase.lookSpeed = settings.padLookSpeed;
      // (The bonnet eye rides on the body as drawn: the buggy's lifts and tips
      // off the physics pose over bumps, and would come up through the camera.)
      const eyeOn = chase.inside ? { p: carMesh.body.position, q: carMesh.body.quaternion } : { p: renderP, q: renderQ };
      chase.update(dt, car, stage, rough * 10, eyeOn);
      // Console only: a fixed camera to look at the scenery (game.view = [x, y, z, tx, ty, tz]).
      if (debugView) {
        chase.camera.position.set(debugView[0], debugView[1], debugView[2]);
        chase.camera.lookAt(debugView[3], debugView[4], debugView[5]);
      }
    }

    // Upside down / stuck hint
    // Driven into a lake: put the car back on the road.
    if (state === 'running' && stage.waterLevel !== null && car.p.y < stage.waterLevel - 0.2 && !stage.dryPit?.(car.p.x, car.p.z)) {
      waterTimer += dt;
      if (waterTimer > 0.7) {
        waterTimer = 0;
        resetToRoad();
      }
    } else waterTimer = 0;
    // (Trail: measured from the edge of the trail's corridor.)
    const offBy = trailRun ? trailRun.offBy(car.p.x, car.p.z, progress) : stage.distanceToRoad(car.p.x, car.p.z);
    // On its side or roof (also propped up on a bank or a rock), or stuck off the road.
    const flipped = tipped(car);
    tippedTimer = flipped ? tippedTimer + dt : 0;
    // (Standing in an onsen street's creek counts too, close to the road as it is.)
    const inCreek = !!stage.creekHost && !!creekWater(stage.creekHost, car.p.x, car.p.z);
    const stuck = flipped || (state === 'running' && car.speed < 1 && (offBy > 8 || inCreek));
    stuckTimer = stuck ? stuckTimer + dt : 0;
    const farOff = trailRun ? offBy > trail.TRAIL_OUT_OF_BOUNDS - 30 : offTrackTimer > 0.8;
    // (Trail: a gate to go back for, or the finish waiting on gates.)
    const gateHint = trailRun && state === 'running' ? trailRun.status(progress, car.p.x, car.p.z) : '';
    $('hint').textContent = stuckTimer > 1.5 ? resetHint() : farOff ? (trailRun ? 'TURN BACK · FAR OFF THE TRAIL' : 'TOO FAR FROM THE ROAD') : gateHint;
    if (state === 'running') autoReset(dt, offBy);

    updateHud(dt);
    if (sky) sky.position.copy(chase.camera.position);
    precip.update(chase.camera.position);
    // Headlights: two beams from the front of the drawn car, angled slightly
    // down. A broken headlamp all but puts its own beam out.
    const inTunnel = Number.isFinite(stage.ceilingAt?.(car.p.x, car.p.z) ?? Infinity);
    // No rain or snow under a tunnel roof.
    const roofed = Number.isFinite(stage.ceilingAt?.(chase.camera.position.x, chase.camera.position.z) ?? Infinity);
    const inHall = hallCover ? hallCover.dry(precip, chase.camera.position) : precip.setDry([], 0, 0, 0);
    if (state !== 'paused') carLook.update(dt, { car, p: renderP, q: renderQ, stage, index: progress, look: world, rain: (endless ? precipKind : world.precip) === 'rain' ? (endless ? rainShare : 1) : 0, hall: hallCover }, mudFx);
    petals.setWeather((endless ? precipKind : world.precip) ?? null);
    petals.update(dt, chase.camera.position, progress, roofed);
    if (roofed && !inHall) {
      precip.points.visible = false;
      wasRoofed = true;
    } else if (wasRoofed) {
      // Out of the tunnel: the weather is back.
      precip.points.visible = !!(endless ? precipKind : world.precip);
      wasRoofed = false;
    }
    const lit = inTunnel || (world.headlights ?? 0) > 0;
    carMesh.lightsOn = lit;
    // Tail lamps: a faint red glow on whatever is behind while the lights are
    // on, and a much stronger one under braking.
    const tail = carMesh.braking ? 1.53 : lit ? 0.5 : 0;
    retroUniforms.uTail.value = damage.tailL && damage.tailR ? 0 : tail;
    if (tail > 0) {
      retroUniforms.uTailDir.value.set(0, 0, -1).applyQuaternion(renderQ);
      retroUniforms.uTailPos.value.set(0, 0.15, -2.15).applyQuaternion(renderQ).add(renderP);
      retroUniforms.uTailSide.value.set(1, 0, 0).applyQuaternion(renderQ);
      retroUniforms.uTailLamps.value.set(damage.tailL ? 0 : 1, damage.tailR ? 0 : 1);
    }
    const hl = Math.max(world.headlights ?? 0, inTunnel ? 0.8 : 0);
    retroUniforms.uHead.value = hl;
    if (hl > 0) {
      const f = tmpV.set(0, -0.08, 1).applyQuaternion(renderQ).normalize();
      retroUniforms.uHeadDir.value.copy(f);
      retroUniforms.uHeadPos.value.copy(renderP).addScaledVector(f, 2.2).add(tmpV.set(0, 0.15, 0));
      retroUniforms.uHeadSide.value.set(1, 0, 0).applyQuaternion(renderQ);
      retroUniforms.uHeadLamps.value.set(damage.headL ? 0.15 : 1, damage.headR ? 0.15 : 1);
    }
  }

  if (state === 'menu') {
    // Menus: the parked car in its landscape (no sea of cloud).
    retroUniforms.uCloudOn.value = 0;
    if (!backdrop.active) document.body.classList.add('scenic');
    syncParkedCar();
    carLook.idle(dt);
    menuFocus(dt);
    const g = GFX[settings.graphics];
    backdrop.update(dt, { mode: garage.open ? 'garage' : 'home', live: menuSceneLive(), focusX: focus.x, focusY: focus.y, quality: g.density, reach: g.fog, stickX: menuStick().x, stickY: menuStick().y });
    if (settings.menuMode === 'trail' && menuSceneLive()) trail.menuSmokeUpdate(backdrop.camera.position, dt);
  } else {
    if (backdrop.active) leaveBackdrop();
    if (stage) {
      updateCloud(dt);
      pipeline.render(renderer, scene, chase.camera, true);
    }
    else {
      renderer.setClearColor(0x101420);
      renderer.clear();
    }
  }

  if (!gui._hidden && stage) {
    const wl = car.wheels.map((w) => (w.load / 1000).toFixed(1).padStart(4)).join(' ');
    debugEl.textContent =
      `fps ${fps}\nslip ${(car.slipAngle * 57.3).toFixed(1)}°  steer ${(car.steerAngle * 57.3).toFixed(1)}°\n` +
      `loads kN [FL FR RL RR] ${wl}\nrpm ${car.rpm.toFixed(0)} gear ${car.gearLabel}\n` +
      `surface ${car.wheels[0].surface?.name ?? '-'}  idx ${progress}/${stage.length}` +
      (endless ? `\n${endless.view.stats()}` : terrainStats()) +
      `\ndraw calls ${renderer.info.render.calls}  tris ${Math.round(renderer.info.render.triangles / 1000)}k  geometries ${renderer.info.memory.geometries}` +
      (pipeline.hidden ? `\nhidden scenery: ${pipeline.hidden.skipped} of ${pipeline.hidden.seen} pieces skipped` : '');
  }
  input.endFrame();
}

/** Seconds spent driving against the road's direction (decays when not). */
let wrongWayTime = 0;
let wrongWayShown = false;
/** Warns, and keeps warning, while the car travels back along the road. */
function checkWrongWay(): void {
  if (!stage) return;
  const i = Math.max(0, Math.min(stage.length - 1, progress));
  const vx = car.v.x;
  const vz = car.v.z;
  const sp = Math.hypot(vx, vz);
  // Moving at least ~11 km/h, more than ~120° away from the road's heading.
  // Trail: a car cutting across between gates may cross the route against
  // its heading, so it is the wrong way only when also heading away from the
  // next gate.
  // (Round a works off its way, it may well go the other way for a while.)
  const astray = !!stage.sites?.length && WayFollower.near(stage, progress) && follower.off > 9;
  const against = astray ? false : trailRun ? trailRun.wrongWay(car, progress) : sp > 3 && (vx * stage.dxs[i] + vz * stage.dzs[i]) / (sp * Math.hypot(stage.dxs[i], stage.dzs[i]) || 1) < -0.5;
  wrongWayTime = against ? wrongWayTime + DT : Math.max(0, wrongWayTime - DT * 3);
  if (wrongWayTime > 1.2) {
    if (!wrongWayShown) {
      toast('⚠ WRONG WAY · TURN AROUND');
      toastTimer = 0;
    }
    wrongWayShown = true;
    // Held only while it lasts: gone half a second after turning round.
    toastTimer = Math.max(toastTimer, 0.5);
  } else if (wrongWayTime < 0.3) wrongWayShown = false;
}

/** Trail: seconds on its side or roof before the car is righted where it lies. */
const TRAIL_RIGHT_AFTER = 3;
/** Puts the car back when it is far off the road, on its roof or side, stuck,
 *  or (endless) heading back the wrong way. Trail: rights a car on its side
 *  or roof where it lies. */
function autoReset(dt: number, offBy: number): void {
  if (!stage) return;
  let why = '';
  // (Trail: going back for a missed gate is allowed; measured from it then.)
  const ahead = trailRun ? trailRun.backLimit(maxProgress) : maxProgress;
  if (endless && progress < ahead - 350) why = 'WRONG WAY';
  if (trailRun) {
    // Trail: any route between gates is allowed, so no reset for being off
    // the trail or stuck (R puts it back on the trail); far out of bounds is
    // a safety net. A car on its side or roof is righted where it lies.
    offTrackTimer = offBy > trail.TRAIL_OUT_OF_BOUNDS ? offTrackTimer + dt : 0;
    if (offTrackTimer > 1.5) why = 'OUT OF BOUNDS';
    else if (tippedTimer > TRAIL_RIGHT_AFTER) {
      resets++;
      rightCar();
      toast('BACK ON YOUR WHEELS');
      return;
    }
  } else if (settings.autoReset) {
    // Beyond ~40 m (out of the carved corridor) it counts three times as fast.
    offTrackTimer = offBy > 28 ? offTrackTimer + dt * (offBy > 60 ? 3 : 1) : Math.max(0, offTrackTimer - dt * 2);
    if (offTrackTimer > 2.5) why = 'TOO FAR FROM THE ROAD';
    else if (stuckTimer > 4) why = car.up.y < -0.5 ? 'ON THE ROOF' : tippedTimer > 0 ? 'ON ITS SIDE' : 'STUCK';
  } else offTrackTimer = 0;
  if (!why) return;
  if (why === 'WRONG WAY') lastGood = ahead;
  resets++;
  resetToRoad(why === 'WRONG WAY' && trailRun ? ahead : undefined);
  toast(`${why} · BACK ON THE ${trailRun ? 'TRAIL' : 'ROAD'}`);
}

/** The next corner call ahead of the car. */
/**
 * "ONSEN TOWN", ahead of the narrow street. It is said only into a gap: nothing
 * being spoken, and the next corner's call not due for a moment. While there is
 * no gap it waits; past the street's start it is dropped.
 */
function callOnsen(): void {
  if (!stage || trailRun || state !== 'running') return;
  const ahead = endless ? endless.track.notesIn(progress + 1, progress + Math.max(90, car.speed * 5) + 1) : stage.notes;
  const reach = Math.max(90, car.speed * 5);
  const note = ahead.find((x) => x.kind === 'onsen' && x.index > progress && x.index - progress < reach);
  if (!note || lastOnsen === note.index) return;
  // (A call goes out ~3 s before its corner: leave the voice free until then.)
  const next = (endless ? endless.track.notesIn(progress + 1, progress + 200) : stage.notes).find((x) => x.kind !== 'onsen' && x.index > progress && x.index !== lastCalled);
  if (next && next.index - progress < Math.max(45, car.speed * 3) + car.speed * 1.5) return;
  if ('speechSynthesis' in window && speechSynthesis.speaking) return;
  lastOnsen = note.index;
  onsenShown = performance.now() + 2500;
  speak(noteText(note));
}
let lastOnsen = -1;
let onsenShown = 0;

function upcomingNote(): PaceNote | undefined {
  // (No co-driver on a trail: the arrow to the next gate instead.)
  if (!stage || trailRun) return undefined;
  // ("Onsen town" is called on the side, below: it never holds up another call.)
  let n = endless ? endless.track.nextNote(progress) : stage.notes.find((x) => x.index + 10 > progress && x.kind !== 'onsen');
  if (endless && n?.kind === 'onsen') n = endless.track.notesIn(n.index + 1, progress + 150)[0];
  return n && n.index < progress + 150 ? n : undefined;
}

const minimap = new Minimap($('minimap') as HTMLCanvasElement);
/** Minimap redraws per second on ULTRA LOW (every frame otherwise). */
const MINIMAP_HZ_ULTRA = 15;
let minimapDrawn = 0;
function drawMinimap(): void {
  if (!stage || !minimapShown()) return;
  if (settings.graphics === 'ultra') {
    const now = performance.now();
    // (Slack of a few ms, so a 30 fps cap gives every other frame.)
    if (now - minimapDrawn < 1000 / MINIMAP_HZ_ULTRA - 4) return;
    minimapDrawn = now;
  }
  minimap.draw(stage, car, progress);
}

// The HUD is written only when what it shows changes: every write makes the
// browser lay the page out again.
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
/** A bar's fill, in half-percent steps (finer is not visible). */
function setWidth(el: HTMLElement, percent: number): void {
  const w = `${Math.round(Math.max(0, Math.min(100, percent)) * 2) / 2}%`;
  if (el.style.width !== w) el.style.width = w;
}
/** The pace note as last written, so the page only changes when it does. */
let noteShown = '';
function showNote(html: string): void {
  if (html === noteShown) return;
  noteShown = html;
  $('note').innerHTML = html;
}
let lastKm = -1;
function updateHud(dt: number): void {
  if (!stage) return;
  setText($('time'), fmt(raceTime));
  if (trailRun) {
    trailGatesWork(3);
    trailHud?.update(trailRun, car, progress, state === 'running' || state === 'countdown');
  }
  drawMinimap();
  setText($('speed'), String(Math.round(car.kmh)));
  setText($('gear'), car.gearLabel);
  setWidth($('rpm'), (car.rpm / car.params.redline) * 100);
  let f: number;
  if (endless && !Number.isFinite(stage.finishIndex)) {
    // Endless: the bar shows the current sector.
    const tr = endless.track;
    const into = Math.max(0, progress - tr.startIndex);
    f = (into % tr.sectorLen) / tr.sectorLen;
  } else f = Math.max(0, Math.min(1, (progress - stage.startIndex) / (stage.finishIndex - stage.startIndex)));
  setWidth($('progress').firstElementChild as HTMLElement, f * 100);
  if (endless) {
    const km = Math.floor(Math.max(0, progress - stage.startIndex) / 100);
    if (km !== lastKm) {
      lastKm = km;
      const el = document.getElementById('km');
      if (el) el.textContent = `${(km / 10).toFixed(1)} KM`;
    }
  }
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
  const note = upcomingNote();
  callOnsen();
  // (On screen beside whatever call is showing, never in its place.)
  const onsenTag = performance.now() < onsenShown ? KIND_CALL.onsen : '';
  if (!note && onsenTag) showNote(`<span class="arrow">!</span><span>${onsenTag}</span>`);
  else if (note && state !== 'finished') {
    const dist = Math.max(0, note.index - progress);
    // Shown in 5 m steps: fewer redraws, and easier to read.
    const shown = Math.round(dist / 5) * 5;
    const arrow = note.kind ? (note.kind === 'jump' || note.kind === 'crest' ? '▲' : '!') : note.dir < 0 ? '◀' : '▶';
    showNote(`<span class="arrow">${arrow}</span><span>${noteText(note)}</span><span class="dist">${dist > 5 ? shown + 'm' : ''}</span>${onsenTag ? `<span class="dist">· ${onsenTag}</span>` : ''}`);
    // Call it ~3 s ahead.
    const callDist = Math.max(45, car.speed * 3);
    if (state === 'running' && dist < callDist && lastCalled !== note.index) {
      lastCalled = note.index;
      speak(noteText(note).replace("DON'T", 'dont').replace('!', ','));
    }
  } else showNote('');
}

addEventListener('resize', resize);
applyGraphics(false);
// Short of memory, the browser may take the graphics context away and later
// give it back. three.js uploads everything again from the CPU copies, but the
// scenery let go of those (releaseSceneryAfterUpload), so it is built anew.
canvas.addEventListener('webglcontextrestored', () => {
  sizedAs = '';
  pipeline.setSkipHidden(false, renderer); // (Its buffers went with the context.)
  applyGraphics(true);
  (stageGroup?.userData.terrain as TerrainStream | undefined)?.prime(car.p.x, car.p.z);
});
applyFps();
applyDriftSetting();
applyHandbrake();
chase.setMode(settings.camera as CamMode);
applyBackdropScenes();
$('version').textContent = DEV ? `v${VERSION} · DEV ${DEV_LABEL}` : `v${VERSION}`;
openMainMenu();
$('boot').remove();
{
  const fresh = unseenReleases();
  if (fresh.length) openWhatsNew(fresh, openMainMenu);
  else markSeen();
}
requestAnimationFrame(frame);

// Handy for debugging from the console.
let debugView: number[] | null = null;
(window as unknown as { game: unknown }).game = { carLook, load(spec: TrackSpec, fixed?: { time: TimeOfDay; weather: Weather }) { loadTrack(spec, fixed); startRun(); }, sites: () => (endless ? endless.view.sites : (stageGroup?.userData.sites as SiteScene | null)), car, input, mudFx, tireMarks, petals, audio, get era2Life() { return era2Life; }, play: (id: string, time?: TimeOfDay, weather?: Weather) => startStage(onRoads(specById(id)), time ? { time, weather: weather ?? 'clear' } : undefined), get view() { return debugView; }, get renderer() { return renderer; }, get scene() { return scene; }, set view(v: number[] | null) { debugView = v; }, warp(i: number) { progress = lastGood = i + 4; resetToRoad(i + 4); }, get raceTime() { return raceTime; }, get progress() { return progress; }, get stage() { return stage; }, get carMesh() { return carMesh; }, get ghost() { return ghostMesh; }, get splits() { return splits; }, damage, pipeline, chase, backdrop, get state() { return state; }, get endless() { return endless; }, get highland() { return highland; }, get setPieces() { return setPieces; }, trail, get trailRun() { return trailRun; }, startTrail: (spec: TrailSpec) => startTrail(spec, () => openMainMenu()), setTire(t: TireId) { tire = t; car.tire = t; }, get tire() { return tire; }, hudLayout, endlessRun(biome: string, season: Season, seed = 1234, lengthKm = 8, biomeKm = settings.endlessBiomeKm) { loadEndless({ ...endlessConfig(seed), biome: applySeason(biomeById(biome), season), lengthKm, time: 'noon', weather: 'clear', changing: false, biomeKm }); startRun(); } };

// Show or hide the INSTALL APP menu item as the browser's install prompt comes and goes.
onInstallChange(() => {
  if (state === 'menu' && menuEl === $('stageList')) openMainMenu(menuItems[menuSel]?.label ?? 0);
});

// Hold the chosen orientation: an installed app can from the start, a browser
// tab only once full screen.
void applyOrientation(settings.orientation);
syncDriveFsButtons();
onFullscreenChange((active) => {
  if (active) void applyOrientation(settings.orientation).then(redrawFullscreenRow);
  const chosen = leavingFullscreen;
  leavingFullscreen = false;
  syncDriveFsButtons();
  if (state === 'paused') placeFullscreenButton($('pauseList'));
  // Dropped out mid-run (Esc, back gesture, swipe): pause, don't drive on.
  if (!active && !chosen && !shownFullscreen() && (state === 'running' || state === 'countdown')) {
    input.consume('Escape'); // the same press must not resume
    pausedFrom = state;
    openPause();
  }
  redrawFullscreenRow();
});

// A new build downloaded in the background: tell the player, never switch by ourselves.
onUpdateReady((v) => {
  toast(`Update ${v} ready · install it from the main menu`);
  if (state === 'menu' && menuEl === $('stageList')) openMainMenu(menuItems[menuSel]?.label ?? 0);
});

// Ask the browser to keep progress when the device runs low on space.
void requestPersistence();

// Don't let "back" or an accidental close throw away a run.
initBackGuard(goBack);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio.setActive(false);
});
warnBeforeLeaving(() => state === 'countdown' || state === 'running' || state === 'paused');

// Offline / installable app support (production builds only).
initServiceWorker();
trail.clearOldTrailBests();
