// Every tunnel, basement and sunken lane of the works over many seeds: are its
// walls drawn toward the way, does land stand in front of them or gape beside
// the floors, and does a car driven hard along either side, at the mouths,
// sliding or backwards ever get wedged there.
//   deno run -A --unstable-sloppy-imports scripts/under-check.ts [seeds=12] [from=0] [land=ironworks] [stage=trial-steelworks] [cars=0]

import * as THREE from 'three';
import { applySeason } from '../src/seasons.ts';
import { edgesOf } from '../src/siteEdges.ts';
import { SITE_KINDS, toLocal } from '../src/sites.ts';
import { Stage } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
import { Vehicle } from '../src/vehicle.ts';

const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const num = (k: string, d: number) => Number(text(k, String(d)));
const DT = 1 / 120;
const only = text('stage', '');
if (!only && !text('part', '')) {
  // In four shares side by side.
  const n = Math.ceil(num('seeds', 12) / 2);
  const jobs = (text('land', '') ? [text('land', '')] : Object.keys(SITE_KINDS)).flatMap((l) => [0, 1].map((k) => [`land=${l}`, `seeds=${n}`, `from=${num('from', 0) + k * n}`, 'part=1', `cars=${num('cars', 1)}`]));
  const all = await Promise.all(jobs.map((a) => new Deno.Command(Deno.execPath(), { args: ['run', '-A', '--unstable-sloppy-imports', import.meta.filename!, ...a] }).output()));
  all.forEach((o, k) => console.log(`#### ${jobs[k].slice(0, 3).join(' ')}\n${new TextDecoder().decode(o.stdout)}${o.stdout.length ? '' : new TextDecoder().decode(o.stderr).slice(0, 800)}`));
  Deno.exit(all.some((o) => !o.success) ? 1 : 0);
}
const lands = text('land', '') ? [text('land', '')] : Object.keys(SITE_KINDS);
const stages: (() => Stage)[] = [];
const make = (t: ReturnType<typeof specFromSeed>) => () => {
  const s = withLevels(t);
  return new Stage(applySeason(biomeById(s.biome), s.season), s);
};
if (only) stages.push(make([...TRACKS, ...TRIAL_TRACKS].find((q) => q.id === only)!));
else for (const biome of lands) for (let q = 0; q < num('seeds', 12); q++) stages.push(make(specFromSeed(1000 + (q + num('from', 0)) * 7919, { biome })));

const bad = new Map<string, string[]>();
const add = (k: string, s: string) => void (bad.get(k) ?? bad.set(k, []).get(k)!).push(s);
let below = 0, walls = 0, points = 0, cars = 0, wedged = 0, thrown = 0, backed = 0, slow = 0, astray = 0, aside = 0;

/** Whether two moves of two seconds each (back or forward, any way the wheel) take a stopped car 6 m away. */
function getsOut(car: Vehicle, st: ReturnType<typeof make>): boolean {
  const [p, q] = [car.p.clone(), car.q.clone()];
  const moves = [-1, 0, 1].flatMap((steer) => [-1, 1].map((go) => ({ steer, go })));
  for (const first of moves)
    for (const then of moves) {
      car.p.copy(p);
      car.q.copy(q);
      car.v.set(0, 0, 0);
      for (let k = 0; k < 480; k++) {
        const { steer, go } = k < 240 ? first : then;
        car.step(DT, { steer, throttle: go > 0 ? 1 : 0, brake: go < 0 ? 1 : 0, handbrake: 0 }, st as never);
        if (car.p.distanceTo(p) > 6) return true;
      }
    }
  return false;
}

for (const build of stages) {
  const st = build();
  // deno-lint-ignore no-explicit-any
  const whole = (x: number, z: number): number => (st as any).cellSample((st as any).height, x, z);
  // (As it is drawn: nothing where it is cut open.)
  const H = (x: number, z: number): number => {
    const [i, j] = [Math.floor(x / 2.5), Math.floor(z / 2.5)];
    const c = st.worksCut?.cell(i, j);
    if (!c) return whole(x, z);
    const [u, v] = [x / 2.5 - i, z / 2.5 - j];
    const left = c.pieces.some((p) => {
      if (Math.abs(p.reduce((q, a, k) => q + a[0] * p[(k + 1) % p.length][1] - p[(k + 1) % p.length][0] * a[1], 0)) < 2e-3) return false;
      const s = p.map((a, k) => { const b = p[(k + 1) % p.length]; return (b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0]); });
      return s.every((q) => q >= -1e-6) || s.every((q) => q <= 1e-6);
    });
    return left ? whole(x, z) : -Infinity;
  };
  const id = `${st.spec.biome} ${st.spec.id}`;
  for (const s of st.sites) {
    const deep = (i: number) => st.ys[i] < s.y + s.parts.up[i - s.a] - 1e9 || s.parts.up[i - s.a] < -1.2;
    const runs: [number, number][] = [];
    for (let i = s.a; i <= s.b; i++) if (deep(i)) {
      if (runs.length && i - runs[runs.length - 1][1] < 4) runs[runs.length - 1][1] = i;
      else runs.push([i, i]);
    }
    const edges = edgesOf(s.works);
    for (const [a, b] of runs) {
      below++;
      const at = (i: number) => `${id}@${i} ${s.kind}`;
      // Its walls: the drawn side has to be the one the way runs on.
      for (const e of edges) {
        if (e.kind === 'bank' || Math.max(e.top[0] - e.foot[0], e.top[1] - e.foot[1]) < 1.2) continue;
        const [mx, mz] = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
        const foot = Math.min(...e.foot);
        let near = -1, d = 9;
        for (let i = a; i <= b; i++) {
          const q = Math.hypot(st.xs[i] - mx, st.zs[i] - mz);
          if (q < d && st.ys[i] < Math.max(...e.top) - 0.5 && st.ys[i] > foot - 1.5) [d, near] = [q, i];
        }
        if (near < 0) continue;
        // (The flank of the ramp the way itself is on: it faces the dock beside, not the way over it.)
        let own = a;
        for (let i = a - 12; i <= b + 12; i++) if (Math.hypot(st.xs[i] - mx, st.zs[i] - mz) < Math.hypot(st.xs[own] - mx, st.zs[own] - mz)) own = i;
        if (s.harbor && Math.abs(st.ys[own] - (e.top[0] + e.top[1]) / 2) < 0.6) continue;
        walls++;
        const side = Math.sign((st.xs[near] - mx) * e.n[0] + (st.zs[near] - mz) * e.n[1]);
        if (e.low && e.low !== side) add('wall faces away from the way', at(near));
      }
      for (let i = a; i <= b; i++) {
        // Land in the lane, over its floor.
        for (let o = -4.4; o <= 4.4; o += 0.4) {
          const p = st.sideOf(i, 1, o);
          // (On the lane's floor, clear of its very edge.)
          const e = st.sideOf(i, 1, o + Math.sign(o) * 0.12);
          if (!(Math.abs(s.floors!.at(p.x, p.z, st.ys[i] + 0.3) - st.ys[i]) < 0.6) || !(Math.abs(s.floors!.at(e.x, e.z, st.ys[i] + 0.3) - st.ys[i]) < 0.6)) continue;
          points++;
          if (H(p.x, p.z) > st.ys[i] - 0.03) add('land over the floor', `${at(i)} side ${o.toFixed(1)} by ${(H(p.x, p.z) - st.ys[i]).toFixed(2)}`);
        }
        // Beside its ground: the land may not fall away behind the edge of the paving.
        for (const side of [-1, 1])
          for (let o = 5; o < 14; o += 0.5) {
            const p = st.sideOf(i, side, o);
            const g = s.parts.up[i - s.a];
            const top = st.ys[i] - g;
            if (!Number.isNaN(s.floors!.at(p.x, p.z, top + 1)) || s.buildings.some((q) => { const l = toLocal(q, p.x, p.z); return Math.abs(l.x) < q.w / 2 && Math.abs(l.z) < q.d / 2; })) continue;
            if (H(p.x, p.z) < top - 1.3 && H(p.x, p.z) < st.terrainRaw(p.x, p.z) - 1 ) add('land gapes beside the paving', `${at(i)} side ${side * o} by ${(top - H(p.x, p.z)).toFixed(1)}`);
          }
      }
      if (!num('cars', 1)) continue;
      // Cars: along both walls, across, backwards, in both directions.
      for (const way of [1, -1])
        for (const side of [-1, 1])
          for (const [name, lean, kmh, back0] of [['along', 3.8, 70, 0], ['hard', 4.6, 90, 0], ['slide', 4, 60, 0], ['reverse', 3.6, 25, 1]] as [string, number, number, number][])
            for (const lead of [30, 12, -8]) {
              let back = back0;
              const from = way > 0 ? Math.max(s.a + 4, a - lead) : Math.min(s.b - 4, b + lead);
              const car = new Vehicle();
              car.reset(st as never, from);
              const head = Math.atan2(st.dxs[from] * way, st.dzs[from] * way);
              car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), head + (back ? Math.PI : 0) + (name === 'slide' ? side * 0.7 : 0));
              car.v.set(Math.sin(head) * (kmh / 3.6), 0, Math.cos(head) * (kmh / 3.6));
              let still = 0, i = from, t = 0, tried = 0, mild = 0;
              cars++;
              const end = way > 0 ? b + 6 : a - 6;
              const spots: [number, number][] = [];
              for (; t < 18 && (end - i) * way > 0; t += DT) {
                (st as unknown as { level: number }).level = car.p.y;
                const near = st.nearestIndex(car.p.x, car.p.z);
                if (near >= 0 && Math.abs(near - i) < 30) i = near;
                // Drives toward a point far down the wall it keeps to; wedged, it backs out for a second the way a player would.
                const j = Math.max(s.a, Math.min(s.b, i + way * 9));
                const p = st.sideOf(j, side, mild > 0 ? 0 : lean);
                const f = new THREE.Vector3(0, 0, back ? -1 : 1).applyQuaternion(car.q);
                const e = Math.atan2(p.x - car.p.x, p.z - car.p.z) - Math.atan2(f.x, f.z);
                const steer = Math.max(-1, Math.min(1, -Math.atan2(Math.sin(e), Math.cos(e)) * 2.2)) * (back ? -1 : 1);
                still = car.speed < 1 && tried <= 0 ? still + DT : 0;
                const out = tried > 0;
                if (still > 0.7 && !out) (tried = 1.3), (mild = 7), (still = 0), slow++;
                mild -= DT;
                if (t > 10) back = 0;
                tried = Math.max(0, tried - DT);
                const go = out !== !!back ? -1 : 1;
                const mid = Math.atan2(st.xs[j] - car.p.x, st.zs[j] - car.p.z) - Math.atan2(f.x, f.z);
                car.step(DT, { steer: out ? -Math.max(-1, Math.min(1, -Math.atan2(Math.sin(mid), Math.cos(mid)) * 2)) : steer, throttle: go > 0 && car.speed < kmh / 3.6 ? 0.9 : 0, brake: go < 0 && car.speed < 9 ? 1 : 0, handbrake: 0 }, st as never);
                if (car.up.y < 0.3 && car.speed < 1) break;
                if (spots.length < Math.floor(t)) spots.push([car.p.x, car.p.z]);
              }
              // (Still moving about, upright: lost its way, not wedged.)
              const old = spots[spots.length - 7];
              const moves = car.up.y > 0.7 && !!old && spots.slice(-7).some((q) => Math.hypot(q[0] - old[0], q[1] - old[1]) > 3);
              if ((end - i) * way > 0 && moves) astray++;
              else if ((end - i) * way > 0 && Math.hypot(st.xs[i] - car.p.x, st.zs[i] - car.p.z) > 7) aside++; // (between the pillars and shelves of a basement, off the way)
              // (Thrown off a quarry's bench onto its roof or side: the game puts it back after 4 s, main.ts autoReset.)
              else if ((end - i) * way > 0 && s.pit && car.up.y < 0.3) thrown++;
              else if ((end - i) * way > 0 && car.up.y > 0.7 && getsOut(car, st)) backed++; // (nose against a pillar: backing off with the wheel turned frees it)
              else if ((end - i) * way > 0) {
                wedged++;
                const o = toLocal({ x: st.xs[i], z: st.zs[i], rot: Math.atan2(st.dxs[i], st.dzs[i]) }, car.p.x, car.p.z);
                add(`car wedged`, `${at(i)} ${name} ${way > 0 ? 'on' : 'back'} side ${side} lead ${lead}: aside ${(-o.x).toFixed(1)}, up ${(car.p.y - st.ys[i]).toFixed(1)}, rise ${s.parts.up[i - s.a].toFixed(1)}, tilt ${car.up.y.toFixed(2)}, ${t.toFixed(0)} s`);
              }
            }
    }
  }
}
console.log(`${stages.length} stages, ${below} stretches below ground, ${walls} walls, ${points} points of floor, ${cars} cars (${slow} times one had to back out, ${astray} lost their way, ${aside} stopped well off it, ${backed} against a pillar but free in two moves, ${wedged} wedged or on their side, ${thrown} on their roof in a quarry)`);
for (const [k, l] of bad) console.log(`FAIL ${k}: ${l.length}\n   ${l.filter((_, i) => i % Math.max(1, Math.floor(l.length / 8)) === 0).slice(0, 8).join('\n   ')}`);
if (!bad.size) console.log('no faults');
Deno.exit(bad.size ? 1 : 0);
