// On-screen touch controls: drag-to-steer, steering buttons or tilt, plus
// throttle / brake / handbrake pedals and pause/reset/camera buttons.
// Dragging in the middle of the screen looks around the car. The look zone is
// its own element between the steering and the pedals, and each finger stays
// with the element it first touched (pointer capture), so a steering drag
// that wanders into the middle keeps steering and never turns the camera.

import { clamp } from './noise';
import { settings } from './settings';

export interface TouchState {
  steer: number;
  throttle: number;
  brake: number;
  handbrake: number;
  active: boolean;
}

export function isTouchDevice(): boolean {
  return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
}

function capture(el: HTMLElement, id: number): void {
  try {
    el.setPointerCapture(id);
  } catch {
    /* pointer already gone: fine */
  }
}

type Btn = 'left' | 'right' | 'gas' | 'brake' | 'hand';

export class TouchControls {
  state: TouchState = { steer: 0, throttle: 0, brake: 0, handbrake: 0, active: false };
  root: HTMLElement;
  private held = new Map<Btn, Set<number>>();
  private dragId: number | null = null;
  private dragX0 = 0;
  private dragX = 0;
  private knob: HTMLElement;
  private base: HTMLElement;
  private steerZone: HTMLElement;
  private steerBtns: HTMLElement;
  private lookZone: HTMLElement;
  private lookId: number | null = null;
  private look0 = { x: 0, y: 0 };
  private lookAt = { x: 0, y: 0 };
  private looking = false;
  /** Look-around from a middle-screen drag, -1..1 (x: right, y: up). */
  look = { x: 0, y: 0 };
  private tilt = 0;
  private tiltOk = false;
  private btnSteer = 0;
  private gas = 0;
  private brk = 0;
  usedRecently = false;

  constructor(private press: (code: string) => void) {
    this.root = document.createElement('div');
    this.root.id = 'touch';
    this.root.innerHTML = `
      <div class="t-steer-zone"><div class="t-base"><div class="t-knob"></div></div><div class="t-hint">DRAG TO STEER</div></div>
      <div class="t-look-zone"></div>
      <div class="t-steer-btns"><div class="t-btn t-left" data-b="left">◀</div><div class="t-btn t-right" data-b="right">▶</div></div>
      <div class="t-pedals">
        <div class="t-btn t-hand" data-b="hand">HAND<br/>BRAKE</div>
        <div class="t-btn t-brake" data-b="brake">BRAKE</div>
        <div class="t-btn t-gas" data-b="gas">GAS</div>
      </div>
      <div class="t-top">
        <div class="t-small" data-p="cam">CAM</div>
        <div class="t-small" data-p="reset">↺</div>
        <div class="t-small" data-p="pause">II</div>
        <button type="button" class="t-small drivefs hidden" tabindex="-1">⛶</button>
      </div>`;
    document.body.appendChild(this.root);
    this.knob = this.root.querySelector('.t-knob')!;
    this.base = this.root.querySelector('.t-base')!;
    this.steerZone = this.root.querySelector('.t-steer-zone')!;
    this.steerBtns = this.root.querySelector('.t-steer-btns')!;
    this.lookZone = this.root.querySelector('.t-look-zone')!;

    // Drag to look around. Starts only after a small move, so a stray tap does nothing.
    const lz = this.lookZone;
    lz.addEventListener('pointerdown', (e) => {
      if (this.lookId !== null) return;
      e.preventDefault();
      capture(lz, e.pointerId);
      this.lookId = e.pointerId;
      this.look0 = { x: e.clientX, y: e.clientY };
      this.lookAt = { x: e.clientX, y: e.clientY };
      this.looking = false;
    });
    lz.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      this.lookAt = { x: e.clientX, y: e.clientY };
      if (Math.hypot(e.clientX - this.look0.x, e.clientY - this.look0.y) > 12) this.looking = true;
    });
    const lend = (e: PointerEvent) => {
      if (e.pointerId !== this.lookId) return;
      this.lookId = null;
      this.looking = false;
    };
    lz.addEventListener('pointerup', lend);
    lz.addEventListener('pointercancel', lend);
    lz.addEventListener('lostpointercapture', lend);

    // Held buttons (multi-touch: each button tracks its own pointers).
    this.root.querySelectorAll<HTMLElement>('[data-b]').forEach((el) => {
      const b = el.dataset.b as Btn;
      this.held.set(b, new Set());
      const down = (e: PointerEvent) => {
        e.preventDefault();
        capture(el, e.pointerId);
        this.held.get(b)!.add(e.pointerId);
        el.classList.add('on');
        this.usedRecently = true;
      };
      const up = (e: PointerEvent) => {
        this.held.get(b)!.delete(e.pointerId);
        if (!this.held.get(b)!.size) el.classList.remove('on');
      };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
    });
    // One-shot buttons.
    this.root.querySelectorAll<HTMLElement>('[data-p]').forEach((el) => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.press('touch:' + el.dataset.p);
      });
    });

    // Drag-to-steer anywhere in the left zone; the stick appears where you touch.
    const z = this.steerZone;
    z.addEventListener('pointerdown', (e) => {
      if (this.dragId !== null) return;
      e.preventDefault();
      capture(z, e.pointerId);
      this.dragId = e.pointerId;
      this.dragX0 = this.dragX = e.clientX;
      const r = z.getBoundingClientRect();
      this.base.style.left = `${e.clientX - r.left}px`;
      this.base.style.top = `${e.clientY - r.top}px`;
      z.classList.add('on');
      this.usedRecently = true;
    });
    z.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.dragId) this.dragX = e.clientX;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.dragId) return;
      this.dragId = null;
      z.classList.remove('on');
    };
    z.addEventListener('pointerup', end);
    z.addEventListener('pointercancel', end);
    z.addEventListener('lostpointercapture', end);

    // iOS Safari ignores "no zooming" in the viewport tag: stop a pinch while
    // driving, when two thumbs are on the screen.
    document.addEventListener('gesturestart', (e) => {
      if (!this.root.classList.contains('hidden')) e.preventDefault();
    }, { passive: false });
    addEventListener('deviceorientation', (e) => this.onOrientation(e));
    this.applyMode();
  }

  /** Must be called from a user gesture on iOS to get motion access. */
  async requestTilt(): Promise<boolean> {
    const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof D.requestPermission === 'function') {
      try {
        return (await D.requestPermission()) === 'granted';
      } catch {
        return false;
      }
    }
    return 'DeviceOrientationEvent' in window;
  }

  private onOrientation(e: DeviceOrientationEvent): void {
    if (e.beta === null || e.gamma === null) return;
    this.tiltOk = true;
    const angle = (screen.orientation?.angle ?? (window.orientation as number | undefined) ?? 0) as number;
    // Tilting the device like a steering wheel, whichever way up it is held.
    let t: number;
    if (angle === 90) t = e.beta;
    else if (angle === 270 || angle === -90) t = -e.beta;
    else if (angle === 180 || angle === -180) t = -e.gamma;
    else t = e.gamma;
    this.tilt = t;
  }

  applyMode(): void {
    const m = settings.touchSteer;
    this.steerZone.style.display = m === 'drag' ? '' : 'none';
    this.steerBtns.style.display = m === 'buttons' ? '' : 'none';
    this.root.classList.toggle('tilt', m === 'tilt');
    this.root.classList.toggle('drag', m === 'drag');
  }

  setVisible(v: boolean): void {
    this.root.classList.toggle('hidden', !v);
  }

  get tiltAvailable(): boolean {
    return this.tiltOk;
  }

  private isHeld(b: Btn): boolean {
    return (this.held.get(b)?.size ?? 0) > 0;
  }

  update(dt: number): TouchState {
    const s = this.state;
    const sens = settings.touchSensitivity;
    let steer = 0;
    if (settings.touchSteer === 'drag') {
      const radius = Math.min(innerWidth, innerHeight) * 0.19;
      if (this.dragId !== null) {
        const dx = clamp((this.dragX - this.dragX0) / radius, -1, 1);
        steer = Math.sign(dx) * Math.pow(Math.abs(dx), 1.2) * Math.min(1.4, sens);
        this.knob.style.transform = `translate(${dx * radius * 0.6}px, 0)`;
      } else this.knob.style.transform = '';
    } else if (settings.touchSteer === 'buttons') {
      const t = (this.isHeld('right') ? 1 : 0) - (this.isHeld('left') ? 1 : 0);
      const rate = t === 0 || Math.sign(t) !== Math.sign(this.btnSteer) ? 8 : 3.2 * sens;
      this.btnSteer += clamp(t - this.btnSteer, -rate * dt, rate * dt);
      steer = this.btnSteer;
    } else {
      // ±28° of tilt for full lock at sensitivity 1; small dead zone.
      const deg = this.tilt;
      const dz = 2.5;
      const v = Math.abs(deg) < dz ? 0 : (deg - Math.sign(deg) * dz) / (28 / sens);
      steer = clamp(v, -1, 1);
    }

    // Look: a drag across ~40% of the screen width turns the view fully round.
    if (this.looking) {
      this.look.x = clamp((this.lookAt.x - this.look0.x) / (innerWidth * 0.4), -1, 1);
      this.look.y = clamp((this.look0.y - this.lookAt.y) / (innerHeight * 0.35), -1, 1);
    } else this.look.x = this.look.y = 0;

    const gasHeld = this.isHeld('gas');
    const brakeHeld = this.isHeld('brake');
    const gasTarget = settings.autoAccelerate ? (brakeHeld ? 0 : 1) : gasHeld ? 1 : 0;
    this.gas += clamp(gasTarget - this.gas, -10 * dt, 6 * dt);
    this.brk += clamp((brakeHeld ? 1 : 0) - this.brk, -10 * dt, 8 * dt);

    s.steer = clamp(steer, -1, 1);
    s.throttle = this.gas;
    s.brake = this.brk;
    s.handbrake = this.isHeld('hand') ? 1 : 0;
    s.active =
      this.dragId !== null || gasHeld || brakeHeld || s.handbrake > 0 || this.isHeld('left') || this.isHeld('right') ||
      (settings.touchSteer === 'tilt' && this.usedRecently) || (settings.autoAccelerate && this.usedRecently);
    return s;
  }

  /** Clears held state (e.g. when a menu opens). */
  release(): void {
    this.held.forEach((set) => set.clear());
    this.root.querySelectorAll('.on').forEach((e) => e.classList.remove('on'));
    this.dragId = null;
    this.lookId = null;
    this.looking = false;
    this.look.x = this.look.y = 0;
    this.gas = this.brk = this.btnSteer = 0;
  }
}
