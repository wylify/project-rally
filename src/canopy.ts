// Where tree crowns hang over the whole road (Japan's sakura), for the camera
// to duck under. The sakura that arch over the road are noted as they are
// dressed (nipponTrees.ts); no random draws, nothing here changes the world.

import { clamp, smoothstep } from './noise';

/** A tree with its trunk at (x, z), its crown reaching (ux, uz) from it. */
interface Crown {
  x: number;
  y: number;
  z: number;
  ux: number;
  uz: number;
}

interface Crowns {
  cells: Map<number, Crown[]>;
  seen: Set<number>;
  /** Cover per road sample, forgotten when a tree is added near. */
  cover: Map<number, number>;
}

const CELL = 16;
/** A crown in metres from the trunk: towards the road, back from it, and along it either way. */
const REACH = 8.2;
const BACK = 2.5;
const ALONG = 4.4;

const roads = new WeakMap<object, Crowns>();
const key = (x: number, z: number) => (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096;

export function noteCrown(road: object, x: number, y: number, z: number, yaw: number): void {
  let c = roads.get(road);
  if (!c) roads.set(road, (c = { cells: new Map(), seen: new Set(), cover: new Map() }));
  const id = Math.round(x * 2) * 100003 + Math.round(z * 2);
  if (c.seen.has(id)) return;
  c.seen.add(id);
  const k = key(x, z);
  let list = c.cells.get(k);
  if (!list) c.cells.set(k, (list = []));
  list.push({ x, y, z, ux: Math.cos(yaw), uz: -Math.sin(yaw) });
  c.cover.clear();
}

export interface CanopyRoad {
  xs: ArrayLike<number>;
  ys: ArrayLike<number>;
  zs: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
  halfAt(i: number): number;
}

/** Share (0..1) of the road's width under crowns at sample i. */
function across(c: Crowns, r: CanopyRoad, i: number): number {
  const x = r.xs[i];
  const z = r.zs[i];
  const hw = r.halfAt(i);
  const spans: [number, number][] = [];
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  for (let gx = cx - 1; gx <= cx + 1; gx++)
    for (let gz = cz - 1; gz <= cz + 1; gz++)
      for (const t of c.cells.get((gx + 4096) * 8192 + gz + 4096) ?? []) {
        if (Math.abs(t.y - r.ys[i]) > 2.5) continue;
        const dx = t.x - x;
        const dz = t.z - z;
        if (Math.abs(dx * r.dxs[i] + dz * r.dzs[i]) > ALONG) continue;
        // Lateral offsets (+ to the right) of the trunk and of the crown's two ends.
        const u = -dx * r.dzs[i] + dz * r.dxs[i];
        const reach = -t.ux * r.dzs[i] + t.uz * r.dxs[i];
        const p = u + reach * REACH;
        const q = u - reach * BACK;
        spans.push([Math.min(p, q), Math.max(p, q)]);
      }
  spans.sort((a, b) => a[0] - b[0]);
  let covered = 0;
  let at = -hw;
  for (const [a, b] of spans) {
    const lo = Math.max(a, at);
    const hi = Math.min(b, hw);
    if (hi > lo) {
      covered += hi - lo;
      at = hi;
    }
  }
  return covered / (2 * hw);
}

/** How much of a canopy (0..1) there is at sample i: the width covered, over 20 m of road,
 *  so a single tree doesn't count. */
export function canopyAt(road: CanopyRoad, i: number): number {
  const c = roads.get(road);
  if (!c) return 0;
  let v = c.cover.get(i);
  if (v !== undefined) return v;
  let sum = 0;
  let n = 0;
  for (let j = i - 10; j <= i + 10; j += 2, n++) {
    const k = clamp(j, 0, road.xs.length - 1);
    if (road.xs[k] !== undefined) sum += across(c, road, k);
  }
  c.cover.set(i, (v = smoothstep(0.62, 0.9, sum / n)));
  return v;
}

export const hasCanopy = (road: object): boolean => roads.has(road);
