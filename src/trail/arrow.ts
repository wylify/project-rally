// The trail's navigation arrow: a chunky low-poly 3D arrow, flat-shaded and
// drawn small then blown up (as the game's picture is), with the distance
// under it. Settings → NAVIGATION picks whether it shows, where and how big.
// Drawn on its own little canvas, only when the heading changes.

import { settings } from '../settings';

// ------------------------------------------------------------------ aiming
/** Metres past a gate's line, still not through it, before the arrow sends the
 *  car round to take it again. */
const AIM_PAST = 4;
/** How far beyond the line the arrow aims (m): close in, it points through the
 *  gate and never back at it. */
const AIM_LEAD = 10;
/** Where the arrow sends a car that has gone by: this far before the line (m). */
const AIM_AGAIN = 10;

/** The spot the arrow points at for a gate (or the finish line) with its middle
 *  at (cx, cz), faced along the unit (fx, fz), `half` metres either side of the
 *  middle, from a car at (x, z). Not the middle itself: that swings round
 *  behind the car as it goes through. */
export function arrowAim(cx: number, cz: number, fx: number, fz: number, half: number, x: number, z: number): { x: number; z: number } {
  const before = -((x - cx) * fx + (z - cz) * fz);
  if (before < -AIM_PAST) return { x: cx - fx * AIM_AGAIN, z: cz - fz * AIM_AGAIN };
  // Sideways along (-fz, fx): the nearest part of the gate's mouth.
  const side = (x - cx) * -fz + (z - cz) * fx;
  const u = Math.max(-half * 0.6, Math.min(half * 0.6, side));
  return { x: cx - fz * u + fx * AIM_LEAD, z: cz + fx * u + fz * AIM_LEAD };
}

// ------------------------------------------------------------------ the arrow
export type ArrowKind = 'next' | 'finish' | 'back' | 'warn';
const COLOUR: Record<ArrowKind, [number, number, number]> = {
  next: [255, 176, 58],
  finish: [240, 240, 240],
  back: [255, 80, 56],
  warn: [255, 116, 18],
};

/** Canvas pixels: small on purpose, shown about twice this size. */
const W = 60;
const H = 48;
/** The camera looks down on the arrow from this far above the horizon. */
const PITCH = (40 * Math.PI) / 180;
const THICK = 0.5;
/** Outline seen from above: x to the right, y forward (the way it points). */
const SHAPE: [number, number][] = [[0, 1.08], [0.86, 0.1], [0.36, 0.1], [0.36, -0.92], [-0.36, -0.92], [-0.36, 0.1], [-0.86, 0.1]];

type Pt = [number, number];

/** Draws the arrow turned `rel` radians clockwise from straight ahead. */
function drawArrow(g: CanvasRenderingContext2D, rel: number, kind: ArrowKind): void {
  const c = Math.cos(rel);
  const s = Math.sin(rel);
  const flat = SHAPE.map(([x, y]) => [x * c + y * s, y * c - x * s] as Pt);
  const cp = Math.cos(PITCH);
  const sp = Math.sin(PITCH);
  // Height h above the ground plane, y away from the player.
  const project = ([x, y]: Pt, h: number): Pt => {
    const depth = y * cp - h * sp;
    const k = (23 * 5) / (5 + depth);
    return [W / 2 + x * k, H / 2 + 2 - (y * sp + h * cp) * k];
  };
  const top = flat.map((p) => project(p, THICK / 2));
  const bottom = flat.map((p) => project(p, -THICK / 2));
  const path = (pts: Pt[]) => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
  };
  const [r, gr, b] = COLOUR[kind];
  const shade = (k: number) => `rgb(${Math.min(255, r * k) | 0},${Math.min(255, gr * k) | 0},${Math.min(255, b * k) | 0})`;
  g.clearRect(0, 0, W, H);
  g.lineJoin = 'miter';
  // Hard shadow, down and to the right.
  g.save();
  g.translate(3, 4);
  path(bottom);
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fill();
  g.restore();
  // Dark edge all round: drawn fat first, the faces then cover its inner half.
  g.strokeStyle = '#17100a';
  g.lineWidth = 3;
  path(bottom);
  g.stroke();
  // The sides turned toward the camera, furthest first.
  const sides = flat.map((p, i) => {
    const q = flat[(i + 1) % flat.length];
    const nx = -(q[1] - p[1]);
    const ny = q[0] - p[0];
    const l = Math.hypot(nx, ny) || 1;
    return { i, j: (i + 1) % flat.length, nx: nx / l, ny: ny / l, depth: p[1] + q[1] };
  });
  // (The outline runs clockwise from above: (-dy, dx) points out of it.)
  sides.filter((f) => f.ny < 0.05).sort((a, b) => b.depth - a.depth).forEach((f) => {
    const quad = [top[f.i], top[f.j], bottom[f.j], bottom[f.i]];
    path(quad);
    // Lit from the upper left.
    g.fillStyle = shade(0.44 + 0.26 * Math.max(0, -f.nx * 0.8 - f.ny * 0.4));
    g.fill();
  });
  g.lineWidth = 2;
  path(top);
  g.stroke();
  g.fillStyle = shade(1);
  g.fill();
  if (kind === 'finish') {
    // Chequered, as the flag.
    g.save();
    path(top);
    g.clip();
    g.fillStyle = '#17100a';
    for (let y = 0; y < H; y += 6) for (let x = (y / 6) % 2 ? 6 : 0; x < W; x += 12) g.fillRect(x, y, 6, 6);
    g.restore();
  }
  // A bright edge on the left: the facet catching the light.
  g.strokeStyle = shade(1.35);
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(...top[4]);
  g.lineTo(...top[5]);
  g.lineTo(...top[6]);
  g.lineTo(...top[0]);
  g.stroke();
}

// ------------------------------------------------------------------ on screen
const STYLE = `
#arrowBox .gate-arrow { --ns: 1; --w: 120px; display: flex; flex-direction: column; align-items: center; min-width: calc(var(--w) * var(--ns)); font-size: calc(24px * var(--ns)); line-height: 1; pointer-events: none; text-align: center; }
#arrowBox[data-pos='top'] { top: 10px; bottom: auto; left: 0; right: 0; max-width: none; display: flex; justify-content: center; pointer-events: none; }
body.touch #arrowBox[data-pos='top'] { top: 4px; }
/* A minimap left at the top too stands beside the arrow, not under it in the view. */
body:not(.touch):has(#arrowBox[data-pos='top']:not([style*='none'])) .minimap[data-pos='top'] { left: 33%; }
body.touch #arrowBox .gate-arrow { --w: 100px; font-size: calc(21px * var(--ns)); }
.gate-arrow canvas { width: calc(var(--w) * var(--ns)); height: calc(var(--w) * var(--ns) * ${H} / ${W}); image-rendering: pixelated; display: block; }
.gate-arrow span { font-weight: 700; letter-spacing: 1px; font-variant-numeric: tabular-nums; white-space: nowrap; text-shadow: 2px 2px 0 #000, 0 0 3px #000; }
.gate-arrow small { display: block; font-size: 0.55em; margin-bottom: 0.15em; }
.gate-arrow.back small { color: #ff8a6a; }
.gate-arrow.warn small { color: #ff9a3a; }
`;

export class GateArrow {
  private box: HTMLElement;
  private root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private what: HTMLElement;
  private dist: HTMLElement;
  private shownAngle = NaN;
  private shownKind = '';
  private shownDist = '';
  private shownWhat = '';

  constructor() {
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);
    this.box = document.createElement('div');
    this.box.id = 'arrowBox';
    this.box.className = 'bl';
    this.box.style.display = 'none';
    this.box.innerHTML = `<div class="gate-arrow" id="gateArrow"><canvas width="${W}" height="${H}" aria-hidden="true"></canvas><span><small></small><b></b></span></div>`;
    this.root = this.box.firstElementChild as HTMLElement;
    this.canvas = this.box.querySelector('canvas')!;
    this.g = this.canvas.getContext('2d')!;
    this.what = this.box.querySelector('small')!;
    this.dist = this.box.querySelector('b')!;
    document.getElementById('hud')?.appendChild(this.box);
    this.apply();
  }

  /** Where and how big (Settings → NAVIGATION). */
  apply(): void {
    this.box.dataset.pos = settings.trailArrowPos;
    this.root.style.setProperty('--ns', String(settings.trailArrowSize));
    this.canvas.style.display = settings.trailArrow ? '' : 'none';
    this.dist.style.display = settings.trailDistance ? '' : 'none';
    this.shownWhat = '';
  }

  /** The box is there for the whole of a trail run, so the HUD layout keeps
   *  room for it; it is blank while there is nothing to point at. */
  show(on: boolean): void {
    this.box.style.display = on ? '' : 'none';
    if (!on) this.blank();
  }

  blank(): void {
    this.root.style.visibility = 'hidden';
  }

  /** `rel`: radians clockwise from the car's heading; `m`: metres to the gate,
   *  or null for none to give. */
  point(rel: number, m: number | null, kind: ArrowKind, what: string): void {
    this.root.style.visibility = '';
    const step = Math.round((rel * 180) / Math.PI / 4);
    if (settings.trailArrow && (step !== this.shownAngle || kind !== this.shownKind)) {
      this.shownAngle = step;
      this.shownKind = kind;
      drawArrow(this.g, (step * 4 * Math.PI) / 180, kind);
    }
    // 5 m steps close in, 10 m further out: fewer redraws, easier to read.
    const label = m === null ? '' : `${m < 100 ? Math.round(m / 5) * 5 : Math.round(m / 10) * 10} M`;
    if (label !== this.shownDist) {
      this.shownDist = label;
      this.dist.textContent = label;
    }
    if (what + kind !== this.shownWhat) {
      this.shownWhat = what + kind;
      this.root.className = `gate-arrow ${kind}`;
      // With the arrow and the distance both off, only the warnings are left.
      this.what.textContent = !settings.trailArrow && !settings.trailDistance && kind === 'next' ? '' : what;
    }
  }
}
