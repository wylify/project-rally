// Compares what is drawn of the generated works (src/siteWorksMesh.ts) with what the
// wheels feel (src/worksFloors.ts), on real stages: every floor is drawn at its height,
// the land does not stick out of one, nothing drawn stands in the way that is not loose.
//   deno run -A --unstable-sloppy-imports scripts/works-look.ts [seeds=6] [from=0] [seed=N] [land=ironworks]
import './headless-dom.ts';
import * as THREE from 'three';
import { applySeason } from '../src/seasons.ts';
import { ROAD_LIFT } from '../src/ground.ts';
import { envOf } from '../src/siteKit.ts';
import { WorksMesh } from '../src/siteWorksMesh.ts';
import { insideOf } from '../src/siteLevels.ts';
import { areaY } from '../src/siteGround.ts';
import { SITE_KINDS } from '../src/sites.ts';
import { Stage } from '../src/stage.ts';
import { biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

/** Is there any land at (x, z), or is it cut open over something dug (worksCut.ts)? */
function landDrawn(st: Stage, x: number, z: number): boolean {
  const c = st.worksCut?.cell(Math.floor(x / 2.5), Math.floor(z / 2.5));
  if (!c) return true;
  const [u, v] = [x / 2.5 - Math.floor(x / 2.5), z / 2.5 - Math.floor(z / 2.5)];
  return c.pieces.some((p) => {
    // (A sliver nobody sees, as in under-check.ts.)
    if (Math.abs(p.reduce((q, a, k) => q + a[0] * p[(k + 1) % p.length][1] - p[(k + 1) % p.length][0] * a[1], 0)) < 2e-3) return false;
    let [neg, pos] = [false, false];
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length];
      const s = (b[0] - a[0]) * (v - a[1]) - (b[1] - a[1]) * (u - a[0]);
      if (s < -1e-6) neg = true;
      if (s > 1e-6) pos = true;
    });
    return !(neg && pos);
  });
}
const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const [SEEDS, FROM, ONLY] = [Number(text('seeds', '6')), Number(text('from', '0')), Number(text('seed', '-1'))];
const NAMES = Deno.args.includes('names');
let faults = 0;
let works = 0, spots = 0;
const parts: [number, string][] = [];
const totals: number[] = [];
for (const biome of text('land', '') ? [text('land', '')] : Object.keys(SITE_KINDS))
  for (let q = 0; q < (ONLY >= 0 ? 1 : SEEDS); q++) {
    const seed = ONLY >= 0 ? ONLY : 1000 + (q + FROM) * 7919;
    const spec = withLevels(specFromSeed(seed, { biome }));
    const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
    for (const s of st.sites) {
      works++;
      const m = new WorksMesh(s.works, s.buildings, envOf(st.biome), { from: { x: st.xs[s.a], z: st.zs[s.a] }, smoke: false, land: (x, z) => st.groundAt(x, z) });
      m.ready();
      parts.push([m.slowest, `${biome} ${seed} ${s.kind} ${m.slow.sort((a, b) => b[1] - a[1])[0] ?? ''}`]);
      totals.push(m.spent);
      for (const h of m.halls) h.prepare(0);
      m.group.updateMatrixWorld(true);
      // All triangles by the square they lie over; flat ones apart.
      const flat = new Map<number, number[][]>(), all = new Map<number, number[][]>();
      const v = new THREE.Vector3();
      const put = (g: Map<number, number[][]>, t: number[]) => {
        for (let i = Math.floor(Math.min(t[0], t[3], t[6]) / 4); i <= Math.floor(Math.max(t[0], t[3], t[6]) / 4); i++)
          for (let j = Math.floor(Math.min(t[2], t[5], t[8]) / 4); j <= Math.floor(Math.max(t[2], t[5], t[8]) / 4); j++) {
            const k = i * 65536 + j;
            const l = g.get(k);
            if (l) l.push(t);
            else g.set(k, [t]);
          }
      };
      const halls = new Set(m.halls.map((h) => h.group as THREE.Object3D));
      const visit = (o: THREE.Object3D) => {
        // (Of a building the finest level only; no light, no smoke.)
        if (halls.has(o)) {
          const best = o.children.filter((c) => c.type === 'Group');
          // (A ferry's deck and a passage of containers are drawn as goods.)
          if (best.length) visit(best[best.length - 1]);
          return;
        }
        const mesh = o as THREE.Mesh;
        const p = mesh.isMesh && !mesh.geometry.userData.keep ? mesh.geometry.getAttribute('position') : null;
        if (p && mesh.renderOrder <= 1 && mesh.geometry.index && !(mesh as unknown as THREE.InstancedMesh).isInstancedMesh) {
          const ix = mesh.geometry.index.array;
          const w = new Float64Array(p.count * 3);
          for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p as THREE.BufferAttribute, i).applyMatrix4(mesh.matrixWorld).toArray(w, i * 3);
          for (let i = 0; i < ix.length; i += 3) {
            const t = [0, 1, 2].flatMap((k) => [w[ix[i + k] * 3], w[ix[i + k] * 3 + 1], w[ix[i + k] * 3 + 2]]);
            if (NAMES) t.push(mesh.geometry.getAttribute('aCell')?.getX(ix[i]) ?? -1, new THREE.Color().fromBufferAttribute(mesh.geometry.getAttribute('color') as THREE.BufferAttribute, ix[i]).getHex(THREE.LinearSRGBColorSpace));
            put(all, t);
            const a = [t[3] - t[0], t[4] - t[1], t[5] - t[2]], b = [t[6] - t[0], t[7] - t[1], t[8] - t[2]];
            const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
            if (Math.abs(n[1]) > 0.9 * Math.hypot(...n)) put(flat, t);
          }
        }
        for (const c of o.children) visit(c);
      };
      visit(m.group);
      const say = (name: string, list: string[]) => {
        if (list.length < 1) return;
        faults++;
        console.log(`FAULT ${biome} ${seed} ${s.kind} ${name}: ${list.length} · ${list.slice(0, 4).join(' | ')}`);
      };
      const heights = (x: number, z: number): number[] => {
        const out: number[] = [];
        for (const t of flat.get(Math.floor(x / 4) * 65536 + Math.floor(z / 4)) ?? []) {
          const d = (t[5] - t[8]) * (t[0] - t[6]) + (t[6] - t[3]) * (t[2] - t[8]);
          if (Math.abs(d) < 1e-9) continue;
          const a = ((t[5] - t[8]) * (x - t[6]) + (t[6] - t[3]) * (z - t[8])) / d, b = ((t[8] - t[2]) * (x - t[6]) + (t[0] - t[6]) * (z - t[8])) / d;
          if (a >= -1e-6 && b >= -1e-6 && a + b <= 1 + 1e-6) out.push(a * t[1] + b * t[4] + (1 - a - b) * t[7]);
        }
        return out;
      };
      const none: string[] = [], land: string[] = [], way: string[] = [], hidden: string[] = [];
      for (const a of s.works.areas) {
        const [xs, zs] = [a.poly.map((p) => p[0]), a.poly.map((p) => p[1])];
        for (let x = Math.min(...xs) + 0.7; x < Math.max(...xs); x += 2.7)
          for (let z = Math.min(...zs) + 0.7; z < Math.max(...zs); z += 2.7) {
            if (!insideOf(a.poly, x, z, -0.5)) continue;
            // (A ferry's car deck is drawn with the ship: siteKitHarbor.ts.)
            if (a.inside >= 0 && s.buildings.some((b) => b.id === a.inside && b.type === 'ferry')) continue;
            spots++;
            const y = areaY(a, x, z);
            // (Where the wheels run on another floor just over this one, that one counts.)
            const top = s.floors!.at(x, z, y + 0.1);
            const h = heights(x, z);
            if (!h.some((e) => Math.abs(e - top - ROAD_LIFT) < 0.1)) none.push(`${a.kind} ${a.id} in ${a.inside} level ${a.level ?? 0} at ${x.toFixed(0)}, ${z.toFixed(0)}: ${h.length ? (h.reduce((p, e) => (Math.abs(e - top) < Math.abs(p - top) ? e : p)) - top).toFixed(2) : 'nothing'}`);
            // (Planks over what is leapt over lie above the deck on purpose.)
            const leapt = s.jumps.some((j) => Math.hypot(st.xs[j] - x, st.zs[j] - z) < 16);
            if (!leapt && h.some((e) => e > top + ROAD_LIFT + 0.1 && e < top + 1.6) && s.works.wear.some((w) => Math.abs(w[1] - top) < 0.5 && Math.hypot(w[0] - x, w[2] - z) < 1.2)) hidden.push(`${a.kind} ${a.id} in ${a.inside} at ${x.toFixed(1)}, ${z.toFixed(1)}: ${h.map((e) => (e - top).toFixed(2)).join(' ')}`);
            if (st.groundAt(x, z) > y - 0.02 && (a.level ?? 0) <= 0 && landDrawn(st, x, z)) land.push(`${a.kind} ${a.id} in ${a.inside} by ${(st.groundAt(x, z) - y).toFixed(2)}`);
          }
      }
      // Anything drawn from knee to roof height of the car over the middle of the way.
      for (let i = s.a + s.gates[0]; i <= s.a + s.gates[1]; i++) {
        if (s.jumps.some((j) => Math.abs(i - j) < 9)) continue;
        const [x, y, z] = [st.xs[i], st.ys[i], st.zs[i]];
        const half = Math.min(st.hw[i] - 0.5, 2.4);
        let hit = '';
        for (const t of all.get(Math.floor(x / 4) * 65536 + Math.floor(z / 4)) ?? []) {
          if (Math.min(t[1], t[4], t[7]) > y + 3 || Math.max(t[1], t[4], t[7]) < y + 0.3) continue;
          for (let a = 0; a <= 6 && !hit; a++) for (let b = 0; a + b <= 6; b++) {
            const p = [0, 1, 2].map((k) => (t[k] * a + t[3 + k] * b + t[6 + k] * (6 - a - b)) / 6);
            if (p[1] > y + 0.3 && p[1] < y + 3 && Math.hypot(p[0] - x, p[2] - z) < half && Math.abs((p[0] - x) * st.dxs[i] + (p[2] - z) * st.dzs[i]) < 1) hit = `${i} (up ${(y - s.y).toFixed(1)}) at ${p.map((n) => n.toFixed(1)).join(', ')}, ${(p[1] - y).toFixed(1)} over it, ${Math.hypot(p[0] - x, p[2] - z).toFixed(1)} beside, piece ${(Math.max(t[1], t[4], t[7]) - Math.min(t[1], t[4], t[7])).toFixed(1)} high${NAMES ? ` tile ${t[9]} ${t[10]?.toString(16)} ${t.slice(0, 9).map((n) => n.toFixed(1))}` : ''}`;
          }
          if (hit) break;
        }
        if (hit) way.push(hit);
      }
      // (One spot is the very edge of a ramp's foot.)
      if (none.length > 1) say('floor not drawn where the wheels run', none);
      say('drawn over a floor on the way', hidden);
      say('land over a floor', land);
      say('drawn in the way', way);
      m.dispose();
    }
  }
parts.sort((a, b) => b[0] - a[0]);
totals.sort((a, b) => b - a);
console.log(`${works} works, ${spots} spots on floors; building ${totals[totals.length >> 1]?.toFixed(0)} ms, at most ${totals[0]?.toFixed(0)}; slowest parts ${parts.slice(0, 4).map(([t, n]) => `${t.toFixed(0)} ms ${n}`).join(' | ')}`);
console.log(faults ? `${faults} FAULTS` : 'no faults');
Deno.exit(faults ? 1 : 0);
