// Trail mode in the game: everything main.ts needs to run it, kept here so
// main.ts only branches at a few points.
//
//  - the buggy (model and wreck), parked in the menus and driven in a run;
//  - building a trail run (TrailTrack + TrailView);
//  - the run's rules: every smoke gate must be driven through, in order (a
//    missed one waits for the car to come back), resets onto the nearest
//    point of the trail short of the next gate (recover.ts rights a car on
//    its side where it lies), and the distance off the trail's corridor (only a far one resets on its own:
//    the player may take any route between gates);
//  - the HUD: gates passed out of the trail's total, what to do about a
//    missed gate, and an
//    arrow to the next gate (arrow.ts) (trail runs have no co-driver and no splits);
//  - records, ghosts and saved trails, all under the `trail:` storage prefix;
//  - share codes ("TRAIL-4101-DESERT-6"), which never parse as rally codes;
//  - the trail menus (stages, builder, saved trails, results) and the menu
//    backdrop's trail scenes.

import * as THREE from 'three';
import type { Vehicle } from '../vehicle';
import type { CarModel } from '../cars/model';
import { Wreck } from '../cars/wreck';
import type { BestRun } from '../ghost';
import { settings, saveSettings } from '../settings';
import { askCode } from '../codeEntry';
import { BUGGY_LAYOUT, BuggyModel, buggyLivery } from './buggy';
import { BuggyWreck } from './buggyGlass';
import { TRAIL_BIOMES, TRAIL_ERA, trailBiomeById } from './biomes';
import { TRAIL_STAGES, trailEndlessSpec, trailSpecFromSeed, trailStyleName } from './specs';
import { TrailTrack } from './track';
import { TrailView } from './view';
import { TRAIL_STORE } from './types';
import { gateFacing, pastGate, throughGate } from './gates';
import { GateArrow, arrowAim } from './arrow';
import type { Gate, TrailBuild, TrailFeatureKind, TrailSpec, TrailStep, TrailStyle } from './types';
import { TIMES, TIME_LABEL, WEATHERS, WEATHER_LABEL } from '../weather';
import type { TimeOfDay, Weather } from '../weather';
import { SEASONS, SEASON_LABEL, applySeason } from '../seasons';
import { biomeById } from '../tracks';
import type { Biome, Season } from '../biomes';
import { SECTION_KMS, STEP_LABEL, buildText, parseOptsCode, sectionsText, trailOptsCode, withTrailBuild } from './build';
import { STYLE_NAME, trailStyleOf } from './style';

/** Sector length of a trail. Trails show no splits, gantries or weather
 *  changes, but generation shared with the rally road still steps round the
 *  sector boundaries: the fixed stages are frozen with this value, never
 *  change it. */
export const TRAIL_SECTOR_KM = 2;
/** Metres outside the trail's corridor at which the car is put back on its own. */
export const TRAIL_OUT_OF_BOUNDS = 150;
/** Half width (m) of the corridor along the straight way from one gate to
 *  the next (TrailRun.offBy): a detour of up to ~190 m off it is in bounds. */
const CORRIDOR_HALF = 40;
/** Within this (m) of the next gate there is no WRONG WAY: the car is at it. */
const GATE_CLOSE = 80;

// ------------------------------------------------------------------ storage
// `best2:` since the 0.27.0 stage freeze: records under `best:` came from
// routes that no longer exist, and are cleared once (clearOldTrailBests).
const BEST = `${TRAIL_STORE}best2:`;
const OLD_BEST = `${TRAIL_STORE}best:`;

/** Deletes trail records from before the stage freeze. Safe to call often. */
export function clearOldTrailBests(): void {
  try {
    const old: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(OLD_BEST)) old.push(k);
    }
    for (const k of old) localStorage.removeItem(k);
  } catch {
    // Storage unavailable: nothing to clear.
  }
}
const SAVED = `${TRAIL_STORE}saved`;

/** Record key of a trail: fixed stages by id, seeds by seed, landscape and
 *  length, endless runs by landscape and length (any route counts). */
export function trailKey(spec: TrailSpec): string {
  return spec.id.startsWith('trail-seed:') ? `${spec.id}:${spec.biome}:${spec.lengthKm}` : spec.id;
}

/** A trail record. `splits` stay empty (trails have no sectors): `gates`
 *  holds the time at each gate instead, in order. */
export interface TrailBest extends BestRun {
  gates?: number[];
}

export function loadTrailBest(spec: TrailSpec): TrailBest | null {
  try {
    const s = localStorage.getItem(BEST + trailKey(spec));
    return s ? (JSON.parse(s) as TrailBest) : null;
  } catch {
    return null;
  }
}

export function saveTrailBest(spec: TrailSpec, run: TrailBest): void {
  try {
    localStorage.setItem(BEST + trailKey(spec), JSON.stringify(run));
  } catch {
    /* storage full: the record is not kept */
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
/** "TRAIL-<seed>-<LANDSCAPE>-<km>[-E<era>][-<options>]" (km 0: an endless
 *  run; options: the TRAIL BUILDER's choices, trail/build.ts). Rally codes
 *  start with a digit, so the two can never be mistaken for each other. A
 *  fixed stage's code is its seed's (it parses back to the stage). */
export function trailShareCode(spec: TrailSpec): string {
  const fixed = !spec.id.startsWith('trail-seed:') && !spec.id.startsWith('trail-endless:');
  const opts = fixed ? '' : trailOptsCode(spec);
  return `TRAIL-${spec.seed}-${spec.biome.toUpperCase()}-${spec.lengthKm}${spec.era ? `-E${spec.era}` : ''}${opts ? `-${opts}` : ''}`;
}

/** The trail a share code stands for, or null if it is not a trail code. */
export function parseTrailCode(text: string): TrailSpec | null {
  const m = /^TRAIL-(\d+)-([A-Z]+)-(\d+)(?:-E(\d+))?(?:-((?:[A-Z]\d+)+))?$/i.exec(text.trim().replace(/\s+/g, ''));
  if (!m) return null;
  const biome = m[2].toLowerCase();
  if (!TRAIL_BIOMES.some((b) => b.id === biome)) return null;
  const seed = Number(m[1]) % 2 ** 31;
  const km = Math.min(50, Number(m[3]));
  const era = Number(m[4] ?? 0);
  const opts = m[5] ? parseOptsCode(m[5]) : { build: {} };
  if (!opts) return null;
  const fixed = !m[5] && TRAIL_STAGES.find((s) => s.seed === seed && s.biome === biome && s.lengthKm === km && s.era === era);
  if (fixed) return fixed;
  const spec = km === 0 ? { ...trailEndlessSpec(biome, seed, 0), era } : trailSpecFromSeed(seed, era, { biome, lengthKm: km });
  return withTrailBuild(spec, opts.style, opts.build);
}

// ------------------------------------------------------------------ the run
/** Samples either side of the car's progress searched for the route, far off it. */
const OFF_SCAN = 600;
/** Samples back from the last gate passed that the car's place along the
 *  trail may still be judged at when off the trail (TrailRun.follow). */
const FOLLOW_BACK = 60;
/** Room beyond the trail's edge either side still counted as through the
 *  finish (m), outside its smoke sticks. */
const FINISH_REACH = 6;

/** Metres past a gate (along the trail) from which it counts as missed:
 *  the HUD says to go back for it. */
export const GATE_MISSED_PAST = 60;

/** One drive along a trail: the gates passed. Every smoke gate must be
 *  driven through, in order, the orange warning gates before a hazard too
 *  (they count like any other; the HUD names the hazard). A gate missed
 *  stays the next one until the car comes back for it, and the finish only
 *  counts once all are passed. */
export class TrailRun {
  passed = 0;
  /** Sample of the last gate passed (the next gate is the first one after it). Gates are decided as the road streams in, so
   *  this goes by position along the trail, not by place in the list. */
  lastGate = -1;
  /** Driving time at each gate, in order (the record keeps them). */
  readonly times: number[] = [];
  /** Gates on the whole trail, once worked out (never for a forever run). */
  total: number | null = null;

  constructor(readonly track: TrailTrack) {}

  /** Judges the car's move from `from` to `to` (one physics step) at driving
   *  time `time`: true if it went through the next gate (or the next few,
   *  should two stand within one step of each other). */
  step(from: { x: number; z: number }, to: { x: number; z: number }, time: number): boolean {
    const before = this.passed;
    for (let g = this.nextGate(); g && throughGate(this.track, g, from.x, from.z, to.x, to.z); g = this.nextGate()) {
      this.passed++;
      this.lastGate = g.index;
      this.times.push(time);
    }
    return this.passed > before;
  }

  /** The next gate to drive through, if decided yet. */
  nextGate(): Gate | null {
    for (const g of this.track.gates) if (g.index > this.lastGate) return g;
    return null;
  }

  /** Gates still to pass among those decided (all of them by the finish). */
  get left(): number {
    let n = 0;
    for (const g of this.track.gates) if (g.index > this.lastGate) n++;
    return n;
  }

  /** Whether the car (at `progress`, (x, z)) has gone clearly past the next
   *  gate without driving through it. */
  missedNext(progress: number, x: number, z: number): boolean {
    const g = this.nextGate();
    return !!g && progress > g.index + GATE_MISSED_PAST && pastGate(this.track, g, x, z) > GATE_MISSED_PAST * 0.5;
  }

  /** At or past the finish line (`progress`): whether the run may end there. */
  canFinish(): boolean {
    return this.nextGate() === null;
  }

  /** What the player must do about the gates now, or '' (the HUD's hint). */
  status(progress: number, x: number, z: number): string {
    const fin = this.track.finishIndex;
    if (Number.isFinite(fin) && progress >= fin && !this.canFinish()) {
      const n = this.left;
      return `PASS ALL GATES TO FINISH · ${n} LEFT`;
    }
    if (this.missedNext(progress, x, z)) return `GATE ${this.passed + 1} MISSED · GO BACK`;
    return '';
  }

  /** Puts the car back on the trail at sample `at` (the nearest to the car,
   *  see `nearest`), on the racing line and facing along the trail, but never
   *  past the next gate still to pass: a missed gate is waiting just ahead
   *  after a reset. Returns the sample it was put at. */
  reset(car: Vehicle, at: number): number {
    const tr = this.track;
    const g = this.nextGate();
    // Short of the next gate (20 samples, or just past the last one when the two stand close).
    const cap = g ? Math.max(g.index - 20, Math.min(g.index - 2, this.lastGate + 2)) : Infinity;
    const i = Math.max(tr.startIndex, Math.min(at, cap));
    car.reset(tr, i);
    const o = tr.lineAt(i) * 0.8;
    car.p.x += -tr.dzs[i] * o;
    car.p.z += tr.dxs[i] * o;
    car.p.y = tr.heightAt(car.p.x, car.p.z) + car.geometry.resetLift;
    return i;
  }

  /** The trail sample nearest (x, z): searched within OFF_SCAN of `progress`
   *  (the car's place along the trail), so a stretch of trail looping back
   *  close by never counts. */
  nearest(x: number, z: number, progress: number, floor = 0): number {
    const tr = this.track;
    let best = Infinity;
    let at = progress;
    const n = Math.min(tr.xs.length, tr.final);
    for (let k = Math.max(floor, progress - OFF_SCAN); k < Math.min(n, progress + OFF_SCAN); k++) {
      const q = (tr.xs[k] - x) ** 2 + (tr.zs[k] - z) ** 2;
      if (q < best) {
        best = q;
        at = k;
      }
    }
    return at;
  }

  /** Where the endless "driven back too far" reset measures from: the last
   *  gate passed (the start before the first). Anywhere on from it is fair:
   *  a line of the player's own between gates may pass close to the trail
   *  well short of where the car has been, and going back for a missed gate
   *  is allowed. */
  backLimit(maxProgress: number): number {
    return Math.min(maxProgress, Math.max(this.track.startIndex, this.lastGate));
  }

  /** How far outside the trail's corridor (m): 0 on it. Only far out
   *  (TRAIL_OUT_OF_BOUNDS) puts the car back on its own. The corridor is the
   *  trail itself and, as players take their own line, the straight way from
   *  the last gate passed (or the start) to the next one (or the finish),
   *  CORRIDOR_HALF either side of it: whichever the car is nearer. */
  offBy(x: number, z: number, progress: number): number {
    const tr = this.track;
    const d = tr.distanceToRoad(x, z);
    let off: number;
    if (d < 1e8) off = Math.max(0, d - tr.halfAt(progress));
    else {
      // The road's distance field reaches ~40 m out: further, the nearest of
      // the route's samples within OFF_SCAN of the car's progress.
      let best = Infinity;
      let at = progress;
      const n = Math.min(tr.xs.length, tr.final);
      for (let i = Math.max(0, progress - OFF_SCAN); i < Math.min(n, progress + OFF_SCAN); i += 3) {
        const q = (tr.xs[i] - x) ** 2 + (tr.zs[i] - z) ** 2;
        if (q < best) {
          best = q;
          at = i;
        }
      }
      off = best === Infinity ? 0 : Math.max(0, Math.sqrt(best) - tr.halfAt(at));
    }
    if (off <= 0) return 0;
    // The way from the last gate to the next.
    const to = gateTarget(this);
    if (!to) return off;
    const a = Math.max(tr.startIndex, this.lastGate);
    const ax = tr.xs[a];
    const az = tr.zs[a];
    const sx = to.x - ax;
    const sz = to.z - az;
    const L2 = sx * sx + sz * sz;
    const u = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / L2)) : 0;
    const way = Math.hypot(x - ax - sx * u, z - az - sz * u) - CORRIDOR_HALF;
    return Math.max(0, Math.min(off, way));
  }

  /** Sample from which the trail's scenery is kept however far on the car
   *  goes (EndlessView.keepFrom): from a little before the next gate still to
   *  pass, so a gate missed and come back for is still there, smoke, ground
   *  and all. */
  keepFrom(): number {
    const g = this.nextGate();
    return g ? g.index - 150 : Infinity;
  }

  /** The car's place along the trail (its `progress`) after it moved to
   *  (x, z), from where it was (`progress`). */
  follow(x: number, z: number, progress: number): number {
    const tr = this.track;
    const idx = tr.nearestIndex(x, z);
    if (idx >= 0 && Math.abs(idx - progress) < 150) return idx;
    // The stretch of trail the car is on its way along: from a little before
    // the last gate passed to a little past the next one (or the finish).
    // Off the trail, the car's place is only ever looked for in there, so a
    // pass of the trail from earlier on that comes close (a trail winding
    // back near itself) never holds it back short of the gates and finish
    // still to come.
    const from = Math.max(tr.startIndex, this.lastGate - FOLLOW_BACK);
    const g = this.nextGate();
    const to = g ? g.index + GATE_MISSED_PAST * 2 : Infinity;
    // On the trail at a place far from the last one, but in that stretch (a
    // line cut across a long bend): there.
    if (idx >= from && idx <= to) return idx;
    // Further off the trail than its ground's nearest-sample map reaches
    // (~40 m), or nearest a stretch of it far along: the nearest sample
    // within OFF_SCAN, so the trail ahead keeps being built, gates, finish
    // and ground, wherever the car goes.
    return this.nearest(x, z, Math.max(progress, from), from);
  }

  /** Whether the car's move from `from` to `to` (one physics step) went over
   *  the finish line, between its posts, with every gate passed: the finish
   *  counts however the car's place along the trail was judged. */
  crossedFinish(from: { x: number; z: number }, to: { x: number; z: number }): boolean {
    const tr = this.track;
    const f = tr.finishIndex;
    if (!this.canFinish() || !Number.isFinite(f) || f >= tr.xs.length) return false;
    return throughGate(tr, { index: f, half: tr.halfAt(f) + FINISH_REACH, warn: false }, from.x, from.z, to.x, to.z);
  }

  /** Whether the car, at `progress`, is driving the wrong way (what the
   *  WRONG WAY warning counts up on). */
  wrongWay(car: Pick<Vehicle, 'p' | 'v' | 'forward'>, progress: number): boolean {
    const tr = this.track;
    const i = Math.max(0, Math.min(tr.length - 1, progress));
    const vx = car.v.x;
    const vz = car.v.z;
    const sp = Math.hypot(vx, vz);
    if (sp <= 3 || (vx * tr.dxs[i] + vz * tr.dzs[i]) / (sp * Math.hypot(tr.dxs[i], tr.dzs[i]) || 1) >= -0.5) return false;
    // Backing off a rock or out of a ditch is not going the wrong way.
    if (car.forward.x * vx + car.forward.z * vz < 0) return false;
    // Past the next gate (its line, or further along the trail) without
    // having gone through it: the way on is back to it, along the trail or
    // not, and the HUD says so (GATE MISSED · GO BACK).
    const g = this.nextGate();
    if (g && (progress > g.index || pastGate(tr, g, car.p.x, car.p.z) > 0)) return false;
    return this.awayFromGate(car);
  }

  /** Whether the car is heading away from the next gate (or the finish):
   *  more than ~120 degrees off the way to it. False while neither is known
   *  yet (the trail ahead still being built), and close to it (GATE_CLOSE),
   *  where a car turning round to take it from the right side is not lost. */
  awayFromGate(car: Pick<Vehicle, 'p' | 'v'>): boolean {
    const at = gateTarget(this);
    if (!at) return false;
    const dx = at.x - car.p.x;
    const dz = at.z - car.p.z;
    const d = Math.hypot(dx, dz);
    const sp = Math.hypot(car.v.x, car.v.z);
    if (d < GATE_CLOSE || sp < 0.1) return false;
    return (car.v.x * dx + car.v.z * dz) / (d * sp) < -0.5;
  }
}

/** What an orange warning gate warns of: the hazard just after it. */
const HAZARD: Record<TrailFeatureKind, string> = {
  bigJump: 'BIG JUMP',
  kicker: 'JUMP',
  drop: 'DROP',
  whoops: 'WHOOPS',
  washboard: 'WASHBOARD',
  rocks: 'ROCKS',
  neck: 'NARROW',
};
const hazards = new WeakMap<Gate, string>();
function hazardAfter(tr: TrailTrack, g: Gate): string {
  let h = hazards.get(g);
  if (h === undefined) {
    const f = tr.features.find((f) => f.from > g.index && f.from - g.index < 150);
    h = f ? HAZARD[f.kind] : 'HAZARD';
    hazards.set(g, h);
  }
  return h;
}

/** Where the HUD arrow points: the next gate, or the finish when no
 *  gate is left. Null when neither is known yet. */
function gateTarget(run: TrailRun): { x: number; z: number; finish: boolean } | null {
  const tr = run.track;
  const g = run.nextGate();
  if (g) return { x: tr.xs[g.index], z: tr.zs[g.index], finish: false };
  const f = tr.finishIndex;
  if (Number.isFinite(f) && f < tr.xs.length) return { x: tr.xs[f], z: tr.zs[f], finish: true };
  return null;
}

// ------------------------------------------------------------------ gate total
// A trail's gates are decided as its road is built, a stretch at a time, while
// the car drives. The HUD shows the total from the start ("0 / 14"), so a
// second copy of the trail is built ahead of the drive (in the loading cover,
// then a little each frame) only to count them. Kept per trail, so a retry
// knows at once.
const gateLists = new Map<string, number[]>();
let counting: { key: string; track: TrailTrack } | null = null;

/** Sample indices of a trail's gates (all of them), or null while they are still
 *  being worked out (and always for a forever run). Works on them for up to
 *  `budgetMs`. The trail is built as the run's own (`trailTrack`), so the
 *  gates are the same ones. */
export function trailGateList(spec: TrailSpec, budgetMs: number): number[] | null {
  if (spec.lengthKm === 0) return null;
  const key = trailShareCode(spec);
  const done = gateLists.get(key);
  if (done) return done;
  if (counting?.key !== key) counting = { key, track: trailTrack(spec) };
  const t = counting.track;
  const deadline = performance.now() + budgetMs;
  for (let k = 0; k < 4000 && !(t.complete && t.final >= t.length); k++) {
    t.advance(t.length, 6000, deadline);
    if (performance.now() > deadline) return null;
  }
  // (Every gate counts, the orange warning gates too.)
  const list = t.gates.map((g) => g.index);
  gateLists.set(key, list);
  counting = null;
  return list;
}

const outlines = new Map<string, TrailTrack>();

/** The whole trail, built a slice at a time, for the pre-stage screen's map
 *  and gate count (never a forever run). Gives up once `alive` says the screen
 *  has gone. Its gates are kept for the run's own total. */
export function trailOutline(spec: TrailSpec, alive: () => boolean, done: (track: TrailTrack) => void): void {
  const key = trailShareCode(spec);
  const ready = outlines.get(key);
  let t = ready;
  const slice = () => {
    if (!alive()) return;
    if (!t) t = trailTrack(spec);
    const deadline = performance.now() + 14;
    while (!(t.complete && t.final >= t.length)) {
      t.advance(t.length, 6000, deadline);
      if (performance.now() > deadline) return void setTimeout(slice, 0);
    }
    gateLists.set(key, t.gates.map((g) => g.index));
    if (outlines.size > 3) outlines.delete(outlines.keys().next().value!);
    outlines.set(key, t);
    done(t);
  };
  // After the screen has appeared.
  setTimeout(slice, 30);
}

// ------------------------------------------------------------------ the HUD
const HUD_STYLE = `
#trailGates { font-size: 16px; margin-top: 4px; letter-spacing: 1px; text-shadow: 0 1px 2px #000; }
#trailGates b { font-size: 1.15em; }
/* Upright phones stack the stage name under the clock: the count goes beside the clock. */
@media (orientation: portrait) {
  body.touch #trailGates { position: absolute; left: 100%; top: 10px; margin: 0 0 0 14px; white-space: nowrap; }
}
`;

/** Gates passed under the clock, and the arrow to the next gate. */
export class TrailHud {
  private gates: HTMLElement;
  private arrow: GateArrow;
  private shownGates = '';

  constructor() {
    const style = document.createElement('style');
    style.textContent = HUD_STYLE;
    document.head.appendChild(style);
    this.gates = document.createElement('div');
    this.gates.id = 'trailGates';
    document.getElementById('split')?.after(this.gates);
    this.arrow = new GateArrow();
  }

  show(on: boolean): void {
    this.gates.style.display = on ? '' : 'none';
    this.arrow.show(on);
  }

  /** The arrow's place, size and parts, from Settings → NAVIGATION. */
  applyNav(): void {
    this.arrow.apply();
  }

  /** `driving`: the countdown or the run (the arrow is hidden otherwise). */
  update(run: TrailRun, car: Vehicle, progress: number, driving: boolean): void {
    const of = run.track.spec.lengthKm === 0 ? '' : ` / ${run.total ?? '…'}`;
    const text = `GATES <b>${run.passed}</b>${of}`;
    if (text !== this.shownGates) {
      this.shownGates = text;
      this.gates.innerHTML = text;
    }
    // The arrow: toward the next gate (the finish after the last).
    if (!driving) return this.arrow.blank();
    const to = arrowTarget(run, car.p.x, car.p.z, progress);
    if (!to) return this.arrow.blank();
    const dx = to.aim.x - car.p.x;
    const dz = to.aim.z - car.p.z;
    // Car heading; (+x is the car's left when it heads +z).
    const fx = 2 * (car.q.x * car.q.z + car.q.w * car.q.y);
    const fz = 1 - 2 * (car.q.x * car.q.x + car.q.y * car.q.y);
    const rel = Math.atan2(fx, fz) - Math.atan2(dx, dz);
    // Next gate, a missed one to go back for, or the finish.
    // (status: a gate missed, or the finish waiting on gates behind.)
    // An orange warning gate keeps its meaning: the hazard after it is named.
    const g = to.finish ? null : run.nextGate();
    const hazard = g?.warn ? hazardAfter(run.track, g) : '';
    const back = !to.finish && !!run.status(progress, car.p.x, car.p.z);
    const what = to.finish ? 'FINISH' : (back ? `GO BACK · GATE ${run.passed + 1}` : 'NEXT GATE') + (hazard ? ` · ${hazard}` : '');
    const m = to.at ? Math.hypot(to.at.x - car.p.x, to.at.z - car.p.z) : null;
    this.arrow.point(Math.atan2(Math.sin(rel), Math.cos(rel)), m, to.finish ? 'finish' : back ? 'back' : hazard ? 'warn' : 'next', what);
  }
}

/** What the arrow shows from (x, z): the spot to aim at and the gate (or
 *  finish) the distance is to. Null when there is neither. */
export function arrowTarget(run: TrailRun, x: number, z: number, progress: number): { aim: { x: number; z: number }; at: { x: number; z: number } | null; finish: boolean } | null {
  const tr = run.track;
  const g = run.nextGate();
  const f = tr.finishIndex;
  if (g) {
    const [fx, fz] = gateFacing(tr, g);
    const at = { x: tr.xs[g.index], z: tr.zs[g.index] };
    return { aim: arrowAim(at.x, at.z, fx, fz, g.half, x, z), at, finish: false };
  }
  if (Number.isFinite(f) && f < tr.final) {
    const [fx, fz] = gateFacing(tr, { index: f, half: 0, warn: false });
    const at = { x: tr.xs[f], z: tr.zs[f] };
    return { aim: arrowAim(at.x, at.z, fx, fz, tr.halfAt(f), x, z), at, finish: true };
  }
  // The next gate is not decided yet (the trail ahead still being built):
  // on along the trail, never back to the one just passed.
  const i = Math.min(tr.final - 1, progress + 80);
  return i > progress ? { aim: { x: tr.xs[i], z: tr.zs[i] }, at: null, finish: false } : null;
}

// ------------------------------------------------------------------ the buggy
let buggy: { model: BuggyModel; wreck: Wreck } | null = null;

/** The player's buggy (built when first needed). It looks like a CarModel to the game. */
export function buggyKit(): { model: CarModel; wreck: Wreck } {
  if (!buggy) {
    const model = new BuggyModel(buggyLivery(settings.trailBuggyColor).colors);
    buggy = { model, wreck: new BuggyWreck(model) };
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
/** (Conditions not chosen in the TRAIL BUILDER: the game's TIME OF DAY and WEATHER.) */
export function trailTrack(spec: TrailSpec, picked?: { time: TimeOfDay; weather: Weather }): TrailTrack {
  return new TrailTrack(spec, {
    time: spec.build?.time ?? picked?.time ?? (settings.stageTime as TimeOfDay | 'random'),
    weather: spec.build?.weather ?? picked?.weather ?? (settings.stageWeather as Weather | 'random'),
    sectorKm: TRAIL_SECTOR_KM,
    changing: !!spec.build?.changing,
  });
}

export function trailView(track: TrailTrack, quality: number, reach: number): TrailView {
  return new TrailView(track, quality, reach);
}

// ------------------------------------------------------------------ menu backdrop
export { TRAIL_MENU_SCENES, menuSmokeCount, menuSmokeUpdate, trailSceneDresser } from './menuScenes';

// ------------------------------------------------------------------ menus
/** A row's place in the menu: its group heading, and whether its value was
 *  chosen (with a ✕ to put it back to AUTO). */
export interface RowExtra {
  group?: string;
  chosen?: boolean;
  reset?: () => void;
  /** The screen's start button. */
  primary?: boolean;
  /** Small buttons beside the value. */
  buttons?: { label: string; title: string; action: () => void }[];
}

/** What the trail menus need of the game. */
export interface TrailMenuHost<Item> {
  item(label: string, action: () => void, sub?: string, extra?: Partial<Item> | RowExtra): Item;
  openList(title: string, sub: string, body: string, items: Item[], back: () => void, sel?: number | string): void;
  openMain(sel?: string): void;
  start(spec: TrailSpec, back: () => void): void;
  toast(msg: string): void;
  askName(current: string): string | null;
  copy(text: string): Promise<boolean>;
  confirm(key: string, question: string): boolean;
  /** Playing with a controller: nothing can be typed. */
  padMode(): boolean;
  fmt(t: number): string;
  /** The rally's TIME OF DAY and WEATHER rows. */
  conditionItems(reopen: (label: string) => void, group?: string): Item[];
  /** Stepper rows: an item with ◀ ▶. */
  stepper(label: string, value: string, step: (dir: -1 | 1) => void, action?: () => void, hint?: string, extra?: RowExtra): Item;
  /** A rally stage code typed into the trail builder: switch the game to
   *  RALLY and open it in the rally builder. False if it isn't one. */
  rallyCode(text: string): boolean;
}

const kmText = (km: number) => (km === 0 ? 'FOREVER' : `${km} KM`);
const ENDLESS_KM = [3, 5, 8, 10, 15, 20, 30, 50, 0];
const SEED_KM = [0, 3, 4, 5, 6, 7, 8, 10, 12];

/** One line under a trail's name: landscape, length and the record. */
function trailSub(spec: TrailSpec, fmt: (t: number) => string): string {
  const best = loadTrailBest(spec);
  const rec = best ? (spec.lengthKm === 0 ? ` · best ${(best.time / 1000).toFixed(2)} km` : ` · best ${fmt(best.time)}`) : '';
  return `${trailBiomeById(spec.biome).name} · ${kmText(spec.lengthKm)} · ${trailStyleName(spec)}${rec}`;
}

/** The pre-stage page's heading line, the builder's choices, the best run and
 *  the landscape as it is dressed for the trail's season. */
export function trailPageInfo(spec: TrailSpec, fmt: (t: number) => string): { line: string; choices: string; best: string; base: Biome } {
  const tb = trailBiomeById(spec.biome);
  const best = loadTrailBest(spec);
  return {
    line: `${tb.name} · ${kmText(spec.lengthKm)} · ${trailStyleName(spec)}`,
    // (The conditions among them are on the page's own conditions line.)
    choices: buildText({ ...spec.build, time: undefined, weather: undefined, season: undefined }),
    best: best ? (spec.lengthKm === 0 ? `best ${(best.time / 1000).toFixed(2)} km` : `best ${fmt(best.time)}`) : 'no record yet',
    base: applySeason(biomeById(tb.base), spec.build?.season ?? tb.season),
  };
}

export function trailMenuItems<Item>(h: TrailMenuHost<Item>): Item[] {
  const mine = loadSavedTrails().length;
  return [
    h.item('TRAIL STAGES', () => openTrailStages(h), `${TRAIL_STAGES.length} ready-made trails · buggy, open ground, every smoke gate to pass`),
    h.item('TRAIL BUILDER', () => openTrailBuilder(h), 'a trail from any seed, or an endless run'),
    h.item('SAVED TRAILS', () => openSavedTrails(h), mine ? `${mine} saved` : 'trails you save show up here'),
  ];
}

export function openTrailStages<Item>(h: TrailMenuHost<Item>, sel: number | string = 0): void {
  const items = TRAIL_STAGES.map((s) => h.item(s.name.toUpperCase(), () => h.start(s, () => openTrailStages(h, s.name.toUpperCase())), trailSub(s, h.fmt)));
  items.forEach((it) => ((it as RowExtra).group = 'STAGES'));
  items.unshift(...h.conditionItems((label) => openTrailStages(h, label), 'CONDITIONS'));
  items.push(h.item('BACK', () => h.openMain('TRAIL STAGES')));
  h.openList('TRAIL STAGES', 'Drive the buggy through every smoke gate, in order, any way you like between them.', '', items, () => h.openMain('TRAIL STAGES'), sel);
}

/** The TRAIL BUILDER's choices beyond seed, landscape and length (both modes). */
function builderOpts(): { style?: TrailStyle; build: TrailBuild } {
  return parseOptsCode(settings.trailOpts) ?? { build: {} };
}

function storeOpts(style: TrailStyle | undefined, build: TrailBuild): void {
  settings.trailOpts = trailOptsCode({ style, build });
}

/** The spec the TRAIL BUILDER's seed page stands for. */
export function builderSpec(): TrailSpec {
  const force: { biome?: string; lengthKm?: number } = {};
  if (settings.trailBiome !== 'auto') force.biome = settings.trailBiome;
  if (settings.trailKm > 0) force.lengthKm = settings.trailKm;
  const o = builderOpts();
  // (A style the seed rolls by itself is left out: the trail keeps its own id and code.)
  const style = o.style === trailStyleOf({ seed: settings.trailSeed }) ? undefined : o.style;
  return withTrailBuild(trailSpecFromSeed(settings.trailSeed, TRAIL_ERA, force), style, o.build);
}

function stepIn<T>(list: readonly T[], cur: T, dir: -1 | 1): T {
  const i = list.indexOf(cur);
  return list[(Math.max(0, i) + dir + list.length) % list.length];
}

type StyleChoice = TrailStyle | 'auto' | 'changing';
const STYLE_CHOICES: StyleChoice[] = ['auto', 'terrain', 'speed', 'mixed', 'changing'];
const STEPS: (TrailStep | 0)[] = [-1, 0, 1];
type StepKey = 'gates' | 'width' | 'road' | 'jumps' | 'hills';
/** Section length a changing trail starts with (km). */
const SECTION_DEFAULT = 2;

/** The builder's rows for the choices both modes share. `seed`: the trail's
 *  seed, or null on an endless run (a new one each start). */
function choiceRows<Item>(h: TrailMenuHost<Item>, set: (f: () => void, label: string) => void, seed: number | null, biome: string | null): Item[] {
  const o = builderOpts();
  const b = o.build;
  const change = (label: string, f: (style: TrailStyle | undefined, b: TrailBuild) => TrailStyle | undefined) =>
    set(() => {
      const nb = { ...b };
      storeOpts(f(o.style, nb), nb);
    }, label);
  const row = (label: string, group: string, value: string, chosen: boolean, step: (d: -1 | 1) => void, reset: () => void) => h.stepper(label, value, step, undefined, undefined, { group, chosen, reset });

  // ---- what the trail is about
  const style: StyleChoice = b.sectionKm ? 'changing' : (o.style ?? 'auto');
  const seedStyle = seed === null ? 'NEW EACH RUN' : STYLE_NAME[trailStyleOf({ seed })];
  const styleText = (c: StyleChoice) => (c === 'auto' ? `AUTO · ${seedStyle}` : c === 'changing' ? 'CHANGING · SECTIONS' : STYLE_NAME[c]);
  const setStyle = (c: StyleChoice) =>
    change('STYLE', (_s, nb) => {
      if (c === 'changing') nb.sectionKm = nb.sectionKm || SECTION_DEFAULT;
      else delete nb.sectionKm;
      return c === 'auto' || c === 'changing' ? undefined : c;
    });
  const rows: Item[] = [row('STYLE', 'TRAIL', styleText(style), style !== 'auto', (d) => setStyle(stepIn(STYLE_CHOICES, style, d)), () => setStyle('auto'))];
  if (b.sectionKm) {
    const km = b.sectionKm;
    rows.push(row('SECTIONS', 'TRAIL', seed === null ? `EVERY ${km} KM · TERRAIN, SPEED, MIXED IN TURN` : sectionsText(seed, km), km !== SECTION_DEFAULT, (d) => change('SECTIONS', (st, nb) => ((nb.sectionKm = stepIn(SECTION_KMS, km, d)), st)), () => change('SECTIONS', (st, nb) => ((nb.sectionKm = SECTION_DEFAULT), st))));
  }

  // ---- gates and road, jumps and hills: NORMAL or a step either way
  const stepRow = (label: string, group: string, key: StepKey) => {
    const v = b[key] ?? 0;
    const put = (x: TrailStep | 0) => change(label, (st, nb) => {
      if (x) nb[key] = x;
      else delete nb[key];
      return st;
    });
    return row(label, group, STEP_LABEL[key][v + 1], v !== 0, (d) => put(stepIn(STEPS, v, d)), () => put(0));
  };
  rows.push(
    stepRow('GATES', 'GATES AND ROAD', 'gates'),
    stepRow('GATE WIDTH', 'GATES AND ROAD', 'width'),
    stepRow('ROAD', 'GATES AND ROAD', 'road'),
    stepRow('JUMPS', 'JUMPS AND HILLS', 'jumps'),
    stepRow('HILLS', 'JUMPS AND HILLS', 'hills'),
  );

  // ---- conditions: AUTO or one of each
  const cond = <K extends 'time' | 'weather' | 'season', V extends NonNullable<TrailBuild[K]>>(label: string, key: K, list: readonly V[], names: Record<V, string>, auto: string) => {
    const v = b[key] as V | undefined;
    const put = (x: V | undefined) => change(label, (st, nb) => {
      if (x) (nb as Record<string, unknown>)[key] = x;
      else delete nb[key];
      return st;
    });
    const all: (V | undefined)[] = [undefined, ...list];
    return row(label, 'CONDITIONS', v ? names[v] : `AUTO · ${auto}`, !!v, (d) => put(stepIn(all, v, d)), () => put(undefined));
  };
  const gameTime = settings.stageTime === 'random' ? 'SUITS THE PLACE' : TIME_LABEL[settings.stageTime as TimeOfDay];
  const gameWeather = settings.stageWeather === 'random' ? 'SUITS THE PLACE' : WEATHER_LABEL[settings.stageWeather as Weather];
  rows.push(
    cond('TIME OF DAY', 'time', TIMES, TIME_LABEL, gameTime),
    cond('WEATHER', 'weather', WEATHERS, WEATHER_LABEL, gameWeather),
    cond('SEASON', 'season', SEASONS as Season[], SEASON_LABEL, biome ? SEASON_LABEL[trailBiomeById(biome).season] : 'THE LANDSCAPE\'S OWN'),
    row('WEATHER CHANGES', 'CONDITIONS', b.changing ? 'ON · EVERY 2 KM' : 'OFF', !!b.changing, () => change('WEATHER CHANGES', (st, nb) => ((nb.changing = !nb.changing || undefined), st)), () => change('WEATHER CHANGES', (st, nb) => (delete nb.changing, st))),
  );
  return rows;
}

/** How many of the builder's choices are made. */
function choicesMade(): number {
  const o = builderOpts();
  return (o.style ? 1 : 0) + Object.keys(o.build).length;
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
  const seedMode = settings.trailBuilder === 'seed';
  const modeRow = h.stepper('MODE', seedMode ? 'TRAIL FROM A SEED' : 'ENDLESS RUN', () => set(() => (settings.trailBuilder = seedMode ? 'endless' : 'seed'), 'MODE'));
  const made = choicesMade();
  const typeSeed = async () => {
    if (h.padMode()) return h.toast('◀ ▶ steps through seeds · typing a code needs a keyboard or the screen');
    const v = await askCode('Seed or a TRAIL- share code', String(settings.trailSeed));
    if (v === null) return;
    const c = parseTrailCode(v);
    if (c) applyTrailCode(c);
    else if (/^\d+$/.test(v.trim())) settings.trailSeed = Number(v.trim()) % 2 ** 31;
    else {
      // (A rally code: the game switches to RALLY and opens it there.)
      if (!h.rallyCode(v)) h.toast('Not a seed or trail code');
      return;
    }
    saveSettings();
    reopen('SEED');
  };
  const items: Item[] = [];
  let body = '';
  if (seedMode) {
    const spec = builderSpec();
    const code = trailShareCode(spec);
    const what = buildText(spec.build);
    body = `<p>${spec.name.toUpperCase()} · ${kmText(spec.lengthKm)} · ${trailStyleName(spec)}${what ? ` · ${what}` : ''}</p><p>Share code: <b>${code}</b></p>`;
    const chosen = made + (settings.trailBiome !== 'auto' ? 1 : 0) + (settings.trailKm ? 1 : 0);
    items.push(
      h.item('START', () => h.start(builderSpec(), () => openTrailBuilder(h, 'START')), trailSub(spec, h.fmt), { primary: true }),
      modeRow,
      h.stepper('SEED', String(settings.trailSeed), (d) => set(() => (settings.trailSeed = (settings.trailSeed + d + 2 ** 31) % 2 ** 31), 'SEED'), typeSeed, '◀ ▶ step through seeds · TYPE to enter or paste a seed or a code', { buttons: h.padMode() ? [] : [{ label: 'TYPE', title: 'type or paste a seed or a code', action: () => void typeSeed() }] }),
      h.item('RANDOM SEED', () => set(() => (settings.trailSeed = (Math.random() * 2 ** 31) | 0), 'RANDOM SEED'), 'keeps your choices'),
      h.item('RESET ALL', () => set(() => {
        settings.trailOpts = '';
        settings.trailBiome = 'auto';
        settings.trailKm = 0;
      }, 'RESET ALL'), chosen ? `${chosen} chosen · all back to AUTO` : 'everything is the seed\'s own'),
      h.stepper('LANDSCAPE', settings.trailBiome === 'auto' ? `AUTO · ${trailBiomeById(spec.biome).name}` : trailBiomeById(settings.trailBiome).name, (d) => set(() => (settings.trailBiome = stepIn(['auto', ...biomeIds], settings.trailBiome, d)), 'LANDSCAPE'), undefined, undefined, { group: 'TRAIL', chosen: settings.trailBiome !== 'auto', reset: () => set(() => (settings.trailBiome = 'auto'), 'LANDSCAPE') }),
      h.stepper('LENGTH', settings.trailKm ? `${settings.trailKm} KM` : `AUTO · ${spec.lengthKm} KM`, (d) => set(() => (settings.trailKm = stepIn(SEED_KM, settings.trailKm, d)), 'LENGTH'), undefined, undefined, { group: 'TRAIL', chosen: !!settings.trailKm, reset: () => set(() => (settings.trailKm = 0), 'LENGTH') }),
      ...choiceRows(h, set, settings.trailSeed, spec.biome),
      h.item('COPY CODE', () => void h.copy(code).then((ok) => h.toast(ok ? `Copied ${code}` : code)), code, { group: 'SHARE' }),
      h.item(isTrailSaved(spec) ? 'SAVED' : 'SAVE TRAIL', () => {
        const name = h.askName(loadSavedTrails().find((s) => s.key === savedKey(spec))?.name ?? spec.name);
        if (name === null) return;
        h.toast(saveTrail(spec, name) ? `Saved as ${name}` : 'Could not save: storage is full');
        reopen('SAVED');
      }, 'keep it in SAVED TRAILS', { group: 'SHARE' }),
    );
  } else {
    const what = buildText(builderOpts().build);
    body = `<p>A trail that goes on: a new route every start.${what ? ` ${what}.` : ''}</p>`;
    items.push(
      h.item('START', () => h.start(endlessSpec(), () => openTrailBuilder(h, 'START')), trailSub(endlessSpec(0), h.fmt), { primary: true }),
      modeRow,
      h.item('RESET ALL', () => set(() => (settings.trailOpts = ''), 'RESET ALL'), made ? `${made} chosen · all back to AUTO` : 'everything on AUTO'),
      h.stepper('LANDSCAPE', trailBiomeById(settings.trailEndlessBiome).name, (d) => set(() => (settings.trailEndlessBiome = stepIn(biomeIds, settings.trailEndlessBiome, d)), 'LANDSCAPE'), undefined, undefined, { group: 'TRAIL' }),
      h.stepper('LENGTH', kmText(settings.trailEndlessKm), (d) => set(() => (settings.trailEndlessKm = stepIn(ENDLESS_KM, settings.trailEndlessKm, d)), 'LENGTH'), undefined, undefined, { group: 'TRAIL' }),
      ...choiceRows(h, set, null, settings.trailEndlessBiome),
    );
  }
  items.push(h.item('BACK', back));
  h.openList('TRAIL BUILDER', 'Make a trail of your own.', body, items, back, sel);
}

/** A TRAIL- code typed into the rally builder: sets the trail builder to it
 *  and opens it (the host has switched the game to TRAIL). False if it
 *  isn't a trail code. */
export function openTrailCode<Item>(h: TrailMenuHost<Item>, text: string): boolean {
  const c = parseTrailCode(text);
  if (!c) return false;
  applyTrailCode(c);
  saveSettings();
  openTrailBuilder(h, 'START');
  return true;
}

/** Sets the trail builder to a trail code's trail. */
function applyTrailCode(c: TrailSpec): void {
  // (A fixed stage's code brings its style along: the trail is the stage's.)
  settings.trailOpts = trailOptsCode(c);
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

/** An endless run from the builder's choices, on a new route. */
export function endlessSpec(seed = (Math.random() * 2 ** 31) | 0): TrailSpec {
  const o = builderOpts();
  return withTrailBuild(trailEndlessSpec(settings.trailEndlessBiome, seed, settings.trailEndlessKm), o.style, o.build);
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
    h.item('START', () => h.start(s.spec, () => openSavedTrail(h, s)), undefined, { primary: true }),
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
  /** Driving time (s). */
  time: number;
  /** Distance driven (m), for endless runs. */
  dist: number;
  frames: number[];
  resets: number;
  damage: number;
}

/** Banks the record. Returns the old best and whether this run beat it. */
export function bankTrailResult(r: TrailResult): { best: TrailBest | null; record: boolean; total: number } {
  const forever = r.spec.lengthKm === 0;
  const total = r.time;
  const best = loadTrailBest(r.spec);
  const record = forever ? !best || r.dist > best.time : !best || total < best.time;
  // Ghosts only where the route is always the same (not endless runs).
  const ghost = !r.spec.id.startsWith('trail-endless:');
  // (No sector splits on a trail: the gate times stand in for them.)
  if (record) saveTrailBest(r.spec, forever ? { time: r.dist, splits: [], frames: [] } : { time: total, splits: [], gates: ghost ? [...r.run.times] : undefined, frames: ghost ? r.frames : [] });
  return { best, record, total };
}

/** Rows of the results table for a trail run. */
export function trailResultRows(r: TrailResult, best: BestRun | null, fmt: (t: number) => string): string[] {
  const rows: string[] = [];
  if (r.spec.lengthKm === 0) {
    rows.push(`<div><span>DISTANCE</span><span>${(r.dist / 1000).toFixed(2)} KM</span></div>`);
    rows.push(`<div><span>TIME</span><span>${fmt(r.time)}</span></div>`);
    rows.push(`<div><span>GATES</span><span>${r.run.passed}</span></div>`);
    if (best) rows.push(`<div><span>PREVIOUS BEST</span><span>${(best.time / 1000).toFixed(2)} KM</span></div>`);
  } else {
    // (A run only finishes with every gate passed.)
    rows.push(`<div><span>GATES</span><span>${r.run.passed} / ${r.run.total ?? r.run.passed}</span></div>`);
    rows.push(`<div><span>FINAL</span><span>${fmt(r.time)}</span></div>`);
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
    if (spec.id.startsWith('trail-endless:')) items.push(h.item('NEW TRAIL', () => h.start(withTrailBuild(trailEndlessSpec(spec.biome, (Math.random() * 2 ** 31) | 0, spec.lengthKm), spec.style, spec.build ?? {}), back)));
  }
  items.push(h.item('MENU', back));
  return items;
}
