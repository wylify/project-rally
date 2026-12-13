// The industrial look of WP1's road features (WP3): hall shells the road
// drives through, rails and sleepers across it with crossing signs, the
// loading platform of a raised yard with its dock edges, and the cones of a
// drift pad (knock-downs). Each draws into the town kit's merged builders;
// the few glowing or see-through things go into the stretch's `Fx`.

import * as THREE from 'three';
import { chevronPanel, panelColours } from './railTrim';
import { SURF, surfaceAtlas } from './atlas';
import { ROAD_LIFT, onGround } from './ground';
import type { CoveredSpan } from './features';
import { knock, registerKnockKind } from './knock';
import { stream } from './noise';
import { retroMaterial } from './retro';
import { GB } from './structures';
import type { P3 } from './highlandMesh';
import { beam, bar, frustum, mul, framePoint, yawOf, lowGraphics, RUST, BRICK_RED, SAFETY, sharedMat } from './industryParts';
import type { Frame, Fx, V3 } from './industryParts';
import type { Kit } from './townKitMesh';
import { obox } from './townKitMesh';
import { BOLLARD_OFF, CANYON_GAP, HALL_ROOF, HALL_WALL, TRACK_GAP } from './yards';
import type { DriftPad, RailCrossing, RaisedYard, Spill } from './yards';

const HALL_SALT = 0x3b5c71e9;
const RAIL_SALT = 0x6c19d2a7;
const DECK_SALT = 0x2e84a6f1;

const p3 = (v: V3): P3 => ({ x: v[0], y: v[1], z: v[2] });

/** What the road features need of a road. */
export interface FeatRoad extends Frame {
  halfAt(i: number): number;
  heightAt(x: number, z: number): number;
  distanceToRoad(x: number, z: number): number;
}

const road = (k: Kit): FeatRoad => k.road as unknown as FeatRoad;

// ------------------------------------------------------------------ halls

/** Wall top over the road (m): a metre over the trusses' tie chord, so nothing hangs under HALL_ROOF. */
const EAVE = HALL_ROOF + 1.0;
/** The roof's rise from eave to ridge, per metre across. */
const PITCH = 0.26;

/**
 * Draws the shell of hall `h` for the samples [lo, hi] of one stretch: brick
 * and sheet walls with a band of (some broken) windows, steel pillars with a
 * runway beam, machinery between them and the road, trusses and a roof of
 * sheets, skylights and holes (with light shafts by day), flickering tubes
 * at night, and open sliding doors at the two ends. Nothing is lower than
 * HALL_ROOF over the road.
 */
export function hall(k: Kit, fx: Fx, h: CoveredSpan, lo: number, hi: number): void {
  const r = road(k);
  const { gb, win, night } = k;
  const end = Math.min(h.b, hi);
  const start = Math.max(h.a, lo);
  if (end - start < 2) return;
  const P = (i: number, s: number, up: number): V3 => framePoint(r, i, s, up);
  const half = (i: number) => r.halfAt(i);
  const wallS = (i: number) => half(i) + HALL_WALL + 0.3;
  const ground = (i: number, s: number) => {
    const p = P(i, s, 0);
    return Math.min(r.ys[i] - 0.1, r.heightAt(p[0], p[2]));
  };

  // ---- walls, in steps of two samples
  for (let i = start; i < end; i += 2) {
    const j = Math.min(end, i + 2);
    for (const sd of [-1, 1]) {
      const sI = sd * wallS(i);
      const sJ = sd * wallS(j);
      const t = 0.4 * sd;
      const b0 = Math.min(ground(i, sI), ground(j, sJ)) - 0.7 - r.ys[i];
      const brickTop = 2.4;
      const eave = EAVE;
      // Inner face, brick over the first 2.4 m, sheet above.
      gb.surf = SURF.BRICK;
      const brick = BRICK_RED[(i >> 3) % BRICK_RED.length];
      gb.quadW(P(i, sI, b0), P(j, sJ, b0), P(j, sJ, brickTop), P(i, sI, brickTop), mul(brick, 0.85));
      gb.surf = SURF.METAL;
      const sheet = [0x7a8288, 0x6a7a84, 0x8a8478][(i >> 4) % 3];
      gb.quadW(P(i, sI, brickTop), P(j, sJ, brickTop), P(j, sJ, eave), P(i, sI, eave), mul(sheet, 0.85));
      // Outer face and the top of the wall.
      gb.surf = SURF.BRICK;
      gb.quadW(P(j, sJ + t, b0), P(i, sI + t, b0), P(i, sI + t, brickTop), P(j, sJ + t, brickTop), mul(brick, 0.7));
      gb.surf = SURF.METAL;
      gb.quadW(P(j, sJ + t, brickTop), P(i, sI + t, brickTop), P(i, sI + t, eave), P(j, sJ + t, eave), mul(sheet, 0.75));
      gb.quadW(P(i, sI, eave), P(j, sJ, eave), P(j, sJ + t, eave), P(i, sI + t, eave), 0x5a5e62);
    }
  }

  // ---- bays of 6 samples: pillars, windows, machinery, trusses, roof
  const first = Math.ceil((start - 3) / 6) * 6 + 3;
  for (let c = first; c <= end + 3; c += 6) {
    const rb = stream(h.a * 131 + c * 7, HALL_SALT);
    const a0 = Math.max(start, c - 3);
    const a1 = Math.min(end, c + 3);
    if (a1 - a0 < 1) continue;
    const ci = Math.min(end, Math.max(start, c));
    const S = wallS(ci) + 0.2;
    const ye = (i: number) => r.ys[i] + EAVE;
    const yr = (i: number) => ye(i) + (wallS(i) + 0.2) * PITCH;

    // Truss at c (only where it stands inside the hall).
    if (c >= start && c <= end) {
      const tie = r.ys[c] + HALL_ROOF + 0.4;
      gb.surf = SURF.STEEL;
      beam(gb, p3(P(c, -S, ye(c) - 0.05)), p3(P(c, 0, yr(c))), 0.18, 0x5a5e62);
      beam(gb, p3(P(c, S, ye(c) - 0.05)), p3(P(c, 0, yr(c))), 0.18, 0x5a5e62);
      beam(gb, p3(P(c, -S, tie)), p3(P(c, S, tie)), 0.16, 0x6a6e72);
      beam(gb, p3(P(c, 0, tie)), p3(P(c, 0, yr(c))), 0.12, 0x6a6e72);
      beam(gb, p3(P(c, -S * 0.5, tie)), p3(P(c, -S * 0.5, ye(c) + S * 0.5 * PITCH)), 0.1, 0x7a7e82);
      beam(gb, p3(P(c, S * 0.5, tie)), p3(P(c, S * 0.5, ye(c) + S * 0.5 * PITCH)), 0.1, 0x7a7e82);
    }
    // Purlins and the ridge along the bay.
    gb.surf = SURF.STEEL;
    for (const s of [-0.75, -0.4, 0, 0.4, 0.75]) beam(gb, p3(P(a0, S * s, yr(a0) - Math.abs(s) * S * PITCH + (s === 0 ? 0 : 0.0))), p3(P(a1, S * s, yr(a1) - Math.abs(s) * S * PITCH)), 0.1, 0x555a5e);

    for (const sd of [-1, 1]) {
      // Pillars and the runway beam on them.
      if (c >= start && c <= end) {
        const ps = sd * (half(c) + HALL_WALL - 0.3);
        const g0 = ground(c, ps) - r.ys[c] - 0.3;
        gb.surf = SURF.STEEL;
        gb.at(...P(c, ps, 0), yawOf(r, c));
        gb.box(0, (g0 + EAVE - 0.4) / 2, 0, 0.36, EAVE - 0.4 - g0, 0.36, 0x555a5e);
        gb.box(0, 0.12, 0, 0.7, 0.24, 0.7, 0x7a7a78);
        gb.box(0, HALL_ROOF - 1.0, 0, 0.6, 0.5, 6, 0x6a5a4a);
      }
      // Windows high in the wall: whole, cracked or gone.
      const ws = sd * (wallS(ci) - 0.03);
      const wo = sd * (wallS(ci) + 0.43);
      for (const off of [-2, 0, 2]) {
        const wi = Math.max(start, Math.min(end, c + off));
        const roll = rb();
        const a = wi - 0.7;
        const b = wi + 0.7;
        if (a < start || b > end || roll < 0.22) continue;
        const col = night ? 0x1a2028 : 0x4a5c68;
        for (const sd2 of [ws, wo]) win.quadW(P(Math.round(a), sd2, 4.6), P(Math.round(b), sd2, 4.6), P(Math.round(b), sd2, 6.3), P(Math.round(a), sd2, 6.3), col);
        if (roll < 0.5) {
          // Shards: dark triangles where the glass is out.
          gb.surf = SURF.STEEL;
          const m = Math.round(wi);
          gb.triW(P(m, ws + sd * 0.04, 5.0), P(m + 1, ws + sd * 0.04, 5.3), P(m, ws + sd * 0.04, 6.0), 0x1a1a1c);
        }
      }
      // Machinery between the road and the wall.
      if (c >= start + 2 && c <= end - 2 && rb() < (lowGraphics() ? 0.3 : 0.62)) {
        const at = Math.round(c + (rb() - 0.5) * 3);
        const s = sd * (half(at) + 1.35);
        machine(gb, rb, P(at, s, 0), yawOf(r, at), Math.floor(rb() * 5));
      }
      // The roof of this side of the bay: sheet, skylight or a hole.
      const u = rb();
      const e0 = sd * wallS(a0);
      const e1 = sd * wallS(a1);
      const A = P(a0, e0, ye(a0));
      const B = P(a1, e1, ye(a1));
      const C = P(a1, 0, yr(a1));
      const D = P(a0, 0, yr(a0));
      if (u < 0.55) {
        gb.surf = SURF.METAL;
        const col = u < 0.2 ? RUST[Math.floor(rb() * RUST.length)] : 0x7a8084;
        gb.quadW(A, B, C, D, col);
        // The underside, for the camera inside and the cars below.
        gb.quadW(D, C, B, A, mul(col, 0.7));
      } else if (u < 0.8) {
        win.quadW(A, B, C, D, night ? 0x20262c : 0xb8c8d4);
      } else if (!night) {
        // A hole where the roof has gone: a shaft of dusty light slants down to the floor.
        const mid = P(Math.round((a0 + a1) / 2), sd * S * 0.5, 0);
        const yt = r.ys[Math.round((a0 + a1) / 2)] + EAVE + S * 0.5 * PITCH;
        const L = Math.round((a0 + a1) / 2);
        const sb = sd * S * 0.2;
        const top = (i: number, s: number): V3 => [P(i, s, 0)[0], yt, P(i, s, 0)[2]];
        const bot = (i: number, s: number): V3 => P(Math.min(end, i + 3), s, 0.05);
        void mid;
        const w0 = Math.max(start, L - 2);
        const w1 = Math.min(end, L + 2);
        fx.shafts.surf = SURF.GRAIN;
        for (const col of [0xfff2c8]) fx.shafts.quadW(top(w0, sd * S * 0.5), top(w1, sd * S * 0.5), bot(w1, sb), bot(w0, sb), col);
        fx.shafts.quadW(top(L, sd * S * 0.5 - 1.3), top(L, sd * S * 0.5 + 1.3), bot(L, sb + 1.0), bot(L, sb - 1.0), 0xffecb8);
      }
    }
    // Tubes under the tie chords: lit at night, some flickering.
    if (c >= start + 1 && c <= end - 1) {
      const y = r.ys[c] + HALL_ROOF + 0.2;
      for (const sd of [-1, 1]) {
        const target = night ? (rb() < 0.45 ? fx.glow : win) : gb;
        target.surf = SURF.GRAIN;
        target.at(...P(c, sd * (half(c) + 1.6), y), yawOf(r, c));
        target.box(0, 0, 0, 0.16, 0.1, 3.4, night ? 0xdcf0ff : 0x3a3c40);
      }
    }
  }

  // ---- the two ends: sliding doors pushed open, and the gable above
  for (const [i, out] of [[h.a, -1], [h.b, 1]] as [number, number][]) {
    if (i < lo || i > hi) continue;
    const O = half(i) + 0.45;
    const S = wallS(i) + 0.4;
    gb.surf = SURF.BRICK;
    for (const sd of [-1, 1]) {
      gb.at(...P(i, sd * (O + S) / 2, 0), yawOf(r, i));
      const base = ground(i, sd * S) - r.ys[i] - 0.7;
      gb.box(0, (base + EAVE) / 2, 0, S - O, EAVE - base, 0.5, mul(BRICK_RED[1], 0.9), 0x6a6a6a);
      // The leaf of the door, pushed to the side and rusted.
      gb.surf = SURF.METAL;
      const col = RUST[(i + (sd + 1)) % RUST.length];
      gb.box(0, 3.2, out * 0.45, S - O + 0.6, 6.4, 0.18, mul(col, 1.1));
      for (let g = -1; g <= 1; g++) gb.box(g * 0.9, 3.2, out * 0.58, 0.12, 6.4, 0.08, mul(col, 0.7));
      gb.surf = SURF.BRICK;
    }
    // Lintel over the opening, from HALL_ROOF up, and the gable on top of it.
    gb.surf = SURF.CONCRETE;
    gb.at(...P(i, 0, 0), yawOf(r, i));
    gb.box(0, (HALL_ROOF + EAVE) / 2, 0, 2 * S, EAVE - HALL_ROOF, 0.5, 0x8a8a86);
    gb.surf = SURF.METAL;
    gb.tri([-S, EAVE, 0], [S, EAVE, 0], [0, EAVE + S * PITCH, 0], 0x7a8288);
    // Warning stripes down the posts.
    for (const sd of [-1, 1]) for (let g = 0; g < 8; g++) gb.box(sd * (O - 0.12), 0.3 + g * 0.45, out * -0.1, 0.24, 0.45, 0.06, g % 2 ? 0x22221f : SAFETY);
  }
}

/** A machine standing at `at` (the road's frame), facing along the road. */
function machine(gb: GB, r: () => number, at: V3, yaw: number, kind: number): void {
  gb.at(at[0], at[1] + 0.03, at[2], yaw);
  gb.surf = SURF.METAL;
  const paint = [0x4a6a5a, 0x6a6a52, 0x5a6a7a, 0x7a4a3a][Math.floor(r() * 4)];
  switch (kind) {
    case 0: // a lathe
      gb.box(0, 0.5, 0, 0.9, 1.0, 2.6, mul(paint, 0.9));
      gb.box(0, 1.2, 1.0, 0.8, 1.5, 0.9, paint);
      gb.surf = SURF.STEEL;
      gb.box(0, 1.15, -0.2, 0.18, 0.18, 1.8, 0x8a8e92);
      break;
    case 1: // a press
      gb.box(0, 0.35, 0, 1.2, 0.7, 1.1, mul(paint, 0.8));
      for (const s of [-1, 1]) gb.box(s * 0.5, 1.8, 0, 0.22, 2.4, 0.22, paint);
      gb.box(0, 3.1, 0, 1.3, 0.55, 1.0, paint);
      break;
    case 2: // drums
      for (const [x, z] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]]) gb.cylinder(x, z, 0.3, 0, 0.95, [0x3a5a8a, 0xa03a2a, 0x7a7a52, 0x3a6a4a][Math.floor(r() * 4)], 0, 0, 8);
      gb.cylinder(0, 0, 0.3, 0.95, 1.9, 0x8a6a3a, 0, 0, 8);
      break;
    case 3: // crates
      gb.surf = SURF.TIMBER;
      gb.box(0, 0.55, 0, 1.1, 1.1, 1.1, 0x8a6a44);
      gb.box(0.1, 1.6, 0.05, 0.9, 0.9, 0.9, 0x9a7a54);
      break;
    default: // a boiler with a pipe
      gb.cylinder(0, 0, 0.6, 0, 2.3, mul(paint, 1.1), 0.35, 0x6a6e72, 10);
      gb.surf = SURF.STEEL;
      gb.box(0.55, 2.4, 0, 0.14, 2.2, 0.14, 0x8a8e92);
  }
}

// ------------------------------------------------------------------ rails

/** Rails, ballast and sleepers of one crossing, 60-90 m out on both sides, and its signs. */
export function railCrossing(k: Kit, rc: RailCrossing, lo: number, hi: number): void {
  if (rc.i < lo - 12 || rc.i >= hi + 12) {
    // Far ends may reach into the next stretch, but each crossing is drawn once, by the stretch holding it.
  }
  const r = road(k);
  const rr = stream(Math.round(rc.x * 7) ^ Math.round(rc.z * 13), RAIL_SALT);
  const reach = [60 + rr() * 30, 60 + rr() * 30];
  const nx = -rc.uz;
  const nz = rc.ux;
  const { gb } = k;
  const yaw = Math.atan2(rc.ux, rc.uz);
  const step = 3;
  const near = (x: number, z: number) => r.distanceToRoad(x, z);
  const hAt = (x: number, z: number) => r.heightAt(x, z);
  for (let t = 0; t < rc.tracks; t++) {
    const o = (t - (rc.tracks - 1) / 2) * TRACK_GAP;
    const cx = rc.x + nx * o;
    const cz = rc.z + nz * o;
    const pt = (u: number, side = 0): P3 => {
      const x = cx + rc.ux * u + nx * side;
      const z = cz + rc.uz * u + nz * side;
      return { x, y: hAt(x, z), z };
    };
    for (let u = -reach[0]; u < reach[1]; u += step) {
      const u1 = Math.min(reach[1], u + step);
      const m = pt((u + u1) / 2);
      const onRoad = near(m.x, m.z) < r.halfAt(Math.max(0, Math.min(rc.i, hi))) + 0.8;
      if (!onRoad) {
        // Ballast bed and sleepers: the bed follows the ground, the sleepers lie across it.
        gb.surf = SURF.GRAIN;
        const a = pt(u);
        const b = pt(u1);
        obox(gb, { x: a.x, y: a.y - 0.05, z: a.z }, { x: b.x, y: b.y - 0.05, z: b.z }, 3.5, 0.3, 0x6e6c68, 0x7a7874);
        gb.surf = SURF.TIMBER;
        for (let q = 0; q < step; q += 0.75) {
          const s = pt(u + q);
          if (near(s.x, s.z) < r.halfAt(Math.max(0, Math.min(rc.i, hi))) + 0.8) continue;
          gb.at(s.x, s.y + 0.26, s.z, yaw);
          gb.quad([-1.3, 0, -0.14], [1.3, 0, -0.14], [1.3, 0, 0.14], [-1.3, 0, 0.14], 0x4a3a2c);
        }
      }
      // The rails themselves: two bars on the road as on the ballast.
      gb.surf = SURF.STEEL;
      for (const g of [-0.72, 0.72]) {
        const a = pt(u, g);
        const b = pt(u1, g);
        const lift = onRoad ? 0.045 : 0.3;
        obox(gb, { x: a.x, y: a.y + lift - 0.03, z: a.z }, { x: b.x, y: b.y + lift - 0.03, z: b.z }, 0.12, 0.09, 0x6a5a4e, 0x8a7a6a);
      }
    }
  }
  // Crossing signs on the approach, both sides (the road runs towards rising samples), and a lamp pair each.
  const yawR = yawOf(r, rc.i);
  const lampHex = k.night ? 0xff3a20 : 0x7a3a30;
  for (const [di, sides] of [[-11, [-1, 1]], [10, [1]]] as [number, number[]][]) {
    const i = Math.max(0, Math.min(r.xs.length - 1, rc.i + di));
    for (const sd of sides) {
      const p = framePoint(r, i, sd * (r.halfAt(i) + 1.4), 0);
      const g = r.heightAt(p[0], p[2]);
      gb.at(p[0], g, p[2], yawR + (di < 0 ? Math.PI : 0));
      gb.surf = SURF.STEEL;
      gb.box(0, 1.5, 0, 0.1, 3.0, 0.1, 0x5a5c60);
      gb.surf = SURF.METAL;
      // The crossbuck: two white boards crossed, red edges.
      bar(gb, -0.75, 2.45, 0.75, 3.35, 0.07, 0.24, 0xf0f0ea);
      bar(gb, -0.75, 3.35, 0.75, 2.45, 0.1, 0.24, 0xf0f0ea);
      bar(gb, -0.7, 2.47, 0.7, 3.33, 0.115, 0.07, 0xc02a22);
      k.win.at(p[0], g, p[2], yawR + (di < 0 ? Math.PI : 0));
      for (const lx of [-0.4, 0.4]) k.win.box(lx, 2.2, 0.1, 0.22, 0.22, 0.08, lampHex);
    }
  }
}

// ------------------------------------------------------------------ raised yards

/** The loading platform under a raised yard: dock walls with a striped lip, bumpers and bollards. */
export function platform(k: Kit, y: RaisedYard, lo: number, hi: number): void {
  const r = road(k);
  const { gb } = k;
  const a = Math.max(y.a, lo);
  const b = Math.min(y.b, hi);
  if (b - a < 2) return;
  const rr = stream(y.a * 31 + y.b, DECK_SALT);
  const wallCol = 0x8a8a86;
  for (let i = a; i < b; i += 2) {
    const j = Math.min(b, i + 2);
    for (const sd of [-1, 1]) {
      const sI = sd * (r.halfAt(i) + 0.55);
      const sJ = sd * (r.halfAt(j) + 0.55);
      const pI = framePoint(r, i, sI, 0);
      const pJ = framePoint(r, j, sJ, 0);
      const gI = Math.min(r.heightAt(pI[0], pI[2]), r.ys[i]) - 0.6;
      const gJ = Math.min(r.heightAt(pJ[0], pJ[2]), r.ys[j]) - 0.6;
      if (r.ys[i] - gI < 1.1 && r.ys[j] - gJ < 1.1) continue;
      gb.surf = SURF.CONCRETE;
      // The dock wall and its apron lip (a strip of safety stripes on its edge).
      gb.quadW([pI[0], gI, pI[2]], [pJ[0], gJ, pJ[2]], [pJ[0], r.ys[j] - 0.02, pJ[2]], [pI[0], r.ys[i] - 0.02, pI[2]], mul(wallCol, sd > 0 ? 0.95 : 0.82));
      const qI = framePoint(r, i, sI + sd * 0.45, 0);
      const qJ = framePoint(r, j, sJ + sd * 0.45, 0);
      gb.quadW([pI[0], r.ys[i] + 0.0, pI[2]], [pJ[0], r.ys[j] + 0.0, pJ[2]], [qJ[0], r.ys[j], qJ[2]], [qI[0], r.ys[i], qI[2]], (i >> 1) % 2 ? SAFETY : 0x2a2a28);
      gb.quadW([qI[0], gI, qI[2]], [qJ[0], gJ, qJ[2]], [qJ[0], r.ys[j] + 0.0, qJ[2]], [qI[0], r.ys[i] + 0.0, qI[2]], mul(wallCol, 0.7));
    }
  }
  // Bumpers (rubber blocks on the face) and bollards on the lip.
  for (let i = a + 3; i < b - 2; i += 6) {
    for (const sd of [-1, 1]) {
      const s = sd * (r.halfAt(i) + 0.6);
      const p = framePoint(r, i, s, 0);
      const g = Math.min(r.heightAt(p[0], p[2]), r.ys[i]);
      const hh = r.ys[i] - g;
      if (hh < 1.0) continue;
      gb.at(p[0], r.ys[i], p[2], yawOf(r, i));
      gb.surf = SURF.GRAIN;
      gb.box(sd * 0.12, -Math.min(1.2, hh * 0.6), 0, 0.3, 0.7, 0.8, 0x1c1c1e);
      if (rr() < 0.6) {
        gb.surf = SURF.STEEL;
        gb.cylinder(sd * 0.4, 0, 0.14, 0, 0.55, 0x3a3c40, 0, 0x3a3c40, 6);
        gb.cylinder(sd * 0.4, 0, 0.15, 0.4, 0.55, SAFETY, 0, SAFETY, 6);
      }
    }
  }
}

// ------------------------------------------------------------------ drift pad cones

registerKnockKind('cone', { r: 0.26, h: 0.72, mass: 3, fling: 1.25, boom: 0.7 });

let coneGeo: THREE.BufferGeometry | null = null;
function coneGeometry(): THREE.BufferGeometry {
  if (coneGeo) return coneGeo;
  const g = new GB();
  g.at(0, 0, 0, 0);
  g.surf = SURF.GRAIN;
  g.box(0, 0.025, 0, 0.42, 0.05, 0.42, 0x202022);
  frustum(g, 0, 0, 0.16, 0.12, 0.05, 0.3, 0xf06a1a, 8);
  frustum(g, 0, 0, 0.12, 0.1, 0.3, 0.42, 0xf4f4f0, 8);
  frustum(g, 0, 0, 0.1, 0.03, 0.42, 0.7, 0xf06a1a, 8, 0xf06a1a);
  coneGeo = g.geometry()!;
  return coneGeo;
}

/** The cones of the pads of this stretch: instanced, and knock-downs. Add the result to the stretch's group. */
export function coneMesh(group: THREE.Group, cones: { x: number; y: number; z: number }[]): void {
  if (!cones.length) return;
  const mat = sharedMat('lit', () => retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas() }));
  const mesh = new THREE.InstancedMesh(coneGeometry(), mat, cones.length);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const white = new THREE.Color(1, 1, 1);
  cones.forEach((c, i) => {
    mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(c.x, c.y, c.z), q, one));
    mesh.setColorAt(i, white);
  });
  mesh.userData.shared = true;
  mesh.computeBoundingSphere();
  group.add(mesh);
  cones.forEach((c, i) => knock.add(group, 'cone', { x: c.x, y: c.y, z: c.z, rot: 0, s: 1 }, [{ mesh, index: i }]));
}

/** The cones of the pads whose apex lies in [lo, hi): for the stretch that holds the pad. */
export function padCones(pads: DriftPad[], lo: number, hi: number, heightAt: (x: number, z: number) => number): { x: number; y: number; z: number }[] {
  const out: { x: number; y: number; z: number }[] = [];
  for (const p of pads) if (p.i >= lo && p.i < hi) for (const c of p.cones) out.push({ x: c.x, y: heightAt(c.x, c.z), z: c.z });
  return out;
}

/** Oil spills on the road (yards.ts `spills`) of samples [lo, hi): dark, ragged pools lying on the
 *  surface, a sheen at their rims. A mesh of their own, drawn in front of the road like its marks. */
export function spillMesh(group: THREE.Group, spills: Spill[], lo: number, hi: number, hAt: (x: number, z: number) => number): void {
  const gb = new GB();
  gb.surf = SURF.STEEL;
  let any = false;
  for (const p of spills) {
    if (p.i < lo || p.i >= hi) continue;
    any = true;
    const rr = stream(Math.round(p.x * 11) ^ Math.round(p.z * 17), SPILL_LOOK);
    const N = 12;
    const rim: V3[] = [];
    for (let q = 0; q < N; q++) {
      const a = (q / N) * Math.PI * 2;
      const r = p.r * (0.7 + rr() * 0.45);
      const x = p.x + Math.cos(a) * r;
      const z = p.z + Math.sin(a) * r * (0.75 + rr() * 0.2);
      rim.push([x, hAt(x, z) + ROAD_LIFT + 0.02, z]);
    }
    const c: V3 = [p.x, hAt(p.x, p.z) + ROAD_LIFT + 0.025, p.z];
    for (let q = 0; q < N; q++) {
      const a = rim[q];
      const b = rim[(q + 1) % N];
      // A thin rainbow-grey sheen at a few places on the rim, the dark pool elsewhere.
      const sheen = q % 3 === 0 ? (q % 2 ? 0x4a4656 : 0x3e4a48) : 0x2c2a27;
      gb.triW(c, a, b, 0x2c2a27);
      gb.triW(c, b, a, 0x2c2a27);
      const m: V3 = [(a[0] + c[0]) * 0.5, (a[1] + c[1]) * 0.5, (a[2] + c[2]) * 0.5];
      if (sheen !== 0x2c2a27) {
        gb.triW(m, a, b, sheen);
        gb.triW(m, b, a, sheen);
      }
    }
  }
  if (!any) return;
  const geo = gb.geometry();
  if (!geo) return;
  const mat = sharedMat('spill', () => onGround(retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas(), spec: 0.9, gloss: 60 }), 3));
  group.add(new THREE.Mesh(geo, mat));
}
const SPILL_LOOK = 0x5b1110f2;

/** A container canyon (yards.ts `canyons`): containers stacked two high, three now and then, end to end along both sides. */
export function canyon(k: Kit, c: { a: number; b: number }, lo: number, hi: number, hAt: (x: number, z: number) => number): void {
  const r = road(k);
  const { gb } = k;
  const LEN = 6.06;
  const W = 2.44;
  const H = 2.59;
  const colours = [0x8a2a22, 0x2a4a7a, 0x3a6a3a, 0xb06a20, 0x7a8288, 0x6a2a5a, 0xb8a040, 0x9a4a2a];
  gb.surf = SURF.METAL;
  for (const s of [-1, 1]) {
    const rr = stream(c.a * 31 + (s > 0 ? 7 : 3), CANYON_LOOK);
    for (let i = c.a; i + LEN <= c.b + 4; i += LEN + 0.25 + rr() * 0.3) {
      const tall = rr() < 0.2 ? 3 : 2;
      const cols = Array.from({ length: tall }, () => colours[Math.floor(rr() * colours.length)]);
      const shift = (rr() - 0.5) * 0.3;
      // Drawn by the stretch holding its middle.
      const m = Math.round(i + LEN / 2);
      if (m < lo || m >= hi) continue;
      const off = r.halfAt(m) + CANYON_GAP + W / 2 + shift;
      const x = r.xs[m] - r.dzs[m] * s * off;
      const z = r.zs[m] + r.dxs[m] * s * off;
      gb.at(x, hAt(x, z) - 0.05, z, Math.atan2(r.dxs[m], r.dzs[m]));
      for (let u = 0; u < tall; u++) {
        gb.box(0, H * u + H / 2, 0, W, H - 0.04, LEN, cols[u], mul(cols[u], 0.8));
        // Ribs on the face to the road, and the door bars at one end.
        for (let q = -2.6; q <= 2.6; q += 0.65) gb.box(-s * (W / 2 + 0.02), H * u + H / 2, q, 0.04, H - 0.2, 0.12, mul(cols[u], 0.78));
        for (const bx of [-0.35, 0.35]) gb.box(bx, H * u + H / 2, LEN / 2 + 0.03, 0.06, H - 0.3, 0.05, 0x3a3c40);
      }
    }
  }
}
const CANYON_LOOK = 0x6c0a1e55;

/** A quay sprint (yards.ts `quays`): a yellow line along the edge on the harbour side, iron bollards where the water comes right up. */
export function quay(k: Kit, q: { a: number; b: number; side: 1 | -1; bollards: number[] }, lo: number, hi: number, hAt: (x: number, z: number) => number): void {
  const r = road(k);
  const { gb } = k;
  gb.surf = SURF.METAL;
  for (const i of q.bollards) {
    if (i < lo || i >= hi) continue;
    const off = r.halfAt(i) + BOLLARD_OFF;
    const x = r.xs[i] - r.dzs[i] * q.side * off;
    const z = r.zs[i] + r.dxs[i] * q.side * off;
    gb.at(x, hAt(x, z) - 0.05, z, 0);
    gb.cylinder(0, 0, 0.2, 0, 0.62, 0x1c1c1e, 0, 0x1c1c1e, 8);
    gb.cylinder(0, 0, 0.3, 0.62, 0.78, 0x242426, 0, 0x2a2a2c, 8);
    // A yellow reflective band round the neck.
    gb.glow = true;
    gb.cylinder(0, 0, 0.21, 0.42, 0.54, 0xf2c010, 0, 0xf2c010, 8);
    gb.glow = false;
  }
  // Reflective studs along the edge.
  gb.glow = true;
  gb.at(0, 0, 0, 0);
  for (let i = q.a; i <= q.b; i += 4) {
    if (i < lo || i >= hi) continue;
    const off = r.halfAt(i) + 0.6;
    const x = r.xs[i] - r.dzs[i] * q.side * off;
    const z = r.zs[i] + r.dxs[i] * q.side * off;
    gb.at(x, hAt(x, z) + ROAD_LIFT, z, Math.atan2(r.dxs[i], r.dzs[i]));
    gb.box(0, 0.05, 0, 0.14, 0.09, 0.14, 0xf2c010);
  }
  gb.glow = false;
  // A striped marker where the quay starts and where it ends.
  for (const i of [q.a, q.b - 1]) {
    if (i < lo || i >= hi) continue;
    const off = r.halfAt(i) + BOLLARD_OFF;
    const x = r.xs[i] - r.dzs[i] * q.side * off;
    const z = r.zs[i] + r.dxs[i] * q.side * off;
    const y = hAt(x, z);
    gb.at(x, y, z, Math.atan2(r.dxs[i], r.dzs[i]));
    gb.box(0, 0.55, 0, 0.09, 1.3, 0.09, 0x3a3a3e);
    gb.at(0, 0, 0, 0);
    // In front of its post, facing the car coming in (or going out).
    const out = i === q.a ? -0.06 : 0.06;
    chevronPanel(gb, x + r.dxs[i] * out, y + 0.7, z + r.dzs[i] * out, r.dzs[i] * q.side, -r.dxs[i] * q.side, 0.42, 0.7, panelColours('industrial'));
  }
  // The painted edge: a strip just inside the bollards.
  gb.surf = SURF.CONCRETE;
  for (let i = Math.max(q.a, lo); i < Math.min(q.b, hi); i += 2) {
    const j = Math.min(q.b, i + 2);
    const pt = (n: number, o: number): V3 => {
      const x = r.xs[n] - r.dzs[n] * q.side * o;
      const z = r.zs[n] + r.dxs[n] * q.side * o;
      return [x, hAt(x, z) + ROAD_LIFT + 0.02, z];
    };
    const o0 = r.halfAt(i) + 0.45;
    const o1 = r.halfAt(j) + 0.45;
    const a = pt(i, o0), b = pt(j, o1), c = pt(j, o1 + 0.3), d = pt(i, o0 + 0.3);
    gb.triW(a, b, c, 0xc8a828);
    gb.triW(a, c, d, 0xc8a828);
    gb.triW(a, c, b, 0xc8a828);
    gb.triW(a, d, c, 0xc8a828);
  }
}
