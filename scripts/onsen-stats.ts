// Old quarters (onsen streets, old towns, festival streets): how closed the rows are. deno run -A --unstable-sloppy-imports scripts/onsen-stats.ts [--list] [ids...]
// Per side of every stretch of an old quarter: the length, the share of it with a building's front, a filler, or nothing.
import { Stage } from '../src/stage.ts';
import { specById, biomeById, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { isOld } from '../src/nipponOld.ts';
import { layoutPlot } from '../src/townKit.ts';

const list = Deno.args.includes('--list');
const ids = Deno.args.filter((a) => !a.startsWith('--'));
for (const id of ids.length ? ids : ['sakura-oldtown', 'sakura-hanami', 'touge-momiji', 'seed:167+B19S2E2', 'seed:14', 'seed:13', 'seed:56', 'seed:28']) {
  const spec = withLevels(specById(id));
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  const fab = st.fabric!;
  const ds = (st.fullness?.districts ?? []).filter((d) => isOld(d.kind));
  for (const d of ds)
    for (const side of [-1, 1]) {
      const ps = fab.plots.filter((p) => p.row === 0 && p.side === side && p.i >= d.from && p.i < d.to).sort((a, b) => a.i - b.i);
      let front = 0;
      let last = d.from;
      let gaps = '';
      for (const p of ps) {
        const lay = layoutPlot(p, 'japan');
        const w = lay.buildings.filter((b) => b.lz + b.d / 2 > p.d / 2 - 4).reduce((a, b) => a + b.w, 0);
        front += w;
        const g = p.i - p.w / 2 - last;
        if (g > 1.5) gaps += ` ${g.toFixed(0)}@${Math.round(last)}`;
        last = Math.max(last, p.i + p.w / 2);
        if (list) console.log(`  i ${p.i} ${p.kind} w ${p.w.toFixed(1)} d ${p.d.toFixed(1)} face ${(p.face ?? 0).toFixed(1)} drop ${p.drop.toFixed(1)} front ${w.toFixed(1)}`);
      }
      const len = d.to - d.from;
      console.log(`${d.kind} ${id} ${d.from}-${d.to} side ${side}: ${ps.length} plots, plots ${((100 * ps.reduce((a, p) => a + p.w, 0)) / len).toFixed(0)}%, fronts ${((100 * front) / len).toFixed(0)}%  gaps${gaps}`);
    }
}
