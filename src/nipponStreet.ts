// The street of the old quarters (nipponOld.ts), as the Japan set piece's
// scene draws it beside the plots (nippon.ts `Scene`):
// - stone paving laid over the road through the quarter, in whole runs with a
//   granite threshold where it starts and ends (`pavedAt`; the car still
//   drives on the road's own surface: flagstones grip like tarmac);
// - strings of paper lanterns across the street, eave to eave: every few
//   metres in festival, now and then in the quiet blocks that hang lanterns;
// - the onsen street's hot creek (nipponStream.ts): sunken between rough
//   stone banks, rocks, small falls, plants and mineral stains in it, steam
//   off it, a low kerb with posts and chains on top (lower and giving where
//   the creek is on the outside of a fast bend), paved walks, gas lamps and
//   willows on its banks, footbridges across on abutments, every end a
//   culvert under a paved crossing, a spring among rocks, or the road; where
//   the road crosses it at a hairpin, stone parapets on the road bridge.
// Everything goes into the scene's merged builders but the paving, which is
// one mesh of its own per stretch (+1 draw call where there is an old quarter).
// Rolls: `stream(seed, STREET_SALT)` per stretch, never the scene's own roll;
// the creek's details come from hashes of their road samples, so stretches agree.

import * as THREE from 'three';
import { surfaceAtlas, SURF, SURF_SIZE } from './atlas';
import type { Biome } from './biomes';
import type { FabricRoad, Plot, Street } from './fabric';
import { Drape, onGround, ROAD_LIFT, type DV, type HeightSource } from './ground';
import { smoothstep, stream, valueNoise } from './noise';
import { chochin, willow } from './nipponOldMesh';
import { lanternsAt } from './nipponOld';
import { bridgeDeck, creekBridges, creekReach, walkOut, walkPieces, capPieces, capPoint, CAP_ROWS, creekCovers, creekRuns, inChannel, h32, pavedAt, S_BRIDGE, S_VERGE, S_BANK, S_BED, S_CAP, S_DROP, S_EDGE, S_FAR, S_HALF, S_KERB, S_KERB_UP, S_WATER, type CreekRun, type EndKind, type StreamHost } from './nipponStream';
import { onsenLook, type OnsenLook } from './districts';
import { evening, groundPool, streak } from './onsenGlow';
import { atMouth, axisOf, onAxis, onStreet, WALK as BESIDE } from './sideStreets';
import { deepSnow, type Snow, snowCap, snowOf, snowRoll } from './onsenHouses';
import { crowd, Guests } from './onsenPeople';
import type { PeopleWorld } from './peopleAside';
import type { LooseList } from './looseProps';
import { kerbLight, lampPost, WALK_LEN, walkThing, type WalkThing } from './onsenProps';
import { retroMaterial } from './retro';
import { settings } from './settings';
import { GB } from './structures';
import { hasFront, setbackAt, toLocal } from './townKit';
import { reach } from './townFront';
import { PAVEMENT, PAVEMENT_UP, type PavedRoad } from './stonePaving';
import { noseAt } from './creekNose';
import { onJoint } from './townJoints';

const STREET_SALT = 0x3ad1e6f7;

type V3 = [number, number, number];
type Frame_ = Fr;

export interface StreetHost {
  road: FabricRoad;
  b: Biome;
  a: number;
  e: number;
  k: number;
  plots: Plot[];
  streets: Street[];
  gb: GB;
  win: GB;
  /** What the car can knock over. */
  loose: LooseList;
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
  /** Free ground for scenery at sample i, `margin` m off the road's edge (off plots, streets and stands). */
  free(x: number, z: number, i: number, margin: number): boolean;
}

/** The character of the onsen street at sample i (null elsewhere). */
function lookAt(h: StreetHost, i: number): OnsenLook | null {
  const d = h.sh.districtAt(i);
  return d?.kind === 'onsenstreet' ? onsenLook(d) : null;
}

/** How wet the stone is (0..1): the weather's, and an onsen street in winter is cleared, wet and steaming. */
function wetStone(h: StreetHost): number {
  return Math.max(h.b.wet ?? 0, deepSnow(h.b) ? 0.75 : 0);
}

const OLD = new Set(['oldtown', 'matsuri', 'onsenstreet']);
const rich = () => settings.graphics === 'high';
const mats = new Map<string, THREE.Material>();
/** Everything of the old quarters' street in samples [a, e) of the stretch, in steps. */
export function* drawStreet(h: StreetHost): Generator<void, void, void> {
  const r = stream((h.k * 0x9e3779b1) ^ 0x51ed, STREET_SALT);
  let any = false;
  for (let i = h.a; i < h.e; i += 4) if (OLD.has(h.districtKind(i) ?? '') && h.density(i) >= 0.55) any = true;
  if (!any && !creekRuns(h.sh).some((run) => run.pts.some((q) => q.i >= h.a && q.i < h.e))) return;
  yield* paving(h);
  yield;
  yield* pavement(h);
  yield;
  lanternStrings(h, r);
  yield;
  yield* creeks(h);
  yield;
  yield* onsenStreet(h);
  yield;
  const guests = new Guests();
  strollers(h, guests);
  guests.finish(h.group, h.road as unknown as PeopleWorld);
}

// ------------------------------------------------------------------ paving

const PAVE = 0x9e998e;
const GRANITE = 0x6e6a64;
const SETTS = 0x5e5a54;
/** Widths of the granite line along the road's edges and of the band across it at a run's ends (m). */
const KERB_LINE = 0.35;
const BAND = 0.6;

function* paving(h: StreetHost): Generator<void, void, void> {
  const { road } = h;
  // Draped as the road's own ribbon is, a little over it: one sheet of flagstones (the stone texture, laid
  // by the map: no seams, no tiling per slab), a granite line along both edges, and a straight band of
  // granite setts where the stone starts and stops. No piece lies over another.
  const g = new Drape(road as unknown as HeightSource, ROAD_LIFT + 0.01, [3, 2, 1], 0.018);
  const inv = 1 / SURF_SIZE[SURF.STONE];
  const col = new THREE.Color();
  // A point at a fraction of a sample, `off` out from the centre line.
  const V = (kf: number, u: number, hex: number): DV => {
    const k = Math.max(0, Math.min(road.xs.length - 2, Math.floor(kf)));
    const t = kf - k;
    const L = (v: ArrayLike<number>) => v[k] + (v[k + 1] - v[k]) * t;
    const hw = h.half(k) + (h.half(k + 1) - h.half(k)) * t;
    const e = hw + 0.1;
    const off = Math.abs(u) > 1 ? Math.sign(u) * e : Math.abs(u) === 1 ? Math.sign(u) * (e - KERB_LINE) : u * hw;
    const x = L(road.xs) - L(road.dzs) * off;
    const z = L(road.zs) + L(road.dxs) * off;
    col.setHex(hex);
    return { x, z, a: [col.r, col.g, col.b, x * inv, z * inv, SURF.STONE] };
  };
  const cols = [-2, -1, -0.5, 0, 0.5, 1, 2];
  const row = (s0: number, s1: number, hex: number) => {
    for (let c = 0; c + 1 < cols.length; c++) {
      const hx = c === 0 || c === cols.length - 2 ? GRANITE : hex;
      const p = V(s0, cols[c], hx);
      const q = V(s0, cols[c + 1], hx);
      const r = V(s1, cols[c], hx);
      const t = V(s1, cols[c + 1], hx);
      g.tri(p, q, r);
      g.tri(q, t, r);
    }
  };
  const last = road.xs.length - 1;
  for (let i = Math.ceil(h.a / 2) * 2; i < h.e && i + 2 <= last; i += 2) {
    if (!pavedAt(h.sh, i)) continue;
    if (i % 16 === 0) yield;
    g.level = road.ys[i] + 0.5;
    const s0 = pavedAt(h.sh, i - 2) ? i : i + BAND;
    const s1 = pavedAt(h.sh, i + 2) ? i + 2 : i + 2 - BAND;
    const dark = deepSnow(h.b) && lookAt(h, i) ? 0.52 : 1;
    if (s0 > i) row(i, s0, mul(SETTS, dark));
    row(s0, s1, mul(PAVE, dark));
    if (s1 < i + 2) row(s1, i + 2, SETTS);
  }
  if (!g.idx.length) return;
  yield;
  const geo = g.geometry(['color', 'uv', 'aCell']);
  const wet = wetStone(h);
  const key = `pave-${Math.round(wet * 10)}`;
  let m = mats.get(key);
  if (!m) mats.set(key, (m = onGround(retroMaterial({ atlas: surfaceAtlas(), side: THREE.DoubleSide, reflect: Math.max(0.04, wet * 0.5), spec: 0.15 + wet * 1.2, gloss: 40 }), 2.5)));
  h.group.add(new THREE.Mesh(geo, m));
}

/** Is p on the forecourt of a front plot (between its front and the road, or the creek's walk)? */
function fronted(h: StreetHost, p: V3, joints = true): boolean {
  return h.plots.some((q) => {
    if (!hasFront(q) || (q.x - p[0]) ** 2 + (q.z - p[2]) ** 2 > 900) return false;
    if (joints && onJoint(q, h.road, p[0], p[2])) return true;
    const { lx, lz } = toLocal(q, p[0], p[2]);
    return Math.abs(lx) < q.w / 2 && Math.abs(lz) < q.d / 2 + 3;
  });
}

/** A strip of pavement with a stone edge along both sides of the stone, wherever nothing else meets the road there. */
function* pavement(h: StreetHost): Generator<void, void, void> {
  const { road, gb } = h;
  const met = (i: number, side: number): boolean => {
    const off = h.half(i) + 0.8;
    const x = road.xs[i] - road.dzs[i] * side * off;
    const z = road.zs[i] + road.dxs[i] * side * off;
    if (creekCovers(h.sh, x, z, 0.2)) return true;
    // (V2: the mouths of side streets have a pavement of their own, round their corners.)
    if (h.streets.some((s) => s.mouth && s.mouth.hand === side && i > s.mouth.a - 0.5 && i < s.mouth.e + 0.5)) return true;
    // (Joints of forecourts run on under it, S7: they do not count here.)
    return fronted(h, [x, 0, z], false);
  };
  const snow = deepSnow(h.b);
  const V = (i: number, side: number, out: number): V3 => {
    const off = h.half(i) + out;
    const x = road.xs[i] - road.dzs[i] * side * off;
    const z = road.zs[i] + road.dxs[i] * side * off;
    return [x, road.ys[i] + PAVEMENT_UP, z];
  };
  const fronts = h.plots.filter(hasFront);
  const ends = new Map(fronts.map((p) => [p, p.reach ?? reach(p, fronts)]));
  /** Is any of the metre of pavement from sample j, `o0` to `o1` out, left bare (and none of it on a plot that lies lower)? */
  const gap = (j: number, side: number, o0: number, o1: number): boolean => {
    let bare = false;
    const near = fronts.filter((p) => p.side === side && Math.abs(p.i - j) < p.w / 2 + 20);
    for (const f of [0.1, 0.5, 0.9])
      for (const u of [0.15, 0.85]) {
        const [a, b] = [V(j, side, o0 + (o1 - o0) * u), V(j + 1, side, o0 + (o1 - o0) * u)];
        const [x, z] = [a[0] + (b[0] - a[0]) * f, a[2] + (b[2] - a[2]) * f];
        let on = creekCovers(h.sh, x, z, -0.35) || h.streets.some((s) => s.mouth && Math.hypot(s.x0 - x, s.z0 - z) < 60 && onStreet(s, road, x, z, -0.2));
        for (const p of near) {
          if (on) break;
          const { lx, lz } = toLocal(p, x, z);
          const [l, r] = ends.get(p)!;
          if (Math.abs(lx) < p.w / 2 && Math.abs(lz) < p.d / 2 && p.y < a[1]) return false;
          on = lx > 0.2 - p.w / 2 - l && lx < p.w / 2 + r - 0.2 && Math.abs(lz) < p.d / 2 + setbackAt(p, road, lx) - 0.1;
        }
        bare ||= !on;
      }
    return bare;
  };
  // (A little lower than what it runs on under.)
  const low = (i: number, side: number, out: number): V3 => {
    const p = V(i, side, out);
    return [p[0], p[1] - 0.03, p[2]];
  };
  gb.at(0, 0, 0, 0);
  for (const side of [-1, 1]) {
    for (let i = Math.ceil(h.a / 2) * 2; i < h.e && i + 2 < road.xs.length; i += 2) {
      if (!pavedAt(h.sh, i)) continue;
      const cols = [0, 0.3, 1, PAVEMENT];
      // (P1: forecourts and creek walks on either hand may still leave a gap between them, as where the road bends away: that is paved too.)
      if (met(i, side) && met(i + 2, side)) {
        if (i % 8 === 0) yield;
        // (Others may have built in between.)
        gb.at(0, 0, 0, 0);
        gb.surf = SURF.STONE;
        for (let c = 0; c < 3; c++)
          for (const j of [i, i + 1])
            if (gap(j, side, cols[c], cols[c + 1])) gb.paveW(low(j, side, cols[c]), low(j + 1, side, cols[c]), low(j + 1, side, cols[c + 1]), low(j, side, cols[c + 1]), c === 0 ? KERB : snow ? mul(WALK, 0.7) : WALK);
        continue;
      }
      gb.surf = SURF.STONE;
      for (let c = 0; c < 3; c++) gb.paveW(V(i, side, cols[c]), V(i + 2, side, cols[c]), V(i + 2, side, cols[c + 1]), V(i, side, cols[c + 1]), c === 0 ? KERB : snow ? mul(WALK, 0.7) : WALK);
      edging(gb, V(i, side, PAVEMENT - 0.2), V(i + 2, side, PAVEMENT - 0.2), V(i, side, PAVEMENT), V(i + 2, side, PAVEMENT));
    }
  }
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

// ------------------------------------------------------------------ the hot creek

const WATER = 0x3a645c;
const WATER_NIGHT = 0x1c4244;
const BANK = 0x7e786c;
const BANK2 = 0x6a665c;
const KERB = 0xa49e92;
const WALK = 0xa8a296;
const POST = 0x8e887c;
const CHAIN = 0x2a2624;
const ROCK = [0x7a746a, 0x8a8478, 0x6e6a62, 0x948c7e];

/** A creek point's frame: centre, unit across (n, to the left of the flow), unit along (u), walks' level. */
interface Fr {
  x: number;
  z: number;
  nx: number;
  nz: number;
  ux: number;
  uz: number;
  y: number;
}

function frame(run: CreekRun, k: number): Fr {
  const q = run.pts[k];
  return { x: q.x, z: q.z, nx: run.nx[k], nz: run.nz[k], ux: run.nz[k], uz: -run.nx[k], y: q.y };
}

const at = (f: Fr, lat: number, y: number, along = 0): V3 => [f.x + f.nx * lat + f.ux * along, y, f.z + f.nz * lat + f.uz * along];

/** The creek runs with a point in this stretch. */
function* creeks(h: StreetHost): Generator<void, void, void> {
  for (const run of creekRuns(h.sh)) {
    if (!run.pts.some((q) => q.i >= h.a && q.i < h.e)) continue;
    yield* creekRun(h, run);
  }
}

function* creekRun(h: StreetHost, run: CreekRun): Generator<void, void, void> {
  const { gb, road } = h;
  const P = run.pts;
  if (P.length < 2) return;
  const W = S_WATER / 2;
  const owned = (k: number) => P[k].i >= h.a && P[k].i < h.e;
  const G = (x: number, z: number) => road.heightAt(x, z);
  const bridges = creekBridges(run);
  const nearBridge = (k: number) => bridges.has(k - 1) || bridges.has(k) || bridges.has(k + 1);
  gb.at(0, 0, 0, 0);
  h.win.at(0, 0, 0, 0);
  // Which side of the centre line is the road's (along: the kerb there gives where soft)?
  const roadLat = run.side === 0 ? 0 : run.side > 0 ? -1 : 1;
  const snow = snowOf(h.b);
  const lit = evening(h.b) >= 0.3;
  for (let k = 0; k + 1 < P.length; k++) {
    if (!owned(k)) continue;
    if (k % 8 === 7) yield;
    const a = frame(run, k);
    const b = frame(run, k + 1);
    const look = lookAt(h, P[k].i) ?? 'grand';
    const hk = h32(P[k].i * 131 + k * 17 + run.side * 7);
    // Water: a flat sheet from bank to bank, a little under the banks' feet.
    const wa = a.y - S_DROP;
    const wb = b.y - S_DROP;
    gb.surf = SURF.GLASS;
    gb.quadW(at(a, -W - 0.2, wa), at(b, -W - 0.2, wb), at(b, W + 0.2, wb), at(a, W + 0.2, wa), h.night ? WATER_NIGHT : evening(h.b) >= 0.7 ? 0x2e5654 : WATER);
    for (const s of [-1, 1]) {
      const soft = s === roadLat && (run.soft[k] || run.soft[k + 1]);
      const q = (p0: V3, p1: V3, p2: V3, p3: V3, hex: number, kk = 1) => (s > 0 ? gb.quadW(p0, p1, p2, p3, hex, kk) : gb.quadW(p1, p0, p3, p2, hex, kk));
      // The bank: rough stone, from the kerb's inner face down past the water, with a bulge midway.
      gb.surf = SURF.DRYSTONE;
      const ja = 0.1 * (h32(P[k].i * 3 + s) - 0.5);
      const jb = 0.1 * (h32(P[k + 1].i * 3 + s + (k + 1) * 5) - 0.5);
      const midA = s * (W + S_BANK * 0.45 + ja);
      const midB = s * (W + S_BANK * 0.45 + jb);
      q(at(a, s * S_HALF, a.y - 0.02), at(b, s * S_HALF, b.y - 0.02), at(b, midB, b.y - S_DROP * 0.55), at(a, midA, a.y - S_DROP * 0.55), BANK);
      q(at(a, midA, a.y - S_DROP * 0.55), at(b, midB, b.y - S_DROP * 0.55), at(b, s * (W - 0.05), wb - 0.3), at(a, s * (W - 0.05), wa - 0.3), BANK2);
      // Mineral stains just over the water (ochre and white), now and then.
      if (h32(P[k].i * 11 + s * 3) < 0.35) {
        const t0 = at(a, s * (W + 0.18), wa + 0.38);
        const t1 = at(b, s * (W + 0.18), wb + 0.38);
        const p0 = at(a, s * (W + 0.02), wa + 0.04);
        const p1 = at(b, s * (W + 0.02), wb + 0.04);
        gb.surf = SURF.GRAIN;
        q(t0, t1, p1, p0, h32(P[k].i + s) < 0.5 ? 0xb8803a : 0xd8d2c0);
      }
      // The kerb: a low stone edge over the bank, lower where it gives.
      gb.surf = SURF.STONE;
      const up = soft ? 0.08 : S_KERB_UP;
      const i0 = s * S_HALF;
      const o0 = s * S_EDGE;
      q(at(a, i0, a.y + up), at(b, i0, b.y + up), at(b, o0, b.y + up), at(a, o0, a.y + up), KERB);
      q(at(b, i0, b.y - 0.25), at(a, i0, a.y - 0.25), at(a, i0, a.y + up), at(b, i0, b.y + up), KERB, 0.85);
      q(at(a, o0, a.y + up), at(a, o0, a.y - 0.05), at(b, o0, b.y - 0.05), at(b, o0, b.y + up), KERB, 0.9);
      if (snow) {
        // Snow on the kerb: a thick round roll, its edge hanging over the bank; the bank under it down to
        // where the warm water keeps the stone bare.
        gb.surf = SURF.SNOW;
        const t = 0.28 + 0.14 * h32(P[k].i * 17 + s);
        const t1 = 0.28 + 0.14 * h32(P[k + 1].i * 17 + s);
        const roll = (f: Frame_, th: number): V3[] => [
          at(f, s * (S_HALF - 0.08), f.y - 0.12),
          at(f, s * (S_HALF - 0.2), f.y + up + th * 0.3),
          at(f, s * (S_HALF - 0.08), f.y + up + th * 0.85),
          at(f, s * (S_HALF + S_KERB * 0.5), f.y + up + th),
          at(f, s * (S_EDGE + 0.03), f.y + up + th * 0.6),
          at(f, s * (S_EDGE + 0.08), f.y + up - 0.04),
        ];
        const ra = roll(a, t);
        const rb = roll(b, t1);
        for (let j = 0; j < 5; j++) q(ra[j], rb[j], rb[j + 1], ra[j + 1], j === 0 || j === 4 ? snow.edge : snow.top, j === 0 || j === 4 ? snow.ke : snow.k);
        const la = 0.55 + 0.4 * h32(P[k].i * 23 + s * 5);
        const lb = 0.55 + 0.4 * h32(P[k + 1].i * 23 + s * 5);
        const bk = (f: Frame_, l: number, lift: number): V3 => at(f, s * (S_HALF - S_BANK * 0.55 * l - 0.16 * lift), f.y - S_DROP * 0.55 * l + 0.14 * lift);
        q(bk(a, 0, 1), bk(b, 0, 1), bk(b, lb, 1), bk(a, la, 1), snow.top, snow.k * 0.97);
        q(bk(a, la, 1), bk(b, lb, 1), bk(b, lb + 0.14, 0), bk(a, la + 0.14, 0), snow.edge, snow.ke * 0.92);
      }
      // Low lights on the kerb, their glow in the water under them.
      if ((k + (s > 0 ? 1 : 0)) % 3 === 1 && !bridges.has(k) && !soft) {
        const p = at(a, s * (S_HALF + S_KERB / 2), 0, 1);
        const y = (a.y + b.y) / 2 + up;
        kerbLight(h, p[0], y, p[2]);
        if (lit) {
          const g = at(a, s * (S_EDGE + 0.35), 0, 1);
          groundPool(g[0], G(g[0], g[2]) + 0.12, g[2], 1.3, 0xff9638, 0.32);
          const w = at(a, s * (W - 0.1), wa + 0.03, 1);
          streak(w[0], w[1], w[2], 0.13, 2.4, 0xffa850, 0.6);
        }
      }
      // Posts and chains on the kerb (none where it gives, none at a footbridge).
      if (!soft && !bridges.has(k)) {
        const pl = s * (S_HALF + S_KERB / 2);
        const pa = at(a, pl, a.y + up);
        if (k % 2 === 0 || rich()) {
          gb.at(pa[0], pa[1], pa[2], Math.atan2(-a.uz, a.ux));
          gb.box(0, 0.36, 0, 0.14, 0.72, 0.14, POST);
          gb.box(0, 0.75, 0, 0.18, 0.06, 0.18, mul(POST, 0.9));
          if (snow) {
            snowCap(gb, snow, 0, 0.77, 0, 0.25, 0.25, 0.26);
            gb.surf = SURF.STONE;
          }
          gb.at(0, 0, 0, 0);
        }
        // The chain to the next post: two sagging pieces (one on lower settings); open at a footbridge.
        const pb = at(b, pl, b.y + up);
        const top = 0.62;
        const sag = 0.16;
        const pieces = bridges.has(k + 1) ? 0 : rich() ? 2 : 1;
        for (let c = 0; c < pieces; c++) {
          const t0 = c / pieces;
          const t1 = (c + 1) / pieces;
          const y0 = top - sag * 4 * t0 * (1 - t0);
          const y1 = top - sag * 4 * t1 * (1 - t1);
          const c0: V3 = [pa[0] + (pb[0] - pa[0]) * t0, pa[1] + (pb[1] - pa[1]) * t0 + y0, pa[2] + (pb[2] - pa[2]) * t0];
          const c1: V3 = [pa[0] + (pb[0] - pa[0]) * t1, pa[1] + (pb[1] - pa[1]) * t1 + y1, pa[2] + (pb[2] - pa[2]) * t1];
          gb.surf = SURF.STEEL;
          gb.quadW(c0, c1, [c1[0], c1[1] - 0.04, c1[2]], [c0[0], c0[1] - 0.04, c0[2]], CHAIN);
          gb.quadW(c1, c0, [c0[0], c0[1] - 0.04, c0[2]], [c1[0], c1[1] - 0.04, c1[2]], CHAIN);
        }
      }
      // The walk on this bank, from the kerb out, on the ground the floors set to its level.
      gb.surf = SURF.STONE;
      const fa = walkOut(run, k, s);
      const fb = walkOut(run, k + 1, s);
      const wy = (f: Fr, lat: number) => {
        const p = at(f, lat, 0);
        return G(p[0], p[2]) + 0.07;
      };
      walkPieces(road, run, k, s as 1 | -1, (p, q0, r, t) => gb.paveW(p, q0, r, t, WALK));
      // Its outer edge: a line of stones a little proud, down into the ground, so grass meets it cleanly.
      // (S7: none where it runs into another creek's walk, or the road's pavement.)
      if (s !== roadLat && !inPaving(h, run, at(a, s * fa, 0)) && !inPaving(h, run, at(b, s * fb, 0))) edging(gb, at(a, s * (fa - 0.2), wy(a, s * (fa - 0.2))), at(b, s * (fb - 0.2), wy(b, s * (fb - 0.2))), at(a, s * fa, wy(a, s * fa)), at(b, s * fb, wy(b, s * fb)));
      // Behind the far walk a strip of verge (the ground there may be drawn lowered), a stone edge before it.
      // (Not before a house: its forecourt meets the walk, and grass laid over that shows through.)
      if (run.side !== 0 && s !== roadLat && !(fronted(h, at(a, s * (fa + 0.5), 0)) && fronted(h, at(b, s * (fb + 0.5), 0)))) {
        const vy = (f: Fr, lat: number) => wy(f, lat) - 0.02;
        gb.surf = SURF.GRAIN;
        q(at(a, s * (fa + S_VERGE), vy(a, s * (fa + S_VERGE))), at(b, s * (fb + S_VERGE), vy(b, s * (fb + S_VERGE))), at(b, s * fb, vy(b, s * fb)), at(a, s * fa, vy(a, s * fa)), h.b.groundColor2);
      }
    }
    // Rocks along the water's edges and now and then in the stream; plants on the banks.
    const nr = (rich() ? 2 : 1) + (look === 'village' ? 2 : 0);
    for (let j = 0; j < nr; j++) {
      const hr = h32(P[k].i * 53 + j * 977 + k);
      const s = hr < 0.5 ? -1 : 1;
      const lat = s * (W - 0.15 - 0.3 * h32(P[k].i * 7 + j));
      const t = h32(P[k].i * 29 + j * 13);
      const p = at(a, lat, wa - 0.12, t * 2);
      rock(gb, p, (look === 'village' ? 0.4 : 0.25) + (look === 'village' ? 0.55 : 0.3) * h32(P[k].i + j * 31), ROCK[(P[k].i + j) % ROCK.length], hr * 6.28);
    }
    if (hk < 0.12) rock(gb, at(a, (hk - 0.06) * 8, wa - 0.18, 1), 0.35 + hk * 2, ROCK[k % ROCK.length], hk * 40);
    if (rich() && h32(P[k].i * 5 + 3) < 0.4) {
      const s = h32(P[k].i * 9) < 0.5 ? -1 : 1;
      const p = at(a, s * (W + S_BANK * 0.3), a.y - S_DROP * 0.62);
      gb.surf = SURF.GRAIN;
      gb.at(p[0], p[1], p[2], hk * 6.28);
      gb.box(0, 0.12, 0, 0.55, 0.26, 0.4, 0x4a6a32);
      gb.box(0.12, 0.22, 0.05, 0.3, 0.22, 0.3, 0x5a7a3a);
      gb.at(0, 0, 0, 0);
    }
    // A small fall over a line of rocks now and then.
    if (k > 3 && k < P.length - 4 && h32(P[k].i * 61 + 5) < 0.06 && !nearBridge(k)) {
      for (let c = 0; c < 5; c++) rock(gb, at(a, -W + 0.3 + c * ((S_WATER - 0.6) / 4), wa - 0.08), 0.32, ROCK[c % ROCK.length], c * 1.3);
      gb.surf = SURF.GLASS;
      gb.quadW(at(a, -W + 0.1, wa + 0.03, 0.15), at(a, W - 0.1, wa + 0.03, 0.15), at(a, W - 0.1, wa - 0.02, 0.9), at(a, -W + 0.1, wa - 0.02, 0.9), 0xd8e8e4);
    }
    // Steam off the water.
    if (k % (rich() ? 3 : 6) === 1) {
      const s = h32(P[k].i * 41);
      h.puff(a.x + a.nx * (s - 0.5) * 2, wa, a.z + a.nz * (s - 0.5) * 2, s, 3 + s * 3, 0.9, 2.4, 0.38);
    }
    // Lamps on the walks, willows on the far walk (or by turns on a hairpin's).
    const idx = Math.round(P[k].i / 2) + (run.side === 0 ? k : 0);
    if (idx % 8 === 3 && k > 1 && k < P.length - 3 && !nearBridge(k)) {
      const s = run.side === 0 ? (k % 16 < 8 ? 1 : -1) : roadLat;
      const p = at(a, s * (S_EDGE + 0.4), 0);
      lamp(h, p[0], G(p[0], p[2]), p[2], Math.atan2(-a.uz, a.ux), look !== 'village');
      if (lit) {
        const w = at(a, s * (W - 0.05), wa + 0.03);
        streak(w[0], w[1], w[2], 0.24, 3.4, 0xffc070, 0.95);
        const o = at(a, -s * (W * 0.3), wa + 0.03, 0.6);
        streak(o[0], o[1], o[2], 0.16, 2.2, 0xffb060, 0.5);
      }
    }
    // The lit windows over the far bank, standing in the water: broad dim streaks, by turns.
    if (lit && k % 2 === 0 && h32(P[k].i * 73 + run.id) < 0.75) {
      const far = run.side === 0 ? (h32(P[k].i * 79) < 0.5 ? 1 : -1) : -roadLat;
      const w = at(a, far * W * (0.2 + 0.7 * h32(P[k].i * 83)), wa + 0.025, h32(P[k].i * 89) * 2);
      streak(w[0], w[1], w[2], 0.3 + 0.3 * h32(P[k].i * 97), 2.8, h32(P[k].i * 101) < 0.7 ? 0xff9c40 : 0xffd08a, 0.42);
    }
    const every = look === 'willow' ? 5 : look === 'grand' ? 9 : 14;
    if (idx % every === every - 2 && k > 1 && k < P.length - 2 && !nearBridge(k)) {
      const s = run.side === 0 ? (Math.floor(idx / every) % 2 ? -1 : 1) : -roadLat;
      const room = run.side === 0 ? P[k].room - S_EDGE : S_FAR;
      if (room > 1.6) {
        const p = at(a, s * (S_EDGE + Math.min(0.6, room - 0.6)), 0);
        const y0 = G(p[0], p[2]);
        willow(road, p[0], y0, p[2], 6.2 + 1.2 * h32(P[k].i * 997));
        h.solid(p[0], p[2], 0.3, 4);
      }
    } else if (run.side !== 0 && idx % 5 === 1 && k > 2 && k < P.length - 3 && !nearBridge(k)) {
      // On the outer edge of the far walk: benches, planters, barrels, a stall now and then.
      const roll = h32(P[k].i * 107 + 5);
      const kind: WalkThing = roll < 0.25 ? 'bench' : roll < 0.5 ? 'planter' : roll < 0.62 ? 'barrels' : look === 'village' ? 'steambox' : roll < 0.85 ? 'stall' : 'bench';
      const p = at(a, -roadLat * (S_EDGE + S_FAR - 0.62), 0, 0.5);
      if (!steps(h, p[0], p[2], WALK_LEN[kind] / 2 + 0.4)) {
        // (Its front, local z, looks back over the creek to the road.)
        const rot = Math.atan2(a.nx * roadLat, a.nz * roadLat);
        const y = G(p[0], p[2]) + 0.08;
        gb.at(p[0], y, p[2], rot);
        h.win.at(p[0], y, p[2], rot);
        let n = 0;
        walkThing(h, kind, () => h32(P[k].i * 211 + n++ * 37));
        gb.at(0, 0, 0, 0);
        h.win.at(0, 0, 0, 0);
        if (kind === 'steambox') h.puff(p[0], y + 0.9, p[2], 0.4, 2.4, 0.3, 1.0, 0.4);
      }
    }
    if (snow && run.side !== 0 && k % 3 === 0 && idx % 5 !== 1 && !nearBridge(k)) {
      const p = at(a, -roadLat * (S_EDGE + S_FAR - 0.6), 0, 1);
      if (!steps(h, p[0], p[2], 2) && h32(P[k].i * 113) < 0.75) heap(h, p[0], p[2], Math.atan2(-a.uz, a.ux), 3.4 + 1.6 * h32(P[k].i * 127), 0.72, 0.55 + 0.5 * h32(P[k].i * 131));
    }
    if (look === 'village' && rich()) pipes(h, a, b, run.side === 0 ? 1 : -roadLat, k);
    if (bridges.has(k)) bridge(h, run, k);
    // Colliders: the kerb on the road's side (both kerbs on a hairpin), one box over every four segments.
    if (k % 4 === 0) {
      const e = Math.min(P.length - 1, k + 4);
      const f = frame(run, e);
      for (const s of run.side === 0 ? [-1, 1] : [roadLat]) {
        let soft = false;
        for (let j = k; j <= e; j++) if (run.soft[j]) soft = true;
        if (soft && run.side !== 0) continue;
        const pa = at(a, s * (S_HALF + S_KERB / 2), 0);
        const pb = at(f, s * (S_HALF + S_KERB / 2), 0);
        const len = Math.hypot(pb[0] - pa[0], pb[2] - pa[2]);
        if (len > 0.5) h.solidBox((pa[0] + pb[0]) / 2, (pa[2] + pb[2]) / 2, Math.atan2(-(pb[2] - pa[2]), pb[0] - pa[0]), len / 2 + 0.3, S_KERB / 2 + 0.1, Math.max(a.y, f.y) + 0.9);
      }
    }
  }
  // The ends.
  for (const [k, dir] of [[0, -1], [P.length - 1, 1]] as const) {
    if (!owned(k)) continue;
    end(h, run, k, dir, run.ends[dir < 0 ? 0 : 1]);
  }
}

const mul = (hex: number, k: number) => {
  const r = Math.min(255, ((hex >> 16) & 255) * k);
  const g = Math.min(255, ((hex >> 8) & 255) * k);
  const b = Math.min(255, (hex & 255) * k);
  return (r << 16) | (g << 8) | b;
};

/** Is p, on the edge of a run's paving, inside other paving: another run's, a forecourt, the pavement along the road? */
function inPaving(h: StreetHost, run: CreekRun, p: V3): boolean {
  if (creekCovers(h.sh, p[0], p[2], 0, run) || fronted(h, p)) return true;
  const i = h.road.nearestIndex(p[0], p[2]);
  return i >= 0 && h.road.distanceToRoad(p[0], p[2]) < h.half(i) + (pavedAt(h.sh, i) ? PAVEMENT : 0);
}

/** A line of edging stones along a walk's outer edge: i0-i1 its inner line, o0-o1 its outer. */
function edging(gb: GB, i0: V3, i1: V3, o0: V3, o1: V3): void {
  const up = (p: V3, d: number): V3 => [p[0], p[1] + d, p[2]];
  gb.surf = SURF.STONE;
  gb.paveW(up(i0, 0.06), up(i1, 0.06), up(o1, 0.06), up(o0, 0.06), GRANITE);
  // (The face outward; both ways round, whichever side it lies.)
  gb.quadW(up(o0, 0.06), up(o1, 0.06), up(o1, -0.5), up(o0, -0.5), GRANITE, 0.85);
  gb.quadW(up(o1, 0.06), up(o0, 0.06), up(o0, -0.5), up(o1, -0.5), GRANITE, 0.85);
}

/** A rough rock: a squashed eight-faced stone. */
function rock(gb: GB, p: V3, s: number, hex: number, rot: number): void {
  gb.surf = SURF.DRYSTONE;
  gb.at(p[0], p[1], p[2], rot);
  const t: V3 = [0.1 * s, s * 0.75, -0.05 * s];
  const d: V3 = [0, -s * 0.2, 0];
  const ring: V3[] = [
    [s, 0.1 * s, 0],
    [0.1 * s, 0, s * 0.8],
    [-s * 0.9, 0.05 * s, 0.1 * s],
    [0, 0.12 * s, -s * 0.85],
  ];
  for (let j = 0; j < 4; j++) {
    const a = ring[j];
    const b = ring[(j + 1) % 4];
    gb.tri(a, t, b, hex, j % 2 ? 0.9 : 1);
    gb.tri(b, d, a, hex, 0.7);
  }
  gb.at(0, 0, 0, 0);
}

/**
 * An end of a run at point k (dir -1: its first point, +1: its last): a face across from kerb to kerb
 * down to the bed, a paved cap beyond it (over a culvert, under the spring's rocks, up to the road),
 * posts and a chain along the face's top that the car hits.
 */
function end(h: StreetHost, run: CreekRun, k: number, dir: -1 | 1, kind: EndKind): void {
  const { gb, road } = h;
  const f = frame(run, k);
  const W = S_WATER / 2;
  // The face, toward the creek (its normal points back along the run).
  const face = (lat: number, y: number): V3 => at(f, lat, y);
  const fq = (p0: V3, p1: V3, p2: V3, p3: V3, hex: number, kk = 1) => {
    gb.quadW(p0, p1, p2, p3, hex, kk);
    gb.quadW(p1, p0, p3, p2, hex, kk);
  };
  gb.surf = SURF.DRYSTONE;
  const top = f.y + S_KERB_UP;
  fq(face(S_EDGE, f.y - S_BED - 0.3), face(-S_EDGE, f.y - S_BED - 0.3), face(-S_EDGE, top), face(S_EDGE, top), BANK, 0.9);
  // The kerb's top along the face.
  gb.surf = SURF.STONE;
  const cap = (lat: number, along: number, up = 0): V3 => capPoint(road, run, k, dir, lat, along, up);
  // The cap: paved as wide as the walks, out S_CAP beyond the face, and on over the ground there (not under the road).
  const [left, right] = creekReach(run, k);
  const steps = CAP_ROWS;
  gb.surf = SURF.STONE;
  capPieces(road, run, k, dir, (p, q, r, t, row) => gb.paveW(p, q, r, t, row === 0 ? KERB : WALK));
  for (let j = 0; j + 1 < steps.length; j++) {
    if (steps[j] >= S_CAP && kind === 'road') continue;
    gb.surf = SURF.STONE;
    for (const v of run.side === 0 ? [-right, left] : [run.side > 0 ? left : -right]) {
      if (kind === 'road' && steps[j] > 1.5) continue;
      const w = v - Math.sign(v) * 0.2;
      if (!inPaving(h, run, cap(v, steps[j])) && !inPaving(h, run, cap(v, steps[j + 1]))) edging(gb, cap(w, steps[j]), cap(w, steps[j + 1]), cap(v, steps[j]), cap(v, steps[j + 1]));
    }
    // The verge goes on behind it on the far side.
    if (run.side !== 0 && !fronted(h, cap(((run.side > 0 ? left : -right) + run.side * 0.5), (steps[j] + steps[j + 1]) / 2))) {
      gb.surf = SURF.GRAIN;
      const v0 = run.side > 0 ? left : -right;
      const v1 = v0 + run.side * S_VERGE;
      gb.paveW(cap(v0, steps[j], -0.02), cap(v1, steps[j], -0.02), cap(v1, steps[j + 1], -0.02), cap(v0, steps[j + 1], -0.02), h.b.groundColor2);
    }
  }
  // S7: across its end too, and the slits and tips beside it paved to a round nose.
  if (kind !== 'road') {
    const n = Math.ceil((left + right) / 1.3);
    for (let j = 0; j < n; j++) {
      const [l0, l1] = [j, j + 1].map((c) => -right + ((left + right) * c) / n);
      if (!inPaving(h, run, cap(l0, S_CAP)) && !inPaving(h, run, cap(l1, S_CAP))) edging(gb, cap(l0, S_CAP - 0.2), cap(l1, S_CAP - 0.2), cap(l0, S_CAP), cap(l1, S_CAP));
    }
  }
  const nose = noseAt(road as unknown as PavedRoad, run, dir);
  if (nose) {
    gb.surf = SURF.STONE;
    for (const { p, edging: rim } of nose.pieces) gb.paveTri(p[0], p[1], p[2], rim ? GRANITE : WALK);
    for (const [p, q] of nose.rim) fq(p, q, [q[0], q[1] - 0.4, q[2]], [p[0], p[1] - 0.4, p[2]], GRANITE, 0.85);
  }
  if (kind === 'culvert' || kind === 'road') {
    // The culvert's mouth: a dark arch over the water.
    const y0 = f.y - S_DROP - 0.05;
    const rise = S_DROP - 0.55;
    const n = 6;
    for (let j = 0; j < n; j++) {
      const a0 = Math.PI * (j / n);
      const a1 = Math.PI * ((j + 1) / n);
      const p = (a: number, r: number): V3 => at(f, Math.cos(a) * (W - 0.15) * r, y0 + Math.sin(a) * rise * r, -0.03 * dir);
      fq(p(a0, 0), p(a0, 1), p(a1, 1), p(a1, 0), 0x121416);
    }
    // A keystone band of dressed stone round it.
    gb.surf = SURF.STONE;
    for (let j = 0; j < n; j++) {
      const a0 = Math.PI * (j / n);
      const a1 = Math.PI * ((j + 1) / n);
      const p = (a: number, r: number): V3 => at(f, Math.cos(a) * (W - 0.15) * r, y0 + Math.sin(a) * rise * r, -0.05 * dir);
      fq(p(a0, 1), p(a0, 1.18), p(a1, 1.18), p(a1, 1), KERB);
    }
  } else {
    // The spring: rocks heaped against the face and on the cap, a timber trough pouring steaming water.
    for (let j = 0; j < 7; j++) {
      const t = j / 6;
      const lat = (t - 0.5) * (S_WATER + 0.6);
      rock(gb, at(f, lat, f.y - S_DROP - 0.1 + 0.5 * h32(j + k), -0.4 * dir - 0.3 * h32(j * 3)), 0.45 + 0.3 * h32(j * 7 + k), ROCK[j % ROCK.length], j * 1.7);
    }
    for (let j = 0; j < 4; j++) rock(gb, cap((j - 1.5) * 1.3, 1.2 + h32(j) * 2, -0.1), 0.5 + 0.3 * h32(j * 5), ROCK[(j + 1) % ROCK.length], j * 2.1);
    gb.surf = SURF.TIMBER;
    const tp = at(f, 0, top + 0.25, -0.2 * dir);
    gb.at(tp[0], tp[1], tp[2], Math.atan2(-f.uz, f.ux));
    gb.box(-0.7 * dir, 0, 0, 1.8, 0.3, 0.6, 0x5a3e28);
    gb.at(0, 0, 0, 0);
    gb.surf = SURF.GLASS;
    const sp = at(f, 0, top + 0.1, -1.4 * dir);
    gb.quadW([sp[0] - 0.25 * f.nx, sp[1], sp[2] - 0.25 * f.nz], [sp[0] + 0.25 * f.nx, sp[1], sp[2] + 0.25 * f.nz], [sp[0] + 0.25 * f.nx, f.y - S_DROP, sp[2] + 0.25 * f.nz], [sp[0] - 0.25 * f.nx, f.y - S_DROP, sp[2] - 0.25 * f.nz], 0xd0e8e4);
    // (Mineral stains under the spout.)
    gb.surf = SURF.GRAIN;
    fq(face(0.9, f.y - S_DROP + 0.05), face(-0.9, f.y - S_DROP + 0.05), face(-0.6, top - 0.2), face(0.6, top - 0.2), 0xb8803a);
    h.puff(f.x - f.ux * dir * 0.8, f.y - 0.6, f.z - f.uz * dir * 0.8, 0.6, 7, 1.2, 3.4, 0.55);
  }
  // Posts and a chain along the face's top; the car hits them.
  const n = 4;
  for (let j = 0; j <= n; j++) {
    const lat = -S_HALF + (2 * S_HALF * j) / n;
    const p = at(f, lat, top, 0.15 * dir);
    gb.surf = SURF.STONE;
    gb.box(p[0], p[1] + 0.36, p[2], 0.14, 0.72, 0.14, POST);
    if (j < n) {
      const q = at(f, lat + (2 * S_HALF) / n, top + 0.6, 0.15 * dir);
      gb.surf = SURF.STEEL;
      gb.quadW([p[0], p[1] + 0.6, p[2]], q, [q[0], q[1] - 0.04, q[2]], [p[0], p[1] + 0.56, p[2]], CHAIN);
      gb.quadW(q, [p[0], p[1] + 0.6, p[2]], [p[0], p[1] + 0.56, p[2]], [q[0], q[1] - 0.04, q[2]], CHAIN);
    }
  }
  const c = at(f, 0, 0, 0.15 * dir);
  h.solidBox(c[0], c[2], Math.atan2(-f.nz, f.nx), S_EDGE, 0.25, top + 0.8);
  h.claim(c[0], c[2], S_EDGE + 0.5);
  if (kind === 'road') roadBridge(h, run, k);
}

/** A gas lamp on a walk, its two arms along the creek; its light lies on the walk, the road and in the wet stone. */
function lamp(h: StreetHost, x: number, y: number, z: number, rot: number, twin: boolean): void {
  h.gb.at(x, y, z, rot);
  h.win.at(x, y, z, rot);
  h.loose.mark('gaslamp', x, y, z, rot, [h.gb, h.win], () => lampPost(h, 0, 0, 0, twin));
  h.gb.at(0, 0, 0, 0);
  h.win.at(0, 0, 0, 0);
  wetGlow(h, x, z, 0.3, 0xffc070, 0.42);
  h.claim(x, z, 0.6);
}

/** The reflection of a light on the wet stone at its foot: faint when dry, long and bright in the rain. */
function wetGlow(h: StreetHost, x: number, z: number, w: number, hex: number, a: number): void {
  if (evening(h.b) < 0.3) return;
  const wet = wetStone(h);
  if (wet < 0.05) return;
  streak(x, h.road.heightAt(x, z) + 0.12, z, w, 2.5 + 4.5 * wet, hex, a * Math.min(1, 0.15 + wet));
}

/** Does a flight of steps or a raised front of a plot come down near (x, z)? */
function steps(h: StreetHost, x: number, z: number, r: number): boolean {
  for (const p of h.plots) {
    if (p.row !== 0 || (p.face ?? 0) <= 0.3) continue;
    const dx = x - p.x;
    const dz = z - p.z;
    const lx = dx * Math.cos(p.rot) - dz * Math.sin(p.rot);
    const lz = dx * Math.sin(p.rot) + dz * Math.cos(p.rot);
    if (Math.abs(lx) < p.w / 2 + r && lz > 0 && lz < p.d / 2 + 4) return true;
  }
  return false;
}

/** The village's hot-water pipes along the far bank, rusty, on brackets, with a valve now and then. */
function pipes(h: StreetHost, a: Fr, b: Fr, s: number, k: number): void {
  const { gb } = h;
  gb.surf = SURF.METAL;
  const W = S_WATER / 2;
  for (const [t, hex] of [[0.62, 0x9a5a3a], [0.8, 0x8a8478]] as const) {
    const lat = s * (W + S_BANK * t - 0.12);
    const y = -S_DROP * (1 - t) - 0.02;
    const p0 = at(a, lat, a.y + y);
    const p1 = at(b, lat, b.y + y);
    const up = (p: V3, d: number): V3 => [p[0], p[1] + d, p[2]];
    gb.quadW(up(p0, 0.1), up(p1, 0.1), p1, p0, hex);
    const q0 = at(a, lat + s * 0.1, a.y + y + 0.1);
    const q1 = at(b, lat + s * 0.1, b.y + y + 0.1);
    gb.quadW(q0, q1, up(p1, 0.1), up(p0, 0.1), mul(hex, 1.15));
    if (k % 5 === 2) {
      gb.at(p0[0], p0[1], p0[2], 0);
      gb.box(0, 0.05, 0, 0.2, 0.24, 0.2, 0x6a4030);
      gb.at(0, 0, 0, 0);
    }
  }
}

// ------------------------------------------------------------------ what lies on the onsen street itself

/** How far before and behind an onsen street its deep snow fades out along the road (m). */
const SNOW_FADE = 160;

/** Light from the doors on wet stone; in winter the heaps the plough left, and mist off the warm road. */
function* onsenStreet(h: StreetHost): Generator<void, void, void> {
  const { road } = h;
  const snow = deepSnow(h.b);
  const lit = evening(h.b) >= 0.3;
  for (const p of h.plots) {
    if (p.row !== 0 || p.district !== 'onsenstreet' || p.w < 3) continue;
    yield;
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const W = (lx: number, lz: number): [number, number] => [p.x + lx * c + lz * s, p.z - lx * s + lz * c];
    const creekSide = h.sh && onCreek(h, p);
    if (lit && !creekSide) {
      // Two or three doors' and windows' light standing in the wet stone before the house.
      const n = p.w > 8 ? 3 : 2;
      for (let j = 0; j < n; j++) {
        const x = (((j + 0.5) / n - 0.5) * p.w * 0.8) + (h32(p.seed + j) - 0.5) * 1.2;
        const [wx, wz] = W(x, p.d / 2 + 0.9);
        wetGlow(h, wx, wz, 0.4 + 0.4 * h32(p.seed + j * 7), h32(p.seed + j * 3) < 0.6 ? 0xff9c40 : 0xffc880, 0.5);
      }
    }
    if (snow && !creekSide && (p.face ?? 0) <= 0.45) {
      // Heaps at both ends of the front, clear of the door in the middle and of the road.
      for (const e of [-1, 1]) {
        const len = Math.min(3.2, p.w * 0.3) * (0.7 + 0.5 * h32(p.seed + e));
        const [hx, hz] = W(e * (p.w / 2 - len / 2), p.d / 2 + 0.6);
        const ni = road.nearestIndex(hx, hz);
        // As wide as the walk lets it: its foot stays off the road.
        const half = ni < 0 ? 0 : Math.min(0.85, road.distanceToRoad(hx, hz) - road.halfAt(ni) - 0.12);
        if (half < 0.45 || inStreets(h, hx, hz, len / 2)) continue;
        heap(h, hx, hz, p.rot, len, half, half * (0.75 + 0.55 * h32(p.seed + e * 5)));
      }
    }
  }
  if (!snow) return;
  const near = (i: number): number => {
    // 1 on the street, falling to 0 over SNOW_FADE either way.
    for (let d = 0; d <= SNOW_FADE; d += 10) {
      if (lookAt(h, i - d) && i - d >= 0) return 1 - d / SNOW_FADE;
      if (lookAt(h, i + d)) return 1 - d / SNOW_FADE;
    }
    return 0;
  };
  yield;
  cornerBanks(h, near);
  yield;
  for (let i = Math.ceil(h.a / 5) * 5; i < h.e; i += 5) {
    const t = near(i);
    if (t <= 0) continue;
    if (i % 25 === 0) yield;
    if (t >= 1 && i % 15 === 0) {
      const s = h32(i * 13);
      const off = (s - 0.5) * 1.6 * h.half(i);
      h.puff(road.xs[i] - road.dzs[i] * off, road.ys[i] + 0.02, road.zs[i] + road.dxs[i] * off, s, 1.3, 0.8, 1.7, 0.13);
    }
    // Banks beside the open road toward the town, higher the nearer it is.
    for (const side of [-1, 1]) {
      if (h32(i * 7 + side) > 0.4 + 0.6 * t) continue;
      const off = h.half(i) + 1.55;
      const x = road.xs[i] - road.dzs[i] * side * off;
      const z = road.zs[i] + road.dxs[i] * side * off;
      if (!h.free(x, z, i, 1.0) || pavedAt(h.sh, i) || inStreets(h, x, z, 2.2)) continue;
      // (Along the road, its foot, local +z, toward it.)
      heap(h, x, z, Math.atan2(-road.dzs[i] * side, road.dxs[i] * side) + Math.PI, 6.6, 0.75, (0.2 + 0.7 * t) * (0.75 + 0.5 * h32(i * 19 + side)));
    }
  }
}

/** Guests in yukata (onsenPeople.ts): on the far walk, on the footbridges, before the inns. */
export function strollers(h: StreetHost, all: Guests): void {
  const { road } = h;
  const n = crowd(h.b);
  const G = (x: number, z: number) => road.heightAt(x, z);
  const level = (x: number, z: number): boolean => {
    const y = G(x, z);
    for (const [dx, dz] of [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) if (Math.abs(G(x + dx, z + dz) - y) > 0.14) return false;
    return true;
  };
  const clear = (x: number, z: number): boolean => {
    const i = road.nearestIndex(x, z);
    return i < 0 || road.distanceToRoad(x, z) > h.half(i) + 1.0;
  };
  for (const run of creekRuns(h.sh)) {
    const P = run.pts;
    const bridges = creekBridges(run);
    for (let k = 1; k < P.length - 1; k++) {
      if (P[k].i < h.a || P[k].i >= h.e || !lookAt(h, P[k].i)) continue;
      const a = frame(run, k);
      const s = P[k].i * 977 + run.id * 31 + k;
      const along = Math.atan2(a.ux, a.uz);
      if (bridges.has(k) && h32(s) < n) {
        // Standing at the rail over the water, or crossing.
        const d = bridgeDeck(run, k, G);
        const cross = h32(s + 1) < 0.5;
        const u = (h32(s + 2) - 0.5) * 1.8;
        const p = at(a, u, 0);
        const yaw = cross ? Math.atan2(a.nx, a.nz) + (h32(s + 3) < 0.5 ? Math.PI : 0) : along + (h32(s + 3) < 0.5 ? Math.PI : 0);
        const lat = (x: number, z: number) => (x - P[k].x) * run.nx[k] + (z - P[k].z) * run.nz[k];
        const floor = (x: number, z: number) => (Math.abs(lat(x, z)) <= S_EDGE ? d.yAt(lat(x, z)) + 0.03 : G(x, z) + 0.08);
        all.add(h.b, p[0], p[2], yaw, floor, s, { ax: run.nx[k], az: run.nz[k], span: S_EDGE });
      }
      if (run.side === 0 || k % 2 !== 0 || h32(s + 5) > n * 0.8) continue;
      if ([-2, -1, 0, 1, 2].some((d) => bridges.has(k + d))) continue;
      // (Between the willows on the kerb and the benches on the outer edge.)
      const p = at(a, (run.side > 0 ? 1 : -1) * (S_EDGE + S_FAR / 2 + 0.35 * (h32(s + 6) - 0.5)), 0, 0.5);
      if (!level(p[0], p[2]) || !clear(p[0], p[2]) || inChannel(h.sh, p[0], p[2], 0.4) || steps(h, p[0], p[2], 0.5)) continue;
      all.add(h.b, p[0], p[2], along + (h32(s + 7) < 0.5 ? Math.PI : 0) + (h32(s + 8) - 0.5) * 0.4, (x, z) => G(x, z) + 0.08, s);
    }
  }
  for (const p of h.plots) {
    if (p.row !== 0 || p.district !== 'onsenstreet' || p.w < 5 || (p.face ?? 0) > 0.45) continue;
    if (onCreek(h, p)) continue;
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const lz = p.d / 2 + 0.75;
    // (In winter the ends of the front belong to the snow heaps.)
    const m = p.w > 9 ? 2 : 1;
    for (let j = 0; j < m; j++) {
      const t = p.seed + j * 101;
      if (h32(t + 41) > n) continue;
      const lx = ((j + 0.5) / m - 0.5 + (h32(t + 42) - 0.5) * 0.3) * p.w * (m > 1 ? 0.4 : 0.35);
      const x = p.x + lx * c + lz * s;
      const z = p.z - lx * s + lz * c;
      if (!level(x, z) || !clear(x, z) || creekCovers(h.sh, x, z, 0.4)) continue;
      all.add(h.b, x, z, p.rot + (h32(t + 43) < 0.5 ? 1 : -1) * (Math.PI / 2 + (h32(t + 44) - 0.5) * 0.7), (a, b) => G(a, b) + 0.05, t);
    }
  }
}

/** Does a creek run in front of this plot? */
function onCreek(h: StreetHost, p: Plot): boolean {
  const x = p.x + Math.sin(p.rot) * (p.d / 2 + 5);
  const z = p.z + Math.cos(p.rot) * (p.d / 2 + 5);
  return creekRuns(h.sh).some((run) => run.side !== 0 && run.pts.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < 36));
}

/** Within `margin` m of a side street or its mouth? */
function inStreets(h: StreetHost, x: number, z: number, margin: number): boolean {
  return h.streets.some((s) => s.homes && Math.hypot(s.x0 - x, s.z0 - z) < 110 && onStreet(s, h.road, x, z, margin));
}

/** The banks the plough left behind the pavement round the corners of a side street. */
function cornerBanks(h: StreetHost, near: (i: number) => number): void {
  for (const s of h.streets) {
    const m = s.mouth;
    const t = s.homes && m && s.i >= h.a && s.i < h.e ? near(s.i) : 0;
    if (t <= 0 || !m) continue;
    const q = axisOf(s);
    for (const k of [0, 1]) {
      // Points on the line a little behind the pavement's back edge, from the street out along the road.
      const line: { x: number; z: number }[] = [];
      for (let u = m.full + 1; u > m.tc[k] - 3; u -= 0.8) {
        const f = (o: number) => {
          const p = onAxis(q, u, (k ? 1 : -1) * o);
          return { ...p, f: atMouth(h.road, s.i, q, m, p.x, p.z).f };
        };
        let [lo, hi] = [0, 16];
        if (f(hi).f < BESIDE + 0.7) break;
        for (let n = 0; n < 9; n++) f((lo + hi) / 2).f < BESIDE + 0.7 ? (lo = (lo + hi) / 2) : (hi = (lo + hi) / 2);
        line.push(f(hi));
      }
      for (let j = 1; j + 1 < line.length; j += 2) {
        const [a, c, b] = [line[j - 1], line[j], line[j + 1]];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const i = h.road.nearestIndex(c.x, c.z);
        if (len > 4 || i < 0 || !h.free(c.x, c.z, i, BESIDE + 0.6) || s.homes!.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < Math.hypot(o.w, o.d) / 2 + 0.6)) continue;
        // (Its foot lies toward the street.)
        const rot = Math.atan2(-(b.z - a.z), b.x - a.x);
        const d = onAxis(q, m.full, 0);
        const flip = (d.x - c.x) * Math.sin(rot) + (d.z - c.z) * Math.cos(rot) < 0 ? Math.PI : 0;
        heap(h, c.x, c.z, rot + flip, len + 0.7, 0.55, (0.2 + 0.4 * t) * (0.75 + 0.5 * h32(s.i * 19 + j + k * 50)));
      }
    }
  }
}

/**
 * A heap of ploughed snow, `len` along local x at yaw `rot`, `half` wide each way, `top` high: loads pushed up one
 * beside the other, clods in its flanks, its ends running out round. No collider.
 */
function heap(h: StreetHost, x: number, z: number, rot: number, len: number, half: number, top: number): void {
  const { gb, road } = h;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const S: Snow = snowOf(h.b)!;
  const n = Math.max(5, Math.round(len / (rich() ? 0.5 : 0.95)));
  const across = rich() ? [1, 0.86, 0.62, 0.32, 0, -0.34, -0.66, -0.88, -1] : [1, 0.74, 0.3, -0.3, -0.76, -1];
  const seed = (Math.round(x * 3) * 31 + Math.round(z * 5)) & 0xffff;
  // (Even noise about 0, by place: neighbouring heaps that touch swell alike.)
  const N = (a: number, b: number, q: number) => valueNoise(a, b, seed + q) * 0.5;
  const end = Math.min(len / 2, half * 1.5);
  const hue = (hex: number, k: number): V3 => [((hex >> 16) & 255) * k / 255, ((hex >> 8) & 255) * k / 255, (hex & 255) * k / 255];
  const [cTop, cEdge, cLamp] = [hue(S.top, S.k), hue(S.edge, S.ke), hue(S.lamp, S.kl)];
  const P: V3[][] = [];
  const C: V3[][] = [];
  for (let j = 0; j <= n; j++) {
    const u = (j / n - 0.5) * len;
    const q = Math.min(1, (len / 2 - Math.abs(u)) / end);
    const e = Math.sqrt(Math.max(0, 1 - (1 - q) * (1 - q)));
    const load = 0.84 + 0.5 * N(u / 1.5 + 9, 3, 1) + 0.1 * Math.sin(u * 2.6 + seed);
    const lean = N(u / 1.9 + 9, 7, 2) * 0.5;
    P.push([]);
    C.push([]);
    for (const a of across) {
      const v = (a * (0.14 + 0.86 * e) + lean * (1 - a * a) * e) * half * (0.93 + 0.14 * N(u / 0.9 + 9, a * 2, 3));
      // Steep at the foot, round on top.
      const clod = N(u / 0.55 + 9, a * 3 + 9, 4);
      const t = Math.abs(a) === 1 || j === 0 || j === n ? 0 : top * e * Math.pow(1 - Math.abs(a) ** 2.3, 0.62) * (load + clod * 0.3);
      const wx = x + u * c + v * s;
      const wz = z - u * s + v * c;
      P[j].push([wx, road.heightAt(wx, wz) + (t || -0.05), wz]);
      // White on top, blue low down and in its hollows; toward the street a breath of the lamps' warmth.
      const low = 1 - smoothstep(0, 0.75, t / Math.max(0.01, top));
      const warm = a > 0 ? 0.2 * low : 0;
      const k = 1 + clod * 0.22 - low * 0.08;
      C[j].push([0, 1, 2].map((i) => ((cTop[i] * (1 - low) + cEdge[i] * low) * (1 - warm) + cLamp[i] * warm) * k) as V3);
    }
  }
  gb.surf = SURF.SNOW;
  gb.softW(P, C);
}

/**
 * A footbridge across the creek at point k: 0 an arched wooden bridge in red lacquer or bare wood,
 * 1 a flat timber bridge a step up, 2 a stone arch with low parapets. Its deck lands on the walks
 * beyond both kerbs, on stone abutments that stand on the bed.
 */
function bridge(h: StreetHost, run: CreekRun, k: number): void {
  const { gb, win, night, road } = h;
  const f = frame(run, k);
  const half = S_BRIDGE;
  const W = 1.8;
  // Deck level: flush with the walk at both ends, arched over the kerbs and the water.
  const { kind, ends, yAt } = bridgeDeck(run, k, (x, z) => road.heightAt(x, z));
  const lac = h.b.season === 'winter' ? 0x8a2a1e : 0xb0301e;
  const wood = kind === 0 ? (h32(run.pts[k].i) < 0.5 ? lac : 0x6a4a30) : 0x7a5a3a;
  // The bridge's frame: local x across the creek, z along it.
  const rot = Math.atan2(-f.nz, f.nx);
  gb.at(f.x, 0, f.z, rot);
  win.at(f.x, 0, f.z, rot);
  const n = 10;
  const deck = kind === 2 ? 0x9a948a : 0x6a5038;
  const side = kind === 2 ? 0x8a8478 : wood;
  for (let j = 0; j < n; j++) {
    const u0 = -half + (j / n) * 2 * half;
    const u1 = -half + ((j + 1) / n) * 2 * half;
    const y0 = yAt(u0);
    const y1 = yAt(u1);
    gb.surf = kind === 2 ? SURF.STONE : SURF.BOARDS;
    gb.quad([u0, y0, W / 2], [u1, y1, W / 2], [u1, y1, -W / 2], [u0, y0, -W / 2], deck);
    // The deck's sides: a timber beam, or the stone arch's spandrels down to the arch over the water.
    const soffit = (u: number, y: number) => {
      if (kind !== 2) return y - 0.28;
      const a = Math.abs(u);
      if (a >= S_HALF) return Math.min(y - 0.3, f.y - 0.05);
      const archTop = f.y - 0.35;
      const spring = f.y - S_DROP + 0.1;
      return spring + (archTop - spring) * Math.sqrt(1 - (a / S_HALF) ** 2);
    };
    const s0 = soffit(u0, y0);
    const s1 = soffit(u1, y1);
    gb.quad([u0, s0, W / 2], [u1, s1, W / 2], [u1, y1, W / 2], [u0, y0, W / 2], side);
    gb.quad([u1, s1, -W / 2], [u0, s0, -W / 2], [u0, y0, -W / 2], [u1, y1, -W / 2], side);
    if (kind === 2) {
      // The arch's underside, and low parapets.
      gb.quad([u1, s1, W / 2], [u0, s0, W / 2], [u0, s0, -W / 2], [u1, s1, -W / 2], 0x6e6a62);
      for (const sz of [-1, 1]) {
        gb.box((u0 + u1) / 2, (y0 + y1) / 2 + 0.3, (sz * (W - 0.2)) / 2, u1 - u0 + 0.02, 0.6, 0.2, 0x9e988c);
        if (deepSnow(h.b)) {
          const z = (sz * (W - 0.2)) / 2;
          snowRoll(gb, snowOf(h.b)!, [u0, (y0 + y1) / 2 + 0.59 + (y0 - y1) / 2, z], [u1, (y0 + y1) / 2 + 0.59 + (y1 - y0) / 2, z], 0.13, 0.28, false, j === 0 || j === n - 1);
          gb.surf = SURF.STONE;
        }
      }
    } else {
      gb.quad([u1, s1, W / 2], [u0, s0, W / 2], [u0, s0, -W / 2], [u1, s1, -W / 2], mul(side, 0.6));
      gb.surf = SURF.TIMBER;
      for (const sz of [-1, 1]) {
        gb.box((u0 + u1) / 2, (y0 + y1) / 2 + 0.85, (sz * (W - 0.1)) / 2, u1 - u0 + 0.02, 0.08, 0.08, wood);
        if (deepSnow(h.b)) {
          const S = snowOf(h.b)!;
          const z = (sz * (W - 0.1)) / 2;
          snowRoll(gb, S, [u0, y0 + 0.88, z], [u1, y1 + 0.88, z], 0.09, 0.2, false, j === 0 || j === n - 1);
          // Along the deck's edges, trodden bare in the middle.
          const D: [number, number][] = [[0.02, 0.0], [0.24, 0.03], [0.2, 0.22], [0.03, 0.42]];
          for (let c = 0; c < 3; c++) gb.quadW(...([[u0, y0, D[c]], [u1, y1, D[c]], [u1, y1, D[c + 1]], [u0, y0, D[c + 1]]] as [number, number, [number, number]][]).map(([u, y, [up, o]]) => gb.world([u, y + up, z - sz * o])) as [V3, V3, V3, V3], c ? S.top : S.edge, c ? S.k : S.ke);
          gb.surf = SURF.TIMBER;
        }
        if (j % 2 === 0) gb.box(u0, y0 + 0.45, (sz * (W - 0.1)) / 2, 0.09, 0.9, 0.09, wood);
      }
    }
  }
  // Abutments: dressed stone on each bank from the bed up under the deck's ends (timber bridges also a pier pair).
  gb.surf = SURF.STONE;
  for (const su of [-1, 1]) {
    const u = su * (S_HALF + 0.05);
    const yTop = yAt(su * S_HALF) - (kind === 1 ? 0.28 : 0.3);
    const yBot = f.y - S_BED - 0.1;
    gb.box(u, (yTop + yBot) / 2, 0, 0.6, yTop - yBot, W + 0.3, 0x8e887c);
    // Its landing stone on the walk, down into the ground.
    const q = at(f, su * (half - 0.15), 0);
    const g = road.heightAt(q[0], q[2]);
    gb.box(su * (half - 0.15), (yAt(su * half) - 0.02 + g - 0.15) / 2, 0, 0.36, yAt(su * half) - 0.02 - g + 0.15, W + 0.1, 0x9a948a);
    if (kind === 1) {
      // The step up onto the flat deck, on the walk.
      gb.box(su * (half + 0.25), ends[su < 0 ? 0 : 1] + 0.1, 0, 0.5, 0.2, W, 0x9a948a);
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
  // The car hits the end posts on the walks.
  for (const su of run.side === 0 ? [-1, 1] : [run.side > 0 ? -1 : 1])
    for (const sz of [-1, 1]) {
      const p = at(f, su * half, 0, (sz * W) / 2);
      h.solid(p[0], p[2], 0.2, 1.2);
    }
  h.claim(f.x, f.z, half + 0.5);
}

/** The road over the creek at a hairpin: stone parapets with lantern posts along both edges of the road. */
export function roadBridge(h: StreetHost, run: CreekRun, k: number): void {
  const { road, gb } = h;
  const q = run.pts[k];
  const kit = { gb: h.gb, win: h.win, night: h.night };
  const ni = road.nearestIndex(q.x, q.z);
  if (ni < 0) return;
  const hw = h.half(ni);
  const lat = (q.x - road.xs[ni]) * -road.dzs[ni] + (q.z - road.zs[ni]) * road.dxs[ni];
  const sgn = lat < 0 ? -1 : 1;
  const off = hw + 0.45;
  const cx = road.xs[ni] - road.dzs[ni] * sgn * off;
  const cz = road.zs[ni] + road.dxs[ni] * sgn * off;
  const y = road.heightAt(cx, cz);
  const L = 2 * S_EDGE + 1.6;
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
