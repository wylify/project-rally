// Player settings persisted in localStorage.

export type TouchSteer = 'drag' | 'buttons' | 'tilt';

export interface PadBinding {
  kind: 'axis' | 'button';
  index: number;
  /** Axis value at rest (sticks ≈ 0, some pedals/triggers rest at -1 or 1). */
  rest?: number;
  /** Axis value when fully pressed / turned right. */
  full?: number;
}

export interface PadMapping {
  steer?: PadBinding; // axis: rest = centre, full = full right
  throttle?: PadBinding;
  brake?: PadBinding;
  handbrake?: PadBinding;
}

export interface Settings {
  touchSteer: TouchSteer;
  autoAccelerate: boolean;
  touchSensitivity: number;
  padDeadzone: number;
  padCurve: number; // steering response exponent (1 = linear)
  rumble: boolean;
  driftAssist: boolean;
  camera: string;
  graphics: 'high' | 'low';
  timeOfDay: string; // TimeOfDay or 'random'
  weather: string; // Weather or 'random'
  padMappings: Record<string, PadMapping>;
}

const KEY = 'retro-rally:settings';

const defaults: Settings = {
  touchSteer: 'drag',
  autoAccelerate: false,
  touchSensitivity: 1,
  padDeadzone: 0.08,
  padCurve: 1.35,
  rumble: true,
  driftAssist: true,
  camera: 'chase',
  // Phones start on the lighter setting.
  graphics: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'low' : 'high',
  timeOfDay: 'noon',
  weather: 'clear',
  padMappings: {},
};

function load(): Settings {
  try {
    const s = localStorage.getItem(KEY);
    if (s) return { ...defaults, ...(JSON.parse(s) as Partial<Settings>) };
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
