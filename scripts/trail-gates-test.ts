// Trail gates, headless: drives lines through smoke gates and judges them
// with TrailRun, as the game does (src/trail/gates.ts, src/trail/mode.ts).
//   deno run -A --unstable-sloppy-imports scripts/trail-gates-test.ts
//
// On a test road (straight, then a bend) with known gates:
//  - through the middle, just inside and just outside the sticks;
//  - at an angle (up to ~85° off the trail), backwards (no), at speed and in
//    one long frame (yes), and a teleport across a gate (no);
//  - in order only: a gate driven through out of turn does not count, and a
//    missed gate stays the next one until the car comes back for it;
//  - orange warning gates count like any other (in order, in the totals),
//    and two gates within one step both count; the finish waits for every gate;
//  - a reset goes back to the last gate passed, never past a missed one.
// Then on every fixed trail stage: a line through each real gate, square and
// at 60°, and one just outside it.
import { TrailRun, GATE_MISSED_PAST } from '../src/trail/mode.ts';
import { GATE_REACH, gateFacing, throughGate } from '../src/trail/gates.ts';
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_STAGES } from '../src/trail/specs.ts';
import type { Gate } from '../src/trail/types.ts';

let fails = 0;
let count = 0;
function check(name: string, ok: boolean, extra = ''): void {
  count++;
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` (${extra})` : ''}`);
}

// ---------------------------------------------------------------- the test road
// 1 m samples: 600 m straight along +z, then a 90° bend to the right (-x) of
// radius 100 m, then straight on. (-dz, dx) is the driver's right.
function testRoad() {
  const xs: number[] = [], zs: number[] = [], dxs: number[] = [], dzs: number[] = [];
  let x = 0, z = 0, h = 0; // heading: atan2(dx, dz)
  for (let i = 0; i < 1400; i++) {
    xs.push(x); zs.push(z); dxs.push(Math.sin(h)); dzs.push(Math.cos(h));
    if (i >= 600 && i < 600 + 157) h -= 1 / 100;
    x += Math.sin(h); z += Math.cos(h);
  }
  const gates: Gate[] = [
    { index: 100, half: 4, warn: false },
    { index: 200, half: 6, warn: false },
    { index: 250, half: 3, warn: true },
    { index: 300, half: 5, warn: false },
    { index: 680, half: 5, warn: false }, // in the bend
    { index: 1000, half: 4, warn: false },
  ];
  const road = { xs, zs, dxs, dzs };
  const track = {
    ...road, gates, startIndex: 20, finishIndex: 1200, length: 1400,
    lineAt: () => 0,
    heightAt: () => 0,
  };
  return { road, track: track as unknown as TrailTrack, gates };
}

/** A point `along` m along the trail from gate g's line and `side` m to its right. */
function at(road: ReturnType<typeof testRoad>['road'], g: Gate, along: number, side: number) {
  // (In the gate's own frame: the generator turns some gates off the tangent.)
  const i = g.index;
  const [fx, fz] = gateFacing(road, g);
  return { x: road.xs[i] + fx * along - fz * side, z: road.zs[i] + fz * along + fx * side };
}

/** Drives a run from a to b in steps of `step` m; true if gate count went up. */
function drive(run: TrailRun, a: { x: number; z: number }, b: { x: number; z: number }, step = 0.25): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
  const before = run.passed;
  let p = a;
  for (let k = 1; k <= n; k++) {
    const q = { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n };
    run.step(p, q, k * 0.01);
    p = q;
  }
  return run.passed > before;
}

/** Through gate g (only it is the next one) on a line `deg` off the trail, crossing `side` m from the middle. */
function through(gate: Gate, side: number, deg: number, step = 0.25, len = 30): boolean {
  const { road, track, gates } = testRoad();
  const run = new TrailRun(track);
  const k = gates.findIndex((x) => x.index === gate.index);
  run.lastGate = k > 0 ? gates[k - 1].index : -1;
  const g = gates[k];
  const r = (deg * Math.PI) / 180;
  // Along the line: cos(r) along the trail, sin(r) to the right.
  const a = at(road, g, -Math.cos(r) * len, side - Math.sin(r) * len);
  const b = at(road, g, Math.cos(r) * len, side + Math.sin(r) * len);
  return drive(run, a, b, step);
}

console.log('== One gate ==');
{
  const { gates } = testRoad();
  const g = gates[0];
  const edge = g.half + GATE_REACH;
  check('through the middle', through(g, 0, 0));
  check('past the left stick by a car half-width', through(g, -(g.half + 0.9), 0));
  check('just inside the reach', through(g, edge - 0.1, 0));
  check('just outside the reach', !through(g, edge + 0.1, 0));
  check('well outside', !through(g, g.half + 6, 0));
  for (const deg of [30, 60, 80, 85, -60, -85]) check(`at ${deg}° to the trail`, through(g, 0, deg));
  check('at 60° crossing near the stick', through(g, g.half, 60));
  check('backwards through it', !through(g, 0, 180));
  check('along the line (never across)', !through(g, 0, 90, 0.25, 30));
  check('at speed: 0.5 m a step (216 km/h)', through(g, 1, 20, 0.5));
  check('one long frame: 6 m a step', through(g, 1, 20, 6));
  check('teleport across: 20 m in one step', !through(g, 0, 0, 20, 10));
  check('in the bend, square', through(gates[4], 0, 0));
  check('in the bend, at 70°', through(gates[4], 2, 70));
}

console.log('\n== In order, mandatory ==');
{
  const { road, track, gates } = testRoad();
  const run = new TrailRun(track);
  const [g1, g2, warn, g3, g4, g5] = gates;
  check('gate 2 first does not count', !drive(run, at(road, g2, -10, 0), at(road, g2, 10, 0)) && run.passed === 0);
  check('gate 1 is still next', run.nextGate() === g1);
  // Missed: the car is well past gate 1 without having driven through it.
  const past = at(road, g1, GATE_MISSED_PAST + 20, 0);
  check('missed gate 1 says go back', run.status(g1.index + GATE_MISSED_PAST + 20, past.x, past.z) === 'GATE 1 MISSED · GO BACK', run.status(g1.index + GATE_MISSED_PAST + 20, past.x, past.z));
  check('not missed just after it', run.status(g1.index + 20, at(road, g1, 20, 0).x, at(road, g1, 20, 0).z) === '');
  // Reset: onto the trail where the car is, but never past the next gate (gate 1 here).
  const car = fakeCar();
  const i0 = run.reset(car as never, g2.index + 50);
  check('reset with none passed stops before gate 1', i0 <= g1.index - 20 + 1e-9 && i0 >= track.startIndex, `at ${i0}`);
  check('coming back: gate 1 counts', drive(run, at(road, g1, -10, 2), at(road, g1, 10, 2)) && run.passed === 1);
  check('then gate 2', drive(run, at(road, g2, -10, 0), at(road, g2, 10, 0)) && run.passed === 2);
  check('the orange warning gate is next', run.nextGate() === warn);
  check('driving round the warning gate does not count', !drive(run, at(road, warn, -10, warn.half + 10), at(road, warn, 10, warn.half + 10)) && run.passed === 2);
  check('gate 3 before the warning gate does not count', !drive(run, at(road, g3, -10, -3), at(road, g3, 10, -3)) && run.passed === 2);
  const iw = run.reset(car as never, g3.index + 30);
  check('reset with the warning gate missed stops just before it', iw === warn.index - 20, `at ${iw}`);
  const ih = run.reset(car as never, g2.index + 10);
  check('reset between gates stays where the car is', ih === g2.index + 10, `at ${ih}`);
  check('the warning gate', drive(run, at(road, warn, -10, 1), at(road, warn, 10, 1)) && run.passed === 3);
  check('gate 3 (fourth gate)', drive(run, at(road, g3, -10, -3), at(road, g3, 10, -3)) && run.passed === 4);
  const i1 = run.reset(car as never, g3.index + 40);
  check('reset after a gate stays where the car is (no going back to the gate)', i1 === Math.min(g3.index + 40, g4.index - 20), `at ${i1}`);
  check('gate 4 (bend)', drive(run, at(road, g4, -10, 0), at(road, g4, 10, 0)) && run.passed === 5);
  // At the finish with gate 5 still to pass.
  const fin = track.finishIndex;
  check('finish waits for gate 5', !run.canFinish() && run.status(fin + 2, road.xs[fin], road.zs[fin]) === 'PASS ALL GATES TO FINISH · 1 LEFT', run.status(fin + 2, road.xs[fin], road.zs[fin]));
  const i2 = run.reset(car as never, fin + 2);
  check('reset far past gate 5 stops just before it', i2 === g5.index - 20, `at ${i2}`);
  check('gate 5', drive(run, at(road, g5, -10, 1), at(road, g5, 10, 1)) && run.passed === 6);
  check('now the finish counts', run.canFinish() && run.status(fin + 2, road.xs[fin], road.zs[fin]) === '');
  check('a time for each gate, the orange one too', run.times.length === 6 && run.times.length === gates.length);
}

console.log('\n== Two gates within one step ==');
{
  const { road, track, gates } = testRoad();
  gates.splice(1, 0, { index: 101, half: 4, warn: true });
  const run = new TrailRun(track);
  const g = gates[0];
  run.step(at(road, g, -0.4, 0), at(road, g, 1.6, 0), 1);
  check('both counted in one 2 m step', run.passed === 2 && run.lastGate === 101, `passed ${run.passed}`);
}

function fakeCar() {
  return {
    p: { x: 0, y: 0, z: 0 },
    geometry: { resetLift: 0.5 },
    reset(_t: unknown, _i: number) {},
  };
}

console.log('\n== Real gates on the fixed stages ==');
const OPTS = { time: 'noon', weather: 'clear', sectorKm: 2, changing: false } as const;
for (const spec of TRAIL_STAGES) {
  const t = new TrailTrack(spec, OPTS);
  for (let k = 0; k < 2000 && !(t.complete && t.final >= t.length); k++) t.advance(t.length, 6000, performance.now() + 1e6);
  const route = t.gates; // (all of them, the orange warning gates too)
  let square = 0, angled = 0, outside = 0;
  for (const g of route) {
    const line = (side: number, deg: number) => {
      const r = (deg * Math.PI) / 180;
      const a = at(t, g, -Math.cos(r) * 12, side - Math.sin(r) * 12);
      const b = at(t, g, Math.cos(r) * 12, side + Math.sin(r) * 12);
      return throughGate(t, g, a.x, a.z, b.x, b.z) || stepped(t, g, a, b);
    };
    if (line(0, 0)) square++;
    if (line(g.half * 0.5, 60)) angled++;
    if (!line(g.half + GATE_REACH + 0.5, 0)) outside++;
  }
  const ok = square === route.length && angled === route.length && outside === route.length;
  check(`${spec.name}: ${route.length} gates (${route.filter((g) => g.warn).length} orange)`, ok, `square ${square}, at 60° ${angled}, outside missed ${outside}`);
}

/** The same line in 0.3 m steps. */
function stepped(road: typeof TrailTrack.prototype, g: Gate, a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.3);
  for (let k = 0; k < n; k++) {
    const p = { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n };
    const q = { x: a.x + ((b.x - a.x) * (k + 1)) / n, z: a.z + ((b.z - a.z) * (k + 1)) / n };
    if (throughGate(road, g, p.x, p.z, q.x, q.z)) return true;
  }
  return false;
}

console.log(`\n${count - fails}/${count} passed, fails: ${fails}`);
if (fails) Deno.exit(1);
