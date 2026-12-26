// The shipyard's own spaces (worksHarbor.ts): down into a dry dock and round the
// ship on its blocks, through the ribs of one being built, between plates and
// parts of hulls.

import type { Front, HarborPlan, HarborSpace } from './worksHarbor';
import { pick } from './worksLay';
import { afloat, craneRails, gaps, offing, wOf } from './worksHarborSpaces';
import { fill } from './worksSpaces';
import type { FloorKind } from './siteTypes';

/** Parts of hulls, plates, sheds: what a yard is full of. */
function partsOf(F: Front, u0: number, v0: number, u1: number, v1: number): void {
  const { L } = F;
  const [W, D] = [u1 - u0, v1 - v0];
  if (Math.min(W, D) < 3) return;
  // (Large ground in pieces.)
  if (Math.max(W, D) > 30) {
    const t = L.n(0.42, 0.58);
    if (W > D) {
      partsOf(F, u0, v0, u0 + W * t - 0.8, v1);
      partsOf(F, u0 + W * t + 0.8, v0, u1, v1);
    } else {
      partsOf(F, u0, v0, u1, v0 + D * t - 0.8);
      partsOf(F, u0, v0 + D * t + 0.8, u1, v1);
    }
    return;
  }
  const q = L.r();
  if (Math.min(W, D) > 10 && q < 0.5) L.building(u0, v0, u1, v1, L.n(8, 14), { plain: true });
  else if (Math.min(W, D) > 7.5 && q < 0.85) {
    const along = D >= W;
    L.good('section', (u0 + u1) / 2, (v0 + v1) / 2, Math.min(12, along ? W : D), L.n(5, 8.5), Math.min(16, along ? D : W), along ? 0 : Math.PI / 2);
  } else fill(L, u0, v0, u1, v1, pick(['slabs', 'beams', 'tubes', 'slabs'], L.r()));
}

/** Down the ramp along the ship, round under its bow, and up on the other side. */
function dryDock(F: Front): boolean {
  const { L } = F;
  const H = L.n(6.6, 7.3);
  const run = H / 0.146;
  /** Half the way along either wall, and the ship's beam. */
  const half = 4.7;
  const beam = L.n(13.5, 16.5);
  const wide = 4 * half + beam + 7.4;
  const head = 5.6;
  const [u0, u1] = [15, F.W - head];
  if (u1 - u0 < run + 28) return false;
  const v0 = L.n(12, 17);
  const v1 = v0 + wide;
  const [a, b] = [v0 + half + 0.25, v1 - half - 0.25];
  const V = v1 + L.n(16, 24);
  if (!F.claim(V, -H - 0.8)) return false;
  // The dock: its own ground, cut open.
  L.pad(u0, v0, u1, v1, F.kind, { closed: true, bare: true });
  const p = L.on;
  F.ground(V, F.kind, [], 'chain');
  L.on = p;
  L.docks.push(L.rect(u0, v0, u1, v1));
  const deep: FloorKind = L.r() < 0.6 ? 'slab' : 'broken';
  const foot = u0 + run;
  L.floorAt(L.rect(u0, v0 + half * 2, u1, v1 - half * 2), -H, deep, -1, -1);
  for (const [e, f] of [[v0, v0 + half * 2], [v1 - half * 2, v1]]) L.floorAt(L.rect(foot, e, u1, f), -H, deep, -1, -1);
  // In its own frame: `x` along the dock from its landward end, the wall at y = v0 or v1.
  const E: [number, number][] = [[0, 0], [0.1, 0.035], [0.22, 0.14], [0.78, 0.86], [0.9, 0.965], [1, 1]];
  for (const [mid, wall, inner] of [[a, v0, v0 + half * 2], [b, v1, v1 - half * 2]] as const) {
    F.turned(0, mid, 90, () => L.ramp(-half - 0.25, u0, half + 0.25, foot, 0, -H, deep));
    // The wall it runs along, and the flank to the dock's floor with a rail on top.
    L.wall([[u0, wall], [foot, wall]], [0, 0], [0, -H]);
    L.wall([[foot, wall], [u1, wall]], [0, 0], [-H, -H]);
    for (let i = 0; i + 1 < E.length; i++) L.wall([[u0 + run * E[i][0], inner], [u0 + run * E[i + 1][0], inner]], [-H * E[i][1], -H * E[i + 1][1]], [-H, -H]);
    const s = inner > wall ? -1 : 1;
    L.line('concrete', E.map(([t]) => [u0 + run * t, inner + s * 0.22] as [number, number]), E.map(([, k]) => -H * k));
    // The rim: nobody drives in from the side.
    L.line('rail', [[u0 - 0.6, wall + (wall === v0 ? -0.25 : 0.25)], [u1 + 0.3, wall + (wall === v0 ? -0.25 : 0.25)]]);
  }
  L.wall([[u0, v0 + half * 2], [u0, v1 - half * 2]], [0, 0], [-H, -H]);
  L.wall([[u1, v0], [u1, v1]], [0, 0], [-H, -H]);
  L.line('rail', [[u0 - 0.3, v0 + half * 2 - 0.2], [u0 - 0.3, v1 - half * 2 + 0.2]]);
  L.line('rail', [[u1 + 0.3, v0 - 0.2], [u1 + 0.3, v1 + 0.2]]);
  // Its gate: a caisson, and nobody goes round over it.
  L.good('dockgate', (u1 + F.W) / 2 + 0.2, (v0 + v1) / 2, wide + 1, 1.1, head - 1.6, Math.PI / 2 + (L.s === 1 ? Math.PI : 0), 0);
  for (const v of [v0 - 3, v1 + 3]) L.line('concrete', [[u1 - 1, v], [F.W - 0.5, v]]);

  // The way: along one wall, a half circle under the bow, along the other.
  const R = (b - a) / 2;
  const turn = u1 - 4.4 - 1 - R;
  L.call('ramp', 'DOWN INTO DRY DOCK', 20, run);
  L.to(0, 3, 14, { hw: 4.2, up: 0 }).to(0, a, 11.5, { hw: 3.9 });
  L.to(u0, a, 14, { up: 0, hw: 3.9 }).to(foot, a, 14, { up: -H });
  L.to(turn + R, a, R, { up: -H, hw: 4 });
  L.call('narrows', 'ROUND BOW', 24, 40);
  L.to(turn + R, b, R).to(foot, b, 14, { up: -H, hw: 3.9 });
  L.call('ramp', 'RAMP UP OUT OF DOCK', 10, run);
  L.to(u0, b, 14, { up: 0 }).to(0, b, 11.5, { hw: 4 }).to(0, V - 2, 14, { hw: 4.2 });

  // The ship, its forefoot where the bend begins, the bow far out over the way.
  const m = (v0 + v1) / 2;
  const stern = u0 + 5;
  const fore = turn + Math.max(2.5, R - 8.5);
  // (Its bow, +z in its own frame, points to the water.)
  const bow = -Math.PI / 2;
  L.good('hull', (stern + fore) / 2, m, beam, 14.5, fore - stern, bow, -H);
  for (const s of [-1, 1]) {
    // Staging along it, blocks and shores under it.
    const [e, f] = [foot + 2, fore - 5];
    if (f - e > 7) L.good('staging', (e + f) / 2, m + s * (beam / 2 + 1.5), 1.3, 11.5, f - e, Math.PI / 2, -H);
    // More of it close by the ramp: whoever goes over the ramp's edge is thrown back, not wedged beside the ship.
    const [g, h] = [u0 + run * 0.2, foot + 1.6];
    L.good('staging', (g + h) / 2, m + s * (wide / 2 - half * 2 - 0.95), 1.3, H + 2.6, h - g, Math.PI / 2, -H);
    L.machine('sparks', L.n(stern + 8, fore - 6), m + s * (beam / 2 + 0.7), 1, 1, 2, -H + L.n(3, 6));
  }
  // Cranes on the rim, one on either side.
  for (const [v, s] of [[v0 - 5.2, -1], [v1 + 5.2, 1]] as const) {
    if (v < 5 || v > V - 5) continue;
    L.good('luff', L.n(u0 + 24, u1 - 12), v, 7, 30, 7, (s > 0 ? Math.PI : 0) + L.n(-0.5, 0.5));
  }
  // Nobody takes the short way from the ramp's top to its other end.
  const mid = L.n(-3, 3);
  L.building(-F.I + 2, a + 9, -5.5, b - 9, L.n(9, 13), { plain: true });
  L.good('slabpile', mid + 1, m - 4, 7.4, 1.5, 2.4);
  L.good('beams', mid, m + 3, 11.4, 1.3, 2.4);
  L.line('concrete', [[-5.5, m], [u0 - 0.6, m]]);
  partsOf(F, -F.I + 2, 1, -7, a - 8);
  partsOf(F, -F.I + 2, b + 9, -7, V - 1);
  // Along the dock, on the quay either side, before the next space.
  partsOf(F, 9, 1, F.W - 16, v0 - 9.5);
  partsOf(F, 9, v1 + 9.5, F.W - 16, V - 1);
  F.take(v0 - 6, v1 + 6);
  return F.leave(0, V);
}

/** Between the ribs of a ship on its slip, in at the open stern and out where the bow will be. */
function ribs(F: Front): boolean {
  const { L } = F;
  const d = L.n(46, 64);
  const lead = L.n(20, 28);
  const V = lead + d + L.n(22, 30);
  const u = L.n(5, 11) * (L.r() < 0.5 && F.I > 24 ? -1 : 1);
  if (!F.claim(V, -0.6)) return false;
  F.ground(V, F.kind, [], 'chain');
  const h = L.n(7.5, 9.5);
  L.call('narrows', 'THROUGH SHIP ON SLIP', 20, d);
  L.to(0, 3, 14, { hw: 4.4 }).to(0, 5, 24).to(u, lead - 3, 24, { hw: 3.7 });
  L.to(u, lead + d + 3, 24, { hw: 3.7 });
  const out = L.r() < 0.5 ? 0 : u;
  L.to(out, V - 3, 24, { hw: 4.4 });
  for (const s of [-1, 1]) {
    L.good('ribs', u + s * 5.9, lead + d / 2, 2.6, h, d, s * L.s === 1 ? Math.PI : 0);
    if (L.r() < 0.8) L.good('staging', u + s * 8.6, lead + d * L.n(0.35, 0.65), 1.3, h - 1.4, d * 0.5);
    L.machine('sparks', u + s * 7.2, lead + d * L.n(0.15, 0.85), 1, 1, 2, L.n(2, 5));
    L.line('concrete', [[u + s * 4.8, lead - 0.5], [u + s * 8.5, lead - 3]]);
  }
  L.good('luff', u + 17, lead + d * L.n(0.3, 0.7), 7, 30, 7, Math.PI / 2 + L.n(-0.6, 0.6));
  // (Clear of the way in and out as well, which come from the side.)
  partsOf(F, -F.I + 2, 1, Math.min(u - 11, -7), V - 1);
  partsOf(F, Math.max(u + 25, 8), 1, F.W - 15, V - 1);
  partsOf(F, Math.max(u + 11, 7), lead + d + 4, u + 23, V - 1);
  L.line('concrete', [[F.W - 15, V / 2], [F.W - 0.5, V / 2]]);
  return F.leave(out, V);
}

/** Square round the corners of what waits to be welded on. */
function plateYard(F: Front): boolean {
  const { L } = F;
  const half = 6.4;
  const [lo, hi] = [-F.I + 1, F.W - 16];
  const far = pick([L.n(25, 33), -L.n(25, 33)].filter((u) => u > lo + half + 3 && u < hi - half - 3), L.r());
  if (far === undefined) return false;
  const r = L.n(10, 13);
  const a = L.n(28, 40);
  const V = a + L.n(28, 42);
  if (!F.claim(V)) return false;
  F.ground(V, F.kind, [], 'chain');
  L.to(0, 3, 14, { hw: 4.4 }).to(0, a, r).to(far, a, r).to(far, V - 2, 14);
  partsOf(F, lo, 1, -half, a - half);
  partsOf(F, half, 1, hi, a - half);
  partsOf(F, lo, a + half, far - half, V - 1);
  partsOf(F, far + half, a + half, hi, V - 1);
  // The lane's two ends beyond the corners.
  for (const [p, q] of [[lo, Math.min(0, far) - half], [Math.max(0, far) + half, hi]]) if (q - p > 3) fill(L, p, a - half + 1.4, q, a + half - 1.4, pick(['slabs', 'tubes', 'beams'], L.r()));
  L.line('concrete', [[hi, V / 2], [F.W - 0.5, V / 2]]);
  return F.leave(far, V);
}

export const DOCK_SPACES: Record<string, HarborSpace> = {
  dryDock: { len: 260, W: 88, I: 20, put: dryDock },
  ribs: { len: 105, W: 50, I: 12, put: ribs },
  plateYard: { len: 95, W: 36, put: plateYard },
};

export const drydockFront: HarborPlan = {
  great: 'dryDock',
  W: [92, 122],
  I: [28, 42],
  store: partsOf,
  dress(F, V) {
    const { L } = F;
    const W = wOf(F);
    // Ships being fitted out alongside, cranes over them.
    for (const [a, b] of gaps(F, V, 78)) {
      const d = Math.min(b - a - 8, L.n(76, 128));
      const m = a + 4 + d / 2;
      L.good('cargo', W + 2 + 10, m, 20, 14, d, L.r() < 0.5 ? 0 : Math.PI, -3.2);
      craneRails({ ...F, gauge: 7 } as Front, W, m - d / 2, m + d / 2);
      for (const s of [-1, 1]) L.good('luff', W - 7.5, m + s * d * L.n(0.12, 0.34), 7, 30, 7, -Math.PI / 2 + L.n(-0.5, 0.5));
      F.busy.push([m - d / 2 - 4, m + d / 2 + 4]);
    }
    afloat(F, W, V, [['tug', 3, [7, 9, 22]], ['barge', 2, [8, 3.4, 34]]], [10, 40]);
    offing(F, W, V);
  },
};
