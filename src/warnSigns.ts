// Warnings on the paved roads where people live: an advance sign ahead of a
// sharp bend or a side street, small chevron boards round the outside of a
// tight town corner where the rally's big ones found no room, and in Japan
// characters painted down the lane. Signs are a red-rimmed triangle in Europe,
// a yellow triangle in the industrial lands, a yellow diamond in Japan.
//
// Worked out from the finished road when its scenery is built, so no landscape
// is generated any differently: no random rolls, nothing solid, and the signs
// fall over when driven into.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Biome } from './biomes';
import type { Fabric, FabricIndex } from './fabric';
import { Drape, onGround, type DV, type HeightSource } from './ground';
import { registerKnockKind, knock } from './knock';
import { retroMaterial } from './retro';
import { evenGround, SIGN_GROUND } from './roadside';
import { roadStyle, type RoadStyle } from './railTrim';
import type { Obstacle, PaceNote, Prop, Rail, Bridge } from './stage';
import type { RoadKind, Span } from './features';
import { colorGeo, instanced, type Inst } from './stageMesh';
import { makeCanvas, toTexture } from './textures';
import type { YardPlan } from './yards';

/** What the warnings are read from: the fixed stage or the endless road. */
export interface WarnRoad extends HeightSource {
  readonly biome: Biome;
  xs: ArrayLike<number>;
  zs: ArrayLike<number>;
  ys: ArrayLike<number>;
  dxs: ArrayLike<number>;
  dzs: ArrayLike<number>;
  heightAt(x: number, z: number): number;
  halfAt(i: number): number;
  distanceToRoad(x: number, z: number): number;
  obstaclesNear(x: number, z: number, out: Obstacle[]): Obstacle[];
  roadKindAt?(i: number): RoadKind | null;
  tunnels: Span[];
  bridges?: Bridge[];
  yards: YardPlan | null;
  fabricIndex: FabricIndex;
}

export interface WarnSource {
  road: WarnRoad;
  /** Samples [lo, hi) whose warnings are drawn now. */
  lo: number;
  hi: number;
  /** The corner calls from a little before `lo` to `hi`. */
  notes: PaceNote[];
  fabrics: Fabric[];
  /** The village of an old landscape (samples), if there is one. */
  town: [number, number] | null;
  /** What the road already carries: nothing is put on top of it. */
  props: Prop[];
  rails: Rail[];
}

export type Symbol = 'left' | 'right' | 'hairpinL' | 'hairpinR' | 'junction';

export interface Warning {
  kind: 'sign' | 'chevron' | 'paint';
  x: number;
  z: number;
  rot: number;
  i: number;
  symbol?: Symbol;
  dir?: -1 | 1;
  text?: string;
}

/** Advance signs no closer together than this (m); junction signs much further. */
const SIGN_GAP = 70;
const JUNCTION_GAP = 220;

export const isSharp = (n: PaceNote): boolean => !n.kind && (n.severity <= 3 || n.shape === 'hairpin' || n.shape === 'acute' || n.shape === 'square');

export function planWarnings(src: WarnSource): Warning[] {
  const { road, lo, hi, notes, fabrics, town } = src;
  const b = road.biome;
  const style = roadStyle(b);
  const n = road.xs.length;
  const out: Warning[] = [];
  const paved = (i: number) => (road.roadKindAt?.(i) ?? b.roadKind) === 'tarmac';
  const inTown = (i: number) => {
    if (!b.family) return !!town && i >= town[0] - 40 && i <= town[1] + 20;
    let front = 0;
    for (const f of fabrics) for (const p of f.plots) if (p.row === 0 && p.density >= 0.42 && p.kind !== 'field' && Math.abs(p.i - i) < 45) front++;
    return front >= 3;
  };
  const tmp: Obstacle[] = [];
  const clear = (x: number, z: number, i: number): boolean => {
    if (road.distanceToRoad(x, z) < road.halfAt(i) + 0.6) return false;
    if (road.tunnels.some((t) => i > t.a - 8 && i < t.b + 8)) return false;
    if (road.bridges?.some((br) => Math.abs(br.i - i) < br.half + 6 || (br.over !== undefined && Math.abs(br.over - i) < br.half + 14))) return false;
    if (road.yards?.footbridges.some((f) => Math.abs(f.i - i) < 16)) return false;
    // Off the side streets, their mouths and the buildings.
    if (road.fabricIndex.townFront(x, z, 1.5, true) || road.fabricIndex.covers(x, z, 0.1)) return false;
    for (const o of road.obstaclesNear(x, z, tmp)) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + 0.45) ** 2) return false;
    if (src.props.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 6)) return false;
    if (src.rails.some((r) => r.pts.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 2.2))) return false;
    if (out.some((w) => w.kind !== 'paint' && (w.x - x) ** 2 + (w.z - z) ** 2 < 16)) return false;
    return evenGround(road, x, z, i, SIGN_GROUND);
  };
  /** The first clear spot beside samples `at` on `side`, then across the road. */
  const spot = (at: number[], side: number, offs: number[]): { x: number; z: number; i: number; side: number } | null => {
    for (const s of [side, -side])
      for (const i of at) {
        if (i < 1 || i >= n - 1) continue;
        for (const off of offs) {
          const o = road.halfAt(i) + off;
          const x = road.xs[i] - road.dzs[i] * s * o;
          const z = road.zs[i] + road.dxs[i] * s * o;
          if (clear(x, z, i)) return { x, z, i, side: s };
        }
      }
    return null;
  };
  /** Facing whoever comes up the road towards sample i. */
  const facing = (x: number, z: number, i: number) => {
    const k = Math.max(0, i - 26);
    return Math.atan2(road.xs[k] - x, road.zs[k] - z);
  };
  // Signs stand on the near side of the road: left where they drive on the left.
  const near = style === 'japan' ? -1 : 1;
  const paint = (i: number, text: string) => {
    if (style !== 'japan' || b.groundKind === 'snow' || i < 2 || i >= n - 12 || i < lo || i >= hi) return;
    if (road.halfAt(i) < 2.5 || !paved(i) || road.bridges?.some((br) => Math.abs(br.i - i) < br.half + 12)) return;
    if (road.tunnels.some((t) => i > t.a - 12 && i < t.b + 4)) return;
    out.push({ kind: 'paint', x: road.xs[i], z: road.zs[i], rot: 0, i, text });
  };

  let last = -Infinity;
  for (const note of [...notes].sort((a, c) => a.index - c.index)) {
    if (!isSharp(note)) continue;
    const mid = note.index + (note.length >> 1);
    if (mid >= n - 1 || !inTown(mid) || !paved(mid)) continue;
    const first = note.index - last >= SIGN_GAP;
    last = note.index;
    if (note.index >= lo && note.index < hi) {
      if (first) {
        const p = spot([40, 34, 48, 28, 56, 22].map((k) => note.index - k), near, [1.1, 1.8, 0.8]);
        const hair = note.severity <= 1 || note.shape === 'hairpin';
        const symbol: Symbol = hair ? (note.dir < 0 ? 'hairpinL' : 'hairpinR') : note.dir < 0 ? 'left' : 'right';
        if (p) out.push({ kind: 'sign', x: p.x, z: p.z, i: p.i, rot: facing(p.x, p.z, p.i), symbol });
        paint(note.index - 22, '徐行');
      }
      // Small boards round the outside, where no big one stands.
      const outside = -note.dir;
      for (const k of [-8, 0, 8]) {
        const i = Math.max(1, Math.min(n - 2, mid + k));
        const o = road.halfAt(i) + 1.2;
        const cx = road.xs[i] - road.dzs[i] * outside * o;
        const cz = road.zs[i] + road.dxs[i] * outside * o;
        if (src.props.some((q) => q.kind === 'chevron' && (q.x - cx) ** 2 + (q.z - cz) ** 2 < 49)) continue;
        for (const off of [0.9, 1.4, 2]) {
          const d = road.halfAt(i) + off;
          const x = road.xs[i] - road.dzs[i] * outside * d;
          const z = road.zs[i] + road.dxs[i] * outside * d;
          if (!clear(x, z, i)) continue;
          out.push({ kind: 'chevron', x, z, i, rot: facing(x, z, i), dir: note.dir });
          break;
        }
      }
    }
  }

  // Side streets: a crossroads sign ahead of one now and then.
  const streets = fabrics.flatMap((f) => f.streets).filter((s) => s.run && !s.run.drop).sort((a, c) => a.i - c.i);
  let crossing = -Infinity;
  for (const s of streets) {
    if (s.i - crossing < JUNCTION_GAP || !paved(s.i)) continue;
    crossing = s.i;
    if (s.i < lo || s.i >= hi) continue;
    const p = spot([32, 40, 26, 48].map((k) => s.i - k), near, [1.1, 1.8, 0.8]);
    if (!p) continue;
    out.push({ kind: 'sign', x: p.x, z: p.z, i: p.i, rot: facing(p.x, p.z, p.i), symbol: 'junction' });
    if (!out.some((w) => w.kind === 'paint' && Math.abs(w.i - (s.i - 20)) < 30)) paint(s.i - 20, '止まれ');
  }
  return out;
}

// ------------------------------------------------------------------ pictures

const textures = new Map<string, THREE.Texture>();
function texture(key: string, w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.Texture {
  let t = textures.get(key);
  if (!t) {
    const [c, ctx] = makeCanvas(w, h);
    draw(ctx);
    textures.set(key, (t = toTexture(c, false)));
  }
  return t;
}

const poly = (c: CanvasRenderingContext2D, pts: number[][], fill: string) => {
  c.fillStyle = fill;
  c.beginPath();
  pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
};

/** A sign face on a clear ground: the land's shape with the warning on it. */
function signTexture(style: RoadStyle, symbol: Symbol): THREE.Texture {
  return texture(`sign-${style}-${symbol}`, 128, 128, (c) => {
    if (style === 'japan') {
      poly(c, [[64, 1], [127, 64], [64, 127], [1, 64]], '#1a1a1c');
      poly(c, [[64, 8], [120, 64], [64, 120], [8, 64]], '#f4c20c');
    } else {
      poly(c, [[64, 3], [127, 118], [1, 118]], style === 'industrial' ? '#1a1a1c' : '#c8202a');
      poly(c, [[64, 24], [108, 106], [20, 106]], style === 'industrial' ? '#f4c20c' : '#f4f2ea');
    }
    c.save();
    // The triangle's room is lower and smaller than the diamond's.
    c.translate(64, style === 'japan' ? 64 : 80);
    const k = style === 'japan' ? 1 : 0.66;
    c.scale(symbol === 'left' || symbol === 'hairpinL' ? -k : k, k);
    c.strokeStyle = c.fillStyle = '#17171a';
    c.lineWidth = 12;
    c.lineJoin = 'round';
    c.beginPath();
    if (symbol === 'junction') {
      c.moveTo(0, 34);
      c.lineTo(0, -34);
      c.moveTo(-32, 0);
      c.lineTo(32, 0);
      c.stroke();
    } else if (symbol === 'left' || symbol === 'right') {
      c.moveTo(-12, 34);
      c.lineTo(-12, 4);
      c.quadraticCurveTo(-12, -16, 14, -16);
      c.stroke();
      poly(c, [[12, -32], [34, -16], [12, 0]], '#17171a');
    } else {
      c.moveTo(-16, 34);
      c.lineTo(-16, -10);
      c.arc(0, -10, 16, Math.PI, 0);
      c.lineTo(16, 10);
      c.stroke();
      poly(c, [[0, 8], [32, 8], [16, 32]], '#17171a');
    }
    c.restore();
  });
}

/** A small board with one arrowhead, pointing right. */
function plateTexture(style: RoadStyle): THREE.Texture {
  return texture(`plate-${style}`, 64, 64, (c) => {
    c.fillStyle = style === 'europe' ? '#c8202a' : '#f4c20c';
    c.fillRect(0, 0, 64, 64);
    poly(c, [[10, 6], [30, 6], [56, 32], [30, 58], [10, 58], [36, 32]], style === 'europe' ? '#f4f2ea' : '#17171a');
  });
}

/** Characters down the lane, the first furthest away (the top of the picture). */
function paintTexture(text: string): THREE.Texture {
  return texture(`paint-${text}`, 64, 96 * text.length, (c) => {
    c.fillStyle = '#e6e6dc';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold 56px "Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif';
    [...text].forEach((ch, k) => {
      c.save();
      // Drawn tall, so it reads from a car.
      c.translate(32, 96 * k + 48);
      c.scale(1, 1.6);
      c.fillText(ch, 0, 2);
      c.restore();
    });
  });
}

const materials = new Map<THREE.Texture, THREE.Material>();
function material(tex: THREE.Texture): THREE.Material {
  let m = materials.get(tex);
  if (!m) materials.set(tex, (m = retroMaterial({ map: tex, texGain: 1, side: THREE.DoubleSide, retro: true, alphaTest: true })));
  return m;
}
const paintMaterials = new Map<THREE.Texture, THREE.Material>();

registerKnockKind('warning', { r: 0.4, h: 2.3, mass: 12, fling: 0.9 });
let postMat: THREE.Material | undefined;

/** Plans and draws the warnings of one stretch into `root`. */
export function addWarnings(root: THREE.Group, src: WarnSource): void {
  const list = planWarnings(src);
  if (!list.length) return;
  const road = src.road;
  const style = roadStyle(road.biome);
  const at = (w: Warning): Inst => ({ x: w.x, y: road.heightAt(w.x, w.z), z: w.z, rot: w.rot, s: 1 });
  postMat ??= retroMaterial();
  const boards = (items: Warning[], face: THREE.BufferGeometry, tex: THREE.Texture, high: number) => {
    const inst = items.map(at);
    const post = colorGeo(new THREE.BoxGeometry(0.08, high + 0.3, 0.08).translate(0, (high - 0.3) / 2, -0.03), 0x6a6a70);
    const faces = instanced(root, face, material(tex), inst, 300);
    const posts = instanced(root, post, postMat!, inst, 300);
    inst.forEach((it, i) => knock.add(root, 'warning', it, [faces[i], posts[i]]));
  };
  for (const symbol of ['left', 'right', 'hairpinL', 'hairpinR', 'junction'] as const) {
    const items = list.filter((w) => w.kind === 'sign' && w.symbol === symbol);
    if (items.length) boards(items, colorGeo(new THREE.PlaneGeometry(1, 1).translate(0, 1.85, 0.03), 0xffffff), signTexture(style, symbol), 1.6);
  }
  for (const dir of [-1, 1]) {
    const items = list.filter((w) => w.kind === 'chevron' && w.dir === dir);
    if (!items.length) continue;
    const plane = new THREE.PlaneGeometry(0.62, 0.62).translate(0, 1.15, 0.03);
    if (dir < 0) {
      const uv = plane.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    boards(items, mergeGeometries([colorGeo(plane, 0xffffff)])!, plateTexture(style), 1.1);
  }
  // Paint, draped on the lane that comes up to it (on the left, in Japan).
  for (const text of ['徐行', '止まれ']) {
    const items = list.filter((w) => w.kind === 'paint' && w.text === text);
    if (!items.length) continue;
    const drape = new Drape(road, 0.035, [3, 2], 0.015);
    for (const w of items) {
      const len = 2.8 * text.length;
      const half = Math.min(0.7, road.halfAt(w.i) * 0.24);
      const centre = -road.halfAt(w.i) * 0.5;
      const v = (s: number, o: number, u: number): DV => {
        const k = Math.floor(w.i + s);
        const f = w.i + s - k;
        const x = road.xs[k] + (road.xs[k + 1] - road.xs[k]) * f;
        const z = road.zs[k] + (road.zs[k + 1] - road.zs[k]) * f;
        return { x: x - road.dzs[k] * (centre + o), z: z + road.dxs[k] * (centre + o), a: [1, 1, 1, u, s / len] };
      };
      for (let s = 0; s < len - 1e-3; s += len / 8) {
        const e = s + len / 8;
        drape.tri(v(s, -half, 0), v(s, half, 1), v(e, -half, 0));
        drape.tri(v(s, half, 1), v(e, half, 1), v(e, -half, 0));
      }
    }
    const tex = paintTexture(text);
    let mat = paintMaterials.get(tex);
    if (!mat) paintMaterials.set(tex, (mat = onGround(retroMaterial({ map: tex, texGain: 1, alphaTest: true, side: THREE.DoubleSide }), 3)));
    root.add(new THREE.Mesh(drape.geometry(['color', 'uv']), mat));
  }
}
