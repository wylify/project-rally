// Trail ways: the other ways between smoke gates (src/trail/ways.ts), per
// trail: how many per km, of which kind, how much shorter or longer than the
// main line, and how steep their lanes get (along and across, on the ground
// the wheels drive), against the trail's limits (38% along, 26% across).
//   deno run -A --unstable-sloppy-imports scripts/trail-ways.ts [stages | seeds] [biomes] [code]
import { TrailTrack } from '../src/trail/track.ts';
import { TRAIL_STAGES, trailSpecFromSeed } from '../src/trail/specs.ts';
import { TRAIL_BIOMES } from '../src/trail/biomes.ts';
import { parseOptsCode, withTrailBuild } from '../src/trail/build.ts';
import { WAY_HALF } from '../src/trail/ways.ts';
import type { TrailSpec } from '../src/trail/types.ts';

const OPTS = { time: 'noon', weather: 'clear', sectorKm: 2, changing: false } as const;
const which = Deno.args[0] ?? 'stages';
const biomes = (Deno.args[1] ?? 'desert,moor,alpine,jungle').split(',');
const code = Deno.args[2] ?? 'G1';

function build(spec: TrailSpec): TrailTrack {
  const t = new TrailTrack(spec, OPTS);
  for (let k = 0; k < 2000 && !(t.complete && t.final >= t.length); k++) t.advance(t.length, 6000, performance.now() + 1e6);
  return t;
}

const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
let allA = 0, allX = 0;
function measure(t: TrailTrack, label: string): void {
  const km = (t.finishIndex - t.startIndex) / 1000;
  const kinds: Record<string, number> = {};
  let maxA = 0, maxX = 0, over = 0, n = 0;
  const rows: string[] = [];
  for (const w of t.ways) {
    kinds[w.kind] = (kinds[w.kind] ?? 0) + 1;
    let wa = 0, wx = 0;
    for (let k = 4; k + 4 < w.x.length; k += 2) {
      if (w.weight[k] < 0.5) continue;
      const i = w.from + k;
      const dz = t.dzs[i], dx = t.dxs[i];
      for (const q of [-WAY_HALF + 1.5, 0, WAY_HALF - 1.5]) {
        const h = (kk: number, qq: number) => t.heightAt(w.x[kk] + t.dzs[w.from + kk] * qq, w.z[kk] - t.dxs[w.from + kk] * qq);
        const d = Math.hypot(w.x[k + 4] - w.x[k], w.z[k + 4] - w.z[k]);
        const a = Math.abs(h(k + 4, q) - h(k, q)) / d;
        const x = Math.abs(t.heightAt(w.x[k] + dz * (q + 1), w.z[k] - dx * (q + 1)) - t.heightAt(w.x[k] + dz * (q - 1), w.z[k] - dx * (q - 1))) / 2;
        wa = Math.max(wa, a); wx = Math.max(wx, x); n++;
        if (a > 0.4 || x > 0.3) over++;
      }
    }
    maxA = Math.max(maxA, wa); maxX = Math.max(maxX, wx);
    let climbW = 0, climbM = 0;
    for (let k = 1; k < w.y.length; k++) climbW += Math.abs(w.y[k] - w.y[k - 1]);
    for (let i = w.from + 1; i <= w.to; i++) climbM += Math.abs(t.ys[i] - t.ys[i - 1]);
    rows.push(`    ${w.kind.padEnd(6)} @${w.from}-${w.to} ${(w.len - w.mainLen >= 0 ? '+' : '') + (w.len - w.mainLen).toFixed(0)} m, up+down ${climbW.toFixed(0)} vs ${climbM.toFixed(0)} m, steepest ${pct(wa)} along ${pct(wx)} across`);
  }
  allA = Math.max(allA, maxA); allX = Math.max(allX, maxX);
  console.log(`${label.padEnd(28)} ${t.ways.length} ways (${(t.ways.length / km).toFixed(2)}/km) ${JSON.stringify(kinds)} | steepest along ${pct(maxA)} across ${pct(maxX)}, ${n ? ((over / n) * 100).toFixed(2) : 0}% over 40/30`);
  if (Deno.env.get('ROWS')) console.log(rows.join('\n'));
  if (Deno.env.get('MISS')) console.log('    no way:', JSON.stringify(t.wayMisses));
}

if (which === 'stages') for (const spec of TRAIL_STAGES) measure(build(spec), spec.name);
else {
  const o = parseOptsCode(code)!;
  for (const b of TRAIL_BIOMES.filter((x) => biomes.includes(x.id)))
    for (const seed of which.split(',').map(Number)) measure(build(withTrailBuild(trailSpecFromSeed(seed, 0, { biome: b.id, lengthKm: 6 }), o.style, o.build)), `${code} ${b.id} ${seed}`);
}
console.log(`worst along ${pct(allA)}, across ${pct(allX)}`);
