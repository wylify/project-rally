// Draws a route stage's raised road (deck, parapets, piers) and puts together
// the city round it: cityKit.ts plans what stands where, cityGround.ts lays the
// streets, cityHouses.ts, cityProps.ts and cityCars.ts draw it, square by
// square, a few draw calls each.

import * as THREE from 'three';
import { SURF, surfaceAtlas } from './atlas';
import { WHITE, artSheet, facadeAtlas } from './cityArt';
import { drawVehicle } from './cityCars';
import { addCityGround } from './cityGround';
import { Sheet, drawPart, drawScreen, drawSign, type Sink } from './cityHouses';
import type { CityKit, SmallThing } from './cityKit';
import { SMALL_KNOCK, drawClosure, drawLamp, drawPole, drawSmall } from './cityProps';
import { drawGarden, drawOldHouse, drawSite, oldKit } from './cityOld';
import { UNDER } from './expressway';
import { ROAD_LIFT, onGround } from './ground';
import { knock } from './knock';
import { mulberry32 } from './noise';
import { evening, glowMesh, glowPiece, marker, streak } from './onsenGlow';
import { cityNight, retroMaterial, streetGlow } from './retro';
import type { Stage } from './stage';
import { GB } from './structures';
import { broadleafCards, roadTexture } from './textures';

/** Side of the squares the city is merged in, near the road and far off (m). */
const CHUNK = 160;
const FAR_CHUNK = 320;
/** Deck samples per mesh. */
const SPAN = 120;
const STEP = 2;
const PARAPET = 1.05;
const PARAPET_T = 0.3;
/** How far a deck lamp's light runs along the road each way (samples); they stand 36 apart. */
const REACH = 26;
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

/** What is built together: a square of the city, four draw calls or so. */
interface Chunk {
  walls: Sheet;
  art: Sheet;
  gb: GB;
  /** Lamp heads and lit bits: they go into the art sheet's mesh. */
  win: GB;
  loose: GB;
  small: { t: SmallThing; start: number; count: number }[];
}

export function addCity(root: THREE.Object3D, stage: Stage): void {
  const plan = stage.city;
  const kit = plan?.kit;
  if (!plan || !kit || !stage.walls) return;
  const b = stage.biome;
  const lit = evening(b);
  const night = lit > 0.3;
  const wet = b.wet ?? 0;
  const { city } = kit;
  /** Tokyo after dark (cityKit.ts `evening`); Hong Kong is bright enough as it is. */
  const neon = night && city === 'tokyo';
  cityNight.value.set(lit * 1.25, 0.12 + (neon ? 0.42 : 0.34) * Math.min(1, lit * 1.2));
  streetGlow.value.set(neon ? 0.5 * lit * lit : 0, plan.y, 14);
  selfLit.value = night ? 0.45 + 0.5 * lit : 0.12;
  glowMesh(b); // (leaves none over from somewhere else)

  addCityGround(root, stage, neon);

  const { map, glow } = facadeAtlas();
  const wallMat = retroMaterial({ atlas: map, city: glow, texGain: 1.6, street: neon });
  const artMat = retroMaterial({ map: artSheet(city), texGain: 1, self: selfLit, selfTop: !night ? 0 : lit * (neon ? 0.5 : 0.72) });
  const solidMat = retroMaterial({ atlas: surfaceAtlas(), street: neon });
  const groundY = plan.ground;
  const chunks = new Map<string, Chunk>();
  const chunk = (x: number, z: number, size: number): Chunk => {
    const key = `${size},${Math.floor(x / size)},${Math.floor(z / size)}`;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = { walls: new Sheet(), art: new Sheet(), gb: new GB(), win: new GB(), loose: new GB(), small: [] }));
    return c;
  };
  // Light cards are collected in one list, so each kind of thing is drawn chunk by chunk.
  const work = new Map<Chunk, (() => void)[]>();
  const into = (x: number, z: number, size: number, f: (c: Chunk, k: Sink) => void) => {
    const c = chunk(x, z, size);
    let l = work.get(c);
    if (!l) work.set(c, (l = []));
    l.push(() => f(c, { city, walls: c.walls, art: c.art, gb: c.gb, ground: groundY, wet, neon }));
  };
  for (const p of kit.parts)
    into(p.x, p.z, p.lod === 2 ? FAR_CHUNK : CHUNK, (c, k) => {
      if (p.kind === 'old') drawOldHouse(oldKit(c.gb, c.win, stage, b, night), p, plan.sampleAt(p.x, p.z));
      else if (p.kind === 'garden') drawGarden(oldKit(c.gb, c.win, stage, b, night), p, plan.sampleAt(p.x, p.z));
      else drawPart(k, p);
    });
  for (const s of plan.sites) into(s.x, s.z, CHUNK, (c) => drawSite(oldKit(c.gb, c.win, stage, b, night), s));
  for (const s of kit.signs) into(s.wx, s.wz, CHUNK, (_c, k) => drawSign(k, s, s.over ? stage.ys[s.i] + ROAD_LIFT : null));
  if (neon) {
    for (const s of kit.evening.signs) into(s.wx, s.wz, CHUNK, (_c, k) => drawSign(k, s, null));
    for (const s of kit.evening.screens) into(s.x, s.z, CHUNK, (_c, k) => drawScreen(k, s));
  }
  for (const c of kit.closures) into(c.x, c.z, CHUNK, (_c, k) => drawClosure(k, stage, c));
  for (const v of kit.vehicles) into(v.x, v.z, CHUNK, (c) => drawVehicle(c.gb, c.win, night, city, v));
  for (const l of kit.lamps) into(l.x, l.z, CHUNK, (c, k) => drawLamp(k, c.win, l, night, groundY));
  for (const l of plan.lamps) into(l.x, l.z, CHUNK, (c, k) => drawLamp(k, c.win, { x: l.x, y: groundY(l.x, l.z), z: l.z, dx: Math.sin(l.rot), dz: Math.cos(l.rot), arm: 1.2, h: 5.2, wall: false }, night, groundY));
  kit.poles.forEach((p, i) => into(p.x, p.z, CHUNK, (_c, k) => drawPole(k, kit, i)));
  kit.small.forEach((t, i) =>
    into(t.x, t.z, CHUNK, (c) => {
      const start = c.loose.pos.length / 3;
      drawSmall(c.loose, t, i);
      c.small.push({ t, start, count: c.loose.pos.length / 3 - start });
    }),
  );
  const put = (g: THREE.BufferGeometry | null, mat: THREE.Material): THREE.Mesh | null => {
    if (!g) return null;
    const m = new THREE.Mesh(g, mat);
    root.add(m);
    return m;
  };
  for (const [c, l] of work) {
    for (const f of l) f();
    lampsInto(c.art, c.win);
    put(c.walls.geometry(true), wallMat);
    put(c.art.geometry(false), artMat);
    put(c.gb.geometry(), solidMat);
    const loose = put(c.loose.geometry(), solidMat);
    if (loose) for (const s of c.small) knock.add(root, SMALL_KNOCK[s.t.kind], { x: s.t.x, y: s.t.y, z: s.t.z, rot: s.t.rot, s: 1 }, [{ mesh: loose, index: -1, range: { start: s.start, count: s.count } }]);
    const cards = glowMesh(b);
    if (cards) root.add(cards);
  }
  addTrees(root, stage, kit);
  addZebras(root, stage, kit);

  // Across both ends of the driven road.
  const q = new Quads();
  const paints = [new THREE.Color(0xd0402a), new THREE.Color(0xeceae2)];
  for (const i of [stage.walls.from, stage.walls.to]) {
    const s = i === stage.walls.from ? -1 : 1;
    const w = stage.walls.left[i] + stage.walls.right[i] + 0.6;
    const n = Math.round(w / 1.6);
    const [dx, dz] = [stage.dxs[i], stage.dzs[i]];
    for (let k = 0; k < n; k++) {
      const o = ((k + 0.5) / n - 0.5) * w;
      const [x, z] = [stage.xs[i] + dx * s * 0.25 - dz * o, stage.zs[i] + dz * s * 0.25 + dx * o];
      q.turned(x, z, dx, dz, w / n - 0.05, 0.5, stage.ys[i] - 0.4, stage.ys[i] + 0.35, paints[k % 2]);
      q.turned(x, z, dx, dz, w / n - 0.05, 0.26, stage.ys[i] + 0.35, stage.ys[i] + 1, paints[k % 2]);
    }
  }
  const ends = q.mesh(retroMaterial());
  if (ends) root.add(ends);
  addDeck(root, stage, lit);
}

/** How much signs and shop windows shine by themselves. */
const selfLit = { value: 0 };

/** Triangles of plain bright colour, on the art sheet's white corner: no draw call of their own. */
function lampsInto(art: Sheet, win: GB): void {
  const [u, v] = WHITE;
  const p = win.pos;
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz] = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2], p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
    const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    const o = art.pos.length / 3;
    for (let k = 0; k < 9; k++) {
      art.pos.push(p[i + k]);
      art.nor.push(n[k % 3] / l);
      art.col.push(win.col[i + k]);
    }
    art.uv.push(u, v, u, v, u, v);
    art.cell.push(0, 0, 0);
    art.idx.push(o, o + 1, o + 2);
  }
}

/** Trees on the terraces, in gardens and squares: crossed cards. */
function addTrees(root: THREE.Object3D, stage: Stage, kit: CityKit): void {
  const list = kit.parts.filter((p) => p.kind === 'terrace');
  if (!list.length && !kit.trees.length) return;
  const cards = broadleafCards(stage.biome, false);
  const sheets = cards.map(() => new Sheet());
  const tree = (x: number, y: number, z: number, h: number, w: number, a: number, k: number, card: number) => {
    for (const t of [a, a + Math.PI / 2]) {
      const [c, d] = [Math.cos(t) * w, Math.sin(t) * w];
      sheets[card].quad([[x - c, y, z - d], [x + c, y, z + d], [x + c, y + h, z + d], [x - c, y + h, z - d]], [0, 1, 0], [0, 0, 1, 1], 0xffffff, k);
    }
  };
  for (const t of kit.trees) tree(t.x, t.y - 0.05, t.z, 6 * t.s, 2.2 * t.s, t.s * 40, 0.95, Math.floor(t.s * 100) % sheets.length);
  for (const p of list) {
    const r = mulberry32(p.seed);
    const n = Math.max(2, Math.round((p.hx * p.hz) / 14));
    const wide = p.hx > p.hz;
    for (let i = 0; i < n; i++) {
      const [t, q] = [((i + 0.5) / n) * 2 - 1, r() - 0.5];
      const [u, o] = wide ? [t * Math.max(0, p.hx - 2), Math.max(0, p.hz - 3) * q] : [Math.max(0, p.hx - 3) * q, t * Math.max(0, p.hz - 2)];
      const [x, z] = [p.x + p.fz * u + p.fx * o, p.z - p.fx * u + p.fz * o];
      const [h, w, a, k] = [5.5 + r() * 3, 2 + r() * 0.8, r() * 3, 0.85 + r() * 0.25];
      tree(x, p.y + p.h - 0.2, z, h, w, a, k, Math.floor(r() * sheets.length));
    }
  }
  sheets.forEach((s, i) => {
    const g = s.geometry(false);
    if (g) root.add(new THREE.Mesh(g, retroMaterial({ map: cards[i], alphaTest: true, side: THREE.DoubleSide, texGain: 1.2 })));
  });
}

/** Zebra crossings: bars along the road, on its surface. */
function addZebras(root: THREE.Object3D, stage: Stage, kit: CityKit): void {
  const g = new GB();
  g.surf = SURF.CONCRETE;
  for (const i of kit.zebras) {
    const n = Math.floor((stage.hw[i] * 2 - 0.6) / 0.9);
    const p = (k: number, o: number): V => [stage.xs[k] - stage.dzs[k] * o, stage.ys[k] - stage.bank[k] * o + ROAD_LIFT + 0.006, stage.zs[k] + stage.dxs[k] * o];
    for (let s = 0; s < n; s++) {
      const o = (s - (n - 1) / 2) * 0.9;
      for (let k = i - 2; k < i + 2; k++) g.paveW(p(k, o - 0.22), p(k, o + 0.22), p(k + 1, o + 0.22), p(k + 1, o - 0.22), 0xd8d6cc);
    }
  }
  const geo = g.geometry();
  const wet = stage.biome.wet ?? 0;
  if (geo) root.add(new THREE.Mesh(geo, onGround(retroMaterial({ atlas: surfaceAtlas(), reflect: Math.max(0.03, wet * 0.4), spec: 0.05 + wet * 0.6, gloss: 40 }), 3.5)));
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
  const shine = () => {
    const g = glowMesh(b);
    if (g) root.add(g);
  };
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
    // Its light on the road: a pool that follows the deck, and its image when wet.
    const pt = (k: number, off: number): V => [stage.xs[k] - stage.dzs[k] * off, yAt(k, off) + ROAD_LIFT + 0.02, stage.zs[k] + stage.dxs[k] * off];
    const mid = side * (W(i) - 1.6);
    // It runs into the next lamp's, so the road never goes black between them; in short pieces, to bend with it.
    for (let j = Math.max(E.a, i - REACH); j < Math.min(E.b, i + REACH); j += 6) {
      const l = Math.min(E.b, i + REACH, j + 6);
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
  for (let i = E.a + 4, n = 0; i < E.b - 4; n++) {
    for (const side of [-1, 1]) {
      const o = side * (W(i) + 0.1);
      marker(stage.xs[i] - stage.dzs[i] * o, yAt(i, o) + PARAPET + 0.12, stage.zs[i] + stage.dxs[i] * o, 0.32, side < 0 ? 0xf4f6ff : 0xffa030, 0.95);
    }
    const turn = Math.abs(stage.dxs[Math.min(E.b, i + 12)] - stage.dxs[i]) + Math.abs(stage.dzs[Math.min(E.b, i + 12)] - stage.dzs[i]);
    i += turn > 0.06 ? 8 : 16;
    if (n % 20 === 19) shine();
  }
  shine();
  const m = q.mesh(mat);
  if (m) root.add(m);
  const h = heads.mesh(retroMaterial({ unlit: evening > 0.3 }));
  if (h) root.add(h);
}
