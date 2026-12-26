// Draws the raised road of a route stage: its surface with the lines, the
// parapets, the girder and piers under it, its lamps and marker lights.

import * as THREE from 'three';
import { UNDER } from './expressway';
import { HighwayDeck } from './highway';
import { ROAD_LIFT, onGround } from './ground';
import { glowMesh, glowPiece, marker, streak } from './onsenGlow';
import { retroMaterial } from './retro';
import type { Stage } from './stage';
import { roadTexture } from './textures';

/** Deck samples per mesh. */
const SPAN = 120;
const STEP = 2;
const PARAPET = 1.05;
const PARAPET_T = 0.3;
/** How far a deck lamp's light runs along the road each way (samples); they stand 36 apart. */
const REACH = 26;
/** Depth of the deck's girder under the road. */
export const GIRDER = 1.4;

type V = [number, number, number];

/** Flat-shaded quads with a colour, and a texture position if they have one. */
export class Quads {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];

  /** Corners anticlockwise seen from the front. */
  quad(a: V, b: V, c: V, d: V, col: THREE.Color, k = 1, uv?: [number, number, number, number]): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const [u0, v0, u1, v1] = uv ?? [0, 0, 0, 0];
    const put = (p: V, u: number, v: number) => {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(col.r * k, col.g * k, col.b * k);
      this.uv.push(u, v);
    };
    put(a, u0, v0);
    put(b, u1, v0);
    put(c, u1, v1);
    put(a, u0, v0);
    put(c, u1, v1);
    put(d, u0, v1);
  }

  /** A box along (dx, dz), `w` across and `l` long. */
  turned(x: number, z: number, dx: number, dz: number, w: number, l: number, y0: number, y1: number, col: THREE.Color): void {
    const p = (a: number, c: number, y: number): V => [x + dx * a * l * 0.5 + dz * c * w * 0.5, y, z + dz * a * l * 0.5 - dx * c * w * 0.5];
    const ring: [number, number][] = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
    for (let k = 0; k < 4; k++) {
      const [a, c] = ring[k];
      const [e, f] = ring[(k + 1) % 4];
      this.quad(p(a, c, y0), p(e, f, y0), p(e, f, y1), p(a, c, y1), col);
    }
    this.quad(p(1, -1, y1), p(1, 1, y1), p(-1, 1, y1), p(-1, -1, y1), col);
  }

  mesh(mat: THREE.Material): THREE.Mesh | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return new THREE.Mesh(g, mat);
  }
}

/** An upright wall `t` thick following the road at `off(i)` out on one side, inner face on that line. */
function ribbonWall(q: Quads, stage: Stage, side: number, a: number, b: number, off: (i: number) => number, t: number, lo: (i: number) => number, hi: (i: number) => number, col: THREE.Color): void {
  const at = (i: number, o: number, y: number): V => [stage.xs[i] - stage.dzs[i] * side * o, y, stage.zs[i] + stage.dxs[i] * side * o];
  const face = (p: V, r: V, s: V, u: V, k = 1) => (side > 0 ? q.quad(p, r, s, u, col, k) : q.quad(r, p, u, s, col, k));
  const cap = (i: number, way: number) => {
    const o = off(i);
    const c: V[] = [at(i, o, lo(i)), at(i, o + t, lo(i)), at(i, o + t, hi(i)), at(i, o, hi(i))];
    if (way * side > 0) q.quad(c[1], c[0], c[3], c[2], col);
    else q.quad(c[0], c[1], c[2], c[3], col);
  };
  for (let i = a; i < b; ) {
    const j = Math.min(b, i + STEP);
    const [oi, oj] = [off(i), off(j)];
    face(at(j, oj, lo(j)), at(i, oi, lo(i)), at(i, oi, hi(i)), at(j, oj, hi(j)));
    face(at(i, oi + t, lo(i)), at(j, oj + t, lo(j)), at(j, oj + t, hi(j)), at(i, oi + t, hi(i)), 0.9);
    face(at(j, oj, hi(j)), at(i, oi, hi(i)), at(i, oi + t, hi(i)), at(j, oj + t, hi(j)));
    i = j;
  }
  cap(a, -1);
  cap(b, 1);
}

/** The raised road: surface with its lines, parapets, girder (solid down to the ground at the ramps' feet), piers. */
export function addDeck(root: THREE.Object3D, stage: Stage, evening: number): void {
  const E = stage.express;
  if (!E) return;
  // (An expressway of both directions is drawn by highwayMesh.ts: only the ramps before and after it are left.)
  const runs: [number, number][] = E instanceof HighwayDeck ? [[E.a, E.first], [E.first + E.laid.marks.length - 1, E.b]] : [[E.a, E.b]];
  for (const [a, b] of runs) if (b - a > 4) deckRun(root, stage, evening, a, b);
}

function deckRun(root: THREE.Object3D, stage: Stage, evening: number, first: number, last: number): void {
  const city = stage.city;
  if (!city || !stage.walls) return;
  const b = stage.biome;
  const wet = b.wet ?? 0;
  const top = onGround(retroMaterial({ map: roadTexture(b.seed + 1, 'tarmac'), texGain: 1.65, reflect: Math.max(0.05, wet * 0.5), spec: 0.1 + wet * 0.7, gloss: 40 }), 2);
  const mat = retroMaterial();
  // On even samples, as the street's ribbon ends on one.
  const from = first - (first % STEP);
  const to = last + (last % STEP);
  const road = new THREE.Color(b.roadColor);
  const line = new THREE.Color(0xdcdcd4);
  const conc = new THREE.Color(0xa6a7a8);
  const dark = new THREE.Color(0x7c7e82);
  const yAt = (i: number, off: number) => stage.ys[i] - stage.bank[i] * off; // off toward side +1
  const W = (i: number) => stage.walls!.right[i];
  for (let a = from; a < to; a += SPAN) {
    const z = Math.min(to, a + SPAN);
    const q = new Quads();
    const s = new Quads();
    for (let i = a; i < z; i += STEP) {
      const j = Math.min(to, i + STEP);
      // Columns across: edge lines, two dashed lane lines (three lanes).
      const cols = (k: number) => {
        const h = stage.hw[k];
        const e = h - 0.45;
        const l = h / 3;
        return [-W(k), -e - 0.08, -e + 0.08, -l - 0.07, -l + 0.07, l - 0.07, l + 0.07, e - 0.08, e + 0.08, W(k)];
      };
      const p = cols(i);
      const r = cols(j);
      const at = (k: number, o: number): V => [stage.xs[k] - stage.dzs[k] * o, yAt(k, o) + ROAD_LIFT, stage.zs[k] + stage.dxs[k] * o];
      const dash = ((i - from) / STEP) % 6 < 2 && i > first + 60 && j < last - 60;
      for (let c = 0; c < p.length - 1; c++) {
        const paint = c === 1 || c === 7 || ((c === 3 || c === 5) && dash);
        // A joint in the surface every 30 m, a little darker in the wheel tracks.
        const k = paint ? 1 : ((i - from) / STEP) % 15 === 0 ? 0.82 : c === 4 ? 1 : 0.95;
        const u = (o: number) => o / (2 * W(i)) + 0.5;
        q.quad(at(i, p[c]), at(i, p[c + 1]), at(j, r[c + 1]), at(j, r[c]), paint ? line : road, k, [u(p[c]), i / 18, u(p[c + 1]), j / 18]);
      }
    }
    // Under it: a girder, or a solid ramp near the ground.
    const base = (i: number) => (stage.ys[i] - city.y < UNDER + GIRDER ? city.y - 0.3 : stage.ys[i] - GIRDER);
    for (const side of [-1, 1]) {
      const lo = (i: number) => yAt(i, side * W(i)) - 0.02;
      ribbonWall(s, stage, side, a, z, W, PARAPET_T, lo, (i) => lo(i) + PARAPET, conc);
      // The girder's side hangs flush under it: no slit to see through.
      ribbonWall(s, stage, side, a, z, W, PARAPET_T, base, lo, dark);
    }
    for (let i = a; i < z; i += STEP) {
      const j = Math.min(to, i + STEP);
      if (base(i) < city.y || base(j) < city.y) continue;
      const at = (k: number, o: number): V => [stage.xs[k] - stage.dzs[k] * o, base(k), stage.zs[k] + stage.dxs[k] * o];
      s.quad(at(i, -W(i)), at(i, W(i)), at(j, W(j)), at(j, -W(j)), dark, 0.8);
    }
    const m = q.mesh(top);
    if (m) root.add(m);
    const n = s.mesh(mat);
    if (n) root.add(n);
  }
  // Piers, their beams under the girder, and lamps on the parapet.
  const q = new Quads();
  const heads = new Quads();
  const done = new Set<number>();
  for (const p of city.piers) {
    if (p.i < first || p.i > last) continue;
    const [dx, dz] = [stage.dxs[p.i], stage.dzs[p.i]];
    q.turned(p.x, p.z, dx, dz, p.r * 1.7, p.r * 1.7, city.y - 0.2, p.top, conc);
    if (done.has(p.i)) continue;
    done.add(p.i);
    // The beam reaches as far as the outer leg on each side.
    const offs = city.piers.filter((o) => o.i === p.i).map((o) => o.off);
    const lo = Math.min(-W(p.i) - 0.1, ...offs.map((o) => o - 0.7));
    const hi = Math.max(W(p.i) + 0.1, ...offs.map((o) => o + 0.7));
    const mid = (lo + hi) / 2;
    q.turned(stage.xs[p.i] - dz * mid, stage.zs[p.i] + dx * mid, dx, dz, hi - lo, 1.5, p.top - 0.7, p.top + 0.12, conc);
  }
  const lampCol = new THREE.Color(evening > 0.3 ? 0xffd9a0 : 0xc8c8c4);
  const pole = new THREE.Color(0x5a5c62);
  const shine = () => {
    const g = glowMesh(b);
    if (g) root.add(g);
  };
  for (let i = first + 50, k = 0; i < last - 40; i += 36, k++) {
    const side = k % 2 ? 1 : -1;
    const o = W(i) + 0.15;
    const x = stage.xs[i] - stage.dzs[i] * side * o;
    const z = stage.zs[i] + stage.dxs[i] * side * o;
    const y = yAt(i, side * W(i)) + PARAPET;
    const [ix, iz] = [stage.dzs[i] * side, -stage.dxs[i] * side];
    q.turned(x, z, ix, iz, 0.16, 0.16, y - 0.1, y + 6.4, pole);
    q.turned(x + ix, z + iz, ix, iz, 0.1, 2, y + 6.3, y + 6.42, pole);
    heads.turned(x + ix * 1.7, z + iz * 1.7, ix, iz, 0.3, 1, y + 6.18, y + 6.3, lampCol);
    // Its light on the road: a pool that follows the deck, and its image when wet.
    const pt = (k: number, off: number): V => [stage.xs[k] - stage.dzs[k] * off, yAt(k, off) + ROAD_LIFT + 0.02, stage.zs[k] + stage.dxs[k] * off];
    const mid = side * (W(i) - 1.6);
    // It runs into the next lamp's, so the road never goes black between them; in short pieces, to bend with it.
    for (let j = Math.max(first, i - REACH); j < Math.min(last, i + REACH); j += 6) {
      const l = Math.min(last, i + REACH, j + 6);
      const [t0, t1] = [(j - i) / REACH, (l - i) / REACH];
      // (Brightest a third of the way over from the lamp's side.)
      glowPiece([pt(j, side * (W(j) - 0.25)), pt(l, side * (W(l) - 0.25)), pt(l, 0.25 * side - side * W(l)), pt(j, 0.25 * side - side * W(j))], [[t0, -0.5], [t1, -0.5], [t1, 0.8], [t0, 0.8]], 0xff9a3c, 0.4);
      // And up the parapets' inner sides.
      for (const s of [side, -side]) {
        const up = (k: number, h: number): V => {
          const o = s * (W(k) - 0.03);
          return [stage.xs[k] - stage.dzs[k] * o, yAt(k, o) + h, stage.zs[k] + stage.dxs[k] * o];
        };
        glowPiece([up(j, 0.05), up(l, 0.05), up(l, PARAPET), up(j, PARAPET)], [[t0, -0.3], [t1, -0.3], [t1, 0.3], [t0, 0.3]], 0xff9a3c, s === side ? 0.3 : 0.42, false);
      }
    }
    // Right under the lamp a brighter spot: the rhythm of the lamps going by.
    for (let j = i - 10; j < i + 10; j += 5) {
      const [t0, t1] = [(j - i) / 10, (j + 5 - i) / 10];
      const far = side * (W(i) - 9.5);
      glowPiece([pt(j, side * (W(j) - 0.25)), pt(j + 5, side * (W(j + 5) - 0.25)), pt(j + 5, far), pt(j, far)], [[t0, -0.7], [t1, -0.7], [t1, 1], [t0, 1]], 0xffb866, 0.5);
    }
    if (wet > 0.15) {
      const c = pt(i, mid);
      const s = (stage.ys[i + 4] - stage.ys[i - 4]) / 8;
      streak(c[0], c[1], c[2], 0.6, 16, 0xffbe70, 0.6 * wet, [s * stage.dxs[i], s * stage.dzs[i]]);
    }
    if (k % 6 === 5) shine();
  }
  // Marker lights along the parapets' tops: white on the left, amber on the right, closer together in bends.
  for (let i = first + 4, n = 0; i < last - 4; n++) {
    for (const side of [-1, 1]) {
      const o = side * (W(i) + 0.1);
      marker(stage.xs[i] - stage.dzs[i] * o, yAt(i, o) + PARAPET + 0.12, stage.zs[i] + stage.dxs[i] * o, 0.32, side < 0 ? 0xf4f6ff : 0xffa030, 0.95);
    }
    const turn = Math.abs(stage.dxs[Math.min(last, i + 12)] - stage.dxs[i]) + Math.abs(stage.dzs[Math.min(last, i + 12)] - stage.dzs[i]);
    i += turn > 0.06 ? 8 : 16;
    if (n % 20 === 19) shine();
  }
  shine();
  const m = q.mesh(mat);
  if (m) root.add(m);
  const h = heads.mesh(retroMaterial({ unlit: evening > 0.3 }));
  if (h) root.add(h);
}
