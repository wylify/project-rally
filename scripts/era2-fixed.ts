// The fixed era-2 stages (WP6): prints their TRACKS lines and STAGE_LEVELS rows
// from the picked seeds, and (with `verify`) checks that the fixed stage in TRACKS
// builds the same road, works, pace and districts as its seed.
//   deno run -A --unstable-sloppy-imports scripts/era2-fixed.ts [verify]
import { Stage } from '../src/stage.ts';
import type { TrackSpec } from '../src/stage.ts';
import { TRACKS, biomeById, defaultLevels, specFromSeed, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import type { Season } from '../src/biomes.ts';

/** [id, name, biome, season, seed, what is set by hand]. The industrial ones run through hand-made
 *  works of chosen kinds (src/sites.ts): seeds picked with scripts/works-pick.ts and by looking at them. */
export const PICKS: [string, string, string, Season, number, Partial<TrackSpec>?][] = [
  ['ironworks-slag', 'Slag Sprint', 'ironworks', 'autumn', 1370, { length: 2700, sites: 0.7, works: ['steelworks'] }],
  ['ironworks-quarry', 'Deep Quarry', 'ironworks', 'summer', 1592, { length: 4300, sites: 0.74, works: ['quarry', 'cement'] }],
  ['ironworks-power', 'Powerhouse Night', 'ironworks', 'winter', 1333, { length: 4700, sites: 0.72, works: ['railyard', 'power', 'mill'] }],
  ['docks-drydock', 'Dry Dock Dash', 'docks', 'spring', 1185, { length: 2700, sites: 0.66, works: ['drydock'] }],
  ['docks-containers', 'Container Alley', 'docks', 'autumn', 1074, { length: 4300, sites: 0.68, works: ['terminal', 'brickquay'] }],
  ['docks-ferry', 'The Last Ferry', 'docks', 'summer', 1444, { length: 6400, sites: 0.76, works: ['terminal', 'brickworks', 'drydock', 'ship'] }],
  ['touge-momiji', 'Momiji Sprint', 'touge', 'autumn', 2007966],
  ['touge-shrine', 'Shrine Gate Pass', 'touge', 'spring', 2000936],
  ['touge-snow', 'Snow Country Touge', 'touge', 'winter', 2016735],
  ['sakura-hanami', 'Hanami Dash', 'sakura', 'spring', 3036052],
  ['sakura-lanes', 'Lantern Lanes', 'sakura', 'autumn', 3015628],
  ['sakura-paddies', 'Paddy Terraces', 'sakura', 'summer', 3010152],
  ['sakura-oldtown', 'Yukemuri Old Town', 'sakura', 'spring', 167],
  ['sakura-yukiakari', 'Yukiakari Onsen', 'sakura', 'winter', 59],
  ['touge-kohaku', 'Kohaku Valley', 'touge', 'autumn', 3042],
];

/** Stages always driven at one time of day. */
const HOURS: Record<string, [string, string]> = { 'ironworks-slag': ['golden', 'cloudy'], 'ironworks-quarry': ['noon', 'clear'], 'ironworks-power': ['night', 'clear'], 'docks-drydock': ['morning', 'fog'], 'docks-containers': ['night', 'precip'], 'docks-ferry': ['sunset', 'clear'], 'sakura-yukiakari': ['night', 'clear'], 'touge-kohaku': ['sunset', 'clear'] };

const r3 = (x: number, d = 1000) => Math.round(x * d) / d;
const round = (v: unknown, d = 1000): unknown => (typeof v === 'number' ? r3(v, d) : Array.isArray(v) ? v.map((x) => round(x, d)) : v);
const KEYS = ['length', 'twist', 'elevation', 'climb', 'width', 'town', 'farms', 'bridges', 'jumps', 'puddles', 'ditch', 'coast', 'surfaces', 'fords', 'tunnels', 'arches', 'viaducts', 'switchbacks', 'ladder', 'aqueducts', 'hilltop', 'ski', 'summit', 'pace', 'crossings', 'reverse', 'sites', 'works'] as const;

function seeded(p: (typeof PICKS)[number]): TrackSpec {
  const s = specFromSeed(p[4], { biome: p[2], season: p[3] }, ERA);
  // (The same climb per km on another length.)
  return p[5] ? { ...s, ...p[5], season: p[3], climb: Math.round((s.climb * (p[5].length ?? s.length)) / s.length) } : s;
}

function line(p: (typeof PICKS)[number]): string {
  const s = seeded(p);
  const o: Record<string, unknown> = {};
  for (const k of KEYS) {
    const v = (s as unknown as Record<string, unknown>)[k];
    if (v === undefined) continue;
    o[k] = round(v, k === 'surfaces' ? 1e6 : 1000);
  }
  const body = Object.entries(o)
    .map(([k, v]) => `${k}: ${k === 'pace' ? `'${v}'` : JSON.stringify(v).replace(/"/g, "'").replace(/'(\w+)':/g, '$1:').replace(/,/g, ', ').replace(/\[(-?[\d.]+), /g, '[$1, ')}`)
    .join(', ');
  return `  base({ id: '${p[0]}', name: '${p[1]}', biome: '${p[2]}', season: '${p[3]}', seed: ${p[4]}, ${body}${HOURS[p[0]] ? `, time: '${HOURS[p[0]][0]}', weather: '${HOURS[p[0]][1]}'` : ''} }),`;
}

function hash(st: Stage): string {
  let h = 2166136261;
  const mix = (x: number) => {
    h = Math.imul(h ^ (Math.round(x * 100) | 0), 16777619) >>> 0;
  };
  for (let i = 0; i < st.xs.length; i += 3) {
    mix(st.xs[i]);
    mix(st.zs[i]);
    mix(st.ys[i]);
  }
  for (const n of st.notes) {
    mix(n.index);
    mix(n.severity);
  }
  const f = st.fullness!;
  for (const d of f.districts) mix(d.from + d.to);
  for (const q of st.sites) mix(q.a + q.b + q.rects.length);
  return `${h.toString(16)} ${st.sites.map((q) => q.kind).join('/')} ${st.xs.length} ${st.notes.length} ${f.shape} ${f.districts.map((d) => d.kind).join('/')}`;
}

if (Deno.args[0] === 'verify') {
  let bad = 0;
  for (const p of PICKS) {
    const t = TRACKS.find((x) => x.id === p[0]);
    if (!t) {
      console.log(`${p[0]}: not in TRACKS`);
      bad++;
      continue;
    }
    const a = withLevels(seeded(p));
    const b = withLevels(t);
    const sa = new Stage(applySeason(biomeById(a.biome), a.season), a);
    const sb = new Stage(applySeason(biomeById(b.biome), b.season), b);
    const ha = hash(sa);
    const hb = hash(sb);
    const l = defaultLevels(t);
    const y = sb.yards;
    const feats = y ? `halls ${y.halls.length} pads ${y.pads.length} rails ${y.rails.length} raised ${y.raised.length} torii ${y.torii.length} sheds ${y.sheds.length} gutters ${y.gutters.length} dykes ${y.dykes.length} ladder ${sb.switchbacks ? sb.switchbacks.legs.length : 0} · ${((sb.finishIndex - sb.startIndex) / 1000).toFixed(2)} km` : '';
    console.log(`     ${feats}`);
    console.log(`${ha === hb ? 'same' : 'DIFF'} ${p[0].padEnd(18)} T${l.twist}E${l.hills} ${hb}${ha === hb ? '' : `\n     seed: ${ha}`}`);
    if (ha !== hb) bad++;
  }
  console.log(bad ? `${bad} differ` : 'all match their seeds');
  if (bad) Deno.exit(1);
} else {
  for (const p of PICKS) console.log(line(p));
  console.log('');
  for (const p of PICKS) {
    const l = defaultLevels(seeded(p));
    console.log(`  '${p[0]}': [${l.twist}, ${l.hills}],`);
  }
}
