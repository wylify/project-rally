// What factories and harbour buildings are painted with, made on canvases at
// load time (package L1, docs/industry-rework-plan.md):
// - an atlas of 16 seamless tiles. Plain ones are laid by the metre; a window
//   tile is one bay by one storey, so it is repeated and never stretched. A
//   second picture says where light comes out at night, what is glass and what
//   keeps its own colour (frames, stone trim) when the wall is tinted;
// - a sheet of cut-out pictures: faded lettering, signs, ivy, leaves, rust.
// All names are invented.

import * as THREE from 'three';
import { mulberry32 } from './noise';
import { ST } from './siteTiles';
import type { SiteTile } from './siteTiles';
import { halfTextures, hash, makeCanvas, paint, pfbm, sized, smoothstep } from './textures';

type Ctx = CanvasRenderingContext2D;

export { ST, ST_SIZE } from './siteTiles';

const N = 4;
const CELL = 256;
const PAD = 16;
const T = CELL - PAD * 2;

let made: { map: THREE.Texture; glow: THREE.Texture; half: boolean } | null = null;

const tex = (cv: HTMLCanvasElement): THREE.Texture => {
  const t = new THREE.CanvasTexture(sized(cv));
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  t.userData.keep = true;
  return t;
};

/**
 * A cut-out sheet whose clear parts take the colour of what is painted near
 * them. (Clear canvas is black, which small copies of the picture mix into
 * every thin line: rust and twigs far off would turn black.)
 */
function bled(cv: HTMLCanvasElement): THREE.Texture {
  const c = sized(cv) as HTMLCanvasElement;
  const [w, h] = [c.width, c.height];
  const d = c.getContext('2d')!.getImageData(0, 0, w, h).data;
  const mean = (b: number): Float32Array => {
    const n = Math.ceil(w / b);
    const m = new Float32Array(n * Math.ceil(h / b) * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const [i, o] = [(y * w + x) * 4, (Math.floor(y / b) * n + Math.floor(x / b)) * 4];
        const a = d[i + 3];
        if (!a) continue;
        m[o] += d[i] * a;
        m[o + 1] += d[i + 1] * a;
        m[o + 2] += d[i + 2] * a;
        m[o + 3] += a;
      }
    return m;
  };
  const steps = [Math.max(4, w >> 7), w >> 5].map((b) => ({ b, n: Math.ceil(w / b), m: mean(b) }));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] > 100) continue;
      for (const { b, n, m } of steps) {
        const o = (Math.floor(y / b) * n + Math.floor(x / b)) * 4;
        if (m[o + 3] < 200) continue;
        for (let k = 0; k < 3; k++) d[i + k] = m[o + k] / m[o + 3];
        break;
      }
    }
  const t = new THREE.DataTexture(new Uint8Array(d.buffer), w, h, THREE.RGBAFormat);
  t.flipY = true;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.userData.keep = true;
  t.needsUpdate = true;
  return t;
}

/** The tile atlas and its light map (built once, kept for the session). */
export function siteAtlas(): { map: THREE.Texture; glow: THREE.Texture } {
  if (made && made.half === halfTextures()) return made;
  made?.map.dispose();
  made?.glow.dispose();
  const [c, ctx] = makeCanvas(N * CELL, N * CELL);
  const [m, mtx] = makeCanvas(N * CELL, N * CELL);
  mtx.fillStyle = '#000';
  mtx.fillRect(0, 0, m.width, m.height);
  for (let k = 0; k < N * N; k++) {
    const [tile, glow] = drawTile(k as SiteTile);
    const x = (k % N) * CELL + PAD;
    const y = (N - 1 - Math.floor(k / N)) * CELL + PAD;
    for (const [g, t] of [[ctx, tile], [mtx, glow]] as const) {
      g.save();
      g.beginPath();
      g.rect(x - PAD, y - PAD, CELL, CELL);
      g.clip();
      for (const dx of [-T, 0, T]) for (const dy of [-T, 0, T]) g.drawImage(t, x + dx, y + dy);
      g.restore();
    }
  }
  made = { map: tex(c), glow: tex(m), half: halfTextures() };
  return made;
}

const grey = (l: number, a = 1) => `rgba(${Math.round(l * 255)},${Math.round(l * 255)},${Math.round(l * 255)},${a})`;

function drawTile(k: SiteTile): [HTMLCanvasElement, HTMLCanvasElement] {
  const r = mulberry32(3100 + k * 37);
  const bricky = k === ST.BRICK || k === ST.ARCH || k === ST.SEGM;
  const clean = k === ST.PANEL || k === ST.RIBBON || k === ST.CURTAIN;
  const [c, g] = paint(T, T, (u, v, x, y) => {
    let l = 0.62 + (pfbm(u, v, 3, 140 + k, 4) - 0.5) * (clean ? 0.05 : k === ST.CONC ? 0.1 : 0.2) + (hash(x, y, k) - 0.5) * (clean ? 0.02 : 0.08);
    if (k === ST.CONC) l += (pfbm(u, v, 8, 19, 4) - 0.5) * 0.1 - 0.05 * smoothstep(0.55, 0.8, pfbm(u, v, 5, 71, 4));
    if (k === ST.RUBBLE) l = 0.6 + (pfbm(u, v, 9, 33, 3) - 0.5) * 0.9 + (hash(x >> 2, y >> 2, 5) - 0.5) * 0.25;
    if (k === ST.STEEL) l = 0.62 + (pfbm(u, v, 4, 77, 5) - 0.5) * 0.26 + (hash(x, y, 9) - 0.5) * 0.07;
    // Rust blooming through old roof and wall sheets.
    if (k === ST.SEAM || k === ST.SHEET) {
      const q = smoothstep(0.57, 0.72, pfbm(u, v * 0.6, 4, 201 + k, 5));
      return [l * (1 + 0.12 * q), l * (1 - 0.2 * q), l * (1 - 0.34 * q)];
    }
    return [l, l * 0.99, l * 0.975];
  });
  const [m, w] = makeCanvas(T, T);
  w.fillStyle = '#000';
  w.fillRect(0, 0, T, T);
  const F = (x: number, y: number, a: number, b: number, l: number, alpha = 1) => {
    g.fillStyle = grey(l, alpha);
    g.fillRect(x, y, a, b);
  };
  const drip = (x: number, y: number, a: number, len: number, col = '40,36,30', al = 0.4) => {
    const s = g.createLinearGradient(0, y, 0, y + len);
    s.addColorStop(0, `rgba(${col},${al})`);
    s.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = s;
    g.fillRect(x, y, a, len);
  };
  /** Paints in its own colour whatever the wall's tint. */
  const own = (x: number, y: number, a: number, b: number, col: string) => {
    g.fillStyle = col;
    g.fillRect(x, y, a, b);
    w.fillStyle = '#0000ff';
    w.fillRect(x, y, a, b);
  };
  /** Glass: pale sky above, dark below; `light` and `glass` go to the second picture. */
  const pane = (x: number, y: number, a: number, b: number, light = 1, glass = 0.55, tint: [string, string] = ['#5a6a72', '#2a343a']) => {
    const s = g.createLinearGradient(0, y, 0, y + b);
    s.addColorStop(0, tint[0]);
    s.addColorStop(1, tint[1]);
    g.fillStyle = s;
    g.fillRect(x, y, a, b);
    w.fillStyle = `rgb(${Math.round(255 * light)},${Math.round(255 * glass)},255)`;
    w.fillRect(x, y, a, b);
  };
  const bricks = () => {
    const rows = 36;
    const h = T / rows;
    const cols = 13;
    const bw = T / cols;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const l = 0.53 + r() * 0.2;
        const x = (i + (j % 2) / 2) * bw;
        g.fillStyle = `rgba(${Math.round(l * 262)},${Math.round(l * 250)},${Math.round(l * 244)},0.85)`;
        g.fillRect(x + 1, j * h + 0.8, bw - 1.6, h - 1.4);
        if (x + bw > T) g.fillRect(x + 1 - T, j * h + 0.8, bw - 1.6, h - 1.4);
      }
    // Mortar shows pale, courses keep a thin shade under them.
    for (let j = 0; j < rows; j++) F(0, j * h, T, 0.9, 0.8, 0.28);
  };
  if (bricky) bricks();
  switch (k) {
    case ST.BRICK:
      for (let i = 0; i < 6; i++) drip(r() * T, r() * T * 0.5, 4 + r() * 16, 40 + r() * 80, '30,26,24', 0.28);
      break;
    case ST.ARCH: {
      const [cx, hw, top, bot] = [T / 2, 56, 34, 196];
      const spring = top + hw * 0.92;
      const path = (q: Ctx, grow: number) => {
        q.beginPath();
        q.moveTo(cx - hw - grow, bot + grow * 0.2);
        q.lineTo(cx - hw - grow, spring);
        q.arc(cx, spring, hw + grow, Math.PI, 0);
        q.lineTo(cx + hw + grow, bot + grow * 0.2);
        q.closePath();
      };
      // The brick arch: a ring of wedges, darker than the wall, with a shadow inside it.
      for (let a = 0; a <= 16; a++) {
        const t = Math.PI + (a / 16) * Math.PI;
        g.save();
        g.translate(cx + Math.cos(t) * (hw + 10), spring + Math.sin(t) * (hw + 10));
        g.rotate(t);
        g.fillStyle = grey(0.42 + (a % 2) * 0.14 + r() * 0.05);
        g.fillRect(-9, -5.6, 19, 11.2);
        g.restore();
      }
      path(g, 2);
      g.fillStyle = grey(0.13);
      g.fill();
      path(g, -3);
      const s = g.createLinearGradient(0, top, 0, bot);
      s.addColorStop(0, '#7a8a90');
      s.addColorStop(0.5, '#3c484e');
      s.addColorStop(1, '#262e33');
      g.fillStyle = s;
      g.fill();
      path(w, 1);
      w.fillStyle = '#0000ff';
      w.fill();
      path(w, -3);
      w.fillStyle = 'rgb(255,130,255)';
      w.fill();
      // Glazing bars, and panes that were painted over, replaced or lost.
      g.save();
      path(g, -3);
      g.clip();
      w.save();
      path(w, -3);
      w.clip();
      const pw = (hw * 2 - 6) / 4;
      const cols = ['#8a7a4a', '#9aa6a4', '#6a5038', '#15181a', '#7c9088'];
      for (let j = 0; j < 7; j++)
        for (let i = 0; i < 4; i++) {
          const q = r();
          if (q > 0.24) continue;
          const y = bot - 4 - (j + 1) * 22;
          g.fillStyle = cols[Math.floor((q / 0.24) * cols.length)];
          g.fillRect(cx - hw + 3 + i * pw, y, pw, 22);
          w.fillStyle = 'rgb(130,20,255)';
          w.fillRect(cx - hw + 3 + i * pw, y, pw, 22);
        }
      const line = (x: number, y: number, a: number, b: number) => {
        g.fillStyle = '#5a666a';
        g.fillRect(x, y, a, b);
        w.fillStyle = '#0000ff';
        w.fillRect(x, y, a, b);
      };
      for (let i = 1; i < 4; i++) line(cx - hw + 3 + i * pw - 1.6, top, 3.2, bot - top);
      for (let y = bot - 26; y > top; y -= 22) line(cx - hw, y - 1.4, hw * 2, 2.8);
      line(cx - hw, spring - 2.4, hw * 2, 5);
      g.restore();
      w.restore();
      own(cx - hw - 9, bot - 1, hw * 2 + 18, 8, '#a8a294');
      F(cx - hw - 9, bot + 7, hw * 2 + 18, 3, 0.1, 0.45);
      drip(cx - hw - 4, bot + 8, 14, T - bot - 8);
      drip(cx + hw - 12, bot + 8, 16, T - bot - 8);
      break;
    }
    case ST.SEGM:
      for (const x of [26, 128]) {
        const [a, b, y] = [70, 104, 58];
        for (let i = 0; i < 8; i++) F(x - 5 + (i * (a + 10)) / 8, y - 17 - Math.sin(((i + 0.5) / 8) * Math.PI) * 5, (a + 10) / 8 - 1, 17, 0.42 + (i % 2) * 0.13);
        F(x - 1, y - 2, a + 2, b + 4, 0.12);
        pane(x + 2, y + 3, a - 4, b - 3, 1, 0.5);
        for (let i = 1; i < 3; i++) own(x + (i * a) / 3 - 1.5, y, 3, b, '#c2bcac');
        for (let i = 1; i < 4; i++) own(x, y + (i * b) / 4 - 1.5, a, 3, '#c2bcac');
        for (const [xx, aa] of [[x, 3], [x + a - 3, 3]]) own(xx, y, aa, b, '#c2bcac');
        own(x - 6, y + b, a + 12, 7, '#a8a294');
        F(x - 6, y + b + 7, a + 12, 3, 0.1, 0.4);
        drip(x, y + b + 8, 12, 46);
      }
      break;
    case ST.WORKS: {
      own(0, 0, T, T, '#3e464a');
      const cols = 8;
      const rows = 5;
      const [pw, ph] = [T / cols, T / rows];
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const q = r();
          const [x, y, a, b] = [i * pw + 1.6, j * ph + 1.6, pw - 3.2, ph - 3.2];
          if (q < 0.07) pane(x, y, a, b, 0.25, 0.05, ['#0c0e10', '#121416']);
          else if (q < 0.15) pane(x, y, a, b, 0.7, 0.12, ['#8f9a8c', '#7d8a80']);
          else if (q < 0.2) pane(x, y, a, b, 0, 0, ['#6a5a42', '#584a36']);
          else pane(x, y, a, b, 0.85 + r() * 0.15, 0.4 + r() * 0.2, ['#728288', '#4a585e']);
        }
      for (const i of [0, 4]) own(i * pw - 2.4, 0, 4.8, T, '#4c5458');
      own(T - 2.4, 0, 2.4, T, '#4c5458');
      for (let i = 0; i < 9; i++) drip(r() * T, r() * T * 0.7, 3 + r() * 8, 40 + r() * 40, '70,46,28', 0.5);
      break;
    }
    case ST.SHEET:
      for (let i = 0; i < 12; i++) {
        const x = (i * T) / 12;
        F(x, 0, 4, T, 0.86, 0.5);
        F(x + 4, 0, 5, T, 0.7, 0.25);
        F(x + 9, 0, 5, T, 0.3, 0.42);
      }
      F(0, T * 0.5, T, 2, 0.28, 0.5);
      F(0, T * 0.5 + 2, T, 2, 0.8, 0.3);
      for (let i = 0; i < 7; i++) drip(r() * T, T * 0.5, 4 + r() * 10, 50 + r() * 50, '92,48,22', 0.45);
      for (let i = 0; i < 12; i++) F((i * T) / 12 + 1, T * 0.5 - 5, 2, 2, 0.24, 0.8);
      break;
    case ST.CONC:
      for (let y = 0; y < T; y += T / 7) F(0, y, T, 1.4, 0.4, 0.4);
      F(0, 0, 2, T, 0.38, 0.6);
      for (let i = 0; i < 4; i++) drip(r() * T, r() * T * 0.5, 4 + r() * 14, 60 + r() * 80, '44,40,34', 0.12);
      // Spalled spots with a rusty bar showing.
      for (let i = 0; i < 2; i++) {
        const [x, y] = [30 + r() * 150, 40 + r() * 130];
        F(x, y, 18, 10, 0.42, 0.7);
        g.fillStyle = 'rgba(120,64,34,0.8)';
        g.fillRect(x + 2, y + 4, 14, 2);
      }
      break;
    case ST.PANEL:
      for (const x of [0, T / 2]) {
        F(x, 0, 2, T, 0.42, 0.75);
        F(x + 2, 0, 1.4, T, 0.76, 0.5);
      }
      for (const y of [0, T / 3, (T * 2) / 3]) F(0, y, T, 1.8, 0.42, 0.75);
      break;
    case ST.RIBBON:
      own(0, 52, T, 118, '#2c3236');
      for (let i = 0; i < 3; i++) pane((i * T) / 3 + 3, 56, T / 3 - 6, 110, 0.9, 0.75, ['#8aa2ae', '#3c4c56']);
      F(0, 170, T, 3, 0.2, 0.6);
      F(0, 48, T, 4, 0.8, 0.7);
      F(0, 0, 2, T, 0.45, 0.6);
      F(0, 12, T, 1.6, 0.45, 0.6);
      break;
    case ST.GLAZE:
      own(0, 0, T, T, '#505a5c');
      for (let i = 0; i < 5; i++) {
        for (let j = 0; j < 3; j++) {
          const q = r();
          const [x, y, a, b] = [(i * T) / 5 + 2, (j * T) / 3 + 1.5, T / 5 - 4, T / 3 - 3];
          if (q < 0.1) pane(x, y, a, b, 0.4, 0.15, ['#7a806e', '#687060']);
          else pane(x, y, a, b, 0.75, 0.52 + r() * 0.14, ['#a4b4b8', '#8296a0']);
        }
      }
      for (let i = 0; i < 6; i++) drip(r() * T, r() * T * 0.6, 4 + r() * 12, 50 + r() * 50, '60,58,44', 0.35);
      break;
    case ST.SEAM:
      for (let i = 0; i < 6; i++) {
        const x = (i * T) / 6;
        F(x, 0, T / 6, T, 0.45 + r() * 0.35, 0.16);
        F(x, 0, 2.6, T, 0.9, 0.55);
        F(x + 2.6, 0, 3, T, 0.28, 0.5);
      }
      F(0, T * 0.62, T, 2, 0.3, 0.5);
      for (let i = 0; i < 5; i++) drip(r() * T, T * 0.62, 6 + r() * 14, 50, '96,50,24', 0.4);
      break;
    case ST.SLATE: {
      const rows = 12;
      const h = T / rows;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < 8; i++) {
          const x = ((i + (j % 2) / 2) * T) / 8;
          const l = 0.53 + r() * 0.2;
          F(x, j * h, T / 8 - 1, h - 1, l, 0.8);
          if (x + T / 8 > T) F(x - T, j * h, T / 8 - 1, h - 1, l, 0.8);
        }
        F(0, j * h, T, 1.6, 0.25, 0.55);
      }
      break;
    }
    case ST.WOOD:
      for (let i = 0; i < 9; i++) {
        F((i * T) / 9, 0, T / 9, T, 0.42 + r() * 0.36, 0.45);
        for (let q = 0; q < 5; q++) F((i * T) / 9 + r() * 22, r() * T, 1, 30 + r() * 70, 0.3, 0.35);
        F((i * T) / 9, 0, 2, T, 0.2, 0.75);
      }
      break;
    case ST.STEEL:
      for (let i = 0; i < 26; i++) {
        g.fillStyle = `rgba(118,62,34,${0.12 + r() * 0.25})`;
        const s = 3 + r() * 14;
        g.fillRect(r() * T, r() * T, s, s * (0.5 + r()));
      }
      break;
    case ST.RUBBLE:
      for (let i = 0; i < 150; i++) {
        const [x, y, s] = [r() * T, r() * T, 4 + r() * 15];
        const l = 0.35 + r() * 0.55;
        g.save();
        g.translate(x, y);
        g.rotate(r() * 3);
        F(-s / 2, -s / 3, s, s * 0.6, l, 0.85);
        F(-s / 2, s * 0.2, s, 2.4, 0.1, 0.5);
        g.restore();
      }
      break;
    case ST.SHUTTER:
      for (let j = 0; j < 14; j++) {
        const y = (j * T) / 14;
        F(0, y, T, 3, 0.85, 0.45);
        F(0, y + 9, T, 5, 0.26, 0.45);
      }
      for (let i = 0; i < 6; i++) drip(r() * T, r() * T * 0.5, 4 + r() * 12, 60 + r() * 60, '92,52,28', 0.35);
      break;
    case ST.CURTAIN:
      own(0, 0, T, T, '#2c3438');
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) pane((i * T) / 4 + 2.4, (j * T) / 2 + 2.4, T / 4 - 4.8, T / 2 - 4.8, 0.8, 0.85, ['#9cb8c6', '#4a6472']);
      break;
  }
  return [c, m];
}

// ------------------------------------------------------------------ the sheet of cut-outs

export type Rect = [number, number, number, number];
const S = 1024;
/** Picture coordinates of a pixel rectangle of the sheet, half a pixel in from its edge. */
const inset = (x: number, y: number, w: number, h: number): Rect => [(x + 1) / S, 1 - (y + h - 1) / S, (x + w - 1) / S, 1 - (y + 1) / S];

const NAMES = ['VARNOW WORKS', 'OSTREK FOUNDRY', 'KELMARK STEEL', 'TOLLVIK & SONS', 'BRANNOCK IRON', 'ELDERMOOR MILLS', 'DRUMHOLT', 'SALVERN SCRAP', 'PIER STORES', 'COLD ROLLING', 'LIRREN FREIGHT', 'MACHINE HALL'];
/** Lettering painted on walls: `NAMES.length` of them, 8 times as wide as high. */
export const LETTERS = NAMES.length;
export const letterRect = (k: number): Rect => inset((k % 2) * 512, Math.floor(k / 2) * 64, 512, 64);
const MARKS = ['1', '2', '3', '4', '5', '6', 'A', 'B'];
/** Big bay numbers, square. */
export const markRect = (k: number): Rect => inset((k % 8) * 128, 384, 128, 128);
export const PIC = {
  IVY: inset(0, 512, 256, 256),
  IVY2: inset(256, 512, 256, 256),
  /** A birch in leaf, twice as high as wide, and a bare one. */
  BIRCH: inset(512, 512, 128, 256),
  BARE: inset(640, 512, 128, 256),
  /** A round-headed street tree. */
  TREE: inset(768, 512, 256, 256),
  RUST: inset(0, 768, 256, 128),
  SOOT: inset(256, 768, 256, 128),
  ARROW: inset(512, 768, 256, 64),
  DANGER: inset(512, 832, 64, 64),
  EXIT: inset(576, 832, 64, 64),
  NOTICE: inset(640, 832, 128, 64),
  TAG: inset(768, 768, 256, 128),
  STRIPES: inset(0, 896, 256, 32),
  WEEDS: inset(256, 896, 256, 128),
  REEDS: inset(512, 896, 256, 128),
  POSTER: inset(768, 896, 96, 128),
  PUDDLE: inset(864, 896, 160, 128),
  /** Loose sheets and struts at a torn edge. */
  TORN: inset(0, 928, 256, 96),
} as const;

let sheet: { t: THREE.Texture; key: string } | null = null;

/** The cut-outs; `leaf` colours what grows, `bare` leaves it without leaves. */
export function siteSheet(leaf: number, leaf2: number, bare: boolean): THREE.Texture {
  const key = `${leaf}:${leaf2}:${bare}:${halfTextures()}`;
  if (sheet?.key === key) return sheet.t;
  sheet?.t.dispose();
  const [c, g] = makeCanvas(S, S);
  const r = mulberry32(771);
  const box = (x: number, y: number, w: number, h: number, f: () => void) => {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    f();
    g.restore();
  };
  const FONT = '"Arial Black", "Helvetica Neue", Impact, sans-serif';
  /** Scrubs flecks out of what was painted, as old paint loses them. */
  const wear = (w: number, h: number, n: number, most: number) => {
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < n; i++) {
      g.fillStyle = `rgba(0,0,0,${0.4 + r() * 0.6})`;
      g.fillRect(r() * w, r() * h, 1 + r() * most, 1 + r() * most * 0.7);
    }
    g.globalCompositeOperation = 'source-over';
  };
  NAMES.forEach((t, k) =>
    box((k % 2) * 512, Math.floor(k / 2) * 64, 512, 64, () => {
      g.fillStyle = ['#e8e2d0', '#d8d0b8', '#e4dccc', '#c8c4b8'][k % 4];
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      let s = 54;
      do g.font = `900 ${s--}px ${FONT}`;
      while (g.measureText(t).width > 496);
      g.fillText(t, 256, 35);
      wear(512, 64, 420, 7);
    }));
  MARKS.forEach((t, k) =>
    box(k * 128, 384, 128, 128, () => {
      g.fillStyle = k < 6 ? '#e6e0ce' : '#d8a828';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `900 112px ${FONT}`;
      g.fillText(t, 64, 70);
      wear(128, 128, 120, 8);
    }));
  const L = new THREE.Color(leaf);
  const L2 = new THREE.Color(leaf2);
  const css = (k: number, t: number) => {
    const q = L.clone().lerp(L2, t).multiplyScalar(k);
    return `rgb(${Math.min(255, q.r * 255) | 0},${Math.min(255, q.g * 255) | 0},${Math.min(255, q.b * 255) | 0})`;
  };
  const blob = (x: number, y: number, s: number, k: number) => {
    g.fillStyle = css(k, r());
    g.beginPath();
    g.ellipse(x, y, s, s * 0.7, r() * 3, 0, 7);
    g.fill();
  };
  // Ivy: strands climbing from the foot, thick below, ragged on top.
  for (const [o, seed] of [[0, 3], [256, 8]])
    box(o, 512, 256, 256, () => {
      const q = mulberry32(seed);
      for (let s = 0; s < 15; s++) {
        let x = 16 + (s / 14) * 224;
        const top = 20 + q() * 130;
        g.strokeStyle = '#4a3c2c';
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(x, 256);
        for (let y = 256; y > top; y -= 7) {
          x = Math.max(14, Math.min(242, x + (q() - 0.5) * 11));
          g.lineTo(x, y);
          if (bare) continue;
          const n = 1 + (y > 150 ? 2 : 0);
          for (let i = 0; i < n; i++) blob(x + (q() - 0.5) * 26, y + (q() - 0.5) * 14, 4 + q() * 5, 0.55 + 0.6 * q() + 0.18 * (1 - y / 256));
        }
        g.stroke();
      }
    });
  const trunk = (pale: boolean, w: number) => {
    g.strokeStyle = pale ? '#dcd8cc' : '#5c4a3a';
    g.lineCap = 'round';
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(64, 256);
    g.quadraticCurveTo(60, 150, 66, 40);
    g.stroke();
    g.strokeStyle = pale ? '#55504a' : '#4a3a2e';
    for (let i = 0; i < 20; i++) {
      const y = 200 - i * 8;
      const side = i % 2 ? 1 : -1;
      const len = 14 + (y / 200) * 34 * (0.6 + r() * 0.5);
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(63, y);
      g.quadraticCurveTo(63 + side * len * 0.6, y - 14, 63 + side * len, y - 6 + r() * 14);
      g.stroke();
    }
  };
  box(512, 512, 128, 256, () => {
    trunk(true, 6);
    if (!bare) for (let i = 0; i < 270; i++) {
      const y = 20 + r() * 175;
      const half = 50 * Math.sin(Math.min(1, (y - 6) / 120) * 1.57) * (y > 150 ? 1 - (y - 150) / 90 : 1);
      blob(64 + (r() - 0.5) * 2 * half, y, 3 + r() * 5, 0.75 + r() * 0.55);
    }
  });
  box(640, 512, 128, 256, () => trunk(true, 6));
  box(768, 512, 256, 256, () => {
    g.save();
    g.translate(64, 0);
    trunk(false, 11);
    g.restore();
    if (!bare) for (let i = 0; i < 460; i++) {
      const a = r() * 6.3;
      const q = Math.sqrt(r()) * 88;
      const y = 96 + Math.sin(a) * q;
      blob(128 + Math.cos(a) * q * 1.15, y, 5 + r() * 7, 0.6 + r() * 0.35 + 0.35 * (1 - y / 190));
    }
  });
  // Rust runs and soot: solid at the top, broken into threads below.
  for (const [o, col] of [[0, [122, 62, 32]], [256, [225, 222, 216]]] as [number, number[]][])
    box(o, 768, 256, 128, () => {
      for (let i = 0; i < 46; i++) {
        const [x, w, len] = [r() * 250, 3 + r() * 12, 26 + r() * 98];
        const k = 0.8 + r() * 0.5;
        for (let y = 0; y < len; y += 4) {
          if (r() < (y / len) * 0.6) continue;
          g.fillStyle = `rgba(${col[0] * k | 0},${col[1] * k | 0},${col[2] * k | 0},0.95)`;
          g.fillRect(x + (r() - 0.5) * 2, y, Math.max(1.5, w * (1 - y / len)), 4.5);
        }
      }
    });
  box(512, 768, 256, 64, () => {
    g.fillStyle = '#c03a28';
    g.beginPath();
    for (const [x, y] of [[8, 32], [58, 4], [58, 18], [248, 18], [248, 46], [58, 46], [58, 60]]) g.lineTo(x, y);
    g.fill();
    wear(256, 64, 90, 6);
  });
  box(512, 832, 64, 64, () => {
    g.fillStyle = '#181818';
    g.beginPath();
    for (const [x, y] of [[32, 3], [62, 58], [2, 58]]) g.lineTo(x, y);
    g.fill();
    g.fillStyle = '#f0c020';
    g.beginPath();
    for (const [x, y] of [[32, 13], [53, 53], [11, 53]]) g.lineTo(x, y);
    g.fill();
    g.fillStyle = '#181818';
    g.fillRect(29, 26, 6, 15);
    g.fillRect(29, 44, 6, 6);
  });
  box(576, 832, 64, 64, () => {
    g.fillStyle = '#1e8a4a';
    g.fillRect(2, 14, 60, 36);
    g.fillStyle = '#f0f4ec';
    g.fillRect(10, 28, 28, 8);
    g.beginPath();
    for (const [x, y] of [[36, 20], [54, 32], [36, 44]]) g.lineTo(x, y);
    g.fill();
  });
  box(640, 832, 128, 64, () => {
    g.fillStyle = '#e8e4d8';
    g.fillRect(2, 2, 124, 60);
    g.fillStyle = '#b83020';
    g.fillRect(2, 2, 124, 17);
    g.fillStyle = '#3a3a3a';
    for (let i = 0; i < 4; i++) g.fillRect(12, 26 + i * 8, 60 + r() * 40, 3.4);
  });
  box(768, 768, 256, 128, () => {
    const cols = ['#e8348a', '#30c0e0', '#f0d020', '#80d040', '#f06020', '#9a50e0'];
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const [lw, k] of [[25, -1], [16, 0], [5, 1]] as const) {
      const q = mulberry32(12);
      for (let i = 0; i < 5; i++) {
        g.strokeStyle = k < 0 ? '#17171c' : k ? '#f4f4f0' : cols[(i * 2 + 1) % 6];
        g.lineWidth = lw;
        g.beginPath();
        g.moveTo(26 + i * 46, 30 + q() * 14);
        g.bezierCurveTo(62 + i * 40, 24 + q() * 60, 8 + i * 48, 60 + q() * 40, 38 + i * 46, 96 + q() * 10);
        g.stroke();
      }
    }
  });
  box(0, 896, 256, 32, () => {
    g.fillStyle = '#e8c020';
    g.fillRect(0, 0, 256, 32);
    g.fillStyle = '#1c1c1a';
    for (let x = -32; x < 256; x += 32) {
      g.beginPath();
      for (const [a, y] of [[x, 32], [x + 16, 32], [x + 48, 0], [x + 32, 0]]) g.lineTo(a, y);
      g.fill();
    }
  });
  for (const [o, tall] of [[256, false], [512, true]] as const)
    box(o, 896, 256, 128, () => {
      for (let i = 0; i < 90; i++) {
        const x = 12 + r() * 232;
        const h = (tall ? 60 : 30) + r() * (tall ? 62 : 56);
        g.strokeStyle = bare ? `rgb(${130 + r() * 40 | 0},${112 + r() * 30 | 0},${76 + r() * 20 | 0})` : css(0.6 + r() * 0.6, r());
        g.lineWidth = 2 + r() * 2;
        g.beginPath();
        g.moveTo(x, 128);
        g.quadraticCurveTo(x + (r() - 0.5) * 10, 128 - h * 0.6, x + (r() - 0.5) * 34, 128 - h);
        g.stroke();
        if (!bare && !tall && r() < 0.6) blob(x + (r() - 0.5) * 24, 128 - h * r(), 4 + r() * 5, 0.65 + r() * 0.5);
      }
    });
  box(768, 896, 96, 128, () => {
    for (const [x, y, col] of [[4, 6, '#d8d0b8'], [48, 14, '#c8584a'], [14, 66, '#5a90a8']] as const) {
      g.fillStyle = col;
      g.fillRect(x, y, 42, 54);
      g.fillStyle = 'rgba(20,20,20,0.7)';
      for (let i = 0; i < 4; i++) g.fillRect(x + 6, y + 10 + i * 10, 18 + r() * 14, 4);
    }
    wear(96, 128, 40, 8);
  });
  box(864, 896, 160, 128, () => {
    g.fillStyle = '#8c98a4';
    const q = mulberry32(5);
    for (let i = 0; i < 26; i++) {
      const a = q() * 6.3;
      const d = Math.sqrt(q());
      g.beginPath();
      g.ellipse(80 + Math.cos(a) * d * 50, 64 + Math.sin(a) * d * 36, 12 + q() * 16, 8 + q() * 12, q() * 3, 0, 7);
      g.fill();
    }
  });
  box(0, 928, 256, 96, () => {
    for (let x = 0; x < 256; x += 12) {
      g.fillStyle = `rgb(${96 + r() * 40 | 0},${74 + r() * 30 | 0},${58 + r() * 26 | 0})`;
      g.beginPath();
      const h = 20 + r() * 66;
      for (const [a, y] of [[x, 0], [x + 12, 0], [x + 10 - r() * 8, h]]) g.lineTo(a, y);
      g.fill();
    }
  });
  sheet = { t: bled(c), key };
  return sheet.t;
}
