// The Baja Bug's paint: one colour input (BuggyColors), the shades derived from
// it, and a few ready-made liveries. Every painted vertex of the model looks up
// one slot of a small palette texture, so repainting is a matter of rewriting
// that texture: no geometry is rebuilt, and crash scuffs (vertex colours) stay.

import * as THREE from 'three';
import type { BuggyColors } from './types';

export interface BuggyLivery {
  id: string;
  name: string;
  /** One line for the colour picker: what makes this one different. */
  blurb: string;
  /** Its racing number (0-99, on the doors and roof) unless the player picks another. */
  number: number;
  colors: BuggyColors;
}

/**
 * Append-only: a saved choice (settings.trailBuggyColor) is an index into this
 * list. The first is the default. Every colourway is the same bug: only the
 * palette, the decals baked into its dirt atlas (liveryArt.ts) and the paint's
 * finish differ, and every one wears the same mud and wear.
 */
export const BUGGY_LIVERIES: BuggyLivery[] = [
  {
    id: 'tangerine',
    number: 27,
    name: 'TANGERINE',
    blurb: 'cream and teal hockey-stick stripe · cream fenders',
    colors: { body: 0xee6a14, accent: 0xf4e9cb, stripe: 0x167f8c, wheel: 0xf2efe4, cage: 0x24252b, art: 'hockey' },
  },
  {
    id: 'lagoon',
    number: 11,
    name: 'LAGOON',
    blurb: 'surf two-tone · cream wave along the doors',
    colors: { body: 0x1b9fae, accent: 0xf3eedd, stripe: 0xf0642a, wheel: 0xf3eedd, cage: 0x20252a, art: 'wave' },
  },
  {
    id: 'lemon',
    number: 3,
    name: 'LEMON DROP',
    blurb: 'checkered band down the sides and over the nose',
    colors: { body: 0xf4c31a, accent: 0x2a2b30, stripe: 0xd93a22, wheel: 0x3a3c43, cage: 0x1c1d21, art: 'checker' },
  },
  {
    id: 'cherry',
    number: 13,
    name: 'CHERRY BOMB',
    blurb: 'hot-rod flames off the nose · gold wheels',
    colors: { body: 0xc81f2c, accent: 0xf1f1ee, stripe: 0x1d3f8f, wheel: 0xe0a52c, cage: 0x1e1e22, art: 'flames' },
  },
  {
    id: 'grape',
    number: 66,
    name: 'NIGHT GRAPE',
    blurb: 'matte purple · lime lightning bolt · lime wheels',
    colors: { body: 0x5b3aa6, accent: 0x9fd83a, stripe: 0xf5f0ff, wheel: 0x9fd83a, cage: 0x1b1a22, art: 'bolt', finish: 'matt', plate: 0x9fd83a },
  },
  {
    id: 'sandstorm',
    number: 44,
    name: 'SANDSTORM',
    blurb: 'desert camouflage · olive bars · black wheels',
    colors: { body: 0xc6a76c, accent: 0xa98a55, stripe: 0x5f5a34, wheel: 0x2c2b28, cage: 0x4b4a30, art: 'camo', finish: 'matt', plate: 0xe2d6b0 },
  },
  {
    id: 'faded',
    number: 57,
    name: 'SUN-FADED',
    blurb: 'chalky old paint · primer patches · red-oxide door',
    colors: { body: 0x83a9b9, accent: 0xd9d1bb, stripe: 0x9a4a32, wheel: 0x9c9a94, cage: 0x3b3a38, art: 'faded', finish: 'matt', plate: 0xe8e0c8 },
  },
  {
    id: 'quicksilver',
    number: 8,
    name: 'QUICKSILVER',
    blurb: 'polished metal · black fenders · blue pinstripes and wheels',
    colors: { body: 0xa3aab4, accent: 0x26282e, stripe: 0x1f6ad0, wheel: 0x1f6ad0, cage: 0x1d1e22, art: 'pinstripe', finish: 'metal' },
  },
  {
    id: 'raid',
    number: 21,
    name: 'DUNE RAID',
    blurb: 'rally-raid slashes · sponsor panel · red bars',
    colors: { body: 0xefefea, accent: 0xe2302a, stripe: 0x1c3c94, wheel: 0x1c1d22, cage: 0xc8261f, art: 'raid', plate: 0xf3cb1c },
  },
  {
    id: 'mint',
    number: 58,
    name: 'MINT JULEP',
    blurb: 'fifties scallops · cream wheels · red pinstripe',
    colors: { body: 0x8ed4b6, accent: 0xf2ead2, stripe: 0xc23b2b, wheel: 0xf2ead2, cage: 0x2a2a2e, art: 'scallops' },
  },
];

export const DEFAULT_BUGGY_COLORS: BuggyColors = BUGGY_LIVERIES[0].colors;

/** The livery a saved choice stands for (the default for anything out of range). */
export const buggyLivery = (index: number): BuggyLivery => BUGGY_LIVERIES[Number.isInteger(index) && index >= 0 && index < BUGGY_LIVERIES.length ? index : 0];

/** How the paint takes the light: how strongly it mirrors against a rally car's satin (1), the dry sun's strength and tightness. */
export const FINISH: Record<NonNullable<BuggyColors['finish']>, { reflect: number; spec: number; gloss: number }> = {
  gloss: { reflect: 1.15, spec: 0.16, gloss: 28 },
  matt: { reflect: 0.35, spec: 0.035, gloss: 10 },
  metal: { reflect: 1.8, spec: 0.5, gloss: 46 },
};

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
  TreadAlt,
  Steel,
  Chrome,
  Motor,
  MotorLight,
  Seat,
  Suit,
  Belt,
  Glass,
  Lens,
  TailLens,
  Amber,
  Plate,
  Ink,
  Liner,
  Wood,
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
  p[Slot.Tread] = 0x282522;
  p[Slot.TreadAlt] = 0x282522;
  p[Slot.Steel] = 0x8d9098;
  p[Slot.Chrome] = 0xcdd1da;
  p[Slot.Motor] = 0x50545e;
  p[Slot.MotorLight] = 0x858a96;
  p[Slot.Seat] = 0x17171b;
  p[Slot.Suit] = 0x3c3f4a;
  p[Slot.Belt] = 0xb92a20;
  p[Slot.Glass] = 0x24405c;
  p[Slot.Lens] = 0xdfeaf2;
  p[Slot.TailLens] = 0x9a1a12;
  p[Slot.Amber] = 0xf09a18;
  p[Slot.Plate] = c.plate ?? 0xf6f4ec;
  p[Slot.Ink] = 0x15151a;
  p[Slot.Liner] = 0x26252a;
  p[Slot.Wood] = 0xa8723a;
  return p;
}

/** The texture coordinate of a slot's texel. */
export const slotU = (slot: Slot): number => (slot + 0.5) / Slot.Count;

/** The dark of the grooves between tread blocks. */
const GROOVE = 0x161413;

/** Rows in the palette: one tread block and the groove after it. */
const ROWS = 4;

/**
 * One column per slot, four rows that all hold the slot's colour, except in the
 * two tread slots, where one row is the groove (half a block apart, so the
 * grooves stagger). `paint` rewrites it in place.
 */
export function paletteTexture(): { texture: THREE.DataTexture; paint(colors: number[]): void } {
  const data = new Uint8Array(Slot.Count * ROWS * 4);
  const texture = new THREE.DataTexture(data, Slot.Count, ROWS);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.wrapT = THREE.RepeatWrapping;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  return {
    texture,
    paint(colors) {
      for (let row = 0; row < ROWS; row++)
        colors.forEach((hex, i) => {
          const c = (i === Slot.Tread && row === 3) || (i === Slot.TreadAlt && row === 1) ? GROOVE : hex;
          data.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], (row * Slot.Count + i) * 4);
        });
      texture.needsUpdate = true;
    },
  };
}
