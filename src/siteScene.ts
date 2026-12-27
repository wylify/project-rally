// The industrial sites (sites.ts) as they are seen: each building with the
// factory kit (siteKit.ts), and with the same tiles everything of the road's
// own: gates and fence, the big outdoor plant, the goods of the yard
// (siteGoods.ts), lamplight and smoke. Buildings, floors, steps, markers, loose things and
// machines are the kit's (siteWorksMesh.ts). `addSites` builds what is near the start,
// `update` picks the detail once a frame and goes on building ahead of the car.
//
// What is not a building goes into patches of about 120 m, each with a coarse
// part that always shows and a fine one for near by. Things indoors carry the
// light worked out for the building they stand in.

import * as THREE from 'three';
import type { SmokeSource } from './industryParts';
import { stream } from './noise';
import { passLamp } from './passLights';
import { PIC, letterRect } from './siteArt';
import { GOODS, slabStack } from './siteGoods';
import type { Draw } from './siteInside';
import { lattice } from './siteInside';
import { heap } from './siteMounds';
import { addFlat, addSkins, drawSite, envOf } from './siteKit';
import type { SiteEnv, SiteMesh } from './siteKit';
import { blastFurnace, chimney, gasHolder } from './siteLandmarks';
import { lampPools } from './sitePaving';
import { firesOf, smokeOf } from './siteKitInland';
import { drawBelts } from './sitePitMesh';
import { Skin, shade } from './siteSkin';
import type { LightAt, V } from './siteSkin';
import type { Shaft } from './sunShafts';
import { GATE_H, OPEN, gatesOf, outside, toLocal, toWorldAt } from './sites';
import type { SitePlan, SiteProp } from './sites';
import { FENCE_H } from './siteSolids';
import { ST } from './siteTiles';
import type { SiteBuilding } from './siteTypes';
import type { SiteGood } from './siteYard';
import type { Stage } from './stage';
import { WorksMesh, worksSample } from './siteWorksMesh';
import { knock } from './knock';
import { FAR_GOODS, floodOf } from './worksHarborGoods';

/** Side of a patch (m), and how far its fine part is drawn. */
const PATCH = 120;
const FINE = 150;
/** ...and pictures on what stands there. */
const SIGNS = 330;
const pick = <X>(a: readonly X[], q: number): X => a[Math.min(a.length - 1, Math.floor(q * a.length))];

interface Patch {
  x: number;
  z: number;
  sk: Skin;
  dec: Skin;
  fine: Skin;
  fdec: Skin;
  /** What lies almost flush on the paving: rails. */
  flat: Skin;
  near: THREE.Group;
  signs: THREE.Group;
}

/** What is built behind the loading cover: all of a works that begins this near the start (m), and for how long at most in all (ms). */
const FIRST = 420;
const COVER = 1200;

/** The sites of a stage, drawn. */
export class SiteScene {
  readonly patches: Patch[] = [];
  readonly works: { s: SitePlan; mesh: WorksMesh }[] = [];

  /** Every building there is so far. */
  get halls(): SiteMesh[] {
    return this.works.flatMap((w) => w.mesh.halls);
  }

  /** Goes on building for some `ms`, what is nearest to `at` first; for behind the cover and the seconds at the start line. False once all is there. */
  ready(at: { x: number; z: number }, ms: number): boolean {
    const until = performance.now() + ms;
    for (const { mesh } of this.works) if (!mesh.ready(until - performance.now())) return true;
    for (const { mesh } of this.works) if (!mesh.prepare(at, 260, until - performance.now())) return true;
    return false;
  }

  /** Once a frame. `at`: where the car is. */
  update(camera: { x: number; y: number; z: number }, ms = 3): void {
    // (One works at a time gets the few milliseconds a frame has for building.)
    let spare = true;
    for (const { mesh } of this.works) {
      const t = performance.now();
      mesh.update(camera, spare ? Math.max(0, ms) : 0);
      if (performance.now() - t > 2.5) spare = false;
    }
    for (const p of this.patches) {
      const d = Math.hypot(camera.x - p.x, camera.z - p.z) - PATCH * 0.7;
      p.near.visible = d < FINE;
      p.signs.visible = d < SIGNS;
    }
  }

  /** The sun's shafts in the halls around a spot. */
  shaftsNear(x: number, z: number, out: Shaft[]): void {
    for (const { s, mesh } of this.works) {
      if (outside(s.claim, x, z) > 40) continue;
      for (const h of mesh.halls) if (h.shafts.length && Math.hypot(x - h.b.x, z - h.b.z) < Math.hypot(h.b.w, h.b.d) / 2 + 12) out.push(...h.shafts);
    }
  }

  /** The light at a spot under a roof or under ground, or null in the open. */
  lightAt(x: number, y: number, z: number): LightAt {
    for (const { s, mesh } of this.works) {
      if (outside(s.claim, x, z) > 40) continue;
      const l = mesh.lightAt(x, y, z);
      if (l) return l;
    }
    return null;
  }
}

/** Everything of the stage's sites that is not land. */
export function addSites(root: THREE.Object3D, stage: Stage): SiteScene | null {
  if (!stage.sites.length) return null;
  const env = envOf(stage.biome);
  const out = new SiteScene();
  for (const s of stage.sites) new Drawer(root, stage, s, env, out).all();
  const at = { x: stage.xs[stage.startIndex], y: 0, z: stage.zs[stage.startIndex] };
  for (const { s, mesh } of out.works) if (s.a - stage.startIndex < FIRST) mesh.ready(COVER);
  out.ready(at, COVER / 2);
  out.update(at);
  // One corner of everything the works will need later on: its shaders are made behind the cover (memory.ts `warmShaders`).
  root.add(worksSample(env));
  return out;
}

/** What the drawing of a works asks of the road it lies on. */
export type WorksHost = Pick<Stage, 'xs' | 'ys' | 'zs' | 'groundAt' | 'sideOf'> & { walls?: Stage['walls'] };

/** Draws one site. */
export class Drawer {
  private readonly patches = new Map<number, Patch>();
  private readonly lamps: { x: number; y: number; z: number; r: number; c: [number, number, number] }[] = [];
  private readonly mesh: WorksMesh;

  /** Sets a works up bit by bit, for a road that is being driven. */
  static *make(root: THREE.Object3D, stage: WorksHost, s: SitePlan, env: SiteEnv, out: SiteScene): Generator<void, void, void> {
    const d = new Drawer(root, stage, s, env, out, true);
    yield* d.mesh.planned();
    yield* d.steps();
  }

  constructor(private readonly root: THREE.Object3D, private readonly stage: WorksHost, private readonly s: SitePlan, private readonly env: SiteEnv, private readonly out: SiteScene, bits = false) {
    for (const b of s.buildings)
      // The furnace that stands in the great hall lights it.
      for (const p of s.props) {
        if (p.kind !== 'furnace') continue;
        const q = toLocal(b, p.x, p.z);
        if (Math.abs(q.x) < b.w / 2 && Math.abs(q.z) < b.d / 2) b.fires = [[q.x, 3, q.z + p.d / 2 + 1.5, 1.6], [q.x, 3, q.z - p.d / 2 - 1.5, 1.6], [q.x, p.h + 1.5, q.z, 1.2]];
      }
    // (So do the pits and runners of a foundry.)
    for (const g of s.goods ?? [])
      for (const [x, y, z, k] of firesOf(g.k, g.d)) {
        const w = toWorldAt(g, x, z);
        for (const b of s.buildings) {
          const q = toLocal(b, w.x, w.z);
          if (Math.abs(q.x) < b.w / 2 && Math.abs(q.z) < b.d / 2) (b.fires ??= []).push([q.x, y, q.z, k]);
        }
      }
    this.mesh = new WorksMesh(s.works, s.buildings, env, { knock, from: { x: stage.xs[s.a], z: stage.zs[s.a] }, land: (x, z) => stage.groundAt(x, z), bits });
  }

  all(): void {
    for (const _ of this.steps());
  }

  /** The same bit by bit; the building itself is left to the mesh. */
  *steps(): Generator<void, void, void> {
    const { s, env, mesh } = this;
    this.out.works.push({ s, mesh });
    this.root.add(mesh.group);
    // What is the site's own: made in parts too, patch by patch, each finished by its last part.
    const smoke: SmokeSource[] = mesh.smoke;
    yield* this.fence();
    this.gates();
    yield;
    if (s.pit) drawBelts((x, z) => this.patch(x, z).sk, s, (x, z) => this.stage.groundAt(x, z), s.style!.paint);
    const jobs = new Map<Patch, (() => void)[]>();
    const job = (x: number, z: number, f: () => void) => {
      const p = this.patch(x, z);
      const l = jobs.get(p);
      if (l) l.push(f);
      else jobs.set(p, [f]);
    };
    for (const p of s.props) job(p.x, p.z, () => this.prop(p, smoke));
    for (const g of s.goods ?? []) job(g.x, g.z, () => (this.good(g), smoke.push(...smokeOf(g))));
    for (const p of this.patches.values()) {
      const list = jobs.get(p) ?? [];
      for (let i = 0; i < list.length; i += 14) mesh.later('goods', p.x, p.z, () => list.slice(i, i + 14).forEach((f) => f()), 1);
      mesh.later('patch', p.x, p.z, () => {
        addSkins(mesh.group, env, p.sk, new Skin());
        addSkins(p.signs, env, new Skin(), p.dec);
        addSkins(p.near, env, p.fine, p.fdec);
        addFlat(mesh.group, env, p.flat);
        mesh.group.add(p.near, p.signs);
        this.out.patches.push(p);
      }, 2);
    }
    mesh.later('lamps', s.xs[s.xs.length - 1], s.zs[s.zs.length - 1], () => {
      const pools = lampPools(this.lamps, s.buildings);
      if (pools) mesh.group.add(pools);
    }, 1e6);
  }

  /** The patch that holds (x, z). */
  private patch(x: number, z: number): Patch {
    const p = toLocal(this.s.claim, x, z);
    const [i, j] = [Math.floor(p.x / PATCH), Math.floor(p.z / PATCH)];
    const k = (i + 50) * 100 + j + 50;
    let q = this.patches.get(k);
    if (!q) {
      const c = toWorldAt(this.s.claim, (i + 0.5) * PATCH, (j + 0.5) * PATCH);
      this.patches.set(k, (q = { ...c, sk: new Skin(), dec: new Skin(), fine: new Skin(), fdec: new Skin(), flat: new Skin(), near: new THREE.Group(), signs: new THREE.Group() }));
    }
    return q;
  }

  /** Height of what is being put down. */
  private at = 0;

  /** Lights `sk` for something at (x, z) in the world: by the building it stands in, or by the sun. */
  private lit(x: number, z: number, ...sk: Skin[]): boolean {
    const y = this.at;
    const m = this.mesh.lightAt(x, y, z);
    for (const k of sk) k.light = m;
    return !!m;
  }

  // ------------------------------------------------------------ fence and gates
  private *fence(): Generator<void, void, void> {
    const { s, env } = this;
    const st = s.style!;
    const r = stream(s.seed, 0x771);
    const wall = pick([0xa9a498, 0x9c988e, 0xb0a48e], r());
    const brick = pick([0x9a5a48, 0xa8664a, 0x8a4c40], r());
    const sheet = pick([0x8a7a68, 0x7a8a8e, 0x8a5a42, 0x6f8078], r());
    let done = 0;
    for (const f of s.lifted!.fence) {
      if (++done % 12 === 0) yield;
      const L = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
      const n = Math.max(1, Math.round(L / 4));
      const step = L / n;
      const rot = Math.atan2(f.x1 - f.x0, f.z1 - f.z0);
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const [x, z] = [f.x0 + (f.x1 - f.x0) * t, f.z0 + (f.z1 - f.z0) * t];
        const p = this.patch(x, z);
        p.sk.light = null;
        const y = f.y0 + (f.y1 - f.y0) * t;
        p.sk.at(x, y, z, rot);
        const H = FENCE_H;
        // A post, and the field on from it.
        if (st.fence === 'brick') p.sk.set(ST.BRICK, shade(brick, 0.9)).box(0, H / 2 - 0.2, 0, 0.5, H + 0.7, 0.5);
        else p.sk.set(st.fence === 'panels' ? ST.CONC : ST.STEEL, st.fence === 'panels' ? shade(wall, 0.85) : 0x59605f).box(0, H / 2 - 0.25, 0, st.fence === 'panels' ? 0.24 : 0.1, H + 0.5, st.fence === 'panels' ? 0.24 : 0.1);
        if (k === n) break;
        // Here and there a field leans or is gone (what the car hits stays: the posts and a rail show it).
        const q = r();
        const gone = q > 0.93 + st.care * 0.07 && st.fence !== 'brick';
        const m = step / 2;
        const tone = 0.88 + r() * 0.2;
        if (gone) {
          p.sk.set(ST.STEEL, 0x7a5a48);
          for (const y of [0.7, 1.5]) p.sk.beam([0, y, 0], [0, y - 0.1, step], 0.08);
        } else if (st.fence === 'brick') {
          p.sk.set(ST.BRICK, shade(brick, tone)).box(0, H / 2 - 0.45, m, 0.3, H + 0.1, step);
          p.sk.set(ST.CONC, env.snow ? 0xf2f6fa : 0xb8b0a0).box(0, H - 0.34, m, 0.42, 0.12, step, 0);
        } else if (st.fence === 'panels') {
          for (let c = 0; c < 4; c++) p.sk.set(ST.CONC, shade(wall, tone * (0.94 + (c % 2) * 0.08))).box(0, 0.05 + c * 0.59 - 0.05, m, 0.1 + (c % 2) * 0.03, 0.57, step);
        } else if (st.fence === 'sheet') {
          p.sk.set(ST.SHEET, shade(sheet, tone)).box(0, H / 2 - 0.05, m, 0.06, H, step);
          p.sk.set(ST.STEEL, 0x59605f).beam([0, H + 0.02, 0], [0, H + 0.02, step], 0.08);
        } else {
          // Mesh: wires close by, a few bars from afar.
          p.sk.set(ST.STEEL, 0x7e8684);
          for (const y of [0.15, 1.2, H]) p.sk.beam([0, y, 0], [0, y, step], 0.05);
          p.fine.light = null;
          p.fine.at(x, y, z, rot).set(ST.STEEL, 0x868e8c);
          for (let c = 1; c < 8; c++) p.fine.beam([0, 0.1, (step * c) / 8], [0, H, (step * c) / 8], 0.025);
          for (const y of [0.5, 0.85, 1.55, 1.95]) p.fine.beam([0, y, 0], [0, y, step], 0.025);
        }
      }
      for (const p of this.patches.values()) p.sk.at(), p.fine.at();
    }
  }

  private gates(): void {
    const { s, stage, env } = this;
    const st = s.style!;
    const W = stage.walls!;
    for (const [q, g0] of gatesOf(s).entries()) {
      const i = s.a + g0;
      const [l, r] = [W.left[i], W.right[i]];
      if (l > OPEN * 0.5) continue;
      const w = l + r;
      const mid = stage.sideOf(i, 1, (r - l) / 2);
      const p = this.patch(mid.x, mid.z);
      const { sk, dec } = p;
      sk.light = dec.light = null;
      // Its front looks out at whoever comes from outside.
      const rot = s.heads[i - s.a] + (q ? 0 : Math.PI);
      for (const k of [sk, dec]) k.at(mid.x, stage.ys[i], mid.z, rot);
      const brick = st.fence === 'brick' || st.fence === 'panels';
      for (const sd of [-1, 1]) {
        const x = sd * (w / 2 + 0.75);
        sk.set(brick ? ST.BRICK : ST.STEEL, brick ? 0xa05c48 : st.steel);
        if (brick) {
          sk.box(x, 1.9, 0, 1.1, 4.4, 1.1);
          sk.set(ST.CONC, env.snow ? 0xf2f6fa : 0xc0b8a6).box(x, 4.2, 0, 1.36, 0.24, 1.36, 0);
          sk.set(ST.STEEL, st.steel).box(x, 5.2, 0, 0.34, 2, 0.34);
        } else lattice(sk, x, 0, 0.8, 0.8, GATE_H + 0.9);
        // The leaves stand open, folded back along the way in.
        sk.set(ST.STEEL, st.paint);
        const z0 = -0.6;
        const x1 = sd * (w / 2 + 0.35);
        for (const y of [0.35, 1.2, 2.2]) sk.beam([x1, y, z0], [x1, y, z0 - 3.8], 0.09);
        for (let k = 0; k <= 7; k++) sk.beam([x1, 0.3, z0 - (3.8 * k) / 7], [x1, 2.25, z0 - (3.8 * k) / 7], 0.06);
      }
      // A girder over the road with the works' name, readable coming in.
      const y = GATE_H + 0.45;
      sk.set(ST.STEEL, st.steel);
      for (const z of [-0.35, 0.35]) for (const o of [-0.42, 0.95]) sk.beam([-w / 2 - 0.9, y + o, z], [w / 2 + 0.9, y + o, z], 0.13);
      const n = Math.max(4, Math.round(w / 1.4));
      for (let k = 0; k < n; k++) for (const z of [-0.35, 0.35]) sk.beam([-w / 2 - 0.9 + ((w + 1.8) * k) / n, y + (k % 2 ? 0.95 : -0.42), z], [-w / 2 - 0.9 + ((w + 1.8) * (k + 1)) / n, y + (k % 2 ? -0.42 : 0.95), z], 0.07);
      const bw = Math.min(w + 1, 10);
      const bh = bw / 8;
      sk.set(ST.PANEL, 0xe6e0cc).box(0, y + 0.3, 0.46, bw + 0.3, bh + 0.24, 0.08, 0);
      if (env.night) dec.light = () => [0.95, 0.85, 0.66];
      dec.set(0, 0x5a2a24).picture([-bw / 2, y + 0.3 - bh / 2, 0.53], [bw, 0, 0], [0, bh, 0], [0, 0, 1], letterRect(st.name));
      dec.light = null;
      // A lamp at either end lights board and way.
      for (const sd of [-1, 1]) {
        sk.set(ST.STEEL, 0x3a4044).beam([sd * bw * 0.34, y + 1, 0.4], [sd * bw * 0.34, y + 1.3, 1.2], 0.06);
        sk.glow = env.night ? [2.9, 2.2, 1.25] : env.dull ? [1.7, 1.45, 1.1] : null;
        sk.set(ST.PANEL, 0xffe8b8).box(sd * bw * 0.34, y + 1.28, 1.25, 0.5, 0.16, 0.3, 0);
        sk.glow = null;
      }
      sk.at();
      dec.at();
      this.pool(mid.x, stage.ys[i] + 0.07, mid.z, 10, 1);
    }
  }

  private pool(x: number, y: number, z: number, r: number, k: number): void {
    if (this.env.night || this.env.dull) passLamp(x, y + 3 + r * 0.35, z, 0xffb45a, (this.env.night ? 0.8 : 0.15) * Math.min(1, k), 6 + r);
    // (Laid on in layers: each multiplies the dark ground.)
    if (this.env.night) this.lamps.push({ x, y, z, r, c: [0.95 * k, 0.68 * k, 0.34 * k] });
    else if (this.env.dull) this.lamps.push({ x, y, z, r: r * 0.8, c: [0.1 * k, 0.075 * k, 0.045 * k] });
  }

  // ------------------------------------------------------------ plant and goods
  private prop(p: SiteProp, smoke: SmokeSource[]): void {
    const { env, s } = this;
    const { sk, dec } = this.patch(p.x, p.z);
    const st = s.style!;
    const r = stream(p.seed, 0x91);
    this.at = p.y + 0.5;
    const inside = this.lit(p.x, p.z, sk, dec);
    sk.at(p.x, p.y, p.z, p.rot);
    dec.at(p.x, p.y, p.z, p.rot);
    if (p.kind === 'stack') {
      const brick = s.seed % 3 !== 0;
      chimney(sk, 0, 0, 0, p.h, p.w / 2 - 0.25, { kind: brick ? 'brick' : 'concrete', hex: brick ? pick([0x9a5442, 0xa8664a, 0x8a4438], (s.seed % 7) / 7) : 0xa8a69e, base: p.w, rings: !brick });
      smoke.push({ x: p.x, y: p.y + p.h + 0.4, z: p.z, r: p.w * 0.27, kind: 'smoke' });
    } else if (p.kind === 'heap') heap(sk, p.w, p.h, p.d, r, ST.RUBBLE, pick([0x6a605a, 0x7a6658, 0x5e5a5c], r()));
    else if (p.kind === 'slabs') {
      // As many stacks as fit, alongside.
      const long = p.d > p.w;
      const [L, B] = long ? [p.d, p.w] : [p.w, p.d];
      const [nx, nz] = [Math.max(1, Math.round(L / 7)), Math.max(1, Math.round(B / 2.7))];
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const [u, v] = [((i + 0.5) / nx - 0.5) * L, ((j + 0.5) / nz - 0.5) * B];
          const q = toWorldAt(p, long ? v : u, long ? u : v);
          sk.at(q.x, p.y, q.z, p.rot + (long ? Math.PI / 2 : 0));
          slabStack(sk, L / nx - 0.4, p.h * (0.82 + r() * 0.18), B / nz - 0.3, r, r() < 0.25);
        }
    } else if (p.kind === 'tank') gasHolder(sk, 0, 0, 0, p.w / 2 / 1.09, p.h + 3, pick([0x6f8a88, 0x8a7a68, 0x7a8894], r()), 0.62);
    else if (p.kind === 'furnace' && !inside) {
      const k = Math.min((p.w - 1) / 54, (p.d - 1) / 35.5);
      sk.set(ST.CONC, 0x98948a).box(0, 0.15, 0, p.w, 1.3, p.d);
      const c = toWorldAt(p, 1.5 * k, -4 * k);
      sk.at(c.x, p.y + 0.8, c.z, p.rot);
      blastFurnace(sk, 46 * k, env.night);
      smoke.push({ x: c.x, y: p.y + 0.8 + 46 * k, z: c.z, r: 1.5 * k, kind: 'smoke' });
      const v = toWorldAt({ ...c, rot: p.rot }, -24 * k, 18 * k);
      smoke.push({ x: v.x, y: p.y + 1 + 46 * k, z: v.z, r: 1.4 * k, kind: 'steam' });
    } else if (p.kind === 'furnace') this.melter(sk, p);
    else if (p.kind === 'column') {
      const old = sk.cut;
      sk.cut = 3;
      sk.set(ST.STEEL, st.steel).box(0, p.h / 2, 0, p.w * 0.3, p.h, p.d, 12);
      for (const o of [-1, 1]) sk.box(0, p.h / 2, o * (p.d / 2 - 0.04), p.w, p.h, 0.08, 12);
      sk.set(ST.CONC, 0x8a8880).box(0, 0.16, 0, p.w + 0.4, 0.32, p.d + 0.4);
      sk.set(ST.STEEL, 0xe0b428).box(0, 1.0, 0, p.w + 0.03, 0.9, p.d + 0.03, 12);
      sk.cut = old;
    } else if (p.kind === 'pipe') {
      // Pipes on a lattice bridge from wall to wall.
      const [a, b] = [-p.w / 2, p.w / 2];
      sk.set(ST.STEEL, st.paint);
      for (const z of [-0.85, 0.85]) {
        for (const y of [-0.1, 1.5]) sk.beam([a, y, z], [b, y, z], 0.13);
        const n = Math.max(2, Math.round(p.w / 1.7));
        for (let k = 0; k < n; k++) sk.beam([a + (p.w * k) / n, k % 2 ? -0.1 : 1.5, z], [a + (p.w * (k + 1)) / n, k % 2 ? 1.5 : -0.1, z], 0.07);
      }
      for (const [z, R, c] of [[-0.42, 0.32, 0xb8bec0], [0.34, 0.4, 0xa86a4a], [0, 0.14, 0x6a7a84]] as const) {
        sk.set(ST.SEAM, c).tube([a, R < 0.2 ? 1.2 : 0.02 + R, z], [b, R < 0.2 ? 1.2 : 0.02 + R, z], R, R, 9);
        sk.set(ST.STEEL, 0x55595c);
        for (let x = a + 2; x < b; x += 4) sk.tube([x, R < 0.2 ? 1.2 : 0.02 + R, z], [x + 0.14, R < 0.2 ? 1.2 : 0.02 + R, z], R + 0.05, R + 0.05, 9);
      }
      if (r() < 0.8) {
        const q = toWorldAt(p, p.w * (r() - 0.5) * 0.6, 0.4);
        smoke.push({ x: q.x, y: p.y + 0.9, z: q.z, r: 0.25, kind: 'steam' });
      }
    } else if (p.kind === 'bridge') {
      const [a, b] = [p.w / 2, p.d / 2];
      sk.set(ST.CONC, 0x9c988c).box(0, p.h / 2, 0, p.w, p.h, p.d, 0);
      sk.set(ST.STEEL, st.steel);
      for (const z of [-b, b]) sk.box(0, -0.12, z * 0.98, p.w * 0.72, 0.7, 0.16, 0);
      const S0 = PIC.STRIPES;
      for (const sd of [-1, 1]) {
        // Stripes on the edge a driver sees coming, a railing on top.
        for (let x = -6; x < 6; x += 3) dec.set(0, 0xffffff).poly([[x, -0.42, sd * (b + 0.1)], [x + 3, -0.42, sd * (b + 0.1)], [x + 3, 0.12, sd * (b + 0.1)], [x, 0.12, sd * (b + 0.1)]], [0, 0, sd], [[S0[0], S0[1]], [S0[2], S0[1]], [S0[2], S0[3]], [S0[0], S0[3]]]);
        this.railing(sk, [-a, p.h, sd * (b - 0.15)], [a, p.h, sd * (b - 0.15)], st.paint);
        // Earth ramps up to it.
        sk.set(ST.RUBBLE, 0x8a7e6c);
        sk.poly([[sd * a, p.h, -b], [sd * a, p.h, b], [sd * (a + 5), -p.y + this.s.y, b], [sd * (a + 5), -p.y + this.s.y, -b]], [sd * 0.2, 1, 0]);
        for (const z of [-b, b]) sk.poly([[sd * a, p.h, z], [sd * a, -0.6, z], [sd * (a + 5), -p.y + this.s.y, z]], [0, 0, z]);
      }
    } else {
      sk.set(ST.SHEET, 0x8a9094).box(0, p.h / 2, 0, p.w, p.h, p.d);
    }
    sk.at();
    dec.at();
    sk.light = dec.light = null;
  }

  /** The melting furnace the road bends round: a drum on trunnions in a steel frame, glowing at its seams. */
  private melter(sk: Skin, p: SiteProp): void {
    const [w, h, d] = [p.w, p.h, p.d];
    const hot: V = [3.4, 1.75, 0.55];
    sk.set(ST.CONC, 0x8a867c).box(0, 0.45, 0, w, 0.9, d);
    sk.set(ST.STEEL, 0xe0b428).box(0, 0.75, 0, w + 0.04, 0.22, d + 0.04, 12);
    const R = Math.min(w, d) * 0.46;
    sk.set(ST.SEAM, 0x7a4a38);
    sk.turned(0, 0, [[R * 0.72, 0.9], [R, 1.9], [R, h * 0.56], [R * 0.94, h * 0.6]], 18);
    sk.set(ST.STEEL, 0x4a4442);
    for (const y of [2.1, h * 0.42]) sk.turned(0, 0, [[R + 0.03, y], [R + 0.1, y + 0.1], [R + 0.03, y + 0.26]], 18);
    // The gap under its lid, and the mouth at both ends.
    sk.glow = hot;
    sk.set(ST.RUBBLE, 0xffc070).turned(0, 0, [[R * 0.9, h * 0.58], [R * 0.9, h * 0.64]], 18);
    for (const sd of [-1, 1]) {
      sk.poly([[-0.75, 1.9, sd * (R + 0.14)], [0.75, 1.9, sd * (R + 0.14)], [0.6, 3.2, sd * (R + 0.14)], [-0.6, 3.2, sd * (R + 0.14)]], [0, 0, sd]);
      // A runner of iron out to its end.
      sk.box(0, 0.98, sd * (d / 2 - 0.7), 0.5, 0.12, 1.3, 0);
    }
    sk.glow = null;
    sk.set(ST.STEEL, 0x3e3a38);
    for (const sd of [-1, 1]) {
      sk.box(0, 3.35, sd * (R + 0.16), 1.9, 0.26, 0.4, 0);
      for (const x of [-0.85, 0.85]) sk.box(x, 2.5, sd * (R + 0.16), 0.2, 1.6, 0.36, 0);
      for (const x of [-0.4, 0.4]) sk.box(x, 1, sd * (d / 2 - 0.7), 0.18, 0.34, 1.4);
    }
    sk.set(ST.SEAM, 0x6a5a52).turned(0, 0, [[R * 1.02, h * 0.63], [R * 1.02, h * 0.68], [R * 0.5, h * 0.78], [R * 0.34, h * 0.79]], 18);
    // Three electrodes through the lid.
    for (let k = 0; k < 3; k++) {
      const a = k * 2.094 + 0.5;
      const [x, z] = [Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3];
      sk.set(ST.STEEL, 0x2c2a2a).tube([x, h * 0.74, z], [x, h, z], 0.2, 0.2, 8, 1);
      sk.set(ST.STEEL, 0x8a6a3a).tube([x, h * 0.88, z], [x, h * 0.91, z], 0.3, 0.3, 8, 3);
    }
    sk.set(ST.STEEL, this.s.style!.paint);
    for (const x of [-1, 1]) for (const z of [-1, 1]) sk.beam([x * (w / 2 - 0.14), 0.9, z * (d / 2 - 0.2)], [x * (w / 2 - 0.14), h * 0.9, z * (d / 2 - 1.4)], 0.2);
    for (const x of [-1, 1]) sk.beam([x * (w / 2 - 0.14), h * 0.9, -d / 2 + 1.4], [x * (w / 2 - 0.14), h * 0.9, d / 2 - 1.4], 0.22);
  }

  private good(g: SiteGood): void {
    const { env } = this;
    const p = this.patch(g.x, g.z);
    if (g.k === 'hut') {
      const b: SiteBuilding = { id: 90, x: g.x, z: g.z, y: g.y, rot: g.rot, w: g.w, d: g.d, h: g.h, look: pick(['brick', 'concrete', 'steel'] as const, (g.seed % 97) / 97), roof: g.seed % 2 ? 'gable' : 'flat', storeys: 1, care: 0.6, working: true, doors: [{ side: 0, at: (g.seed % 3) - 1, w: 2.4, h: 2.6, y: 0, road: false }], decks: [], lane: null, plain: true, seed: g.seed };
      for (const k of [p.sk, p.dec]) k.base(b.x, b.y, b.z, b.rot);
      drawSite(b, env, 0, p.sk, p.dec, null);
      for (const k of [p.sk, p.dec]) k.base();
      return;
    }
    const f: Draw | undefined = GOODS[g.k];
    if (!f) return;
    // What stands low is only drawn from near.
    const low = g.h < 2.8 && g.k !== 'wagon' && !FAR_GOODS.has(g.k);
    const [sk, dec] = g.k === 'track' ? [p.flat, p.dec] : low ? [p.fine, p.fdec] : [p.sk, p.dec];
    this.at = g.y + 0.5;
    this.lit(g.x, g.z, sk, dec);
    const i = g;
    sk.at(i.x, i.y, i.z, i.rot);
    dec.at(i.x, i.y, i.z, i.rot);
    f({ p: null as never, sk, dec, env, light: sk.light, smoke: [] }, i, stream(g.seed, 0x4d11));
    sk.light = dec.light = null;
    sk.at();
    dec.at();
    // (Floodlights of cranes and check-ins.)
    for (const [u, v, size, k] of floodOf(g)) {
      const q = toWorldAt(g, u, v);
      this.pool(q.x, g.y + 0.075, q.z, size, (this.env.wet ? 1.9 : 0.8) * k);
    }
    if (g.k === 'mast') {
      const q = toWorldAt(g, 0, 3.4);
      // (Wet ground swallows light, pale dry concrete throws it back.)
      this.pool(q.x, g.y + 0.075, q.z, 16, this.env.wet ? 1.9 : 0.8);
    }
    if (g.k === 'ladlecar') this.pool(g.x, g.y + 0.06, g.z, 7, 0.8);
  }

  // ------------------------------------------------------------ edges of the way
  /** Posts, two bars and a toe board between two points in the skin's frame. */
  private railing(sk: Skin, a: V, b: V, hex: number): void {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.max(1, Math.round(L / 2));
    const at = (i: number, h: number): V => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n + h, a[2] + ((b[2] - a[2]) * i) / n];
    sk.set(ST.STEEL, hex);
    for (let i = 0; i <= n; i++) sk.beam(at(i, 0), at(i, 1.1), 0.08);
    for (const h of [1.08, 0.58]) sk.beam(at(0, h), at(n, h), 0.07);
  }
}
