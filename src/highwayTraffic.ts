// Moving vehicles on the carriageways a stage never uses. They have no physics and
// nothing to do with the car: where each one is follows from the clock alone.
//
// All vehicles of a stream go at one speed, one slot behind another, so those of all
// lanes can leave by one exit without ever touching. They come and go where nobody
// looks: behind the wall at the foot of an exit or merge, or under a roof.

import * as THREE from 'three';
import { surfaceAtlas } from './atlas';
import type { VehicleModel } from './cityKit';
import { drawVehicle } from './cityCars';
import { EDGE, HighwayDeck, LANE, SPUR, spurLine, toWorld, type Dir, type Traffic } from './highway';
import { lerp, smoothstep, stream } from './noise';
import { retroMaterial, retroUniforms } from './retro';
import { GB } from './structures';

/** Metres a second, and metres from one slot to the next. */
const SPEED = 19;
const SLOT = 27;
/** Drawn this near, and never more than so many at once. */
const REACH = 430;
export const MOST = 40;
/** Over so many metres before an exit (after a merge) all lanes go over to the outer one. */
const CHANGE = 120;

const MODELS: VehicleModel[] = ['cab', 'van', 'lightVan', 'minibus'];

export interface Spot {
  x: number;
  y: number;
  z: number;
  /** The way it goes (unit). */
  dx: number;
  dz: number;
}

/** The line one lane of a stream runs along, a spot every 4 m; `deck` marks for whoever checks it. */
export function trafficLine(deck: HighwayDeck, t: Traffic, lane: number): (Spot & { mark: number; off: number })[] {
  const L = deck.laid;
  const ax = L.axis;
  const go: Dir = t.to > t.from ? 1 : -1;
  const spur = (at: number, kind: 'exit' | 'merge') => (L.spec.spurs ?? []).find((j) => j.kind === kind && j.side === t.side && Math.abs(j.at - at) < 1);
  const [out, in_] = [spur(t.to, 'exit'), spur(t.from, 'merge')];
  const pts: { x: number; y: number; z: number; mark: number; off: number }[] = [];
  const long = Math.abs(t.to - t.from);
  const side = t.side;
  const tail = (j: NonNullable<typeof out>) => spurLine(L, j).map((p) => ({ x: p.x, y: deck.deckY + p.y, z: p.z, mark: NaN, off: NaN }));
  // (An exit widens from nothing: until it is as wide as a lane the vehicle is still coming over.)
  const SHIFT = SPUR.taper / 4;
  const across = (q: number, over: number): { x: number; y: number; z: number; mark: number; off: number } => {
    const off = ax.outer(q, side) + side * over;
    return { ...toWorld(L, ax.place(q, off)), y: deck.deckY + ax.yAt(q, side, off), mark: q, off };
  };
  const from = (m: number) => -(EDGE + (m + 0.5) * LANE);
  const near = from(0);
  if (in_) {
    const l = tail(in_).reverse();
    pts.push(...l.slice(0, l.length - SHIFT));
    for (let u = SPUR.taper - 4; u > 0; u -= 4) pts.push(across(t.from - go * u, lerp(SPUR.half + 0.15, near, smoothstep(SPUR.taper, 0, u))));
  }
  for (let u = 0; u <= long; u += 4) {
    const a = in_ ? smoothstep(20, CHANGE, u) : 1;
    const b = out ? smoothstep(20, CHANGE, long - u) : 1;
    pts.push(across(t.from + go * u, lerp(near, from(lane), Math.min(a, b))));
  }
  if (out) {
    for (let u = 4; u < SPUR.taper; u += 4) pts.push(across(t.to + go * u, lerp(near, SPUR.half + 0.15, smoothstep(0, SPUR.taper, u))));
    pts.push(...tail(out).slice(SHIFT));
  }
  return pts.map((p, i) => {
    const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { ...p, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l };
  });
}

/** Puts the moving vehicles into the scene: one instanced mesh a model, and one for all their lamps. */
export function addTraffic(root: THREE.Object3D, deck: HighwayDeck, night: boolean, seed: number, level = 0): void {
  const most = [MOST, 28, 16][level];
  const streams = (deck.laid.spec.traffic ?? []).map((t, n) => {
    const lines = t.lanes.map((l) => trafficLine(deck, t, l));
    const r = stream(seed, 0xc5a1 + n);
    const long = (lines[0].length - 1) * 4;
    const slots = Math.floor(long / SLOT);
    const much = Math.min(1, ((t.much ?? 2.4) * SLOT) / 100);
    // (A slot is a vehicle, or a gap in the stream.)
    const cars = Array.from({ length: slots }, (_, k) => ({ at: k * (long / slots) + r() * 5, lane: k % lines.length, model: Math.floor(r() ** 1.4 * MODELS.length), there: r() < much })).filter((c) => c.there);
    return { lines, long, cars };
  });
  if (!streams.some((s) => s.cars.length)) return;
  const solid = retroMaterial({ atlas: surfaceAtlas(), lift: 0.5 });
  const meshes = MODELS.map((model, k) => {
    const g = new GB();
    // (Its lamps by day are part of the body.)
    drawVehicle(g, night ? new GB() : g, night, 'tokyo', { x: 0, y: 0, z: 0, rot: 0, gx: 0, gz: 0, model, seed: k * 3 + 1 }, true);
    return new THREE.InstancedMesh(g.geometry()!, solid, MOST);
  });
  if (night) {
    const g = new GB();
    for (const s of [-1, 1]) {
      g.box(s * 0.62, 0.7, 2.3, 0.34, 0.2, 0.1, 0xfff2cc);
      g.box(s * 0.62, 0.75, -2.32, 0.34, 0.16, 0.1, 0xff2a1c);
    }
    const lamps = new THREE.InstancedMesh(g.geometry()!, retroMaterial({ unlit: true }), MOST);
    meshes.push(lamps);
  }
  const m = new THREE.Matrix4();
  const eye = new THREE.Vector3();
  const place = (camera: THREE.Camera) => {
    eye.setFromMatrixPosition(camera.matrixWorld);
    const e = camera.matrixWorld.elements;
    const count = MODELS.map(() => 0);
    let all = 0;
    const t = retroUniforms.uTime.value * SPEED;
    for (const s of streams)
      for (const c of s.cars) {
        if (all >= most) break;
        const u = ((c.at + t) % s.long) / 4;
        const line = s.lines[c.lane];
        const i = Math.min(line.length - 2, Math.floor(u));
        const f = u - i;
        const [p, q] = [line[i], line[i + 1]];
        const [x, y, z] = [lerp(p.x, q.x, f), lerp(p.y, q.y, f), lerp(p.z, q.z, f)];
        const [vx, vz] = [x - eye.x, z - eye.z];
        // (In front of the camera and near enough: it looks along its own -z.)
        if (vx * vx + vz * vz > REACH * REACH || -(vx * e[8] + vz * e[10]) < -12) continue;
        const [dx, dz] = [lerp(p.dx, q.dx, f), lerp(p.dz, q.dz, f)];
        const up = (q.y - p.y) / 4;
        m.set(dz, 0, dx, x, 0, 1, up, y + 0.03, -dx, 0, dz, z, 0, 0, 0, 1);
        meshes[c.model].setMatrixAt(count[c.model]++, m);
        if (night) meshes[MODELS.length].setMatrixAt(all, m);
        all++;
      }
    meshes.forEach((q, k) => {
      q.count = k < MODELS.length ? count[k] : all;
      q.instanceMatrix.needsUpdate = true;
    });
  };
  for (const q of meshes) {
    q.frustumCulled = false;
    q.count = 0;
    root.add(q);
  }
  // (The clock stands still while the game is paused, and so do they.)
  meshes[0].onBeforeRender = (_r, _s, camera) => place(camera);
}
