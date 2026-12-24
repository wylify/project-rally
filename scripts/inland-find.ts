// Which works lie on which Rust Yards stages, space by space: to find a kind to look at.
//   deno run -A --unstable-sloppy-imports scripts/inland-find.ts [from=0] [seeds=14] [land=ironworks]
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const from = Number(text('from', '0'));
for (let q = from; q < from + Number(text('seeds', '14')); q++) {
  const spec = withLevels(specFromSeed(1000 + q * 7919, { biome: text('land', 'ironworks') }));
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  console.log(1000 + q * 7919, spec.season, st.finishIndex - st.startIndex, 'm |', st.sites.map((s) => `${s.kind} ${s.b - s.a} (${s.variant.split(': ').slice(1).join(' ').replace(/pit\(.*?\)/, 'pit')})`).join(' | '));
}
