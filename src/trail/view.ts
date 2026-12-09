// How a trail looks: the endless road's view (endlessMesh.ts) with the trail
// drawn on through its hooks.
//
//  - tintRoad: the road ribbon fades into the ground where the trail is
//    unclear (open ground, faint two-tracks), and a two-track keeps a strip
//    of verge between its ruts;
//  - dressPiece: the smoke-stick gates and their smoke, earlier cars' tyre
//    tracks along the racing line (one mesh per piece), cairns beside single
//    tracks and route flags over open ground.
//
// One SmokeField and one tyre-track material serve the whole run; they are
// in the kit's shared set, so piece disposal leaves them alone, and are freed
// with the view.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EndlessView } from '../endlessMesh';
import type { Piece } from '../endless';
import type { Inst } from '../stageMesh';
import { mulberry32 } from '../noise';
import { buildCairns, buildFlags, buildGateSticks, marksShared } from './marks';
import { SmokeField } from './smoke';
import { tyreTrackGeometry, tyreTrackMaterial, tyreTrackMesh } from './tyreTracks';
import type { TrailTrack } from './track';

/** Clarity below which earlier cars' tracks are drawn (a clear road has its own ruts). */
const TRACKS_BELOW = 0.9;
/** Points of the racing line (2 m apart) draped in one streaming step. */
const TRACK_CHUNK = 30;

export class TrailView extends EndlessView {
  readonly smoke = new SmokeField();
  protected trackMat = tyreTrackMaterial();
  protected tt: TrailTrack;
  /** tintRoad is asked per vertex: the sample's values, worked out once. */
  protected tintAt = { i: -1, clarity: 1, two: false, wash: false };
  protected verge = new THREE.Color();
  protected ground = new THREE.Color();

  constructor(track: TrailTrack, quality: number, reach = 1) {
    super(track, quality, reach);
    this.tt = track;
    const shared = this.kit.shared;
    shared.add(this.trackMat);
    for (const m of this.smoke.shared) shared.add(m);
    for (const m of marksShared()) shared.add(m);
  }

  // ---------------------------------------------------------------- road colour
  protected override tintRoad(i: number, c: number, _x: number, _z: number, col: THREE.Color): void {
    const t = this.tintAt;
    if (t.i !== i) {
      t.i = i;
      t.clarity = this.tt.clarityAt(i);
      const kind = this.tt.kindAt(i);
      t.two = kind === 'twoTrack';
      t.wash = kind === 'wash';
      const p = this.palAt(i);
      this.verge.copy(p.verge);
      this.ground.copy(p.ca).lerp(p.verge, 0.5);
    }
    // Grass (or sand) between the two ruts of a two-track.
    if (t.two && c === 3) col.lerp(this.verge, 0.6);
    // The wash's sandy floor runs out to its banks.
    if (t.wash && c !== 0 && c !== 6) col.lerp(this.verge, 0.25);
    const fade = 1 - t.clarity;
    if (fade > 0) col.lerp(c === 0 || c === 6 ? this.ground : this.verge, Math.min(1, fade * 1.1));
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
    yield;

    // Earlier cars' tracks along the racing line, where the trail is faint.
    yield* this.dressTracks(pc, group);

    // Natural marks: cairns by single tracks, flags over open ground.
    const rng = mulberry32((tr.spec.seed * 31 + pc.index * 7919) >>> 0);
    const cairns: Inst[] = [];
    const flags: Inst[] = [];
    let side = pc.index % 2 ? 1 : -1;
    for (let i = pc.a + 10; i < pc.b; i += 30 + Math.floor(rng() * 20)) {
      const kind = tr.kindAt(i);
      const at = (off: number): Inst => {
        const x = tr.xs[i] - tr.dzs[i] * off;
        const z = tr.zs[i] + tr.dxs[i] * off;
        return { x, y: ground(x, z), z, rot: rng() * Math.PI * 2, s: 0.8 + rng() * 0.4 };
      };
      if (kind === 'singleLane') cairns.push(at(side * (tr.halfAt(i) + 0.9 + rng())));
      else if (kind === 'open' && tr.clarityAt(i) < 0.5) {
        const f = at(tr.lineAt(i) + side * (3 + rng() * 2));
        f.rot = Math.atan2(tr.dxs[i], tr.dzs[i]) + Math.PI / 2;
        flags.push(f);
      }
      side = -side;
    }
    buildCairns(group, cairns);
    buildFlags(group, flags, tr.trailBiome.smoke[2]);
  }

  /** The tyre tracks of a piece: every faint stretch, merged into one mesh
   *  (one draw call). Draping is the slow part, so long stretches are built a
   *  chunk per step; chunks join by their distance along the route. */
  protected *dressTracks(pc: Piece, group: THREE.Group): Generator<void, void, void> {
    const tr = this.tt;
    const parts: THREE.BufferGeometry[] = [];
    let run: { x: number; z: number; i: number }[] = [];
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
          seed: tr.spec.seed,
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
      if (tr.clarityAt(i) < TRACKS_BELOW) {
        const o = tr.lineAt(i);
        run.push({ x: tr.xs[i] - tr.dzs[i] * o, z: tr.zs[i] + tr.dxs[i] * o, i });
      } else if (run.length) yield* flush(i);
    }
    yield* flush(pc.b);
    if (!parts.length) return;
    const merged = parts.length > 1 ? mergeGeometries(parts)! : parts[0];
    // (Now: the arrays are let go after the upload.)
    merged.computeBoundingSphere();
    group.add(tyreTrackMesh(merged, this.trackMat));
  }

  override dispose(): void {
    super.dispose();
    this.smoke.dispose();
    this.trackMat.dispose();
  }
}
