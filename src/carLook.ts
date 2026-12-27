// What light, rain and road do to the look of the player's car, worked out once a frame for its shader (carSkin.ts): how wet
// and how dusty it is, how much of the sky and the sun reaches it, and which lamps it is passing. Only for the eye: nothing
// here is read by the driving.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { LAMPS, SHAFTS, carUniforms, setCarQuality } from './carSkin';
import { Drips } from './drips';
import type { HallCover, Indoors } from './hallCover';
import type { MudFx } from './mudMesh';
import { clamp, smoothstep } from './noise';
import { evening } from './onsenGlow';
import { dropLamps, lampsNear } from './passLights';
import type { PassLamp } from './passLights';
import { mudUniforms, retroUniforms, streetGlow } from './retro';
import type { Obstacle, Track } from './stage';
import { outOf } from './sunShafts';

interface Car {
  speed: number;
  v: THREE.Vector3;
  wheels: { contact: boolean; onRoad: boolean; depth: number; mud: number; slide: number; contactPoint: THREE.Vector3; surface: { name: string } | null }[];
}

export interface CarScene {
  car: Car;
  p: THREE.Vector3;
  q: THREE.Quaternion;
  stage: Track;
  /** Which sample of the road it is at. */
  index: number;
  /** The landscape as the weather has it. */
  look: Biome;
  /** How hard it rains, 0..1. */
  rain: number;
  hall: HallCover | null;
}

/** Dust by what the floor is made of, where that is not the landscape's own road. The first that fits. */
const DUST: [RegExp, number][] = [
  [/coal/, 0x34323a],
  [/cinder/, 0x55504c],
  [/dirt/, 0x8a6a4a],
  [/sand/, 0xc8ab7c],
  [/concrete/, 0xa8a196],
];
const LOOSE = /gravel|sand|dirt|hardpack|cinder|coal|clay|red mud|scree|rough ground|dusty|scrub/;
const GREEN = /grass|undergrowth|moss|peat/;

const inv = new THREE.Matrix4();
const one = new THREE.Vector3(1, 1, 1);
const tmpC = new THREE.Color();
const white = new THREE.Color(1, 1, 1);
const at = new THREE.Vector3();
const back = new THREE.Quaternion();

export class CarLook {
  /** Water film all over it, drops on it, and soaked from below; dust; 0..1 each. */
  film = 0;
  drops = 0;
  soak = 0;
  dust = 0;
  private lean = 0;
  private side = 0;
  private readonly dustCol = new THREE.Color(0xa89478);
  private fresh = true;
  private open = 1;
  private sun = 1;
  private signs = 0;
  private readonly box = Array.from({ length: 6 }, () => new THREE.Vector3());
  /** On its way to `box`: eased twice, so that no door or lamp makes it start with a jerk. */
  private readonly mid = Array.from({ length: 6 }, () => new THREE.Vector3());
  private readonly want = Array.from({ length: 6 }, () => new THREE.Vector3());
  private readonly near: PassLamp[] = [];
  private readonly best: { l: PassLamp; s: number }[] = [];
  private readonly obs: Obstacle[] = [];
  private shadeAt = 1;
  private time = 0;
  private sweep = 0;
  /** Drops off the sills of a wet car. */
  readonly drips = new Drips();
  /** How many lamps are mirrored one by one. */
  private lamps = LAMPS;

  setGraphics(g: 'high' | 'low' | 'ultra'): void {
    setCarQuality(g === 'high' ? 3 : g === 'low' ? 2 : 1);
    this.lamps = g === 'high' ? LAMPS : g === 'low' ? 2 : 0;
  }

  /** A fresh start: washed and dry (at the first look round it is as wet as the weather makes it). */
  reset(): void {
    this.film = this.drops = this.soak = this.dust = this.lean = 0;
    this.outdoors();
    this.drips.clear();
    this.write();
  }

  /** Parked in the menus, under an open sky. */
  parked(b: Biome): void {
    const rain = b.precip === 'rain' ? 1 : 0;
    this.film = this.drops = rain;
    this.soak = rain * 0.4;
    this.dust = this.lean = 0;
    this.outdoors();
    this.ground(b);
    carUniforms.uCarInv.value.identity();
    // (Clean, and standing on this ground, not on that of the last run.)
    mudUniforms.uMud.value = 0;
    mudUniforms.uMudY.value.set(0, 1, 0, -0.55);
    this.write();
  }

  /** In the menus: rain on the parked car goes on running. */
  idle(dt: number): void {
    const run = carUniforms.uCarRun.value;
    run.x = (run.x + dt * 0.16) % 620;
    run.z = (run.z + dt) % 3600;
  }

  /** Under the open sky, by no lamp, until the next look round. */
  private outdoors(): void {
    this.open = this.sun = 1;
    this.signs = 0;
    for (const v of [...this.box, ...this.mid]) v.set(0, 0, 0);
    for (const c of carUniforms.uLampCol.value) c.set(0, 0, 0);
    carUniforms.uShaftK.value.set(0, 0, 0, 0);
    this.fresh = true;
  }

  private ground(b: Biome): void {
    carUniforms.uCarGround.value.set(b.roadColor).lerp(tmpC.set(b.groundColor), 0.35);
  }

  update(dt: number, s: CarScene, mud: MudFx): void {
    this.time += dt;
    const { car, p, q, look } = s;
    carUniforms.uCarInv.value.copy(inv.compose(p, q, one).invert());
    const k = this.fresh ? 1 : 1 - Math.exp(-dt * 7);
    const roof = this.light(s, k, this.fresh ? 1 : 1 - Math.exp(-dt * 10));
    this.weather(dt, s, roof, mud);
    this.ground(look);
    // Drips from the sills while there is water to lose.
    const wet = Math.max(this.drops, this.soak * 0.7);
    if (wet > 0.15 && s.rain * (roof ? 0 : 1) < 0.5 && Math.random() < wet * dt * 5) {
      const side = Math.random() < 0.5 ? -1 : 1;
      at.set(side * 0.8, -0.35, (Math.random() - 0.5) * 3.4).applyQuaternion(q).add(p);
      this.drips.fall(at, car.v);
    }
    this.drips.update(dt);
    // The streaks run down by their weight, and back with the wind.
    const run = carUniforms.uCarRun.value;
    run.x = (run.x + dt * (0.16 + Math.min(0.3, car.speed * 0.008))) % 620;
    // (The wind as the car feels it: ahead when it drives, from behind when it backs up, from the side when it slides.)
    at.copy(car.v).applyQuaternion(back.copy(q).invert());
    run.y = (run.y + dt * Math.max(-1.1, Math.min(1.1, at.z * 0.04)) + 620) % 620;
    const side = Math.max(-1.1, Math.min(1.1, -at.x / Math.max(5, Math.abs(at.z)))) * Math.sign(at.z || 1);
    this.side += (side - this.side) * (1 - Math.exp(-dt * 2.5));
    run.z = (run.z + dt) % 3600;
    this.lean += (Math.max(-1.5, Math.min(1.5, at.z / 16)) - this.lean) * (1 - Math.exp(-dt * 1.5));
    this.fresh = false;
    this.write();
    if (this.time > this.sweep) {
      this.sweep = this.time + 5;
      dropLamps(p.x, p.z, 1500);
    }
  }

  private write(): void {
    const u = carUniforms;
    u.uCarWet.value.set(this.film, this.drops, this.soak, this.lean);
    u.uCarDust.value.set(this.dustCol.r, this.dustCol.g, this.dustCol.b, this.dust);
    u.uCarSide.value = this.side;
    u.uCarOpen.value.set(this.sun, this.open, this.signs);
    this.box.forEach((v, i) => u.uCarBox.value[i].copy(v));
  }

  // ------------------------------------------------------------------ light
  /** Sky, sun and lamps at the car; true under a roof. */
  private light(s: CarScene, k: number, k2: number): boolean {
    const { p, stage, hall } = s;
    const y = p.y + 0.5;
    const inside: Indoors | null = hall?.indoors(p.x, y, p.z) ?? null;
    const under = Number.isFinite(stage.ceilingAt?.(p.x, p.z) ?? Infinity);
    const bored = !inside && under && !!stage.tunnels?.some((t) => s.index >= t.a - 2 && s.index <= t.b + 2);
    const plain = !inside && !bored && !!hall?.plainHall(p.x, p.z);
    let [sky, sun] = [1, 1];
    const { want } = this;
    for (const v of want) v.set(0, 0, 0);
    if (inside) {
      sky = sun = 0;
      // (A little more than on walls and floors: the car should stand out among them.)
      inside.box.forEach((c, i) => want[i].set(c[0], c[1], c[2]).multiplyScalar(1.12).addScalar(0.03));
    } else if (bored) {
      sky = 0.1;
      sun = 0;
      for (const v of want) v.set(0.17, 0.155, 0.135);
    } else if (plain) [sky, sun] = [0.72, 0.3];
    else if (under) [sky, sun] = [0.6, 0];
    else {
      this.shadeAt = this.trees(s);
      sun = this.shadeAt;
      sky = 0.72 + 0.28 * this.shadeAt;
    }
    // Under a roof the sun comes in by single shafts.
    const shafts = (inside || plain || under) && hall && !bored ? hall.shafts(stage, p.x, y, p.z, SHAFTS) : [];
    const lit = Math.min(1, (s.look.shadow ?? 1) * 1.05);
    for (let i = 0; i < SHAFTS; i++) {
      const b = shafts[i];
      if (b) b.rows.forEach((r, j) => carUniforms.uShaft.value[i * 3 + j].set(r[0], r[1], r[2], r[3]));
      carUniforms.uShaftK.value.setComponent(i, b ? Math.min(1, b.k * 1.15) * lit : 0);
    }
    // (With the least graphics all of the car is in one or not.)
    if (!this.lamps && shafts.some((b) => outOf(b, p.x, y, p.z) === 0)) sun = Math.max(sun, 0.7 * lit);
    const all = inside ? inside.lamps : lampsNear(p.x, p.z, this.near);
    // (High over a hill city no signs stand about the car: cityLife.ts moves the street light's level.)
    const among = (stage as { city?: { hill?: unknown } }).city?.hill ? Math.exp(-Math.max(0, y - streetGlow.value.y) / streetGlow.value.z) : 1;
    if (!inside) {
      for (const l of all) {
        const [dx, dy, dz] = [l.x - p.x, l.y - y, l.z - p.z];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 900) continue;
        const d = Math.sqrt(d2) || 1;
        const f = (1 - smoothstep(16, 30, d)) / (d2 + l.soft);
        [dx, -dx, dy, -dy, dz, -dz].forEach((n, i) => {
          const w = f * (0.14 + 0.86 * Math.max(0, n / d));
          want[i].x += l.c[0] * w;
          want[i].y += l.c[1] * w;
          want[i].z += l.c[2] * w;
        });
      }
      // A street full of signs is bright from both sides.
      if (stage.sites === undefined || (stage as { city?: unknown }).city) {
        const g = s.look.family === 'megacity' ? streetGlow.value.x : 0;
        if (g > 0) for (const i of [0, 1, 4, 5]) want[i].addScaledVector(at.set(0.36, 0.24, 0.32), g * among);
      }
      // (Many at once never burn it out.)
      for (const v of want) {
        const m = Math.max(v.x, v.y, v.z);
        if (m > 0.3) v.multiplyScalar((0.3 + 0.32 * (1 - Math.exp(-(m - 0.3) / 0.32))) / m);
      }
    }
    // Lit shop fronts and signs along a city street, mirrored as they go by.
    const signs = s.look.family === 'megacity' && !under ? (streetGlow.value.x > 0 ? 1 : 0.6 * evening(s.look)) * among : 0;
    this.signs += (signs - this.signs) * k;
    this.open += (sky - this.open) * k;
    this.sun += (sun - this.sun) * k;
    this.box.forEach((v, i) => v.lerp(this.mid[i].lerp(want[i], k2), k2));
    this.mirror(all, p, y);
    return !!inside || bored || plain || under || !!hall?.roofed(p.x, y, p.z);
  }

  /** The strongest lamps, to be mirrored; the last of them fade out before another takes their place. */
  private mirror(all: readonly PassLamp[], p: THREE.Vector3, y: number): void {
    const { best } = this;
    best.length = 0;
    const n = this.lamps;
    if (!n) return;
    for (const l of all) {
      const d2 = (l.x - p.x) ** 2 + (l.y - y) ** 2 + (l.z - p.z) ** 2;
      const s = Math.max(l.c[0], l.c[1], l.c[2]) / (d2 + l.soft);
      if (s < 0.01 || (best.length > n && s <= best[n].s)) continue;
      let i = Math.min(best.length, n);
      while (i > 0 && best[i - 1].s < s) i--;
      best.splice(i, 0, { l, s });
      best.length = Math.min(best.length, n + 1);
    }
    const next = best.length > n ? best[n].s : 0.01;
    for (let i = 0; i < LAMPS; i++) {
      const c = carUniforms.uLampCol.value[i];
      const b = i < n ? best[i] : undefined;
      if (!b) {
        c.set(0, 0, 0);
        continue;
      }
      carUniforms.uLampAt.value[i].set(b.l.x, b.l.y, b.l.z, b.l.soft);
      c.set(...b.l.c).multiplyScalar(clamp((b.s - next) / (0.4 * b.s), 0, 1));
    }
  }

  /** Share of the sun between the trees. */
  private trees(s: CarScene): number {
    const sun = retroUniforms.uSunDir.value;
    const strong = s.look.shadow ?? 1;
    if (s.look.night || strong < 0.1) return 1;
    let v = 1;
    // Where the sun's ray to the car passes through the lower and the upper half of the crowns.
    for (const h of [3, 6]) {
      const f = Math.min(14, h / Math.max(0.2, sun.y));
      const [x, z] = [s.p.x + sun.x * f, s.p.z + sun.z * f];
      for (const o of s.stage.obstaclesNear(x, z, this.obs)) {
        if (o.kind !== 'tree' || o.sp === 'shrub' || o.sp === 'cactus') continue;
        const r = (o.sp === 'jungle' ? 7 : o.sp === 'sakura' ? 5.5 : 3.8) * o.scale;
        v *= 1 - 0.6 * (1 - smoothstep(0.45, 1.15, Math.hypot(o.x - x, o.z - z) / r));
      }
    }
    return 1 - (1 - Math.max(0.25, v)) * Math.min(1, strong);
  }

  // ------------------------------------------------------------------ water and dust
  private weather(dt: number, s: CarScene, roof: boolean, mud: MudFx): void {
    const { car, look } = s;
    const fall = roof ? 0 : s.rain;
    if (this.fresh && fall > 0) this.film = this.drops = fall;
    const wind = 1 + car.speed / 20;
    const to = (v: number, goal: number, t: number) => v + (goal - v) * (1 - Math.exp(-dt / t));
    // Rain wets it in seconds; what is on it then runs off, and the last film dries slowly, faster in the wind.
    this.drops = fall > this.drops ? to(this.drops, fall, 3) : to(this.drops, fall, 16 / wind ** 0.5);
    this.film = fall > this.film ? to(this.film, fall, 4) : to(this.film, fall, 60 / wind ** 0.5);
    let splash = 0;
    let puddle = 0;
    let gain = 0;
    let wetRoad = 0;
    for (const w of car.wheels) {
      if (!w.contact) continue;
      const name = w.surface?.name ?? '';
      const go = Math.min(1, car.speed / 18);
      if (w.depth > 0.02) splash += go * 5;
      else if (name === 'puddle') puddle += go;
      if (w.mud > 0 || !name || /snow|ice|slush/.test(name)) continue;
      if (!roof) wetRoad += (look.wet ?? 0) * go * 0.25;
      const dry = roof ? 1 : 1 - Math.min(1, (look.wet ?? 0) * 1.6);
      const loose = LOOSE.test(name) ? 1 : GREEN.test(name) ? 0.35 : 0.06;
      const g = dry * loose * (go * 0.8 + w.slide * 0.7);
      if (g <= 0) continue;
      gain += g;
      // The colour of what it drives on, as its dust hangs in the air: lighter than it lies.
      const own = DUST.find(([r]) => r.test(name));
      tmpC.set(own && !(w.onRoad && name === look.road.name) ? own[1] : w.onRoad ? look.roadColor : look.roadColor2);
      if (!own) tmpC.lerp(white, 0.14);
      this.dustCol.lerp(tmpC, this.dust < 0.02 ? 1 : Math.min(1, (dt * g * 0.02) / Math.max(0.1, this.dust)));
    }
    if (splash > 0) {
      const k = 1 - Math.exp(-dt * splash * 2);
      this.soak += (1 - this.soak) * k;
      this.film += (1 - this.film) * k * 0.8;
      this.drops += (1 - this.drops) * k * 0.8;
    }
    if (puddle > 0) {
      // Spray from a puddle reaches the sills, and some of it the rest.
      const k = 1 - Math.exp(-dt * puddle * 2.5);
      this.soak += (1 - this.soak) * k;
      if (this.film < 0.3) this.film += (0.3 - this.film) * k;
      if (this.drops < 0.3) this.drops += (0.3 - this.drops) * k;
    }
    this.soak = wetRoad > this.soak ? to(this.soak, Math.min(1, wetRoad), 6) : to(this.soak, Math.min(1, wetRoad), 45 / wind ** 0.5);
    // Well covered after a minute or two of loose road at speed; dust does not stick on a car that is wet all over.
    this.dust = Math.min(1, this.dust + dt * gain * 0.0085 * (1 - this.dust * 0.6) * (1 - 0.8 * this.film));
    const wash = fall * 0.05 + splash * 0.35 + puddle * 0.12;
    if (wash > 0) {
      this.dust *= Math.exp(-dt * wash);
      mud.coat *= Math.exp(-dt * wash * 0.6);
    }
  }
}
