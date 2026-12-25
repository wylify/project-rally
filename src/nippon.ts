// Set pieces of Japan in blossom (Sakura Pass, Sakura Valley): the look of
// towns and their web of wires (nipponMesh.ts, through the town kit's hooks),
// the districts' own scenery (cedar groves with their shrine steps, sakura
// avenues meeting over the road with lanterns and picnic mats, paddies with
// scarecrows, shrine approaches, lakes with boathouses and swan boats, mirrors
// and chevrons on the pass, onsen steam, a castle on its hill), and Mount Fuji
// on the horizon (nipponFuji.ts). Falling petals and life are WP5's.
// See docs/new-biomes-plan.md §2 and docs/biome-handover/wp4-japan.md.

import * as THREE from 'three';
import { surfaceAtlas } from './atlas';
import type { Biome } from './biomes';
import type { District } from './districts';
import type { FabricRoad } from './fabric';
import { clamp, stream } from './noise';
import { knock } from './knock';
import { LooseList } from './looseProps';
import { retroMaterial } from './retro';
import { settings } from './settings';
import { SetPieces } from './setpieces';
import type { Built, SetRoad, StretchCtx } from './setpieces';
import { TREE_DIM, TREE_WIND, instancedCards, treeCardTextures } from './stageMesh';
import type { CardInst, Species } from './stageMesh';
import { GB } from './structures';
import * as T from './textures';
import { layoutPlot, toWorld } from './townKit';
import { townSteps } from './townKitMesh';
import { streetHouses } from './nipponEnds';
import { lanes } from './nipponLanes';
import { atMouth, axisOf, onAxis, onStreet, WALK as STREET_WALK } from './sideStreets';
import type { LaneHost } from './nipponLanes';
import { paletteFor } from './structures';
import type { TownHooks } from './townKitMesh';
import { Fuji, snowLineFor } from './nipponFuji';
import { drawRoadFeatures } from './nipponRoad';
import { drawStreet } from './nipponStreet';
import { plumeMesh } from './plume';
import type { Plume } from './plume';
import { inFootbridge } from './yards';
import { evenGround, SIGN_GROUND, THING_GROUND, type GroundRule } from './roadside';
import type { Crown, CrownSource } from './petals';
import { glowMesh } from './onsenGlow';
import { gardenTrees, matsuCard, NIPPON_DIM, willowCard } from './nipponTrees';
import { NIPPON_HOOKS, jizo, redBridges, seasonOf, stoneLantern } from './nipponMesh';
import { boathouse, busStop, castle, chevron, cornerMirror, hokora, moss, persimmon, picnic, scarecrow, shrineSteps, swanBoat } from './nipponSites';

/** Salt of this module's stretch seeds. Never change it once shipped. */
const SALT = 0x5ab1c3d7;
const FUJI_SALT = 0x3f7a1c95;
/** No two corner mirrors closer than this along the road (m). */
const MIRROR_GAP = 350;

interface NBuilt extends Built {
  /** Sakura crowns the stretch plants (petals.ts falls from them), spring only. */
  crowns: Crown[];
}

const mats = new Map<string, THREE.Material>();
function material(key: string, make: () => THREE.Material): THREE.Material {
  let m = mats.get(key);
  if (!m) mats.set(key, (m = make()));
  return m;
}

export class Nippon extends SetPieces<NBuilt> implements CrownSource {
  private fuji: Fuji;
  private bearing0: number;
  private headAcc = 0;
  private lastHead = NaN;
  private time = 0;
  private cardSet: ReturnType<Nippon['cards']> | null = null;
  /** Stretches whose trees already stand in the road's collision grid. */
  private solidDone = new Set<number>();
  /** The road samples of each stretch's corner mirrors, by stretch number. */
  readonly mirrorsAt = new Map<number, number[]>();

  constructor(road: SetRoad, b: Biome, seed: number) {
    super(road, b, seed, 'japan', SALT);
    this.bearing0 = stream(seed, FUJI_SALT)() * Math.PI * 2;
    this.fuji = new Fuji(this.bearing0, snowLineFor(b.season));
    this.root.add(this.fuji.mesh);
    this.start();
  }

  /** The style: pieces of the town kit this family replaces (townKitMesh.ts, TownHooks). */
  protected readonly hooks: Partial<TownHooks> = NIPPON_HOOKS;

  update(dt: number, index: number, camera: THREE.Vector3): void {
    super.update(dt, index, camera);
    this.time += dt;
    const r = this.road;
    const i = clamp(Math.floor(index), 0, r.length - 1);
    const show = this.biomeAt(i).vista === 'fuji';
    // A fixed bearing on a stage; on an endless road it turns slowly with the road.
    let bearing = this.bearing0;
    if (r.biomeAt) {
      const h = Math.atan2(r.dxs[i], r.dzs[i]);
      if (!Number.isNaN(this.lastHead)) {
        let d = h - this.lastHead;
        if (d > Math.PI) d -= Math.PI * 2;
        if (d < -Math.PI) d += Math.PI * 2;
        this.headAcc += Math.abs(d) < 1 ? d : 0;
      }
      this.lastHead = h;
      bearing += this.headAcc * 0.35;
    }
    this.fuji.place(camera, bearing, show, dt);
  }

  dispose(): void {
    super.dispose();
    this.root.remove(this.fuji.mesh);
    this.fuji.dispose();
  }

  protected release(s: NBuilt): void {
    knock.forget(s.group);
  }

  /** The sakura crowns of the built stretches within `r` m of (x, z). */
  crownsNear(x: number, z: number, r: number, out: Crown[]): void {
    this.forEachBuilt((s) => {
      for (const c of s.crowns) if ((c.x - x) ** 2 + (c.z - z) ** 2 < r * r) out.push(c);
    });
  }

  // ------------------------------------------------------------------ one stretch

  protected build(ctx: StretchCtx): NBuilt | null {
    const it = this.steps(ctx);
    for (;;) {
      const r = it.next();
      if (r.done) return r.value;
    }
  }

  protected override *steps(ctx: StretchCtx): Generator<void, NBuilt | null, void> {
    const dist = new Map<number, string | null>();
    for (const p of ctx.fabric.plots) dist.set(p.id, p.district);
    const hooks: Partial<TownHooks> = {
      ...this.hooks,
      link: (k, l) => {
        redBridges(l.a.plot !== undefined && dist.get(l.a.plot) === 'onsen');
        this.hooks.link!(k, l);
        redBridges(false);
      },
    };
    gardenTrees.length = 0;
    glowMesh(this.b); // (leaves none over from a stretch that was not drawn)
    const town = yield* townSteps(ctx, this.road, hooks);
    yield;
    const group = town?.group ?? new THREE.Group();
    const scene = new Scene(this, ctx, group);
    yield* scene.run();
    if (!town && group.children.length === 0) return null;
    return { group, crowns: scene.crowns };
  }

  // ------------------------------------------------------------------ what scenery needs of the module

  /** The cards of the tree kinds this module plants, packed once. */
  cards(): { mat: THREE.Material; rects: Map<Species, [number, number, number, number][]>; matsu: [number, number, number, number]; willow: [number, number, number, number] } {
    if (this.cardSet) return this.cardSet;
    const b = this.b;
    const kinds: Species[] = ['sakura', 'sugi', 'leafy'];
    const texs: THREE.Texture[] = [];
    const at = new Map<Species, number[]>();
    for (const sp of kinds) {
      const own = treeCardTextures(b, sp);
      at.set(sp, own.map((_, i) => texs.length + i));
      texs.push(...own);
    }
    // (Last: the garden pine, which is no species of its own.)
    texs.push(matsuCard(b.seed + 28, b.trunkColor, b.groundKind === 'snow'));
    texs.push(willowCard(b));
    const atlas = T.packCards(texs);
    for (const t of texs) t.dispose();
    const mat = retroMaterial({ map: atlas.tex, cards: true, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1 });
    const rects = new Map<Species, [number, number, number, number][]>();
    for (const [sp, idx] of at) rects.set(sp, idx.map((i) => atlas.rects[i]));
    return (this.cardSet = { mat, rects, matsu: atlas.rects[atlas.rects.length - 2], willow: atlas.rects[atlas.rects.length - 1] });
  }

  // Helpers the scene reads.
  get roadRef(): SetRoad {
    return this.road;
  }
  get biomeRef(): Biome {
    return this.b;
  }
  halfAtI(i: number): number {
    return this.half(i);
  }
  densityAtI(i: number): number {
    return this.density(i);
  }
  districtAtI(i: number): District | null {
    return this.district(i);
  }
  biomeAtI(i: number): Biome {
    return this.biomeAt(i);
  }
  sideAt(i: number, side: number, off: number): { x: number; z: number } {
    return this.side(i, side, off);
  }
  markPlaced(kind: string, x: number, z: number): void {
    this.mark(kind, x, z);
  }
  solidsDone(k: number): boolean {
    if (this.solidDone.has(k)) return true;
    this.solidDone.add(k);
    return false;
  }
}

// ---------------------------------------------------------------------- the scenery of a stretch

interface Run {
  kind: string | null;
  from: number;
  to: number;
}

/** What one stretch holds beyond the town kit's plots: district scenery, trees, little things by the road. */
class Scene {
  private gb = new GB();
  private win = new GB();
  private loose = new LooseList();
  private cards: CardInst[] = [];
  readonly crowns: Crown[] = [];
  private swans: { x: number; y: number; z: number; yaw: number }[] = [];
  private steam: Plume[] = [];
  private road: FabricRoad & SetRoad;
  private b: Biome;
  private r: () => number;
  private fabricIndex: { covers(x: number, z: number, m: number): boolean } | undefined;
  private spots: { x: number; z: number; r: number }[] = [];
  private fresh: boolean;
  private season: string;
  private night: boolean;
  private bare: boolean;

  constructor(
    private n: Nippon,
    private ctx: StretchCtx,
    private group: THREE.Group,
  ) {
    this.road = n.roadRef as FabricRoad & SetRoad;
    this.b = ctx.biome;
    this.r = ctx.rng;
    this.fabricIndex = (n.roadRef as unknown as { fabricIndex?: Scene['fabricIndex'] }).fabricIndex;
    this.fresh = !n.solidsDone(ctx.k);
    this.season = seasonOf(n.biomeRef);
    this.night = !!n.biomeRef.night;
    this.bare = n.biomeRef.bareTrees === true;
  }

  private get half(): (i: number) => number {
    return (i) => this.n.halfAtI(i);
  }

  /** Is (x, z) free ground for scenery at sample i: dry, off the road, off the plots, clear of what stands there already. */
  private free(x: number, z: number, i: number, margin: number, radius = 0): boolean {
    const road = this.road;
    const wl = road.waterLevel;
    if (wl !== null && road.heightAt(x, z) < wl + 0.5) return false;
    if (road.distanceToRoad(x, z) < this.half(i) + margin) return false;
    if (this.fabricIndex?.covers(x, z, 2.5)) return false;
    // Nothing under a footbridge's stairs.
    if (road.yards && inFootbridge(road.yards.footbridges, i, road.distanceToRoad(x, z), this.half(i))) return false;
    for (const s of this.spots) if ((s.x - x) ** 2 + (s.z - z) ** 2 < (s.r + radius) ** 2) return false;
    return true;
  }

  /** Ground flat enough, and near enough the road's level, to stand something on (roadside.ts). */
  private level(x: number, z: number, i: number, reach = 1, rule: GroundRule = THING_GROUND): boolean {
    return evenGround(this.road, x, z, i, { ...rule, reach });
  }

  /** The first of these offsets beyond the road's edge where the spot is free and level, or null. */
  private verge(i: number, side: number, offs: number[], margin: number, radius: number, reach: number): { x: number; z: number } | null {
    for (const off of offs) {
      const p = this.n.sideAt(i, side, this.half(i) + off);
      if (this.free(p.x, p.z, i, margin, radius) && this.level(p.x, p.z, i, reach)) return p;
    }
    return null;
  }

  private claim(x: number, z: number, r: number): void {
    this.spots.push({ x, z, r });
  }

  /** The car hits it (a trunk, a lantern base...). Added once per stretch. */
  /** A rotated box the car hits (houses along the side streets), as the town kit lays its buildings: circles sharing one box. */
  private solidBox(cx: number, cz: number, rot: number, hw: number, hd: number, y1: number): void {
    if (!this.fresh) return;
    const add = (this.road as unknown as { addObstacle?: (o: unknown) => void }).addObstacle;
    if (typeof add !== 'function') return;
    const ux = Math.cos(rot);
    const uz = -Math.sin(rot);
    const box = { cx, cz, ux, uz, hw, hd };
    const long = Math.max(hw, hd) * 2;
    const short = Math.min(hw, hd) * 2;
    const ax = hw >= hd ? ux : Math.sin(rot);
    const az = hw >= hd ? uz : Math.cos(rot);
    const n = Math.max(1, Math.ceil(long / 8));
    for (let k = 0; k < n; k++) {
      const t = n === 1 ? 0 : (k / (n - 1) - 0.5) * Math.max(0, long - short);
      add.call(this.road, { x: cx + ax * t, z: cz + az * t, r: Math.max(short / 2, 0.4), kind: 'house', scale: 1, y1, box, owner: -1e9 });
    }
  }

  /** WP-towns: alleys and back lanes round the plots, houses down the side streets (nipponLanes.ts). */
  private *townLanes(): Generator<void, void, void> {
    const b = this.b;
    const host: LaneHost = {
      kit: { gb: this.gb, win: this.win, metal: this.gb, b, fam: 'japan', pal: paletteFor(b), night: this.night, road: this.road, ground: (x, z) => this.road.heightAt(x, z), halfNear: 4, rng: this.r },
      road: this.road,
    };
    yield* lanes(host, this.ctx.fabric.plots);
    yield;
    yield* streetHouses(host.kit, this.ctx.fabric.streets);
  }

  private solid(x: number, z: number, r: number, h: number): void {
    if (!this.fresh) return;
    const add = (this.road as unknown as { addObstacle?: (o: unknown) => void }).addObstacle;
    if (typeof add !== 'function') return;
    add.call(this.road, { x, z, r, kind: 'wall', scale: 1, y1: this.road.heightAt(x, z) + h, owner: -1e9 });
  }

  /** WP7: the car hits a wayside shrine, its two lanterns and its torii posts (hokora() in nipponSites.ts). */
  private hokoraSolids(x: number, z: number, rot: number): void {
    const at = (lx: number, lz: number, r: number, h: number) => this.solid(x + lx * Math.cos(rot) + lz * Math.sin(rot), z - lx * Math.sin(rot) + lz * Math.cos(rot), r, h);
    at(0, 0, 1.0, 2);
    for (const s of [-1, 1]) {
      at(s * 1.3, 1.4, 0.4, 1.5);
      at(s * 1.2, 3.2, 0.35, 3);
    }
  }

  private tree(sp: Species, x: number, z: number, s: number, bright = 1): void {
    const set = this.n.cards();
    const rects = set.rects.get(sp)!;
    const [w, h] = TREE_DIM[sp];
    const rot = this.r() * 6.28;
    const n = this.cards.length;
    this.cards.push({ x, z, y: this.road.heightAt(x, z) - 0.15, rot, s, bright: bright * (0.85 + this.r() * 0.25), card: rects[n % rects.length], w, h, wind: TREE_WIND[sp] });
    if (sp === 'sakura' && this.season === 'spring') this.crowns.push({ x, z, y: this.road.heightAt(x, z), s });
  }

  /** The small trees the town's gardens asked for (nipponTrees.ts), as cards. No draws of this.r(). */
  private gardenCards(): CardInst[] {
    if (!gardenTrees.length) return [];
    const set = this.n.cards();
    return gardenTrees.splice(0).map((t) => {
      // A look of its own from where it stands.
      const hash = Math.abs(Math.sin(t.x * 12.9898 + t.z * 78.233) * 43758.5453) % 1;
      if (t.kind === 'willow') {
        const [w, h] = NIPPON_DIM.willow;
        return { x: t.x, y: t.y - 0.05, z: t.z, rot: t.yaw ?? hash * 6.28, s: t.h / h, bright: 0.92 + hash * 0.16, card: set.willow, w, h, wind: 0.45, free: true, willow: { snow: this.b.groundKind === 'snow', road: t.over === true, bare: this.b.bareTrees === true || this.b.season === 'winter' } };
      }
      const rects = set.rects.get(t.kind === 'sakura' ? 'sakura' : 'leafy')!;
      const card = t.kind === 'matsu' ? set.matsu : rects[Math.floor(hash * rects.length)];
      const [w, h] = t.kind === 'sakura' ? TREE_DIM.sakura : t.kind === 'maple' ? TREE_DIM.leafy : [5, 5];
      const s = t.h / (t.kind === 'sakura' ? 8.5 : t.kind === 'maple' ? 7.5 : 4.8);
      return { x: t.x, y: t.y - 0.1, z: t.z, rot: hash * 6.28, s, bright: 0.9 + hash * 0.2, card, w, h, wind: t.kind === 'matsu' ? 0.12 : 0.25, free: true };
    });
  }

  private runs(): Run[] {
    const { a, e } = this.ctx;
    const out: Run[] = [];
    for (let i = a; i < e; i += 4) {
      const d = this.n.districtAtI(i);
      const kind = d && this.n.densityAtI(i) >= 0.55 ? d.kind : null;
      const last = out[out.length - 1];
      if (last && last.kind === kind) last.to = i + 4;
      else out.push({ kind, from: i, to: i + 4 });
    }
    return out;
  }

  /** (In small steps.) */
  *run(): Generator<void, void, void> {
    const { a, e } = this.ctx;
    for (const run of this.runs()) {
      switch (run.kind) {
        case 'avenue':
          this.avenue(run);
          break;
        case 'cedar':
          this.cedar(run);
          break;
        case 'terraces':
          this.terraces(run);
          break;
        case 'lake':
          this.lake(run);
          break;
        case 'castle':
          this.castle(run);
          break;
        case 'onsen':
        case 'onsenstreet':
          this.onsen(run);
          break;
        default:
          break;
      }
      yield;
    }
    yield* this.oldQuarters();
    yield;
    this.pass();
    yield;
    this.roadFeatures();
    yield;
    this.mirrors();
    yield;
    this.fringe();
    yield;
    this.fabricDressing();
    yield;
    yield* this.townLanes();
    yield;
    yield* this.finish(a, e);
  }

  // ---------------------------------------------------------------- districts

  /** Two rows of sakura close beside the road, arching to meet over it (nipponTrees.ts); lanterns and mats.
   *  (The petals under them are petalCarpet.ts's.) */
  private avenue(run: Run): void {
    const road = this.road;
    const gb = this.gb;
    const first = Math.ceil(Math.max(run.from, this.ctx.a) / 7) * 7;
    for (let i = first; i < Math.min(run.to, this.ctx.e); i += 7) {
      const row: { x: number; z: number }[] = [];
      for (const side of [-1, 1]) {
        const off = this.half(i) + 3.3 + this.r() * 0.5;
        const p = this.n.sideAt(i, side, off);
        if (!this.free(p.x, p.z, i, 2.6, 1.5)) continue;
        this.claim(p.x, p.z, 1.6);
        this.tree('sakura', p.x, p.z, 0.98 + this.r() * 0.22);
        this.solid(p.x, p.z, 0.45, 6);
        row.push(p);
        this.n.markPlaced('sakura', p.x, p.z);
        // (Petal quads once drawn here took these draws: taken still, so nothing after them moves.)
        if (this.season === 'spring') for (let k = 0; k < 28; k++) this.r();
      }
      // (Likewise the canopy blobs that hung over the road, before the sakura arched over it themselves.)
      if (row.length === 2 && !this.bare) for (let k = 0; k < 8; k++) this.r();
      if (i % 28 === 0 && row.length) {
        // A stone lantern on the verge, a row of paper lanterns hung on every other pair.
        const q = row[0];
        const toward = this.n.sideAt(i, Math.sign((q.x - road.xs[i]) * -road.dzs[i] + (q.z - road.zs[i]) * road.dxs[i]) || 1, this.half(i) + 1.7);
        if (this.free(toward.x, toward.z, i, 1.2, 0.5) && this.level(toward.x, toward.z, i, 0.5)) {
          stoneLantern(gb, this.win, toward.x, road.heightAt(toward.x, toward.z), toward.z, this.night, 1);
          this.solid(toward.x, toward.z, 0.35, 1.8);
          this.claim(toward.x, toward.z, 0.6);
        }
      }
      if (i % 35 === 0 && this.r() < 0.7) {
        // Hanami: a mat on the grass beyond the trees, people on it.
        const side = this.r() < 0.5 ? -1 : 1;
        const p = this.n.sideAt(i, side, this.half(i) + 9 + this.r() * 6);
        if (this.free(p.x, p.z, i, 6, 2) && this.level(p.x, p.z, i, 1.5, { slope: 0.22, below: 1.5, above: 2 })) {
          picnic(gb, p.x, road.heightAt(p.x, p.z) + 0.03, p.z, this.r() * 6.28, this.r);
          this.claim(p.x, p.z, 2);
        }
      }
    }
  }

  /** A dense grove of sugi on both sides, moss under them, a flight of stone steps up to a small shrine. */
  private cedar(run: Run): void {
    const road = this.road;
    const first = Math.ceil(Math.max(run.from, this.ctx.a) / 5) * 5;
    for (let i = first; i < Math.min(run.to, this.ctx.e); i += 5)
      for (const side of [-1, 1])
        for (let row = 0; row < 3; row++) {
          if (this.r() < 0.18) continue;
          const off = this.half(i) + 3.4 + row * 5.2 + this.r() * 3.4;
          const p = this.n.sideAt(i, side, off);
          if (!this.free(p.x, p.z, i, 2.6, 1.6)) continue;
          this.claim(p.x, p.z, 1.6);
          const s = 0.9 + this.r() * 0.6;
          this.tree('sugi', p.x, p.z, s);
          if (row === 0) this.solid(p.x, p.z, 0.5, 14);
          if (row === 0 && this.r() < 0.3) moss(this.gb, p.x + 1.5, road.heightAt(p.x + 1.5, p.z) + 0.02, p.z, this.r);
        }
    // Steps up to a shrine in the grove: once per run, on the side where the land rises.
    const mid = Math.floor((Math.max(run.from, this.ctx.a) + Math.min(run.to, this.ctx.e)) / 2);
    if (mid < this.ctx.a + 8 || mid > this.ctx.e - 8 || this.r() > 0.8) return;
    let best: { side: number; rise: number } | null = null;
    for (const side of [-1, 1]) {
      const p = this.n.sideAt(mid, side, this.half(mid) + 16);
      const rise = road.heightAt(p.x, p.z) - road.ys[mid];
      if (!best || rise > best.rise) best = { side, rise };
    }
    if (!best) return;
    const p0 = this.n.sideAt(mid, best.side, this.half(mid) + 2.2);
    const p1 = this.n.sideAt(mid, best.side, this.half(mid) + 15);
    if (!this.free(p0.x, p0.z, mid, 1.5) || !this.free(p1.x, p1.z, mid, 6, 3) || !this.level(p0.x, p0.z, mid)) return;
    const y0 = road.heightAt(p0.x, p0.z);
    // (Town-layout-2: the top lands on the slope, never in the air; a slope too low for a flight gets none.)
    const y1 = road.heightAt(p1.x, p1.z) + 0.02;
    if (y1 < y0 + 1.6) return;
    // (The torii at its foot, its pillars and beam: clear of the town and of anything placed here.)
    const tl = Math.hypot(p1.x - p0.x, p1.z - p0.z) || 1;
    const tx = p0.x - ((p1.x - p0.x) / tl) * 1.0;
    const tz = p0.z - ((p1.z - p0.z) / tl) * 1.0;
    if (!this.free(tx, tz, mid, 0.6, 2.4) || this.fabricIndex?.covers(tx, tz, 2.4)) return;
    shrineSteps(this.gb, this.win, p0.x, y0 + 0.02, p0.z, p1.x, y1, p1.z, this.night, (x, z) => road.heightAt(x, z));
    const f = Math.atan2(p0.x - p1.x, p0.z - p1.z);
    const sp = this.n.sideAt(mid, best.side, this.half(mid) + 19);
    hokora(this.gb, this.win, sp.x, y1, sp.z, f, this.night, this.b.groundKind === 'snow');
    this.hokoraSolids(sp.x, sp.z, f);
    this.claim(sp.x, sp.z, 5);
    this.claim(p1.x, p1.z, 5);
    this.n.markPlaced('steps', p1.x, p1.z);
  }

  /** A wayside shrine on a terrace corner, a scarecrow in every few paddies. */
  private terraces(run: Run): void {
    const road = this.road;
    const mid = Math.floor((Math.max(run.from, this.ctx.a) + Math.min(run.to, this.ctx.e)) / 2);
    if (this.r() < 0.5) {
      const side = this.r() < 0.5 ? -1 : 1;
      const p = this.n.sideAt(mid, side, this.half(mid) + 5.5);
      if (this.free(p.x, p.z, mid, 3, 3) && this.level(p.x, p.z, mid, 2)) {
        hokora(this.gb, this.win, p.x, road.heightAt(p.x, p.z) + 0.05, p.z, Math.atan2(road.xs[mid] - p.x, road.zs[mid] - p.z), this.night, this.b.groundKind === 'snow');
        this.hokoraSolids(p.x, p.z, Math.atan2(road.xs[mid] - p.x, road.zs[mid] - p.z));
        this.claim(p.x, p.z, 4);
      }
    }
  }

  /** A boathouse on the shore with its pier, and swan boats on the water beside it. */
  private lake(run: Run): void {
    const road = this.road;
    const wl = road.waterLevel;
    if (wl === null) return;
    const from = Math.max(run.from, this.ctx.a + 10);
    const to = Math.min(run.to, this.ctx.e - 10);
    for (let i = from; i < to; i += 10) {
      for (const side of [-1, 1]) {
        let prev: { x: number; z: number } | null = null;
        for (let off = 10; off <= 90; off += 6) {
          const p = this.n.sideAt(i, side, this.half(i) + off);
          const wet = road.heightAt(p.x, p.z) < wl + 0.2;
          if (wet && prev) {
            if (!this.free(prev.x, prev.z, i, 4, 8)) break;
            const yaw = Math.atan2(p.x - prev.x, p.z - prev.z);
            const gy = Math.max(road.heightAt(prev.x, prev.z), wl + 0.2);
            boathouse(this.gb, this.win, prev.x, gy, prev.z, yaw, wl, 9, this.night, this.b.groundKind === 'snow');
            this.claim(prev.x, prev.z, 8);
            // The house is 7.2 by 5.2 in its own frame.
            for (const lx of [-2.4, 0, 2.4]) this.solid(prev.x + lx * Math.cos(yaw), prev.z - lx * Math.sin(yaw), 2.7, 4);
            this.n.markPlaced('boathouse', prev.x, prev.z);
            // Boats moored alongside the pier, and a few drifting out.
            for (let k = 0; k < 4; k++) {
              const lat = (k % 2 ? 1 : -1) * (2.4 + (k >> 1) * 0.1);
              const fwd = 5 + k * 2.2;
              const bx = prev.x + Math.sin(yaw) * (2.6 + fwd) + Math.cos(yaw) * lat;
              const bz = prev.z + Math.cos(yaw) * (2.6 + fwd) - Math.sin(yaw) * lat;
              if (road.heightAt(bx, bz) < wl - 0.3) this.swans.push({ x: bx, y: wl + 0.05, z: bz, yaw: yaw + (this.r() - 0.5) * 1.2 + (k > 1 ? Math.PI * 0.5 : 0) });
            }
            return;
          }
          if (!wet) prev = p;
          else break;
        }
      }
    }
  }

  /** The castle keep on a hill off the road: the highest free ground within 40-120 m. */
  private castle(run: Run): void {
    const road = this.road;
    const mid = Math.floor((run.from + run.to) / 2);
    // Only the stretch holding the middle of the run builds it.
    if (mid < this.ctx.a || mid >= this.ctx.e) return;
    let best: { x: number; z: number; h: number; score: number } | null = null;
    for (const side of [-1, 1])
      for (let off = 38; off <= 110; off += 12)
        for (let j = -40; j <= 40; j += 16) {
          const i = clamp(mid + j, 0, road.length - 1);
          const p = this.n.sideAt(i, side, this.half(i) + off);
          if (!this.free(p.x, p.z, i, 20, 10)) continue;
          const h = road.heightAt(p.x, p.z);
          const score = h - road.ys[i] - off * 0.04;
          if (!best || score > best.score) best = { ...p, h, score };
        }
    if (!best) return;
    let low = best.h;
    for (const [dx, dz] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) low = Math.min(low, road.heightAt(best.x + dx, best.z + dz));
    const yaw = Math.atan2(road.xs[mid] - best.x, road.zs[mid] - best.z);
    castle(this.gb, this.win, best.x, best.h + 1.2, best.z, yaw, Math.max(2.2, best.h - low + 1.6), this.night, this.b.groundKind === 'snow');
    this.claim(best.x, best.z, 14);
    this.n.markPlaced('castle', best.x, best.z);
    if (this.fresh) for (let k = 0; k < 8; k++) this.solid(best.x + Math.cos(k * 0.785) * 6.6, best.z + Math.sin(k * 0.785) * 6.6, 3, 12);
  }

  /** Steam from the inns' bath houses, the steam fields and vents by the road. */
  private onsen(run: Run): void {
    const road = this.road;
    const low = settings.graphics !== 'high';
    for (const p of this.ctx.fabric.plots) {
      if (p.district !== run.kind || p.row !== 0 || p.kind !== 'building' || p.i < run.from || p.i >= run.to) continue;
      if (this.r() < 0.45) continue;
      const lay = layoutPlot(p, 'japan');
      const b = lay.buildings[0];
      if (!b) continue;
      const c = toWorld(p.x, p.z, p.rot, b.lx + b.w * 0.3, b.lz - b.d * 0.25);
      this.puff(c.x, p.y + b.h + 2.6, c.z, this.r(), 6.5, 0.4, 2, 0.5);
    }
    // The steam fields (yubatake) and the bathhouse roofs steam the most.
    for (const p of this.ctx.fabric.plots) {
      if (p.district !== run.kind || p.i < run.from || p.i >= run.to) continue;
      const lay = layoutPlot(p, 'japan');
      for (const q of lay.props) {
        if (q.kind !== 'yubatake') continue;
        for (let k = 0; k < 4; k++) {
          const lz = (this.r() - 0.5) * q.d * 0.5;
          const s = this.r();
          const c = toWorld(p.x, p.z, p.rot, q.lx + ((k + 0.5) / 4 - 0.5) * q.w * 0.8, q.lz + lz);
          this.puff(c.x, p.y + 0.7, c.z, s, 5 + s * 4, 1.1, 3, 0.55);
          // A low bank lying over the troughs, and more of it at their far ends.
          for (let j = 0; j < (low ? 1 : 2); j++) {
            const f = (s * 7.3 + j * 0.47) % 1;
            const e = toWorld(p.x, p.z, p.rot, q.lx + ((k + 0.2 + 0.6 * f) / 4 - 0.5) * q.w * 0.95, q.lz + (j ? -0.32 : 0.3) * q.d * (0.6 + 0.6 * f));
            this.puff(e.x, p.y + 0.6, e.z, f, 2.6 + f * 2, 1.4, 2.6, 0.42);
          }
        }
      }
      for (const b of lay.buildings)
        if (b.jp === 'bath') {
          const c = toWorld(p.x, p.z, p.rot, b.lx - b.w * 0.3, b.lz - b.d * 0.3);
          this.puff(c.x, p.y + 4.2, c.z, this.r(), 10, 0.8, 3.2, 0.62);
          if (!low) this.puff(c.x + 1.2, p.y + 4, c.z - 0.8, (c.x * 0.137) % 1, 6, 0.6, 2.2, 0.45);
        }
    }
    const i = Math.floor((run.from + run.to) / 2);
    if (i >= this.ctx.a && i < this.ctx.e && this.r() < 0.8) {
      const side = this.r() < 0.5 ? -1 : 1;
      const q = this.n.sideAt(i, side, this.half(i) + 3.5 + this.r() * 3);
      if (this.free(q.x, q.z, i, 2.5, 1.5)) {
        const s = this.r();
        this.puff(q.x, road.heightAt(q.x, q.z) + 0.1, q.z, s, 3.8, 0.35, 1.5, 0.55);
      }
    }
  }

  /** One plume of hot-spring steam; `s` (0..1) varies it. */
  private puff(x: number, y: number, z: number, s: number, h: number, r0: number, r1: number, alpha: number): void {
    this.steam.push({ x, y, z, kind: 'steam', h: h * (0.85 + 0.3 * Math.abs(s)), r0, r1, drift: h * 0.45 + 1, low: 0xe2eaea, high: 0xffffff, alpha, speed: 0.9 + 0.6 * Math.abs(s), far: 320, glow: 0.55 });
  }

  /** Old-town: the old quarters' street (nipponStreet.ts): paving, lantern strings, the onsen street's hot stream. */
  private *oldQuarters(): Generator<void, void, void> {
    const n = this.n;
    const road = this.road;
    const full = { districtAt: (i: number) => n.districtAtI(i), density: (i: number) => n.densityAtI(i) };
    yield* drawStreet({
      road,
      b: this.b,
      a: this.ctx.a,
      e: this.ctx.e,
      k: this.ctx.k,
      plots: this.ctx.fabric.plots,
      streets: this.ctx.fabric.streets,
      gb: this.gb,
      win: this.win,
      loose: this.loose,
      group: this.group,
      night: this.night,
      sh: { road, ...full, stage: !(road as unknown as { biomeAt?: unknown }).biomeAt },
      half: (i) => this.half(i),
      districtKind: (i) => n.districtAtI(i)?.kind ?? null,
      density: full.density,
      solid: (x, z, r, h) => this.solid(x, z, r, h),
      solidBox: (cx, cz, rot, hw, hd, y1) => this.solidBox(cx, cz, rot, hw, hd, y1),
      claim: (x, z, r) => this.claim(x, z, r),
      free: (x, z, i, margin) => this.free(x, z, i, margin),
      puff: (x, y, z, s, h, r0, r1, alpha) => this.puff(x, y, z, s, h, r0, r1, alpha),
    });
  }

  // ---------------------------------------------------------------- corner mirrors

  /** How far the road turns (radians, signed) over the 24 m about sample i. */
  private turnAt(i: number): number {
    const road = this.road;
    const i0 = clamp(i - 12, 0, road.length - 1);
    const i1 = clamp(i + 12, 0, road.length - 1);
    const cross = road.dxs[i0] * road.dzs[i1] - road.dzs[i0] * road.dxs[i1];
    const dot = road.dxs[i0] * road.dxs[i1] + road.dzs[i0] * road.dzs[i1];
    return Math.atan2(cross, dot);
  }

  /** Where a mirror may stand: off the road, no side street's mouth, no plot, on level ground. */
  private mirrorFits(x: number, z: number, i: number): boolean {
    const road = this.road;
    const near = road.nearestIndex(x, z);
    if (road.distanceToRoad(x, z) < this.half(near < 0 ? i : near) + 1.2 || !this.level(x, z, i, 0.6)) return false;
    if (road.waterLevel !== null && road.heightAt(x, z) < road.waterLevel + 0.5) return false;
    for (const s of this.ctx.fabric.streets) {
      if (!s.mouth || Math.hypot(s.x0 - x, s.z0 - z) > 120) continue;
      if (onStreet(s, road, x, z, 0.2) || s.homes?.some((h) => Math.hypot(h.x - x, h.z - z) < Math.min(h.w, h.d) / 2 + 0.5)) return false;
    }
    for (const p of this.ctx.fabric.plots) {
      const c = Math.cos(p.rot);
      const s = Math.sin(p.rot);
      const lx = (x - p.x) * c - (z - p.z) * s;
      const lz = (x - p.x) * s + (z - p.z) * c;
      if (Math.abs(lx) < p.w / 2 + 0.2 && Math.abs(lz) < p.d / 2) return false;
    }
    return true;
  }

  /** A convex mirror only where a driver really cannot see: one at a side street's
   *  mouth, else on the inside of a tight corner; never two within MIRROR_GAP. */
  private mirrors(): void {
    const road = this.road;
    const { a, e, k } = this.ctx;
    const mine: number[] = [];
    this.n.mirrorsAt.set(k, mine);
    const crowded = (i: number) => [k - 2, k - 1, k, k + 1, k + 2].some((n) => this.n.mirrorsAt.get(n)?.some((j) => Math.abs(j - i) < MIRROR_GAP));
    const put = (x: number, z: number, i: number, two: boolean) => {
      // Turned to meet the driver coming up to it.
      const seen = Math.max(0, i - 14);
      const yaw = Math.atan2(road.xs[seen] - x, road.zs[seen] - z);
      this.loose.mark('mirror', x, road.heightAt(x, z), z, yaw, [this.gb], () => cornerMirror(this.gb, x, road.heightAt(x, z), z, yaw, two));
      this.claim(x, z, 0.8);
      this.n.markPlaced('mirror', x, z);
      mine.push(i);
    };
    for (const s of this.ctx.fabric.streets) {
      if (s.i < a || s.i >= e || crowded(s.i)) continue;
      if (!s.mouth) continue;
      // Behind the pavement of one of its corners.
      const m = s.mouth;
      const q0 = axisOf(s);
      const spot = [0, 1.5, 3, 4.5, 6].flatMap((d) => [1, -1].flatMap((n) => [2.2, 3, 4, 5.5].map((w) => ({ ...onAxis(q0, m.full - d, n * (s.half + w)), n })))).find((q) => {
        const f = atMouth(road, s.i, q0, m, q.x, q.z).f;
        return f > STREET_WALK + 0.25 && f < STREET_WALK + 1.6 && this.mirrorFits(q.x, q.z, s.i);
      });
      if (spot) put(spot.x, spot.z, s.i, true);
    }
    for (let i = a + 6; i < e - 6; i += 6) {
      const t = this.turnAt(i);
      if (Math.abs(t) < 0.9 || Math.abs(t) < Math.abs(this.turnAt(i - 6)) || Math.abs(t) < Math.abs(this.turnAt(i + 6)) || crowded(i)) continue;
      // The inside of the bend is the side it turns to.
      const inside = t < 0 ? -1 : 1;
      const p = this.n.sideAt(i, inside, this.half(i) + 1.8);
      if (this.mirrorFits(p.x, p.z, i) && this.free(p.x, p.z, i, 1.2, 0.8)) put(p.x, p.z, i, false);
    }
  }

  // ---------------------------------------------------------------- the pass: chevrons at corners

  private pass(): void {
    if (this.b.id !== 'touge' && !this.runs().some((r) => r.kind === 'passtop')) return;
    const road = this.road;
    const { a, e } = this.ctx;
    let placed = 0;
    for (let i = a + 6; i < e - 6 && placed < 5; i += 6) {
      const t = this.turnAt(i);
      if (Math.abs(t) < 0.55 || Math.abs(t) < Math.abs(this.turnAt(i - 6)) || Math.abs(t) < Math.abs(this.turnAt(i + 6))) continue;
      // The outside of the corner is the side opposite its turn.
      const outside = t < 0 ? 1 : -1;
      const i0 = clamp(i - 12, 0, road.length - 1);
      const i1 = clamp(i + 12, 0, road.length - 1);
      const cx = road.xs[i1] - road.xs[i0];
      const cz = road.zs[i1] - road.zs[i0];
      const signs = Math.abs(t) > 0.9 ? [-8, 0, 8] : [-6, 6];
      for (const j of signs) {
        const k = clamp(i + j, 0, road.length - 1);
        const p = this.n.sideAt(k, outside, this.half(k) + 1.8);
        if (!this.free(p.x, p.z, k, 1.4, 0.8) || !this.level(p.x, p.z, k, 0.8, SIGN_GROUND)) continue;
        const yaw = Math.atan2(road.xs[k] - p.x, road.zs[k] - p.z);
        const lx = Math.cos(yaw);
        const lz = -Math.sin(yaw);
        this.loose.mark('chevron', p.x, road.heightAt(p.x, p.z), p.z, yaw, [this.gb], () => chevron(this.gb, p.x, road.heightAt(p.x, p.z), p.z, yaw, lx * cx + lz * cz < 0));
        this.claim(p.x, p.z, 0.8);
      }
      // (A mirror once stood here by chance: its draw is still taken. mirrors() places them now.)
      if (!(Math.abs(t) > 0.9)) this.r();
      placed++;
    }
  }

  /** The road's own features from WP2 (road.yards): torii runs, rock sheds, gutters, paddy dykes. */
  private roadFeatures(): void {
    const yards = this.road.yards;
    if (!yards || (!yards.torii.length && !yards.sheds.length && !yards.gutters.length && !yards.dykes.length)) return;
    drawRoadFeatures({
      road: this.road,
      yards,
      b: this.b,
      a: this.ctx.a,
      e: this.ctx.e,
      gb: this.gb,
      win: this.win,
      night: this.night,
      detail: settings.graphics === 'high' || settings.graphics === 'ultra' ? 1 : 0,
      half: this.half,
      covered: (x, z) => !!this.fabricIndex?.covers(x, z, 1.5),
      solid: (x, z, r, h) => this.solid(x, z, r, h),
    });
  }

  // ---------------------------------------------------------------- the fringe: small things by the road

  private fringe(): void {
    const road = this.road;
    const { a, e } = this.ctx;
    const winter = this.b.groundKind === 'snow';
    for (let i = a + 8; i < e - 8; i += 24) {
      const d = this.n.densityAtI(i);
      if (d >= 0.65 || this.r() > 0.12 + d * 0.9) continue;
      const side = this.r() < 0.5 ? -1 : 1;
      const roll = this.r();
      const mark = (kind: string, x: number, z: number) => this.n.markPlaced(kind, x, z);
      if (roll < 0.25) {
        // Three Jizō in a row by a bend of the road.
        const p = this.verge(i, side, [1.9, 1.5], 1.3, 1.2, 1);
        if (!p) continue;
        for (let k = 0; k < 3; k++) jizo(this.gb, p.x + road.dxs[i] * (k - 1) * 0.7, road.heightAt(p.x, p.z), p.z + road.dzs[i] * (k - 1) * 0.7, 0.9);
        this.claim(p.x, p.z, 1.6);
        mark('jizo', p.x, p.z);
      } else if (roll < 0.4) {
        const p = this.verge(i, side, [4.5, 3.5, 6], 3, 3.5, 2);
        if (!p) continue;
        hokora(this.gb, this.win, p.x, road.heightAt(p.x, p.z) + 0.04, p.z, Math.atan2(road.xs[i] - p.x, road.zs[i] - p.z), this.night, winter);
        this.hokoraSolids(p.x, p.z, Math.atan2(road.xs[i] - p.x, road.zs[i] - p.z));
        this.claim(p.x, p.z, 4);
        mark('hokora', p.x, p.z);
      } else if (roll < 0.62 && d > 0.15) {
        // A bus stop with a vending machine, facing the road.
        const p = this.verge(i, side, [2.6, 2.0, 4], 1.8, 3, 2.8);
        if (!p) continue;
        busStop(this.gb, this.win, p.x, road.heightAt(p.x, p.z), p.z, Math.atan2(road.xs[i] - p.x, road.zs[i] - p.z) + Math.PI, [0xd83a30, 0x2a6ac0, 0x3aa05a][Math.floor(this.r() * 3)], this.night, this.loose);
        this.claim(p.x, p.z, 3.2);
        this.solid(p.x, p.z, 1.2, 2.6);
        mark('busstop', p.x, p.z);
      } else {
        // A persimmon tree by a farmhouse, off the verge.
        const p = this.n.sideAt(i, side, this.half(i) + 6 + this.r() * 10);
        if (!this.free(p.x, p.z, i, 4, 2.4) || !this.level(p.x, p.z, i, 1, { slope: 0.5, below: 3, above: 3 })) continue;
        persimmon(this.gb, p.x, road.heightAt(p.x, p.z), p.z, this.season, this.r);
        this.claim(p.x, p.z, 2.4);
        this.solid(p.x, p.z, 0.3, 3);
        mark('persimmon', p.x, p.z);
      }
    }
  }

  /** Things that stand on the fabric's plots: scarecrows in the paddies. */
  private fabricDressing(): void {
    const road = this.road;
    for (const p of this.ctx.fabric.plots) {
      if (p.kind !== 'field' || p.district !== 'terraces' || p.seed % 3 !== 0) continue;
      const q = toWorld(p.x, p.z, p.rot, (this.r() - 0.5) * (p.w - 3), (this.r() - 0.5) * (p.d - 3));
      scarecrow(this.gb, q.x, p.y + 0.18, q.z, this.r() * 6.28, this.season);
      this.n.markPlaced('scarecrow', q.x, q.z);
    }
    void road;
  }

  // ---------------------------------------------------------------- the meshes

  private *finish(_a: number, _e: number): Generator<void, void, void> {
    const group = this.group;
    const atlas = surfaceAtlas();
    const lit = material('nippon-lit', () => retroMaterial({ side: THREE.DoubleSide, atlas }));
    const win = material(this.night ? 'nippon-win-night' : 'nippon-win-day', () => retroMaterial({ unlit: true, side: THREE.DoubleSide, atlas, texGain: this.night ? 1.6 : 1.9 }));
    const meshes = new Map<GB, THREE.Mesh>();
    const add = function* (g: GB, m: THREE.Material): Generator<void, void, void> {
      const geometry = yield* g.geometrySteps();
      if (!geometry) return;
      const mesh = new THREE.Mesh(geometry, m);
      meshes.set(g, mesh);
      group.add(mesh);
    };
    yield* add(this.gb, lit);
    yield;
    yield* add(this.win, win);
    yield;
    this.loose.register(group, meshes, (x, z) => this.road.heightAt(x, z));
    yield;
    // Trees: one instanced draw for the stretch, however many kinds. LOW plants every other one, but all the garden's.
    const trees = settings.graphics !== 'low' ? this.cards : this.cards.filter((_, i) => i % 2 === 0);
    const all = trees.concat(this.gardenCards());
    if (all.length) instancedCards(group, this.n.cards().mat, all, 1e6);
    if (this.swans.length) {
      const mesh = new THREE.InstancedMesh(swanGeo(), lit, this.swans.length);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      const one = new THREE.Vector3(1, 1, 1);
      this.swans.forEach((s, i) => mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, s.yaw), one)));
      mesh.userData.shared = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    const glow = glowMesh(this.b);
    if (glow) group.add(glow);
    const steam = plumeMesh(this.steam);
    if (steam) group.add(steam);
  }
}

let swan: THREE.BufferGeometry | null = null;
function swanGeo(): THREE.BufferGeometry {
  return (swan ??= swanBoat());
}
