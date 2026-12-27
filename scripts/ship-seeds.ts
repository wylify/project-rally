// Random Docklands stages with a ferry port: which ship each has, how long the way aboard is, its jumps.
// Whole stages are built, about 1 s each: several shares (`from`) can run side by side.
//   deno run -A --unstable-sloppy-imports scripts/ship-seeds.ts [n=100] [from=1] [step=1]
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

const num = (k: string, d: number) => Number(Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d);
const count: Record<string, number[]> = {};
const took: number[] = [];
for (let q = 0; q < num('n', 100); q++) {
  const seed = num('from', 1) + q * num('step', 1);
  const spec = withLevels(specFromSeed(seed, { biome: 'docks' }));
  const t = performance.now();
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  took.push(performance.now() - t);
  const s = st.sites.find((o) => o.kind === 'ship');
  if (!s) continue;
  const has = (k: string) => s.goods!.some((g) => g.k === k);
  const b = s.buildings.find((o) => o.type === 'ferry');
  const kind = has('wreckstern') ? 'old freighter' : has('coaming') ? 'cargo ship, deep holds' : has('holddeck') ? 'cargo ship, hold and deck' : has('shipwind') ? `ferry with a spiral, ${b!.floors!.length} levels` : b && b.floors!.length > 1 ? `ferry, ${b.floors!.length} levels` : 'small ferry';
  const jumps = s.notes.filter((o) => o.kind === 'jump').map((o) => o.extra);
  (count[kind] ??= []).push(seed);
  console.log(`${seed}: ${kind}, ${s.b - s.a} m, from ${s.a} m${jumps.length ? `; ${jumps.join(' / ')}` : ''}`);
}
took.sort((a, b) => a - b);
console.log(Object.entries(count).map(([k, l]) => `${k}: ${l.length} (${l.join(', ')})`).join('\n'));
console.log(`build: middle ${took[took.length >> 1].toFixed(0)} ms, slowest ${took.slice(-5).map((v) => v.toFixed(0)).join(', ')} ms`);
