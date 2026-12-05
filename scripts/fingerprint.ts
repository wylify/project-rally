// Fingerprints of built roads: run before and after a generator change to see
// whether any rated stage or endless road came out different.
//   deno run -A --unstable-sloppy-imports scripts/fingerprint.ts [count] > out.txt
import { Stage } from '../src/stage.ts';
import { TRACKS, specFromSeed, withLevels, biomeById } from '../src/tracks.ts';
import { buildSpec, randomBuild } from '../src/builder.ts';
import { applySeason } from '../src/seasons.ts';
import { EndlessTrack } from '../src/endless.ts';
import { BIOMES } from '../src/biomes.ts';

const count = Number(Deno.args[0] ?? 60);
function hash(nums: Iterable<number>): string {
  let h = 2166136261 >>> 0;
  for (const v of nums) {
    const r = Math.round(v * 1000);
    h = Math.imul(h ^ (r & 0xffff), 16777619) >>> 0;
    h = Math.imul(h ^ (r >>> 16), 16777619) >>> 0;
  }
  return h.toString(16);
}
function* probe(t: { heightAt(x: number, z: number): number }, xs: number[], zs: number[]) {
  for (let i = 0; i < xs.length; i += 37) for (const d of [-30, -6, 0, 6, 30]) yield t.heightAt(xs[i] + d, zs[i] - d);
}
const specs = [
  ...TRACKS.map((s) => withLevels(s)),
  ...Array.from({ length: count }, (_, k) => withLevels(specFromSeed(1000 + k * 7919))),
  ...Array.from({ length: Math.ceil(count / 3) }, (_, k) => withLevels(buildSpec(500 + k * 104729, { G: 1, ...randomBuild(k * 31 + 7) }))),
  withLevels(specFromSeed(4242), { twist: 5, hills: 5, hairpins: 'tight' }),
  withLevels(specFromSeed(777), { twist: 1, hills: 1, hairpins: 'open' }),
];
for (const spec of specs) {
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  const a = st as unknown as { xs: number[]; zs: number[]; ys: number[] };
  console.log(spec.id, a.xs.length, hash(a.xs), hash(a.zs), hash(a.ys), hash(st.notes.map((n) => n.index * 10 + (typeof n.severity === 'number' ? n.severity : 0))), hash(probe(st, a.xs, a.zs)));
}
for (let k = 0; k < Math.ceil(count / 4); k++) {
  const base = BIOMES[k % BIOMES.length];
  const t = new EndlessTrack({ biome: applySeason(base, base.season ?? 'summer'), seed: 9000 + k * 7577, time: 'morning', weather: 'clear', lengthKm: 4, sectorKm: 2, changing: true, biomeKm: k % 3 ? 0 : 2, weatherRate: 1, levels: { twist: k % 6, hills: (k * 2) % 6, hairpins: 'mixed' } } as never);
  for (let i = 0; i < 400 && !t.complete; i++) t.advance(t.length, 6000, performance.now() + 1e6);
  const a = t as unknown as { xs: number[]; zs: number[]; ys: number[] };
  console.log('endless', k, a.xs.length, hash(a.xs), hash(a.zs), hash(a.ys), hash(probe(t, a.xs, a.zs)));
}
