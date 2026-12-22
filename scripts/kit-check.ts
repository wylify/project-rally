// Checks the factory kit (src/siteKit*.ts) without a browser: many random
// buildings of every look, at every level of detail.
// - Nothing floats: every piece of a building touches the ground or another
//   piece that does.
// - Nothing stands in a lane or a road door, neither walls, structure nor contents.
// - The colliders match what is drawn and leave lanes and doors free as well.
// - Cost: triangles per building, and what they add up to for a street.
// deno run -A --unstable-sloppy-imports scripts/kit-check.ts [buildings] [seed]
// (Run several seeds side by side to look at more of them.)

import { drawSite, envOf } from '../src/siteKit';
import { BIOMES } from '../src/biomes';
import { siteSolids } from '../src/siteKitPlan';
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
console.log(`${list.length} buildings, three levels of detail each. Slowest near one: ${slow.toFixed(0)} ms.`);
for (const [look, l] of Object.entries(cost)) {
  const f = (a: number[]) => `${Math.round(a.reduce((x, y) => x + y, 0) / a.length)} (most ${Math.max(...a)})`;
  console.log(`  ${look.padEnd(9)} near ${f(l[0])}  street ${f(l[1])}  far ${f(l[2])} triangles`);
}
console.log(faults ? `${faults} FAULTS` : 'kit-check ok: nothing floats, lanes and road doors are clear.');
Deno.exit(faults ? 1 : 0);
