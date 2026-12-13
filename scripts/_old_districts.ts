// Temp: onsen-street streams on all-town Sakura Valley stages.
import { Stage } from '../src/stage.ts';
import { biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import { densityAt, districtAt, rollPace } from '../src/districts.ts';
import { alongPt, streamPlanAt, type StreamHost } from '../src/nipponStream.ts';
const b0 = biomeById('sakura');
const seeds: number[] = [];
for (let s = 1; seeds.length < +(Deno.args[0] ?? 12); s++) if (rollPace(s, b0) === 'town') seeds.push(s);
for (const seed of seeds) {
  const sp = withLevels(specFromSeed(seed, { biome: 'sakura' }, ERA));
  const t0 = performance.now();
  const st = new Stage(applySeason(biomeById('sakura'), sp.season), sp);
  const full = st.fullness;
  const h: StreamHost = { road: st, districtAt: (i) => districtAt(full, i), density: (i) => densityAt(full, i), stage: true };
  const out: string[] = [];
  for (const d of full?.districts ?? []) {
    if (d.kind !== 'onsenstreet') continue;
    const p = streamPlanAt(h, d.from + 50)!;
    let n = 0;
    for (let i = d.from; i < d.to; i += 2) if (alongPt(h, i)) n++;
    out.push(`onsenstreet ${d.from}-${d.to} side ${p?.side} along ${n * 2}m hairpin ${p?.hairpin ? `apex ${p.hairpin.apex} pts ${p.hairpin.pts.length} under ${p.hairpin.pts.filter((q) => q.under).length}` : '-'}`);
  }
  const plots = st.fabric?.plots.filter((p) => p.district === 'onsenstreet').length;
  console.log(seed, sp.length, Math.round(performance.now() - t0) + 'ms', full?.districts.map((d) => d.kind).join(','), 'plots', plots, '\n  ' + out.join('\n  '));
}
// hairpin debug
for (const seed of seeds.slice(0, 14)) {
  const sp = withLevels(specFromSeed(seed, { biome: 'sakura' }, ERA));
  const st = new Stage(applySeason(biomeById('sakura'), sp.season), sp);
  const hp = st.notes.filter((n) => n.shape === 'hairpin' || n.severity === 0);
  const ds = st.fullness!.districts.filter((d) => d.kind === 'onsenstreet');
  const inD = st.notes.filter((n) => n.shape === 'hairpin' && ds.some((d) => n.index >= d.from && n.index < d.to));
  console.log(seed, 'twist', sp.twist?.toFixed(2), 'hairpins', st.notes.filter((n) => n.shape === 'hairpin').length, 'in onsenstreet', inD.map((n) => n.index).join(','));
}
