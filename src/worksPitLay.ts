// A quarry as a works (worksPlan.ts): its pit (worksPit.ts) laid between an
// ordinary way in and out, and everything that stands in it: what guards the
// drops, rock faces and boulders, the crusher with its belt up to the rim,
// diggers and dump trucks.

import { odds, overlap, pick } from './worksLay';
import type { Lay } from './worksLay';
import type { SiteRect } from './sites';
import type { SiteMarker } from './siteTypes';
import { PitField, SHOULDER, movePit, pitStrips, planPit, ringAt } from './worksPit';
import type { PitPlan, PitStyle, PitWay } from './worksPit';
import { sampleWay } from './worksRoute';
import type { Way } from './worksRoute';

/** A pit laid in a works: its plan in the works' frame, the pad its heights are counted from, the ground it takes. */
export interface LaidPit {
  plan: PitPlan;
  /** The pad the way comes from: heights of the pit are over that. */
  pad: number;
  strips: SiteRect[];
  way: Pick<Way, 'xs' | 'zs' | 'heads' | 'hw' | 'up'>;
  /** Way points [first, last] of `L.pts` in the pit. */
  pts: [number, number];
}

/** Kind of quarry for a length of way. */
export function styleFor(len: number, q: number): PitStyle {
  if (len < 830) return q < 0.72 ? 'small' : 'hillside';
  return q < 0.66 ? 'open' : 'hillside';
}

/** Puts a pit down where `L` has come to. Null: no room. */
export function layPit(L: Lay, seed: number, len: number, r: () => number, style: PitStyle): LaidPit | null {
  const cur = { ...L.cur };
  type Try = { got: PitWay; plan: PitPlan; strips: SiteRect[]; way: LaidPit['way']; rot: number };
  let best: (Try & { off: number }) | null = null;
  /** Set down so that its way begins where `L` has come to; null where something is there. */
  const there = (got: PitWay): Try | null => {
    const line = got.line;
    const rot = cur.h - got.h0;
    const [c, s] = [Math.cos(rot), Math.sin(rot)];
    const [x0, z0] = [line.xs[0], line.zs[0]];
    const f = { x: cur.x - (x0 * c + z0 * s), z: cur.z - (-x0 * s + z0 * c), rot };
    const end = line.xs.length - 1;
    const h1 = got.h1 + rot;
    const [ex, ez] = [f.x + line.xs[end] * c + line.zs[end] * s, f.z - line.xs[end] * s + line.zs[end] * c];
    if (Math.abs(Math.atan2(Math.sin(h1), Math.cos(h1))) > 1.7) return null;
    // (The road on from there.)
    const out = { x: ex + Math.sin(h1) * 56, z: ez + Math.cos(h1) * 56, rot: h1, hw: 12, hd: 55 };
    if (L.claims.some((q) => overlap(out, q))) return null;
    const way = {
      xs: line.xs.map((x, i) => f.x + x * c + line.zs[i] * s),
      zs: line.xs.map((x, i) => f.z - x * s + line.zs[i] * c),
      heads: line.heads.map((h) => h + rot),
      hw: line.hw,
      up: line.up,
    };
    const plan = movePit(got.plan, f);
    const strips = pitStrips(plan, way);
    if (strips.some((o) => overlap(out, o) || L.claims.some((q) => overlap(o, q)))) return null;
    return { got, plan, strips, way, rot };
  };
  for (let q = 0, n = 0; q < (style === 'hillside' ? 220 : 60) && n < 2; q++) {
    const p = planPit(seed + q * 7919, style, len);
    if (!p) continue;
    // About as long as asked for, and never dull.
    const kinds = new Set(p.plan.moves).size;
    const off = Math.abs(p.len - len) / len - kinds * 0.05 - (p.plan.moves.includes('jump') ? 0.2 : 0) - (p.plan.moves.includes('hairpin') ? 0.08 : 0) - (p.plan.moves.includes('benchRoad') ? 0.3 : 0);
    if (best && off >= best.off) {
      n++;
      continue;
    }
    const t = there(p);
    if (!t) continue;
    n++;
    best = { ...t, off };
  }
  if (!best) return null;
  const { got, plan, strips, way, rot } = best;
  const n = way.xs.length;
  L.used.push('pit');
  for (const o of strips) L.claims.push({ ...o, y0: -99, y1: 60, terrace: -1, space: L.space });
  // Way points: where something is called, where a jump is, both ends.
  const pad = L.on;
  const first = L.pts.length;
  const marks = [...new Set([...got.calls.map((q) => q.at), ...got.jumps, n - 1])].sort((a, b) => a - b);
  const at = new Map<number, number>();
  for (const i of marks) {
    at.set(i, L.pts.length);
    L.pts.push({ x: way.xs[i], z: way.zs[i], r: 14, hw: way.hw[i], up: way.up[i], space: L.space, p: pad });
  }
  for (const q of got.calls) L.calls.push({ at: at.get(q.at)!, before: q.before, kind: q.kind, text: q.text, length: q.length });
  for (const j of got.jumps) L.jumps.push(at.get(j)!);
  // On from there on a terrace of its own.
  const dy = way.up[n - 1];
  const to = L.terraces++;
  L.digs.push({ from: cur.terrace, to, dy });
  L.cur = { x: way.xs[n - 1], z: way.zs[n - 1], h: got.h1 + rot, up: 0, terrace: to };
  return { plan, pad, strips, way, pts: [first, L.pts.length - 1] };
}

/** The whole way: up to the pit by way points, the pit's own line, on from there. */
export function wayWith(L: Lay, pit: LaidPit): Way {
  const [a, b] = pit.pts;
  const pre = sampleWay(L.pts.slice(0, a));
  const post = sampleWay([{ ...L.pts[b], up: 0 }, ...L.pts.slice(b + 1)]);
  const out = pre;
  const w = pit.way;
  const base = out.xs.length - 1;
  const add = (x: number, z: number, h: number, hw: number, up: number, space: number, next: number) => {
    const last = out.heads[out.heads.length - 1];
    out.xs.push(x);
    out.zs.push(z);
    out.heads.push(last + Math.atan2(Math.sin(h - last), Math.cos(h - last)));
    out.hw.push(hw);
    out.up.push(up);
    out.space.push(space);
    out.next.push(next);
  };
  // (Which sample each of its way points is.)
  const own = L.pts.slice(a, b + 1).map((p) => {
    let best = 0;
    let d = Infinity;
    for (let i = 0; i < w.xs.length; i++) {
      const e = Math.hypot(w.xs[i] - p.x, w.zs[i] - p.z) + Math.abs(w.up[i] - p.up) * 0.2;
      if (e < d - 1e-9) [d, best] = [e, i];
    }
    return best;
  });
  let k = 0;
  for (let i = 1; i < w.xs.length; i++) {
    while (k < own.length - 1 && own[k] < i) k++;
    add(w.xs[i], w.zs[i], w.heads[i], w.hw[i], w.up[i], L.pts[a].space, a + k);
  }
  out.at.push(...own.map((i) => base + i));
  const end = out.xs.length - 1;
  for (let i = 1; i < post.xs.length; i++) add(post.xs[i], post.zs[i], post.heads[i], post.hw[i], post.up[i], post.space[i], post.next[i] + b);
  out.at.push(...post.at.slice(1).map((i) => end + i));
  out.turns.push(...turnsOf(pit).map((t) => ({ ...t, from: t.from + base })), ...post.turns.map((t) => ({ ...t, from: t.from + end })));
  pit.plan.from = base;
  pit.plan.to = end;
  return out;
}

/** The pit's turns: where its line bends one way for a while. */
function turnsOf(pit: LaidPit): Way['turns'] {
  const h = pit.way.heads;
  const n = h.length;
  const bend = (i: number) => (h[Math.min(n - 1, i + 4)] - h[Math.max(0, i - 4)]) / (Math.min(n - 1, i + 4) - Math.max(0, i - 4));
  const out: Way['turns'] = [];
  for (let i = 0; i < n; i++) {
    const k = bend(i);
    if (Math.abs(k) < 1 / 150) continue;
    let e = i;
    while (e + 1 < n && Math.sign(bend(e + 1)) === Math.sign(k) && Math.abs(bend(e + 1)) > Math.max(1 / 150, Math.abs(k) * 0.3)) e++;
    const a = h[e] - h[i];
    if (Math.abs(a) > 0.2 && e > i + 1) out.push({ from: i, len: e - i, deg: (-a * 180) / Math.PI, r: (e - i) / Math.abs(a) });
    i = Math.max(i, e);
  }
  return out;
}

/** What stands in the pit and along its way. Returns its ground as planned. */
export function dressPit(L: Lay, way: Way, pit: LaidPit, r: () => number): PitField {
  const { plan, pad } = pit;
  const f = new PitField(plan, way);
  const n = (a: number, b: number) => a + r() * (b - a);
  const [a, b] = [plan.from, plan.to];
  const side = (i: number, s: number, d: number): [number, number] => [way.xs[i] - Math.cos(way.heads[i]) * s * d, way.zs[i] + Math.sin(way.heads[i]) * s * d];
  /** How far the ground beside the way falls (under 0) or rises within a few metres of its shoulder. */
  const beside = (i: number, s: number): [number, number] => {
    let [lo, hi] = [0, 0];
    for (let d = way.hw[i] + 2; d <= way.hw[i] + SHOULDER + 6; d += 1.4) {
      const y = f.at(...side(i, s, d)) - way.up[i];
      if (!(y === y)) continue;
      // (What lies beyond a wall does not matter, nor beyond a drop.)
      if (hi < 1.6) lo = Math.min(lo, y);
      if (lo > -1.6) hi = Math.max(hi, y);
    }
    return [lo, hi];
  };
  const near = (i: number, marks: readonly number[], d: number) => marks.some((j) => Math.abs(j - i) < d);
  const lips = L.jumps.map((j) => way.at[j]);
  const gapTo = (x: number, z: number): number => {
    let d = Infinity;
    for (let i = a; i <= b; i += 2) d = Math.min(d, Math.hypot(way.xs[i] - x, way.zs[i] - z) - way.hw[i]);
    return d;
  };
  const line = (kind: SiteMarker['kind'], i0: number, i1: number, s: number, off: number) => {
    // (Where the ground breaks off under a jump the line stops and begins again below.)
    let run: SiteMarker['pts'] = [];
    const flush = () => {
      if (run.length > 1) L.markers.push({ kind, solid: true, pts: run, p: pad });
      run = [];
    };
    for (let i = i0, last = i0 - 9; i <= i1; i++) {
      const lip = i < i1 && Math.abs(way.up[i + 1] - way.up[i]) > 0.8;
      const foot = i > i0 && Math.abs(way.up[i] - way.up[i - 1]) > 0.8;
      if (foot) {
        flush();
        // (Begun a little under the lip: else one slips out between the two.)
        const [x, z] = side(Math.max(i0, i - 3), s, way.hw[i] + off);
        run.push([x, way.up[i], z]);
        // Under a jump it is heaped up twice as high: a car comes from above there.
        const high: SiteMarker['pts'] = [];
        for (let q = i - 3; q <= Math.min(i1, i + 15); q += 3) {
          const j = Math.max(i0, q);
          const [u, v] = side(j, s, way.hw[Math.max(i, j)] + off + 0.7);
          high.push([u, way.up[Math.max(i, j)] + 0.8, v]);
        }
        L.markers.push({ kind: 'berm', solid: true, pts: high, p: pad });
      }
      if (!lip && !foot && i !== i1 && i - last < 4) continue;
      const [x, z] = side(i, s, way.hw[i] + off);
      run.push([x, way.up[i], z]);
      last = i;
    }
    flush();
  };
  for (const s of [-1, 1]) {
    const lo = new Float32Array(b + 1);
    const hi = new Float32Array(b + 1);
    for (let i = a; i <= b; i++) [lo[i], hi[i]] = beside(i, s);
    // ---- along every drop something that holds a car, and where the way runs out over the open land
    // (On a bench the way does not follow any further as well: only the floor is open.)
    const close = (i: number) => Math.max(...[1, 2, 3.2].map((d) => f.at(...side(i, s, way.hw[i] + SHOULDER + d)))) > way.up[i] + 1.7;
    const bench = (i: number) => way.up[i] > plan.y0 + 1.4 && !close(i);
    const meadow = (i: number) => hi[i] < 2.2 && [2.5, 5, 8].some((d) => f.dugAt(...side(i, s, way.hw[i] + SHOULDER + d)) < 0.4);
    const open = (i: number) => lo[i] < -1 || meadow(i) || bench(i);
    for (let i = a; i <= b; i++) {
      if (!open(i)) continue;
      let e = i;
      for (let q = i; q <= Math.min(b, e + 14); q++) if (open(q)) e = q;
      const [from, to] = [Math.max(a, i - 7), Math.min(b, e + 7)];
      for (let q = from; q < to; ) {
        const len = to - q < 34 ? to - q : Math.min(to - q, Math.round(n(26, 64)));
        const bend = Math.abs(way.heads[Math.min(b, q + (len >> 1) + 8)] - way.heads[Math.max(a, q + (len >> 1) - 8)]);
        const kind = odds([['berm', 6], ['rail', 1.5], ['concrete', 1.1], ['tires', bend > 0.5 ? 2.4 : 0.3]] as [SiteMarker['kind'], number][], r());
        line(kind, q, q + len, s, kind === 'berm' ? 1.95 : 2.1);
        q += len;
      }
      i = e;
    }
    // ---- rock along the foot of every face
    const wall = (i: number) => hi[i] > 2.2;
    for (let i = a + 3; i < b - 3; i++) {
      if (!wall(i)) continue;
      let e = i;
      while (e < b - 3 && wall(e + 1)) e++;
      let last = n(0.5, 0.85);
      for (let q = i; q < e - 2; ) {
        const to = Math.min(e, q + 7 + Math.floor(r() * 4));
        const next = n(0.5, 0.85);
        const [p0, p1] = [side(q, s, way.hw[q] + SHOULDER - 0.5), side(to, s, way.hw[to] + SHOULDER - 0.5)];
        // (Tight inside a bend the line would cross over the way.)
        if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 2.5 && Math.min(gapTo(...p0), gapTo(...p1)) > 1.6 && !near(q, lips, 12) && !near(to, lips, 12))
          // (`low`: toward the way.)
          L.steps.push({ pts: [p0, p1], top: [way.up[q] + Math.min(9, hi[q]) * last, way.up[to] + Math.min(9, hi[to]) * next], foot: [way.up[q] - 0.1, way.up[to] - 0.1], kind: 'rock', p: pad, low: s > 0 ? 1 : -1 });
        last = next;
        q = to;
      }
      // Boulders that came down off it.
      for (let q = i + 3 + Math.floor(r() * 14); q < e; q += Math.round(n(9, 30))) {
        const size = n(0.9, 2.1);
        const [x, z] = side(q, s, way.hw[q] + 1.1 + size / 2 + r() * 0.8);
        if (gapTo(x, z) > size / 2 + 0.5) L.props.push({ kind: 'heap', x, z, y: way.up[q] - 0.15, rot: r() * 6, w: size, d: size * n(0.8, 1.2), h: size * n(0.5, 0.85), seed: L.seed(), p: pad });
      }
      i = e;
    }
  }
  // ---- arrows on the outside of the tight ones
  for (const t of way.turns) {
    if (t.from < a + 4 || t.from + t.len > b - 4 || Math.abs(t.deg) < 55 || t.r > 32) continue;
    const s = t.deg > 0 ? -1 : 1;
    const mid = t.from + (t.len >> 1);
    const back = Math.max(a, t.from - 14);
    for (const i of [mid - 6, mid, mid + 6]) {
      const [x, z] = side(i, s, way.hw[i] + 3.4);
      const q = Math.atan2(way.xs[back] - x, way.zs[back] - z);
      const [c, w] = [Math.cos(q) * 0.9, Math.sin(q) * 0.9];
      const dir = t.deg > 0 ? 1 : -1;
      const y = way.up[i] + 0.25;
      L.markers.push({ kind: 'board', solid: false, p: pad, pts: [[x - c * dir, y, z + w * dir], [x + c * dir, y, z - w * dir]] });
    }
  }
  for (const j of lips) L.drops.push({ x: way.xs[Math.min(b, j + 22)], z: way.zs[Math.min(b, j + 22)], rot: way.heads[j], hw: 7, hd: 22 });

  // ---- the crusher on the floor (or at its foot), its belt up to the rim
  const taken: { x: number; z: number; r: number }[] = [...plan.ponds.map((q) => ({ ...q, r: q.r + 1 })), ...plan.heaps];
  const free = (x: number, z: number, R: number) => gapTo(x, z) > R + 2.5 && !taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + R) && L.claims.every((c) => c.terrace < 0 || !overlap({ x, z, rot: 0, hw: R, hd: R }, c));
  /** Is the ground there level, for something of radius R? */
  const level = (x: number, z: number, R: number): number => {
    const y = f.at(x, z);
    for (let q = 0; q < 8; q++) if (!(Math.abs(f.at(x + Math.cos(q * 0.785) * R, z + Math.sin(q * 0.785) * R) - y) < 0.55)) return NaN;
    return y;
  };
  const most = plan.edges[Math.min(plan.edges.length - 1, plan.rim + 2)];
  const span = Math.max(...plan.core.map(([x, z]) => Math.hypot(x - plan.mid[0], z - plan.mid[1])));
  const set = (x: number, z: number, h: number) => ((L.cur = { ...L.cur, x, z, h, up: 0 }), (L.s = 1), (L.on = pad));
  const kept = { ...L.cur };
  let house: { x: number; z: number; y: number; h: number } | null = null;
  for (let q = 0; q < 160 && !house; q++) {
    const [x, z] = [plan.mid[0] + n(-1, 1) * (span + plan.edges[0]), plan.mid[1] + n(-1, 1) * (span + plan.edges[0])];
    if (ringAt(plan.core, x, z) > plan.edges[0] - 9 || !free(x, z, 9)) continue;
    const y = level(x, z, 9);
    if (!(y === y)) continue;
    const h = n(12, 17);
    const rot = r() * 6.28;
    set(x, z, rot);
    const o = L.building(-n(5, 7), -n(6, 8), n(5, 7), n(6, 8), h, { plain: true, look: r() < 0.6 ? 'steel' : 'concrete', type: 'crusher' });
    o.y = y;
    taken.push({ x, z, r: 11 });
    house = { x, z, y, h };
  }
  if (house && plan.style !== 'hillside') {
    // Up over the benches, clear of ground and way: the shortest there is.
    let belt: { d: number; b: [number, number, number] } | null = null;
    for (let q = 0; q < 70; q++) {
      const g = r() * 6.28;
      const d = n(40, 210);
      const [x, z] = [house.x + Math.cos(g) * d, house.z + Math.sin(g) * d];
      const e = ringAt(plan.core, x, z);
      if (e < plan.edges[plan.rim] - 6 || e > most || (belt && d >= belt.d) || !free(x, z, 7)) continue;
      const top = f.at(x, z) + 7;
      if (!(top === top) || (top - house.y - house.h * 0.6) / d > 0.62) continue;
      let ok = true;
      for (let t = 0.06; t < 0.97 && ok; t += 0.02) {
        const [px, pz, py] = [house.x + (x - house.x) * t, house.z + (z - house.z) * t, house.y + house.h * 0.6 + (top - house.y - house.h * 0.6) * t];
        ok = py > f.at(px, pz) + 2;
        for (let i = a; i <= b && ok; i += 3) if (Math.abs(way.xs[i] - px) + Math.abs(way.zs[i] - pz) < 9 && way.up[i] > py - 6.4) ok = false;
      }
      if (ok) belt = { d, b: [x, top, z] };
    }
    if (belt) {
      plan.belts.push({ a: [house.x, house.y + house.h * 0.6, house.z], b: belt.b });
      // A heap under its head.
      set(belt.b[0], belt.b[2], 0);
      L.good('sand', 0, 0, 11, 5.4, 11);
      L.goods[L.goods.length - 1].y = belt.b[1] - 7.2;
      taken.push({ x: belt.b[0], z: belt.b[2], r: 8 });
    }
  }
  // ---- diggers at the faces, trucks being loaded, a loader, stone to be broken
  const area = Math.round((most * most) / 2600);
  for (let q = 0, put = 0; q < area * 30 && put < Math.min(16, 3 + area); q++) {
    const [x, z] = [plan.mid[0] + n(-1, 1) * (span + most), plan.mid[1] + n(-1, 1) * (span + most)];
    const e = ringAt(plan.core, x, z);
    if (e > most || f.dugAt(x, z) < 0.9 || !free(x, z, 5.5)) continue;
    const y = level(x, z, 4.2);
    if (!(y === y)) continue;
    // Toward the face it works at: where the ground rises most.
    let [best, h] = [-Infinity, 0];
    for (let g = 0; g < 12; g++) {
      const v = f.at(x + Math.sin(g * 0.524) * 9, z + Math.cos(g * 0.524) * 9);
      if (v > best) [best, h] = [v, g * 0.524];
    }
    set(x, z, h);
    const what = best > y + 3 ? pick(['digger', 'digger', 'drill', 'boulders'], r()) : pick(['dumper', 'dumper', 'boulders', 'loader'], r());
    if (what === 'boulders') {
      for (let g = 0; g < 4; g++) {
        const size = n(1.4, 3.4);
        const o = L.prop('heap', n(-4, 4), n(-4, 4), size, size * n(0.8, 1.2), size * n(0.5, 0.8));
        o.y = y - 0.2;
      }
    } else {
      const [w, hh, d] = ({ digger: [3.4, 4, 5], dumper: [4.2, 4.2, 8.4], drill: [2.6, 6, 4.4], loader: [6.4, 3, 2.7] } as Record<string, [number, number, number]>)[what];
      L.good(what, 0, 0, w, hh, d);
      L.goods[L.goods.length - 1].y = y;
    }
    taken.push({ x, z, r: 9 });
    put++;
    // A truck beside a digger, waiting for its load.
    if (what === 'digger' && r() < 0.75) {
      const [u, v] = [Math.sin(h + 1.5) * 7.5, Math.cos(h + 1.5) * 7.5];
      const yy = level(x + u, z + v, 4.2);
      if (Math.abs(yy - y) < 0.6 && gapTo(x + u, z + v) > 7.5) {
        set(x + u, z + v, h + n(-0.3, 0.3) + (r() < 0.5 ? Math.PI : 0));
        L.good('dumper', 0, 0, 4.2, 4.2, 8.4);
        L.goods[L.goods.length - 1].y = yy;
        taken.push({ x: x + u, z: z + v, r: 6 });
      }
    }
  }
  L.cur = kept;
  return f;
}
