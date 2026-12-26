// Draws an expressway of both directions (highway.ts lays it, highwaySides.ts
// says what stands beside it). Everything of a stretch, road, lines, barriers
// and closures, is one mesh with one material (highwayArt.ts `roadSheet`);
// lamps and the plates on the barrier are instanced; buildings, vehicles and
// ramps use the city's own materials.

import * as THREE from 'three';
import { SURF } from './atlas';
import { drawVehicle } from './cityCars';
import { Sheet, drawPart, drawScreen, type Sink } from './cityHouses';
import { GIRDER } from './cityDeck';
import { addTraffic } from './highwayTraffic';
import { EDGE, HighwayDeck, LANE, NOSE, RAIL, RAMP_HALF, ROOF, SIGN, SIGN_LOW, headAt, railTop, spurLine, toWorld, wayAt, type Dir, type Side } from './highway';
import { FLOOR, PERIOD, column, floorSheet, roadSheet, signRect, signSheet, skylineSheet, type Column } from './highwayArt';
import { clamp, lerp } from './noise';
import { ROAD_LIFT } from './ground';
import { Fuji, snowLineFor } from './nipponFuji';
import { glowMesh, glowPiece, marker, streak } from './onsenGlow';
import { passLamp } from './passLights';
import { retroMaterial } from './retro';
import type { Stage } from './stage';
import { GB } from './structures';

type V = [number, number, number];

/** Length of a stretch drawn as one mesh (m of the axis). */
const STRETCH = 400;
/** Heights over the road: the concrete foot of a sound barrier, its top, how far that leans in; a parapet with a view; the barrier in the middle; one across closed lanes. */
const FOOT = 0.9;
const WALL = 4.2;
const LEAN = 0.5;
const LOW = 1.05;
const MID = 0.95;
const SHUT = 0.85;
const LAMP_EVERY = 40;
/** How far a lamp's light runs along the road each way. */
const REACH = 24;
const SODIUM = 0xff9a3c;

/** Flat quads with a colour and any corner of the sheet. */
class Faces {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  idx: number[] = [];

  /** Corners round the quad, their places in the picture, brightness; turned to face `to`. */
  quad(p: [V, V, V, V], uv: [number, number][], k: number | [number, number, number], to: V): void {
    const [a, b, c, d] = p;
    const [ux, uy, uz, vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2], d[0] - b[0], d[1] - b[1], d[2] - b[2]];
    let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-6) return;
    const s = nx * to[0] + ny * to[1] + nz * to[2] < 0 ? -1 : 1;
    [nx, ny, nz] = [(nx / l) * s, (ny / l) * s, (nz / l) * s];
    const o = this.pos.length / 3;
    const [r, g, e] = typeof k === 'number' ? [k, k, k] : k;
    for (let i = 0; i < 4; i++) {
      this.pos.push(...p[i]);
      this.nor.push(nx, ny, nz);
      this.col.push(r, g, e);
      this.uv.push(...uv[i]);
    }
    if (s > 0) this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    else this.idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
  }

  mesh(mat: THREE.Material): THREE.Mesh | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    for (const [n, a, k] of [['position', this.pos, 3], ['normal', this.nor, 3], ['color', this.col, 3], ['uv', this.uv, 2]] as const) g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}

/** The materials of the city it stands in (cityMesh.ts). */
export interface CityMats {
  walls: THREE.Material;
  art: THREE.Material;
  solid: THREE.Material;
  /** Bright bits drawn into the art sheet's mesh. */
  bright: (art: Sheet, win: GB) => void;
  /** Graphics: 0 HIGH, 1 LOW, 2 ULTRA LOW. */
  level: number;
}

const UP: V = [0, 1, 0];
const DOWN: V = [0, -1, 0];

export function addHighway(root: THREE.Object3D, stage: Stage, deck: HighwayDeck, lit: number, mats: CityMats): void {
  const L = deck.laid;
  const ax = L.axis;
  const b = stage.biome;
  const wet = b.wet ?? 0;
  const night = lit > 0.3;
  const mat = retroMaterial({ map: roadSheet(), texGain: 1, reflect: Math.max(0.04, wet * 0.42), spec: 0.08 + wet * 0.6, gloss: 40 });
  const Y = deck.deckY + ROAD_LIFT;
  const put = (m: THREE.Object3D | null) => {
    if (m) root.add(m);
  };
  const shine = () => put(glowMesh(b));

  /** A point of the axis' frame in the world, `h` over a carriageway's road. */
  const at = (s: number, off: number, side: Dir, h = 0): V => {
    const p = toWorld(L, ax.place(s, off));
    return [p.x, Y + ax.yAt(s, side, clamp(Math.abs(off), Math.abs(ax.gapAt(s)), Math.abs(ax.outer(s, side))) * side) + h, p.z];
  };
  /** The direction across the axis, + side. */
  const across = (s: number, k: number): V => {
    const h = headAt(L, s);
    return [-Math.cos(h) * k, 0, Math.sin(h) * k];
  };
  const within = (list: readonly [number, number][], s: number) => list.some(([a, e]) => s > a && s < e);
  const roofed = (s: number) => ax.roof[clamp(Math.floor(s), 0, ax.n - 1)] === 1;
  const kind = (s: number, side: Dir): Side => ax.sides[side < 0 ? 0 : 1][clamp(Math.floor(s), 0, ax.n - 1)];
  /** How far up the high barrier stands, 0 (a parapet) to 1: it slopes down before a view. */
  const tall = (s: number, side: Dir): number => {
    let k = 0;
    for (let d = -8; d <= 8; d += 4) k += kind(s + d, side) === 'open' ? 0 : 0.2;
    return k;
  };

  // Where the drawing must have a seam: openings, roofs, changes of design.
  const seams = new Set<number>([0, ax.n - 1]);
  for (const [a, e] of L.openMiddle) seams.add(Math.round(a)).add(Math.round(e));
  for (const o of L.openSide) seams.add(Math.round(o.a)).add(Math.round(o.b));
  for (let s = 1; s < ax.n; s++) if (ax.roof[s] !== ax.roof[s - 1] || ax.sides[0][s] !== ax.sides[0][s - 1] || ax.sides[1][s] !== ax.sides[1][s - 1]) seams.add(s);
  for (let s = STRETCH; s < ax.n; s += STRETCH) seams.add(s);
  const same = (s: number, t: number) => [ax.bank, ax.gap, ax.half[0], ax.half[1]].every((q) => Math.abs(q[s] - q[Math.min(ax.n - 1, t)]) < 0.002) && Math.abs(ax.heads[s] - ax.heads[Math.min(ax.n - 1, t)]) < 0.002;
  const stops = [...seams].sort((p, q) => p - q);
  const rows: number[] = [];
  for (let k = 0; k + 1 < stops.length; k++)
    for (let s = stops[k]; s < stops[k + 1]; ) {
      rows.push(s);
      s = Math.min(stops[k + 1], s + (same(s, s + 12) ? 12 : 4));
    }
  rows.push(ax.n - 1);
  const looks = (s: number) => !deck.solidAt(s);

  let f = new Faces();
  let done = 0;
  const flush = (s: number) => {
    if (Math.floor(s / STRETCH) === done) return;
    put(f.mesh(mat));
    f = new Faces();
    done = Math.floor(s / STRETCH);
  };
  const lay = (s: number, t: number, a: [V, V], e: [V, V], c: Column, k: number | [number, number, number], to: V, u: [number, number] = [0, 1]) => {
    // `a`: its two edges at s, `e`: at t; u: how much of the column they show.
    const [u0, u1] = column(c);
    const [p, q] = [lerp(u0, u1, u[0]), lerp(u0, u1, u[1])];
    f.quad([a[0], a[1], e[1], e[0]], [[p, s / PERIOD], [q, s / PERIOD], [q, t / PERIOD], [p, t / PERIOD]], k, to);
  };
  const tint = new THREE.Color(b.roadColor);
  // (The sheet's own grey is the city's by day in dry weather; snow and dust tint it.)
  const pale = Math.max(1, (tint.r + tint.g + tint.b) / 3 / 0.295);

  for (let n = 0; n + 1 < rows.length; n++) {
    const [s, t] = [rows[n], rows[n + 1]];
    const m = (s + t) / 2;
    flush(m);
    const cave = roofed(m);
    const dim = cave ? 0.5 : 1;
    const noMiddle = within(L.openMiddle, m);
    for (const side of [-1, 1] as const) {
      // ---- the road: shoulder, lanes, shoulder.
      const W = (q: number) => 2 * ax.halfAt(q, side);
      const g = (q: number) => ax.gapAt(q);
      const line = (q: number, o: number, h = 0) => at(q, side * (g(q) + o), side, h);
      const cols: [(q: number) => number, (q: number) => number, Column, [number, number]][] = [[() => 0, () => EDGE, 'shoulder', [0, 1]]];
      for (let k = 0; k < 4; k++) cols.push([(q) => Math.min(EDGE + k * LANE, W(q) - EDGE), (q) => Math.min(EDGE + (k + 1) * LANE, W(q) - EDGE), 'lane', [k ? 0 : 0.09, 1]]);
      cols.push([(q) => W(q) - EDGE, W, 'shoulder', [1, 0]]);
      for (const [i, o, c, u] of cols) {
        if (o(s) - i(s) < 0.03 && o(t) - i(t) < 0.03) continue;
        // (A lane that tapers off keeps its picture's width.)
        const show: [number, number] = c === 'lane' ? [u[0], clamp((o(m) - i(m)) / LANE, 0.12, 1)] : u;
        lay(s, t, [line(s, i(s)), line(s, o(s))], [line(t, i(t)), line(t, o(t))], c, dim * pale, UP, show);
      }
      // ---- the outer wall.
      const open = L.openSide.some((o) => o.side === side && m > o.a && m < o.b);
      const to = across(m, -side);
      const back = across(m, side);
      const o = (q: number, h: number, inn = 0) => at(q, ax.outer(q, side) - side * inn, side, h);
      const under = -GIRDER;
      if (cave) {
        lay(s, t, [o(s, 0), o(s, ROOF)], [o(t, 0), o(t, ROOF)], 'tile', 0.72, to);
        lay(s, t, [o(s, under), o(s, ROOF + 0.8)], [o(t, under), o(t, ROOF + 0.8)], 'concrete', 0.85, back);
      } else if (!open) {
        const [h0, h1] = [tall(s, side), tall(t, side)];
        const H = (k: number) => lerp(LOW, WALL, k);
        lay(s, t, [o(s, 0), o(s, FOOT)], [o(t, 0), o(t, FOOT)], 'concrete', 1, to);
        if (h0 + h1 > 0.01) {
          const c: Column = kind(m, side) === 'open' ? 'panel' : (kind(m, side) as Column);
          lay(s, t, [o(s, FOOT), o(s, H(h0) - 0.55 * h0)], [o(t, FOOT), o(t, H(h1) - 0.55 * h1)], c, 1, to, [0, 0.82]);
          lay(s, t, [o(s, H(h0) - 0.55 * h0), o(s, H(h0), LEAN * h0)], [o(t, H(h1) - 0.55 * h1), o(t, H(h1), LEAN * h1)], c, 0.92, [to[0], -0.6, to[2]], [0.82, 1]);
          lay(s, t, [o(s, H(h0) - 0.55 * h0), o(s, H(h0), LEAN * h0)], [o(t, H(h1) - 0.55 * h1), o(t, H(h1), LEAN * h1)], 'girder', 0.95, [back[0], 0.6, back[2]]);
        } else lay(s, t, [o(s, FOOT), o(s, LOW)], [o(t, FOOT), o(t, LOW)], 'steel', 1, to);
        lay(s, t, [o(s, under), o(s, H(h0) - 0.55 * h0)], [o(t, under), o(t, H(h1) - 0.55 * h1)], 'girder', 0.9, back);
        if (h0 + h1 <= 0.01) lay(s, t, [o(s, LOW), o(s, LOW, -0.25)], [o(t, LOW), o(t, LOW, -0.25)], 'concrete', 1.05, UP);
      } else lay(s, t, [o(s, under), o(s, 0)], [o(t, under), o(t, 0)], 'girder', 0.8, back);
      // ---- the middle: one barrier, or each deck's own parapet with air between.
      const i = (q: number, h: number, inn = 0) => at(q, side * (g(q) - inn), side, h);
      const out = across(m, side);
      const inw = across(m, -side);
      if (cave) lay(s, t, [i(s, 0), i(s, ROOF)], [i(t, 0), i(t, ROOF)], 'tile', 0.72, out);
      else if (!noMiddle) {
        lay(s, t, [i(s, 0), i(s, MID)], [i(t, 0), i(t, MID)], 'concrete', 0.98, out);
        const thick = Math.min(g(s), g(t)) > 1 ? 0.3 : 0;
        if (thick) {
          lay(s, t, [i(s, MID), i(s, MID, thick)], [i(t, MID), i(t, MID, thick)], 'concrete', 1.05, UP);
          lay(s, t, [i(s, under, thick), i(s, MID, thick)], [i(t, under, thick), i(t, MID, thick)], 'girder', 0.85, inw);
        } else if (side > 0) lay(s, t, [i(s, MID), at(s, -g(s), -1, MID)], [i(t, MID), at(t, -g(t), -1, MID)], 'concrete', 1.05, UP);
      } else if (side > 0) lay(s, t, [i(s, 0), at(s, -g(s), -1)], [i(t, 0), at(t, -g(t), -1)], 'plain', pale, UP);
      // ---- its underside, where one can get below it.
      if (looks(m)) lay(s, t, [line(s, 0, under), line(s, W(s), under)], [line(t, 0, under), line(t, W(t), under)], 'girder', 0.55, DOWN);
      if (cave) {
        lay(s, t, [i(s, ROOF), o(s, ROOF)], [i(t, ROOF), o(t, ROOF)], 'concrete', 0.42, DOWN);
        lay(s, t, [i(s, ROOF + 0.8, g(s)), o(s, ROOF + 0.8)], [i(t, ROOF + 0.8, g(t)), o(t, ROOF + 0.8)], 'concrete', 0.7, UP);
      }
      // Ends of high walls, openings and roofs, closed off.
      for (const [q, way] of [[s, -1], [t, 1]] as const) {
        if (!seams.has(q)) continue;
        const h = headAt(L, q);
        const look: V = [Math.sin(h) * way, 0, Math.cos(h) * way];
        const was = q + way * 0.5;
        const uv: [number, number][] = [[0.27, 0], [0.27, 0.1], [0.3, 0.1], [0.3, 0]];
        if (cave && !roofed(was)) {
          // The portal: a frame of concrete round both tubes.
          f.quad([o(q, ROOF, 0), i(q, ROOF, g(q)), i(q, ROOF + 1.7, g(q)), o(q, ROOF + 1.7, 0)], uv, 0.95, look);
          f.quad([o(q, 0, 0), o(q, 0, -0.9), o(q, ROOF + 1.7, -0.9), o(q, ROOF + 1.7, 0)], uv, 0.9, look);
          f.quad([i(q, 0), i(q, 0, g(q)), i(q, ROOF, g(q)), i(q, ROOF)], uv, 0.9, look);
        }
        if (!cave && !open && L.openSide.some((e) => e.side === side && was > e.a && was < e.b)) f.quad([o(q, 0), o(q, 0, -0.3), o(q, WALL, -0.3), o(q, WALL)], uv, 0.9, look);
        if (!cave && !noMiddle && within(L.openMiddle, was)) f.quad([i(q, 0), i(q, 0, g(q)), i(q, MID, g(q)), i(q, MID)], uv, 0.95, look);
      }
    }
  }
  put(f.mesh(mat));
  // Both ends of the structure: a wall across, a long way from where anyone drives.
  f = new Faces();
  // (Where a ramp of the stage comes up to an end, the lanes it leads to stay open.)
  const joins = (s: number, side: Dir) => [deck.a < deck.upTo ? 0 : -1, deck.b > deck.downFrom ? L.marks.length - 1 : -1].some((k) => k >= 0 && Math.abs(L.marks[k] - s) < 40 && L.offs[k] * side > 0);
  for (const s of [0, ax.n - 1]) {
    const h = headAt(L, s);
    const to: V = s ? [-Math.sin(h), 0, -Math.cos(h)] : [Math.sin(h), 0, Math.cos(h)];
    for (const side of [-1, 1] as const)
      if (!joins(s, side)) f.quad([at(s, side * ax.gapAt(s), side), at(s, ax.outer(s, side), side), at(s, ax.outer(s, side), side, WALL), at(s, side * ax.gapAt(s), side, WALL)], [[0.32, 0], [0.32, 0.7], [0.43, 0.7], [0.43, 0]], 0.8, to);
  }

  // ------------------------------------------------------------------ ribbons of their own: a loop's ramp, exits for looks
  /** A strip of ramp: edges either side of a line, with parapets where `rail` says, and a solid or girdered body. */
  type Row = { l: V; r: V; along: number; rail: [boolean, boolean]; base: number };
  const ribbon = (list: Row[], high: number, c: Column) => {
    for (let k = 0; k + 1 < list.length; k++) {
      const [p, q] = [list[k], list[k + 1]];
      const [s, t] = [p.along, q.along];
      const cross: V = [p.r[0] - p.l[0], 0, p.r[2] - p.l[2]];
      const w = Math.hypot(cross[0], cross[2]) || 1;
      // Lines along the edges that are the ramp's own.
      const over = (r: Row, k1: number): V => [lerp(r.l[0], r.r[0], k1), lerp(r.l[1], r.r[1], k1), lerp(r.l[2], r.r[2], k1)];
      const e = w > 3 * EDGE ? EDGE / w : 0;
      const [k0, k9] = [p.rail[0] ? e : 0, p.rail[1] ? 1 - e : 1];
      lay(s, t, [over(p, k0), over(p, k9)], [over(q, k0), over(q, k9)], 'plain', pale, UP);
      if (k0 > 0) lay(s, t, [p.l, over(p, k0)], [q.l, over(q, k0)], 'shoulder', pale, UP);
      if (k9 < 1) lay(s, t, [over(p, k9), p.r], [over(q, k9), q.r], 'shoulder', pale, UP, [1, 0]);
      ([[p.l, q.l, 1, 0], [p.r, q.r, -1, 1]] as const).forEach(([a, e, k1, side]) => {
        const to: V = [cross[0] * k1, 0, cross[2] * k1];
        const from: V = [-to[0], 0, -to[2]];
        const lift = (v: V, h: number, out = 0): V => [v[0] + (from[0] / w) * out, v[1] + h, v[2] + (from[2] / w) * out];
        if (p.rail[side] && q.rail[side]) {
          lay(s, t, [a, lift(a, FOOT)], [e, lift(e, FOOT)], 'concrete', 1, to);
          if (high > 1.2) lay(s, t, [lift(a, FOOT), lift(a, high)], [lift(e, FOOT), lift(e, high)], c, 1, to);
          lay(s, t, [lift(a, high > 1.2 ? high : FOOT), lift(a, high > 1.2 ? high : FOOT, 0.3)], [lift(e, high > 1.2 ? high : FOOT), lift(e, high > 1.2 ? high : FOOT, 0.3)], 'concrete', 1.05, UP);
          lay(s, t, [[a[0] + (from[0] / w) * 0.3, p.base, a[2] + (from[2] / w) * 0.3], lift(a, high > 1.2 ? high : FOOT, 0.3)], [[e[0] + (from[0] / w) * 0.3, q.base, e[2] + (from[2] / w) * 0.3], lift(e, high > 1.2 ? high : FOOT, 0.3)], 'girder', 0.85, from);
        }
      });
    }
  };
  const base = (y: number) => (y - deck.streetY < 4.5 ? deck.streetY - 0.3 : y - 1.1);
  for (const l of [...L.loops, ...L.leaves]) {
    let list: Row[] = [];
    let far = 0;
    for (let k = 0; k < L.marks.length; k += 2) {
      const edge = Math.abs(ax.outer(L.marks[k], L.offs[k] < 0 ? -1 : 1));
      const w = wayAt(L, k);
      const reach = Math.abs(L.offs[k]) + RAMP_HALF;
      const on = Math.abs(L.marks[k] - l.at) < 330 && (L.ramp[k] || (reach > edge + 0.15 && Math.abs(L.marks[k] - l.at) < 125 && L.openSide.some((o) => o.why !== 'spur' && L.marks[k] > o.a - 6 && L.marks[k] < o.b + 14)));
      if (on) {
        const i = deck.first + k;
        const out = Math.sign(L.offs[k]) * w; // the path's side that looks away from the deck
        const p = (q: number): V => [stage.xs[i] - stage.dzs[i] * q, stage.ys[i] - stage.bank[i] * q + ROAD_LIFT + (L.ramp[k] ? 0 : 0.004), stage.zs[i] + stage.dxs[i] * q];
        let [lo, hi] = [-stage.walls!.left[i], stage.walls!.right[i]];
        // (While it slants off, only what lies beyond the deck's own edge.)
        if (!L.ramp[k]) out > 0 ? (lo = Math.max(lo, edge - Math.abs(L.offs[k]) - 0.05)) : (hi = Math.min(hi, Math.abs(L.offs[k]) - edge + 0.05));
        const free = !!L.ramp[k];
        list.push({ l: p(lo), r: p(hi), along: (far += 2), rail: [out < 0 || free, out > 0 || free], base: base(stage.ys[i]) });
      }
      if ((!on || k + 2 >= L.marks.length || list.length > 90) && list.length) {
        const last = list[list.length - 1];
        ribbon(list, FOOT, 'concrete');
        put(f.mesh(mat));
        f = new Faces();
        list = on ? [last] : [];
      }
    }
  }
  for (const j of L.spec.spurs ?? []) {
    const go = -j.side * (j.kind === 'exit' ? 1 : -1);
    const pts = spurLine(L, j);
    // Its own left and right as it runs: the outer side is the one away from the deck.
    const outer = j.side * go;
    ribbon(
      pts.map((p, k): Row => {
        const e = (q: number): V => [p.x - p.dz * q, Y + p.y, p.z + p.dx * q];
        const apart = k * 4 > 58;
        return { l: e(-p.half), r: e(p.half), along: k * 4, rail: [outer < 0 || apart, outer > 0 || apart], base: base(Y + p.y) };
      }),
      3.4,
      'panel',
    );
    const [p, q] = [pts[pts.length - 1], pts[pts.length - 1]];
    f.quad([[p.x - p.dz * -p.half, Y + p.y, p.z + p.dx * -p.half], [q.x - q.dz * q.half, Y + p.y, q.z + q.dx * q.half], [q.x - q.dz * q.half, Y + p.y + 3.4, q.z + q.dx * q.half], [p.x - p.dz * -p.half, Y + p.y + 3.4, p.z + p.dx * -p.half]], [[0.32, 0], [0.32, 0.3], [0.43, 0.3], [0.43, 0]], 0.6, [-p.dx, 0, -p.dz]);
  }
  put(f.mesh(mat));

  // ------------------------------------------------------------------ closures: barriers and lit arrow boards
  f = new Faces();
  const signs = new Faces();
  const steelBox = (g: GB, x: number, z: number, rot: number, w: number, y0: number, y1: number, d: number, hex: number) => {
    g.at(x, 0, z, rot);
    g.box(0, (y0 + y1) / 2, 0, w, y1 - y0, d, hex);
  };
  const gb = new GB();
  gb.surf = SURF.STEEL;
  const nearest = (s: number, off: number): number => {
    let [best, k] = [Infinity, 0];
    for (let i = 0; i < L.marks.length; i++) {
      const d = (L.marks[i] - s) ** 2 + (L.offs[i] - off) ** 2;
      if (d < best) [best, k] = [d, i];
    }
    return k + deck.first;
  };
  /** A board `w` wide standing at p, facing `rot` (its front looks that way). */
  const board = (x: number, y: number, z: number, rot: number, w: number, sign: number) => {
    const [ux, uz] = [Math.cos(rot), -Math.sin(rot)];
    const [u0, v0, u1, v1] = signRect(sign);
    const h = w / 2;
    signs.quad([[x - (ux * w) / 2, y, z - (uz * w) / 2], [x + (ux * w) / 2, y, z + (uz * w) / 2], [x + (ux * w) / 2, y + h, z + (uz * w) / 2], [x - (ux * w) / 2, y + h, z - (uz * w) / 2]], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], 1, [Math.sin(rot), 0, Math.cos(rot)]);
  };
  for (const line of L.closures) {
    const hair = L.hairpins.some((h) => Math.abs(line[0][0] - h.at) < 1 && Math.abs(Math.abs(line[0][1]) - h.r) < 0.1);
    let along = 0;
    for (let k = 0; k + 1 < line.length; k++) {
      const [p, q] = [line[k], line[k + 1]];
      const i = nearest((p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      const [a, e] = [p, q].map(([s, o]) => at(s, o, o < 0 ? -1 : 1));
      const l = Math.hypot(e[0] - a[0], e[2] - a[2]);
      const [tx, tz] = [(e[0] - a[0]) / l, (e[2] - a[2]) / l];
      // Which side of it the way lies.
      const c = Math.sign((stage.xs[i] - a[0]) * -tz + (stage.zs[i] - a[2]) * tx) || 1;
      const to: V = [-tz * c, 0, tx * c];
      const lift = (v: V, h: number, back: number): V => [v[0] - to[0] * back, v[1] + h, v[2] - to[2] * back];
      const [s, t] = [along, along + l];
      lay(s, t, [a, lift(a, SHUT, 0.1)], [e, lift(e, SHUT, 0.1)], 'stripes', 1, to);
      lay(s, t, [lift(a, SHUT, 0.1), lift(a, SHUT, 0.4)], [lift(e, SHUT, 0.1), lift(e, SHUT, 0.4)], 'stripes', 1.05, UP);
      lay(s, t, [lift(a, 0, 0.5), lift(a, SHUT, 0.4)], [lift(e, 0, 0.5), lift(e, SHUT, 0.4)], 'stripes', 0.8, [-to[0], 0, -to[2]]);
      // Arrow boards behind it: the way everyone goes here.
      if (k % (hair ? 3 : 6) === (hair ? 1 : 3)) {
        const [dx, dz] = [stage.dxs[i], stage.dzs[i]];
        // (Right of the way when `q` is on side +1: then the way bends or slants to the left of it.)
        const onRight = -(a[0] - stage.xs[i]) * dz + (a[2] - stage.zs[i]) * dx > 0;
        const m = lift(a, 0, 0.75);
        // Half turned to those who come.
        const rot = hair ? Math.atan2(to[0], to[2]) : Math.atan2(-dx * 0.8 + to[0] * 0.6, -dz * 0.8 + to[2] * 0.6);
        board(m[0], m[1] + 0.95, m[2], rot, 2.2, onRight ? SIGN.ARROW_L : SIGN.ARROW_R);
        steelBox(gb, m[0] - Math.sin(rot) * 0.06, m[2] - Math.cos(rot) * 0.06, rot, 2.26, m[1] + 0.9, m[1] + 2.08, 0.08, 0x2a2c30);
        for (const u of [-0.8, 0.8]) steelBox(gb, m[0] + Math.cos(rot) * u - Math.sin(rot) * 0.06, m[2] - Math.sin(rot) * u - Math.cos(rot) * 0.06, rot, 0.08, m[1], m[1] + 0.95, 0.08, 0x3a3c42);
        if (night) passLamp(m[0], m[1] + 1.4, m[2], 0xf2c81c, 0.35, 6);
      }
      along = t;
    }
  }
  // Closed off low where an exit for looks begins.
  for (const o of L.openSide)
    if (o.why === 'spur') {
      for (let s = o.a; s < o.b - 0.1; s += 4) {
        const t = Math.min(o.b, s + 4);
        const [a, e] = [at(s, ax.outer(s, o.side), o.side), at(t, ax.outer(t, o.side), o.side)];
        const to = across(s, -o.side);
        const lift = (v: V, h: number, back: number): V => [v[0] - to[0] * back, v[1] + h, v[2] - to[2] * back];
        lay(s, t, [a, lift(a, SHUT, 0.08)], [e, lift(e, SHUT, 0.08)], 'stripes', 1, to);
        lay(s, t, [lift(a, SHUT, 0.08), lift(a, SHUT, 0.4)], [lift(e, SHUT, 0.08), lift(e, SHUT, 0.4)], 'stripes', 1.05, UP);
      }
    }
  // The blunt end of the barrier in a hairpin: a drum, striped.
  for (const h of L.hairpins) {
    const c = at(h.at, 0, 1);
    for (let k = 0; k < 12; k++) {
      const [p, q] = [(k / 12) * Math.PI * 2, ((k + 1) / 12) * Math.PI * 2];
      const e = (a: number, y: number): V => [c[0] + Math.sin(a) * (NOSE - 0.05), c[1] + y, c[2] + Math.cos(a) * (NOSE - 0.05)];
      const out: V = [Math.sin((p + q) / 2), 0, Math.cos((p + q) / 2)];
      lay(k * 1.5, k * 1.5 + 1.5, [e(p, 0), e(p, 1.15)], [e(q, 0), e(q, 1.15)], 'stripes', 1, out);
      f.quad([e(p, 1.15), e(q, 1.15), [c[0], c[1] + 1.15, c[2]], [c[0], c[1] + 1.15, c[2]]], [[0.985, 0], [0.985, 0], [0.985, 0], [0.985, 0]], [0.8, 0.24, 0.16], UP);
    }
  }
  put(f.mesh(mat));

  // ------------------------------------------------------------------ boards over the road
  for (const q of L.boards) {
    if (q.at < 4 || q.at > ax.n - 4 || roofed(q.at)) continue;
    const [i, o] = [ax.gapAt(q.at), Math.abs(ax.outer(q.at, q.side))];
    const h = headAt(L, q.at);
    const face = h + (q.way > 0 ? Math.PI : 0); // its front looks at whoever comes
    const w = Math.min(o - i - 1.4, 8.4);
    const mid = at(q.at, q.side * ((i + o) / 2), q.side);
    const y = mid[1] + SIGN_LOW;
    board(mid[0], y, mid[2], face, w, q.sign);
    const back = [-Math.sin(face) * 0.12, -Math.cos(face) * 0.12];
    steelBox(gb, mid[0] + back[0], mid[2] + back[1], face, w + 0.2, y - 0.1, y + w / 2 + 0.1, 0.12, 0x50565a);
    for (const u of [y + 0.5, y + w / 2 - 0.4]) steelBox(gb, mid[0] + back[0] * 4, mid[2] + back[1] * 4, h, o - i + 0.8, u, u + 0.3, 0.3, 0x8a9094);
    for (const e of [q.side * (i - 0.15), q.side * (o + 0.25)]) {
      const p = at(q.at, e, q.side);
      steelBox(gb, p[0] + back[0] * 4, p[2] + back[1] * 4, h, 0.34, p[1] - 1.2, y + w / 2, 0.34, 0x8a9094);
    }
    if (night) {
      passLamp(mid[0], y, mid[2], q.sign >= SIGN.GUIDE && q.sign <= SIGN.EXIT_R ? 0xc8f0d8 : 0xffc850, 0.5, 10);
      const p = at(q.at - q.way * 5, q.side * ((i + o) / 2), q.side, 0.03);
      if (wet > 0.15) streak(p[0], p[1], p[2], 1.6, 14, q.sign < SIGN.GUIDE ? 0xffb030 : 0x60d0a0, 0.45 * wet);
    }
  }
  put(signs.mesh(retroMaterial({ map: signSheet(), texGain: 1, self: { value: night ? 0.85 : 0.25 } })));

  // ------------------------------------------------------------------ lamps, plates on the barrier, lamps in the tunnel
  const set = (list: THREE.Matrix4[], geo: THREE.BufferGeometry, m: THREE.Material) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geo, m, list.length);
    list.forEach((e, i) => mesh.setMatrixAt(i, e));
    mesh.computeBoundingSphere();
    put(mesh);
  };
  const pose = (p: V, rot: number) => new THREE.Matrix4().makeRotationY(rot).setPosition(p[0], p[1], p[2]);
  const solid = (draw: (g: GB) => void): THREE.BufferGeometry => {
    const g = new GB();
    g.surf = SURF.STEEL;
    draw(g);
    return g.geometry()!;
  };
  const posts: THREE.Matrix4[] = [];
  const heads: THREE.Matrix4[] = [];
  const bars: THREE.Matrix4[] = [];
  const plates: THREE.Matrix4[] = [];
  const driven = (s: number, side: Dir) => L.marks.some((m, k) => !L.ramp[k] && Math.abs(m - s) < 60 && L.offs[k] * side > -3);
  let cards = 0;
  for (let s = 12; s < ax.n - 8; s += LAMP_EVERY)
    for (const side of [-1, 1] as const) {
      if (roofed(s - 6) || roofed(s + 6)) continue;
      const h = headAt(L, s);
      const midway = !within(L.openMiddle, s);
      const foot = midway ? side * (ax.gapAt(s) - (ax.gapAt(s) > 1 ? 0.15 : 0.18)) : ax.outer(s, side) + side * 0.25;
      const p = at(s, foot, side);
      // The arm (its own +x) reaches out over the lanes: away from the middle, or back from the outer wall.
      const arm = (midway ? 1 : -1) * side;
      const m = pose(p, h + (arm > 0 ? Math.PI : 0));
      posts.push(m);
      heads.push(m);
      if (!night) continue;
      const seen = driven(s, side);
      const W = (q: number) => 2 * ax.halfAt(q, side);
      const inner = midway;
      const spot = (q: number, o: number, y = 0.03) => at(q, side * (ax.gapAt(q) + (inner ? o : W(q) - o)), side, y);
      passLamp(...spot(s, 2.4, 8.4), SODIUM, 1.15, 26);
      const step = seen ? 8 : 16;
      for (let q = s - REACH; q < s + REACH; q += step) {
        const e = q + step;
        const [t0, t1] = [(q - s) / REACH, (e - s) / REACH];
        glowPiece([spot(q, 0.2), spot(e, 0.2), spot(e, W(e) - 0.2), spot(q, W(q) - 0.2)], [[t0, -0.45], [t1, -0.45], [t1, 0.85], [t0, 0.85]], SODIUM, 0.42);
        cards++;
        if (!seen) continue;
        // Up the outer wall, and along the barrier.
        const wall = (x: number, y: number) => at(x, ax.outer(x, side) - side * 0.04, side, y);
        glowPiece([wall(q, 0.1), wall(e, 0.1), wall(e, WALL * tall(e, side) + LOW * (1 - tall(e, side)) - 0.5), wall(q, WALL * tall(q, side) + LOW * (1 - tall(q, side)) - 0.5)], [[t0, -0.2], [t1, -0.2], [t1, 0.75], [t0, 0.75]], SODIUM, 0.34, false);
        cards++;
      }
      if (seen) glowPiece([spot(s - 9, 0.3), spot(s + 9, 0.3), spot(s + 9, 7), spot(s - 9, 7)], [[-1, -0.6], [1, -0.6], [1, 1], [-1, 1]], 0xffb866, 0.42);
      if (seen && wet > 0.15) streak(...spot(s, 2.6), 0.6, 16, 0xffbe70, 0.6 * wet);
      if (cards > 640) shine(), (cards = 0);
    }
  // A loop's ramp has lamps of its own, on the outside of its bend.
  for (let k = 0, next = 0; k < L.marks.length; k++) {
    if (!L.ramp[k] || k < next) continue;
    next = k + 34;
    const i = deck.first + k;
    const l = [...L.loops, ...L.leaves].reduce((p, q) => (Math.abs(q.at - L.marks[k]) < Math.abs(p.at - L.marks[k]) ? q : p));
    const mid = toWorld(L, ax.place(l.at, L.offs[k] * 0.2));
    const side = (mid.x - stage.xs[i]) * -stage.dzs[i] + (mid.z - stage.zs[i]) * stage.dxs[i] > 0 ? -1 : 1;
    const spot = (n: number, q: number, h: number): V => {
      const j = clamp(n, deck.first, deck.first + L.marks.length - 1);
      return [stage.xs[j] - stage.dzs[j] * q, stage.ys[j] - stage.bank[j] * q + ROAD_LIFT + h, stage.zs[j] + stage.dxs[j] * q];
    };
    const m = pose(spot(i, side * (RAMP_HALF + 0.2), 0), Math.atan2(stage.dxs[i], stage.dzs[i]) + (side > 0 ? 0 : Math.PI));
    posts.push(m);
    heads.push(m);
    if (!night) continue;
    passLamp(...spot(i, side * 2.6, 8.4), SODIUM, 1.15, 26);
    for (let q = -20; q < 20; q += 8) glowPiece([spot(i + q, -RAMP_HALF + 0.1, 0.03), spot(i + q + 8, -RAMP_HALF + 0.1, 0.03), spot(i + q + 8, RAMP_HALF - 0.1, 0.03), spot(i + q, RAMP_HALF - 0.1, 0.03)], [[q / 20, -0.5], [(q + 8) / 20, -0.5], [(q + 8) / 20, 0.5], [q / 20, 0.5]], SODIUM, 0.42);
  }
  for (let s = 6; s < ax.n - 6; s += 8)
    if (roofed(s) && roofed(s - 3) && roofed(s + 3))
      for (const side of [-1, 1] as const) {
        const W = 2 * ax.halfAt(s, side);
        for (const o of [1.1, W - 1.1]) {
          const p = at(s, side * (ax.gapAt(s) + o), side, ROOF - 0.16);
          bars.push(pose(p, headAt(L, s)));
          if ((s - 6) % 16 === 0) passLamp(p[0], p[1], p[2], 0xffd9a0, 0.9, 14);
        }
        if (!night || (s - 6) % 16) continue;
        const e = (q: number, o: number, y = 0.03) => at(q, side * (ax.gapAt(q) + o), side, y);
        glowPiece([e(s - 12, 0.1), e(s + 12, 0.1), e(s + 12, W - 0.1), e(s - 12, W - 0.1)], [[-1, -0.55], [1, -0.55], [1, 0.55], [-1, 0.55]], 0xffc070, 0.5);
        glowPiece([e(s - 12, 0.1, ROOF - 0.05), e(s + 12, 0.1, ROOF - 0.05), e(s + 12, W - 0.1, ROOF - 0.05), e(s - 12, W - 0.1, ROOF - 0.05)], [[-1, -0.7], [1, -0.7], [1, 0.7], [-1, 0.7]], 0xffc070, 0.3, false);
        for (const o of [0.04, W - 0.04]) glowPiece([e(s - 12, o, 0.2), e(s + 12, o, 0.2), e(s + 12, o, ROOF - 0.3), e(s - 12, o, ROOF - 0.3)], [[-1, -0.6], [1, -0.6], [1, 0.6], [-1, 0.6]], 0xffc070, 0.42, false);
      }
  shine();
  // Marker lights on both walls of each carriageway: white on the left of the traffic, amber on its right.
  for (let s = 5, n = 0; s < ax.n - 5; n++) {
    for (const side of [-1, 1] as const) {
      if (roofed(s)) continue;
      const [i, o] = [at(s, side * (ax.gapAt(s) + 0.02), side, MID - 0.18), at(s, ax.outer(s, side) - side * 0.05, side, FOOT - 0.12)];
      if (night) {
        if (!within(L.openMiddle, s)) marker(...i, 0.26, 0xffa030, 0.9);
        if (!L.openSide.some((e) => e.side === side && s > e.a - 1 && s < e.b + 1)) marker(...o, 0.26, 0xf4f6ff, 0.8);
      }
    }
    const turn = Math.abs(ax.heads[Math.min(ax.n - 1, s + 12)] - ax.heads[s]);
    s += turn > 0.03 ? 10 : 20;
    if (n % 160 === 159) shine();
  }
  shine();
  // Plates against dazzle along the middle barrier.
  for (let s = 3; s < ax.n; s += 5)
    if (ax.gapAt(s) < 0.6 && !roofed(s) && !within(L.openMiddle, s - 1) && !within(L.openMiddle, s + 1)) plates.push(pose(at(s, 0, 1, MID), headAt(L, s) + 0.5));
  set(plates, solid((g) => g.box(0, 0.32, 0, 0.42, 0.62, 0.05, 0x3f7a58)), mats.solid);
  set(posts, solid((g) => (g.box(0, 4.3, 0, 0.18, 8.6, 0.18, 0x787e82), g.box(1.1, 8.62, 0, 2.4, 0.1, 0.1, 0x787e82))), mats.solid);
  set(heads, solid((g) => g.box(2, 8.52, 0, 1.1, 0.12, 0.32, night ? 0xffe2b0 : 0xd8d8d4)), retroMaterial({ unlit: night }));
  set(bars, solid((g) => g.box(0, 0, 0, 0.36, 0.14, 2.6, 0xffe6bc)), retroMaterial({ unlit: true }));

  // ------------------------------------------------------------------ ramps to jump off
  for (const j of deck.ramps) ramp(gb, stage, j, night);
  // ------------------------------------------------------------------ legs under the open stretches
  for (let s = 16; s < ax.n; s += 32) {
    if (!looks(s)) continue;
    if (L.loops.some((l) => Math.abs(s - (l.at + l.way * (245 + l.r))) < RAMP_HALF + 4)) continue;
    const apart = ax.gapAt(s) > 1;
    for (const side of apart ? ([-1, 1] as const) : ([0] as const)) {
      const off = side ? ax.middle(s, side) : 0;
      const p = at(s, off, side || 1);
      const top = p[1] - GIRDER;
      const h = headAt(L, s);
      const w = side ? 2 * ax.halfAt(s, side) : Math.abs(ax.outer(s, 1)) + Math.abs(ax.outer(s, -1));
      gb.surf = SURF.CONCRETE;
      steelBox(gb, p[0], p[2], h, 2.6, deck.streetY - 0.2, top, 2, 0xa6a7a8);
      steelBox(gb, p[0], p[2], h, w * 0.8, top - 1.1, top + 0.1, 1.9, 0x9a9b9c);
    }
  }
  const sides = deck.sides;
  const win = new GB();
  for (const p of sides?.police ?? []) patrol(gb, win, p, night);
  for (const p of sides?.tractors ?? []) tractor(gb, win, p, night);
  const art = new Sheet();
  mats.bright(art, win);
  put(meshOf(gb.geometry(), mats.solid));
  put(meshOf(art.geometry(false), mats.art));
  if (!sides) return;

  // ------------------------------------------------------------------ the city beside it
  const CHUNK = 600;
  const chunks = new Map<string, { sink: Sink; list: (() => void)[] }>();
  const into = (x: number, z: number, draw: (k: Sink) => void) => {
    const key = `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = { sink: { city: 'tokyo', walls: new Sheet(), art: new Sheet(), gb: new GB(), ground: () => deck.streetY, wet: 0, neon: false, snow: b.groundKind === 'snow' }, list: [] }));
    const { sink } = c;
    c.list.push(() => draw(sink));
  };
  for (const e of sides.buildings)
    into(e.x, e.z, (k) => {
      const from = [k.walls.pos.length, k.art.pos.length, k.gb.pos.length];
      drawPart(k, mats.level > 1 ? { ...e.part, lod: 2 } : e.part);
      const [c, s] = [Math.cos(e.rot), Math.sin(e.rot)];
      const turn = (list: number[], i: number, x: number, z: number) => {
        const [p, q] = [list[i], list[i + 2]];
        list[i] = p * c + q * s + x;
        list[i + 2] = -p * s + q * c + z;
      };
      for (let i = from[0]; i < k.walls.pos.length; i += 3) turn(k.walls.pos, i, e.x, e.z), turn(k.walls.nor, i, 0, 0);
      for (let i = from[1]; i < k.art.pos.length; i += 3) turn(k.art.pos, i, e.x, e.z), turn(k.art.nor, i, 0, 0);
      for (let i = from[2]; i < k.gb.pos.length; i += 3) turn(k.gb.pos, i, e.x, e.z);
    });
  for (const q of sides.boards) into(q.x, q.z, (k) => drawScreen(k, q));
  for (const { sink, list } of chunks.values()) {
    for (const d of list) d();
    put(meshOf(sink.walls.geometry(true), mats.walls));
    put(meshOf(sink.art.geometry(false), mats.art));
    put(meshOf(sink.gb.geometry(), mats.solid));
    shine();
  }
  // No streets anywhere: one floor for the whole city, out into the haze.
  if (stage.city!.floor) {
    const [bx0, bx1, bz0, bz1] = stage.city!.box;
    const out = b.fogFar * 1.6;
    const [x0, z0, x1, z1] = [bx0 - out, bz0 - out, bx1 + out, bz1 + out];
    const floor = new Faces();
    const N = 14;
    for (let i = 0; i < N; i++)
      for (let k = 0; k < N; k++) {
        const [a, e, p, q] = [lerp(x0, x1, i / N), lerp(x0, x1, (i + 1) / N), lerp(z0, z1, k / N), lerp(z0, z1, (k + 1) / N)];
        const y = deck.streetY - (stage.city!.streets.length ? 0.6 : 0);
        floor.quad([[a, y, p], [e, y, p], [e, y, q], [a, y, q]], [[a / FLOOR, p / FLOOR], [e / FLOOR, p / FLOOR], [e / FLOOR, q / FLOOR], [a / FLOOR, q / FLOOR]], b.groundKind === 'snow' ? 1.5 : 1, UP);
      }
    put(floor.mesh(retroMaterial({ map: floorSheet(night), texGain: 1, self: { value: night ? 0.7 : 0 } })));
  }
  // Far off: cards.
  const far = new Faces();
  for (const c of sides.cards) {
    const [ux, uz] = [Math.cos(c.rot) * (c.w / 2), -Math.sin(c.rot) * (c.w / 2)];
    const v = 1 - (c.k + 1) / 4;
    far.quad([[c.x - ux, c.y, c.z - uz], [c.x + ux, c.y, c.z + uz], [c.x + ux, c.y + c.h, c.z + uz], [c.x - ux, c.y + c.h, c.z - uz]], [[0.004, v + 0.004], [0.996, v + 0.004], [0.996, v + 0.246], [0.004, v + 0.246]], 1, [Math.sin(c.rot), 0, Math.cos(c.rot)]);
  }
  put(far.mesh(retroMaterial({ map: skylineSheet(night), texGain: 1, alphaTest: true, self: { value: night ? 0.75 : 0.15 }, side: THREE.DoubleSide })));
  addTraffic(root, deck, night, stage.spec.seed, mats.level);
  // The mountain, on clear days.
  if (sides.mountain !== null && b.fogFar > 850 && !b.precip) {
    const fuji = new Fuji(sides.mountain, snowLineFor(b.season));
    fuji.mesh.visible = true;
    fuji.mesh.userData.shared = false;
    fuji.mesh.onBeforeRender = (_r, _s, camera) => {
      fuji.place(M2.setFromMatrixPosition(camera.matrixWorld), sides.mountain!, true, 9);
      fuji.mesh.updateMatrixWorld();
    };
    put(fuji.mesh);
  }
}
const M2 = new THREE.Vector3();

const meshOf = (g: THREE.BufferGeometry | null, m: THREE.Material): THREE.Mesh | null => (g ? new THREE.Mesh(g, m) : null);

/** A transporter's bed with its ramp down, or a plate over roadworks: the same slope the car drives up (`HighwayDeck.rampAt`). */
function ramp(g: GB, stage: Stage, j: HighwayDeck['ramps'][number], night: boolean): void {
  const p = (u: number, q: number, h: number): V => {
    const i = Math.min(stage.length - 2, j.i + Math.floor(u));
    const f = u - Math.floor(u);
    const [x, z] = [lerp(stage.xs[i], stage.xs[i + 1], f), lerp(stage.zs[i], stage.zs[i + 1], f)];
    return [x - stage.dzs[j.i] * (j.q + q), lerp(stage.ys[i], stage.ys[i + 1], f) - stage.bank[i] * (j.q + q) + ROAD_LIFT + h, z + stage.dxs[j.i] * (j.q + q)];
  };
  const truck = j.kind === 'transporter';
  const rise = (u: number) => (j.h * u) / j.len;
  const W = j.half;
  const skirt = 0.8;
  const [bed, edge] = truck ? [0x8d9499, 0xd8b020] : [0x6f7478, 0xe0702a];
  g.surf = SURF.STEEL;
  const step = truck ? 2 : 2.6;
  for (let u = 0; u < j.len - 0.01; u += step) {
    const v = Math.min(j.len, u + step);
    // Two wheel tracks of ribbed plate, a darker middle; its sides slope off in the warning colour.
    const cols: [number, number, number, number][] = [[-W, -W * 0.3, bed, 1], [-W * 0.3, W * 0.3, bed, 0.72], [W * 0.3, W, bed, 1]];
    for (const [a, e, hex, k] of cols) g.paveW(p(u, a, rise(u)), p(u, e, rise(u)), p(v, e, rise(v)), p(v, a, rise(v)), hex, k);
    for (const s of [-1, 1]) {
      const c = Math.round(u / step) % 2 ? 0x202226 : edge;
      const q: [V, V, V, V] = [p(u, s * W, rise(u)), p(u, s * (W + skirt), rise(u) / 2), p(v, s * (W + skirt), rise(v) / 2), p(v, s * W, rise(v))];
      const r: [V, V, V, V] = [p(u, s * (W + skirt), rise(u) / 2), p(u, s * (W + skirt), -0.05), p(v, s * (W + skirt), -0.05), p(v, s * (W + skirt), rise(v) / 2)];
      if (s < 0) q.reverse(), r.reverse();
      g.quadW(...q, c, 1);
      g.quadW(...r, truck ? 0x3a4a68 : 0x9a9c9c, 0.8);
    }
  }
  // Its front, open to nobody: a striped face.
  for (let k = 0; k < 6; k++) {
    const [a, e] = [lerp(-W - skirt, W + skirt, k / 6), lerp(-W - skirt, W + skirt, (k + 1) / 6)];
    const h = (q: number) => rise(j.len) * (1 - 0.5 * clamp((Math.abs(q) - W) / skirt, 0, 1));
    g.quadW(p(j.len, e, -0.05), p(j.len, a, -0.05), p(j.len, a, h(a)), p(j.len, e, h(e)), k % 2 ? 0x202226 : edge, 0.9);
  }
  // The low rails that turn aside who clips it (`HighwayDeck.rails`).
  for (const s of [-1, 1])
    for (let u = RAIL.from; u < j.len - 0.01; u += 2) {
      const v = Math.min(j.len, u + 2);
      const o = s * (W + skirt - 0.1);
      const bar = (q: number, low: number, high: number, k: number) => {
        const c: [V, V, V, V] = [p(u, q, railTop(j, u) + low), p(v, q, railTop(j, v) + low), p(v, q, railTop(j, v) + high), p(u, q, railTop(j, u) + high)];
        g.quadW(c[0], c[1], c[2], c[3], 0xe6e6e0, k);
        g.quadW(c[1], c[0], c[3], c[2], 0xe6e6e0, k);
      };
      bar(o - 0.05, -0.32, 0, 1);
      bar(o + 0.05, -0.32, 0, 0.9);
      g.paveW(p(u, o - 0.05, railTop(j, u)), p(u, o + 0.05, railTop(j, u)), p(v, o + 0.05, railTop(j, v)), p(v, o - 0.05, railTop(j, v)), 0xc8402c);
      const c = p(u, o, railTop(j, u) / 2);
      g.at(c[0], c[1], c[2], 0);
      g.box(0, 0, 0, 0.1, railTop(j, u), 0.1, 0x7a7e84);
    }
  if (truck) {
    // Wheels along its flanks, and lamps at the tail.
    const rot = Math.atan2(stage.dxs[j.i], stage.dzs[j.i]);
    for (const s of [-1, 1]) for (const u of [8.4, 9.7, 11]) {
      const c = p(u, s * (W + skirt + 0.02), 0.42);
      g.at(c[0], c[1], c[2], rot);
      g.surf = SURF.GRAIN;
      g.box(0, 0, 0, 0.16, 0.8, 0.8, 0x1a1b1d);
      g.box(0, 0, 0, 0.2, 0.36, 0.36, 0x9a9ea2);
    }
  }
  for (const s of [-1, 1]) {
    const c = p(0.4, s * (W + skirt + 0.45), 0);
    if (night) marker(c[0], c[1] + 0.7, c[2], 0.5, 0xffa020, 1);
  }
}

/** The transporter's tractor, unhitched: a square cab over its wheels, the bare chassis behind, a lamp on the roof. */
function tractor(g: GB, win: GB, p: { x: number; y: number; z: number; rot: number }, night: boolean): void {
  g.at(p.x, p.y, p.z, p.rot);
  win.at(p.x, p.y, p.z, p.rot);
  const [blue, dark] = [0x3a5a8c, 0x23262c];
  g.surf = SURF.PLASTER;
  g.box(0, 1.15, 1.7, 2.3, 0.9, 2, blue);
  g.box(0, 2.15, 1.6, 2.26, 1.1, 1.8, blue, 0x4a6a9c);
  g.box(0, 2.85, 1.2, 2, 0.3, 1, 0xe4e4de);
  g.surf = SURF.GLASS;
  g.box(0, 2.2, 2.51, 2, 0.75, 0.03, 0x2c3a46);
  for (const s of [-1, 1]) g.box(s * 1.14, 2.2, 1.9, 0.03, 0.65, 0.9, 0x2c3a46);
  g.surf = SURF.STEEL;
  g.box(0, 0.75, -0.9, 0.9, 0.3, 4.2, dark);
  g.box(0, 1, -1.7, 1, 0.16, 1, 0x6a6e74);
  g.box(0, 0.55, 2.75, 2.3, 0.4, 0.16, 0xc8ccd0);
  g.surf = SURF.GRAIN;
  for (const [z, w] of [[1.9, 0.32], [-1.2, 0.6], [-2.4, 0.6]]) for (const s of [-1, 1]) g.box(s * 0.98, 0.5, z, w, 0.98, 0.98, 0x1a1b1d);
  win.box(0, 3.1, 1.2, 0.3, 0.2, 0.3, night ? 0xffa020 : 0xd88a18);
  for (const s of [-1, 1]) win.box(s * 0.85, 0.95, 2.72, 0.34, 0.22, 0.04, night ? 0xfff0c8 : 0xe8e8e0);
  if (night) marker(p.x, p.y + 3.15, p.z, 0.8, 0xffa020, 1);
}

/** A police car of our own: the city's cab shape in black and white with a red bar. */
function patrol(g: GB, win: GB, p: { x: number; y: number; z: number; rot: number }, night: boolean): void {
  drawVehicle(g, win, night, 'tokyo', { x: p.x, y: p.y, z: p.z, rot: p.rot, gx: 0, gz: 0, model: 'cab', seed: 1 });
  g.at(p.x, p.y, p.z, p.rot);
  g.surf = SURF.PLASTER;
  // Doors and bonnet dark, roof white, the bar across it.
  for (const s of [-1, 1]) g.box(s * 0.865, 0.55, -0.1, 0.02, 0.5, 3.9, 0x1c1e22);
  g.box(0, 1.49, -0.3, 1.24, 0.05, 1.3, 0xf0f0ea);
  g.box(0, 1.6, -0.1, 0.24, 0.16, 0.24, 0x2a2c30);
  win.surf = SURF.GLASS;
  for (const s of [-1, 1]) win.box(s * 0.36, 1.62, -0.1, 0.46, 0.16, 0.24, night ? 0xff3a28 : 0xc82a20);
  if (night) {
    const c = [Math.cos(p.rot), -Math.sin(p.rot)];
    for (const s of [-1, 1]) marker(p.x + c[0] * s * 0.36, p.y + 1.65, p.z + c[1] * s * 0.36, 0.8, 0xff3020, 0.9);
    passLamp(p.x, p.y + 1.7, p.z, 0xff3020, 0.6, 10);
  }
}
