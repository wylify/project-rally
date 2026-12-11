// Merges keyboard, gamepad/wheel and touch into one DriveInput.
// Every source is read each frame; whichever is in use wins.

import type { DriveInput } from './vehicle';
import { clamp } from './noise';
import { GamepadInput } from './gamepad';
import { settings } from './settings';
import { TouchControls, isTouchDevice } from './touch';

export type InputSource = 'keyboard' | 'gamepad' | 'touch';

export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private kSteer = 0;
  private kThrottle = 0;
  private kBrake = 0;
  state: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 };
  /** Look-around request, -1..1 (x: right, y: up); 0 = straight ahead. */
  look = { x: 0, y: 0 };
  /** Camera stick in orbit mode: turns the camera, which stays put. */
  orbit = { x: 0, y: 0 };
  private mouseId: number | null = null;
  private mouse0 = { x: 0, y: 0 };
  private mouseAt = { x: 0, y: 0 };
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
    addEventListener('blur', () => {
      this.keys.clear();
      this.mouseId = null;
    });
    this.touch = new TouchControls((c) => this.press(c));

    // Mouse: hold any button on the game view and drag to look around; the
    // view swings back when it is released.
    const canvas = document.getElementById('game');
    if (canvas) {
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      canvas.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || this.mouseId !== null) return;
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          /* fine */
        }
        this.mouseId = e.pointerId;
        this.mouse0 = { x: e.clientX, y: e.clientY };
        this.mouseAt = { x: e.clientX, y: e.clientY };
        this.setSource('keyboard');
      });
      canvas.addEventListener('pointermove', (e) => {
        if (e.pointerId === this.mouseId) this.mouseAt = { x: e.clientX, y: e.clientY };
      });
      const end = (e: PointerEvent) => {
        if (e.pointerId === this.mouseId) this.mouseId = null;
      };
      canvas.addEventListener('pointerup', end);
      canvas.addEventListener('pointercancel', end);
      canvas.addEventListener('lostpointercapture', end);
    }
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

  /** Left or right held on the keyboard or a pad (-1, 0, 1): menu rows that run while held. */
  get sideHeld(): number {
    const pad = this.pad.sideHeld;
    return this.down('ArrowLeft', 'KeyA') || pad < 0 ? -1 : this.down('ArrowRight', 'KeyD') || pad > 0 ? 1 : 0;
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

    // Look: the right stick, a mouse drag, Q/E/X keys, or a drag in the
    // middle of the touch screen.
    const orbiting = settings.padCamStick === 'orbit';
    this.orbit.x = orbiting ? pad.lookX : 0;
    this.orbit.y = orbiting ? pad.lookY : 0;
    let lx = orbiting ? 0 : pad.lookX;
    let ly = orbiting ? 0 : pad.lookY;
    if (pad.lookBack) {
      lx = 1;
      ly = 0;
    }
    if (!lx && !ly && this.mouseId !== null) {
      // Dragging across 40% of the window turns the view fully round.
      lx = clamp((this.mouseAt.x - this.mouse0.x) / (innerWidth * 0.4), -1, 1);
      ly = clamp((this.mouse0.y - this.mouseAt.y) / (innerHeight * 0.35), -1, 1);
    }
    if (!lx && !ly) {
      // Q / E glance left / right; X (or both) looks behind.
      const ql = this.down('KeyQ');
      const qr = this.down('KeyE');
      if (this.down('KeyX') || (ql && qr)) lx = 1;
      else lx = (qr ? 0.5 : 0) - (ql ? 0.5 : 0);
    }
    if (!lx && !ly && this.source === 'touch') {
      lx = this.touch.look.x;
      ly = this.touch.look.y;
    }
    this.look.x = lx;
    this.look.y = ly;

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
