// Checks the factory kit (src/siteKit*.ts) without a browser: many random
// buildings of every look, at every level of detail.
// - Nothing floats: every piece of a building touches the ground or another
//   piece that does.
// - Nothing stands in a lane or a road door, neither walls, structure nor contents.
// - The colliders match what is drawn and leave lanes and doors free as well.
// - Sunlight and lamplight land on something: never in a door, a hole or past the edge of a deck or a wall.
// - Buildings with floors (`floors`): every way has floor under it over its whole width, no floor has a gap
//   between its pieces and its openings, none is drawn in an opening.
// - Cost: triangles per building, and what they add up to for a street.
// deno run -A --unstable-sloppy-imports scripts/kit-check.ts [buildings] [seed] [share, as 1/3]
// (Run several seeds side by side to look at more of them.)

import { drawSite, envOf } from '../src/siteKit';
import { BIOMES } from '../src/biomes';
import { beamsOf } from '../src/siteBeams';
import { siteSolids, sitePlan } from '../src/siteKitPlan';
import { TH } from '../src/siteShell';
import { deepHall, randomSites, randomWorks, samples, typeSamples } from '../src/siteSamples';
import { Ground } from '../src/siteGround';
import { insideOf, isWorks, levelsOf, openingsIn, spiralAt } from '../src/siteLevels';
import { lanesOf } from '../src/siteKitPlan';
import { Skin } from '../src/siteSkin';
import type { SiteBuilding } from '../src/siteTypes';
import { blocked, floating, points, triangles } from './kit-pieces.ts';
import type { Tri } from './kit-pieces.ts';

const count = Number(Deno.args[0] ?? 40);
const seed = Number(Deno.args[1] ?? 5);
const env = envOf(BIOMES.find((b) => b.id === 'ironworks')!);
const flatLight = () => [1, 1, 1] as [number, number, number];
let faults = 0;
let [ways, spots] = [0, 0];

/** Floors as they are drawn, against the ways over them and the plain data. */
function floors(b: SiteBuilding, lod: number, tris: Tri[]): void {
  // By the metre, to find what lies over a spot.
  const grid = new Map<string, Tri[]>();
  for (const t of tris) for (let i = Math.floor(Math.min(t[0], t[3], t[6])); i <= Math.max(t[0], t[3], t[6]); i++) for (let j = Math.floor(Math.min(t[2], t[5], t[8])); j <= Math.max(t[2], t[5], t[8]); j++) {
    const k = `${i},${j}`;
    grid.get(k)?.push(t) ?? grid.set(k, [t]);
  }
  const heights = (x: number, z: number): number[] => (grid.get(`${Math.floor(x)},${Math.floor(z)}`) ?? []).flatMap((t) => {
    const d = (t[5] - t[8]) * (t[0] - t[6]) + (t[6] - t[3]) * (t[2] - t[8]);
    if (Math.abs(d) < 1e-9) return [];
    const u = ((t[5] - t[8]) * (x - t[6]) + (t[6] - t[3]) * (z - t[8])) / d;
    const v = ((t[8] - t[2]) * (x - t[6]) + (t[0] - t[6]) * (z - t[8])) / d;
    return u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001 ? [u * t[1] + v * t[4] + (1 - u - v) * t[7]] : [];
  });
  // ---- under the ways
  const off: string[] = [];
  for (const l of lanesOf(b)) for (let i = 0; i + 1 < l.pts.length; i++) {
    const [p, q] = [l.pts[i], l.pts[i + 1]];
    const L = Math.hypot(q.x - p.x, q.z - p.z);
    for (let s = 0; s <= L; s += 0.7) for (const o of [-0.9, 0, 0.9]) {
      const t = s / L;
      const [x, z] = [p.x + (q.x - p.x) * t + ((q.z - p.z) / L) * o * p.half, p.z + (q.z - p.z) * t - ((q.x - p.x) / L) * o * p.half];
      if (Math.abs(x) > b.w / 2 - 0.5 || Math.abs(z) > b.d / 2 - 0.5) continue;
      const y = p.y + (q.y - p.y) * t;
      if ((b.holes ?? []).some((h) => Math.abs(h.y - y) < 0.3 && Math.abs(x - h.x) < h.w / 2 && Math.abs(z - h.z) < h.d / 2)) continue;
      ways++;
      // (On a winding ramp the lane's straight pieces cut its corners: its own height counts.)
      const own = (b.spirals ?? []).flatMap((c) => {
        const a = Math.atan2(x - c.x, z - c.z);
        return [-2, -1, 0, 1, 2, 3].map((k) => (a + k * Math.PI * 2 - c.from) / c.turn).filter((k) => k >= 0 && k <= 1).map((k) => spiralAt(c, k).y).filter((h) => Math.abs(h - y) < 0.9);
      });
      if (!heights(x, z).some((h) => [y, ...own].some((g) => Math.abs(h - g - 0.03) < 0.09))) off.push(`${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
  if (off.length) fault(b, `lod ${lod}: ${off.length} spots of a way without floor, first ${off[0]}`);
  // ---- no gaps, nothing over openings
  const bad: string[] = [];
  levelsOf(b).forEach((l, i) => {
    for (let x = -b.w / 2 + 0.55; x < b.w / 2 - 0.5; x += 1.13) for (let z = -b.d / 2 + 0.55; z < b.d / 2 - 0.5; z += 1.17) {
      spots++;
      const [open, near] = [openingsIn(b, i).some((o) => insideOf(o.pts, x, z, -0.03)), openingsIn(b, i).some((o) => insideOf(o.pts, x, z, 0.03))];
      if (open !== near) continue;
      const there = heights(x, z).some((h) => Math.abs(h - l.y - 0.03) < 0.02);
      const ramp = b.decks.some((d) => Math.abs(x - d.x) < d.w / 2 && Math.abs(z - d.z) < d.d / 2) || (b.spirals ?? []).some((c) => Math.hypot(x - c.x, z - c.z) < c.r + c.half + 0.2);
      if (open ? there && !ramp : !there) bad.push(`${open ? 'floor in an opening' : 'gap'} at ${x.toFixed(1)}, ${l.y}, ${z.toFixed(1)}`);
    }
  });
  if (bad.length) fault(b, `lod ${lod}: ${bad.length} spots wrong, first ${bad[0]}`);
}
const fault = (b: SiteBuilding, what: string) => {
  faults++;
  if (faults <= 40) console.log(`FAULT ${b.id} ${b.type ?? ''} ${b.look}/${b.roof} seed ${b.seed}: ${what}`);
};

const cost: Record<string, number[][]> = {};
// (A third argument like 1/3 takes every third building only: shares run side by side.)
const [part, parts] = (Deno.args[2] ?? '1/1').split('/').map(Number);
const list = [...samples(), ...randomSites(count, seed), deepHall(100), ...typeSamples(1, seed * 7 + 33), ...randomWorks(count, seed)].filter((_, i) => i % parts === part - 1);
let slow = 0;
for (const b of list) {
  for (const lod of [0, 1, 2]) {
    const [sk, dec] = [new Skin(), new Skin()];
    const t0 = performance.now();
    const ground = new Ground();
    drawSite(b, env, lod, sk, dec, flatLight, [], { ground, inlays: [] });
    if (lod === 0) slow = Math.max(slow, performance.now() - t0);
    (cost[isWorks(b) ? `${b.type}*` : b.look] ??= [[], [], []])[lod].push(sk.triangles + dec.triangles + ground.triangles);
    const [a, c] = [triangles(sk), [...triangles(dec), ...triangles(ground)]];
    if (isWorks(b) && lod < 2) floors(b, lod, triangles(ground));
    if ([...sk.corners, ...dec.corners].some((v) => !Number.isFinite(v))) fault(b, `lod ${lod}: a corner is not a number`);
    // (Paint on walls hangs a few centimetres off them, so it is checked with what it is painted on.)
    for (const f of floating([...a, ...c], 0.25, b.basement)) fault(b, `lod ${lod}: ${f}`);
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
          const whole = isWorks(b) ? levelsOf(b).some((l, i) => Math.abs(l.y - q[1]) < 0.1 && !openingsIn(b, i).some((o) => insideOf(o.pts, q[0], q[2], -0.02))) : q[1] < 0.1;
          return Math.abs(q[0]) < hw + 0.02 && Math.abs(q[2]) < hd + 0.02 && (whole || deck);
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
console.log(`Floors: ${ways} spots of ways and ${spots} of floors looked at.`);
console.log(`${list.length} buildings, three levels of detail each. Slowest near one: ${slow.toFixed(0)} ms.`);
for (const [look, l] of Object.entries(cost)) {
  const f = (a: number[]) => `${Math.round(a.reduce((x, y) => x + y, 0) / a.length)} (most ${Math.max(...a)})`;
  console.log(`  ${look.padEnd(9)} near ${f(l[0])}  street ${f(l[1])}  far ${f(l[2])} triangles`);
}
console.log(faults ? `${faults} FAULTS` : 'kit-check ok: nothing floats, lanes and road doors are clear.');
Deno.exit(faults ? 1 : 0);
