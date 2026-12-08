// Trail mode in the game: everything main.ts needs to run it, kept here so
// main.ts only branches at a few points.
//
//  - the buggy (model and wreck), parked in the menus and driven in a run;
//  - building a trail run (TrailTrack + TrailView);
//  - the run's rules: smoke gates judged as the car passes them, a time
//    penalty for each one missed, a reset onto the racing line, the distance
//    off the trail's corridor for the auto reset;
//  - the HUD: gates and penalty, and an arrow to the next gate where the trail
//    is hard to read;
//  - records, ghosts and saved trails, all under the `trail:` storage prefix;
//  - share codes ("TRAIL-4101-DESERT-6"), which never parse as rally codes;
//  - the trail menus (stages, builder, saved trails, results) and the menu
//    backdrop's trail scenes.

import * as THREE from 'three';
import type { Vehicle } from '../vehicle';
import type { CarModel } from '../cars/model';
import { Wreck } from '../cars/wreck';
import type { BestRun } from '../ghost';
import type { MenuBackdrop, SceneDresser } from '../menuScene';
import { retroMaterial } from '../retro';
import { colorGeo } from '../stageMesh';
import { settings, saveSettings } from '../settings';
import { BUGGY_LAYOUT, BuggyModel } from './buggy';
import { TRAIL_BIOMES, TRAIL_ERA, trailBiomeById } from './biomes';
import { TRAIL_STAGES, trailEndlessSpec, trailSpecFromSeed } from './specs';
import { TrailTrack } from './track';
import { TrailView } from './view';
import { SmokeField } from './smoke';
import { STICK_HEIGHT } from './marks';
import { tyreTrackGeometry, tyreTrackMaterial, tyreTrackMesh } from './tyreTracks';
import { GATE_PENALTY, TRAIL_STORE } from './types';
import type { Gate, TrailSpec } from './types';
import type { TimeOfDay, Weather } from '../weather';

/** Sectors (splits) of a trail. Part of how a trail is built (gantries ease
 *  its width): the fixed stages are frozen with this value, never change it. */
export const TRAIL_SECTOR_KM = 2;
/** Room either side of a gate's sticks still counted as through it (m). */
const GATE_SLACK = 0.5;
/** Below this clarity the HUD points to the next gate. */
const ARROW_BELOW = 0.55;

// ------------------------------------------------------------------ storage
const BEST = `${TRAIL_STORE}best:`;
const SAVED = `${TRAIL_STORE}saved`;

/** Record key of a trail: fixed stages by id, seeds by seed, landscape and
 *  length, endless runs by landscape and length (any route counts). */
export function trailKey(spec: TrailSpec): string {
  return spec.id.startsWith('trail-seed:') ? `${spec.id}:${spec.biome}:${spec.lengthKm}` : spec.id;
}

export function loadTrailBest(spec: TrailSpec): BestRun | null {
  try {
    const s = localStorage.getItem(BEST + trailKey(spec));
    return s ? (JSON.parse(s) as BestRun) : null;
  } catch {
    return null;
  }
}

export function saveTrailBest(spec: TrailSpec, run: BestRun): void {
  try {
    localStorage.setItem(BEST + trailKey(spec), JSON.stringify(run));
  } catch {
    /* storage full: the record is not kept */
  }
}

export function deleteTrailBest(spec: TrailSpec): void {
  try {
    localStorage.removeItem(BEST + trailKey(spec));
  } catch {
    /* ignore */
  }
}

/** A trail the player kept, by name. The spec rebuilds it exactly. */
export interface SavedTrail {
  key: string;
  name: string;
  saved: string;
  spec: TrailSpec;
}

export function loadSavedTrails(): SavedTrail[] {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED) ?? '[]') as SavedTrail[];
    return Array.isArray(list) ? list.filter((s) => s && typeof s.key === 'string' && s.spec && typeof s.spec.seed === 'number') : [];
  } catch {
    return [];
  }
}

function storeSaved(list: SavedTrail[]): boolean {
  try {
    localStorage.setItem(SAVED, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Key of a saved trail: its share code (endless runs keep their route too). */
const savedKey = (spec: TrailSpec) => trailShareCode(spec);

export function isTrailSaved(spec: TrailSpec): boolean {
  return loadSavedTrails().some((s) => s.key === savedKey(spec));
}

export function saveTrail(spec: TrailSpec, name: string): boolean {
  const list = loadSavedTrails();
  const key = savedKey(spec);
  const k = list.findIndex((s) => s.key === key);
  if (k >= 0) list[k] = { ...list[k], name };
  else list.unshift({ key, name, saved: new Date().toISOString().slice(0, 10), spec });
  return storeSaved(list);
}

export function removeSavedTrail(key: string): void {
  storeSaved(loadSavedTrails().filter((s) => s.key !== key));
}

// ------------------------------------------------------------------ share codes
/** "TRAIL-<seed>-<LANDSCAPE>-<km>[-E<era>]" (km 0: an endless run). Rally codes
 *  start with a digit, so the two can never be mistaken for each other. */
export function trailShareCode(spec: TrailSpec): string {
  return `TRAIL-${spec.seed}-${spec.biome.toUpperCase()}-${spec.lengthKm}${spec.era ? `-E${spec.era}` : ''}`;
}

/** The trail a share code stands for, or null if it is not a trail code. */
export function parseTrailCode(text: string): TrailSpec | null {
  const m = /^TRAIL-(\d+)-([A-Z]+)-(\d+)(?:-E(\d+))?$/i.exec(text.trim().replace(/\s+/g, ''));
  if (!m) return null;
  const biome = m[2].toLowerCase();
  if (!TRAIL_BIOMES.some((b) => b.id === biome)) return null;
  const seed = Number(m[1]) % 2 ** 31;
  const km = Math.min(50, Number(m[3]));
  const era = Number(m[4] ?? 0);
  const fixed = TRAIL_STAGES.find((s) => s.seed === seed && s.biome === biome && s.lengthKm === km && s.era === era);
  if (fixed) return fixed;
  return km === 0 ? { ...trailEndlessSpec(biome, seed, 0), era } : trailSpecFromSeed(seed, era, { biome, lengthKm: km });
}

// ------------------------------------------------------------------ the run
/** One drive along a trail: which gates are passed or missed, and the penalty. */
export class TrailRun {
  /** Next gate to judge (index into track.gates). */
  next = 0;
  passed = 0;
  missed = 0;
  penalty = 0;
  /** Sample of the last gate driven through (resets go back no further). */
  lastGate = -1;
  /** Route gates judged so far (warning gates only warn). */
  get judged(): number {
    return this.passed + this.missed;
  }

  constructor(readonly track: TrailTrack) {}

  /** Judges the gates the car has come level with. Returns the gates missed this step. */
  step(p: THREE.Vector3, progress: number): Gate[] | null {
    const tr = this.track;
    let missed: Gate[] | null = null;
    while (this.next < tr.gates.length && progress >= tr.gates[this.next].index) {
      const g = tr.gates[this.next++];
      if (g.warn) continue;
      const i = g.index;
      // Sideways from the gate's middle, along (-dz, dx).
      const side = (p.x - tr.xs[i]) * -tr.dzs[i] + (p.z - tr.zs[i]) * tr.dxs[i];
      if (Math.abs(side) <= g.half + GATE_SLACK) {
        this.passed++;
        this.lastGate = i;
      } else {
        this.missed++;
        this.penalty += GATE_PENALTY;
        (missed ??= []).push(g);
      }
    }
    return missed;
  }

  /** The next route gate ahead of the car, if decided yet. */
  nextGate(): Gate | null {
    const gs = this.track.gates;
    for (let k = this.next; k < gs.length; k++) if (!gs[k].warn) return gs[k];
    return null;
  }

  /** Puts the car back at sample `index`, on the racing line (where earlier
   *  cars drove), but never behind the last gate driven through. */
  reset(car: Vehicle, index: number): void {
    const tr = this.track;
    const i = Math.max(index, this.lastGate + 2, tr.startIndex);
    car.reset(tr, i);
    const o = tr.lineAt(i) * 0.8;
    car.p.x += -tr.dzs[i] * o;
    car.p.z += tr.dxs[i] * o;
    car.p.y = tr.heightAt(car.p.x, car.p.z) + car.geometry.resetLift;
  }

  /** How far outside the trail's corridor (m): 0 on it. The auto reset goes by this. */
  offBy(x: number, z: number, progress: number): number {
    const tr = this.track;
    return Math.max(0, tr.distanceToRoad(x, z) - tr.halfAt(progress));
  }
}

// ------------------------------------------------------------------ the HUD
/** Gates and penalty under the clock, and the arrow to the next gate. */
export class TrailHud {
  private gates: HTMLElement;
  private arrow: HTMLElement;
  private shownGates = '';
  private shownAngle = NaN;

  constructor() {
    this.gates = document.createElement('div');
    this.gates.id = 'trailGates';
    this.gates.style.cssText = 'font-size:13px;margin-top:4px;letter-spacing:1px;opacity:.9;text-shadow:0 1px 2px #000';
    document.getElementById('split')?.after(this.gates);
    this.arrow = document.createElement('div');
    this.arrow.id = 'gateArrow';
    this.arrow.textContent = '▲';
    this.arrow.style.cssText =
      'position:absolute;left:50%;top:25%;z-index:2;width:44px;height:44px;margin-left:-22px;font-size:38px;line-height:44px;text-align:center;' +
      'color:#ffb03a;text-shadow:0 0 4px #000,0 2px 3px #000;pointer-events:none;display:none';
    document.getElementById('hud')?.appendChild(this.arrow);
  }

  show(on: boolean): void {
    this.gates.style.display = on ? '' : 'none';
    if (!on) this.arrow.style.display = 'none';
  }

  update(run: TrailRun, car: Vehicle, progress: number, running: boolean): void {
    const pen = run.penalty ? ` · <b style="color:#ff6a4a">+${run.penalty} S</b>` : '';
    const text = run.judged ? `GATES ${run.passed}/${run.judged}${pen}` : '';
    if (text !== this.shownGates) {
      this.shownGates = text;
      this.gates.innerHTML = text;
    }
    // The arrow: only where the trail is hard to read, toward the next gate.
    const tr = run.track;
    const g = run.nextGate();
    const unclear = tr.clarityAt(progress) < ARROW_BELOW || (g && tr.clarityAt(g.index) < ARROW_BELOW);
    if (!running || !g || !unclear || g.index - progress > 260) {
      if (this.shownAngle === this.shownAngle) this.arrow.style.display = 'none';
      this.shownAngle = NaN;
      return;
    }
    const dx = tr.xs[g.index] - car.p.x;
    const dz = tr.zs[g.index] - car.p.z;
    // Car heading; (+x is the car's left when it heads +z).
    const fx = 2 * (car.q.x * car.q.z + car.q.w * car.q.y);
    const fz = 1 - 2 * (car.q.x * car.q.x + car.q.y * car.q.y);
    let rel = Math.atan2(dx, dz) - Math.atan2(fx, fz);
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    // Screen: clockwise is to the right, which is world -x of the heading.
    const deg = Math.round((-rel * 180) / Math.PI / 3) * 3;
    if (deg !== this.shownAngle) {
      this.arrow.style.transform = `rotate(${deg}deg)`;
      this.arrow.style.display = '';
      this.shownAngle = deg;
    }
  }
}

// ------------------------------------------------------------------ the buggy
let buggy: { model: BuggyModel; wreck: Wreck } | null = null;

/** The player's buggy (built when first needed). It looks like a CarModel to the game. */
export function buggyKit(): { model: CarModel; wreck: Wreck } {
  if (!buggy) {
    const model = new BuggyModel();
    buggy = { model, wreck: new Wreck(model as unknown as CarModel) };
  }
  return buggy as unknown as { model: CarModel; wreck: Wreck };
}

/** ULTRA LOW is read when the buggy is built: build it again. */
export function rebuildBuggy(dispose: (o: THREE.Object3D) => void): { model: CarModel; wreck: Wreck } {
  if (buggy) {
    buggy.model.root.removeFromParent();
    dispose(buggy.model.root);
    buggy = null;
  }
  return buggyKit();
}

/** Height to lift the buggy's root by to stand on ground at `groundY` (the menus' road). */
export function buggyLift(groundY: number): number {
  return groundY - BUGGY_LAYOUT.groundY;
}

// ------------------------------------------------------------------ building a run
export function trailTrack(spec: TrailSpec): TrailTrack {
  return new TrailTrack(spec, {
    time: settings.stageTime as TimeOfDay | 'random',
    weather: settings.stageWeather as Weather | 'random',
    sectorKm: TRAIL_SECTOR_KM,
    changing: false,
  });
}

export function trailView(track: TrailTrack, quality: number, reach: number): TrailView {
  return new TrailView(track, quality, reach);
}

// ------------------------------------------------------------------ menu backdrop
type SceneList = Parameters<MenuBackdrop['setScenes']>[0];

/** Stand-in trail scenes until WP8's dioramas: the rally scene builder in the
 *  four trail landscapes, dressed with tyre tracks and a smoking gate. */
export const TRAIL_MENU_SCENES: SceneList = [
  { name: 'DESERT TRAIL', biome: 'desert', season: 'summer', turn: 0.35, shape: 's', dip: 2, seed: 101 },
  { name: 'MOORLAND TRAIL', biome: 'moor', season: 'summer', turn: -0.45, shape: 'u', dip: 5, seed: 113 },
  { name: 'ALPINE TRAIL', biome: 'alpine', season: 'summer', turn: 0.5, shape: 's', dip: -5, seed: 127 },
  { name: 'JUNGLE TRAIL', biome: 'jungle', season: 'summer', turn: -0.4, shape: 'u', dip: 4, seed: 139 },
];

/** Smoke of the menu scenes (animated by `menuSmokeUpdate`). */
const menuSmoke = new SmokeField();
let menuTrackMat: THREE.ShaderMaterial | null = null;

export const trailSceneDresser: SceneDresser = ({ spec, land, root }) => {
  const tb = TRAIL_BIOMES.find((b) => b.base === spec.biome) ?? TRAIL_BIOMES[0];
  // Earlier cars' tracks down the road, a little off its middle.
  const line: { x: number; z: number }[] = [];
  for (let z = -70; z <= 70; z += 2) line.push({ x: land.road.x(z) + 0.6 * Math.sin(z / 23), z });
  if (!menuTrackMat) menuTrackMat = tyreTrackMaterial();
  const g = tyreTrackGeometry(line, (x, z) => land.height(x, z), { seed: spec.seed, fadeStart: 8, fadeEnd: 8 });
  if (g) root.add(tyreTrackMesh(g, menuTrackMat.clone()));
  // A gate ahead of the car: two sticks and their smoke.
  const z = 16;
  const cx = land.road.x(z);
  const cols: { x: number; y: number; z: number; color: number }[] = [];
  for (const [k, color] of [[-1, tb.smoke[0]], [1, tb.smoke[1]]] as const) {
    const x = cx + k * 4.2;
    const y = land.height(x, z);
    const stick = new THREE.Mesh(colorGeo(new THREE.CylinderGeometry(0.05, 0.05, STICK_HEIGHT, 6).translate(0, STICK_HEIGHT / 2, 0), color), retroMaterial({}));
    stick.position.set(x, y, z);
    root.add(stick);
    cols.push({ x, y, z, color });
  }
  menuSmoke.build(root, cols);
};

/** Keeps the menu scene's smoke moving. */
export function menuSmokeUpdate(camera: THREE.Vector3, dt: number): void {
  menuSmoke.update(camera, dt);
}

// ------------------------------------------------------------------ menus
/** What the trail menus need of the game. */
export interface TrailMenuHost<Item> {
  item(label: string, action: () => void, sub?: string, extra?: Partial<Item>): Item;
  openList(title: string, sub: string, body: string, items: Item[], back: () => void, sel?: number | string): void;
  openMain(sel?: string): void;
  start(spec: TrailSpec, back: () => void): void;
  toast(msg: string): void;
  askName(current: string): string | null;
  copy(text: string): Promise<boolean>;
  confirm(key: string, question: string): boolean;
  fmt(t: number): string;
  /** Stepper rows: an item with ◀ ▶. */
  stepper(label: string, value: string, step: (dir: -1 | 1) => void, action?: () => void, hint?: string): Item;
}

const kmText = (km: number) => (km === 0 ? 'FOREVER' : `${km} KM`);
const ENDLESS_KM = [3, 5, 8, 10, 15, 20, 30, 50, 0];
const SEED_KM = [0, 3, 4, 5, 6, 7, 8, 10, 12];

/** One line under a trail's name: landscape, length and the record. */
function trailSub(spec: TrailSpec, fmt: (t: number) => string): string {
  const best = loadTrailBest(spec);
  const rec = best ? (spec.lengthKm === 0 ? ` · best ${(best.time / 1000).toFixed(2)} km` : ` · best ${fmt(best.time)}`) : '';
  return `${trailBiomeById(spec.biome).name} · ${kmText(spec.lengthKm)}${rec}`;
}

export function trailMenuItems<Item>(h: TrailMenuHost<Item>): Item[] {
  const mine = loadSavedTrails().length;
  return [
    h.item('TRAIL STAGES', () => openTrailStages(h), `${TRAIL_STAGES.length} ready-made trails · buggy, smoke gates, +${GATE_PENALTY} s a missed gate`),
    h.item('TRAIL BUILDER', () => openTrailBuilder(h), 'a trail from any seed, or an endless run'),
    h.item('SAVED TRAILS', () => openSavedTrails(h), mine ? `${mine} saved` : 'trails you save show up here'),
  ];
}

export function openTrailStages<Item>(h: TrailMenuHost<Item>, sel: number | string = 0): void {
  const items = TRAIL_STAGES.map((s) => h.item(s.name.toUpperCase(), () => h.start(s, () => openTrailStages(h, s.name.toUpperCase())), trailSub(s, h.fmt)));
  items.push(h.item('BACK', () => h.openMain('TRAIL STAGES')));
  h.openList('TRAIL STAGES', 'Drive the buggy between the smoke gates. A missed gate costs time.', '', items, () => h.openMain('TRAIL STAGES'), sel);
}

/** The spec the TRAIL BUILDER's seed page stands for. */
export function builderSpec(): TrailSpec {
  const force: { biome?: string; lengthKm?: number } = {};
  if (settings.trailBiome !== 'auto') force.biome = settings.trailBiome;
  if (settings.trailKm > 0) force.lengthKm = settings.trailKm;
  return trailSpecFromSeed(settings.trailSeed, TRAIL_ERA, force);
}

function stepIn<T>(list: readonly T[], cur: T, dir: -1 | 1): T {
  const i = list.indexOf(cur);
  return list[(Math.max(0, i) + dir + list.length) % list.length];
}

export function openTrailBuilder<Item>(h: TrailMenuHost<Item>, sel: number | string = 0): void {
  const back = () => h.openMain('TRAIL BUILDER');
  const reopen = (label: string) => openTrailBuilder(h, label);
  const set = (f: () => void, label: string) => {
    f();
    saveSettings();
    reopen(label);
  };
  const biomeIds = TRAIL_BIOMES.map((b) => b.id);
  const items: Item[] = [
    h.stepper('MODE', settings.trailBuilder === 'seed' ? 'TRAIL FROM A SEED' : 'ENDLESS RUN', () => set(() => (settings.trailBuilder = settings.trailBuilder === 'seed' ? 'endless' : 'seed'), 'MODE')),
  ];
  let body = '';
  if (settings.trailBuilder === 'seed') {
    const spec = builderSpec();
    const code = trailShareCode(spec);
    body = `<p>${spec.name.toUpperCase()} · ${kmText(spec.lengthKm)}</p><p>Share code: <b>${code}</b></p>`;
    items.push(
      h.stepper('SEED', String(settings.trailSeed), (d) => set(() => (settings.trailSeed = (settings.trailSeed + d + 2 ** 31) % 2 ** 31), 'SEED'), () => {
        const v = prompt('Seed (or a TRAIL- share code):', String(settings.trailSeed));
        if (v === null) return;
        const c = parseTrailCode(v);
        if (c) applyCode(c);
        else if (/^\d+$/.test(v.trim())) settings.trailSeed = Number(v.trim()) % 2 ** 31;
        else {
          h.toast(/^\d/.test(v.trim()) ? 'That is a rally code: switch the menu to RALLY' : 'Not a seed or trail code');
          return;
        }
        saveSettings();
        reopen('SEED');
      }, 'press to type a seed or a code'),
      h.stepper('LANDSCAPE', settings.trailBiome === 'auto' ? `AUTO · ${trailBiomeById(spec.biome).name}` : trailBiomeById(settings.trailBiome).name, (d) => set(() => (settings.trailBiome = stepIn(['auto', ...biomeIds], settings.trailBiome, d)), 'LANDSCAPE')),
      h.stepper('LENGTH', settings.trailKm ? `${settings.trailKm} KM` : `AUTO · ${spec.lengthKm} KM`, (d) => set(() => (settings.trailKm = stepIn(SEED_KM, settings.trailKm, d)), 'LENGTH')),
      h.item('START', () => h.start(builderSpec(), () => openTrailBuilder(h, 'START')), trailSub(spec, h.fmt)),
      h.item('RANDOM SEED', () => set(() => (settings.trailSeed = (Math.random() * 2 ** 31) | 0), 'RANDOM SEED')),
      h.item('COPY CODE', () => void h.copy(code).then((ok) => h.toast(ok ? `Copied ${code}` : code)), code),
      h.item(isTrailSaved(spec) ? 'SAVED' : 'SAVE TRAIL', () => {
        const name = h.askName(loadSavedTrails().find((s) => s.key === savedKey(spec))?.name ?? spec.name);
        if (name === null) return;
        h.toast(saveTrail(spec, name) ? `Saved as ${name}` : 'Could not save: storage is full');
        reopen('SAVED');
      }, 'keep it in SAVED TRAILS'),
    );
  } else {
    body = '<p>A trail that goes on: a new route every start.</p>';
    items.push(
      h.stepper('LANDSCAPE', trailBiomeById(settings.trailEndlessBiome).name, (d) => set(() => (settings.trailEndlessBiome = stepIn(biomeIds, settings.trailEndlessBiome, d)), 'LANDSCAPE')),
      h.stepper('LENGTH', kmText(settings.trailEndlessKm), (d) => set(() => (settings.trailEndlessKm = stepIn(ENDLESS_KM, settings.trailEndlessKm, d)), 'LENGTH')),
      h.item('START', () => h.start(endlessSpec(), () => openTrailBuilder(h, 'START')), trailSub(trailEndlessSpec(settings.trailEndlessBiome, 0, settings.trailEndlessKm), h.fmt)),
    );
  }
  items.push(h.item('BACK', back));
  h.openList('TRAIL BUILDER', 'Make a trail of your own.', body, items, back, sel);

  function applyCode(c: TrailSpec): void {
    if (c.lengthKm === 0) {
      settings.trailBuilder = 'endless';
      settings.trailEndlessBiome = c.biome;
      settings.trailEndlessKm = 0;
    } else {
      settings.trailBuilder = 'seed';
      settings.trailSeed = c.seed;
      settings.trailBiome = c.biome;
      settings.trailKm = c.lengthKm;
    }
  }
}

/** An endless run from the builder's choices, on a new route. */
export function endlessSpec(seed = (Math.random() * 2 ** 31) | 0): TrailSpec {
  return trailEndlessSpec(settings.trailEndlessBiome, seed, settings.trailEndlessKm);
}

export function openSavedTrails<Item>(h: TrailMenuHost<Item>, sel: number | string = 0): void {
  const list = loadSavedTrails();
  const back = () => h.openMain('SAVED TRAILS');
  const items = list.map((s) =>
    h.item(s.name.toUpperCase(), () => openSavedTrail(h, s), `${trailSub(s.spec, h.fmt)} · ${s.key}`),
  );
  items.push(h.item('BACK', back));
  h.openList('SAVED TRAILS', list.length ? 'Trails you kept.' : 'Nothing saved yet: SAVE TRAIL in the TRAIL BUILDER or on the results.', '', items, back, sel);
}

function openSavedTrail<Item>(h: TrailMenuHost<Item>, s: SavedTrail, sel: number | string = 0): void {
  const back = () => openSavedTrails(h, s.name.toUpperCase());
  const code = s.key;
  h.openList(s.name.toUpperCase(), trailSub(s.spec, h.fmt), `<p>Share code: <b>${code}</b></p>`, [
    h.item('START', () => h.start(s.spec, () => openSavedTrail(h, s))),
    h.item('COPY CODE', () => void h.copy(code).then((ok) => h.toast(ok ? `Copied ${code}` : code)), code),
    h.item('RENAME', () => {
      const name = h.askName(s.name);
      if (name === null) return;
      saveTrail(s.spec, name);
      openSavedTrail(h, { ...s, name }, 'RENAME');
    }),
    h.item('DELETE', () => {
      if (!h.confirm(`del:${s.key}`, 'Delete this trail?')) return;
      removeSavedTrail(s.key);
      openSavedTrails(h);
    }),
    h.item('BACK', back),
  ], back, sel);
}

// ------------------------------------------------------------------ results
export interface TrailResult {
  spec: TrailSpec;
  run: TrailRun;
  /** Driving time (s); the result adds the penalty. */
  time: number;
  /** Distance driven (m), for endless runs. */
  dist: number;
  splits: number[];
  frames: number[];
  resets: number;
  damage: number;
}

/** Banks the record. Returns the old best and whether this run beat it. */
export function bankTrailResult(r: TrailResult): { best: BestRun | null; record: boolean; total: number } {
  const forever = r.spec.lengthKm === 0;
  const total = r.time + r.run.penalty;
  const best = loadTrailBest(r.spec);
  const record = forever ? !best || r.dist > best.time : !best || total < best.time;
  // Ghosts only where the route is always the same (not endless runs).
  const ghost = !r.spec.id.startsWith('trail-endless:');
  if (record) saveTrailBest(r.spec, forever ? { time: r.dist, splits: [], frames: [] } : { time: total, splits: r.splits, frames: ghost ? r.frames : [] });
  return { best, record, total };
}

/** Rows of the results table for a trail run. */
export function trailResultRows(r: TrailResult, best: BestRun | null, fmt: (t: number) => string): string[] {
  const rows: string[] = [];
  const total = r.time + r.run.penalty;
  if (r.spec.lengthKm === 0) {
    rows.push(`<div><span>DISTANCE</span><span>${(r.dist / 1000).toFixed(2)} KM</span></div>`);
    rows.push(`<div><span>TIME</span><span>${fmt(r.time)}</span></div>`);
    if (best) rows.push(`<div><span>PREVIOUS BEST</span><span>${(best.time / 1000).toFixed(2)} KM</span></div>`);
  } else {
    rows.push(`<div><span>DRIVING</span><span>${fmt(r.time)}</span></div>`);
    rows.push(`<div><span>GATES</span><span>${r.run.passed}/${r.run.judged}</span></div>`);
    if (r.run.missed) rows.push(`<div><span>PENALTY</span><span>${r.run.missed} MISSED · +${r.run.penalty} S</span></div>`);
    rows.push(`<div><span>FINAL</span><span>${fmt(total)}</span></div>`);
    if (best) rows.push(`<div><span>PREVIOUS BEST</span><span>${fmt(best.time)}</span></div>`);
  }
  if (r.damage > 0) rows.push(`<div><span>BUGGY DAMAGE</span><span>${Math.max(1, Math.round(r.damage * 100))}%</span></div>`);
  if (r.resets) rows.push(`<div><span>RESETS</span><span>${r.resets}</span></div>`);
  return rows;
}

/** The results screen's choices after a trail run. */
export function trailResultItems<Item>(h: TrailMenuHost<Item>, spec: TrailSpec, retry: () => void, back: () => void): Item[] {
  const items: Item[] = [h.item('RETRY', retry, 'same trail')];
  const fixed = TRAIL_STAGES.indexOf(spec);
  if (fixed >= 0) {
    const nx = TRAIL_STAGES[(fixed + 1) % TRAIL_STAGES.length];
    items.push(h.item('NEXT STAGE', () => h.start(nx, () => openTrailStages(h, nx.name.toUpperCase())), nx.name));
  } else {
    items.push(
      h.item(isTrailSaved(spec) ? 'SAVED' : 'SAVE TRAIL', () => {
        const name = h.askName(loadSavedTrails().find((s) => s.key === savedKey(spec))?.name ?? spec.name);
        if (name === null) return;
        h.toast(saveTrail(spec, name) ? `Saved as ${name}` : 'Could not save: storage is full');
      }, trailShareCode(spec)),
    );
    if (spec.id.startsWith('trail-endless:')) items.push(h.item('NEW TRAIL', () => h.start(trailEndlessSpec(spec.biome, (Math.random() * 2 ** 31) | 0, spec.lengthKm), back)));
  }
  items.push(h.item('MENU', back));
  return items;
}
