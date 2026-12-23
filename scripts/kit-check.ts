// Checks the factory kit (src/siteKit*.ts) without a browser: many random
// buildings of every look, at every level of detail.
// - Nothing floats: every piece of a building touches the ground or another
//   piece that does.
// - Nothing stands in a lane or a road door, neither walls, structure nor contents.
// - The colliders match what is drawn and leave lanes and doors free as well.
// - Sunlight and lamplight land on something: never in a door, a hole or past the edge of a deck or a wall.
// - Cost: triangles per building, and what they add up to for a street.
// deno run -A --unstable-sloppy-imports scripts/kit-check.ts [buildings] [seed]
// (Run several seeds side by side to look at more of them.)

import { drawSite, envOf } from '../src/siteKit';
import { BIOMES } from '../src/biomes';
import { beamsOf } from '../src/siteBeams';
import { siteSolids, sitePlan } from '../src/siteKitPlan';
import { TH } from '../src/siteShell';
import { randomSites, samples } from '../src/siteSamples';
import { Skin } from '../src/siteSkin';
import type { SiteBuilding } from '../src/siteTypes';
import { blocked, floating, points, triangles } from './kit-pieces.ts';

const count = Number(Deno.args[0] ?? 40);
const seed = Number(Deno.args[1] ?? 5);
const env = envOf(BIOMES.find((b) => b.id === 'ironworks')!);
const flatLight = () => [1, 1, 1] as [number, number, number];
let faults = 0;
const fault = (b: SiteBuilding, what: string) => {
  faults++;
  if (faults <= 40) console.log(`FAULT ${b.id} ${b.look}/${b.roof} seed ${b.seed}: ${what}`);
};

const cost: Record<string, number[][]> = {};
const list = [...samples(), ...randomSites(count, seed)];
let slow = 0;
for (const b of list) {
  for (const lod of [0, 1, 2]) {
    const [sk, dec] = [new Skin(), new Skin()];
    const t0 = performance.now();
    drawSite(b, env, lod, sk, dec, flatLight);
    if (lod === 0) slow = Math.max(slow, performance.now() - t0);
    (cost[b.look] ??= [[], [], []])[lod].push(sk.triangles + dec.triangles);
    const [a, c] = [triangles(sk), triangles(dec)];
    if ([...sk.corners, ...dec.corners].some((v) => !Number.isFinite(v))) fault(b, `lod ${lod}: a corner is not a number`);
    // (Paint on walls hangs a few centimetres off them, so it is checked with what it is painted on.)
    for (const f of floating([...a, ...c])) fault(b, `lod ${lod}: ${f}`);
    // (Far off, where nobody can be near them, doors are closed by a dark board.)
    if (lod === 2) continue;
    const seen = new Set<string>();
    for (const t of [...a, ...c]) for (const [x, y, z] of points(t, 0.5)) {
      const w = blocked(b, x, y, z);
      if (!w || seen.has(w)) continue;
      seen.add(w);
      fault(b, `lod ${lod}: something in the ${w} at ${[x, y, z].map((v) => v.toFixed(1)).join(', ')}`);
    }
  }
  // Colliders, back in the building's frame.
  const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
  for (const q of siteSolids(b)) {
    const [dx, dz] = [q.x - b.x, q.z - b.z];
    const [x, z, rot] = [dx * c - dz * s, dx * s + dz * c, q.rot - b.rot];
    const [cr, sr] = [Math.cos(rot), Math.sin(rot)];
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const y of [q.y0 - b.y + 0.4, q.y1 - b.y - 0.05]) {
      const [a, d] = [i * q.hw, j * q.hd];
      const w = blocked(b, x + a * cr + d * sr, y, z - a * sr + d * cr);
      if (w) {
        fault(b, `collider ${q.kind} in the ${w} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
        break;
      }
    }
  }
}

// ---------------------------------------------------------------- light on nothing
{
  const suns: [number, number, number][] = [[0.5, 0.45, 0.6], [-0.7, 0.36, 0.3], [0.1, 0.9, -0.3], [0.6, 0.4, -0.7], [-0.2, 0.5, -0.8]];
  let [laid, hung, whole] = [0, 0, 0];
  const lit = list.filter((b) => b.lane || b.look === 'ruin' || b.doors.some((d) => d.road));
  for (const b of lit)
    for (const e of [...suns.map((sunDir) => ({ ...env, night: false, dull: false, sunDir })), { ...env, night: true }]) {
      const p = sitePlan(b);
      const [hw, hd] = [b.w / 2 - TH, b.d / 2 - TH];
      /** Is there something at a spot just off a surface that faces `n`? */
      const there = (q: number[], n: number[]): boolean => {
        if (n[1] > 0.5) {
          const deck = b.decks.some((d) => Math.abs(q[0] - d.x) < d.w / 2 + 0.02 && Math.abs(q[2] - d.z) < d.d / 2 + 0.02 && Math.abs(d.y0 - q[1]) < 0.1 && d.y0 === d.y1);
          return Math.abs(q[0]) < hw + 0.02 && Math.abs(q[2]) < hd + 0.02 && (q[1] < 0.1 || deck);
        }
        const w = p.walls.find((o) => o.side === (n[2] < -0.5 ? 0 : n[0] < -0.5 ? 1 : n[2] > 0.5 ? 2 : 3))!;
        const u = w.side % 2 ? q[2] : q[0];
        if ([...w.holes, ...w.cells].some((h) => u > h.u0 + 0.02 && u < h.u1 - 0.02 && q[1] > h.y0 + 0.02 && q[1] < h.y1 - 0.02)) return false;
        const top = [w.roof, w.top].every((l) => l.some((a, i) => i > 0 && u >= l[i - 1][0] - 0.02 && u <= a[0] + 0.02 && a[0] - l[i - 1][0] > 1e-6 && q[1] <= l[i - 1][1] + ((a[1] - l[i - 1][1]) * (u - l[i - 1][0])) / (a[0] - l[i - 1][0]) + 0.03));
        return top && q[1] > -0.02;
      };
      for (const m of beamsOf(p, e, b.rot).patches) {
        let bad = false;
        for (const q of m.pieces!) {
          const mid = [0, 1, 2].map((k) => q.pts.reduce((s, c) => s + c[k], 0) / q.pts.length);
          for (const c of q.pts) for (const t of [0, 0.5, 0.97]) {
            laid++;
            bad ||= !there([0, 1, 2].map((k) => mid[k] + (c[k] - mid[k]) * t), q.n);
          }
          if (q.at.some(([x, y]) => Math.abs(x) > 1.001 || Math.abs(y) > 1.001)) fault(b, 'light from beside its opening');
        }
        if (bad) fault(b, 'light on nothing');
        // As it was before the pieces: the outline laid flat on what its middle met.
        whole++;
        let off = 0;
        for (const x of [-0.7, -0.35, 0, 0.35, 0.7]) for (const y of [-0.7, -0.35, 0, 0.35, 0.7]) {
          const c = [0, 1, 2].map((k) => m.c[k] + m.u[k] * x + m.v[k] * y);
          if (Math.abs(c[0]) < hw && Math.abs(c[2]) < hd && c[1] > 0 && c[1] < b.h && !there(c, m.n)) off++;
        }
        if (off) hung++;
      }
    }
  console.log(`Light: ${laid} spots of it all on floor, deck or wall. Laid whole, ${hung} of ${whole} patches would hang partly over nothing.`);
}
console.log(`${list.length} buildings, three levels of detail each. Slowest near one: ${slow.toFixed(0)} ms.`);
for (const [look, l] of Object.entries(cost)) {
  const f = (a: number[]) => `${Math.round(a.reduce((x, y) => x + y, 0) / a.length)} (most ${Math.max(...a)})`;
  console.log(`  ${look.padEnd(9)} near ${f(l[0])}  street ${f(l[1])}  far ${f(l[2])} triangles`);
}
console.log(faults ? `${faults} FAULTS` : 'kit-check ok: nothing floats, lanes and road doors are clear.');
Deno.exit(faults ? 1 : 0);
