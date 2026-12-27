// The works of an endless road as they are seen: each is drawn bit by bit once
// it is settled (endlessWorks.ts), long before the car comes in sight of it,
// and thrown away when the road lets go of it. Its picture is made for the
// weather of the sector it lies in; the few materials all works share follow
// the car's.

import * as THREE from 'three';
import type { EndlessTrack } from './endless';
import type { LaidWorks } from './endlessWorks';
import { groundMaterials } from './siteGround';
import { envOf, siteMaterials } from './siteKit';
import type { SiteEnv } from './siteKit';
import { addPonds } from './sitePitMesh';
import { Drawer, SiteScene } from './siteScene';
import type { LightAt } from './siteSkin';
import type { Shaft } from './sunShafts';
import { SITE_KINDS } from './sites';
import type { SitePlan } from './sites';
import { worksSample } from './siteWorksMesh';
import type { WorksMesh } from './siteWorksMesh';

interface Drawn {
  w: LaidWorks;
  scene: SiteScene;
  root: THREE.Group;
  /** What is left of setting it up, before its own building work begins. */
  steps: Generator<void, void, void> | null;
  /** All of it is there. */
  done: boolean;
}

/** Does this run ever come through a landscape with works? (Without an end: it may.) */
export function hasWorks(t: EndlessTrack): boolean {
  if (!t.works) return false;
  if (SITE_KINDS[t.base.id]) return true;
  if (!t.switching) return false;
  if (!Number.isFinite(t.finishIndex)) return true;
  for (let n = 1; n * t.legLen < t.finishIndex; n++) if (SITE_KINDS[t.legBiome(n).id]) return true;
  return false;
}

export class EndlessSites {
  private readonly drawn: Drawn[] = [];
  private readonly envs = new Map<string, SiteEnv>();
  /** The light and weather where the car is. */
  env: SiteEnv;
  /** Counts up whenever a works comes or goes. */
  version = 0;

  constructor(private readonly track: EndlessTrack, private readonly root: THREE.Object3D) {
    this.env = this.envAt(track.startIndex);
    // (Its textures and shaders are made behind the loading cover.)
    root.add(worksSample(this.env));
  }

  private envAt(i: number): SiteEnv {
    const t = this.track;
    const [k, n] = [Math.min(t.sectorOf(i), t.sectorCount - 1), t.legAt(i)];
    let e = this.envs.get(`${k}:${n}`);
    if (!e) this.envs.set(`${k}:${n}`, (e = envOf(t.dressedAt(k, n))));
    return e;
  }

  /** Once a frame, `ms` of it for building (Infinity: all that is wanted). `at`: the sample the car is at. True once nothing is left to do. */
  update(at: number, camera: { x: number; y: number; z: number }, ms: number): boolean {
    const until = performance.now() + ms;
    const live = this.track.works!;
    for (const d of [...this.drawn]) if (!live.sites.includes(d.w.s)) this.drop(d);
    for (const w of live.all) {
      if (!w.solid || this.drawn.some((d) => d.w === w)) continue;
      const root = new THREE.Group();
      const scene = new SiteScene();
      this.root.add(root);
      this.drawn.push({ w, scene, root, steps: this.setUp(w, root, scene), done: false });
      this.version++;
    }
    let left = false;
    for (const d of this.drawn) {
      // (One after the other, the nearest first.)
      while (d.steps && performance.now() < until) if (d.steps.next().done) d.steps = null;
      if (d.steps) {
        left = true;
        break;
      }
      if (!d.done) d.done = d.scene.works.every(({ mesh }) => mesh.ready(until - performance.now()));
      if (!d.done) {
        left = true;
        break;
      }
    }
    for (const d of this.drawn) if (!d.steps) d.scene.update(camera, until - performance.now());
    this.env = this.envAt(at);
    siteMaterials(this.env);
    groundMaterials(this.env);
    groundMaterials(this.env, true);
    return !left;
  }

  private *setUp(w: LaidWorks, root: THREE.Group, scene: SiteScene): Generator<void, void, void> {
    const { s } = w;
    addPonds(root, s, this.track.dressedAt(Math.min(this.track.sectorOf(s.a), this.track.sectorCount - 1), this.track.legAt(s.a)));
    yield;
    const t = this.track;
    yield* Drawer.make(root, { xs: t.xs as never, ys: t.ys as never, zs: t.zs as never, walls: t.walls, groundAt: (x, z) => t.groundAt(x, z), sideOf: (i, side, off) => ({ x: t.xs[i] - t.dzs[i] * side * off, z: t.zs[i] + t.dxs[i] * side * off }) }, s, this.envAt((s.a + s.b) >> 1), scene);
  }

  /** The finer levels of what stands near `at`, ahead of being seen. False once they are all there. */
  prepare(at: { x: number; z: number }, ms: number): boolean {
    const until = performance.now() + ms;
    for (const d of this.drawn) if (d.done) for (const { mesh } of d.scene.works) if (!mesh.prepare(at, 260, until - performance.now())) return true;
    return false;
  }

  /** All that is drawn so far, and more of it for some `ms` (for scripts that take pictures). */
  get works(): { s: SitePlan; mesh: WorksMesh }[] {
    return this.drawn.flatMap((d) => d.scene.works);
  }
  ready(at: { x: number; z: number }, ms: number): boolean {
    const until = performance.now() + ms;
    const left = !this.update(this.track.focus, { ...at, y: 0 }, ms);
    return this.prepare(at, until - performance.now()) || left;
  }

  shaftsNear(x: number, z: number, out: Shaft[]): void {
    for (const d of this.drawn) d.scene.shaftsNear(x, z, out);
  }

  lightAt(x: number, y: number, z: number): LightAt {
    for (const d of this.drawn) {
      const l = d.scene.lightAt(x, y, z);
      if (l) return l;
    }
    return null;
  }

  private drop(d: Drawn): void {
    for (const { mesh } of d.scene.works) mesh.dispose();
    d.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
    });
    d.root.removeFromParent();
    this.drawn.splice(this.drawn.indexOf(d), 1);
    this.version++;
  }

  /** Works and buildings there are, and what is still to be built. */
  stats(): string {
    return `works ${this.drawn.length}${this.drawn.some((d) => !d.done) ? '…' : ''}`;
  }

  /** The longest single pieces of building work so far (for measuring). */
  slow(): [string, number][] {
    return this.drawn.flatMap((d) => d.scene.works.flatMap(({ mesh }) => mesh.slow)).sort((a, b) => b[1] - a[1]).slice(0, 12);
  }

  dispose(): void {
    for (const d of [...this.drawn]) this.drop(d);
  }
}
