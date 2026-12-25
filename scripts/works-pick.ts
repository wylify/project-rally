// Candidates for the ready-made stages of the industrial lands: builds many seeds of each
// slot below, drives them, and lists those that come out as wanted (all works there, no
// resets), with what they are like. The pick is made by looking at them (works-drive.js).
//   deno run -A --unstable-sloppy-imports scripts/works-pick.ts slot=N [seeds=20] [from=0]
//   deno run -A --unstable-sloppy-imports scripts/works-pick.ts times      (how the target times lie, all ready-made stages)
import * as THREE from 'three';
import { ERA } from '../src/biomes.ts';
import type { Season } from '../src/biomes.ts';
import { applySeason } from '../src/seasons.ts';
import type { SiteKind } from '../src/siteTypes.ts';
import { Stage } from '../src/stage.ts';
import type { TrackSpec } from '../src/stage.ts';
import { TRACKS, biomeById, referenceTime, specFromSeed, withLevels } from '../src/tracks.ts';
import { Vehicle } from '../src/vehicle.ts';
import { WayFollower } from '../src/worksProgress.ts';

const DT = 1 / 120;
const num = (k: string, d: number) => Number(Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d);

/** [landscape, season, length, share, works] */
export const SLOTS: [string, Season, number, number, SiteKind[]][] = [
  ['ironworks', 'autumn', 2700, 0.7, ['steelworks']],
  ['ironworks', 'summer', 4300, 0.74, ['quarry', 'cement']],
  ['ironworks', 'winter', 4700, 0.72, ['railyard', 'power', 'mill']],
  ['docks', 'spring', 2700, 0.66, ['drydock']],
  ['docks', 'autumn', 4300, 0.68, ['terminal', 'brickquay']],
  ['docks', 'summer', 6400, 0.76, ['terminal', 'brickworks', 'drydock', 'ship']],
];

export function specOf(slot: number, seed: number): TrackSpec {
  const [biome, season, length, sites, works] = SLOTS[slot];
  const s = specFromSeed(seed, { biome, season }, ERA);
  s.climb = Math.round((s.climb * length) / s.length);
  return { ...s, id: `slot${slot}-${seed}`, season, length, sites, works };
}

const f = new THREE.Vector3();
/** A quick, careful drive: time, resets, hard hits. */
export function driveOf(st: Stage, grip = 0.85): { t: number; resets: number[]; hits: number; inWorks: number; done: boolean } {
  const car = new Vehicle();
  car.reset(st, st.startIndex);
  const fol = new WayFollower();
  const n = st.length;
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) v[i] = Math.min(48, Math.sqrt((grip * 9.81 * (st.siteOf(i) ? 0.8 : 0.7)) / Math.max(1e-4, st.curvature(i, 5))));
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 5 * Math.min(1, grip)));
  let i = st.startIndex, t = 0, still = 0, hits = 0, last = -9, inWorks = 0;
  const resets: number[] = [];
  for (; t < 700 && i < st.finishIndex && resets.length < 6; t += DT) {
    const ahead = Math.min(n - 1, i + Math.round(4 + car.speed * 0.35));
    f.set(0, 0, 1).applyQuaternion(car.q);
    let e = Math.atan2(st.xs[ahead] - car.p.x, st.zs[ahead] - car.p.z) - Math.atan2(f.x, f.z);
    e = Math.atan2(Math.sin(e), Math.cos(e));
    const over = car.speed - v[Math.min(n - 1, i + 3)];
    car.step(DT, { steer: Math.max(-1, Math.min(1, -e * 2.6)), throttle: over < 0 ? Math.min(1, -over * 0.5 + 0.15) : 0, brake: over > 1 ? Math.min(1, over * 0.25) : 0, handbrake: 0 }, st as never);
    i = WayFollower.near(st, i) ? fol.step(st as never, car, i, DT) : st.nearestIndex(car.p.x, car.p.z);
    if (st.siteOf(i)) inWorks += DT;
    if (car.impact > 3 && t - last > 1) hits++, (last = t);
    still = car.speed < 1 && t > 3 ? still + DT : 0;
    if (still > 2.5 || Math.hypot(st.xs[i] - car.p.x, st.zs[i] - car.p.z) > 30 || (car.up.y < 0.2 && car.speed < 2)) {
      resets.push(i);
      still = 0;
      car.reset(st, (i = Math.min(n - 2, i + 10)));
    }
  }
  return { t, resets, hits, inWorks, done: i >= st.finishIndex };
}

if (import.meta.main) {
  if (Deno.args.includes('times')) {
    const list = TRACKS.filter((_, k) => k % num('of', 1) === num('part', 0));
    for (const t of list) {
      const spec = withLevels(t);
      const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
      const [ref, d] = [referenceTime(st), driveOf(st)];
      console.log(`${t.id.padEnd(20)} ${st.finishIndex - st.startIndex} m  target ${ref.toFixed(0)} s  driven ${d.t.toFixed(0)} s  ${(d.t / ref).toFixed(2)}${d.resets.length ? `  resets ${d.resets}` : ''}`);
    }
  } else {
    const slot = num('slot', 0);
    const want = SLOTS[slot][4];
    for (let q = num('from', 0); q < num('from', 0) + num('seeds', 20); q++) {
      const spec = withLevels(specOf(slot, 1000 + q * 37));
      const t0 = performance.now();
      const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
      const ms = performance.now() - t0;
      const kinds = st.sites.map((s) => s.kind);
      const all = want.every((k) => kinds.includes(k)) && kinds.length === want.length;
      const km = st.finishIndex - st.startIndex;
      if (!all) {
        console.log(`-- ${spec.seed} ${kinds}`);
        continue;
      }
      const d = driveOf(st);
      const ref = referenceTime(st);
      const works = st.sites.map((s) => `${s.kind} ${s.b - s.a} m${s.jumps.length ? ` ${s.jumps.length} jumps` : ''}, ${s.halls.length} halls, up ${Math.max(...s.rise).toFixed(0)} down ${Math.min(...s.rise).toFixed(0)}, care ${s.style?.care?.toFixed(1)}`);
      console.log(`${d.done && !d.resets.length ? 'ok' : 'NO'} ${spec.seed} ${km} m ${Math.round((st.sites.reduce((a, s) => a + s.b - s.a, 0) / km) * 100)} % T${spec.levels!.twist} E${spec.levels!.hills}, ${d.t.toFixed(0)} s (target ${ref.toFixed(0)}, ${(d.t / ref).toFixed(2)}), ${d.hits} hits, resets ${d.resets}, built in ${ms.toFixed(0)} ms: ${works.join(' | ')}`);
    }
  }
}
