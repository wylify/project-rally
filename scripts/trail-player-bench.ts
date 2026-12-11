// Trail player bench: drives trails the way players do, not on the racing
// line, with the trail streamed in as the game streams it (the real TrailView
// on a headless canvas, scripts/headless-dom.ts), and the run judged by the
// game's own trail rules (TrailRun: follow, step, offBy, wrongWay, canFinish).
//
//   deno run -A --unstable-sloppy-imports scripts/trail-player-bench.ts [quick]
//   (ROUTES=straight,steep picks routes; TRAILS=high,dune picks trails by id part)
//
// The car is moved along each route (kinematic, on the ground): physics is
// not the question here, the rules and the streaming are. Routes:
//  - straight: straight lines from gate to gate;
//  - steep:    into every gate 55° off its facing, at 145 km/h;
//  - detour:   a 50-150 m detour out to one side between gates;
//  - missed:   past every third gate beside it, on 80 m, then back round for it;
//  - ahead:    a gate skipped, on through the next two, then back for it;
//  - wrong:    (the check that WRONG WAY works at all) back down the trail
//              after a gate; WRONG WAY must show there.
// Each route checks:
//  - every gate and the finish built and in the scene while the car is within
//    250 m of it (as the next one to pass);
//  - every gate registered once, in order, where the route went through it,
//    and the finish once all are passed;
//  - no reset (out of bounds, the endless "driven back too far") on the route;
//  - no WRONG WAY on any route but `wrong`;
//  - ground: the terrain tile under the car, and every tile within 200 m of it,
//    built (not the low far ring, which sits 3 m below).
import './headless-dom.ts';
import * as THREE from 'three';
import { TrailTrack } from '../src/trail/track.ts';
import { TrailView } from '../src/trail/view.ts';
import { TRAIL_STAGES, trailEndlessSpec, trailSpecFromSeed } from '../src/trail/specs.ts';
import { parseOptsCode, withTrailBuild } from '../src/trail/build.ts';
import { TrailRun, TRAIL_OUT_OF_BOUNDS } from '../src/trail/mode.ts';
import { gateFacing } from '../src/trail/gates.ts';
import type { Gate, TrailSpec } from '../src/trail/types.ts';
import { TILE_M } from '../src/endless.ts';

const DT = 1 / 120;
const OPTS = { time: 'noon', weather: 'clear', sectorKm: 2, changing: false } as const;
const quick = Deno.args.includes('quick');

// ------------------------------------------------------------------ trails
const builder = (code: string, seed: number, biome: string, km: number): TrailSpec => {
  const o = parseOptsCode(code)!;
  return withTrailBuild(trailSpecFromSeed(seed, 0, { biome, lengthKm: km }), o.style, o.build);
};
const ALL: TrailSpec[] = [
  ...TRAIL_STAGES,
  trailSpecFromSeed(31337),
  trailSpecFromSeed(90210),
  trailSpecFromSeed(2024),
  trailEndlessSpec('moor', 777, 6),
  trailEndlessSpec('alpine', 4242, 0),
  builder('S1A0G2H2', 555, 'alpine', 5),
  builder('R0H2', 909, 'desert', 5),
  builder('X1G2A0J2H2', 1234, 'jungle', 5),
];
const pick = Deno.env.get('TRAILS')?.split(',');
const TRAILS = ALL.filter((s) => !pick || pick.some((p) => s.id.includes(p) || s.name.toLowerCase().includes(p)));
const ROUTES = (Deno.env.get('ROUTES')?.split(',') ?? ['straight', 'steep', 'detour', 'missed', 'ahead', 'wrong']) as RouteKind[];
type RouteKind = 'straight' | 'steep' | 'detour' | 'missed' | 'ahead' | 'wrong';
/** Forever runs are driven this far (samples). */
const FOREVER = 5000;

// ------------------------------------------------------------------ routes
interface Wp {
  x: number;
  z: number;
  /** Speed (m/s) toward this point. */
  v: number;
  /** Gate number (0-based, in order) the car goes through on the way here. */
  through?: number;
  /** On the way here the car goes the wrong way on purpose. */
  wrong?: boolean;
}

function planTrack(spec: TrailSpec): TrailTrack {
  const t = new TrailTrack(spec, OPTS);
  // (As trailGateList and the fingerprint: all of it, or a forever run's first FOREVER + 1500.)
  const want = Number.isFinite(t.finishIndex) ? Infinity : FOREVER + 1500;
  for (let k = 0; k < 4000 && !(t.complete && t.final >= t.length) && t.final < want; k++) t.advance(Number.isFinite(want) ? want : t.length, 6000, performance.now() + 1e6);
  return t;
}

function route(kind: RouteKind, t: TrailTrack): Wp[] {
  const fin = Number.isFinite(t.finishIndex) ? t.finishIndex : FOREVER;
  const gates = t.gates.filter((g) => g.index < fin - 30);
  const out: Wp[] = [];
  const s = t.startIndex + 2;
  out.push({ x: t.xs[s], z: t.zs[s], v: 0 });
  const V = kind === 'steep' ? 40 : 25;
  const pt = (g: Gate, along: number, side: number) => {
    const [fx, fz] = gateFacing(t, g);
    return { x: t.xs[g.index] + fx * along - fz * side, z: t.zs[g.index] + fz * along + fx * side };
  };
  const at = (i: number) => ({ x: t.xs[i], z: t.zs[i] });
  /** Through gate k from ~20 m before to ~20 m after (less between gates
   *  close together), `ang` off its facing, `side` off its middle. */
  const through = (k: number, ang = 0, side = 0, v = V) => {
    const g = gates[k];
    const [fx, fz] = gateFacing(t, g);
    const c = Math.cos(ang), sn = Math.sin(ang);
    const dx = fx * c - fz * sn, dz = fz * c + fx * sn;
    const m = pt(g, 0, side);
    const gap = (j: number) => (gates[j] ? Math.hypot(t.xs[gates[j].index] - m.x, t.zs[gates[j].index] - m.z) / 3 : 22);
    const lead = Math.max(4, Math.min(22, gap(k - 1), gap(k + 1)));
    out.push({ x: m.x - dx * lead, z: m.z - dz * lead, v });
    out.push({ x: m.x + dx * lead, z: m.z + dz * lead, v, through: k });
  };
  const jit = (k: number) => (((k * 7919) % 11) / 10 - 0.5) * 1.2; // within ±0.6 of the half width
  for (let k = 0; k < gates.length; k++) {
    const g = gates[k];
    const side = jit(k) * Math.max(0, g.half - 1.5);
    if (kind === 'detour' && k > 0) {
      // Out to one side of the line from where the car is (just past the
      // last gate) to the next gate, 50-150 m: never heading away from it.
      const a = out[out.length - 1], b = pt(g, 0, 0);
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      // (Never more than 3/4 of the way to it: wider, the line out bends back
      // more than 120° from the gate, which is driving away from it, and
      // WRONG WAY would be right to say so.)
      const D = Math.min([50, 100, 150][k % 3], 0.75 * L) * (k % 2 ? 1 : -1);
      out.push({ x: (a.x + b.x) / 2 - ((b.z - a.z) / L) * D, z: (a.z + b.z) / 2 + ((b.x - a.x) / L) * D, v: V });
    }
    if (kind === 'missed' && k % 3 === 1) {
      // Beside the gate (outside a stick), on 80 m, round and back through it.
      const sd = g.half + 6;
      out.push(pt(g, -25, sd) as Wp);
      out[out.length - 1].v = V;
      out.push({ ...pt(g, 80, sd), v: V });
      out.push({ ...pt(g, 40, sd + 40), v: 12 });
      out.push({ ...pt(g, -40, sd + 25), v: 12 });
      through(k, 0, side, 15);
      continue;
    }
    if (kind === 'ahead' && k % 4 === 2 && k + 2 < gates.length) {
      // Skip it (beside it), on through the next two, then back for it.
      const sd = g.half + 8;
      out.push({ ...pt(g, -25, sd), v: V });
      out.push({ ...pt(g, 25, sd), v: V });
      through(k + 1);
      through(k + 2);
      out[out.length - 1].through = undefined;
      out[out.length - 3].through = undefined;
      // Back: retrace the trail to before gate k.
      for (let i = gates[k + 2].index; i > g.index; i -= 40) out.push({ ...at(i), v: V });
      out.push({ ...pt(g, -60, 0), v: 15 });
      through(k, 0, side);
      continue;
    }
    if (kind === 'wrong' && k === 3) {
      // After gate 3: back down the trail 250 m (WRONG WAY), then on again.
      // (Gate k-1 was just passed: back through it the wrong way, then on
      // through it again the right way, which counts for nothing.)
      const back = gates[k - 1].index;
      out.push({ ...at(back + 40), v: V });
      for (let i = back + 20; i > back - 250 && i > t.startIndex; i -= 20) out.push({ ...at(i), v: V, wrong: true });
      for (let i = Math.max(t.startIndex, back - 250); i < back - 20; i += 40) out.push({ ...at(i), v: V });
      out.push({ ...pt(gates[k - 1], 30, 0), v: V });
    }
    if (kind === 'steep') through(k, (k % 2 ? 1 : -1) * (55 * Math.PI) / 180, side * 0.3);
    else through(k, 0, side);
  }
  // The finish: through it along the trail.
  if (Number.isFinite(t.finishIndex)) {
    out.push({ ...at(fin - 30), v: V });
    out.push({ ...at(fin + 30), v: V, through: gates.length });
  }
  return out;
}

// ------------------------------------------------------------------ the drive
interface Result {
  frames: number;
  gates: string;
  missed: string[];
  doubles: number;
  outOfOrder: string[];
  resets: string[];
  wrongWays: string[];
  wrongWayExpected: boolean;
  wrongWaySeen: boolean;
  unbuilt: string[];
  holes: string[];
  finished: boolean;
  ms: number;
}

function drive(spec: TrailSpec, kind: RouteKind, plan: TrailTrack): Result {
  const t0 = performance.now();
  const t = new TrailTrack(spec, OPTS);
  const view = new TrailView(t, 1, 1);
  const run = new TrailRun(t);
  const wps = route(kind, plan);
  // (DEBUGLEG=n prints the route round waypoint n.)
  const dbg = Deno.env.get('DEBUGLEG');
  const trace = !!Deno.env.get('TRACEP');
  if (dbg) for (let i = Math.max(0, +dbg - 4); i < Math.min(wps.length, +dbg + 3); i++) console.log('   wp', i, wps[i].x.toFixed(0), wps[i].z.toFixed(0), wps[i].through ?? '');
  const forever = !Number.isFinite(t.finishIndex);
  const planGates = plan.gates.filter((g) => g.index < (forever ? FOREVER : t.finishIndex) - 30);
  const car = { p: new THREE.Vector3(wps[0].x, 0, wps[0].z), v: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, 1) };
  const prev = new THREE.Vector3();
  car.p.y = t.heightAt(car.p.x, car.p.z) + 0.5;
  let progress = t.startIndex;
  let maxProgress = progress;
  view.prime(progress, car.p.x, car.p.z);
  const r: Result = { frames: 0, gates: '', missed: [], doubles: 0, outOfOrder: [], resets: [], wrongWays: [], wrongWayExpected: kind === 'wrong', wrongWaySeen: false, unbuilt: [], holes: [], finished: false, ms: 0 };
  let wp = 1;
  let wrongWayTime = 0;
  let wrongShown = false;
  let offTimer = 0;
  let time = 0;
  let expectNext = 0;
  const seen = new Set<string>();
  const note = (list: string[], key: string, msg: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    list.push(msg);
  };
  // deno-lint-ignore no-explicit-any
  const v = view as any;
  const pieceOf = (i: number) => {
    for (let p = 0; p < t.pieces.length; p++) {
      const pc = t.pieces[p];
      if (pc && i >= pc.a && i < pc.b) return p;
    }
    return Math.floor(i / 250);
  };
  while (wp < wps.length && time < 1800) {
    // One frame: two physics steps, then streaming with the game's budget.
    for (let s = 0; s < 2 && wp < wps.length; s++) {
      const w = wps[wp];
      const dx = w.x - car.p.x, dz = w.z - car.p.z;
      const d = Math.hypot(dx, dz);
      const sp = w.v || 20;
      const step = sp * DT;
      prev.copy(car.p);
      if (d <= step) {
        car.p.x = w.x;
        car.p.z = w.z;
        wp++;
      } else {
        car.p.x += (dx / d) * step;
        car.p.z += (dz / d) * step;
      }
      car.v.set((car.p.x - prev.x) / DT, 0, (car.p.z - prev.z) / DT);
      // (Always driven nose first: no route here reverses.)
      if (car.v.lengthSq() > 0) car.forward.copy(car.v).normalize();
      car.p.y = t.heightAt(car.p.x, car.p.z) + 0.5;
      time += DT;
      // As simStep in main.ts.
      const was = progress;
      progress = run.follow(car.p.x, car.p.z, progress);
      // (TRACEP=1 prints each jump of the car's place along the trail.)
      if (trace && Math.abs(progress - was) > 60) console.log('    jump', was, '->', progress, 'nearestIndex', t.nearestIndex(car.p.x, car.p.z), 'car', car.p.x.toFixed(0), car.p.z.toFixed(0), 'passed', run.passed, 'wp', wp);
      if (progress > maxProgress) maxProgress = progress;
      const wrongNow = run.wrongWay(car, progress);
      wrongWayTime = wrongNow ? wrongWayTime + DT : Math.max(0, wrongWayTime - DT * 3);
      if (wrongWayTime > 1.2) {
        if (!wrongShown) {
          const leg = wps[Math.min(wp, wps.length - 1)];
          if (leg.wrong) r.wrongWaySeen = true;
          else {
            const ng = run.nextGate();
            const gx = ng ? t.xs[ng.index] - car.p.x : 0, gz = ng ? t.zs[ng.index] - car.p.z : 0;
            const ang = (Math.acos(Math.max(-1, Math.min(1, (gx * car.v.x + gz * car.v.z) / (Math.hypot(gx, gz) * car.v.length() || 1)))) * 180) / Math.PI;
            r.wrongWays.push(`at ${progress} (${car.p.x.toFixed(0)}, ${car.p.z.toFixed(0)}), ${run.passed} gates passed, next gate at ${ng?.index} ${Math.hypot(gx, gz).toFixed(0)} m away, heading ${ang.toFixed(0)}° off it, route leg ${wp}/${wps.length} (${wps[wp - 1].x.toFixed(0)},${wps[wp - 1].z.toFixed(0)} -> ${wps[wp].x.toFixed(0)},${wps[wp].z.toFixed(0)}${wps[wp].through !== undefined ? ` through ${wps[wp].through + 1}` : ''}), trail heading there ${((Math.atan2(t.dxs[progress], t.dzs[progress]) * 180) / Math.PI).toFixed(0)}°, car heading ${((Math.atan2(car.v.x, car.v.z) * 180) / Math.PI).toFixed(0)}°`);
          }
        }
        wrongShown = true;
      } else if (wrongWayTime < 0.3) wrongShown = false;
      const before = run.passed;
      if (run.step(prev, car.p, time)) {
        // Registered in order, each the planned gate of that number, with the
        // car in its mouth (between its sticks) when it did.
        const g = run.track.gates.find((x) => x.index === run.lastGate)!;
        if (run.passed - before !== 1) r.outOfOrder.push(`${run.passed - before} gates registered in one step at ${progress}`);
        const k = run.passed - 1;
        const d = Math.hypot(t.xs[g.index] - car.p.x, t.zs[g.index] - car.p.z);
        if (plan.gates[k]?.index !== g.index) r.outOfOrder.push(`gate ${k + 1} registered at sample ${g.index}, planned there: ${plan.gates[k]?.index}`);
        if (d > g.half + 3) r.outOfOrder.push(`gate ${k + 1} (sample ${g.index}) registered with the car ${d.toFixed(1)} m from its middle (half width ${g.half.toFixed(1)})`);
        expectNext = k + 1;
      }
      if (!forever && (progress >= t.finishIndex || run.crossedFinish(prev, car.p)) && run.canFinish()) {
        r.finished = true;
        wp = wps.length;
      }
      // Out of bounds, as autoReset in main.ts.
      const off = run.offBy(car.p.x, car.p.z, progress);
      offTimer = off > TRAIL_OUT_OF_BOUNDS ? offTimer + DT : 0;
      if (offTimer > 1.5) {
        note(r.resets, `oob${run.passed}`, `OUT OF BOUNDS at ${progress} (${off.toFixed(0)} m off), ${run.passed} gates passed`);
        offTimer = 0;
      }
      if (forever && progress < run.backLimit(maxProgress) - 350) note(r.resets, 'back' + Math.round(progress / 100), `WRONG WAY reset (driven back) at ${progress}`);
    }
    const behind = t.placedTo < Math.min(progress + Math.min(500, view.ahead - 100), t.final - 2);
    view.keepFrom = run.keepFrom();
    view.update(progress, car.p.x, car.p.z, car.p.x, car.p.z, performance.now() + (behind ? 14 : 2.5));
    r.frames++;
    if (r.frames < 30) continue; // (as the game: the loading cover, then the countdown)
    // The next gate (or finish) built while the car is near it.
    const g = run.nextGate();
    const gi = g ? g.index : forever ? -1 : t.finishIndex;
    if (gi >= 0) {
      const dd = Math.hypot(t.xs[gi] - car.p.x, t.zs[gi] - car.p.z);
      const p = pieceOf(gi);
      if (dd < 250 && !v.pieceViews.has(p)) note(r.unbuilt, `g${gi}`, `${g ? `gate ${run.passed + 1}` : 'finish'} (sample ${gi}) not built with the car ${dd.toFixed(0)} m from it (progress ${progress}, pieces ${v.firstPiece}..${t.pieces.length - 1})`);
    } else if (g === null && !forever) note(r.unbuilt, 'none', `next gate unknown at progress ${progress}`);
    // Ground under and around the car.
    if (r.frames % 6 === 0) {
      const under = t.tileAt(car.p.x, car.p.z);
      if (!under) note(r.holes, `n${Math.round(car.p.x / 50)},${Math.round(car.p.z / 50)}`, `no terrain tile under the car at progress ${progress} (${(t.distanceToRoad(car.p.x, car.p.z) > 1e8 ? '90+' : t.distanceToRoad(car.p.x, car.p.z).toFixed(0))} m from the trail)`);
      for (let ox = -200; ox <= 200; ox += 40)
        for (let oz = -200; oz <= 200; oz += 40) {
          if (ox * ox + oz * oz > 200 * 200) continue;
          const tt = t.tileAt(car.p.x + ox, car.p.z + oz);
          if (!tt || v.tileViews.has(tt.key)) continue;
          const key = `t${tt.key}`;
          note(r.holes, key, `tile ${tt.ti},${tt.tj} not built ${Math.hypot(ox, oz).toFixed(0)} m from the car (reach ${tt.reachMin}..${tt.reachMax}, stamped ${t.stamped}, progress ${progress})`);
        }
    }
  }
  const total = forever ? planGates.length : plan.gates.length;
  // The gates as streamed in this drive must be the ones planned (the HUD's
  // total is counted on a copy built in one go: trailGateList).
  const live = t.gates.filter((g) => g.index < (forever ? FOREVER : Infinity)).map((g) => g.index).join(',');
  const want = plan.gates.filter((g) => g.index < (forever ? FOREVER : Infinity)).map((g) => g.index).join(',');
  if (!forever && live !== want) r.outOfOrder.push(`gates as streamed differ from the plan: ${live} vs ${want}`);
  r.gates = `${run.passed}/${total}`;
  if (run.passed < total) {
    const ng = run.nextGate();
    r.missed.push(`stopped at gate ${run.passed + 1} (sample ${ng?.index ?? '?'})`);
  }
  if (!forever && !r.finished) r.missed.push('finish not registered');
  r.ms = performance.now() - t0;
  view.dispose?.();
  return r;
}

// ------------------------------------------------------------------ report
let fails = 0;
const totals = { gates: 0, missed: 0, order: 0, resets: 0, wrong: 0, unbuilt: 0, holes: 0, wrongNotSeen: 0 };
for (const spec of TRAILS) {
  const plan = planTrack(spec);
  console.log(`\n== ${spec.name} (${spec.id}, ${spec.biome}, ${spec.lengthKm || 'forever'} km, ${plan.gates.length} gates)`);
  for (const kind of ROUTES) {
    if (quick && kind !== 'detour' && kind !== 'missed') continue;
    const r = drive(spec, kind, plan);
    const bad = r.missed.length + r.outOfOrder.length + r.resets.length + r.wrongWays.length + r.unbuilt.length + r.holes.length + (r.wrongWayExpected && !r.wrongWaySeen ? 1 : 0);
    if (bad) fails++;
    totals.missed += r.missed.length;
    totals.order += r.outOfOrder.length;
    totals.resets += r.resets.length;
    totals.wrong += r.wrongWays.length;
    totals.unbuilt += r.unbuilt.length;
    totals.holes += r.holes.length;
    if (r.wrongWayExpected && !r.wrongWaySeen) totals.wrongNotSeen++;
    console.log(`  ${kind.padEnd(8)} gates ${r.gates.padEnd(6)} ${r.finished ? 'finished' : '        '} resets ${r.resets.length}  wrong-way ${r.wrongWays.length}${r.wrongWayExpected ? (r.wrongWaySeen ? ' (seen where due)' : ' (NOT SEEN where due)') : ''}  unbuilt ${r.unbuilt.length}  holes ${r.holes.length}  (${(r.ms / 1000).toFixed(1)} s)${bad ? '  <-- FAIL' : ''}`);
    for (const m of [...r.missed, ...r.outOfOrder, ...r.resets, ...r.wrongWays.map((w) => `WRONG WAY ${w}`), ...r.unbuilt, ...r.holes].slice(0, 8)) console.log(`      ${m}`);
  }
}
console.log(`\nmissed gates/finish ${totals.missed}, out of order ${totals.order}, false resets ${totals.resets}, false WRONG WAY ${totals.wrong}, WRONG WAY not seen when due ${totals.wrongNotSeen}, gates not built ${totals.unbuilt}, missing ground ${totals.holes}`);
console.log(`fails: ${fails}`);
void TILE_M;
