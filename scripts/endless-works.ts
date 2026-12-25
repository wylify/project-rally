// The works of endless roads (endlessWorks.ts): how many lie where, that the
// road reaches them evenly and keeps out of them, that a run does not depend on
// how it was driven, and what each step costs.
//
//   deno run -A --unstable-sloppy-imports scripts/endless-works.ts [land=ironworks] [seeds=6] [from=1] [km=16] [sector=2] [biome=0] [twin=1]
//
// biome: km between changes of landscape. twin=1: each run is also built the way the game does, bit by bit.
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import { biomeById } from '../src/tracks.ts';
import { EndlessTrack } from '../src/endless.ts';
import { fromSite } from '../src/sites.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const arg = (k: string, d: string) => Deno.args.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const land = arg('land', 'ironworks');
const km = Number(arg('km', '16'));
const sector = Number(arg('sector', '2'));
const biomeKm = Number(arg('biome', '0'));
const make = (seed: number): Any => new EndlessTrack({ biome: applySeason(biomeById(land), 'summer'), seed, time: 'noon', weather: 'clear', lengthKm: km, sectorKm: sector, changing: false, biomeKm, weatherRate: 1, levels: { twist: 0, hills: 0, hairpins: 'mixed' }, era: ERA } as Any);
let bad = 0;
const fail = (m: string) => (bad++, console.log(`  FAIL ${m}`));
const totals = { km: 0, works: 0, n: 0, missed: 0 };
const kinds = new Map<string, number>();

for (let seed = Number(arg('from', '1')); seed < Number(arg('from', '1')) + Number(arg('seeds', '6')); seed++) {
  const t = make(seed * 7919);
  const t0 = performance.now();
  while (!(t.complete && t.final >= t.length && t.stamped >= t.final - 1) && performance.now() - t0 < 60000) t.advance(t.length, 6000, performance.now() + 5000);
  if (!t.complete) {
    fail(`the road ${land} ${seed} does not get beyond ${t.length} m`);
    continue;
  }
  while (!t.advance(t.finishIndex, 6000, performance.now() + 1e6));
  const ms = performance.now() - t0;
  const W = t.works;
  const inside = W.all.reduce((a: number, w: Any) => a + w.s.xs.length, 0);
  totals.km += t.finishIndex / 1000;
  totals.works += inside / 1000;
  totals.n += W.laid;
  totals.missed += W.missed;
  console.log(`${land} ${seed}: ${(ms / 1000).toFixed(1)} s, ${W.laid} works (${W.missed} places without, ${W.tries} tries more), ${Math.round((inside / t.finishIndex) * 100)} % of the road: ${W.all.map((w: Any) => `${w.s.kind} ${w.s.xs.length}`).join(', ')}`);
  for (const { s, settled, solid } of W.all) {
    kinds.set(s.kind, (kinds.get(s.kind) ?? 0) + 1);
    if (!settled || !solid) fail(`${s.kind} at ${s.a} not finished`);
    for (let k = 1; 25 + k * t.sectorLen < t.finishIndex + 1; k++) {
      const g = 25 + k * t.sectorLen;
      if (g > s.a - 90 && g < s.b + 90) fail(`${s.kind} ${s.a}-${s.b} on the gantry at ${g}`);
    }
    for (const e of t.legEdgesIn(s.a, s.b)) fail(`${s.kind} ${s.a}-${s.b} in the change of landscape at ${e.at}`);
    if (s.b > t.finishIndex - 100) fail(`${s.kind} beyond the finish`);
    // No other road on its ground. (8 km apart it may: the one is gone when the car gets to the other.)
    for (let i = Math.max(0, s.a - 7900); i < Math.min(t.length, s.b + 7900); i += 3) if ((i < s.a - 30 || i > s.b + 30) && fromSite(s, t.xs[i], t.zs[i], 8) < 8) {
      fail(`road ${i} on the ground of ${s.kind} ${s.a}-${s.b}`);
      break;
    }
  }
  // The road is one line, never steep.
  let steep = [0, 0];
  for (let i = 1; i < t.finishIndex; i++) {
    const d = Math.hypot(t.xs[i] - t.xs[i - 1], t.zs[i] - t.zs[i - 1]);
    if (d > 1.6) fail(`gap of ${d.toFixed(1)} m at ${i}`);
    const g = Math.abs(t.ys[i] - t.ys[i - 1]);
    if (!t.works.of(i) && g > steep[0]) steep = [g, i];
    if (g > 0.6 && !t.works.of(i)) fail(`step of ${g.toFixed(2)} m at ${i}`);
    if (Number.isNaN(t.ys[i])) { fail(`no height at ${i}`); break; }
  }
  if (steep[0] > 0.16) console.log(`  steepest ${steep[0].toFixed(2)} at ${steep[1]}, ${Math.min(...t.works.all.map((w: Any) => Math.min(Math.abs(w.s.a - steep[1]), Math.abs(w.s.b - steep[1]))))} m from a works`);
  for (let i = 0; i < t.length; i++) if (!(t.walls.left[i] > 0 && t.walls.right[i] > 0)) { fail(`no sides at ${i}`); break; }
  // The wheels meet the road's own height.
  let off = 0;
  let where = 0;
  for (let i = 30; i < t.finishIndex; i += 2) {
    t.level = t.ys[i];
    const d = Math.abs(t.heightAt(t.xs[i], t.zs[i]) - t.ys[i]);
    if (d > 0.7 && t.works.all.some((w: Any) => Math.abs(i - w.s.a) > 6000 && fromSite(w.s, t.xs[i], t.zs[i], 400) < 400)) continue;
    if (d > off && Math.abs(t.gridNearest(t.xs[i], t.zs[i]) - i) < 5000 && !t.works.all.some((w: Any) => w.s.jumps.some((j: number) => i > j - 4 && i < j + 14))) [off, where] = [d, i];
  }
  t.level = NaN;
  if (off > 1) fail(`the ground is ${off.toFixed(2)} m off the road at ${where} (${t.works.of(where)?.kind ?? 'open road'}; fords ${t.fords.map((f: Any) => f.i)}, tunnels ${t.tunnels.map((f: Any) => f.a)}, bends ${t.switchbacks.map((f: Any) => f.a)}, yards ${t.yards.dykes.concat(t.yards.raised).map((f: Any) => f.a)}, works ${t.works.all.map((w: Any) => `${w.s.a}-${w.s.b}`)})`);
  if (arg('twin', '1') === '1') {
    const u = make(seed * 7919);
    let worst = 0;
    const slow: number[] = [];
    u.advance(0, 900, performance.now() + 1e9);
    for (let p = 0; p < u.finishIndex; p += 0.7) {
      u.focus = Math.floor(p);
      const a = performance.now();
      u.advance(p, 900, a + 2.5);
      const d = performance.now() - a;
      if (d > worst) worst = d;
      if (d > 8) slow.push(Math.round(d));
    }
    while (!u.advance(u.finishIndex, 6000, performance.now() + 1e9));
    const n = Math.min(t.length, u.length);
    let first = -1;
    for (let i = 0; i < n && first < 0; i++) if (t.xs[i] !== u.xs[i] || t.zs[i] !== u.zs[i] || Math.abs(t.ys[i] - u.ys[i]) > 1e-9) first = i;
    if (first >= 0 || t.length !== u.length) fail(`driven bit by bit it is another road from ${first} on (${t.length} and ${u.length} m)`);
    console.log(`  bit by bit: longest step ${worst.toFixed(1)} ms, over 8 ms: ${slow.sort((a, b) => b - a).slice(0, 12).join(' ') || 'none'} (${slow.length})`);
  }
}
console.log(`\n${totals.n} works in ${totals.km.toFixed(0)} km, ${Math.round((totals.works / totals.km) * 100)} % of it, ${totals.missed} places without. ${[...kinds].map(([k, n]) => `${k} ${n}`).join(', ')}`);
console.log(bad ? `${bad} FAILED` : 'all fine');
Deno.exit(bad ? 1 : 0);
