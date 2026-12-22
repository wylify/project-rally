// The drawn ground beside stone streets over many random roads: ground over paving, and uncovered dips.
//   deno run -A --unstable-sloppy-imports scripts/stone-ground.ts stage|endless <first seed> <last seed>   (split over processes)
import { Stage } from '../src/stage.ts';
import { specById, biomeById, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import type { Season } from '../src/biomes.ts';
import { ERA } from '../src/biomes.ts';
import { EndlessTrack } from '../src/endless.ts';
import { builtOver, groundFaults, type Road_ } from './_ground.ts';

const [mode, lo, hi] = [Deno.args[0], Number(Deno.args[1]), Number(Deno.args[2])];
const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
const sum = { stone: 0, slivers: 0, dips: 0 };
const tell = (id: string, r: ReturnType<typeof groundFaults>) => {
  sum.stone += r.stone;
  sum.slivers += r.slivers.length;
  sum.dips += r.pits.length;
  if (r.slivers.length + r.pits.length) console.log(`${id}: ${r.stone} m\n   ${[...r.slivers.slice(0, 40), ...r.pits.slice(0, 40)].join('\n   ')}`);
};
for (let s = lo; s <= hi; s++) {
  const land = s % 2 ? 'sakura' : 'touge';
  if (mode === 'stage') {
    // Onsen valleys as the builder makes them, both lands by turns.
    const id = `seed:${s}+B${s % 2 ? 19 : 18}H1`;
    const sp = withLevels(specById(id));
    const st = new Stage(applySeason(biomeById(sp.biome), sp.season), sp);
    tell(id, groundFaults(st, builtOver(st, st.biome, sp.seed, st.startIndex, st.finishIndex), 0, st.length));
  } else {
    const t: Road_ = new EndlessTrack({ biome: applySeason(biomeById(land), SEASONS[(s >> 1) % 4]), seed: s, time: 'noon', weather: 'clear', lengthKm: 16, sectorKm: 2, changing: false, biomeKm: 20, weatherRate: 1, levels: { twist: 2, hills: 2 + (s % 3), hairpins: 'mixed' }, era: ERA } as never);
    for (let i = 0; i < 2000 && !(t.complete && t.placedTo >= t.final - 2); i++) t.advance(t.length, 6000, performance.now() + 1e6);
    tell(`endless ${land} ${s}`, groundFaults(t, builtOver(t, t.biome, s, 0, t.length), 0, t.length));
  }
}
console.log(`SUM ${JSON.stringify(sum)}`);
