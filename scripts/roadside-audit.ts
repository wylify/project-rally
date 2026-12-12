// Roadside checks of the era-2 lands: spectators on bad ground (below the road,
// on steep slopes) and the pole line (stayed ends, poles off the road).
//   deno run -A --unstable-sloppy-imports scripts/roadside-audit.ts [seeds] [-v]
import { Stage } from '../src/stage.ts';
import { specFromSeed, withLevels, biomeById } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { BIOMES, ERA } from '../src/biomes.ts';

const n = Number(Deno.args[0] ?? 6);
const verbose = Deno.args.includes('-v');
for (const b of BIOMES.filter((b) => b.era === 2)) {
  for (let k = 0; k < n; k++) {
    const seed = 100 + k * 7919;
    const spec = withLevels(specFromSeed(seed, { biome: b.id }, ERA));
    const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
    let people = 0, below = 0, steep = 0;
    const bad: number[] = [];
    for (const p of st.props) {
      if (p.kind !== 'spectator') continue;
      people++;
      const i = st.nearestIndex(p.x, p.z);
      if (i < 0) continue;
      const h = st.heightAt(p.x, p.z);
      let slope = 0;
      for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) slope = Math.max(slope, Math.abs(st.heightAt(p.x + dx, p.z + dz) - h) / 1.2);
      const isBelow = h - st.ys[i] < -0.8;
      if (isBelow) below++;
      if (slope > 0.6) steep++;
      if ((isBelow || slope > 0.6) && bad.at(-1) !== i && !bad.some((j) => Math.abs(j - i) < 60)) bad.push(i);
    }
    const wires = st.fabric?.links.filter((l) => l.kind === 'wires' && l.a.pole !== undefined && l.b.pole !== undefined).length ?? 0;
    console.log(`${b.id} ${seed} spectators ${people} below ${below} steep ${steep}  poles ${st.fabric?.poles.length ?? 0} spans ${wires}${verbose ? ' bad@' + bad.join(',') : ''}`);
  }
}

// The pole line: every end stayed, no pole on the road. (Mirrors are meshes: count them in the browser.)
for (const b of BIOMES.filter((b) => b.family === 'japan')) {
  for (let k = 0; k < n; k++) {
    const seed = 100 + k * 7919;
    const spec = withLevels(specFromSeed(seed, { biome: b.id }, ERA));
    const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
    const f = st.fabric!;
    const spans = f.poles.map(() => 0);
    for (const l of f.links) if (l.kind === 'wires' && l.a.pole !== undefined && l.b.pole !== undefined) (spans[l.a.pole]++, spans[l.b.pole]++);
    const loose = f.poles.filter((p, i) => spans[i] === 1 && !p.stay).length;
    const onRoad = f.poles.filter((p) => st.distanceToRoad(p.x, p.z) < st.halfAt(st.nearestIndex(p.x, p.z)) + 0.55).length;
    console.log(`${b.id} ${seed} poles ${f.poles.length} stayed ${f.poles.filter((p) => p.stay).length} lone ${spans.filter((s) => !s).length} unstayed ends ${loose} on road ${onRoad}`);
  }
}
