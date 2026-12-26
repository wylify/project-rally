// Streams the endless track's scenery in and out around the car:
//  - near terrain tiles (2.5 m grid) with their background forest,
//  - road pieces (ribbon, roadside trees, grass, rally dressing, gantries),
//  - a coarse far ring (25 m grid) with mountains away from the road,
//  - a water plane that follows the camera.
// Materials, textures and template geometries are shared for the whole run,
// so streaming only creates vertex buffers (no shader compiles mid-run).
// Work is done in small jobs within a per-frame time budget.

import { addStacks, blockGeometry, tireGeometry } from './cornerStacks';
import { snowedIn } from './seasons';
import { FineMesh } from './stonePaving';
import { hasLines, RoadLines, type LineRow } from './roadLines';
import * as THREE from 'three';
import { addWarnings } from './warnSigns';
import { nextGeometryId, releaseSceneryAfterUpload } from './memory';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Biome } from './biomes';
import { CELL, CORRIDOR, EndlessTrack, PIECE, TILE, TILE_M, Tile } from './endless';
import type { EObstacle, Piece, Species } from './endless';
import type { LaidWorks } from './endlessWorks';
import { SEA_LEVEL } from './coast';
import { addArches, addFords, addTunnels, fordBlocks } from './featureMesh';
import type { RoadLike } from './features';
import { addLandmarks } from './landmarkMesh';
import { addEnds } from './endsMesh';
import { padWeight } from './ends';
import { vistaMeshes } from './vistaMesh';
import type { VistaGround } from './vistaMesh';
import { GB, addRail } from './structures';
import { surfaceAtlas } from './atlas';
import { mudGeometry, mudMaterial, mudMesh } from './mudMesh';
import type { MudPatch } from './mud';
import type { Prop, Stage } from './stage';
import { EndlessSites, hasWorks } from './endlessSites';
import { groundTint, pitLook, waterSheet } from './sitePitMesh';
import { siteDirt } from './sitePaving';
import { addCut } from './worksCut';
import type { CutCell } from './worksCut';
import { ROAD_LOOK } from './features';
import { knock } from './knock';
import { people as aside } from './peopleAside';
import { drawInstances, type InstanceRef } from './peopleDraw';
import { cacti } from './trail/cactus';
import { LOOSE_BRAKE, addWearRuts, wearRutMaterial } from './wearRuts';
import { fleet, surfGeometry, surfMaterial } from './coastMesh';
import { ROAD_HALF, farLandFor } from './stage';
import { buildJungleKit, jungleAsCards, type JungleKit } from './jungleTree';
import { BAMBOO, TREE_DIM, TREE_WIND, colorGeo, crossCard, placeGantry, instanced, instancedCards, instancedJungle, rockGeometry } from './stageMesh';
import type { CardInst, Inst } from './stageMesh';
import { retroMaterial } from './retro';
import { fbm, mulberry32, smoothstep } from './noise';
import * as T from './textures';
import { pavedBoxes } from './kerbRuns';
import { alongCreek, noGrowth } from './nipponStream';
import { japanSnow, mapleCards, sakuraCards, setTreeRoad, snowBamboo, snowBushes, sugiCards } from './nipponTrees';
import { BLOCK, Drape, RUT, blockStep, blockTriangles, onGround, strip, vergeSection } from './ground';
import type { DV } from './ground';

const TV = TILE + 1;
const FAR_CELL = 25;
const FT = 24; // far cells per far tile
const FT_M = FT * FAR_CELL;
/** Road samples (m apart) the far ring measures its mountains' distance from. */
const FAR_ROAD_STEP = 20;
/** Keep content this many samples behind the car. */
const BEHIND = 600;

export interface Pal {
  ca: THREE.Color;
  cb: THREE.Color;
  c3: THREE.Color;
  rock: THREE.Color;
  verge: THREE.Color;
  floor: THREE.Color;
  white: THREE.Color;
  shore: THREE.Color;
  tree: THREE.Color;
  road: THREE.Color;
  road2: THREE.Color;
  edge: THREE.Color;
  sunOff: THREE.Vector2;
  shadow: number;
  snow: boolean;
  flowers: boolean;
  grass: number;
  sheen: number;
  /** Ground texture weights: [snow, sand] (the rest grass). */
  kind: [number, number];
  /** Terrain above this height turns white (Infinity = never). */
  snowLine: number;
  /** How deep the snow lies all over (0..1; an onsen valley in winter). */
  deep: number;
  /** Biome leg with the upper hand, and its undressed biome. */
  leg: number;
  biome: Biome;
}

/** The grey that bare rock takes on high ground (cool: the grade warms sunlit ground, which turns it grey-beige on screen). */
const HIGH_ROCK = new THREE.Color(0x94a0b4);
/** Snow lines blend down from this height when one side has none. */
const NO_SNOW = 1500;

function makePal(d: Biome, leg = 0, biome: Biome = d): Pal {
  const ca = new THREE.Color(d.groundColor);
  const sun = new THREE.Vector3(...d.sunDir).normalize();
  const verge = new THREE.Color(d.roadColor2).lerp(ca, 0.45);
  return {
    ca,
    cb: new THREE.Color(d.groundColor2),
    c3: new THREE.Color(d.groundColor3),
    rock: new THREE.Color(d.rockColor),
    verge,
    floor: d.groundKind === 'snow' ? ca.clone().multiplyScalar(0.88) : new THREE.Color(d.treeColor2).lerp(ca, 0.45).multiplyScalar(0.85),
    white: new THREE.Color(0xf4f7fa),
    shore: new THREE.Color(d.roadColor).lerp(ca, 0.3),
    tree: new THREE.Color(d.treeColor),
    road: new THREE.Color(d.roadColor),
    road2: new THREE.Color(d.roadColor2),
    edge: verge,
    sunOff: new THREE.Vector2(-sun.x, -sun.z).multiplyScalar(1 / Math.max(0.35, sun.y)),
    shadow: d.shadow ?? 1,
    snow: d.snowCaps,
    flowers: d.flowers,
    grass: d.grassColor,
    sheen: Math.max((d.wet ?? 0) * 0.35, d.ice ? 0.12 : 0),
    kind: [d.groundKind === 'snow' ? 1 : 0, d.groundKind === 'sand' ? 1 : 0],
    snowLine: d.snowLine,
    deep: 0,
    leg,
    biome,
  };
}

function lerpPal(a: Pal, b: Pal, t: number): Pal {
  const c = (x: THREE.Color, y: THREE.Color) => x.clone().lerp(y, t);
  return {
    ca: c(a.ca, b.ca),
    cb: c(a.cb, b.cb),
    c3: c(a.c3, b.c3),
    rock: c(a.rock, b.rock),
    verge: c(a.verge, b.verge),
    floor: c(a.floor, b.floor),
    white: a.white,
    shore: c(a.shore, b.shore),
    tree: c(a.tree, b.tree),
    road: c(a.road, b.road),
    road2: c(a.road2, b.road2),
    edge: c(a.edge, b.edge),
    sunOff: a.sunOff.clone().lerp(b.sunOff, t),
    shadow: a.shadow + (b.shadow - a.shadow) * t,
    snow: t < 0.5 ? a.snow : b.snow,
    flowers: t < 0.5 ? a.flowers : b.flowers,
    grass: t < 0.5 ? a.grass : b.grass,
    sheen: a.sheen + (b.sheen - a.sheen) * t,
    kind: [a.kind[0] + (b.kind[0] - a.kind[0]) * t, a.kind[1] + (b.kind[1] - a.kind[1]) * t],
    snowLine: a.snowLine === b.snowLine ? a.snowLine : Math.min(NO_SNOW, a.snowLine) + (Math.min(NO_SNOW, b.snowLine) - Math.min(NO_SNOW, a.snowLine)) * t,
    deep: a.deep + (b.deep - a.deep) * t,
    leg: t < 0.5 ? a.leg : b.leg,
    biome: t < 0.5 ? a.biome : b.biome,
  };
}

/** Shared materials, textures and template geometry for one run. */
class Kit {
  readonly shared = new Set<unknown>();
  terrainMat: THREE.ShaderMaterial;
  groundTex!: THREE.Texture;
  /** The terrain material, drawn over the ground it lies on (road verges). */
  vergeMat: THREE.ShaderMaterial;
  private roadMats = new Map<string, THREE.ShaderMaterial>();
  private treeMats = new Map<string, THREE.ShaderMaterial[]>();
  private tuftMats = new Map<string, THREE.ShaderMaterial>();
  treeGeo = new Map<Species, THREE.BufferGeometry>();
  bushGeo: THREE.BufferGeometry;
  bushMat: THREE.ShaderMaterial;
  tuftGeo: THREE.BufferGeometry;
  rockMat: THREE.ShaderMaterial;
  rockGeos: THREE.BufferGeometry[];
  poleGeo: THREE.BufferGeometry;
  plainMat: THREE.ShaderMaterial;
  doubleMat: THREE.ShaderMaterial;
  chevronMat: THREE.ShaderMaterial;
  chevronGeos: [THREE.BufferGeometry, THREE.BufferGeometry];
  postGeo: THREE.BufferGeometry;
  boardGeo: THREE.BufferGeometry;
  boardMat: THREE.ShaderMaterial;
  baleGeo: THREE.BufferGeometry;
  tireGeo: THREE.BufferGeometry;
  blockGeo: THREE.BufferGeometry;
  baleMat: THREE.ShaderMaterial;
  personRest: THREE.BufferGeometry;
  personDown: THREE.BufferGeometry;
  personUp: THREE.BufferGeometry;
  tapePostGeo: THREE.BufferGeometry;
  waterMat: THREE.ShaderMaterial | null = null;

  constructor(
    private b: Biome,
    /** Biomes change along the run: the ground blends grass, snow and sand textures. */
    kinds = false,
  ) {
    const s = <X>(x: X): X => {
      this.shared.add(x);
      return x;
    };
    const ground = {
      map: s(T.groundTexture(kinds ? 'grass' : b.groundKind, b.seed)),
      texGain: 1.65,
      terrain: { map2: s(T.dirtTexture(b.seed + 2)), map3: s(T.rockTexture(b.seed + 3)) },
      kinds: kinds ? { snow: s(T.groundTexture('snow', b.seed)), sand: s(T.groundTexture('sand', b.seed)) } : undefined,
    };
    this.groundTex = ground.map;
    this.terrainMat = s(retroMaterial(ground));
    this.vergeMat = s(onGround(retroMaterial(ground), 1));
    for (const sp of ['pine', 'leafy', 'birch', 'cactus', 'shrub', 'palm', 'cypress', 'jungle', 'bamboo', 'sakura', 'sugi'] as Species[]) {
      const [w, h] = TREE_DIM[sp];
      this.treeGeo.set(sp, s(crossCard(w, h, sp === 'shrub' ? 2 : 3)));
    }
    this.bushGeo = s(crossCard(2.4, 1.6, 2));
    this.bushMat = s(
      retroMaterial({ map: s(T.shrubCard(b.seed + 9, b.groundKind === 'snow' ? 0x3a4a3a : 0x46682a, false)), alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 0.6 }),
    );
    this.tuftGeo = s(crossCard(0.8, 0.5, 2));
    this.rockMat = s(retroMaterial({ map: s(T.rockTexture(b.seed + 50)), texGain: 1.6 }));
    this.rockGeos = [1, 7, 3].map((k) => s(rockGeometry(k, b.rockColor)));
    this.poleGeo = s(
      mergeGeometries([
        colorGeo(new THREE.BoxGeometry(0.12, 1.2, 0.12).translate(0, 0.6, 0), 0xf2f2f2),
        colorGeo(new THREE.BoxGeometry(0.14, 0.25, 0.14).translate(0, 1.15, 0), 0xd83a2a),
        colorGeo(new THREE.BoxGeometry(0.15, 0.08, 0.15).translate(0, 0.9, 0), 0x202020),
      ])!,
    );
    this.plainMat = s(retroMaterial());
    this.doubleMat = s(retroMaterial({ side: THREE.DoubleSide }));
    const board = new THREE.PlaneGeometry(1.7, 0.8).translate(0, 1.25, 0.06);
    const boardL = board.clone();
    const uvL = boardL.getAttribute('uv');
    for (let i = 0; i < uvL.count; i++) uvL.setX(i, 1 - uvL.getX(i));
    this.chevronGeos = [s(colorGeo(board, 0xffffff)), s(colorGeo(boardL, 0xffffff))];
    this.chevronMat = s(retroMaterial({ map: s(T.chevronTexture()), texGain: 1, side: THREE.DoubleSide, retro: true }));
    this.postGeo = s(
      mergeGeometries([
        colorGeo(new THREE.BoxGeometry(0.08, 1.6, 0.08).translate(-0.6, 0.8, 0), 0x3a3a3a),
        colorGeo(new THREE.BoxGeometry(0.08, 1.6, 0.08).translate(0.6, 0.8, 0), 0x3a3a3a),
      ])!,
    );
    this.boardGeo = s(colorGeo(new THREE.PlaneGeometry(2.4, 0.6).translate(0, 1.55 / 1.6 + 0.4, 0.07), 0xffffff));
    this.boardMat = s(retroMaterial({ map: s(T.bannerTexture('PROJECT RALLY', '#1f3c8a', '#f2c21a')), texGain: 1, side: THREE.DoubleSide }));
    this.tireGeo = s(tireGeometry());
    this.blockGeo = s(blockGeometry());
    this.baleGeo = s(colorGeo(new THREE.CylinderGeometry(0.62, 0.62, 1.25, 10).rotateX(Math.PI / 2).translate(0, 0.6, 0), 0xd8c07a));
    this.baleMat = s(retroMaterial({ map: s(T.strawTexture(b.seed + 60)), texGain: 1.6 }));
    const legs = colorGeo(new THREE.BoxGeometry(0.36, 0.82, 0.22).translate(0, 0.41, 0), 0x2a3040);
    const head = colorGeo(new THREE.BoxGeometry(0.24, 0.26, 0.24).translate(0, 1.6, 0), 0xd8a888);
    const hair = colorGeo(new THREE.BoxGeometry(0.26, 0.08, 0.26).translate(0, 1.74, 0), 0x3a2a1a);
    this.personRest = s(mergeGeometries([legs, head, hair])!);
    const torso = colorGeo(new THREE.BoxGeometry(0.46, 0.62, 0.28).translate(0, 1.13, 0), 0xffffff);
    this.personDown = s(
      mergeGeometries([
        torso,
        colorGeo(new THREE.BoxGeometry(0.12, 0.58, 0.14).translate(0.3, 1.12, 0), 0xffffff),
        colorGeo(new THREE.BoxGeometry(0.12, 0.58, 0.14).translate(-0.3, 1.12, 0), 0xffffff),
      ])!,
    );
    this.personUp = s(
      mergeGeometries([
        torso.clone(),
        colorGeo(new THREE.BoxGeometry(0.12, 0.6, 0.14).translate(0.3, 1.7, 0), 0xffffff),
        colorGeo(new THREE.BoxGeometry(0.12, 0.58, 0.14).translate(-0.3, 1.12, 0), 0xffffff),
      ])!,
    );
    this.tapePostGeo = s(colorGeo(new THREE.BoxGeometry(0.05, 1.0, 0.05).translate(0, 0.5, 0), 0x666666));
    if (b.water) this.waterMat = s(retroMaterial({ water: true, gloss: b.water.ice ? 0.15 : 1 }));
  }

  /** Road material; always the reflective variant so wet roads need no new shader. */
  roadMat(sheen: number, kind: Biome['roadKind'] = this.b.roadKind): THREE.ShaderMaterial {
    const k = Math.round(sheen * 40);
    const key = `${kind}:${k}`;
    let m = this.roadMats.get(key);
    if (!m) {
      const sh = k / 40;
      m = onGround(retroMaterial({ map: this.roadTex(kind), texGain: 1.65, roadEdge: true, reflect: Math.max(sh, 0.0001), spec: Math.max(sh * 1.4, 0.0001), gloss: 40 }), 2);
      this.shared.add(m);
      this.roadMats.set(key, m);
    }
    return m;
  }
  private roadTexs = new Map<string, THREE.Texture>();
  private roadTex(kind: Biome['roadKind']): THREE.Texture {
    let t = this.roadTexs.get(kind);
    if (!t) {
      this.shared.add((t = T.roadTexture(this.b.seed + 1, kind)));
      this.roadTexs.set(kind, t);
    }
    return t;
  }

  private jungleKits = new Map<string, JungleKit>();
  /** Meshes and materials for the jungle giants of a biome; kept for the whole run. */
  jungle(bm: Biome = this.b): JungleKit {
    let k = this.jungleKits.get(bm.id);
    if (!k) {
      k = buildJungleKit(bm);
      for (const g of [...k.trunks, ...k.crowns, ...k.lianas, k.foot, k.trunkMat, k.crownMat, k.lianaMat, k.crownMat.uniforms.uMap.value, k.trunkMat.uniforms.uMap.value, k.lianaMat.uniforms.uMap.value]) if (g) this.shared.add(g);
      this.jungleKits.set(bm.id, k);
    }
    return k;
  }

  private cardSets = new Map<string, { mat: THREE.ShaderMaterial; rects: Map<Species, [number, number, number, number][]> }>();
  /** Every species' cards of a biome in one shared texture (one per snow state), and where each card is. */
  cards(snow: boolean, bm: Biome = this.b): { mat: THREE.ShaderMaterial; rects: Map<Species, [number, number, number, number][]> } {
    const key = `${bm.id}:${snow}:${jungleAsCards()}`;
    let set = this.cardSets.get(key);
    if (!set) {
      const sp = bm.species;
      const kinds = (['pine', 'leafy', 'birch', 'cactus', 'shrub', 'palm', 'cypress', 'jungle', 'bamboo', 'sakura', 'sugi'] as Species[]).filter((k) => k !== 'jungle' || jungleAsCards()).filter((k) => (sp[k] ?? 0) > 0 || k === 'pine');
      const texs: THREE.Texture[] = [];
      const at = new Map<Species, number[]>();
      for (const k of kinds) {
        const own = this.cardTextures(k, snow, bm);
        at.set(k, own.map((_, i) => texs.length + i));
        texs.push(...own);
      }
      const atlas = T.packCards(texs);
      for (const t of texs) t.dispose();
      this.shared.add(atlas.tex);
      const mat = retroMaterial({ map: atlas.tex, cards: true, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1 });
      this.shared.add(mat);
      const rects = new Map<Species, [number, number, number, number][]>();
      for (const [k, idx] of at) rects.set(k, idx.map((i) => atlas.rects[i]));
      this.cardSets.set(key, (set = { mat, rects }));
    }
    return set;
  }

  /** Card materials for a tree species (one per texture variant). */
  trees(sp: Species, snow: boolean): THREE.ShaderMaterial[] {
    const key = sp + (snow ? '*' : '');
    let list = this.treeMats.get(key);
    if (!list) {
      const texs = this.cardTextures(sp, snow);
      list = texs.map((tex) => {
        this.shared.add(tex);
        const m = retroMaterial({ map: tex, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: sp === 'cactus' ? 0 : sp === 'palm' ? 0.55 : 0.35 });
        this.shared.add(m);
        return m;
      });
      this.treeMats.set(key, list);
    }
    return list;
  }

  private cardTextures(sp: Species, snow: boolean, b: Biome = this.b): THREE.Texture[] {
    {
      const texs: THREE.Texture[] =
        sp === 'pine'
          ? [T.pineCard(b.seed + 1, b.treeColor, b.treeColor2, b.trunkColor, snow), T.pineCard(b.seed + 2, b.treeColor2, b.treeColor, b.trunkColor, snow)]
          : sp === 'leafy' && b.family === 'japan'
            ? mapleCards(b)
          : sp === 'sakura'
            ? sakuraCards(b)
          : sp === 'sugi'
            ? sugiCards(b)
          : sp === 'leafy' || sp === 'birch'
            ? T.broadleafCards(b, sp === 'birch')
              : sp === 'palm'
                ? [T.palmCard(b.seed + 10, b.treeColor, b.trunkColor), T.palmCard(b.seed + 11, b.treeColor2, b.trunkColor)]
              : sp === 'cypress'
                ? [T.cypressCard(b.seed + 12, b.treeColor, b.treeColor2, b.trunkColor, snow), T.cypressCard(b.seed + 13, b.treeColor2, b.treeColor, b.trunkColor, snow)]
              : sp === 'jungle'
                ? [T.jungleCard(b.seed + 14, b.leafColor, b.leafColor2, b.trunkColor), T.jungleCard(b.seed + 15, b.leafColor2, b.leafColor, b.trunkColor)]
              : sp === 'bamboo'
                ? japanSnow(b) ? snowBamboo(b) : [T.bambooCard(b.seed + 16, BAMBOO[0], BAMBOO[1]), T.bambooCard(b.seed + 17, BAMBOO[1], BAMBOO[0])]
              : sp === 'cactus'
                ? [T.cactusCard(b.seed + 6)]
                : japanSnow(b) ? snowBushes(b) : [T.shrubCard(b.seed + 7, 0x6a7040, true), T.shrubCard(b.seed + 8, 0x7a7a48, true)];
      return texs;
    }
  }

  tuft(flowers: boolean, grass: number, bm: Biome = this.b): THREE.ShaderMaterial {
    const key = `${bm.id}:${flowers}:${grass}`;
    let m = this.tuftMats.get(key);
    if (!m) {
      const tex = T.tuftCard(this.b.seed + (flowers ? 32 : 31), grass, flowers, bm.flowerColors, bm.groundKind === 'snow');
      this.shared.add(tex);
      m = retroMaterial({ map: tex, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1.6 });
      this.shared.add(m);
      this.tuftMats.set(key, m);
    }
    return m;
  }

  dispose(): void {
    for (const x of this.shared) (x as { dispose?: () => void }).dispose?.();
    this.shared.clear();
  }
}

type TreeInst = Inst & { sp: Species; leg: number };

interface View {
  obj: THREE.Object3D;
  version: number;
}

export class EndlessView {
  readonly root = new THREE.Group();
  /** Geometry made from here on belongs to this run (see `releaseSceneryAfterUpload`). */
  protected since = nextGeometryId();
  protected kit: Kit;
  protected tileViews = new Map<number, View>();
  protected pieceViews = new Map<number, THREE.Object3D>();
  /** Piece currently being built step by step. */
  protected pieceJob: { p: number; group: THREE.Group; it: Generator<void, void, void> } | null = null;
  protected tileJob: { t: Tile; group: THREE.Group; it: Generator<number, void, void>; version: number } | null = null;
  protected farViews = new Map<number, View>();
  protected farDirty = new Set<number>();
  protected farVersion = 0;
  protected palCache = new Map<number, Pal>();
  protected water: THREE.Mesh | null = null;
  /** The works along the road, drawn (endlessSites.ts). */
  sites: EndlessSites | null = null;
  /** Works whose dry ground below the water's level the sheet is open over. */
  private openWater = new Map<LaidWorks, [number, number, number][]>();
  private waterAt = [NaN, NaN];
  protected sand = new THREE.Color();
  protected wetSand = new THREE.Color();
  /** Surf and boats, in stretches of coast `SHORE_M` long. */
  protected shores = new Map<number, THREE.Group>();
  protected surfMat = surfMaterial(0.72);
  /** Brake ruts on loose road (wearRuts.ts); the trail draws tracks of its own. */
  protected rallyWear = true;
  private rutMat: THREE.ShaderMaterial | null = null;
  /** The pools of mud of every piece (mudMesh.ts). */
  protected mudMat = mudMaterial();
  protected firstPiece = 0;
  /** Nothing from this sample on is let go behind the car, however far on it
   *  is (a trail keeps its next gate still to pass, and the ground round it,
   *  for a car that comes back for it). */
  keepFrom = Infinity;
  ahead = 0;
  protected reach = 1;
  protected farR = 0;
  protected mix = { k0: 0, k1: 0, t: 0 };
  protected lmix = { n0: 0, n1: 0, t: 0 };
  /** Biome leg the far ring was last built for, and the water's current colour. */
  protected farLeg = -1;
  protected waterMix = -1;
  protected tmpObs: EObstacle[] = [];
  /** Sector whose colours the far ring was last built with. */
  protected farSector = -1;

  constructor(
    readonly track: EndlessTrack,
    public quality: number,
    /** Share of the normal view distance to build (Ultra Low graphics shortens it). */
    reach = 1,
  ) {
    setTreeRoad(track);
    this.kit = new Kit(track.base, track.switching);
    this.kit.shared.add(this.mudMat);
    this.sand.setHex(track.base.sandColor ?? 0xd0bc8c).multiplyScalar(1.2);
    if (track.base.groundKind === 'snow') this.sand.lerp(new THREE.Color(0xdee4ec), 0.6);
    this.wetSand.copy(this.sand).multiplyScalar(0.7);
    this.setReach(reach);
    cacti.attach(this.root, (x, z) => track.heightAt(x, z));
    // Textures of the next biomes now, not in a hitch mid-run.
    if (track.switching) for (let n = 1; n <= 2; n++) this.prewarm(n);
    // The trees of an onsen valley in winter, likewise.
    if (track.base.family === 'japan' && track.base.groundKind === 'snow') this.kit.cards(true, track.base);
    if (track.waterLevel !== null && this.kit.waterMat && track.base.water) {
      const size = (track.base.fogFar * 2 + FT_M) * 2; // full reach, whatever the graphics
      const geo = colorGeo(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), track.base.water.color);
      this.water = new THREE.Mesh(geo, this.kit.waterMat);
      this.water.position.y = track.waterLevel;
      this.water.frustumCulled = false;
      this.root.add(this.water);
    }
    if (hasWorks(track)) {
      this.sites = new EndlessSites(track, this.root);
      // (A quarry's way: its stones are painted now, not on the road.)
      this.kit.roadMat(0, 'gravel');
    }
  }

  // ---------------------------------------------------------------- palettes
  protected palK(k0: number, k1: number, step: number, n: number, deep = false): Pal {
    const key = ((k0 * 64 + step) * 65536 + n) * 2 + (deep ? 1 : 0);
    let p = this.palCache.get(key);
    if (!p) {
      const tr = this.track;
      const of = (k: number) => makePal(deep ? snowedIn(tr.dressedAt(k, n)) : tr.dressedAt(k, n), n, tr.legBiome(n));
      const a = of(k0);
      p = step === 0 || k0 === k1 ? a : lerpPal(a, of(k1), step / 16);
      this.palCache.set(key, p);
    }
    return p;
  }

  protected legPals = new Map<number, Pal>();
  protected palAt(i: number): Pal {
    return this.snowed(this.openPal(i), i, this.track.valley ? this.track.valleyAt(i) : 0);
  }

  /** The colours at (x, z), sample `i` the nearest: as `palAt`, but how deep the snow lies goes by the place. */
  protected palHere(i: number, x: number, z: number): Pal {
    const v = this.track.valley;
    return v ? this.snowed(this.openPal(i), i, v.share(x, z)) : this.palAt(i);
  }

  /** An onsen valley in winter lies under deep snow (seasons.ts), the land round it not: `share` of it, in 16 steps. */
  private snowed(p: Pal, i: number, share: number): Pal {
    const step = Math.round(share * 16);
    if (!step || p.biome.groundKind !== 'snow' || p.biome.family !== 'japan') return p;
    let steps = this.snowPals.get(p);
    if (!steps) this.snowPals.set(p, (steps = []));
    if (!steps[step]) {
      const m = this.track.mixAt(i, this.mix);
      // (Its snow line lies below everything: the white comes with `deep`, not all at the first step.)
      steps[step] = { ...lerpPal(p, this.palK(m.k0, m.k1, m.k0 === m.k1 ? 0 : Math.round(m.t * 16), p.leg, true), step / 16), snowLine: p.snowLine, deep: step / 16 };
    }
    return steps[step];
  }
  private snowPals = new Map<Pal, Pal[]>();

  /** `palAt` without the valleys. */
  protected openPal(i: number): Pal {
    const m = this.track.mixAt(i, this.mix);
    const step = m.k0 === m.k1 ? 0 : Math.round(m.t * 16);
    const l = this.track.legMixAt(i, this.lmix);
    const a = this.palK(m.k0, m.k1, step, l.n0);
    if (l.n0 === l.n1) return a;
    // Across a biome change: the two legs' palettes in 16 steps.
    const ls = Math.round(l.t * 16);
    const key = ((m.k0 * 64 + step) * 65536 + l.n0) * 17 + ls;
    let p = this.legPals.get(key);
    if (!p) this.legPals.set(key, (p = lerpPal(a, this.palK(m.k0, m.k1, step, l.n1), ls / 16)));
    return p;
  }

  /** Builds the shared textures leg n will need (tree cards, grass, road). */
  protected prewarm(n: number): void {
    const bm = this.track.legBiome(n);
    this.kit.cards(bm.snowCaps, bm);
    this.kit.roadMat(0, bm.roadKind);
  }

  /** Lakes take the colour of the biome the car is in. */
  protected tintWater(progress: number): void {
    if (!this.water) return;
    const l = this.track.legMixAt(progress, this.lmix);
    const key = l.n0 * 64 + (l.n0 === l.n1 ? 0 : Math.round(l.t * 32));
    if (key === this.waterMix) return;
    this.waterMix = key;
    this.colorWater();
  }

  private colorWater(): void {
    if (!this.water) return;
    const l = this.lmix;
    const col = (n: number) => new THREE.Color(this.track.legBiome(n).water?.color ?? this.track.base.water?.color ?? 0x22404a);
    const c = col(l.n0);
    if (l.n0 !== l.n1) c.lerp(col(l.n1), l.t);
    const attr = this.water.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (!attr) return;
    for (let i = 0; i < attr.count; i++) attr.setXYZ(i, c.r, c.g, c.b);
    attr.needsUpdate = true;
  }

  // ---------------------------------------------------------------- shading
  protected rockNow = new THREE.Color();
  private bedNow = new THREE.Color();
  private yardNow = new THREE.Color();
  private stoneTint: THREE.Color | null = null;
  protected groundAt(p: Pal, x: number, z: number, y: number, ny: number, d: number, out: THREE.Color, hw: number): [number, number] {
    const b = this.track.base;
    const water = this.track.waterLevel;
    const n = fbm(x / 30, z / 30, b.seed + 5, 2) * 0.5 + 0.5;
    out.copy(p.ca).lerp(p.cb, n);
    out.lerp(p.c3, smoothstep(-0.05, 0.45, fbm(x / 260, z / 260, b.seed + 21, 3)) * 0.7);
    const f = this.track.forestAt(x, z);
    if (f > 0) out.lerp(p.floor, f * 0.6);
    // High up, steep ground is bare rock, pale grey-beige rather than earth.
    const hr = p.biome.highRock ?? 1;
    const alt = hr > 0 ? this.track.altitude(y) * hr : 0;
    let steep = smoothstep(0.86 + 0.1 * alt, 0.64 + 0.1 * alt, ny);
    if (alt > 0) steep = Math.min(1, steep * (1 + 0.6 * alt));
    out.lerp(alt > 0 ? this.rockNow.copy(p.rock).lerp(HIGH_ROCK, 0.9 * alt) : p.rock, steep);
    // High up, slopes not quite steep enough to be bare are stony: grey scree
    // with rock showing through, not grass.
    const scree = alt * smoothstep(0.97, 0.86, ny) * (1 - steep) * (1 - Math.min(1, f * 1.5));
    if (scree > 0) {
      out.lerp(this.rockNow, scree * 0.6);
      steep = Math.max(steep, scree * 0.55);
    }
    if (y > p.snowLine) out.lerp(p.white, smoothstep(p.snowLine, p.snowLine + 50, y) * (1 - steep * 0.45));
    if (p.deep > 0) out.lerp(p.white, p.deep * (1 - steep * 0.45));
    const coast = this.track.coast;
    if (!coast && water !== null && y < water + 1.5) out.lerp(p.shore, smoothstep(water + 1.5, water + 0.2, y) * 0.8);
    // (No loose earth on the high rock.)
    let dirt = smoothstep(0.25, 0.6, fbm(x / 14, z / 14, b.seed + 41, 2)) * 0.35 * (1 - steep * alt);
    if (coast) {
      const k = coast.sandAt(x, z) * (1 - steep) * smoothstep(SEA_LEVEL + 5.5, SEA_LEVEL + 3, y);
      out.lerp(this.sand, k);
      out.lerp(this.wetSand, smoothstep(SEA_LEVEL + 0.55, SEA_LEVEL + 0.15, y) * (1 - steep * 0.6));
      dirt += (0.9 - dirt) * k;
    }
    if (d < hw + 4) {
      // (Not up a cut face high in the mountains: that is rock to the road's edge.)
      const v = smoothstep(hw + 4, hw + 1, d) * (alt > 0 ? 1 + (smoothstep(0.5, 0.85, ny) - 1) * alt : 1);
      out.lerp(p.verge, v);
      dirt = Math.max(dirt, v * 0.95);
    }
    // Trodden dirt round the works; bare rock in beds of their own colours in a quarry (as stageMesh.ts).
    if (this.track.works) {
      const pit = this.track.pitAt(x, z, 0.25);
      if (pit) {
        const q = pitLook(pit, p.biome);
        const face = smoothstep(0.93, 0.8, ny);
        const bed = y / q.bed + fbm(x / 70, z / 70, b.seed + 63, 2) * 0.8 + (x * q.dip[0] + z * q.dip[1]);
        const i = Math.floor(bed);
        const mixed = q.beds[((i % q.beds.length) + q.beds.length) % q.beds.length];
        out.copy(q.flat).multiplyScalar(0.94 + fbm(x / 12, z / 12, b.seed + 65, 3) * 0.2);
        out.lerp(this.bedNow.copy(mixed).multiplyScalar(0.86 + fbm(x / 4, y / 1.4 + z / 6, b.seed + 67, 2) * 0.36), face);
        out.lerp(q.way, smoothstep(hw + 2.5, hw + 0.3, d) * (1 - face) * 0.55);
        const t = (this.stoneTint ??= groundTint(this.kit.groundTex));
        out.setRGB(out.r / t.r, out.g / t.g, out.b / t.b);
        const snow = p.kind[0] > 0.5 ? (1 - face) * smoothstep(hw + 0.5, hw + 4, d) * (0.62 + fbm(x / 15, z / 15, b.seed + 69, 2) * 0.4) : 0;
        if (snow > 0) out.lerp(p.white, Math.min(1, snow)).multiplyScalar(1 - snow * 0.12);
        return [face, (1 - face) * (0.95 - Math.max(0, snow) * 0.75)];
      }
      const k = siteDirt(this.track, x, z);
      if (k > 0) {
        const white = p.kind[0] > 0.5;
        out.lerp(this.yardNow.setHex(white || p.biome.season === 'winter' ? 0xa9aba8 : 0x8a8274), k * (white ? 0.3 : 0.92)).multiplyScalar(1 + fbm(x / 11, z / 11, b.seed + 61, 2) * 0.14 * k);
        dirt = Math.max(dirt, white ? k * 0.35 : k);
        steep *= 1 - k;
        if (this.track.siteOn(x, z)) return [steep, dirt];
      }
    }
    // The service park's gravel apron.
    if (this.track.pads.length) {
      const k = padWeight(this.track.pads, b.seed, x, z);
      if (k > 0) {
        out.lerp(p.verge, k * 0.85);
        dirt = Math.max(dirt, k);
      }
    }
    return [steep, dirt];
  }

  /** Soft shadow footprint of an obstacle: [centre x, centre z, radius, strength]. */
  protected shadowOf(o: EObstacle, p: Pal, out: number[]): void {
    let r = 1;
    let h = 1.5;
    let k = 0.25;
    if (o.kind === 'tree') {
      const [w, hh] = TREE_DIM[o.sp ?? 'pine'];
      r = w * 0.5 * o.scale;
      h = hh * o.scale;
      k = o.sp === 'shrub' ? 0.3 : this.track.base.bareTrees && (o.sp === 'leafy' || o.sp === 'birch') ? 0.22 : 0.4;
    } else if (o.kind === 'rock') {
      r = 1.6 * o.scale;
      h = 1.2;
      k = 0.35;
    }
    out[0] = o.x + p.sunOff.x * Math.min(8, h * 0.45);
    out[1] = o.z + p.sunOff.y * Math.min(8, h * 0.45);
    out[2] = r;
    out[3] = Math.min(0.9, k * p.shadow);
  }
  protected sh = [0, 0, 0, 0];

  /** Shadow factor at a point from nearby obstacles (road ribbon). */
  protected shadeAt(x: number, z: number, p: Pal): number {
    let s = 1;
    for (const o of this.track.obstaclesIn(x - 12, z - 12, x + 12, z + 12, this.tmpObs)) {
      this.shadowOf(o, p, this.sh);
      const dx = x - this.sh[0];
      const dz = z - this.sh[1];
      const d = Math.sqrt(dx * dx + dz * dz) / this.sh[2];
      if (d >= 1) continue;
      s = Math.max(0.42, s * (1 - this.sh[3] * (1 - d * d)));
    }
    return s;
  }

  protected rockTints = new Map<number, THREE.Color>();
  /** Tint turning the start biome's rock colour into that of leg n. */
  protected rockTint(n: number): THREE.Color {
    let c = this.rockTints.get(n);
    if (!c) {
      const a = new THREE.Color(this.track.base.rockColor);
      const b = new THREE.Color(this.track.legBiome(n).rockColor);
      const k = (x: number, y: number) => Math.min(2.5, y / Math.max(0.04, x));
      this.rockTints.set(n, (c = new THREE.Color(k(a.r, b.r), k(a.g, b.g), k(a.b, b.b))));
    }
    return c;
  }

  /** The terrain's own colour and mix at any point, as its tiles draw it. */
  protected groundSampler(): (x: number, z: number) => number[] {
    const tr = this.track;
    const cache = new Map<string, number[]>();
    const c = new THREE.Color();
    const vertex = (gi: number, gj: number): number[] => {
      const key = `${gi},${gj}`;
      let v = cache.get(key);
      if (v) return v;
      const x = gi * CELL;
      const z = gj * CELL;
      const near = tr.nearestIndex(x, z);
      const p = this.palHere(near >= 0 ? near : 0, x, z);
      const nl = Math.hypot(tr.heightAt(x - CELL, z) - tr.heightAt(x + CELL, z), 2 * CELL, tr.heightAt(x, z - CELL) - tr.heightAt(x, z + CELL));
      const [m0, m1] = this.groundAt(p, x, z, tr.heightAt(x, z), (2 * CELL) / nl, tr.distanceToRoad(x, z), c, near < 0 ? ROAD_HALF : tr.halfAt(near));
      c.multiplyScalar(this.shadeAt(x, z, p));
      cache.set(key, (v = tr.switching ? [c.r, c.g, c.b, m0, m1, p.kind[0], p.kind[1]] : [c.r, c.g, c.b, m0, m1]));
      return v;
    };
    return (x, z) => {
      const i = Math.floor(x / CELL);
      const j = Math.floor(z / CELL);
      const tx = x / CELL - i;
      const tz = z / CELL - j;
      const low = tx + tz <= 1;
      const a = low ? vertex(i, j) : vertex(i + 1, j + 1);
      const b = low ? vertex(i + 1, j) : vertex(i, j + 1);
      const d = low ? vertex(i, j + 1) : vertex(i + 1, j);
      const u = low ? tx : 1 - tx;
      const w = low ? tz : 1 - tz;
      return a.map((v, k) => v + (b[k] - v) * u + (d[k] - v) * w);
    };
  }

  // ---------------------------------------------------------------- tiles
  protected repIndex(t: Tile): number {
    const cx = t.x0 + TILE_M / 2;
    const cz = t.z0 + TILE_M / 2;
    const tr = this.track;
    let best = Math.max(0, t.reachMin);
    let bd = Infinity;
    const hi = Math.min(t.reachMax, tr.final - 1);
    for (let i = Math.max(0, t.reachMin); i <= hi; i += 5) {
      const d = (tr.xs[i] - cx) ** 2 + (tr.zs[i] - cz) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  /** Builds a terrain tile into `group` in steps; the first step yields the
   *  tile's data version the result is based on. */
  protected *buildTile(t: Tile, group: THREE.Group): Generator<number, void, void> {
    const tr = this.track;
    tr.ensureHeights(t);
    tr.populateTile(t, this.quality);
    const rep = this.repIndex(t);
    const repPal = this.palAt(rep);

    // Baked soft shadows from trees, rocks, people and bales.
    const shade = new Float32Array(TV * TV).fill(1);
    for (const o of tr.obstaclesIn(t.x0 - 10, t.z0 - 10, t.x0 + TILE_M + 10, t.z0 + TILE_M + 10, this.tmpObs)) {
      this.shadowOf(o, repPal, this.sh);
      const [cx, cz, r, k] = this.sh;
      const i0 = Math.max(0, Math.floor((cx - r - t.x0) / CELL));
      const j0 = Math.max(0, Math.floor((cz - r - t.z0) / CELL));
      const i1 = Math.min(TILE, Math.ceil((cx + r - t.x0) / CELL));
      const j1 = Math.min(TILE, Math.ceil((cz + r - t.z0) / CELL));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const dx = t.x0 + i * CELL - cx;
          const dz = t.z0 + j * CELL - cz;
          const d = Math.sqrt(dx * dx + dz * dz) / r;
          if (d >= 1) continue;
          const idx = j * TV + i;
          shade[idx] = Math.max(0.42, shade[idx] * (1 - k * (1 - d * d)));
        }
    }

    yield t.version;

    // Terrain grid plus a skirt hanging down from every edge, in one mesh.
    const nSkirt = 4 * TILE * 2;
    const nv = TV * TV + nSkirt;
    const pos = new Float32Array(nv * 3);
    const nor = new Float32Array(nv * 3);
    const col = new Float32Array(nv * 3);
    const mix = new Float32Array(nv * 2);
    const kinds = tr.switching ? new Float32Array(nv * 2) : null;
    const nrm = { x: 0, y: 1, z: 0 };
    const tmp = new THREE.Color();
    for (let j = 0; j < TV; j++) {
      // (The ground of a works takes longer to look up.)
      if (t.sited && j % 5 === 4) yield t.version;
      for (let i = 0; i < TV; i++) {
        const idx = j * TV + i;
        const x = t.x0 + i * CELL;
        const z = t.z0 + j * CELL;
        const y = tr.meshY ? tr.meshY(x, z, t.height[idx]) : t.height[idx];
        const k = idx * 3;
        pos[k] = x;
        pos[k + 1] = y;
        pos[k + 2] = z;
        // Normals straight from the height grid (edges look across the border).
        const hl = i > 0 ? t.height[idx - 1] : tr.heightAt(x - CELL, z);
        const hr = i < TILE ? t.height[idx + 1] : tr.heightAt(x + CELL, z);
        const hd = j > 0 ? t.height[idx - TV] : tr.heightAt(x, z - CELL);
        const hu = j < TILE ? t.height[idx + TV] : tr.heightAt(x, z + CELL);
        const nl = Math.hypot(hl - hr, 2 * CELL, hd - hu);
        nrm.x = (hl - hr) / nl;
        nrm.y = (2 * CELL) / nl;
        nrm.z = (hd - hu) / nl;
        nor[k] = nrm.x;
        nor[k + 1] = nrm.y;
        nor[k + 2] = nrm.z;
        const near = t.nearest[idx];
        const p = near >= 0 || tr.valley ? this.palHere(near >= 0 ? near : rep, x, z) : repPal;
        const [m0, m1] = this.groundAt(p, x, z, y, nrm.y, t.pdist[idx], tmp, t.nearest[idx] < 0 ? ROAD_HALF : tr.halfAt(t.nearest[idx]));
        tmp.multiplyScalar(shade[idx]);
        col[k] = tmp.r;
        col[k + 1] = tmp.g;
        col[k + 2] = tmp.b;
        mix[idx * 2] = m0;
        mix[idx * 2 + 1] = m1;
        if (kinds) {
          kinds[idx * 2] = p.kind[0];
          kinds[idx * 2 + 1] = p.kind[1];
        }
      }
    }
    // Triangles only as fine as the ground needs. Tile borders always keep every
    // vertex, so neighbouring tiles meet without knowing each other's layout.
    const grid = { nx: TV, nz: TV, height: t.height, col, nor, mix, dist: t.pdist };
    const blocks = TILE / BLOCK;
    const steps = new Uint8Array(blocks * blocks);
    // Ground under and beside the fords' water keeps every vertex.
    const wet = new Uint8Array(blocks * blocks);
    if (tr.fords.length) fordBlocks(tr.fords, t.x0, t.z0, BLOCK * CELL, blocks, blocks, (bi, bj) => (wet[bj * blocks + bi] = 1));
    // And under a town's paving (merged cells came up through it).
    for (const f of tr.fabrics.values())
      for (const q of pavedBoxes(f, tr)) {
        const [i0, i1, j0, j1] = [q.x0 - t.x0, q.x1 - t.x0, q.z0 - t.z0, q.z1 - t.z0].map((v) => Math.floor(v / CELL / BLOCK));
        for (let j = Math.max(0, j0); j <= Math.min(blocks - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(blocks - 1, i1); i++) wet[j * blocks + i] = 1;
      }
    for (let bj = 0; bj < blocks; bj++) for (let bi = 0; bi < blocks; bi++) steps[bj * blocks + bi] = wet[bj * blocks + bi] ? 1 : blockStep(grid, bi * BLOCK, bj * BLOCK, this.reach < 1 ? 2 : 1);
    // Under a stone street's paving and creeks: cells drawn finer (stonePaving.ts), in blocks at full detail.
    // (Or cut open over what a works has dug.)
    const cuts = t.sited ? tr.cutsNow() : [];
    const fine = tr.fineGround || cuts.length ? new FineMesh() : null;
    const own = fine ? new Uint8Array(TILE * TILE) : null;
    if (fine)
      for (let j = 0; j < TILE; j++) {
        for (let i = 0; i < TILE; i++) {
          let open: CutCell | null = null;
          for (const w of cuts) open ??= w.at(t.x0 + i * CELL, t.z0 + j * CELL);
          if (open) {
            own![j * TILE + i] = 1;
            steps[Math.floor(j / BLOCK) * blocks + Math.floor(i / BLOCK)] = 1;
            const v = j * TV + i;
            addCut(fine, open, t.x0 + i * CELL, t.z0 + j * CELL, [v, v + 1, v + TV, v + TV + 1], { height: t.height, nor, col, mix, kind: kinds });
            continue;
          }
          if (!tr.fineGround) continue;
          // (One cell alone may take some milliseconds.)
          const it = tr.fineGround!.cellSteps(Math.round(t.x0 / CELL) + i, Math.round(t.z0 / CELL) + j);
          let r = it.next();
          for (; !r.done; r = it.next()) yield t.version;
          const c = r.value;
          if (!c) continue;
          own![j * TILE + i] = 1;
          steps[Math.floor(j / BLOCK) * blocks + Math.floor(i / BLOCK)] = 1;
          const v = j * TV + i;
          fine.add(c, t.x0 + i * CELL, t.z0 + j * CELL, [v, v + 1, v + TV, v + TV + 1], { nor, col, mix, kind: kinds });
        }
        yield t.version;
      }
    const stepAt = (bi: number, bj: number) => (bi < 0 || bj < 0 || bi >= blocks || bj >= blocks ? 1 : steps[bj * blocks + bi]);
    const idxs: number[] = [];
    for (let bj = 0; bj < blocks; bj++)
      for (let bi = 0; bi < blocks; bi++)
        blockTriangles(idxs, TV, bi * BLOCK, bj * BLOCK, BLOCK, BLOCK, stepAt(bi, bj), [stepAt(bi - 1, bj), stepAt(bi + 1, bj), stepAt(bi, bj - 1), stepAt(bi, bj + 1)], own ? (i, j) => own[j * TILE + i] > 0 : undefined);
    let sv = TV * TV;
    const edge = (i0: number, j0: number, di: number, dj: number) => {
      for (let s = 0; s < TILE; s++) {
        const a = (j0 + dj * s) * TV + (i0 + di * s);
        const b2 = (j0 + dj * (s + 1)) * TV + (i0 + di * (s + 1));
        const lo = sv;
        for (const src of [a, b2]) {
          pos[sv * 3] = pos[src * 3];
          pos[sv * 3 + 1] = pos[src * 3 + 1] - 12;
          pos[sv * 3 + 2] = pos[src * 3 + 2];
          nor[sv * 3 + 1] = 1;
          col[sv * 3] = col[src * 3] * 0.8;
          col[sv * 3 + 1] = col[src * 3 + 1] * 0.8;
          col[sv * 3 + 2] = col[src * 3 + 2] * 0.8;
          if (kinds) {
            kinds[sv * 2] = kinds[src * 2];
            kinds[sv * 2 + 1] = kinds[src * 2 + 1];
          }
          sv++;
        }
        // Both windings so it shows from either side.
        idxs.push(a, b2, lo, b2, lo + 1, lo, a, lo, b2, b2, lo, lo + 1);
      }
    };
    edge(0, 0, 1, 0);
    edge(0, TILE, 1, 0);
    edge(0, 0, 0, 1);
    edge(TILE, 0, 0, 1);
    const more = fine && fine.idx.length ? fine : null;
    const both = (a: Float32Array, b: number[] | undefined): Float32Array => {
      if (!b) return a;
      const out = new Float32Array(a.length + b.length);
      out.set(a);
      out.set(b, a.length);
      return out;
    };
    if (more) for (const v of more.idx) idxs.push(nv + v);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(both(pos, more?.pos), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(both(nor, more?.nor), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(both(col, more?.col), 3));
    geo.setAttribute('aMix', new THREE.BufferAttribute(both(mix, more?.mix), 2));
    if (kinds) geo.setAttribute('aKind', new THREE.BufferAttribute(both(kinds, more?.kind), 2));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((nv + (more ? more.pos.length / 3 : 0)) * 2), 2));
    geo.setIndex(idxs);
    geo.computeBoundingSphere();
    group.add(new THREE.Mesh(geo, this.kit.terrainMat));

    // Background forest and scrub.
    const trees: TreeInst[] = t.trees.map((o) => ({
      x: o.x,
      z: o.z,
      y: tr.heightAt(o.x, o.z) - 0.15,
      rot: ((o.x * 13.1 + o.z * 7.7) % 6.28 + 6.28) % 6.28,
      s: o.scale,
      sp: o.sp ?? 'pine',
      bright: o.bright ?? 1,
      leg: o.leg ?? 0,
    }));
    for (const sc of t.scrub) trees.push({ x: sc.x, z: sc.z, y: tr.heightAt(sc.x, sc.z) - 0.1, rot: sc.r * 6.28, s: sc.s, sp: tr.pickSpecies(sc.r, tr.legBiome(sc.leg)), bright: 0.8 + sc.r * 0.3, leg: sc.leg });
    yield t.version;
    this.addTrees(group, trees, repPal);
    this.dressTile(t, group);
  }

  /** Trees from the shared card texture of their biome: one draw call per biome. */
  protected addTrees(group: THREE.Object3D, trees: TreeInst[], pal: Pal): void {
    const legs = new Map<number, Map<Species, TreeInst[]>>();
    for (const t of trees) {
      let by = legs.get(t.leg);
      if (!by) legs.set(t.leg, (by = new Map()));
      let l = by.get(t.sp);
      if (!l) by.set(t.sp, (l = []));
      l.push(t);
    }
    for (const [leg, by] of legs) {
      const bm = this.track.legBiome(leg);
      // Snow on the branches as the palette has it, but only in snowy country.
      const set = this.kit.cards(leg === pal.leg ? pal.snow : bm.snowCaps, bm);
      const all: CardInst[] = [];
      for (const [sp, list] of by) {
        if (sp === 'jungle' && !jungleAsCards()) {
          instancedJungle(group, this.kit.jungle(bm), list, 1e6, (x, z) => this.track.heightAt(x, z));
          continue;
        }
        const rects = set.rects.get(sp) ?? set.rects.get('pine')!;
        const [w, h] = TREE_DIM[sp];
        list.forEach((it, i) => all.push({ ...it, card: rects[i % rects.length], w, h, wind: TREE_WIND[sp] }));
      }
      if (all.length) this.treesDrawn(group, all, instancedCards(group, set.mat, all, 1e6));
    }
  }

  /** Tree cards were drawn under `group`: instance i of a mesh draws
   *  `all[mesh.userData.cards[i]]`. Cacti fall over when hit (trail/cactus.ts). */
  protected treesDrawn(group: THREE.Object3D, all: CardInst[], meshes: THREE.InstancedMesh[]): void {
    cacti.register(group, all, meshes, (owner, at, parts) => knock.add(owner, 'cactus', at, parts));
  }

  /** Ruts and scuffs over the brake streaks and worn line of a loose road. */
  private addRuts(group: THREE.Object3D, from: number, to: number): void {
    if (!this.rallyWear) return;
    const tr = this.track;
    const wear = { brake: 0, cut: 0, hw: 0 };
    this.rutMat ??= wearRutMaterial(tr.base.roadKind === 'snow');
    this.kit.shared.add(this.rutMat);
    const road = { xs: tr.xs, zs: tr.zs, dxs: tr.dxs, dzs: tr.dzs, heightAt: (x: number, z: number) => tr.heightAt(x, z), normalAt: (x: number, z: number, out: { x: number; y: number; z: number }) => tr.normalAt(x, z, out) };
    addWearRuts(group, road, from, to, (i) => {
      if (tr.biomeAt(i).roadKind === 'tarmac' || tr.tunnelIdx(i) || !this.drawRoadAt(i)) return null;
      tr.wearAt(i, wear);
      wear.hw = tr.halfAt(i);
      return wear;
    }, this.rutMat, tr.base.seed);
  }

  // ---------------------------------------------------------------- road pieces
  /** Builds a road piece into `group` in steps (yields between them), so the
   *  streaming loop can spread one piece over several frames. */
  protected *buildPiece(pc: Piece, group: THREE.Group): Generator<void, void, void> {
    const tr = this.track;
    const kit = this.kit;
    const q = this.quality;
    const b = tr.base;
    const mid = (pc.a + pc.b) >> 1;
    const midPal = this.palAt(mid);
    /** The piece's biome (the one with the upper hand at its middle), dressed. */
    const mb = midPal.biome;
    const md = tr.dressedAt(tr.sectorOf(mid), midPal.leg);
    const nrm = { x: 0, y: 1, z: 0 };
    const dry = (x: number, z: number, margin = 0.4) => tr.waterLevel === null || tr.heightAt(x, z) > tr.waterLevel + margin;

    // ---- road ribbon
    {
      const C = 7;
      const rows: number[] = [];
      for (let i = pc.a; i <= pc.b; i += 2) rows.push(i);
      if (rows[rows.length - 1] !== pc.b) rows.push(pc.b);
      const verts: DV[] = [];
      const tmp = new THREE.Color();
      const iceCol = new THREE.Color(0xb8cede);
      // Where the road surface changes kind (a biome change), the ribbon is cut in two.
      const cut = tr.legEdgesIn(pc.a, pc.b).map((e) => e.at).find((at) => at > pc.a && at < pc.b && tr.biomeAt(at - 1).roadKind !== tr.biomeAt(at + 1).roadKind) ?? Infinity;
      const wear = { brake: 0, cut: 0 };
      /** A quarry's way is rolled stone. */
      const pits = !!tr.works && rows.some((i) => this.rolledAt(i));
      for (const i of rows) {
        const p = this.palAt(i);
        const rut = p.biome.roadKind === 'tarmac' ? 1 : RUT;
        const px = tr.xs[i];
        const pz = tr.zs[i];
        const sx = -tr.dzs[i];
        const sz = tr.dxs[i];
        const hw = tr.halfAt(i);
        const half = hw + 0.9;
        const cols = [-half, -hw, -hw * 0.45, 0, hw * 0.45, hw, half];
        tr.wearAt(i, wear);
        for (let c = 0; c < C; c++) {
          const x = px + sx * cols[c];
          const z = pz + sz * cols[c];
          const e = c === 0 || c === C - 1;
          const n = fbm(x / 12, z / 12, b.seed + 11, 2) * 0.5 + 0.5;
          if (pits && this.rolledAt(i)) tmp.setHex(ROAD_LOOK.gravel.color).lerp(this.yardNow.setHex(ROAD_LOOK.gravel.color2), n);
          else tmp.copy(p.road).lerp(p.road2, n);
          if (e) tmp.lerp(p.edge, 0.7);
          else if (tr.iceAt(i, x, z)) tmp.lerp(iceCol, 0.5);
          // The loose edge darkens toward the verge.
          if (!e && (c === 1 || c === C - 2)) tmp.lerp(p.edge, 0.22);
          if (c === 2 || c === 4) tmp.multiplyScalar(rut);
          // Brake streaks before slow corners and the line worn through them.
          if (c === 2 || c === 4) tmp.multiplyScalar(1 - (this.rallyWear && p.biome.roadKind !== 'tarmac' ? LOOSE_BRAKE : 0.32) * wear.brake);
          if (wear.cut !== 0 && p.biome.roadKind !== 'tarmac') {
            if (c === (wear.cut > 0 ? 1 : 5) || c === (wear.cut > 0 ? 2 : 4)) tmp.multiplyScalar(1 - 0.18 * Math.abs(wear.cut));
            if (c === (wear.cut > 0 ? 5 : 1)) tmp.lerp(p.road2, 0.35 * Math.abs(wear.cut)).multiplyScalar(1 + 0.12 * Math.abs(wear.cut));
          }
          if (tr.tunnelIdx(i)) tmp.multiplyScalar(0.45);
          this.tintRoad(i, c, x, z, tmp);
          tmp.multiplyScalar(this.shadeAt(x, z, p));
          verts.push({ x, z, a: [tmp.r, tmp.g, tmp.b, (cols[c] + half) / (2 * half), i / 18] });
        }
      }
      // Painted lines (era-2 lands): into the ribbon's own meshes, on the paved parts.
      const lines = new RoadLines(tr, () => tr.fabrics.values());
      const lineRow = (r: number): LineRow => {
        const i = rows[r];
        const x = tr.xs[i];
        const z = tr.zs[i];
        return { i, x, z, sx: -tr.dzs[i], sz: tr.dxs[i], hw: tr.halfAt(i), rgb: verts[r * C + 3].a, shade: this.shadeAt(x, z, this.palAt(i)) * (tr.tunnelIdx(i) ? 0.45 : 1), reach: Infinity };
      };
      // Draping is spread over several steps to keep frames even.
      const drape = new Drape(tr, 0.03, [3, 2], 0.018);
      const after = Number.isFinite(cut) ? new Drape(tr, 0.03, [3, 2], 0.018) : drape;
      const rolled = pits ? new Drape(tr, 0.03, [3, 2], 0.018) : null;
      for (let r = 0; r < rows.length - 1; r++) {
        if (r % 16 === 0) yield;
        if (!this.drawRoadAt(rows[r]) && !this.drawRoadAt(rows[r + 1])) continue;
        const inPit = !!rolled && this.rolledAt(rows[r]);
        const into = inPit ? rolled! : rows[r] < cut ? drape : after;
        this.stripAt(into, verts.slice(r * C, (r + 1) * C), verts.slice((r + 1) * C, (r + 2) * C), rows[r], 'road');
        const bm = tr.biomeAt(rows[r]);
        if (!inPit && hasLines(bm) && bm.roadKind === 'tarmac' && !tr.pavedAt?.(rows[r]) && this.drawRoadAt(rows[r]) && this.drawRoadAt(rows[r + 1])) lines.paint(into, bm, lineRow(r), lineRow(r + 1));
      }
      if (rolled?.attr[0].length) group.add(new THREE.Mesh(rolled.geometry(['color', 'uv']), kit.roadMat(midPal.sheen, 'gravel')));
      if (after === drape) {
        if (drape.attr[0].length) group.add(new THREE.Mesh(drape.geometry(['color', 'uv']), kit.roadMat(midPal.sheen, mb.roadKind)));
      }
      else
        for (const [d, at] of [
          [drape, cut - 1],
          [after, cut + 1],
        ] as const)
          if (d.attr[0].length) group.add(new THREE.Mesh(d.geometry(['color', 'uv']), kit.roadMat(midPal.sheen, tr.biomeAt(at).roadKind)));
    }
    yield;
    this.addRuts(group, pc.a, pc.b);
    yield;

    // ---- verge
    {
      const ground = this.groundSampler();
      const inner = new THREE.Color();
      const section = (i: number, side: number): DV[] => {
        const p = this.palAt(i);
        const hw = tr.halfAt(i);
        const half = hw + 0.9;
        const at = (off: number): [number, number] => [tr.xs[i] - tr.dzs[i] * off * side, tr.zs[i] + tr.dxs[i] * off * side];
        const [ex, ez] = at(half);
        inner.copy(p.verge).multiplyScalar(this.shadeAt(ex, ez, p));
        return vergeSection(side, hw, half, fbm(i / 5, side * 3.3, b.seed + 73, 2) * 0.35, at, ground, inner);
      };
      const drape = new Drape(tr, 0.012, tr.switching ? [3, 2, 2] : [3, 2]);
      for (const side of [-1, 1]) {
        let prev = section(pc.a, side);
        for (let i = pc.a; i < pc.b; i += 2) {
          if ((i - pc.a) % 24 === 0) yield;
          const next = section(Math.min(pc.b, i + 2), side);
          if (!tr.tunnelIdx(i) && !(tr.works && (tr.siteOf(i) || tr.siteOf(i + 2))) && !alongCreek(tr, prev, next) && !tr.pavedSide(side, i, Math.min(pc.b, i + 2)) && (this.drawRoadAt(i) || this.drawRoadAt(Math.min(pc.b, i + 2)))) this.stripAt(drape, prev, next, i, 'verge');
          prev = next;
        }
      }
      if (drape.attr[0].length) group.add(new THREE.Mesh(drape.geometry(tr.switching ? ['color', 'aMix', 'aKind'] : ['color', 'aMix']), kit.vergeMat));
    }
    yield;

    // ---- mud (mud.ts): the piece's pools, one mesh
    if (tr.mud.count) {
      const own = tr.mud.patches.filter((m) => m.owner === pc.index);
      const geo = own.length ? mudGeometry(tr, own, (m) => this.mudUnder(m, midPal)) : null;
      if (geo) group.add(mudMesh(geo, this.mudMat));
      yield;
    }

    // ---- marker poles
    if (this.markerPoles) {
      const list: Inst[] = [];
      for (let i = Math.ceil((pc.a - 10) / 16) * 16 + 10; i < pc.b; i += 16)
        for (const side of [-1, 1]) {
          if (tr.tunnelIdx(i, 4) || tr.siteOf(i, 6)) continue;
          const x = tr.xs[i] - tr.dzs[i] * side * (tr.halfAt(i) + 1.4);
          const z = tr.zs[i] + tr.dxs[i] * side * (tr.halfAt(i) + 1.4);
          if (noGrowth(tr, x, z) || tr.inMouth(x, z, 0)) continue;
          list.push({ x, z, y: tr.heightAt(x, z), rot: 0, s: 1 });
        }
      if (list.length) {
        const refs = instanced(group, kit.poleGeo, kit.plainMat, list, 1e6);
        list.forEach((it, i) => knock.add(group, 'marker', it, [refs[i]]));
      }
    }

    // ---- roadside trees and rocks
    {
      const trees: TreeInst[] = [];
      const rocks: Inst[] = [];
      // Rocks take on the colour of their biome's stone.
      const stone = (leg: number) => (leg === 0 ? undefined : this.rockTint(leg));
      for (const o of pc.obstacles) {
        if (o.kind === 'tree') trees.push({ x: o.x, z: o.z, y: tr.heightAt(o.x, o.z) - 0.15, rot: (o.bright ?? 1) * 20, s: o.scale, sp: o.sp ?? 'pine', bright: o.bright, leg: o.leg ?? 0 });
        else if (o.kind === 'rock') {
          const bright = 0.85 + (((o.z * 3.1) % 1) + 1) % 1 * 0.3;
          const tint = stone(o.leg ?? 0)?.clone().multiplyScalar(bright);
          rocks.push({ x: o.x, z: o.z, y: tr.heightAt(o.x, o.z) - 0.3, rot: (o.x * 1.7) % 6.28, s: o.scale, bright, tint });
        }
      }
      this.addTrees(group, trees, midPal);
      yield;
      const rng = mulberry32(b.seed * 17 + pc.index * 131 + 1);
      // Pebbles in the verge.
      const small: Inst[] = [];
      const pebble = stone(midPal.leg);
      const ns = Math.round(135 * q * (mb.groundKind === 'snow' ? 0.3 : 1));
      for (let k = 0; k < ns; k++) {
        const i = pc.a + Math.floor(rng() * (pc.b - pc.a));
        const side = rng() < 0.5 ? -1 : 1;
        const off = this.growOut(i, this.growFrom(i) + 1.2 + rng() * 9);
        const x = tr.xs[i] - tr.dzs[i] * side * off;
        const z = tr.zs[i] + tr.dxs[i] * side * off;
        if (tr.distanceToRoad(x, z) < this.growFrom(i) + 1 || tr.tunnelIdx(i, 3) || (tr.works && tr.clearSpot(x, z))) continue;
        const bright = 0.8 + rng() * 0.4;
        small.push({ x, z, y: tr.heightAt(x, z) - 0.2, rot: rng() * 6.28, s: 0.12 + rng() * 0.25, bright, tint: pebble?.clone().multiplyScalar(bright) });
      }
      const r0 = rocks.filter((_, i) => i % 2 === 0);
      const r1 = rocks.filter((_, i) => i % 2 === 1);
      this.addRocks(group, [
        [kit.rockGeos[0], r0],
        [kit.rockGeos[1], r1],
        [kit.rockGeos[2], small],
      ]);

      // Undergrowth bushes.
      if (mb.species.leafy || mb.species.pine) {
        const list: Inst[] = [];
        const n = Math.round(175 * q * (mb.groundKind === 'snow' ? 0.4 : 1));
        yield;
        for (let k = 0; k < n; k++) {
          const i = pc.a + Math.floor(rng() * (pc.b - pc.a));
          const side = rng() < 0.5 ? -1 : 1;
          const off = this.growOut(i, this.growFrom(i) + 3 + Math.pow(rng(), 1.3) * 40);
          const x = tr.xs[i] - tr.dzs[i] * side * off + (rng() - 0.5) * 3;
          const z = tr.zs[i] + tr.dxs[i] * side * off + (rng() - 0.5) * 3;
          if (tr.distanceToRoad(x, z) < this.growFrom(i) + 2.5 || !dry(x, z) || (tr.coast && tr.coast.sandAt(x, z) > 0.3) || tr.clearSpot(x, z) || tr.pavedAtPoint(x, z)) continue;
          list.push({ x, z, y: tr.heightAt(x, z) - 0.1, rot: rng() * 6.28, s: 0.6 + rng() * 0.7, bright: 0.75 + rng() * 0.35 });
        }
        if (list.length) instanced(group, kit.bushGeo, kit.bushMat, list, 1e6);
      }
      yield;

      // Grass and flowers.
      const n = Math.round(1700 * q * tr.blendAt(mid, (x) => x.grass));
      const plain: Inst[] = [];
      const flowery: Inst[] = [];
      for (let k = 0; k < n; k++) {
        if (k % (tr.works ? 50 : 250) === 49) yield;
        const i = pc.a + Math.floor(rng() * (pc.b - pc.a));
        const side = rng() < 0.5 ? -1 : 1;
        const far = rng() < 0.3;
        const off = this.growOut(i, this.growFrom(i) + 0.8 + (far ? 10 + rng() * 50 : Math.pow(rng(), 1.7) * 14));
        const x = tr.xs[i] - tr.dzs[i] * side * off + (rng() - 0.5) * 2;
        const z = tr.zs[i] + tr.dxs[i] * side * off + (rng() - 0.5) * 2;
        if (tr.distanceToRoad(x, z) < this.growFrom(i) + 0.6 || !dry(x, z, 0.2) || (tr.coast && rng() < tr.coast.sandAt(x, z) * 0.95) || tr.clearSpot(x, z)) continue;
        tr.normalAt(x, z, nrm);
        if (nrm.y < 0.75) continue;
        if (rng() < tr.forestAt(x, z) * 0.6) continue;
        if (tr.pavedAtPoint(x, z)) continue;
        const it = { x, z, y: tr.heightAt(x, z) - 0.05, rot: rng() * 3.14, s: 0.6 + rng() * 0.8, sy: 0.7 + rng() * 0.6, bright: 0.62 + rng() * 0.35 };
        if (midPal.flowers && rng() < 0.18) flowery.push(it);
        else plain.push(it);
      }
      yield;
      if (plain.length) instanced(group, kit.tuftGeo, kit.tuft(false, midPal.grass, mb), plain, 1e6);
      if (flowery.length) instanced(group, kit.tuftGeo, kit.tuft(true, midPal.grass, mb), flowery, 1e6);
    }
    yield;

    // ---- rally dressing
    {
      const gy = (x: number, z: number) => tr.heightAt(x, z);
      const props = pc.props;
      const at = (p: Prop, s = 1): Inst => ({ x: p.x, y: gy(p.x, p.z), z: p.z, rot: p.rot, s });
      for (const [dir, g] of [
        [1, kit.chevronGeos[0]],
        [-1, kit.chevronGeos[1]],
      ] as const) {
        const list = props.filter((p) => p.kind === 'chevron' && p.dir === dir).map((p) => at(p));
        if (!list.length) continue;
        const faces = instanced(group, g, kit.chevronMat, list, 1e6);
        const posts = instanced(group, kit.postGeo, kit.plainMat, list, 1e6);
        list.forEach((it, i) => knock.add(group, 'chevron', it, [faces[i], posts[i]]));
      }
      yield;
      // Warnings in towns and before side streets (warnSigns.ts).
      addWarnings(group, { road: tr, lo: Math.max(pc.a, 60), hi: pc.b, notes: tr.notesIn(pc.a - 200, pc.b + 60).filter((n) => !tr.siteOf(n.index, 4)), fabrics: [...tr.fabrics.values()], town: null, props, rails: pc.rails });
      yield;
      const boards = props.filter((p) => p.kind === 'board').map((p) => at(p, 1.6));
      if (boards.length) {
        const faces = instanced(group, kit.boardGeo, kit.boardMat, boards, 1e6);
        const posts = instanced(group, kit.postGeo, kit.plainMat, boards, 1e6);
        boards.forEach((it, i) => knock.add(group, 'board', it, [faces[i], posts[i]]));
      }
      const bales = props.filter((p) => p.kind === 'bale').map((p) => ({ x: p.x, z: p.z, y: gy(p.x, p.z) - 0.05, rot: p.rot, s: 1, bright: 0.85 + (p.seed % 7) * 0.04 }));
      if (bales.length) instanced(group, kit.baleGeo, kit.baleMat, bales, 1e6);
      addStacks(group, props, gy, 1e6, { tires: kit.tireGeo, block: kit.blockGeo, mat: kit.plainMat });
      const people = props.filter((p) => p.kind === 'spectator');
      if (people.length) {
        const jackets = [0xc8202a, 0x1f4aa0, 0xf2c21a, 0x2e8a4a, 0xe8e4da, 0x222222, 0xe86a1a, 0x7a3a9a];
        const rest: Inst[] = [];
        const down: Inst[] = [];
        const up: Inst[] = [];
        for (const p of people) {
          const s = 0.92 + ((p.seed % 13) / 13) * 0.16;
          const base = { x: p.x, z: p.z, y: gy(p.x, p.z), rot: p.rot, s };
          rest.push({ ...base, bright: 0.85 + (p.seed % 5) * 0.05 });
          (p.seed % 4 === 0 ? up : down).push({ ...base, tint: new THREE.Color(jackets[p.seed % jackets.length]) });
        }
        const bodies = instanced(group, kit.personRest, kit.plainMat, rest, 1e6);
        const downs = down.length ? instanced(group, kit.personDown, kit.plainMat, down, 1e6) : [];
        const ups = up.length ? instanced(group, kit.personUp, kit.plainMat, up, 1e6) : [];
        // (They step out of the car's way: peopleAside.ts.)
        let d = 0;
        let u = 0;
        people.forEach((p, i) => {
          const top = p.seed % 4 === 0 ? ups[u++] : downs[d++];
          aside.add({ owner: group, members: [{ x: p.x, z: p.z }], ground: gy, yaw: p.rot, draw: drawInstances([bodies[i], top] as InstanceRef[]) });
        });
      }
      const tposts = props.filter((p) => p.kind === 'tapePost').map((p) => ({ x: p.x, z: p.z, y: gy(p.x, p.z), rot: 0, s: 1 }));
      if (tposts.length) {
        const refs = instanced(group, kit.tapePostGeo, kit.plainMat, tposts, 1e6);
        tposts.forEach((it, i) => knock.add(group, 'tapePost', it, [refs[i]]));
      }
      knock.tapeMesh(group, pc.tapes, gy, kit.doubleMat);
    }
    yield;

    // ---- set pieces and landmarks (a piece draws those that start within it)
    {
      const mine = (i: number) => i >= pc.a && i < pc.b;
      const road: RoadLike = { biome: tr.switching ? md : tr.biome, xs: tr.xs, zs: tr.zs, ys: tr.ys, dxs: tr.dxs, dzs: tr.dzs, halfAt: (i) => tr.halfAt(i), groundAt: (x, z) => tr.heightAt(x, z) };
      addFords(group, road, tr.fords.filter((f) => mine(f.i)));
      addTunnels(group, road, tr.tunnels.filter((t) => mine(t.a)));
      const arches = tr.arches.filter(mine);
      if (arches.length) addArches(group, road, arches, rockGeometry, retroMaterial({ map: T.rockTexture(b.seed + 52), texGain: 1.6 }), tr.switching ? md : b);
      yield;
      if (pc.rails.length) {
        const gb = new GB();
        const metal = new GB();
        // Only the heights are asked of the track by these.
        pc.rails.forEach((rl, k) => addRail(gb, metal, rl, tr as unknown as Stage, tr.switching ? md : tr.biome, k * 31 + pc.index));
        for (const [g, mat] of [
          [gb, retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas() })],
          [metal, retroMaterial({ side: THREE.DoubleSide, reflect: 0.25, spec: 0.7, gloss: 30, atlas: surfaceAtlas() })],
        ] as const) {
          const geo = g.geometry();
          if (geo) group.add(new THREE.Mesh(geo, mat));
        }
      }
      yield;
      if (pc.landmarks.length) group.userData.spinners = addLandmarks(group, road, pc.landmarks);
      // The public road and service park at the start; the stop control past a finish.
      const ends = pc.index === 0 ? tr.endProps.filter((p) => p.kind !== 'stop') : [];
      const stop = Number.isFinite(tr.finishIndex) ? tr.finishIndex + 130 : -1;
      if (stop >= pc.a && stop < pc.b) ends.push(...tr.endProps.filter((p) => p.kind === 'stop'));
      const heights = { heightAt: (x: number, z: number) => tr.heightAt(x, z), normalAt: (x: number, z: number, o: { x: number; y: number; z: number }) => tr.normalAt(x, z, o) };
      if (ends.length || (pc.index === 0 && tr.junctions.length)) addEnds(group, { ...heights, biome: tr.biome, junctions: pc.index === 0 ? tr.junctions : [], endProps: ends, signSeed: tr.signSeed });
      yield;
      // Aqueducts, hilltop towns and ski runs placed by this piece.
      const mineV = (v: { p: number }) => v.p === pc.index;
      const aqs = tr.aqueducts.filter(mineV);
      const towns = tr.hilltops.filter(mineV);
      const runs = tr.skiRuns.filter(mineV);
      const g: VistaGround = { ...heights, biome: md, groundAt: (x, z) => tr.heightAt(x, z), clearance: (x, z) => tr.clearance(x, z) };
      for (let k = 0; k < Math.max(1, towns.length, runs.length); k++) vistaMeshes(group, g, { aqueducts: k === 0 ? aqs : [], hilltop: towns[k] ?? null, ski: runs[k] ?? null }, true);
    }
    yield;

    // ---- gantries
    const gantry = (i: number, color: number, label: string) => {
      if (i < pc.a || i >= pc.b || i >= tr.final) return;
      placeGantry(group, tr, i, color, label).userData.owned = true;
    };
    gantry(tr.startIndex, 0x2a7a3a, 'START');
    if (this.sectorGantries) for (const m of tr.boundariesIn(pc.a, pc.b)) gantry(m, 0x2a4a9a, `SECTOR ${tr.sectorOf(m) + 1}`);
    if (this.finishGantry && Number.isFinite(tr.finishIndex)) gantry(tr.finishIndex, 0xb02a2a, 'FINISH');
    yield* this.dressPiece(pc, group);
  }

  // ---------------------------------------------------------------- hooks
  // Extension points for a view of a track built on EndlessTrack (trail mode).
  // Each does nothing here, so the endless rally draws exactly as before.

  /** Hook (trail mode): lay one row of the road ribbon or of a verge, from
   *  road sample i to the next row. All of it, for rally. */
  protected stripAt(drape: Drape, prev: DV[], next: DV[], _i: number, _what: 'road' | 'verge'): void {
    strip(drape, prev, next);
  }

  /** Hook (trail mode): where pebbles, undergrowth and grass start beside road
   *  sample i (they keep this far plus a little from the centreline). The
   *  road's half width, for rally. */
  protected growFrom(i: number): number {
    return this.track.halfAt(i);
  }

  /** Hook (trail mode): how far out from road sample i a pebble, bush or tuft
   *  drawn `off` metres out (from growFrom) is placed instead. As drawn, for rally. */
  protected growOut(_i: number, off: number): number {
    return off;
  }

  /** Hook (trail mode): is the road ribbon (and its verge strip) drawn at
   *  sample i? Where it is not, the ground shows through. For rally everywhere
   *  but on the floors of a works. */
  protected drawRoadAt(i: number): boolean {
    return !this.track.works || !this.track.onWorks(i);
  }

  /** Is the way rolled stone here (down in a quarry)? */
  private rolledAt(i: number): boolean {
    const s = this.track.siteOf(i);
    return !!s?.pit && i >= s.a + s.pit.from && i <= s.a + s.pit.to;
  }

  /** Last word on a road ribbon vertex colour (before shading): sample `i`,
   *  column `c` (0 and 6 are the outer verge edges, 3 the centre). */
  protected tintRoad(_i: number, _c: number, _x: number, _z: number, _col: THREE.Color): void {}

  /** Colour of the ground a pool of mud lies on (hook). */
  protected mudUnder(m: MudPatch, p: Pal): number {
    return (m.on ? p.road : p.ca).getHex();
  }

  /** More meshes for a piece, added to its group after everything else
   *  (yield now and then to spread the work over frames). */
  protected *dressPiece(_pc: Piece, _group: THREE.Group): Generator<void, void, void> {}

  /** More meshes for a ground tile, added to its group after its trees. */
  protected dressTile(_t: Tile, _group: THREE.Group): void {}

  /** A piece's roadside rocks and pebbles, each set its own rock shape: one
   *  instanced draw per shape. */
  protected addRocks(group: THREE.Group, sets: [THREE.BufferGeometry, Inst[]][]): void {
    for (const [geo, list] of sets) if (list.length) instanced(group, geo, this.kit.rockMat, list, 1e6);
  }

  /** Whether the road has its red and white marker poles every 16 m. */
  protected get markerPoles(): boolean {
    return true;
  }

  /** Whether the finish has its gantry. */
  protected get finishGantry(): boolean {
    return true;
  }

  /** Whether a gantry stands at each sector boundary. */
  protected get sectorGantries(): boolean {
    return true;
  }

  // ---------------------------------------------------------------- far ring
  protected farKey(fi: number, fj: number): number {
    return (fi + 32768) * 65536 + (fj + 32768);
  }

  protected buildFar(fi: number, fj: number, pal: Pal): THREE.Object3D | null {
    const tr = this.track;
    // Far away the land is that of the biome where the car is.
    const b = tr.switching ? pal.biome : tr.base;
    const focus = Math.max(0, tr.focus);
    const x0 = fi * FT_M;
    const z0 = fj * FT_M;
    const V = FT + 1;
    const hs = new Float32Array((V + 2) * (V + 2));
    const inside = new Uint8Array(V * V);
    // The mountains stand as far back from the road itself as from the guide
    // line: a road that has wandered off the line would otherwise run along
    // their foot, and where the ground of its tiles (no mountains) meets them
    // the far ring stands up as a sheer wall hundreds of metres high.
    const road: number[] = [];
    {
      const cx = x0 + FT_M / 2;
      const cz = z0 + FT_M / 2;
      const r2 = (FT_M * 0.75 + CORRIDOR + 750) ** 2;
      for (let i = 0; i < tr.xs.length; i += FAR_ROAD_STEP) if ((tr.xs[i] - cx) ** 2 + (tr.zs[i] - cz) ** 2 < r2) road.push(tr.xs[i], tr.zs[i]);
    }
    const near2 = CORRIDOR * CORRIDOR;
    const outAt = (x: number, z: number): number => {
      const out = Math.abs(x - tr.guideX(z)) - CORRIDOR;
      if (out <= 0) return out;
      let best = Infinity;
      for (let k = 0; k < road.length; k += 2) {
        const d2 = (road[k] - x) ** 2 + (road[k + 1] - z) ** 2;
        if (d2 < best && (best = d2) < near2) return 0;
      }
      return Math.min(out, Math.sqrt(best) - CORRIDOR);
    };
    // Heights with a one-cell border for normals.
    for (let j = -1; j <= V; j++)
      for (let i = -1; i <= V; i++) {
        const x = x0 + i * FAR_CELL;
        const z = z0 + j * FAR_CELL;
        const t = tr.tileAt(x, z);
        let h: number;
        if (t && this.tileViews.has(t.key)) {
          h = tr.heightAt(x, z) - 3;
          if (i >= 0 && j >= 0 && i < V && j < V) inside[j * V + i] = 1;
        } else h = farLandFor(b, x, z, outAt(x, z), tr.country(x, z), tr.coast);
        hs[(j + 1) * (V + 2) + (i + 1)] = h;
      }
    const idx: number[] = [];
    for (let j = 0; j < FT; j++)
      for (let i = 0; i < FT; i++) {
        const a = j * V + i;
        if (inside[a] && inside[a + 1] && inside[a + V] && inside[a + V + 1]) continue;
        idx.push(a, a + V, a + 1, a + 1, a + V, a + V + 1);
      }
    if (!idx.length) return null;
    const pos = new Float32Array(V * V * 3);
    const nor = new Float32Array(V * V * 3);
    const col = new Float32Array(V * V * 3);
    const mix = new Float32Array(V * V * 2);
    const kinds = tr.switching ? new Float32Array(V * V * 2).fill(0) : null;
    const nv = new THREE.Vector3();
    const tmp = new THREE.Color();
    const H = (i: number, j: number) => hs[(j + 1) * (V + 2) + (i + 1)];
    for (let j = 0; j < V; j++)
      for (let i = 0; i < V; i++) {
        const x = x0 + i * FAR_CELL;
        const z = z0 + j * FAR_CELL;
        const y = H(i, j);
        nv.set(H(i - 1, j) - H(i + 1, j), 2 * FAR_CELL, H(i, j - 1) - H(i, j + 1)).normalize();
        const k = (j * V + i) * 3;
        pos[k] = x;
        pos[k + 1] = y;
        pos[k + 2] = z;
        nor[k] = nv.x;
        nor[k + 1] = nv.y;
        nor[k + 2] = nv.z;
        const here = tr.valley ? this.snowed(pal, focus, tr.valley.share(x, z)) : pal;
        const [m0, m1] = this.groundAt(here, x, z, y, nv.y, 1e9, tmp, ROAD_HALF);
        const f = tr.forestAt(x, z, -1);
        if (f > 0) tmp.lerp(pal.tree, f * 0.7 * (1 - pal.kind[0] * 0.4));
        col[k] = tmp.r;
        col[k + 1] = tmp.g;
        col[k + 2] = tmp.b;
        mix[(j * V + i) * 2] = m0;
        mix[(j * V + i) * 2 + 1] = m1;
        if (kinds) {
          kinds[(j * V + i) * 2] = pal.kind[0];
          kinds[(j * V + i) * 2 + 1] = pal.kind[1];
        }
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 2));
    if (kinds) geo.setAttribute('aKind', new THREE.BufferAttribute(kinds, 2));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(V * V * 2), 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return new THREE.Mesh(geo, this.kit.terrainMat);
  }

  protected markFarDirty(x0: number, z0: number, x1: number, z1: number): void {
    for (let fj = Math.floor((z0 - FAR_CELL) / FT_M); fj <= Math.floor((z1 + FAR_CELL) / FT_M); fj++)
      for (let fi = Math.floor((x0 - FAR_CELL) / FT_M); fi <= Math.floor((x1 + FAR_CELL) / FT_M); fi++) {
        const k = this.farKey(fi, fj);
        if (this.farViews.has(k)) this.farDirty.add(k);
      }
  }

  // ---------------------------------------------------------------- disposal
  protected disposeObj(o: THREE.Object3D): void {
    knock.forget(o);
    const shared = this.kit.shared;
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (m.geometry && !shared.has(m.geometry)) m.geometry.dispose();
      if ((c as THREE.InstancedMesh).isInstancedMesh) (c as THREE.InstancedMesh).dispose();
      const mat = m.material as THREE.ShaderMaterial | undefined;
      if (mat && !shared.has(mat)) {
        const tex = mat.uniforms?.uMap?.value as THREE.Texture | null;
        if (tex && !tex.userData.keep) tex.dispose();
        mat.dispose();
      }
    });
    o.removeFromParent();
  }

  // ---------------------------------------------------------------- streaming
  protected tileReady(t: Tile, carX: number, carZ: number): boolean {
    const tr = this.track;
    const stampedPast = tr.stamped > t.reachMax + 45 || (tr.complete && tr.stamped >= tr.final - 1);
    if (!stampedPast) return false;
    if (t.reachMax + 60 <= tr.placedTo || (tr.complete && tr.placedTo >= tr.final - 2)) return true;
    // Close to the car: build now, even if a later piece might still touch it.
    const dx = t.x0 + TILE_M / 2 - carX;
    const dz = t.z0 + TILE_M / 2 - carZ;
    return dx * dx + dz * dz < 450 * 450;
  }

  /** Does streaming work until `deadline` (performance.now() ms). Returns
   *  true when everything wanted around the car is built. */
  update(progress: number, carX: number, carZ: number, camX: number, camZ: number, deadline: number): boolean {
    // (As in `advance`: what is built asks at no height in particular. At the car's, deep in a works, each question also takes far longer.)
    const tr = this.track;
    const { level } = tr;
    tr.level = NaN;
    try {
      return this.build(progress, carX, carZ, camX, camZ, deadline);
    } finally {
      tr.level = level;
    }
  }

  private build(progress: number, carX: number, carZ: number, camX: number, camZ: number, deadline: number): boolean {
    const tr = this.track;
    let done = tr.advance(progress, this.ahead, deadline);
    // An onsen valley's hills have risen further on (told once a stretch of them stands).
    if (done && tr.valleyMoved) {
      this.markFarDirty(...tr.valleyMoved);
      tr.valleyMoved = null;
    }
    if (done && tr.worksMoved) {
      this.markFarDirty(...tr.worksMoved);
      tr.worksMoved = null;
    }

    // Far colours follow the weather and the biome: rebuild the ring when the sector or biome changes.
    tr.focus = progress;
    const sector = tr.sectorOf(progress);
    const leg = tr.legAt(progress);
    if (sector !== this.farSector || leg !== this.farLeg) {
      this.farSector = sector;
      if (leg !== this.farLeg && this.farLeg >= 0 && tr.switching) this.prewarm(leg + 2);
      this.farLeg = leg;
      for (const k of this.farViews.keys()) this.farDirty.add(k);
    }
    if (tr.switching) this.tintWater(progress);

    // Road pieces (each built over several steps; shown once complete).
    for (;;) {
      if (performance.now() > deadline) return false;
      if (!this.pieceJob) {
        let p = this.firstPiece;
        while (p < tr.pieces.length && (!tr.pieces[p] || this.pieceViews.has(p))) p++;
        const pc = tr.pieces[p];
        if (!pc) break;
        const group = new THREE.Group();
        this.pieceJob = { p, group, it: this.buildPiece(pc, group) };
      }
      done = false;
      const job = this.pieceJob;
      if (job.it.next().done) {
        this.pieceJob = null;
        if (job.p < this.firstPiece) this.disposeObj(job.group);
        else {
          releaseSceneryAfterUpload(job.group, this.since, this.kit.shared);
          this.root.add(job.group);
          this.pieceViews.set(job.p, job.group);
        }
      }
    }

    // Terrain tiles, nearest to the car first.
    for (;;) {
      if (performance.now() > deadline) return false;
      let best: Tile | null = null;
      let bd = Infinity;
      if (!this.tileJob) for (const t of tr.tiles.values()) {
        const v = this.tileViews.get(t.key);
        if (v && v.version === t.version) continue;
        if (!this.tileReady(t, carX, carZ)) continue;
        const d = (t.x0 + TILE_M / 2 - carX) ** 2 + (t.z0 + TILE_M / 2 - carZ) ** 2;
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
      if (!this.tileJob) {
        if (!best) break;
        if (this.tileViews.has(best.key)) tr.unpopulateTile(best);
        const group = new THREE.Group();
        this.tileJob = { t: best, group, it: this.buildTile(best, group), version: -1 };
      }
      done = false;
      const job = this.tileJob;
      const r = job.it.next();
      // The first step populates the tile (adding obstacles); later changes
      // to the tile than that call for another rebuild.
      if (job.version < 0 && !r.done) job.version = r.value;
      if (r.done) {
        this.tileJob = null;
        const t = job.t;
        if (tr.tiles.get(t.key) !== t) {
          this.disposeObj(job.group);
          continue;
        }
        const old = this.tileViews.get(t.key);
        if (old) this.disposeObj(old.obj);
        releaseSceneryAfterUpload(job.group, this.since, this.kit.shared);
        this.tileViews.set(t.key, { obj: job.group, version: job.version });
        this.root.add(job.group);
        if (!old) this.markFarDirty(t.x0, t.z0, t.x0 + TILE_M, t.z0 + TILE_M);
      }
    }

    // Far ring around the camera (across a biome change, all of the one with the upper hand).
    let pal = this.openPal(progress);
    if (tr.switching && this.lmix.n0 !== this.lmix.n1) {
      const m = tr.mixAt(progress, this.mix);
      pal = this.palK(m.k0, m.k1, m.k0 === m.k1 ? 0 : Math.round(m.t * 16), pal.leg);
    }
    const R = this.farR;
    const fi0 = Math.floor((camX - R) / FT_M);
    const fi1 = Math.floor((camX + R) / FT_M);
    const fj0 = Math.floor((camZ - R) / FT_M);
    const fj1 = Math.floor((camZ + R) / FT_M);
    let farBuilds = 0;
    const maxFar = deadline === Infinity ? Infinity : 2;
    for (let fj = fj0; fj <= fj1 && farBuilds < maxFar; fj++)
      for (let fi = fi0; fi <= fi1 && farBuilds < maxFar; fi++) {
        const k = this.farKey(fi, fj);
        if (this.farViews.has(k) && !this.farDirty.has(k)) continue;
        const cx = (fi + 0.5) * FT_M - camX;
        const cz = (fj + 0.5) * FT_M - camZ;
        if (cx * cx + cz * cz > (R + FT_M) ** 2) continue;
        if (performance.now() > deadline) return false;
        const old = this.farViews.get(k);
        if (old) this.disposeObj(old.obj);
        const obj = this.buildFar(fi, fj, pal) ?? new THREE.Group();
        releaseSceneryAfterUpload(obj, this.since, this.kit.shared);
        this.root.add(obj);
        this.farViews.set(k, { obj, version: this.farVersion });
        this.farDirty.delete(k);
        farBuilds++;
        done = false;
      }
    // Dirty far tiles outside the scan (rare) just get rebuilt later.
    if (farBuilds >= maxFar) done = false;

    // Forget what is far behind.
    // A short view keeps less behind the car too.
    const short = this.reach < 0.6;
    const behind = Math.min(progress - (short ? 450 : BEHIND), this.keepFrom);
    const keepNear = short ? 450 : 700;
    while (this.firstPiece < tr.pieces.length && (this.firstPiece + 1) * PIECE < behind) {
      const v = this.pieceViews.get(this.firstPiece);
      if (v) this.disposeObj(v);
      this.pieceViews.delete(this.firstPiece);
      tr.dropPiece(this.firstPiece);
      this.firstPiece++;
    }
    for (const t of [...tr.tiles.values()]) {
      if (t.reachMax >= behind || t.reachMax < 0) continue;
      const dx = t.x0 + TILE_M / 2 - carX;
      const dz = t.z0 + TILE_M / 2 - carZ;
      if (dx * dx + dz * dz < keepNear * keepNear) continue;
      const v = this.tileViews.get(t.key);
      if (v) this.disposeObj(v.obj);
      this.tileViews.delete(t.key);
      tr.dropTile(t);
      this.markFarDirty(t.x0, t.z0, t.x0 + TILE_M, t.z0 + TILE_M);
    }
    for (const [k, v] of this.farViews) {
      const fi = Math.floor(k / 65536) - 32768;
      const fj = (k % 65536) - 32768;
      const cx = (fi + 0.5) * FT_M - camX;
      const cz = (fj + 0.5) * FT_M - camZ;
      if (cx * cx + cz * cz < (R + FT_M * 2) ** 2) continue;
      this.disposeObj(v.obj);
      this.farViews.delete(k);
      this.farDirty.delete(k);
    }

    if (this.water) {
      if (tr.works) this.layWater(camX, camZ);
      else {
        this.water.position.x = Math.round(camX / 50) * 50;
        this.water.position.z = Math.round(camZ / 50) * 50;
      }
    }
    this.updateShores(camZ);
    return done;
  }

  /** The water round the camera, open where the works go below it and stay dry. */
  private layWater(camX: number, camZ: number): void {
    const w = this.water!;
    const tr = this.track;
    let changed = false;
    for (const q of tr.works!.all) if (q.solid && !this.openWater.has(q)) {
      this.openWater.set(q, tr.dryRowsOf(q));
      changed ||= this.openWater.get(q)!.length > 0;
      break;
    }
    for (const [q, rows] of this.openWater) if (!tr.works!.sites.includes(q.s)) {
      this.openWater.delete(q);
      changed ||= rows.length > 0;
    }
    const rows = [...this.openWater.values()].flat();
    // (With openings it is made anew wherever it moves to: seldom, it reaches far enough.)
    const step = rows.length ? 400 : 50;
    const [x, z] = [Math.round(camX / step) * step, Math.round(camZ / step) * step];
    if (!changed && (Math.abs(camX - this.waterAt[0]) < step * 0.7 && Math.abs(camZ - this.waterAt[1]) < step * 0.7)) return;
    this.waterAt = [x, z];
    w.position.x = x;
    w.position.z = z;
    if (!rows.length && !changed) return;
    const h = tr.base.fogFar * 2 + FT_M;
    w.geometry.dispose();
    w.geometry = colorGeo(rows.length ? waterSheet(-h, h, -h, h, rows.map(([p, q, at]) => [p - x, q - x, at - z])) : new THREE.PlaneGeometry(h * 2, h * 2).rotateX(-Math.PI / 2), tr.base.water!.color);
    if (tr.switching) this.colorWater();
  }

  /** Surf and boats for the coast near the camera. */
  protected updateShores(camZ: number): void {
    const tr = this.track;
    const coast = tr.coast;
    if (!coast) return;
    const SHORE_M = 240;
    const mid = Math.floor(camZ / SHORE_M);
    for (const [k, g] of this.shores)
      if (Math.abs(k - mid) > 6) {
        this.dropShore(g);
        this.shores.delete(k);
      }
    // One new stretch per frame, nearest first.
    for (let n = 0; n <= 10; n++) {
      const k = mid + (n % 2 ? (n + 1) >> 1 : -(n >> 1));
      if (this.shores.has(k)) continue;
      const g = new THREE.Group();
      const geo = surfGeometry(coast, (x, z) => tr.heightAt(x, z), k * SHORE_M, (k + 1) * SHORE_M, tr.works ? (x, z) => tr.harborAt(x, z, 4) : undefined);
      if (geo) g.add(new THREE.Mesh(geo, this.surfMat));
      fleet(g, coast, tr.base.seed + 91 + k * 37, k * SHORE_M, (k + 1) * SHORE_M, tr.works ? (x, z) => tr.harborAt(x, z, 20) : undefined);
      this.shores.set(k, g);
      this.root.add(g);
      break;
    }
  }

  protected dropShore(g: THREE.Group): void {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.geometry) return;
      m.geometry.dispose();
      if (m.material !== this.surfMat) (m.material as THREE.Material).dispose();
    });
    g.removeFromParent();
  }

  /** Turns the windmill sails. */
  animate(dt: number): void {
    for (const view of this.pieceViews.values()) for (const wheel of (view.userData.spinners as THREE.Object3D[] | undefined) ?? []) wheel.rotation.z += dt * 0.7;
  }

  /** Builds everything needed around the start (blocking). */
  prime(progress: number, carX: number, carZ: number): void {
    for (let guard = 0; guard < 50; guard++) if (this.update(progress, carX, carZ, carX, carZ, Infinity)) break;
  }

  /** Sets how far ahead (share of the normal view distance) scenery is built. */
  setReach(reach: number): void {
    this.reach = reach;
    this.ahead = Math.round(Math.min(1800, this.track.base.fogFar * reach * 1.35));
    this.farR = this.track.base.fogFar * reach * 2;
  }

  /** Drop all built scenery (e.g. after a graphics change); data stays. */
  clearViews(): void {
    if (this.pieceJob) this.disposeObj(this.pieceJob.group);
    this.pieceJob = null;
    if (this.tileJob) this.disposeObj(this.tileJob.group);
    this.tileJob = null;
    for (const v of this.pieceViews.values()) this.disposeObj(v);
    for (const v of this.tileViews.values()) this.disposeObj(v.obj);
    for (const v of this.farViews.values()) this.disposeObj(v.obj);
    for (const t of this.track.tiles.values()) this.track.unpopulateTile(t);
    for (const g of this.shores.values()) this.dropShore(g);
    this.shores.clear();
    this.pieceViews.clear();
    this.tileViews.clear();
    this.farViews.clear();
    this.farDirty.clear();
  }

  dispose(): void {
    this.sites?.dispose();
    this.track.works?.end();
    this.clearViews();
    if (this.water) {
      this.water.geometry.dispose();
      this.water.removeFromParent();
    }
    this.surfMat.dispose();
    this.rutMat?.dispose();
    cacti.detach();
    this.kit.dispose();
  }

  /** Counts for the debug readout. */
  stats(): string {
    return `tiles ${this.tileViews.size}/${this.track.tiles.size} pieces ${this.pieceViews.size} far ${this.farViews.size}${this.sites ? ` ${this.sites.stats()}` : ''}`;
  }
}
