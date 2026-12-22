// Old quarters on endless roads: how closed the rows are, and the holes at the seams between the 250 m stretches.
// deno run -A --unstable-sloppy-imports scripts/endless-rows.ts <land> <seed>...
import { districtAt, densityAt } from '../src/districts.ts';
import { EndlessTrack } from '../src/endless.ts';
import { ERA } from '../src/biomes.ts';
import { biomeById } from '../src/tracks.ts';
import { isOld } from '../src/nipponOld.ts';
import { layoutPlot, toWorld } from '../src/townKit.ts';
import { applySeason } from '../src/seasons.ts';
const [land, ...seeds] = Deno.args;
for (const seed of seeds.map(Number)) {
  const t: any = new EndlessTrack({ biome: applySeason(biomeById(land), 'spring'), seed, time: 'noon', weather: 'clear', lengthKm: 14, sectorKm: 2, changing: false, biomeKm: 20, weatherRate: 1, levels: { twist: 2, hills: 2, hairpins: 'mixed' }, era: ERA } as never);
  for (let i = 0; i < 900 && !t.complete; i++) t.advance(t.length, 6000, performance.now() + 1e6);
  const kind = (i: number) => { const f = t.fullnessAt(i); const d = districtAt(f, i); return d && isOld(d.kind) && densityAt(f, i) >= 0.6 ? d.kind : null; };
  const seams = [...t.fabrics.keys()].sort((a: number, b: number) => a - b);
  const plots = t.fabricIndex.plots.filter((p: any) => p.row === 0);
  // Sanity of the added houses: none on the road, none with a pole in it.
  let onRoad = 0, pole = 0, empty = 0, tree = 0;
  const poles = [...t.fabrics.values()].flatMap((f: any) => f.poles);
  for (const p of plots) {
    if (!isOld(p.district)) continue;
    if (p.kind === 'building') { const l = layoutPlot(p, 'japan'); if (!l.buildings.length && !l.props.length) empty++; }
    for (let a = 0; a <= 4; a++) { const q = toWorld(p.x, p.z, p.rot, (a / 4 - 0.5) * p.w, p.d / 2); if (t.distanceToRoad(q.x, q.z) < t.halfAt(t.nearestIndex(q.x, q.z)) + 0.3) { onRoad++; break; } }
    for (const q of t.obstaclesNear(p.x, p.z, [])) { if (q.kind !== 'tree' || q.sp === undefined) continue; const dx = q.x - p.x, dz = q.z - p.z; if (Math.abs(dx * Math.cos(p.rot) - dz * Math.sin(p.rot)) < p.w / 2 && Math.abs(dx * Math.sin(p.rot) + dz * Math.cos(p.rot)) < p.d / 2) tree++; }
    for (const q of poles) { const dx = q.x - p.x, dz = q.z - p.z; if (Math.abs(dx * Math.cos(p.rot) - dz * Math.sin(p.rot)) < p.w / 2 && Math.abs(dx * Math.sin(p.rot) + dz * Math.cos(p.rot)) < p.d / 2) pole++; }
  }
  let s = -1;
  for (let i = 0; i <= t.length; i++) {
    const k = i < t.length ? kind(i) : null;
    if (s >= 0 && k !== kind(s)) {
      if (i - s > 60) for (const side of [-1, 1]) {
        const ps = plots.filter((p: any) => p.side === side && p.i >= s && p.i < i).sort((a: any, b: any) => a.i - b.i);
        let last = s; const gaps: string[] = [];
        for (const p of [...ps, { i, w: 0 }]) { const g = p.i - p.w / 2 - last; if (g > 2.5) gaps.push(`${g.toFixed(0)}@${Math.round(last)}${Math.floor(last / 250) !== Math.floor((p.i - p.w / 2) / 250) ? '*' : ''}`); last = Math.max(last, p.i + p.w / 2); }
        console.log(`${kind(s)} ${land}:${seed} ${s}-${i} side ${side}: ${ps.length} plots ${(100 * ps.reduce((a: number, p: any) => a + p.w, 0) / (i - s)).toFixed(0)}%  gaps ${gaps.join(' ')}`);
      }
      s = -1;
    }
    if (s < 0 && k) s = i;
  }
  console.log(`-- ${land}:${seed} length ${t.length} blocks ${seams.length} | on road ${onRoad}  pole in plot ${pole}  empty ${empty}  trees in plots ${tree}`);
}
