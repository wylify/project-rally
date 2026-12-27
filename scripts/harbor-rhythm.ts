// How a harbor drives, over many works as stages would get them: the longest run of sharp turns
// with nothing fast between them, how much of a works is fast, and solid barriers that cross each
// other or stand in the open (with the space that put them down).
//   deno run -A --unstable-sloppy-imports scripts/harbor-rhythm.ts [works=200] [from=0] [show=6] [list=0]
import { scheduleSites } from '../src/sites.ts';
import { HARBOR } from '../src/worksHarborKinds.ts';
import { Lay } from '../src/worksLay.ts';
import { planWorks } from '../src/worksPlan.ts';
import { wayTime } from '../src/worksRoute.ts';

const num = (k: string, d: number) => Number(Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d);
const [WANT, FROM, SHOW, LIST] = [num('works', 200), num('from', 0), num('show', 6), num('list', 0)];
/** Sharp: over 50 degrees, tighter than 20 m. In a row: less than this much way between them (m). */
const [DEG, R, NEAR] = [50, 20, 70];
type P = { x: number; z: number };
// Who put a line down: read from the call stack.
const who = new WeakMap<object, string>();
const line = Lay.prototype.line;
Lay.prototype.line = function (this: Lay, ...a: Parameters<typeof line>) {
  const n = this.markers.length;
  line.apply(this, a);
  const s = (new Error().stack ?? '').split('\n').slice(2, 5).map((q) => q.match(/at (?:async )?(?:Object\.|_?Front\.)?(\w+) .*\/(\w+)\.ts/)).filter(Boolean).map((m) => `${m![2]}:${m![1]}`);
  for (const m of this.markers.slice(n)) who.set(m, s[0] ?? '?');
};
const cross = (a: P, b: P, c: P, d: P): [number, number] | null => {
  const [rx, rz, sx, sz] = [b.x - a.x, b.z - a.z, d.x - c.x, d.z - c.z];
  const k = rx * sz - rz * sx;
  if (Math.abs(k) < 1e-6) return null;
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / k, u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / k;
  return t > 0 && t < 1 && u > 0 && u < 1 ? [t, u] : null;
};
interface One { kind: string; seed: number; len: number; run: number; at: number; sharp: number; fast: number; pace: number; ms: number }
const all: One[] = [];
const crossings: Record<string, number> = {};
const examples: Record<string, string[]> = {};
let withCross = 0;
const ends: Record<string, number> = {};
for (let q = FROM; all.length < WANT; q++) {
  const seed = 1000 + (q * 2 + 1) * 7919;
  for (const { kind, o } of scheduleSites(seed, 'docks', 2200 + ((q * 811) % 2600), 0.7).sites) {
    const t0 = performance.now();
    const w = planWorks({ kind, ...o });
    if (!w || !HARBOR.has(kind)) continue;
    const ms = performance.now() - t0;
    // (Two quarters of one half circle are one turn.)
    const sharp = w.way.turns.filter((t) => Math.abs(t.deg) > DEG && t.r < R).reduce((l, t) => {
      const e = l[l.length - 1];
      if (e && t.from - e.from - e.len < 3 && t.deg * e.deg > 0) e.len = t.from + t.len - e.from;
      else l.push({ ...t });
      return l;
    }, [] as typeof w.way.turns);
    let run = 0, most = 0, at = 0;
    sharp.forEach((t, i) => {
      run = i && t.from - (sharp[i - 1].from + sharp[i - 1].len) < NEAR ? run + 1 : 1;
      if (run > most) (most = run), (at = t.from);
    });
    const { t, v } = wayTime(w.way, () => 0.85);
    const n = v.length;
    all.push({ kind, seed, len: n, run: most, at, sharp: sharp.length, fast: v.filter((s) => s * 3.6 > 80).length / n, pace: (n / t[n - 1]) * 3.6, ms });
    if (LIST) console.log(`${seed} ${kind} ${n} m, run ${most} @${at}, ${w.L.used.join(' ')}`);
    // Solid lines that cross, both going on over a metre beyond.
    const solid = w.L.markers.filter((m) => m.solid).flatMap((m) => m.pts.slice(1).map((b, i) => ({ m, i, a: { x: m.pts[i][0], z: m.pts[i][2] }, b: { x: b[0], z: b[2] }, y: m.pts[i][1] })));
    let any = false;
    for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
      const [A, B] = [solid[i], solid[j]];
      if (A.m === B.m || Math.abs(A.y - B.y) > 0.9) continue;
      const c = cross(A.a, A.b, B.a, B.b);
      if (!c) continue;
      const over = (s: typeof A, k: number) => { const l = Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z); return Math.min(s.i ? 99 : k * l, s.i < s.m.pts.length - 2 ? 99 : (1 - k) * l); };
      const [p, r] = [over(A, c[0]), over(B, c[1])];
      if (Math.min(p, r) < 1 && Math.max(p, r) < 99 && Math.min(p, r) < 0.8) continue;
      any = true;
      const k = [who.get(A.m) ?? 'close', who.get(B.m) ?? 'close'].sort().join(' x ');
      crossings[k] = (crossings[k] ?? 0) + 1;
      (examples[k] ??= []).push(`${seed} ${kind} (${(A.a.x + (A.b.x - A.a.x) * c[0]).toFixed(0)}, ${(A.a.z + (A.b.z - A.a.z) * c[0]).toFixed(0)})`);
    }
    withCross += any ? 1 : 0;
    // Lines on the ground with an end in the open: nothing solid within 2.2 m of it.
    const L = w.L;
    const off = (x: number, z: number, o: { x: number; z: number; rot: number }, hw: number, hd: number) => {
      const [dx, dz, c, n] = [x - o.x, z - o.z, Math.cos(o.rot), Math.sin(o.rot)];
      return Math.hypot(Math.max(0, Math.abs(dx * c - dz * n) - hw), Math.max(0, Math.abs(dx * n + dz * c) - hd));
    };
    const toLine = (x: number, z: number, a: P, b: P) => {
      const [p, r] = [b.x - a.x, b.z - a.z];
      const t = Math.max(0, Math.min(1, ((x - a.x) * p + (z - a.z) * r) / (p * p + r * r || 1)));
      return Math.hypot(x - a.x - p * t, z - a.z - r * t);
    };
    for (const m of L.markers) {
      if (!m.solid || !who.has(m) || Math.max(...m.pts.map((e) => Math.abs(e[1]))) > 0.2) continue;
      for (const e of [m.pts[0], m.pts[m.pts.length - 1]]) {
        const [x, z] = [e[0], e[2]];
        if (L.buildings.some((b) => off(x, z, b, b.w / 2, b.d / 2) < 2.2) || L.goods.some((g) => g.solid && off(x, z, g, g.w / 2, g.d / 2) < 2.2) || solid.some((o) => o.m !== m && toLine(x, z, o.a, o.b) < 2.2)) continue;
        if (w.way.xs.some((u, i) => Math.hypot(u - x, w.way.zs[i] - z) < w.way.hw[i] + 5)) { ends[who.get(m)! + ' (by the way)'] = (ends[who.get(m)! + ' (by the way)'] ?? 0) + 1; continue; }
        ends[who.get(m)!] = (ends[who.get(m)!] ?? 0) + 1;
      }
    }
  }
}
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const q = (v: number[], p: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * v.length))];
const row = (name: string, l: One[]) => {
  const runs = l.map((o) => o.run);
  console.log(`${name.padEnd(10)} ${String(l.length).padStart(4)} works  longest run of sharp turns: middle ${q(runs, 0.5)}, worst ${Math.max(...runs)}, over 3 in ${((runs.filter((r) => r > 3).length / l.length) * 100).toFixed(0)} %  sharp turns a km ${mean(l.map((o) => (o.sharp / o.len) * 1000)).toFixed(1)}  over 80 km/h ${(mean(l.map((o) => o.fast)) * 100).toFixed(0)} %, least ${(Math.min(...l.map((o) => o.fast)) * 100).toFixed(0)} %  pace ${mean(l.map((o) => o.pace)).toFixed(0)} km/h  ${mean(l.map((o) => o.ms)).toFixed(0)} ms, slowest ${Math.max(...l.map((o) => o.ms)).toFixed(0)}`);
};
row('all', all);
for (const k of new Set(all.map((o) => o.kind))) row(k, all.filter((o) => o.kind === k));
console.log(`worst: ${[...all].sort((a, b) => b.run - a.run).slice(0, SHOW).map((o) => `${o.seed} ${o.kind} ${o.run} @${o.at} of ${o.len}`).join(' | ')}`);
console.log(`crossing barriers in ${withCross} of ${all.length} works`);
for (const [k, n] of Object.entries(crossings).sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${String(n).padStart(4)}  ${k}   ${examples[k].slice(0, 2).join('; ')}`);
console.log(`ends in the open, by who put the line down: ${Object.entries(ends).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, n]) => `${k} ${n}`).join(', ')}`);
