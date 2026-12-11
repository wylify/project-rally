// Fingerprints of built trails: run before and after a change to see whether
// any fixed trail stage or seeded trail came out different. Each trail is
// built twice, in one go and streamed a little at a time as a drive would,
// and the two must match ("stream ok").
//   deno run -A --unstable-sloppy-imports scripts/trail-fingerprint.ts [count] > out.txt
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_STAGES, trailSpecFromSeed } from '../src/trail/specs.ts';
import type { TrailSpec } from '../src/trail/types.ts';

const count = Number(Deno.args[0] ?? 24);
const OPTS = { time: 'noon', weather: 'clear', sectorKm: 2, changing: false } as const;

function hash(nums: Iterable<number>): string {
  let h = 2166136261 >>> 0;
  for (const v of nums) {
    const r = Math.round(v * 1000);
    h = Math.imul(h ^ (r & 0xffff), 16777619) >>> 0;
    h = Math.imul(h ^ (r >>> 16), 16777619) >>> 0;
  }
  return h.toString(16);
}

function* every<T>(n: number, step: number, f: (i: number) => T) {
  for (let i = 0; i < n; i += step) yield f(i);
}

function print(t: TrailTrack): string {
  const n = t.length;
  const feats = t.features.flatMap((f) => [['whoops', 'kicker', 'bigJump', 'washboard', 'rocks', 'drop', 'neck'].indexOf(f.kind), f.from, f.to, f.size]);
  const gates = t.gates.flatMap((g) => [g.index, g.half, g.warn ? 1 : 0]);
  const probe = every(n, 37, (i) => t.heightAt(t.xs[i] + 6, t.zs[i] - 6));
  // (Mud: its own stream, so the columns before it stay as they were. It is
  // placed with each 250 m piece as the car nears it; the streamed build stops
  // short of the last ones.)
  const placed = t.mud.patches.filter((p) => p.owner < Math.floor((n - 1000) / 250));
  const mud = placed.flatMap((p) => [p.x, p.z, p.ax, p.az, p.depth]);
  return [n, hash(t.xs), hash(t.zs), hash(t.ys.slice(0, n)), hash(every(n, 7, (i) => t.halfAt(i))), hash(every(n, 7, (i) => t.clarityAt(i))), hash(feats), hash(gates), hash(probe), `mud${placed.length}:${hash(mud)}`].join(' ');
}

function oneGo(spec: TrailSpec): TrailTrack {
  const t = new TrailTrack(spec, OPTS);
  for (let i = 0; i < 2000 && !(t.complete && t.final >= t.length); i++) t.advance(t.length, 6000, performance.now() + 1e6);
  return t;
}

/** As a drive streams it: the car 30 m further on each call, a short look ahead. */
function streamed(spec: TrailSpec): TrailTrack {
  const t = new TrailTrack(spec, OPTS);
  for (let p = 0, k = 0; k < 20000 && !(t.complete && t.final >= t.length); k++, p += 30) t.advance(Math.min(p, t.length), 900, performance.now() + 1e6);
  return t;
}

const specs = [...TRAIL_STAGES, ...Array.from({ length: count }, (_, k) => trailSpecFromSeed(2000 + k * 6007, 0))];
let bad = 0;
for (const spec of specs) {
  const a = print(oneGo(spec));
  const b = print(streamed(spec));
  if (a !== b) bad++;
  console.log(spec.id, spec.biome, a, a === b ? 'stream ok' : `STREAM DIFFERS: ${b}`);
}
console.log(`streaming mismatches: ${bad}`);
