// Merges keyboard, gamepad/wheel and touch into one DriveInput.
// Every source is read each frame; whichever is in use wins.

import type { DriveInput } from './vehicle';
import { clamp } from './noise';
import { GamepadInput } from './gamepad';
import { TouchControls, isTouchDevice } from './touch';

export type InputSource = 'keyboard' | 'gamepad' | 'touch';

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private kSteer = 0;
  private kThrottle = 0;
  private kBrake = 0;
  state: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
  source: InputSource = isTouchDevice() ? 'touch' : 'keyboard';
  onSourceChange: ((s: InputSource) => void) | null = null;
  readonly pad = new GamepadInput();
  readonly touch: TouchControls;
  /** Debug/autopilot hook: when set, replaces player input. */
  override: DriveInput | null = null;

  constructor() {
    addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      this.setSource('keyboard');
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    this.touch = new TouchControls((c) => this.press(c));
    addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.setSource('touch');
    });
  }

  private setSource(s: InputSource): void {
    if (this.source === s) return;
    this.source = s;
    this.onSourceChange?.(s);
  }

  press(code: string): void {
    this.pressed.add(code);
  }

  private down(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }

  /** True once per press (keyboard code, 'pad:N', 'nav:up/down', 'touch:x'). */
  consume(...codes: string[]): boolean {
    let hit = false;
    for (const c of codes)
      if (this.pressed.has(c)) {
        this.pressed.delete(c);
        hit = true;
      }
    return hit;
  }

  update(dt: number): DriveInput {
    // Keyboard with ramps so digital keys feel analogue.
    const left = this.down('ArrowLeft', 'KeyA');
    const right = this.down('ArrowRight', 'KeyD');
    const target = (right ? 1 : 0) - (left ? 1 : 0);
    const rate = target === 0 || Math.sign(target) !== Math.sign(this.kSteer) ? 8 : 3.6;
    this.kSteer += clamp(target - this.kSteer, -rate * dt, rate * dt);
    const thr = this.down('ArrowUp', 'KeyW') ? 1 : 0;
    const brk = this.down('ArrowDown', 'KeyS') ? 1 : 0;
    this.kThrottle += clamp(thr - this.kThrottle, -10 * dt, 6 * dt);
    this.kBrake += clamp(brk - this.kBrake, -10 * dt, 8 * dt);
    let steer = this.kSteer;
    let throttle = this.kThrottle;
    let brake = this.kBrake;
    let handbrake = this.down('Space') ? 1 : 0;

    const pad = this.pad.update(dt, (c) => this.press(c));
    if (pad.active) this.setSource('gamepad');
    const t = this.touch.update(dt);
    if (t.active) this.setSource('touch');

    // Merge: largest steering wins; pedals take the max of all sources.
    // Touch auto-accelerate only counts while touch is the active source.
    for (const src of [pad, this.source === 'touch' ? t : null]) {
      if (!src) continue;
      if (Math.abs(src.steer) > Math.abs(steer)) steer = src.steer;
      throttle = Math.max(throttle, src.throttle);
      brake = Math.max(brake, src.brake);
      handbrake = Math.max(handbrake, src.handbrake);
    }

    if (this.override) ({ steer, throttle, brake, handbrake } = this.override);
    this.state.steer = clamp(steer, -1, 1);
    this.state.throttle = clamp(throttle, 0, 1);
    this.state.brake = clamp(brake, 0, 1);
    this.state.handbrake = handbrake;
    return this.state;
  }

  endFrame(): void {
    this.pressed.clear();
  }
}
