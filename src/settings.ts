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
  /** While a controller is connected, touching the screen does not bring up the
   *  touch controls: a drag works as the camera stick. */
  padForceLayout: boolean;
  driftAssist: boolean;
  /** Which handbrake the rally cars have (a HandbrakeId, T panel); any but the default keeps no records. */
  handbrake: string;
  /** The handbrake's braking in g, set in the T panel; -1 = the version's own. */
  handbrakeBrake: number;
  camera: string;
  graphics: 'high' | 'low' | 'ultra';
  /** Conditions for single stages (STAGES and the RALLY BUILDER). */
  stageTime: string; // TimeOfDay or 'random'
  stageWeather: string; // Weather or 'random'
  padMappings: Record<string, PadMapping>;
  /** Put the car back on the road when it ends up far from it. */
  autoReset: boolean;
  // Endless (procedural) mode
  endlessLength: number; // km, 0 = forever
  endlessSector: number; // km
  endlessChanging: boolean;
  /** Km between biome changes on endless runs (0 = the biome stays). */
  endlessBiomeKm: number;
  /** How often endless weather changes: 'off', 'rare', 'normal' or 'often'. */
  endlessWeatherRate: string;
  /** Last seed used in the RALLY BUILDER. */
  stageSeed: number;
  /** The RALLY BUILDER's choices, as a builder code ("L65J4", see builder.ts). */
  stageBuild: string;
  /** RALLY BUILDER: one stage from a seed, or an endless road. */
  buildMode: 'stage' | 'endless';
  /** Levels chosen in the RALLY BUILDER (0: whatever the seed rolls). */
  stageTwist: number;
  stageHills: number;
  stageHairpins: HairpinStyle;
  /** Selected car id. */
  car: string;
  /** Crash damage: looks and handling, looks only, or none. */
  damage: 'full' | 'visual' | 'off';
  /** Sound volumes, each 0..1: overall, then each part of the mix. */
  volume: number;
  engineVolume: number;
  effectsVolume: number;
  voiceVolume: number;
  /** Co-driver calls spoken aloud; off, they are only shown on screen (and the
   *  device's speech engine is never started, which saves memory on small phones). */
  voice: boolean;
  /** Minimap size multiplier, screen spot and opacity (0..1). */
  minimapSize: number;
  minimapPos: MinimapPos;
  /** Touch CAM, reset and pause: along the bottom where they fit between the
   *  driving controls (else at the top), or always at the top. */
  touchButtons: 'bottom' | 'top';
  minimapOpacity: number;
  /** Co-driver call text: size multiplier and screen spot. */
  noteSize: number;
  notePos: NotePos;
  /** Full screen as a run starts. 'auto' (not chosen yet): touch screens in a browser tab only. */
  fullscreen: 'auto' | 'on' | 'off';
  /** Screen orientation: 'auto' turns with the device; the others hold it where the browser allows. */
  orientation: 'auto' | 'landscape' | 'portrait';
  /** FPS counter in the corner, in menus and on the road. */
  showFps: boolean;
  /** Frame rate cap: 'auto' is 30 on ULTRA LOW graphics and off otherwise. */
  fpsLimit: 'auto' | 'off' | '60' | '30';
  /** Leave out scenery that stands behind something else (being tried out). */
  skipHidden: boolean;
  /** Render height (lines); 'auto' follows the graphics setting. */
  resolution: 'auto' | '320' | '240' | '200';
  /** The device check has run once (it may have picked ULTRA LOW graphics). */
  gfxChecked: boolean;
  /** Menu background: a moving scene or a still picture ('auto': still on ULTRA LOW). */
  menuScene: 'auto' | 'live' | 'static';
  /** Which game the main menu shows: the rally or trail mode. */
  menuMode: 'rally' | 'trail';
  /** Trail buggy body colour (index into BUGGY_LIVERIES, trail/liveries.ts). */
  trailBuggyColor: number;
  /** Trail buggy racing number, 0-99; null: the colourway's own. */
  trailBuggyNumber: number | null;
  /** Racing number on the rally cars, 0-99 (null: each car's own). */
  rallyNumber: number | null;
  /** TRAIL BUILDER: a stage from a seed, or an endless run. */
  trailBuilder: 'seed' | 'endless';
  /** TRAIL BUILDER seed stage: its seed, landscape ('auto': the seed's) and length (0: the seed's). */
  trailSeed: number;
  trailBiome: string;
  trailKm: number;
  /** TRAIL BUILDER endless run: landscape and length (0: forever). */
  trailEndlessBiome: string;
  trailEndlessKm: number;
  /** The TRAIL BUILDER's other choices (both modes), as an options code
   *  (trail/build.ts): '' is everything on AUTO / NORMAL. */
  trailOpts: string;
  /** The minimap on trail runs (off: the smoke gates and the HUD arrow guide). */
  trailMinimap: boolean;
  /** The trail's navigation arrow: shown, where, how big, and the distance
   *  under it (Settings → NAVIGATION). */
  trailArrow: boolean;
  trailArrowPos: TrailArrowPos;
  trailArrowSize: number;
  trailDistance: boolean;
}

export type NotePos = 'bottom-left' | 'bottom' | 'middle' | 'top-left';
export type TrailArrowPos = 'top' | NotePos;

export type MinimapPos = 'top' | 'top-left' | 'top-right' | 'bottom' | 'bottom-left' | 'bottom-right';

const KEY = 'project-rally:settings';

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
  padForceLayout: true,
  driftAssist: true,
  handbrake: 'firmer',
  handbrakeBrake: -1,
  camera: 'chase',
  // Phones start on the lighter setting.
  graphics: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'low' : 'high',
  stageTime: 'random',
  stageWeather: 'random',
  padMappings: {},
  autoReset: true,
  endlessLength: 10,
  endlessSector: 2,
  endlessChanging: true,
  endlessBiomeKm: 0,
  endlessWeatherRate: 'normal',
  stageSeed: 1234,
  // Set pieces turn up more often than on a bare seed.
  stageBuild: 'G1',
  buildMode: 'stage',
  stageTwist: 0,
  stageHills: 0,
  stageHairpins: 'mixed',
  car: 'kestrel',
  damage: 'full',
  volume: 1,
  engineVolume: 1,
  effectsVolume: 1,
  voiceVolume: 1,
  voice: true,
  minimapSize: 1,
  minimapPos: 'top',
  touchButtons: 'bottom',
  minimapOpacity: 1,
  noteSize: 1,
  notePos: 'bottom-left',
  fullscreen: 'auto',
  orientation: 'auto',
  showFps: false,
  fpsLimit: 'auto',
  resolution: 'auto',
  skipHidden: false,
  gfxChecked: false,
  menuScene: 'auto',
  menuMode: 'rally',
  trailBuggyColor: 0,
  trailBuggyNumber: null,
  rallyNumber: null,
  trailBuilder: 'seed',
  trailSeed: 4101,
  trailBiome: 'auto',
  trailKm: 0,
  trailEndlessBiome: 'desert',
  trailEndlessKm: 10,
  trailOpts: '',
  trailMinimap: false,
  trailArrow: true,
  trailArrowPos: 'top',
  trailArrowSize: 1,
  trailDistance: true,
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
