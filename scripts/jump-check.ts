// Every jump of the harbor works at a crawl, slow, normal and flat out, a little off the line to either side, 
// on two kinds of tyres (all rally cars drive alike): does the car come down on its wheels, on the way, and drive on?
//   deno run -A --unstable-sloppy-imports scripts/jump-check.ts seeds=504,8552 [stage=trial-ferry] [land=docks] [show=6]
import * as THREE from 'three';
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
import { Vehicle } from '../src/vehicle.ts';

const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const DT = 1 / 120;
const f = new THREE.Vector3();
const ids = [...text('stage', '').split(',').filter(Boolean), ...text('seeds', '').split(',').filter(Boolean).map(Number)];
let bad = 0;
for (const id of ids) {
  const t = withLevels(typeof id === 'number' ? specFromSeed(id, { biome: text('land', 'docks') }) : [...TRACKS, ...TRIAL_TRACKS].find((q) => q.id === id)!);
  const st = new Stage(applySeason(biomeById(t.biome), t.season), t);
  for (const s of st.sites) for (const j of s.jumps) {
    if (s.kind !== 'ship') continue;
    const wet = !!s.harbor?.leaps?.some((k) => Math.abs(s.a + k - j) < 3);
    const name = s.notes.filter((n) => n.kind === 'jump').sort((a, b) => Math.abs(a.index + 26 - j) - Math.abs(b.index + 26 - j))[0]?.extra ?? '?';
    const out: string[] = [];
    for (const kmh of [12, 35, 60, 85, 115]) {
      let far = 0, up = 0, air = 0, fell = 0, hit = 0, short = 0;
      for (const off of [-1.8, 0, 1.8]) for (const lean of [-0.05, 0, 0.05]) {
        const car = new Vehicle();
        car.tire = lean < 0 ? 'mud' : 'allround';
        const from = Math.max(s.a + 2, j - (kmh > 80 ? 24 : 18));
        // (Set down right there, not where the game would begin again before a leap over water.)
        (st as { runUp?: unknown }).runUp = undefined;
        car.reset(st, from);
        delete (st as { runUp?: unknown }).runUp;
        const p = st.sideOf(from, 1, off);
        const head = Math.atan2(st.dxs[from], st.dzs[from]) + lean;
        car.p.x = p.x, car.p.z = p.z;
        car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), head);
        car.v.set(Math.sin(head) * kmh / 3.6, 0, Math.cos(head) * kmh / 3.6);
        let i = from, again = false, still = 0, flying = 0, longest = 0, ok = false, why = '';
        for (let t = 0; t < 44; t += DT) {
          st.level = car.p.y;
          const n = st.nearestIndex(car.p.x, car.p.z);
          if (n >= 0 && Math.abs(n - i) < 30) i = n;
          const a = Math.min(st.length - 1, i + 9);
          f.set(0, 0, 1).applyQuaternion(car.q);
          let e = Math.atan2(st.xs[a] - car.p.x, st.zs[a] - car.p.z) - Math.atan2(f.x, f.z);
          e = Math.atan2(Math.sin(e), Math.cos(e));
          // (At the asked speed over the lip, then as fast as the way ahead allows.)
          const bend = Math.max(...[6, 12, 20, 28].map((k) => st.curvature(Math.min(st.length - 9, i + k), 5)));
          const want = again ? (i < j + 6 ? 40 : Math.max(8, Math.sqrt(6 / Math.max(1e-3, bend)))) : i < j + 6 ? kmh / 3.6 : Math.min(kmh / 3.6 + 2, Math.max(8, Math.sqrt(6 / Math.max(1e-3, bend))));
          car.step(DT, { steer: i > j - 10 && i < j + 2 ? 0 : Math.max(-1, Math.min(1, -e * 2.4)), throttle: car.speed < want ? 0.8 : 0, brake: car.speed > want + 1.5 ? 0.7 : 0, handbrake: 0 }, st as never);
          st.level = car.p.y;
          const h = car.p.y - st.heightAt(car.p.x, car.p.z);
          flying = h > 1 ? flying + DT : 0;
          longest = Math.max(longest, flying);
          up = Math.max(up, h);
          if (car.impact > 6) hit++;
          still = car.speed < 0.6 ? still + DT : 0;
          if (wet && !again && car.p.y < s.y - 3) {
            // In the water: set back by the game, and once more with all it has.
            short++, (again = true), car.reset(st, j - 4), (i = st.nearestIndex(car.p.x, car.p.z)), (flying = still = 0);
            continue;
          }
          if (car.p.y < st.ys[i] - 3 || Math.hypot(st.xs[i] - car.p.x, st.zs[i] - car.p.z) > (wet ? 30 : 14)) { why = 'off the ship'; break; }
          if (car.up.y < 0.15 && car.speed < 2) { why = 'on its roof'; break; }
          if (wet && !again && still > 4) {
            // Hung up on the edge: set back as well.
            short++, (again = true), car.reset(st, j - 4), (i = st.nearestIndex(car.p.x, car.p.z)), (flying = still = 0);
            continue;
          }
          if (still > (wet && !again ? 9 : 2.5)) { why = 'stuck'; break; }
          if (i > j + 34 && car.up.y > 0.7) { ok = true; break; }
        }
        air = Math.max(air, longest), far = Math.max(far, longest * car.speed);
        if (!ok) (fell++, bad++, out.length < 9 && out.push(`      ${kmh} km/h, ${off} m aside, ${lean}: ${why || 'too slow'} at ${i - j} m past the lip, by ${st.obstaclesNear(car.p.x, car.p.z, []).filter((o) => o.box && (o.y1 ?? 9e9) > car.p.y - 1 && (o.y0 ?? -9e9) < car.p.y + 1 && Math.abs((car.p.x - o.box.cx) * o.box.ux + (car.p.z - o.box.cz) * o.box.uz) < o.box.hw + 2.6 && Math.abs((car.p.z - o.box.cz) * o.box.ux - (car.p.x - o.box.cx) * o.box.uz) < o.box.hd + 2.6).map((o) => `${o.kind} ${(o.box!.hw * 2).toFixed(1)}x${(o.box!.hd * 2).toFixed(1)} up to ${((o.y1 ?? 0) - st.ys[j]).toFixed(1)}`).filter((v, k, l) => l.indexOf(v) === k).join('; ')}; car ${(car.p.y - st.ys[j]).toFixed(1)} over the lip`));
      }
      out.push(`   ${String(kmh).padStart(3)} km/h: ${fell ? `${fell} of 9 FAIL` : 'all 9 on'}, up to ${up.toFixed(1)} m high, ${air.toFixed(1)} s in the air${hit ? `, ${hit} hard knocks` : ''}${far ? `, about ${far.toFixed(0)} m far` : ''}${short ? `, ${short} into the water and over it at the second try` : ''}`);
    }
    console.log(`${id} @${j} ${name}\n${out.join('\n')}`);
  }
}
console.log(bad ? `${bad} FAULTS` : 'no faults');
Deno.exit(bad ? 1 : 0);
