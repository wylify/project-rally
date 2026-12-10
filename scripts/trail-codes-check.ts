// Share codes and the TRAIL BUILDER's choices (src/trail/build.ts):
//  - old codes (no options) still parse to the same trail: the fixed stages
//    to themselves, seeds and endless runs to the spec they always gave;
//  - every choice goes into the code and comes back out of it, spec and all;
//  - each choice that changes the route does change it (gates, features or
//    heights), and conditions do not change the route or the record key.
//   deno run -A --unstable-sloppy-imports scripts/trail-codes-check.ts
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_STAGES, trailEndlessSpec, trailSpecFromSeed } from '../src/trail/specs.ts';
import { parseTrailCode, trailKey, trailShareCode } from '../src/trail/mode.ts';
import { parseOptsCode, sectionStyle, withTrailBuild } from '../src/trail/build.ts';
import type { TrailSpec } from '../src/trail/types.ts';

let fails = 0;
const check = (ok: boolean, what: string) => {
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---- old codes
for (const s of TRAIL_STAGES) check(parseTrailCode(trailShareCode(s)) === s, `fixed stage ${s.name}: ${trailShareCode(s)} -> itself`);
check(same(parseTrailCode('TRAIL-123-MOOR-7'), trailSpecFromSeed(123, 0, { biome: 'moor', lengthKm: 7 })), 'old seed code TRAIL-123-MOOR-7');
check(same(parseTrailCode('trail-555-jungle-9-e0'), trailSpecFromSeed(555, 0, { biome: 'jungle', lengthKm: 9 })), 'old seed code, lower case');
check(same(parseTrailCode('TRAIL-77-DESERT-0'), { ...trailEndlessSpec('desert', 77, 0), era: 0 }), 'old endless code TRAIL-77-DESERT-0');
check(trailShareCode(trailSpecFromSeed(123, 0, { biome: 'moor', lengthKm: 7 })) === 'TRAIL-123-MOOR-7', 'a seed with no choices keeps its old code');
check(parseTrailCode('TRAIL-123-MOOR-7-Q1') === null && parseTrailCode('TRAIL-123-MOOR-7-G5') === null, 'bad options are not a code');

// ---- round trips
const codes = ['S1', 'S2J2', 'X2', 'X1G2A0J2H2', 'G0A2R0J0H0', 'R2', 'T4W3N3V1', 'S3G2T0', 'X5W2N0'];
for (const c of codes) {
  const o = parseOptsCode(c)!;
  const spec = withTrailBuild(trailSpecFromSeed(4242, 0, { biome: 'alpine', lengthKm: 6 }), o.style, o.build);
  const code = trailShareCode(spec);
  const back = parseTrailCode(code);
  check(code === `TRAIL-4242-ALPINE-6-${c}` && same(back, spec), `${c}: ${code} round trip (id ${spec.id})`);
  const end = withTrailBuild(trailEndlessSpec('moor', 99, 0), o.style, o.build);
  check(same(parseTrailCode(trailShareCode(end)), { ...end, era: 0 }), `${c}: endless round trip`);
}
// A fixed stage's seed with options is a seeded trail, not the stage.
check(parseTrailCode('TRAIL-4101-DESERT-6-S2')?.id === 'trail-seed:4101~S2', 'fixed seed + options: a seeded trail');

// ---- what changes the route
function print(spec: TrailSpec): string {
  const t = new TrailTrack(spec, { time: 'noon', weather: 'clear', sectorKm: 2, changing: false });
  for (let k = 0; k < 2000 && !(t.complete && t.final >= t.length); k++) t.advance(t.length, 6000, performance.now() + 1e6);
  let h = 0;
  for (let i = 0; i < t.length; i += 11) h = (h * 31 + Math.round(t.ys[i] * 100)) | 0;
  return JSON.stringify([t.gates.map((g) => [g.index, +g.half.toFixed(2)]), t.features.map((f) => [f.kind, f.from]), h]);
}
const plain = trailSpecFromSeed(4242, 0, { biome: 'desert', lengthKm: 6 });
const base = print(plain);
for (const c of ['S1', 'S2', 'X1', 'G0', 'G2', 'A0', 'A2', 'R0', 'R2', 'J0', 'J2', 'H0', 'H2']) {
  const o = parseOptsCode(c)!;
  const spec = withTrailBuild(plain, o.style, o.build);
  check(print(spec) !== base && trailKey(spec) !== trailKey(plain), `${c} changes the route and the record key`);
}
for (const c of ['T4', 'W3', 'N3', 'V1']) {
  const o = parseOptsCode(c)!;
  const spec = withTrailBuild(plain, o.style, o.build);
  check(print(spec) === base && trailKey(spec) === trailKey(plain), `${c} (conditions) keeps the route and the record key`);
}
// Sections turn through the styles from the seed's own.
check([0, 1, 2, 3].map((k) => sectionStyle(4242, k)).join() === [0, 1, 2, 0].map((k) => ['terrain', 'speed', 'mixed'][(['terrain', 'speed', 'mixed'].indexOf(sectionStyle(4242, 0)) + k) % 3]).join(), 'sections turn terrain -> speed -> mixed');

console.log(`\nfails: ${fails}`);
