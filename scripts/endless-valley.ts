// Onsen valleys on endless roads: where they are, how the land rises and falls round them, how it is held at the
// joins, and how long the road's pieces take to make.
//   deno run -A --unstable-sloppy-imports scripts/endless-valley.ts find <land> <first seed> <last seed> [km]
//   deno run -A --unstable-sloppy-imports scripts/endless-valley.ts check <land> <seed> [km] [season]
import { EndlessTrack } from '../src/endless.ts';
import { ERA } from '../src/biomes.ts';
import { biomeById } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ENDLESS_BLOCK, valleyShare } from '../src/districts.ts';
import { creekRuns } from '../src/nipponStream.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
export function endless(land: string, seed: number, km: number, season = 'autumn'): Any {
  return new EndlessTrack({ biome: applySeason(biomeById(land), season as Any), seed, time: 'noon', weather: 'clear', lengthKm: km, sectorKm: 2, changing: false, biomeKm: 20, weatherRate: 1, levels: { twist: 2, hills: 2 + (seed % 3), hairpins: 'mixed' }, era: ERA } as Any);
}
const [cmd, land, a, b, c] = Deno.args;
if (cmd === 'find') {
  let blocks = 0, got = 0;
  const km = Number(c ?? 40);
  for (let s = Number(a); s <= Number(b); s++) {
    const t = endless(land, s, km);
    for (let k = 0; k < (km * 1000) / ENDLESS_BLOCK - 1; k++) {
      const f = t.fullnessAt(k * ENDLESS_BLOCK + 5);
      blocks++;
      if (f?.valley) {
        got++;
        console.log(`${land} ${s}: valley at ${f.valley.join('-')} (${f.districts.map((d: Any) => d.kind).join(', ')})`);
      }
    }
  }
  console.log(`${got} of ${blocks} blocks`);
} else if (cmd === 'check') {
  const seed = Number(a), km = Number(b ?? 16);
  const t = endless(land, seed, km, c);
  // As it is driven: 10 m at a time, each step of the work timed.
  let worst = 0, sum = 0, n = 0;
  const slow: string[] = [];
  const time = (name: string) => {
    const f = t[name].bind(t);
    t[name] = (...q: Any[]) => {
      const t0 = performance.now();
      const r = f(...q);
      const d = performance.now() - t0;
      if (d > worst) (worst = d), slow.push(`${name} ${d.toFixed(1)}`);
      sum += d;
      n++;
      return r;
    };
  };
  t.advance(0, 1500, performance.now() + 1e9);
  for (const f of ['settleValley', 'finalizeChunk', 'layFabricStretch', 'placePiece', 'generateSegment', 'dressSlot', 'dressYards', 'dressVistas']) if (t[f]) time(f);
  for (let p = 0; p < t.finishIndex - 1600; p += 10) t.advance(p, 1500, performance.now() + 1e9);
  t.advance(t.finishIndex, 6000, performance.now() + 1e9);
  console.log(`${land} ${seed}: ${n} steps, ${(sum / n).toFixed(2)} ms mean, worst ${worst.toFixed(1)} ms (${slow.slice(-3).join('; ')})`);
  // The same road made all at once must be the same road.
  const u = endless(land, seed, km, c);
  u.advance(u.finishIndex, 6000, performance.now() + 1e9);
  let differ = 0, looked = 0, most = 0;
  const h = (q: Any, x: number, z: number) => q.heightAt(x, z);
  for (let i = 100; i < t.finishIndex; i += 25)
    for (const off of [-150, -90, -45, -15, 0, 15, 45, 90, 150]) {
      const x = t.xs[i] - t.dzs[i] * off, z = t.zs[i] + t.dxs[i] * off;
      const d = Math.abs(h(t, x, z) - h(u, x, z));
      looked++;
      if (d > 0.01) differ++;
      most = Math.max(most, d);
    }
  console.log(`   stepwise against all at once: ${differ} of ${looked} points differ, most ${most.toFixed(2)} m`);
  for (let k = 0; k * ENDLESS_BLOCK < t.finishIndex; k++) {
    const f = t.fullnessAt(k * ENDLESS_BLOCK + 5);
    if (!f?.valley) continue;
    const [va, ve] = f.valley;
    console.log(`   valley ${va}-${ve}: ${f.districts.map((d: Any) => `${d.kind} ${d.to - d.from}`).join(', ')}`);
    let line = '   side heights over the road at 60/110/170 m (left | right), every 150 m:\n';
    for (let i = va - 600; i <= ve + 600; i += 150) {
      if (i < 0 || i >= t.final) continue;
      const s = (o: number) => (t.heightAt(t.xs[i] - t.dzs[i] * o, t.zs[i] + t.dxs[i] * o) - t.ys[i]).toFixed(0).padStart(4);
      line += `     ${i} share ${valleyShare(f, i).toFixed(2)}  ${s(60)}${s(110)}${s(170)} |${s(-60)}${s(-110)}${s(-170)}   road ${t.ys[i].toFixed(1)}\n`;
    }
    console.log(line);
    // Steepest rise along the hills (lines beside the road), and how near other road comes.
    let steep = 0, at = 0, nearRoad = 1e9;
    const g = (i: number, o: number) => t.country(t.xs[i] - t.dzs[i] * o, t.zs[i] + t.dxs[i] * o);
    for (let i = Math.max(60, va - 500); i < Math.min(ve + 500, t.final - 20); i += 5)
      for (const o of [-170, -110, -60, 60, 110, 170]) {
        const x = t.xs[i] - t.dzs[i] * o, z = t.zs[i] + t.dxs[i] * o;
        for (const [dx, dz] of [[5, 0], [0, 5]]) {
          const q = Math.abs(t.country(x + dx, z + dz) - t.country(x - dx, z - dz)) / 10;
          if (q > steep) (steep = q), (at = i);
        }
      }
    void g;
    for (let i = va - 300; i < ve + 300; i += 20) for (let j = 0; j < t.final; j += 10) if (Math.abs(j - i) > 700) nearRoad = Math.min(nearRoad, Math.hypot(t.xs[i] - t.xs[j], t.zs[i] - t.zs[j]));
    const run = creekRuns(t.stoneSh).filter((r: Any) => r.pts[0].i >= va && r.pts[0].i < ve);
    let len = 0;
    for (const r of run) for (let q = 1; q < r.pts.length; q++) len += Math.hypot(r.pts[q].x - r.pts[q - 1].x, r.pts[q].z - r.pts[q - 1].z);
    console.log(`   steepest hillside ${steep.toFixed(2)} at ${at}; other road no nearer than ${nearRoad.toFixed(0)} m; creek ${len.toFixed(0)} m in ${run.length} runs; plots ${t.fabricIndex.plots.filter((p: Any) => p.i >= va && p.i < ve).length}`);
  }
}
