// The trail car: a Baja Bug, a rounded beetle on long-travel suspension with
// its engine bare at the back. Same public surface as CarModel (cars/model.ts),
// so the game can use either. (The class keeps the name BuggyModel.)
//
// The panels are named like a rally car's, so damage.ts and wreck.ts work on
// them unchanged:
//   shell    shell, nose, rear fenders, boards       wing       roof light bar
//   bonnet   nose lid                                bumperR    cage round the engine
//   bumperF  bull bar and skid plate                 mirrorL/R  front fenders, headlamps
//   trim     numbers, roof rack, snorkel, mirrors      under      floor, engine, stingers
//   interior seats and crew                          lensR      tail lamps
//   glassL/R smoked side windows
// The windscreen and rear window crack and smash too: see buggyGlass.ts.
//
// All paint comes from one small palette texture (liveries.ts): one material
// for the shell and the wheels, and `setColors` repaints without rebuilding.
// Mud, dust and wear lie over it from a second, livery-free atlas
// (buggyGrime.ts), the way the rally cars wear theirs.
//
// The suspension is drawn as two instanced meshes (every tube, every spring),
// re-posed from the wheel positions each frame: 2 draw calls for all four
// corners, and the arms, coilovers and drive shafts follow any amount of travel.

import * as THREE from 'three';
import { Mesher, tint, v } from '../cars/geom';
import type { V } from '../cars/geom';
import type { PartName } from '../cars/model';
import { CarShadow } from '../cars/shadow';
import type { ShadowGround } from '../cars/shadow';
import { WHEEL_R } from '../cars/shape';
import { glassTexture } from '../cars/paint';
import { retroMaterial } from '../retro';

/** Self-light on the shell at night, so the bug reads from behind (0 by day). */
const NIGHT_LIFT = 0.5;
import { halfTextures } from '../textures';
import type { WheelState } from '../vehicle';
import { BuggyGlass } from './buggyGlass';
import { addBodyGrime, addWheelGrime } from './buggyGrime';
import { BAR, BUGGY_LAYOUT, HEAD, PaintMesher, STINGER, TAIL, buggyWheel, buildBuggyBody, inked } from './buggyParts';
import type { NumberTiles } from './buggyParts';
import { DEFAULT_BUGGY_COLORS, FINISH, Slot, palette, paletteTexture, slotU } from './liveries';
import { liveryAtlas } from './liveryArt';
import type { BuggyColors, VehicleModel } from './types';

export { BUGGY_LAYOUT };
export { BUGGY_LIVERIES, DEFAULT_BUGGY_COLORS, buggyLivery } from './liveries';
export type { BuggyLivery } from './liveries';

/** Points on the chassis the suspension hangs from, for the left (+x) side. */
const PIVOT = {
  lowerF: v(0.31, -0.25, 1.18),
  lowerR: v(0.29, -0.23, 1.68),
  upperF: v(0.35, 0.02, 1.22),
  upperR: v(0.31, 0.01, 1.6),
  shockFront: v(0.5, 0.22, 1.36),
  tie: v(0.2, -0.05, 1.66),
  frontDiff: v(0.12, -0.2, 1.42),
  trail: v(0.66, -0.22, -0.42),
  panhard: v(0.12, -0.2, -1.5),
  shockRear: v(0.62, 0.24, -1.14),
  rearDiff: v(0.16, -0.13, -1.44),
};

/**
 * How far a wheel may rise above its standing place before the drawn body
 * gives way. The springs have far more bump than the fenders have room for, so
 * past this the body is drawn that much higher: on a landing it stops short of
 * the tyres, which stay on the ground and never pass through a fender.
 */
const BUMP_ROOM = 0.07;

/** Tubes per corner (see `linkCorner`). */
const TUBES = 12;
const Z = new THREE.Vector3(0, 0, 1);

/** A coil spring running along z from 0 to 1, stretched to length by its instance. */
function springGeometry(low: boolean): THREE.BufferGeometry {
  const m = new Mesher([0, 0]);
  const turns = low ? 4 : 6;
  const per = low ? 5 : 8;
  const n = turns * per;
  const at = (i: number): V => {
    const a = (i / per) * Math.PI * 2;
    return v(Math.cos(a) * 0.062, Math.sin(a) * 0.062, i / n);
  };
  for (let i = 0; i < n; i++) m.tube(at(i), at(i + 1), 0.014, 0xffffff, 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
  g.computeVertexNormals();
  return g;
}

export class BuggyModel implements VehicleModel {
  /** The racing number a new bug wears (the game hands it the player's choice, bugPaint.ts). */
  static firstNumber = (): number => 27;
  /** The livery it wears. Change it with `setColors`. */
  colors: BuggyColors;
  /** Its racing number, 0-99, on the doors and the roof. Change it with `setNumber`. */
  number = -1;
  private numberTiles: NumberTiles;
  /** The tip of the right-hand stinger, in body space. */
  readonly exhaust = new THREE.Vector3(-STINGER.x, STINGER.y, STINGER.z);
  /** Over the bare flat four. */
  readonly smokeVent = new THREE.Vector3(0, 0.2, -1.8);
  body = new THREE.Group();
  wheels: THREE.Group[] = [];
  root = new THREE.Group();
  shadow: THREE.Mesh | null = null;
  /** Panels by name, each with its pivot at its own centre. */
  parts: Partial<Record<PartName, THREE.Mesh>> = {};
  /** The breakable windscreen and rear window (driven by BuggyWreck). */
  readonly glazing: BuggyGlass;
  private links: THREE.InstancedMesh;
  private springs: THREE.InstancedMesh;
  private contact: CarShadow;
  /** Stand-ins for the wheels, so the rally car's shadow suits bigger tyres. */
  private feet = [0, 1, 2, 3].map(() => new THREE.Object3D());
  private head: THREE.Mesh[] = [];
  private tail: THREE.Mesh[] = [];
  private tailBright: THREE.BufferGeometry[] = [];
  private tailDim: THREE.BufferGeometry[] = [];
  /** The roof lamps' glow (they go when the light bar does). */
  private barGlow!: THREE.Mesh;
  private working = [true, true, true, true];
  private paint = paletteTexture();
  /** Decals and dirt over the paint (liveryArt.ts). */
  private art: ReturnType<typeof liveryAtlas>;
  /** The material of the shell and the wheels (its finish follows the livery). */
  private paintMaterial: THREE.ShaderMaterial;
  private palette: number[];
  /** The palette slot of each suspension tube instance. */
  private linkSlots: Slot[] = new Array(TUBES * 4).fill(Slot.Cage);
  /** Corners whose suspension colours have been set. */
  private painted = [false, false, false, false];
  private tintColor = new THREE.Color();
  private lit = false;
  private stopping = false;
  private spinQ = new THREE.Quaternion();
  private steerQ = new THREE.Quaternion();
  private invQ = new THREE.Quaternion();
  private axisX = new THREE.Vector3(1, 0, 0);
  private axisY = new THREE.Vector3(0, 1, 0);
  private mat4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private dir = new THREE.Vector3();
  private scale = new THREE.Vector3();
  private hub = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private c = new THREE.Vector3();
  private from = new THREE.Vector3();

  constructor(colors: BuggyColors = DEFAULT_BUGGY_COLORS) {
    this.colors = { ...colors };
    this.palette = palette(colors);
    this.paint.paint(this.palette);
    // ULTRA LOW (read once, like CarModel: rebuild the model when it changes).
    const low = halfTextures();
    this.art = liveryAtlas(low);
    this.art.repaint(colors, BuggyModel.firstNumber());
    const paint = retroMaterial({ map: this.paint.texture, texGain: 1, spec: 0.16, gloss: 28, lift: NIGHT_LIFT, grime: this.art.texture, car: 'paint' });
    paint.addEventListener('dispose', () => {
      this.paint.texture.dispose();
      this.art.texture.dispose();
    });
    this.paintMaterial = paint;
    this.applyFinish();

    const wheel = buggyWheel(low);
    const meshers = new Map<PartName, PaintMesher>();
    const get = (name: PartName) => {
      let m = meshers.get(name);
      if (!m) meshers.set(name, (m = new PaintMesher()));
      return m;
    };
    const panes = new Map<PartName, Mesher>();
    const glass = (name: PartName) => {
      let m = panes.get(name);
      if (!m) panes.set(name, (m = new Mesher([0, 0])));
      return m;
    };
    const { panes: screens, number } = buildBuggyBody(get, glass, low);
    this.numberTiles = number;
    for (const [name, m] of meshers) {
      const { geo, pivot } = m.build(0.75);
      addBodyGrime(geo, pivot, name === 'interior');
      const mesh = new THREE.Mesh(geo, paint);
      mesh.position.copy(pivot);
      mesh.name = name;
      this.parts[name] = mesh;
      this.body.add(mesh);
    }
    // Smoked side windows, named like a rally car's, so they crack and break:
    // the crew are only a hint behind them.
    const smoked = retroMaterial({ map: glassTexture(), texGain: 1, opacity: 0.8, car: 'glass' });
    for (const [name, m] of panes) {
      const { geo, pivot } = m.build(0.6);
      const mesh = new THREE.Mesh(geo, smoked);
      mesh.position.copy(pivot);
      mesh.name = name;
      this.parts[name] = mesh;
      this.body.add(mesh);
    }
    this.glazing = new BuggyGlass(this.parts.shell!, screens, low);
    this.setNumber(BuggyModel.firstNumber());
    this.buildLamps();
    this.root.add(this.body);

    // Wheels: one geometry, turned round for the right-hand side.
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wheel.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(wheel.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(wheel.uv, 2));
    g.computeVertexNormals();
    addWheelGrime(g);
    const right = g.clone().rotateY(Math.PI);
    for (let i = 0; i < 4; i++) {
      const group = new THREE.Group();
      group.add(new THREE.Mesh(i % 2 ? right : g, paint));
      this.wheels.push(group);
      this.root.add(group);
    }

    // Suspension. Instance colours tint a white tube and a white spring.
    const bar = tint(new THREE.CylinderGeometry(1, 1, 1, low ? 4 : 6, 1, false).rotateX(Math.PI / 2).translate(0, 0, 0.5), 0xffffff);
    const metal = retroMaterial({ spec: 0.18, gloss: 30, lift: NIGHT_LIFT, car: 'metal' });
    this.links = new THREE.InstancedMesh(bar, metal, TUBES * 4);
    this.springs = new THREE.InstancedMesh(springGeometry(low), metal, 4);
    for (const m of [this.links, this.springs]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Posed every frame; a bounding sphere would go stale.
      m.frustumCulled = false;
      this.body.add(m);
    }

    this.contact = new CarShadow(BUGGY_LAYOUT.zMin, BUGGY_LAYOUT.zMax);
    this.shadow = this.contact.mesh;
    this.root.add(this.shadow);
    // The car draws after its shadow (order 1).
    this.root.traverse((o) => {
      if (o !== this.shadow) o.renderOrder = 2;
    });
    // Glass after the rest of the car.
    for (const name of panes.keys()) this.parts[name]!.renderOrder = 3;
    this.updateRigid(new THREE.Vector3(), new THREE.Quaternion(), 0);
  }

  private buildLamps(): void {
    const mat = retroMaterial({ unlit: true });
    const glow = (name: PartName, g: THREE.BufferGeometry) => {
      g.computeBoundingBox();
      const pivot = g.boundingBox!.getCenter(new THREE.Vector3());
      g.translate(-pivot.x, -pivot.y, -pivot.z);
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.copy(pivot);
      mesh.visible = false;
      mesh.name = name;
      this.parts[name] = mesh;
      this.body.add(mesh);
      return mesh;
    };
    const flat = (m: Mesher) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
      g.computeVertexNormals();
      return g;
    };
    const lens = (m: Mesher, r: number, x: number, y: number, z: number) => m.add(new THREE.CircleGeometry(r, 10).translate(x, y, z), 0xfff4c8);
    // The two round headlamps.
    this.head = [1, -1].map((s) => {
      const m = new Mesher([0, 0]);
      lens(m, HEAD.r - 0.008, HEAD.x * s, HEAD.y, HEAD.z - 0.008);
      return glow(s > 0 ? 'headL' : 'headR', flat(m));
    });
    // The four on the roof, in one piece: not a damage panel.
    const bar = new Mesher([0, 0]);
    for (const s of [1, -1]) for (const x of BAR.xs) lens(bar, BAR.r - 0.016, x * s, BAR.y, BAR.z + 0.056);
    this.barGlow = new THREE.Mesh(flat(bar), mat);
    this.barGlow.visible = false;
    this.body.add(this.barGlow);
    const face = (s: number, hex: number) => tint(new THREE.CircleGeometry(TAIL.r * 0.9, 10).rotateY(Math.PI).translate(TAIL.x * s, TAIL.y, TAIL.z - 0.002), hex);
    this.tail = [1, -1].map((s) => {
      const bright = face(s, 0xff3020);
      const mesh = glow(s > 0 ? 'tailL' : 'tailR', bright);
      const dim = face(s, 0x8a1208).translate(-mesh.position.x, -mesh.position.y, -mesh.position.z);
      // One shape in two colours: a crash that bends one bends the other.
      for (const n of ['position', 'normal']) dim.setAttribute(n, bright.getAttribute(n));
      this.tailBright.push(bright);
      this.tailDim.push(dim);
      return mesh;
    });
  }

  /**
   * Repaints the bug: the palette texture, its decals, its finish and the
   * suspension's instance colours. No geometry is rebuilt, and dents and
   * scuffs stay.
   */
  setColors(colors: BuggyColors): void {
    const art = this.colors.art !== colors.art || (colors.art && (['body', 'accent', 'stripe'] as const).some((k) => this.colors[k] !== colors[k]));
    this.colors = { ...colors };
    this.palette = palette(colors);
    this.paint.paint(this.palette);
    if (art) this.art.repaint(colors, this.number);
    this.applyFinish();
    this.linkSlots.forEach((slot, k) => this.links.setColorAt(k, this.tintColor.set(this.palette[slot])));
    for (let i = 0; i < 4; i++) this.springs.setColorAt(i, this.tintColor.set(this.palette[Slot.Stripe]));
    this.links.instanceColor!.needsUpdate = true;
    this.springs.instanceColor!.needsUpdate = true;
  }

  /**
   * Shows another racing number (0-99): the number's tiles on the plates swap
   * between ink and the plate's colour (palette slots in their texture
   * coordinates). Nothing is rebuilt, and dents stay.
   */
  setNumber(n: number): void {
    n = Number.isInteger(n) ? Math.min(99, Math.max(0, n)) : 27;
    if (n === this.number) return;
    const was = this.number;
    this.number = n;
    const uv = this.parts[this.numberTiles.part]!.geometry.getAttribute('uv');
    for (const { from, to, strokes } of this.numberTiles.tiles) {
      const u = slotU(strokes.some(([cell, k]) => inked(n, cell, k)) ? Slot.Ink : Slot.Plate);
      for (let i = from; i < to; i++) uv.setX(i, u);
    }
    uv.needsUpdate = true;
    // A livery that also wears the number in its decals (a roundel).
    if (was >= 0 && this.colors.art === 'pinstripe') this.art.repaint(this.colors, n);
  }

  /** Gloss, matt or metal: uniforms of the one paint material. */
  private applyFinish(): void {
    const f = FINISH[this.colors.finish ?? 'gloss'];
    const u = this.paintMaterial.uniforms;
    u.uReflect.value = f.reflect;
    u.uSpec.value = f.spec;
    u.uGloss.value = f.gloss;
  }

  /** Triangles in the whole buggy, counted as CarModel counts them. */
  get triangles(): number {
    let n = 0;
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const g = mesh.geometry;
      if (!g || o === this.shadow || mesh === this.barGlow || this.head.includes(mesh) || this.tail.includes(mesh)) return;
      const times = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1;
      n += ((g.index ? g.index.count : g.getAttribute('position').count) / 3) * times;
    });
    return n;
  }

  update(car: { p: THREE.Vector3; q: THREE.Quaternion }, wheels?: WheelState[]): void {
    this.body.position.copy(car.p);
    this.body.quaternion.copy(car.q);
    if (!wheels) return;
    this.holdOffWheels(car, wheels);
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const g = this.wheels[i];
      g.position.copy(w.wheelPos);
      this.steerQ.setFromAxisAngle(this.axisY, -w.steer);
      this.spinQ.setFromAxisAngle(this.axisX, w.spin);
      g.quaternion.copy(car.q).multiply(this.steerQ).multiply(this.spinQ);
      this.linkCorner(i, w.steer, w.spin);
    }
    this.linksChanged();
  }

  /** Lifts and pitches the drawn body so no wheel is higher than BUMP_ROOM. */
  private holdOffWheels(car: { p: THREE.Vector3; q: THREE.Quaternion }, wheels: WheelState[]): void {
    const L = BUGGY_LAYOUT;
    this.invQ.copy(car.q).invert();
    let front = 0;
    let rear = 0;
    for (let i = 0; i < 4; i++) {
      const y = this.a.copy(wheels[i].wheelPos).sub(car.p).applyQuaternion(this.invQ).y;
      const over = y - (L.mountY - L.restDrop) - BUMP_ROOM;
      if (i < 2) front = Math.max(front, over);
      else rear = Math.max(rear, over);
    }
    if (!front && !rear) return;
    const base = L.frontZ - L.rearZ;
    const heave = (front * -L.rearZ + rear * L.frontZ) / base;
    this.body.position.add(this.a.set(0, heave, 0).applyQuaternion(car.q));
    this.body.quaternion.multiply(this.q.setFromAxisAngle(this.axisX, Math.atan2(rear - front, base)));
  }

  /** For the showroom and menus: wheels at their standing height under the body. */
  updateRigid(p: THREE.Vector3, q: THREE.Quaternion, spin: number): void {
    const L = BUGGY_LAYOUT;
    this.body.position.copy(p);
    this.body.quaternion.copy(q);
    for (let i = 0; i < 4; i++) {
      const g = this.wheels[i];
      g.position.set(i % 2 ? -L.mountX : L.mountX, L.mountY - L.restDrop, i < 2 ? L.frontZ : L.rearZ).applyQuaternion(q).add(p);
      this.spinQ.setFromAxisAngle(this.axisX, spin);
      g.quaternion.copy(q).multiply(this.spinQ);
      this.linkCorner(i, 0, spin);
    }
    this.linksChanged();
  }

  private linksChanged(): void {
    this.links.instanceMatrix.needsUpdate = true;
    this.springs.instanceMatrix.needsUpdate = true;
  }

  /** Lays instance `k` of a mesh from a to b (body space). */
  private lay(mesh: THREE.InstancedMesh, k: number, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
    this.dir.subVectors(b, a);
    const len = Math.max(1e-4, this.dir.length());
    this.q.setFromUnitVectors(Z, this.dir.divideScalar(len));
    mesh.setMatrixAt(k, this.mat4.compose(a, this.q, this.scale.set(r, r, len)));
  }

  /** Arms, coilover, hub and drive shaft of one corner, meeting its wheel. */
  private linkCorner(i: number, steer: number, spin: number): void {
    const s = i % 2 ? -1 : 1;
    const front = i < 2;
    // The wheel centre, in body space.
    this.invQ.copy(this.body.quaternion).invert();
    const hub = this.hub.copy(this.wheels[i].position).sub(this.body.position).applyQuaternion(this.invQ);
    let k = i * TUBES;
    const end = k + TUBES;
    const paint = !this.painted[i];
    const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number, slot: Slot) => {
      this.lay(this.links, k, a, b, r);
      // Colours are set once (and again only by `setColors`).
      if (paint) {
        this.linkSlots[k] = slot;
        this.links.setColorAt(k, this.tintColor.set(this.palette[slot]));
      }
      k++;
    };
    const chassis = (p: THREE.Vector3, out: THREE.Vector3) => out.set(p.x * s, p.y, p.z);
    /** A point beside the wheel: `in` towards the middle, up and forward of the centre. */
    const at = (inward: number, up: number, fwd: number, out: THREE.Vector3) => out.set(hub.x - inward * s, hub.y + up, hub.z + fwd);
    const { a, b, c, from } = this;

    // Upright behind the wheel, and its stub axle.
    tube(at(0.2, -0.14, 0, a), at(0.2, 0.14, 0, b), 0.045, Slot.Steel);
    tube(at(0.2, 0, 0, a), at(0.08, 0, 0, b), 0.055, Slot.Steel);
    let foot: number;
    if (front) {
      // Double wishbones.
      at(0.2, -0.12, 0, c);
      tube(chassis(PIVOT.lowerF, a), c, 0.034, Slot.Cage);
      tube(chassis(PIVOT.lowerR, a), c, 0.034, Slot.Cage);
      tube(chassis(PIVOT.lowerF, a).lerp(c, 0.55), chassis(PIVOT.lowerR, b).lerp(c, 0.55), 0.024, Slot.Cage);
      at(0.2, 0.12, 0, c);
      tube(chassis(PIVOT.upperF, a), c, 0.026, Slot.Cage);
      tube(chassis(PIVOT.upperR, a), c, 0.026, Slot.Cage);
      // Tie rod: its end swings with the steering.
      const turn = -steer;
      b.set(hub.x - 0.19 * s * Math.cos(turn) + 0.12 * Math.sin(turn), hub.y, hub.z + 0.12 * Math.cos(turn) + 0.19 * s * Math.sin(turn));
      tube(chassis(PIVOT.tie, a), b, 0.016, Slot.Steel);
      chassis(PIVOT.shockFront, from);
      // The coilover stands on the lower arm, near the hub.
      foot = 0.86;
      chassis(PIVOT.lowerF, a).add(chassis(PIVOT.lowerR, b)).multiplyScalar(0.5);
      at(0.2, -0.12, 0, c);
      c.lerpVectors(a, c, foot);
      c.y += 0.03;
    } else {
      // A long boxed trailing arm from beside the cab back to the hub.
      chassis(PIVOT.trail, from);
      tube(from, at(0.21, 0.1, 0.03, b), 0.036, Slot.Cage);
      tube(from, at(0.21, -0.11, 0.03, b), 0.042, Slot.Cage);
      tube(a.copy(from).lerp(at(0.21, 0.1, 0.03, b), 0.55), c.copy(from).lerp(at(0.21, -0.11, 0.03, b), 0.55), 0.024, Slot.Cage);
      tube(a.copy(from).lerp(at(0.21, -0.11, 0.03, b), 0.55), at(0.21, 0.1, 0.03, c), 0.022, Slot.Cage);
      // Lateral link to the middle of the car.
      tube(chassis(PIVOT.panhard, a), at(0.22, -0.06, -0.06, b), 0.024, Slot.Cage);
      chassis(PIVOT.shockRear, from);
      c.copy(chassis(PIVOT.trail, a)).lerp(at(0.21, 0.1, 0.03, b), 0.83);
    }

    // Coilover from `from` (chassis) down to `c`: damper body, shaft and spring.
    this.dir.subVectors(c, from);
    const len = this.dir.length();
    this.dir.divideScalar(len);
    a.copy(from).addScaledVector(this.dir, Math.min(0.32, len * 0.7));
    tube(from, a, 0.044, Slot.Body);
    b.copy(c).addScaledVector(this.dir, -Math.min(0.46, len * 0.9));
    tube(b, c, 0.022, Slot.Chrome);
    a.copy(from).addScaledVector(this.dir, 0.04);
    b.copy(c).addScaledVector(this.dir, -0.04);
    this.lay(this.springs, i, a, b, 1);
    if (paint) this.springs.setColorAt(i, this.tintColor.set(this.palette[Slot.Stripe]));

    // Drive shaft, turning with the wheel (all four are driven).
    chassis(front ? PIVOT.frontDiff : PIVOT.rearDiff, a);
    at(0.18, 0, 0, b);
    tube(a, b, 0.026, Slot.Steel);
    const off = 0.026;
    a.lerp(b, 0.5);
    c.set(a.x, a.y + Math.cos(spin) * off, a.z + Math.sin(spin) * off);
    b.lerpVectors(a, b, 0.35);
    b.y += Math.cos(spin) * off;
    b.z += Math.sin(spin) * off;
    tube(c, b, 0.012, Slot.Chrome);

    // Any unused instances collapse to nothing.
    while (k < end) tube(hub, hub, 0, Slot.Cage);
    if (paint) {
      this.painted[i] = true;
      this.links.instanceColor!.needsUpdate = true;
      this.springs.instanceColor!.needsUpdate = true;
    }
  }

  /**
   * Lays the shadow on the ground for the pose. Call after `update` or
   * `updateRigid`, which place the wheels.
   */
  updateShadow(ground: ShadowGround, p: THREE.Vector3, q: THREE.Quaternion): void {
    // The shadow measures each tyre's gap with the rally wheel radius.
    this.feet.forEach((f, i) => {
      f.position.copy(this.wheels[i].position);
      f.position.y -= BUGGY_LAYOUT.wheelRadius - WHEEL_R;
    });
    this.contact.update(ground, p, q, this.feet);
  }

  /** The shadow of a buggy standing level at the origin (showroom and garage). */
  restShadow(y: number): void {
    const flat: ShadowGround = {
      heightAt: () => y,
      normalAt: (_x, _z, out) => {
        out.x = out.z = 0;
        out.y = 1;
      },
    };
    this.updateShadow(flat, new THREE.Vector3(), new THREE.Quaternion());
  }

  set lightsOn(on: boolean) {
    this.lit = on;
    this.glowState();
  }

  get braking(): boolean {
    return this.stopping;
  }

  set braking(on: boolean) {
    this.stopping = on;
    this.glowState();
  }

  /** Which bulbs survive: headlamp left/right, tail lamp left/right. */
  setLamps(headL: boolean, headR: boolean, tailL: boolean, tailR: boolean): void {
    this.working = [headL, headR, tailL, tailR];
    this.glowState();
  }

  private glowState(): void {
    // A headlamp goes with its fender.
    const fenders = [this.parts.mirrorL, this.parts.mirrorR];
    this.head.forEach((m, i) => (m.visible = this.lit && this.working[i] && (fenders[i]?.visible ?? false)));
    // No light bar, no roof lamps to see.
    this.barGlow.visible = this.lit && (this.working[0] || this.working[1]) && (this.parts.wing?.visible ?? false);
    // Tail lamps: dim whenever the lights are on, bright under braking.
    this.tail.forEach((m, i) => {
      m.visible = (this.stopping || this.lit) && this.working[i + 2];
      const g = this.stopping ? this.tailBright[i] : this.tailDim[i];
      if (m.geometry !== g) m.geometry = g;
    });
  }
}
