// Checks the era rules with two made-up newer landscapes: each takes only its
// share of seeds, every other seed keeps its stage, and a later era never
// takes a seed back from an earlier one. Prints bad: 0 and moved: 0 when sound.
//   deno run -A --unstable-sloppy-imports scripts/era-check.ts
import { BIOMES } from '../src/biomes.ts';

const top = Math.max(0, ...BIOMES.map((b) => b.era ?? 0));
BIOMES.push({ ...BIOMES[0], id: 'test-a', name: 'Test A', era: top + 1, neighbours: ['alpine', 'moor'] });
BIOMES.push({ ...BIOMES[1], id: 'test-b', name: 'Test B', era: top + 2, weight: 2 });
const { specFromSeed } = await import('../src/tracks.ts');
const { buildSpec, trimBuild } = await import('../src/builder.ts');
const { neighboursOf } = await import('../src/endless.ts');

const e1 = top + 1;
const e2 = top + 2;
const entrants = (era: number) => 12 + BIOMES.filter((b) => b.era && b.era <= era).reduce((a, b) => a + (b.weight ?? 1), 0);
let takenA = 0;
let takenB = 0;
let moved = 0;
let bad = 0;
const N = 50000;
for (let k = 0; k < N; k++) {
  const seed = k * 7919 + 3;
  const s0 = JSON.stringify(specFromSeed(seed, {}, top));
  const s1 = specFromSeed(seed, {}, e1);
  const s2 = specFromSeed(seed, {}, e2);
  if (s1.biome === 'test-a') takenA++;
  else if (JSON.stringify(s1) !== s0) bad++;
  if (s2.biome === 'test-b') takenB++;
  else if (JSON.stringify(s2) !== JSON.stringify(s1)) moved++;
  // The era is only kept in a stage's code when it changes the stage (from the original landscapes').
  const original = specFromSeed(seed, {}, 0).biome;
  if ((s1.biome !== original) !== (trimBuild(seed, { E: e1 }).E === e1)) bad++;
}
console.log({ shareA: takenA / N, expectA: 1 / entrants(e1), shareB: takenB / N, expectB: 2 / entrants(e2), bad, moved });
console.log('alpine borders, before and after A:', neighboursOf('alpine', top), neighboursOf('alpine', e1));
const seed = Array.from({ length: 500 }, (_, i) => i).find((s) => specFromSeed(s, {}, e1).biome === 'test-a')!;
console.log('a seed A takes:', buildSpec(seed, { E: e1 }).id);
