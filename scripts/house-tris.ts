// How many triangles the houses of a stage's old quarters take, front row and behind, by surface.
// deno run -A --unstable-sloppy-imports scripts/house-tris.ts [ids...]
import { SURF } from '../src/atlas.ts';
import { drawOld } from '../src/nipponOldMesh.ts';
import { isOld } from '../src/nipponOld.ts';
import { applySeason } from '../src/seasons.ts';
import { settings } from '../src/settings.ts';
import { Stage } from '../src/stage.ts';
import { GB } from '../src/structures.ts';
import { layoutPlot } from '../src/townKit.ts';
import { biomeById, specById, withLevels } from '../src/tracks.ts';

settings.graphics = 'high';
const name = Object.fromEntries(Object.entries(SURF).map(([k, v]) => [v, k]));
for (const id of Deno.args.length ? Deno.args : ['sakura-yukiakari', 'touge-kohaku', 'sakura-oldtown']) {
  const spec = withLevels(specById(id));
  const b = applySeason(biomeById(spec.biome), spec.season);
  const st = new Stage(b, spec);
  for (const back of [false, true]) {
    const n: Record<string, number> = {};
    let houses = 0;
    let sum = 0;
    for (const p of st.fabric!.plots) {
      if (!isOld(p.district) || (p.row > 0) !== back) continue;
      for (const q of layoutPlot(p, 'japan').buildings) {
        const gb = new GB();
        const win = new GB();
        // deno-lint-ignore no-explicit-any
        const k = { gb, win, metal: gb, b, night: false, fam: 'japan', road: st, ground: () => 0 } as any;
        if (!drawOld(k, p, q, !back)) continue;
        houses++;
        for (let i = 0; i < gb.cell.length; i += 3) n[name[gb.cell[i] % 16]] = (n[name[gb.cell[i] % 16]] ?? 0) + 1;
        n.windows = (n.windows ?? 0) + win.cell.length / 3;
        sum += (gb.cell.length + win.cell.length) / 3;
      }
    }
    console.log(id, back ? 'behind' : 'front ', `${houses} houses, ${Math.round(sum / Math.max(1, houses))} each:`, Object.entries(n).sort((x, y) => y[1] - x[1]).map(([s, c]) => `${s} ${Math.round(c / houses)}`).join(', '));
  }
}
