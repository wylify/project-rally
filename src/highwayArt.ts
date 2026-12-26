// Pictures for the expressway (highwayMesh.ts): one sheet with everything the
// road and its barriers are made of, side by side in columns that repeat along
// the road, so a whole stretch is one mesh; the boards over the road; and the
// skyline cards far off. Names on the boards are our own.

import * as THREE from 'three';
import { SIGN } from './highway';
import { mulberry32 } from './noise';
import { makeCanvas, toTexture } from './textures';

/** One picture of the sheet covers this much road (m). */
export const PERIOD = 18;
const W = 1024;
const H = 512;
/** Columns of the sheet: from, to (pixels). Across it lies the road's width, or a wall's height (foot at the left). */
const COL = {
  lane: [0, 128],
  plain: [128, 192],
  shoulder: [192, 256],
  concrete: [256, 320],
  panel: [320, 448],
  glass: [448, 576],
  green: [576, 704],
  girder: [704, 768],
  stripes: [768, 832],
  tile: [832, 928],
  steel: [928, 992],
  white: [992, 1024],
} as const;
export type Column = keyof typeof COL;
/** Where a column lies in the sheet, a little inside its edges. */
export const column = (c: Column): [number, number] => [(COL[c][0] + 2) / W, (COL[c][1] - 2) / W];

let sheet: THREE.Texture | null = null;
export function roadSheet(): THREE.Texture {
  if (sheet) return sheet;
  const [c, g] = makeCanvas(W, H);
  const r = mulberry32(77);
  const m = H / PERIOD;
  const area = (k: Column) => ({ x: COL[k][0], w: COL[k][1] - COL[k][0] });
  const fill = (k: Column, col: string) => ((g.fillStyle = col), g.fillRect(area(k).x, 0, area(k).w, H));
  const specks = (k: Column, n: number, dark: string, light: string, size = 2) => {
    const { x, w } = area(k);
    for (let i = 0; i < n; i++) {
      g.fillStyle = r() < 0.5 ? dark : light;
      const s = 1 + Math.floor(r() * size);
      g.fillRect(x + Math.floor(r() * (w - s)), Math.floor(r() * H), s, s);
    }
  };
  // Asphalt, with worn tracks, long patches and a joint in the deck.
  for (const [k, n] of [['lane', 5200], ['plain', 2600], ['shoulder', 2600]] as const) {
    fill(k, '#54555c');
    const { x, w } = area(k);
    if (k === 'lane')
      for (const u of [0.27, 0.73]) {
        const q = g.createLinearGradient(x + w * (u - 0.14), 0, x + w * (u + 0.14), 0);
        q.addColorStop(0, 'rgba(28,28,32,0)');
        q.addColorStop(0.5, 'rgba(28,28,32,0.3)');
        q.addColorStop(1, 'rgba(28,28,32,0)');
        g.fillStyle = q;
        g.fillRect(x + w * (u - 0.14), 0, w * 0.28, H);
      }
    specks(k, n, 'rgba(24,24,28,0.26)', 'rgba(150,150,158,0.16)');
    g.fillStyle = 'rgba(16,16,18,0.5)';
    g.fillRect(x, 0, w, 3);
    g.fillStyle = 'rgba(150,152,156,0.5)';
    g.fillRect(x, 3, w, 2);
  }
  // A dashed line along a lane's inner side, 6 m in 18; the solid one along the shoulder.
  g.fillStyle = '#dfdfd8';
  g.fillRect(3, Math.round(m * 5), 6, Math.round(m * 6));
  g.fillRect(COL.shoulder[1] - 17, 0, 12, H);
  // Walls, foot at the left.
  fill('concrete', '#a3a4a4');
  specks('concrete', 900, 'rgba(90,90,92,0.3)', 'rgba(200,200,198,0.3)', 3);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(60,58,54,${0.06 + r() * 0.12})`;
    g.fillRect(COL.concrete[0], Math.floor(r() * H), 20 + r() * 40, 2 + r() * 5);
  }
  for (const y of [0, H / 3, (H * 2) / 3]) (g.fillStyle = 'rgba(50,50,52,0.7)'), g.fillRect(COL.concrete[0], y, 64, 2);
  g.fillStyle = '#c4c4c0';
  g.fillRect(COL.concrete[1] - 6, 0, 6, H);
  const posts = (k: Column, every: number, col: string, wide = 6) => {
    const { x, w } = area(k);
    for (let y = 0; y < H - 1; y += every * m) {
      g.fillStyle = col;
      g.fillRect(x, Math.round(y), w, wide);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(x, Math.round(y), w, 1);
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(x, Math.round(y) + wide, w, 2);
    }
  };
  // Metal sound panels: louvred boards between posts, a colour band near the top.
  fill('panel', '#a9b0ae');
  for (let u = 0; u < 128; u += 8) {
    g.fillStyle = 'rgba(52,58,60,0.5)';
    g.fillRect(COL.panel[0] + u, 0, 2, H);
    g.fillStyle = 'rgba(226,232,230,0.4)';
    g.fillRect(COL.panel[0] + u + 2, 0, 1, H);
  }
  g.fillStyle = 'rgba(70,112,124,0.85)';
  g.fillRect(COL.panel[0] + 88, 0, 16, H);
  specks('panel', 260, 'rgba(70,64,54,0.28)', 'rgba(230,232,230,0.2)', 5);
  posts('panel', 3, '#7d8486');
  // Clear panels in frames, the sky in them.
  {
    const { x, w } = area('glass');
    const q = g.createLinearGradient(x, 0, x + w, 0);
    q.addColorStop(0, '#7f949c');
    q.addColorStop(1, '#b9d0da');
    g.fillStyle = q;
    g.fillRect(x, 0, w, H);
    g.fillStyle = 'rgba(240,250,255,0.3)';
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      const y = i * 1.95 * m + 6;
      g.moveTo(x, y);
      g.lineTo(x + w, y + 30);
      g.lineTo(x + w, y + 44);
      g.lineTo(x, y + 12);
      g.fill();
    }
    g.fillStyle = '#5d6b70';
    for (const u of [0, 60, w - 5]) g.fillRect(x + u, 0, 5, H);
    posts('glass', 2, '#5d6b70', 5);
  }
  // Ivy over concrete.
  fill('green', '#5d6450');
  for (let i = 0; i < 2600; i++) {
    const u = r();
    const v = r();
    // (Thinner toward the foot and in places.)
    if (r() > 0.25 + u * 0.9 + 0.25 * Math.sin(v * 19)) continue;
    g.fillStyle = ['#3f5c30', '#4f7038', '#5e8442', '#33502c', '#6d8c4c'][Math.floor(r() * 5)];
    g.fillRect(COL.green[0] + Math.floor(u * 122), Math.floor(v * H), 3 + Math.floor(r() * 5), 3 + Math.floor(r() * 5));
  }
  fill('girder', '#6f757a');
  specks('girder', 200, 'rgba(70,52,40,0.35)', 'rgba(160,166,170,0.25)', 5);
  posts('girder', 6, '#5c6268', 4);
  // Barriers across closed lanes: red and white, a metre and a half each.
  for (let i = 0; i < 12; i++) {
    g.fillStyle = i % 2 ? '#d2402a' : '#ece9e0';
    g.fillRect(COL.stripes[0], Math.round((i * H) / 12), 64, Math.ceil(H / 12));
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(COL.stripes[0], Math.round((i * H) / 12), 64, 2);
  }
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(COL.stripes[0], 0, 14, H);
  // Tunnel lining: pale tiles over a dark foot.
  fill('tile', '#c9c6b8');
  g.fillStyle = 'rgba(80,78,70,0.4)';
  for (let u = 0; u < 96; u += 8) g.fillRect(COL.tile[0] + u, 0, 1, H);
  for (let y = 0; y < H; y += 16) g.fillRect(COL.tile[0], y, 96, 1);
  g.fillStyle = '#4b4d50';
  g.fillRect(COL.tile[0], 0, 14, H);
  g.fillStyle = '#c87a2c';
  g.fillRect(COL.tile[0] + 14, 0, 4, H);
  specks('tile', 160, 'rgba(60,56,46,0.25)', 'rgba(255,255,255,0.2)', 6);
  fill('steel', '#8c9296');
  for (let y = 0; y < H; y += 8) (g.fillStyle = y % 16 ? 'rgba(40,42,46,0.35)' : 'rgba(220,226,230,0.25)'), g.fillRect(COL.steel[0], y, 64, 2);
  fill('white', '#ffffff');
  return (sheet = toTexture(c, true));
}

// ------------------------------------------------------------------ boards
/** [big line, small line] on green guide boards: invented places. */
const PLACES: [string, string][] = [['HOSHIMI', 'ほしみ橋 · 4 km'], ['KAZAMIDAI', 'かざみ台 · 7 km'], ['AKARI GATE', 'あかり門 · 2 km'], ['TSUKIKAGE', '月影埠頭 · 9 km']];
let boards: THREE.Texture | null = null;
/** Sixteen boards, 4 x 4, each two wide and one high. */
export const signRect = (k: number): [number, number, number, number] => [(k % 4) / 4 + 0.002, 1 - (Math.floor(k / 4) + 1) / 4 + 0.004, ((k % 4) + 1) / 4 - 0.002, 1 - Math.floor(k / 4) / 4 - 0.004];
export function signSheet(): THREE.Texture {
  if (boards) return boards;
  const [c, g] = makeCanvas(1024, 512);
  const font = '"Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", "Arial Black", sans-serif';
  const at = (k: number, bg: string, edge: string, f: () => void) => {
    g.save();
    g.translate((k % 4) * 256, Math.floor(k / 4) * 128);
    g.beginPath();
    g.rect(0, 0, 256, 128);
    g.clip();
    g.fillStyle = bg;
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = g.fillStyle = edge;
    g.lineWidth = 5;
    g.strokeRect(6, 6, 244, 116);
    g.lineCap = 'butt';
    g.lineJoin = 'miter';
    f();
    g.restore();
  };
  const text = (s: string, x: number, y: number, size: number, align: CanvasTextAlign = 'center', most = 230) => {
    g.font = `900 ${size}px ${font}`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillText(s, x, y, most);
  };
  /** A bent arrow along points, its head at the last. */
  const arrow = (pts: [number, number][], w = 15) => {
    g.lineWidth = w;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    const [p, q] = [pts[pts.length - 2], pts[pts.length - 1]];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const [dx, dy] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    g.beginPath();
    g.moveTo(q[0] + dx * w * 1.6, q[1] + dy * w * 1.6);
    g.lineTo(q[0] - dy * w * 1.25, q[1] + dx * w * 1.25);
    g.lineTo(q[0] + dy * w * 1.25, q[1] - dx * w * 1.25);
    g.fill();
  };
  const [warn, ink] = ['#f0a81c', '#17181a'];
  for (const s of [1, -1]) {
    const x = (v: number) => 54 + s * v;
    at(s > 0 ? SIGN.CROSS_R : SIGN.CROSS_L, warn, ink, () => (arrow([[x(-22), 108], [x(-22), 82], [x(20), 52], [x(20), 32]]), text('CROSS', 168, 48, 38, 'center', 150), text('車線変更', 168, 88, 28, 'center', 150)));
    at(s > 0 ? SIGN.TURN_R : SIGN.TURN_L, warn, ink, () => (arrow([[x(-24), 108], [x(-24), 34], [x(22), 34], [x(22), 78]]), text('U-TURN', 168, 48, 36, 'center', 150), text('折返し', 168, 88, 30, 'center', 150)));
    at(s > 0 ? SIGN.LOOP_R : SIGN.LOOP_L, warn, ink, () => (arrow([[x(-26), 110], [x(-26), 74], [x(24), 44], [x(24), 24]]), text('LOOP', 168, 48, 40, 'center', 150), text('出口 ↓ 下', 168, 88, 28, 'center', 150)));
    at(s > 0 ? SIGN.ARROW_R : SIGN.ARROW_L, '#1a1b1e', '#f2c81c', () => {
      g.lineWidth = 20;
      for (const o of [40, 104, 168]) {
        const u = (v: number) => (s > 0 ? o + v : 256 - o - v);
        g.beginPath();
        g.moveTo(u(0), 24);
        g.lineTo(u(42), 64);
        g.lineTo(u(0), 104);
        g.stroke();
      }
    });
    at(s > 0 ? SIGN.EXIT_R : SIGN.EXIT_L, '#1d6b46', '#f0f2ec', () => (text('出口 EXIT', 128, 42, 38), arrow(s > 0 ? [[100, 106], [150, 78]] : [[156, 106], [106, 78]], 14)));
  }
  at(SIGN.JUMP, warn, ink, () => (arrow([[30, 96], [84, 66]], 14), text('JUMP', 172, 48, 42, 'center', 150), text('注意', 172, 90, 32, 'center', 150)));
  at(SIGN.WORKS, warn, ink, () => (arrow([[30, 96], [84, 66]], 14), text('工事中', 172, 46, 40, 'center', 150), text('RAMP AHEAD', 172, 90, 24, 'center', 150)));
  PLACES.forEach(([a, b], i) => at(SIGN.GUIDE + i, '#1d6b46', '#f0f2ec', () => (text(a, 142, 44, 34, 'center', 190), text(b, 142, 88, 26, 'center', 190), arrow([[28, 108], [28, 44]], 11))));
  return (boards = toTexture(c, false));
}

// ------------------------------------------------------------------ the city's floor
/** The floor's picture covers this many metres each way. */
export const FLOOR = 240;
const floors = new Map<boolean, THREE.Texture>();
/** Blocks of low roofs between streets, from above: all there is below an expressway with no streets of its own. */
export function floorSheet(night: boolean): THREE.Texture {
  const had = floors.get(night);
  if (had) return had;
  const S = 512;
  const [c, g] = makeCanvas(S, S);
  const r = mulberry32(431);
  g.fillStyle = night ? '#15161b' : '#63656a';
  g.fillRect(0, 0, S, S);
  const cut = (from: number, to: number, least: number, most: number, gap: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let a = from; a < to - least / 2; ) {
      const w = Math.min(to - a, least + Math.floor(r() * (most - least)));
      out.push([a, to - a - w < least ? to : a + w]);
      a = out[out.length - 1][1] + gap;
    }
    return out;
  };
  const roofs = night ? ['#1d1e26', '#262833', '#1a1c25', '#2b2823', '#222b33'] : ['#8d8b86', '#9b9790', '#7b7f83', '#a69c8c', '#86796e', '#757c78', '#b0aca4'];
  for (const [z0, z1] of cut(4, S - 4, 44, 78, 11))
    for (const [x0, x1] of cut(4, S - 4, 50, 96, 9)) {
      if (r() < 0.07) {
        // A small park.
        g.fillStyle = night ? '#121a14' : '#5a6e48';
        g.fillRect(x0, z0, x1 - x0, z1 - z0);
        for (let i = 0; i < 40; i++) (g.fillStyle = night ? '#172019' : r() < 0.5 ? '#4a6038' : '#6c8050'), g.fillRect(x0 + r() * (x1 - x0 - 6), z0 + r() * (z1 - z0 - 6), 6, 6);
        continue;
      }
      for (const [a, e] of cut(z0, z1, 15, 26, 1))
        for (const [i, o] of cut(x0, x1, 10, 24, 1)) {
          g.fillStyle = night ? '#0e0f13' : '#4c4e52';
          g.fillRect(i, a, o - i, e - a);
          g.fillStyle = roofs[Math.floor(r() * roofs.length)];
          g.fillRect(i, a, o - i - 2, e - a - 2);
          g.fillStyle = night ? '#2a2b31' : 'rgba(225,225,220,0.5)';
          if (r() < 0.7) g.fillRect(i + 2 + r() * 4, a + 2 + r() * 5, 4, 3);
          if (night && r() < 0.4) (g.fillStyle = r() < 0.7 ? '#e0a850' : '#b8c8e8'), g.fillRect(i + r() * (o - i - 4), e - 3, 3, 2);
        }
    }
  if (night) {
    // The streets themselves glow: whatever is not a roof, a park or a yard lies in lamp light, warm along most, white along some.
    const all = g.getImageData(0, 0, S, S);
    const street = new Uint8Array(S * S);
    for (let k = 0; k < all.data.length; k += 4) {
      if (all.data[k] !== 0x15 || all.data[k + 2] !== 0x1b) continue;
      const [x, y] = [(k / 4) % S, Math.floor(k / 4 / S)];
      street[k / 4] = 1;
      const cold = Math.floor(y / 90 + x / 170) % 4 === 0;
      const q = 0.62 + 0.38 * Math.cos((x + y) * 0.42);
      const [cr, cg, cb] = cold ? [104, 116, 128] : [150, 92, 40];
      all.data[k] = 0x15 + cr * q;
      all.data[k + 1] = 0x16 + cg * q;
      all.data[k + 2] = 0x1b + cb * q;
    }
    // Here and there a lit roof: a garden bar, a sports court, a sign laid flat.
    g.putImageData(all, 0, 0);
    for (let i = 0; i < 26; i++) {
      const [x, y] = [Math.floor(r() * (S - 20)), Math.floor(r() * (S - 16))];
      g.fillStyle = ['#3f7a58', '#2f6a94', '#a8584a', '#c89a48'][i % 4];
      g.fillRect(x, y, 9 + (i % 3) * 3, 7);
      g.fillStyle = 'rgba(255,240,200,0.55)';
      g.fillRect(x + 2, y + 2, 4, 2);
    }
    // Lamps along them.
    for (let y = 3; y < S - 3; y += 6)
      for (let x = 3 + ((y / 3) % 4) * 3; x < S - 3; x += 13) {
        if (!street[y * S + x]) continue;
        g.fillStyle = 'rgba(255,190,110,0.4)';
        g.fillRect(x - 2, y - 2, 5, 5);
        g.fillStyle = '#ffe0a8';
        g.fillRect(x - 1, y - 1, 2, 2);
      }
  }
  const t = toTexture(c, true);
  floors.set(night, t);
  return t;
}

// ------------------------------------------------------------------ skyline
const skylines = new Map<boolean, THREE.Texture>();
/** Four pieces of far skyline, one over the other, each 512 x 128; clear above the roofs. */
export function skylineSheet(night: boolean): THREE.Texture {
  const had = skylines.get(night);
  if (had) return had;
  const [c, g] = makeCanvas(512, 512);
  const r = mulberry32(911);
  for (let k = 0; k < 4; k++) {
    const base = (k + 1) * 128;
    // Two rows: the back one higher and paler.
    for (const row of [0, 1]) {
      let x = 2;
      while (x < 506) {
        const w = 14 + Math.floor(r() * 30);
        const mid = 1 - Math.abs((x + w / 2) / 256 - 1) ** 2;
        const h = Math.floor((row ? 26 + r() * 42 : 40 + r() * 78) * (0.45 + 0.55 * mid));
        const e = Math.min(w, 509 - x);
        const v = night ? 20 + r() * 12 + (row ? 0 : 6) : (row ? 112 : 138) + r() * 34;
        g.fillStyle = night ? `rgb(${v},${v + 4},${v + 16})` : `rgb(${v},${v + 5},${v + 11})`;
        g.fillRect(x, base - h, e, h);
        if (!row && r() < 0.3) g.fillRect(x + (e >> 1), base - h - 8, 2, 8);
        // (Windows go by the pixel: far enough off that no more shows.)
        for (let y = base - h + 3; y < base - 2; y += 4)
          for (let u = x + 2; u < x + e - 2; u += 4) {
            const q = r();
            if (night) {
              if (q > 0.36) continue;
              g.fillStyle = q < 0.2 ? '#ffd890' : q < 0.3 ? '#fff2d8' : '#a8c8f0';
            } else g.fillStyle = `rgba(52,66,84,${0.25 + q * 0.35})`;
            g.fillRect(u, y, 2, 2);
          }
        if (night && !row && r() < 0.4) (g.fillStyle = '#ff4030'), g.fillRect(x + (e >> 1), base - h - 1, 2, 2);
        x += e + (r() < 0.25 ? 6 : 0);
      }
    }
  }
  const t = toTexture(c, false);
  skylines.set(night, t);
  return t;
}
