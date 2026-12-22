// The drawn ground beside stone streets, on stages and endless roads alike (stone-ground.ts, town-audit.ts):
// ground over the paving, and ground drawn well under where the car drives with nothing drawn over it.
import './_headless.ts';
import { boxesMeet, hasFront, toLocal, townLog } from '../src/townKit.ts';
import { Nippon } from '../src/nippon.ts';
import { GB } from '../src/structures.ts';
import { SURF } from '../src/atlas.ts';
import { pavingAt } from '../src/stonePaving.ts';
import { inChannel } from '../src/nipponStream.ts';

const CELL = 2.5;
const R = 0.5;
const PAVED = new Set<number>([SURF.STONE, SURF.CONCRETE]);
type Mesh_ = { geometry?: { getAttribute(n: string): { array: ArrayLike<number>; count: number } | undefined; index: { array: ArrayLike<number> } | null }; isInstancedMesh?: boolean };
type Group_ = { traverse(f: (o: Mesh_) => void): void };
// deno-lint-ignore no-explicit-any
export type Road_ = any;

/** The height grid's own value at a grid point (as laid, before it is lowered for drawing). */
export function gridOf(t: Road_): (x: number, z: number) => number {
  if (t.nx) return (x, z) => t.height[Math.round((z - t.oz) / CELL) * t.nx + Math.round((x - t.ox) / CELL)];
  return (x, z) => t.sample('height', x, z);
}
/** The drawn terrain at (x, z). */
export function drawnOf(t: Road_): (x: number, z: number) => number {
  const g = gridOf(t), ox = t.ox ?? 0, oz = t.oz ?? 0;
  const memo = new Map<number, number>();
  const V = (a: number, b: number) => {
    const key = (a + 1e5) * 1e6 + b + 1e5;
    let y = memo.get(key);
    if (y === undefined) {
      const x = ox + a * CELL, z = oz + b * CELL;
      y = g(x, z);
      if (t.meshY) y = t.meshY(x, z, y) as number;
      memo.set(key, y);
    }
    return y;
  };
  const oi = Math.round(ox / CELL), oj = Math.round(oz / CELL);
  const cells = new Map<number, { ys: Float32Array; whole: boolean } | null>();
  return (x, z) => {
    const gx = (x - ox) / CELL, gz = (z - oz) / CELL, i = Math.floor(gx), j = Math.floor(gz), tx = gx - i, tz = gz - j;
    const key = (i + 1e5) * 1e6 + j + 1e5;
    let c = cells.get(key);
    if (c === undefined) cells.set(key, (c = t.fineGround?.cell(i + oi, j + oj) ?? null));
    if (c) {
      const n = c.whole ? 1 : Math.sqrt(c.ys.length) - 1;
      const p = Math.min(n - 1, Math.floor(tx * n)), q = Math.min(n - 1, Math.floor(tz * n)), u = tx * n - p, v = tz * n - q;
      const [A, B, C, D] = [c.ys[q * (n + 1) + p], c.ys[q * (n + 1) + p + 1], c.ys[(q + 1) * (n + 1) + p], c.ys[(q + 1) * (n + 1) + p + 1]];
      return u + v <= 1 ? A + (B - A) * u + (C - A) * v : D + (C - D) * (1 - u) + (B - D) * (1 - v);
    }
    const A = V(i, j), B = V(i + 1, j), C = V(i, j + 1), D = V(i + 1, j + 1);
    return tx + tz <= 1 ? A + (B - A) * tx + (C - A) * tz : D + (C - D) * (1 - tx) + (B - D) * (1 - tz);
  };
}

// TAG=1: which function drew each piece (slow).
const tags = new Map<string, string>();
const tagKey = (x: number, z: number) => `${x.toFixed(1)},${z.toFixed(1)}`;
if (Deno.env.get('TAG')) {
  const triW = GB.prototype.triW;
  GB.prototype.triW = function (a, b, c, hex, k) {
    const at = (new Error().stack ?? '').split('\n').slice(2, 9).map((l) => l.trim().split(' ')[1]).filter((n) => n && !/GB\.|^file/.test(n));
    tags.set(tagKey((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3), at.slice(0, 3).join('<'));
    return triW.call(this, a, b, c, hex, k);
  };
}

/** Builds the set pieces over samples [a, b] and gives their meshes. */
export function builtOver(t: Road_, biome: Road_, seed: number, a: number, b: number): Set<Group_> {
  const out = new Set<Group_>();
  townLog.on = true;
  townLog.flights.length = 0;
  townLog.things.length = 0;
  const sp = new Nippon(t, biome, seed) as Road_;
  for (let i = a; i < b + 200; i += 40) {
    sp.update(0.016, Math.min(i, t.length - 1), { x: 0, y: 0, z: 0 });
    sp.forEachBuilt((s: { group: Group_ }) => out.add(s.group));
  }
  townLog.on = false;
  return out;
}

export function groundFaults(t: Road_, groups: Iterable<Group_>, a: number, b: number): { stone: number; slivers: string[]; pits: string[] } {
  const mesh = drawnOf(t);
  const slivers: string[] = [], pits: string[] = [];
  const found: { x: number; y: number; z: number; down: boolean; text: string }[] = [];
  const cover = new Map<number, number[]>();
  const ck = (i: number, j: number) => (i + 1e5) * 1e6 + j + 1e5;
  const out = (x: number, z: number, i: number) => t.distanceToRoad(x, z) - t.halfAt(i);
  let stone = 0;
  for (let i = a; i < b; i++) if (t.pavedAt?.(i)) stone++;
  for (const g of groups) g.traverse((m) => {
    const pos = m.geometry?.getAttribute('position'), cell = m.geometry?.getAttribute('aCell');
    if (!pos || m.isInstancedMesh) return;
    const P = pos.array, ix = m.geometry!.index?.array, n = ix ? ix.length : pos.count;
    for (let q = 0; q + 2 < n; q += 3) {
      const [A, B, C] = [0, 1, 2].map((k) => (ix ? ix[q + k] : q + k) * 3);
      const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], vx = P[C] - P[A], vy = P[C + 1] - P[A + 1], vz = P[C + 2] - P[A + 2];
      const ny = Math.abs(uz * vx - ux * vz), l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
      if (l < 1e-4 || ny / l < 0.4) continue;
      const cx = (P[A] + P[B] + P[C]) / 3, cz = (P[A + 2] + P[B + 2] + P[C + 2]) / 3;
      const i = t.nearestIndex(cx, cz);
      if (i < a - 40 || i >= b + 40 || t.distanceToRoad(cx, cz) > t.halfAt(i) + 26) continue;
      // What it covers, seen from above.
      const x0 = Math.min(P[A], P[B], P[C]), x1 = Math.max(P[A], P[B], P[C]), z0 = Math.min(P[A + 2], P[B + 2], P[C + 2]), z1 = Math.max(P[A + 2], P[B + 2], P[C + 2]);
      for (let gi = Math.ceil(x0 / R - 0.15); gi <= x1 / R + 0.15; gi++) for (let gj = Math.ceil(z0 / R - 0.15); gj <= z1 / R + 0.15; gj++) {
        const px = gi * R - P[A], pz = gj * R - P[A + 2], det = ux * vz - uz * vx;
        const s = (px * vz - pz * vx) / det, r = (ux * pz - uz * px) / det;
        if (s < -0.02 || r < -0.02 || s + r > 1.02) continue;
        const k = ck(gi, gj);
        let h = cover.get(k);
        if (!h) cover.set(k, (h = []));
        h.push(P[A + 1] + s * uy + r * vy);
      }
      if (i < a || i >= b || !t.pavedAt?.(i)) continue;
      if (!cell || !PAVED.has(cell.array[A / 3]) || l < 0.3 || ny / l < 0.95 || t.distanceToRoad(cx, cz) > t.halfAt(i) + 9) continue;
      // (Under a flight of steps: each step's upper ones cover it.)
      if (townLog.things.some((o) => o.kind === 'flight' && boxesMeet(o.box, { x: cx, z: cz, rot: 0, hw: 0.05, hd: 0.05 }))) continue;
      const down = uz * vx - ux * vz < 0, cy = (P[A + 1] + P[B + 1] + P[C + 1]) / 3;
      let most = 0;
      for (const [p, s, r] of [[1 / 3, 1 / 3, 1 / 3], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8], [0.45, 0.45, 0.1], [0.45, 0.1, 0.45], [0.1, 0.45, 0.45]]) {
        const x = P[A] * p + P[B] * s + P[C] * r, y = P[A + 1] * p + P[B + 1] * s + P[C + 1] * r, z = P[A + 2] * p + P[B + 2] * s + P[C + 2] * r;
        most = Math.max(most, mesh(x, z) - y);
      }
      // (The foot of a house on a side street, standing in a slope.)
      if (l / 2 > 10 && Number.isNaN(pavingAt(t, cx, cz))) continue;
      // (The foot of a house standing in a slope: on a plot without a forecourt, or well inside a front one.)
      if (t.fabricIndex.plotsNear(cx, cz, 0).some((q: Road_) => q.row > 0 || !hasFront(q) || (q.kind === 'building' && Math.abs(toLocal(q, cx, cz).lz) < q.d / 2 - 1.5))) continue;
      if (l / 2 < 1.6 && most < 0.1 && Number.isNaN(pavingAt(t, cx, cz))) continue;
      if (most > 0.02 && most < 1) found.push({ x: cx, y: cy, z: cz, down, text: `over ${most.toFixed(2)} @${i} out ${out(cx, cz, i).toFixed(1)} surf ${cell.array[A / 3]} area ${(l / 2).toFixed(1)} plan ${(pavingAt(t, cx, cz) - (P[A + 1] + P[B + 1] + P[C + 1]) / 3).toFixed(2)} (${cx.toFixed(1)},${cz.toFixed(1)}) ${tags.get(tagKey(cx, cz)) ?? ''}` });
    }
  });
  // (The underside of a box: its top lies over it.)
  for (const f of found) if (!f.down || ![-1, 0, 1].some((p) => [-1, 0, 1].some((q) => cover.get(ck(Math.round(f.x / R) + p, Math.round(f.z / R) + q))?.some((h) => h > f.y + 0.03 && h < f.y + 1.2)))) slivers.push(f.text);
  // Dips: one per place.
  const seen = new Set<number>();
  for (let i = a; i < b; i += 1) {
    if (!t.pavedAt?.(i)) continue;
    for (const s of [-1, 1]) for (let o = 0.6; o < 20; o += 0.6) {
      const gi = Math.round((t.xs[i] - t.dzs[i] * s * (t.halfAt(i) + o)) / R), gj = Math.round((t.zs[i] + t.dxs[i] * s * (t.halfAt(i) + o)) / R);
      const x = gi * R, z = gj * R, ni = t.nearestIndex(x, z);
      if (ni < 0 || out(x, z, ni) < 0.3) continue;
      const y = t.heightAt(x, z), d = y - mesh(x, z);
      if (!(d > 0.35)) continue;
      if (t.creekHost && inChannel(t.creekHost, x, z, 0.4)) continue;
      // (Inside a house standing in a slope.)
      if (t.fabricIndex.plotsNear(x, z, 0).some((q: Road_) => q.kind === 'building')) continue;
      // (A slope down to the edge of paving that lies lower is no dip.)
      let near = false;
      for (let p = -2; p <= 2 && !near; p++) for (let q = -2; q <= 2 && !near; q++) near = !!cover.get(ck(gi + p, gj + q))?.some((h) => h > y - (p || q ? 2 : 0.35) && h < y + 9);
      if (near) continue;
      const k = ck(Math.round(x / 6), Math.round(z / 6));
      if (seen.has(k)) continue;
      seen.add(k);
      pits.push(`dip ${d.toFixed(2)} @${ni} out ${out(x, z, ni).toFixed(1)} (${x.toFixed(1)},${z.toFixed(1)})`);
    }
  }
  return { stone, slivers, pits };
}
