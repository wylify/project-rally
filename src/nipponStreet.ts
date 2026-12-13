// The street of the old quarters (nipponOld.ts), as the Japan set piece's
// scene draws it beside the plots (nippon.ts `Scene`):
// - stone paving laid over the road through the quarter (the car still
//   drives on the road's own surface: flagstones grip like tarmac);
// - strings of paper lanterns across the street, eave to eave: every few
//   metres in festival, now and then in the quiet blocks that hang lanterns;
// - the onsen street's hot stream (nipponStream.ts): stone-banked channel,
//   jade water, steam, paved walks, gas lamps and willows on its banks,
//   arched wooden, flat timber and stone footbridges over it, and where the
//   road crosses it at a hairpin, stone parapets with lanterns on the road
//   bridge and the culvert's mouths below.
// Everything goes into the scene's merged builders but the paving, which is
// one mesh of its own per stretch (+1 draw call where there is an old quarter).
// Rolls: `stream(seed, STREET_SALT)` per stretch, never the scene's own roll.

import * as THREE from 'three';
import { surfaceAtlas, SURF } from './atlas';
import type { Biome } from './biomes';
import type { FabricRoad, Plot } from './fabric';
import { onGround, ROAD_LIFT } from './ground';
import { stream } from './noise';
import { chochin, willow } from './nipponOldMesh';
import { lanternsAt } from './nipponOld';
import { alongRuns, streamPlanAt, S_COPING_UP, S_FAR, S_WALK, S_WALL, S_WATER, S_WATER_UP, type StreamHost, type StreamPt } from './nipponStream';
import { retroMaterial } from './retro';
import { settings } from './settings';
import { GB } from './structures';

const STREET_SALT = 0x3ad1e6f7;

type V3 = [number, number, number];

export interface StreetHost {
  road: FabricRoad;
  b: Biome;
  a: number;
  e: number;
  k: number;
  plots: Plot[];
  gb: GB;
  win: GB;
  group: THREE.Group;
  night: boolean;
  sh: StreamHost;
  half(i: number): number;
  districtKind(i: number): string | null;
  density(i: number): number;
  solid(x: number, z: number, r: number, h: number): void;
  solidBox(cx: number, cz: number, rot: number, hw: number, hd: number, y1: number): void;
  claim(x: number, z: number, r: number): void;
  puff(x: number, y: number, z: number, s: number, h: number, r0: number, r1: number, alpha: number): void;
}

const OLD = new Set(['oldtown', 'matsuri', 'onsenstreet']);
const rich = () => settings.graphics === 'high';
const mats = new Map<string, THREE.Material>();

/** Everything of the old quarters' street in samples [a, e) of the stretch. */
export function drawStreet(h: StreetHost): void {
  const r = stream((h.k * 0x9e3779b1) ^ 0x51ed, STREET_SALT);
  let any = false;
  for (let i = h.a; i < h.e; i += 4) if (OLD.has(h.districtKind(i) ?? '') && h.density(i) >= 0.55) any = true;
  if (!any) return;
  paving(h);
  lanternStrings(h, r);
  streams(h, r);
}

// ------------------------------------------------------------------ paving

const STONES = [0x8e8a82, 0x9a948a, 0x847e76, 0xa29c90, 0x948c80, 0x7c7870];

function paving(h: StreetHost): void {
  const { road } = h;
  const g = new GB();
  g.surf = SURF.STONE;
  const lift = ROAD_LIFT + 0.008;
  const y = (x: number, z: number) => road.heightAt(x, z) + lift;
  const step = rich() ? 1 : 2;
  let any = false;
  for (let i = h.a; i < h.e; i += step) {
    if (!OLD.has(h.districtKind(i) ?? '') || h.density(i) < 0.58) continue;
    const j = Math.min(i + step, road.xs.length - 1);
    const hw = h.half(i);
    const hw1 = h.half(j);
    const P = (k: number, off: number, w: number): V3 => {
      const x = road.xs[k] - road.dzs[k] * off;
      const z = road.zs[k] + road.dxs[k] * off;
      void w;
      return [x, y(x, z), z];
    };
    // Rows of slabs across the road, a running bond: every other row starts half a slab over.
    const n = Math.max(3, Math.round((2 * hw) / (rich() ? 0.95 : 1.6)));
    const sw = (2 * hw) / n;
    const sw1 = (2 * hw1) / n;
    const shift = (Math.floor(i / step) % 2) * 0.5;
    const gap = 0.035;
    for (let c = -1; c < n; c++) {
      const u0 = Math.max(0, (c + shift) / n);
      const u1 = Math.min(1, (c + 1 + shift) / n);
      if (u1 - u0 < 0.05) continue;
      const hash = (Math.imul(i * 31 + c, 0x9e3779b1) >>> 20) % STONES.length;
      const a0 = -hw + u0 * 2 * hw + gap;
      const a1 = -hw + u1 * 2 * hw - gap;
      const b0 = -hw1 + u0 * 2 * hw1 + gap;
      const b1 = -hw1 + u1 * 2 * hw1 - gap;
      // (Lengthwise, the slab stops short of the next row by the joint.)
      const f = gap / step;
      const A = P(i, a0, sw);
      const B = P(i, a1, sw);
      const C = P(j, b1, sw1);
      const D = P(j, b0, sw1);
      const lerp3 = (p: V3, q: V3, t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      g.quadW(lerp3(A, D, f), lerp3(B, C, f), lerp3(B, C, 1 - f), lerp3(A, D, 1 - f), STONES[hash]);
    }
    // A granite kerb line along both edges.
    for (const s of [-1, 1]) {
      const A = P(i, s * (hw - 0.02), 0);
      const B = P(i, s * (hw - 0.3), 0);
      const C = P(j, s * (hw1 - 0.3), 0);
      const D = P(j, s * (hw1 - 0.02), 0);
      if (s > 0) g.quadW(A, B, C, D, 0x6e6a64);
      else g.quadW(B, A, D, C, 0x6e6a64);
    }
    any = true;
  }
  if (!any) return;
  const geo = g.geometry();
  if (!geo) return;
  const wet = h.b.wet ?? 0;
  const key = `pave-${Math.round(wet * 10)}`;
  let m = mats.get(key);
  if (!m) mats.set(key, (m = onGround(retroMaterial({ atlas: surfaceAtlas(), side: THREE.DoubleSide, reflect: Math.max(0.04, wet * 0.5), spec: 0.15 + wet * 1.2, gloss: 40 }), 2.5)));
  h.group.add(new THREE.Mesh(geo, m));
}

// ------------------------------------------------------------------ lanterns over the street

/** The front of the first-row plot facing sample i on `side`, if it stands close to the road. */
function frontAt(h: StreetHost, i: number, side: number): { off: number; y: number } | null {
  const { road } = h;
  let best: { off: number; y: number } | null = null;
  for (const p of h.plots) {
    if (p.row !== 0 || p.side !== side || Math.abs(p.i - i) > p.w / 2 - 0.6) continue;
    if (p.kind !== 'building' && p.kind !== 'compound') continue;
    const lat = (p.x - road.xs[i]) * -road.dzs[i] * side + (p.z - road.zs[i]) * road.dxs[i] * side;
    const off = lat - p.d / 2 + 0.25;
    if (off - h.half(i) > 4.5 || off < h.half(i)) continue;
    if (!best || off < best.off) best = { off, y: p.y };
  }
  return best;
}

function lanternStrings(h: StreetHost, r: () => number): void {
  const { road } = h;
  const kit = { gb: h.gb, win: h.win, night: h.night };
  for (let i = h.a + 2; i < h.e - 2; i++) {
    const kind = h.districtKind(i);
    if (!kind || !OLD.has(kind) || h.density(i) < 0.6) continue;
    const every = kind === 'matsuri' ? 8 : kind === 'onsenstreet' ? 22 : 15;
    if (i % every !== 0 || !lanternsAt(kind, i)) continue;
    // (The onsen street's stream side has no eaves near enough: its strings hang on the other side's posts.)
    const L = frontAt(h, i, -1);
    const R = frontAt(h, i, 1);
    if (!L || !R) continue;
    const top = road.ys[i] + 5.7;
    const ya = Math.max(L.y + 4.6, top);
    const yb = Math.max(R.y + 4.6, top);
    const pa = { x: road.xs[i] + road.dzs[i] * L.off, z: road.zs[i] - road.dxs[i] * L.off };
    const pb = { x: road.xs[i] - road.dzs[i] * R.off, z: road.zs[i] + road.dxs[i] * R.off };
    const span = Math.hypot(pb.x - pa.x, pb.z - pa.z);
    const sag = Math.min(0.7, span * 0.06);
    h.gb.at(0, 0, 0, 0);
    h.win.at(0, 0, 0, 0);
    // The rope, then a lantern every metre or so (red and white in festival, white with a red band in the onsen town).
    h.gb.surf = SURF.TIMBER;
    const n = Math.max(4, Math.round(span / (kind === 'matsuri' ? 1.0 : 1.5)));
    let prev: V3 | null = null;
    for (let s = 0; s <= n; s++) {
      const t = s / n;
      const p: V3 = [pa.x + (pb.x - pa.x) * t, ya + (yb - ya) * t - sag * 4 * t * (1 - t), pa.z + (pb.z - pa.z) * t];
      if (prev) h.gb.box((p[0] + prev[0]) / 2, (p[1] + prev[1]) / 2, (p[2] + prev[2]) / 2, 0.05, 0.05, 0.05, 0x1e1a18);
      if (prev) {
        // A thin rope piece between the two points (as a stretched box along the street's normal).
        const dx = p[0] - prev[0];
        const dz = p[2] - prev[2];
        const l = Math.hypot(dx, dz);
        h.gb.at((p[0] + prev[0]) / 2, (p[1] + prev[1]) / 2, (p[2] + prev[2]) / 2, Math.atan2(-dz, dx));
        h.gb.box(0, 0, 0, l, 0.03, 0.03, 0x1e1a18);
        h.gb.at(0, 0, 0, 0);
      }
      if (s > 0 && s < n) chochin(kit, p[0], p[1] - 0.45, p[2], kind === 'matsuri' ? s % 2 === 0 : kind === 'oldtown' ? r() < 0.3 : false, kind === 'matsuri' ? 0.85 : 0.75);
      prev = p;
    }
  }
}

// ------------------------------------------------------------------ the hot stream

const WATER = 0x5aa8a0;
const WATER_NIGHT = 0x2a5a58;
const BANK = 0x8a8478;
const COPING = 0xaaa498;
const WALK = 0x9a948a;

interface Sec {
  p: StreamPt;
  /** Unit across the flow (to the left of it). */
  nx: number;
  nz: number;
}

function sections(pts: StreamPt[]): Sec[] {
  return pts.map((p, k) => {
    const a = pts[Math.max(0, k - 1)];
    const b = pts[Math.min(pts.length - 1, k + 1)];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    return { p, nx: -dz / l, nz: dx / l };
  });
}

function streams(h: StreetHost, r: () => number): void {
  const { road } = h;
  const done = new Set<number>();
  for (let i = h.a; i < h.e; i += 8) {
    const plan = streamPlanAt(h.sh, i);
    if (!plan || done.has(plan.from)) continue;
    done.add(plan.from);
    // The along stream: runs over the stretch (plus the next point, so segments join up).
    for (const run of alongRuns(h.sh, Math.max(plan.from, h.a - 2), Math.min(plan.to, h.e + 2))) {
      const before = alongRunsHas(h, run[0].i - 2);
      const after = alongRunsHas(h, run[run.length - 1].i + 2);
      channel(h, r, run, plan.side, !before, !after, false);
    }
    // The hairpin stream: drawn by the stretches that own its points.
    if (plan.hairpin) {
      const pts = plan.hairpin.pts;
      // Runs of points not under the road.
      let k = 0;
      while (k < pts.length) {
        if (pts[k].under) {
          k++;
          continue;
        }
        let e = k;
        while (e + 1 < pts.length && !pts[e + 1].under) e++;
        const run = pts.slice(k, e + 1);
        const mine = run.some((q) => q.i >= h.a && q.i < h.e);
        if (mine) channel(h, r, run, 0, k === 0, e === pts.length - 1, true, k > 0, e < pts.length - 1);
        k = e + 1;
      }
      // The road bridge over it at the apex: parapets on both edges of the road, lanterns on their ends.
      const apex = plan.hairpin.apex;
      if (apex >= h.a && apex < h.e) roadBridge(h, pts);
    }
  }
  void road;
}

function alongRunsHas(h: StreetHost, i: number): boolean {
  return alongRuns(h.sh, i, i + 1).length > 0;
}

/**
 * One run of channel: walls, coping, water, walks, steam, lamps, willows and bridges. `side` (along mode) is
 * the road's side of the stream (walk there, far promenade beyond); 0 for the hairpin's walks on both banks.
 * `capA` / `capB`: a closed end; `culA` / `culB`: the end is the mouth of a culvert under the road.
 */
function channel(h: StreetHost, r: () => number, pts: StreamPt[], side: number, capA: boolean, capB: boolean, hairpin: boolean, culA = false, culB = false): void {
  const { gb, win, road } = h;
  if (pts.length < 2) return;
  const S = sections(pts);
  const W = S_WATER / 2;
  const O = W + S_WALL;
  gb.at(0, 0, 0, 0);
  win.at(0, 0, 0, 0);
  const owned = (k: number) => S[k].p.i >= h.a && S[k].p.i < h.e;
  const at = (s: Sec, off: number, y: number): V3 => [s.p.x + s.nx * off, y, s.p.z + s.nz * off];
  const ground = (s: Sec, off: number) => road.heightAt(s.p.x + s.nx * off, s.p.z + s.nz * off);
  // Smooth levels along the run (no steps in the water).
  const ys = S.map((_, k) => {
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, k - 2); j <= Math.min(S.length - 1, k + 2); j++) {
      sum += S[j].p.y;
      n++;
    }
    return sum / n;
  });
  // Which bank is the road's (along mode): the walk on that side is the narrow one.
  const nearSign = (s: Sec) => {
    if (!side) return 0;
    const i = s.p.i;
    const tx = s.p.x - road.xs[i];
    const tz = s.p.z - road.zs[i];
    return tx * s.nx + tz * s.nz < 0 ? 1 : -1;
  };
  for (let k = 0; k + 1 < S.length; k++) {
    if (!owned(k)) continue;
    const a = S[k];
    const b = S[k + 1];
    const ya = ys[k];
    const yb = ys[k + 1];
    const wa = ya + S_WATER_UP;
    const wb = yb + S_WATER_UP;
    const ca = ya + S_COPING_UP;
    const cb = yb + S_COPING_UP;
    // Water.
    gb.surf = SURF.GLASS;
    gb.quadW(at(a, -W, wa), at(b, -W, wb), at(b, W, wb), at(a, W, wa), h.night ? WATER_NIGHT : WATER);
    for (const s of [-1, 1]) {
      // Inner face (above the water), outer face (down into the ground), coping on top.
      gb.surf = SURF.STONE;
      const fa = Math.min(ground(a, s * O), ya) - 0.3;
      const fb = Math.min(ground(b, s * O), yb) - 0.3;
      const q = (p0: V3, p1: V3, p2: V3, p3: V3, hex: number) => (s > 0 ? gb.quadW(p0, p1, p2, p3, hex) : gb.quadW(p1, p0, p3, p2, hex));
      q(at(b, s * W, wb - 0.05), at(a, s * W, wa - 0.05), at(a, s * W, ca), at(b, s * W, cb), BANK);
      q(at(a, s * O, fa), at(b, s * O, fb), at(b, s * O, cb), at(a, s * O, ca), BANK);
      q(at(a, s * (W - 0.06), ca), at(b, s * (W - 0.06), cb), at(b, s * (O + 0.06), cb), at(a, s * (O + 0.06), ca), COPING);
      // The walk on this bank: paving from the wall's foot out.
      const near = nearSign(a) === s;
      const wide = hairpin ? Math.min(3.2, Math.max(0.8, a.p.room - O - 0.8)) : near ? S_WALK - 0.25 : S_FAR - 0.2;
      gb.surf = SURF.STONE;
      const wy = (s0: Sec, off: number) => Math.max(ground(s0, off), Math.min(s0 === a ? ya : yb, ground(s0, off) + 0.25)) + 0.03;
      q(at(a, s * (O + wide), wy(a, s * (O + wide))), at(b, s * (O + wide), wy(b, s * (O + wide))), at(b, s * O, wy(b, s * O)), at(a, s * O, wy(a, s * O)), k % 2 ? WALK : 0x928c82);
    }
    // Colliders: one box over every four segments (8 m) of the walls.
    if (k % 4 === 0) {
      const e = S[Math.min(S.length - 1, k + 4)];
      const cx = (a.p.x + e.p.x) / 2;
      const cz = (a.p.z + e.p.z) / 2;
      const len = Math.hypot(e.p.x - a.p.x, e.p.z - a.p.z);
      if (len > 0.5) h.solidBox(cx, cz, Math.atan2(-(e.p.z - a.p.z), e.p.x - a.p.x), len / 2 + 0.3, O, ya + S_COPING_UP);
    }
    // Steam off the water.
    if (k % (rich() ? 3 : 6) === 1) {
      const s = r();
      h.puff(a.p.x + a.nx * (s - 0.5) * 2, wa, a.p.z + a.nz * (s - 0.5) * 2, s, 3 + s * 3, 0.9, 2.4, 0.38);
    } else r();
    // Lamps on the walks, willows over the water, bridges across.
    const idx = Math.round(a.p.i / 2) + (hairpin ? k : 0);
    if (idx % 8 === 3 && k > 1 && k < S.length - 3) {
      const s = side ? nearSign(a) || 1 : k % 16 < 8 ? 1 : -1;
      const off = s * (O + 0.45);
      lamp(h, a.p.x + a.nx * off, ground(a, off), a.p.z + a.nz * off);
    }
    if (idx % 7 === 5 && k > 1 && k < S.length - 2) {
      const s = side ? -(nearSign(a) || 1) : k % 14 < 7 ? -1 : 1;
      const off = s * (O + (side ? 1.6 : 1.1));
      const x = a.p.x + a.nx * off;
      const z = a.p.z + a.nz * off;
      const y0 = ground(a, off);
      gb.at(x, y0, z, r() * 6.28);
      willow({ gb, b: h.b }, 5.2 + r() * 1.6, r);
      gb.at(0, 0, 0, 0);
      h.solid(x, z, 0.3, 4);
    }
    if (idx % 22 === 11 && k > 2 && k < S.length - 4) bridge(h, a, ya, (idx >> 1) % 3, side ? -(nearSign(a) || 1) : 0);
  }
  // The ends: a closed end, or the mouth of a culvert under the road.
  const end = (s: Sec, y: number, culvert: boolean, sign: number) => {
    if (!(s.p.i >= h.a && s.p.i < h.e)) return;
    const c = y + S_COPING_UP;
    const tx = s.nz * sign;
    const tz = -s.nx * sign;
    const P = (off: number, yy: number, push = 0): V3 => [s.p.x + s.nx * off + tx * push, yy, s.p.z + s.nz * off + tz * push];
    gb.surf = SURF.STONE;
    gb.quadW(P(-O, y - 0.3), P(O, y - 0.3), P(O, c + (culvert ? 0.3 : 0)), P(-O, c + (culvert ? 0.3 : 0)), BANK);
    gb.quadW(P(O, y - 0.3), P(-O, y - 0.3), P(-O, c + (culvert ? 0.3 : 0)), P(O, c + (culvert ? 0.3 : 0)), BANK, 0.9);
    if (culvert) {
      // A dark arch where the water runs under the road.
      gb.quadW(P(-W + 0.2, y + S_WATER_UP - 0.05, -0.04), P(W - 0.2, y + S_WATER_UP - 0.05, -0.04), P(W - 0.2, c + 0.1, -0.04), P(-W + 0.2, c + 0.1, -0.04), 0x141618);
    } else if (sign < 0) {
      // The source: steam pouring off a timber trough over the head of the stream.
      gb.surf = SURF.TIMBER;
      gb.at(s.p.x, c, s.p.z, Math.atan2(-tz, tx));
      gb.box(0, 0.25, 0, 0.9, 0.5, S_WATER + 0.6, 0x6a4a30);
      gb.at(0, 0, 0, 0);
      h.puff(s.p.x, c + 0.3, s.p.z, 0.6, 7, 1.2, 3.4, 0.55);
    }
  };
  if (capA || culA) end(S[0], ys[0], culA, -1);
  if (capB || culB) end(S[S.length - 1], ys[S.length - 1], culB, 1);
}

/** A gas lamp on a walk (Ginzan): iron post, glass head, glowing after dark. */
function lamp(h: StreetHost, x: number, y: number, z: number): void {
  const { gb, win, night } = h;
  gb.surf = SURF.STEEL;
  gb.cylinder(x, z, 0.08, y, y + 3.1, 0x2a2a2e, 0, 0, 6);
  gb.box(x, y + 0.15, z, 0.34, 0.3, 0.34, 0x2a2a2e);
  win.surf = SURF.GLASS;
  win.box(x, y + 3.35, z, 0.4, 0.5, 0.4, night ? 0xffe0a0 : 0xe8e4d8);
  gb.box(x, y + 3.66, z, 0.56, 0.08, 0.56, 0x2a2a2e);
  h.solid(x, z, 0.18, 3.6);
  h.claim(x, z, 0.6);
}

/**
 * A footbridge across the stream at section `s`: 0 an arched wooden bridge in red lacquer or bare
 * wood, 1 a flat timber bridge with rails, 2 a stone arch with low parapets. `near` (along mode)
 * is the side of the road: a post there the car can hit.
 */
function bridge(h: StreetHost, s: Sec, y: number, kind: number, near: number): void {
  const { gb, win, night } = h;
  const O = S_WATER / 2 + S_WALL;
  const half = O + 0.7;
  const top = y + S_COPING_UP;
  const tx = s.nz;
  const tz = -s.nx;
  // The bridge's frame: local x across the stream, z along it.
  gb.at(s.p.x, 0, s.p.z, Math.atan2(-s.nz, s.nx));
  win.at(s.p.x, 0, s.p.z, Math.atan2(-s.nz, s.nx));
  void tx;
  void tz;
  const W = 1.8;
  const lac = h.b.season === 'winter' ? 0x8a2a1e : 0xb0301e;
  const n = 10;
  const yAt = (u: number) => top + 0.05 + (kind === 0 ? 0.75 * Math.sin(Math.PI * (u + half) / (2 * half)) : kind === 2 ? 0.35 * Math.sin(Math.PI * (u + half) / (2 * half)) : 0.15);
  const wood = kind === 0 ? ((s.p.i >> 3) % 2 ? lac : 0x6a4a30) : 0x7a5a3a;
  for (let q = 0; q < n; q++) {
    const u0 = -half + (q / n) * 2 * half;
    const u1 = -half + ((q + 1) / n) * 2 * half;
    const y0 = yAt(u0);
    const y1 = yAt(u1);
    gb.surf = kind === 2 ? SURF.STONE : SURF.BOARDS;
    const deck = kind === 2 ? 0x9a948a : 0x6a5038;
    gb.quad([u0, y0, W / 2], [u1, y1, W / 2], [u1, y1, -W / 2], [u0, y0, -W / 2], deck);
    gb.quad([u0, y0 - 0.25, W / 2], [u1, y1 - 0.25, W / 2], [u1, y1, W / 2], [u0, y0, W / 2], kind === 2 ? 0x8a8478 : wood);
    gb.quad([u1, y1 - 0.25, -W / 2], [u0, y0 - 0.25, -W / 2], [u0, y0, -W / 2], [u1, y1, -W / 2], kind === 2 ? 0x8a8478 : wood);
    if (kind === 2) {
      // Low stone parapets.
      for (const sz of [-1, 1]) gb.box((u0 + u1) / 2, (y0 + y1) / 2 + 0.3, (sz * (W - 0.2)) / 2, u1 - u0 + 0.02, 0.6, 0.2, 0x9e988c);
    } else {
      // Rails on posts.
      gb.surf = SURF.TIMBER;
      for (const sz of [-1, 1]) {
        gb.box((u0 + u1) / 2, (y0 + y1) / 2 + 0.85, (sz * (W - 0.1)) / 2, u1 - u0 + 0.02, 0.08, 0.08, wood);
        if (q % 2 === 0) gb.box(u0, y0 + 0.45, (sz * (W - 0.1)) / 2, 0.09, 0.9, 0.09, wood);
      }
    }
  }
  // Posts at the four corners with a giboshi cap; lanterns on the stone bridge's.
  for (const su of [-1, 1])
    for (const sz of [-1, 1]) {
      const u = su * half;
      gb.surf = kind === 2 ? SURF.STONE : SURF.TIMBER;
      gb.box(u, yAt(u) + 0.55, (sz * (W - 0.1)) / 2, 0.16, 1.1, 0.16, kind === 2 ? 0x9e988c : wood);
      if (kind === 2) {
        win.surf = SURF.GLASS;
        win.box(u, yAt(u) + 1.25, (sz * (W - 0.1)) / 2, 0.28, 0.3, 0.28, night ? 0xffd890 : 0xe8e0d0);
        gb.box(u, yAt(u) + 1.45, (sz * (W - 0.1)) / 2, 0.42, 0.08, 0.42, 0x6e6a64);
      } else if (kind === 0) {
        gb.surf = SURF.METAL;
        gb.cylinder(u, (sz * (W - 0.1)) / 2, 0.09, yAt(u) + 1.1, yAt(u) + 1.18, 0xc8a040, 0.14, 0xc8a040, 6);
      }
    }
  gb.at(0, 0, 0, 0);
  win.at(0, 0, 0, 0);
  // The car can hit the end posts on the road's bank.
  for (const su of near ? [near] : [-1, 1])
    for (const sz of [-1, 1]) {
      const ox = s.p.x + s.nx * su * half + s.nz * sz * (W / 2);
      const oz = s.p.z + s.nz * su * half - s.nx * sz * (W / 2);
      h.solid(ox, oz, 0.2, 1.2);
    }
  h.claim(s.p.x, s.p.z, half + 0.5);
}

/** The road over the stream at a hairpin: stone parapets with lantern posts along both edges of the road. */
function roadBridge(h: StreetHost, pts: StreamPt[]): void {
  const { road, gb } = h;
  const under = pts.filter((q) => q.under);
  if (!under.length) return;
  const kit = { gb: h.gb, win: h.win, night: h.night };
  // Where the stream meets each edge of the road: the first and last points under it.
  for (const q of [under[0], under[under.length - 1]]) {
    const ni = road.nearestIndex(q.x, q.z);
    if (ni < 0) continue;
    const hw = h.half(ni);
    const lat = (q.x - road.xs[ni]) * -road.dzs[ni] + (q.z - road.zs[ni]) * road.dxs[ni];
    const sgn = lat < 0 ? -1 : 1;
    const off = hw + 0.45;
    const cx = road.xs[ni] - road.dzs[ni] * sgn * off;
    const cz = road.zs[ni] + road.dxs[ni] * sgn * off;
    const y = road.ys[ni];
    const L = S_WATER + 2 * S_WALL + 1.6;
    const rot = Math.atan2(-road.dzs[ni], road.dxs[ni]);
    gb.at(cx, y, cz, rot);
    h.win.at(cx, y, cz, rot);
    gb.surf = SURF.STONE;
    gb.box(0, 0.4, 0, L, 0.8, 0.4, 0x9e988c, 0xb0aa9e);
    for (const s of [-1, 1]) {
      gb.box((s * L) / 2, 0.65, 0, 0.5, 1.3, 0.5, 0x8e887c);
      chochin(kit, (s * L) / 2, 1.75, 0, true, 0.9);
    }
    gb.at(0, 0, 0, 0);
    h.win.at(0, 0, 0, 0);
    h.solidBox(cx, cz, rot, L / 2 + 0.25, 0.25, y + 0.8);
  }
}
