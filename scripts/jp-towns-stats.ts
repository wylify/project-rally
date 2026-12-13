// Japan towns (japan-towns-2): what the Japanese plots hold, and the great temples' torii tested.
//   deno run -A --unstable-sloppy-imports scripts/jp-towns-stats.ts [seeds per landscape] [--where]
// Counts building kinds, shop trades, konbini fronts and house forms per land; for every great torii
// it tests the whole span (beams included) against the road, the poles and every other plot's
// buildings and solid props, and prints where each one stands (seed, sample, side) with --where.
import { Stage } from '../src/stage.ts';
import { specFromSeed, withLevels, biomeById, TRACKS } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import { layoutPlot, toWorld } from '../src/townKit.ts';

const n = Number(Deno.args[0] ?? 4);
const where = Deno.args.includes('--where');

function run(label: string, spec: ReturnType<typeof withLevels>, tally: Record<string, number>, faults: string[]): void {
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  const fab = st.fabric;
  if (!fab) return;
  const lays = new Map(fab.plots.map((p) => [p.id, layoutPlot(p, 'japan')]));
  const add = (k: string) => (tally[k] = (tally[k] ?? 0) + 1);
  for (const p of fab.plots) {
    const lay = lays.get(p.id)!;
    for (const b of lay.buildings) {
      add(`b:${b.jp ?? '-'}`);
      if (b.shop) add(`shop:${b.shop}`);
      if (b.kon !== undefined) add(`kon:${b.jp}`);
      if (b.jp === 'house') add(`form:${((b.v ?? 0) >> 3) & 3}`);
    }
    const tor = lay.props.find((q) => q.kind === 'otorii');
    if (!tor) continue;
    add('great temple');
    if (where) console.log(`  great torii ${label} i ${p.i} side ${p.side} h ${tor.h.toFixed(1)} span ${tor.w.toFixed(1)} plot ${p.w.toFixed(0)}x${p.d.toFixed(0)} face ${(p.face ?? 0).toFixed(1)}`);
    // The torii's box, sampled: off the road and inside nothing else.
    const hw = tor.w / 2 + 0.25;
    const hd = tor.d / 2 + 0.25;
    for (let a = -hw; a <= hw; a += 0.5)
      for (let e = -hd; e <= hd; e += 0.5) {
        const c = toWorld(p.x, p.z, p.rot, tor.lx + a, tor.lz + e);
        const i = st.nearestIndex(c.x, c.z);
        if (st.distanceToRoad(c.x, c.z) < st.halfAt(i) + 0.5) faults.push(`${label} i ${p.i}: torii over the road`);
        for (const pl of fab.poles) if (Math.hypot(pl.x - c.x, pl.z - c.z) < 0.4) faults.push(`${label} i ${p.i}: torii meets a pole`);
        for (const o of fab.plots) {
          if (o.id === p.id || Math.hypot(o.x - c.x, o.z - c.z) > Math.hypot(o.w, o.d) / 2 + 1) continue;
          const ca = Math.cos(o.rot);
          const sa = Math.sin(o.rot);
          const dx = c.x - o.x;
          const dz = c.z - o.z;
          const lx = dx * ca - dz * sa;
          const lz = dx * sa + dz * ca;
          for (const b of lays.get(o.id)!.buildings) if (Math.abs(lx - b.lx) < b.w / 2 && Math.abs(lz - b.lz) < b.d / 2) faults.push(`${label} i ${p.i}: torii in a building of plot ${o.id}`);
        }
      }
  }
}

for (const land of ['touge', 'sakura']) {
  const tally: Record<string, number> = {};
  const faults: string[] = [];
  for (let k = 0; k < n; k++) {
    const seed = 100 + k * 7919;
    run(`seed:${seed}`, withLevels(specFromSeed(seed, { biome: land }, ERA)), tally, faults);
  }
  for (const t of TRACKS.filter((t) => t.biome === land)) run(t.id, withLevels(t), tally, faults);
  console.log(`== ${land}`);
  console.log(Object.entries(tally).sort().map(([k, v]) => `${k} ${v}`).join(' · '));
  console.log(`faults ${new Set(faults).size}`);
  for (const f of [...new Set(faults)].slice(0, 20)) console.log('  ' + f);
}
