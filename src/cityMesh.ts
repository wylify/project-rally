// Puts together the city round a route stage's road (its raised part is cityDeck.ts's): cityKit.ts plans what stands where, cityGround.ts lays the
// streets, cityHouses.ts, cityProps.ts and cityCars.ts draw it, square by
// square, a few draw calls each.

import * as THREE from 'three';
import { SURF, surfaceAtlas } from './atlas';
import { WHITE, artSheet, facadeAtlas } from './cityArt';
import { drawVehicle } from './cityCars';
import { Quads, addDeck } from './cityDeck';
import { addCityGround } from './cityGround';
import { Sheet, drawPart, drawScreen, drawSign, type Sink } from './cityHouses';
import type { CityKit, CityPart, SmallThing } from './cityKit';
import { SMALL_KNOCK, drawClosure, drawLamp, drawPole, drawSmall } from './cityProps';
import { addHill } from './cityPeak';
import { addTramway } from './cityTram';
import { drawGarden, drawOldHouse, drawSite, oldKit } from './cityOld';
import { ROAD_LIFT, onGround } from './ground';
import { HighwayDeck } from './highway';
import { addHighway } from './highwayMesh';
import { knock } from './knock';
import { mulberry32 } from './noise';
import { evening, glowMesh } from './onsenGlow';
import { drawMast, scrambleBars } from './cityLandmarks';
import { cityNight, retroMaterial, streetGlow } from './retro';
import type { Stage } from './stage';
import { GB } from './structures';
import { broadleafCards } from './textures';

/** Side of the squares the city is merged in, near the road and far off (m). */
const CHUNK = 160;
const FAR_CHUNK = 320;

type V = [number, number, number];
/** What is built together: a square of the city, four draw calls or so. */
interface Chunk {
  walls: Sheet;
  art: Sheet;
  gb: GB;
  /** Lamp heads and lit bits: they go into the art sheet's mesh. */
  win: GB;
  loose: GB;
  small: { t: SmallThing; start: number; count: number }[];
  /** Its middle, and whether what is in it (but for the walls) may be left out far from the camera. */
  x: number;
  z: number;
  near: boolean;
}

/** How a building is drawn on each graphics setting: LOW keeps shops with depth only on the fronts along the driven street,
 *  ULTRA LOW paints them; the rows behind go flat sooner. */
function detail(p: CityPart, level: number): CityPart {
  let lod = p.lod;
  if (level === 1) lod = lod === 0 && !p.faces.some((f) => f.role === 'road' && f.seen) ? 1 : lod === 1 && Math.min(...p.faces.map((f) => (f.seen ? f.near : 1e9))) > 28 ? 2 : lod;
  else if (level === 2) lod = lod === 0 ? 1 : 2;
  return lod === p.lod ? p : { ...p, lod };
}
/** Parked vehicles further from the driven road than this are drawn plain (m). */
const PLAIN_FROM = [24, 13, 9];
/** Signs, balconies, vehicles and all else that is not a wall is drawn up to this far from the camera; its light half as far again (m). */
const DETAIL_TO = [480, 330, 210];

/** Something drawn only when the camera is within `far` of the middle of its square. */
function upTo(m: THREE.Object3D, x: number, z: number, far: number, y = 0): THREE.LOD {
  const l = new THREE.LOD();
  l.position.set(x, y, z);
  m.position.set(-x, -y, -z);
  l.addLevel(m, 0);
  l.addLevel(new THREE.Object3D(), far, 0.04);
  return l;
}

/** `level`: 0 HIGH, 1 LOW, 2 ULTRA LOW. What stands where is the same on all of them. */
export function addCity(root: THREE.Object3D, stage: Stage, level = 0): void {
  const plan = stage.city;
  const kit = plan?.kit;
  if (!plan || !kit || !stage.walls) return;
  const b = stage.biome;
  const lit = evening(b);
  const night = lit > 0.3;
  const wet = b.wet ?? 0;
  const { city } = kit;
  /** Tokyo after dark (cityKit.ts `evening`); Hong Kong's own signs are enough. */
  const neon = night && city === 'tokyo';
  // Both throw their colours back at walls and pavement.
  const street = night;
  cityNight.value.set(lit * 1.25, 0.12 + (neon ? 0.42 : 0.34) * Math.min(1, lit * 1.2));
  streetGlow.value.set(neon ? 0.5 * lit * lit : night ? HK_GLOW * lit * lit : 0, plan.y, 14);
  selfLit.value = night ? 0.45 + 0.5 * lit : 0.12;
  glowMesh(b); // (leaves none over from somewhere else)

  addCityGround(root, stage, street);

  const { map, glow } = facadeAtlas();
  const wallMat = retroMaterial({ atlas: map, city: glow, texGain: 1.6, street });
  const artMat = retroMaterial({ map: artSheet(city), texGain: 1, self: selfLit, selfTop: !night ? 0 : lit * (neon ? 0.5 : 0.72) });
  const solidMat = retroMaterial({ atlas: surfaceAtlas(), street });
  const groundY = plan.ground;
  const snow = b.groundKind === 'snow';
  const chunks = new Map<string, Chunk>();
  const chunk = (x: number, z: number, size: number): Chunk => {
    const key = `${size},${Math.floor(x / size)},${Math.floor(z / size)}`;
    let c = chunks.get(key);
    if (!c) chunks.set(key, (c = { walls: new Sheet(), art: new Sheet(), gb: new GB(), win: new GB(), loose: new GB(), small: [], x: (Math.floor(x / size) + 0.5) * size, z: (Math.floor(z / size) + 0.5) * size, near: size === CHUNK }));
    return c;
  };
  // Light cards are collected in one list, so each kind of thing is drawn chunk by chunk.
  const work = new Map<Chunk, (() => void)[]>();
  const into = (x: number, z: number, size: number, f: (c: Chunk, k: Sink) => void) => {
    const c = chunk(x, z, size);
    let l = work.get(c);
    if (!l) work.set(c, (l = []));
    // (Walls are few triangles and seen from afar: they go together in large squares.)
    const { walls } = chunk(x, z, FAR_CHUNK);
    l.push(() => f(c, { city, walls, art: c.art, gb: c.gb, ground: groundY, wet, neon, snow, level }));
  };
  for (const own of kit.parts) {
    const p = detail(own, level);
    into(p.x, p.z, p.lod === 2 || p.kind === 'old' || p.kind === 'garden' ? FAR_CHUNK : CHUNK, (c, k) => {
      if (p.kind === 'old') drawOldHouse(oldKit(c.gb, c.win, stage, b, night), p, plan.sampleAt(p.x, p.z));
      else if (p.kind === 'garden') drawGarden(oldKit(c.gb, c.win, stage, b, night), p, plan.sampleAt(p.x, p.z));
      else drawPart(k, p);
    });
  }
  for (const s of plan.sites) if (s.kind !== 'view') into(s.x, s.z, FAR_CHUNK, (c) => drawSite(oldKit(c.gb, c.win, stage, b, night), s));
  for (const s of kit.signs) into(s.wx, s.wz, CHUNK, (_c, k) => drawSign(k, s, s.over ? stage.ys[s.i] + ROAD_LIFT : null));
  for (const s of kit.screens) into(s.x, s.z, CHUNK, (_c, k) => drawScreen(k, s));
  if (neon) {
    // (On ULTRA LOW every second one.)
    kit.evening.signs.forEach((s, i) => level > 1 && i % 2 ? 0 : into(s.wx, s.wz, CHUNK, (_c, k) => drawSign(k, s, null)));
    for (const s of kit.evening.screens) into(s.x, s.z, CHUNK, (_c, k) => drawScreen(k, s));
  }
  for (const c of kit.closures) into(c.x, c.z, CHUNK, (_c, k) => drawClosure(k, stage, c));
  for (const v of kit.vehicles) into(v.x, v.z, CHUNK, (c) => {
    const i = plan.sampleAt(v.x, v.z);
    drawVehicle(c.gb, c.win, night, city, v, Math.hypot(stage.xs[i] - v.x, stage.zs[i] - v.z) > PLAIN_FROM[level]);
  });
  // (On a hillside road a pool lies in the road's plane: the land beside it falls away.)
  const plane = (x: number, z: number) => {
    const i = plan.hill ? stage.nearestIndex(x, z) : -1;
    if (i < 3 || i > stage.length - 4 || plan.districts[i] !== 'upper' || stage.distanceToRoad(x, z) > 9) return groundY;
    const up = (stage.ys[i + 3] - stage.ys[i - 3]) / 6;
    return (px: number, pz: number) => stage.ys[i] + ((px - stage.xs[i]) * stage.dxs[i] + (pz - stage.zs[i]) * stage.dzs[i]) * up;
  };
  for (const l of kit.lamps) into(l.x, l.z, CHUNK, (c, k) => drawLamp(k, c.win, l, night, plane(l.x, l.z)));
  for (const l of plan.lamps) into(l.x, l.z, CHUNK, (c, k) => drawLamp(k, c.win, { x: l.x, y: groundY(l.x, l.z), z: l.z, dx: Math.sin(l.rot), dz: Math.cos(l.rot), arm: 1.2, h: 5.2, wall: false }, night, groundY));
  kit.poles.forEach((p, i) => into(p.x, p.z, CHUNK, (_c, k) => drawPole(k, kit, i)));
  kit.small.forEach((t, i) =>
    into(t.x, t.z, CHUNK, (c) => {
      const start = c.loose.pos.length / 3;
      drawSmall(c.loose, t, i);
      c.small.push({ t, start, count: c.loose.pos.length / 3 - start });
    }),
  );
  const put = (g: THREE.BufferGeometry | null, mat: THREE.Material, to: THREE.Object3D = root): THREE.Mesh | null => {
    if (!g) return null;
    const m = new THREE.Mesh(g, mat);
    to.add(m);
    return m;
  };
  // (On a mountain the distance is measured from where the square lies, not from the level of the sea.)
  const high = (c: Chunk) => (plan.hill ? groundY(c.x, c.z) : 0);
  for (const [c, l] of work) {
    for (const f of l) f();
    lampsInto(c.art, c.win);
    const hold = c.near ? new THREE.Group() : null;
    if (hold) root.add(upTo(hold, c.x, c.z, DETAIL_TO[level], high(c)));
    put(c.art.geometry(false), artMat, hold ?? root);
    put(c.gb.geometry(), solidMat, hold ?? root);
    const loose = put(c.loose.geometry(), solidMat, hold ?? root);
    if (loose) for (const s of c.small) knock.add(root, SMALL_KNOCK[s.t.kind], { x: s.t.x, y: s.t.y, z: s.t.z, rot: s.t.rot, s: 1 }, [{ mesh: loose, index: -1, range: { start: s.start, count: s.count } }]);
    const cards = glowMesh(b);
    if (cards) root.add(c.near ? upTo(cards, c.x, c.z, DETAIL_TO[level] * 1.5, high(c)) : cards);
  }
  for (const c of chunks.values()) put(c.walls.geometry(true), wallMat);
  for (const s of plan.sites) {
    if (s.kind !== 'mast') continue;
    const [g, win] = [new GB(), new GB()];
    drawMast(g, win, s, night);
    for (const m of [put(g.geometry(), retroMaterial({ atlas: surfaceAtlas(), lift: 0.4, self: { value: night ? 1 : 0 } })), put(win.geometry(), retroMaterial({ unlit: true }))]) if (m) m.name = 'mast';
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
  addTramway(root, stage, night);
  addHill(root, stage, lit);
  const own = glowMesh(b);
  if (own) root.add(own);
  addDeck(root, stage, lit);
  if (stage.express instanceof HighwayDeck) addHighway(root, stage, stage.express, lit, { walls: wallMat, art: artMat, solid: solidMat, bright: lampsInto, level });
}

/** Street light thrown back in Hong Kong, before cityLife moves it up the hill with the car (cityLife.ts). */
export const HK_GLOW = 0.42;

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
  const crossings = new Set(stage.city!.sites.filter((s) => s.kind === 'scramble').map((s) => s.i));
  const bar = (along: number, o: number, half: number, lift: number) => {
    const e = (q: number, off: number): V => {
      const [i, t] = [Math.floor(q), q - Math.floor(q)];
      const [x, z] = [stage.xs[i] * (1 - t) + stage.xs[i + 1] * t, stage.zs[i] * (1 - t) + stage.zs[i + 1] * t];
      return [x - stage.dzs[i] * off, stage.ys[i] - stage.bank[i] * off + ROAD_LIFT + 0.006 + lift, z + stage.dxs[i] * off];
    };
    g.paveW(e(along - half, o - 0.22), e(along - half, o + 0.22), e(along + half, o + 0.22), e(along + half, o - 0.22), 0xd8d6cc);
  };
  for (const i of kit.zebras) {
    if (crossings.has(i)) {
      scrambleBars(i, stage.hw[i], bar);
      continue;
    }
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
