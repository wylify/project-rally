// How each car's engine and exhaust sound. Pure data, read by the engine DSP.

import { BUG_VOICES } from './bugProfiles';

export interface EngineProfile {
  /** Firing times of the cylinders within one 720° cycle, 0..1. */
  firing: number[];
  /** Extra delay per cylinder (cycle fraction): unequal headers give a burble. */
  header: number[];
  /** Loudness of each cylinder at the tailpipe. */
  cylGain: number[];
  /** Scales the physics rpm into the rpm you hear. */
  rpmScale: number;
  /** Exhaust pipe resonances: header and tailpipe delay, ms. */
  headerMs: number;
  pipeMs: number;
  /** Muffler/body resonances: [Hz, Q, gain]. */
  formants: [number, number, number][];
  /** Overall drive into the saturator: higher is harsher. */
  drive: number;
  /** Combustion roughness (noise riding on each pulse). */
  rasp: number;
  intake: number;
  /** 0 = naturally aspirated. */
  turbo: number;
  /** Size of overrun bangs and how often they happen. */
  bang: number;
  crackle: number;
  /** Anti-lag: bangs that keep the turbo spinning off throttle. */
  antiLag: number;
  /** Straight-cut gearbox whine. */
  whine: number;
}

const even = (n: number) => Array.from({ length: n }, (_, i) => i / n);

/** Turbo four with anti-lag: the classic rally bark. */
const turboFour: EngineProfile = {
  firing: even(4),
  header: [0, 0.006, 0.002, 0.008],
  cylGain: [1, 0.86, 0.95, 0.82],
  rpmScale: 1,
  headerMs: 2.3,
  pipeMs: 8.6,
  formants: [
    [125, 1.4, 1.1],
    [420, 2.2, 0.8],
    [1250, 2.5, 0.42],
  ],
  drive: 2.2,
  rasp: 0.55,
  intake: 0.6,
  turbo: 0.8,
  bang: 0.9,
  crackle: 1,
  antiLag: 0.8,
  whine: 0.7,
};

/** The trail Baja Bug's id here (it isn't one of the rally cars). */
export const BUG_ENGINE = 'bug';

const PROFILES: Record<string, EngineProfile> = {
  // Air-cooled flat four with open stingers.
  [BUG_ENGINE]: BUG_VOICES.find((v) => v.id === 'race')!.profile,
  kestrel: turboFour,
  vela: { ...turboFour, rpmScale: 1.04, headerMs: 1.9, pipeMs: 7.4, formants: [[145, 1.5, 1], [520, 2.4, 0.85], [1550, 2.8, 0.5]], rasp: 0.65, turbo: 0.7, antiLag: 0.65 },
  // Flat four with unequal headers.
  solent: {
    ...turboFour,
    header: [0, 0.055, 0.004, 0.062],
    cylGain: [1, 0.66, 0.94, 0.62],
    headerMs: 2.8,
    pipeMs: 10.2,
    formants: [[100, 1.6, 1.3], [330, 2, 0.85], [1000, 2.2, 0.35]],
    rasp: 0.6,
  },
  // Carburetted coupe: no turbo, all induction roar and lumpy idle.
  montara: {
    ...turboFour,
    cylGain: [1, 0.72, 0.9, 0.78],
    rpmScale: 0.96,
    headerMs: 2.6,
    pipeMs: 11.5,
    formants: [[115, 1.3, 1.15], [380, 1.8, 0.9], [900, 2, 0.4]],
    drive: 2.6,
    rasp: 0.8,
    intake: 1.15,
    turbo: 0,
    bang: 0.6,
    crackle: 0.7,
    antiLag: 0,
    whine: 0.9,
  },
  // Big turbo on a small hatch.
  corvo: { ...turboFour, headerMs: 2.5, pipeMs: 9.4, turbo: 1.15, bang: 1, antiLag: 0.9, rasp: 0.5 },
  // Smooth turbo V6.
  arden: {
    ...turboFour,
    firing: even(6),
    header: [0, 0.012, 0.001, 0.013, 0.002, 0.011],
    cylGain: [1, 0.86, 0.96, 0.84, 0.93, 0.88],
    rpmScale: 1.02,
    headerMs: 2.1,
    pipeMs: 9,
    formants: [[160, 1.5, 1], [600, 2.2, 0.8], [1800, 2.6, 0.4]],
    drive: 1.8,
    rasp: 0.35,
    turbo: 0.45,
    bang: 0.6,
    crackle: 0.7,
    antiLag: 0.3,
  },
  // Rear-mounted flat six: smooth, hollow and climbing to a howl.
  harmattan: {
    ...turboFour,
    firing: even(6),
    header: [0, 0.024, 0.002, 0.027, 0.004, 0.022],
    cylGain: [1, 0.8, 0.95, 0.78, 0.92, 0.82],
    rpmScale: 1.02,
    headerMs: 2.5,
    pipeMs: 9.6,
    formants: [[120, 1.5, 1.15], [520, 2.3, 0.85], [1650, 2.7, 0.45]],
    drive: 2,
    rasp: 0.5,
    intake: 0.9,
    turbo: 0.55,
    bang: 0.75,
    crackle: 0.85,
    antiLag: 0.4,
  },
  // High-revving atmospheric V6 behind the seats: clean, sharp, no turbo.
  hayate: {
    ...turboFour,
    firing: even(6),
    header: [0, 0.01, 0.001, 0.011, 0.002, 0.009],
    cylGain: [1, 0.9, 0.97, 0.88, 0.95, 0.9],
    rpmScale: 1.12,
    headerMs: 1.8,
    pipeMs: 7.4,
    formants: [[170, 1.5, 0.95], [720, 2.4, 0.9], [2200, 2.8, 0.55]],
    drive: 1.9,
    rasp: 0.45,
    intake: 1,
    turbo: 0,
    bang: 0.45,
    crackle: 0.6,
    antiLag: 0,
  },
  // Small, high-strung 1.6.
  pika: { ...turboFour, rpmScale: 1.13, headerMs: 1.7, pipeMs: 6.6, formants: [[175, 1.6, 0.95], [640, 2.4, 0.9], [1750, 2.8, 0.5]], turbo: 0.9, bang: 0.75, rasp: 0.6 },
  // Five cylinders, huge turbo, no manners.
  furia: {
    ...turboFour,
    firing: even(5),
    header: [0, 0.018, 0.005, 0.022, 0.009],
    cylGain: [1, 0.78, 0.92, 0.72, 0.86],
    rpmScale: 1.03,
    headerMs: 2.4,
    pipeMs: 9.8,
    formants: [[135, 1.6, 1.1], [470, 2.6, 0.95], [1400, 3, 0.55]],
    drive: 2.8,
    rasp: 0.6,
    intake: 0.75,
    turbo: 1.35,
    bang: 1.35,
    crackle: 1.2,
    antiLag: 1,
    whine: 1,
  },
};

export const engineProfile = (carId: string): EngineProfile => PROFILES[carId] ?? turboFour;
