// Does an endless road run over its own older line, and how far apart in height are the two there?
// (Older than 8 km does not count: that road is gone when the car comes back.)
//   deno run -A --unstable-sloppy-imports scripts/endless-cross.ts [land=ironworks] [seeds=6] [from=1] [km=16] [twist=0] [biome=0]
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import { biomeById } from '../src/tracks.ts';
import { EndlessTrack } from '../src/endless.ts';
// deno-lint-ignore no-explicit-any
type Any = any;
const arg = (k: string, d: string) => Deno.args.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1) ?? d;
const [land, km] = [arg('land', 'ironworks'), Number(arg('km', '16'))];
let [bad, runs] = [0, 0];
for (let s = Number(arg('from', '1')); s < Number(arg('from', '1')) + Number(arg('seeds', '6')); s++) {
  const t: Any = new EndlessTrack({ biome: applySeason(biomeById(land), 'summer'), seed: s * 7919, time: 'noon', weather: 'clear', lengthKm: km, sectorKm: 2, changing: false, biomeKm: Number(arg('biome', '0')), weatherRate: 1, levels: { twist: Number(arg('twist', '0')), hills: 0, hairpins: 'mixed' }, era: ERA } as Any);
  const t0 = performance.now();
  while (!t.advance(t.finishIndex, 6000, performance.now() + 1e6)) if (performance.now() - t0 > 90000) break;
  runs++;
  const cells = new Map<string, number[]>();
  const found: string[] = [];
  let last = -1e9;
  for (let i = 0; i < t.finishIndex; i++) {
    const [cx, cz] = [Math.floor(t.xs[i] / 12), Math.floor(t.zs[i] / 12)];
    let best = -1;
    let bd = 10;
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const k of cells.get(`${cx + a},${cz + c}`) ?? []) {
      const d = Math.hypot(t.xs[k] - t.xs[i], t.zs[k] - t.zs[i]);
      if (k < i - 45 && k > i - 8000 && d < bd) [best, bd] = [k, d];
    }
    const key = `${cx},${cz}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(i);
    // (The decks and lanes of works may lie over one another.)
    if (best < 0 || (t.works?.of(i) && t.works.of(i) === t.works.of(best))) continue;
    if (i > last + 60) found.push(`${i} over ${best} (${(t.ys[i] - t.ys[best]).toFixed(1)} m)`);
    last = i;
  }
  bad += found.length;
  if (found.length) console.log(`${land} ${s}: ${found.join(', ')}`);
}
console.log(`${land}: ${bad} crossings in ${runs} runs of ${km} km`);
