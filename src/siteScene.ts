// The industrial sites (sites.ts) as they are seen: each building with the
// factory kit (siteKit.ts), and with the same tiles everything of the road's
// own: gates and fence, barriers, retaining walls, ramps and gallery, tracks,
// the big outdoor plant, the goods of the yard (siteGoods.ts), the paving
// (sitePaving.ts), lamplight and smoke. `addSites` builds it; `update` picks
// the detail once a frame.
//
// What is not a building goes into patches of about 120 m, each with a coarse
// part that always shows and a fine one for near by. Things indoors carry the
// light worked out for the building they stand in.

import * as THREE from 'three';
import { ROAD_LIFT, onGround } from './ground';
import { ROAD_LOOK, sealed } from './features';
import { smokeFor } from './industrySky';
import type { SmokeSource } from './industryParts';
import { clamp, stream } from './noise';
import { retroMaterial } from './retro';
import { PIC, letterRect } from './siteArt';
import { GOODS, slabStack } from './siteGoods';
import type { Draw } from './siteInside';
import { heap, lattice } from './siteInside';
import { SiteMesh, addSkins, drawSite, envOf } from './siteKit';
import type { SiteEnv } from './siteKit';
import { blastFurnace, chimney, gasHolder } from './siteLandmarks';
import { addPaving, lampPools } from './sitePaving';
import { Skin, add, shade } from './siteSkin';
import type { V } from './siteSkin';
import { DECK_THICK, GATE_H, OPEN, gatesOf, toLocal, toWorldAt } from './sites';
import type { EdgeKind, SitePlan, SiteProp, SiteTrack } from './sites';
import { FENCE_H } from './siteSolids';
import { ST } from './siteTiles';
import type { SiteBuilding } from './siteTypes';
import type { SiteGood } from './siteYard';
import type { Stage } from './stage';
import * as T from './textures';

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
  near: THREE.Group;
  signs: THREE.Group;
}

/** The sites of a stage, drawn. */
export class SiteScene {
  readonly halls: SiteMesh[] = [];
  readonly patches: Patch[] = [];

  /** Builds one level of one hall that will be wanted later on; for the seconds at the start line, when nobody notices. False once all are there. */
  ready(): boolean {
    return this.halls.some((h) => h.b.lane && (h.prepare(1) || h.prepare(0))) || this.halls.some((h) => h.prepare(1));
  }

  update(camera: { x: number; y: number; z: number }): void {
    for (const h of this.halls) h.update(camera);
    for (const p of this.patches) {
      const d = Math.hypot(camera.x - p.x, camera.z - p.z) - PATCH * 0.7;
      p.near.visible = d < FINE;
      p.signs.visible = d < SIGNS;
    }
  }
}

/** Everything of the stage's sites that is not land. */
export function addSites(root: THREE.Object3D, stage: Stage): SiteScene | null {
  if (!stage.sites.length) return null;
  const env = envOf(stage.biome);
  const out = new SiteScene();
  const deck = onGround(retroMaterial({ map: T.roadTexture(stage.biome.seed + 3, 'tarmac'), texGain: 1.65, reflect: 0.05, spec: 0.1, gloss: 40 }), 2);
  const smoke: SmokeSource[] = [];
  for (const s of stage.sites) {
    const w = new Drawer(root, stage, s, env, out);
    w.all(smoke);
    const road = deckRoad(stage, s);
    if (road) root.add(new THREE.Mesh(road, deck));
  }
  smokeFor(root as THREE.Group, smoke);
  // (What is only seen from near by is built at the start line: `ready`.)
  const at = { x: stage.xs[stage.startIndex], y: 0, z: stage.zs[stage.startIndex] };
  out.update(at);
  return out;
}

/** Draws one site. */
class Drawer {
  private readonly own: SiteMesh[] = [];
  private readonly patches = new Map<number, Patch>();
  private readonly lamps: { x: number; y: number; z: number; r: number; c: [number, number, number] }[] = [];

  constructor(private readonly root: THREE.Object3D, private readonly stage: Stage, private readonly s: SitePlan, private readonly env: SiteEnv, private readonly out: SiteScene) {}

  all(smoke: SmokeSource[]): void {
    const { s, env } = this;
    for (const b of s.buildings) {
      // The furnace that stands in the great hall lights it.
      for (const p of s.props) {
        if (p.kind !== 'furnace') continue;
        const q = toLocal(b, p.x, p.z);
        if (Math.abs(q.x) < b.w / 2 && Math.abs(q.z) < b.d / 2) b.fires = [[q.x, 3, q.z + p.d / 2 + 1.5, 1.6], [q.x, 3, q.z - p.d / 2 - 1.5, 1.6], [q.x, p.h + 1.5, q.z, 1.2]];
      }
      const m = new SiteMesh(b, env);
      this.root.add(m.group);
      smoke.push(...m.smoke);
      if (b.lane) this.own.push(m);
      this.out.halls.push(m);
    }
    addPaving(this.root, this.stage, s, env, (x, z) => s.buildings.some((b) => {
      const p = toLocal(b, x, z);
      return Math.abs(p.x) < b.w / 2 + 0.5 && Math.abs(p.z) < b.d / 2 + 0.5;
    }));
    this.fence();
    this.gates();
    for (const p of s.props) this.prop(p, smoke);
    for (const t of s.tracks) this.track(t);
    for (const e of s.edges) this.edge(e.a, e.b, e.side, e.kind);
    this.decks();
    for (const g of s.goods ?? []) this.good(g);
    for (const p of this.patches.values()) {
      addSkins(this.root, env, p.sk, new Skin());
      addSkins(p.signs, env, new Skin(), p.dec);
      addSkins(p.near, env, p.fine, p.fdec);
      this.root.add(p.near, p.signs);
      this.out.patches.push(p);
    }
    const pools = lampPools(this.lamps, s.buildings);
    if (pools) this.root.add(pools);
  }

  /** The patch that holds (x, z). */
  private patch(x: number, z: number): Patch {
    const p = toLocal(this.s.claim, x, z);
    const [i, j] = [Math.floor(p.x / PATCH), Math.floor(p.z / PATCH)];
    const k = (i + 50) * 100 + j + 50;
    let q = this.patches.get(k);
    if (!q) {
      const c = toWorldAt(this.s.claim, (i + 0.5) * PATCH, (j + 0.5) * PATCH);
      this.patches.set(k, (q = { ...c, sk: new Skin(), dec: new Skin(), fine: new Skin(), fdec: new Skin(), near: new THREE.Group(), signs: new THREE.Group() }));
    }
    return q;
  }

  /** Lights `sk` for something at (x, z) in the world: by the building it stands in, or by the sun. */
  private lit(x: number, z: number, ...sk: Skin[]): boolean {
    const m = this.own.find(({ b }) => {
      const p = toLocal(b, x, z);
      return Math.abs(p.x) < b.w / 2 && Math.abs(p.z) < b.d / 2;
    });
    for (const k of sk) k.light = m ? (p, n) => m.lightAt(p, n) : null;
    return !!m;
  }

  // ------------------------------------------------------------ fence and gates
  private fence(): void {
    const { s, env } = this;
    const st = s.style!;
    const r = stream(s.seed, 0x771);
    const wall = pick([0xa9a498, 0x9c988e, 0xb0a48e], r());
    const brick = pick([0x9a5a48, 0xa8664a, 0x8a4c40], r());
    const sheet = pick([0x8a7a68, 0x7a8a8e, 0x8a5a42, 0x6f8078], r());
    for (const f of s.fence) {
      const L = Math.hypot(f.x1 - f.x0, f.z1 - f.z0);
      const n = Math.max(1, Math.round(L / 4));
      const step = L / n;
      const rot = Math.atan2(f.x1 - f.x0, f.z1 - f.z0);
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const [x, z] = [f.x0 + (f.x1 - f.x0) * t, f.z0 + (f.z1 - f.z0) * t];
        const p = this.patch(x, z);
        p.sk.light = null;
        p.sk.at(x, s.y, z, rot);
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
          p.fine.at(x, s.y, z, rot).set(ST.STEEL, 0x868e8c);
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
      for (const k of [sk, dec]) k.at(mid.x, s.y, mid.z, rot);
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
      this.pool(mid.x, s.y + 0.07, mid.z, 10, 1);
    }
  }

  private pool(x: number, y: number, z: number, r: number, k: number): void {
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
    const { s, env } = this;
    const p = this.patch(g.x, g.z);
    if (g.k === 'hut') {
      const b: SiteBuilding = { id: 90, x: g.x, z: g.z, y: s.y, rot: g.rot, w: g.w, d: g.d, h: g.h, look: pick(['brick', 'concrete', 'steel'] as const, (g.seed % 97) / 97), roof: g.seed % 2 ? 'gable' : 'flat', storeys: 1, care: 0.6, working: true, doors: [{ side: 0, at: (g.seed % 3) - 1, w: 2.4, h: 2.6, y: 0, road: false }], decks: [], lane: null, plain: true, seed: g.seed };
      for (const k of [p.sk, p.dec]) k.base(b.x, b.y, b.z, b.rot);
      drawSite(b, env, 0, p.sk, p.dec, null);
      for (const k of [p.sk, p.dec]) k.base();
      return;
    }
    const f: Draw | undefined = GOODS[g.k];
    if (!f) return;
    // What stands low is only drawn from near.
    const low = g.h + g.y < 2.8 && g.k !== 'wagon';
    const [sk, dec] = low ? [p.fine, p.fdec] : [p.sk, p.dec];
    sk.light = dec.light = null;
    const i = { ...g, y: s.y + g.y };
    sk.at(i.x, i.y, i.z, i.rot);
    dec.at(i.x, i.y, i.z, i.rot);
    f({ p: null as never, sk, dec, env, light: null, smoke: [] }, i, stream(g.seed, 0x4d11));
    sk.at();
    dec.at();
    if (g.k === 'mast') {
      const q = toWorldAt(g, 0, 3.4);
      this.pool(q.x, s.y + 0.075, q.z, 13, 1);
    }
    if (g.k === 'ladlecar') this.pool(g.x, s.y + 0.06, g.z, 7, 0.8);
  }

  // ------------------------------------------------------------ tracks
  private track(t: SiteTrack): void {
    const { s } = this;
    const len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
    const [ux, uz] = [(t.x1 - t.x0) / len, (t.z1 - t.z0) / len];
    const rot = Math.atan2(ux, uz);
    const n = Math.max(1, Math.round(len / 3));
    const G = 0.75;
    for (let k = 0; k < n; k++) {
      const [m, step] = [((k + 0.5) / n) * len, len / n];
      const [x, z] = [t.x0 + ux * m, t.z0 + uz * m];
      const { sk } = this.patch(x, z);
      this.lit(x, z, sk);
      sk.at(x, s.y + ROAD_LIFT, z, rot);
      const up: V = [0, 1, 0];
      const strip = (a: number, b: number, y: number, h = step / 2) => sk.poly([[a, y, -h], [b, y, -h], [b, y, h], [a, y, h]], up);
      // Concrete panels either side of the rails and between them, a groove by each rail.
      sk.set(ST.CONC, k % 2 ? 0x8e8a80 : 0x98948a);
      strip(-G - 0.62, -G - 0.1, 0.018, step / 2 - 0.02);
      strip(-G + 0.12, G - 0.12, 0.018, step / 2 - 0.02);
      strip(G + 0.1, G + 0.62, 0.018, step / 2 - 0.02);
      sk.set(ST.STEEL, 0x2a2826);
      for (const g of [-G, G]) strip(g - 0.13, g + 0.13, 0.012);
      sk.set(ST.STEEL, 0xb4b8ba);
      for (const g of [-G, G]) strip(g - 0.045, g + 0.045, 0.03);
      sk.at();
      sk.light = null;
    }
    for (const [m, id, e] of [[0, t.from, -1], [len, t.to, 1]] as const) {
      if (id >= 0) continue;
      const [x, z] = [t.x0 + ux * m, t.z0 + uz * m];
      const { sk } = this.patch(x, z);
      sk.at(x, s.y, z, rot);
      sk.set(ST.STEEL, 0xb0402c).box(0, 0.95, 0, 2.3, 0.4, 0.3, 0);
      for (const sd of [-G, G]) {
        sk.set(ST.STEEL, 0x3a3634).beam([sd, 0, 0], [sd, 1.1, 0], 0.18);
        sk.beam([sd, 0, e * 1.5], [sd, 1, 0], 0.16);
      }
      sk.at();
    }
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

  /** The solid edge of the way along [a, b], its face on the limit. */
  private edge(a: number, b: number, side: 1 | -1, kind: EdgeKind): void {
    const { stage, s, env } = this;
    const W = stage.walls!;
    const lim = side > 0 ? W.right : W.left;
    const st = s.style!;
    const white = env.snow ? 0xf2f6fa : 0;
    const STEP = kind === 'rail' || kind === 'guard' ? 2 : 3;
    /** A band along the edge: `prof` is [out from the limit, height] from the road up, over and down behind. */
    const at = (i: number, o: number, y: number): V => {
      const p = stage.sideOf(i, side, lim[i] + o);
      return [p.x, y, p.z];
    };
    const across = (i: number): [number, number] => {
      const p = stage.sideOf(i, side, 1);
      return [p.x - stage.xs[i], p.z - stage.zs[i]];
    };
    let run = 0;
    for (let i = a; i < b; i = Math.min(b, i + STEP)) {
      const j = Math.min(b, i + STEP);
      if (lim[i] >= OPEN * 0.5 || lim[j] >= OPEN * 0.5) continue;
      const mid = at((i + j) >> 1, 0, 0);
      const { sk, dec, fine } = this.patch(mid[0], mid[2]);
      const indoors = this.lit(mid[0], mid[2], sk, dec, fine);
      const [ox, oz] = across((i + j) >> 1);
      const [y0, y1] = [stage.ys[i], stage.ys[j]];
      const L = Math.hypot(at(j, 0, 0)[0] - at(i, 0, 0)[0], at(j, 0, 0)[2] - at(i, 0, 0)[2]);
      const block = run++;
      /** Two rows of a band: profile points with height counted from `f(i)`. */
      const band = (prof: [number, number][], tile: number, hex: number, f: (q: number) => number, sk2 = sk, size = 4) => {
        sk2.set(tile, hex);
        let v = 0;
        for (let k = 0; k + 1 < prof.length; k++) {
          const [p, q] = [prof[k], prof[k + 1]];
          const [dO, dY] = [q[0] - p[0], q[1] - p[1]];
          const l = Math.hypot(dO, dY) || 1;
          const n: V = [(-dY / l) * ox, dO / l, (-dY / l) * oz];
          sk2.poly([at(i, p[0], f(i) + p[1]), at(j, p[0], f(j) + p[1]), at(j, q[0], f(j) + q[1]), at(i, q[0], f(i) + q[1])], n, [[(block * L) / size, v], [((block + 1) * L) / size, v], [((block + 1) * L) / size, v + l / size], [(block * L) / size, v + l / size]]);
          v += l / size;
        }
      };
      const road = (q: number) => stage.ys[q];
      // How hard the way bends here, and whether this is the outside of it.
      const h = (q: number) => s.heads[clamp(q - s.a, 0, s.heads.length - 1)];
      const bend = h(((i + j) >> 1) + 5) - h(((i + j) >> 1) - 5);
      const outer = Math.abs(bend) > 0.22 && (bend > 0 ? 1 : -1) === side;
      if (kind === 'barrier') {
        // Across a track: a closed gate in place of the barrier.
        const near = s.tracks.some((t) => {
          const len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
          const [ux, uz] = [(t.x1 - t.x0) / len, (t.z1 - t.z0) / len];
          const along = (mid[0] - t.x0) * ux + (mid[2] - t.z0) * uz;
          return along > 0 && along < len && Math.abs((mid[0] - t.x0) * -uz + (mid[2] - t.z0) * ux) < 2.6;
        });
        if (near) {
          for (const [k, y] of [0.45, 0.78, 1.1].entries()) {
            for (let q = 0; q < 4; q++) {
              const [p, e] = [at(i, 0.12, y0 + y), at(j, 0.12, y1 + y)];
              const m = (t: number): V => [p[0] + (e[0] - p[0]) * t, p[1] + (e[1] - p[1]) * t, p[2] + (e[2] - p[2]) * t];
              sk.set(ST.STEEL, (q + k) % 2 ? 0xc23a2a : 0xf0ece0).beam(m(q / 4), m((q + 1) / 4), 0.1, 0.17);
            }
          }
          sk.set(ST.STEEL, 0x59605f).beam(at(i, 0.12, y0 - 0.1), at(i, 0.12, y0 + 1.25), 0.1);
          continue;
        }
        const old = shade([0xa8a498, 0x9c988c, 0xb2aa98][s.seed % 3], 0.88 + ((block * 7 + s.seed) % 5) * 0.05);
        const hex = outer ? (block % 2 ? 0xc8483a : 0xe6e2d6) : old;
        band([[0, -0.3], [0, 0.12], [0.14, 0.34], [0.22, 0.86], [0.42, 0.86], [0.5, 0.34], [0.64, 0.12], [0.64, -0.3]], ST.CONC, hex, road);
        if (white) band([[0.2, 0.87], [0.44, 0.87]], ST.CONC, white, road);
        // The joint to the next block, and its lifting slot.
        fine.set(ST.STEEL, 0x34322e);
        const [p, q] = [at(i, 0.13, y0 + 0.3), at(i, 0.21, y0 + 0.87)];
        const t: V = [((at(j, 0, 0)[0] - at(i, 0, 0)[0]) / L) * 0.04, 0, ((at(j, 0, 0)[2] - at(i, 0, 0)[2]) / L) * 0.04];
        const lift: V = [-ox * 0.012, 0, -oz * 0.012];
        fine.poly([add(add(p, t, -1), lift), add(add(p, t), lift), add(add(q, t), lift), add(add(q, t, -1), lift)], [-ox, 0.3, -oz]);
      } else if (kind === 'guard' || kind === 'rail') {
        const rail = kind === 'rail';
        const paint = rail ? st.paint : 0xb4b8b6;
        // A ribbed steel band at bumper height.
        const hex = outer && Math.floor(block / 2) % 2 ? 0xc8483a : paint;
        band([[0.06, 0.36], [0, 0.43], [0.05, 0.53], [0, 0.63], [0.06, 0.7]], ST.STEEL, hex, road);
        band([[0.09, 0.7], [0.09, 0.36]], ST.STEEL, shade(hex, 0.6), road);
        const post = (q: number, top: number) => {
          const f = stage.ys[q];
          sk.set(ST.STEEL, rail ? shade(paint, 0.85) : 0x6a7072).beam(at(q, 0.16, f - (rail ? DECK_THICK : 0.2)), at(q, 0.16, f + top), 0.11);
        };
        if (block % 2 === 0) post(i, rail ? 1.16 : 0.74);
        if (rail) {
          sk.set(ST.STEEL, paint).beam(at(i, 0.16, y0 + 1.14), at(j, 0.16, y1 + 1.14), 0.09);
          fine.set(ST.STEEL, paint).beam(at(i, 0.16, y0 + 0.92), at(j, 0.16, y1 + 0.92), 0.05);
          // The deck's edge girder.
          band([[0.02, 0.1], [0.24, 0.1], [0.24, 0.02], [0.2, -0.05], [0.2, -DECK_THICK + 0.08], [0.28, -DECK_THICK], [0.04, -DECK_THICK]], ST.STEEL, shade(st.steel, 0.9), road);
          if (white && !indoors) band([[0, 0.11], [0.26, 0.11]], ST.CONC, white, road);
        }
      } else if (kind === 'retaining') {
        // Concrete panels between piers, from the road up to the yard and a little over it, a guard rail on top.
        const top = (q: number) => Math.max(s.y, stage.ys[q]) + 0.42;
        const c = shade(0x9a968a, 0.86 + ((block * 5 + s.seed) % 4) * 0.06);
        sk.set(ST.CONC, c);
        const foot = (q: number) => stage.ys[q] - 0.4;
        const n: V = [-ox, 0, -oz];
        const u = [(block * L) / 4, ((block + 1) * L) / 4];
        sk.poly([at(i, 0, foot(i)), at(j, 0, foot(j)), at(j, 0, top(j)), at(i, 0, top(i))], n, [[u[0], foot(i) / 4], [u[1], foot(j) / 4], [u[1], top(j) / 4], [u[0], top(i) / 4]]);
        band([[-0.05, -0.02], [-0.05, 0.14], [0.52, 0.14], [0.52, -0.9]], ST.CONC, white || shade(c, 1.16), top);
        if (block % 2 === 0) {
          const g: V = [((at(j, 0, 0)[0] - at(i, 0, 0)[0]) / L) * 0.2, 0, ((at(j, 0, 0)[2] - at(i, 0, 0)[2]) / L) * 0.2];
          sk.set(ST.CONC, shade(c, 0.8)).poly([add(at(i, -0.03, foot(i)), g, -1), add(at(i, -0.03, foot(i)), g), add(at(i, -0.03, top(i)), g), add(at(i, -0.03, top(i)), g, -1)], n);
          sk.set(ST.STEEL, st.paint).beam(at(i, 0.24, top(i) + 0.1), at(i, 0.24, top(i) + 1.05), 0.09);
        }
        sk.set(ST.STEEL, st.paint);
        for (const o of [0.62, 1.03]) sk.beam(at(i, 0.24, top(i) + o), at(j, 0.24, top(j) + o), 0.08);
        if (block % 3 === 0 && top(i) - stage.ys[i] > 2) {
          // Damp and rust run down from the weep holes.
          const S = block % 2 ? PIC.SOOT : PIC.RUST;
          const H = Math.min(2.6, top(i) - stage.ys[i] - 0.4);
          dec.set(0, block % 2 ? shade(c, 0.5) : 0x7a5a44).poly([at(i, -0.045, top(i) - 0.1 - H), at(j, -0.045, top(j) - 0.1 - H), at(j, -0.045, top(j) - 0.1), at(i, -0.045, top(i) - 0.1)], n, [[S[0], S[1]], [S[2], S[1]], [S[2], S[3]], [S[0], S[3]]]);
        }
      } else {
        // The tall wall beside a gate.
        const c = st.fence === 'brick' ? ST.BRICK : ST.CONC;
        const hex = c === ST.BRICK ? 0xa05c48 : shade(0xa9a498, 0.9 + (block % 2) * 0.08);
        band([[0, -0.4], [0, 2.45], [0.32, 2.45], [0.32, -0.4]], c, hex, road, sk, c === ST.BRICK ? 4.5 : 4);
        band([[-0.06, 2.42], [-0.06, 2.6], [0.38, 2.6], [0.38, 2.42]], ST.CONC, white || 0xbcb4a2, road);
        if (block % 2 === 0) sk.set(c, shade(hex, 0.88)).beam(at(i, 0.16, y0 - 0.3), at(i, 0.16, y0 + 2.75), 0.5);
      }
      sk.light = dec.light = fine.light = null;
    }
  }

  // ------------------------------------------------------------ the raised road's structure
  private decks(): void {
    const { stage, s } = this;
    const W = stage.walls!;
    const hex = s.style!.steel;
    for (const [a, b] of s.decks) {
      const pt = (i: number, side: 1 | -1, y: number, o = 0.14): V => {
        const p = stage.sideOf(i, side, (side > 0 ? W.right[i] : W.left[i]) + o);
        return [p.x, y, p.z];
      };
      const under = (i: number) => stage.ys[i] - DECK_THICK;
      const free = (x: number, z: number): boolean => {
        for (let k = s.a; k <= s.b; k++) {
          if (k > a - 4 && k < b + 4) continue;
          if (Math.hypot(stage.xs[k] - x, stage.zs[k] - z) < Math.max(W.left[k] < OPEN * 0.5 ? W.left[k] : 6, W.right[k] < OPEN * 0.5 ? W.right[k] : 6) + 0.6) return false;
        }
        // (Nor on a track.)
        return !s.tracks.some((t) => {
          const len = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
          const [ux, uz] = [(t.x1 - t.x0) / len, (t.z1 - t.z0) / len];
          const along = (x - t.x0) * ux + (z - t.z0) * uz;
          return along > -1 && along < len + 1 && Math.abs((x - t.x0) * -uz + (z - t.z0) * ux) < 2;
        });
      };
      for (let i = a; i < b; i = Math.min(b, i + 3)) {
        const j = Math.min(b, i + 3);
        const { sk, fine } = this.patch(stage.xs[i], stage.zs[i]);
        this.lit(stage.xs[(i + j) >> 1], stage.zs[(i + j) >> 1], sk, fine);
        const low = under(i) - s.y;
        if (low < 0.7) {
          // Where a ramp is low it is solid: plates down to the ground.
          sk.set(ST.CONC, 0x948f84);
          for (const side of [-1, 1] as const) {
            const [p, q] = [pt(i, side, 0, 0.1), pt(j, side, 0, 0.1)];
            const n = pt(i, side, 0, 1.1);
            sk.poly([[p[0], s.y - 0.3, p[2]], [q[0], s.y - 0.3, q[2]], [q[0], stage.ys[j] - 0.02, q[2]], [p[0], stage.ys[i] - 0.02, p[2]]], [n[0] - p[0], 0, n[2] - p[2]]);
          }
        }
        if (low < 0.2) continue;
        sk.set(ST.STEEL, shade(hex, 0.8));
        sk.poly([pt(i, 1, under(i)), pt(i, -1, under(i)), pt(j, -1, under(j)), pt(j, 1, under(j))], [0, -1, 0]);
        // Cross beams under the plate.
        if (low > 1.6) fine.set(ST.STEEL, shade(hex, 0.95)).beam(pt(i, 1, under(i) - 0.13, 0), pt(i, -1, under(i) - 0.13, 0), 0.16, 0.26);
        sk.light = fine.light = null;
      }
      for (let i = a + 6; i < b - 4; i += 9) {
        const h = under(i) - s.y;
        if (h < 0.5) continue;
        const { sk } = this.patch(stage.xs[i], stage.zs[i]);
        const feet: V[] = [];
        for (const side of [-1, 1] as const) {
          const p = pt(i, side, 0);
          if (!free(p[0], p[2])) continue;
          feet.push(p);
          this.lit(p[0], p[2], sk);
          sk.at(p[0], s.y, p[2], Math.atan2(stage.dxs[i], stage.dzs[i]));
          sk.set(ST.STEEL, hex).box(0, h / 2, 0, 0.12, h, 0.34, 12);
          for (const o of [-1, 1]) sk.box(0, h / 2, o * 0.17, 0.34, h, 0.05, 12);
          sk.set(ST.CONC, 0x8e8a80).box(0, 0.14, 0, 0.8, 0.34, 0.8);
          if (h > 2) sk.set(ST.STEEL, 0xe0b428).box(0, 0.95, 0, 0.37, 0.8, 0.41, 12);
          sk.at();
        }
        // Braced across, high enough to see through.
        if (feet.length === 2 && h > 2.4) {
          const [p, q] = feet;
          sk.set(ST.STEEL, shade(hex, 1.1));
          sk.beam([p[0], s.y + 0.5, p[2]], [q[0], s.y + h - 0.2, q[2]], 0.08);
          sk.beam([q[0], s.y + 0.5, q[2]], [p[0], s.y + h - 0.2, p[2]], 0.08);
        }
        sk.light = null;
      }
    }
  }
}

/** The road up on the decks: the ground's own ribbon leaves it out (stageMesh.ts). */
function deckRoad(stage: Stage, s: SitePlan): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  const W = stage.walls!;
  for (const [a, b] of s.decks) {
    // (A metre over either end: the ribbon on the ground is laid in longer steps.)
    const first = pos.length / 3;
    const from = Math.max(s.a, a - 1);
    for (let i = from; i <= Math.min(s.b, b + 1); i++) {
      const kind = stage.roadKindAt(i) ?? 'concrete';
      c.setHex(ROAD_LOOK[sealed(kind) ? kind : 'concrete'].color);
      const g = (stage.ys[Math.min(b, i + 1)] - stage.ys[Math.max(a, i - 1)]) / 2;
      const l = Math.hypot(1, g);
      for (const o of [-W.left[i], -stage.hw[i], stage.hw[i], W.right[i]]) {
        const p = stage.sideOf(i, 1, o);
        pos.push(p.x, stage.ys[i] + ROAD_LIFT, p.z);
        nor.push((-stage.dxs[i] * g) / l, 1 / l, (-stage.dzs[i] * g) / l);
        const k = Math.abs(o) > stage.hw[i] + 0.01 ? 0.7 : 1;
        col.push(c.r * k, c.g * k, c.b * k);
        uv.push(0.5 + o / 9, i / 18);
      }
      if (i === from) continue;
      const n = first + (i - from) * 4;
      // (Offsets run toward the driver's right.)
      for (let q = 0; q < 3; q++) idx.push(n - 4 + q, n - 3 + q, n + q, n - 3 + q, n + 1 + q, n + q);
    }
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
