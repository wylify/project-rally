// The Baja Bug's paint: one colour input (BuggyColors), the shades derived from
// it, and a few ready-made liveries. Every painted vertex of the model looks up
// one slot of a small palette texture, so repainting is a matter of rewriting
// that texture: no geometry is rebuilt, and crash scuffs (vertex colours) stay.

import * as THREE from 'three';
import type { BuggyColors } from './types';

export interface BuggyLivery {
  id: string;
  name: string;
  colors: BuggyColors;
}

/** Append-only: a saved choice is an index into this list. The first is the default. */
export const BUGGY_LIVERIES: BuggyLivery[] = [
  { id: 'tangerine', name: 'TANGERINE', colors: { body: 0xee6a14, accent: 0xf4e9cb, stripe: 0x167f8c, wheel: 0xf2efe4, cage: 0x24252b } },
  { id: 'lagoon', name: 'LAGOON', colors: { body: 0x1b9fae, accent: 0xf3eedd, stripe: 0xf0642a, wheel: 0xf3eedd, cage: 0x20252a } },
  { id: 'lemon', name: 'LEMON DROP', colors: { body: 0xf4c31a, accent: 0x2a2b30, stripe: 0xd93a22, wheel: 0x3a3c43, cage: 0x1c1d21 } },
  { id: 'cherry', name: 'CHERRY BOMB', colors: { body: 0xc81f2c, accent: 0xf1f1ee, stripe: 0x1d3f8f, wheel: 0xe0a52c, cage: 0x1e1e22 } },
  { id: 'grape', name: 'NIGHT GRAPE', colors: { body: 0x5b3aa6, accent: 0x9fd83a, stripe: 0xf5f0ff, wheel: 0x9fd83a, cage: 0x1b1a22 } },
];

export const DEFAULT_BUGGY_COLORS: BuggyColors = BUGGY_LIVERIES[0].colors;

const shade = (hex: number, k: number): number => new THREE.Color(hex).multiplyScalar(k).getHex();

/** Lighter for dark colours, so a black cage still shows its details. */
const lift = (hex: number, by: number): number => {
  const add = (shift: number) => Math.min(255, ((hex >> shift) & 255) + by) << shift;
  return add(16) | add(8) | add(0);
};

/**
 * The palette slots. The first group follows the livery; the rest is the same
 * on every bug (rubber, metal, glass, crew).
 */
export const enum Slot {
  Body,
  BodyDark,
  Accent,
  AccentDark,
  Stripe,
  Wheel,
  WheelDark,
  Cage,
  CageLight,
  Rubber,
  Tread,
  TreadLight,
  Steel,
  Chrome,
  Motor,
  MotorLight,
  Seat,
  Suit,
  Belt,
  Glass,
  GlassShine,
  Lens,
  TailLens,
  Amber,
  Plate,
  Ink,
  Liner,
  Count,
}

/** The colour of every slot for a livery. */
export function palette(c: BuggyColors): number[] {
  const p: number[] = new Array(Slot.Count);
  p[Slot.Body] = c.body;
  p[Slot.BodyDark] = shade(c.body, 0.68);
  p[Slot.Accent] = c.accent;
  p[Slot.AccentDark] = shade(c.accent, 0.62);
  p[Slot.Stripe] = c.stripe;
  p[Slot.Wheel] = c.wheel;
  p[Slot.WheelDark] = shade(c.wheel, 0.6);
  p[Slot.Cage] = c.cage;
  p[Slot.CageLight] = lift(c.cage, 34);
  p[Slot.Rubber] = 0x1d1b19;
  p[Slot.Tread] = 0x2e2a26;
  p[Slot.TreadLight] = 0x3b362f;
  p[Slot.Steel] = 0x8d9098;
  p[Slot.Chrome] = 0xcdd1da;
  p[Slot.Motor] = 0x50545e;
  p[Slot.MotorLight] = 0x858a96;
  p[Slot.Seat] = 0x17171b;
  p[Slot.Suit] = 0x3c3f4a;
  p[Slot.Belt] = 0xb92a20;
  p[Slot.Glass] = 0x24405c;
  p[Slot.GlassShine] = 0x6f9cc0;
  p[Slot.Lens] = 0xdfeaf2;
  p[Slot.TailLens] = 0x9a1a12;
  p[Slot.Amber] = 0xf09a18;
  p[Slot.Plate] = 0xf6f4ec;
  p[Slot.Ink] = 0x15151a;
  p[Slot.Liner] = 0x26252a;
  return p;
}

/** The texture coordinate of a slot's texel. */
export const slotU = (slot: Slot): number => (slot + 0.5) / Slot.Count;

/** One texel per slot. `paint` rewrites it in place. */
export function paletteTexture(): { texture: THREE.DataTexture; paint(colors: number[]): void } {
  const data = new Uint8Array(Slot.Count * 4);
  const texture = new THREE.DataTexture(data, Slot.Count, 1);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  return {
    texture,
    paint(colors) {
      colors.forEach((hex, i) => data.set([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255], i * 4));
      texture.needsUpdate = true;
    },
  };
}
