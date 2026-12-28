// Settings → Controller: the live pixel-art controller, bindings (one at a
// time or all in turn), stick, camera and vibration options, and a test screen.

import { BindingDetector, CONTROLS, ControlInfo, bindControl, bindingsFor, clearMapping, firstPad, mappingFor, padName, saveMapping } from './gamepad';
import type { GamepadInput } from './gamepad';
import { bindingIcon, bindingName, drawPad, padStyle } from './padArt';
import { saveSettings, settings } from './settings';
import type { CamStick, PadControl, PadIcons, PadMapping, StickLayout } from './settings';

export interface MenuRow {
  label: string;
  sub?: string;
  action: () => void;
  /** ◀ ▶ through the row's values. */
  step?: (dir: -1 | 1) => void;
}

/** What the screen needs from the game's menu system. */
export interface MenuHost {
  show(): void;
  setMenu(container: HTMLElement, items: MenuRow[], sel: number): void;
  setBack(back: (() => void) | null): void;
  toast(msg: string): void;
  rumble: GamepadInput['rumble'];
}

type Page = 'home' | 'bindings' | 'sticks' | 'camera' | 'feedback';

/** Seconds to wait for a control before giving up (or skipping the step). */
const WAIT = 8;
/** Seconds the B button is held to leave the test screen. */
const LEAVE_HOLD = 1.2;

interface Capture {
  pad: Gamepad;
  detector: BindingDetector | null;
  delay: number;
  left: number;
  steps: ControlInfo[];
  step: number;
  /** Set up all: collected here and saved at the end. */
  mapping: PadMapping | null;
  /** Bound; waiting for the control to be let go. */
  done: number;
}

const LAYOUT: Record<StickLayout, string> = { default: 'LEFT STEERS · RIGHT CAMERA', southpaw: 'SOUTHPAW (right steers, left camera)', pedals: 'RIGHT STICK IS THROTTLE / BRAKE' };
const CAM_STICK: Record<CamStick, string> = { hold: 'LOOK (swings back)', orbit: 'ORBIT (stays where you put it)', off: 'OFF' };
const ICONS: Record<PadIcons, string> = { auto: 'AUTO', xbox: 'XBOX', playstation: 'PLAYSTATION', nintendo: 'NINTENDO' };
const CURVES: [number, string][] = [[1, 'LINEAR'], [1.35, 'SMOOTH'], [1.8, 'VERY SMOOTH']];

const el = (id: string) => document.getElementById(id)!;
const pct = (v: number) => `${Math.round(v * 100)}%`;

function next<T>(list: T[], v: T, dir: -1 | 1): T {
  return list[(list.indexOf(v) + dir + list.length) % list.length];
}

export class ControllerMenu {
  private page: Page = 'home';
  private back: () => void = () => {};
  private capture: Capture | null = null;
  private testing = false;
  private leaveHeld = 0;
  private shown = '';
  private time = 0;

  constructor(private host: MenuHost) {}

  /** The pad's presses belong to this screen (binding or testing). */
  get busy(): boolean {
    return !!this.capture || this.testing;
  }

  open(back: () => void, page: Page = 'home', sel: number | string = 0): void {
    this.back = back;
    this.page = page;
    this.capture = null;
    this.testing = false;
    this.host.show();
    this.host.setBack(page === 'home' ? back : () => this.open(back, 'home', PAGE_ROW[page]));
    const pad = firstPad();
    this.shown = pad?.id ?? '';
    el('padName').textContent = pad ? `${padName(pad)}${pad.mapping === 'standard' ? '' : ' · custom layout'}` : 'No controller: connect one and press any button';
    this.prompt('', '', page === 'bindings' ? 'Pick a control to change it' : '');
    const rows = this.rows(pad);
    const at = typeof sel === 'string' ? Math.max(0, rows.findIndex((r) => r.label === sel)) : sel;
    this.host.setMenu(el('padList'), rows, at);
    this.draw();
  }

  /** Redraws the page after a controller was plugged in or removed. */
  refresh(): void {
    if (!this.busy) this.open(this.back, this.page);
  }

  private rows(pad: Gamepad | null): MenuRow[] {
    const back = this.back;
    const here = (label: string) => this.open(back, this.page, label);
    const go = (page: Page) => () => this.open(back, page);
    const option = (label: string, sub: string, change: (dir: -1 | 1) => void): MenuRow => {
      const step = (dir: -1 | 1) => {
        change(dir);
        saveSettings();
        here(label);
      };
      return { label, sub, step, action: () => step(1) };
    };
    const done: MenuRow = { label: 'BACK', action: this.page === 'home' ? back : () => this.open(back, 'home', PAGE_ROW[this.page]) };

    if (this.page === 'home')
      return [
        { label: 'BINDINGS', sub: pad && settings.padMappings[pad.id] ? 'customized' : 'default', action: go('bindings') },
        { label: 'SET UP ALL', sub: 'wheels, pedals, any controller', action: () => this.start(CONTROLS, true) },
        { label: 'STICKS & TRIGGERS', sub: LAYOUT[settings.padLayout].split(' (')[0], action: go('sticks') },
        { label: 'CAMERA STICK', sub: CAM_STICK[settings.padCamStick].split(' (')[0], action: go('camera') },
        option('FORCE CONTROLLER LAYOUT', settings.padForceLayout ? 'ON (drag the screen to look around)' : 'OFF (touching shows touch controls)', () => (settings.padForceLayout = !settings.padForceLayout)),
        { label: 'VIBRATION & ICONS', sub: settings.rumble ? pct(settings.rumbleLevel) : 'OFF', action: go('feedback') },
        { label: 'TEST CONTROLS', sub: 'try every button and stick', action: () => this.startTest() },
        done,
      ];

    if (this.page === 'bindings') {
      if (!pad) return [done];
      const m = mappingFor(pad);
      const rows: MenuRow[] = CONTROLS.map((c) => {
        const list = bindingsFor(pad, c.key);
        const art = list.map((b) => bindingIcon(b, pad)).join('');
        const name = list.length === 1 ? bindingName(list[0], pad) : list.length ? '' : 'NOT SET';
        return { label: c.label, sub: `${m[c.key] !== undefined ? '★ ' : ''}${name} ${art}`, action: () => this.start([c], false) };
      });
      rows.push({
        label: 'RESET BINDINGS',
        sub: 'back to the defaults',
        action: () => {
          clearMapping(pad);
          this.host.toast('Controller bindings reset');
          here('RESET BINDINGS');
        },
      });
      return [...rows, done];
    }

    if (this.page === 'sticks')
      return [
        option('STICK LAYOUT', LAYOUT[settings.padLayout], (d) => (settings.padLayout = next<StickLayout>(['default', 'southpaw', 'pedals'], settings.padLayout, d))),
        option('STICK DEADZONE', pct(settings.padDeadzone), (d) => (settings.padDeadzone = next([0.03, 0.06, 0.08, 0.12, 0.16, 0.22], settings.padDeadzone, d))),
        option('STEERING RESPONSE', (CURVES.find((c) => c[0] === settings.padCurve) ?? CURVES[1])[1], (d) => (settings.padCurve = next(CURVES.map((c) => c[0]), settings.padCurve, d))),
        option('STEERING SENSITIVITY', pct(settings.padSteerSens), (d) => (settings.padSteerSens = next([0.7, 0.85, 1, 1.15, 1.3, 1.5], settings.padSteerSens, d))),
        option('TRIGGER DEADZONE', pct(settings.padTriggerDeadzone), (d) => (settings.padTriggerDeadzone = next([0.01, 0.04, 0.08, 0.15, 0.25], settings.padTriggerDeadzone, d))),
        done,
      ];

    if (this.page === 'camera')
      return [
        option('CAMERA STICK MODE', CAM_STICK[settings.padCamStick], (d) => (settings.padCamStick = next<CamStick>(['hold', 'orbit', 'off'], settings.padCamStick, d))),
        option('CAMERA SPEED', pct(settings.padLookSpeed), (d) => (settings.padLookSpeed = next([0.5, 0.75, 1, 1.5, 2], settings.padLookSpeed, d))),
        option('CAMERA DEADZONE', pct(settings.padLookDeadzone), (d) => (settings.padLookDeadzone = next([0.08, 0.15, 0.22, 0.3], settings.padLookDeadzone, d))),
        option('INVERT LEFT / RIGHT', settings.padInvertX ? 'ON' : 'OFF', () => (settings.padInvertX = !settings.padInvertX)),
        option('INVERT UP / DOWN', settings.padInvertY ? 'ON' : 'OFF', () => (settings.padInvertY = !settings.padInvertY)),
        { label: 'SET UP CAMERA STICK', sub: 'if the camera stick does nothing', action: () => this.start(CONTROLS.filter((c) => c.key === 'lookX' || c.key === 'lookY'), false) },
        done,
      ];

    return [
      option('VIBRATION', settings.rumble ? 'ON' : 'OFF', () => {
        settings.rumble = !settings.rumble;
        this.host.rumble(0.6, 0.6, 200);
      }),
      option('VIBRATION STRENGTH', pct(settings.rumbleLevel), (d) => {
        settings.rumbleLevel = next([0.25, 0.5, 0.75, 1], settings.rumbleLevel, d);
        this.host.rumble(0.8, 0.8, 200);
      }),
      option('BUTTON ICONS', settings.padIcons === 'auto' ? `AUTO (${ICONS[padStyle(pad)]})` : ICONS[settings.padIcons], (d) => (settings.padIcons = next<PadIcons>(['auto', 'xbox', 'playstation', 'nintendo'], settings.padIcons, d))),
      done,
    ];
  }

  private prompt(step: string, main: string, note: string): void {
    el('remapStep').textContent = step;
    el('remapPrompt').textContent = main;
    el('remapNote').textContent = note;
  }

  // -------------------------------------------------------------- binding

  private start(steps: ControlInfo[], all: boolean): void {
    const pad = firstPad();
    if (!pad) {
      this.host.toast('Connect a controller and press any button');
      return;
    }
    // (The delay lets go of the button that started this.)
    this.capture = { pad, detector: null, delay: 0.6, left: WAIT, steps, step: 0, mapping: all ? {} : null, done: 0 };
    const c = this.capture;
    const rows: MenuRow[] = [];
    if (steps.length > 1) rows.push({ label: 'SKIP THIS STEP', sub: 'keeps the default', action: () => this.advance(undefined) });
    else {
      rows.push({ label: 'USE DEFAULT', action: () => this.advance(undefined, true) });
      rows.push({ label: 'LEAVE UNBOUND', action: () => this.advance(null) });
    }
    rows.push({ label: 'CANCEL', action: () => this.cancel() });
    this.host.setBack(() => this.cancel());
    this.host.setMenu(el('padList'), rows, 0);
    this.showStep(c, '');
  }

  private showStep(c: Capture, note: string): void {
    const st = c.steps[c.step];
    const count = c.steps.length > 1 ? `STEP ${c.step + 1} / ${c.steps.length} · ` : '';
    const timeout = c.steps.length > 1 ? 'skips' : 'cancels';
    this.prompt(`${count}${timeout} in ${Math.ceil(c.left)} s`, st.prompt, note || (st.axisOnly ? 'Move a stick or wheel (not a button)' : ''));
  }

  /** Takes the current step's binding: a new one, null (unbound) or
   *  undefined (skipped; `reset` puts the default back). */
  private advance(b: PadMapping[PadControl], reset = false): void {
    const c = this.capture;
    if (!c || c.done > 0) return;
    const st = c.steps[c.step];
    if (c.mapping) {
      if (b !== undefined) c.mapping[st.key] = b;
    } else if (b !== undefined || reset) bindControl(c.pad, st.key, b);
    const note = `${st.label}: ${b ? bindingName(b, c.pad) : b === null ? 'unbound' : c.mapping || reset ? 'default' : 'unchanged'}`;
    c.step++;
    c.left = WAIT;
    c.detector?.next();
    if (c.step < c.steps.length) {
      this.showStep(c, note);
      return;
    }
    if (c.mapping) saveMapping(c.pad, c.mapping);
    c.done = 1.5;
    this.prompt('', 'Saved!', note);
  }

  private finish(): void {
    const c = this.capture;
    if (!c) return;
    const single = c.steps.length === 1;
    this.open(this.back, single ? 'bindings' : this.page, single ? c.steps[0].label : 0);
  }

  cancel(): void {
    if (this.testing) {
      this.open(this.back, 'home', 'TEST CONTROLS');
      return;
    }
    const c = this.capture;
    if (!c) return;
    const label = c.mapping ? 'SET UP ALL' : c.steps.length > 1 ? 'SET UP CAMERA STICK' : c.steps[0].label;
    this.open(this.back, c.mapping ? 'home' : c.steps.length > 1 ? this.page : 'bindings', label);
  }

  // -------------------------------------------------------------- testing

  private startTest(): void {
    this.testing = true;
    this.leaveHeld = 0;
    this.host.setBack(() => this.cancel());
    this.host.setMenu(el('padList'), [{ label: 'DONE', action: () => this.cancel() }], 0);
  }

  private testText(pad: Gamepad | null): void {
    if (!pad) return this.prompt('', '', 'Press any button on the controller');
    const active = CONTROLS.filter((c) => bindingsFor(pad, c.key).some((b) => (b.kind === 'button' ? pad.buttons[b.index]?.pressed : Math.abs((pad.axes[b.index] ?? 0) - (b.rest ?? 0)) > 0.3)));
    this.prompt('Hold the right face button (or ESC) to leave', 'TESTING', active.map((c) => c.label).join(' · ') || 'Press buttons, move the sticks');
  }

  // -------------------------------------------------------------- per frame

  /** Call every frame while the screen is showing. */
  update(dt: number): void {
    this.time += dt;
    const pad = firstPad();
    if (!this.busy && (pad?.id ?? '') !== this.shown) this.refresh();
    if (this.testing) {
      this.testText(pad);
      this.leaveHeld = pad?.buttons[1]?.pressed ? this.leaveHeld + dt : 0;
      if (this.leaveHeld > LEAVE_HOLD) this.cancel();
    }
    const c = this.capture;
    if (c) this.updateCapture(c, dt);
    this.draw();
  }

  private updateCapture(c: Capture, dt: number): void {
    if (c.done > 0) {
      c.done -= dt;
      c.detector?.poll(dt);
      if (c.done <= 0 || (c.detector?.released && c.done < 1)) this.finish();
      return;
    }
    if (c.delay > 0) {
      c.delay -= dt;
      if (c.delay <= 0) {
        c.detector = new BindingDetector(c.pad);
        c.detector.next();
      }
      return;
    }
    const d = c.detector!;
    d.axisOnly = !!c.steps[c.step].axisOnly;
    const b = d.poll(dt);
    if (b) return this.advance(b);
    const before = Math.ceil(c.left);
    c.left -= dt;
    if (c.left <= 0) {
      if (c.steps.length > 1) this.advance(undefined);
      else this.cancel();
    } else if (Math.ceil(c.left) !== before) this.showStep(c, el('remapNote').textContent ?? '');
  }

  private draw(): void {
    const pad = firstPad();
    const c = this.capture;
    const target = pad && c && c.done <= 0 ? bindingsFor(pad, c.steps[c.step].key) : [];
    drawPad(el('padArt') as HTMLCanvasElement, pad, this.time, target);
  }
}

/** The home page row that leads to each page. */
const PAGE_ROW: Record<Page, string> = { home: 'BINDINGS', bindings: 'BINDINGS', sticks: 'STICKS & TRIGGERS', camera: 'CAMERA STICK', feedback: 'VIBRATION & ICONS' };
