// The Japan road features of WP2, drawn (WP4 follow-up): torii runs with their
// lanterns, rock sheds, concrete gutters and paddy dykes. Read from
// `road.yards`; everything goes into the stretch's own GB builders, so these
// cost no draw calls. The rules and colliders are in yards.ts.
// See docs/biome-handover/wp2-pass.md ("For WP4") and wp4-japan.md.

import * as THREE from 'three';
import { SURF } from './atlas';
import { chevronPanel, panelColours, reflector } from './railTrim';
import type { Biome } from './biomes';
import { smoothstep } from './noise';
import type { GB } from './structures';
import { GUTTER_LIP, GUTTER_LIP_W, GUTTER_W, SHED_REACH, SHED_ROOF, SHED_WALL, TORII_BEAM, TORII_POST, TORII_STEP, type YardPlan } from './yards';
import { seasonOf, stoneLantern, torii } from './nipponMesh';

type V3 = [number, number, number];

const mul = (hex: number, k: number) => new THREE.Color(hex).multiplyScalar(k).getHex();
const mixc = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

/** What the drawing needs of a road and of its stretch. */
export interface RoadDraw {
  road: {
    xs: ArrayLike<number>;
    ys: ArrayLike<number>;
    zs: ArrayLike<number>;
    dxs: ArrayLike<number>;
    dzs: ArrayLike<number>;
    heightAt(x: number, z: number): number;
    distanceToRoad(x: number, z: number): number;
  };
  yards: YardPlan;
  b: Biome;
  /** The stretch's samples [a, e). */
  a: number;
  e: number;
  gb: GB;
  win: GB;
  night: boolean;
  /** 1 on HIGH, thinner on the lower graphics settings. */
  detail: number;
  half(i: number): number;
  /** Is a plot of the town already standing at (x, z)? */
  covered(x: number, z: number): boolean;
  /** The car hits it (added once per stretch). */
  solid(x: number, z: number, r: number, h: number): void;
}

/** Draws every Japan road feature that touches the stretch. */
export function drawRoadFeatures(d: RoadDraw): void {
  const y = d.yards;
  for (const t of y.torii) if (t.b >= d.a && t.a < d.e) toriiRun(d, t.a, t.b);
  for (const s of y.sheds) if (s.b >= d.a && s.a < d.e) rockShed(d, s.a, s.b, s.side ?? 1);
  for (const g of y.gutters) if (g.b >= d.a && g.a < d.e) gutter(d, g.a, g.b, g.side);
  for (const k of y.dykes) if (k.b >= d.a && k.a < d.e) dyke(d, k.a, k.b);
}

const at = (d: RoadDraw, i: number, side: number, off: number): { x: number; z: number } => ({ x: d.road.xs[i] - d.road.dzs[i] * side * off, z: d.road.zs[i] + d.road.dxs[i] * side * off });
const P = (d: RoadDraw, i: number, side: number, off: number, y: number): V3 => {
  const p = at(d, i, side, off);
  return [p.x, y, p.z];
};
const mine = (d: RoadDraw, i: number) => i >= d.a && i < d.e;
/** Yaw that turns a local-x row (a gate, a column's face) across the road at sample i. */
const across = (d: RoadDraw, i: number) => Math.atan2(-d.road.dxs[i], -d.road.dzs[i]);

// ------------------------------------------------------------------ torii runs

/** A gate every TORII_STEP from a to b (vermilion posts at the colliders, the kasagi at TORII_BEAM), a stone lantern each side at both ends. */
function toriiRun(d: RoadDraw, a: number, b: number): void {
  const r = d.road;
  for (let i = a; i <= b; i += TORII_STEP) {
    if (!mine(d, i)) continue;
    const w = 2 * (d.half(i) + TORII_POST);
    // `torii` faces +z with its beam along local x: turn it across the road.
    torii(d.gb, r.xs[i], r.ys[i], r.zs[i], across(d, i), w, TORII_BEAM - 0.2);
  }
  // Lanterns just outside the first and last gates, on both sides.
  for (const [i, out] of [[a, -1], [b, 1]]) {
    const j = i + out * 4;
    if (!mine(d, j)) continue;
    for (const s of [-1, 1]) {
      const p = at(d, j, s, d.half(j) + 2.3);
      stoneLantern(d.gb, d.win, p.x, r.heightAt(p.x, p.z), p.z, d.night, 1.1);
      d.solid(p.x, p.z, 0.4, 2);
    }
  }
}

// ------------------------------------------------------------------ rock sheds

/** A concrete roof over the road: a wall on the hill side (`-open`), columns every 5 m and a deep edge beam on the open (valley) side. */
function rockShed(d: RoadDraw, a: number, b: number, open: 1 | -1): void {
  const r = d.road;
  const snow = d.b.groundKind === 'snow';
  const gb = d.gb;
  const concrete = 0x9c9a92;
  gb.surf = SURF.CONCRETE;
  const STEP = 2;
  // Segments are owned by the stretch holding their first sample; counted from a so none is dropped or doubled.
  const first = a + Math.ceil(Math.max(0, d.a - a) / STEP) * STEP;
  const under = SHED_ROOF;
  const top = under + 0.45;
  const hill = 1.6; // the slab runs on into the slope
  const out = 0.7; // and a little past the columns
  for (let i = first; i < Math.min(b, d.e); i += STEP) {
    const j = Math.min(b, i + STEP);
    const hi = d.half(i) + SHED_WALL;
    const hj = d.half(j) + SHED_WALL;
    const v = (k: number, s: number, off: number, y: number): V3 => P(d, k, s, off, r.ys[k] + y);
    // The slab: top, underside, the valley fascia (a beam hanging under its edge).
    gb.quadW(v(i, -open, hi + hill, top), v(j, -open, hj + hill, top), v(j, open, hj + out, top), v(i, open, hi + out, top), snow ? 0xe8eef2 : mul(concrete, 1.05));
    gb.quadW(v(i, open, hi + out, under), v(j, open, hj + out, under), v(j, -open, hj, under), v(i, -open, hi, under), mul(concrete, 0.7));
    gb.quadW(v(i, open, hi + out, under - 0.55), v(j, open, hj + out, under - 0.55), v(j, open, hj + out, top), v(i, open, hi + out, top), mul(concrete, 0.88));
    gb.quadW(v(j, open, hj + out, under - 0.55), v(i, open, hi + out, under - 0.55), v(i, open, hi, under - 0.55), v(j, open, hj, under - 0.55), mul(concrete, 0.6));
    // Rock fill behind the roof out to the hillside, so it reads as built into the slope.
    const back = (k: number, h: number): V3 => {
      let p = at(d, k, -open, h + hill + 0.5);
      let y = r.heightAt(p.x, p.z);
      for (let off = h + hill + 1.5; off <= SHED_REACH + 1 && y < r.ys[k] + top - 0.3; off += 1) {
        p = at(d, k, -open, off);
        y = r.heightAt(p.x, p.z);
      }
      return [p.x, y - 0.1, p.z];
    };
    const earth = snow ? 0xdfe5ea : mixc(d.b.rockColor, d.b.groundColor, 0.4);
    const bi = back(i, hi);
    const bj = back(j, hj);
    gb.surf = SURF.GRAIN;
    gb.quadW(bi, bj, v(j, -open, hj + hill, top), v(i, -open, hi + hill, top), earth);
    // Headwalls closing the fill at both ends.
    gb.surf = SURF.CONCRETE;
    for (const [k, hk, bk] of [[i, hi, bi], [j, hj, bj]] as [number, number, V3][]) {
      if (k !== a && k !== b) continue;
      // From the wall's face (no wedge left open beside it) over the slab's back and the fill.
      const foot = r.ys[k] - 1.2;
      gb.quadW(v(k, -open, hk, -1.2), v(k, -open, hk, top), v(k, -open, hk + hill, top), v(k, -open, hk + hill, -1.2), mul(concrete, 0.82));
      gb.quadW(v(k, -open, hk + hill, -1.2), v(k, -open, hk + hill, top), bk, [bk[0], Math.min(foot, bk[1]), bk[2]], mul(concrete, 0.82));
      // And the wall's own end, thick enough to read from the road.
      const e = k === a ? 0.6 : -0.6;
      const inner = (y: number): V3 => {
        const p = P(d, k, -open, hk - 0.25, r.ys[k] + y);
        return [p[0] + r.dxs[k] * e, p[1], p[2] + r.dzs[k] * e];
      };
      gb.quadW(v(k, -open, hk - 0.25, -0.6), v(k, -open, hk, -0.6), v(k, -open, hk, under), v(k, -open, hk - 0.25, under), mul(concrete, 0.82));
      gb.quadW(v(k, -open, hk - 0.25, -0.6), inner(-0.6), inner(under), v(k, -open, hk - 0.25, under), mul(concrete, 0.9));
      gb.quadW(inner(-0.6), v(k, -open, hk, -0.6), v(k, -open, hk, under), inner(under), mul(concrete, 0.82));
    }
    // The hill wall: its face on the road, down into the verge all along.
    let base = 0;
    for (const k of [i, j]) {
      const w = at(d, k, -open, d.half(k) + SHED_WALL);
      base = Math.min(base, r.heightAt(w.x, w.z) - r.ys[k]);
    }
    base -= 0.6;
    gb.quadW(v(i, -open, hi, base), v(j, -open, hj, base), v(j, -open, hj, under), v(i, -open, hi, under), mul(concrete, 0.94));
    // A stained foot where the rain splashes.
    gb.quadW(v(i, -open, hi - 0.02, 0), v(j, -open, hj - 0.02, 0), v(j, -open, hj - 0.02, 0.9), v(i, -open, hi - 0.02, 0.9), mul(concrete, 0.66));
  }
  // Columns every 5 m (open to the view), an expansion joint in the wall at each, a lamp every other.
  for (let i = a; i <= b; i += 5) {
    if (!mine(d, i)) continue;
    const yy = r.ys[i];
    const hh = d.half(i) + SHED_WALL;
    const p = at(d, i, open, hh);
    const foot = Math.max(Math.min(yy - 0.3, r.heightAt(p.x, p.z) - 0.3), yy - 5);
    gb.at(p.x, 0, p.z, across(d, i));
    gb.box(0, (foot + yy + under - 0.55) / 2, 0, 0.55, yy + under - 0.55 - foot, 0.55, mul(concrete, 0.92));
    gb.box(0, yy + 0.2, 0, 0.8, 0.4, 0.8, mul(concrete, 0.8));
    // A reflector band at head height, for the dark.
    gb.glow = true;
    gb.box(0, yy + 1.4, 0, 0.58, 0.16, 0.58, 0xf2a018);
    gb.glow = false;
    const wp = at(d, i, -open, hh - 0.03);
    gb.at(wp.x, yy, wp.z, across(d, i));
    gb.box(0, under / 2, 0, 0.1, under - 0.02, 0.06, mul(concrete, 0.55));
    // And a round reflector on the wall beside each joint.
    const eye = at(d, i, -open, hh - 0.09);
    gb.at(0, 0, 0, 0);
    reflector(gb, eye.x, yy + 0.9, eye.z, -r.dxs[i], -r.dzs[i], 0.09, 0xf58a14);
    // Both mouths are marked: the end column and the end of the wall.
    if (i === a || i + 5 > b) {
      for (const k of i === a ? (b - a < 5 ? [a, b] : [a]) : [b]) {
        const out = k === a ? -1 : 1;
        for (const [s, off, wide] of [[open, hh, 0.46], [-open, hh - 0.14, 0.36]]) {
          const q = at(d, s === open ? i : k, s, off);
          const ix = r.dzs[k] * s;
          const iz = -r.dxs[k] * s;
          chevronPanel(gb, q.x + r.dxs[k] * out * (s === open ? 0.32 : 0.04), r.ys[k] + 0.45, q.z + r.dzs[k] * out * (s === open ? 0.32 : 0.04), ix, iz, wide, 1.5, panelColours('japan'));
        }
      }
    }
    if ((i - a) % 10 === 0) {
      const c = at(d, i, open, 0);
      gb.at(c.x, yy + under - 0.12, c.z, across(d, i));
      gb.box(0, 0, 0, 0.35, 0.12, 1.1, 0x4a4a48);
      d.win.at(c.x, yy + under - 0.2, c.z, across(d, i));
      d.win.surf = SURF.GLASS;
      d.win.box(0, 0, 0, 0.26, 0.05, 0.95, d.night ? 0xffd890 : 0xd0d4d0);
    }
  }
}

// ------------------------------------------------------------------ gutters

/** A concrete U strip just outside the road's edge on the inside of a corner: a channel between two raised lips (the wheels feel the lips, yards.gutterDip), flush at its ends over the 4 samples they ease in. */
function gutter(d: RoadDraw, a: number, b: number, side: 1 | -1): void {
  const r = d.road;
  const gb = d.gb;
  gb.surf = SURF.CONCRETE;
  const lip = 0x9c9a92;
  const floor = 0x5e5c56;
  const ease = (i: number) => smoothstep(a, a + 4, i) * smoothstep(b, b - 4, i);
  const STEP = 2;
  const first = a + Math.ceil(Math.max(0, d.a - a) / STEP) * STEP;
  const L = GUTTER_LIP; // lip height at full depth (the wheels feel the same: yards.gutterDip)
  const w = GUTTER_LIP_W; // lip width
  const prof = (k: number) => {
    const h = d.half(k);
    const m = at(d, k, side, h + GUTTER_W / 2);
    const g = r.heightAt(m.x, m.z) + 0.02;
    return { h, fl: g + 0.005, top: g + L * ease(k) };
  };
  for (let i = first; i < Math.min(b, d.e); i += STEP) {
    const j = Math.min(b, i + STEP);
    const p = prof(i);
    const q = prof(j);
    const pt = (k: number, o: number, y: number) => P(d, k, side, o, y);
    const W = GUTTER_W;
    gb.quadW(pt(i, p.h + w, p.fl), pt(j, q.h + w, q.fl), pt(j, q.h + W - w, q.fl), pt(i, p.h + W - w, p.fl), floor);
    gb.quadW(pt(i, p.h, p.top), pt(j, q.h, q.top), pt(j, q.h + w, q.top), pt(i, p.h + w, p.top), lip);
    gb.quadW(pt(i, p.h + W - w, p.top), pt(j, q.h + W - w, q.top), pt(j, q.h + W, q.top), pt(i, p.h + W, p.top), lip);
    gb.quadW(pt(i, p.h + w, p.fl), pt(j, q.h + w, q.fl), pt(j, q.h + w, q.top), pt(i, p.h + w, p.top), mul(lip, 0.74));
    gb.quadW(pt(i, p.h + W - w, p.top), pt(j, q.h + W - w, q.top), pt(j, q.h + W - w, q.fl), pt(i, p.h + W - w, p.fl), mul(lip, 0.8));
    // A grate slab every sixth sample.
    if ((i - a) % 6 === 0 && d.detail >= 1 && ease(i) > 0.8) gb.quadW(pt(i, p.h + w, p.fl + 0.035), pt(j, q.h + w, q.fl + 0.035), pt(j, q.h + W - w, q.fl + 0.035), pt(i, p.h + W - w, p.fl + 0.035), 0x2e2e2c);
  }
}

// ------------------------------------------------------------------ paddy dykes

/** Flooded (spring) or planted paddies either side of the raised road, a grassy bank down to them and a bund round each. */
function dyke(d: RoadDraw, a: number, b: number): void {
  const r = d.road;
  const gb = d.gb;
  const win = d.win;
  const season = seasonOf(d.b);
  const BLOCK = 8;
  const WIDTH = 11;
  const stone = 0x8a867c;
  const grass = d.b.grassColor;
  const bund = mixc(d.b.groundColor, 0x5a4a30, 0.35);
  const sky = mixc(d.b.skyHorizon, d.b.skyTop, 0.35);
  const first = a + Math.ceil(Math.max(0, d.a - a) / BLOCK) * BLOCK;
  const off0 = (k: number) => d.half(k) + 1.8;
  const off1 = (k: number) => off0(k) + WIDTH;
  const in0 = (k: number) => off0(k) + 0.1;
  const in1 = (k: number) => off1(k) - 0.55;
  for (let i = first; i + BLOCK <= b && i < d.e; i += BLOCK) {
    const j = i + BLOCK;
    const mid = i + BLOCK / 2;
    for (const side of [-1, 1]) {
      // The land under the plot, to level it; keep off other legs of the road and the town's own paddies.
      let lo = Infinity;
      let hi = -Infinity;
      let free = true;
      for (const k of [i, mid, j])
        for (const f of [0.15, 0.5, 0.9]) {
          const o = off0(k) + WIDTH * f;
          const p = at(d, k, side, o);
          const y = r.heightAt(p.x, p.z);
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
          if (r.distanceToRoad(p.x, p.z) < o - 0.8 || d.covered(p.x, p.z)) free = false;
        }
      const lvl = hi + 0.1;
      if (!free || hi - lo > 1.0 || lvl > r.ys[mid] - 0.2) continue;
      const c: V3[] = [P(d, i, side, off0(i), lvl), P(d, j, side, off0(j), lvl), P(d, j, side, off1(j), lvl), P(d, i, side, off1(i), lvl)];
      // The bank from the road's edge down to the plot's inner edge.
      gb.surf = SURF.GRAIN;
      gb.quadW(P(d, i, side, d.half(i) + 0.25, r.ys[i] - 0.1), P(d, j, side, d.half(j) + 0.25, r.ys[j] - 0.1), c[1], c[0], grass);
      // A stone face round the outer edge and the ends, down to the ground.
      gb.surf = SURF.DRYSTONE;
      const dn = lo - 0.35;
      const face = (p: V3, q: V3, k: number) => gb.quadW([p[0], dn, p[2]], [q[0], dn, q[2]], [q[0], lvl, q[2]], [p[0], lvl, p[2]], mul(stone, k));
      face(c[3], c[2], 1);
      face(c[2], c[1], 0.9);
      face(c[0], c[3], 0.9);
      // The grassy bund on top of the outer edge.
      gb.surf = SURF.GRAIN;
      const hb = 0.3;
      gb.quadW([c[3][0], lvl + hb, c[3][2]], [c[2][0], lvl + hb, c[2][2]], P(d, j, side, in1(j), lvl + hb), P(d, i, side, in1(i), lvl + hb), grass);
      gb.quadW(P(d, i, side, in1(i), lvl + hb), P(d, j, side, in1(j), lvl + hb), P(d, j, side, in1(j), lvl), P(d, i, side, in1(i), lvl), bund);
      const n = (rowGap: number) => Math.max(1, Math.floor((in1(mid) - in0(mid)) / rowGap));
      const row = (k: number, rows: number, w: number) => in0(k) + ((w + 0.5) / rows) * (in1(k) - in0(k));
      if (season === 'spring') {
        // Flooded: a mirror of the sky, seedlings in rows along the road, petals drifting.
        win.surf = SURF.GLASS;
        win.quadW(P(d, i, side, in0(i), lvl + 0.04), P(d, j, side, in0(j), lvl + 0.04), P(d, j, side, in1(j), lvl + 0.04), P(d, i, side, in1(i), lvl + 0.04), d.night ? mul(sky, 0.5) : mixc(sky, 0xffffff, 0.12));
        const rows = n(d.detail >= 1 ? 1.1 : 2.2);
        for (let q = 0; q < rows; q++) {
          const o0 = row(i, rows, q);
          const o1 = row(j, rows, q);
          gb.quadW(P(d, i, side, o0 - 0.06, lvl + 0.07), P(d, j, side, o1 - 0.06, lvl + 0.07), P(d, j, side, o1 + 0.06, lvl + 0.07), P(d, i, side, o0 + 0.06, lvl + 0.07), 0x4a8a2c);
        }
        if (d.b.blossom && d.detail >= 1) {
          const o = in0(mid) + 1.2;
          win.quadW(P(d, i + 1, side, o, lvl + 0.05), P(d, i + 3, side, o + 0.2, lvl + 0.05), P(d, i + 3, side, o + 0.9, lvl + 0.05), P(d, i + 1, side, o + 0.7, lvl + 0.05), d.b.blossom.color);
        }
      } else {
        const col = season === 'summer' ? [0x62b03a, 0x7acc48] : season === 'autumn' ? [0xd8b24a, 0xe8c85a] : [0x6a5a44, 0x8a7a5a];
        gb.quadW(P(d, i, side, in0(i), lvl + 0.03), P(d, j, side, in0(j), lvl + 0.03), P(d, j, side, in1(j), lvl + 0.03), P(d, i, side, in1(i), lvl + 0.03), season === 'winter' ? 0xdfe5ea : season === 'summer' ? 0x5a8a38 : 0x8a7438);
        if (season !== 'winter') {
          const top = season === 'summer' ? 0.7 : 0.9;
          const rows = n(d.detail >= 1 ? 0.9 : 1.8);
          for (let q = 0; q < rows; q++) {
            const o0 = row(i, rows, q);
            const o1 = row(j, rows, q);
            const cc = col[q % 2];
            // Two leaning sheets of rice along each row.
            gb.quadW(P(d, i, side, o0 - 0.3, lvl + 0.03), P(d, j, side, o1 - 0.3, lvl + 0.03), P(d, j, side, o1 - 0.15, lvl + top), P(d, i, side, o0 - 0.15, lvl + top), cc);
            gb.quadW(P(d, i, side, o0 + 0.3, lvl + 0.03), P(d, j, side, o1 + 0.3, lvl + 0.03), P(d, j, side, o1 + 0.15, lvl + top), P(d, i, side, o0 + 0.15, lvl + top), mul(cc, 0.9));
          }
        }
      }
    }
  }
}
