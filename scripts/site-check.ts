// Measures the industrial stages with hand-made sites (src/sites.ts) over many
// seeds of both landscapes: the road and its joints, what stands on it, the
// tracks, hits against the walls on both levels, laps with the camera. About a
// minute and a half; the parts can run side by side.
//   deno run -A --unstable-sloppy-imports scripts/site-check.ts [ground|walls|drive] [seeds=24] [seed=N]

import * as THREE from 'three';
import { ChaseCamera } from '../src/camera.ts';
import { inObstacleBox } from '../src/roadside.ts';
import { applySeason } from '../src/seasons.ts';
import { OPEN, SITE_KINDS, outside, toLocal } from '../src/sites.ts';
import { Stage, type Obstacle } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
import { Vehicle } from '../src/vehicle.ts';

const DT = 1 / 120;
const args = Deno.args;
const num = (k: string, d: number) => Number(args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d);
const parts = args.filter((a) => !a.includes('='));
const part = (p: string) => !parts.length || parts.includes(p);
const SEEDS = num('seeds', 24);
const ONLY = num('seed', -1);
let faults = 0;
const report = (name: string, bad: number, note: string) => {
  faults += bad ? 1 : 0;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${name.padEnd(30)} ${bad ? `${bad} bad · ` : ''}${note}`);
};
const make = (biome: string, seed: number): Stage => {
  const spec = withLevels(specFromSeed(seed, { biome }));
  return new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
};
const trial = (): Stage => {
  const t = withLevels(TRIAL_TRACKS.find((q) => q.id === 'trial-steelworks')!);
  return new Stage(applySeason(biomeById(t.biome), t.season), t);
};
const across = (st: Stage, i: number, x: number, z: number) => (x - st.xs[i]) * -st.dzs[i] + (z - st.zs[i]) * st.dxs[i];
const limit = (st: Stage, i: number, side: number) => (side > 0 ? st.walls!.right : st.walls!.left)[i];

/** Counts of a kind of fault, with the first few places. */
class Tally {
  n = 0;
  where: string[] = [];
  add(s: string): void {
    if (this.n++ < 5) this.where.push(s);
  }
  say(name: string, note: string): void {
    report(name, this.n, this.n ? this.where.join(' | ') : note);
  }
}

const t00 = performance.now();
if (part('ground')) {
  for (const biome of Object.keys(SITE_KINDS)) {
    console.log(`\n== ${biome} ==`);
    const joint = new Tally(), steep = new Tally(), hole = new Tally(), layer = new Tally(), onRoad = new Tally(), inSite = new Tally(), legs = new Tally(), track = new Tally(), short = new Tally(), marks = new Tally(), bare = new Tally(), water = new Tally(), over = new Tally(), sector = new Tally(), boardAt = new Tally();
    const shares: number[] = [];
    const lengths: number[] = [];
    let uneven = 0, gantries = 0, boards = 0;
    let slope = 0, sites = 0, crossed = 0, tracks = 0, checked = 0, decks = 0, worstMs = 0, extra = 0;
    for (let q = 0; q < SEEDS; q++) {
      const seed = ONLY >= 0 ? ONLY : 1000 + q * 7919;
      if (ONLY >= 0 && q) break;
      const t0 = performance.now();
      const st = make(biome, seed);
      worstMs = Math.max(worstMs, performance.now() - t0);
      const at = (i: number) => `${seed}@${i}`;
      const driven = st.finishIndex - st.startIndex;
      const share = st.sites.reduce((a, s) => a + Math.min(s.b, st.finishIndex) - Math.max(s.a, st.startIndex), 0) / driven;
      shares.push(share);
      lengths.push(driven);
      extra = Math.max(extra, st.length - 95 - st.spec.length);
      sites += st.sites.length;
      if (!st.sites.length || share < 0.35) short.add(`${seed}: ${st.sites.length} sites, ${(share * 100).toFixed(0)} % of ${driven} m (asked ${((st.spec.sites ?? 0) * 100).toFixed(0)} %)`);
      if (st.sites.some((s) => s.b > st.finishIndex - 20 || s.a < st.startIndex + 30)) marks.add(`${seed} site over start or finish`);
      const jumps = st.sites.flatMap((s) => s.jumps);
      const jumping = (i: number) => jumps.some((j) => i >= j - 2 && i <= j + 14);
      // The road itself.
      for (let i = 2; i < st.length - 2; i++) {
        const d = Math.hypot(st.xs[i + 1] - st.xs[i], st.zs[i + 1] - st.zs[i]);
        if (Math.abs(d - 1) > 0.12) joint.add(`${at(i)} step of ${d.toFixed(2)} m`);
        const turn = Math.abs(Math.asin(Math.max(-1, Math.min(1, st.dxs[i] * st.dzs[i + 1] - st.dzs[i] * st.dxs[i + 1]))));
        if (turn > 0.16) joint.add(`${at(i)} kink of ${((turn * 180) / Math.PI).toFixed(0)}°`);
        if (st.siteOf(i, 45) && Math.abs(st.hw[i + 1] - st.hw[i]) > 0.5) joint.add(`${at(i)} width jumps`);
        const g = Math.abs(st.ys[i + 1] - st.ys[i]);
        const kink = Math.abs(st.ys[i + 1] - 2 * st.ys[i] + st.ys[i - 1]);
        if (!jumping(i) && st.siteOf(i, 60)) {
          slope = Math.max(slope, g);
          if (g > 0.185) steep.add(`${at(i)} ${(g * 100).toFixed(0)} %`);
          if (kink > 0.03) steep.add(`${at(i)} kink ${(kink * 100).toFixed(1)} %`);
        }
      }
      // The sectors, and what marks their ends.
      const ends = [st.startIndex, ...st.checkpoints, st.finishIndex];
      for (let k = 0; k < 4; k++) uneven = Math.max(uneven, Math.abs(((ends[k + 1] - ends[k]) * 4) / driven - 1));
      if (ends.some((e, k) => k && Math.abs(((e - ends[k - 1]) * 4) / driven - 1) > 0.05)) sector.add(`${seed}: ${ends.slice(1).map((e, k) => e - ends[k]).join(' / ')} m`);
      st.checkpoints.forEach((c, k) => {
        if (st.splitMarks[k] !== 'boards') return void gantries++;
        boards++;
        for (const side of [-1, 1]) {
          if (limit(st, c, side) >= OPEN) boardAt.add(`${at(c)} nothing to stand on`);
          for (const o of [-0.1, 0.3, 0.8, 1.3]) {
            const p = st.sideOf(c, 1, side * (limit(st, c, side) + o));
            for (const q of st.obstaclesNear(p.x, p.z, [])) {
              const top = q.y1 ?? (q.kind === 'house' || q.kind === 'wall' ? Infinity : st.terrainRaw(q.x, q.z) + (q.h ?? 1.5));
              if (top > st.ys[c] + 1.5 && (q.y0 ?? -Infinity) < st.ys[c] + 3 && (q.box ? inObstacleBox(q, p.x, p.z, 0.05) : Math.hypot(q.x - p.x, q.z - p.z) < q.r + 0.05)) boardAt.add(`${at(c)} in a ${q.kind}`);
            }
            for (const s of st.sites) for (const b of s.buildings) {
              const l = toLocal(b, p.x, p.z);
              const e = Math.max(Math.abs(l.x) - b.w / 2, Math.abs(l.z) - b.d / 2);
              if (Math.abs(e) < 0.6 || (e < 0 && !s.halls.some((h) => h.id === b.id && c > h.a && c < h.b))) boardAt.add(`${at(c)} in the wall of building ${b.id}`);
            }
            for (const s of st.sites) for (const r of s.roofs) if (c >= r.a - 1 && c <= r.b + 1 && r.h < 3.2) boardAt.add(`${at(c)} under something low`);
          }
        }
      });
      for (const c of [st.startIndex, st.finishIndex, ...st.checkpoints.filter((_, k) => st.splitMarks[k] !== 'boards')]) if (st.decks?.on(c) || st.sites.some((s) => s.halls.some((h) => c > h.a - 5 && c < h.b + 5))) marks.add(`${at(c)} gantry on a deck or indoors`);
      const obs: Obstacle[] = [];
      for (const s of st.sites) {
        decks += s.decks.length;
        for (let i = s.a; i <= s.b; i += 1) {
          for (const o of [-1, -0.6, 0, 0.6, 1]) {
            const reach = Math.min(limit(st, i, o || 1), st.hw[i] + (limit(st, i, o || 1) < OPEN ? 3 : 1)) - 0.1;
            const p = st.sideOf(i, 1, o * reach);
            st.level = st.ys[i] + 0.5;
            const h = st.heightAt(p.x, p.z);
            checked++;
            // (Beside a jump's own steep face the ground grid is coarse.)
            if (Math.abs(h - st.ys[i]) > (jumping(i) ? 0.9 : limit(st, i, o || 1) < OPEN ? 0.28 : 0.4)) hole.add(`${at(i)} off ${(o * reach).toFixed(1)} is ${(h - st.ys[i]).toFixed(2)} from the road (rise ${s.rise[i - s.a].toFixed(1)})`);
            const n = st.nearestIndex(p.x, p.z);
            if (limit(st, i, o || 1) < OPEN && Math.abs(n - i) > 14) layer.add(`${at(i)} taken for ${n}`);
          }
          // Nothing within the limits, up to 3.4 m over the road.
          obs.length = 0;
          for (const o of st.obstaclesNear(st.xs[i], st.zs[i], obs)) {
            const top = o.y1 ?? (o.kind === 'house' || o.kind === 'wall' ? Infinity : st.terrainRaw(o.x, o.z) + (o.h ?? 1.5));
            if (top < st.ys[i] + 0.15 || (o.y0 ?? -Infinity) > st.ys[i] + 3.4) continue;
            for (let e = -Math.min(limit(st, i, -1), st.hw[i]) + 0.15; e <= Math.min(limit(st, i, 1), st.hw[i]) - 0.1; e += 0.5) {
              const p = st.sideOf(i, 1, e);
              if (o.box ? inObstacleBox(o, p.x, p.z, 0) : Math.hypot(o.x - p.x, o.z - p.z) < o.r) {
                onRoad.add(`${at(i)} ${o.kind} at ${e.toFixed(1)} (rise ${s.rise[i - s.a].toFixed(1)}, ${s.variant})`);
                break;
              }
            }
          }
          // Other stretches of the road keep apart, or cross well over or under.
          if (i % 4 === 0)
            for (let j = i + 40; j <= s.b; j += 3) {
              const d = Math.hypot(st.xs[i] - st.xs[j], st.zs[i] - st.zs[j]);
              const need = Math.min(20, st.hw[i]) + st.hw[j] + 0.8;
              if (d < need && Math.abs(st.ys[i] - st.ys[j]) < 4) legs.add(`${at(i)} and ${j}: ${d.toFixed(1)} m apart, ${Math.abs(st.ys[i] - st.ys[j]).toFixed(1)} m in height`);
            }
        }
        // The site's own things stand clear of each other.
        const b = s.buildings;
        const rects = [...b.map((o) => ({ ...o, name: `building ${o.id}` })), ...s.props.filter((o) => o.y < s.y + 0.5 && o.kind !== 'column').map((o) => ({ ...o, name: o.kind }))];
        for (let i = 0; i < rects.length; i++)
          for (let j = i + 1; j < rects.length; j++) {
            const [p, o] = [rects[i], rects[j]];
            const inside = (u: number, v: number) => {
              const c = Math.cos(p.rot), n = Math.sin(p.rot);
              const l = toLocal(o, p.x + u * p.w * c + v * p.d * n, p.z - u * p.w * n + v * p.d * c);
              return Math.abs(l.x) < o.w / 2 - 0.05 && Math.abs(l.z) < o.d / 2 - 0.05;
            };
            let hit = false;
            for (let u = -0.5; u <= 0.5; u += 0.125) for (let v = -0.5; v <= 0.5; v += 0.125) hit ||= inside(u, v);
            // (A furnace stands in the hall on purpose.)
            if (hit && !(o.name === 'furnace' && p.name === 'building 0')) over.add(`${seed} ${p.name} and ${o.name} (${s.variant})`);
          }
        // Everything else of the stage stays off its ground.
        const off = (x: number, z: number) => outside(s.claim, x, z) > 0;
        for (const c of [...st.obsGrid.values()]) for (const o of c) if ((o.kind === "tree" || o.kind === "rock" || o.kind === "person") && !off(o.x, o.z)) inSite.add(`${seed} ${o.kind}`);
        for (const o of st.buildings) if (!off(o.x, o.z)) inSite.add(`${seed} house`);
        for (const o of st.fabric?.plots ?? []) if (outside(s.claim, o.x, o.z) < 1) inSite.add(`${seed} plot at ${o.x.toFixed(0)},${o.z.toFixed(0)}`);
        for (const o of st.rails) for (const p of o.pts) if (!off(p.x, p.z)) inSite.add(`${seed} ${o.kind}`);
        for (const o of st.puddles) if (!off(o.x, o.z)) inSite.add(`${seed} puddle`);
        if (st.coast) for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) {
          const c = Math.cos(s.claim.rot), n = Math.sin(s.claim.rot);
          const x = s.claim.x + u * s.claim.hw * c + v * s.claim.hd * n;
          const z = s.claim.z - u * s.claim.hw * n + v * s.claim.hd * c;
          if (st.coast.inland(x, z) < 8) water.add(`${seed} site ${st.coast.inland(x, z).toFixed(0)} m from the sea`);
        }
        // (Wagons stand on the rails on purpose, off the road.)
        const wagons = (s.goods ?? []).filter((g) => g.k === 'wagon' || g.k === 'ladlecar');
        for (const t of s.tracks) {
          tracks++;
          if (t.crosses) crossed++;
          const len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
          for (let m = 0; m <= len; m += 1) {
            const x = t.x0 + ((t.x1 - t.x0) * m) / len;
            const z = t.z0 + ((t.z1 - t.z0) * m) / len;
            st.level = NaN;
            const h = st.groundUnder(x, z);
            if (Math.abs(h - s.y) > 0.06) track.add(`${seed} ${(h - s.y).toFixed(2)} m off the level, ${m} m along`);
            if (wagons.some((g) => Math.hypot(g.x - x, g.z - z) < g.d / 2 + 1.2)) continue;
            obs.length = 0;
            const indoors = b.some((e) => e.doors.some((d) => !d.road) && Math.abs(toLocal(e, x, z).x) < e.w / 2 + 1.3 && Math.abs(toLocal(e, x, z).z) < e.d / 2 + 1.3);
            for (const o of st.obstaclesNear(x, z, obs)) if (!(indoors && o.kind === 'house') && ((o.y0 ?? -Infinity) < s.y + 3 && (o.box ? inObstacleBox(o, x, z, 0.9) : Math.hypot(o.x - x, o.z - z) < o.r + 0.9))) track.add(`${seed} ${o.kind} on it, ${m} m along (${s.variant})`);
          }
          for (const [x, z, id] of [[t.x0, t.z0, t.from], [t.x1, t.z1, t.to]]) {
            const o = b.find((e) => e.id === id);
            if (id < 0) continue;
            const l = o && toLocal(o, x, z);
            if (!l || Math.abs(l.x) > o.w / 2 || Math.abs(l.z) > o.d / 2) track.add(`${seed} ends short of building ${id}`);
          }
        }
      }
      if (st.sites.reduce((a, s) => a + s.tracks.filter((t) => t.crosses).length, 0) > 1) track.add(`${seed} crosses twice`);
      if (st.yards && (st.yards.rails.length || st.yards.halls.length)) bare.add(`${seed} old rails or halls`);
      if (st.coast && (st.fords.length || st.rivers.length || st.bridges.length)) water.add(`${seed} stream or bridge at the harbor`);
      for (const p of st.props) if (p.kind === 'bale') bare.add(`${seed} straw`);
    }
    shares.sort((a, b) => a - b);
    const pc = (v: number) => `${(v * 100).toFixed(0)} %`;
    short.say('share of site', `${sites} sites on ${shares.length} stages; ${pc(shares[0])} to ${pc(shares[shares.length - 1])}, middle ${pc(shares[shares.length >> 1])}; ${Math.min(...lengths)}-${Math.max(...lengths)} m driven`);
    joint.say('joints in the road', 'evenly spaced, no kinks');
    steep.say('slopes', `steepest ${(slope * 100).toFixed(1)} % (jump lips apart)`);
    hole.say('surface', `${checked} points from wall to wall on the road's height`);
    layer.say('right level', `${decks} raised stretches`);
    legs.say('legs apart', 'none too near another');
    onRoad.say('things on the road', 'none');
    over.say('things in each other', 'none');
    inSite.say('strangers on site ground', 'none');
    track.say('tracks', `${tracks}, ${crossed} across the road, all level and ending in buildings`);
    marks.say('start, splits, finish', 'gantries on open ground');
    sector.say('equal sectors', `at most ${(uneven * 100).toFixed(1)} % off an even quarter`);
    boardAt.say('split boards', `${boards} pairs beside ${gantries} gantries, all on the road's sides and clear of walls`);
    water.say('water', 'none in the way');
    bare.say('old rails, halls, straw', 'none');
    console.log(`     stages up to ${extra.toFixed(0)} m longer than asked, slowest built in ${worstMs.toFixed(0)} ms`);
  }
}

// ---------------------------------------------------------------- hits and laps
type Look = { minGap: number; out: string | null };
/** Watches a car: between the walls where there are any, and on its own level. */
function watch(st: Stage, car: Vehicle, i: number, look: Look): number {
  const W = st.walls!;
  i = W.track(i, car.p.x, car.p.z);
  const q = across(st, i, car.p.x, car.p.z);
  const gap = Math.min(W.left[i] + q, W.right[i] - q);
  look.minGap = Math.min(look.minGap, gap);
  if (!Number.isFinite(car.p.x + car.p.y)) look.out ??= 'not a number';
  else if (gap < 0) look.out ??= `outside by ${(-gap).toFixed(2)} m at ${i}`;
  else if (car.p.y < st.ys[i] - 1.2 && st.siteOf(i)) look.out ??= `fell through at ${i}`;
  return i;
}
const few = part('walls') || part('drive') ? [trial(), ...(ONLY >= 0 ? [make('ironworks', ONLY), make('docks', ONLY)] : [make('ironworks', 1000), make('ironworks', 16838), make('docks', 8919), make('docks', 24757)])] : [];

if (part('walls')) {
  console.log('\n== walls ==');
  let runs = 0, met = 0, upper = 0, tried = 0, loose = 0;
  const out = new Tally();
  for (const st of few.slice(0, 3))
    for (const s of st.sites.slice(0, 2)) {
      let k = 0;
      for (let i = s.a + 40; i < s.b - 40; i += 7)
        for (const kmh of [60, 120, 190])
          for (const turn of [15, 50, 90]) {
            if (++k % 2) continue;
            const side = k % 4 ? 1 : -1;
            const spin = [0, 90, 180, 35, -90][k % 5];
            const lift = [0, 0, 1.5, 0, 0, 2.5, 0][k % 7];
            const start = (car: Vehicle) => {
              car.reset(st, i);
              const way = Math.atan2(st.dxs[i], st.dzs[i]) - (side * turn * Math.PI) / 180;
              const off = side * Math.max(0, limit(st, i, side) - 2.4) * ((k % 3) / 2);
              car.p.x += -st.dzs[i] * off;
              car.p.z += st.dxs[i] * off;
              car.p.y += lift;
              car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), way + (spin * Math.PI) / 180);
              car.v.set(Math.sin(way) * (kmh / 3.6), lift ? 2 : 0, Math.cos(way) * (kmh / 3.6));
            };
            const shot = (walls: boolean): [Look, number] => {
              const car = new Vehicle();
              start(car);
              const look: Look = { minGap: Infinity, out: null };
              const kept = st.walls;
              let hard = 0;
              for (let t = 0, j = i; t < 2 && !look.out; t += DT) {
                if (!walls) st.walls = null;
                car.step(DT, { steer: side * 0.6, throttle: 1, brake: 0, handbrake: 0 }, st as never);
                st.walls = kept;
                hard = Math.max(hard, car.impact);
                j = watch(st, car, j, look);
              }
              return [look, hard];
            };
            const [look, hard] = shot(true);
            runs++;
            if (hard > 1) met++;
            if (st.decks?.on(i)) upper++;
            if (look.out) out.add(`${st.spec.id} from ${i} (rise ${s.rise[i - s.a].toFixed(1)}) at ${kmh}, ${turn}°, up ${lift}: ${look.out}`);
            if (k % 16 === 0) {
              tried++;
              if (shot(false)[0].out) loose++;
            }
          }
    }
  out.say('escapes', `${runs} hits at 60-190 km/h, 15-90°, some sideways, backward or airborne, ${upper} of them up on a deck`);
  report('the test itself', met < runs * 0.7 || loose < tried * 0.5 ? 1 : 0, `${met} hit something hard; with the walls away ${loose} of ${tried} got out`);
}

if (part('drive')) {
  console.log('\n== driven ==');
  const f = new THREE.Vector3();
  // The ready-made stages too: no sites on them yet, but they must stay drivable.
  const ready = ONLY >= 0 ? [] : TRACKS.filter((t) => t.biome === 'ironworks' || t.biome === 'docks').map((t) => new Stage(applySeason(biomeById(t.biome), t.season), withLevels(t)));
  for (const st of [...few, ...ready]) {
    console.log(`${st.spec.id} ${st.spec.biome}: ${st.sites.map((s) => `${s.kind} ${s.variant}`).join('; ')}`);
    for (const [name, grip, mode] of [['quick', 0.9, 'chase'], ['steady', 0.62, 'far'], ['too fast', 1.7, 'close']] as const) {
      const car = new Vehicle();
      car.reset(st, st.startIndex);
      const chase = new ChaseCamera(16 / 9);
      chase.mode = mode;
      const n = st.length;
      const v = new Float64Array(n);
      for (let i = 0; i < n; i++) v[i] = Math.min(50, Math.sqrt((grip * 9.81 * (sealedAt(st, i) ? 1 : 0.7)) / Math.max(1e-4, st.curvature(i, 5))));
      for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 5.5 * Math.min(1, grip)));
      const look: Look = { minGap: Infinity, out: null };
      let i = st.startIndex, t = 0, top = 0, hits = 0, resets = 0, still = 0, cam = 0, camWhy = '', jerk = 0, jerkAt = 0, inTime = 0, inWay = 0;
      const last = new THREE.Vector3(NaN, 0, 0);
      const stuck: number[] = [];
      for (; t < 500 && i < st.finishIndex && !look.out; t += DT) {
        const ahead = Math.min(n - 1, i + Math.round(4 + car.speed * 0.4));
        f.set(0, 0, 1).applyQuaternion(car.q);
        let e = Math.atan2(st.xs[ahead] - car.p.x, st.zs[ahead] - car.p.z) - Math.atan2(f.x, f.z);
        e = Math.atan2(Math.sin(e), Math.cos(e));
        const over = car.speed - v[Math.min(n - 1, i + 3)];
        const was = car.impact;
        const from = i;
        car.step(DT, { steer: Math.max(-1, Math.min(1, -e * 2.6)), throttle: over < -0.5 ? 1 : over < 0.5 ? 0.4 : 0, brake: over > 1 ? Math.min(1, over / 5) : 0, handbrake: 0 }, st as never);
        i = st.walls ? watch(st, car, i, look) : st.nearestIndex(car.p.x, car.p.z);
        if (st.siteOf(i)) (inTime += DT), (inWay += i - from);
        top = Math.max(top, car.speed);
        if (car.impact > was + 1.5) hits++;
        still = car.speed < 1.5 ? still + DT : 0;
        if (still > 3) {
          resets++;
          stuck.push(i);
          still = 0;
          car.reset(st, Math.max(st.startIndex, i - 4));
          chase.snap();
          last.x = NaN;
        }
        if (Math.round(t / DT) % 2 || !st.walls) continue;
        chase.update(DT * 2, car, st as never, 0);
        const p = chase.camera.position;
        const k = st.walls!.track(i, p.x, p.z);
        const q = across(st, k, p.x, p.z);
        const s = st.siteOf(k);
        const hall = s?.halls.find((h) => k > h.a + 1 && k < h.b - 1);
        let why = '';
        if (Math.min(st.walls!.left[k] + q, st.walls!.right[k] - q) < 0.05) why = 'through a wall';
        else if (s && p.y < st.ys[k] + 0.25) why = 'under the road';
        else if (hall && p.y > s!.y + s!.buildings.find((o) => o.id === hall.id)!.h - 0.3) why = 'through the roof';
        else if (s?.roofs.some((r) => k >= r.a && k <= r.b && !r.walled && p.y > st.ys[k] + r.h - 0.05 && p.y < st.ys[k] + r.h + 1.2)) why = 'in a lintel or deck';
        else if (s && p.y > st.ys[k] + 9) why = 'far over the road';
        if (why) (cam++), (camWhy ||= `${why} at ${k}, ${(p.y - st.ys[k]).toFixed(1)} m up`);
        if (!Number.isNaN(last.x)) {
          // How much more the camera moved than the car.
          const m = p.distanceTo(last) - car.speed * DT * 2;
          if (m > jerk) (jerk = m), (jerkAt = k);
        }
        last.copy(p);
      }
      const done = i >= st.finishIndex;
      report(`  ${name}`, (done ? 0 : 1) + (look.out ? 1 : 0) + (resets && name !== 'too fast' ? 1 : 0), `${done ? t.toFixed(0) + ' s' : `stopped at ${i}`}, top ${(top * 3.6).toFixed(0)}, in sites ${((inWay / Math.max(1, inTime)) * 3.6).toFixed(0)} km/h on average, ${hits} hits, ${resets} resets${stuck.length ? ` at ${stuck.join(' ')}` : ''}${look.out ? ', ' + look.out : ''}`);
      if (st.walls) report('  camera', cam + (jerk > 0.6 ? 1 : 0), `${camWhy || 'inside halls, under decks and lintels'}; at most ${(jerk * 100).toFixed(0)} cm a frame beyond the car's own way (at ${jerkAt})`);
    }
  }
}

function sealedAt(st: Stage, i: number): boolean {
  return ['tarmac', 'concrete', 'cobbles'].includes(st.roadKindAt(i) ?? st.biome.roadKind);
}
console.log(`\n${faults ? `${faults} FAULTS` : 'no faults'} (${((performance.now() - t00) / 1000).toFixed(0)} s)`);
