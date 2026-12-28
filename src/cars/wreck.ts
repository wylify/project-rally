// Shows a Damage state on a car model: crumpled and scuffed panels, loose and
// missing parts, cracked or smashed glass and dead lamps. Pieces that come off
// are handed back so the game can throw them down the road.

import * as THREE from 'three';
import { smoothNormals } from './geom';
import { INNER } from './model';
import type { CarModel, PartName } from './model';
import type { Breakable, Damage, Dent, PartState } from '../damage';

/** Something that just came off the car, posed in car-local space. */
export interface Loose {
  /** The part itself (to be thrown as debris), or null for broken glass. */
  mesh: THREE.Mesh | null;
  /** Where it happened, car local. */
  at: THREE.Vector3;
  glass: boolean;
}

interface Base {
  pos: Float32Array;
  col: Float32Array;
  pivot: THREE.Vector3;
  material: THREE.Material;
}

/** Meshes that bend. The crew and cage stay put. */
const SOFT: PartName[] = ['shell', 'bonnet', 'bumperF', 'bumperR', 'innerF', 'innerR', 'innerB', 'fitF', 'fitR', 'wing', 'trim', 'under', 'lensF', 'lensR', 'flaps', 'windscreen', 'rearGlass', 'glassL', 'glassR', 'mirrorL', 'mirrorR', 'headL', 'headR', 'popL', 'popR', 'tailL', 'tailR'];
const BREAKABLE: Breakable[] = ['bumperF', 'bumperR', 'bonnet', 'wing', 'mirrorL', 'mirrorR', 'flaps', 'windscreen', 'rearGlass', 'glassL', 'glassR'];
/** Panels that lamps, grilles and plates are laid on. */
const PAINT: PartName[] = ['shell', 'bonnet', 'bumperF', 'bumperR', 'mirrorL', 'mirrorR'];
/** What is laid on them, and so moves with the paint under it, not on its own. */
const LAID: PartName[] = ['lensF', 'lensR', 'headL', 'headR', 'tailL', 'tailR', 'fitF', 'fitR'];
/** Further than this from any paint, a vertex crumples by itself. */
const NEAR = 0.15;
/** Side of the cubes the paint is sorted into for that search. */
const CELL = 0.16;

/** The points that move a vertex, and their shares: x, y, z, share per point. */
type Anchor = number[];
const GLASS = new Set<Breakable>(['windscreen', 'rearGlass', 'glassL', 'glassR']);

let cracks: THREE.Texture | null = null;
/** Smoked glass with a web of white fractures. */
function crackTexture(): THREE.Texture {
  if (cracks) return cracks;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3a4854';
  ctx.fillRect(0, 0, 128, 128);
  let n = 1234;
  const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
  ctx.strokeStyle = 'rgba(225,238,248,0.9)';
  for (const [cx, cy] of [[38, 46], [98, 96]]) {
    const rays: [number, number][] = [];
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + rnd() * 0.4;
      rays.push([Math.cos(a), Math.sin(a)]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * 25 + rnd() * 8 - 4, cy + Math.sin(a) * 25 + rnd() * 8 - 4);
      ctx.lineTo(cx + Math.cos(a) * 70, cy + Math.sin(a) * 70);
      ctx.stroke();
    }
    ctx.lineWidth = 0.8;
    for (const r of [9, 19, 33]) {
      ctx.beginPath();
      rays.forEach(([x, y], i) => {
        const k = r * (0.8 + rnd() * 0.4);
        if (i) ctx.lineTo(cx + x * k, cy + y * k);
        else ctx.moveTo(cx + x * k, cy + y * k);
      });
      ctx.closePath();
      ctx.stroke();
    }
  }
  cracks = new THREE.CanvasTexture(c);
  cracks.colorSpace = THREE.NoColorSpace;
  cracks.wrapS = cracks.wrapT = THREE.RepeatWrapping;
  return cracks;
}

/** Repeatable noise from a position, so shared vertices crumple together. */
const noise = (x: number, y: number, z: number) => {
  const s = Math.sin(x * 91.7 + y * 47.3 + z * 63.1) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};

export class Wreck {
  private base = new Map<PartName, Base>();
  private state = new Map<Breakable, PartState>();
  private cracked: THREE.ShaderMaterial | null = null;
  private dentKey = '';
  private lampKey = '';
  private shake = 0;
  private anchors: Map<PartName, Anchor[]> | null = null;
  private car: CarModel;

  constructor(car: CarModel) {
    this.car = car;
    for (const name of SOFT) {
      const mesh = car.parts[name];
      if (!mesh) continue;
      const g = mesh.geometry;
      this.base.set(name, {
        pos: Float32Array.from(g.getAttribute('position').array),
        col: Float32Array.from(g.getAttribute('color').array),
        pivot: mesh.position.clone(),
        material: mesh.material as THREE.Material,
      });
    }
  }

  /** Brings the model in line with `d`. Returns whatever broke off just now. */
  apply(d: Damage): Loose[] {
    const loose: Loose[] = [];

    const dentKey = d.dents.map((q) => `${q.x.toFixed(2)}${q.z.toFixed(2)}${q.depth.toFixed(3)}`).join();
    const lampKey = `${+d.headL}${+d.headR}${+d.tailL}${+d.tailR}`;
    if (dentKey !== this.dentKey || lampKey !== this.lampKey) {
      this.dentKey = dentKey;
      this.lampKey = lampKey;
      this.deform(d);
    }

    for (const p of BREAKABLE) {
      const mesh = this.car.parts[p];
      const base = this.base.get(p);
      if (!mesh || !base) continue;
      const next = d.part(p);
      const prev = this.state.get(p) ?? 0;
      if (next === prev) continue;
      this.state.set(p, next);
      // Whatever is mounted on a bumper goes where the bumper goes.
      const fit = p === 'bumperF' ? this.car.parts.fitF : p === 'bumperR' ? this.car.parts.fitR : undefined;
      if (fit) {
        fit.visible = next < 2;
        this.hang(p, fit, this.base.get(p === 'bumperF' ? 'fitF' : 'fitR')!, next);
      }
      const inner = p === 'bumperF' ? this.car.parts.innerF : p === 'bumperR' ? this.car.parts.innerR : p === 'bonnet' ? this.car.parts.innerB : undefined;
      if (inner) inner.visible = next === 2;
      const glass = GLASS.has(p);
      if (next === 2) {
        loose.push({ mesh: glass ? null : mesh, at: mesh.position.clone(), glass });
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      if (glass) mesh.material = next === 1 ? this.crackedGlass(base.material as THREE.ShaderMaterial) : base.material;
      else this.hang(p, mesh, base, next);
    }

    this.car.setLamps(!d.headL, !d.headR, !d.tailL, !d.tailR);
    return loose;
  }

  /** Rattles loose panels; call every frame with the car's speed. */
  update(dt: number, speed: number): void {
    this.shake += dt * (6 + speed * 0.7);
    const k = Math.min(1, speed / 20);
    for (const [p, s] of this.state) {
      if (s !== 1 || GLASS.has(p)) continue;
      const mesh = this.car.parts[p]!;
      this.hang(p, mesh, this.base.get(p)!, s);
      const j = Math.sin(this.shake * (p === 'bonnet' ? 2.1 : 3.3)) * k;
      if (p === 'bonnet') mesh.rotation.x -= Math.abs(j) * 0.04;
      else mesh.rotation.z += j * 0.02;
    }
  }

  repair(): void {
    // Nothing to undo on a car that was never touched.
    if (!this.state.size && !this.dentKey && (this.lampKey === '' || this.lampKey === '0000')) return;
    for (const [name, base] of this.base) {
      const mesh = this.car.parts[name]!;
      mesh.visible = true;
      mesh.material = base.material;
      mesh.position.copy(base.pivot);
      mesh.rotation.set(0, 0, 0);
      const g = mesh.geometry;
      (g.getAttribute('position').array as Float32Array).set(base.pos);
      (g.getAttribute('color').array as Float32Array).set(base.col);
      g.getAttribute('position').needsUpdate = g.getAttribute('color').needsUpdate = true;
      smoothNormals(g, 0.65);
      g.getAttribute('normal').needsUpdate = true;
      g.computeBoundingSphere();
    }
    for (const name of INNER) if (this.car.parts[name]) this.car.parts[name]!.visible = false;
    this.state.clear();
    this.dentKey = '';
    this.lampKey = '';
    this.car.setLamps(true, true, true, true);
  }

  /** Pose of a part that is hanging off: sagging on one side, or popped up. */
  private hang(p: Breakable, mesh: THREE.Mesh, base: Base, s: PartState): void {
    mesh.position.copy(base.pivot);
    mesh.rotation.set(0, 0, 0);
    if (s !== 1) return;
    if (p === 'bumperF' || p === 'bumperR') {
      mesh.rotation.z = p === 'bumperF' ? 0.09 : -0.09;
      mesh.position.y -= 0.065;
      mesh.position.z += p === 'bumperF' ? 0.035 : -0.035;
    } else if (p === 'bonnet') {
      mesh.rotation.x = -0.09;
      mesh.position.y += 0.055;
    } else if (p === 'wing') {
      mesh.rotation.z = 0.11;
      mesh.rotation.x = 0.08;
      mesh.position.y -= 0.03;
    }
  }

  private crackedGlass(src: THREE.ShaderMaterial): THREE.Material {
    if (!this.cracked) {
      this.cracked = src.clone();
      // Keep sharing the scene's light uniforms; only the picture changes.
      this.cracked.uniforms = { ...src.uniforms, uMap: { value: crackTexture() } };
    }
    return this.cracked;
  }

  /**
   * For each vertex laid on the paint, the corners of the paint triangle under
   * it: it then moves exactly as that spot of the panel does.
   */
  private bind(): Map<PartName, Anchor[]> {
    // Paint triangles filed by the cells they reach, so each vertex only looks at its neighbours.
    const grid = new Map<number, THREE.Triangle[]>();
    const cell = (v: number) => Math.floor(v / CELL);
    const key = (x: number, y: number, z: number) => ((x + 64) * 128 + y + 64) * 128 + z + 64;
    const point = (b: Base, i: number) => new THREE.Vector3().fromArray(b.pos, i).add(b.pivot);
    const box = new THREE.Box3();
    for (const name of PAINT) {
      const b = this.base.get(name);
      if (!b) continue;
      for (let i = 0; i < b.pos.length; i += 9) {
        const t = new THREE.Triangle(point(b, i), point(b, i + 3), point(b, i + 6));
        if (t.getArea() < 1e-7) continue;
        box.setFromPoints([t.a, t.b, t.c]).expandByScalar(NEAR);
        for (let x = cell(box.min.x); x <= cell(box.max.x); x++)
          for (let y = cell(box.min.y); y <= cell(box.max.y); y++)
            for (let z = cell(box.min.z); z <= cell(box.max.z); z++) {
              const k = key(x, y, z);
              const list = grid.get(k);
              if (list) list.push(t);
              else grid.set(k, [t]);
            }
      }
    }
    const out = new Map<PartName, Anchor[]>();
    // Corners shared between triangles (most of them) are matched once.
    const seen = new Map<string, Anchor>();
    const close = new THREE.Vector3();
    const share = new THREE.Vector3();
    for (const name of LAID) {
      const b = this.base.get(name);
      if (!b) continue;
      const list: Anchor[] = [];
      for (let i = 0; i < b.pos.length; i += 3) {
        const p = point(b, i);
        const id = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
        let found = seen.get(id);
        if (!found) {
          let best = NEAR * NEAR;
          found = [p.x, p.y, p.z, 1];
          for (const t of grid.get(key(cell(p.x), cell(p.y), cell(p.z))) ?? []) {
            t.closestPointToPoint(p, close);
            const d = close.distanceToSquared(p);
            if (d >= best) continue;
            best = d;
            t.getBarycoord(close, share);
            found = [t.a, t.b, t.c].flatMap((c, k) => [c.x, c.y, c.z, share.getComponent(k)]);
          }
          seen.set(id, found);
        }
        list.push(found);
      }
      out.set(name, list);
    }
    return out;
  }

  /** Rebuilds every panel from its clean shape plus all the dents so far. */
  private deform(d: Damage): void {
    const anchors = (this.anchors ??= this.bind());
    for (const [name, base] of this.base) {
      const mesh = this.car.parts[name]!;
      const g = mesh.geometry;
      const pos = g.getAttribute('position').array as Float32Array;
      const col = g.getAttribute('color').array as Float32Array;
      pos.set(base.pos);
      col.set(base.col);
      for (let i = 0; i < pos.length; i += 3) {
        // Vertex in car space, before any damage.
        const x = base.pos[i] + base.pivot.x;
        const y = base.pos[i + 1] + base.pivot.y;
        const z = base.pos[i + 2] + base.pivot.z;
        const on = anchors.get(name)?.[i / 3] ?? [x, y, z, 1];
        let scuff = 0;
        for (let a = 0; a < on.length; a += 4) {
          const [mx, my, mz, s] = crumpled(d, on[a], on[a + 1], on[a + 2]);
          pos[i] += mx * on[a + 3];
          pos[i + 1] += my * on[a + 3];
          pos[i + 2] += mz * on[a + 3];
          scuff += s * on[a + 3];
        }
        if (scuff > 0) for (let k = 0; k < 3; k++) col[i + k] *= 1 - 0.55 * Math.min(1, scuff);
        // Broken lamps go dark on their side of the car.
        const dead = (name === 'lensF' && Math.abs(x) > 0.27 && y > -0.05 && (x > 0 ? d.headL : d.headR)) || (name === 'lensR' && (x > 0 ? d.tailL : d.tailR));
        if (dead) {
          const k = noise(x * 3, y * 3, 1) > 0.3 ? 0.8 : 0.22;
          col[i] *= k;
          col[i + 1] *= k;
          col[i + 2] *= k;
        }
      }
      g.getAttribute('position').needsUpdate = g.getAttribute('color').needsUpdate = true;
      smoothNormals(g, 0.65);
      g.getAttribute('normal').needsUpdate = true;
      g.computeBoundingSphere();
    }
  }
}

/** How far the dents move the paint at a point, and how much they scuff it. */
function crumpled(d: Damage, x: number, y: number, z: number): [number, number, number, number] {
  let mx = 0;
  let my = 0;
  let mz = 0;
  let scuff = 0;
  for (const q of d.dents) {
    const w = weight(q, x, y, z);
    if (w <= 0) continue;
    const crumple = 1 + noise(x, y, z) * 0.45;
    const push = q.depth * w * crumple;
    mx += q.dx * push + noise(y, z, x) * q.depth * w * 0.22;
    my += q.dy * push + noise(z, x, y) * q.depth * w * 0.22;
    mz += q.dz * push;
    scuff = Math.max(scuff, w * Math.min(1, q.depth * 4.5) * (0.55 + 0.45 * noise(z, y, x)));
  }
  const len = Math.hypot(mx, my, mz);
  const cap = len > 0.36 ? 0.36 / len : 1;
  return [mx * cap, my * cap, mz * cap, scuff];
}

/** 1 at the centre of a dent, fading smoothly to 0 at its radius. */
function weight(q: Dent, x: number, y: number, z: number): number {
  // Height counts for more, so a bumper knock leaves the roof alone.
  const t = ((x - q.x) ** 2 + ((y - q.y) * 1.4) ** 2 + (z - q.z) ** 2) / (q.radius * q.radius);
  return t >= 1 ? 0 : (1 - t) * (1 - t);
}
