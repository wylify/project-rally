// How a trail looks: the endless road's view (endlessMesh.ts) with the trail
// drawn on through its hooks.
//
//  - tintRoad: the road ribbon fades into the ground where the trail is
//    unclear (open ground, faint two-tracks), and a two-track keeps a strip
//    of verge between its ruts;
//  - dressPiece: the smoke-stick gates and their smoke, earlier cars' tyre
//    tracks along the racing line, cairns beside single tracks and route flags
//    over open ground.
//
// One SmokeField and one tyre-track material serve the whole run; they are
// in the kit's shared set, so piece disposal leaves them alone, and are freed
// with the view.

import * as THREE from 'three';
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
    let run: { x: number; z: number }[] = [];
    let from = pc.a;
    const flush = (to: number) => {
      if (run.length >= 3) {
        const g = tyreTrackGeometry(run, tr, { seed: tr.spec.seed, s0: from, s1: to, fadeStart: from === pc.a ? 0 : 6, fadeEnd: to >= pc.b ? 0 : 6 });
        if (g) group.add(tyreTrackMesh(g, this.trackMat));
      }
      run = [];
    };
    for (let i = pc.a; i <= pc.b; i = i === pc.b ? pc.b + 1 : Math.min(i + 2, pc.b)) {
      if (tr.clarityAt(i) < TRACKS_BELOW) {
        if (!run.length) from = i;
        const o = tr.lineAt(i);
        run.push({ x: tr.xs[i] - tr.dzs[i] * o, z: tr.zs[i] + tr.dxs[i] * o });
      } else flush(i);
    }
    flush(pc.b);
    yield;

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

  override dispose(): void {
    super.dispose();
    this.smoke.dispose();
    this.trackMat.dispose();
  }
}
