// Machines at work in a generated works (siteTypes.ts `SiteMachine`): each has
// a part that stands still, drawn into the skins of its patch, and what moves:
// a small mesh pushed or turned once a frame, or sparks and steam that the
// graphics card works out by itself. Slow and steady, so that they give life
// without catching the eye.

import * as THREE from 'three';
import { stream } from './noise';
import { retroUniforms } from './retro';
import type { SiteSolid } from './siteKitPlan';
import { ST } from './siteTiles';
import { Skin, shade } from './siteSkin';
import type { LightAt, V } from './siteSkin';
import type { SiteMachine } from './siteTypes';

/** What of a machine moves: drawn in the machine's own frame, posed by `pose` at a time in seconds. */
export interface Mover {
  sk: Skin;
  /** Where in the works its frame lies. */
  at: { x: number; y: number; z: number; rot: number };
  pose(m: THREE.Object3D, t: number): void;
}

/** A source of sparks or steam. `v`: which way it goes (m/s); `r`: how far it scatters. */
export interface Puff {
  p: V;
  v: V;
  r: number;
  kind: 'sparks' | 'steam';
  n: number;
  /** At work for `on` of every `every` seconds. */
  every: number;
  on: number;
  phase: number;
  /** Lit this much (indoors, at night). */
  lit: number;
}

export interface Drawn {
  movers: Mover[];
  puffs: Puff[];
}

const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];
const PAINT = [0xd8a828, 0xc85a30, 0x4a7a92, 0x5a8060, 0xb84a38];
/** There and back again between 0 and 1, resting at both ends; `T` seconds one way. */
const shuttle = (t: number, T: number, rest = 0.25): number => {
  const q = (((t / T) % 2) + 2) % 2;
  const s = q < 1 ? q : 2 - q;
  const k = Math.max(0, Math.min(1, (s - rest / 2) / (1 - rest)));
  return k * k * (3 - 2 * k);
};

/** Its travel in its own frame. */
function travel(m: SiteMachine): { to: V; L: number } {
  if (!m.to) return { to: [0, 0, 0], L: 0 };
  const [dx, dy, dz] = [m.to[0] - m.x, m.to[1] - m.y, m.to[2] - m.z];
  const [c, s] = [Math.cos(m.rot), Math.sin(m.rot)];
  const to: V = [dx * c - dz * s, dy, dx * s + dz * c];
  return { to, L: Math.hypot(...to) };
}

/** Draws what stands still into `sk`; gives back what moves. `light`: the building's it stands in, in the works' frame; `floor`: the ground's height under it. */
export function drawMachine(sk: Skin, m: SiteMachine, light: LightAt, near: boolean, floor = m.y): Drawn {
  const r = stream(m.seed, 0x6a3);
  const out: Drawn = { movers: [], puffs: [] };
  const paint = pick(PAINT, r());
  const { to, L } = travel(m);
  const [c, s] = [Math.cos(m.rot), Math.sin(m.rot)];
  const world = (p: V): V => [m.x + p[0] * c + p[2] * s, m.y + p[1], m.z - p[0] * s + p[2] * c];
  const turn = (v: V): V => [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
  // A moving part takes the light of the spot where it stands at rest.
  const mover = (draw: (k: Skin) => void, pose: Mover['pose'], at: V = [0, 0, 0]): void => {
    const k = new Skin();
    const w = world(at);
    if (light) k.light = (p, n) => light([w[0] + p[0] * c + p[2] * s, w[1] + p[1], w[2] - p[0] * s + p[2] * c], turn(n));
    draw(k);
    out.movers.push({ sk: k, at: { x: w[0], y: w[1], z: w[2], rot: m.rot }, pose });
  };
  sk.light = light;
  sk.at(m.x, m.y, m.z, m.rot);
  const ph = r() * 40;
  const lit = light ? 0.75 : 1;
  switch (m.kind) {
    case 'crane': {
      const w = m.w / 2;
      const Z = to[2];
      const [a, b] = [Math.min(0, Z) - 1.2, Math.max(0, Z) + 1.2];
      // The runway: a girder along each side, with its rail.
      for (const e of [-1, 1]) {
        sk.set(ST.STEEL, 0x6a7072).box(e * (w - 0.1), -0.42, (a + b) / 2, 0.34, 0.6, b - a, 0);
        sk.set(ST.STEEL, 0x3a3e40).box(e * (w - 0.1), -0.08, (a + b) / 2, 0.1, 0.1, b - a, 0);
      }
      // Out in the yard it stands on posts of its own; in a hall it rests on brackets along the walls.
      for (const [x, z] of craneFeet(m)) {
        if (light) sk.set(ST.STEEL, 0x5a6062).beam([x, -1.5, z], [x, -0.7, z], 0.3);
        else {
          const y = floor - m.y;
          sk.set(ST.STEEL, 0x6a7072).box(x, (y - 0.7) / 2, z, 0.22, -0.7 - y, 0.5, 12);
          for (const o of [-0.26, 0.26]) sk.box(x, (y - 0.7) / 2, z + o, 0.46, -0.7 - y, 0.06, 12);
          sk.set(ST.CONC, 0x9a968a).box(x, y + 0.2, z, 1.1, 0.7, 1.1);
          sk.set(ST.STEEL, 0xe0b428).box(x, y + 1.2, z, 0.5, 0.8, 0.62, 12);
        }
      }
      const T = Math.max(8, Math.abs(Z) / 0.7);
      const hook = 0.35 + r() * 0.2;
      const go = (t: number) => shuttle(t + ph, T) * Z;
      mover((k) => {
        const H = Math.max(0.7, m.h * 0.6);
        for (const o of [-0.8, 0.8]) {
          k.set(ST.STEEL, paint).box(0, H / 2 + 0.05, o, w * 2 - 0.3, H, 0.3, 0);
          k.set(ST.STEEL, shade(paint, 0.7)).box(0, 0.08, o, w * 2 - 0.3, 0.1, 0.44, 0);
        }
        for (const e of [-1, 1]) k.set(ST.STEEL, 0x3e4446).box(e * (w - 0.1), 0.16, 0, 0.4, 0.42, 2.9, 0);
        // The danger stripes at its ends.
        for (const e of [-1, 1]) for (let q = 0; q < 3; q++) k.set(ST.PANEL, q % 2 ? 0x202022 : 0xe8c030).box(e * (w - 0.7 - q * 0.45), H / 2 + 0.05, 0.96, 0.44, H, 0.02, 0);
      }, (o, t) => o.position.set(0, 0, go(t)));
      const span = w - 2.4;
      if (span > 1) mover((k) => {
        k.set(ST.STEEL, shade(paint, 0.8)).box(0, 1.25, 0, 1.7, 0.6, 1.9, 0);
        k.set(ST.STEEL, 0x2e3234).tube([-0.6, 1.3, 0], [0.6, 1.3, 0], 0.4, 0.4, 7, 3);
        k.set(ST.STEEL, 0x1e2022);
        for (const o of [-0.16, 0.16]) k.beam([o, 1.1, 0], [o, -hook, 0], 0.04);
        k.set(ST.STEEL, 0xe0b428).box(0, -hook - 0.16, 0, 0.5, 0.4, 0.3, 0);
        k.set(ST.STEEL, 0x2e3234).beam([0, -hook - 0.34, 0], [0, -hook - 0.6, 0], 0.1);
      }, (o, t) => o.position.set((shuttle(t * 0.8 + ph * 2, T * 0.7) * 2 - 1) * span, 0, go(t)));
      break;
    }
    case 'grab': {
      // A handler on a post that stands in the heap, swinging its claw over it.
      const H = m.h;
      sk.set(ST.CONC, 0x9a968a).box(0, -1.4, 0, 2.6, 3.4, 2.6);
      sk.set(ST.STEEL, 0x4a5054).tube([0, 0.3, 0], [0, H * 0.3, 0], 0.8, 0.7, 9);
      if (near) for (const e of [-1, 1]) sk.set(ST.STEEL, 0x8a9294).beam([1.35, 0.3, e * 0.25], [0.8, H * 0.3, e * 0.25], 0.06);
      const y = H * 0.3;
      const [reach, up] = [Math.min(6, H * 0.6), H * 0.62];
      const base = r() * 6;
      mover((k) => {
        k.set(ST.STEEL, 0x2e3234).tube([0, 0, 0], [0, 0.3, 0], 1.0, 1.0, 10, 1);
        k.set(ST.STEEL, paint).box(-0.1, 1.0, -1.1, 2.3, 1.4, 2.9);
        k.set(ST.STEEL, shade(paint, 0.7)).box(-0.1, 0.8, -2.7, 2.1, 1.0, 0.6);
        k.set(ST.STEEL, 0x1c2830).box(0.72, 1.3, 0.75, 0.86, 1.5, 1.1);
        k.set(ST.PANEL, 0xe8e4d8).box(0.72, 2.12, 0.75, 0.96, 0.12, 1.2, 0);
        // Boom, stick, and the claw on its link.
        k.set(ST.STEEL, paint).beam([-0.35, 1.4, 0.2], [-0.35, up, reach * 0.55], 0.4, 0.6);
        k.beam([-0.35, up, reach * 0.52], [-0.35, up - H * 0.16, reach], 0.3, 0.42);
        k.set(ST.STEEL, 0xb8bcbc).beam([-0.35, 1.5, 0.9], [-0.35, up * 0.72, reach * 0.42], 0.13);
        const tip = up - H * 0.16;
        k.set(ST.STEEL, 0x2e3234).beam([-0.35, tip, reach], [-0.35, tip - 0.9, reach], 0.2);
        for (let q = 0; q < 5; q++) {
          const a = (q / 5) * Math.PI * 2;
          const [x, z] = [Math.sin(a), Math.cos(a)];
          k.set(ST.STEEL, 0x4a4240).beam([-0.35 + x * 0.2, tip - 0.9, reach + z * 0.2], [-0.35 + x * 0.75, tip - 1.4, reach + z * 0.75], 0.2);
          k.beam([-0.35 + x * 0.75, tip - 1.4, reach + z * 0.75], [-0.35 + x * 0.25, tip - 2.0, reach + z * 0.25], 0.16);
        }
        k.set(ST.RUBBLE, 0x8a5e48).box(-0.35, tip - 1.45, reach, 0.95, 0.7, 0.95, 0);
      }, (o, t) => ((o.rotation.y = m.rot + base + (shuttle(t + ph, 7, 0.4) - 0.5) * 1.5)), [0, y, 0]);
      break;
    }
    case 'conveyor': {
      const flat = Math.hypot(to[0], to[2]) || 1;
      const u: V = [to[0] / flat, 0, to[2] / flat];
      const v: V = [u[2], 0, -u[0]];
      const P = (t: number, o: number, y: number): V => [to[0] * t + v[0] * o, to[1] * t + y, to[2] * t + v[2] * o];
      const w = Math.max(0.5, m.w / 2);
      const low = Math.min(0, to[1]);
      const dir: V = [to[0] / L, to[1] / L, to[2] / L];
      const N: V = [-u[0] * dir[1], u[0] * dir[0] + u[2] * dir[2], -u[2] * dir[1]];
      sk.set(ST.STEEL, 0x26282a).poly([P(0, -w * 0.8, 0.5), P(0, w * 0.8, 0.5), P(1, w * 0.8, 0.5), P(1, -w * 0.8, 0.5)], N);
      sk.set(ST.STEEL, 0x3a3e40).poly([P(0, -w, 0.1), P(0, w, 0.1), P(1, w, 0.1), P(1, -w, 0.1)], [-N[0], -N[1], -N[2]]);
      sk.set(ST.STEEL, paint);
      for (const e of [-1, 1]) sk.beam(P(0, e * w, 0.42), P(1, e * w, 0.42), 0.12, 0.5);
      if (near) {
        const n = Math.max(1, Math.round(L / 2.2));
        for (let k = 0; k < n; k++) for (const e of [-1, 1]) sk.beam(P(k / n, e * w, -0.5), P((k + 0.5) / n, e * w, 0.2), 0.07), sk.beam(P((k + 0.5) / n, e * w, 0.2), P((k + 1) / n, e * w, -0.5), 0.07);
        for (const e of [-1, 1]) sk.beam(P(0, e * w, -0.5), P(1, e * w, -0.5), 0.1);
      }
      for (const t of legs(L)) {
        const y = to[1] * t;
        for (const e of [-1, 1]) sk.set(ST.STEEL, 0x6a7072).beam([to[0] * t + v[0] * e * (w + 0.35), low - 0.3, to[2] * t + v[2] * e * (w + 0.35)], [to[0] * t + v[0] * e * w, y + 0.2, to[2] * t + v[2] * e * w], 0.2);
      }
      // What it carries: lumps a metre and a half apart that move on by one gap and start again.
      const gap = 1.5;
      const n = Math.floor(L / gap) - 1;
      const hex = pick([0x6a625a, 0xb8a078, 0x3a3836, 0x9a8a78], r());
      if (n > 0) mover((k) => {
        for (let q = 0; q < n; q++) {
          const t = ((q + 0.35) * gap) / L;
          k.set(ST.RUBBLE, shade(hex, 0.8 + r() * 0.4)).box(...P(t, (r() - 0.5) * w * 0.5, 0.64), 0.5 + r() * 0.3, 0.26 + r() * 0.16, 0.5 + r() * 0.3);
        }
      }, (o, t) => {
        const q = ((t * 1.1 + ph) % gap + gap) % gap;
        o.position.set(dir[0] * q, dir[1] * q, dir[2] * q);
      });
      break;
    }
    case 'sparks': {
      // Someone's cutting table, a shield behind it.
      sk.set(ST.STEEL, 0x5a6064).box(0, 0.45, 0, 1.8, 0.9, 1.0);
      sk.set(ST.STEEL, 0x7a5a48).box(0, 0.98, 0, 2.2, 0.14, 0.7, 0);
      sk.set(ST.SHEET, paint).box(0, 1.1, -0.9, 2.6, 2.2, 0.08, 0);
      out.puffs.push({ p: world([0.3, 1.1, 0]), v: turn([1.8, 2.3, 0.7]), r: 1.1, kind: 'sparks', n: 26, every: 5 + r() * 4, on: 2.4, phase: ph, lit: 1 });
      break;
    }
    case 'steam': {
      // A fat valve on a pipe that comes out of the floor.
      sk.set(ST.STEEL, 0x8a9092).tube([0, -0.1, 0], [0, 1.5, 0], 0.26, 0.26, 8);
      sk.tube([0, 1.3, 0], [0.9, 1.3, 0], 0.2, 0.2, 7, 1);
      sk.set(ST.STEEL, 0xb84a38).tube([0, 1.55, 0], [0, 1.62, 0], 0.42, 0.42, 9, 3);
      sk.set(ST.STEEL, 0x6a7072).tube([0, 1.5, 0], [0, 1.75, 0], 0.08, 0.08, 5);
      sk.set(ST.CONC, 0x8a8880).box(0, 0.1, 0, 1, 0.24, 1);
      out.puffs.push({ p: world([0.95, 1.3, 0]), v: turn([1.0, 1.0, 0]), r: 0.4, kind: 'steam', n: 9, every: 7 + r() * 5, on: 4.5, phase: ph, lit });
      break;
    }
    case 'pour': {
      // A ladle in its frame tips metal into a row of moulds.
      const H = Math.max(3, m.h);
      for (const e of [-1, 1]) sk.set(ST.STEEL, paint).box(e * 1.6, H * 0.42, 0, 0.36, H * 0.84, 0.5);
      sk.set(ST.STEEL, shade(paint, 0.8)).box(0, H * 0.84, 0, 3.7, 0.4, 0.6, 0);
      sk.set(ST.STEEL, 0x4a4442).tube([0, H * 0.4, 0], [0.1, H * 0.74, 0], 0.7, 0.95, 10, 2);
      sk.glow = [2.4, 1.15, 0.3];
      sk.set(ST.PANEL, 0xffc070).disc([0.1, H * 0.735, 0], [0, 1, 0], [1, 0, 0], 0.85, 10);
      sk.beam([0.95, H * 0.72, 0], [1.15, 0.6, 0], 0.13);
      sk.set(ST.PANEL, 0xffa050).box(1.15, 0.56, 0, 0.7, 0.06, 0.7, 0);
      sk.glow = null;
      for (let k = -1; k <= 1; k++) sk.set(ST.STEEL, 0x52484a).box(1.15, 0.27, k * 1.15, 1, 0.56, 1);
      out.puffs.push({ p: world([1.15, 0.7, 0]), v: turn([0.4, 2.2, 0.2]), r: 1.3, kind: 'sparks', n: 30, every: 6, on: 6, phase: ph, lit: 1 });
      break;
    }
    case 'press': {
      const [w, d, H] = [Math.max(1.4, m.w), Math.max(1.2, m.d), Math.max(2.8, m.h)];
      sk.set(ST.STEEL, shade(paint, 0.75)).box(0, 0.5, 0, w, 1.0, d);
      for (const e of [-1, 1]) sk.set(ST.STEEL, paint).box(e * w * 0.42, H / 2, 0, w * 0.17, H, d * 0.8);
      sk.box(0, H - 0.4, 0, w, 0.9, d * 0.95, 0);
      sk.set(ST.STEEL, 0x3a3e40).tube([0, H, 0], [0, H + 0.7, 0], w * 0.2, w * 0.2, 9, 1);
      sk.glow = [1.6, 0.5, 0.12];
      sk.set(ST.PANEL, 0xff9850).box(0, 1.12, 0, w * 0.3, 0.2, d * 0.3);
      sk.glow = null;
      const drop = Math.max(0.3, H - 0.85 - 0.6 - 1.24);
      const T = 3.4 + r();
      mover((k) => {
        k.set(ST.STEEL, 0x8a9294).box(0, 0.3, 0, w * 0.62, 0.6, d * 0.7, 0);
        k.set(ST.STEEL, 0xc8ccca).tube([0, 0.6, 0], [0, 0.6 + drop, 0], w * 0.1, w * 0.1, 8);
      }, (o, t) => {
        // Down with a thump, up slowly.
        const q = (((t + ph) / T) % 1 + 1) % 1;
        o.position.set(0, -drop * (q < 0.12 ? (q / 0.12) ** 2 : q < 0.25 ? 1 : Math.max(0, 1 - (q - 0.25) / 0.45)), 0);
      }, [0, H - 0.85 - 0.6, 0]);
      break;
    }
    case 'fan': {
      const R = Math.min(m.w, m.h * 0.8) / 2;
      const y = Math.max(R + 0.35, m.h - R);
      sk.set(ST.STEEL, 0x4a5054).box(0, 0.06, 0, m.w * 0.8, 0.12, 1.1);
      for (const e of [-1, 1]) sk.beam([e * R * 0.7, 0.1, 0], [e * R * 0.86, y, 0], 0.12);
      // The drum, open at both ends.
      const n = 12;
      for (let k = 0; k < n; k++) {
        const [a, b] = [(k / n) * Math.PI * 2, ((k + 1) / n) * Math.PI * 2];
        const q = (g: number, rr: number, z: number): V => [Math.cos(g) * rr, y + Math.sin(g) * rr, z];
        const N: V = [Math.cos((a + b) / 2), Math.sin((a + b) / 2), 0];
        sk.set(ST.STEEL, paint).poly([q(a, R, -0.35), q(b, R, -0.35), q(b, R, 0.35), q(a, R, 0.35)], N);
        sk.set(ST.STEEL, shade(paint, 0.6)).poly([q(a, R * 0.94, -0.35), q(b, R * 0.94, -0.35), q(b, R * 0.94, 0.35), q(a, R * 0.94, 0.35)], [-N[0], -N[1], 0]);
        for (const z of [-0.35, 0.35]) sk.set(ST.STEEL, shade(paint, 1.2)).poly([q(a, R * 0.94, z), q(b, R * 0.94, z), q(b, R, z), q(a, R, z)], [0, 0, z]);
      }
      sk.set(ST.STEEL, 0x8a9294);
      for (const z of [-0.33, 0.33]) for (const g of [0, Math.PI / 2]) sk.beam([Math.cos(g) * -R, y + Math.sin(g) * -R, z], [Math.cos(g) * R, y + Math.sin(g) * R, z], 0.035);
      mover((k) => {
        k.set(ST.STEEL, 0x2e3234).tube([0, 0, -0.2], [0, 0, 0.2], R * 0.18, R * 0.18, 7, 3);
        for (let q = 0; q < 4; q++) {
          const a = (q / 4) * Math.PI * 2;
          const [x, z] = [Math.cos(a), Math.sin(a)];
          for (const o of [1, -1]) k.set(ST.STEEL, 0xc0c4c2).poly([[x * R * 0.15 - z * 0.08, z * R * 0.15 + x * 0.08, 0.09], [x * R * 0.88 - z * R * 0.24, z * R * 0.88 + x * R * 0.24, 0.12], [x * R * 0.88 + z * R * 0.1, z * R * 0.88 - x * R * 0.1, -0.12], [x * R * 0.15 + z * 0.08, z * R * 0.15 - x * 0.08, -0.09]], [0, 0, o]);
        }
      }, (o, t) => o.rotateZ((t + ph) * 5), [0, y, 0]);
      break;
    }
  }
  sk.at();
  sk.light = null;
  return out;
}

/** Where along a conveyor its trestles stand (0-1). */
const legs = (L: number): number[] => {
  const n = Math.max(1, Math.round(L / 9));
  return Array.from({ length: n }, (_, k) => (k + 0.6) / n);
};

/** Where a crane's runway rests, in its own frame. */
function craneFeet(m: SiteMachine): [number, number][] {
  const Z = travel(m).to[2];
  const [a, b] = [Math.min(0, Z) - 0.8, Math.max(0, Z) + 0.8];
  const n = Math.max(1, Math.round((b - a) / 9));
  return [-1, 1].flatMap((e) => Array.from({ length: n + 1 }, (_, k): [number, number] => [e * (m.w / 2 - 0.1), a + ((b - a) * k) / n]));
}

/** What of a machine the car can hit. `floor`: the ground's height under a crane out in the open (its posts); left out: it hangs in a hall. */
export function machineSolids(m: SiteMachine, floor?: number): SiteSolid[] {
  const [c, s] = [Math.cos(m.rot), Math.sin(m.rot)];
  const box = (x: number, z: number, hw: number, hd: number, h: number, low = 0): SiteSolid => ({ x: m.x + x * c + z * s, z: m.z - x * s + z * c, rot: m.rot, hw, hd, y0: m.y + low, y1: m.y + h, kind: 'machine' });
  switch (m.kind) {
    case 'crane': return floor === undefined ? [] : craneFeet(m).map(([x, z]) => box(x, z, 0.4, 0.4, -0.7, floor - m.y));
    case 'grab': return [box(0, 0, 1.3, 1.3, m.h * 0.4, -3)];
    case 'conveyor': {
      const { to, L } = travel(m);
      const flat = Math.hypot(to[0], to[2]) || 1;
      return legs(L).map((t) => ({ ...box(to[0] * t, to[2] * t, Math.max(0.5, m.w / 2) + 0.45, 0.2, to[1] * t + 0.7, Math.min(0, to[1]) - 0.3), rot: m.rot + Math.atan2(to[0] / flat, to[2] / flat) }));
    }
    case 'sparks': return [box(0, -0.2, 1.3, 0.8, 2.2)];
    case 'steam': return [box(0.2, 0, 0.6, 0.5, 1.7)];
    case 'pour': return [box(0.1, 0, 1.9, 1.7, Math.max(3, m.h))];
    case 'press': return [box(0, 0, Math.max(1.4, m.w) / 2, Math.max(1.2, m.d) / 2, m.h)];
    case 'fan': return [box(0, 0, m.w * 0.42, 0.55, m.h)];
  }
}

// ------------------------------------------------------------------ sparks and steam

const PUFF = /* glsl */ `
  uniform float uTime;
  attribute vec3 aFrom;
  attribute vec3 aGo;
  /** When it starts, how long it lives, size, scatter. */
  attribute vec4 aLife;
  /** Working hours: every, on, phase; how brightly lit. */
  attribute vec4 aWork;
  attribute vec3 aSeed;
  varying vec2 vAt;
  varying float vAge;
  varying float vLit;
  void main() {
    float t = uTime + aWork.z;
    float turn = floor((t - aLife.x) / aLife.y);
    float born = turn * aLife.y + aLife.x;
    float age = t - born;
    vAge = age / aLife.y;
    vLit = aWork.w;
    vAt = position.xy;
    float on = step(mod(born, aWork.x), aWork.y);
    vec3 r = fract(aSeed + turn * vec3(0.137, 0.311, 0.173)) * 2.0 - 1.0;
    #ifdef SPARKS
      vec3 v = aGo + r * aLife.w * vec3(1.0, 0.8, 1.0);
      vec3 p = aFrom + v * age - vec3(0.0, 4.9 * age * age, 0.0);
      vec3 q = v - vec3(0.0, 9.8 * age, 0.0);
      vec4 e = viewMatrix * vec4(p, 1.0);
      vec2 d = normalize((viewMatrix * vec4(q, 0.0)).xy + 1e-4);
      float size = aLife.z * (1.0 - vAge * 0.6) * on;
      e.xy += d * position.y * size * 3.4 + vec2(-d.y, d.x) * position.x * size;
    #else
      vec3 p = aFrom + (aGo * age + r * aLife.w * vAge) * vec3(1.0, 1.0, 1.0) + vec3(0.35, 0.5, 0.2) * age * age * 0.4;
      vec4 e = viewMatrix * vec4(p, 1.0);
      e.xy += position.xy * aLife.z * (0.35 + vAge * 1.6) * on;
    #endif
    gl_Position = projectionMatrix * e;
  }`;

let sparkMat: THREE.ShaderMaterial | null = null;
let steamMat: THREE.ShaderMaterial | null = null;

function puffMaterial(kind: Puff['kind']): THREE.ShaderMaterial {
  const uniforms = { uTime: retroUniforms.uTime, uAmbient: retroUniforms.uAmbient, uSunColor: retroUniforms.uSunColor };
  if (kind === 'sparks')
    return (sparkMat ??= new THREE.ShaderMaterial({
      uniforms, defines: { SPARKS: '' }, vertexShader: PUFF, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      fragmentShader: 'varying vec2 vAt; varying float vAge; varying float vLit; void main() { gl_FragColor = vec4(mix(vec3(1.0, 0.86, 0.5), vec3(0.9, 0.3, 0.06), vAge) * (1.0 - vAge * vAge), 1.0); }',
    }));
  return (steamMat ??= new THREE.ShaderMaterial({
    uniforms, vertexShader: PUFF, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    fragmentShader: 'uniform vec3 uAmbient; uniform vec3 uSunColor; varying vec2 vAt; varying float vAge; varying float vLit; void main() { float d = dot(vAt, vAt); if (d > 1.0) discard; vec3 l = min(vec3(1.0), uAmbient + uSunColor * 0.4 + (1.0 - vLit) * 0.5); gl_FragColor = vec4(vec3(0.9, 0.93, 0.95) * l, (1.0 - d) * 0.42 * (1.0 - vAge) * smoothstep(0.0, 0.12, vAge)); }',
  }));
}

/** All sparks and all steam of a patch as one mesh each; they move by themselves. */
export function puffMeshes(list: Puff[]): THREE.Mesh[] {
  return (['sparks', 'steam'] as const).flatMap((kind) => {
    const mine = list.filter((p) => p.kind === kind);
    if (!mine.length) return [];
    const [from, go, life, work, seed]: number[][] = [[], [], [], [], []];
    for (const p of mine) {
      const T = kind === 'sparks' ? 0.75 : 2.4;
      for (let k = 0; k < p.n; k++) {
        from.push(...p.p);
        go.push(...p.v);
        life.push((k / p.n) * T, T * (1 + (k % 3) * 0.13), kind === 'sparks' ? 0.022 : 0.5, p.r);
        work.push(p.every, p.on, p.phase, p.lit);
        seed.push((k * 0.618) % 1, (k * 0.367 + 0.2) % 1, (k * 0.791 + 0.4) % 1);
      }
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [name, a, n] of [['aFrom', from, 3], ['aGo', go, 3], ['aLife', life, 4], ['aWork', work, 4], ['aSeed', seed, 3]] as const) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(a), n));
    g.instanceCount = from.length / 3;
    const m = new THREE.Mesh(g, puffMaterial(kind));
    m.frustumCulled = false;
    m.renderOrder = 7;
    return [m];
  });
}
