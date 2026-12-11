// How a trail looks: the endless road's view (endlessMesh.ts) with the trail
// drawn on through its hooks.
//
//  - tintRoad / groundAt / drawRoadAt: the road ribbon fades into the ground
//    around it where the trail is unclear (faint two-tracks, single tracks),
//    and a two-track keeps a strip of verge between its ruts. On open ground
//    no ribbon or verge is drawn at all, and the ground has no road-coloured
//    band: only earlier cars' tracks cross it (playtest A1);
//  - dressPiece: the smoke-stick gates and their smoke, earlier cars' tyre
//    tracks along the racing line (one mesh per piece), cairns, broken
//    bushes, stones lining each gate and an old faded flag by some;
//  - buildPiece / dressTile / update: a piece's small things, and a tile's
//    plant cards, are not drawn deep in the haze (draw calls: a twisting
//    trail keeps much of itself, and about twice a road's tiles, in view).
//
// One SmokeField and one tyre-track material serve the whole run; they are
// in the kit's shared set, so piece disposal leaves them alone, and are freed
// with the view.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EndlessView } from '../endlessMesh';
import type { Pal } from '../endlessMesh';
import type { MudPatch } from '../mud';
import { strip } from '../ground';
import type { DV, Drape } from '../ground';
import { retroUniforms } from '../retro';
import { TILE_M } from '../endless';
import type { Piece, Tile } from '../endless';
import type { CardInst, Inst } from '../stageMesh';
import { fbm, lerp, mulberry32, smoothstep, valueNoise } from '../noise';
import { knock } from '../knock';
import { gateFacing } from './gates';
import { buildBrokenBushes, buildCairns, buildFinishSticks, buildFlags, buildGateSticks, marksShared } from './marks';
import { rubble } from './rubble';
import { cacti } from './cactus';
import { SmokeField } from './smoke';
import { tyreTrackGeometry, tyreTrackMaterial, tyreTrackMesh } from './tyreTracks';
import type { TrailTrack } from './track';

/** Wet earth on a causeway's banks (round 6). */
const MUD = 0x4a3722;
/** Clarity below which no ribbon or verge is drawn (open ground). */
const NO_ROAD = 0.04;
/** Clarity from which a road's ribbon and verges are drawn whole. */
const WHOLE = 0.7;
/** Over open ground: the extra sets of earlier cars' tracks, each on its own
 *  line, and the share of their length left bare. */
const OPEN_LINES = 2;
/** Over open ground, grass, undergrowth and pebbles spread evenly this far either side (m). */
const SPREAD = 38;
const OPEN_GAPS = 0.72;
/** Over open ground, the share of the main line's tracks left bare (round 4:
 *  it reads as the way most cars went, in longer runs). */
const MAIN_GAPS = 0.36;
/** The share of another way's tracks left bare (ways.ts): fewer cars went there. */
const WAY_GAPS = 0.48;
/** How worn another way's ground is against the main line's. */
const WAY_WORN = 0.72;
/** Clarity over which no earlier cars' tracks are drawn (a clear road has its
 *  own ruts); they fade in below it, full by TRACKS_FULL. */
const TRACKS_BELOW = 0.92;
const TRACKS_FULL = 0.78;
/** Length scale of the patches a fading road breaks into (m). */
const PATCH = 9;
/** The ground along the line earlier cars took over open ground (round 4: a
 *  gentle hint of the way, never a strip): the colour it is worn toward, how
 *  far (0..1; 'dark' darkens the ground itself instead, churned sand), and how
 *  much of the landscape's bare-dirt texture shows through. */
const WORN: Record<string, { color: number | 'dark'; amount: number; dirt: number }> = {
  desert: { color: 'dark', amount: 0.34, dirt: 0.3 },
  moor: { color: 0x6c5a3a, amount: 0.52, dirt: 0.55 },
  alpine: { color: 0x7b6a50, amount: 0.46, dirt: 0.5 },
  jungle: { color: 0x3c2d20, amount: 0.52, dirt: 0.6 },
};
/** Half width of the worn band about the line (m), full inside WORN_IN. */
const WORN_OUT = 4.6;
const WORN_IN = 1.2;
/** Pairs of low stones lining the way into a route gate, limewashed (the
 *  colour is over 1: it brightens the cairn's own greys to near white). */
const LEAD_STONES = 3;
const LIMED = new THREE.Color(1.75, 1.7, 1.6);
/** Over open ground, the odds at each try of a cairn off the line, of a bush
 *  the cars broke on it (landscapes with shrubs), and of an old smoke-gate
 *  flag left a little off a gate's way in. */
const OPEN_CAIRN = 0.16;
const OPEN_BROKEN = 0.35;
const OLD_FLAG = 0.4;
/** Landscapes with shrubs for the cars to break. */
const LINE_SHRUBS = { desert: 1, moor: 1, jungle: 1 };
const GREY = new THREE.Color(0x8a8a80);
/** Over open ground, the share of plants right on the line moved off it. */
const LINE_THIN = 0.55;
/** How much of the earlier cars' tracks is pressed in as ruts, per landscape
 *  (soft, wet ground most); anything else takes the default. */
const RUTS: Record<string, number> = { desert: 0.25, alpine: 0.4, moor: 0.7, jungle: 0.85 };
/** Points of the racing line (2 m apart) draped in one streaming step. */
const TRACK_CHUNK = 30;
/** How deep in the haze (share of the fog distance past its start) a piece's
 *  small things are dropped: about 84% fogged, and a pixel there is several
 *  metres across, so nothing visible goes. */
const DETAIL_FOG = 0.85;
/** Tiles whose middle is this near the car (m) are built once the trail
 *  first reaching them is carved (TrailView.tileReady). */
const NEAR_TILE = 450;

/** A piece's small-things mesh and its ground circle (x, z, radius). */
interface Detail {
  mesh: THREE.Object3D;
  x: number;
  z: number;
  r: number;
}

export class TrailView extends EndlessView {
  readonly smoke = new SmokeField();
  protected trackMat = tyreTrackMaterial();
  protected override rallyWear = false;
  protected tt: TrailTrack;
  /** tintRoad is asked per vertex: the sample's values, worked out once. */
  protected tintAt = { i: -1, clarity: 1, cw: 0, two: false, wash: false };
  protected verge = new THREE.Color();
  protected land = new THREE.Color();
  protected nrm = { x: 0, y: 1, z: 0 };
  protected wornCol = new THREE.Color();
  protected fadedFlag = new THREE.Color();

  constructor(track: TrailTrack, quality: number, reach = 1) {
    super(track, quality, reach);
    this.tt = track;
    const shared = this.kit.shared;
    shared.add(this.trackMat);
    for (const m of this.smoke.shared) shared.add(m);
    for (const m of marksShared()) shared.add(m);
    // Cairns knocked down break into loose stones (one pooled mesh for the run).
    rubble.attach(this.root, (x, z) => track.heightAt(x, z));
    // Cacti fall over (one small pooled mesh per card material while any are down).
    cacti.attach(this.root, (x, z) => track.heightAt(x, z));
  }

  /** Trail cacti are knocked over, not driven into (cactus.ts). */
  protected override treesDrawn(group: THREE.Object3D, all: CardInst[], meshes: THREE.InstancedMesh[]): void {
    cacti.register(group, all, meshes, (owner, at, parts) => knock.add(owner, 'cactus', at, parts));
  }

  /** No rally marker poles: cairns, tracks and smoke sticks mark a trail. */
  protected override get markerPoles(): boolean {
    return false;
  }

  /** No finish gantry: the finish is a smoke gate (dressPiece). */
  protected override get finishGantry(): boolean {
    return false;
  }

  /** No sector gantries: a trail has no splits (its smoke gates do that job). */
  protected override get sectorGantries(): boolean {
    return false;
  }

  /** A twisting trail has two or three times as many pieces in view as a
   *  road: each piece's rocks and pebbles are baked into one mesh (one draw
   *  call, not three). */
  protected override addRocks(group: THREE.Group, sets: [THREE.BufferGeometry, Inst[]][]): void {
    const parts: THREE.BufferGeometry[] = [];
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    for (const [geo, list] of sets)
      for (const it of list) {
        const g = geo.clone().applyMatrix4(m4.compose(p.set(it.x, it.y, it.z), q.setFromAxisAngle(up, it.rot), sc.set(it.s, it.s * (it.sy ?? 1), it.s)));
        const col = g.getAttribute('color') as THREE.BufferAttribute;
        const r = it.tint ? it.tint.r : (it.bright ?? 1);
        const gg = it.tint ? it.tint.g : (it.bright ?? 1);
        const b = it.tint ? it.tint.b : (it.bright ?? 1);
        for (let v = 0; v < col.count; v++) col.setXYZ(v, col.getX(v) * r, col.getY(v) * gg, col.getZ(v) * b);
        parts.push(g);
      }
    if (!parts.length) return;
    const merged = mergeGeometries(parts)!;
    for (const g of parts) g.dispose();
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, this.kit.rockMat);
    mesh.userData.detail = true;
    group.add(mesh);
  }

  // ---------------------------------------------------------------- far details
  /** A twisting trail keeps far more of itself in view than a road, much of it
   *  deep in the haze: there a piece's small things (grass tufts, bushes,
   *  rocks and pebbles, tyre tracks, cairns) are under a pixel and
   *  nearly all fog, so they are not drawn (two to five draw calls a piece).
   *  The road, verge, trees, gates and smoke stay. */
  protected override *buildPiece(pc: Piece, group: THREE.Group): Generator<void, void, void> {
    yield* super.buildPiece(pc, group);
    const kit = this.kit;
    const details: Detail[] = [];
    const sph = new THREE.Sphere();
    group.updateMatrixWorld(true);
    for (const o of group.children) {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) continue;
      if (!(o.userData.detail || mesh.geometry === kit.tuftGeo || mesh.geometry === kit.bushGeo)) continue;
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh) {
        im.computeBoundingSphere();
        sph.copy(im.boundingSphere!);
      } else {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        sph.copy(mesh.geometry.boundingSphere!);
      }
      sph.applyMatrix4(o.matrixWorld);
      details.push({ mesh: o, x: sph.center.x, z: sph.center.z, r: sph.radius });
    }
    group.userData.details = details;
  }

  /** A tile's plant cards (background scrub, cacti, trees) are details
   *  too: a twisting trail keeps about twice a road's tiles in view, many of
   *  them deep in the haze. Its ground stays (the far ring leaves a hole for
   *  it). */
  protected override dressTile(_t: Tile, group: THREE.Group): void {
    const details: Detail[] = [];
    const sph = new THREE.Sphere();
    group.updateMatrixWorld(true);
    for (const o of group.children) {
      const im = o as THREE.InstancedMesh;
      if (!im.isInstancedMesh) continue;
      im.computeBoundingSphere();
      sph.copy(im.boundingSphere!).applyMatrix4(o.matrixWorld);
      details.push({ mesh: o, x: sph.center.x, z: sph.center.z, r: sph.radius });
    }
    group.userData.details = details;
  }

  /** A tile near the car is built as soon as the stretch of trail that first
   *  reaches it is carved, not only once every later stretch passing near it
   *  is too: a trail winds back on itself (switchbacks, a loop round a hill,
   *  a player's own line across open ground), and the tile beside the car
   *  would otherwise wait for a stretch kilometres on, leaving the low far
   *  land showing through as a hole with a wall of grass round it. A later
   *  stretch carved into it rebuilds it (its version changes), long before
   *  the car gets there. */
  protected override tileReady(t: Tile, carX: number, carZ: number): boolean {
    if (super.tileReady(t, carX, carZ)) return true;
    const tr = this.track;
    if (tr.stamped <= t.reachMin + 45) return false;
    const dx = t.x0 + TILE_M / 2 - carX;
    const dz = t.z0 + TILE_M / 2 - carZ;
    return dx * dx + dz * dz < NEAR_TILE * NEAR_TILE;
  }

  override update(progress: number, carX: number, carZ: number, camX: number, camZ: number, deadline: number): boolean {
    const done = super.update(progress, carX, carZ, camX, camZ, deadline);
    rubble.update();
    cacti.update();
    // (Ground distance: never more than the fog's own, so this errs on the near side.)
    const far = retroUniforms.uFogNear.value + retroUniforms.uFogFar.value * DETAIL_FOG;
    const cull = (g: THREE.Object3D) => {
      for (const d of (g.userData.details as Detail[] | undefined) ?? []) d.mesh.visible = Math.hypot(d.x - camX, d.z - camZ) - d.r < far;
    };
    for (const g of this.pieceViews.values()) cull(g);
    for (const v of this.tileViews.values()) cull(v.obj);
    return done;
  }

  // ---------------------------------------------------------------- road colour
  /** Open ground: grass, undergrowth and pebbles grow right across the line
   *  (no bare strip gives the route away). */
  protected override growFrom(i: number): number {
    // (As a road fades they creep in from its edges, then onto its middle.)
    return lerp(this.tt.halfAt(i), -3, this.tt.openShare(i));
  }

  /** Open ground: they are spread evenly over a wide band, not bunched by the
   *  line as by a road (that would draw the route). The same draws, remapped. */
  protected override growOut(i: number, off: number): number {
    const open = this.tt.openShare(i);
    if (open <= 0) return off;
    // (A uniform spread from the fraction of the drawn offset.)
    const u = (((off * 7.31 + i * 0.6180339) % 1) + 1) % 1;
    let o = lerp(off, -1 + u * SPREAD, open);
    // Fewer right on the line the cars took (about the centreline), never none.
    const v = (((off * 3.17 + i * 0.4142136) % 1) + 1) % 1;
    if (Math.abs(o) < 3.5 && v < LINE_THIN * open) o += Math.sign(o || 1) * (3.5 + v * 6);
    return o;
  }

  /** Where a road fades it wears away into the ground (round 6; round 3 left
   *  out whole 2 m cells, which read as square patches). Each cell of the
   *  ribbon and its verges is split finer and every triangle is trimmed along
   *  a smooth, irregular outline (presence): the verges and edges go first,
   *  then grass takes the crown between the wheel ruts, the ruts last; and
   *  toward that outline the road's colour (and a verge's earth) melts into
   *  the ground's own, so no edge is left to see. */
  protected override stripAt(drape: Drape, prev: DV[], next: DV[], i: number, what: 'road' | 'verge'): void {
    const c = Math.max(this.tt.clarityAt(i), this.causewayAt(i));
    if (c >= WHOLE + 0.05) return strip(drape, prev, next);
    const n = prev.length - 1;
    const cell = (a: DV, b: DV, cc: DV, d: DV) => {
      this.wornTri(drape, a, b, cc, what);
      this.wornTri(drape, b, d, cc, what);
    };
    for (let k = 0; k < n; k++) {
      // (Split 2 x 2: the outline follows the noise at about a metre.)
      const a = prev[k];
      const b = prev[k + 1];
      const cc = next[k];
      const d = next[k + 1];
      const ab = this.mid(a, b);
      const cd = this.mid(cc, d);
      const ac = this.mid(a, cc);
      const bd = this.mid(b, d);
      const m = this.mid(ac, bd);
      cell(a, ab, ac, m);
      cell(ab, b, m, bd);
      cell(ac, m, cc, cd);
      cell(m, bd, cd, d);
    }
  }

  /** Halfway between two strip vertices (one object per pair, so the cells
   *  either side of an edge share it). */
  private mids = new WeakMap<DV, Map<DV, DV>>();
  private mid(p: DV, q: DV): DV {
    const [u, v] = p.x < q.x || (p.x === q.x && p.z <= q.z) ? [p, q] : [q, p];
    let row = this.mids.get(u);
    if (!row) this.mids.set(u, (row = new Map()));
    let m = row.get(v);
    if (!m) row.set(v, (m = { x: (u.x + v.x) / 2, z: (u.z + v.z) / 2, a: u.a.map((x, k) => (x + v.a[k]) / 2) }));
    return m;
  }

  /** How much of the road is left at a strip vertex: > 0 drawn, < 0 worn
   *  through to the ground. Its clarity there (fading 200-400 m), patchy wear
   *  some 9 m across with a little grain, the edges and verges first, and the
   *  crown between the wheel ruts before the ruts. */
  private presence = new WeakMap<DV, number>();
  private presenceOf(v: DV, what: 'road' | 'verge'): number {
    let p = this.presence.get(v);
    if (p !== undefined) return p;
    const tr = this.tt;
    const j = tr.nearestIndex(v.x, v.z);
    // (A causeway is a built way: it does not wear away.)
    const there = Math.max(smoothstep(NO_ROAD, WHOLE, tr.clarityAt(j < 0 ? 0 : j)), j < 0 ? 0 : this.causewayAt(j));
    const seed = tr.spec.seed;
    const worn = fbm(v.x / PATCH, v.z / PATCH, seed + 43, 2) * 0.5 + 0.5 + valueNoise(v.x / 2.3, v.z / 2.3, seed + 47) * 0.12;
    let edge = 1;
    let rut = 1;
    if (what === 'road') {
      // (a[3]: across the ribbon, 0..1 from edge to edge, the verge strip included.)
      const u = v.a[3] * 2 - 1;
      edge = Math.abs(u);
      const hw = tr.halfAt(j < 0 ? 0 : j);
      const r = (0.45 * hw) / (hw + 0.9);
      rut = Math.min(1, Math.abs(Math.abs(u) - r) / r);
    }
    p = there * 1.5 - worn - 0.3 * edge - 0.5 * (1 - there) * rut;
    this.presence.set(v, p);
    return p;
  }

  /** A strip vertex as drawn: its colour (and a verge's ground mix) melted
   *  toward the ground under it as its presence runs out. */
  private faded = new WeakMap<DV, DV>();
  private fadedOf(v: DV, p: number, what: 'road' | 'verge'): DV {
    const f = smoothstep(0, 0.35, p);
    if (f >= 1) return v;
    let out = this.faded.get(v);
    if (out) return out;
    const tr = this.tt;
    const j = Math.max(0, tr.nearestIndex(v.x, v.z));
    const pal = this.palAt(j);
    tr.normalAt(v.x, v.z, this.nrm);
    const [m0, m1] = this.groundAt(pal, v.x, v.z, tr.heightAt(v.x, v.z), this.nrm.y, tr.distanceToRoad(v.x, v.z), this.land, tr.halfAt(j));
    this.land.multiplyScalar(this.shadeAt(v.x, v.z, pal));
    const a = v.a.slice();
    a[0] = lerp(this.land.r, a[0], f);
    a[1] = lerp(this.land.g, a[1], f);
    a[2] = lerp(this.land.b, a[2], f);
    if (what === 'verge') {
      a[3] = lerp(m0, a[3], f);
      a[4] = lerp(m1, a[4], f);
    }
    out = { x: v.x, z: v.z, a };
    this.faded.set(v, out);
    return out;
  }

  /** One triangle of a fading strip, trimmed to where the road is left. */
  private wornTri(drape: Drape, a: DV, b: DV, c: DV, what: 'road' | 'verge'): void {
    const vs = [a, b, c];
    const ps = vs.map((v) => this.presenceOf(v, what));
    if (ps[0] < 0 && ps[1] < 0 && ps[2] < 0) return;
    const fs = vs.map((v, k) => this.fadedOf(v, ps[k], what));
    if (ps[0] >= 0 && ps[1] >= 0 && ps[2] >= 0) return drape.tri(fs[0], fs[1], fs[2]);
    // (Clipped where presence crosses 0, between the vertices: the outline
    // runs smoothly through the cells, and is the ground's colour there.)
    const poly: DV[] = [];
    for (let k = 0; k < 3; k++) {
      const q = (k + 1) % 3;
      if (ps[k] >= 0) poly.push(fs[k]);
      if (ps[k] >= 0 !== ps[q] >= 0) {
        const t = ps[k] / (ps[k] - ps[q]);
        // (Its colour, and a verge's mix, all the ground's: the outside vertex's.)
        const out = fs[ps[k] >= 0 ? q : k];
        const own = what === 'verge' ? 5 : 3;
        poly.push({ x: lerp(fs[k].x, fs[q].x, t), z: lerp(fs[k].z, fs[q].z, t), a: fs[k].a.map((x, m) => (m < own ? out.a[m] : lerp(x, fs[q].a[m], t))) });
      }
    }
    for (let k = 1; k + 1 < poly.length; k++) drape.tri(poly[0], poly[k], poly[k + 1]);
  }

  /** Open ground: no ribbon and no verge strip, the land shows through. */
  /** A pool on the line lies on the trail's earth only where the trail shows. */
  protected override mudUnder(m: MudPatch, p: Pal): number {
    const i = this.tt.nearestIndex(m.x, m.z);
    return (m.on && i >= 0 && this.tt.clarityAt(i) >= NO_ROAD ? p.road : p.ca).getHex();
  }

  protected override drawRoadAt(i: number): boolean {
    return this.tt.clarityAt(i) >= NO_ROAD || this.causewayAt(i) > 0.5;
  }

  /** The ground's colour, with its light verge band beside the trail only as
   *  far as the trail can be seen. */
  private gravel = new THREE.Color();
  /** How much the trail at i is a causeway over a lake (round 6): 1 on one
   *  (it runs low over the water), 0 on dry land. */
  private causewayAt(i: number): number {
    const tr = this.tt;
    const water = tr.waterLevel;
    return water === null ? 0 : smoothstep(water + 2.6, water + 1.8, tr.ys[i]);
  }
  protected override groundAt(p: Pal, x: number, z: number, y: number, ny: number, d: number, out: THREE.Color, hw: number): [number, number] {
    const tr = this.tt;
    const i = tr.nearestIndex(x, z);
    const c = i < 0 ? 1 : tr.clarityAt(i);
    if (c >= 0.999) return super.groundAt(p, x, z, y, ny, d, out, hw);
    // (A road half width far below zero: no verge band.)
    const r = super.groundAt(p, x, z, y, ny, d, out, -1e3);
    if (c > 0 && d < hw + 4) {
      const v = smoothstep(hw + 4, hw + 1, d) * c;
      out.lerp(p.verge, v);
      r[1] = Math.max(r[1], v * 0.95);
    }
    // A causeway over a lake (round 6): its banks are muddy at the water's
    // edge, no grass down into a mirror.
    const cw = i >= 0 && d < hw + 14 && tr.waterLevel !== null ? this.causewayAt(i) : 0;
    if (cw > 0) {
      const w = cw * smoothstep(tr.waterLevel! + 1.1, tr.waterLevel! + 0.35, y);
      out.lerp(this.gravel.setHex(MUD), 0.9 * w);
      r[1] = Math.max(r[1], 0.9 * w);
    }
    // Where no road shows, the ground along the line earlier cars took is
    // worn: churned, trampled or muddy, in patches (round 4).
    const faint = 1 - smoothstep(0.3, WHOLE, c);
    const worn = WORN[tr.trailBiome.id];
    if (worn && faint > 0 && i >= 0 && d < WORN_OUT + 3) {
      const across = (x - tr.xs[i]) * -tr.dzs[i] + (z - tr.zs[i]) * tr.dxs[i];
      const off = Math.abs(across - tr.lineAt(i));
      const patchy = 0.7 + 0.3 * smoothstep(-0.35, 0.35, fbm(x / 11, z / 11, tr.spec.seed + 53, 2));
      // (Round 6: from where the ribbon starts to wear, so the line carries
      // on through a fade, and plainer on a slope, where scree and rock
      // would hide it.)
      const w = Math.min(1, faint * smoothstep(WORN_OUT, WORN_IN, off) * patchy * (1 + 0.6 * smoothstep(0.97, 0.82, ny)));
      if (w > 0) {
        if (worn.color === 'dark') out.multiplyScalar(1 - worn.amount * w);
        else out.lerp(this.wornCol.setHex(worn.color), worn.amount * w);
        r[1] = Math.max(r[1], worn.dirt * w);
      }
    }
    // The other ways' ground, worn as the line's is, a little less (ways.ts).
    if (worn && i >= 0 && tr.ways.length) {
      for (const way of tr.waysAt(i)) {
        if (i < way.from || i > way.to) continue;
        const k = i - way.from;
        const ww = way.weight[k];
        if (ww <= 0) continue;
        const across = (x - tr.xs[i]) * -tr.dzs[i] + (z - tr.zs[i]) * tr.dxs[i];
        const off = Math.abs(across - way.off[k]);
        if (off > WORN_OUT) continue;
        const patchy = 0.65 + 0.35 * smoothstep(-0.35, 0.35, fbm(x / 9, z / 9, tr.spec.seed + 59, 2));
        const w = Math.min(1, WAY_WORN * ww * smoothstep(WORN_OUT, WORN_IN, off) * patchy * (1 + 0.6 * smoothstep(0.97, 0.82, ny)));
        if (worn.color === 'dark') out.multiplyScalar(1 - worn.amount * w);
        else out.lerp(this.wornCol.setHex(worn.color), worn.amount * w);
        r[1] = Math.max(r[1], worn.dirt * w);
      }
    }
    return r;
  }

  protected override tintRoad(i: number, c: number, x: number, z: number, col: THREE.Color): void {
    const t = this.tintAt;
    const tr = this.tt;
    if (t.i !== i) {
      t.i = i;
      t.cw = this.causewayAt(i);
      t.clarity = lerp(tr.clarityAt(i), 1, t.cw);
      const kind = tr.kindAt(i);
      t.two = kind === 'twoTrack';
      t.wash = kind === 'wash';
      this.verge.copy(this.palAt(i).verge);
    }
    // Grass (or sand) between the two ruts of a two-track.
    if (t.two && c === 3) col.lerp(this.verge, 0.6);
    // The wash's sandy floor runs out to its banks.
    if (t.wash && c !== 0 && c !== 6) col.lerp(this.verge, 0.25);
    // (A causeway's gravel, laid paler and stonier than the trail's earth.)
    if (t.cw > 0) col.lerp(this.gravel.copy(this.palAt(i).rock).lerp(this.verge, 0.2), 0.45 * t.cw);
    const fade = 1 - t.clarity;
    if (fade <= 0) return;
    // Toward the very ground it lies on, as the trail fades out: its edges
    // first, its middle last, and in patches (round 3: a road breaks up as it
    // peters out, rather than thinning evenly).
    tr.normalAt(x, z, this.nrm);
    this.groundAt(this.palAt(i), x, z, tr.heightAt(x, z), this.nrm.y, 1e3, this.land, 0);
    const where = c === 0 || c === 6 ? 1.3 : c === 1 || c === 5 ? 1.18 : c === 3 ? 1 : 1.08;
    const patch = fbm(x / PATCH, z / PATCH, tr.spec.seed + 41, 2) * 2.2 * fade * (1 - fade);
    col.lerp(this.land, Math.min(1, Math.max(0, fade * where + patch)));
  }

  // ---------------------------------------------------------------- markings
  protected override *dressPiece(pc: Piece, group: THREE.Group): Generator<void, void, void> {
    const tr = this.tt;
    const ground = (x: number, z: number) => tr.heightAt(x, z);

    // Gates: a pair of smoke sticks each, and their smoke.
    const gates = tr.gatesIn(pc.a, pc.b);
    if (gates.length) {
      const sticks = buildGateSticks(group, gates, tr, ground, tr.trailBiome.smoke);
      this.smoke.build(group, sticks);
      // (Coloured loose-stick geometries are made on first use.)
      for (const m of marksShared()) this.kit.shared.add(m);
    }
    // The finish: its own smoke gate.
    const fin = tr.finishIndex;
    if (fin >= pc.a && fin < pc.b && fin < tr.final) {
      this.smoke.build(group, buildFinishSticks(group, fin, Math.max(4, tr.halfAt(fin) + 2), tr, ground, tr.trailBiome.finishSmoke));
      for (const m of marksShared()) this.kit.shared.add(m);
    }
    yield;

    // Earlier cars' tracks along the racing line, where the trail is faint.
    yield* this.dressTracks(pc, group);

    // Natural marks: cairns by single tracks and now and then over open
    // ground. (No route flags: the playtest took them out.)
    const rng = mulberry32((tr.spec.seed * 31 + pc.index * 7919) >>> 0);
    const cairns: Inst[] = [];
    const broken: Inst[] = [];
    const flags: Inst[] = [];
    const shrubs = tr.trailBiome.id in LINE_SHRUBS;
    let side = pc.index % 2 ? 1 : -1;
    for (let i = pc.a + 10; i < pc.b; i += 30 + Math.floor(rng() * 20)) {
      const kind = tr.kindAt(i);
      // (Not where the track has all but faded out.)
      if (kind === 'singleLane' && tr.clarityAt(i) > 0.15) {
        const off = side * (tr.halfAt(i) + 1.1 + rng());
        const x = tr.xs[i] - tr.dzs[i] * off;
        const z = tr.zs[i] + tr.dxs[i] * off;
        cairns.push({ x, y: ground(x, z), z, rot: rng() * Math.PI * 2, s: 0.8 + rng() * 0.4 });
      } else if (kind === 'open' && tr.clarityAt(i) < 0.5) {
        // Over open ground (round 4): now and then a cairn a little off the
        // line, and bushes the cars broke on it, pushed over the way they went.
        const r1 = rng();
        const r2 = rng();
        const r3 = rng();
        const line = tr.lineAt(i);
        if (r1 < OPEN_CAIRN && tr.openShare(i) > 0.8) {
          const off = line + side * (3.5 + r2 * 3);
          const x = tr.xs[i] - tr.dzs[i] * off;
          const z = tr.zs[i] + tr.dxs[i] * off;
          cairns.push({ x, y: ground(x, z), z, rot: r3 * Math.PI * 2, s: 0.7 + r2 * 0.4 });
        }
        if (shrubs && r3 < OPEN_BROKEN && tr.openShare(i) > 0.5) {
          const off = line + (r2 - 0.5) * 2.4;
          const x = tr.xs[i] - tr.dzs[i] * off;
          const z = tr.zs[i] + tr.dxs[i] * off;
          broken.push({ x, y: ground(x, z), z, rot: Math.atan2(tr.dxs[i], tr.dzs[i]) + (r1 - 0.5) * 0.6, s: 0.7 + r1 * 0.5 });
        }
      }
      side = -side;
    }
    // Along a causeway over a lake (round 6): now and then a stone heap at
    // its edge, half in the water, as such a way is marked.
    const water = tr.waterLevel;
    if (water !== null)
      for (let i = pc.a + 6; i < pc.b; i += 14 + Math.floor(rng() * 16)) {
        const r = rng();
        if (r > 0.6) continue;
        const sd = r < 0.3 ? -1 : 1;
        const off = sd * (tr.halfAt(i) + 1.6 + r);
        const x = tr.xs[i] - tr.dzs[i] * off;
        const z = tr.zs[i] + tr.dxs[i] * off;
        // (Only where the water is close on that side.)
        const ox = tr.xs[i] - tr.dzs[i] * sd * (tr.halfAt(i) + 6);
        const oz = tr.zs[i] + tr.dxs[i] * sd * (tr.halfAt(i) + 6);
        if (ground(ox, oz) > water || tr.ys[i] > water + 2.5) continue;
        cairns.push({ x, y: ground(x, z) - 0.2, z, rot: r * 40, s: 0.9 + r * 0.6 });
      }
    // An old flag from an earlier event, left a little off the way into some
    // open-ground gates, faded.
    for (const g of tr.gatesIn(pc.a, pc.b)) {
      const h = mulberry32((tr.spec.seed * 131 + g.index * 977) >>> 0);
      const [a, b, c] = [h(), h(), h()];
      const at = g.index - 25 - Math.floor(b * 30);
      if (g.warn || a > OLD_FLAG || at < pc.a || tr.openShare(at) < 0.8) continue;
      const off = tr.lineAt(at) + (c < 0.5 ? -1 : 1) * (g.half + 2 + b * 4);
      const x = tr.xs[at] - tr.dzs[at] * off;
      const z = tr.zs[at] + tr.dxs[at] * off;
      flags.push({ x, y: ground(x, z), z, rot: c * Math.PI * 2, s: 0.85, tint: this.fadedFlag.setHex(tr.trailBiome.smoke[c < 0.5 ? 0 : 1]).lerp(GREY, 0.45).clone() });
    }
    // Low stones lining the way into each route gate (round 5): a V opening
    // toward the approach, so the way through reads before the sticks do.
    for (const g of tr.gatesIn(pc.a, pc.b)) {
      if (g.warn) continue;
      const h = mulberry32((tr.spec.seed * 389 + g.index * 1427) >>> 0);
      const [fx, fz] = gateFacing(tr, g);
      const gx = tr.xs[g.index];
      const gz = tr.zs[g.index];
      for (let k = 0; k < LEAD_STONES; k++) {
        const back = 7 + k * 7 + h() * 2;
        for (const side of [-1, 1]) {
          const off = side * (g.half + 0.9 + back * 0.16 + h() * 0.6);
          const x = gx - fx * back - fz * off;
          const z = gz - fz * back + fx * off;
          cairns.push({ x, y: ground(x, z), z, rot: h() * Math.PI * 2, s: 1.05 + h() * 0.2, sy: 0.32, tint: LIMED });
        }
      }
    }
    const before = group.children.length;
    const stacks = buildCairns(group, cairns);
    cairns.forEach((it, i) => knock.add(group, 'cairn', it, [stacks[i]]));
    buildBrokenBushes(group, broken);
    buildFlags(group, flags);
    for (const o of group.children.slice(before)) o.userData.detail = true;
  }

  /** The tyre tracks of a piece: every faint stretch, merged into one mesh
   *  (one draw call). Draping is the slow part, so long stretches are built a
   *  chunk per step; chunks join by their distance along the route. */
  protected *dressTracks(pc: Piece, group: THREE.Group): Generator<void, void, void> {
    const tr = this.tt;
    const parts: THREE.BufferGeometry[] = [];
    const seed = tr.spec.seed;
    // One set of tracks along the racing line wherever the trail is faint;
    // over open ground more sets, each its own way (round 2: several lines
    // between gates, none of them the whole route), and sparser.
    for (let set = 0; set < 1 + OPEN_LINES; set++) {
      let run: { x: number; z: number; i: number; w: number }[] = [];
      function* flush(to: number): Generator<void, void, void> {
        const pts = run;
        run = [];
        if (pts.length < 3) return;
        for (let a = 0; a < pts.length - 1; ) {
          // (A short tail goes with the chunk before it.)
          const b = a + TRACK_CHUNK * 1.5 >= pts.length - 1 ? pts.length - 1 : a + TRACK_CHUNK;
          const first = a === 0;
          const last = b === pts.length - 1;
          const g = tyreTrackGeometry(pts.slice(a, b + 1), tr, {
            seed: seed + set * 101,
            // Short patches here and there, not a line all the way (sparser
            // over open ground).
            gaps: set ? lerp(0.58, OPEN_GAPS, tr.openShare(pts[a].i)) : lerp(0.58, MAIN_GAPS, tr.openShare(pts[a].i)),
            patch: set ? 8 : 13,
            ruts: RUTS[tr.trailBiome.id] ?? 0.4,
            strength: set ? 0.6 : 1,
            s0: pts[a].i,
            s1: last ? to : pts[b].i,
            fadeStart: first && pts[0].i !== pc.a ? 6 : 0,
            fadeEnd: last && to < pc.b ? 6 : 0,
          });
          if (g) parts.push(g);
          a = b;
          yield;
        }
      }
      for (let i = pc.a; i <= pc.b; i = i === pc.b ? pc.b + 1 : Math.min(i + 2, pc.b)) {
        // The racing line's set fades in as the road's own ruts fade; the
        // others fade in and fan out (each wandering up to ~9 m off the line)
        // as the trail opens out, and close in again where it picks up a road.
        const open = tr.openShare(i);
        const w = set === 0 ? smoothstep(TRACKS_BELOW, TRACKS_FULL, tr.clarityAt(i)) : smoothstep(0.03, 0.6, open);
        if (w > 0.01) {
          const o = set === 0 ? tr.lineAt(i) : tr.lineAt(i) * lerp(1, 0.4, open) + 9 * open * fbm(i / 110, set * 5.3, seed + 71, 2);
          run.push({ x: tr.xs[i] - tr.dzs[i] * o, z: tr.zs[i] + tr.dxs[i] * o, i, w });
        } else if (run.length) yield* flush(i);
      }
      yield* flush(pc.b);
    }
    // The other ways (ways.ts): each its own pair of tracks where it leaves
    // the line and another sparser one beside it, less used than the main line's.
    for (const w of tr.ways) {
      if (w.to < pc.a || w.from > pc.b) continue;
      for (let set = 0; set < 2; set++) {
        const pts: { x: number; z: number; i: number; w: number }[] = [];
        const shift = set ? 1.1 : -0.3;
        for (let i = Math.max(pc.a, w.from); i <= Math.min(pc.b, w.to); i += 2) {
          const k = i - w.from;
          if (w.weight[k] < 0.3) {
            if (pts.length) break;
            continue;
          }
          const o = w.off[k] + shift * w.weight[k];
          pts.push({ x: tr.xs[i] - tr.dzs[i] * o, z: tr.zs[i] + tr.dxs[i] * o, i, w: w.weight[k] });
        }
        for (let a = 0; a < pts.length - 2; a += TRACK_CHUNK) {
          const b = Math.min(pts.length - 1, a + TRACK_CHUNK);
          const g = tyreTrackGeometry(pts.slice(a, b + 1), tr, {
            seed: seed + 503 + set * 101 + w.from,
            gaps: set ? WAY_GAPS + 0.2 : WAY_GAPS,
            patch: set ? 8 : 11,
            ruts: RUTS[tr.trailBiome.id] ?? 0.4,
            strength: set ? 0.5 : 0.75,
            s0: pts[a].i,
            s1: pts[b].i,
            // (A piece's edge is no end: the next piece carries it on.)
            fadeStart: a === 0 && pts[0].i > pc.a + 1 ? 6 : 0,
            fadeEnd: b === pts.length - 1 && pts[b].i < pc.b - 2 ? 6 : 0,
          });
          if (g) parts.push(g);
          yield;
        }
      }
    }
    if (!parts.length) return;
    const merged = parts.length > 1 ? mergeGeometries(parts)! : parts[0];
    // (Now: the arrays are let go after the upload.)
    merged.computeBoundingSphere();
    const mesh = tyreTrackMesh(merged, this.trackMat);
    mesh.userData.detail = true;
    group.add(mesh);
  }

  override dispose(): void {
    // (First: the stones are kept for the next run, not freed with the world.)
    rubble.detach();
    cacti.detach();
    super.dispose();
    this.smoke.dispose();
    this.trackMat.dispose();
  }
}
