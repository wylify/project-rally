// Pixel-art controller pictures, drawn in code: the live controller on the
// controller screen and the little button icons in menus.

import type { PadBinding, PadIcons } from './settings';
import { settings } from './settings';
import { BTN } from './gamepad';

export type PadStyle = Exclude<PadIcons, 'auto'>;

export function padStyle(pad: Gamepad | null): PadStyle {
  if (settings.padIcons !== 'auto') return settings.padIcons;
  const id = pad?.id ?? '';
  if (/054c|dualsense|dualshock|playstation/i.test(id)) return 'playstation';
  if (/057e|nintendo|pro controller|joy-?con/i.test(id)) return 'nintendo';
  return 'xbox';
}

const INK = '#0a0e18';
const EDGE = '#e8ecf8';
const BODY = '#3a4468';
const BODY_LIGHT = '#515d8a';
const BODY_DARK = '#262d49';
const KEY = '#161b2e';
const ACCENT = '#ffd23a';
const TARGET = '#5cff7a';

// 3×5 pixel font: rows top to bottom, three bits each.
const FONT: Record<string, string> = {
  A: '25755', B: '65656', D: '65556', E: '74647', L: '44447', R: '65655', S: '34216', T: '72222',
  U: '55557', X: '55255', Y: '55222', '0': '75557', '1': '26227', '2': '71747', '3': '71317',
  '4': '55711', '5': '74717', '6': '74757', '7': '71222', '8': '75757', '9': '75717',
  Z: '71247', '+': '02720', '-': '00700', '?': '71202',
};

type G = CanvasRenderingContext2D;

function rect(g: G, x: number, y: number, w: number, h: number, c: string): void {
  g.fillStyle = c;
  g.fillRect(x, y, w, h);
}

function text(g: G, s: string, x: number, y: number, c: string): void {
  for (const ch of s) {
    const rows = FONT[ch] ?? FONT['?'];
    for (let r = 0; r < 5; r++) for (let b = 0; b < 3; b++) if (Number(rows[r]) & (4 >> b)) rect(g, x + b, y + r, 1, 1, c);
    x += 4;
  }
}

const textWidth = (s: string) => s.length * 4 - 1;

/** A filled disc of hard pixels. */
function disc(g: G, cx: number, cy: number, r: number, c: string): void {
  for (let y = -r; y <= r; y++) {
    const w = Math.floor(Math.sqrt((r + 0.4) ** 2 - y * y));
    rect(g, cx - w, cy + y, w * 2 + 1, 1, c);
  }
}

// ---------------------------------------------------------------- face buttons

interface Face {
  colour: string;
  /** A letter, or a 5×5 shape. */
  mark: string | string[];
  name: string;
}

const SHAPES = {
  cross: ['10001', '01010', '00100', '01010', '10001'],
  circle: ['01110', '10001', '10001', '10001', '01110'],
  square: ['11111', '10001', '10001', '10001', '11111'],
  triangle: ['00100', '01010', '01010', '10001', '11111'],
};

/** By standard button index: bottom, right, left, top. */
const FACES: Record<PadStyle, Face[]> = {
  xbox: [
    { colour: '#4fd36a', mark: 'A', name: 'A' },
    { colour: '#ff5a4a', mark: 'B', name: 'B' },
    { colour: '#4aa8ff', mark: 'X', name: 'X' },
    { colour: '#ffd23a', mark: 'Y', name: 'Y' },
  ],
  playstation: [
    { colour: '#7fb2ff', mark: SHAPES.cross, name: 'CROSS' },
    { colour: '#ff7a8a', mark: SHAPES.circle, name: 'CIRCLE' },
    { colour: '#f0a0e0', mark: SHAPES.square, name: 'SQUARE' },
    { colour: '#5fe0c0', mark: SHAPES.triangle, name: 'TRIANGLE' },
  ],
  nintendo: [
    { colour: '#e8ecf8', mark: 'B', name: 'B' },
    { colour: '#e8ecf8', mark: 'A', name: 'A' },
    { colour: '#e8ecf8', mark: 'Y', name: 'Y' },
    { colour: '#e8ecf8', mark: 'X', name: 'X' },
  ],
};

const SHOULDERS: Record<PadStyle, Record<number, string>> = {
  xbox: { [BTN.LB]: 'LB', [BTN.RB]: 'RB', [BTN.LT]: 'LT', [BTN.RT]: 'RT', [BTN.L3]: 'LS', [BTN.R3]: 'RS' },
  playstation: { [BTN.LB]: 'L1', [BTN.RB]: 'R1', [BTN.LT]: 'L2', [BTN.RT]: 'R2', [BTN.L3]: 'L3', [BTN.R3]: 'R3' },
  nintendo: { [BTN.LB]: 'L', [BTN.RB]: 'R', [BTN.LT]: 'ZL', [BTN.RT]: 'ZR', [BTN.L3]: 'LS', [BTN.R3]: 'RS' },
};

const OTHER: Record<number, string> = {
  [BTN.BACK]: 'BACK', [BTN.START]: 'START', [BTN.UP]: 'D-PAD UP', [BTN.DOWN]: 'D-PAD DOWN',
  [BTN.LEFT]: 'D-PAD LEFT', [BTN.RIGHT]: 'D-PAD RIGHT', 16: 'HOME',
};

export function bindingName(b: PadBinding, pad: Gamepad): string {
  if (pad.mapping !== 'standard') return `${b.kind === 'button' ? 'BUTTON' : 'AXIS'} ${b.index}`;
  const style = padStyle(pad);
  if (b.kind === 'button') return FACES[style][b.index]?.name ?? SHOULDERS[style][b.index] ?? OTHER[b.index] ?? `BUTTON ${b.index}`;
  const stick = b.index < 2 ? 'L STICK' : b.index < 4 ? 'R STICK' : null;
  if (!stick) return `AXIS ${b.index}`;
  const up = (b.full ?? 1) < (b.rest ?? 0);
  return `${stick} ${b.index % 2 ? (up ? 'UP' : 'DOWN') : up ? 'LEFT' : 'RIGHT'}`;
}

// ---------------------------------------------------------------- icons

const icons = new Map<string, string>();

function faceButton(g: G, cx: number, cy: number, f: Face, lit: boolean): void {
  disc(g, cx, cy, 5, INK);
  disc(g, cx, cy, 4, lit ? f.colour : BODY_DARK);
  const c = lit ? INK : f.colour;
  if (typeof f.mark === 'string') text(g, f.mark, cx - 1, cy - 2, c);
  else f.mark.forEach((row, y) => [...row].forEach((v, x) => v === '1' && rect(g, cx - 2 + x, cy - 2 + y, 1, 1, c)));
}

function paintIcon(g: G, b: PadBinding, pad: Gamepad): number {
  const style = padStyle(pad);
  const standard = pad.mapping === 'standard';
  if (standard && b.kind === 'button' && b.index < 4) {
    disc(g, 6, 6, 6, BODY_LIGHT);
    faceButton(g, 6, 6, FACES[style][b.index], false);
    return 13;
  }
  if (standard && b.kind === 'button' && b.index >= 12 && b.index <= 15) {
    rect(g, 4, 0, 5, 13, INK);
    rect(g, 0, 4, 13, 5, INK);
    rect(g, 5, 1, 3, 11, BODY_LIGHT);
    rect(g, 1, 5, 11, 3, BODY_LIGHT);
    const [x, y] = [[5, 1], [5, 9], [1, 5], [9, 5]][b.index - 12];
    rect(g, x, y, 3, 3, ACCENT);
    return 13;
  }
  const stick = standard && b.kind === 'axis' && b.index < 4;
  if (stick) {
    const side = b.index < 2 ? 'L' : 'R';
    disc(g, 6, 6, 6, INK);
    disc(g, 6, 6, 5, BODY_LIGHT);
    text(g, side, 5, 4, EDGE);
    // An arrow beside the stick shows the direction that counts.
    const back = (b.full ?? 1) < (b.rest ?? 0);
    const vertical = b.index % 2 === 1;
    for (let i = 0; i < 3; i++) {
      const w = 5 - i * 2;
      if (vertical) rect(g, 15 + i, back ? 5 - i * 2 : 7 + i * 2, w, 2, ACCENT);
      else rect(g, back ? 16 - i : 14 + i, 4 + i, 2, w, ACCENT);
    }
    return 21;
  }
  const label = (standard && b.kind === 'button' && (SHOULDERS[style][b.index] ?? (b.index === BTN.START ? '+' : b.index === BTN.BACK ? '-' : null))) || `${b.kind === 'button' ? 'B' : 'A'}${b.index}`;
  const w = textWidth(label) + 8;
  rect(g, 1, 1, w - 2, 11, INK);
  rect(g, 0, 2, w, 9, INK);
  rect(g, 2, 2, w - 4, 9, BODY_LIGHT);
  rect(g, 1, 3, w - 2, 7, BODY_LIGHT);
  rect(g, 2, 9, w - 4, 2, BODY_DARK);
  text(g, label, 4, 4, EDGE);
  return w;
}

/** An <img> of the button or stick, for menu rows. */
export function bindingIcon(b: PadBinding, pad: Gamepad): string {
  const key = [padStyle(pad), pad.mapping, b.kind, b.index, (b.full ?? 1) < (b.rest ?? 0)].join(':');
  let html = icons.get(key);
  if (!html) {
    const work = document.createElement('canvas');
    work.width = 32;
    work.height = 13;
    const w = paintIcon(work.getContext('2d')!, b, pad);
    const out = document.createElement('canvas');
    out.width = w;
    out.height = 13;
    out.getContext('2d')!.drawImage(work, 0, 0);
    html = `<img class="padicon" src="${out.toDataURL()}" width="${w * 2}" height="26" alt="">`;
    icons.set(key, html);
  }
  return html;
}

// ---------------------------------------------------------------- live pad

const W = 112;
const PAD_H = 74;
const MAX_AXES = 8;

/** The controller's outline, grown by `grow` pixels for its edges. */
function bodyShape(g: G, grow: number, c: string): void {
  const part = (x: number, y: number, w: number, h: number) => rect(g, x - grow, y - grow, w + grow * 2, h + grow * 2, c);
  part(24, 16, 64, 32);
  part(16, 19, 80, 28);
  part(12, 24, 88, 22);
  part(9, 32, 94, 18);
  // Grips.
  part(8, 46, 24, 14);
  part(80, 46, 24, 14);
  part(10, 60, 18, 5);
  part(84, 60, 18, 5);
}

/**
 * Draws the controller as it is being used right now. `target` is a binding to
 * flash (the one being changed); pads without the standard layout still move
 * the picture where they happen to match, and the axis bars below show the rest.
 */
export function drawPad(canvas: HTMLCanvasElement, pad: Gamepad | null, time: number, target: PadBinding[] = []): void {
  const axes = Math.min(MAX_AXES, pad?.axes.length ?? 4);
  const h = PAD_H + Math.ceil(axes / 2) * 8 + 10;
  if (canvas.width !== W || canvas.height !== h) {
    canvas.width = W;
    canvas.height = h;
  }
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, W, h);
  const style = padStyle(pad);
  const val = (i: number) => pad?.buttons[i]?.value ?? 0;
  const on = (i: number) => !!pad?.buttons[i]?.pressed;
  const ax = (i: number) => pad?.axes[i] ?? 0;
  const blink = Math.floor(time * 4) % 2 === 0;
  const aimed = (kind: PadBinding['kind'], i: number) => blink && target.some((t) => t.kind === kind && t.index === i);
  const lit = (i: number, base: string) => (aimed('button', i) ? TARGET : on(i) ? ACCENT : base);

  // Triggers fill as they are squeezed.
  for (const [i, x] of [[BTN.LT, 22], [BTN.RT, 72]]) {
    rect(g, x - 1, 0, 20, 10, INK);
    rect(g, x, 1, 18, 8, aimed('button', i) ? TARGET : KEY);
    rect(g, x, 1, Math.round(18 * val(i)), 8, ACCENT);
    const label = SHOULDERS[style][i];
    text(g, label, x + 9 - Math.ceil(textWidth(label) / 2), 2, EDGE);
  }
  // Bumpers.
  for (const [i, x] of [[BTN.LB, 18], [BTN.RB, 68]]) {
    rect(g, x - 1, 10, 28, 9, INK);
    rect(g, x, 11, 26, 7, lit(i, BODY_LIGHT));
    const label = SHOULDERS[style][i];
    text(g, label, x + 13 - Math.ceil(textWidth(label) / 2), 12, on(i) ? INK : EDGE);
  }

  // The body sits below the bumpers.
  g.save();
  g.translate(0, 5);
  bodyShape(g, 2, INK);
  bodyShape(g, 1, EDGE);
  bodyShape(g, 0, BODY);
  rect(g, 24, 16, 64, 2, BODY_LIGHT);
  rect(g, 10, 62, 18, 3, BODY_DARK);
  rect(g, 84, 62, 18, 3, BODY_DARK);

  // Sticks: PlayStation pads have them level, the others offset.
  const ps = style === 'playstation';
  const dpad = ps ? [26, 29] : [40, 46];
  const left = ps ? [40, 45] : [26, 29];
  for (const [axis0, press, cx, cy] of [[0, BTN.L3, left[0], left[1]], [2, BTN.R3, 72, 46]]) {
    disc(g, cx, cy, 9, INK);
    disc(g, cx, cy, 8, aimed('axis', axis0) || aimed('axis', axis0 + 1) || aimed('button', press) ? TARGET : BODY_DARK);
    const x = cx + Math.round(Math.max(-1, Math.min(1, ax(axis0))) * 4);
    const y = cy + Math.round(Math.max(-1, Math.min(1, ax(axis0 + 1))) * 4);
    disc(g, x, y, 5, INK);
    disc(g, x, y, 4, on(press) || Math.hypot(ax(axis0), ax(axis0 + 1)) > 0.2 ? ACCENT : BODY_LIGHT);
    rect(g, x - 2, y - 3, 3, 1, EDGE);
  }

  // D-pad.
  const [dx, dy] = dpad;
  rect(g, dx - 4, dy - 8, 9, 17, INK);
  rect(g, dx - 8, dy - 4, 17, 9, INK);
  rect(g, dx - 3, dy - 7, 7, 15, KEY);
  rect(g, dx - 7, dy - 3, 15, 7, KEY);
  for (const [i, x, y] of [[BTN.UP, -2, -6], [BTN.DOWN, -2, 3], [BTN.LEFT, -6, -2], [BTN.RIGHT, 3, -2]]) rect(g, dx + x, dy + y, 5, 4, lit(i, KEY));

  // Face buttons.
  for (const [i, x, y] of [[BTN.A, 86, 37], [BTN.B, 95, 28], [BTN.X, 77, 28], [BTN.Y, 86, 19]]) {
    if (aimed('button', i)) disc(g, x, y, 6, TARGET);
    faceButton(g, x, y, FACES[style][i], on(i));
  }

  // Back and start.
  for (const [i, x] of [[BTN.BACK, 45], [BTN.START, 61]]) {
    rect(g, x - 1, 22, 8, 5, INK);
    rect(g, x, 23, 6, 3, lit(i, EDGE));
  }
  rect(g, 53, 30, 6, 4, on(16) ? ACCENT : BODY_DARK);

  g.restore();

  // Raw axes: what the controller actually sends.
  const top = PAD_H + 4;
  if (!pad) {
    text(g, '- - - -', 42, top + 4, EDGE);
    return;
  }
  for (let i = 0; i < axes; i++) {
    const x = (i % 2) * 58;
    const y = top + Math.floor(i / 2) * 8;
    text(g, String(i), x, y, EDGE);
    rect(g, x + 6, y, 46, 5, INK);
    rect(g, x + 7, y + 1, 44, 3, KEY);
    const v = Math.max(-1, Math.min(1, ax(i)));
    const len = Math.round(v * 22);
    rect(g, x + 29 + Math.min(0, len), y + 1, Math.abs(len), 3, aimed('axis', i) ? TARGET : ACCENT);
    rect(g, x + 29, y, 1, 5, EDGE);
  }
}
