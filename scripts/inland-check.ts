// The inland kinds of works (src/worksInland.ts) laid out many times over: does
// each come out at all and as itself, is the way free of what they set up, and
// what passes over it high enough, do their landmarks find room, is each fast
// somewhere, and how do they differ from each other.
//   deno run -A --unstable-sloppy-imports scripts/inland-check.ts [seeds=10] [from=0] [kind=] [v]

import { siteColliders } from '../src/siteSolids.ts';
import { planSite, toLocal } from '../src/sites.ts';
import type { SiteKind } from '../src/siteTypes.ts';
import { INLAND_SPACES } from '../src/worksInlandSpaces.ts';
import { overOf } from '../src/worksInlandShapes.ts';
import { lift, padY, terraceHeights } from '../src/worksGround.ts';
import { LEAD, planWorks, spacesOf } from '../src/worksPlan.ts';
import { wayTime } from '../src/worksRoute.ts';

const arg = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const [SEEDS, FROM, V] = [Number(arg('seeds', '10')), Number(arg('from', '0')), Deno.args.includes('v')];
const NEW: SiteKind[] = ['power', 'foundry', 'cement', 'mill', 'sawmill', 'modern', 'ruin', 'railyard'];
const KINDS = arg('kind', '') ? [arg('kind', '') as SiteKind] : [...NEW, 'quarry' as SiteKind, 'steelworks' as SiteKind];
let faults = 0;
const report = (name: string, bad: string[], note: string) => {
  faults += bad.length ? 1 : 0;
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name.padEnd(22)} ${bad.length ? `${bad.length} bad · ${bad.slice(0, V ? 60 : 6).join(' | ')}` : note}`);
};
const none: string[] = [], hit: string[] = [], low: string[] = [], open: string[] = [], bare: string[] = [];
const used: Record<string, number> = {};
let works = 0;
for (const kind of KINDS) {
  const T0 = performance.now();
  const pace: number[] = [], top: number[] = [], ins: number[] = [], own: number[] = [];
  let [marks, far] = [0, 0];
  for (let q = FROM; q < FROM + SEEDS; q++) {
    const len = [520, 760, 1050, 1500, 2000][q % 5];
    const o = { seed: 7001 + q * 104729, len, mirror: q % 2 === 1, hills: q % 3 === 1, inland: true };
    const tag = `${kind} ${q}`;
    const w = planWorks({ kind, ...o });
    if (!w) { none.push(tag); continue; }
    works++;
    const { L, way } = w;
    const names = spacesOf(L);
    for (const n of names) used[n] = (used[n] ?? 0) + 1;
    own.push(names.filter((n) => INLAND_SPACES[n] && n !== 'rockCut' && n !== 'ledge').length / names.length);
    const s = planSite(kind, o)!;
    if (s.past.open.length) open.push(`${tag} ${s.past.open[0].toFixed(1)} s`);
    // Its things at their heights on level land.
    const c = w.closed;
    const H = terraceHeights({ pads: L.pads, terraces: L.terraces, ties: L.ties, digs: L.digs }, () => 0);
    const all = lift(c.parts, H);
    const ys = way.xs.map((x, i) => padY(L.pads[c.parts.on[i]], H, x, way.zs[i]) + way.up[i]);
    const solid = siteColliders(all, true).filter((b) => b.kind === 'wall' || b.kind === 'house');
    for (const b of solid)
      for (let i = LEAD; i < way.xs.length - LEAD; i += 1) {
        const [x, z] = [way.xs[i], way.zs[i]];
        if (Math.abs(x - b.x) + Math.abs(z - b.z) > 40 || (b.y0 ?? -1e9) > ys[i] + 1.7 || (b.y1 ?? 1e9) < ys[i] + 0.25) continue;
        let d: number;
        if (b.box) {
          const e = b.box;
          const [dx, dz] = [x - e.cx, z - e.cz];
          d = Math.hypot(Math.max(0, Math.abs(dx * e.ux + dz * e.uz) - e.hw), Math.max(0, Math.abs(-dx * e.uz + dz * e.ux) - e.hd));
        } else d = Math.hypot(x - b.x, z - b.z) - b.r;
        if (d < 2.55 && INLAND_SPACES[L.used[L.pts[way.next[i]].space]]) { const m = `${tag} ${L.used[L.pts[way.next[i]].space]}`; if (!hit.some((h) => h.startsWith(m))) hit.push(`${m} at ${i}: ${d.toFixed(1)} m`); break; }
      }
    for (const g of all.goods) {
      const e = overOf(g);
      if (e) for (let i = 0; i < way.xs.length; i++) {
        const l = toLocal(g, way.xs[i], way.zs[i]);
        if (Math.abs(l.x) < e.hw + way.hw[i] && Math.abs(l.z) < e.hd + way.hw[i] && g.y + e.y - ys[i] < 4.7 && g.y + e.y - ys[i] > -2) { low.push(`${tag} ${g.k} ${(g.y + e.y - ys[i]).toFixed(1)} m over ${i}`); break; }
      }
    }
    const m = L.used.filter((u) => u === '~mark').length;
    marks += m;
    if (NEW.includes(kind) && !m) bare.push(tag);
    const t = wayTime(way, () => 0.85);
    pace.push(((way.xs.length - LEAD) / t.t[way.xs.length - 1]) * 3.6);
    if (len > 800) { top.push(Math.max(...t.v.slice(LEAD + 30, -LEAD - 30)) * 3.6); far++; }
    ins.push(c.halls.reduce((a, h) => a + h.b - h.a, 0) / way.xs.length);
    if (V) console.log(`     ${tag} ${way.xs.length} m ${names.join(' ')}`);
  }
  const mean = (v: number[]) => v.reduce((a, x) => a + x, 0) / Math.max(1, v.length);
  console.log(`     ${kind.padEnd(11)} ${mean(pace).toFixed(0)} km/h (${Math.min(...pace).toFixed(0)}-${Math.max(...pace).toFixed(0)}), ${top.filter((v) => v > 105).length} of ${far} large ones over 105, ${(mean(ins) * 100).toFixed(0)} % under a roof, ${(mean(own) * 100).toFixed(0)} % own spaces, ${(marks / SEEDS).toFixed(1)} landmarks, ${((performance.now() - T0) / SEEDS).toFixed(0)} ms each`);
}
report('laid out', none, `${works} works`);
report('way clear', hit, 'nothing solid within 2.5 m of its middle');
report('room overhead', low, 'at least 4.7 m under all that crosses');
report('ways past', open, 'none open');
report('landmarks', bare, 'every inland kind has one');
const miss = Object.keys(INLAND_SPACES).filter((n) => !used[n]);
report('spaces used', arg('kind', '') ? [] : miss, Object.entries(used).filter(([n]) => INLAND_SPACES[n]).sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} ${k}`).join(', '));
console.log(faults ? `${faults} FAULTS` : 'no faults');
Deno.exit(faults ? 1 : 0);
