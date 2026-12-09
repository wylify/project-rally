// Cairns that come apart: a car that hits one knocks the stack down into a
// spray of loose stones, which tumble, bounce and settle, then sink away a few
// seconds later. Rally marker poles fall over as one rigid piece (knock.ts);
// a cairn is a pile, so knock.ts hands it here (the `breaks` hook) instead.
//
// Cost: one InstancedMesh of POOL stones for the whole run (one draw call, and
// none at all while nothing is loose). A new burst takes the oldest stones.

import * as THREE from 'three';
import { registerKnockKind } from '../knock';
import { mulberry32 } from '../noise';
import { retroMaterial } from '../retro';
import { colorGeo } from '../stageMesh';

/** Loose stones at most (about five cairns' worth). */
const POOL = 40;
/** Stones a cairn breaks into. */
const PER = 8;
/** Seconds a stone lies still before it sinks, and how long that takes. */
const REST = 9;
const SINK = 1.5;

/** Stone colours of a cairn (marks.ts), the pale cap stone last. */
const TONES = [0x8a8478, 0x9c958a, 0x7c776e, 0xa8a296, 0x8a8478, 0x7c776e, 0x9c958a, 0xd8d2c4];

interface Stone {
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  axis: THREE.Vector3;
  spin: number;
  size: number;
  /** -1 free; else seconds since it came to rest (0 while moving). */
  rest: number;
  moving: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4();
const qa = new THREE.Quaternion();
const sc = new THREE.Vector3();
const drawn = new THREE.Vector3();

export class Rubble {
  readonly mesh: THREE.InstancedMesh;
  private stones: Stone[] = [];
  private next = 0;
  private live = 0;
  private ground: ((x: number, z: number) => number) | null = null;
  private last = -1;
  private rng = mulberry32(5021);
  private color = new THREE.Color();

  constructor() {
    // A rough, flattish stone, one unit across.
    const g = new THREE.IcosahedronGeometry(0.5, 0);
    const pos = g.getAttribute('position');
    const r = mulberry32(77);
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, pos.getX(i) * (0.85 + r() * 0.3), pos.getY(i) * (0.6 + r() * 0.2), pos.getZ(i) * (0.85 + r() * 0.3));
    g.computeVertexNormals();
    const geo = colorGeo(g, 0xffffff);
    this.mesh = new THREE.InstancedMesh(geo, retroMaterial({ spec: 0.15, gloss: 20 }), POOL);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    for (let i = 0; i < POOL; i++) {
      this.stones.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), axis: new THREE.Vector3(0, 1, 0), spin: 0, size: 0, rest: -1, moving: false });
      this.mesh.setMatrixAt(i, m4.makeScale(0, 0, 0));
      this.mesh.setColorAt(i, this.color.set(0xffffff));
    }
  }

  /** Lies loose stones on this ground, drawn under `parent`. */
  attach(parent: THREE.Object3D, ground: (x: number, z: number) => number): void {
    parent.add(this.mesh);
    this.ground = ground;
    this.clear();
  }

  detach(): void {
    this.mesh.removeFromParent();
    this.ground = null;
    this.clear();
  }

  /** Every stone gone (a restart, a new trail). */
  clear(): void {
    for (let i = 0; i < POOL; i++) {
      this.stones[i].rest = -1;
      this.mesh.setMatrixAt(i, m4.makeScale(0, 0, 0));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.live = 0;
    this.mesh.visible = false;
  }

  /** A cairn of scale `s` standing at (x, y, z) breaks; `v` is the car's velocity. */
  burst(at: { x: number; y: number; z: number; s: number }, v: { x: number; z: number }): void {
    const rnd = this.rng;
    const sp = Math.hypot(v.x, v.z);
    for (let k = 0; k < PER; k++) {
      const i = this.next;
      this.next = (this.next + 1) % POOL;
      const st = this.stones[i];
      if (st.rest < 0) this.live++;
      // From its place in the stack: big ones low, small ones high.
      const h = k / (PER - 1);
      const a = rnd() * Math.PI * 2;
      const out = 0.15 + rnd() * 0.25;
      st.size = (0.42 - h * 0.24 + rnd() * 0.08) * at.s * 1.2;
      st.p.set(at.x + Math.cos(a) * out * at.s, at.y + (0.15 + h * 1.0) * at.s, at.z + Math.sin(a) * out * at.s);
      // Carried on by the car (the top flies furthest), spread out and up.
      const carry = 0.3 + h * 0.4 + rnd() * 0.2;
      const spread = 0.8 + rnd() * 1.6 + sp * 0.06;
      st.v.set(v.x * carry + Math.cos(a) * spread, 1 + rnd() * 2 + sp * 0.05 * h, v.z * carry + Math.sin(a) * spread);
      st.q.setFromAxisAngle(UP, rnd() * Math.PI * 2);
      st.axis.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
      st.spin = (4 + rnd() * 10) * (rnd() < 0.5 ? -1 : 1);
      st.rest = 0;
      st.moving = true;
      this.mesh.setColorAt(i, this.color.set(TONES[k % TONES.length]).multiplyScalar(0.9 + rnd() * 0.2));
    }
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.visible = true;
  }

  /** Once a frame. Clock-driven, so it needs no time step from the caller. */
  update(): void {
    const now = performance.now() / 1000;
    const dt = this.last < 0 ? 0 : Math.min(0.05, now - this.last);
    this.last = now;
    if (!this.live || !this.ground || !(dt > 0)) return;
    let changed = false;
    for (let i = 0; i < POOL; i++) {
      const st = this.stones[i];
      if (st.rest < 0) continue;
      changed = true;
      let sink = 0;
      if (st.moving) {
        st.v.y -= 9.81 * dt;
        st.p.addScaledVector(st.v, dt);
        st.q.premultiply(qa.setFromAxisAngle(st.axis, st.spin * dt));
        const floor = this.ground(st.p.x, st.p.z) + st.size * 0.22;
        if (st.p.y < floor) {
          st.p.y = floor;
          // A small bounce and a scrape: stones don't skid far.
          if (st.v.y < -1.2) st.v.y *= -0.28;
          else st.v.y = 0;
          st.v.x *= 0.55;
          st.v.z *= 0.55;
          st.spin *= 0.6;
          if (st.v.lengthSq() < 0.25) {
            st.moving = false;
            st.rest = 0;
          }
        }
      } else {
        st.rest += dt;
        if (st.rest > REST) sink = Math.min(1, (st.rest - REST) / SINK);
        if (sink >= 1) {
          st.rest = -1;
          this.live--;
          this.mesh.setMatrixAt(i, m4.makeScale(0, 0, 0));
          continue;
        }
      }
      sc.set(st.size, st.size, st.size);
      drawn.copy(st.p);
      drawn.y -= sink * st.size * 0.7;
      this.mesh.setMatrixAt(i, m4.compose(drawn, st.q, sc));
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
    if (!this.live) this.mesh.visible = false;
  }

  dispose(): void {
    this.detach();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** The run's loose stones (TrailView attaches them to its world). */
export const rubble = new Rubble();

// A cairn: about 1.25 m of stacked stones, heavy enough to be felt, light
// enough to drive through.
registerKnockKind('cairn', { r: 0.45, h: 1.25, mass: 35, fling: 0.5, breaks: (at, car) => rubble.burst(at, car.v) });
