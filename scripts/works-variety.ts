// How different the generated works are from each other: 200 of them as stages
// would get them (scheduleSites), compared by their spaces and their order, their
// size, levels, floors, length and pace; and a sheet of a dozen drawn from above.
//   deno run -A --unstable-sloppy-imports scripts/works-variety.ts [works=200] [sheet=docs/industry-handover/g1-maps.svg]

import { SITE_KINDS, scheduleSites } from '../src/sites.ts';
import { mapOf } from '../src/worksMap.ts';
import { LEAD, planWorks, type Works } from '../src/worksPlan.ts';
import { wayTime } from '../src/worksRoute.ts';

const arg = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const WANT = Number(arg('works', '200'));
const SHEET = arg('sheet', '');
let faults = 0;
const report = (name: string, bad: string[], note: string) => {
  faults += bad.length ? 1 : 0;
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name.padEnd(26)} ${bad.length ? `${bad.length} bad · ${bad.slice(0, 12).join(' | ')}` : note}`);
};

interface One { w: Works; stage: string; spaces: string[]; through: number; pace: number; indoors: number; len: number; wide: number }
const all: One[] = [];
for (let q = 0; all.length < WANT; q++) {
  const biome = Object.keys(SITE_KINDS)[q % 2];
  const seed = 1000 + q * 7919;
  for (const { kind, o } of scheduleSites(seed, biome, 2200 + ((q * 811) % 2600), 0.7).sites) {
    const w = planWorks({ kind, ...o });
    if (!w) continue;
    const n = w.way.xs.length;
    const { t } = wayTime(w.way, () => 0.85);
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const c of w.core) [x0, x1, z0, z1] = [Math.min(x0, c.x), Math.max(x1, c.x), Math.min(z0, c.z), Math.max(z1, c.z)];
    all.push({
      w, stage: `${biome} ${seed}`,
      spaces: w.L.used.filter((u) => u !== 'gate' && !u.startsWith('~')),
      through: new Set(w.closed.halls.map((h) => h.id)).size,
      indoors: w.closed.halls.reduce((a, h) => a + h.b - h.a, 0) / n,
      pace: ((n - LEAD) / t[n - 1]) * 3.6, len: n, wide: Math.max(x1 - x0, z1 - z0),
    });
  }
}
const name = (o: One) => `${o.stage} ${o.w.k.kind} ${o.len} m`;
const spread = (v: number[], d = 0) => { const s = [...v].sort((a, b) => a - b); const p = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(d); return `${p(0)} to ${p(1)}, middle half ${p(0.25)}-${p(0.75)}`; };
/** Pairs of spaces that follow each other: what a driver would know again. */
const steps = (o: One) => o.spaces.slice(1).map((s, i) => `${o.spaces[i]}>${s}`);
const common = (a: string[], b: string[]) => { const left = [...b]; return a.filter((x) => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i >= 0; }).length; };

// ---- no layout twice: two works of a kind with the same way on the map (turned over or not), whatever it is made of
/** The way as 24 points, from its start, heading up, its size taken out. */
const shape = (o: One, m: 1 | -1): number[] => {
  const { xs, zs } = o.w.way;
  const p = Array.from({ length: 24 }, (_, i) => Math.round((i / 23) * (xs.length - 1))).flatMap((i) => [(xs[i] * m) / o.len, zs[i] / o.len]);
  return p;
};
const apart = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / 24);
const twice: string[] = [];
let near = Infinity;
const shapes = all.map((o) => [shape(o, 1), shape(o, -1)]);
for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
  const d = Math.min(apart(shapes[i][0], shapes[j][0]), apart(shapes[i][1], shapes[j][0]));
  near = Math.min(near, d);
  if (d < 0.02 && all[i].w.k.kind === all[j].w.k.kind) twice.push(`${name(all[i])} like ${name(all[j])}: ${all[j].spaces.join(' ')}`);
}
report('no layout twice', twice, `${all.length} works, ${new Set(all.map((o) => o.w.k.kind + o.spaces.join(' '))).size} different orders of spaces; the two ways most alike lie ${(near * 100).toFixed(1)} % of their length apart`);

// ---- in one stage
const alike: string[] = [];
const shares: number[] = [];
const again: string[] = [];
for (let i = 0; i < all.length; i++)
  for (let j = i + 1; j < all.length && all[j].stage === all[i].stage; j++) {
    const [a, b] = [all[i], all[j]];
    const s = common(a.spaces, b.spaces) / Math.max(a.spaces.length, b.spaces.length);
    shares.push(s);
    if (s > 1 / 3) alike.push(`${name(a)} and ${name(b)} share ${(s * 100).toFixed(0)} %`);
    if (j === i + 1 && a.w.k.kind === b.w.k.kind) again.push(`${name(a)} then ${name(b)}`);
  }
report('two in one stage', alike, `${shares.length} pairs share ${spread(shares.map((s) => s * 100))} % of their spaces`);
report('neighbours', again, 'always of another kind');

// ---- anywhere
let pairs = 0, far = 0, most = 0, which = '';
for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
  const [a, b] = [steps(all[i]), steps(all[j])];
  if (Math.min(a.length, b.length) < 4) continue;
  const s = common(a, b) / Math.min(a.length, b.length);
  pairs++;
  far += s > 0.5 ? 1 : 0;
  if (s > most) (most = s), (which = `${name(all[i])} and ${name(all[j])}`);
}
report('runs of spaces', far > pairs * 0.002 ? [`${far} of ${pairs} pairs share over half of their steps`] : [], `${far} of ${pairs} pairs share over half of their steps; most alike of all pairs: ${(most * 100).toFixed(0)} % (${which})`);

// ---- spread
const stat = (label: string, f: (o: One) => number, least: number, d = 0) => {
  const v = all.map(f);
  report(label, Math.max(...v) - Math.min(...v) < least ? ['too even'] : [], spread(v, d));
};
stat('length (m)', (o) => o.len, 2000);
stat('buildings driven through', (o) => o.through, 9);
stat('across (m)', (o) => o.wide, 250);
stat('pace (km/h)', (o) => o.pace, 15);
{
  const big = all.filter((o) => o.len > 800);
  const top = big.map((o) => Math.max(...wayTime(o.w.way, () => 0.85).v.slice(LEAD + 30, -LEAD - 30)) * 3.6);
  console.log(`     over 105 km/h, works over 800 m: ${[...new Set(big.map((o) => o.w.k.kind))].map((k) => `${k} ${big.filter((o, i) => o.w.k.kind === k && top[i] > 105).length} of ${big.filter((o) => o.w.k.kind === k).length}`).join(', ')}`);
  for (const land of Object.keys(SITE_KINDS)) {
    const own = big.map((o, i) => [o, top[i]] as const).filter(([o]) => o.stage.startsWith(land));
    console.log(`     ${land}: ${own.filter(([, v]) => v > 105).length} of ${own.length} over 105; slower: ${own.filter(([, v]) => v <= 105).map(([o, v]) => `${o.w.k.kind} ${o.len} m ${v.toFixed(0)}`).join(', ')}`);
  }
  report('fast somewhere', top.filter((v) => v > 105).length < big.length * 0.75 ? [`too few: ${top.filter((v) => v > 105).length} of ${big.length}`] : [], `works over 800 m reach ${spread(top)} km/h; ${top.filter((v) => v > 105).length} of ${big.length} over 105`);
}
stat('under a roof (%)', (o) => o.indoors * 100, 40);
const count = <T extends string>(v: T[]) => Object.entries(v.reduce((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {} as Record<string, number>)).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
console.log(`     levels: ${count(all.map((o) => o.w.levels))}`);
console.log(`     kinds: ${count(all.map((o) => o.w.k.kind))}`);
for (const kind of new Set(all.map((o) => o.w.k.kind))) {
  const v = all.filter((o) => o.w.k.kind === kind);
  const mid = (f: (o: One) => number) => v.reduce((a, o) => a + f(o), 0) / v.length;
  console.log(`     ${kind.padEnd(11)} ${mid((o) => o.pace).toFixed(0)} km/h, ${(mid((o) => o.indoors) * 100).toFixed(0)} % under a roof, a corner every ${(mid((o) => o.len / Math.max(1, o.w.way.turns.length))).toFixed(0)} m, ${mid((o) => o.through / o.len * 1000).toFixed(1)} buildings a km`);
}
const used = count(all.flatMap((o) => o.spaces)).split(', ');
console.log(`     ${used.length} spaces: ${used.join(', ')}`);
const top = Math.max(...used.map((u) => Number(u.split(' ')[1]))) / all.reduce((a, o) => a + o.spaces.length, 0);
report('no space everywhere', top > 0.12 ? [`${used[0]} is ${(top * 100).toFixed(0)} % of all`] : [], `the commonest is ${(top * 100).toFixed(0)} % of all`);
report('ways past the markers', all.filter((o) => o.w.closed.open.length).map((o) => `${name(o)} saves ${o.w.closed.open[0].toFixed(1)} s`), `none saves over 2 s (${all.reduce((a, o) => a + o.w.closed.shut, 0)} shut)`);

// ---- the first look: what is met on the first 300 m, 20 stages of each landscape against each other
{
  const close: string[] = [];
  const like: number[] = [];
  for (const biome of Object.keys(SITE_KINDS)) {
    const first = Array.from({ length: 20 }, (_, q) => {
      const plan = scheduleSites(1000 + q * 7919, biome, 2200 + ((q * 811) % 2600), 0.7);
      const w = planWorks({ kind: plan.sites[0].kind, ...plan.sites[0].o })!;
      const front = w.closed.parts.buildings.slice(0, 3);
      const sp = w.L.used.filter((u) => u !== 'gate' && !u.startsWith('~'));
      return [w.k.kind, w.L.gates, sp[0], sp[1], front[0]?.type ?? '', front[0] ? `${front[0].look} ${front[0].roof}` : '', w.L.pads[0].kind, String(Math.round(plan.gaps[0] / 40)), w.closed.markers.join(' ')];
    });
    for (let i = 0; i < first.length; i++) for (let j = i + 1; j < first.length; j++) {
      const s = first[i].filter((v, k) => v === first[j][k]).length / first[i].length;
      like.push(s * 100);
      if (s > 0.7) close.push(`${biome} ${1000 + i * 7919} and ${1000 + j * 7919}: ${(s * 100).toFixed(0)} % (${first[i].join(', ')})`);
    }
    console.log(`     ${biome} starts: ${count(first.map((f) => f[0]))}; by ${count(first.map((f) => f[1]))}; first ${count(first.map((f) => f[2]))}`);
  }
  report('first 300 m', close, `of nine things a driver meets there, two stages of a landscape share ${spread(like)} %`);
}

if (SHEET) {
  // A dozen: of every kind the short, the middling and the long.
  const pick: One[] = [];
  for (const kind of new Set(all.map((o) => o.w.k.kind))) {
    const v = all.filter((o) => o.w.k.kind === kind).sort((a, b) => a.len - b.len);
    for (const q of [0.15, 0.55, 0.93]) pick.push(v[Math.floor(q * v.length)]);
  }
  const S = 400;
  const cells = pick.slice(0, 15).map((o, i) => `<g transform="translate(${(i % 5) * (S + 8)} ${Math.floor(i / 5) * (S + 44)})">${mapOf(o.w, S, `${o.w.k.name} (${o.stage})`)}</g>`);
  const [W, H] = [5 * (S + 8), 3 * (S + 44)];
  Deno.writeTextFileSync(SHEET, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">\n<rect width="${W}" height="${H}" fill="#fff"/>\n${cells.join('\n')}\n</svg>\n`);
  console.log(`     sheet: ${SHEET}`);
}
console.log(faults ? `${faults} FAULTS` : 'no faults');
Deno.exit(faults ? 1 : 0);
