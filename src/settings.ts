// Player settings persisted in localStorage.

import type { HairpinStyle } from './levels';

export type TouchSteer = 'drag' | 'buttons' | 'tilt';

export interface PadBinding {
  kind: 'axis' | 'button';
  index: number;
  /** Axis value at rest (sticks ≈ 0, some pedals/triggers rest at -1 or 1). */
  rest?: number;
  /** Axis value when fully pressed / turned right. */
  full?: number;
}

/** Everything on a controller that can be bound. */
export type PadControl =
  | 'steer' // axis: rest = centre, full = full right
  | 'throttle'
  | 'brake'
  | 'handbrake'
  | 'lookX' // axis: full = camera right
  | 'lookY' // axis: full = camera up
  | 'lookBack'
  | 'recentre'
  | 'camera'
  | 'reset'
  | 'pause'
  | 'voice';

/** Per controller. Missing: the default; null: deliberately not bound. */
export type PadMapping = Partial<Record<PadControl, PadBinding | null>>;

/** 'southpaw': right stick steers, left looks. 'pedals': right stick up/down is throttle/brake. */
export type StickLayout = 'default' | 'southpaw' | 'pedals';
/** 'hold': the view follows the stick and swings back. 'orbit': the stick moves
 *  the camera and it stays there. */
export type CamStick = 'hold' | 'orbit' | 'off';
export type PadIcons = 'auto' | 'xbox' | 'playstation' | 'nintendo';

export interface Settings {
  touchSteer: TouchSteer;
  autoAccelerate: boolean;
  touchSensitivity: number;
  padDeadzone: number;
  padCurve: number; // steering response exponent (1 = linear)
  rumble: boolean;
  /** Vibration strength, 0..1. */
  rumbleLevel: number;
  padLayout: StickLayout;
  padSteerSens: number;
  padTriggerDeadzone: number;
  padCamStick: CamStick;
  padLookDeadzone: number;
  padLookSpeed: number;
  padInvertX: boolean;
  padInvertY: boolean;
  /** Button pictures. */
  padIcons: PadIcons;
  driftAssist: boolean;
  camera: string;
  graphics: 'high' | 'low' | 'ultra';
  /** Conditions for single stages (STAGES and STAGE FROM SEED). */
  stageTime: string; // TimeOfDay or 'random'
  stageWeather: string; // Weather or 'random'
  padMappings: Record<string, PadMapping>;
  /** Put the car back on the road when it ends up far from it. */
  autoReset: boolean;
  // Endless (procedural) mode
  endlessBiome: string;
  endlessTime: string; // TimeOfDay or 'random'
  endlessWeather: string; // Weather or 'random'
  endlessLength: number; // km, 0 = forever
  endlessSector: number; // km
  endlessChanging: boolean;
  /** Season for endless runs ('native' = the biome's usual one). */
  endlessSeason: string;
  /** Ultra hilly endless routes. */
  endlessUltra: boolean;
  /** Km between biome changes on endless runs (0 = the biome stays). */
  endlessBiomeKm: number;
  /** How often endless weather changes: 'off', 'rare', 'normal' or 'often'. */
  endlessWeatherRate: string;
  /** Last seed used for STAGE FROM SEED. */
  stageSeed: number;
  /** 'rated': roads built to twistiness and elevation levels. 'previous': the
   *  roads as they were before, with their own records. */
  roads: 'rated' | 'previous';
  /** Levels chosen for STAGE FROM SEED (0: whatever the seed rolls). */
  stageTwist: number;
  stageHills: number;
  stageHairpins: HairpinStyle;
  /** The same for endless runs (rated roads). */
  endlessTwist: number;
  endlessHills: number;
  endlessHairpins: HairpinStyle;
  /** Selected car id. */
  car: string;
  /** Crash damage: looks and handling, looks only, or none. */
  damage: 'full' | 'visual' | 'off';
  /** Sound volumes, each 0..1: overall, then each part of the mix. */
  volume: number;
  engineVolume: number;
  effectsVolume: number;
  voiceVolume: number;
  /** Minimap size multiplier, screen spot and opacity (0..1). */
  minimapSize: number;
  minimapPos: MinimapPos;
  minimapOpacity: number;
  /** Co-driver call text: size multiplier and screen spot. */
  noteSize: number;
  notePos: NotePos;
  /** FPS counter in the corner, in menus and on the road. */
  showFps: boolean;
  /** Frame rate cap: 'auto' is 30 on ULTRA LOW graphics and off otherwise. */
  fpsLimit: 'auto' | 'off' | '60' | '30';
  /** Render height (lines); 'auto' follows the graphics setting. */
  resolution: 'auto' | '320' | '240' | '200';
  /** The device check has run once (it may have picked ULTRA LOW graphics). */
  gfxChecked: boolean;
  /** Menu background: a moving scene or a still picture ('auto': still on ULTRA LOW). */
  menuScene: 'auto' | 'live' | 'static';
}

export type NotePos = 'bottom-left' | 'bottom' | 'middle' | 'top-left';

export type MinimapPos = 'top' | 'top-left' | 'top-right' | 'bottom' | 'bottom-left' | 'bottom-right';

const KEY = 'retro-rally:settings';

const defaults: Settings = {
  touchSteer: 'buttons',
  autoAccelerate: false,
  touchSensitivity: 1,
  padDeadzone: 0.08,
  padCurve: 1.35,
  rumble: true,
  rumbleLevel: 1,
  padLayout: 'default',
  padSteerSens: 1,
  padTriggerDeadzone: 0.04,
  padCamStick: 'hold',
  padLookDeadzone: 0.15,
  padLookSpeed: 1,
  padInvertX: false,
  padInvertY: false,
  padIcons: 'auto',
  driftAssist: true,
  camera: 'chase',
  // Phones start on the lighter setting.
  graphics: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'low' : 'high',
  stageTime: 'random',
  stageWeather: 'random',
  padMappings: {},
  autoReset: true,
  endlessBiome: 'forest',
  endlessTime: 'morning',
  endlessWeather: 'clear',
  endlessLength: 10,
  endlessSector: 2,
  endlessChanging: true,
  endlessSeason: 'native',
  endlessUltra: false,
  endlessBiomeKm: 0,
  endlessWeatherRate: 'normal',
  stageSeed: 1234,
  roads: 'rated',
  stageTwist: 0,
  stageHills: 0,
  stageHairpins: 'mixed',
  endlessTwist: 0,
  endlessHills: 0,
  endlessHairpins: 'mixed',
  car: 'kestrel',
  damage: 'full',
  volume: 1,
  engineVolume: 1,
  effectsVolume: 1,
  voiceVolume: 1,
  minimapSize: 1,
  minimapPos: 'top',
  minimapOpacity: 1,
  noteSize: 1,
  notePos: 'bottom-left',
  showFps: false,
  fpsLimit: 'auto',
  resolution: 'auto',
  gfxChecked: false,
  menuScene: 'auto',
};

function load(): Settings {
  try {
    const s = localStorage.getItem(KEY);
    if (s) {
      // Old saves kept the time of day and weather under these names, set to
      // MIDDAY / CLEAR by default; they start over as RANDOM.
      const { timeOfDay: _t, weather: _w, ...saved } = JSON.parse(s) as Partial<Settings> & { timeOfDay?: string; weather?: string };
      return { ...defaults, ...saved };
    }
  } catch {
    /* ignore */
  }
  return { ...defaults, padMappings: {} };
}

export const settings: Settings = load();

export function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}
