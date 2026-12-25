// How many works a stage has, how long they are, how much of it they take and how long it takes to build,
// for stages of set lengths in both landscapes.
//   deno run -A --unstable-sloppy-imports scripts/works-length.ts [land=ironworks|docks] [seeds=8] [from=0] [length=3500,5000,7000] [v]
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const V = Deno.args.includes('v');
const [from, seeds] = [Number(text('from', '0')), Number(text('seeds', '8'))];
const mid = (l: number[], q = 0.5) => l.slice().sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))] ?? 0;
for (const land of text('land', 'ironworks,docks').split(',')) {
  const kinds: Record<string, number[]> = {};
  const all: number[] = [];
  for (const length of text('length', '3500,5000,7000').split(',').map(Number)) {
    const count: number[] = [], planned: number[] = [], len: number[] = [], share: number[] = [], gap: number[] = [], ms: number[] = [], over: number[] = [];
    for (let q = from; q < from + seeds; q++) {
      const seed = 1000 + q * 7919;
      const base = specFromSeed(seed, { biome: land });
      const spec = withLevels({ ...base, length });
      const t = performance.now();
      const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
      ms.push(performance.now() - t);
      const plan = (st as unknown as { schedule: { sites: { kind: string; o: { len: number } }[] } }).schedule.sites;
      const n = st.finishIndex - st.startIndex;
      planned.push(plan.length);
      count.push(st.sites.length);
      share.push(st.sites.reduce((a, s) => a + s.b - s.a, 0) / n);
      over.push(n - length);
      st.sites.forEach((s, i) => {
        len.push(s.b - s.a);
        all.push(s.b - s.a);
        (kinds[s.kind] ??= []).push(s.b - s.a);
        if (i) gap.push(s.a - st.sites[i - 1].b);
      });
      if (V) console.log(`   ${seed} ${n} m ${(share[share.length - 1] * 100).toFixed(0)} % ${ms[ms.length - 1].toFixed(0)} ms | planned ${plan.map((p) => `${p.kind} ${p.o.len}`).join(', ')} | laid ${st.sites.map((s) => `${s.kind} ${s.b - s.a}`).join(', ')}`);
    }
    const f = (x: number) => x.toFixed(0);
    const by = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((c) => count.filter((k) => k === c).length);
    console.log(`${land} ${length} m: works ${(count.reduce((a, c) => a + c, 0) / seeds).toFixed(1)} a stage (planned ${(planned.reduce((a, c) => a + c, 0) / seeds).toFixed(1)}; stages with 0-8: ${by.join(' ')}), length ${f(mid(len, 0))} / ${f(mid(len, 0.25))} / ${f(mid(len))} / ${f(mid(len, 0.75))} / ${f(mid(len, 1))}, share ${f(mid(share, 0) * 100)}-${f(mid(share, 1) * 100)} % middle ${f(mid(share) * 100)}, road between ${f(mid(gap))} (${f(mid(gap, 0))}-${f(mid(gap, 1))}), longer than asked ${f(mid(over))} most ${f(mid(over, 1))}, built in ${f(mid(ms))} ms, most ${f(mid(ms, 1))}`);
  }
  console.log(`${land}: ${all.filter((l) => l < 800).length} of ${all.length} under 800 m, ${all.filter((l) => l >= 1500).length} of 1500 m or more; ${Object.entries(kinds).map(([k, v]) => `${k} ${v.length} × ${mid(v)}`).join(', ')}`);
}
