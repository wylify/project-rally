// Measures the industrial stages with generated works (src/works*.ts, src/sites.ts)
// over many seeds of both landscapes: the road and its joints, floors above each
// other, ceilings, what stands in the way, land and terraces, sectors; cars thrown
// at the sides; ways past the markers, leaving the way and coming back; laps with
// the camera. Without a part named it runs them side by side, about a minute.
//   deno run -A --unstable-sloppy-imports scripts/site-check.ts [ground|walls|ways|drive] [seeds=16] [seed=N] [land=ironworks]

import * as THREE from 'three';
import { ChaseCamera } from '../src/camera.ts';
import { inObstacleBox } from '../src/roadside.ts';
import { applySeason } from '../src/seasons.ts';
import { SITE_KINDS, outside, toLocal } from '../src/sites.ts';
import { Stage, type Obstacle } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
import { Vehicle } from '../src/vehicle.ts';
import { WayFollower } from '../src/worksProgress.ts';

const DT = 1 / 120;
const args = Deno.args;
const text = (k: string, d: string) => args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const num = (k: string, d: number) => Number(text(k, String(d)));
const PART = args.find((a) => !a.includes('=')) ?? '';
const SEEDS = num('seeds', 16);
const ONLY = num('seed', -1);
const FROM = num('from', 0);
const LANDS = text('land', '') ? [text('land', '')] : Object.keys(SITE_KINDS);
const t00 = performance.now();

if (!PART) {
  // All parts, five at a time.
  const pass = args.filter((a) => a.includes('='));
  const jobs: string[][] = [];
  const lots = ONLY >= 0 ? 1 : 2;
  for (const land of LANDS) for (let k = 0; k < lots; k++) jobs.push(['ground', `land=${land}`, `seeds=${Math.ceil(SEEDS / lots)}`, `from=${FROM + k * Math.ceil(SEEDS / lots)}`]);
  for (const land of LANDS) jobs.push(['drive', `land=${land}`]);
  for (const land of LANDS) jobs.push(['walls', `land=${land}`], ['ways', `land=${land}`]);
  if (ONLY < 0) jobs.push(['drive', 'land=trial'], ['drive', 'land=ready', 'from=0'], ['drive', 'land=ready', 'from=3']);
  let bad = 0;
  const slow: string[][] = [];
  const work = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const own = j;
      const { stdout, stderr, success } = await new Deno.Command(Deno.execPath(), { args: ['run', '-A', '--unstable-sloppy-imports', import.meta.filename!, ...own, 'busy=1', ...pass.filter((a) => !own.some((o) => o.split('=')[0] === a.split('=')[0]))] }).output();
      const out = new TextDecoder().decode(stdout);
      console.log(`\n#### ${own.join(' ')}\n${out}${success ? '' : new TextDecoder().decode(stderr).slice(0, 1500)}`);
      if (!success) bad++;
      for (const m of out.matchAll(/^SLOW (\w+) (\d+)/gm)) slow.push(['time', `land=${m[1]}`, `seed=${m[2]}`]);
    }
  };
  await Promise.all(Array.from({ length: 5 }, work));
  // (Slow beside four others says little: those are timed again with nothing else running.)
  jobs.push(...slow);
  await work();
  console.log(`\n======== ${bad ? `${bad} PARTS WITH FAULTS` : 'all parts without faults'} (${((performance.now() - t00) / 1000).toFixed(0)} s)`);
  Deno.exit(bad ? 1 : 0);
}

/** Longest a stage may take to build, alone on this machine (ms): 2 s more than most did before generated works. */
const MOST_MS = 3200;
let faults = 0;
const report = (name: string, bad: number, note: string) => {
  faults += bad ? 1 : 0;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${name.padEnd(28)} ${bad ? `${bad} bad · ` : ''}${note}`);
};
const make = (biome: string, seed: number): Stage => {
  const spec = withLevels(specFromSeed(seed, { biome }));
  return new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
};
const known = (id: string): Stage => {
  const t = withLevels([...TRACKS, ...TRIAL_TRACKS].find((q) => q.id === id)!);
  return new Stage(applySeason(biomeById(t.biome), t.season), t);
};
if (PART === 'time') {
  const t = performance.now();
  make(LANDS[0], ONLY);
  const took = performance.now() - t;
  report('building alone', took > MOST_MS ? 1 : 0, `${LANDS[0]} ${ONLY} took ${took.toFixed(0)} ms`);
}
const seedAt = (q: number) => 1000 + (q + FROM) * 7919;

/** Counts of a kind of fault, with the first few places. */
class Tally {
  n = 0;
  where: string[] = [];
  add(s: string): void {
    if (this.n++ < num('show', 5)) this.where.push(s);
  }
  say(name: string, note: string): void {
    report(name, this.n, this.n ? this.where.join(' | ') : note);
  }
}
const where = (st: Stage, i: number) => {
  const s = st.siteOf(i);
  if (!s) return `${i}`;
  const p = s.parts.pads[s.parts.on[i - s.a]];
  return `${i} (${s.kind} ${s.variant.split(': ')[1]?.split(' ')[p?.space ?? -1] ?? ''}, up ${(st.ys[i] - s.y).toFixed(1)})`;
};
const topOf = (st: Stage, o: Obstacle) => o.y1 ?? (o.kind === 'house' || o.kind === 'wall' ? Infinity : st.terrainRaw(o.x, o.z) + (o.h ?? 1.5));

if (PART === 'ground') {
  for (const biome of LANDS) {
    const joint = new Tally(), steep = new Tally(), hole = new Tally(), layer = new Tally(), above = new Tally(), roof = new Tally(), inWay = new Tally(), stranger = new Tally(), share = new Tally(), marks = new Tally(), water = new Tally(), over = new Tally(), sector = new Tally(), dug = new Tally(), twin = new Tally(), slow = new Tally(), away = new Tally();
    const shares: number[] = [], extra: number[] = [], ms: number[] = [], lengths: number[] = [];
    let works = 0, checked = 0, stacked = 0, slope = 0, low = 99, worst = 0, uneven = 0;
    const n = ONLY >= 0 ? 1 : SEEDS;
    for (let q = 0; q < n; q++) {
      const seed = ONLY >= 0 ? ONLY : seedAt(q);
      const t0 = performance.now();
      const st = make(biome, seed);
      ms.push(performance.now() - t0);
      const at = (i: number) => `${seed}@${where(st, i)}`;
      const driven = st.finishIndex - st.startIndex;
      const part = st.sites.reduce((a, s) => a + s.b - s.a, 0) / driven;
      shares.push(part);
      lengths.push(driven);
      extra.push(st.length - 95 - st.spec.length);
      works += st.sites.length;
      if (part < 0.45 || part > 0.92) share.add(`${seed}: ${(part * 100).toFixed(0)} % of ${driven} m`);
      st.sites.forEach((s, k) => {
        if (s.b > st.finishIndex - 20 || s.a < st.startIndex + 30) marks.add(`${seed} ${s.kind} over start or finish`);
        const o = st.sites[k + 1];
        if (o && o.kind === s.kind) twin.add(`${seed} two ${s.kind} in a row`);
        if (o && o.a - s.b < 40) twin.add(`${seed} only ${o.a - s.b} m between ${s.kind} and ${o.kind}`);
      });
      const jumps = st.sites.flatMap((s) => s.jumps);
      // (Over water a leap is longer: nothing under it as far as the quay.)
      const wet = st.sites.flatMap((s) => (s.harbor?.leaps ?? []).map((k) => s.a + k));
      const jumping = (i: number) => jumps.some((j) => i >= j - 2 && i <= j + (wet.some((w) => Math.abs(w - j) < 3) ? 15 : 9));
      for (let i = 2; i < st.length - 2; i++) {
        const d = Math.hypot(st.xs[i + 1] - st.xs[i], st.zs[i + 1] - st.zs[i]);
        if (Math.abs(d - 1) > 0.12) joint.add(`${at(i)} step of ${d.toFixed(2)} m`);
        const turn = Math.abs(Math.asin(Math.max(-1, Math.min(1, st.dxs[i] * st.dzs[i + 1] - st.dzs[i] * st.dxs[i + 1]))));
        if (turn > 0.17) joint.add(`${at(i)} kink of ${((turn * 180) / Math.PI).toFixed(0)}°`);
        if (!st.siteOf(i, 60) || jumping(i)) continue;
        const g = Math.abs(st.ys[i + 1] - st.ys[i]);
        slope = Math.max(slope, g);
        if (g > 0.2) steep.add(`${at(i)} ${(g * 100).toFixed(0)} %`);
      }
      const ends = [st.startIndex, ...st.checkpoints, st.finishIndex];
      for (let k = 0; k < 4; k++) uneven = Math.max(uneven, Math.abs(((ends[k + 1] - ends[k]) * 4) / driven - 1));
      if (ends.some((e, k) => k && Math.abs(((e - ends[k - 1]) * 4) / driven - 1) > 0.05)) sector.add(`${seed}: ${ends.slice(1).map((e, k) => e - ends[k]).join(' / ')} m`);
      st.checkpoints.forEach((c, k) => {
        if (st.splitMarks[k] !== 'boards' && st.sites.some((s) => s.halls.some((h) => c > h.a - 5 && c < h.b + 5))) marks.add(`${at(c)} gantry indoors`);
      });
      const obs: Obstacle[] = [];
      for (const s of st.sites) {
        for (let i = s.a; i <= s.b; i++) {
          st.level = st.ys[i] + 0.5;
          for (const o of [-0.9, 0, 0.9]) {
            const p = st.sideOf(i, 1, o * st.hw[i]);
            const h = st.heightAt(p.x, p.z);
            checked++;
            if (!jumping(i) && Math.abs(h - st.ys[i]) > (o ? 0.45 : 0.36)) hole.add(`${at(i)} side ${o} is ${(h - st.ys[i]).toFixed(2)}`);
          }
          if (Math.abs(st.nearestIndex(st.xs[i], st.zs[i]) - i) > 6) layer.add(`${at(i)} taken for ${st.nearestIndex(st.xs[i], st.zs[i])}`);
          // (Under a lake's or the sea's level the game puts a car back on the road.)
          if (st.waterLevel !== null && st.ys[i] < st.waterLevel + 0.1 && !st.dryPit(st.xs[i], st.zs[i])) water.add(`${at(i)} is ${(st.waterLevel - st.ys[i]).toFixed(1)} m under water`);
          const c = st.ceilingAt(st.xs[i], st.zs[i]) - st.ys[i];
          low = Math.min(low, c);
          if (c < 3.1 && !jumping(i)) roof.add(`${at(i)} only ${c.toFixed(1)} m of room`);
          obs.length = 0;
          for (const o of st.obstaclesNear(st.xs[i], st.zs[i], obs)) {
            if (s.jumps.some((j) => Math.abs(i - j) < 6) || topOf(st, o) < st.ys[i] + 0.2 || (o.y0 ?? -Infinity) > st.ys[i] + 2.6) continue;
            for (let e = -st.hw[i] + 0.4; e <= st.hw[i] - 0.4; e += 0.5) {
              const p = st.sideOf(i, 1, e);
              if (o.box ? inObstacleBox(o, p.x, p.z, 0) : Math.hypot(o.x - p.x, o.z - p.z) < o.r) {
                inWay.add(`${at(i)} ${o.kind} at ${e.toFixed(1)}`);
                break;
              }
            }
          }
          if (i % 3 === 0)
            for (let j = i + 40; j <= s.b; j += 3) {
              const d = Math.hypot(st.xs[i] - st.xs[j], st.zs[i] - st.zs[j]);
              const dy = Math.abs(st.ys[i] - st.ys[j]);
              if (d < 4 && dy > 2.5) {
                // One floor over the other: each height gives its own floor.
                stacked++;
                for (const [k, o] of [[i, j], [j, i]]) {
                  st.level = st.ys[k] + 0.5;
                  if (Math.abs(st.heightAt(st.xs[k], st.zs[k]) - st.ys[k]) > 0.4 && !jumping(k)) above.add(`${at(k)} over or under ${o}`);
                }
                if (dy < 3.6) above.add(`${at(i)} only ${dy.toFixed(1)} m under or over ${j}`);
              } else if (d < st.hw[i] + st.hw[j] && dy < 2.5 && d > 0.01 && Math.abs(st.dxs[i] * st.dxs[j] + st.dzs[i] * st.dzs[j]) > 0.5) above.add(`${at(i)} and ${j} share the floor, ${d.toFixed(1)} m apart`);
            }
        }
        st.level = NaN;
        // Buildings stand clear of each other.
        const b = s.buildings;
        for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
          const [p, o] = [b[i], b[j]];
          let hit = false;
          for (let u = -0.5; u <= 0.5; u += 0.125) for (let v = -0.5; v <= 0.5; v += 0.125) {
            const [c, z] = [Math.cos(p.rot), Math.sin(p.rot)];
            const l = toLocal(o, p.x + u * p.w * c + v * p.d * z, p.z - u * p.w * z + v * p.d * c);
            hit ||= Math.abs(l.x) < o.w / 2 - 0.4 && Math.abs(l.z) < o.d / 2 - 0.4;
          }
          if (hit) over.add(`${seed} ${s.kind} buildings ${p.id} and ${o.id}`);
        }
        const own = (x: number, z: number) => s.rects.some((r) => outside(r, x, z) < -0.3);
        for (const o of st.obstacles) if ((o.kind === 'tree' || o.kind === 'rock' || o.kind === 'person') && own(o.x, o.z)) stranger.add(`${seed} ${o.kind} in ${s.kind}`);
        for (const o of st.buildings) if (own(o.x, o.z)) stranger.add(`${seed} house in ${s.kind}`);
        for (const o of st.fabric?.plots ?? []) if (own(o.x, o.z)) stranger.add(`${seed} plot in ${s.kind}`);
        for (const o of st.puddles) if (own(o.x, o.z)) stranger.add(`${seed} puddle in ${s.kind}`);
        // Terraces keep near the land as it was.
        if (s.kind !== 'quarry')
          for (let i = s.a; i <= s.b; i += 6) {
            if (Math.abs(st.ys[i] - s.y - (s.rise[i - s.a] ?? 0)) > 0.8 && !jumping(i)) away.add(`${at(i)} road ${(st.ys[i] - s.y - s.rise[i - s.a]).toFixed(1)} off its plan`);
            const p = s.parts.pads[s.parts.on[i - s.a]];
            if (!p || p.inside >= 0) continue;
            // deno-lint-ignore no-explicit-any
            const cut = Math.abs(st.ys[i] - s.parts.up[i - s.a] - (st as any).softLand(st.xs[i], st.zs[i]));
            // (A harbor's pier stands in the water: how deep that is there does not count.)
            // deno-lint-ignore no-explicit-any
            if (s.harbor && (st as any).softLand(st.xs[i], st.zs[i]) < 0) continue;
            worst = Math.max(worst, cut);
            if (cut > 6.5) dug.add(`${at(i)} ${cut.toFixed(1)} m`);
          }
        if (st.coast && !s.harbor) for (const r of s.rects) if (st.coast.inland(r.x, r.z) < 6) water.add(`${seed} ${s.kind} at the sea`);
      }
      if (ms[ms.length - 1] > MOST_MS) {
        if (num('busy', 0)) console.log(`SLOW ${biome} ${seed}`);
        else slow.add(`${seed} took ${ms[ms.length - 1].toFixed(0)} ms`);
      }
    }
    const mid = (a: number[]) => [...a].sort((p, r) => p - r)[a.length >> 1];
    share.say('share of works', `${works} on ${shares.length} stages; ${(Math.min(...shares) * 100).toFixed(0)}-${(Math.max(...shares) * 100).toFixed(0)} %, middle ${(mid(shares) * 100).toFixed(0)} %; ${Math.min(...lengths)}-${Math.max(...lengths)} m driven`);
    twin.say('neighbours differ', 'kinds change, open land between');
    joint.say('joints in the road', 'evenly spaced, no kinks');
    steep.say('slopes', `steepest ${(slope * 100).toFixed(1)} % (jumps apart)`);
    hole.say('floor under the way', `${checked} points at the way's height`);
    away.say('way as planned', 'at its own height');
    layer.say('right floor', 'each sample found as itself');
    above.say('floors above each other', `${stacked} places, each height finds its own`);
    roof.say('ceilings', `least room ${low.toFixed(1)} m`);
    inWay.say('things in the way', 'none');
    over.say('buildings in each other', 'none');
    stranger.say('strangers on works ground', 'none');
    dug.say('terraces', `at most ${worst.toFixed(1)} m from the land beside quarries`);
    marks.say('start, splits, finish', 'clear');
    sector.say('equal sectors', `at most ${(uneven * 100).toFixed(1)} % off an even quarter`);
    water.say('water', 'none in the way, no way under it');
    slow.say('building', `middle ${mid(ms).toFixed(0)} ms, slowest ${Math.max(...ms).toFixed(0)} ms; longer than asked by ${mid(extra).toFixed(0)} m, at most ${Math.max(...extra).toFixed(0)} m`);
  }
}

// ---------------------------------------------------------------- hits, ways past, laps
const f = new THREE.Vector3();
const stagesOf = (land: string, n: number): Stage[] =>
  land === 'trial' ? [known('trial-ferry')]
  : land === 'ready' ? TRACKS.filter((t) => t.biome === 'ironworks' || t.biome === 'docks').slice(FROM, FROM + 3).map((t) => known(t.id))
  : ONLY >= 0 ? [make(land, ONLY)]
  : Array.from({ length: n }, (_, q) => make(land, seedAt(q * 2 + (land === 'docks' ? 1 : 0))));
/** What is wrong with where a car is, if anything. */
function lost(st: Stage, car: Vehicle): string | null {
  if (!Number.isFinite(car.p.x + car.p.y + car.p.z)) return 'not a number';
  st.level = car.p.y;
  // (On the land beside a terrace a car may lie across a steep bank, its middle a little under the slope.)
  const y = st.heightAt(car.p.x, car.p.z);
  if (car.p.y < y - (Math.abs(y - st.groundAt(car.p.x, car.p.z)) < 0.01 && !st.sites.some((s) => s.floors && Number.isFinite(s.floors.at(car.p.x, car.p.z, y + 0.3))) ? 1.3 : 0.9)) return 'under the floor';
  for (const s of st.sites) for (const b of s.buildings) if (!b.lane) {
    const l = toLocal(b, car.p.x, car.p.z);
    if (Math.abs(l.x) < b.w / 2 - 1 && Math.abs(l.z) < b.d / 2 - 1 && car.p.y > b.y && car.p.y < b.y + b.h - 1.5) return `inside building ${b.id} (${s.kind})`;
  }
  return null;
}

if (PART === 'walls') {
  const out = new Tally();
  let runs = 0, met = 0, upper = 0;
  for (const land of LANDS)
    for (const st of stagesOf(land, 3))
      for (const s of st.sites) {
        let k = 0;
        const step = Math.max(7, Math.round((s.b - s.a) / 60));
        for (let i = s.a + 10; i < s.b - 10; i += step)
          for (const kmh of [70, 130]) {
            k++;
            const side = k % 2 ? 1 : -1;
            const turn = [20, 55, 90][k % 3];
            const spin = [0, 90, 180, 35, -90][k % 5];
            const lift = [0, 0, 1.5, 0, 0, 2.5, 0][k % 7];
            const car = new Vehicle();
            car.reset(st, i);
            const way = Math.atan2(st.dxs[i], st.dzs[i]) - (side * turn * Math.PI) / 180;
            car.p.y += lift;
            car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), way + (spin * Math.PI) / 180);
            car.v.set(Math.sin(way) * (kmh / 3.6), lift ? 2 : 0, Math.cos(way) * (kmh / 3.6));
            let hard = 0;
            let bad: string | null = null;
            for (let t = 0; t < 2 && !bad; t += DT) {
              car.step(DT, { steer: side * 0.6, throttle: 1, brake: 0, handbrake: 0 }, st as never);
              hard = Math.max(hard, car.impact);
              bad = lost(st, car);
            }
            runs++;
            if (hard > 1) met++;
            if (st.ys[i] - s.y > 2.5) upper++;
            if (bad) out.add(`${st.spec.id} from ${where(st, i)} at ${kmh}, ${turn}° ${side > 0 ? 'right' : 'left'}, up ${lift}: ${bad}`);
          }
      }
  out.say('escapes', `${runs} cars thrown at the sides, ${met} hit something hard, ${upper} up on a floor; none under a floor or in a wall`);
}

if (PART === 'ways') {
  const ways = new Tally(), jumped = new Tally();
  let shut = 0, sites = 0, back = 0, tries = 0;
  for (const land of LANDS)
    for (const st of stagesOf(land, 8))
      for (const s of st.sites) {
        sites++;
        shut += s.past.shut;
        for (const g of s.past.open) ways.add(`${st.spec.id} ${s.kind} saves ${g.toFixed(1)} s`);
        // Off the way and back on it further along: counted as there, and never past where the car is.
        for (let i = s.a + 20; i < s.b - 60; i += 45) {
          for (const on of [25, 50]) {
            tries++;
            const fol = new WayFollower();
            const mover = { p: { x: 0, y: 0, z: 0 }, v: { x: 0, z: 0 } };
            let at = i;
            const [a, b] = [i, Math.min(s.b - 2, i + on)];
            // Straight across from a to b, then along the way.
            const d = Math.hypot(st.xs[b] - st.xs[a], st.zs[b] - st.zs[a]);
            const pace = 15 * DT * 4;
            for (let m = 0; m < d; m += pace) {
              const t = m / d;
              Object.assign(mover.p, { x: st.xs[a] + (st.xs[b] - st.xs[a]) * t, z: st.zs[a] + (st.zs[b] - st.zs[a]) * t, y: st.ys[a] + (st.ys[b] - st.ys[a]) * t + 0.5 });
              Object.assign(mover.v, { x: ((st.xs[b] - st.xs[a]) / d) * 15, z: ((st.zs[b] - st.zs[a]) / d) * 15 });
              at = fol.step(st as never, mover, at, DT * 4);
              if (at > b + 30) jumped.add(`${st.spec.id}@${where(st, i)}: at ${at} before ${b}`);
            }
            for (let k = b; k < Math.min(s.b, b + 25); k += pace) {
              const j = Math.floor(k);
              Object.assign(mover.p, { x: st.xs[j], z: st.zs[j], y: st.ys[j] + 0.5 });
              Object.assign(mover.v, { x: st.dxs[j] * 15, z: st.dzs[j] * 15 });
              at = fol.step(st as never, mover, at, DT * 4);
            }
            if (Math.abs(at - Math.min(s.b, b + 25)) < 4) back++;
            else jumped.add(`${st.spec.id}@${where(st, i)}: rejoined at ${b + 25}, counted at ${at}`);
          }
        }
      }
  ways.say('ways past the markers', `${sites} works, ${shut} ways shut, none left that saves over 2 s`);
  jumped.say('off the way and back', `${tries} cuts across, ${back} counted right again`);
}

if (PART === 'drive') {
  for (const land of LANDS) for (const st of stagesOf(land, 4)) {
    console.log(`${st.spec.id} ${st.spec.biome} ${st.length} m: ${st.sites.map((s) => `${s.kind} ${s.b - s.a} m`).join('; ')}`);
    for (const [name, grip, mode] of [['quick', 0.85, 'chase'], ['steady', 0.6, 'far'], ['too fast', 1.5, 'close']] as const) {
      const car = new Vehicle();
      car.reset(st, st.startIndex);
      const chase = new ChaseCamera(16 / 9);
      chase.mode = mode;
      const fol = new WayFollower();
      const n = st.length;
      const v = new Float64Array(n);
      for (let i = 0; i < n; i++) v[i] = Math.min(48, Math.sqrt((grip * 9.81 * (st.siteOf(i) ? 0.8 : 0.7)) / Math.max(1e-4, st.curvature(i, 5))));
      for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 5 * Math.min(1, grip)));
      let i = st.startIndex, t = 0, top = 0, hits = 0, last = -9, still = 0, inTime = 0, cam = 0, camWhy = '', skip = '';
      const stuck: string[] = [], hitAt: string[] = [];
      let frame = 0;
      const wrong = new Tally();
      for (; t < 600 && i < st.finishIndex && stuck.length < 12; t += DT) {
        const ahead = Math.min(n - 1, i + Math.round(4 + car.speed * 0.35));
        f.set(0, 0, 1).applyQuaternion(car.q);
        let e = Math.atan2(st.xs[ahead] - car.p.x, st.zs[ahead] - car.p.z) - Math.atan2(f.x, f.z);
        e = Math.atan2(Math.sin(e), Math.cos(e));
        const over = car.speed - v[Math.min(n - 1, i + 3)];
        car.step(DT, { steer: Math.max(-1, Math.min(1, -e * 2.6)), throttle: over < 0 ? Math.min(1, -over * 0.5 + 0.15) : 0, brake: over > 1 ? Math.min(1, over * 0.25) : 0, handbrake: 0 }, st as never);
        const from = i;
        i = WayFollower.near(st, i) ? fol.step(st as never, car, i, DT) : st.nearestIndex(car.p.x, car.p.z);
        if (Math.abs(i - from) > 20) skip ||= `${from} to ${i}`;
        if (st.siteOf(i)) inTime += DT;
        top = Math.max(top, car.speed);
        if (car.impact > 3 && t - last > 1) (hits++, (last = t), hitAt.push(where(st, i)));
        still = car.speed < 1 && t > 3 ? still + DT : 0;
        const off = Math.hypot(st.xs[i] - car.p.x, st.zs[i] - car.p.z);
        const why = still > 2.5 ? 'stuck' : off > 30 ? `${off.toFixed(0)} m off` : car.p.y < st.ys[i] - 3 && off < 8 ? 'fell' : car.up.y < 0.2 && car.speed < 2 ? 'on its roof' : lost(st, car);
        if (why) {
          stuck.push(`${why} at ${where(st, i)}`);
          still = 0;
          car.reset(st, (i = Math.min(n - 2, i + (why === 'stuck' ? 10 : 3))));
          chase.snap();
          continue;
        }
        if (++frame % 2 || !st.siteOf(i)) continue;
        chase.update(DT * 2, car, st as never, 0);
        const p = chase.camera.position;
        st.level = p.y;
        const s = st.siteOf(i)!;
        let bad = '';
        if (p.y < st.heightAt(p.x, p.z) + 0.1) bad = 'under the floor';
        else if (p.y > st.ys[i] + 9) bad = 'far over the way';
        else {
          // A floor or roof between the car and the camera.
          st.level = car.p.y;
          const c = st.ceilingAt(car.p.x, car.p.z);
          if (p.y > c + 0.2 && st.ceilingAt(p.x, p.z) < p.y) bad = 'over the ceiling';
          for (const b of s.buildings) {
            const [l, m] = [toLocal(b, p.x, p.z), toLocal(b, car.p.x, car.p.z)];
            const e = Math.min(b.w / 2 - Math.abs(l.x), b.d / 2 - Math.abs(l.z));
            const o = Math.min(b.w / 2 - Math.abs(m.x), b.d / 2 - Math.abs(m.z));
            if (!b.lane && e > 0.1 && p.y < b.y + b.h - 0.3 && p.y > b.y - 1) bad = `in building ${b.id}`;
            if (b.lane && e > 0.4 && o < -9 && p.y < b.y + b.h) bad = `left behind in building ${b.id}`;
          }
        }
        st.level = car.p.y;
        if (bad) (cam++, (camWhy ||= `${bad} at ${where(st, i)}`));
      }
      const way = st.sites.reduce((a, s) => a + s.b - s.a, 0);
      const done = i >= st.finishIndex;
      report(`  ${name}`, (done ? 0 : 1) + (skip ? 1 : 0) + (name === 'too fast' ? 0 : stuck.length), `${done ? `${t.toFixed(0)} s` : `ended at ${i}`}, top ${(top * 3.6).toFixed(0)}, in works ${((way / Math.max(1, inTime)) * 3.6).toFixed(0)} km/h, ${hits} hits, ${stuck.length} resets${stuck.length ? `: ${stuck.slice(0, 4).join(', ')}` : ''}${hits && name !== 'too fast' ? `; hit at ${hitAt.slice(0, 3).join(', ')}` : ''}${skip ? `; progress jumped ${skip}` : ''}`);
      report('  camera', cam > 30 ? cam : 0, `${cam} frames of ${frame >> 1} wrong${camWhy ? `: ${camWhy}` : ''}`);
    }
  }
}
console.log(`${faults ? `${faults} FAULTS` : 'no faults'} (${((performance.now() - t00) / 1000).toFixed(0)} s)`);
Deno.exit(faults ? 1 : 0);
