// Draws a route stage's raised road (deck, parapets, piers) and a stand-in for
// the city round it: gray boxes with a plain window grid (cityBlocks.ts plans
// them). The deck is meant to stay; the boxes, cars and lamps are what the
// megacity kit (package C2) replaces.

import * as THREE from 'three';
import type { CityLot } from './cityBlocks';
import { UNDER } from './expressway';
import { ROAD_LIFT, onGround } from './ground';
import { mulberry32 } from './noise';
import { retroMaterial } from './retro';
import type { Stage } from './stage';
import { makeCanvas, roadTexture, toTexture } from './textures';

/** Side of the squares the city is merged in: each is a draw call or two (m). */
const CHUNK = 220;
/** Deck samples per mesh. */
const SPAN = 120;
const STEP = 2;
/** A window bay is this wide and a storey this high (m); the texture holds BAYS x BAYS. */
const BAY = 3.2;
const BAYS = 8;
const PARAPET = 1.05;
const PARAPET_T = 0.3;
/** Depth of the deck's girder under the road. */
const GIRDER = 1.4;

type V = [number, number, number];

/** Flat-shaded quads with a colour, and a texture position if they have one. */
class Quads {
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

  /** An upright box square to the world, without its underside. */
  box(x: number, z: number, hx: number, hz: number, y0: number, y1: number, col: THREE.Color, top = col, bay = 0, grow = 0): void {
    const X = hx + grow;
    const Z = hz + grow;
    const p = (sx: number, sz: number, y: number): V => [x + sx * X, y, z + sz * Z];
    const wall = (ax: number, az: number, bx: number, bz: number, w: number) => {
      const n = bay ? Math.max(1, Math.round((w * 2) / bay)) : 0;
      this.quad(p(ax, az, y0), p(bx, bz, y0), p(bx, bz, y1), p(ax, az, y1), col, 1, bay ? [0, 0, n / BAYS, Math.round((y1 - y0) / bay) / BAYS] : undefined);
    };
    wall(-1, 1, 1, 1, hx);
    wall(1, 1, 1, -1, hz);
    wall(1, -1, -1, -1, hx);
    wall(-1, -1, -1, 1, hz);
    if (!grow) this.quad(p(-1, 1, y1), p(1, 1, y1), p(1, -1, y1), p(-1, -1, y1), top);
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

/** BAYS x BAYS windows: dark glass in pale wall, or (lit) only the lit panes on nothing. */
function windows(lit: boolean, share: number): THREE.Texture {
  const S = 256;
  const c = S / BAYS;
  const [cv, ctx] = makeCanvas(S, S);
  const r = mulberry32(77);
  if (!lit) {
    ctx.fillStyle = '#b4b4b4';
    ctx.fillRect(0, 0, S, S);
  }
  for (let j = 0; j < BAYS; j++)
    for (let i = 0; i < BAYS; i++) {
      const on = r();
      const warm = r();
      if (lit) {
        if (on > share) continue;
        ctx.fillStyle = warm < 0.6 ? '#ffd890' : warm < 0.85 ? '#fff2d0' : '#c8e0ff';
      } else ctx.fillStyle = on < 0.3 ? '#5a626c' : '#4a525c';
      ctx.fillRect(i * c + c * 0.2, j * c + c * 0.25, c * 0.6, c * 0.5);
    }
  return toTexture(cv);
}

export function addCity(root: THREE.Object3D, stage: Stage): void {
  const city = stage.city;
  if (!city) return;
  const b = stage.biome;
  const evening = b.evening ?? (b.night ? 1 : 0);
  const plain = retroMaterial();
  const add = (q: Quads, mat: THREE.Material) => {
    const m = q.mesh(mat);
    if (m) root.add(m);
  };

  // ---- the streets between the blocks (the driven road is laid over them), and paving on the blocks
  {
    const q = new Quads();
    const pave = new THREE.Color(0x85858a);
    const lines = (axis: 'x' | 'z') => city.streets.filter((s) => s.axis === axis).sort((p, r) => p.at - r.at);
    const X = lines('z');
    const Z = lines('x');
    for (let a = 0; a + 1 < X.length; a++)
      for (let c = 0; c + 1 < Z.length; c++) {
        const [x0, x1, z0, z1] = [X[a].at + X[a].half, X[a + 1].at - X[a + 1].half, Z[c].at + Z[c].half, Z[c + 1].at - Z[c + 1].half];
        q.quad([x0, city.y + 0.012, z1], [x1, city.y + 0.012, z1], [x1, city.y + 0.012, z0], [x0, city.y + 0.012, z0], pave, 0.94 + 0.12 * ((a * 7 + c * 3) % 5) / 4);
      }
    const col = new THREE.Color(b.roadColor).multiplyScalar(0.92);
    const y = city.y + 0.012;
    for (const s of city.streets) {
      const [lo, hi] = s.axis === 'z' ? [city.box[2], city.box[3]] : [city.box[0], city.box[1]];
      const n = Math.ceil((hi - lo) / 40);
      for (let k = 0; k < n; k++) {
        const p = lo + ((hi - lo) * k) / n;
        const e = lo + ((hi - lo) * (k + 1)) / n;
        const [x0, x1, z0, z1] = s.axis === 'z' ? [s.at - s.half, s.at + s.half, p, e] : [p, e, s.at - s.half, s.at + s.half];
        q.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], col);
      }
    }
    add(q, onGround(retroMaterial(), 1));
  }

  // ---- gray boxes
  {
    const cells = new Map<string, CityLot[]>();
    for (const l of city.lots) {
      const key = `${Math.floor(l.x / CHUNK)},${Math.floor(l.z / CHUNK)}`;
      const list = cells.get(key);
      if (list) list.push(l);
      else cells.set(key, [l]);
    }
    const wall = retroMaterial({ map: windows(false, 0), texGain: 1.4 });
    const glow = evening > 0.1 ? onGround(retroMaterial({ map: windows(true, 0.42 * evening), alphaTest: true, unlit: true, texGain: 1 }), 1) : null;
    const col = new THREE.Color();
    const roof = new THREE.Color(0x6c6c70);
    const white = new THREE.Color(0xffffff);
    for (const list of cells.values()) {
      const q = new Quads();
      const lit = new Quads();
      for (const l of list) {
        const t = 0.62 + ((l.seed % 97) / 97) * 0.36;
        col.setRGB(t, t * 0.99, t * (0.96 + ((l.seed % 13) / 13) * 0.07));
        q.box(l.x, l.z, l.hx, l.hz, city.y - 0.2, city.y + l.h, col, roof, BAY);
        if (glow && !l.low) lit.box(l.x, l.z, l.hx, l.hz, city.y - 0.2, city.y + l.h, white, white, BAY, 0.03);
      }
      add(q, wall);
      if (glow) add(lit, glow);
    }
  }

  // ---- barriers along the driven streets where no building closes them
  if (stage.walls) {
    const q = new Quads();
    const conc = new THREE.Color(0xb4b2ac);
    const band = new THREE.Color(0xd06a2a);
    for (const r of city.barriers) {
      const edge = r.side < 0 ? stage.walls.left : stage.walls.right;
      ribbonWall(q, stage, r.side, r.a, r.b, (i) => edge[i], 0.35, () => city.y - 0.1, () => city.y + 0.75, conc);
      ribbonWall(q, stage, r.side, r.a, r.b, (i) => edge[i], 0.35, () => city.y + 0.75, () => city.y + 1, band);
    }
    // Across both ends.
    for (const i of [stage.walls.from, stage.walls.to]) {
      const s = i === stage.walls.from ? -1 : 1;
      q.turned(stage.xs[i] + stage.dxs[i] * s * 0.2, stage.zs[i] + stage.dzs[i] * s * 0.2, stage.dxs[i], stage.dzs[i], (stage.walls.left[i] + stage.walls.right[i]) + 0.6, 0.4, city.y - 0.1, city.y + 1, band);
    }
    add(q, plain);
  }

  // ---- lamps and parked cars under the deck
  {
    const q = new Quads();
    const heads = new Quads();
    const pole = new THREE.Color(0x4a4c52);
    const lampCol = new THREE.Color(evening > 0.3 ? 0xffe2a8 : 0xc8c8c4);
    for (const l of city.lamps) {
      const dx = Math.sin(l.rot);
      const dz = Math.cos(l.rot);
      q.box(l.x, l.z, 0.07, 0.07, city.y, city.y + 5.2, pole);
      heads.turned(l.x + dx * 0.8, l.z + dz * 0.8, dx, dz, 0.3, 1, city.y + 5.1, city.y + 5.25, lampCol);
    }
    const paints = [0xd8d8d4, 0x2c2e34, 0x8a8e96, 0x8a2a26, 0x2a4a7a, 0xe8e6de].map((h) => new THREE.Color(h));
    const glass = new THREE.Color(0x20262e);
    for (const c of city.cars) {
      const dx = Math.sin(c.rot);
      const dz = Math.cos(c.rot);
      q.turned(c.x, c.z, dx, dz, 1.7, 4.1, city.y + 0.25, city.y + 0.85, paints[c.seed % paints.length]);
      q.turned(c.x - dx * 0.2, c.z - dz * 0.2, dx, dz, 1.5, 2.1, city.y + 0.85, city.y + 1.4, glass);
    }
    add(q, plain);
    add(heads, retroMaterial({ unlit: evening > 0.3 }));
  }
  addDeck(root, stage, evening);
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
function addDeck(root: THREE.Object3D, stage: Stage, evening: number): void {
  const E = stage.express;
  const city = stage.city;
  if (!E || !city || !stage.walls) return;
  const b = stage.biome;
  const wet = b.wet ?? 0;
  const top = onGround(retroMaterial({ map: roadTexture(b.seed + 1, 'tarmac'), texGain: 1.65, reflect: Math.max(0.05, wet * 0.5), spec: 0.1 + wet * 0.7, gloss: 40 }), 2);
  const mat = retroMaterial();
  // On even samples, as the street's ribbon ends on one.
  const from = E.a - (E.a % STEP);
  const to = E.b + (E.b % STEP);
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
      const dash = ((i - from) / STEP) % 6 < 2 && i > E.a + 60 && j < E.b - 60;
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
  for (let i = E.a + 50, k = 0; i < E.b - 40; i += 36, k++) {
    const side = k % 2 ? 1 : -1;
    const o = W(i) + 0.15;
    const x = stage.xs[i] - stage.dzs[i] * side * o;
    const z = stage.zs[i] + stage.dxs[i] * side * o;
    const y = yAt(i, side * W(i)) + PARAPET;
    const [ix, iz] = [stage.dzs[i] * side, -stage.dxs[i] * side];
    q.turned(x, z, ix, iz, 0.16, 0.16, y - 0.1, y + 6.4, pole);
    q.turned(x + ix, z + iz, ix, iz, 0.1, 2, y + 6.3, y + 6.42, pole);
    heads.turned(x + ix * 1.7, z + iz * 1.7, ix, iz, 0.3, 1, y + 6.18, y + 6.3, lampCol);
  }
  const m = q.mesh(mat);
  if (m) root.add(m);
  const h = heads.mesh(retroMaterial({ unlit: evening > 0.3 }));
  if (h) root.add(h);
}
