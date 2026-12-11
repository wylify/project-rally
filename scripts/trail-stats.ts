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
  let km = 0, samples = 0, gates = 0, warns = 0, ms = 0, minHalf = Infinity, maxHalf = 0;
  let gaps: number[] = [];
  let clarity = 0;
  const clar = [0, 0, 0, 0]; // <0.1, <0.4, <0.7, >=0.7
  let run0 = 0, longest0 = 0, climb = 0, maxGrade = 0, climbMax = 0, perTrailGates: number[] = [];
  const grades: number[] = [];
  const groundGrades: number[] = [];
  let groundMax = 0;
  // Fades between a road (open share < 0.05) and open ground (> 0.95): length (m).
  const fades: number[] = [];
  // Route gates: width between the sticks by what the trail is there, and how
  // many have a hard obstacle (tree, rock) in their mouth or under a stick.
  const gateW: Record<string, number[]> = {};
  // Which way through (round 5): gates with another leg of the route within
  // 80 m, gates whose next gate lies behind them (> 90 deg off the gate's
  // facing), and gates come at from behind (the last gate > 90 deg back).
  let legNear = 0, nextBehind = 0, fromBehind = 0, faced = 0, faceTurn = 0;
  let blocked = 0, routeGates = 0;
  const near: import('../src/endless.ts').EObstacle[] = [];
  // Turning along the route (degrees per km): how twisty.
  let turn = 0;
  for (const spec of specs) {
    const { t, ms: m } = build(spec);
    ms += m;
    const end = Number.isFinite(t.finishIndex) ? t.finishIndex : t.length;
    run0 = 0;
    // (Last sample at one end of a fade, and which end: -1 road, 1 open.)
    let from = -1, side = 0;
    for (let i = 25; i < end; i++) {
      const o = t.openShare(i);
      const now = o < 0.05 ? -1 : o > 0.95 ? 1 : 0;
      if (now !== 0) {
        if (side === -now && from >= 0) fades.push(i - from);
        side = now;
        from = i;
      }
      const k = t.kindAt(i);
      kinds[k] = (kinds[k] ?? 0) + 1;
      const h = t.halfAt(i);
      minHalf = Math.min(minHalf, h);
      maxHalf = Math.max(maxHalf, h);
      widths[h < 1.6 ? 0 : h < 2.5 ? 1 : h < 4 ? 2 : h < 6 ? 3 : h < 10 ? 4 : 5]++;
      const c = t.clarityAt(i);
      clarity += c;
      clar[c < 0.1 ? 0 : c < 0.4 ? 1 : c < 0.7 ? 2 : 3]++;
      run0 = c < 0.1 ? run0 + 1 : 0;
      longest0 = Math.max(longest0, run0);
      samples++;
      if (i % 10 === 0 && i + 10 < end) {
        const h0 = Math.atan2(t.dxs[i], t.dzs[i]);
        const h1 = Math.atan2(t.dxs[i + 10], t.dzs[i + 10]);
        turn += Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)));
        const g = Math.abs(t.ys[i + 10] - t.ys[i]) / 10;
        const gy = (k: number) => t.heightAt(t.xs[k], t.zs[k]);
        const gg = Math.abs(gy(i + 10) - gy(i)) / 10;
        groundGrades.push(gg);
        if (!t.features.some((f) => f.kind !== 'washboard' && f.kind !== 'rocks' && f.kind !== 'neck' && i + 10 > f.from - 5 && i < f.to + 5)) groundMax = Math.max(groundMax, gg);
        if (!t.features.some((f) => f.kind !== 'washboard' && f.kind !== 'rocks' && f.kind !== 'neck' && i + 10 > f.from - 5 && i < f.to + 5)) climbMax = Math.max(climbMax, g);
        grades.push(g);
        maxGrade = Math.max(maxGrade, g);
        climb += Math.abs(t.ys[i + 10] - t.ys[i]);
      }
    }
    km += (end - 25) / 1000;
    for (const f of t.features) feats[f.kind] = (feats[f.kind] ?? 0) + 1;
    const route = t.gates.filter((g) => !g.warn);
    const face = (g: (typeof route)[number]) => {
      const fx = g.fx ?? t.dxs[g.index], fz = g.fz ?? t.dzs[g.index];
      const l = Math.hypot(fx, fz) || 1;
      return [fx / l, fz / l];
    };
    const ang = (f: number[], ax: number, az: number, bx: number, bz: number) => {
      const l = Math.hypot(bx - ax, bz - az) || 1;
      return (Math.acos(Math.max(-1, Math.min(1, ((bx - ax) * f[0] + (bz - az) * f[1]) / l))) * 180) / Math.PI;
    };
    route.forEach((g, k) => {
      const i = g.index;
      if (otherLegNear(t, i, 80)) legNear++;
      const f = face(g);
      if (g.fx !== undefined) {
        faced++;
        faceTurn += (Math.acos(Math.max(-1, Math.min(1, f[0] * t.dxs[i] + f[1] * t.dzs[i]))) * 180) / Math.PI;
      }
      if (k + 1 < route.length) {
        const j = route[k + 1].index;
        if (ang(f, t.xs[i], t.zs[i], t.xs[j], t.zs[j]) > 90) nextBehind++;
      }
      const p = k > 0 ? route[k - 1].index : 0;
      if (ang(f, t.xs[p], t.zs[p], t.xs[i], t.zs[i]) > 90) fromBehind++;
    });
    for (const g of route) {
      const i = g.index;
      const k = t.openShare(i) > 0.5 ? 'open' : t.kindAt(i);
      (gateW[k] ??= []).push(2 * g.half);
      (gateW.all ??= []).push(2 * g.half);
      routeGates++;
      const x = t.xs[i], z = t.zs[i], dx = t.dxs[i], dz = t.dzs[i];
      const R = g.half + 12;
      let hit = false;
      for (const o of t.obstaclesIn(x - R, z - R, x + R, z + R, near)) {
        if (o.soft) continue;
        const along = (o.x - x) * dx + (o.z - z) * dz;
        const across = (o.x - x) * -dz + (o.z - z) * dx;
        if (Math.abs(along) < 8 + o.r && Math.abs(across) < g.half + o.r + 0.3) hit = true;
      }
      if (hit) blocked++;
    }
    gates += route.length;
    perTrailGates.push(route.length / ((end - 25) / 1000));
    warns += t.gates.length - route.length;
    // Gaps from the start, between route gates, and to the finish.
    const at = [t.startIndex, ...route.map((g) => g.index), end];
    for (let k = 1; k < at.length; k++) gaps.push(at[k] - at[k - 1]);
  }
  gaps = gaps.sort((a, b) => a - b);
  grades.sort((a, b) => a - b);
  groundGrades.sort((a, b) => a - b);
  perTrailGates.sort((a, b) => a - b);
  const q = (a: number[], f: number) => a[Math.min(a.length - 1, Math.floor(a.length * f))] ?? 0;
  const road = ((kinds.dirtRoad ?? 0) + (kinds.twoTrack ?? 0)) / samples;
  fades.sort((a, b) => a - b);
  console.log(`\n== ${label}: ${specs.length} trails, ${km.toFixed(0)} km, ${(ms / specs.length).toFixed(0)} ms per trail ==`);
  console.log('kinds    ' + KINDS.map((k) => `${k} ${pct((kinds[k] ?? 0) / samples)}`).join('  ') + `  | road (dirtRoad+twoTrack) ${pct(road)}`);
  console.log(`half     min ${minHalf.toFixed(2)}  max ${maxHalf.toFixed(1)}  | <1.6 ${pct(widths[0] / samples)} <2.5 ${pct(widths[1] / samples)} <4 ${pct(widths[2] / samples)} <6 ${pct(widths[3] / samples)} <10 ${pct(widths[4] / samples)} >=10 ${pct(widths[5] / samples)}`);
  console.log(`clarity  mean ${(clarity / samples).toFixed(2)}  | <0.1 ${pct(clar[0] / samples)} 0.1-0.4 ${pct(clar[1] / samples)} 0.4-0.7 ${pct(clar[2] / samples)} >=0.7 ${pct(clar[3] / samples)}  | longest run <0.1: ${longest0} m`);
  console.log('per km   ' + FEATS.map((f) => `${f} ${f1((feats[f] ?? 0) / km)}`).join('  '));
  console.log(`gates    ${f1(gates / km)} per km (per trail ${f1(perTrailGates[0] ?? 0)}..${f1(perTrailGates[perTrailGates.length - 1] ?? 0)}), ${warns} warning  | gap (start/gates/finish) min ${gaps[0] ?? '-'} p10 ${q(gaps, 0.1)} median ${q(gaps, 0.5)} p90 ${q(gaps, 0.9)} max ${gaps[gaps.length - 1] ?? '-'}`);
  console.log(`relief   climb+fall ${(climb / km).toFixed(0)} m/km  | grade over 10 m: p50 ${pct(q(grades, 0.5))} p90 ${pct(q(grades, 0.9))} p99 ${pct(q(grades, 0.99))} max ${pct(maxGrade)} (off jumps, drops and whoops: ${pct(climbMax)})`);
  console.log(`fades    road <-> open ground: ${f1(fades.length / km)} per km, length min ${fades[0] ?? '-'} p10 ${q(fades, 0.1)} median ${q(fades, 0.5)} p90 ${q(fades, 0.9)} max ${fades[fades.length - 1] ?? '-'} m  | clear road (clarity >= 0.4) ${pct((clar[2] + clar[3]) / samples)}`);
  const wq = (a: number[], f: number) => a[Math.min(a.length - 1, Math.floor(a.length * f))].toFixed(1);
  console.log('gate w   ' + Object.entries(gateW).map(([k, a]) => (a.sort((p, q) => p - q), `${k} n${a.length} min ${wq(a, 0)} p10 ${wq(a, 0.1)} med ${wq(a, 0.5)}`)).join(' | ') + `  | hard obstacle in the mouth: ${blocked} of ${routeGates}`);
  const pc = (v: number) => `${((100 * v) / Math.max(1, routeGates)).toFixed(1)}%`;
  console.log(`way      another leg within 80 m ${pc(legNear)} | next gate behind ${pc(nextBehind)} | last gate behind ${pc(fromBehind)} | faced off the tangent ${pc(faced)}, avg ${(faceTurn / Math.max(1, faced)).toFixed(1)} deg`);
  console.log(`turning  ${((turn * 180) / Math.PI / km).toFixed(0)} deg/km`);
  console.log(`ground   grade over 10 m on the ground along the centreline: p90 ${pct(q(groundGrades, 0.9))} p99 ${pct(q(groundGrades, 0.99))} max off features ${pct(groundMax)}`);
}

if (import.meta.main) {
  for (const b of TRAIL_BIOMES) report(b.name, Array.from({ length: count }, (_, k) => trailSpecFromSeed(1000 + k * 7919, 0, { biome: b.id, lengthKm: 8 })));
  // Per style (round 4): the same seeds in every landscape, each style forced.
  for (const style of ['terrain', 'mixed', 'speed'] as const)
    report(`STYLE ${style.toUpperCase()}`, TRAIL_BIOMES.flatMap((b) => Array.from({ length: Math.max(2, count >> 1) }, (_, k) => trailSpecFromSeed(1000 + k * 7919, 0, { biome: b.id, lengthKm: 8, style }))));
  report('FIXED STAGES', TRAIL_STAGES);
}

/** Another leg of the route (well before or after along it) within `r` m of
 *  sample i: a part of the trail whose way round to i is far longer than
 *  the way across. */
function otherLegNear(t: { xs: ArrayLike<number>; zs: ArrayLike<number> }, i: number, r: number): boolean {
  const x = t.xs[i], z = t.zs[i];
  for (let j = 0; j < t.xs.length; j += 2) {
    const d = Math.hypot(t.xs[j] - x, t.zs[j] - z);
    if (d < r && Math.abs(j - i) > d + 120) return true;
  }
  return false;
}
