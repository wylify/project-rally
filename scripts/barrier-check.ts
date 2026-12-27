// Solid barriers of the works that make no sense: lines that cross each other, lie on top of each other, or run
// through goods, machines and buildings; and ways past the markers that are open.
//   deno run -A --unstable-sloppy-imports scripts/barrier-check.ts [works=40] [first=0] [list=12]
import { SITE_KINDS, scheduleSites } from '../src/sites.ts';
import { planWorks } from '../src/worksPlan.ts';
import { lift, terraceHeights } from '../src/worksGround.ts';

const arg = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const [WANT, LIST] = [Number(arg('works', '40')), Number(arg('list', '12'))];
type S = { a: number[]; b: number[]; m: number; kind: string; L: number };
const tally: Record<string, number> = {};
const seen: string[] = [];
const pairs: Record<string, number> = {};
let [n, segs, open, ms] = [0, 0, 0, 0];
for (let q = Number(arg('first', '0')); n < WANT; q++) {
  const biome = Object.keys(SITE_KINDS)[q % 2];
  const seed = 1000 + q * 7919;
  for (const { kind, o } of scheduleSites(seed, biome, 2200 + ((q * 811) % 2600), 0.7).sites) {
    const t0 = performance.now();
    const w = planWorks({ kind, ...o });
    ms += performance.now() - t0;
    if (!w) continue;
    n++;
    open += w.closed.open.length;
    const now = lift(w.closed.parts, terraceHeights({ pads: w.L.pads, terraces: w.L.terraces, ties: w.L.ties, digs: w.L.digs }, () => 0));
    const l: S[] = [];
    now.markers.forEach((m, i) => {
      if (!m.solid) return;
      for (let k = 1; k < m.pts.length; k++) {
        const [a, b] = [m.pts[k - 1], m.pts[k]];
        const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (L > 0.3) l.push({ a, b, m: i, kind: m.kind, L });
      }
    });
    segs += l.length;
    const hit = (what: string, x: number, z: number, more: string, pair: string) => {
      pairs[`${what} ${pair}`] = (pairs[`${what} ${pair}`] ?? 0) + 1;
      tally[what] = (tally[what] ?? 0) + 1;
      if ((tally[what] ?? 0) <= LIST) seen.push(`${what.padEnd(8)} ${biome} ${seed} ${kind} ${x.toFixed(0)},${z.toFixed(0)} ${more}`);
    };
    for (let i = 0; i < l.length; i++) {
      for (let j = i + 1; j < l.length; j++) {
        const [p, r] = [l[i], l[j]];
        if (p.m === r.m || Math.abs(p.a[1] - r.a[1]) > 1.2) continue;
        const [ux, uz] = [(p.b[0] - p.a[0]) / p.L, (p.b[2] - p.a[2]) / p.L];
        const [vx, vz] = [(r.b[0] - r.a[0]) / r.L, (r.b[2] - r.a[2]) / r.L];
        const [dx, dz] = [r.a[0] - p.a[0], r.a[2] - p.a[2]];
        const det = ux * vz - uz * vx;
        if (Math.abs(det) > 0.2) {
          const s = (dx * vz - dz * vx) / det;
          const t = (dx * uz - dz * ux) / det;
          const over = (q: number, L: number) => Math.min(q, L - q);
          // (How far each sticks out past the other, on its shorter side.)
          const o2 = Math.min(over(s, p.L), over(t, r.L));
          if (o2 > 0.5) hit(o2 > 2.5 ? 'cross X' : 'cross +', p.a[0] + ux * s, p.a[2] + uz * s, `${p.kind}/${r.kind} out ${over(s, p.L).toFixed(1)} and ${over(t, r.L).toFixed(1)} of ${p.L.toFixed(1)} and ${r.L.toFixed(1)}`, `${p.kind}/${r.kind} ${kind}`);
        } else {
          const side = Math.abs(dx * uz - dz * ux);
          const [e, f] = [dx * ux + dz * uz, (r.b[0] - p.a[0]) * ux + (r.b[2] - p.a[2]) * uz];
          const lap = Math.min(p.L, Math.max(e, f)) - Math.max(0, Math.min(e, f));
          if (side < 1.2 && lap > 1) hit('double', p.a[0], p.a[2], `${p.kind}/${r.kind} ${lap.toFixed(1)} m, ${side.toFixed(2)} apart`, `${p.kind}/${r.kind} ${kind}`);
        }
      }
      const p = l[i];
      const things = [...now.goods.filter((g) => g.solid).map((g) => ({ ...g, n: g.k })), ...now.machines.filter((m) => m.kind !== 'crane').map((g) => ({ ...g, n: g.kind })), ...now.props.map((g) => ({ ...g, n: g.kind }))];
      for (const g of things) {
        // (A bank of rubble runs into a heap as it should.)
        if (p.kind === 'berm' && g.n === 'heap') continue;
        if (Math.abs(g.y - p.a[1]) > 1.2) continue;
        let k = 0;
        for (let s = 0.25; s < p.L; s += 0.5) {
          const [x, z] = [p.a[0] + ((p.b[0] - p.a[0]) * s) / p.L - g.x, p.a[2] + ((p.b[2] - p.a[2]) * s) / p.L - g.z];
          const [c, e] = [Math.cos(g.rot), Math.sin(g.rot)];
          if (Math.abs(x * c - z * e) < g.w / 2 - 0.1 && Math.abs(x * e + z * c) < g.d / 2 - 0.1) k += 0.5;
        }
        if (k > 0.6) hit('through', g.x, g.z, `${p.kind} ${k} m of ${p.L.toFixed(1)} in ${g.n}`, `${p.kind}/${g.n}`);
      }
    }
  }
}
console.log(`${n} works, ${segs} lengths of barrier, ${open} open ways past, ${(ms / n).toFixed(1)} ms a plan`);
console.log(Object.entries(tally).map(([k, v]) => `${k}: ${v}`).join(' · '));
console.log(Object.entries(pairs).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, v]) => `${v} ${k}`).join(' | '));
console.log(seen.sort().join('\n'));
