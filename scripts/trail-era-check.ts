// Checks the trail era rules with two made-up newer trail landscapes: each
// takes only its share of seeds, every other seed keeps its landscape, and a
// later era never takes a seed back from an earlier one. Prints bad: 0 and
// moved: 0 when sound.
//   deno run -A --unstable-sloppy-imports scripts/trail-era-check.ts
import { TRAIL_BIOMES, trailBiomeForSeed } from '../src/trail/biomes.ts';
import type { TrailBiome } from '../src/trail/types.ts';

const N = 20000;
const seeds = Array.from({ length: N }, (_, k) => (k * 2654435761) >>> 0);
const base = seeds.map((s) => trailBiomeForSeed(s, 0).id);

const shares = (ids: string[]) => {
  const c: Record<string, number> = {};
  for (const id of ids) c[id] = (c[id] ?? 0) + 1;
  return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, `${((v / N) * 100).toFixed(1)}%`]));
};
console.log('era 0 shares', shares(base));

const fake = (id: string, era: number): TrailBiome => ({ ...TRAIL_BIOMES[0], id, name: id.toUpperCase(), era });
TRAIL_BIOMES.push(fake('test-a', 1));
const era1 = seeds.map((s) => trailBiomeForSeed(s, 1).id);
const era0Again = seeds.map((s) => trailBiomeForSeed(s, 0).id);
TRAIL_BIOMES.push(fake('test-b', 2));
const era2 = seeds.map((s) => trailBiomeForSeed(s, 2).id);
const era1Again = seeds.map((s) => trailBiomeForSeed(s, 1).id);

let bad = 0;
let moved = 0;
for (let k = 0; k < N; k++) {
  // Older eras never change when a landscape is added.
  if (era0Again[k] !== base[k] || era1Again[k] !== era1[k]) moved++;
  // A newer era only hands a seed to its own new landscape.
  if (era1[k] !== base[k] && era1[k] !== 'test-a') bad++;
  if (era2[k] !== era1[k] && era2[k] !== 'test-b') bad++;
}
console.log('era 1 shares', shares(era1));
console.log('era 2 shares', shares(era2));
console.log({ bad, moved });
