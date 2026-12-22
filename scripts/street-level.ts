// Old quarters: how level, wide and smooth the stone street is, on the road itself (0.3 m inside its edges).
//   deno run -A --unstable-sloppy-imports scripts/street-level.ts [stage id or seed:N+B19 ...]   (no ids: every fixed Japan stage)
import { Stage } from '../src/stage.ts';
import { specById, biomeById, withLevels, TRACKS } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { streetFaults } from './_street.ts';
import { isOld } from '../src/nipponOld.ts';
const ids = Deno.args.length ? Deno.args : TRACKS.filter((t) => biomeById(t.biome).family === 'japan').map((t) => t.id);
for (const id of ids) {
  const spec = withLevels(specById(id));
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  for (const d of (st.fullness?.districts ?? []).filter((d) => isOld(d.kind))) {
    const r = streetFaults(st as never, d.from, d.to);
    if (r.n) console.log(`${id} ${d.kind} ${d.from}-${d.to} | ${r.line} | faults ${JSON.stringify(r.faults)} ${r.ex.join('; ')}`);
  }
}
