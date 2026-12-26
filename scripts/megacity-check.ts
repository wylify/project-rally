// Measures the megacity trial stages: the raised road and its joints, the
// parapets, what stands near the roads, a drive from start to finish, and the
// camera. About a minute.
//   deno run -A --unstable-sloppy-imports scripts/megacity-check.ts [quick] [ground|net|kit|hill|walls|drive|highway] [stage id]
// (A part's name runs only that part: they can run side by side, three at a time. The walls in full take minutes:
// `share=1/3`, `share=2/3` and `share=3/3` each throw a third of the cars.)

import './headless-dom.ts';
import * as THREE from 'three';
import { ChaseCamera } from '../src/camera.ts';
import { drawVehicle } from '../src/cityCars.ts';
import { Sheet, drawPart, drawScreen, drawSign, type Sink } from '../src/cityHouses.ts';
import { SIGN_CLEAR, WALK_CLEAR, type CityPart } from '../src/cityKit.ts';
import { addCityGround } from '../src/cityGround.ts';
import { SITES, drawGarden, drawOldHouse, drawSite, oldKit, pieceShape } from '../src/cityOld.ts';
import { Places, edges, gap, off as offShape, type Shape } from '../src/cityShape.ts';
import { toStreet } from '../src/cityStreets.ts';
import { TRAM } from '../src/cityHill.ts';
import { BRIDGE_CLEAR, addHill } from '../src/cityPeak.ts';
import { TRAM_L, TRAM_W, addTramway, poseAt, type TramPose } from '../src/cityTram.ts';
import { drawClosure, drawLamp, drawPole, drawSmall } from '../src/cityProps.ts';
import { HighwayDeck, wayAt } from '../src/highway.ts';
import { trafficLine } from '../src/highwayTraffic.ts';
import { glowCards } from '../src/onsenGlow.ts';
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { GB } from '../src/structures.ts';
import { TRIAL_TRACKS, biomeById, withLevels } from '../src/tracks.ts';
import { Vehicle } from '../src/vehicle.ts';

const DT = 1 / 120;
const quick = Deno.args.includes('quick');
const only = Deno.args.filter((a) => a.startsWith('trial-'));
const parts = Deno.args.filter((a) => a !== 'quick' && a !== 'all' && !a.startsWith('trial-') && !a.startsWith('share='));
const [share, shares] = (Deno.args.find((a) => a.startsWith('share=')) ?? 'share=1/1').slice(6).split('/').map(Number);
const part = (name: string) => !parts.length || parts.includes(name);
let faults = 0;
const report = (name: string, bad: number, note: string) => {
  faults += bad;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${name.padEnd(34)} ${bad ? `${bad} bad · ` : ''}${note}`);
};
const stages = TRIAL_TRACKS.filter((t) => t.route && (!only.length || only.includes(t.id))).map((t) => withLevels(t)).map((s) => new Stage(applySeason(biomeById(s.biome), s.season), s));

/** Offset of (x, z) from sample i's centre line, + toward side +1. */
const across = (st: Stage, i: number, x: number, z: number) => (x - st.xs[i]) * -st.dzs[i] + (z - st.zs[i]) * st.dxs[i];

/** A straight bit of street as a shape. */
const lane = (a: [number, number], b: [number, number], half: number): Shape => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [x, z] = [(-(b[1] - a[1]) / l) * half, ((b[0] - a[0]) / l) * half];
  return [{ x: a[0] - x, z: a[1] - z, t: 0 }, { x: a[0] + x, z: a[1] + z, t: 0 }, { x: b[0] + x, z: b[1] + z, t: 0 }, { x: b[0] - x, z: b[1] - z, t: 0 }];
};

// ---------------------------------------------------------------- surface and layers
// (An expressway of both directions is measured in a part of its own, below.)
for (const st of part('ground') ? stages.filter((s) => !(s.express instanceof HighwayDeck)) : []) {
  console.log(`\n== ${st.spec.name}: ${st.length} m of road, ${st.finishIndex - st.startIndex} m driven ==`);
  const W = st.walls!;
  let gaps = 0;
  let worst = 0;
  let layer = 0;
  // Along lines from wall to wall every quarter metre: no hole, no step.
  for (let o = -1; o <= 1.0001; o += 0.125) {
    let prev = NaN;
    for (let s = W.from; s < W.to - 1; s += 0.25) {
      const i = Math.floor(s);
      const f = s - i;
      const reach = Math.min(W.left[i], W.left[i + 1]) - 0.05;
      const x = st.xs[i] + (st.xs[i + 1] - st.xs[i]) * f - (st.dzs[i] + (st.dzs[i + 1] - st.dzs[i]) * f) * o * reach;
      const z = st.zs[i] + (st.zs[i + 1] - st.zs[i]) * f + (st.dxs[i] + (st.dxs[i + 1] - st.dxs[i]) * f) * o * reach;
      const road = st.ys[i] + (st.ys[i + 1] - st.ys[i]) * f;
      st.level = road + 0.5;
      const h = st.heightAt(x, z);
      if (!(Math.abs(h - road) < 0.8)) gaps++;
      if (Math.abs(h - prev) > worst) worst = Math.abs(h - prev);
      prev = h;
      // The road asked about is the one stood on (square corners swap a few samples round).
      const n = st.nearestIndex(x, z);
      if (n < 0 || Math.abs(n - i) > 24) layer++;
    }
  }
  report('holes in the road surface', gaps, 'height within 0.8 m of the road all the way across');
  report('steps in the road surface', worst > 0.06 ? 1 : 0, `largest rise over 0.25 m along: ${(worst * 100).toFixed(1)} cm`);
  report('wrong road level answered', layer, 'nearest sample asked at the car\'s height');

  const d = st.express;
  if (d) {
    let kink = 0;
    let grade = 0;
    for (let i = d.a - 30; i < d.b + 30; i++) {
      grade = Math.max(grade, Math.abs(st.ys[i + 1] - st.ys[i]));
      kink = Math.max(kink, Math.abs(st.ys[i + 1] - 2 * st.ys[i] + st.ys[i - 1]));
    }
    report('ramps', grade > 0.1 || kink > 0.004 ? 1 : 0, `steepest ${(grade * 100).toFixed(1)} %, sharpest bend ${(kink * 1000).toFixed(1)} mm/m²`);
    let low = Infinity;
    let high = 0;
    for (let i = d.upTo; i <= d.downFrom; i++) {
      low = Math.min(low, st.ys[i] - st.city!.ground(st.xs[i], st.zs[i]));
      high = Math.max(high, st.ys[i] - st.city!.ground(st.xs[i], st.zs[i]));
    }
    report('deck height', low < 8 || high > 12 || d.downFrom - d.upTo < 700 ? 1 : 0, `${low.toFixed(1)} to ${high.toFixed(1)} m over ${d.downFrom - d.upTo} m`);
    // Where the road passes under its own deck.
    let under = 0;
    let room = Infinity;
    let bad = 0;
    for (let i = 0; i < st.length; i++) {
      if (d.on(i)) continue;
      st.level = st.ys[i] + 0.5;
      if (Math.abs(st.heightAt(st.xs[i], st.zs[i]) - st.ys[i]) > 0.05) bad++;
      const over = d.heightAt(st.xs[i], st.zs[i], 1);
      if (Number.isNaN(over) || over - st.ys[i] < 1) continue;
      under++;
      room = Math.min(room, over - st.ys[i] - 1.4);
      if (Math.abs(st.nearestIndex(st.xs[i], st.zs[i]) - i) > 2) bad++;
    }
    report('own road under the deck', bad + (room < 5 ? 1 : 0), under ? `${under} m, headroom ${room.toFixed(1)} m` : 'does not happen here');
  }

  // -------------------------------------------------------------- slopes and widths
  {
    const c = st.city!;
    let grade = 0;
    let bend = 0;
    for (let i = 1; i + 1 < st.length; i++) {
      if (d?.on(i)) continue;
      grade = Math.max(grade, Math.abs(st.ys[i + 1] - st.ys[i]));
      bend = Math.max(bend, Math.abs(st.ys[i + 1] - 2 * st.ys[i] + st.ys[i - 1]));
    }
    report('streets\' slopes', grade > 0.1 || bend > 0.004 ? 1 : 0, `${(Math.max(...st.ys) - Math.min(...st.ys)).toFixed(1)} m from lowest to highest, steepest ${(grade * 100).toFixed(1)} %, sharpest bend ${(bend * 1000).toFixed(1)} mm/m²`);
    let lo = Infinity;
    let hi = 0;
    let step = 0;
    for (let i = 0; i < st.length; i++) {
      [lo, hi] = [Math.min(lo, st.hw[i] * 2), Math.max(hi, st.hw[i] * 2)];
      if (i) step = Math.max(step, Math.abs(st.hw[i] - st.hw[i - 1]), Math.abs(W.left[i] - W.left[i - 1]), Math.abs(W.right[i] - W.right[i - 1]));
    }
    report('widths', step > 0.25 ? 1 : 0, `road ${lo.toFixed(1)} to ${hi.toFixed(1)} m, its sides move at most ${(step * 100).toFixed(0)} cm per m`);
    // The pavement is level with the road from wall to wall; the ground under buildings is under their floor.
    let off = 0;
    let floats = 0;
    for (let i = W.from; i < W.to; i++)
      for (const s of [-1, 1]) {
        if (d?.on(i)) continue;
        const o = s * ((s < 0 ? W.left : W.right)[i] - 0.1);
        off = Math.max(off, Math.abs(c.ground(st.xs[i] - st.dzs[i] * o, st.zs[i] + st.dxs[i] * o) - st.ys[i]));
      }
    // (Walls are drawn down to 0.4 m under their foot.)
    for (const l of c.lots) for (const e of edges(l.pts)) for (let u = -1; u <= 1; u += 0.2) if (c.ground(e.x + e.nz * u * e.half, e.z - e.nx * u * e.half) < l.lo - 0.35) {
      floats++;
      if (Deno.args.includes('all')) console.log(`       lot at ${l.x.toFixed(0)},${l.z.toFixed(0)}: ${(l.lo - c.ground(e.x + e.nz * u * e.half, e.z - e.nx * u * e.half)).toFixed(2)} m short`);
    }
    report('pavement against road', off > 0.3 ? 1 : 0, `at most ${(off * 100).toFixed(0)} cm apart at the building line`);
    report('buildings off the ground', floats, `deepest foot ${Math.max(...c.lots.map((l) => l.y - l.lo)).toFixed(1)} m under its ground floor`);
  }

  // -------------------------------------------------------------- what stands near the roads
  const c = st.city!;
  let inRoad = 0;
  let inDeck = 0;
  let inStreet = 0;
  const square = (x: number, z: number, r: number): Shape => [{ x: x - r, z: z + r, t: 0 }, { x: x + r, z: z + r, t: 0 }, { x: x + r, z: z - r, t: 0 }, { x: x - r, z: z - r, t: 0 }];
  const things = [...c.lots.map((l) => ({ p: l.pts, top: l.y + l.h, pier: false })), ...c.piers.map((p) => ({ p: square(p.x, p.z, p.r * 0.85), top: p.top, pier: true })), ...c.lamps.map((l) => ({ p: square(l.x, l.z, 0.1), top: c.ground(l.x, l.z) + 5.3, pier: false })), ...c.cars.map((l) => ({ p: square(l.x, l.z, 1), top: c.ground(l.x, l.z) + 1.5, pier: false }))];
  for (const l of things) {
    for (let i = W.from; i <= W.to; i++) {
      if (Math.abs(l.p[0].x - st.xs[i]) + Math.abs(l.p[0].z - st.zs[i]) > 90) continue;
      const g = offShape(l.p, st.xs[i], st.zs[i]);
      if (!d?.on(i)) {
        if (g < Math.min(W.left[i], W.right[i]) - 0.35) {
          inRoad++;
          break;
        }
      } else if (g < st.hw[i] + 1 && !l.pier && l.top > st.ys[i] - 1.8) {
        inDeck++;
        break;
      }
    }
  }
  if (d) for (const p of c.piers) if (d.at(p.x, p.z) && Math.abs(d.hit.perp) < st.hw[d.hit.i] + 1 && p.top > d.hit.y - 0.95) inDeck++;
  for (const p of c.piers) if (c.streets.some((s) => toStreet(s, p.x, p.z).d < s.half + p.r * 0.85)) inStreet++;
  for (const l of c.lots) if (c.streets.some((s) => s.pts.some((_, k) => k > 0 && s.at[k] - s.at[k - 1] > 1 && gap(l.pts, lane(s.pts[k - 1], s.pts[k], s.half)) < -0.05))) inStreet++;
  report('things on the driven road', inRoad, `${c.lots.length} boxes, ${c.piers.length} piers, ${c.lamps.length} lamps, ${c.cars.length} cars`);
  report('things in the deck', inDeck, 'nothing reaches up into it or its parapets');
  report('pillars or boxes in side streets', inStreet, `${c.streets.length} streets`);
  const at = [...new Set(c.piers.map((p) => p.i))].sort((p, q) => p - q);
  let span = 0;
  for (let k = 1; k < at.length; k++) span = Math.max(span, at[k] - at[k - 1]);
  if (at.length) report('longest span between piers', span > 48 ? 1 : 0, `${span} m`);
}

// ---------------------------------------------------------------- the street network
for (const st of part('net') ? stages : []) {
  const c = st.city!;
  const kit = c.kit!;
  const W = st.walls!;
  console.log(`\n== ${st.spec.name}: streets and lots ==`);
  let first = '';
  const at = (x: number, z: number) => `${x.toFixed(0)},${z.toFixed(0)}`;
  // How far from a grid: the angles the side streets leave at, and the road's own corners.
  const skew = c.streets.flatMap((s) => s.mouths.map((m) => {
    const d = Math.abs(((s.pts[1][0] - s.pts[0][0]) * st.dxs[m.i] + (s.pts[1][1] - s.pts[0][1]) * st.dzs[m.i]) / (s.at[1] || 1));
    return (Math.asin(Math.min(1, d)) * 180) / Math.PI;
  })).sort((a, b) => a - b);
  console.log(`     ${c.streets.length} side streets, ${skew.length} mouths, off square by ${skew[skew.length >> 1]?.toFixed(0)}° (middle), ${skew[skew.length - 1]?.toFixed(0)}° (most); ${c.lots.length} lots, ${c.squares.length} squares`);

  // Buildings, landmarks: none in another, in a side street or on the road.
  const all = new Places<string>();
  let clash = 0;
  const put = (p: Shape, n: string) => {
    for (const e of all.hits(p, 0.05)) clash++, (first ||= `${n} and ${e.v} at ${at(p[0].x, p[0].z)}`);
    all.add(p, n);
  };
  for (const p of kit.parts) put(p.yard ?? p.pts, p.kind);
  for (const s of c.sites) for (const p of SITES[s.kind]?.(s) ?? []) if (!['tree', 'path', 'lantern', 'dobei'].includes(p.what)) put(pieceShape(s, p), p.what);
  report('buildings in each other', clash, first || `${kit.parts.length} buildings`);
  first = '';
  let inStreet = 0;
  for (const s of c.streets) for (let k = 1; k < s.pts.length; k++) for (const e of all.hits(lane(s.pts[k - 1], s.pts[k], s.half + 0.5), 0.05)) inStreet++, (first ||= `${e.v} at ${at(e.p[0].x, e.p[0].z)}`);
  report('buildings in side streets', inStreet, first || 'none, nor within half a metre of one');
  first = '';
  let onRoad = 0;
  for (let i = W.from; i < W.to; i += 1) {
    if (st.express?.on(i)) continue;
    for (const s of [-1, 1])
      for (const f of [0, 0.5, 1]) {
        const o = s * ((s < 0 ? W.left : W.right)[i] - 0.12) * f;
        const [x, z] = [st.xs[i] - st.dzs[i] * o, st.zs[i] + st.dxs[i] * o];
        for (const e of all.at(x, z)) if (offShape(e.p, x, z) < 0) onRoad++, (first ||= `${e.v} at sample ${i}`);
      }
  }
  report('buildings on the driven road', onRoad, first || 'none between the walls');

  // Along the walls: a front, or something solid drawn in the gap.
  first = '';
  let open = 0;
  let most = 0;
  for (let i = W.from; i <= W.to; i++) {
    if (st.express?.on(i)) continue;
    for (const s of [-1, 1] as const) {
      if (c.barriers.some((b) => b.side === s && i >= b.a && i <= b.b)) continue;
      const [ox, oz] = [-st.dzs[i] * s, st.dxs[i] * s];
      const w = (s < 0 ? W.left : W.right)[i];
      // (Along a tram strip a railing stands on the wall line; measured in the hill part.)
      if (c.front && c.front[s < 0 ? 0 : 1][i] - w > 0.2) continue;
      // (An old house stands on a stone step that reaches out to the wall line.)
      let d = Infinity;
      for (const { p } of all.at(st.xs[i] + ox * w, st.zs[i] + oz * w)) d = Math.min(d, Math.abs(offShape(p, st.xs[i] + ox * w, st.zs[i] + oz * w)));
      most = Math.max(most, d < 9 ? d : 0);
      if (d > 0.25) open++, (first ||= `side ${s} at sample ${i}: ${d.toFixed(2)} m`);
    }
  }
  report('walls with nothing drawn on them', open, first || `the car stops at most ${(most * 100).toFixed(0)} cm from what is drawn`);

  // The ground as drawn: looked down on every 0.4 m wherever the road can see it.
  const root = new THREE.Group();
  addCityGround(root, st, false);
  const cell = 0.4;
  const tri = new Map<number, number>();
  const key = (i: number, j: number) => (i + 30000) * 60000 + j + 30000;
  let count = 0;
  for (const m of root.children as THREE.Mesh[]) {
    if (!m.name.startsWith('city')) continue;
    const pos = m.geometry.attributes.position.array;
    const idx = m.geometry.index!.array;
    count += idx.length / 3;
    const bit = m.name === 'city tarmac' ? 2 : m.name === 'city walk' ? 4 : m.name === 'city kerbs' ? 8 : 1;
    for (let k = 0; k < idx.length; k += 3) {
      const [a, b, e] = [idx[k] * 3, idx[k + 1] * 3, idx[k + 2] * 3];
      const [ax, az, bx, bz, cx, cz] = [pos[a], pos[a + 2], pos[b], pos[b + 2], pos[e], pos[e + 2]];
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-6) continue;
      for (let i = Math.ceil(Math.min(ax, bx, cx) / cell); i <= Math.max(ax, bx, cx) / cell; i++)
        for (let j = Math.ceil(Math.min(az, bz, cz) / cell); j <= Math.max(az, bz, cz) / cell; j++) {
          const [x, z] = [i * cell, j * cell];
          const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
          const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
          if (u < -0.01 || v < -0.01 || u + v > 1.01) continue;
          tri.set(key(i, j), (tri.get(key(i, j)) ?? 0) | bit);
        }
    }
  }
  first = '';
  let bare = 0;
  let looked = 0;
  for (let i = W.from; i < W.to; i += 1) {
    if (st.express && i > st.express.a - 30 && i < st.express.b + 30) continue;
    for (let o = -45; o <= 45; o += 0.4) {
      if (Math.abs(o) < st.hw[i] + 0.05) continue;
      const [x, z] = [st.xs[i] - st.dzs[i] * o, st.zs[i] + st.dxs[i] * o];
      const [gx, gz] = [Math.round(x / cell) * cell, Math.round(z / cell) * cell];
      if (!c.shown!(x, z) || !c.shown!(gx, gz) || all.at(x, z).some((e) => offShape(e.p, x, z) < 0.3)) continue;
      const n = c.sampleAt(x, z);
      if (Math.hypot(st.xs[n] - x, st.zs[n] - z) < st.hw[n] + 0.4) continue;
      looked++;
      if (tri.has(key(Math.round(x / cell), Math.round(z / cell)))) continue;
      bare++;
      first ||= `at ${at(x, z)}, sample ${i}`;
    }
  }
  report('bare ground beside the road', bare, first || `${looked} spots looked at out to 45 m, ${Math.round(count / 1000)}k triangles of ground`);
  // At each mouth the tarmac runs from the road's edge into the street without a break.
  first = '';
  let broken = 0;
  let mouths = 0;
  for (const s of c.streets)
    for (const m of s.mouths) {
      if (s.district === 'old') continue;
      mouths++;
      for (const o of [-0.8, 0, 0.8])
        for (let d = 0; d < m.d + 1.5; d += 0.4) {
          const L = m.way > 0 ? d : s.at[s.at.length - 1] - d;
          let k = 1;
          while (k < s.pts.length - 1 && s.at[k] < L) k++;
          const l = s.at[k] - s.at[k - 1];
          const [dx, dz] = [(s.pts[k][0] - s.pts[k - 1][0]) / l, (s.pts[k][1] - s.pts[k - 1][1]) / l];
          const [x, z] = [s.pts[k - 1][0] + dx * (L - s.at[k - 1]) - dz * o * s.half, s.pts[k - 1][1] + dz * (L - s.at[k - 1]) + dx * o * s.half];
          let near = 1e9;
          for (let i = Math.max(0, m.i - 60); i < Math.min(st.length, m.i + 60); i++) near = Math.min(near, Math.hypot(st.xs[i] - x, st.zs[i] - z) - st.hw[i]);
          if (near < 0.3 || s.stairs.some(([a, b]) => L > a - 0.3 && L < b + 0.3)) continue;
          const i = Math.round(x / cell);
          const j = Math.round(z / cell);
          if (![[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]].some(([a, b]) => (tri.get(key(i + a, j + b)) ?? 0) & 2)) broken++, (first ||= `at ${at(x, z)}, sample ${m.i}`);
        }
    }
  report('street mouths broken off', broken, first || `${mouths} mouths`);
}

// ---------------------------------------------------------------- the city kit
for (const st of part('kit') ? stages : []) {
  const c = st.city!;
  const kit = c.kit!;
  const W = st.walls!;
  const d = st.express;
  console.log(`\n== ${st.spec.name}: the ${kit.city} kit ==`);
  // Road samples by place.
  const cells = new Map<string, number[]>();
  for (let i = 0; i < st.length; i++) {
    const k = `${Math.floor(st.xs[i] / 12)},${Math.floor(st.zs[i] / 12)}`;
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(i);
  }
  /** Nearest sample of the street (or of the deck), and the distance. */
  const road = (x: number, z: number, deck: boolean, n = 1): [number, number] => {
    let [best, at] = [1e9, -1];
    for (let a = -n; a <= n; a++)
      for (let b = -n; b <= n; b++)
        for (const i of cells.get(`${Math.floor(x / 12) + a},${Math.floor(z / 12) + b}`) ?? []) {
          if (!!d?.on(i) !== deck) continue;
          const q = Math.hypot(st.xs[i] - x, st.zs[i] - z);
          if (q < best) [best, at] = [q, i];
        }
    return [at, best];
  };

  /** The wall on whichever side (x, z) lies. */
  const wallTo = (i: number, x: number, z: number) => (across(st, i, x, z) < 0 ? W.left : W.right)[i];

  // As drawn: every corner of every triangle, against the space the car and the deck need.
  const bad: Record<string, number> = {};
  const first: Record<string, string> = {};
  const say = (what: string, where: string) => {
    bad[what] = (bad[what] ?? 0) + 1;
    first[what] ??= where;
    if (Deno.args.includes('all')) console.log(`       ${what}: ${where}`);
  };
  let tris = 0;
  let lowest = Infinity;
  const test = (what: string, draw: (k: Sink, win: GB) => void, reach = 0.1, topMax = Infinity) => {
    const k: Sink = { city: kit.city, walls: new Sheet(), art: new Sheet(), gb: new GB(), ground: c.ground, wet: 1, neon: kit.city === 'tokyo' };
    const win = new GB();
    draw(k, win);
    glowCards.length = 0;
    tris += (k.walls.idx.length + k.art.idx.length) / 3 + (k.gb.pos.length + win.pos.length) / 9;
    for (const pos of [k.walls.pos, k.art.pos, k.gb.pos, win.pos])
      for (let v = 0; v < pos.length; v += 3) {
        const [x, y, z] = [pos[v], pos[v + 1], pos[v + 2]];
        if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) say('not a number', what);
        if (y > topMax + 0.02) say('over the height a lot allows', `${what} at ${x.toFixed(0)},${z.toFixed(0)}`);
        const [i, q] = road(x, z, false);
        const w = i < 0 ? 0 : wallTo(i, x, z);
        if (i >= 0 && q < w - reach) {
          const up = y - Math.max(c.ground(x, z), st.ys[i]);
          // (Kerb-high parts of a step or foot may cross the line; nothing the car could meet.)
          if (up > 0.12) {
            const over = q < st.hw[i] ? SIGN_CLEAR - 0.05 : WALK_CLEAR - 0.05;
            if (q < st.hw[i]) lowest = Math.min(lowest, up);
            if (up < over) say(q < st.hw[i] ? 'over the road, too low' : 'over the pavement, too low', `${what} at sample ${i}, ${(w - q).toFixed(2)} m in, ${up.toFixed(1)} m up`);
          }
        }
        if (!d) continue;
        const [j, e] = road(x, z, true);
        // (Rails meet the foot of a ramp's parapet.)
        if (j >= 0 && e < W.left[j] + (what === 'closure' ? -0.15 : 0.25) && y > st.ys[j] - 1.45 && y < st.ys[j] + 5.2) say('in the deck\'s space', `${what} at sample ${j}, ${(W.left[j] - e).toFixed(1)} m in, ${(y - st.ys[j]).toFixed(1)} m over it`);
      }
  };
  const old = (k: Sink, win: GB) => oldKit(k.gb, win, st, st.biome, true);
  for (const p of kit.parts) {
    const n = c.sampleAt(p.x, p.z);
    // (A front stands on a chord of the wall's curve; the wall was moved to it.)
    test(p.kind, (k, win) => (p.kind === 'old' ? drawOldHouse(old(k, win), p, n) : p.kind === 'garden' ? drawGarden(old(k, win), p, n) : drawPart(k, p)), 0.2, p.low ? p.y + 4.2 : Infinity);
  }
  for (const s of c.sites) if (s.kind !== 'view') test(s.kind, (k, win) => drawSite(old(k, win), s), 0.2);
  for (const s of kit.signs) test('sign', (k) => drawSign(k, s, s.over ? st.ys[s.i] : null));
  for (const s of kit.evening.signs) test('evening sign', (k) => drawSign(k, s, null));
  for (const s of kit.evening.screens) test('screen', (k) => drawScreen(k, s));
  for (const o of kit.closures) test('closure', (k) => drawClosure(k, st, o), 0.2);
  for (const v of kit.vehicles) test(v.model, (k, win) => drawVehicle(k.gb, win, true, kit.city, v));
  for (const l of kit.lamps) test('lamp', (k, win) => drawLamp(k, win, l, true, c.ground));
  kit.poles.forEach((_, i) => test('pole', (k) => drawPole(k, kit, i), 0.45));
  for (const what of ['not a number', 'over the height a lot allows', 'over the road, too low', 'over the pavement, too low', "in the deck's space"]) report(what, bad[what] ?? 0, first[what] ? `first: ${first[what]}` : what.startsWith('over the road') ? `lowest thing over the road ${lowest.toFixed(1)} m up` : 'none');
  console.log(`     drawn: ${Math.round(tris / 1000)}k triangles in the whole city`);

  // Nothing inside anything else.
  type Box = { x: number; z: number; ax: number; az: number; l: number; w: number; y0: number; y1: number; n: string };
  const clash = (a: Box, b: Box) => {
    if (a.y0 > b.y1 || b.y0 > a.y1) return false;
    for (const [ux, uz] of [[a.ax, a.az], [-a.az, a.ax], [b.ax, b.az], [-b.az, b.ax]]) {
      const r = (o: Box) => o.l * Math.abs(o.ax * ux + o.az * uz) + o.w * Math.abs(-o.az * ux + o.ax * uz);
      if (Math.abs((a.x - b.x) * ux + (a.z - b.z) * uz) >= r(a) + r(b) - 0.02) return false;
    }
    return true;
  };
  const cars: Box[] = kit.vehicles.map((v) => ({ x: v.x, z: v.z, ax: Math.sin(v.rot), az: Math.cos(v.rot), l: v.model === 'minibus' ? 3.2 : 2.3, w: 0.95, y0: v.y, y1: v.y + 2, n: v.model }));
  const signs: Box[] = [...kit.signs, ...kit.evening.signs].map((s) => ({ x: s.x, z: s.z, ax: s.nx, az: s.nz, l: (s.out[1] - s.out[0]) / 2, w: 0.13, y0: s.y0, y1: s.y1, n: 'sign' }));
  signs.push(...kit.evening.screens.map((s): Box => ({ x: s.x + s.nx * 0.2, z: s.z + s.nz * 0.2, ax: s.nx, az: s.nz, l: 0.18, w: s.half + 0.15, y0: s.y0 - 0.15, y1: s.y1 + 0.15, n: 'screen' })));
  const lampHeads: Box[] = kit.lamps.map((l) => ({ x: l.x + (l.dx * l.arm) / 2, z: l.z + (l.dz * l.arm) / 2, ax: l.dx, az: l.dz, l: l.arm / 2 + 0.3, w: 0.35, y0: l.y + l.h - 0.2, y1: l.y + l.h + 0.1, n: 'lamp' }));
  const piers: Box[] = c.piers.map((p) => ({ x: p.x, z: p.z, ax: st.dxs[p.i], az: st.dzs[p.i], l: p.r * 0.85, w: p.r * 0.85, y0: c.ground(p.x, p.z), y1: p.top, n: 'pier' }));
  const posts: Box[] = [...kit.lamps.filter((l) => !l.wall), ...kit.poles].map((p) => ({ x: p.x, z: p.z, ax: 1, az: 0, l: 0.08, w: 0.08, y0: p.y, y1: p.y + p.h, n: 'post' }));
  let inside = 0;
  let which = '';
  const placed = new Places<CityPart>();
  for (const p of kit.parts) placed.add(p.pts, p);
  /** Things as boxes against the buildings' own shapes. */
  const againstHouses = (a: Box[]) => {
    for (const p of a) {
      const at = (u: number, o: number) => ({ x: p.x + p.ax * u - p.az * o, z: p.z + p.az * u + p.ax * o, t: 0 });
      const ring: Shape = [at(p.l, p.w), at(p.l, -p.w), at(-p.l, -p.w), at(-p.l, p.w)];
      const s = ring.reduce((k, q, i) => k + q.x * ring[(i + 1) % 4].z - ring[(i + 1) % 4].x * q.z, 0) > 0 ? ring.reverse() : ring;
      for (const { v } of placed.hits(s, 0.03)) if (!((p.n === 'tree' || p.n === 'post') && v.kind === 'garden') && p.y0 < v.y + v.h && p.y1 > v.lo) inside++, (which ||= `${p.n} and ${v.kind} at ${p.x.toFixed(0)},${p.z.toFixed(0)}`);
    }
  };
  const against = (a: Box[], b: Box[]) => {
    a.forEach((p, i) =>
      b.forEach((q, j) => {
        if (a === b && j <= i) return;
        if (Math.abs(p.x - q.x) + Math.abs(p.z - q.z) > p.l + p.w + q.l + q.w || !clash(p, q)) return;
        inside++;
        which ||= `${p.n} and ${q.n} at ${p.x.toFixed(0)},${p.z.toFixed(0)}`;
      }),
    );
  };
  const trees: Box[] = kit.trees.map((t) => ({ x: t.x, z: t.z, ax: 1, az: 0, l: 1.2, w: 1.2, y0: t.y, y1: t.y + 6, n: 'tree' }));
  againstHouses(trees);
  against(trees, cars);
  against(trees, signs);
  for (const t of kit.trees) {
    const [i, q] = road(t.x, t.z, false);
    const [j, e] = road(t.x, t.z, true);
    if ((i >= 0 && q < wallTo(i, t.x, t.z) + 0.6) || (j >= 0 && e < W.left[j] + 1)) inside++, (which ||= `tree by the road at ${t.x.toFixed(0)},${t.z.toFixed(0)}`);
  }
  for (const o of [cars, signs, piers, posts]) againstHouses(o);
  against(cars, cars);
  against(cars, piers);
  against(cars, posts);
  against(signs, signs);
  against(signs, piers);
  against(signs, posts);
  against(signs, lampHeads);
  report('things inside each other', inside, which || `${kit.parts.length} buildings, ${cars.length} vehicles, ${signs.length} signs, ${posts.length} posts, ${trees.length} trees`);

  // Small things on the pavement: off the road, off the walls.
  let loose = 0;
  for (const t of kit.small) {
    if (d && d instanceof HighwayDeck) continue; // (cones on the deck)
    // (Beyond a tram strip the pavement is further off.)
    const [i, q] = road(t.x, t.z, false, c.front ? 2 : 1);
    if (i < 0 || q < st.hw[i] + 0.3 || q > (c.front?.[across(st, i, t.x, t.z) < 0 ? 0 : 1][i] ?? wallTo(i, t.x, t.z))) {
      loose++;
      if (Deno.args.includes('all')) console.log(`       ${t.kind} at sample ${i}, ${(q - st.hw[i]).toFixed(2)} m from the road, wall at ${((c.front?.[1][i] ?? wallTo(i, t.x, t.z)) - st.hw[i]).toFixed(2)}`);
    }
  }
  report('small things off the pavement', loose, `${kit.small.length} of them`);
  report('open side streets', kit.closures.length === c.barriers.length ? 0 : 1, `${kit.closures.filter((o) => o.at === 'mouth').length} mouths closed, ${kit.closures.filter((o) => o.at !== 'mouth').length} gaps railed`);
}

// ---------------------------------------------------------------- a city on a mountain: trams, bridges, lookouts, forest
for (const st of part('hill') ? stages.filter((s) => s.city?.hill) : []) {
  const c = st.city!;
  const kit = c.kit!;
  const W = st.walls!;
  const T = c.trams;
  const hill = c.hill!;
  console.log(`\n== ${st.spec.name}: trams, bridges, lookouts ==`);
  let grade = 0;
  for (let i = 6; i < st.length - 6; i++) grade = Math.max(grade, Math.abs(st.ys[i + 5] - st.ys[i - 5]) / 10);
  const climb = Math.max(...st.ys) - st.ys[st.startIndex];
  report('climb', grade > 0.11 || climb < 90 || climb > 140 ? 1 : 0, `${climb.toFixed(0)} m, steepest ${(grade * 100).toFixed(1)} %`);
  if (!T) report('trams', 1, 'no two side streets fit');
  else {
    // Ten minutes, every tenth of a second: the body's outline against everything solid.
    const poseOf = (): TramPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, v: 0, s: 0 });
    const outline = (o: TramPose, more = 0): Shape => {
      const [dx, dz] = [Math.sin(o.yaw), Math.cos(o.yaw)];
      const [l, w] = [TRAM_L / 2 + more, TRAM_W / 2 + more];
      return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => ({ x: o.x + dz * a * w + dx * b * l, z: o.z - dx * a * w + dz * b * l, t: 0 }));
    };
    const parts2 = new Places<CityPart>();
    for (const p of kit.parts) parts2.add(p.pts, p);
    const posts: [string, number, number, number][] = [
      ...kit.lamps.filter((l) => !l.wall).map((l): [string, number, number, number] => ['lamp', l.x, l.z, 0.15]),
      ...kit.poles.map((l): [string, number, number, number] => ['pole', l.x, l.z, 0.2]),
      ...kit.trees.map((l): [string, number, number, number] => ['tree', l.x, l.z, 0.3]),
      ...kit.small.map((l): [string, number, number, number] => ['small', l.x, l.z, 0.4]),
      ...st.props.filter((p) => p.kind === 'spectator').map((l): [string, number, number, number] => ['person', l.x, l.z, 0.3]),
      ...kit.vehicles.flatMap((v) => [-1.6, 0, 1.6].map((u): [string, number, number, number] => ['vehicle', v.x + Math.sin(v.rot) * u, v.z + Math.cos(v.rot) * u, 0.9])),
    ];
    const near = T.paths.map((p) => posts.filter(([, x, z]) => p.x.some((_, k) => Math.abs(p.x[k] - x) < 9 && Math.abs(p.z[k] - z) < 9)));
    const hits: Record<string, number> = {};
    let where = '';
    const hit = (what: string, o: TramPose) => ((hits[what] = (hits[what] ?? 0) + 1), (where ||= `${what} at ${o.x.toFixed(0)},${o.z.toFixed(0)}, sample ${st.nearestIndex(o.x, o.z)}`));
    let [room, wall, side, most, apart, fast] = [Infinity, Infinity, Infinity, 0, Infinity, 0];
    let stood = 0;
    let wallAt = '';
    for (let t = 0; t < 600; t += 0.1) {
      const all = T.paths.map((p, q) => Array.from({ length: 30 }, (_, k) => poseAt(p, t + q * T.shift, k, poseOf())).filter((o) => !!o) as TramPose[]);
      most = Math.max(most, all[0].length + all[1].length);
      // (Every place on a path is passed by each tram: a look every half second is enough for what stands still.)
      if (Math.round(t * 10) % 5 === 0)
        all.forEach((list, k) => {
          for (const o of list) {
            const s = outline(o);
            fast = Math.max(fast, o.v);
            if (o.v < 0.01) stood++;
            for (const { p, v } of parts2.near(s, 1)) {
              if (v.kind === 'woods' && v.h < 0.1) continue;
              const g = gap(p, s);
              room = Math.min(room, g);
              if (g < 0.1) hit('house', o);
            }
            for (const [what, x, z, r] of near[k]) if (offShape(s, x, z) < r) hit(what, o);
            // The driven road and its railing.
            const i = st.nearestIndex(o.x, o.z);
            if (i >= 0) for (const q of s) for (let j = i - 6; j <= i + 6; j++) {
              const e = Math.abs((q.x - st.xs[j]) * st.dxs[j] + (q.z - st.zs[j]) * st.dzs[j]) < 1 ? across(st, j, q.x, q.z) - W.right[j] : Infinity;
              if (e < wall) [wall, wallAt] = [e, `path ${k}, sample ${j}`];
            }
            for (const z of kit.closures) if (offShape(s, z.x, z.z) < 0.4) hit('barrier', o);
            // The island: stops and wire poles stand 4.05 to 5.75 m out from the road, between the two mouths.
            for (const q of s) for (let j = i - 5; j <= i + 5; j++) if (j > T.a + 13 && j < T.b - 13 && Math.abs((q.x - st.xs[j]) * st.dxs[j] + (q.z - st.zs[j]) * st.dzs[j]) < 0.6) {
              const e = across(st, j, q.x, q.z) - st.hw[j];
              side = Math.min(side, k ? e - TRAM.island[1] : TRAM.island[0] - e);
              if (k) side = Math.min(side, TRAM.fence - e);
            }
          }
        });
      const every = all.flat();
      for (let a = 0; a < every.length; a++) for (let b = a + 1; b < every.length; b++) if (Math.hypot(every[a].x - every[b].x, every[a].z - every[b].z) < 14) {
        const g = gap(outline(every[a]), outline(every[b]));
        apart = Math.min(apart, g);
        if (g < 0.2) hit('another tram', every[a]);
      }
    }
    const n = Object.values(hits).reduce((a, b) => a + b, 0);
    report('trams through things', n, (where && JSON.stringify(hits) + ' ' + where) || `ten minutes, at most ${most} on the line, ${(fast * 3.6).toFixed(0)} km/h, ${room === Infinity ? 'no house within a metre' : `${room.toFixed(2)} m from the nearest house`}, ${apart.toFixed(2)} m from each other`);
    report('trams and the driven road', wall < 0.4 ? 1 : 0, `never nearer than ${wall.toFixed(2)} m to the railing (${wallAt})`);
    report('trams, island and far railing', side < 0.1 ? 1 : 0, `at least ${side.toFixed(2)} m between`);
    report('trams stop', stood ? 0 : 1, `stops at samples ${T.stops.join(', ')}; the line runs from ${T.a} to ${T.b}`);
    report('the avenue has its trams', T.b - T.a < 600 ? 1 : 0, `${T.b - T.a} m of ${hill.wish.avenue}`);
  }
  // What is drawn for them and the hill, against the road's own space.
  const root = new THREE.Group();
  addTramway(root, st, true);
  const strip = root.children.length;
  addHill(root, st, 1);
  glowCards.length = 0;
  let inWay = 0;
  let low = Infinity;
  let at = '';
  root.children.forEach((m, k) => {
    const g = (m as THREE.Mesh).geometry;
    const p = g.attributes.position.array;
    for (let v = 0; v < p.length; v += 3) {
      const [x, y, z] = [p[v], p[v + 1], p[v + 2]];
      const i = st.nearestIndex(x, z);
      if (i < 0 || st.distanceToRoad(x, z) > 12 || y < st.ys[i] + 0.12) continue;
      const e = across(st, i, x, z);
      if (e > W.right[i] - 0.05 || e < -W.left[i] + 0.05) continue;
      if (Math.abs(e) < st.hw[i]) low = Math.min(low, y - st.ys[i]);
      if (y < st.ys[i] + BRIDGE_CLEAR - 0.1) inWay++, (at ||= `${k < strip ? 'tramway' : 'hill'} at sample ${i}, ${(W.right[i] - e).toFixed(2)} m in, ${(y - st.ys[i]).toFixed(1)} m up`);
    }
  });
  const D = c.dress!;
  report('strip and bridges over the road', inWay, at || `${D.bridges.length} footbridges, lowest thing ${low.toFixed(1)} m up`);
  let bare = 0;
  for (let i = W.from; i <= W.to; i++) if (c.front![1][i] - W.right[i] > 0.2 && (i < hill.wish.tram[0] || i > hill.wish.tram[1])) bare++;
  report('railing along the strip', bare, 'drawn wherever the wall stands before the fronts');
  // Trees and people.
  const solid = new Places<CityPart>();
  for (const p of kit.parts) if (p.kind !== 'woods') solid.add(p.pts, p);
  let wrong = 0;
  for (const t of D.trees) {
    const i = st.nearestIndex(t.x, t.z);
    if (i >= 0 && st.distanceToRoad(t.x, t.z) < (across(st, i, t.x, t.z) < 0 ? W.left : W.right)[i] + 0.4 * t.s) wrong++, (at ||= `tree at ${t.x.toFixed(0)},${t.z.toFixed(0)}`);
    if (solid.at(t.x, t.z).some((e) => offShape(e.p, t.x, t.z) < 0.5) || c.streets.some((s) => Math.abs(s.pts[0][0] - t.x) + Math.abs(s.pts[0][1] - t.z) < 260 && toStreet(s, t.x, t.z).d < s.half)) wrong++, (at ||= `tree in a house or street at ${t.x.toFixed(0)},${t.z.toFixed(0)}`);
  }
  for (const t of D.people) {
    const i = st.nearestIndex(t.x, t.z);
    if (i >= 0 && st.distanceToRoad(t.x, t.z) < (across(st, i, t.x, t.z) < 0 ? W.left : W.right)[i] + 0.25) wrong++, (at ||= `person at ${t.x.toFixed(0)},${t.z.toFixed(0)}`);
  }
  report('trees and people', wrong, wrong ? at : `${D.trees.length} trees and bushes, ${D.people.length} people`);
  // Lookouts: does one look out? Rays from 2.4 m over the road, down onto the harbor or the city.
  const tops = new Places<number>();
  for (const p of kit.parts) tops.add(p.pts, p.y + p.h);
  for (const t of [...D.trees, ...kit.forest]) if (t.s > 0.4) tops.add([[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => ({ x: t.x + a * 2 * t.s, z: t.z + b * 2 * t.s, t: 0 })), c.ground(t.x, t.z) + 8 * t.s);
  /** How far one sees from there before something as high as the line of sight. */
  const sees = (x: number, y: number, z: number, dx: number, dz: number, fall: number): number => {
    for (let o = 6; o < 900; o += 3) {
      const [px, py, pz] = [x + dx * o, y - fall * o, z + dz * o];
      if (hill.out(px, pz) > 20 && py <= hill.sea + 4) return Infinity;
      if (st.heightAt(px, pz) > py + 0.2 || tops.at(px, pz).some((e) => e.v > py && offShape(e.p, px, pz) < 0)) return o;
    }
    return Infinity;
  };
  const shares2: number[] = [];
  for (const s of c.sites) {
    if (s.kind !== 'view' || st.ys[s.i] - hill.y < 80) continue;
    let far = 0;
    for (let a = -4; a <= 4; a++) {
      const h = Math.atan2(-s.fx, -s.fz) + a * 0.11;
      if (sees(st.xs[s.i], st.ys[s.i] + 2.4, st.zs[s.i], Math.sin(h), Math.cos(h), 0.09) > 110) far++;
    }
    shares2.push(far / 9);
  }
  report('lookouts on the high road', shares2.filter((v) => v < 0.5).length, `${shares2.length} of them; open ${shares2.map((v) => Math.round(v * 100)).join(', ')} %`);
  const e = st.length - 12;
  let water = 0;
  for (let a = -10; a <= 10; a++) {
    const h = Math.atan2(st.dxs[e], st.dzs[e]) + a * 0.03;
    for (let f = 0.1; f < 0.3; f += 0.01) if (sees(st.xs[e], st.ys[e] + 2.4, st.zs[e], Math.sin(h), Math.cos(h), f) === Infinity) {
      water++;
      break;
    }
  }
  report('harbor from the road\'s end', water < 11 ? 1 : 0, `water in ${water} of 21 directions ahead`);
}

// ---------------------------------------------------------------- escapes
type Look = { minGap: number; out: string | null; peak: number };
const f = new THREE.Vector3();
/** Watches a car on its road: still between the walls, and still on its level? */
/** Within an awning's reach (the longest thing on a front, drawn 1.0 m out) and 5 cm of a house front along the road, below its top. */
function byFront(st: Stage, x: number, y: number, z: number): boolean {
  return st.city!.kit!.parts.some((p) => !p.low && !['terrace', 'woods', 'garden'].includes(p.kind) && y < p.y + p.h && Math.abs(x - p.x) + Math.abs(z - p.z) < 60 && p.faces.some((f) => {
    if (f.role === 'blind') return false;
    const out = (x - f.x) * f.nx + (z - f.z) * f.nz;
    return out > -0.5 && out < 1.05 && Math.abs((x - f.x) * f.nz - (z - f.z) * f.nx) < f.half + 0.1;
  }));
}

function watch(st: Stage, car: Vehicle, i: number, look: Look): number {
  const W = st.walls!;
  i = W.track(i, car.p.x, car.p.z);
  const q = across(st, i, car.p.x, car.p.z);
  const gap = Math.min(W.left[i] + q, W.right[i] - q);
  look.minGap = Math.min(look.minGap, gap);
  look.peak = Math.max(look.peak, car.p.y - st.ys[i]);
  if (!Number.isFinite(car.p.x + car.p.y)) look.out ??= 'not a number';
  else if (gap < 0) look.out ??= `outside by ${(-gap).toFixed(2)} m at sample ${i}`;
  else if (car.p.y < st.ys[i] - 1.2) look.out ??= `fell through at sample ${i}`;
  else if (i <= W.from - 2 || i >= W.to + 2) look.out ??= `past the end at ${i}`;
  return i;
}
if (part('walls')) {
  let runs = 0;
  let escaped = 0;
  let tight = Infinity;
  let peak = 0;
  let met = 0;
  let loose = 0;
  let tried = 0;
  const t0 = performance.now();
  const first: string[] = [];
  for (const st of stages) {
    const d = st.express;
    const W = st.walls!;
    const spots: number[] = [];
    if (d) for (let i = Math.max(20, d.a - 40); i < Math.min(st.length - 20, d.b + 45); i += quick ? 97 : 5) spots.push(i);
    // Every opening of an expressway again, close by: crossings, hairpins, loops, exits closed off.
    if (d instanceof HighwayDeck) {
      const L = d.laid;
      const near = (m: number) => L.openMiddle.some(([a, b]) => m > a - 6 && m < b + 6) || L.openSide.some((o) => m > o.a - 6 && m < o.b + 6);
      for (let k = 20; k < L.marks.length - 20; k += quick ? 23 : 3) if (L.ramp[k] || near(L.marks[k])) spots.push(d.first + k);
    }
    for (let i = 20; i < st.length - 20; i += quick ? 211 : 11) if (!d?.on(i)) spots.push(i);
    let k = 0;
    for (const i of spots)
      for (const kmh of [60, 130, 200, 230, 260])
        for (const turn of [8, 25, 50, 75, 90]) {
          // Every way of coming at it in turn: nose first, sideways, tail first; on the ground, off a jump.
          k++;
          if (Math.floor(k / 25) % shares !== share - 1) continue;
          const side = k % 2 ? 1 : -1;
          const spin = [0, 90, 180, 35, -90][k % 5];
          const lift = [0, 0, 1.5, 3, 0, 6, 0][k % 7];
          const car = new Vehicle();
          car.reset(st, i);
          const road = Math.atan2(st.dxs[i], st.dzs[i]);
          // (Toward side +1 the heading falls: see sideOf.)
          const way = road - (side * turn * Math.PI) / 180;
          const off = side * ((side < 0 ? W.left : W.right)[i] - 2.4) * ((k % 3) / 2);
          car.p.x += -st.dzs[i] * off;
          car.p.z += st.dxs[i] * off;
          car.p.y += lift - st.bank[i] * off;
          car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), way + (spin * Math.PI) / 180);
          if (k % 11 === 0) car.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.2));
          car.v.set(Math.sin(way) * (kmh / 3.6), lift ? 3 : 0, Math.cos(way) * (kmh / 3.6));
          const start = car.p.clone();
          const turned = car.q.clone();
          const speed = car.v.clone();
          const look: Look = { minGap: Infinity, out: null, peak: 0 };
          let hard = 0;
          let at = i;
          for (let t = 0; t < 2.5; t += DT) {
            // Flat out into the wall, steering at it.
            car.step(DT, { steer: side * (k % 4 === 0 ? 0 : 0.6), throttle: 1, brake: 0, handbrake: 0 }, st as never);
            hard = Math.max(hard, car.impact);
            at = watch(st, car, at, look);
            if (look.out) break;
          }
          runs++;
          if (hard > 1) met++;
          // The same shot with the walls away must get out, or this test proves nothing.
          // (Not always: in the narrow lanes a house behind the wall line stops some; on the mountain walls and trees stop more.)
          if (k % 8 === 0) {
            tried++;
            const free = new Vehicle();
            free.reset(st, i);
            free.p.copy(start);
            free.q.copy(turned);
            free.v.copy(speed);
            const kept = st.walls;
            const l2: Look = { minGap: Infinity, out: null, peak: 0 };
            for (let t = 0, j = i; t < 2.5 && !l2.out; t += DT) {
              st.walls = null;
              free.step(DT, { steer: side * (k % 4 === 0 ? 0 : 0.6), throttle: 1, brake: 0, handbrake: 0 }, st as never);
              st.walls = kept;
              j = watch(st, free, j, l2);
            }
            if (l2.out) loose++;
          }
          tight = Math.min(tight, look.minGap);
          peak = Math.max(peak, look.peak);
          if (look.out) {
            escaped++;
            if (first.length < 6) first.push(`${st.spec.id} from ${i} at ${kmh} km/h, ${turn}°, spun ${spin}°, ${lift} m up: ${look.out}`);
          }
        }
  }
  console.log(`\n== walls ==`);
  report('escapes', escaped, `${runs} hits at 60-260 km/h, 8-90°, sideways, backward, rolled and airborne; middle never nearer than ${tight.toFixed(2)} m to a wall, up to ${peak.toFixed(1)} m high (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
  report('the test itself', met < runs * 0.8 || loose < tried * (stages.every((s) => s.city?.hill) ? 0.6 : 0.75) ? 1 : 0, `${met} of them hit something hard; without the walls ${loose} of ${tried} got out`);
  for (const l of first) console.log('     ' + l);
  // Along a parapet, not into it: the car should slide on, not catch on a joint.
  for (const st of stages.filter((s) => s.express)) {
  let worst = 0;
  let spun = 0;
  let count = 0;
  for (let i = Math.max(20, st.express!.a + 20); i < st.express!.b - 130; i += quick ? 60 : 9)
    for (const side of [-1, 1]) {
      const car = new Vehicle();
      car.reset(st, i);
      const way = Math.atan2(st.dxs[i], st.dzs[i]) - (side * 5 * Math.PI) / 180;
      const off = side * (st.walls!.left[i] - 1.3);
      car.p.x -= st.dzs[i] * off;
      car.p.z += st.dxs[i] * off;
      car.p.y -= st.bank[i] * off;
      car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), way);
      car.v.set((Math.sin(way) * 200) / 3.6, 0, (Math.cos(way) * 200) / 3.6);
      for (const w of car.wheels) w.spinRate = 200 / 3.6 / car.params.wheelRadius;
      let k = i;
      for (let t = 0; t < 1; t += DT) {
        car.step(DT, { steer: side * 0.15, throttle: 0.6, brake: 0, handbrake: 0 }, st as never);
        k = st.walls!.track(k, car.p.x, car.p.z);
      }
      // (Not into the bend of a hairpin or a loop: that is a wall ahead, whatever the speed.)
      let sharp = false;
      for (let q = i; q < Math.min(st.length - 6, i + 70); q += 3) sharp ||= st.curvature(q, 5) > 1 / 60;
      if (sharp) continue;
      count++;
      worst = Math.max(worst, 200 - car.speed * 3.6);
      f.set(0, 0, 1).applyQuaternion(car.q);
      if (f.x * st.dxs[k] + f.z * st.dzs[k] < 0.7) spun++;
    }
  report('scraping along at 200 km/h', spun, `${count} times from 5°: loses at most ${worst.toFixed(0)} km/h in a second, never turned more than 45° off the road`);
  }
}

// ---------------------------------------------------------------- an expressway of both directions
for (const st of part('highway') ? stages : []) {
  const d = st.express;
  if (!(d instanceof HighwayDeck)) continue;
  const L = d.laid;
  const W = st.walls!;
  console.log(`\n== ${st.spec.name}: both directions, ${st.finishIndex - st.startIndex} m driven on ${L.axis.n} m of expressway ==`);
  let [holes, steps, lost, grade, kink, side, fly] = [0, 0, 0, 0, 0, 0, 0];
  const at = (i: number, q: number): [number, number, number] => [st.xs[i] - st.dzs[i] * q, st.ys[i] - st.bank[i] * q, st.zs[i] + st.dxs[i] * q];
  for (let i = W.from; i < W.to; i++) {
    grade = Math.max(grade, Math.abs(st.ys[i + 1] - st.ys[i]) || 0);
    if (i > 1) kink = Math.max(kink, Math.abs(st.ys[i + 1] - 2 * st.ys[i] + st.ys[i - 1]) || 0);
    if (i > W.from) side = Math.max(side, Math.abs(W.left[i] - W.left[i - 1]), Math.abs(W.right[i] - W.right[i - 1]));
    for (let o = -1; o <= 1.0001; o += 0.125) {
      const [x, y, z] = at(i, o < 0 ? o * (W.left[i] - 0.05) : o * (W.right[i] - 0.05));
      st.level = y + 0.5;
      if (!(Math.abs(st.heightAt(x, z) - d.rampAt(i, x, z) - y) < 0.05)) holes++;
      // Progress: the way's own step there, never one of the lanes beside it or over it.
      const k = st.nearestIndex(x, z);
      if (Math.abs(k - i) > 8) lost++;
      // Higher up, as in a jump: still this one.
      st.level = y + 3;
      if (Math.abs(st.nearestIndex(x, z) - i) > 8) fly++;
      if (i + 1 < W.to && Math.abs(st.heightAt(...((p) => [p[0], p[2]] as [number, number])(at(i + 1, 0))) - st.ys[i + 1]) > 1) steps++;
    }
  }
  report('surface between the walls', holes + steps, 'the road\'s own height to 5 cm, wall to wall');
  report('progress on both directions', lost + fly, 'nearest step right from wall to wall, on the road and 3 m over it');
  report('slopes', grade > 0.1 || kink > 0.004 ? 1 : 0, `steepest ${(grade * 100).toFixed(1)} %, sharpest bend ${(kink * 1000).toFixed(1)} mm/m²`);
  report('sides', side > 0.7 ? 1 : 0, `move at most ${(side * 100).toFixed(0)} cm per m`);

  // Between the two directions: wherever the way passes a mark twice, only a crossing leads over.
  let [close, pairs] = [Infinity, 0];
  for (let i = 0; i < L.marks.length; i += 5)
    for (let j = i + 200; j < L.marks.length; j += 2) {
      const [p, q] = [d.first + i, d.first + j];
      const gap = Math.hypot(st.xs[p] - st.xs[q], st.zs[p] - st.zs[q]);
      if (gap > 40 || Math.abs(st.ys[p] - st.ys[q]) > 4) continue;
      pairs++;
      close = Math.min(close, gap - Math.max(W.left[p], W.right[p]) - Math.max(W.left[q], W.right[q]));
    }
  report('the two directions apart', close < 0.2 && pairs ? 1 : 0, pairs ? `at least ${close.toFixed(2)} m of barrier between their walls` : 'never side by side');

  // Reset from anywhere: on its wheels, on the road, facing the way it was going.
  let [wrong, sets] = [0, 0];
  for (let i = st.startIndex; i < st.finishIndex; i += quick ? 41 : 7) {
    const car = new Vehicle();
    for (const o of [-1, 1]) {
      const [x, y, z] = at(i, o * ((o < 0 ? W.left[i] : W.right[i]) - 1.1));
      st.level = y + 0.5;
      const k = st.nearestIndex(x, z);
      car.reset(st, Math.max(st.startIndex, k - 4));
      for (let t = 0; t < 1; t += DT) car.step(DT, { steer: 0, throttle: 0, brake: 1, handbrake: 0 }, st as never);
      const g = W.track(k, car.p.x, car.p.z);
      f.set(0, 0, 1).applyQuaternion(car.q);
      sets++;
      if (Math.abs(g - i) > 14 || car.up.y < 0.9 || f.x * st.dxs[g] + f.z * st.dzs[g] < 0.9 || car.wheelsDown() < 3 || Math.abs(car.p.y - st.ys[g]) > 1.6) wrong++;
    }
  }
  report('resets', wrong, `${sets} of them: on the wheels, on the same side, facing along the way`);
  const dirs = [...new Set(L.marks.map((_, i) => `${wayAt(L, i) > 0 ? 'with' : 'against'} on side ${Math.sign(L.offs[i])}`))];
  console.log(`     driven: ${dirs.join(', ')}`);

  // The co-driver: every change of direction and every jump called, a board before each.
  report('calls', L.hairpins.length + L.loops.length + d.ramps.length > st.notes.filter((n) => n.extra).length ? 1 : 0, st.notes.filter((n) => n.extra).map((n) => n.extra).join(' · '));

  // ---- jumps: at every speed, off its line and at a slant; and past it.
  for (const j of d.ramps) {
    let [bad, runs, up, far] = [0, 0, 0, 0];
    let why = '';
    for (const kmh of quick ? [10, 40, 120, 180] : [10, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200])
      for (const off of [-1, -0.5, 0, 0.5, 1])
        for (const lean of [-0.04, 0, 0.04]) {
          const from = j.i - 14;
          const car = new Vehicle();
          car.reset(st, from);
          const q = j.q + off * 0.67 * j.half;
          const h = Math.atan2(st.dxs[from], st.dzs[from]) + lean;
          const v = kmh / 3.6;
          car.p.x -= st.dzs[from] * q;
          car.p.z += st.dxs[from] * q;
          car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), h);
          car.v.set(Math.sin(h) * v, 0, Math.cos(h) * v);
          for (const w of car.wheels) w.spinRate = v / car.params.wheelRadius;
          let [i, still, flown] = [from, 0, 0];
          let end = 'too slow';
          for (let t = 0; t < 30; t += DT) {
            i = W.track(i, car.p.x, car.p.z);
            f.set(0, 0, 1).applyQuaternion(car.q);
            const a = Math.min(st.length - 1, i + Math.round(8 + car.speed * 0.5));
            let e = Math.atan2(st.xs[a] - car.p.x, st.zs[a] - car.p.z) - Math.atan2(f.x, f.z);
            e = Math.atan2(Math.sin(e), Math.cos(e));
            car.step(DT, { steer: i < j.i + j.len + 2 ? 0 : Math.max(-1, Math.min(1, -e * 1.6)), throttle: car.speed < v ? 0.7 : 0, brake: 0, handbrake: 0 }, st as never);
            up = Math.max(up, car.p.y - st.ys[i]);
            flown = car.wheelsDown() ? 0 : flown + DT * car.speed;
            far = Math.max(far, flown);
            still = car.speed < 0.4 ? still + DT : 0;
            if (still > 2.5) (end = 'stuck'), (t = 99);
            if (car.up.y < 0.2 && car.speed < 2) (end = 'on its roof'), (t = 99);
            if (i > j.i + j.len + Math.max(40, kmh) && car.up.y > 0.75) (end = ''), (t = 99);
          }
          runs++;
          if (end) bad++, (why ||= `${end} at ${kmh} km/h`);
        }
    report(`jump: ${j.kind}`, bad, why || `${runs} times at 10-200 km/h: always on its wheels again, up to ${up.toFixed(1)} m high and ${far.toFixed(0)} m far`);
    // Clipping its side from the lane beside it, at a slant or square on; and drifting off it from on top.
    let [over, clips] = [0, 0];
    let how = '';
    for (const kmh of quick ? [60, 140] : [30, 60, 100, 150, 200])
      for (const s of [-1, 1])
        for (const deg of quick ? [15, 90] : [6, 15, 40, 90])
          for (const u of quick ? [2, 9] : [0.5, 2, 5, 9, 13])
            for (const inside of [false, true]) {
              if (inside && deg > 15) continue;
              const i = Math.round(j.i + u);
              const car = new Vehicle();
              car.reset(st, i);
              const q = inside ? j.q + s * j.half * 0.4 : j.q + s * (j.half + 3);
              if (q < -W.left[i] + 1.2 || q > W.right[i] - 1.2) continue;
              const a = ((deg * Math.PI) / 180) * (inside ? -1 : 1);
              const h = Math.atan2(st.dxs[i], st.dzs[i]) + s * a;
              const v = kmh / 3.6;
              car.p.x += -st.dzs[i] * q;
              car.p.z += st.dxs[i] * q;
              if (inside) car.p.y += (j.h * u) / j.len;
              car.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), h);
              car.v.set(Math.sin(h) * v, 0, Math.cos(h) * v);
              for (const w of car.wheels) w.spinRate = v / car.params.wheelRadius;
              let [tip, high] = [1, 0];
              for (let t = 0; t < 4; t += DT) {
                car.step(DT, { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, st as never);
                tip = Math.min(tip, car.up.y);
                high = Math.max(high, car.p.y - st.ys[W.track(i, car.p.x, car.p.z)]);
              }
              clips++;
              if (tip < 0.5 || (!inside && high > 3)) over++, (how ||= `${inside ? 'off it' : 'into it'} at ${kmh} km/h, ${deg}°, ${u} m up: leaned to ${tip.toFixed(2)}, ${high.toFixed(1)} m high`);
            }
    report('  its sides', over > clips * 0.01 ? 1 : 0, `${over} of ${clips} cars tipped over${how ? `, first ${how}` : ''}`);
    const free = Math.max(j.q - j.half - 0.8 + W.left[j.i], W.right[j.i] - (j.q + j.half + 0.8));
    report('  the way past it', free < 3.2 ? 1 : 0, `${free.toFixed(1)} m free`);
  }
  // ---- the moving vehicles: on the deck, clear of the driven way and of every opening, no jerk in their line.
  let [near, sharp, off] = [Infinity, 0, 0];
  for (const t of L.spec.traffic ?? [])
    for (const lane of t.lanes) {
      const line = trafficLine(d, t, lane);
      line.forEach((p, i) => {
        if (i) sharp = Math.max(sharp, Math.abs(Math.atan2(p.dx * line[i - 1].dz - p.dz * line[i - 1].dx, p.dx * line[i - 1].dx + p.dz * line[i - 1].dz)), Math.abs(p.y - line[i - 1].y) / 4);
        if (Number.isNaN(p.mark)) return;
        const e = Math.round(p.mark);
        if (Math.abs(p.off) < L.axis.gapAt(e) + 1) off++;
        for (let k = 0; k < L.marks.length; k += 2) if (!L.ramp[k] && Math.sign(L.offs[k]) === t.side && Math.abs(L.offs[k]) > 3) near = Math.min(near, Math.abs(L.marks[k] - p.mark));
        for (const [a, b] of L.openMiddle) near = Math.min(near, Math.max(a - p.mark, p.mark - b));
      });
    }
  if (L.spec.traffic?.length) report('moving vehicles', near < 30 || off || sharp > 0.13 ? 1 : 0, `never nearer than ${near.toFixed(0)} m along the road to a lane driven on or an opening; ${off} spots off their lanes; sharpest kink ${((sharp * 180) / Math.PI).toFixed(1)}°`);
  // ---- under the roofs: the car's flight and the gantries leave room.
  let low = Infinity;
  for (const q of d.roofs) low = Math.min(low, q.h);
  report('lowest thing overhead', low < 4.5 ? 1 : 0, `${low.toFixed(1)} m`);
}

// ---------------------------------------------------------------- a drive, and the camera on it
if (part('drive')) console.log(`\n== driven ==`);
for (const st of part('drive') ? stages : []) {
  for (const [name, grip, mode] of [['quick', 0.95, 'chase'], ['steady', 0.7, 'far'], ['late', 1.35, 'close'], ['much too fast', 2.6, 'chase']] as const) {
    const car = new Vehicle();
    car.reset(st, st.startIndex);
    const chase = new ChaseCamera(16 / 9);
    chase.mode = mode;
    // Speed the road allows ahead, braking included.
    const n = st.length;
    const vmax = new Float64Array(n);
    for (let i = 0; i < n; i++) vmax[i] = Math.min(62, Math.sqrt((grip * 9.81) / Math.max(1e-4, st.curvature(i, 5))));
    for (let i = n - 2; i >= 0; i--) vmax[i] = Math.min(vmax[i], Math.sqrt(vmax[i + 1] ** 2 + 2 * 6.5 * Math.min(1, grip)));
    const look: Look = { minGap: Infinity, out: null, peak: 0 };
    let i = st.startIndex;
    let t = 0;
    let top = 0;
    let topDeck = 0;
    let hits = 0;
    let air = 0;
    let camBad = 0;
    let camWhy = '';
    for (; t < 240 && i < st.finishIndex && !look.out; t += DT) {
      const ahead = Math.min(n - 1, i + Math.round(5 + car.speed * 0.42));
      f.set(0, 0, 1).applyQuaternion(car.q);
      const want = Math.atan2(st.xs[ahead] - car.p.x, st.zs[ahead] - car.p.z);
      let e = want - Math.atan2(f.x, f.z);
      e = Math.atan2(Math.sin(e), Math.cos(e));
      const lim = vmax[Math.min(n - 1, i + 3)];
      const over = car.speed - lim;
      const was = car.impact;
      car.step(DT, { steer: Math.max(-1, Math.min(1, -e * 2.6)), throttle: over < -0.5 ? 1 : over < 0.5 ? 0.4 : 0, brake: over > 1 ? Math.min(1, over / 5) : 0, handbrake: 0 }, st as never);
      i = watch(st, car, i, look);
      top = Math.max(top, car.speed);
      if (st.express?.on(i)) topDeck = Math.max(topDeck, car.speed);
      if (car.impact > was + 1.5) hits++;
      if (car.wheelsDown() === 0) air += DT;
      if (Math.round(t / DT) % 2) continue;
      chase.update(DT * 2, car, st as never, 0);
      const p = chase.camera.position;
      const W = st.walls!;
      const k = W.track(i, p.x, p.z);
      const q = across(st, k, p.x, p.z);
      st.level = car.p.y;
      const why = Math.min(W.left[k] + q, W.right[k] - q) < 0.05 ? 'through a wall' : byFront(st, p.x, p.y, p.z) ? 'among the awnings' : st.city!.kit!.signs.some((o) => Math.abs(o.x - p.x) < 4 && Math.abs(o.z - p.z) < 4 && p.y > o.y0 - 0.15 && p.y < o.y1 + 0.15 && Math.abs((p.x - o.wx) * o.nz - (p.z - o.wz) * o.nx) < 0.3 && (p.x - o.wx) * o.nx + (p.z - o.wz) * o.nz < o.out[1] + 0.15 && (p.x - o.wx) * o.nx + (p.z - o.wz) * o.nz > 0) ? 'in a sign' : p.y < st.heightAt(p.x, p.z) + 0.2 ? 'under the road' : st.express && p.y > st.express.ceilingAt(p.x, p.z, car.p.y) - 0.15 ? 'in the roof' : st.city!.kit!.parts.some((l) => Math.abs(p.x - l.x) + Math.abs(p.z - l.z) < 60 && p.y < l.y + l.h && offShape(l.pts, p.x, p.z) < 0) ? 'in a building' : '';
      if (why) {
        camBad++;
        camWhy ||= `${why} at sample ${k}, ${Math.min(W.left[k] + q, W.right[k] - q).toFixed(2)} m from the wall`;
      }
    }
    const done = i >= st.finishIndex;
    report(`${st.spec.name}, ${name}`, (done ? 0 : 1) + (look.out ? 1 : 0), `${done ? t.toFixed(1) + ' s' : `stopped at ${i}`}, top ${(top * 3.6).toFixed(0)} km/h${topDeck ? ` (deck ${(topDeck * 3.6).toFixed(0)})` : ''}, ${hits} hits, ${air.toFixed(1)} s off the ground${look.out ? ', ' + look.out : ''}`);
    report('  camera', camBad, camWhy || 'always between the walls, over the road, out of buildings');
  }
}
// The car close along either wall, standing: what the camera comes to rest in.
for (const st of part('drive') ? stages : []) {
  let bad = 0;
  let where = '';
  let n = 0;
  const car = new Vehicle();
  for (const mode of ['far', 'chase', 'close'] as const) {
    const chase = new ChaseCamera(16 / 9);
    chase.mode = mode;
    for (const side of [-1, 1])
      for (let i = st.walls!.from + 14; i < st.walls!.to - 8; i += 5) {
        if (st.express && i > st.express.a - 24 && i < st.express.b + 24) continue;
        car.reset(st, i);
        const o = side * ((side < 0 ? st.walls!.left : st.walls!.right)[i] - 1.05);
        car.p.x -= st.dzs[i] * o;
        car.p.z += st.dxs[i] * o;
        chase.snap();
        for (let k = 0; k < 20; k++) chase.update(1 / 60, car, st as never, 0);
        const p = chase.camera.position;
        n++;
        if (!byFront(st, p.x, p.y, p.z)) continue;
        bad++;
        where ||= `${mode} view, sample ${i}, side ${side}`;
      }
  }
  report(`${st.spec.name}, hugging walls`, bad, where || `${n} places, camera clear of every front and awning`);
}
console.log(`\n${faults ? `${faults} FAULTS` : 'no faults'}`);
