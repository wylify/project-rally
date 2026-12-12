// The menus' backdrop: small dioramas, one per landscape, each a stretch
// of road with the chosen car parked in the middle and the camera slowly
// circling it. Always daytime; the weather is rolled for the place.
//
// Built to be cheap: one terrain mesh (fine near the car, coarse out to the
// mountains), one road ribbon, trees from one card texture, and a little
// grass and stone. A scene is built a step per frame so the menu never
// stalls, and everything is let go when a run starts.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Biome, Season } from './biomes';
import { biomeById } from './tracks';
import { applySeason, SEASON_LABEL } from './seasons';
import { applyConditions, conditionsFor, randomWeather, TIME_LABEL, WEATHER_LABEL } from './weather';
import type { TimeOfDay } from './weather';
import { buildJungleKit, jungleAsCards } from './jungleTree';
import { buildSky, colorGeo, crossCard, instanced, instancedCards, instancedJungle, placeMerged, rockGeometry, treeCardTextures, TREE_DIM, TREE_WIND } from './stageMesh';
import { setTreeRoad } from './nipponTrees';
import type { CardInst, Inst, Species } from './stageMesh';
import { retroMaterial } from './retro';
import type { RetroPipeline } from './retro';
import { onGround, ROAD_LIFT } from './ground';
import { ROCKINESS } from './stage';
import { fbm, mulberry32, smoothstep } from './noise';
import * as T from './textures';
import { Precip } from './precip';
import { viewSize } from './fullscreen';
import type { CarModel } from './cars/model';

/** Height of the car's origin above the ground it stands on. */
export const PARK_Y = -0.58;
const HALF = 3.6; // road half width
/** Ground level under the road (its surface is at PARK_Y). */
const BASE = PARK_Y - ROAD_LIFT;

export interface SceneSpec {
  name: string;
  biome: string;
  season: Season;
  /** Road shape: heading at the far ends (rad) and how it turns ('s' or a 'u' bend). */
  turn: number;
  shape: 's' | 'u';
  /** Rise (+) or fall (-) of the road away from the car (m). */
  dip: number;
  /** The sea on this side of the road (1 or -1). */
  sea?: number;
  /** Open ground instead of a road (trail mode): no road ribbon or marker
   *  posts, the ground flat at the wheels, and a worn strip of `soil` about
   *  `half` metres either side of the middle. `wear` 0..1 is how worn. */
  offRoad?: { half: number; wear: number; soil: number };
  seed: number;
}

export const MENU_SCENES: SceneSpec[] = [
  { name: 'PINE FOREST', biome: 'forest', season: 'summer', turn: 0.45, shape: 'u', dip: 5, seed: 11 },
  { name: 'ALPINE PASS', biome: 'alpine', season: 'winter', turn: -0.55, shape: 's', dip: -6, seed: 23 },
  { name: 'DESERT CANYON', biome: 'desert', season: 'summer', turn: 0.3, shape: 's', dip: 3, seed: 37 },
  { name: 'TUSCAN HILLS', biome: 'tuscany', season: 'autumn', turn: -0.5, shape: 'u', dip: 7, seed: 41 },
  { name: 'RAINFOREST', biome: 'jungle', season: 'summer', turn: 0.5, shape: 's', dip: 4, seed: 53 },
  { name: 'PALM BEACH', biome: 'beach', season: 'summer', turn: -0.35, shape: 'u', dip: 2, sea: 1, seed: 67 },
  // Era 2 (0.28 and 0.29): the industrial and Japanese lands, in their best seasons.
  { name: 'RUST YARDS', biome: 'ironworks', season: 'autumn', turn: 0.4, shape: 's', dip: 2, seed: 71 },
  { name: 'DOCKLANDS', biome: 'docks', season: 'summer', turn: -0.3, shape: 'u', dip: 1, sea: 1, seed: 83 },
  { name: 'SAKURA PASS', biome: 'touge', season: 'spring', turn: 0.5, shape: 'u', dip: 6, seed: 97 },
  { name: 'SAKURA VALLEY', biome: 'sakura', season: 'spring', turn: -0.4, shape: 's', dip: 3, seed: 101 },
];

const DAY: TimeOfDay[] = ['morning', 'noon', 'noon', 'golden'];

/** Textures shared by the scenes while the menus are open (they are slow to paint). */
const texCache = new Map<string, THREE.Texture>();
function cachedTex(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = texCache.get(key);
  if (!t) texCache.set(key, (t = make()));
  return t;
}

/** The road's centre line: x and heading for each z (2 m apart, z from -Z_END). */
const Z_END = 900;
const Z_STEP = 2;

class Road {
  xs: Float32Array;
  hs: Float32Array;
  constructor(spec: SceneSpec) {
    const n = (Z_END * 2) / Z_STEP + 1;
    this.xs = new Float32Array(n);
    this.hs = new Float32Array(n);
    const L = 110;
    const head = (z: number) => {
      const t = z / L;
      return spec.shape === 's' ? spec.turn * Math.tanh(t * Math.abs(t)) : spec.turn * Math.tanh(t * t) * Math.sign(t);
    };
    const mid = (n - 1) / 2;
    this.hs[mid] = head(0);
    for (let k = mid + 1; k < n; k++) {
      const z = (k - mid) * Z_STEP;
      this.hs[k] = head(z);
      this.xs[k] = this.xs[k - 1] + Math.tan((this.hs[k] + this.hs[k - 1]) / 2) * Z_STEP;
    }
    for (let k = mid - 1; k >= 0; k--) {
      const z = (k - mid) * Z_STEP;
      this.hs[k] = head(z);
      this.xs[k] = this.xs[k + 1] - Math.tan((this.hs[k] + this.hs[k + 1]) / 2) * Z_STEP;
    }
  }
  private at(arr: Float32Array, z: number): number {
    const f = Math.min(arr.length - 1.001, Math.max(0, (z + Z_END) / Z_STEP));
    const i = Math.floor(f);
    return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
  }
  x(z: number): number {
    return this.at(this.xs, z);
  }
  heading(z: number): number {
    return this.at(this.hs, z);
  }
  /** Signed distance across the road (+ to the right of +z travel... i.e. +x side). */
  side(x: number, z: number): number {
    return (x - this.x(z)) * Math.cos(this.heading(z));
  }
}

/** Everything about the ground of one scene. */
class Land {
  road: Road;
  water: number | null;
  /** Half width of the road, or of an off-road scene's worn strip. */
  readonly half: number;
  constructor(
    public spec: SceneSpec,
    public b: Biome,
  ) {
    this.road = new Road(spec);
    this.half = spec.offRoad?.half ?? HALF;
    this.water = spec.sea ? BASE - Math.abs(spec.dip) - 3.2 : null;
  }
  /** Ground level of the road at distance r from the car. */
  base(r: number): number {
    // (With no road ribbon the ground itself comes up to the wheels.)
    return BASE + (this.spec.offRoad ? ROAD_LIFT : 0) + this.spec.dip * smoothstep(0, 170, r);
  }
  height(x: number, z: number): number {
    const r = Math.hypot(x, z);
    const s = this.road.side(x, z);
    const d = Math.abs(s);
    const seed = this.spec.seed;
    const amp = this.b.hilliness * 0.75;
    let hills = fbm(x / 170, z / 170, seed, 4) * amp + fbm(x / 45, z / 45, seed + 5, 2) * amp * 0.12;
    // Far ranges round the edge of the world.
    const ring = smoothstep(420, 1100, r);
    if (ring > 0) {
      const ridge = 1 - Math.abs(fbm(x / 420, z / 420, seed + 9, 3));
      hills += ring * this.b.mountains * (0.35 + 0.65 * ridge * ridge) * (this.b.mesas ? 0.6 : 0.85);
    }
    if (this.b.mesas) {
      // Flat-topped buttes: terrace the high ground.
      const step = 22;
      const q = hills / step;
      hills = (Math.floor(q) + smoothstep(0.75, 1, q - Math.floor(q))) * step;
    }
    // Gentle shoulders by the car, the land opening up further out.
    const half = this.half;
    const w = smoothstep(half + 2.5, half + 75, d);
    // (No ditches beside an off-road strip.)
    const ditch = this.spec.offRoad ? 0 : smoothstep(half + 0.6, half + 2.2, d) * smoothstep(half + 6, half + 2.5, d) * -0.35;
    let h = this.base(r) + w * hills + ditch;
    if (this.water !== null && this.spec.sea) {
      // Down to the beach and under the sea on one side.
      const out = s * this.spec.sea;
      const fall = smoothstep(half + 6, half + 70, out);
      h = h * (1 - fall) + (this.water - 6) * fall;
    }
    return h;
  }
}

/** Pieces of a built scene to dispose. */
interface Built {
  root: THREE.Group;
  owned: THREE.Texture[];
  biome: Biome;
  land: Land;
  label: string;
  sky: THREE.Object3D;
  precip: Precip | null;
}

/** Extra dressing for a scene (trail mode: ruts, smoke sticks...), run after
 *  the scene's own scenery and before its sky. Adds meshes to `root`; textures
 *  it makes go in `owned` so they are freed with the scene. A function in
 *  `root.userData.onDispose` is called first when the scene is thrown away. */
export type SceneDresser = (ctx: { spec: SceneSpec; biome: Biome; land: SceneLand; root: THREE.Group; owned: THREE.Texture[]; rnd: () => number; quality: number }) => void;

/** What a dresser may ask of a scene's land. */
export interface SceneLand {
  height(x: number, z: number): number;
  road: { x(z: number): number; heading(z: number): number };
}

function* buildScene(spec: SceneSpec, quality: number, dress?: SceneDresser): Generator<void, Built> {
  const rnd = mulberry32(spec.seed * 7919 + Math.floor(Math.random() * 1e6));
  const seasoned = applySeason(biomeById(spec.biome), spec.season);
  const time = DAY[Math.floor(rnd() * DAY.length)];
  const weather = randomWeather(seasoned, rnd);
  const cond = conditionsFor(seasoned, time, weather);
  const b = applyConditions(seasoned, cond);
  const land = new Land(spec, b);
  const off = spec.offRoad;
  const half = land.half;
  const root = new THREE.Group();
  const owned: THREE.Texture[] = [];
  const label = `${spec.name} · ${SEASON_LABEL[spec.season]} · ${TIME_LABEL[time]}${weather === 'clear' ? '' : ` · ${cond.precip ? cond.precip.toUpperCase() : WEATHER_LABEL[weather]}`}`;

  // ---- textures (the slow part; kept between scenes)
  const groundTex = cachedTex(`ground:${b.groundKind}`, () => T.groundTexture(b.groundKind, 7));
  yield;
  const dirtTex = cachedTex('dirt', () => T.dirtTexture(9));
  const rockTex = cachedTex('rock', () => T.rockTexture(10));
  yield;
  const roadTex = off ? null : cachedTex(`road:${b.roadKind}`, () => T.roadTexture(8, b.roadKind));
  yield;

  // ---- terrain: rings round the car, close together near it
  {
    const SEG = 200;
    const radii: number[] = [0];
    for (let r = 1.5; r < 1900; ) {
      radii.push(r);
      r += r < 50 ? 1.5 : r * 0.055;
    }
    const nr = radii.length;
    const n = nr * SEG;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < nr; i++)
      for (let a = 0; a < SEG; a++) {
        const ang = (a / SEG) * Math.PI * 2;
        const x = Math.sin(ang) * radii[i];
        const z = Math.cos(ang) * radii[i];
        const k = (i * SEG + a) * 3;
        pos[k] = x;
        pos[k + 1] = land.height(x, z);
        pos[k + 2] = z;
      }
    const idx: number[] = [];
    for (let i = 0; i < nr - 1; i++)
      for (let a = 0; a < SEG; a++) {
        const a2 = (a + 1) % SEG;
        const p = i * SEG + a;
        const q = i * SEG + a2;
        const r = (i + 1) * SEG + a;
        const s = (i + 1) * SEG + a2;
        idx.push(p, r, q, q, r, s);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    yield;
    const nor = geo.getAttribute('normal');
    const col = new Float32Array(n * 3);
    const mix = new Float32Array(n * 2);
    const c = new THREE.Color();
    const c2 = new THREE.Color();
    const roadC = new THREE.Color(off ? off.soil : b.roadColor);
    const sand = new THREE.Color(b.sandColor ?? 0xe6d6a8);
    const snow = new THREE.Color(0xf2f4f8);
    const rockC = new THREE.Color(b.rockColor);
    for (let v = 0; v < n; v++) {
      const x = pos[v * 3];
      const y = pos[v * 3 + 1];
      const z = pos[v * 3 + 2];
      const ny = nor.getY(v);
      c.setHex(b.groundColor).lerp(c2.setHex(b.groundColor2), smoothstep(-0.3, 0.4, fbm(x / 30, z / 30, spec.seed + 2, 3)));
      c.lerp(c2.setHex(b.groundColor3), smoothstep(0, 0.6, fbm(x / 160, z / 160, spec.seed + 3, 2)) * 0.7);
      let steep = smoothstep(0.86, 0.62, ny);
      const d = Math.abs(land.road.side(x, z));
      let dirt = smoothstep(half + 3.5, half + 0.4, d);
      if (off) dirt = smoothstep(half + 1.5, half - 0.8, d + fbm(x / 6, z / 6, spec.seed + 31, 2)) * off.wear;
      c.lerp(roadC, dirt * (off ? 0.75 : 0.35));
      if (land.water !== null && y < land.water + 2.4) {
        const k = smoothstep(land.water + 2.4, land.water + 0.6, y);
        c.lerp(sand, k);
        dirt = Math.max(dirt, k * 0.9);
        steep *= 1 - k;
      }
      if (y > b.snowLine + fbm(x / 60, z / 60, 4, 2) * 20) c.lerp(snow, smoothstep(0.55, 0.8, ny) * 0.9);
      c.lerp(rockC, steep * 0.5);
      // Slopes facing away from the sun a little darker.
      const shade = 0.82 + 0.18 * smoothstep(0.6, 1, ny);
      col[v * 3] = c.r * shade;
      col[v * 3 + 1] = c.g * shade;
      col[v * 3 + 2] = c.b * shade;
      mix[v * 2] = steep;
      mix[v * 2 + 1] = dirt;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 2));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    root.add(new THREE.Mesh(geo, retroMaterial({ map: groundTex, texGain: 1.65, terrain: { map2: dirtTex, map3: rockTex } })));
  }
  yield;

  // ---- road ribbon
  if (roadTex) {
    const pos: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const tint = new THREE.Color(b.roadColor).lerp(new THREE.Color(0xffffff), 0.35);
    let along = 0;
    let lastZ = -820;
    for (let z = -820; z <= 820; ) {
      along += Math.hypot(z - lastZ, land.road.x(z) - land.road.x(lastZ));
      lastZ = z;
      const cx = land.road.x(z);
      const hd = land.road.heading(z);
      const nx = Math.cos(hd);
      const nz = -Math.sin(hd);
      const row = pos.length / 3;
      for (const u of [0, 0.5, 1]) {
        const across = (u - 0.5) * 2 * HALF;
        const x = cx + nx * across;
        const zz = z + nz * across;
        pos.push(x, land.base(Math.hypot(x, zz)) + ROAD_LIFT, zz);
        col.push(tint.r, tint.g, tint.b);
        uv.push(u, along / 18);
      }
      if (row > 0) {
        const p = row - 3;
        idx.push(p, p + 3, p + 1, p + 1, p + 3, p + 4, p + 1, p + 4, p + 2, p + 2, p + 4, p + 5);
      }
      z += 2 + Math.abs(z) * 0.035;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const tarmac = b.roadKind === 'tarmac';
    const sheen = Math.max((b.wet ?? 0) * (tarmac ? 0.5 : 0.35), tarmac ? 0.05 : 0);
    const mat = onGround(retroMaterial({ map: roadTex, texGain: 1.65, roadEdge: true, reflect: sheen, spec: sheen * 1.4 + (tarmac ? 0.1 : 0), gloss: 40 }), 2);
    root.add(new THREE.Mesh(geo, mat));
  }

  // ---- the sea
  if (land.water !== null && b.water) {
    const geo = colorGeo(new THREE.CircleGeometry(2400, 48).rotateX(-Math.PI / 2), b.water.color);
    const m = new THREE.Mesh(geo, retroMaterial({ water: true, gloss: 1 }));
    m.position.y = land.water;
    root.add(m);
  }
  yield;

  // ---- trees
  const clearOf = (x: number, z: number, min: number): boolean => {
    // (A tall screen's camera circles about 25 m out; with no road to keep the
    // scenery back, an off-road scene leaves that room too.)
    if (Math.hypot(x, z) < (off ? 29 : 24)) return false; // the camera's circle
    if (Math.abs(land.road.side(x, z)) < min) return false;
    return true;
  };
  const steepAt = (x: number, z: number): number => {
    const dx = land.height(x + 2, z) - land.height(x - 2, z);
    const dz = land.height(x, z + 2) - land.height(x, z - 2);
    return Math.hypot(dx, dz) / 4;
  };
  const dryAt = (y: number) => land.water === null || y > land.water + 1.2;
  {
    const weights = Object.entries(b.species).filter(([, w]) => (w ?? 0) > 0) as [Species, number][];
    const total = weights.reduce((a, [, w]) => a + w, 0);
    const pick = (): Species => {
      let r = rnd() * total;
      for (const [sp, w] of weights) if ((r -= w) <= 0) return sp;
      return weights[weights.length - 1][0];
    };
    const trees: (Inst & { sp: Species })[] = [];
    const roadside = Math.round(380 * Math.min(2.2, Math.max(0.35, b.treeDensity)) * quality);
    const woods = Math.round(900 * b.forest * quality);
    for (let k = 0; k < roadside + woods; k++) {
      const far = k >= roadside;
      const zr = rnd() * 2 - 1;
      const z = Math.sign(zr) * Math.pow(Math.abs(zr), far ? 1 : 1.4) * (far ? 700 : 420);
      const side = rnd() < 0.5 ? -1 : 1;
      const d = far ? half + 30 + rnd() * 520 : half + 4 + Math.pow(rnd(), 1.3) * 160;
      const hd = land.road.heading(z);
      const x = land.road.x(z) + (side * d) / Math.max(0.5, Math.cos(hd)) + (rnd() - 0.5) * 4;
      if (!clearOf(x, z, half + 3.5)) continue;
      // Woods in patches, thicker where the land is wooded.
      if (fbm(x / 80, z / 80, spec.seed + 21, 3) < 0.12 - b.forest * 0.55) continue;
      const y = land.height(x, z);
      if (!dryAt(y) || steepAt(x, z) > 0.7) continue;
      if (y > b.snowLine + 140) continue;
      trees.push({ sp: pick(), x, y: y - 0.2, z, rot: rnd() * 6.28, s: 0.8 + rnd() * 0.5, bright: 0.8 + rnd() * 0.35 });
    }
    const texs: THREE.Texture[] = [];
    const cardsOf = new Map<Species, number[]>();
    for (const [sp] of weights) {
      if (sp === 'jungle' && !jungleAsCards()) continue;
      if (!trees.some((t) => t.sp === sp)) continue;
      const own = treeCardTextures(b, sp);
      cardsOf.set(sp, own.map((_, k) => texs.length + k));
      texs.push(...own);
    }
    const bushCard = texs.length;
    texs.push(T.shrubCard(b.seed + 9, b.groundKind === 'snow' ? 0x3a4a3a : b.season === 'autumn' ? 0x7a6a2a : 0x46682a, false));
    yield;
    const atlas = T.packCards(texs);
    for (const t of texs) t.dispose();
    owned.push(atlas.tex);
    const all: CardInst[] = [];
    const seen = new Map<Species, number>();
    const giants: Inst[] = [];
    for (const t of trees) {
      if (t.sp === 'jungle' && !jungleAsCards()) {
        giants.push(t);
        continue;
      }
      const own = cardsOf.get(t.sp)!;
      const n = seen.get(t.sp) ?? 0;
      seen.set(t.sp, n + 1);
      const [w, h] = TREE_DIM[t.sp];
      all.push({ ...t, card: atlas.rects[own[n % own.length]], w, h, wind: TREE_WIND[t.sp] });
    }
    // Undergrowth along the road.
    if (b.species.leafy || b.species.pine || b.species.jungle || b.species.cypress) {
      const nb = Math.round(160 * quality * (b.groundKind === 'snow' ? 0.4 : 1));
      for (let k = 0; k < nb; k++) {
        const z = (rnd() * 2 - 1) * 260;
        const side = rnd() < 0.5 ? -1 : 1;
        const x = land.road.x(z) + side * (half + 2.5 + Math.pow(rnd(), 1.3) * 40);
        if (Math.abs(land.road.side(x, z)) < half + 2.2) continue;
        if (off && Math.abs(Math.hypot(x, z) - 25) < 6) continue;
        const y = land.height(x, z);
        if (!dryAt(y)) continue;
        all.push({ x, y: y - 0.1, z, rot: rnd() * 6.28, s: 0.6 + rnd() * 0.7, bright: 0.75 + rnd() * 0.35, card: atlas.rects[bushCard], w: 2.4, h: 1.6, wind: 0.6 });
      }
    }
    if (giants.length) {
      const kit = buildJungleKit(b);
      owned.push(kit.crownMat.uniforms.uMap.value as THREE.Texture, kit.trunkMat.uniforms.uMap.value as THREE.Texture, kit.lianaMat.uniforms.uMap.value as THREE.Texture);
      instancedJungle(root, kit, giants, 500, (x, z) => land.height(x, z));
    }
    if (all.length) {
      const mat = retroMaterial({ map: atlas.tex, cards: true, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1 });
      setTreeRoad(null); // no road to arch over in a menu picture
      instancedCards(root, mat, all, 500);
    }
  }
  yield;

  // ---- grass and flowers by the road
  {
    const plain: Inst[] = [];
    const flowery: Inst[] = [];
    const n = Math.round(2600 * quality * b.grass);
    for (let k = 0; k < n; k++) {
      const z = (rnd() * 2 - 1) * 150;
      const side = rnd() < 0.5 ? -1 : 1;
      const reach = half + 0.7 + (rnd() < 0.3 ? 6 + rnd() * 30 : Math.pow(rnd(), 1.7) * 9);
      const x = land.road.x(z) + side * reach;
      const y = land.height(x, z);
      if (!dryAt(y)) continue;
      const it = { x, z, y: y - 0.05, rot: rnd() * 3.14, s: 0.6 + rnd() * 0.8, sy: 0.7 + rnd() * 0.6, bright: 0.62 + rnd() * 0.35 };
      if (b.flowers && rnd() < 0.18) flowery.push(it);
      else plain.push(it);
    }
    const geo = crossCard(0.8, 0.5, 2);
    const mk = (flowers: boolean, seed: number) => {
      const t = T.tuftCard(seed, b.grassColor, flowers, b.flowerColors, b.groundKind === 'snow');
      owned.push(t);
      return retroMaterial({ map: t, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1.6 });
    };
    if (plain.length) instanced(root, geo, mk(false, b.seed + 31), plain, 400);
    if (flowery.length) instanced(root, geo, mk(true, b.seed + 32), flowery, 400);
  }

  // ---- rocks
  {
    const list: Inst[] = [];
    const n = Math.round(6 + 40 * (ROCKINESS[b.id] ?? 0.4));
    for (let k = 0; k < n * 3 && list.length < n; k++) {
      const z = (rnd() * 2 - 1) * 300;
      const side = rnd() < 0.5 ? -1 : 1;
      const x = land.road.x(z) + side * (half + 3 + Math.pow(rnd(), 1.5) * 120);
      if (!clearOf(x, z, half + 2.5)) continue;
      const y = land.height(x, z);
      if (!dryAt(y + 1)) continue;
      const s = 0.5 + Math.pow(rnd(), 2) * 2.4;
      list.push({ x, z, y: y - 0.35 * s, rot: rnd() * 6.28, s, bright: 0.85 + rnd() * 0.3 });
    }
    if (list.length) instanced(root, rockGeometry(spec.seed, b.rockColor), retroMaterial({ map: rockTex, texGain: 1.6 }), list, 500);
  }

  // ---- marker posts along the edges (snow poles in winter)
  if (!off) {
    const winter = b.groundKind === 'snow';
    const h = winter ? 2.1 : 1.0;
    const body = colorGeo(new THREE.BoxGeometry(winter ? 0.07 : 0.12, h, winter ? 0.07 : 0.12).translate(0, h / 2, 0), winter ? 0xe86a1e : 0xe8e8e0);
    const band = colorGeo(new THREE.BoxGeometry(winter ? 0.08 : 0.13, 0.22, winter ? 0.08 : 0.13).translate(0, h - (winter ? 0.5 : 0.2), 0), winter ? 0x1a1a1a : 0x202020);
    const post = mergeGeometries([body, band])!;
    const at: { x: number; y: number; z: number; rot: number }[] = [];
    for (let z = -300; z <= 300; z += winter ? 18 : 30)
      for (const side of [-1, 1]) {
        if (Math.abs(z) < 14) continue;
        const x = land.road.x(z) + side * (HALF + 1.3);
        at.push({ x, z, y: land.height(x, z) - 0.15, rot: land.road.heading(z) });
      }
    const geo = placeMerged(post, at);
    if (geo) root.add(new THREE.Mesh(geo, retroMaterial()));
  }
  yield;
  if (dress) {
    dress({ spec, biome: b, land, root, owned, rnd, quality });
    yield;
  }

  // ---- sky and weather
  const sky = buildSky(b);
  root.add(sky);
  let precip: Precip | null = null;
  if (b.precip) {
    precip = new Precip();
    precip.set(b.precip, new THREE.Color(b.fog).lerp(new THREE.Color(0xffffff), 0.45));
    root.add(precip.points);
  }
  return { root, owned, biome: b, land, label, sky, precip };
}

function disposeBuilt(s: Built): void {
  // A dresser may have things of its own to let go (and keep out of the sweep below).
  (s.root.userData.onDispose as (() => void) | undefined)?.();
  s.root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
  for (const t of s.owned) t.dispose();
}

export type BackdropMode = 'home' | 'garage';

export interface BackdropFrame {
  mode: BackdropMode;
  /** Moving (orbiting, changing scenes) or one still picture. */
  live: boolean;
  /** Where on screen (px) the car should sit, clear of the menu. */
  focusX: number;
  focusY: number;
  /** The controller's camera stick, -1..1 (x: right, y: up). */
  stickX: number;
  stickY: number;
  /** Scenery amount (graphics setting). */
  quality: number;
  /** View distance factor (graphics setting). */
  reach: number;
}

/** Seconds a scene stays before the next one (moving backdrop only). */
const SCENE_TIME = 40;
const FADE = 0.6;

export class MenuBackdrop {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 3000);
  private current: Built | null = null;
  private building: { gen: Generator<void, Built>; spec: number } | null = null;
  private order: number[];
  private next = 0;
  private car: CarModel | null = null;
  private angle = 0.95;
  /** Camera height added by the player, metres. */
  private lift = 0;
  private age = 0;
  /** Camera framing, eased towards the mode's. */
  private cam = { fov: 40, dist: 9.5, height: 2, look: 0.1, fx: 0, fy: 0, set: false };
  private veil: HTMLElement;
  private tag: HTMLElement;
  private veilOn = true;
  private sinceRender = 1;
  /** A still picture needs drawing (static mode). */
  private dirty = true;
  private lastMode: BackdropMode = 'home';
  private lastW = 0;
  private lastH = 0;
  active = false;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private pipeline: RetroPipeline,
    /** Puts the scene's light and fog into the shared shader uniforms. */
    private setLook: (b: Biome) => void,
  ) {
    this.veil = document.getElementById('veil')!;
    this.tag = document.getElementById('sceneTag')!;
    // A shuffled round of all the scenes, starting anywhere.
    this.order = this.shuffled();
  }

  /** The scenes in turn (rally: MENU_SCENES) and their extra dressing, if any. */
  private scenes: SceneSpec[] = MENU_SCENES;
  private dresser: SceneDresser | undefined;

  private shuffled(): number[] {
    return this.scenes.map((_, i) => i).sort(() => Math.random() - 0.5);
  }

  /** Shows another set of scenes (the RALLY / TRAIL menus): the current one
   *  fades out and the first of the new set is built. */
  setScenes(scenes: SceneSpec[], dress?: SceneDresser): void {
    if (scenes === this.scenes && dress === this.dresser) return;
    this.scenes = scenes;
    this.dresser = dress;
    this.order = this.shuffled();
    this.next = 0;
    // Swapped at the next chance, moving backdrop or still: a scene being
    // built finishes first (so its textures are owned and freed as usual).
    this.swapPending = true;
    this.age = SCENE_TIME;
  }

  /** The scene shown is from the old set: swap it even on a still backdrop. */
  private swapPending = false;

  /** The car to show parked on the road (already posed at the origin). */
  setCar(model: CarModel | null): void {
    if (this.car && this.car !== model && this.car.root.parent === this.scene) this.scene.remove(this.car.root);
    this.car = model;
    if (model) this.scene.add(model.root);
    this.dirty = true;
  }

  /** Moves on to the next scene now (console: game.backdrop.skip()). */
  skip(): void {
    this.age = SCENE_TIME;
  }

  /** Light and fog again (after the graphics setting changed the view distance). */
  refreshLook(): void {
    if (this.current) this.setLook(this.current.biome);
    this.dirty = true;
  }

  get carModel(): CarModel | null {
    return this.car;
  }

  /** Draws the backdrop for this frame (or leaves the still picture alone). */
  update(dt: number, f: BackdropFrame): void {
    if (!this.active) {
      this.active = true;
      this.veil.classList.remove('hidden');
      if (this.current) {
        this.setLook(this.current.biome);
        this.dirty = true;
        this.tag.classList.remove('hidden');
      } else this.setVeil(true, true);
    }
    if (f.mode !== this.lastMode) {
      this.lastMode = f.mode;
      this.dirty = true;
    }
    const view = viewSize();
    if (view.w !== this.lastW || view.h !== this.lastH) {
      this.lastW = view.w;
      this.lastH = view.h;
      this.dirty = true;
      this.precipScale();
    }
    const moving = f.live || f.mode === 'garage';

    // Build (a step a frame), or time the change to the next scene.
    if (!this.current && !this.building) this.startBuild(f.quality);
    if (this.building) {
      const t0 = performance.now();
      let r = this.building.gen.next();
      // Small steps can share a frame.
      while (!r.done && performance.now() - t0 < 6) r = this.building.gen.next();
      if (r.done) this.finishBuild(r.value);
      else {
        this.clear();
        return;
      }
    } else if ((f.live && f.mode === 'home') || (this.swapPending && this.current)) {
      this.age += dt;
      if (this.age > SCENE_TIME && !this.veilOn) this.setVeil(true);
      if (this.age > SCENE_TIME + FADE) {
        // Dark now: swap in the next scene.
        this.dropCurrent();
        this.startBuild(f.quality);
        this.clear();
        return;
      }
    }
    if (!this.current) return;

    // Camera: orbit, or one fixed angle for the still picture.
    const W = view.w;
    const H = view.h;
    const aspect = W / H;
    const garage = f.mode === 'garage';
    const target = garage
      ? { fov: 30, dist: Math.max(10, 13 / Math.min(aspect, 1.5)), height: 0, look: -0.25, fx: f.focusX, fy: f.focusY }
      : { fov: 40, dist: 10.5 * Math.pow(Math.max(1, 1.4 / aspect), 0.8), height: 0, look: 0.2, fx: f.focusX, fy: f.focusY };
    target.height = garage ? target.dist * 0.22 : 2.1;
    const c = this.cam;
    if (!c.set || !moving) {
      // A still picture is redrawn only when its framing changes.
      if (c.set && (c.fov !== target.fov || c.dist !== target.dist || c.fx !== target.fx || c.fy !== target.fy)) this.dirty = true;
      Object.assign(c, target, { set: true });
    } else {
      const k = 1 - Math.exp(-dt * 3.5);
      c.fov += (target.fov - c.fov) * k;
      c.dist += (target.dist - c.dist) * k;
      c.height += (target.height - c.height) * k;
      c.look += (target.look - c.look) * k;
      c.fx += (target.fx - c.fx) * k;
      c.fy += (target.fy - c.fy) * k;
      if (Math.abs(target.fx - c.fx) > 0.5 || Math.abs(target.fy - c.fy) > 0.5) this.dirty = true;
    }
    if (moving) this.angle += dt * (garage ? 0.5 : 0.075);
    const steered = f.stickX !== 0 || f.stickY !== 0;
    if (steered) {
      this.angle += f.stickX * dt * 1.8;
      this.lift = Math.max(-1.4, Math.min(5, this.lift - f.stickY * dt * 4));
      this.dirty = true;
    }
    if (!moving && !this.dirty) return; // the still picture is already on screen

    // Home scenes are drawn at up to 30 fps: the camera moves slowly.
    this.sinceRender += dt;
    if (moving && !garage && !this.dirty && this.sinceRender < 1 / 31) return;
    this.sinceRender = 0;
    this.dirty = false;

    const cam = this.camera;
    const a = this.angle;
    const bob = moving && !garage ? Math.sin(this.angle * 1.7) * 0.35 : 0;
    const x = Math.sin(a) * c.dist;
    const z = Math.cos(a) * c.dist;
    const ground = this.current.land.height(x, z);
    cam.position.set(x, Math.max(c.height + bob + this.lift, ground - PARK_Y + 1.2), z);
    cam.fov = c.fov;
    cam.aspect = aspect;
    cam.far = this.current.biome.fogFar * f.reach * 2.4;
    cam.lookAt(0, c.look, 0);
    cam.setViewOffset(W, H, W / 2 - c.fx, H / 2 - c.fy, W, H);
    cam.updateProjectionMatrix();
    this.current.sky.position.copy(cam.position);
    this.current.precip?.update(cam.position);
    this.pipeline.render(this.renderer, this.scene, cam);
    if (this.veilOn && !this.building) this.setVeil(false);
  }

  /** The menus closed (a run started): hide, and let go of the scenery. */
  deactivate(free: boolean): void {
    if (!this.active) return;
    this.active = false;
    this.veil.classList.add('hidden');
    this.tag.classList.add('hidden');
    this.setCar(null);
    if (free) this.release();
  }

  /** Frees the scenery and textures (rebuilt next time the menus open). */
  release(): void {
    this.dropCurrent();
    if (this.building) {
      // Run it out so nothing half-made is left behind, then drop it.
      let r = this.building.gen.next();
      while (!r.done) r = this.building.gen.next();
      disposeBuilt(r.value);
      this.building = null;
    }
    for (const t of texCache.values()) t.dispose();
    texCache.clear();
  }

  private startBuild(quality: number): void {
    const spec = this.order[this.next % this.order.length];
    this.next++;
    this.swapPending = false;
    this.building = { gen: buildScene(this.scenes[spec], Math.max(0.6, quality), this.dresser), spec };
    this.setVeil(true, !this.current);
    // Nothing to look at yet: show that the scenery is on its way.
    this.veil.classList.toggle('loading', !this.current);
    this.tag.classList.add('hidden');
  }

  private finishBuild(b: Built): void {
    this.building = null;
    this.veil.classList.remove('loading');
    this.current = b;
    this.scene.add(b.root);
    this.setLook(b.biome);
    this.precipScale();
    this.age = 0;
    this.dirty = true;
    this.tag.textContent = b.label;
    this.tag.classList.remove('hidden');
    this.renderer.compile(this.scene, this.camera);
  }

  private dropCurrent(): void {
    if (!this.current) return;
    this.scene.remove(this.current.root);
    disposeBuilt(this.current);
    this.current = null;
  }

  private precipScale(): void {
    this.current?.precip?.setScale(this.pipeline.target.height);
  }

  private clear(): void {
    this.renderer.setClearColor(0x0a0e18);
    this.renderer.clear();
  }

  private setVeil(on: boolean, instant = false): void {
    this.veilOn = on;
    this.veil.style.transition = instant ? 'none' : `opacity ${on ? FADE : 0.9}s ease`;
    this.veil.style.opacity = on ? '1' : '0';
  }
}
