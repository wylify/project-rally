// The fixed era-2 stages (WP6): prints their TRACKS lines and STAGE_LEVELS rows
// from the picked seeds, and (with `verify`) checks that the fixed stage in TRACKS
// builds the same road, pace and districts as its seed. The six industrial ones no longer do: a seed
// there lays its road through hand-made sites (src/sites.ts), the ready-made stages keep theirs until
// they are made anew. They are held to the road recorded in ROADS instead.
//   deno run -A --unstable-sloppy-imports scripts/era2-fixed.ts [verify]
import { Stage } from '../src/stage.ts';
import type { TrackSpec } from '../src/stage.ts';
import { TRACKS, biomeById, defaultLevels, specFromSeed, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import type { Season } from '../src/biomes.ts';

/** [id, name, biome, season, seed] */
export const PICKS: [string, string, string, Season, number][] = [
  ['ironworks-sprint', 'Slag Sprint', 'ironworks', 'autumn', 1744],
  ['ironworks-foundry', 'Foundry Crossing', 'ironworks', 'winter', 1411],
  ['ironworks-belt', 'Rust Belt Run', 'ironworks', 'summer', 10920],
  ['docks-dash', 'Dockyard Dash', 'docks', 'summer', 1023836],
  ['docks-harbor', 'Harborside Crossing', 'docks', 'autumn', 1015807],
  ['docks-quay', 'Quayside Finale', 'docks', 'spring', 1000230],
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

/** What the ready-made industrial stages build (docs/industry-handover/r1.md; v1.md: belt and harbor, whose calls for the
 *  bridges overhead moved with the bridges, the roads are the same). Changed on purpose only. */
const ROADS: Record<string, string> = {
  'ironworks-sprint': 'ec53d96f 2962 29 compact steelworks/railyard/warehouses',
  'ironworks-foundry': '3a0f228 4269 53 core scrapyard/steelworks/warehouses',
  'ironworks-belt': '1d951edc 4995 60 pearls railyard/estate/warehouses/steelworks',
  'docks-dash': '3f4323ce 3082 47 compact gasstation/containers/railyard/drydock',
  'docks-harbor': 'bb9437fb 4159 61 core railyard/quay/warehouses',
  'docks-quay': 'b9f72ecc 4816 54 crescendo drydock/fishmarket/quay',
};

/** Stages always driven at one time of day. */
const HOURS: Record<string, [string, string]> = { 'sakura-yukiakari': ['night', 'clear'], 'touge-kohaku': ['sunset', 'clear'] };

const r3 = (x: number, d = 1000) => Math.round(x * d) / d;
const round = (v: unknown, d = 1000): unknown => (typeof v === 'number' ? r3(v, d) : Array.isArray(v) ? v.map((x) => round(x, d)) : v);
const KEYS = ['length', 'twist', 'elevation', 'climb', 'width', 'town', 'farms', 'bridges', 'jumps', 'puddles', 'ditch', 'coast', 'surfaces', 'fords', 'tunnels', 'arches', 'viaducts', 'switchbacks', 'ladder', 'aqueducts', 'hilltop', 'ski', 'summit', 'pace', 'crossings', 'reverse'] as const;

function seeded(p: (typeof PICKS)[number]): TrackSpec {
  return specFromSeed(p[4], { biome: p[2], season: p[3] }, ERA);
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
  return `${h.toString(16)} ${st.xs.length} ${st.notes.length} ${f.shape} ${f.districts.map((d) => d.kind).join('/')}`;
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
    const own: string | undefined = ROADS[p[0]];
    const sa = own !== undefined ? null : new Stage(applySeason(biomeById(a.biome), a.season), a);
    const sb = new Stage(applySeason(biomeById(b.biome), b.season), b);
    const ha = sa ? hash(sa) : own!;
    const hb = hash(sb);
    const l = defaultLevels(t);
    const y = sb.yards;
    const feats = y ? `halls ${y.halls.length} pads ${y.pads.length} rails ${y.rails.length} raised ${y.raised.length} torii ${y.torii.length} sheds ${y.sheds.length} gutters ${y.gutters.length} dykes ${y.dykes.length} ladder ${sb.switchbacks ? sb.switchbacks.legs.length : 0} · ${((sb.finishIndex - sb.startIndex) / 1000).toFixed(2)} km` : '';
    console.log(`     ${feats}`);
    console.log(`${ha === hb ? 'same' : 'DIFF'} ${p[0].padEnd(18)} T${l.twist}E${l.hills} ${hb}${ha === hb ? '' : `\n     seed: ${ha}`}`);
    if (ha !== hb) bad++;
  }
  console.log(bad ? `${bad} differ` : 'all match their seeds (industrial: their recorded roads)');
  if (bad) Deno.exit(1);
} else {
  for (const p of PICKS) console.log(line(p));
  console.log('');
  for (const p of PICKS) {
    const l = defaultLevels(seeded(p));
    console.log(`  '${p[0]}': [${l.twist}, ${l.hills}],`);
  }
}
