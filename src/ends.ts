// The ends of a road: the public road it starts from (a T-junction), the
// gravel aprons beside it, and the service park on one. Shared by the fixed
// stages and the endless road.

import { clamp, fbm, lerp, smoothstep } from './noise';
import type { EndProp, Junction, Obstacle, Pad } from './stage';

/**
 * Heights every metre along a public road `len` long whose junction with the
 * stage road is `a` metres from its start: the land, smoothed, brought to the
 * stage road's height `y0` at the junction, no steeper than 7%.
 */
export function junctionHeights(len: number, a: number, y0: number, land: (k: number) => number, floor = -Infinity): Float32Array {
  let ys = new Float32Array(len);
  for (let k = 0; k < len; k++) ys[k] = land(k);
  const blur = (src: Float32Array, r: number) => {
    const out = new Float32Array(len);
    for (let k = 0; k < len; k++) {
      let sum = 0;
      let c = 0;
      for (let j = Math.max(0, k - r); j <= Math.min(len - 1, k + r); j++) {
        sum += src[j];
        c++;
      }
      out[k] = sum / c;
    }
    return out;
  };
  ys = blur(blur(blur(ys, 12), 12), 8);
  for (let k = 0; k < len; k++) ys[k] = lerp(y0, ys[k], smoothstep(4, 30, Math.abs(k - a)));
  for (let k = a + 1; k < len; k++) ys[k] = clamp(ys[k], ys[k - 1] - 0.07, ys[k - 1] + 0.07);
  for (let k = a - 1; k >= 0; k--) ys[k] = clamp(ys[k], ys[k + 1] - 0.07, ys[k + 1] + 0.07);
  for (let k = 0; k < len; k++) ys[k] = Math.max(ys[k], floor);
  return ys;
}

/** Height `t` at (x, z) brought to the public roads and aprons. `keep(j)`: leave
 *  this point to some other road instead of junction j. */
export function endsHeight(junctions: Junction[], pads: Pad[], x: number, z: number, t: number, keep: (j: Junction) => boolean): number {
  for (const j of junctions) {
    const ex = x - j.x;
    const ez = z - j.z;
    const along = ex * j.ux + ez * j.uz;
    if (along < -j.a - 30 || along > j.b + 30) continue;
    const perp = Math.abs(ex * j.uz - ez * j.ux);
    if (perp > j.hw + 18 || keep(j)) continue;
    const k = clamp(Math.round(along) + j.a, 0, j.ys.length - 1);
    const out = Math.max(0, along - j.b, -j.a - along);
    const w = smoothstep(j.hw + 1.2, j.hw + 16, Math.hypot(perp, out));
    t = lerp(j.ys[k], t, w);
  }
  for (const p of pads) {
    const ex = x - p.cx;
    const ez = z - p.cz;
    const u = Math.abs(ex * p.ux + ez * p.uz) - p.hl;
    const v = Math.abs(ex * p.uz - ez * p.ux) - p.hd;
    const out = Math.hypot(Math.max(0, u), Math.max(0, v));
    if (out > 12) continue;
    t = lerp(p.y, t, smoothstep(0, 12, out));
  }
  return t;
}

/** 0..1: how much (x, z) is on a gravel apron (soft, ragged edge). */
export function padWeight(pads: Pad[], seed: number, x: number, z: number): number {
  let k = 0;
  for (const p of pads) {
    const ex = x - p.cx;
    const ez = z - p.cz;
    const u0 = Math.abs(ex * p.ux + ez * p.uz) - p.hl;
    const v0 = Math.abs(ex * p.uz - ez * p.ux) - p.hd;
    if (u0 > 3 || v0 > 3) continue;
    const rag = fbm(x / 6, z / 6, seed + 131, 2) * 1.5;
    k = Math.max(k, smoothstep(1.5, -0.5, Math.max(u0 - rag, v0 - rag)));
  }
  return k;
}

/** On the tarmac of a public road? */
export function onJunctionOf(junctions: Junction[], x: number, z: number, pad: number): boolean {
  for (const j of junctions) {
    const ex = x - j.x;
    const ez = z - j.z;
    const along = ex * j.ux + ez * j.uz;
    if (along >= -j.a && along <= j.b && Math.abs(ex * j.uz - ez * j.ux) < j.hw + pad) return true;
  }
  return false;
}

/** Team tents along the back of a service park, each with its van and car in front; flags along the road. */
export function dressService(p: Pad, rng: () => number, put: (kind: EndProp['kind'], x: number, z: number, rot: number) => void, solid: (o: Obstacle) => void): void {
  // Away from the road, and facing it.
  const face = p.face;
  const ox = -Math.sin(face);
  const oz = -Math.cos(face);
  const at = (u: number, v: number) => ({ x: p.cx + p.ux * u + ox * v, z: p.cz + p.uz * u + oz * v });
  for (let u = -p.hl + 6; u <= p.hl - 6; u += 12) {
    const t = at(u, p.hd - 4);
    put('tent', t.x, t.z, face);
    solid({ x: t.x, z: t.z, r: 2.6, kind: 'post', scale: 1, h: 3, box: { cx: t.x, cz: t.z, ux: Math.cos(face), uz: -Math.sin(face), hw: 2.6, hd: 2.6 } });
    const v = at(u + 3.8, p.hd - 9.5);
    put('van', v.x, v.z, face + Math.PI / 2);
    solid({ x: v.x, z: v.z, r: 1.2, kind: 'house', scale: 1, h: 2.6, box: { cx: v.x, cz: v.z, ux: Math.cos(face + Math.PI / 2), uz: -Math.sin(face + Math.PI / 2), hw: 1.05, hd: 2.7 } });
    if (rng() < 0.7) {
      const c = at(u - 2.5, p.hd - 9);
      put('car', c.x, c.z, face + (rng() - 0.5) * 0.4);
      solid({ x: c.x, z: c.z, r: 1, kind: 'house', scale: 1, h: 1.4, box: { cx: c.x, cz: c.z, ux: Math.cos(face), uz: -Math.sin(face), hw: 0.95, hd: 2.1 } });
    }
  }
  for (let u = -p.hl + 2; u <= p.hl - 2; u += 9) {
    const f = at(u, -p.hd + 1.5);
    put('flag', f.x, f.z, face);
    solid({ x: f.x, z: f.z, r: 0.12, kind: 'post', scale: 1 });
  }
}
