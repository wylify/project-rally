// Gamepad / wheel support: analog steering and pedals, standard and custom
// mappings (remappable per controller), menu navigation, and rumble.

import { clamp } from './noise';
import { PadBinding, PadControl, PadMapping, saveSettings, settings } from './settings';

export interface PadState {
  steer: number;
  throttle: number;
  brake: number;
  handbrake: number;
  active: boolean; // any control in use this frame
  /** Camera stick, -1..1 (x: right, y: up), deadzone and inversion applied. */
  lookX: number;
  lookY: number;
  /** The look-behind button is held. */
  lookBack: boolean;
}

/** Buttons on the W3C "standard" layout. */
export const BTN = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8,
  START: 9,
  L3: 10,
  R3: 11,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

export interface ControlInfo {
  key: PadControl;
  label: string;
  prompt: string;
  /** Needs a stick or wheel; buttons are not accepted. */
  axisOnly?: boolean;
}

export const CONTROLS: ControlInfo[] = [
  { key: 'steer', label: 'STEER', prompt: 'Steer fully RIGHT', axisOnly: true },
  { key: 'throttle', label: 'THROTTLE', prompt: 'Press THROTTLE fully' },
  { key: 'brake', label: 'BRAKE', prompt: 'Press BRAKE fully' },
  { key: 'handbrake', label: 'HANDBRAKE', prompt: 'Press HANDBRAKE' },
  { key: 'lookX', label: 'CAMERA LEFT / RIGHT', prompt: 'Push the camera stick RIGHT', axisOnly: true },
  { key: 'lookY', label: 'CAMERA UP / DOWN', prompt: 'Push the camera stick UP', axisOnly: true },
  { key: 'lookBack', label: 'LOOK BEHIND', prompt: 'Press LOOK BEHIND' },
  { key: 'recentre', label: 'RECENTRE CAMERA', prompt: 'Press RECENTRE CAMERA' },
  { key: 'camera', label: 'CHANGE VIEW', prompt: 'Press CHANGE VIEW' },
  { key: 'reset', label: 'RESET TO ROAD', prompt: 'Press RESET TO ROAD' },
  { key: 'pause', label: 'PAUSE', prompt: 'Press PAUSE' },
  { key: 'voice', label: 'CO-DRIVER ON / OFF', prompt: 'Press CO-DRIVER ON / OFF' },
];

/** Controls that fire once per press, sent as 'act:<name>'. */
const ONE_SHOT: PadControl[] = ['recentre', 'camera', 'reset', 'pause', 'voice'];

export function firstPad(): Gamepad | null {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  let best: Gamepad | null = null;
  for (const p of pads) {
    if (!p || !p.connected) continue;
    // Prefer the most recently used controller.
    if (!best || p.timestamp > best.timestamp) best = p;
  }
  return best;
}

export function padName(p: Gamepad): string {
  // Ids look like "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)".
  return p.id.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Controller';
}

export function mappingFor(p: Gamepad): PadMapping {
  return settings.padMappings[p.id] ?? {};
}

// ------------------------------------------------------------ default layout

// Controllers without the standard layout put the right stick on different
// axes, and often rest their triggers at -1. The first reading of each pad
// tells which pair rests in the middle.
const rightSticks = new Map<string, [number, number] | null>();

function rightStick(p: Gamepad): [number, number] | null {
  if (p.mapping === 'standard') return [2, 3];
  let pair = rightSticks.get(p.id);
  if (pair === undefined) {
    const centred = (i: number) => i < p.axes.length && Math.abs(p.axes[i]) < 0.25;
    const options: [number, number][] = [[2, 3], [2, 5], [3, 4]];
    pair = options.find(([x, y]) => centred(x) && centred(y)) ?? null;
    rightSticks.set(p.id, pair);
  }
  return pair;
}

const button = (index: number): PadBinding => ({ kind: 'button', index });
const axis = (index: number, full = 1): PadBinding => ({ kind: 'axis', index, rest: 0, full });

function defaultsFor(p: Gamepad, c: PadControl): PadBinding[] {
  const layout = settings.padLayout;
  const right = rightStick(p);
  const left: [number, number] = [0, 1];
  const south = layout === 'southpaw' && !!right;
  const steerStick = south ? right! : left;
  const lookStick = south ? left : layout === 'pedals' ? null : right;
  const pedals = layout === 'pedals' ? right : null;
  switch (c) {
    case 'steer':
      return [axis(steerStick[0])];
    case 'throttle':
      return [button(BTN.RT), ...(pedals ? [axis(pedals[1], -1)] : [])];
    case 'brake':
      return [button(BTN.LT), ...(pedals ? [axis(pedals[1], 1)] : [])];
    case 'handbrake':
      return [button(BTN.A), button(BTN.B), button(BTN.RB)];
    case 'lookX':
      return lookStick ? [axis(lookStick[0])] : [];
    case 'lookY':
      return lookStick ? [axis(lookStick[1], -1)] : [];
    case 'lookBack':
      return [button(BTN.X)];
    case 'recentre':
      return [button(BTN.R3)];
    case 'camera':
      return [button(BTN.LB)];
    case 'reset':
      return [button(BTN.Y)];
    case 'pause':
      return [button(BTN.START)];
    case 'voice':
      return [button(BTN.BACK)];
  }
}

const sameInput = (a: PadBinding, b: PadBinding) => a.kind === b.kind && a.index === b.index;

/** What currently drives a control: the player's binding, else the defaults
 *  that no other custom binding has taken. */
export function bindingsFor(p: Gamepad, c: PadControl): PadBinding[] {
  const m = mappingFor(p);
  const taken = (b: PadBinding) => CONTROLS.some(({ key }) => key !== c && !!m[key] && sameInput(m[key]!, b));
  const own = m[c];
  if (own === undefined) return defaultsFor(p, c).filter((b) => !taken(b));
  const list = own ? [own] : [];
  // Start keeps pausing unless it was given another job.
  if (c === 'pause' && own?.index !== BTN.START && !taken(button(BTN.START))) list.push(button(BTN.START));
  return list;
}

/** Reads a pedal-style binding as 0..1. */
export function readPedal(p: Gamepad, b: PadBinding): number {
  if (b.kind === 'button') return p.buttons[b.index]?.value ?? 0;
  const v = p.axes[b.index] ?? 0;
  const rest = b.rest ?? 0;
  const full = b.full ?? 1;
  if (Math.abs(full - rest) < 0.05) return 0;
  return clamp((v - rest) / (full - rest), 0, 1);
}

/** Reads an axis binding as -1..1 (positive = towards its "full" end). */
function readSigned(p: Gamepad, b: PadBinding): number {
  if (b.kind === 'button') return 0;
  const v = p.axes[b.index] ?? 0;
  const rest = b.rest ?? 0;
  const full = b.full ?? 1;
  const span = full - rest;
  if (Math.abs(span) < 0.05) return 0;
  return clamp((v - rest) / span, -1, 1);
}

function value(p: Gamepad, c: PadControl): number {
  let v = 0;
  for (const b of bindingsFor(p, c)) v = Math.max(v, readPedal(p, b));
  return v;
}

function signed(p: Gamepad, c: PadControl): number {
  const b = bindingsFor(p, c)[0];
  return b ? readSigned(p, b) : 0;
}

function shapeSteer(x: number): number {
  const dz = settings.padDeadzone;
  const a = Math.abs(x);
  if (a < dz) return 0;
  const n = (a - dz) / (1 - dz);
  return Math.sign(x) * Math.pow(n, settings.padCurve);
}

export class GamepadInput {
  state: PadState = { steer: 0, throttle: 0, brake: 0, handbrake: 0, active: false, lookX: 0, lookY: 0, lookBack: false };
  private prevButtons: boolean[] = [];
  private prevActs: Partial<Record<PadControl, boolean>> = {};
  private navHeld = 0;
  /** Left or right held on the stick or D-pad (-1, 0, 1). */
  sideHeld = 0;
  private navTimer = 0;
  private lastRumble = 0;
  connectedName: string | null = null;
  onConnect: ((name: string, connected: boolean) => void) | null = null;

  constructor() {
    addEventListener('gamepadconnected', (e) => {
      this.connectedName = padName(e.gamepad);
      rightSticks.delete(e.gamepad.id);
      this.onConnect?.(this.connectedName, true);
    });
    addEventListener('gamepaddisconnected', (e) => {
      this.onConnect?.(padName(e.gamepad), false);
      this.connectedName = firstPad() ? padName(firstPad()!) : null;
    });
  }

  /** Polls the pad. `press` receives one-shot events like 'pad:0', 'act:reset', 'nav:up'. */
  update(dt: number, press: (code: string) => void): PadState {
    const s = this.state;
    s.steer = s.throttle = s.brake = s.handbrake = s.lookX = s.lookY = 0;
    s.active = s.lookBack = false;
    const p = firstPad();
    if (!p) return s;
    const m = mappingFor(p);

    // Steering, with the D-pad as a digital fallback.
    let steer = clamp(shapeSteer(signed(p, 'steer')) * settings.padSteerSens, -1, 1);
    if (p.mapping === 'standard' || !m.steer) {
      if (p.buttons[BTN.LEFT]?.pressed) steer = -1;
      if (p.buttons[BTN.RIGHT]?.pressed) steer = 1;
    }

    // Camera stick, with a round deadzone.
    if (settings.padCamStick !== 'off') {
      const rx = signed(p, 'lookX');
      const ry = signed(p, 'lookY');
      const mag = Math.hypot(rx, ry);
      const dz = settings.padLookDeadzone;
      if (mag > dz) {
        const k = Math.min(1, (mag - dz) / (1 - dz)) / mag;
        s.lookX = clamp(rx * k, -1, 1) * (settings.padInvertX ? -1 : 1);
        s.lookY = clamp(ry * k, -1, 1) * (settings.padInvertY ? -1 : 1);
      }
    }
    s.lookBack = value(p, 'lookBack') > 0.5;

    // Small pedal deadzone so worn triggers don't creep.
    const tdz = settings.padTriggerDeadzone;
    const pd = (v: number) => (v < tdz ? 0 : (v - tdz) / (1 - tdz));
    s.steer = steer;
    s.throttle = pd(value(p, 'throttle'));
    s.brake = pd(value(p, 'brake'));
    s.handbrake = value(p, 'handbrake') > 0.5 ? 1 : 0;
    s.active = Math.abs(s.steer) > 0.02 || s.throttle > 0.02 || s.brake > 0.02 || s.handbrake > 0 || s.lookX !== 0 || s.lookY !== 0 || s.lookBack;

    // One-shot presses: raw buttons for the menus, bound actions for driving.
    p.buttons.forEach((b, i) => {
      if (b.pressed && !this.prevButtons[i]) press('pad:' + i);
      this.prevButtons[i] = b.pressed;
    });
    for (const c of ONE_SHOT) {
      const on = value(p, c) > 0.5;
      if (on && !this.prevActs[c]) press('act:' + c);
      this.prevActs[c] = on;
    }

    // Menu navigation from the stick / D-pad with key-repeat.
    const ay = p.axes[1] ?? 0;
    const dir = ay < -0.55 || p.buttons[BTN.UP]?.pressed ? -1 : ay > 0.55 || p.buttons[BTN.DOWN]?.pressed ? 1 : 0;
    if (dir !== 0) {
      if (this.navHeld !== dir) {
        press(dir < 0 ? 'nav:up' : 'nav:down');
        this.navTimer = 0.4;
      } else {
        this.navTimer -= dt;
        if (this.navTimer <= 0) {
          press(dir < 0 ? 'nav:up' : 'nav:down');
          this.navTimer = 0.12;
        }
      }
    }
    this.navHeld = dir;
    // Left and right step once per press (they move sliders).
    const ax = p.axes[0] ?? 0;
    const side = ax < -0.55 || p.buttons[BTN.LEFT]?.pressed ? -1 : ax > 0.55 || p.buttons[BTN.RIGHT]?.pressed ? 1 : 0;
    if (side && side !== this.sideHeld) press(side < 0 ? 'nav:left' : 'nav:right');
    this.sideHeld = side;
    return s;
  }

  /** Short rumble pulse; `strong` and `weak` are 0..1. */
  rumble(strong: number, weak: number, ms: number): void {
    const level = settings.rumbleLevel;
    if (!settings.rumble || level <= 0) return;
    const now = performance.now();
    if (now - this.lastRumble < ms * 0.8) return;
    const p = firstPad() as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }) | null;
    const act = p?.vibrationActuator;
    if (!act?.playEffect) return;
    this.lastRumble = now;
    act
      .playEffect('dual-rumble', {
        duration: ms,
        strongMagnitude: clamp(strong * level, 0, 1),
        weakMagnitude: clamp(weak * level, 0, 1),
      })
      .catch(() => {});
  }
}

// ---------------------------------------------------------------- remapping

/**
 * Detects which axis or button the player moves. Call `poll()` every frame;
 * it returns a binding once the control has been pushed and held briefly.
 */
export class BindingDetector {
  private baseAxes: number[] = [];
  private baseButtons: number[] = [];
  private candidate: PadBinding | null = null;
  private extreme = 0;
  private holdTime = 0;
  private waitingRelease = false;
  private last: number[] = [];
  private still = 0;
  /** Accept sticks and wheels only. */
  axisOnly = false;

  constructor(private pad: Gamepad) {
    this.snapshot();
  }

  private snapshot(): void {
    const p = this.current();
    if (!p) return;
    this.baseAxes = [...p.axes];
    this.baseButtons = p.buttons.map((b) => b.value);
  }

  private current(): Gamepad | null {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.index === this.pad.index) return p;
    return null;
  }

  /** After a step, wait for the control to return to rest before the next. */
  next(): void {
    this.candidate = null;
    this.holdTime = 0;
    this.still = 0;
    this.waitingRelease = true;
  }

  /** The controls are back at rest after `next()`. */
  get released(): boolean {
    return !this.waitingRelease;
  }

  poll(dt: number): PadBinding | null {
    const p = this.current();
    if (!p) return null;
    if (this.waitingRelease) {
      const now = [...p.axes, ...p.buttons.map((b) => b.value)];
      const base = [...this.baseAxes, ...this.baseButtons];
      const moved = now.some((v, i) => Math.abs(v - (base[i] ?? 0)) > 0.3);
      // Some triggers only report their true rest value after the first
      // touch: if nothing moves for a second, that is the new rest.
      this.still = now.every((v, i) => Math.abs(v - (this.last[i] ?? 0)) < 0.02) ? this.still + dt : 0;
      this.last = now;
      if (!moved) this.waitingRelease = false;
      else if (this.still > 1) {
        this.snapshot();
        this.waitingRelease = false;
      }
      return null;
    }
    if (!this.candidate) {
      let bestAxis = -1;
      let bestDelta = 0.5;
      p.axes.forEach((v, i) => {
        const d = Math.abs(v - (this.baseAxes[i] ?? 0));
        if (d > bestDelta) {
          bestDelta = d;
          bestAxis = i;
        }
      });
      // Analog trigger buttons also count; prefer buttons (cleaner reading).
      const btn = this.axisOnly ? -1 : p.buttons.findIndex((b, i) => b.value - (this.baseButtons[i] ?? 0) > 0.5);
      if (btn >= 0) this.candidate = { kind: 'button', index: btn };
      else if (bestAxis >= 0) {
        this.candidate = { kind: 'axis', index: bestAxis, rest: this.baseAxes[bestAxis] ?? 0 };
        this.extreme = p.axes[bestAxis];
      }
      this.holdTime = 0;
      return null;
    }
    // Track the furthest point for 0.5 s so pedals/wheels get full range.
    const c = this.candidate;
    if (c.kind === 'axis') {
      const v = p.axes[c.index];
      if (Math.abs(v - (c.rest ?? 0)) > Math.abs(this.extreme - (c.rest ?? 0))) this.extreme = v;
    }
    this.holdTime += dt;
    if (this.holdTime < 0.5) return null;
    if (c.kind === 'axis') {
      let rest = c.rest ?? 0;
      // A stick or wheel centred near 0 is treated as centred exactly.
      if (Math.abs(rest) < 0.15) rest = 0;
      return { kind: 'axis', index: c.index, rest, full: this.extreme };
    }
    return c;
  }
}

export function saveMapping(pad: Gamepad, mapping: PadMapping): void {
  if (Object.keys(mapping).length) settings.padMappings[pad.id] = mapping;
  else delete settings.padMappings[pad.id];
  saveSettings();
}

/** Binds one control (null: nothing; undefined: back to the default). An
 *  input does one job: another control holding it is left unbound. */
export function bindControl(pad: Gamepad, c: PadControl, b: PadBinding | null | undefined): void {
  const m: PadMapping = { ...mappingFor(pad) };
  if (b) for (const { key } of CONTROLS) if (key !== c && m[key] && sameInput(m[key]!, b)) m[key] = null;
  if (b === undefined) delete m[c];
  else m[c] = b;
  saveMapping(pad, m);
}

export function clearMapping(pad: Gamepad): void {
  saveMapping(pad, {});
}
