// Seeds for the ready-made ferry stage: the same stage with other seeds, those with a large ferry on it.
//   deno run -A --unstable-sloppy-imports scripts/ferry-pick.ts [n=100] [from=1]
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { ERA } from '../src/biomes.ts';
import { TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
const num = (k: string, d: number) => Number(Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d);
const id = Deno.args.find((a) => a.startsWith('stage='))?.slice(6) ?? 'docks-ferry';
for (let seed = num('from', 1); seed < num('from', 1) + num('n', 100); seed++) {
  // (As scripts/era2-fixed.ts makes its line: all but length, share and kinds of works comes from the seed.)
  const { biome, season, length, sites, works } = TRACKS.find((q) => q.id === id)!;
  const own = specFromSeed(seed, { biome, season }, ERA);
  const t = withLevels({ ...own, length, sites, works, season, climb: Math.round((own.climb * length) / own.length) });
  const st = new Stage(applySeason(biomeById(t.biome), t.season), t);
  const s = st.sites.find((o) => o.kind === 'ship');
  const b = s?.buildings.find((o) => o.type === 'ferry');
  const has = (k: string) => s!.goods!.some((g) => g.k === k);
  const jumps = s?.notes.filter((o) => o.kind === 'jump').map((o) => o.extra!.replace(', KEEP STRAIGHT', '')) ?? [];
  if (id === 'docks-ferry' && (!s || !b || (b.floors?.length ?? 0) < 2 || has('holddeck') || has('coaming') || has('wreckstern') || !jumps.some((j) => /LARGE|WATER/.test(j)))) continue;
  console.log(`${seed}: ${st.finishIndex - st.startIndex} m, ${st.sites.map((o) => `${o.kind} ${o.a}-${o.b}`).join(', ')}${s ? `; ${b!.floors!.length} levels${has('shipwind') ? ', spiral' : ''}` : ''}; ${jumps.join(' / ')}`);
}
