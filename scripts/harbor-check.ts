// The harbor's large goods as they are drawn (src/siteKitHarbor.ts), on works of their own:
// nothing of them hangs into the way or into the camera behind the car, nothing drawn at car height
// lets the car through, nothing solid is invisible; triangles of each.
//   deno run -A --unstable-sloppy-imports scripts/harbor-check.ts [n=10] [from=0] [len=600] [kind=terminal]
import './headless-dom.ts';
import { envOf } from '../src/siteKit.ts';
import { HARBOR_GOODS } from '../src/siteKitHarbor.ts';
import { LINER_GOODS } from '../src/siteKitHarborLiner.ts';
import { harborSolids } from '../src/worksHarborGoods.ts';
import { Skin } from '../src/siteSkin.ts';
import { planSite } from '../src/sites.ts';
import { BIOMES } from '../src/biomes.ts';
import { stream } from '../src/noise.ts';
import type { SiteKind } from '../src/siteTypes.ts';
const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const [N, FROM, KIND, LONG] = [Number(text('n', '10')), Number(text('from', '0')), text('kind', ''), Number(text('len', '600'))];
// deno-lint-ignore no-explicit-any
const env = envOf(BIOMES.find((b: any) => b.id === 'docks')! as any);
const tris: Record<string, [number, number, number]> = {};
const bad: Record<string, string[]> = {};
const add = (k: string, s: string) => (bad[k] ??= []).push(s);
let works = 0;
for (const kind of (KIND ? [KIND] : ['terminal', 'drydock', 'brickquay', 'ship']) as SiteKind[])
  for (let q = FROM; q < FROM + N; q++) {
    const s = planSite(kind, { seed: 31 + q * 7919, len: LONG + (q % 4) * 130, mirror: q % 2 === 1 });
    if (!s) { add('no works', `${kind} ${q}`); continue; }
    works++;
    if (s.past.open.length) add('a way past stays open', `${kind} ${q}: ${s.past.open}`);
    const cells = new Map<number, number[]>();
    s.xs.forEach((x, i) => { const k = Math.floor(x / 8) * 65536 + Math.floor(s.zs[i] / 8); (cells.get(k) ?? cells.set(k, []).get(k)!).push(i); });
    const near = (x: number, z: number, y: number): [number, number, number] => {
      let best: [number, number, number] = [99, -1, 0];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of cells.get((Math.floor(x / 8) + a) * 65536 + Math.floor(z / 8) + b) ?? []) {
        const dy = y - s.parts.up[i];
        // (Where a car leaps over the lift its way goes down on to it: the deck beside is a step up.)
        if (dy < (s.jumps.some((j) => i >= j - 2 && i <= j + 16) ? 0.8 : 0.5) || dy > 3.4) continue;
        const d = Math.hypot(s.xs[i] - x, s.zs[i] - z) - s.hw[i];
        if (d < best[0]) best = [d, i, dy];
      }
      return best;
    };
    for (const g of s.goods ?? []) {
      const draw = HARBOR_GOODS[g.k] ?? LINER_GOODS[g.k];
      if (!draw) continue;
      const [sk, dec] = [new Skin(), new Skin()];
      for (const t of [sk, dec]) t.at(g.x, g.y, g.z, g.rot);
      if (g.k === 'ferryin' || g.k === 'boxtunnel' || (LINER_GOODS[g.k] && g.y < 7)) sk.light = () => [1, 1, 1];
      draw({ sk, dec, env, light: null }, g, stream(g.seed, 0x91));
      const e = (tris[g.k] ??= [0, 0, 0]);
      e[0]++, (e[1] += sk.triangles + dec.triangles), (e[2] = Math.max(e[2], sk.triangles + dec.triangles));
      const geo = sk.geometry();
      if (!geo) continue;
      const P = geo.getAttribute('position').array, ix = geo.index!.array;
      let worst: [number, number, number] = [99, -1, 0];
      for (let t = 0; t < ix.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => ix[t + k] * 3);
        for (let u = 0; u <= 4; u++) for (let v = 0; u + v <= 4; v++) {
          const w = 4 - u - v;
          const at = (k: number) => (P[a + k] * u + P[b + k] * v + P[c + k] * w) / 4;
          const r = near(at(0), at(2), at(1));
          if (r[0] < worst[0]) worst = r;
        }
      }
      // (A ramp is driven on: a few metres ahead of any spot of it, it is higher.)
      if (worst[0] < -0.3 && !['shipramp', 'shiprise', 'shipleap', 'kicker', 'offramp'].includes(g.k)) add('drawn in the way', `${kind} ${q} ${g.k} ${(-worst[0]).toFixed(1)} m in at ${worst[1]}, ${worst[2].toFixed(1)} up`);
      // What is drawn between knee and roof has something solid about it, unless nobody gets there.
      if (g.solid && harborSolids(g)?.length === 0) add('nothing solid', `${kind} ${g.k}`);
    }
  }
console.log(`${works} works`);
console.log(Object.entries(tris).sort((a, b) => b[1][1] - a[1][1]).map(([k, [n, sum, most]]) => `${k}: ${n}, ${(sum / n).toFixed(0)} triangles each, at most ${most}; ${(sum / works).toFixed(0)} a works`).join('\n'));
for (const [k, l] of Object.entries(bad)) console.log(`FAULT ${k}: ${l.length}\n   ${l.slice(0, 8).join('\n   ')}`);
console.log(Object.keys(bad).length ? `${Object.keys(bad).length} FAULTS` : 'no faults');
Deno.exit(Object.keys(bad).length ? 1 : 0);
