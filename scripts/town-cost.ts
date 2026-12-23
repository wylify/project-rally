// How long the industrial towns of a stage take to build, step by step (setpieces.ts spreads the steps over frames, so
// the longest one is what a frame may wait for), and a checksum of what was built.
//   deno run -A --unstable-sloppy-imports scripts/town-cost.ts [seeds a land, default 3] [first seed, default 1000] [track id]
import './headless-dom.ts';
import { Stage } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import { Industry } from '../src/industry.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const [n = '3', first = '1000', only] = Deno.args;
const specs: Any[] = only ? [[...TRACKS, ...TRIAL_TRACKS].find((t) => t.id === only)] : ['ironworks', 'docks'].flatMap((biome) => Array.from({ length: Number(n) }, (_, k) => specFromSeed(Number(first) + k * 7919, { biome } as Any, ERA)));
const longest: [number, string][] = [];
let sum = 0;
for (const s of specs) {
  const spec = withLevels(s);
  const biome = applySeason(biomeById(spec.biome), spec.season);
  const st: Any = new Stage(biome, spec);
  const best = new Map<string, number>();
  let total = Infinity;
  for (let run = 0; run < 3; run++) {
    const m: Any = new Industry(st, biome, spec.seed);
    let all = 0;
    for (let k = Math.floor((st.startIndex - 60) / 250); k * 250 < st.finishIndex + 60; k++) {
      const it = m.make(Math.max(0, k));
      for (let j = 0; ; j++) {
        const t = performance.now();
        const r = it.next();
        const ms = performance.now() - t;
        all += ms;
        const key = `${spec.biome} ${spec.id} stretch ${k} step ${j}${r.done ? ' (last)' : ''}`;
        best.set(key, Math.min(best.get(key) ?? Infinity, ms));
        if (!r.done) continue;
        if (run === 0) r.value?.group.traverse((o: Any) => { for (const [, at] of Object.entries(o.geometry?.attributes ?? {}).sort()) for (const x of (at as Any).array) sum = (Math.imul(sum, 31) + Math.round(x * 100)) | 0; });
        break;
      }
    }
    total = Math.min(total, all);
  }
  longest.push(...[...best].map(([k, v]): [number, string] => [v, k]));
  const l = [...best.values()].sort((a, b) => b - a);
  console.log(`${spec.biome} ${spec.id}: ${total.toFixed(0)} ms in ${l.length} steps, longest ${l[0].toFixed(1)}, over 5 ms: ${l.filter((v) => v > 5).length}`);
}
longest.sort((a, b) => b[0] - a[0]);
console.log(longest.slice(0, 16).map(([v, k]) => `${v.toFixed(1)}  ${k}`).join('\n'));
console.log('checksum', sum);
