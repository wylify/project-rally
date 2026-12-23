// The districts' own landmarks (WP3), beyond what the plots hold: signal
// gantries over the rail yard's road, pylons crossing the open land, billboards
// and substations in the fringe, and the harbour of Docklands: a quay edge
// with bollards and crane rails, ships moored at it, gantry and harbour
// cranes. Everything draws into the kit's merged builders.

import { roadClear } from './industrySky';
import { SURF } from './atlas';
import type { District } from './districts';
import { rope } from './highlandMesh';
import { evenGround } from './roadside';
import type { P3 } from './highlandMesh';
import { stream } from './noise';
import type { SetRoad, StretchCtx } from './setpieces';
import type { Fx, Solid } from './industryParts';
import { mul, framePoint, yawOf, beam, PAINT } from './industryParts';
import type { Kit } from './townKitMesh';
import { harbour } from './industryHarbour';
import type { CellOwners } from './industryHarbour';

const LAND_SALT = 0x2b6d1f55;

export function* districtLandmarks(k: Kit, fx: Fx, ctx: StretchCtx, road: SetRoad, districtAt: (i: number) => District | null, densityAt: (i: number) => number, owners: CellOwners, solid?: Solid): Generator<void, void, void> {
  const r = stream(ctx.k * 7919 + 13, LAND_SALT);
  signals(k, ctx, road, districtAt, solid);
  yield;
  fringe(k, fx, ctx, road, densityAt, r, solid);
  yield;
  harbour(k, fx, ctx, road, owners, (i) => districtAt(i)?.kind ?? null, densityAt, solid);
}

/** A plot of this stretch within `m` of (x, z)? */
function nearPlot(ctx: StretchCtx, x: number, z: number, m: number): boolean {
  for (const p of ctx.fabric.plots) {
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const dx = x - p.x;
    const dz = z - p.z;
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    if (Math.abs(lx) < p.w / 2 + m && Math.abs(lz) < p.d / 2 + m) return true;
  }
  return false;
}

// ------------------------------------------------------------------ signals

/** Signal gantries over the road before the rail yard's crossings. */
function signals(k: Kit, ctx: StretchCtx, road: SetRoad, districtAt: (i: number) => District | null, solid?: Solid): void {
  const rails = road.yards?.rails ?? [];
  const { gb, win, night } = k;
  for (const rc of rails) {
    if (rc.i < ctx.a || rc.i >= ctx.e) continue;
    if (districtAt(rc.i)?.kind !== 'railyard') continue;
    const i = Math.max(1, rc.i - 22);
    const half = road.halfAt ? road.halfAt(i) : 4;
    const S = half + 1.6;
    const H = 6.3;
    const yaw = yawOf(road, i);
    gb.surf = SURF.STEEL;
    for (const sd of [-1, 1]) {
      const p = framePoint(road, i, sd * S, 0);
      gb.at(p[0], road.heightAt(p[0], p[2]) - 0.3, p[2], yaw);
      gb.box(0, (H + 0.3) / 2, 0, 0.35, H + 0.3, 0.35, 0x6a6e72);
      gb.box(0, 0.1, 0, 0.9, 0.2, 0.9, 0x8a8a86);
      solid?.(p[0], p[2], 0.45, H);
    }
    // The bridge: two chords and a zig-zag.
    const A: P3 = { x: framePoint(road, i, -S, 0)[0], y: road.ys[i] + H, z: framePoint(road, i, -S, 0)[2] };
    const B: P3 = { x: framePoint(road, i, S, 0)[0], y: road.ys[i] + H, z: framePoint(road, i, S, 0)[2] };
    beam(gb, { ...A, y: A.y + 0.9 }, { ...B, y: B.y + 0.9 }, 0.14, 0x6a6e72);
    beam(gb, A, B, 0.14, 0x6a6e72);
    const n = 8;
    for (let q = 0; q < n; q++) {
      const t0 = q / n;
      const t1 = (q + 1) / n;
      const at = (t: number, up: number): P3 => ({ x: A.x + (B.x - A.x) * t, y: A.y + up, z: A.z + (B.z - A.z) * t });
      beam(gb, at(t0, q % 2 ? 0.9 : 0), at(t1, q % 2 ? 0 : 0.9), 0.08, 0x7a7e82);
    }
    // Three signal heads facing the oncoming road, one lit.
    for (const [t, c] of [[0.3, 0xff2a20], [0.5, 0xffb020], [0.7, 0x30d060]] as [number, number][]) {
      const lit = (t === 0.3 && rc.i % 2 === 0) || (t === 0.7 && rc.i % 2 === 1);
      const q = at3(A, B, t);
      gb.at(q.x, q.y + 1.0, q.z, yaw + Math.PI);
      gb.box(0, 0.5, 0, 0.7, 1.1, 0.4, 0x1c1c1e);
      win.at(q.x, q.y + 1.0, q.z, yaw + Math.PI);
      win.box(0, 0.5, 0.22, 0.4, 0.4, 0.06, lit && night ? c : mul(c, night ? 0.12 : 0.3));
    }
  }
}

const at3 = (A: P3, B: P3, t: number): P3 => ({ x: A.x + (B.x - A.x) * t, y: A.y, z: A.z + (B.z - A.z) * t });

// ------------------------------------------------------------------ fringe

/** Pylons striding over the road, billboards, a substation: what the open land holds. */
function fringe(k: Kit, fx: Fx, ctx: StretchCtx, road: SetRoad, density: (i: number) => number, r: () => number, solid?: Solid): void {
  const { gb, win, night } = k;
  void fx;
  const lerpI = () => ctx.a + 30 + Math.floor(r() * Math.max(1, ctx.e - ctx.a - 60));
  // A line of pylons crossing the road, over open land only.
  if (r() < 0.3) {
    const i = lerpI();
    // Towers, anchor blocks and the wires coming down between them keep clear of every other part of the road.
    const room = [-1, 1].every((sd) => [[34, 25], [47, 18], [60, 18]].every(([o, d]) => {
      const q = framePoint(road, i, sd * o, 0);
      return roadClear(road, q[0], q[2], d);
    }));
    if (room && density(i) < 0.14 && !road.yards?.halls.some((h) => Math.abs(h.a - i) < 120 || Math.abs(h.b - i) < 120)) {
      const off = 34;
      const yaw = yawOf(road, i);
      const tops: P3[][] = [];
      for (const sd of [-1, 1]) {
        const p = framePoint(road, i, sd * off, 0);
        const g = road.heightAt(p[0], p[2]);
        // Lattice tower: four legs narrowing, bands of cross-bracing, two crossarms.
        gb.surf = SURF.STEEL;
        const H = 38;
        gb.at(p[0], g - 0.5, p[2], yaw);
        for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const x0 = ax * 3.4;
          const z0 = az * 3.4;
          beam(gb, { x: p[0] + (x0 * Math.cos(yaw) + z0 * Math.sin(yaw)), y: g - 0.5, z: p[2] + (-x0 * Math.sin(yaw) + z0 * Math.cos(yaw)) }, { x: p[0] + (ax * 0.6 * Math.cos(yaw) + az * 0.6 * Math.sin(yaw)), y: g + H * 0.62, z: p[2] + (-ax * 0.6 * Math.sin(yaw) + az * 0.6 * Math.cos(yaw)) }, 0.28, 0x7a7e82);
        }
        for (const y of [4, 10, 16, 22, 28]) {
          const w = 3.4 * (1 - y / (H * 0.9)) + 0.3;
          gb.box(0, y, 0, w * 2, 0.12, 0.12, 0x6a6e72);
          gb.box(0, y, 0, 0.12, 0.12, w * 2, 0x6a6e72);
        }
        gb.cylinder(0, 0, 0.5, H * 0.6, H, 0x7a7e82, 1.5, 0x7a7e82, 4);
        for (const [ax, az] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) solid?.(p[0] + ax * 3.4 * Math.cos(yaw) + az * 3.4 * Math.sin(yaw), p[2] - ax * 3.4 * Math.sin(yaw) + az * 3.4 * Math.cos(yaw), 0.7, 14);
        const arms: P3[] = [];
        for (const [y, w] of [[H * 0.7, 6.2], [H * 0.85, 4.8]]) {
          gb.box(0, y, 0, 0.3, 0.3, w * 2, 0x7a7e82);
          for (const side of [-1, 1]) arms.push({ x: p[0] + Math.sin(yaw) * side * w, y: g + y - 0.5, z: p[2] + Math.cos(yaw) * side * w });
        }
        tops.push(arms);
        gb.at(0, 0, 0, 0);
      }
      // Three wires each way, sagging between the arms but high over the road.
      for (let w = 0; w < tops[0].length; w++) rope(gb, tops[0][w], tops[1][w], 3, 0.07, 0x1c1c1e, 8);
      // The line ends here: each tower's wires come down to an anchor block behind it.
      for (const [n, sd] of [-1, 1].entries()) {
        const p = framePoint(road, i, sd * (off + 26), 0);
        const g = road.heightAt(p[0], p[2]);
        gb.surf = SURF.CONCRETE;
        gb.at(p[0], g, p[2], yaw);
        gb.box(0, 0.3, 0, 2.2, 1.0, 6, 0x8a8a86);
        gb.at(0, 0, 0, 0);
        solid?.(p[0], p[2], 1.2, 0.8);
        for (const [w, top] of tops[n].entries()) rope(gb, top, { x: p[0] + Math.sin(yaw) * (w - 1.5) * 1.6, y: g + 0.8, z: p[2] + Math.cos(yaw) * (w - 1.5) * 1.6 }, 1.5, 0.07, 0x1c1c1e, 8);
      }
    }
  }
  // A billboard on two posts, facing the road, in the sparse fringe.
  if (r() < 0.22) {
    const i = lerpI();
    const dn = density(i);
    if (dn > 0.18 && dn < 0.5) {
      const sd = r() < 0.5 ? -1 : 1;
      const off = (road.halfAt ? road.halfAt(i) : 4) + 11 + r() * 8;
      const p = framePoint(road, i, sd * off, 0);
      if (!nearPlot(ctx, p[0], p[2], 6) && roadClear(road, p[0], p[2], off - 1.5) && evenGround(road, p[0], p[2], i, { slope: 0.25, below: 1.5, above: 2.5, reach: 3.4 })) {
        const g = road.heightAt(p[0], p[2]);
        const face = Math.atan2(-road.dzs[i] * -sd * -1, 0);
        void face;
        const yaw = Math.atan2(-sd * -road.dzs[i], sd * road.dxs[i]) + Math.PI;
        gb.at(p[0], g, p[2], yaw);
        gb.surf = SURF.STEEL;
        for (const x of [-3.4, 3.4]) {
          gb.box(x, 3.5, -0.2, 0.3, 7, 0.3, 0x5a5c60);
          solid?.(p[0] + x * Math.cos(yaw) - 0.2 * Math.sin(yaw), p[2] - x * Math.sin(yaw) - 0.2 * Math.cos(yaw), 0.3, 7);
        }
        gb.surf = SURF.METAL;
        gb.box(0, 6.2, 0, 10, 4.2, 0.3, 0x2a2c30);
        const cols = [0xd0302a, 0xf0d020, 0x2a6ab0, 0xe8e8e0, 0x2a8a4a];
        const c0 = cols[Math.floor(r() * cols.length)];
        gb.box(0, 6.2, 0.2, 9.4, 3.6, 0.1, c0);
        gb.box(-1.5, 6.0, 0.28, 4.8, 1.6, 0.06, PAINT[Math.floor(r() * PAINT.length)]);
        gb.box(2.8, 6.4, 0.28, 2.2, 2.0, 0.06, 0xf4f0e8);
        if (night) win.at(p[0], g, p[2], yaw), win.box(0, 4.0, 0.3, 9, 0.16, 0.5, 0xfff0d0);
      }
    }
  }
  // A substation: a fenced yard with transformers and insulator stacks.
  if (r() < 0.12) {
    const i = lerpI();
    const dn = density(i);
    if (dn > 0.18 && dn < 0.5) {
      const sd = r() < 0.5 ? -1 : 1;
      const off = (road.halfAt ? road.halfAt(i) : 4) + 16;
      const p = framePoint(road, i, sd * off, 0);
      if (!nearPlot(ctx, p[0], p[2], 12) && roadClear(road, p[0], p[2], off - 3) && evenGround(road, p[0], p[2], i, { slope: 0.14, below: 2, above: 3, reach: 8 })) {
        const g = road.heightAt(p[0], p[2]);
        const yaw = yawOf(road, i);
        gb.at(p[0], g, p[2], yaw);
        gb.surf = SURF.GRAIN;
        gb.box(0, 0.05, 0, 17, 0.1, 11, 0x6a6a64);
        gb.surf = SURF.STEEL;
        for (let x = -8.5; x <= 8.5; x += 1.4) for (const z of [-5.5, 5.5]) gb.box(x, 1.0, z, 0.06, 2, 0.06, 0x5a5c60);
        for (let z = -5.5; z <= 5.5; z += 1.4) for (const x of [-8.5, 8.5]) gb.box(x, 1.0, z, 0.06, 2, 0.06, 0x5a5c60);
        gb.box(0, 1.9, 5.5, 17, 0.05, 0.05, 0x7a7e82);
        gb.box(0, 1.9, -5.5, 17, 0.05, 0.05, 0x7a7e82);
        gb.surf = SURF.METAL;
        for (const x of [-4.5, 0, 4.5]) {
          gb.box(x, 1.4, 0, 2.8, 2.8, 2.2, 0x7a8a7a);
          for (const dx of [-0.8, 0, 0.8]) gb.cylinder(x + dx, 0, 0.14, 2.8, 3.8, 0xd8d0c0, 0.3, 0xd8d0c0, 6);
          solid?.(p[0] + x * Math.cos(yaw), p[2] - x * Math.sin(yaw), 1.4, 3.8);
        }
      }
    }
  }
}
