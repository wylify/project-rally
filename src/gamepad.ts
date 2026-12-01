// Gamepad / wheel support: analog steering and pedals, standard and custom
// mappings (remappable per controller), menu navigation, and rumble.

import { clamp } from './noise';
import { PadBinding, PadMapping, saveSettings, settings } from './settings';

export interface PadState {
  steer: number;
  throttle: number;
  brake: number;
  handbrake: number;
  active: boolean; // any driving control in use this frame
  /** Right stick look-around, -1..1 (x: right, y: up). */
  lookX: number;
  lookY: number;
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
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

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

/** Reads a pedal-style binding as 0..1. */
function readPedal(p: Gamepad, b: PadBinding): number {
  if (b.kind === 'button') return p.buttons[b.index]?.value ?? 0;
  const v = p.axes[b.index] ?? 0;
  const rest = b.rest ?? 0;
  const full = b.full ?? 1;
  if (Math.abs(full - rest) < 0.05) return 0;
  return clamp((v - rest) / (full - rest), 0, 1);
}

/** Reads a steering binding as -1..1 (positive = right). */
function readSteer(p: Gamepad, b: PadBinding): number {
  if (b.kind === 'button') return 0;
  const v = p.axes[b.index] ?? 0;
  const rest = b.rest ?? 0;
  const full = b.full ?? 1;
  const span = full - rest;
  if (Math.abs(span) < 0.05) return 0;
  return clamp((v - rest) / span, -1, 1);
}

function shapeSteer(x: number): number {
  const dz = settings.padDeadzone;
  const a = Math.abs(x);
  if (a < dz) return 0;
  const n = (a - dz) / (1 - dz);
  return Math.sign(x) * Math.pow(n, settings.padCurve);
}

function mappingFor(p: Gamepad): PadMapping {
  return settings.padMappings[p.id] ?? {};
}

export class GamepadInput {
  state: PadState = { steer: 0, throttle: 0, brake: 0, handbrake: 0, active: false, lookX: 0, lookY: 0 };
  private prevButtons: boolean[] = [];
  private navHeld = 0;
  private sideHeld = 0;
  private navTimer = 0;
  private lastRumble = 0;
  connectedName: string | null = null;
  onConnect: ((name: string, connected: boolean) => void) | null = null;

  constructor() {
    addEventListener('gamepadconnected', (e) => {
      this.connectedName = padName(e.gamepad);
      this.onConnect?.(this.connectedName, true);
    });
    addEventListener('gamepaddisconnected', (e) => {
      this.onConnect?.(padName(e.gamepad), false);
      this.connectedName = firstPad() ? padName(firstPad()!) : null;
    });
  }

  /** Polls the pad. `press` receives one-shot events like 'pad:0', 'nav:up'. */
  update(dt: number, press: (code: string) => void): PadState {
    const s = this.state;
    s.steer = s.throttle = s.brake = s.handbrake = s.lookX = s.lookY = 0;
    s.active = false;
    const p = firstPad();
    if (!p) return s;
    const m = mappingFor(p);
    const standard = p.mapping === 'standard';

    // Steering: mapped axis, else left stick; D-pad as digital fallback.
    let steer = m.steer ? readSteer(p, m.steer) : (p.axes[0] ?? 0);
    steer = shapeSteer(steer);
    if (standard || !m.steer) {
      if (p.buttons[BTN.LEFT]?.pressed) steer = -1;
      if (p.buttons[BTN.RIGHT]?.pressed) steer = 1;
    }

    // Pedals: mapped, else analog triggers.
    const throttle = m.throttle ? readPedal(p, m.throttle) : (p.buttons[BTN.RT]?.value ?? 0);
    const brake = m.brake ? readPedal(p, m.brake) : (p.buttons[BTN.LT]?.value ?? 0);

    // Right stick looks around the car (unless a custom binding uses it).
    const usesAxis = (i: number) =>
      [m.steer, m.throttle, m.brake, m.handbrake].some((b) => b?.kind === 'axis' && b.index === i);
    if (standard && !usesAxis(2) && !usesAxis(3)) {
      const rx = p.axes[2] ?? 0;
      const ry = p.axes[3] ?? 0;
      const mag = Math.hypot(rx, ry);
      const dz = 0.15;
      if (mag > dz) {
        const k = Math.min(1, (mag - dz) / (1 - dz)) / mag;
        s.lookX = clamp(rx * k, -1, 1);
        s.lookY = clamp(-ry * k, -1, 1);
      }
    }
    let hb = m.handbrake ? readPedal(p, m.handbrake) : 0;
    if (!m.handbrake) {
      const b = p.buttons;
      hb = b[BTN.A]?.pressed || b[BTN.B]?.pressed || b[BTN.RB]?.pressed ? 1 : 0;
    }

    // Small pedal deadzone so worn triggers don't creep.
    const pd = (v: number) => (v < 0.04 ? 0 : (v - 0.04) / 0.96);
    s.steer = clamp(steer, -1, 1);
    s.throttle = pd(throttle);
    s.brake = pd(brake);
    s.handbrake = hb > 0.5 ? 1 : 0;
    s.active = Math.abs(s.steer) > 0.02 || s.throttle > 0.02 || s.brake > 0.02 || s.handbrake > 0 || s.lookX !== 0 || s.lookY !== 0;

    // One-shot button presses.
    p.buttons.forEach((b, i) => {
      if (b.pressed && !this.prevButtons[i]) press('pad:' + i);
      this.prevButtons[i] = b.pressed;
    });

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
    if (!settings.rumble) return;
    const now = performance.now();
    if (now - this.lastRumble < ms * 0.8) return;
    const p = firstPad() as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, o: object) => Promise<unknown> } }) | null;
    const act = p?.vibrationActuator;
    if (!act?.playEffect) return;
    this.lastRumble = now;
    act
      .playEffect('dual-rumble', {
        duration: ms,
        strongMagnitude: clamp(strong, 0, 1),
        weakMagnitude: clamp(weak, 0, 1),
      })
      .catch(() => {});
  }
}

// ---------------------------------------------------------------- remapping

export type RemapStep = 'steer' | 'throttle' | 'brake' | 'handbrake';
export const REMAP_STEPS: { key: RemapStep; prompt: string }[] = [
  { key: 'steer', prompt: 'Steer fully RIGHT' },
  { key: 'throttle', prompt: 'Press THROTTLE fully' },
  { key: 'brake', prompt: 'Press BRAKE fully' },
  { key: 'handbrake', prompt: 'Press HANDBRAKE' },
];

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
    this.waitingRelease = true;
  }

  poll(dt: number): PadBinding | null {
    const p = this.current();
    if (!p) return null;
    if (this.waitingRelease) {
      const moved =
        p.axes.some((v, i) => Math.abs(v - (this.baseAxes[i] ?? 0)) > 0.3) ||
        p.buttons.some((b, i) => b.value - (this.baseButtons[i] ?? 0) > 0.3);
      if (!moved) this.waitingRelease = false;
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
      const btn = p.buttons.findIndex((b, i) => b.value - (this.baseButtons[i] ?? 0) > 0.5);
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
  settings.padMappings[pad.id] = mapping;
  saveSettings();
}

export function clearMapping(pad: Gamepad): void {
  delete settings.padMappings[pad.id];
  saveSettings();
}

export function describeBinding(b: PadBinding | undefined): string {
  if (!b) return 'default';
  return b.kind === 'button' ? `button ${b.index}` : `axis ${b.index}`;
}
