// How long the houses of each 250 m stretch of an endless road take to build, in all and in their longest step
// (setpieces.ts spreads the steps over frames), and a checksum of what was built.
//   deno run -A --unstable-sloppy-imports scripts/street-cost.ts <land> <seed> <from m> <to m> [season]
import './headless-dom.ts';
import { EndlessTrack } from '../src/endless.ts';
import { ERA } from '../src/biomes.ts';
import { biomeById } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { Nippon } from '../src/nippon.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const [land, sd, a, b, season = 'autumn'] = Deno.args;
const seed = Number(sd);
const biome = applySeason(biomeById(land), season as Any);
const all: number[][] = [];
const steps: number[] = [];
let sum = 0;
for (let run = 0; run < 3; run++) {
  const t: Any = new EndlessTrack({ biome, seed, time: 'noon', weather: 'clear', lengthKm: 16, sectorKm: 2, changing: false, biomeKm: 20, weatherRate: 1, levels: { twist: 2, hills: 2 + (seed % 3), hairpins: 'mixed' }, era: ERA } as Any);
  t.advance(Number(b) + 1600, 1500, performance.now() + 1e9);
  const n: Any = new Nippon(t, biome, seed);
  const ms: number[] = [];
  for (let k = Math.floor(Number(a) / 250); k * 250 < Number(b); k++) {
    const t0 = performance.now();
    let made = n.make(k);
    if (made?.next) {
      for (;;) {
        const t1 = performance.now();
        const r = made.next();
        steps.push(performance.now() - t1);
        if (r.done) {
          made = r.value;
          break;
        }
      }
    }
    ms.push(performance.now() - t0);
    if (run === 0) made?.group.traverse((o: Any) => {
      for (const at of [...Object.values(o.geometry?.attributes ?? {}), o.instanceMatrix].filter(Boolean) as Any[]) for (let q = 0; q < at.array.length; q++) sum = (Math.imul(sum, 31) + Math.round(at.array[q] * 1000)) | 0;
    });
  }
  all.push(ms);
}
console.log(`${land} ${seed} ${season}: ms per stretch (best of 3): ${all[0].map((_, k) => Math.min(...all.map((m) => m[k])).toFixed(0)).join(' ')}   worst first time ${Math.max(...all[0]).toFixed(0)}, longest step ${steps.length ? steps.sort((x, y) => y - x).slice(0, 6).map((x) => x.toFixed(0)).join(' ') : '-'}   sum ${sum}`);
Deno.exit(0);
