// The Baja Bug's livery decals: stripes, flames, camouflage, a faded roof...
// Each colourway (liveries.ts) names one theme; nothing in the model changes.
//
// The decals are baked into the bug's dirt atlas (buggyGrime.ts), which every
// body triangle already reaches through `aGrime`: they are painted first, at
// full strength, and the shared dirt is laid over them, so every colourway
// keeps the same mud and wear. The shader draws the atlas over the palette
// paint by its alpha (retroMaterial `grime`), so a decal costs no draw call, no
// vertex and no extra texture: each bug owns one atlas the size of the dirt's.
//
// Decals are drawn in metres, in body space, on the views of the atlas: the
// two sides (z, y), the top (z, x), the front and the rear (x, y). Anything
// facing a view where a decal lies wears it, so decals keep off the places
// where other parts face the same way: the sills, the bare engine at the back,
// the roof under the rack, and the number plates (cleared afterwards).

import * as THREE from 'three';
import { H, RECT, TO, W, grimeTexture } from './buggyGrime';
import type { BuggyColors, LiveryArt } from './types';

type Face = keyof typeof TO;
type P = [number, number];
type Ctx = CanvasRenderingContext2D;

const css = (hex: number, a = 1) => `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${a})`;
const mix = (a: number, b: number, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

/** Pixels per metre along each axis of a view. */
const scale = (f: Face): P => {
  const [x0, y0] = TO[f](0, 0);
  const [x1] = TO[f](1, 0);
  const [, y1] = TO[f](0, 1);
  return [Math.abs(x1 - x0), Math.abs(y1 - y0)];
};

/** The belt line of the shell's side, tail to nose (z, y): side decals hang under it. */
const BELT: P[] = [[-1.83, 0.34], [-1.61, 0.42], [-1.32, 0.46], [-1.08, 0.47], [0.05, 0.46], [0.6, 0.45], [0.7, 0.42], [1.1, 0.34], [1.5, 0.3], [1.86, 0.23], [2.06, 0.14]];
const belt = (z: number): number => {
  if (z <= BELT[0][0]) return BELT[0][1];
  for (let i = 0; i < BELT.length - 1; i++) {
    const [z0, y0] = BELT[i];
    const [z1, y1] = BELT[i + 1];
    if (z <= z1) return y0 + ((y1 - y0) * (z - z0)) / (z1 - z0);
  }
  return BELT[BELT.length - 1][1];
};
/** Below this a side faces the same way as the dark sills and running boards. */
const LOW = -0.13;

/** Draws in metres on the atlas views. */
class Pen {
  constructor(readonly ctx: Ctx) {}

  /** Runs `draw` clipped to a view. */
  on(f: Face, draw: () => void): void {
    const r = RECT[f];
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    draw();
    ctx.restore();
  }

  /** The same drawing on both sides (z, y): it lands mirrored, as on the car. */
  sides(draw: (f: Face) => void): void {
    for (const f of ['sideL', 'sideR'] as const) this.on(f, () => draw(f));
  }

  trace(f: Face, pts: P[]): void {
    const { ctx } = this;
    ctx.beginPath();
    pts.forEach(([a, b], i) => {
      const [x, y] = TO[f](a, b);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  }

  poly(f: Face, pts: P[], fill: string): void {
    this.trace(f, pts);
    this.ctx.fillStyle = fill;
    this.ctx.fill();
  }

  /** An open line `w` metres wide. */
  line(f: Face, pts: P[], w: number, stroke: string): void {
    const { ctx } = this;
    ctx.beginPath();
    pts.forEach(([a, b], i) => {
      const [x, y] = TO[f](a, b);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    const [kx, ky] = scale(f);
    ctx.lineWidth = w * Math.min(kx, ky);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }

  ellipse(f: Face, a: number, b: number, ra: number, rb: number, fill: string): void {
    const [x, y] = TO[f](a, b);
    const [kx, ky] = scale(f);
    this.ctx.beginPath();
    this.ctx.ellipse(x, y, ra * kx, rb * ky, 0, 0, Math.PI * 2);
    this.ctx.fillStyle = fill;
    this.ctx.fill();
  }

  /**
   * Upright text `h` metres tall, centred on (a, b), reading the right way on
   * any view. `nose`: on the top view, its top towards the nose (it reads from
   * behind, like the roof number).
   */
  text(f: Face, a: number, b: number, h: number, str: string, fill: string, wide = 1, nose = false): void {
    const { ctx } = this;
    const [x, y] = TO[f](a, b);
    let [kx, ky] = scale(f);
    ctx.save();
    ctx.translate(x, y);
    if (nose) {
      ctx.rotate(Math.PI / 2);
      [kx, ky] = [ky, kx];
    }
    ctx.scale((kx / ky) * wide, 1);
    ctx.font = `900 ${Math.max(4, h * ky * 1.3)}px "Arial Black", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fill;
    ctx.fillText(str, 0, 0);
    ctx.restore();
  }
}

/** Points along a function of z, from z0 to z1. */
const along = (z0: number, z1: number, y: (z: number) => number, n = 24): P[] => Array.from({ length: n + 1 }, (_, i) => {
  const z = z0 + ((z1 - z0) * i) / n;
  return [z, y(z)];
});

/** A pointed spear lying along z: round head at `head`, point at `tail`. */
const spear = (head: number, tail: number, y: number, half: number, bend = 0): P[] => {
  const pts: P[] = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = Math.PI / 2 - (Math.PI * i) / n;
    pts.push([head + Math.cos(a) * half * 1.3 - half * 1.3, y + Math.sin(a) * half]);
  }
  pts.push([tail, y + bend]);
  return pts;
};

/** A seeded random stream (each theme is the same on every run). */
const stream = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A ragged, angular blob: camouflage and primer patches. */
const blob = (rnd: () => number, a: number, b: number, ra: number, rb: number): P[] => {
  const n = 7 + Math.floor(rnd() * 4);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    const k = 0.6 + rnd() * 0.55;
    return [a + Math.cos(t) * ra * k, b + Math.sin(t) * rb * k] as P;
  });
};

/** `number`: the bug's racing number, for a livery that wears it in its decals. */
type Theme = (pen: Pen, c: BuggyColors, number: number) => void;

const THEMES: Record<LiveryArt, Theme> = {
  // A cream band under the belt line that hooks down over the rear fender,
  // edged with the stripe colour.
  hockey(pen, c) {
    const hook: P[] = [[-0.9, belt(-0.9) - 0.04], [-1.08, belt(-1.08) - 0.07], [-1.2, 0.12], [-1.26, -0.08], [-1.12, -0.08], [-1.02, 0.16], [-0.9, belt(-0.9) - 0.16]];
    pen.sides((f) => {
      pen.poly(f, [...along(2.02, -0.9, (z) => belt(z) - 0.035), ...hook.slice(1, -1), ...along(-0.9, 2.02, (z) => belt(z) - 0.16)], css(c.accent));
      pen.line(f, along(2.0, -0.92, (z) => belt(z) - 0.19), 0.03, css(c.stripe));
      pen.line(f, [[-1.0, belt(-1.0) - 0.2], [-1.1, 0.12], [-1.12, -0.06]], 0.03, css(c.stripe));
    });
  },

  // Surf two-tone: cream below a rolling wave, with a pinstripe riding it.
  wave(pen, c) {
    const crest = (z: number) => 0.05 + 0.07 * Math.sin(z * 3.1 + 0.6) + 0.03 * Math.sin(z * 7.3);
    pen.sides((f) => {
      pen.poly(f, [...along(-1.95, 2.2, crest, 48), [2.2, LOW], [-1.95, LOW]], css(c.accent));
      pen.line(f, along(-1.95, 2.2, (z) => crest(z) + 0.035, 48), 0.025, css(c.stripe));
    });
    // A curl of the wave over the tail.
    pen.on('top', () => pen.poly('top', [[-1.85, -0.55], [-1.85, 0.55], [-1.55, 0.4], [-1.45, 0], [-1.55, -0.4]], css(c.accent, 0.95)));
  },

  // Two rows of squares down each side and a chequered strip over the nose.
  checker(pen, c) {
    const sq = 0.075;
    const ink = css(0x18181c);
    const white = css(0xf4f2ea);
    pen.sides((f) => {
      for (let z = -1.05; z < 2.0; z += sq) {
        const top = belt(z + sq / 2) - 0.03;
        for (let row = 0; row < 2; row++) {
          const y = top - row * sq;
          const dark = (Math.round((z + 1.05) / sq) + row) % 2 === 0;
          pen.poly(f, [[z, y], [z + sq, y], [z + sq, y - sq], [z, y - sq]], dark ? ink : white);
        }
      }
    });
    pen.on('top', () => {
      for (let x = -0.62; x < 0.62; x += sq)
        for (let row = 0; row < 2; row++) {
          const z = 1.3 + row * sq;
          const dark = (Math.round((x + 0.62) / sq) + row) % 2 === 0;
          pen.poly('top', [[z, x], [z + sq, x], [z + sq, x + sq], [z, x + sq]], dark ? ink : white);
        }
    });
  },

  // Hot-rod flames licking back off the nose, yellow inside orange.
  flames(pen) {
    const tongues = (scale: number, at: (z: number, y: number) => P, ys: number[], tips: number[]): P[] => {
      // Along the top edge to each tip and back, then down the far edge.
      const pts: P[] = [at(2.2, ys[0])];
      ys.forEach((y, i) => {
        const z = tips[i] * scale + 2.2 * (1 - scale);
        pts.push(at(1.5 - 0.1 * i, y + 0.04), at(z, y - 0.01), at(1.35 - 0.12 * i, y - 0.05));
      });
      pts.push(at(2.2, ys[ys.length - 1] - 0.05));
      return pts;
    };
    const side = (z: number, y: number): P => [z, y];
    const ys = [0.36, 0.25, 0.14, 0.03];
    const tips = [-0.55, 0.15, -0.95, 0.45];
    pen.sides((f) => {
      pen.poly(f, tongues(1, side, ys, tips), css(0xff7a12));
      pen.poly(f, tongues(0.8, side, ys.map((y) => y - 0.012), tips), css(0xffd23a));
    });
    const top = (z: number, x: number): P => [z, x];
    const xs = [0.5, 0.25, 0, -0.25, -0.5].map((x) => x + 0.04);
    const tipsTop = [1.05, 0.8, 0.7, 0.85, 1.1];
    pen.on('top', () => {
      pen.poly('top', tongues(1, top, xs, tipsTop), css(0xff7a12));
      pen.poly('top', tongues(0.8, top, xs.map((x) => x - 0.015), tipsTop), css(0xffd23a));
    });
  },

  // A lightning bolt from nose to tail in the accent colour, outlined in white.
  bolt(pen, c) {
    const bolt: P[] = [[2.05, 0.2], [0.9, 0.36], [0.95, 0.3], [-0.45, 0.38], [-0.4, 0.31], [-1.55, 0.36], [-0.5, 0.24], [-0.55, 0.3], [0.85, 0.2], [0.8, 0.26]];
    pen.sides((f) => {
      pen.trace(f, bolt);
      pen.ctx.lineWidth = 3;
      pen.ctx.lineJoin = 'miter';
      pen.ctx.strokeStyle = css(0xf5f0ff);
      pen.ctx.stroke();
      pen.poly(f, bolt, css(c.accent));
    });
    // A lime chevron on the nose, pointing ahead.
    pen.on('top', () => pen.poly('top', [[1.95, 0], [1.55, 0.42], [1.4, 0.42], [1.75, 0], [1.4, -0.42], [1.55, -0.42]], css(c.accent)));
  },

  // Desert camouflage: angular patches of three earth colours all over the
  // shell (not the bare engine at the back).
  camo(pen, c) {
    const colours = [c.accent, c.stripe, 0x4f3d27].map((hex) => css(hex));
    const patch = (f: Face, rnd: () => number, a0: number, a1: number, b0: number, b1: number, size: number) => {
      const n = Math.round(((a1 - a0) * (b1 - b0)) / (size * size) * 1.4);
      for (let i = 0; i < n; i++) {
        const k = i % 3;
        pen.poly(f, blob(rnd, a0 + rnd() * (a1 - a0), b0 + rnd() * (b1 - b0), size * (0.7 + rnd() * 0.6), size * (0.45 + rnd() * 0.4)), colours[k]);
      }
    };
    pen.sides((f) => patch(f, stream(77), -1.9, 2.25, LOW, 0.7, 0.2));
    pen.on('top', () => patch('top', stream(91), -1.9, 2.25, -1.05, 1.05, 0.2));
    pen.on('front', () => patch('front', stream(13), -1, 1, -0.3, 0.5, 0.16));
  },

  // Old paint: chalky where the sun reaches, primer patches, a red-oxide
  // door from a scrapyard and freckles of rust low down.
  faded(pen, c) {
    const { ctx } = pen;
    const chalk = mix(c.body, 0xf4f1e6, 0.55);
    pen.sides((f) => {
      // Paler towards the top.
      const [, y0] = TO[f](0, 0.6);
      const [, y1] = TO[f](0, 0.05);
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, css(chalk, 0.5));
      g.addColorStop(1, css(chalk, 0));
      ctx.fillStyle = g;
      ctx.fillRect(RECT[f].x, y0, RECT[f].w, y1 - y0);
    });
    pen.on('top', () => {
      ctx.fillStyle = css(chalk, 0.45);
      ctx.fillRect(RECT.top.x, RECT.top.y, RECT.top.w, RECT.top.h);
      const rnd = stream(5);
      for (let i = 0; i < 40; i++) pen.poly('top', blob(rnd, -1.8 + rnd() * 3.9, (rnd() - 0.5) * 1.9, 0.12, 0.08), css(chalk, 0.35));
      // Primer where the bonnet was filled.
      pen.poly('top', blob(stream(8), 1.55, -0.18, 0.26, 0.2), css(0x8e8f8a));
    });
    // The swapped door, left side only, and a primer patch on the right nose.
    pen.on('sideL', () => pen.poly('sideL', [[0.62, belt(0.62) - 0.02], [0.62, LOW], [-0.92, LOW], [-0.92, belt(-0.92) - 0.02]], css(c.stripe)));
    pen.on('sideR', () => {
      pen.poly('sideR', blob(stream(3), 1.25, 0.12, 0.3, 0.16), css(0x8e8f8a));
      pen.poly('sideR', blob(stream(4), -1.4, 0.2, 0.18, 0.12), css(0x8e8f8a));
    });
    pen.sides((f) => {
      const rnd = stream(f === 'sideL' ? 21 : 34);
      for (let i = 0; i < 70; i++) {
        const z = -1.85 + rnd() * 4;
        pen.ellipse(f, z, LOW + Math.pow(rnd(), 2) * 0.3, 0.012 + rnd() * 0.03, 0.01 + rnd() * 0.02, css(rnd() < 0.6 ? 0x7a3a1c : 0x4c2a18, 0.85));
      }
    });
  },

  // Fine double pinstripes along the belt line with a curl at each end, and a
  // racing roundel on the nose, with the bug's number in it.
  pinstripe(pen, c, number) {
    pen.sides((f) => {
      for (const [d, col] of [[0.05, c.stripe], [0.085, 0xf4f4f0]] as const) {
        pen.line(f, along(1.95, -1.4, (z) => belt(z) - d), 0.018, css(col));
      }
      pen.line(f, [[-1.4, belt(-1.4) - 0.05], [-1.55, belt(-1.55) - 0.02], [-1.6, belt(-1.6) - 0.09], [-1.48, belt(-1.48) - 0.11]], 0.018, css(c.stripe));
    });
    pen.on('top', () => {
      pen.ellipse('top', 1.45, 0, 0.27, 0.27, css(0xf4f4f0));
      pen.ellipse('top', 1.45, 0, 0.22, 0.22, css(c.stripe));
      // Two digits are squeezed to fit the ring.
      pen.text('top', 1.45, 0, 0.22, String(number), css(0xf4f4f0), number < 10 ? 1 : 0.62, true);
    });
  },

  // Rally-raid: red and blue slashes up the rear quarters and across the
  // nose, a sponsor panel on the front fenders.
  raid(pen, c) {
    // Slashes rising back over the rear quarter, above the fender.
    const slash = (z: number, w: number): P[] => [[z, -0.05], [z - w, -0.05], [z - w - 0.55, belt(z - 0.5) - 0.02], [z - 0.55, belt(z - 0.5) - 0.02]];
    pen.sides((f) => {
      pen.poly(f, slash(-0.42, 0.2), css(c.accent));
      pen.poly(f, slash(-0.7, 0.11), css(c.stripe));
      pen.poly(f, slash(-0.87, 0.06), css(c.accent));
      // A sponsor strip over the door number, with a made-up name.
      pen.poly(f, [[0.2, 0.41], [-0.4, 0.41], [-0.4, 0.275], [0.2, 0.275]], css(c.stripe));
      pen.text(f, -0.1, 0.342, 0.095, 'DUNE·X', css(0xf5f5f0), 0.9);
    });
    // Chevrons over the nose, pointing ahead either side of the centre stripe.
    const chevron = (z: number, w: number): P[] => [[z, 0.85], [z + 0.42, 0.12], [z + 0.42, -0.12], [z, -0.85], [z - w, -0.85], [z + 0.42 - w, -0.12], [z + 0.42 - w, 0.12], [z - w, 0.85]];
    pen.on('top', () => {
      pen.poly('top', chevron(1.5, 0.16), css(c.accent));
      pen.poly('top', chevron(1.22, 0.09), css(c.stripe));
    });
  },

  // Fifties scallops: cream spears from the nose, outlined in red.
  scallops(pen, c) {
    const spears: [number, number, number, number][] = [
      // head z, tail z, y, half height
      [2.15, -0.5, 0.3, 0.07],
      [2.1, 0.2, 0.13, 0.065],
      [2.0, 0.75, -0.02, 0.055],
    ];
    pen.sides((f) => {
      for (const [h, t, y, r] of spears) {
        const s = spear(h, t, y, r, -0.02);
        pen.trace(f, s);
        pen.ctx.lineWidth = 2.2;
        pen.ctx.strokeStyle = css(c.stripe);
        pen.ctx.stroke();
        pen.poly(f, s, css(c.accent));
      }
    });
    pen.on('top', () => {
      for (const [x, t] of [[0, 0.75], [0.34, 1.15], [-0.34, 1.15]] as const) {
        const s = spear(2.12, t, x, 0.09);
        pen.trace('top', s);
        pen.ctx.lineWidth = 2.2;
        pen.ctx.strokeStyle = css(c.stripe);
        pen.ctx.stroke();
        pen.poly('top', s, css(c.accent));
      }
    });
  },
};

/** The number plates on the doors and roof (buggyParts.ts trimmings) keep their own paint. */
function clearPlates(ctx: Ctx): void {
  const box = (f: Face, a0: number, a1: number, b0: number, b1: number) => {
    const [x0, y0] = TO[f](a0, b0);
    const [x1, y1] = TO[f](a1, b1);
    ctx.clearRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
  };
  for (const f of ['sideL', 'sideR'] as const) box(f, -0.355, 0.155, -0.13, 0.26);
  box('top', -0.635, -0.265, -0.295, 0.295);
}

/**
 * A bug's own dirt atlas: the livery's decals with the shared dirt laid over
 * them. `repaint` redraws it in place for another livery (or number).
 */
export function liveryAtlas(low: boolean): { texture: THREE.CanvasTexture; repaint(colors: BuggyColors, number: number): void } {
  const k = low ? 0.5 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = W * k;
  canvas.height = H * k;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 4;
  const dirt = grimeTexture(low).image as HTMLCanvasElement;
  return {
    texture,
    repaint(colors, number) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (colors.art) {
        ctx.setTransform(k, 0, 0, k, 0, 0);
        THEMES[colors.art](new Pen(ctx), colors, number);
        clearPlates(ctx);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
      ctx.drawImage(dirt, 0, 0);
      texture.needsUpdate = true;
    },
  };
}
