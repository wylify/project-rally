// The handbrake's versions (T panel, folder Handbrake). Numbers from
// scripts/handbrake-bench.ts. They change only what the lever does; the rest
// of the car is the same with each.

export interface Handbrake {
  name: string;
  /** Extra braking (g on dry tarmac, scaled by the grip) on top of the locked rear wheels. */
  drag: number;
  /** ...of which this share is let go while the car is turning or sideways. */
  slideFree: number;
  /** Seconds the lever is held until it works in full (0 = at once). */
  build: number;
  /** Strength of the swing, as a multiple; with `build` it grows from half of this. */
  swing: number;
  /** Slide angle it swings to, as a multiple of the drift assist's. */
  angle: number;
  /** 0..1: how much of the engine is cut off while it is pulled. */
  cut: number;
  /** 0..1: share of the speed the tyres scrub off in a turn that is given back (fades as it is held). */
  carry: number;
}

/** As it was up to 0.28, and still is on the trail buggy: rear wheels locked, nothing else. */
export const PLAIN_HANDBRAKE: Handbrake = { name: 'Plain', drag: 0, slideFree: 0, build: 0, swing: 1, angle: 1, cut: 0, carry: 0 };

export const HANDBRAKES = {
  firmer: { name: 'Firmer', drag: 0.17, slideFree: 1, build: 0, swing: 1, angle: 1, cut: 0, carry: 0 },
  rally: { name: 'Rally', drag: 0.4, slideFree: 1, build: 0.6, swing: 1.1, angle: 1, cut: 1, carry: 0.6 },
  arcade: { name: 'Arcade', drag: 0.9, slideFree: 0.9, build: 0, swing: 1.6, angle: 1.15, cut: 0, carry: 0.35 },
} satisfies Record<string, Handbrake>;

export type HandbrakeId = keyof typeof HANDBRAKES;
/** Runs with any other are not kept as records or ghosts. */
export const DEFAULT_HANDBRAKE: HandbrakeId = 'firmer';

export function handbrakeId(id: unknown): HandbrakeId {
  return typeof id === 'string' && Object.hasOwn(HANDBRAKES, id) ? (id as HandbrakeId) : DEFAULT_HANDBRAKE;
}
