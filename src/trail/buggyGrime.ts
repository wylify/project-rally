// Mud, dust and wear on the Baja Bug, the way the rally cars get theirs
// (cars/paint.ts `weather`): painted once into a canvas, livery-free, and laid
// over the paint. The bug's paint is a palette (liveries.ts), so the dirt can't
// go in the same texture: it is a second, small atlas of its own, reached by a
// second set of texture coordinates (`aGrime`), and the paint shader mixes it
// in (retroMaterial `grime`). Every livery and every `setColors` wears the same
// dirt; crash scuffs (vertex colours) still show through it.
//
// Each triangle is projected onto one view of the car by the way it faces:
// side, top, front, rear or underneath, like the rally car's atlas. Wheels have
// a view of their own (a muddy sidewall and rim) and a band for the tread.

import * as THREE from 'three';
import { BUGGY_LAYOUT } from './buggyParts';

/** Atlas size at full detail (ULTRA LOW: half). */
export const W = 512;
export const H = 256;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where each view is in the atlas (full-size pixels). */
export const RECT = {
  sideL: { x: 0, y: 0, w: 256, h: 96 },
  sideR: { x: 256, y: 0, w: 256, h: 96 },
  top: { x: 0, y: 96, w: 256, h: 80 },
  front: { x: 256, y: 96, w: 128, h: 80 },
  rear: { x: 384, y: 96, w: 128, h: 80 },
  under: { x: 0, y: 176, w: 128, h: 80 },
  wheel: { x: 128, y: 176, w: 128, h: 80 },
  tread: { x: 256, y: 176, w: 128, h: 80 },
  /** No dirt: the crew and the seats. */
  clean: { x: 384, y: 176, w: 128, h: 80 },
} satisfies Record<string, Box>;

type View = keyof typeof RECT;

const L = BUGGY_LAYOUT;
const Z0 = L.zMin - 0.05;
const Z1 = L.zMax + 0.05;
const Y0 = -0.7;
const Y1 = 1.3;
const HALF = 1.1;
/** Wheel centres (body space) and the radius the fenders arch over. */
const WHEEL_Y = L.mountY - L.restDrop;
const WHEEL_Z = [L.frontZ, L.rearZ];
const TYRE = L.wheelRadius;

/** Body-space point to pixel, per view (x left/right is +x/-x; y up). */
export const TO: Record<'sideL' | 'sideR' | 'top' | 'front' | 'rear', (a: number, b: number) => [number, number]> = {
  // Seen from the left (+x): the nose (zMax) on the left of the picture.
  sideL: (z, y) => [RECT.sideL.x + ((Z1 - z) / (Z1 - Z0)) * RECT.sideL.w, RECT.sideL.y + ((Y1 - y) / (Y1 - Y0)) * RECT.sideL.h],
  sideR: (z, y) => [RECT.sideR.x + ((z - Z0) / (Z1 - Z0)) * RECT.sideR.w, RECT.sideR.y + ((Y1 - y) / (Y1 - Y0)) * RECT.sideR.h],
  top: (z, x) => [RECT.top.x + ((z - Z0) / (Z1 - Z0)) * RECT.top.w, RECT.top.y + ((HALF - x) / (2 * HALF)) * RECT.top.h],
  front: (x, y) => [RECT.front.x + ((x + HALF) / (2 * HALF)) * RECT.front.w, RECT.front.y + ((Y1 - y) / (Y1 - Y0)) * RECT.front.h],
  rear: (x, y) => [RECT.rear.x + ((HALF - x) / (2 * HALF)) * RECT.rear.w, RECT.rear.y + ((Y1 - y) / (Y1 - Y0)) * RECT.rear.h],
};

/** Wheel space (axle along x, centre at 0): the side picture is y, z round the hub. */
const wheelPx = (y: number, z: number): [number, number] => {
  const r = RECT.wheel;
  const k = (Math.min(r.w, r.h) / 2 - 1) / (TYRE + 0.02);
  return [r.x + r.w / 2 + z * k, r.y + r.h / 2 - y * k];
};

/** Wet and dry dirt, as on the rally cars. */
const mud = (a: number) => `rgba(84,66,46,${a.toFixed(3)})`;
const dust = (a: number) => `rgba(156,136,106,${a.toFixed(3)})`;

type Ctx = CanvasRenderingContext2D;

function clipped(ctx: Ctx, r: Box, draw: () => void): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  draw();
  ctx.restore();
}

function paint(ctx: Ctx): void {
  let n = 4241;
  const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
  const blob = (x: number, y: number, w: number, h: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, (rnd() - 0.5) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  };
  const speckle = (r: Box, count: number, colour: string, size: number) => {
    ctx.fillStyle = colour;
    for (let i = 0; i < count; i++) ctx.fillRect(r.x + rnd() * r.w, r.y + rnd() * r.h, size * (0.4 + rnd()), size * (0.4 + rnd()) * 0.6);
  };
  const vgrad = (r: Box, y0: number, y1: number, stops: [number, string][]) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    for (const [t, c] of stops) g.addColorStop(t, c);
    ctx.fillStyle = g;
    ctx.fillRect(r.x, Math.min(y0, y1), r.w, Math.abs(y1 - y0));
  };
  const scratches = (r: Box, count: number) => {
    for (let i = 0; i < count; i++) {
      const x = r.x + rnd() * r.w;
      const y = r.y + rnd() * r.h;
      const l = 2 + rnd() * 10;
      const a = (rnd() - 0.5) * 0.5;
      ctx.strokeStyle = rnd() < 0.7 ? 'rgba(236,232,222,0.3)' : 'rgba(20,18,16,0.35)';
      ctx.lineWidth = 0.3 + rnd() * 0.3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
  };

  // Paint grain and a thin film of dust over every view.
  for (const v of ['sideL', 'sideR', 'top', 'front', 'rear'] as const) {
    const r = RECT[v];
    clipped(ctx, r, () => {
      ctx.fillStyle = dust(0.07);
      ctx.fillRect(r.x, r.y, r.w, r.h);
      speckle(r, (r.w * r.h) / 9, 'rgba(0,0,0,0.06)', 0.8);
      speckle(r, (r.w * r.h) / 10, dust(0.14), 0.9);
    });
  }

  for (const side of ['sideL', 'sideR'] as const) {
    const r = RECT[side];
    const T = TO[side];
    clipped(ctx, r, () => {
      // Dust low down, wet mud along the boards and the bottom of the shell.
      vgrad(r, T(0, 0.35)[1], T(0, -0.55)[1], [[0, dust(0)], [0.4, dust(0.2)], [0.75, mud(0.38)], [1, mud(0.7)]]);
      // The engine end collects the most: it sits in the dust behind the car.
      const [xa] = T(L.zMin, 0);
      const [xb] = T(-0.6, 0);
      const gh = ctx.createLinearGradient(xa, 0, xb, 0);
      gh.addColorStop(0, dust(0.34));
      gh.addColorStop(1, dust(0));
      ctx.fillStyle = gh;
      const [, y0] = T(0, 0.75);
      const [, y1] = T(0, -0.6);
      ctx.fillRect(Math.min(xa, xb), y0, Math.abs(xb - xa), y1 - y0);
      for (const wz of WHEEL_Z) {
        // Spray off the tyre: thrown back and up over the fender and the
        // board behind it, dense near the wheel, thinning out behind.
        for (let i = 0; i < 1300; i++) {
          const t = Math.pow(rnd(), 1.5);
          const z = wz - TYRE * 0.7 - t * 1.25;
          if (z < Z0) continue;
          const y = WHEEL_Y - 0.15 + Math.pow(rnd(), 1.3) * (0.25 + 0.65 * (1 - t));
          const [x, py] = T(z, y);
          const sz = 0.25 + rnd() * 0.9 * (1 - t * 0.7);
          ctx.fillStyle = rnd() < 0.75 ? mud(0.2 + 0.55 * (1 - t) * rnd()) : dust(0.35);
          ctx.fillRect(x - sz, py, sz * (1.5 + rnd() * 2), sz);
        }
        // Splashed onto the fender in front of the tyre, low down.
        for (let i = 0; i < 140; i++) {
          const [x, py] = T(wz + 0.15 + rnd() * 0.5, WHEEL_Y - 0.15 + rnd() * 0.45);
          blob(x, py, 0.3 + rnd() * 1.2, 0.25 + rnd() * 0.8, mud(0.2 + rnd() * 0.4));
        }
        // Caked round the fender lip, heaviest on its trailing side.
        for (let i = 0; i < 300; i++) {
          const a = Math.PI * rnd();
          if (Math.cos(a) > -0.2 && rnd() < 0.8) continue;
          const rad = TYRE + 0.04 + Math.pow(rnd(), 2.5) * 0.16;
          const [x, py] = T(wz + Math.cos(a) * rad, WHEEL_Y + Math.sin(a) * rad);
          blob(x, py, 0.3 + rnd() * 1.1, 0.25 + rnd() * 0.7, mud(0.35 + rnd() * 0.45));
        }
      }
      // Clods along the running board.
      for (let i = 0; i < 80; i++) {
        const [x, py] = T(-0.9 + rnd() * 1.8, -0.5 + rnd() * 0.18);
        blob(x, py, 0.5 + rnd() * 1.6, 0.4 + rnd() * 0.9, mud(0.45 + rnd() * 0.4));
      }
      // Stone chips on the nose, scratches along the doors (brush and branches).
      for (let i = 0; i < 34; i++) {
        const [x, py] = T(L.zMax - Math.pow(rnd(), 2) * 1.0, -0.4 + rnd() * 0.75);
        blob(x, py, 0.2 + rnd() * 0.2, 0.15 + rnd() * 0.15, rnd() < 0.5 ? 'rgba(206,206,200,0.55)' : 'rgba(40,40,44,0.6)');
      }
      const [x0, y0s] = T(L.zMax - 0.4, 0.55);
      const [x1, y1s] = T(L.zMin + 0.4, -0.25);
      scratches({ x: Math.min(x0, x1), y: y0s, w: Math.abs(x1 - x0), h: y1s - y0s }, 26);
    });
  }

  // Top: dust settling on the flat panels, worst on the engine lid; chips on
  // the nose.
  clipped(ctx, RECT.top, () => {
    const r = RECT.top;
    const T = TO.top;
    const [xa] = T(L.zMin, 0);
    const [xb] = T(L.zMax, 0);
    const g = ctx.createLinearGradient(xa, 0, xb, 0);
    g.addColorStop(0, dust(0.55));
    g.addColorStop(0.3, dust(0.2));
    g.addColorStop(0.7, dust(0.08));
    g.addColorStop(1, dust(0.24));
    ctx.fillStyle = g;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    for (let i = 0; i < 500; i++) {
      const [x, y] = T(Z0 + rnd() * (Z1 - Z0), (rnd() - 0.5) * 2.1);
      blob(x, y, 0.3 + rnd() * 1.4, 0.2 + rnd() * 0.6, dust(0.05 + rnd() * 0.14));
    }
    for (let i = 0; i < 40; i++) {
      const [x, y] = T(L.zMax - Math.pow(rnd(), 2.2) * 0.6, (rnd() - 0.5) * 1.7);
      blob(x, y, 0.15 + rnd() * 0.2, 0.15 + rnd() * 0.15, 'rgba(210,210,204,0.5)');
    }
    // Mud flung up onto the fender tops.
    for (const wz of WHEEL_Z)
      for (const s of [1, -1])
        for (let i = 0; i < 60; i++) {
          const [x, y] = T(wz - rnd() * 0.7, s * (0.8 + rnd() * 0.25));
          blob(x, y, 0.3 + rnd() * 0.9, 0.3 + rnd() * 0.6, mud(0.2 + rnd() * 0.35));
        }
  });
  // Front: chips and bugs over the nose, grime under the bull bar.
  clipped(ctx, RECT.front, () => {
    const r = RECT.front;
    const T = TO.front;
    vgrad(r, T(0, 0.15)[1], T(0, -0.6)[1], [[0, dust(0)], [0.6, dust(0.26)], [1, mud(0.5)]]);
    for (let i = 0; i < 70; i++) {
      const [x, y] = T((rnd() - 0.5) * 2, -0.45 + Math.pow(rnd(), 1.5) * 0.9);
      blob(x, y, 0.2 + rnd() * 0.25, 0.15 + rnd() * 0.15, rnd() < 0.5 ? 'rgba(210,210,204,0.5)' : 'rgba(70,62,40,0.6)');
    }
  });
  // Rear: the dust cloud the car drags behind it settles on the tail and the bare engine.
  clipped(ctx, RECT.rear, () => {
    const r = RECT.rear;
    const T = TO.rear;
    vgrad(r, T(0, 0.9)[1], T(0, -0.6)[1], [[0, dust(0.3)], [0.4, dust(0.5)], [0.75, mud(0.55)], [1, mud(0.8)]]);
    for (let i = 0; i < 800; i++) {
      const [x, y] = T((rnd() - 0.5) * 2.1, -0.55 + Math.pow(rnd(), 1.6) * 1.2);
      blob(x, y, 0.2 + rnd() * 0.8, 0.2 + rnd() * 0.5, rnd() < 0.6 ? mud(0.2 + rnd() * 0.4) : dust(0.32));
    }
    scratches(r, 10);
  });
  // Underneath: caked.
  clipped(ctx, RECT.under, () => {
    const r = RECT.under;
    ctx.fillStyle = mud(0.72);
    ctx.fillRect(r.x, r.y, r.w, r.h);
    for (let i = 0; i < 160; i++) blob(r.x + rnd() * r.w, r.y + rnd() * r.h, 1 + rnd() * 4, 1 + rnd() * 3, rnd() < 0.5 ? mud(0.5) : dust(0.3));
  });
  // A wheel from the side: mud on the sidewall and splashed over the rim,
  // the hub cleaner.
  clipped(ctx, RECT.wheel, () => {
    const r = RECT.wheel;
    const [cx, cy] = wheelPx(0, 0);
    const k = wheelPx(0, 1)[0] - cx;
    const g = ctx.createRadialGradient(cx, cy, 0.12 * k, cx, cy, (TYRE + 0.02) * k);
    g.addColorStop(0, dust(0.18));
    g.addColorStop(0.5, dust(0.38));
    g.addColorStop(0.6, mud(0.5));
    g.addColorStop(0.8, dust(0.6));
    g.addColorStop(1, mud(0.8));
    ctx.fillStyle = g;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    for (let i = 0; i < 260; i++) {
      const a = rnd() * Math.PI * 2;
      const rad = (0.22 + Math.pow(rnd(), 0.6) * 0.3) * k;
      blob(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 0.5 + rnd() * 1.8, 0.4 + rnd() * 1.2, mud(0.4 + rnd() * 0.45));
    }
  });
  // The tread: packed with mud in patches.
  clipped(ctx, RECT.tread, () => {
    const r = RECT.tread;
    ctx.fillStyle = mud(0.42);
    ctx.fillRect(r.x, r.y, r.w, r.h);
    for (let i = 0; i < 200; i++) blob(r.x + rnd() * r.w, r.y + rnd() * r.h, 1 + rnd() * 4, 1 + rnd() * 3, rnd() < 0.6 ? mud(0.45) : dust(0.35));
  });
}

const atlases = new Map<boolean, THREE.CanvasTexture>();

/** The dirt atlas, painted once per detail level and shared by every bug
 *  (about 0.5 MB at full detail; kept for the session). */
export function grimeTexture(low: boolean): THREE.CanvasTexture {
  let texture = atlases.get(low);
  if (texture) return texture;
  const k = low ? 0.5 : 1;
  const c = document.createElement('canvas');
  c.width = W * k;
  c.height = H * k;
  const ctx = c.getContext('2d')!;
  ctx.scale(k, k);
  paint(ctx);
  texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  // Outlives any one model (main.ts disposeGroup skips it).
  texture.userData.keep = true;
  atlases.set(low, texture);
  return texture;
}

const inset = (r: Box, px: [number, number]): [number, number] => [
  Math.min(r.x + r.w - 1.5, Math.max(r.x + 1.5, px[0])) / W,
  1 - Math.min(r.y + r.h - 1.5, Math.max(r.y + 1.5, px[1])) / H,
];

const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const vc = new THREE.Vector3();
const nrm = new THREE.Vector3();

/**
 * Adds `aGrime` to a body part: each triangle takes the view it faces most.
 * `at` is where the part's pivot sits in body space (its mesh position).
 * `clean`: no dirt at all (the crew).
 */
export function addBodyGrime(geo: THREE.BufferGeometry, at: THREE.Vector3, clean = false): void {
  const pos = geo.getAttribute('position');
  const out = new Float32Array(pos.count * 2);
  for (let t = 0; t + 2 < pos.count; t += 3) {
    va.fromBufferAttribute(pos, t).add(at);
    vb.fromBufferAttribute(pos, t + 1).add(at);
    vc.fromBufferAttribute(pos, t + 2).add(at);
    nrm.subVectors(vc, vb).cross(vb.clone().sub(va)).normalize();
    // (Winding: Mesher faces look out; either sign works for the choice below.)
    const ax = Math.abs(nrm.x);
    const ay = Math.abs(nrm.y);
    const az = Math.abs(nrm.z);
    let view: View;
    if (clean) view = 'clean';
    else if (ax >= Math.max(ay, az) * 0.85) view = 'sideL';
    else if (ay >= az) view = 'top';
    else view = 'front';
    // Which side, end or face: by the triangle's own centre, so it never
    // straddles two pictures. Flat faces low down are the floor.
    const cx = (va.x + vb.x + vc.x) / 3;
    const cy = (va.y + vb.y + vc.y) / 3;
    const cz = (va.z + vb.z + vc.z) / 3;
    if (view === 'sideL' && cx < 0) view = 'sideR';
    else if (view === 'top' && cy < -0.2) view = 'under';
    else if (view === 'front' && cz < 0) view = 'rear';
    const v = view;
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? va : k === 1 ? vb : vc;
      let px: [number, number];
      if (v === 'sideL' || v === 'sideR') px = TO[v](p.z, p.y);
      else if (v === 'top') px = TO.top(p.z, p.x);
      else if (v === 'front' || v === 'rear') px = TO[v](p.x, p.y);
      else px = [RECT[v].x + RECT[v].w / 2 + p.x * 20, RECT[v].y + RECT[v].h / 2 + p.z * 15];
      const uv = inset(RECT[v], px);
      out[(t + k) * 2] = uv[0];
      out[(t + k) * 2 + 1] = uv[1];
    }
  }
  geo.setAttribute('aGrime', new THREE.BufferAttribute(out, 2));
}

/** Adds `aGrime` to the wheel (axle along x, centre at 0): sides take the
 *  wheel picture, the tread its band. */
export function addWheelGrime(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position');
  const out = new Float32Array(pos.count * 2);
  for (let t = 0; t + 2 < pos.count; t += 3) {
    va.fromBufferAttribute(pos, t);
    vb.fromBufferAttribute(pos, t + 1);
    vc.fromBufferAttribute(pos, t + 2);
    nrm.subVectors(vc, vb).cross(vb.clone().sub(va)).normalize();
    const side = Math.abs(nrm.x) > 0.6;
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? va : k === 1 ? vb : vc;
      const r = RECT.tread;
      const uv = side ? inset(RECT.wheel, wheelPx(p.y, p.z)) : inset(r, [r.x + r.w / 2 + p.x * 200, r.y + ((Math.atan2(p.z, p.y) / Math.PI + 1) / 2) * r.h]);
      out[(t + k) * 2] = uv[0];
      out[(t + k) * 2 + 1] = uv[1];
    }
  }
  geo.setAttribute('aGrime', new THREE.BufferAttribute(out, 2));
}
