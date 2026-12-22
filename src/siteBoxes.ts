// The industrial sites (sites.ts) drawn as plain boxes in gray and a few muted
// colors: enough to drive and to judge a layout by. One call, `addSites`. The
// building kit draws `SiteBuilding`s, props and tracks properly and replaces
// `drawBuilding`, `drawProp` and `drawTrack` here; the raised road, its edges
// and the fence belong to the road and stay.

import * as THREE from 'three';
import { ROAD_LIFT, onGround } from './ground';
import { ROAD_LOOK, sealed } from './features';
import { retroMaterial } from './retro';
import { DECK_THICK, OPEN, toWorldAt } from './sites';
import type { EdgeKind, SitePlan, SiteProp, SiteTrack } from './sites';
import { FENCE_H, WALL_T, wallPieces } from './siteSolids';
import type { SiteBuilding } from './siteTypes';
import type { Stage } from './stage';
import { GB } from './structures';
import * as T from './textures';

type P3 = [number, number, number];

const WALL: Record<SiteBuilding['look'], number> = { brick: 0x7d5a4a, steel: 0x74787a, concrete: 0x96938b, modern: 0xb9bcbc, ruin: 0x6e6860 };
const PROP: Record<SiteProp['kind'], number> = { stack: 0x8d6a58, heap: 0x5d5650, tank: 0x9aa09c, slabs: 0x6b5a50, column: 0x5a6468, furnace: 0x5f4d44, pipe: 0xa88a3c, mast: 0x6a7074, box: 0x7a7a74, bridge: 0x77736b };

/** Everything of the stage's sites that is not ground. */
export function addSites(root: THREE.Object3D, stage: Stage): void {
  if (!stage.sites.length) return;
  const solid = retroMaterial();
  const deck = onGround(retroMaterial({ map: T.roadTexture(stage.biome.seed + 3, 'tarmac'), texGain: 1.65, reflect: 0.05, spec: 0.1, gloss: 40 }), 2);
  for (const s of stage.sites) {
    const gb = new GB();
    gb.at(0, 0, 0, 0);
    for (const f of s.fence) panel(gb, f.x0, f.z0, f.x1, f.z1, s.y - 0.6, s.y + FENCE_H, 0.12, 0x7f7c74);
    for (const b of s.buildings) drawBuilding(gb, b);
    for (const p of s.props) drawProp(gb, p);
    gb.at(0, 0, 0, 0);
    for (const t of s.tracks) drawTrack(gb, t, s.y);
    for (const e of s.edges) drawEdge(gb, stage, s, e.a, e.b, e.side, e.kind);
    drawDecks(gb, stage, s);
    const g = gb.geometry();
    if (g) root.add(new THREE.Mesh(g, solid));
    const road = deckRoad(stage, s);
    if (road) root.add(new THREE.Mesh(road, deck));
  }
}

/** An upright panel from (x0, z0) to (x1, z1), in the world. */
function panel(gb: GB, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, thick: number, hex: number): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.02) return;
  gb.at((x0 + x1) / 2, 0, (z0 + z1) / 2, Math.atan2(x1 - x0, z1 - z0));
  gb.box(0, (y0 + y1) / 2, 0, thick, y1 - y0, len, hex);
  gb.at(0, 0, 0, 0);
}

function drawBuilding(gb: GB, b: SiteBuilding): void {
  const hex = WALL[b.look];
  for (const side of [0, 1, 2, 3] as const)
    for (const [a, e, y0, y1] of wallPieces(b, side)) {
      const off = ((side % 2 ? b.w : b.d) / 2 - WALL_T / 2) * (side < 2 ? 1 : -1);
      const p = side % 2 ? toWorldAt(b, off, a) : toWorldAt(b, a, off);
      const q = side % 2 ? toWorldAt(b, off, e) : toWorldAt(b, e, off);
      panel(gb, p.x, p.z, q.x, q.z, b.y + y0 - (y0 ? 0 : 0.4), b.y + y1, WALL_T, hex);
    }
  gb.at(b.x, b.y, b.z, b.rot);
  gb.box(0, b.h + 0.2, 0, b.w + 0.6, 0.4, b.d + 0.6, 0x4d4b48);
  // Its underside, with strips of roof light.
  const [w, d] = [b.w / 2, b.d / 2];
  gb.quad([-w, b.h, -d], [w, b.h, -d], [w, b.h, d], [-w, b.h, d], 0x3a3c3e);
  for (let z = -d + 6; b.lane && z < d - 4; z += 10) gb.quad([-w + 2, b.h - 0.05, z], [w - 2, b.h - 0.05, z], [w - 2, b.h - 0.05, z + 2.4], [-w + 2, b.h - 0.05, z + 2.4], 0xd8e0e2, 1.5);
  // Painted frames round the doors, so that the way in is seen from afar.
  for (const d of b.doors) {
    const c = d.road ? 0xd9b23c : 0x3e4648;
    const off = ((d.side % 2 ? b.w : b.d) / 2 + 0.12) * (d.side < 2 ? 1 : -1);
    const post = (at: number, y: number, w: number, h: number) => (d.side % 2 ? gb.box(off, y, at, 0.3, h, w, c) : gb.box(at, y, off, w, h, 0.3, c));
    post(d.at - d.w / 2 - 0.2, d.y + d.h / 2, 0.4, d.h);
    post(d.at + d.w / 2 + 0.2, d.y + d.h / 2, 0.4, d.h);
    post(d.at, d.y + d.h + 0.2, d.w + 0.8, 0.4);
  }
}

function drawProp(gb: GB, p: SiteProp): void {
  const hex = PROP[p.kind];
  gb.at(p.x, p.y, p.z, p.rot);
  if (p.kind === 'heap') {
    // A blunt pyramid.
    const [w, d, h] = [p.w / 2, p.d / 2, p.h];
    const lo: P3[] = [[-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d]];
    const hi = lo.map(([x, , z]): P3 => [x * 0.3, h, z * 0.3]);
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      gb.quad(lo[j], lo[k], hi[k], hi[j], hex, 0.85 + 0.1 * (k % 2));
    }
    gb.quad(hi[3], hi[2], hi[1], hi[0], hex, 1.1);
  } else if (p.kind === 'slabs') {
    const n = Math.max(1, Math.round(p.h / 0.6));
    for (let k = 0; k < n; k++) gb.box(0, (k + 0.5) * (p.h / n), 0, p.w - (k % 2) * 0.5, (p.h / n) * 0.9, p.d - ((k + 1) % 2) * 0.5, k % 2 ? hex : 0x7d6a5c);
  } else gb.box(0, p.h / 2, 0, p.w, p.h, p.d, hex);
}

const GAUGE = 0.75;

/** Flat with the ground all the way, the rails sunk flush. */
function drawTrack(gb: GB, t: SiteTrack, y: number): void {
  const len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
  const ux = (t.x1 - t.x0) / len;
  const uz = (t.z1 - t.z0) / len;
  const at = (m: number, o: number, h: number): P3 => [t.x0 + ux * m - uz * o, y + h, t.z0 + uz * m + ux * o];
  const strip = (o0: number, o1: number, h: number, hex: number) => gb.quadW(at(0, o0, h), at(0, o1, h), at(len, o1, h), at(len, o0, h), hex);
  const top = ROAD_LIFT + 0.02;
  strip(-GAUGE - 0.45, GAUGE + 0.45, top, 0x5e5a54);
  for (const g of [-GAUGE, GAUGE]) {
    strip(g - 0.1, g + 0.1, top + 0.012, 0x2e2c2a);
    strip(g - 0.04, g + 0.04, top + 0.022, 0xaab0b4);
  }
  for (const [m, id] of [[0, t.from], [len, t.to]] as const) {
    if (id >= 0) continue;
    const p = at(m, 0, 0);
    gb.at(p[0], y, p[2], Math.atan2(ux, uz));
    gb.box(0, 0.6, 0, 2.4, 1.2, 0.8, 0xb0402c);
    gb.at(0, 0, 0, 0);
  }
}

const EDGE_LOOK: Record<EdgeKind, { h: number; t: number; hex: number }> = {
  barrier: { h: 0.85, t: 0.45, hex: 0xaaa79d },
  guard: { h: 0.8, t: 0.2, hex: 0xc9a234 },
  rail: { h: 1.0, t: 0.14, hex: 0xc9a234 },
  retaining: { h: 0.8, t: 0.5, hex: 0x8b887f },
  wall: { h: 2.6, t: 0.4, hex: 0x8b887f },
};

/** The solid edge of the way along [a, b], its face on the limit. */
function drawEdge(gb: GB, stage: Stage, s: SitePlan, a: number, b: number, side: 1 | -1, kind: EdgeKind): void {
  const k = EDGE_LOOK[kind];
  const lim = side > 0 ? stage.walls!.right : stage.walls!.left;
  const at = (i: number, o: number, y: number): P3 => {
    const p = stage.sideOf(i, side, o);
    return [p.x, y, p.z];
  };
  // Along a sunken lane the wall stands on the yard's level and reaches down to the road.
  const foot = (i: number) => (kind === 'retaining' ? stage.ys[i] - 0.4 : kind === 'rail' ? stage.ys[i] - DECK_THICK : s.y - 0.3);
  const top = (i: number) => (kind === 'retaining' ? Math.max(s.y, stage.ys[i]) : stage.ys[i]) + k.h;
  // The cut's own bank is hidden under a strip of paving behind its wall.
  const wide = kind === 'retaining' ? 6.8 : k.t;
  const open = (i: number) => lim[i] >= OPEN * 0.5;
  for (let i = a; i < b; i = Math.min(b, i + 2)) {
    const j = Math.min(b, i + 2);
    if (open(i) || open(j)) continue;
    const [u, v] = [lim[i], lim[j]];
    // Across a track: a closed gate in place of the barrier.
    if (kind === 'barrier') {
      const p = at((i + j) >> 1, (u + v) / 2, 0);
      const near = s.tracks.some((t) => {
        const len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
        const [ux, uz] = [(t.x1 - t.x0) / len, (t.z1 - t.z0) / len];
        const along = (p[0] - t.x0) * ux + (p[2] - t.z0) * uz;
        return along > 0 && along < len && Math.abs((p[0] - t.x0) * -uz + (p[2] - t.z0) * ux) < 2.2;
      });
      if (near) {
        const [e, f] = [at(i, u + 0.1, 0), at(j, v + 0.1, 0)];
        for (const [h, hex] of [[0.45, 0xf0ece0], [0.75, 0xc23a2a], [1.05, 0xf0ece0]] as const) panel(gb, e[0], e[2], f[0], f[2], stage.ys[i] + h - 0.09, stage.ys[i] + h + 0.09, 0.1, hex);
        continue;
      }
    }
    // `f`: corners in the order that faces out, whichever side it is on.
    const f = (p: P3, q: P3, r: P3, t: P3, shade = 1) => (side < 0 ? gb.quadW(p, q, r, t, k.hex, shade) : gb.quadW(q, p, t, r, k.hex, shade));
    f(at(i, u, foot(i)), at(j, v, foot(j)), at(j, v, top(j)), at(i, u, top(i)));
    f(at(i, u, top(i)), at(j, v, top(j)), at(j, v + k.t, top(j)), at(i, u + k.t, top(i)), 1.12);
    if (kind === 'retaining') {
      f(at(j, v + k.t, s.y - 0.2), at(i, u + k.t, s.y - 0.2), at(i, u + k.t, top(i)), at(j, v + k.t, top(j)), 0.9);
      if (Math.min(stage.ys[i], stage.ys[j]) < s.y - 0.05) f(at(i, u + k.t, s.y + 0.05), at(j, v + k.t, s.y + 0.05), at(j, v + wide, s.y + 0.05), at(i, u + wide, s.y + 0.05), 0.95);
    } else f(at(j, v + k.t, foot(j)), at(i, u + k.t, foot(i)), at(i, u + k.t, top(i)), at(j, v + k.t, top(j)), 0.85);
  }
}

/** The structure under the raised road: slab, girders, and posts where nothing drives below. */
function drawDecks(gb: GB, stage: Stage, s: SitePlan): void {
  const W = stage.walls!;
  const hex = 0x6c7072;
  for (const [a, b] of s.decks) {
    const pt = (i: number, side: 1 | -1, y: number): P3 => {
      const p = stage.sideOf(i, side, (side > 0 ? W.right[i] : W.left[i]) + 0.14);
      return [p.x, y, p.z];
    };
    for (let i = a; i < b; i = Math.min(b, i + 2)) {
      const j = Math.min(b, i + 2);
      const [u, v] = [stage.ys[i] - DECK_THICK, stage.ys[j] - DECK_THICK];
      gb.quadW(pt(i, 1, u), pt(i, -1, u), pt(j, -1, v), pt(j, 1, v), 0x55595b);
    }
    for (let i = a + 6; i < b - 4; i += 9) {
      const h = stage.ys[i] - DECK_THICK - s.y;
      if (h < 0.5) continue;
      for (const side of [-1, 1] as const) {
        const p = pt(i, side, 0);
        // Not in the way of the road below it.
        let clear = true;
        for (let k = s.a; k <= s.b && clear; k++) {
          if (k > a - 4 && k < b + 4) continue;
          if (Math.hypot(stage.xs[k] - p[0], stage.zs[k] - p[2]) < Math.max(W.left[k] < OPEN * 0.5 ? W.left[k] : 6, W.right[k] < OPEN * 0.5 ? W.right[k] : 6) + 0.6) clear = false;
        }
        if (!clear) continue;
        gb.at(p[0], s.y, p[2], Math.atan2(stage.dxs[i], stage.dzs[i]));
        gb.box(0, h / 2 - 0.2, 0, 0.35, h + 0.4, 0.35, hex);
        gb.at(0, 0, 0, 0);
      }
    }
  }
}

/** The road up on the decks: the ground's own ribbon leaves it out (stageMesh.ts). */
function deckRoad(stage: Stage, s: SitePlan): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  const W = stage.walls!;
  for (const [a, b] of s.decks) {
    const first = pos.length / 3;
    for (let i = a; i <= b; i++) {
      const kind = stage.roadKindAt(i) ?? 'concrete';
      c.setHex(ROAD_LOOK[sealed(kind) ? kind : 'concrete'].color);
      const g = (stage.ys[Math.min(b, i + 1)] - stage.ys[Math.max(a, i - 1)]) / 2;
      const l = Math.hypot(1, g);
      for (const o of [-W.left[i], -stage.hw[i], stage.hw[i], W.right[i]]) {
        const p = stage.sideOf(i, 1, o);
        pos.push(p.x, stage.ys[i] + ROAD_LIFT, p.z);
        nor.push((-stage.dxs[i] * g) / l, 1 / l, (-stage.dzs[i] * g) / l);
        const k = Math.abs(o) > stage.hw[i] + 0.01 ? 0.7 : 1;
        col.push(c.r * k, c.g * k, c.b * k);
        uv.push(0.5 + o / 9, i / 18);
      }
      if (i === a) continue;
      const n = first + (i - a) * 4;
      // (Offsets run toward the driver's right.)
      for (let q = 0; q < 3; q++) idx.push(n - 4 + q, n - 3 + q, n + q, n - 3 + q, n + 1 + q, n + q);
    }
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
