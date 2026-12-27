// Where the sun falls into halls, for the car that drives through it (carLook.ts): each shaft that is drawn
// (siteBeams.ts) as a box in the world, turned so that a spot in it comes out between -1 and 1 both ways across
// and 0 to 1 along.

import type { Beam } from './siteBeams';
import { add, cross, dot, len } from './siteSkin';
import type { V } from './siteSkin';

export interface Shaft {
  /** Rows of the way in: across, across, along; the fourth number of each is added. */
  rows: [number[], number[], number[]];
  /** Half its width and height and its length (m). */
  size: V;
  /** Strength, about 1 for full sun. */
  k: number;
}

/** The sun's shafts among a hall's beams, for a hall that stands at (x, y, z), turned by `rot`. */
export function shaftsOf(beams: readonly Beam[], x = 0, y = 0, z = 0, rot = 0): Shaft[] {
  const [c, s] = [Math.cos(rot), Math.sin(rot)];
  const turn = (a: V): V => [a[0] * c + a[2] * s, a[1], -a[0] * s + a[2] * c];
  const out: Shaft[] = [];
  for (const b of beams) {
    if (b.k <= 0) continue;
    const [u, v, d] = [turn(b.u), turn(b.v), turn(b.d)];
    const o = add(turn(b.c), [x, y, z]);
    const vol = dot(u, cross(v, d));
    if (Math.abs(vol) < 1e-4) continue;
    const row = (n: V): number[] => {
      const q: V = [n[0] / vol, n[1] / vol, n[2] / vol];
      return [...q, -dot(q, o)];
    };
    out.push({ rows: [row(cross(v, d)), row(cross(d, u)), row(cross(u, v))], size: [len(u), len(v), len(d)], k: b.k });
  }
  return out;
}

const MOST = 700;
const roads = new WeakMap<object, Shaft[]>();

/** The shafts of the halls over a road itself, which are drawn a stretch at a time. An endless road forgets the oldest. */
export function addRoadShafts(road: object, list: Shaft[]): void {
  if (!list.length) return;
  const all = roads.get(road) ?? [];
  all.push(...list);
  if (all.length > MOST) all.splice(0, all.length - MOST);
  roads.set(road, all);
}
export const roadShafts = (road: object): readonly Shaft[] => roads.get(road) ?? [];

/** About how far a spot is from a shaft (m); 0 in it. */
export function outOf(s: Shaft, x: number, y: number, z: number): number {
  const at = (i: 0 | 1 | 2) => s.rows[i][0] * x + s.rows[i][1] * y + s.rows[i][2] * z + s.rows[i][3];
  const [a, b, t] = [at(0), at(1), at(2)];
  return Math.max(0, Math.abs(a) - 1) * s.size[0] + Math.max(0, Math.abs(b) - 1) * s.size[1] + Math.max(0, -t, t - 1) * s.size[2];
}
