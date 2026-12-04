// Road generation stats: builds many seeded stages (and every fixed one) and
// reports corner variety, straight lengths and how long generation takes.
//   deno run -A --unstable-sloppy-imports scripts/road-stats.ts [count] [previous]
// Roads are rated ones unless `previous` is given.

import { Stage } from '../src/stage.ts';
import { TRACKS, specFromSeed, withLevels } from '../src/tracks.ts';
import { biomeById } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { rateRoad } from '../src/levels.ts';

const count = Number(Deno.args[0] ?? 40);
const previous = Deno.args[1] === 'previous';
const specs = [...TRACKS, ...Array.from({ length: count }, (_, k) => specFromSeed(1000 + k * 7919))].map((s) => (previous ? s : withLevels(s)));
let onLevel = 0;
let levelled = 0;
const kinds: Record<string, number> = {};
const straights: number[] = [];
let corners = 0;
let into = 0;
let crest = 0;
let total = 0;
let maxBank = 0;
let slow = 0;
let momentTotal = 0;
let calmTotal = 0;
let landmarks = 0;
for (const spec of specs) {
  const t0 = performance.now();
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  const ms = performance.now() - t0;
  total += ms;
  if (ms > 2500) slow++;
  const notes = st.notes.filter((n) => !n.kind).sort((a, b) => a.index - b.index);
  let prevEnd = st.startIndex;
  const seq: string[] = [];
  for (const n of notes) {
    if (n.index < st.startIndex || n.index > st.finishIndex) continue;
    const k = n.shape === 'hairpin' ? 'HP' : n.shape === 'square' ? 'SQ' : n.shape === 'tightens' ? `${n.severity}T` : n.shape === 'opens' ? `${n.severity}O` : String(n.severity);
    kinds[k] = (kinds[k] ?? 0) + 1;
    corners++;
    if (n.into) into++;
    if (n.crest) crest++;
    straights.push(n.index - prevEnd);
    prevEnd = n.index + n.length;
    seq.push(k);
  }
  for (let i = 0; i < st.bank.length; i++) maxBank = Math.max(maxBank, Math.abs(st.bank[i]));
  const km = (st.finishIndex - st.startIndex) / 1000;
  const r = rateRoad(st);
  const want = spec.levels;
  if (want) {
    levelled++;
    if (want.twist === r.twist && want.hills === r.hills) onLevel++;
  }
  const rated = `T${r.twist} E${r.hills}${want && (want.twist !== r.twist || want.hills !== r.hills) ? ` (asked T${want.twist} E${want.hills})` : ''}`;
  const moments = new Set(notes.filter((n) => n.moment).map((n) => Math.round(n.index / 400))).size;
  momentTotal += moments;
  calmTotal += st.calm.length;
  landmarks += st.landmarks.length;
  console.log(`${spec.id.padEnd(18)} ${spec.biome.padEnd(9)} ${rated.padEnd(6)}  ${(notes.length / km).toFixed(1).padStart(5)} corners/km  ${ms.toFixed(0).padStart(5)} ms  ${st.town ? 'village' : '       '} m${moments} c${st.calm.length}  ${seq.slice(0, 18).join(' ')}`);
}
straights.sort((a, b) => a - b);
const q = (f: number) => straights[Math.floor(f * (straights.length - 1))];
console.log('\ncorner mix:', Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${((100 * v) / corners).toFixed(1)}%`).join('  '));
console.log(`linked (into): ${((100 * into) / corners).toFixed(1)}%  over crest: ${((100 * crest) / corners).toFixed(1)}%`);
console.log(`straights m: p10 ${q(0.1)} p50 ${q(0.5)} p90 ${q(0.9)} p99 ${q(0.99)} max ${q(1)}`);
console.log(`moments/stage ${(momentTotal / specs.length).toFixed(2)}  breathers/stage ${(calmTotal / specs.length).toFixed(2)}  landmarks/stage ${(landmarks / specs.length).toFixed(2)}`);
console.log(`max bank ${(Math.atan(maxBank) * 57.3).toFixed(1)}°  avg build ${(total / specs.length).toFixed(0)} ms  slow ${slow}`);
if (levelled) console.log(`on its level: ${onLevel}/${levelled}`);
