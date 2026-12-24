// The floors of generated works, painted at load time: one seamless picture
// per floor kind (siteTypes.ts `FloorKind`) as the layers of a texture array,
// so that all of them share one material and none bleeds into the next.

import * as THREE from 'three';
import { clamp } from './noise';
import { hash, pfbm, pnoise, ridged, smoothstep, worley } from './textures';
import type { FloorKind } from './siteTypes';

export const FLOOR_KINDS: FloorKind[] = ['slab', 'polished', 'broken', 'gravel', 'cinder', 'dirt', 'sand', 'coal', 'plate', 'grating', 'cobbles', 'tarmac'];
/** Layers past the floor kinds: boards of old mills, white tiles of a fish hall, snow, grass. */
export const MORE = { WOOD: 12, TILES: 13, SNOW: 14, GRASS: 15 } as const;
export const layerOf = (k: FloorKind): number => (k === 'grass' ? MORE.GRASS : FLOOR_KINDS.indexOf(k));
const LAYERS = 16;
/** Metres one repeat of each layer covers. */
export const FLOOR_SIZE = [5, 6, 5, 3.4, 3.6, 4.4, 5, 3.4, 4, 2.4, 3, 6, 3, 2.4, 5, 3.6];
/** How loose each is: a looser one creeps over the edge of a firmer one. */
export const LOOSE = [0, 0, 1, 5, 6, 4, 7, 8, 0, 0, 0, 0, 0, 0, 9, 3];

type C3 = [number, number, number];
const N = 256;
const hex = (h: number, k = 1): C3 => [(((h >> 16) & 255) / 255) * k, (((h >> 8) & 255) / 255) * k, ((h & 255) / 255) * k];
const mix = (a: C3, b: C3, t: number): C3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: C3, k: number): C3 => [a[0] * k, a[1] * k, a[2] * k];
/** Distance to the nearest line of a grid of `n` cells, in cells. */
const line = (u: number, n: number) => Math.abs(((u * n + 0.5) % 1) - 0.5);

/** What a spot of a layer looks like, before the material doubles it (`texGain`). */
function spot(k: number, u: number, v: number, x: number, y: number, w: number[]): C3 {
  const grit = hash(x, y, 7 + k) - 0.5;
  const soft = pfbm(u, v, 3, 60 + k, 4) - 0.5;
  switch (k) {
    case 0: { // Cast floor: big bays with tarred joints, hairline cracks, trowel marks.
      let c = mix(hex(0x9b968c), hex(0x837e76), clamp(0.5 + soft * 1.7, 0, 1));
      c = mul(c, 1 + grit * 0.07 + (pfbm(u, v, 14, 31, 3) - 0.5) * 0.12);
      const crack = ridged(u, v, 3, 91, 4);
      if (crack > 0.875 && pnoise(u * 3, v * 3, 3, 17) > 0.5) c = mul(c, 0.82);
      const j = Math.min(line(u, 1), line(v, 1)) * 5;
      return mul(c, j < 0.035 ? 0.42 : j < 0.075 ? 1.13 : 1);
    }
    case 1: { // Polished: smooth, sealed, a light sheen of its own, fine saw cuts.
      const c = mul(mix(hex(0x7f8f92), hex(0x74858a), clamp(0.5 + soft * 1.2, 0, 1)), 1 + grit * 0.025);
      return mul(c, Math.min(line(u, 2), line(v, 2)) * 3 < 0.022 ? 0.66 : 1);
    }
    case 2: { // Broken slab: plates at odds with each other, the bed showing in the gaps.
      worley(u, v, 5, 41, w);
      const gap = w[1] - w[0];
      const bed = mul(mix(hex(0x5f5344), hex(0x74685a), clamp(0.5 + soft * 2, 0, 1)), 1 + grit * 0.35);
      const top = mul(hex(0x928c80), 0.82 + w[2] * 0.3 + soft * 0.3 + grit * 0.1);
      const e = gap - 0.02 - 0.09 * pnoise(u * 16, v * 16, 16, 5);
      return e < 0 || w[2] > 0.92 ? bed : e < 0.05 ? mul(top, 1.16) : top;
    }
    case 3: { // Gravel.
      worley(u, v, 34, 12, w);
      const s = mix(hex(0x9a9184), hex(0x6f675e), w[2]);
      return mul(s, (1.18 - w[0] * 0.75) * (0.92 + soft * 0.4) + grit * 0.06);
    }
    case 4: { // Cinder: red-brown burnt bits in black ash.
      worley(u, v, 26, 77, w);
      const s = w[2] > 0.86 ? hex(0x6c4a3e) : w[2] > 0.5 ? hex(0x584a45) : hex(0x4c4543);
      return mul(s, 1.08 - w[0] * 0.5 + soft * 0.6 + grit * 0.14);
    }
    case 5: { // Trodden dirt with a few stones and dried ruts.
      const c = mul(mix(hex(0x7a6248), hex(0x5e4a37), clamp(0.5 + soft * 2, 0, 1)), 1 + grit * 0.13 + (pfbm(u, v, 12, 44, 3) - 0.5) * 0.35);
      worley(u, v, 13, 52, w);
      return w[0] < 0.08 + w[2] * 0.14 && w[2] > 0.72 ? mix(c, mul(hex(0x84705a), 1.12 - w[0] * 1.6), 0.55) : c;
    }
    case 6: { // Moulding sand, raked and trodden.
      const wave = Math.sin((v * 22 + pfbm(u, v, 4, 8, 3) * 3) * Math.PI * 2) * 0.5;
      return mul(mix(hex(0xb89c6c), hex(0x9a7e54), clamp(0.5 + soft * 1.6, 0, 1)), 1 + wave * 0.06 * smoothstep(0.35, 0.65, pnoise(u * 4, v * 4, 4, 3)) + grit * 0.1);
    }
    case 7: { // Coal: black, with bright facets.
      worley(u, v, 22, 19, w);
      const f = w[2] > 0.9 ? 2.3 : 1;
      return mul(hex(0x35363a), f * (1.35 - w[0] * 1.1) + soft * 0.5 + grit * 0.12);
    }
    case 8: { // Steel plates, two by one metre and a half, with rows of tears and rivets at the edge.
      const row = Math.floor(v * 3);
      const uu = (u * 2 + (row % 2) * 0.5) % 1;
      const id = hash(Math.floor(u * 2 + (row % 2) * 0.5) % 2, row, 3);
      let c = mul(mix(hex(0x6c7072), hex(0x7c6656), clamp(id * 0.7 + soft * 1.4, 0, 1)), 0.92 + id * 0.14 + grit * 0.07);
      const [ex, ey] = [Math.min(uu, 1 - uu) * 2, Math.min((v * 3) % 1, 1 - ((v * 3) % 1)) * 1.333];
      if (Math.min(ex, ey) < 0.02) return mul(c, 0.4);
      // Chequer pattern.
      const [a, b] = [(u * 32) % 1, (v * 32) % 1];
      const odd = (Math.floor(u * 32) + Math.floor(v * 32)) % 2;
      const t = odd ? Math.abs(a + b - 1) : Math.abs(a - b);
      if (t < 0.22 && a > 0.18 && a < 0.82) c = mul(c, 1.2);
      if (Math.min(ex, ey) < 0.12 && hash(Math.floor(uu * 10), Math.floor(((v * 3) % 1) * 7), 5) > 0.35 && ((uu * 10) % 1) < 0.35 && ((((v * 3) % 1) * 7) % 1) < 0.4) c = mul(c, 0.7);
      return c;
    }
    case 9: { // Grating: bars over the dark.
      const [a, b] = [(u * 32) % 1, (v * 10) % 1];
      const frame = Math.min(line(u, 2), line(v, 2)) * 1.2 < 0.035;
      if (frame) return mul(hex(0x7c8284), 1 + grit * 0.08);
      return a < 0.36 ? mul(hex(0x80868a), 0.95 + soft * 0.4) : b < 0.22 ? mul(hex(0x6a7074), 0.9) : hex(0x24282b);
    }
    case 10: { // Cobbles in bows, dark joints, worn heads.
      const row = Math.floor((v + Math.sin(u * Math.PI * 2) * 0.012) * 16);
      const vv = ((v + Math.sin(u * Math.PI * 2) * 0.012) * 16) % 1;
      const s = u * 14 + (((row % 2) + 2) % 2) * 0.5;
      const uu = s % 1;
      const id = hash(Math.floor(s) % 14, ((row % 16) + 16) % 16, 23);
      const e = Math.min(uu, 1 - uu, (vv + 1) % 1, 1 - ((vv + 1) % 1));
      if (e < 0.1) return mul(hex(0x4c463e), 1 + grit * 0.3);
      return mul(mix(hex(0x8c857c), hex(0x6e6a6c), id), (0.72 + 0.42 * smoothstep(0.08, 0.4, e)) * (0.9 + id * 0.2) + soft * 0.3 + grit * 0.06);
    }
    case 11: { // Tarmac, patched and sealed.
      let c = mul(hex(0x5c5d60), 1 + soft * 0.5 + grit * 0.22);
      // (One long patch where a trench was dug: more of them would lie there as a checkerboard.)
      if (v > 0.18 && v < 0.27) c = mul(c, u % 0.5 < 0.006 || v < 0.186 || v > 0.264 ? 0.7 : 0.9);
      const crack = ridged(u, v, 4, 33, 4);
      if (crack > 0.875) c = mul(c, 0.72);
      return c;
    }
    case 12: { // Old boards, oiled dark, nailed.
      const row = Math.floor(v * 14);
      const id = hash(row, 0, 61);
      const s = (u * 2 + id * 2) % 2;
      const e = Math.min((v * 14) % 1, 1 - ((v * 14) % 1));
      const grain = pnoise(u * 6, v * 90, 6, 88, 90) - 0.5;
      const c = mul(mix(hex(0x86684a), hex(0x65492f), hash(row, Math.floor(s), 62)), 1 + grain * 0.35 + soft * 0.5);
      if (e < 0.07 || Math.abs((s % 1) - 0.5) < 0.008) return mul(c, 0.42);
      const q = Math.abs((s % 1) - 0.5);
      return q > 0.022 && q < 0.032 && Math.min(Math.abs(((v * 14) % 1) - 0.28), Math.abs(((v * 14) % 1) - 0.72)) < 0.06 ? mul(c, 0.62) : c;
    }
    case 13: { // White tiles, a cracked one here and there.
      const e = Math.min(line(u, 8), line(v, 8));
      const id = hash(Math.floor(u * 8), Math.floor(v * 8), 71);
      if (e < 0.05) return hex(0x7c8480);
      return mul(id > 0.94 ? hex(0x8c9896) : hex(0xaab4b0), 0.92 + id * 0.1 + soft * 0.35 + grit * 0.02);
    }
    case 14: // Snow.
      return mul(hex(0xb4bcc6), 0.94 + soft * 0.24 + grit * 0.04);
    default: { // Grass and weeds between stones.
      const t = pfbm(u, v, 18, 21, 3);
      return mul(mix(hex(0x5c6640), hex(0x4a5636), t), 0.75 + t * 0.55 + soft * 0.5 + grit * 0.25);
    }
  }
}

let made: THREE.DataArrayTexture | null = null;

/** All floors as one texture array (painted once, kept for the session). */
export function groundTexture(): THREE.DataArrayTexture {
  if (made) return made;
  const d = new Uint8Array(N * N * 4 * LAYERS);
  const w = [0, 0, 0];
  let o = 0;
  for (let k = 0; k < LAYERS; k++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const c = spot(k, x / N, y / N, x, y, w);
        for (const q of c) d[o++] = clamp(q, 0, 1) * 255;
        d[o++] = 255;
      }
  const t = new THREE.DataArrayTexture(d, N, N, LAYERS);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  t.userData.keep = true;
  t.needsUpdate = true;
  return (made = t);
}
