// Candidate voices for the Baja Bug's air-cooled flat-four, to listen to on
// bug-engine.html and pick from. Nothing here is wired into the game. Pure data,
// read by bugDsp.ts (which runs the usual engine DSP and adds the extras).

import type { EngineProfile } from './profiles';

/** What the plain engine DSP can't make. */
export interface BugExtras {
  /** Cooling fan: loudness, and its tone as a multiple of crank speed. */
  fan: number;
  fanOrder: number;
  /** Puff of noise leaving the pipe on each firing. */
  chuff: number;
  /** A tube open at one end: pitch of its hollow note, and how much of it. */
  hollowHz: number;
  hollow: number;
  /** Loudness of each firing, 1 = full: the uneven beat. */
  lope: [number, number, number, number];
  /** How much of that unevenness is heard at idle and under way, 0..1. */
  lopeIdle: number;
  lopeLoad: number;
  /** Chance that an idle firing comes out weak. */
  miss: number;
  /** Low thump per firing, and the pitch it rings at. */
  thud: [number, number, number, number];
  thudHz: number;
  /** Hard-edged top end under throttle: open pipes. */
  bite: number;
  /** Sharp cracks from the stingers after lifting off (about this many). */
  pops: number;
  popLevel: number;
  /** Arcade layer: a square "putt" tone and a crunchy low-rate output. */
  putt: number;
  crush: number;
  /** Final level, so the options compare at a similar loudness. */
  level: number;
}

export interface BugProfile extends EngineProfile {
  bug: BugExtras;
}

export interface BugVoiceOption {
  id: string;
  name: string;
  blurb: string;
  profile: BugProfile;
}

const base: EngineProfile = {
  // Boxer four: evenly spaced firings, the unevenness comes from the pipes.
  firing: [0, 0.25, 0.5, 0.75],
  header: [0, 0.03, 0.004, 0.036],
  cylGain: [1, 0.8, 0.86, 0.94],
  rpmScale: 0.92, // physics idle 950 and redline 6800 become 875 and 6250
  headerMs: 2.9,
  pipeMs: 7.5,
  formants: [
    [110, 1.5, 1.1],
    [390, 2.4, 0.8],
    [1100, 2, 0.3],
  ],
  drive: 1.7,
  rasp: 0.45,
  intake: 0.5,
  turbo: 0,
  bang: 0.4,
  crackle: 0.2,
  antiLag: 0,
  whine: 0.15,
};

export const BUG_VOICES: BugVoiceOption[] = [
  {
    id: 'stock',
    name: 'A · Stock beetle',
    blurb: 'Friendly and lumpy: uneven idle, hollow chuffing exhaust, gentle fan whine, hardly a pop.',
    profile: {
      ...base,
      header: [0, 0.045, 0.006, 0.052],
      cylGain: [1, 0.72, 0.84, 0.9],
      formants: [[105, 1.6, 1], [340, 3, 1], [900, 2, 0.22]],
      drive: 1.35,
      rasp: 0.32,
      intake: 0.4,
      bang: 0.3,
      crackle: 0.12,
      bug: {
        fan: 1.6, fanOrder: 28,
        chuff: 0.5, hollowHz: 165, hollow: 0.55,
        lope: [1, 0.62, 0.95, 0.74], lopeIdle: 1, lopeLoad: 0.25, miss: 0.09,
        thud: [0.4, 0, 0.25, 0], thudHz: 78,
        bite: 0, pops: 0, popLevel: 0,
        putt: 0, crush: 0,
        level: 1.2,
      },
    },
  },
  {
    id: 'race',
    name: 'B · Baja race',
    blurb: 'Open stingers: loud, raspy and hard-edged, with a string of cracks and pops when you lift off.',
    profile: {
      ...base,
      header: [0, 0.022, 0.028, 0.004],
      cylGain: [1, 0.74, 0.8, 0.96],
      rpmScale: 0.97,
      headerMs: 2.2,
      pipeMs: 4.6,
      formants: [[150, 1.4, 0.9], [620, 2.6, 1.05], [1900, 2.4, 0.7]],
      drive: 3.1,
      rasp: 0.95,
      intake: 0.85,
      bang: 1.15,
      crackle: 1.35,
      whine: 0.3,
      bug: {
        fan: 0.45, fanOrder: 28,
        chuff: 0.15, hollowHz: 240, hollow: 0.25,
        lope: [1, 0.76, 0.82, 0.98], lopeIdle: 0.8, lopeLoad: 0.2, miss: 0.05,
        thud: [0.2, 0, 0, 0.2], thudHz: 95,
        bite: 0.8, pops: 11, popLevel: 0.9,
        putt: 0, crush: 0,
        level: 0.95,
      },
    },
  },
  {
    id: 'bigbore',
    name: 'C · Big-bore growl',
    blurb: 'Deeper and torquier: heavy low end, an off-beat burble that stays under load, a few dull pops.',
    profile: {
      ...base,
      header: [0, 0.08, 0.008, 0.088],
      cylGain: [1, 0.62, 0.92, 0.7],
      rpmScale: 0.82,
      headerMs: 3.6,
      pipeMs: 12.5,
      formants: [[82, 1.8, 1.35], [235, 2.2, 1], [760, 2, 0.3]],
      drive: 2.4,
      rasp: 0.55,
      intake: 0.75,
      bang: 0.8,
      crackle: 0.55,
      bug: {
        fan: 0.4, fanOrder: 24,
        chuff: 0.2, hollowHz: 110, hollow: 0.35,
        lope: [1, 0.55, 0.9, 0.68], lopeIdle: 1, lopeLoad: 0.6, miss: 0.06,
        thud: [1, 0, 0.55, 0], thudHz: 58,
        bite: 0.15, pops: 3, popLevel: 0.55,
        putt: 0, crush: 0,
        level: 1.15,
      },
    },
  },
  {
    id: 'toy',
    name: 'D · Retro toy',
    blurb: 'Arcade and PS1: a bouncy square-wave putt-putt, a singing fan and crunchy low-rate output.',
    profile: {
      ...base,
      header: [0, 0.05, 0, 0.05],
      cylGain: [1, 0.7, 1, 0.7],
      rpmScale: 1.06,
      headerMs: 2,
      pipeMs: 6,
      formants: [[180, 3, 1.1], [520, 4, 1], [1500, 3, 0.4]],
      drive: 2,
      rasp: 0.3,
      intake: 0.25,
      bang: 0.8,
      crackle: 0.6,
      whine: 0.8,
      bug: {
        fan: 2, fanOrder: 16,
        chuff: 0.35, hollowHz: 200, hollow: 0.4,
        lope: [1, 0.5, 1, 0.5], lopeIdle: 1, lopeLoad: 0.45, miss: 0,
        thud: [0.5, 0, 0.5, 0], thudHz: 90,
        bite: 0.2, pops: 6, popLevel: 0.8,
        putt: 1, crush: 1,
        level: 0.85,
      },
    },
  },
];
