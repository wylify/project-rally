// Picks the fixed stages of the era-2 landscapes (WP6): builds many candidate seeds,
// scores them, and prints the best trio per landscape (one compact, one core and
// outskirts, one long). Run per landscape:
//   deno run -A --unstable-sloppy-imports scripts/era2-pick.ts ironworks [seeds=1500] [season=summer] [long=pearls|crescendo|any]
// Seeds are spread per landscape (no two landscapes share a seed).
import { Stage } from '../src/stage.ts';
import { biomeById, defaultLevels, specFromSeed, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import { familySpec, rollPace } from '../src/districts.ts';
import type { Season } from '../src/biomes.ts';

const id = Deno.args[0];
const N = Number(Deno.args[1] ?? 1500);
const season = (Deno.args[2] ?? 'summer') as Season;
const longShape = Deno.args[3] ?? 'any';
const b = biomeById(id);
const OFFSET = ['ironworks', 'docks', 'touge', 'sakura'].indexOf(id) * 1000003;
const japan = b.family === 'japan';

type Slot = 'compact' | 'core' | 'long';
interface Cand {
  seed: number;
  slot: Slot;
  shape: string;
  km: number;
  mean: number;
  core: number;
  districts: string[];
  distinct: number;
  twist: number;
  hills: number;
  feats: Record<string, number>;
  calls: number;
  score: number;
}

const FEATS = japan ? ['torii', 'sheds', 'gutters', 'dykes', 'ladder'] : ['halls', 'pads', 'rails', 'raised'];

function slotOf(shape: string, len: number): Slot | null {
  if (shape === 'compact') return len <= 2800 ? 'compact' : null;
  if (shape === 'core') return 'core';
  if ((shape === 'pearls' || shape === 'crescendo') && (longShape === 'any' || longShape === shape)) return len >= 3700 ? 'long' : null;
  return null;
}

const cands: Cand[] = [];
const per: Record<Slot, number> = { compact: 0, core: 0, long: 0 };
for (let seed = 1; seed <= N; seed++) {
  const s0 = seed * 37 + 5 + OFFSET;
  const f = familySpec(s0, b, season);
  const slot = slotOf(rollPace(s0, b), f.length);
  if (!slot || per[slot] >= 160) continue;
  per[slot]++;
  const spec = withLevels(specFromSeed(s0, { biome: id, season }, ERA));
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  const fu = st.fullness!;
  const y = st.yards;
  const feats: Record<string, number> = japan
    ? { torii: y?.torii.length ?? 0, sheds: y?.sheds.length ?? 0, gutters: y?.gutters.length ?? 0, dykes: y?.dykes.length ?? 0, ladder: st.switchbacks ? 1 : 0 }
    : { halls: y?.halls.length ?? 0, pads: y?.pads.length ?? 0, rails: y?.rails.length ?? 0, raised: y?.raised.length ?? 0 };
  let sum = 0;
  let core = 0;
  for (const d of fu.density) {
    sum += d;
    if (d >= 0.65) core++;
  }
  const kinds = fu.districts.map((d) => d.kind);
  const lv = spec.levels!;
  const c: Cand = {
    seed: s0,
    slot,
    shape: fu.shape,
    km: (st.finishIndex - st.startIndex) / 1000,
    mean: sum / fu.density.length,
    core: core / fu.density.length,
    districts: kinds,
    distinct: new Set(kinds).size,
    twist: lv.twist,
    hills: lv.hills,
    feats,
    calls: st.notes.filter((n) => n.kind).length,
    score: 0,
  };
  // Own score: variety of districts (no repeats) and the road features it carries.
  let sc = c.distinct * 2 - (kinds.length - c.distinct) * 3;
  for (const k of FEATS) sc += Math.min(2, feats[k]) * 1.5 + (feats[k] ? 1.5 : 0);
  if (slot === 'compact') sc += c.mean * 6 - Math.abs(c.km - 2.5) * 2;
  if (slot === 'core') sc -= Math.max(0, c.km - 4.0) * 2;
  if (slot === 'core') sc += (c.core > 0.3 && c.core < 0.6 ? 3 : 0) + (kinds.length >= 2 ? 2 : 0);
  if (slot === 'long') sc += (c.km > 3.9 ? 2 : 0) + (kinds.length >= 3 ? 3 : 0);
  c.score = sc;
  cands.push(c);
}

const top = (slot: Slot, n: number) => cands.filter((c) => c.slot === slot).sort((a, b) => b.score - a.score).slice(0, n);
const show = (c: Cand) =>
  `${String(c.seed).padStart(7)} ${c.shape.padEnd(9)} ${c.km.toFixed(2)}km mean ${c.mean.toFixed(2)} core ${(c.core * 100).toFixed(0).padStart(2)}% T${c.twist}E${c.hills} ${JSON.stringify(c.feats)} [${c.districts.join(' ')}] score ${c.score.toFixed(1)}`;

console.log(`== ${id} season ${season}: ${cands.length} candidates (${JSON.stringify(per)})`);
for (const slot of ['compact', 'core', 'long'] as Slot[]) {
  console.log(`-- ${slot}`);
  for (const c of top(slot, 8)) console.log(show(c));
}

// Best trio: own scores plus how much the three cover together.
const A = top('compact', 12);
const B = top('core', 12);
const C = top('long', 12);
let best: { t: Cand[]; s: number } | null = null;
for (const a of A)
  for (const bb of B)
    for (const c of C) {
      const t = [a, bb, c];
      let s = t.reduce((x, k) => x + k.score, 0);
      for (const k of FEATS) if (t.some((x) => x.feats[k])) s += id === 'sakura' && k === 'dykes' ? 7 : 4;
      if (id === 'sakura') s += t.filter((x) => x.feats.dykes).length * 2;
      s += new Set(t.flatMap((x) => x.districts)).size * 1.5;
      s += new Set(t.map((x) => x.twist)).size * 2 + new Set(t.map((x) => x.hills)).size * 2;
      if (new Set(t.map((x) => x.shape)).size < 3 && new Set(t.map((x) => x.shape)).size < 2) s -= 5;
      if (!best || s > best.s) best = { t, s };
    }
console.log(`== best trio (${best?.s.toFixed(1)})`);
for (const c of best?.t ?? []) console.log(show(c));
