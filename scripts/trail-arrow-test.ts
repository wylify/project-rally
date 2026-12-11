// The navigation arrow, headless: drives through every gate and finish line of
// the fixed trail stages, square and at angles, off-centre, and checks the
// arrow never swings back at a gate being driven through, and moves to the
// next one the moment it is judged.
//   deno run -A --unstable-sloppy-imports scripts/trail-arrow-test.ts
import { TrailRun, arrowTarget } from '../src/trail/mode.ts';
import { gateFacing } from '../src/trail/gates.ts';
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_STAGES } from '../src/trail/specs.ts';

let fails = 0;
let drives = 0;
let oldBack = 0; // drives where aiming at the middle itself (as before) swung back

for (const spec of TRAIL_STAGES) {
  const tr = new TrailTrack(spec, { time: 'noon', weather: 'clear', sectorKm: 2 });
  while (!(tr.complete && tr.final >= tr.length)) tr.advance(tr.length, 6000, Infinity);
  const targets = [...tr.gates.map((g) => ({ ...g, finish: false })), { index: tr.finishIndex, half: tr.halfAt(tr.finishIndex), warn: false, finish: true }];
  let bad = 0;
  for (let k = 0; k < targets.length; k++) {
    const g = targets[k];
    const [fx, fz] = gateFacing(tr, g);
    const cx = tr.xs[g.index];
    const cz = tr.zs[g.index];
    for (const deg of [-60, -30, 0, 30, 60]) {
      for (const off of [-0.95, -0.5, 0, 0.5, 0.95]) {
        const a = (deg * Math.PI) / 180;
        const mx = fx * Math.cos(a) - fz * Math.sin(a);
        const mz = fz * Math.cos(a) + fx * Math.sin(a);
        // The line crosses the gate this far to the side of its middle.
        const px = cx - fz * off * g.half;
        const pz = cz + fx * off * g.half;
        const run = new TrailRun(tr);
        run.lastGate = k ? targets[k - 1].index : -1;
        run.passed = k;
        drives++;
        let old = false;
        let from = { x: px - mx * 20, z: pz - mz * 20 };
        for (let s = -19.5; s <= 3; s += 0.5) {
          const to = { x: px + mx * s, z: pz + mz * s };
          const judged = g.finish ? run.crossedFinish(from, to) : run.step(from, to, 0);
          from = to;
          if (judged) {
            if (!g.finish) {
              const next = arrowTarget(run, to.x, to.z, g.index);
              if (next?.at && next.at.x === cx && next.at.z === cz) bad++;
            }
            break;
          }
          const t = arrowTarget(run, to.x, to.z, g.index);
          if (!t || (t.aim.x - to.x) * mx + (t.aim.z - to.z) * mz <= 0) {
            bad++;
            break;
          }
          if ((cx - to.x) * mx + (cz - to.z) * mz < 0) old = true;
        }
        if (old) oldBack++;
      }
    }
  }
  fails += bad;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${spec.name}: ${tr.gates.length} gates and the finish (${bad} drives swung back)`);
}
console.log(`${drives} drives, ${fails} fails (aiming at the gate's middle, as before, swung back on ${oldBack})`);
if (fails) Deno.exit(1);
