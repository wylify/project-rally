// Builds stages and endless runs in each era-2 landscape (docs/new-biomes-plan.md)
// and prints what came out: pace shape, length, season, how full the road is and
// its districts. Fails loudly if any of them doesn't build.
//   deno run -A --unstable-sloppy-imports scripts/era2-check.ts [seeds per landscape]
import { Stage } from '../src/stage.ts';
import { specFromSeed, withLevels, biomeById } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { EndlessTrack } from '../src/endless.ts';
import { BIOMES, ERA, newerBiome } from '../src/biomes.ts';
import { CORE } from '../src/districts.ts';

const n = Number(Deno.args[0] ?? 6);
const era2 = BIOMES.filter((b) => b.era === 2);
let fails = 0;

for (const b of era2) {
  console.log(`\n== ${b.id} (${b.name})`);
  for (let k = 0; k < n; k++) {
    const seed = 100 + k * 7919;
    try {
      const spec = withLevels(specFromSeed(seed, { biome: b.id }, ERA));
      const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
      const f = st.fullness!;
      let full = 0;
      let core = 0;
      for (const d of f.density) {
        full += d;
        if (d >= CORE) core++;
      }
      const km = ((st.finishIndex - st.startIndex) / 1000).toFixed(2);
      console.log(
        `${spec.id.padEnd(12)} ${spec.season.padEnd(6)} ${f.shape.padEnd(9)} ${km} km  mean ${(full / f.density.length).toFixed(2)}  core ${((core / f.density.length) * 100).toFixed(0).padStart(3)}%  ${f.districts.map((d) => `${d.kind}:${d.to - d.from}`).join(' ')}`,
      );
    } catch (e) {
      fails++;
      console.log(`seed ${seed}: FAILED`, e);
    }
  }
  try {
    const t = new EndlessTrack({ biome: applySeason(b, b.blossom ? 'spring' : 'summer'), seed: 4321, time: 'noon', weather: 'clear', lengthKm: 10, sectorKm: 2, changing: false, biomeKm: 3, weatherRate: 1, levels: { twist: 2, hills: 2, hairpins: 'mixed' }, era: ERA } as never);
    for (let i = 0; i < 600 && !t.complete; i++) t.advance(t.length, 6000, performance.now() + 1e6);
    const seen = new Set<string>();
    const shapes: string[] = [];
    for (let i = t.startIndex; i < t.length; i += 500) {
      seen.add(t.biomeAt(i).id);
      const f = t.fullnessAt(i);
      if (f && shapes[shapes.length - 1] !== `${f.from}:${f.shape}`) shapes.push(`${f.from}:${f.shape}`);
    }
    console.log(`endless 10 km: ${(t.length / 1000).toFixed(1)} km, lands ${[...seen].join(' > ')}, blocks ${shapes.join(' ')}`);
  } catch (e) {
    fails++;
    console.log('endless: FAILED', e);
  }
}

// How often new seeds roll each era-2 landscape.
const N = 20000;
const count: Record<string, number> = {};
for (let k = 0; k < N; k++) {
  const b = newerBiome(k * 7919 + 3, ERA);
  if (b?.era === 2) count[b.id] = (count[b.id] ?? 0) + 1;
}
console.log('\nshare of new seeds:', Object.fromEntries(Object.entries(count).map(([id, c]) => [id, (c / N).toFixed(3)])));
console.log(`fails: ${fails}`);
if (fails) Deno.exit(1);
