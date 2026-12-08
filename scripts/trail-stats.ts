// Trail generation stats: builds many seeded trails per landscape (and every
// fixed trail stage) and reports the mix of trail kinds, widths, features
// per km, gate spacing and build time, against docs/trail-mode-plan.md 2.2-2.3.
//   deno run -A --unstable-sloppy-imports scripts/trail-stats.ts [seeds per landscape]
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_BIOMES } from '../src/trail/biomes.ts';
import { TRAIL_STAGES, trailSpecFromSeed } from '../src/trail/specs.ts';
import type { TrailSpec, TrailKind, TrailFeatureKind } from '../src/trail/types.ts';

const count = Number(Deno.args[0] ?? 12);
const OPTS = { time: 'noon', weather: 'clear', sectorKm: 2, changing: false } as const;

export function build(spec: TrailSpec): { t: TrailTrack; ms: number } {
  const t0 = performance.now();
  const t = new TrailTrack(spec, OPTS);
  for (let i = 0; i < 2000 && !(t.complete && t.final >= t.length); i++) t.advance(t.length, 6000, performance.now() + 1e6);
  return { t, ms: performance.now() - t0 };
}

const KINDS: TrailKind[] = ['dirtRoad', 'twoTrack', 'singleLane', 'open', 'wash'];
const FEATS: TrailFeatureKind[] = ['whoops', 'kicker', 'bigJump', 'washboard', 'rocks', 'drop', 'neck'];
const pct = (n: number) => `${(n * 100).toFixed(0).padStart(3)}%`;
const f1 = (n: number) => n.toFixed(2).padStart(5);

function report(label: string, specs: TrailSpec[]) {
  const kinds: Record<string, number> = {};
  const feats: Record<string, number> = {};
  const widths = [0, 0, 0, 0, 0, 0]; // <1.6, <2.5, <4, <6, <10, >=10
  let km = 0, samples = 0, gates = 0, warns = 0, ms = 0, minHalf = Infinity, maxHalf = 0, gaps: number[] = [];
  let clarity = 0;
  for (const spec of specs) {
    const { t, ms: m } = build(spec);
    ms += m;
    const end = Number.isFinite(t.finishIndex) ? t.finishIndex : t.length;
    for (let i = 25; i < end; i++) {
      const k = t.kindAt(i);
      kinds[k] = (kinds[k] ?? 0) + 1;
      const h = t.halfAt(i);
      minHalf = Math.min(minHalf, h);
      maxHalf = Math.max(maxHalf, h);
      widths[h < 1.6 ? 0 : h < 2.5 ? 1 : h < 4 ? 2 : h < 6 ? 3 : h < 10 ? 4 : 5]++;
      clarity += t.clarityAt(i);
      samples++;
    }
    km += (end - 25) / 1000;
    for (const f of t.features) feats[f.kind] = (feats[f.kind] ?? 0) + 1;
    const route = t.gates.filter((g) => !g.warn);
    gates += route.length;
    warns += t.gates.length - route.length;
    for (let k = 1; k < route.length; k++) gaps.push(route[k].index - route[k - 1].index);
  }
  gaps = gaps.filter((g) => g < 400).sort((a, b) => a - b);
  console.log(`\n== ${label}: ${specs.length} trails, ${km.toFixed(0)} km, ${(ms / specs.length).toFixed(0)} ms per trail ==`);
  console.log('kinds    ' + KINDS.map((k) => `${k} ${pct((kinds[k] ?? 0) / samples)}`).join('  '));
  console.log(`half     min ${minHalf.toFixed(2)}  max ${maxHalf.toFixed(1)}  | <1.6 ${pct(widths[0] / samples)} <2.5 ${pct(widths[1] / samples)} <4 ${pct(widths[2] / samples)} <6 ${pct(widths[3] / samples)} <10 ${pct(widths[4] / samples)} >=10 ${pct(widths[5] / samples)}`);
  console.log(`clarity  mean ${(clarity / samples).toFixed(2)}`);
  console.log('per km   ' + FEATS.map((f) => `${f} ${f1((feats[f] ?? 0) / km)}`).join('  '));
  console.log(`gates    ${f1(gates / km)} per km, ${warns} warning  | spacing (within open ground) min ${gaps[0] ?? '-'} median ${gaps[gaps.length >> 1] ?? '-'} max ${gaps[gaps.length - 1] ?? '-'}`);
}

if (import.meta.main) {
  for (const b of TRAIL_BIOMES) report(b.name, Array.from({ length: count }, (_, k) => trailSpecFromSeed(1000 + k * 7919, 0, { biome: b.id, lengthKm: 8 })));
  report('FIXED STAGES', TRAIL_STAGES);
}
