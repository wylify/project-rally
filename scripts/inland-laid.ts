// How well the works planned for a stage find room on it: planned against laid,
// by kind, over many seeds. (Laid as another kind or shorter: no room for the first.)
//   deno run -A --unstable-sloppy-imports scripts/inland-laid.ts [seeds=8] [from=0] [land=ironworks]
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

const num = (k: string, d: number) => Number(Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d);
const land = Deno.args.find((a) => a.startsWith('land='))?.slice(5) ?? 'ironworks';
const kinds: Record<string, [number, number, number]> = {};
for (let q = num('from', 0); q < num('from', 0) + num('seeds', 8); q++) {
  const seed = 1000 + q * 7919;
  const spec = withLevels(specFromSeed(seed, { biome: land }));
  const t = performance.now();
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  const ms = performance.now() - t;
  const plan = (st as unknown as { schedule: { sites: { kind: string; o: { len: number } }[] } }).schedule.sites;
  const sum = st.sites.reduce((a, s) => a + s.b - s.a, 0);
  for (const p of plan) (kinds[p.kind] ??= [0, 0, 0])[0]++;
  for (const s of st.sites) (kinds[s.kind] ??= [0, 0, 0])[1]++;
  for (const s of st.sites) kinds[s.kind][2] += s.b - s.a;
  console.log(`${seed} ${spec.length} m ${(sum / (st.finishIndex - st.startIndex) * 100).toFixed(0)} % ${ms.toFixed(0)} ms | planned ${plan.map((p) => `${p.kind} ${p.o.len}`).join(', ')} | laid ${st.sites.map((s) => `${s.kind} ${s.b - s.a}`).join(', ')}`);
}
console.log(Object.entries(kinds).map(([k, v]) => `${k} ${v[0]} planned ${v[1]} laid ${(v[2] / Math.max(1, v[1])).toFixed(0)} m`).join('; '));
