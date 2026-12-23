// Tyre compounds. Each one changes the surface under the wheel: better on the
// surfaces it is made for, worse on the others, so the choice is a bet on the
// conditions. A tyre multiplies grip and rolling drag, scales the slip angle
// where grip peaks and moves how much grip is kept in a slide (falloff).

import type { Biome, Surface } from './biomes';
import { clamp, lerp } from './noise';

export type TireId = 'allround' | 'sport' | 'mud' | 'studded';
export const TIRES: TireId[] = ['allround', 'sport', 'mud', 'studded'];

/** How a surface behaves for tyres. `wet` classes are the dry ones after rain. */
export type SurfaceClass = 'tarmac' | 'wetTarmac' | 'loose' | 'wetLoose' | 'sand' | 'mud' | 'snow' | 'ice';

interface Mod {
  grip: number;
  rolling?: number;
  slipPeak?: number;
  falloff?: number; // added, then clamped
}

export interface TireSpec {
  id: TireId;
  name: string;
  blurb: string;
  mods: Record<SurfaceClass, Mod>;
}

const SAME: Mod = { grip: 1 };

export const TIRE_SPECS: Record<TireId, TireSpec> = {
  allround: {
    id: 'allround',
    name: 'ALL-ROUND',
    blurb: 'Rally gravel tire · no weakness, no strength',
    mods: { tarmac: SAME, wetTarmac: SAME, loose: SAME, wetLoose: SAME, sand: SAME, mud: SAME, snow: SAME, ice: SAME },
  },
  sport: {
    id: 'sport',
    name: 'SPORT',
    blurb: 'Soft tarmac compound · sharp and grippy on dry asphalt, lost on anything loose',
    mods: {
      tarmac: { grip: 1.12, slipPeak: 0.9, falloff: -0.03 },
      wetTarmac: { grip: 0.94, falloff: -0.04 },
      loose: { grip: 0.9, falloff: -0.04 },
      wetLoose: { grip: 0.84, falloff: -0.05 },
      sand: { grip: 0.84, rolling: 1.15 },
      mud: { grip: 0.78, rolling: 1.1, falloff: -0.05 },
      snow: { grip: 0.8, falloff: -0.05 },
      ice: { grip: 0.8, falloff: -0.05 },
    },
  },
  mud: {
    id: 'mud',
    name: 'MUD',
    blurb: 'Deep, open tread · bites in mud, wet and sand, vague and draggy on tarmac',
    mods: {
      tarmac: { grip: 0.88, rolling: 1.2, slipPeak: 1.12, falloff: -0.02 },
      wetTarmac: { grip: 0.98, rolling: 1.1 },
      loose: { grip: 0.97, rolling: 1.06 },
      wetLoose: { grip: 1.18, falloff: 0.04 },
      sand: { grip: 1.14, rolling: 0.85, falloff: 0.03 },
      mud: { grip: 1.24, rolling: 0.82, falloff: 0.05 },
      snow: { grip: 1.08, falloff: 0.02 },
      ice: { grip: 0.94 },
    },
  },
  studded: {
    id: 'studded',
    name: 'STUDDED',
    blurb: 'Steel studs · hold on ice and packed snow, skate and drag on hard dry roads',
    mods: {
      tarmac: { grip: 0.82, rolling: 1.25, falloff: -0.04 },
      wetTarmac: { grip: 0.9, rolling: 1.15 },
      loose: { grip: 0.95, rolling: 1.08 },
      wetLoose: { grip: 1.0 },
      sand: { grip: 0.9, rolling: 1.12 },
      mud: { grip: 0.98 },
      snow: { grip: 1.24, falloff: 0.04 },
      ice: { grip: 1.6, falloff: 0.05, slipPeak: 1.1 },
    },
  },
};

/** Dry grip of each named surface: how far below it a surface is tells how wet it is. */
const DRY: Record<string, number> = {
  tarmac: 1.04,
  concrete: 0.98,
  gravel: 0.86,
  'white gravel': 0.83,
  'clay gravel': 0.8,
  hardpack: 0.9,
  'coral hardpack': 0.88,
  'sandy hardpack': 0.86,
  grass: 0.64,
  'dry grass': 0.6,
  'dry scrub': 0.6,
  undergrowth: 0.55,
  clay: 0.8,
  scree: 0.56,
  // The floors of a works (worksFloors.ts).
  'polished concrete': 0.84,
  'broken concrete': 0.88,
  'cinder gravel': 0.74,
  'dirt gravel': 0.78,
  'coal gravel': 0.66,
  'steel plate': 0.8,
  'steel grating': 0.9,
};
/** Hard floors, by the last word of their name. */
const HARD = new Set(['tarmac', 'concrete', 'plate', 'grating']);
const SAND = new Set(['sand', 'soft sand', 'sandy grass', 'sand road']);
const MUD = new Set(['mud pool', 'puddle', 'red mud', 'peat', 'wet grass', 'wet clay', 'moss']);
const SNOW = new Set(['packed snow', 'deep snow']);

/** 0 = dry, 1 = soaked, from how far grip has dropped below the dry value. */
function wetness(base: string, grip: number): number {
  const dry = DRY[base];
  if (!dry) return 0;
  return clamp((1 - grip / dry - 0.05) / 0.09, 0, 1);
}

/**
 * The surface class and how wet it is (0..1, only for tarmac and loose).
 * Seasons rename surfaces ("muddy gravel", "leafy tarmac"), so the last word
 * says what it is and the grip lost against the dry surface says how wet.
 */
export function classify(s: Surface): { cls: SurfaceClass; wet: number } {
  const name = s.name.replace(' (broken)', '');
  if (name === 'ice') return { cls: 'ice', wet: 0 };
  if (SNOW.has(name)) return { cls: 'snow', wet: 0 };
  if (MUD.has(name)) return { cls: 'mud', wet: 0 };
  if (SAND.has(name)) return { cls: 'sand', wet: 0 };
  const words = name.split(' ');
  const base = DRY[name] ? name : words[words.length - 1];
  let wet = wetness(base, s.grip);
  if (words[0] === 'dusty' || words[0] === 'sandy') wet = 0;
  else if (words[0] === 'slushy') wet = 1;
  else if (words[0] === 'muddy' || words[0] === 'leafy' || words[0] === 'damp' || words[0] === 'wet') wet = Math.max(wet, 0.5);
  return { cls: HARD.has(words[words.length - 1]) ? 'tarmac' : 'loose', wet };
}

function modFor(tire: TireSpec, s: Surface): Mod {
  const { cls, wet } = classify(s);
  if (cls !== 'tarmac' && cls !== 'loose') return tire.mods[cls];
  const dry = tire.mods[cls];
  const damp = tire.mods[cls === 'tarmac' ? 'wetTarmac' : 'wetLoose'];
  if (wet <= 0) return dry;
  if (wet >= 1) return damp;
  return {
    grip: lerp(dry.grip, damp.grip, wet),
    rolling: lerp(dry.rolling ?? 1, damp.rolling ?? 1, wet),
    slipPeak: lerp(dry.slipPeak ?? 1, damp.slipPeak ?? 1, wet),
    falloff: lerp(dry.falloff ?? 0, damp.falloff ?? 0, wet),
  };
}

/** `s` as it feels on `tire`. */
export function applyTire(s: Surface, tire: TireId): Surface {
  if (tire === 'allround') return s;
  const m = modFor(TIRE_SPECS[tire], s);
  return {
    ...s,
    grip: s.grip * m.grip,
    rolling: s.rolling * (m.rolling ?? 1),
    slipPeak: s.slipPeak * (m.slipPeak ?? 1),
    falloff: clamp(s.falloff + (m.falloff ?? 0), 0.5, 0.97),
  };
}

const cache: Record<TireId, WeakMap<Surface, Surface>> = { allround: new WeakMap(), sport: new WeakMap(), mud: new WeakMap(), studded: new WeakMap() };
/** applyTire, cached per surface object (wheels sample every physics step). */
export function tireSurface(s: Surface, tire: TireId): Surface {
  if (tire === 'allround') return s;
  const c = cache[tire];
  let o = c.get(s);
  if (!o) c.set(s, (o = applyTire(s, tire)));
  return o;
}

/**
 * How good each tyre is for a dressed biome: an effective grip ratio versus
 * all-round, weighted by how much of a run is spent on road, verge and ice.
 */
export function rateTires(biomes: Biome[]): Record<TireId, number> {
  const out = {} as Record<TireId, number>;
  for (const id of TIRES) {
    let sum = 0;
    let w = 0;
    for (const b of biomes) {
      const ice = b.ice ? b.ice.amount : 0;
      const parts: [Surface, number][] = [
        [b.road, 0.88 * (1 - ice)],
        [b.verge, 0.12],
      ];
      if (b.ice && ice > 0) parts.push([b.ice.surface, 0.88 * ice]);
      for (const [s, k] of parts) {
        const t = applyTire(s, id);
        // Peak grip counts most; slide grip and drag matter too.
        const score = (t.grip / s.grip) * (0.8 + 0.2 * (t.falloff / s.falloff)) * (1 - 0.6 * (t.rolling - s.rolling));
        sum += score * k;
        w += k;
      }
    }
    out[id] = w ? sum / w : 1;
  }
  return out;
}

/** The best tyre for these conditions (all-round unless another is clearly better). */
export function recommendTire(ratings: Record<TireId, number>): TireId {
  let best: TireId = 'allround';
  for (const id of TIRES) if (ratings[id] > ratings[best] + 0.015) best = id;
  return best;
}
