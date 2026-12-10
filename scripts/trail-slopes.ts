// Trail slopes: how steep the ground gets along the drivable corridor (the
// trail's line and a few metres either side), climbing and sideways, on the
// ground the wheels drive (heightAt).
//   deno run -A --unstable-sloppy-imports scripts/trail-slopes.ts [code] [seeds] [biomes]
//   e.g. scripts/trail-slopes.ts G1 44444,7777 alpine     (plain seeded trails)
//        scripts/trail-slopes.ts stages                    (the 6 fixed stages)
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_STAGES, trailSpecFromSeed } from '../src/trail/specs.ts';
import { TRAIL_BIOMES } from '../src/trail/biomes.ts';
import { parseOptsCode, withTrailBuild } from '../src/trail/build.ts';
import type { TrailSpec } from '../src/trail/types.ts';

const OPTS = { time: 'noon', weather: 'clear', sectorKm: 2, changing: false } as const;
const code = Deno.args[0] ?? 'G1';
const seeds = (Deno.args[1] ?? '44444,7777,8128,9001,31337,90210').split(',').map(Number);
const biomes = (Deno.args[2] ?? 'alpine').split(',');

function build(spec: TrailSpec): TrailTrack {
  const t = new TrailTrack(spec, OPTS);
  for (let k = 0; k < 2000 && !(t.complete && t.final >= t.length); k++) t.advance(t.length, 6000, performance.now() + 1e6);
  return t;
}

const pct = (n: number) => `${(n * 100).toFixed(0).padStart(3)}%`;
const q = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor(a.length * p))] ?? 0;

/** Along (over 4 m) and across (over 4 m) on the line and at ±2, ±4 m (inside the corridor). Skips jumps, drops and whoops. */
function measure(t: TrailTrack, label: string): { along: number[]; across: number[] } {
  const along: number[] = [];
  const across: number[] = [];
  const end = Number.isFinite(t.finishIndex) ? t.finishIndex : t.length - 10;
  let worstA = { v: 0, i: 0, o: 0 };
  let worstX = { v: 0, i: 0, o: 0 };
  let overA = 0, overX = 0, n = 0;
  const byKind: Record<string, number> = {};
  const feats = t.features.filter((f) => f.kind === 'bigJump' || f.kind === 'kicker' || f.kind === 'drop' || f.kind === 'whoops');
  for (let i = t.startIndex + 200; i < end - 10; i += 2) {
    if (feats.some((f) => i > f.from - 10 && i < f.to + 10)) continue;
    const line = t.lineAt(i);
    for (const o of [-4, -2, 0, 2, 4]) {
      const off = line + o;
      const p = (k: number, s: number) => {
        const x = t.xs[k] - t.dzs[k] * s;
        const z = t.zs[k] + t.dxs[k] * s;
        return t.heightAt(x, z);
      };
      const a = Math.abs(p(i + 4, off) - p(i, off)) / 4;
      const x = Math.abs(p(i, off + 2) - p(i, off - 2)) / 4;
      along.push(a);
      across.push(x);
      n++;
      if (a > 0.4) overA++;
      if (x > 0.3) {
        overX++;
        const px = t.xs[i] - t.dzs[i] * (line + o), pz = t.zs[i] + t.dxs[i] * (line + o);
        const seam = [-2, 0, 2].some((e) => Math.abs(t.nearestIndex(px - t.dzs[i] * e, pz + t.dxs[i] * e) - i) > 15);
        const key = seam ? 'hairpin seam' : `${t.openShare(i) > 0.5 ? 'open' : t.kindAt(i)}${Math.abs(o) > 3 ? '@6' : ''}`;
        byKind[key] = (byKind[key] ?? 0) + 1;
        if (Deno.env.get('DUMP') && key === 'open@6' && (byKind[key] % 40) === 1) console.log('   ', i, o, x.toFixed(2), 'line', line.toFixed(1), 'open', t.openShare(i).toFixed(2));
      }
      if (a > worstA.v) worstA = { v: a, i, o };
      if (x > worstX.v) worstX = { v: x, i, o };
    }
  }
  // Banks beside the corridor: the steepest 4 m across, 8-28 m out either side.
  // (Made banks only: steeper than the land itself is there, by 10%+.)
  const banks: number[] = [];
  let worstB = { v: 0, i: 0, d: 0 };
  for (let i = t.startIndex + 200; i < end - 10; i += 4) {
    let m = 0;
    for (const side of [-1, 1])
      for (let d = 8; d <= 24; d += 2) {
        const p = (s: number) => [t.xs[i] - t.dzs[i] * s, t.zs[i] + t.dxs[i] * s];
        const h = (s: number) => t.heightAt(p(s)[0], p(s)[1]);
        const l = (s: number) => t.land(p(s)[0], p(s)[1]);
        const g = Math.abs(h(side * (d + 4)) - h(side * d)) / 4;
        const land = Math.abs(l(side * (d + 4)) - l(side * d)) / 4;
        const v = g > land + 0.1 ? g : 0;
        if (v > m) m = v;
        if (v > worstB.v) worstB = { v, i, d: side * d };
      }
    banks.push(m);
  }
  banks.sort((a, b) => a - b);
  console.log(`${label.padEnd(30)} along p99 ${pct(q(along.sort((a, b) => a - b), 0.99))} max ${pct(worstA.v)} @${worstA.i}(${worstA.o}) >40% ${(overA / n * 100).toFixed(2)}% | across p99 ${pct(q(across.sort((a, b) => a - b), 0.99))} max ${pct(worstX.v)} @${worstX.i}(${worstX.o}) >30% ${(overX / n * 100).toFixed(2)}% | banks p90 ${pct(q(banks, 0.9))} p99 ${pct(q(banks, 0.99))} max ${pct(worstB.v)} @${worstB.i}(${worstB.d})`);
  if (Deno.env.get('KINDS')) console.log('   across > 30% by kind:', Object.entries(byKind).map(([k, v]) => `${k} ${(v / n * 100).toFixed(2)}%`).join(', '));
  return { along, across };
}

if (code === 'stages') {
  for (const spec of TRAIL_STAGES) measure(build(spec), spec.name);
} else {
  const o = parseOptsCode(code)!;
  for (const b of TRAIL_BIOMES.filter((x) => biomes.includes(x.id)))
    for (const seed of seeds) {
      const spec = withTrailBuild(trailSpecFromSeed(seed, 0, { biome: b.id, lengthKm: 6 }), o.style, o.build);
      measure(build(spec), `${code} ${b.id} ${seed}`);
    }
}
