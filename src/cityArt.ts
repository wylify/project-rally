// What the megacity kit is painted with, made on canvases at load time:
// - a facade atlas: one tile is one window bay by one storey, so a whole wall
//   is one quad with the tile repeated and never stretched; a second picture
//   says where light comes out at night and what is glass (retro.ts, CITY);
// - an art sheet per city: shop fronts, upright and flat signs, billboards.
// All names are invented. Japanese and Chinese are plain shop words with a
// made-up name; what each says stands beside it.

import * as THREE from 'three';
import { mulberry32 } from './noise';
import { halfTextures, hash, makeCanvas, paint, pfbm, sized, smoothstep } from './textures';

type Ctx = CanvasRenderingContext2D;
export type City = 'tokyo' | 'hongkong';

/** Tiles of the facade atlas. Plain ones first: they are laid by the metre (`PLAIN_SIZE`). */
export const TILE = {
  PLASTER: 0,
  STAINED: 1,
  CONCRETE: 2,
  TILES: 3,
  SHEET: 4,
  ROOF: 5,
  /** Homes: old steel casements, sliding panes, a door and window onto a balcony, small frosted ones by a pipe. */
  STEEL: 6,
  SLIDE: 7,
  BALCONY: 8,
  BATH: 9,
  /** Offices: ribbon windows, single windows, two curtain walls, stone fins. */
  RIBBON: 10,
  PUNCH: 11,
  GLASS: 12,
  GLASS2: 13,
  FINS: 14,
  /** An old window behind a rack of bars. */
  CAGE: 15,
} as const;
export type Tile = (typeof TILE)[keyof typeof TILE];
/** Metres one repeat of the plain tiles covers. */
export const PLAIN_SIZE = 3;

const N = 4;
const CELL = 256;
const PAD = 16;
const T = CELL - PAD * 2;

let facade: { map: THREE.Texture; glow: THREE.Texture; half: boolean } | null = null;

/** The facade atlas and its light map (built once, kept for the session). */
export function facadeAtlas(): { map: THREE.Texture; glow: THREE.Texture } {
  if (facade && facade.half === halfTextures()) return facade;
  facade?.map.dispose();
  facade?.glow.dispose();
  const [c, ctx] = makeCanvas(N * CELL, N * CELL);
  const [m, mtx] = makeCanvas(N * CELL, N * CELL);
  mtx.fillStyle = '#000';
  mtx.fillRect(0, 0, m.width, m.height);
  for (let k = 0; k < N * N; k++) {
    const [tile, glow] = drawTile(k as Tile);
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
  const tex = (cv: HTMLCanvasElement) => {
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
  facade = { map: tex(c), glow: tex(m), half: halfTextures() };
  return facade;
}

const grey = (l: number, a = 1) => `rgba(${Math.round(l * 255)},${Math.round(l * 255)},${Math.round(l * 255)},${a})`;

function drawTile(k: Tile): [HTMLCanvasElement, HTMLCanvasElement] {
  const r = mulberry32(900 + k * 31);
  const stained: Tile[] = [TILE.STAINED, TILE.STEEL, TILE.CAGE, TILE.BATH, TILE.BALCONY];
  const old = stained.includes(k);
  const smooth = k >= TILE.RIBBON && k <= TILE.FINS;
  const [c, g] = paint(T, T, (u, v, x, y) => {
    let l = 0.62 + (pfbm(u, v, 3, 40 + k, 4) - 0.5) * (old ? 0.2 : smooth ? 0.05 : 0.1) + (hash(x, y, k) - 0.5) * (smooth ? 0.02 : 0.06);
    if (k === TILE.CONCRETE) l += (pfbm(u, v, 6, 9, 4) - 0.5) * 0.18;
    if (k === TILE.ROOF) l = 0.56 + (hash(x, y, 3) - 0.5) * 0.22 + (pfbm(u, v, 3, 5, 3) - 0.5) * 0.25;
    if (old) l -= 0.1 * smoothstep(0.5, 0.75, pfbm(u, v * 0.5, 5, 60 + k, 4));
    return [l, l * 0.995, l * 0.98];
  });
  const [m, w] = makeCanvas(T, T);
  w.fillStyle = '#000';
  w.fillRect(0, 0, T, T);
  const F = (x: number, y: number, a: number, b: number, l: number, alpha = 1) => {
    g.fillStyle = grey(l, alpha);
    g.fillRect(x, y, a, b);
  };
  /** Glass: dark pane with a paler sky corner; light and glass strength in the second picture. */
  const pane = (x: number, y: number, a: number, b: number, light = 1, glass = 0.5) => {
    const s = g.createLinearGradient(0, y, 0, y + b);
    s.addColorStop(0, '#46525c');
    s.addColorStop(1, '#262d34');
    g.fillStyle = s;
    g.fillRect(x, y, a, b);
    const q = w.createLinearGradient(0, y, 0, y + b);
    const L = Math.round(255 * light);
    q.addColorStop(0, `rgb(${L},${Math.round(glass * 255)},0)`);
    q.addColorStop(1, `rgb(${Math.round(L * 0.62)},${Math.round(glass * 255)},0)`);
    w.fillStyle = q;
    w.fillRect(x, y, a, b);
  };
  /** Something solid in front of a pane: painted, and dark in the second picture. */
  const bar = (x: number, y: number, a: number, b: number, l: number) => {
    F(x, y, a, b, l);
    w.fillStyle = '#000';
    w.fillRect(x, y, a, b);
  };
  const drip = (x: number, y: number, a: number, len: number) => {
    const s = g.createLinearGradient(0, y, 0, y + len);
    s.addColorStop(0, 'rgba(40,36,30,0.4)');
    s.addColorStop(1, 'rgba(40,36,30,0)');
    g.fillStyle = s;
    g.fillRect(x, y, a, len);
  };
  const slabLine = () => {
    F(0, 0, T, 5, 0.5);
    F(0, 5, T, 2, 0.36, 0.7);
  };
  switch (k) {
    case TILE.PLASTER:
      break;
    case TILE.STAINED:
      for (let i = 0; i < 12; i++) drip(r() * T, r() * T * 0.6, 3 + r() * 12, 40 + r() * 70);
      break;
    case TILE.CONCRETE:
      F(0, 0, T, 2, 0.42, 0.7);
      F(0, 0, 2, T, 0.42, 0.7);
      for (const x of [0.25, 0.75]) for (const y of [0.25, 0.75]) F(x * T - 3, y * T - 3, 6, 6, 0.42, 0.7);
      break;
    case TILE.TILES: {
      const n = 28;
      const h = T / 14;
      for (let j = 0; j < 14; j++)
        for (let i = 0; i < n / 2; i++) F(((i + (j % 2) / 2) * T * 2) / n, j * h, (T * 2) / n - 1, h - 1.4, 0.56 + r() * 0.13, 0.7);
      for (let j = 0; j < 14; j++) F(0, j * h - 1, T, 1.2, 0.44, 0.6);
      break;
    }
    case TILE.SHEET:
      for (let i = 0; i < 16; i++) {
        F((i * T) / 16, 0, 5, T, 0.74, 0.6);
        F((i * T) / 16 + 7, 0, 4, T, 0.44, 0.5);
      }
      break;
    case TILE.ROOF:
      break;
    case TILE.STEEL:
    case TILE.CAGE: {
      slabLine();
      const [x, y, a, b] = [34, 48, 156, 104];
      bar(x - 6, y - 6, a + 12, b + 12, 0.42);
      for (let i = 0; i < 4; i++) {
        const px = x + (i * a) / 4;
        pane(px + 2, y + 26, a / 4 - 4, b - 28, i % 3 === 1 ? 0.75 : 1, 0.35);
        pane(px + 2, y + 2, a / 4 - 4, 21, 0.9, 0.35);
      }
      F(x - 10, y + b + 6, a + 20, 7, 0.72);
      drip(x - 4, y + b + 13, 10, 60);
      drip(x + a - 14, y + b + 13, 12, 44);
      if (k === TILE.CAGE) {
        for (let i = 0; i <= 13; i++) bar(x - 12 + (i * (a + 24)) / 13, y - 16, 2.5, b + 30, 0.5);
        for (const yy of [y - 16, y + b * 0.45, y + b + 12]) bar(x - 12, yy, a + 26, 4, 0.54);
        // Things kept behind the bars.
        for (let i = 0; i < 5; i++) bar(x + i * 30 + r() * 12, y + b - 12 - r() * 14, 16 + r() * 10, 22, 0.3 + r() * 0.4);
      }
      break;
    }
    case TILE.SLIDE: {
      slabLine();
      const [x, y, a, b] = [28, 52, 168, 110];
      bar(x - 5, y - 5, a + 10, b + 10, 0.8);
      pane(x, y, a / 2 - 2, b, 1, 0.4);
      pane(x + a / 2 + 2, y, a / 2 - 2, b, 0.85, 0.4);
      bar(x, y + b * 0.66, a, 3, 0.8);
      F(x - 8, y + b + 5, a + 16, 5, 0.76);
      break;
    }
    case TILE.BALCONY: {
      // The wall at the back of a balcony, in the shade of the one above.
      F(0, 0, T, T, 0.1, 0.28);
      F(0, 0, T, 34, 0.05, 0.4);
      const [x, y, b] = [24, 40, T - 44];
      bar(x - 5, y - 5, 116, b + 10, 0.7);
      pane(x, y, 51, b, 1, 0.3);
      pane(x + 55, y, 51, b, 0.8, 0.3);
      bar(154, y, 48, b, 0.4);
      F(158, y + 6, 40, 60, 0.5);
      break;
    }
    case TILE.BATH: {
      slabLine();
      for (const x of [26, 130]) {
        bar(x - 4, 60, 56, 64, 0.7);
        pane(x, 64, 48, 56, 0.6, 0.15);
        bar(x, 90, 48, 3, 0.7);
        drip(x, 126, 40, 50);
      }
      for (const x of [98, 110]) {
        F(x, 0, 8, T, 0.44);
        F(x + 1, 0, 2.5, T, 0.66);
      }
      break;
    }
    case TILE.RIBBON:
      pane(0, 40, T, 120, 1, 0.55);
      for (const x of [0, T / 3, (T * 2) / 3]) bar(x - 2, 40, 4, 120, 0.66);
      bar(0, 38, T, 4, 0.72);
      F(0, 160, T, 4, 0.36);
      F(0, 164, T, 3, 0.7, 0.6);
      break;
    case TILE.PUNCH:
      F(24, 38, 176, 146, 0.4);
      pane(32, 46, 78, 130, 1, 0.5);
      pane(114, 46, 78, 130, 1, 0.5);
      F(20, 184, 184, 7, 0.74);
      F(0, 0, T, 3, 0.48, 0.6);
      break;
    case TILE.GLASS:
      F(0, 0, T, T, 0.36);
      for (const x of [0, T / 2]) pane(x + 2, 4, T / 2 - 4, T - 8, 0.75, 0.85);
      F(0, T - 44, T, 40, 0.16, 0.5);
      w.fillStyle = 'rgba(0,200,0,0.75)';
      w.fillRect(2, T - 44, T - 4, 40);
      break;
    case TILE.GLASS2:
      F(0, 0, T, T, 0.58);
      pane(0, 56, T, T - 60, 0.85, 0.75);
      for (const x of [0, T / 4, T / 2, (T * 3) / 4]) bar(x - 1.5, 0, 3, T, 0.62);
      break;
    case TILE.FINS:
      F(0, 0, T, T, 0.2);
      for (let i = 0; i < 3; i++) {
        pane((i * T) / 3 + 24, 24, T / 3 - 24, T - 40, 1, 0.4);
        F((i * T) / 3, 0, 22, T, 0.66);
        F((i * T) / 3 + 20, 0, 4, T, 0.4);
      }
      F(0, 0, T, 16, 0.56);
      break;
  }
  return [c, m];
}

// ------------------------------------------------------------------ the art sheet

/** A picture's place on the sheet: u0, v0, u1, v1 (v runs up). */
export type Rect = [number, number, number, number];


const S = 2048;
/** How many of each kind a sheet holds. */
export const ART = { shops: 10, blades: 16, flats: 16, boards: 8 } as const;
/** Which shop fronts are shut or stand in the dark. */
export const SHUT = [8];
/** What the pictures of the last row of boards are: posters, a machine row, crates of goods, a stripe for awnings. */
export const BOARD = { VENDING: 4, POSTERS: 5, GOODS: 6, CLOSED: 7 } as const;
/** Boards that suit each shop front: groceries, restaurant, electrical, pharmacy, clothes, books, bar, cafe, and any for a shut one. */
export const SHOP_SIGNS: Record<City, number[][]> = {
  tokyo: [[10, 13], [3, 12, 15], [0, 1, 7, 8, 9], [5], [14], [2, 4, 11], [6], [12, 10], [8, 11, 13, 4, 2]],
  hongkong: [[2, 9, 13, 14, 4], [1, 11, 15], [10, 5], [7], [6, 8], [12], [0], [0, 3], [5, 8, 12, 2, 10]],
};
/** A white spot on the sheet, for things drawn in plain light. */
export const WHITE: [number, number] = [(S - 4) / S, 1 - 100 / S];
const inset = (x: number, y: number, w: number, h: number): Rect => [(x + 2) / S, 1 - (y + h - 2) / S, (x + w - 2) / S, 1 - (y + 2) / S];
/** Shop front k, 400 x 256: a unit about 4.4 m wide. */
export const shopRect = (k: number): Rect => inset((k % 5) * 408, Math.floor(k / 5) * 256, 400, 256);
/** Upright sign k, 1 : 4. */
export const bladeRect = (k: number): Rect => inset((k % 16) * 128, 512, 128, 512);
/** Flat sign k, 4 : 1. */
export const flatRect = (k: number): Rect => inset((k % 4) * 512, 1024 + Math.floor(k / 4) * 128, 512, 128);
/** Billboard k, 2 : 1. */
export const boardRect = (k: number): Rect => inset((k % 4) * 512, 1536 + Math.floor(k / 4) * 256, 512, 256);

/** An upright sign's text runs down it. `en`: small Latin line. `c`: ground, letters, tube round it. */
interface SignText {
  t: string;
  en?: string;
  c: [string, string, string];
}

// Japanese: izakaya "wild cat"; ramen; karaoke "nap" (a pun on uta, song); coffee "crescent moon";
// sushi "surfing"; yakitori "for starters" (a pun on tori, bird); games; cameras; clocks; second-hand
// bookshop; medicine; mahjong; records; sake bar; dentist; parking.
const JP_BLADES: SignText[] = [
  { t: '居酒屋山猫', c: ['#8a1c18', '#fff2d8', '#ffb050'] },
  { t: 'ラーメン', en: 'RAMEN', c: ['#f2c21a', '#b01c18', '#fff0c0'] },
  { t: 'カラオケ', en: 'SING', c: ['#2c1c6a', '#ff7ad0', '#62e0ff'] },
  { t: '喫茶三日月', c: ['#3a2418', '#ffe0a0', '#ffc060'] },
  { t: '寿司波乗り', c: ['#12305a', '#ffffff', '#7ac8ff'] },
  { t: '焼鳥', en: 'YAKITORI', c: ['#fff0d8', '#c02818', '#ff9040'] },
  { t: 'ゲーム', en: 'GAMES', c: ['#101018', '#6affc0', '#ff50a0'] },
  { t: 'カメラ', en: 'CAMERA', c: ['#f0f0ea', '#c81e28', '#ffffff'] },
  { t: '時計', en: 'CLOCKS', c: ['#0e4a3c', '#f4e6b0', '#a0ffd0'] },
  { t: '古書', en: 'OLD BOOKS', c: ['#e8dcb8', '#3a2a1c', '#fff0c8'] },
  { t: 'くすり', en: 'PHARMACY', c: ['#f4f6f2', '#1c8a4a', '#d0ffe0'] },
  { t: '麻雀', en: 'MAHJONG', c: ['#0c5a34', '#ffffff', '#80ffa0'] },
  { t: 'レコード', en: 'RECORDS', c: ['#1c1c22', '#ffd23a', '#ff8a3a'] },
  { t: '酒場', en: 'BAR', c: ['#5a1030', '#ffe8f0', '#ff6a9a'] },
  { t: '歯科', en: 'DENTIST', c: ['#eef4fa', '#1c62b0', '#cfe8ff'] },
  { t: '駐車場', en: 'PARKING', c: ['#1a4aa8', '#ffffff', '#8ac0ff'] },
];
const JP_FLATS: SignText[] = [
  { t: '猫の手電機', en: 'NEKONOTE ELECTRIC', c: ['#ffdc1e', '#c81820', '#ffffff'] }, // "cat's paw (helping hand) electric"
  { t: 'ひとつ目カメラ', en: 'ONE-EYE CAMERA', c: ['#c81e28', '#ffffff', '#ffe060'] },
  { t: '夜更かし書店', en: 'NIGHT OWL BOOKS', c: ['#1c3a6a', '#ffe8b0', '#90c0ff'] }, // "stay up late bookshop"
  { t: '山猫ラーメン', en: 'YAMANEKO', c: ['#b01c18', '#fff0c8', '#ffd040'] }, // "wild cat ramen"
  { t: 'まわるレコード', en: 'MAWARU RECORDS', c: ['#1a1a20', '#ffcc30', '#ff6a50'] }, // "turning records"
  { t: '白くま薬局', en: 'POLAR BEAR PHARMACY', c: ['#f4f8f6', '#128048', '#c0ffe0'] },
  { t: 'たぬき横丁', en: 'TANUKI ALLEY', c: ['#3a2010', '#ffc860', '#ff8a30'] },
  { t: '銀河ゲーム館', en: 'GALAXY GAMES', c: ['#180c40', '#7af0ff', '#ff5ac8'] },
  { t: '真空管と部品', en: 'TUBES & PARTS', c: ['#e8eae6', '#22408a', '#ffffff'] }, // "valves and parts"
  { t: '無線とラジオ', en: 'RADIO', c: ['#1e6a8a', '#ffffff', '#a0f0ff'] },
  { t: 'お茶と海苔', en: 'TEA & NORI', c: ['#1e4a2c', '#f0e8c0', '#a0e0a0'] },
  { t: '文房具', en: 'STATIONERY', c: ['#f0ece0', '#c04020', '#ffe0c0'] },
  { t: '洋食みかん', en: 'MIKAN GRILL', c: ['#f08a20', '#fff8e8', '#ffe0a0'] },
  { t: '花屋', en: 'FLOWERS', c: ['#f6eef0', '#b03a6a', '#ffd0e0'] },
  { t: '仕立屋', en: 'TAILOR', c: ['#2a7a4a', '#ffffff', '#b0ffc0'] },
  { t: 'お好み焼き', en: 'OKONOMIYAKI', c: ['#a02818', '#ffe8b0', '#ffb040'] },
];
// Chinese (traditional): cafe "flying elephant"; herbal tea; pawnshop; dried seafood; mahjong; roast meats;
// watches; pharmacy; congee and noodles; tailor; bakery "moon rabbit"; optician; seafood; hardware; hotel; bookshop.
const HK_BLADES: SignText[] = [
  { t: '飛象冰室', en: 'CAFE', c: ['#0e3a2c', '#ff5a4a', '#50ffb0'] },
  { t: '涼茶', en: 'HERBAL TEA', c: ['#123018', '#ffe070', '#7aff70'] },
  { t: '大押', en: 'PAWN', c: ['#8a1410', '#fff0d0', '#50ff90'] },
  { t: '紅帆海味', en: 'DRIED SEAFOOD', c: ['#7a1812', '#ffd860', '#ff6a40'] },
  { t: '麻雀', en: 'MAHJONG', c: ['#0c2c5a', '#ff70b0', '#60d0ff'] },
  { t: '燒臘飯店', en: 'ROAST MEATS', c: ['#5a100c', '#ffd040', '#ff4a30'] },
  { t: '雙魚鐘錶', en: 'WATCHES', c: ['#101830', '#80e8ff', '#ffd060'] },
  { t: '藥房', en: 'PHARMACY', c: ['#0c4a30', '#ffffff', '#ff5050'] },
  { t: '粥麵', en: 'NOODLES', c: ['#1c1810', '#ffb030', '#ff5030'] },
  { t: '竹林洋服', en: 'TAILOR', c: ['#241438', '#ffc0f0', '#b070ff'] },
  { t: '月兔餅店', en: 'BAKERY', c: ['#2a1a4a', '#fff0c0', '#ff80c0'] },
  { t: '眼鏡', en: 'OPTICIAN', c: ['#103a58', '#ffffff', '#50e0ff'] },
  { t: '海鮮酒家', en: 'SEAFOOD', c: ['#0a2a4a', '#ff6050', '#50c8ff'] },
  { t: '五金', en: 'HARDWARE', c: ['#3a3a30', '#ffe060', '#ffffff'] },
  { t: '燈塔旅館', en: 'LIGHTHOUSE HOTEL', c: ['#301010', '#ff8060', '#ffe080'] },
  { t: '書局', en: 'BOOKS', c: ['#14401c', '#f8f0c8', '#a0ff80'] },
];
const HK_FLATS: SignText[] = [
  { t: '飛象冰室', en: 'FLYING ELEPHANT CAFE', c: ['#0e5a3c', '#ffe070', '#60ffb0'] },
  { t: '三貓粥麵', en: 'THREE CATS NOODLES', c: ['#a01a14', '#ffe8a0', '#ff8040'] },
  { t: '紅帆海味', en: 'RED SAIL DRIED SEAFOOD', c: ['#c8281c', '#ffe060', '#ffffff'] },
  { t: '月兔餅店', en: 'MOON RABBIT BAKERY', c: ['#f4e0b0', '#a02840', '#ffd0a0'] },
  { t: '青蛙涼茶', en: 'FROG HERBAL TEA', c: ['#1c5a24', '#fff0a0', '#90ff80'] },
  { t: '雙魚鐘錶', en: 'TWO FISH WATCHES', c: ['#142850', '#ffd870', '#80d8ff'] },
  { t: '竹林洋服', en: 'BAMBOO GROVE TAILOR', c: ['#2a2a30', '#e8d8b0', '#c0ffc0'] },
  { t: '好運藥房', en: 'GOOD LUCK PHARMACY', c: ['#e8b820', '#8a1c10', '#ffffff'] },
  { t: '白雲洗衣', en: 'WHITE CLOUD LAUNDRY', c: ['#e8f0f4', '#1c5a9a', '#b0e0ff'] },
  { t: '鮮果', en: 'FRESH FRUIT', c: ['#f07020', '#ffffff', '#ffe080'] },
  { t: '電器', en: 'ELECTRICAL GOODS', c: ['#1c3c9a', '#ffffff', '#ffe050'] },
  { t: '燒臘飯店', en: 'ROAST MEATS & RICE', c: ['#7a140e', '#ffd050', '#ff6040'] },
  { t: '文具玩具', en: 'STATIONERY & TOYS', c: ['#d83a6a', '#ffffff', '#ffe0a0'] },
  { t: '茶葉', en: 'TEA MERCHANT', c: ['#3a2a18', '#e8c870', '#c0a050'] },
  { t: '花店', en: 'FLOWER SHOP', c: ['#f8e8ec', '#c02a5a', '#ffb0d0'] },
  { t: '魚蛋粉麵', en: 'FISH BALL NOODLES', c: ['#f0e8d0', '#c02818', '#ffa050'] },
];
/** Billboards: drinks, a tyre, a radio, a holiday. */
const BOARDS: Record<City, [string, string, string, string, string][]> = {
  tokyo: [
    ['シュワッと夏', 'FIZZLY SODA', '#1a90d8', '#ffffff', '#ffe040'], // "fizz! summer"
    ['音が踊る', 'HOPPER RADIO', '#e8482a', '#fff4d8', '#1c1c20'], // "sound dances"
    ['明日も晴れ', 'SUNDAY TRAVEL', '#f8b820', '#2a3a6a', '#ffffff'], // "fine again tomorrow"
    ['走る。', 'NORDOL TYRES', '#16224a', '#ffd23a', '#ffffff'], // "run."
  ],
  hongkong: [
    ['清涼一夏', 'KOOKABOO SODA', '#e0342a', '#ffffff', '#ffe060'], // "a cool summer"
    ['日日好茶', 'FROG TEA', '#1c6a34', '#fff0b0', '#ffffff'], // "good tea every day"
    ['聽到未', 'HOPPER RADIO', '#22408a', '#ffffff', '#ff7050'], // "can you hear it?"
    ['一路平安', 'NORDOL TYRES', '#201c28', '#ffc830', '#ffffff'], // "safe travels"
  ],
};

const FONT: Record<City, string> = {
  tokyo: '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Noto Sans CJK JP","Noto Sans JP","Meiryo",sans-serif',
  hongkong: '"PingFang HK","PingFang TC","Hiragino Sans CNS","Noto Sans CJK TC","Noto Sans TC","Microsoft JhengHei",sans-serif',
};

const sheets = new Map<City, { tex: THREE.Texture; half: boolean }>();

/** The city's shop fronts and signs (built once each). */
export function artSheet(city: City): THREE.Texture {
  const old = sheets.get(city);
  if (old && old.half === halfTextures()) return old.tex;
  old?.tex.dispose();
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#181818';
  g.fillRect(0, 0, S, S);
  g.fillStyle = '#fff';
  g.fillRect(S - 8, 0, 8, 500);
  const px = (q: Rect): [number, number, number, number] => [q[0] * S - 2, (1 - q[3]) * S - 2, (q[2] - q[0]) * S + 4, (q[3] - q[1]) * S + 4];
  const within = (q: Rect, f: (w: number, h: number) => void) => {
    const [x, y, w, h] = px(q);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    f(w, h);
    g.restore();
  };
  const font = FONT[city];
  const r = mulberry32(city === 'tokyo' ? 5150 : 6160);
  for (let k = 0; k < ART.shops; k++) within(shopRect(k), (w, h) => shopFront(g, city, k, w, h, r));
  const blades = city === 'tokyo' ? JP_BLADES : HK_BLADES;
  const flats = city === 'tokyo' ? JP_FLATS : HK_FLATS;
  blades.forEach((s, k) => within(bladeRect(k), (w, h) => blade(g, s, w, h, font, city === 'hongkong')));
  flats.forEach((s, k) => within(flatRect(k), (w, h) => flat(g, s, w, h, font)));
  BOARDS[city].forEach((s, k) => within(boardRect(k), (w, h) => billboard(g, s, w, h, font, k)));
  within(boardRect(BOARD.VENDING), (w, h) => vending(g, w, h, r));
  within(boardRect(BOARD.POSTERS), (w, h) => posters(g, w, h, r, [...flats, ...blades], font));
  within(boardRect(BOARD.GOODS), (w, h) => goods(g, w, h, r));
  within(boardRect(BOARD.CLOSED), (w, h) => closed(g, city, w, h, font));
  const t = new THREE.CanvasTexture(sized(c));
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  t.userData.keep = true;
  sheets.set(city, { tex: t, half: halfTextures() });
  return t;
}

/** The colour a sign throws on wet ground. */
export function signLight(city: City, kind: 'blade' | 'flat', k: number): number {
  const s = (kind === 'blade' ? (city === 'tokyo' ? JP_BLADES : HK_BLADES) : city === 'tokyo' ? JP_FLATS : HK_FLATS)[k];
  // (Pale boards shine in their own colour, dark ones in their tubes'.)
  const bg = new THREE.Color(s.c[0]);
  return bg.r + bg.g + bg.b > 1.3 ? bg.getHex() : new THREE.Color(s.c[2]).getHex();
}

const isDark = (hex: string) => {
  const c = new THREE.Color(hex);
  return c.r + c.g + c.b < 0.9;
};

/** Letters as a lit tube: a soft glow, the colour, a pale core. */
function tube(g: Ctx, draw: (stroke: boolean) => void, col: string, w: number): void {
  g.save();
  g.lineJoin = 'round';
  g.shadowColor = col;
  g.shadowBlur = w * 3;
  g.strokeStyle = col;
  g.lineWidth = w;
  draw(true);
  draw(true);
  g.shadowBlur = 0;
  g.strokeStyle = 'rgba(255,255,255,0.75)';
  g.lineWidth = w * 0.35;
  draw(true);
  g.restore();
}

function blade(g: Ctx, s: SignText, w: number, h: number, font: string, neon: boolean): void {
  g.fillStyle = s.c[0];
  g.fillRect(0, 0, w, h);
  const dark = isDark(s.c[0]);
  if (neon || dark) tube(g, () => g.strokeRect(9, 9, w - 18, h - 18), s.c[2], 5);
  else {
    g.strokeStyle = s.c[1];
    g.lineWidth = 5;
    g.strokeRect(8, 8, w - 16, h - 16);
  }
  const chars = [...s.t];
  const foot = s.en ? 44 : 16;
  const size = Math.min(w - 38, (h - foot - 26) / chars.length);
  g.font = `900 ${Math.round(size * 0.94)}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const gap = (h - foot - 22) / chars.length;
  chars.forEach((ch, i) => {
    const y = 20 + gap * (i + 0.5);
    // (The long vowel mark stands upright in upright text.)
    if (ch === 'ー') {
      g.save();
      g.translate(w / 2, y);
      g.rotate(Math.PI / 2);
      g.scale(1, -1);
      g.fillStyle = s.c[1];
      g.fillText(ch, 0, 0);
      g.restore();
      return;
    }
    if (neon) {
      tube(g, () => g.strokeText(ch, w / 2, y), s.c[1], 5);
      g.fillStyle = s.c[1];
      g.globalAlpha = 0.85;
      g.fillText(ch, w / 2, y);
      g.globalAlpha = 1;
    } else {
      g.fillStyle = s.c[1];
      g.fillText(ch, w / 2, y);
    }
  });
  if (s.en) {
    fitText(g, s.en, w / 2, h - 32, w - 30, 24, 'sans-serif');
  }
}

function fitText(g: Ctx, t: string, x: number, y: number, w: number, size: number, font: string, weight = 800): void {
  g.font = `${weight} ${size}px ${font}`;
  const m = g.measureText(t).width;
  if (m > w) g.font = `${weight} ${Math.floor((size * w) / m)}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(t, x, y);
}

function flat(g: Ctx, s: SignText, w: number, h: number, font: string): void {
  g.fillStyle = s.c[0];
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(0, 0, w, h * 0.3);
  if (isDark(s.c[0])) tube(g, () => g.strokeRect(8, 8, w - 16, h - 16), s.c[2], 4);
  else {
    g.fillStyle = s.c[1];
    g.fillRect(0, h - 10, w, 10);
  }
  g.fillStyle = s.c[1];
  fitText(g, s.t, w / 2, h * 0.42, w - 60, 66, font, 900);
  if (s.en) fitText(g, s.en, w / 2, h * 0.8, w - 60, 21, 'sans-serif');
}

function billboard(g: Ctx, s: [string, string, string, string, string], w: number, h: number, font: string, k: number): void {
  g.fillStyle = s[2];
  g.fillRect(0, 0, w, h);
  // A big simple picture on one side: bubbles, sound rings, a sun over hills, a wheel.
  const [x, y] = [w * 0.78, h * 0.5];
  g.fillStyle = s[4];
  g.strokeStyle = s[4];
  if (k === 0) for (let i = 0; i < 14; i++) {
    g.beginPath();
    g.arc(x - 60 + ((i * 53) % 130), h - 14 - ((i * 37) % 220), 6 + ((i * 7) % 20), 0, 7);
    g.fill();
  }
  else if (k === 1) for (let i = 1; i < 6; i++) {
    g.lineWidth = 9;
    g.beginPath();
    g.arc(x, y, i * 19, 0, 7);
    g.stroke();
  }
  else if (k === 2) {
    g.beginPath();
    g.arc(x, y - 10, 62, 0, 7);
    g.fill();
    g.fillStyle = s[3];
    g.beginPath();
    g.moveTo(w * 0.5, h);
    g.quadraticCurveTo(w * 0.72, h * 0.45, w, h);
    g.fill();
  } else {
    g.lineWidth = 30;
    g.beginPath();
    g.arc(x, y, 72, 0, 7);
    g.stroke();
    g.lineWidth = 7;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(i * 1.2566) * 60, y + Math.sin(i * 1.2566) * 60);
      g.stroke();
    }
  }
  g.fillStyle = s[3];
  fitText(g, s[0], w * 0.31, h * 0.4, w * 0.54, 78, font, 900);
  fitText(g, s[1], w * 0.31, h * 0.74, w * 0.52, 34, 'sans-serif', 900);
  g.strokeStyle = 'rgba(0,0,0,0.35)';
  g.lineWidth = 6;
  g.strokeRect(3, 3, w - 6, h - 6);
}

function vending(g: Ctx, w: number, h: number, r: () => number): void {
  // Four drinks machines side by side.
  const cols = ['#d8302a', '#f2f2ee', '#2a6ad0', '#f2f2ee'];
  cols.forEach((c, i) => {
    const x = (i * w) / 4;
    g.fillStyle = c;
    g.fillRect(x, 0, w / 4, h);
    g.fillStyle = '#fbfff4';
    g.fillRect(x + 10, 14, w / 4 - 20, h * 0.58);
    for (let j = 0; j < 3; j++)
      for (let n = 0; n < 6; n++) {
        g.fillStyle = `hsl(${Math.floor(r() * 360)},75%,${40 + r() * 20}%)`;
        g.fillRect(x + 15 + n * 17, 24 + j * 48, 11, 28);
        g.fillStyle = '#c8302a';
        g.fillRect(x + 17 + n * 17, 56 + j * 48, 7, 4);
      }
    g.fillStyle = '#20242a';
    g.fillRect(x + 16, h * 0.8, w / 4 - 46, h * 0.12);
    g.fillRect(x + w / 4 - 26, h * 0.66, 12, 30);
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(x, 0, 3, h);
  });
}

function posters(g: Ctx, w: number, h: number, r: () => number, words: SignText[], font: string): void {
  g.fillStyle = '#8a8678';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 18; i++) {
    const s = words[Math.floor(r() * words.length)];
    const [a, b] = [58 + r() * 26, 78 + r() * 34];
    const x = ((i % 6) * w) / 6 + r() * 10;
    const y = Math.floor(i / 6) * (h / 3) + r() * 8 - 4;
    g.save();
    g.translate(x, y);
    g.rotate((r() - 0.5) * 0.06);
    g.fillStyle = s.c[0];
    g.fillRect(0, 0, a, b);
    g.fillStyle = s.c[1];
    fitText(g, [...s.t].slice(0, 2).join(''), a / 2, b * 0.36, a - 10, 34, font, 900);
    g.globalAlpha = 0.7;
    for (let k = 0; k < 3; k++) g.fillRect(8, b * 0.62 + k * 9, a - 16 - k * 9, 4);
    g.restore();
  }
}

/** Crates of fruit, greens and boxed goods, as a stall shows them. */
function goods(g: Ctx, w: number, h: number, r: () => number): void {
  g.fillStyle = '#4a3826';
  g.fillRect(0, 0, w, h);
  const cols = ['#e07818', '#c82820', '#6aa030', '#e8c828', '#3c7a30', '#e8e0c8', '#a04a8a', '#d89868'];
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 6; i++) {
      const [x, y, a, b] = [(i * w) / 6, (j * h) / 3, w / 6, h / 3];
      g.fillStyle = '#8a6a40';
      g.fillRect(x + 2, y + 2, a - 4, b - 4);
      const c = cols[Math.floor(r() * cols.length)];
      for (let n = 0; n < 34; n++) {
        g.fillStyle = r() < 0.25 ? 'rgba(255,255,255,0.35)' : c;
        g.beginPath();
        g.arc(x + 12 + r() * (a - 24), y + 12 + r() * (b - 30), 5 + r() * 5, 0, 7);
        g.fill();
      }
      g.fillStyle = '#6a4e2c';
      g.fillRect(x + 2, y + b - 16, a - 4, 12);
      g.fillStyle = '#fff8e0';
      g.fillRect(x + a * 0.32, y + b - 34, a * 0.36, 20);
      g.fillStyle = '#c02018';
      g.fillRect(x + a * 0.4, y + b - 28, a * 0.2, 7);
    }
}

/** Road closed: 通行止 (Japan), 封路 (Hong Kong). */
function closed(g: Ctx, city: City, w: number, h: number, font: string): void {
  g.fillStyle = '#f4f4f0';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#c81c1c';
  g.lineWidth = 16;
  g.strokeRect(12, 12, w - 24, h - 24);
  g.fillStyle = '#c81c1c';
  fitText(g, city === 'tokyo' ? '通行止' : '封路', w / 2, h * 0.42, w - 90, 110, font, 900);
  g.fillStyle = '#20242a';
  fitText(g, 'ROAD CLOSED', w / 2, h * 0.8, w - 90, 36, 'sans-serif', 900);
}

/** One shop front: what is seen through its glass, doors and frames. */
function shopFront(g: Ctx, city: City, k: number, w: number, h: number, r: () => number): void {
  const R = (x: number, y: number, a: number, b: number, c: string) => {
    g.fillStyle = c;
    g.fillRect(x, y, a, b);
  };
  const hue = (s: number, l: number) => `hsl(${Math.floor(r() * 360)},${s}%,${l}%)`;
  const room = (top: string, low: string) => {
    const s = g.createLinearGradient(0, 0, 0, h);
    s.addColorStop(0, top);
    s.addColorStop(1, low);
    g.fillStyle = s;
    g.fillRect(0, 0, w, h);
    // Tube lights on the ceiling.
    for (const x of [0.12, 0.42, 0.72]) R(x * w, 12, w * 0.18, 5, '#ffffff');
  };
  const shelves = (x0: number, x1: number, rows: number, y0: number, y1: number, sat = 65) => {
    for (let j = 0; j < rows; j++) {
      const y = y0 + ((y1 - y0) * j) / rows;
      const b = (y1 - y0) / rows - 6;
      for (let x = x0; x < x1 - 6; ) {
        const a = 7 + r() * 15;
        const t = b * (0.55 + r() * 0.4);
        R(x, y + b - t, Math.min(a, x1 - x) - 1.5, t, hue(sat, 38 + r() * 30));
        x += a;
      }
      R(x0, y + b, x1 - x0, 5, '#d8d4c8');
    }
  };
  const frame = (n: number, c: string, sill = 14) => {
    for (let i = 0; i <= n; i++) R((i * w) / n - 4, 0, 8, h, c);
    R(0, 0, w, 8, c);
    R(0, h - sill, w, sill, c);
  };
  const door = (x: number, a: number, c: string, glass: string) => {
    R(x, 26, a, h - 26, c);
    R(x + 8, 34, a - 16, h - 60, glass);
    R(x + a - 18, h * 0.5, 5, 40, '#e0dcd0');
  };
  const figure = (x: number, s = 1, c = '#3a3a48') => {
    g.fillStyle = c;
    g.beginPath();
    g.arc(x, h - 128 * s, 13 * s, 0, 7);
    g.fill();
    g.fillRect(x - 19 * s, h - 113 * s, 38 * s, 113 * s);
  };
  switch (k) {
    case 0: // Groceries, open: crates out front, shelves behind.
      room('#fff6d8', '#c8a870');
      shelves(10, w - 10, 3, 30, 150);
      g.save();
      g.translate(0, h - 92);
      g.scale(w / 512, 92 / 256);
      goods(g, 512, 256, r);
      g.restore();
      break;
    case 1: // A small restaurant: counter, stools, a curtain over the door.
      room('#ffe4a8', '#a86a38');
      R(0, h * 0.62, w, 12, '#6a3a1c');
      R(0, h * 0.62 + 12, w, h, '#8a5028');
      for (let i = 0; i < 6; i++) R(20 + i * 64, h * 0.74, 26, 8, '#c02c20');
      for (const x of [70, 190, 250]) figure(x, 0.95, hue(25, 28));
      for (let i = 0; i < 7; i++) R(14 + i * 54, 30, 30, 42, i % 2 ? '#fff4d8' : '#f0d890');
      for (let i = 0; i < 5; i++) R(w * 0.62 + i * 28, 18, 26, 74, city === 'tokyo' ? '#1c3a7a' : '#a82018');
      frame(2, '#5a3018');
      break;
    case 2: // Electrical goods: television sets, all on.
      room('#f0f8ff', '#8aa0b8');
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 5; i++) {
          const [x, y] = [14 + i * 76, 34 + j * 68];
          R(x, y, 66, 54, '#2a2a2e');
          const s = g.createLinearGradient(x, y, x + 50, y + 44);
          s.addColorStop(0, hue(80, 66));
          s.addColorStop(1, hue(80, 42));
          g.fillStyle = s;
          g.fillRect(x + 5, y + 5, 46, 42);
        }
      frame(3, '#c8ccd0');
      break;
    case 3: // Pharmacy: white, tidy shelves.
      room('#ffffff', '#cfe4dc');
      shelves(10, w * 0.62, 5, 30, h - 20, 45);
      door(w * 0.68, w * 0.28, '#e8f0ec', '#dff4ee');
      frame(3, '#f0f4f2');
      R(w * 0.77, 60, 34, 12, '#18a050');
      R(w * 0.77 + 11, 49, 12, 34, '#18a050');
      break;
    case 4: // Clothes or tailor: figures in the window.
      room('#fff0dc', '#b89a80');
      for (let i = 0; i < 4; i++) figure(52 + i * 66, 1.15, hue(45, 42));
      door(w * 0.72, w * 0.25, '#3a2a24', '#f0dcc0');
      frame(1, '#3a2a24', 34);
      break;
    case 5: // Books and records.
      room('#ffeccc', '#9a7a54');
      shelves(8, w - 110, 6, 26, h - 26, 40);
      door(w - 104, 98, '#4a3420', '#ffe8bc');
      frame(2, '#4a3420');
      break;
    case 6: // A bar: dark glass, a lit door, a round window.
      room('#3a1c38', '#1c0e1c');
      R(0, 0, w, h, '#241420');
      door(w * 0.62, 104, '#6a2030', '#ffb070');
      g.fillStyle = '#ff9a50';
      g.beginPath();
      g.arc(w * 0.28, h * 0.44, 48, 0, 7);
      g.fill();
      R(w * 0.28 - 50, h * 0.44 - 3, 100, 6, '#3a2028');
      R(w * 0.28 - 3, h * 0.44 - 50, 6, 100, '#3a2028');
      R(0, h - 40, w, 40, '#4a2c30');
      break;
    case 7: // Cafe: tables by the glass.
      room('#ffe8b8', '#b88050');
      for (let i = 0; i < 3; i++) {
        R(34 + i * 120, h * 0.66, 66, 7, '#5a3418');
        R(62 + i * 120, h * 0.66, 8, 70, '#5a3418');
        figure(28 + i * 120, 0.85, hue(35, 34));
      }
      for (let i = 0; i < 4; i++) {
        g.fillStyle = '#fff6d0';
        g.beginPath();
        g.arc(50 + i * 100, 46, 15, 0, 7);
        g.fill();
      }
      frame(4, city === 'tokyo' ? '#2c4a3a' : '#7a2a1c', 40);
      break;
    case 8: // Shut: a roller door with a few notices on it.
      R(0, 0, w, h, '#84888a');
      for (let y = 0; y < h; y += 11) {
        R(0, y, w, 4, '#a2a6a8');
        R(0, y + 8, w, 3, '#5e6264');
      }
      R(0, h - 14, w, 14, '#54585a');
      R(w * 0.44, h * 0.42, 46, 58, '#e8e4d0');
      R(w * 0.45 + 4, h * 0.46, 30, 5, '#40444a');
      R(w * 0.45 + 4, h * 0.51, 24, 5, '#40444a');
      break;
    default: // An entrance hall: tall glass doors, a desk, letter boxes.
      room('#fff8e4', '#a8a498');
      R(16, 60, 90, 86, '#7a7e84');
      for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) R(20 + i * 21, 64 + j * 16, 18, 13, '#c0c4c8');
      R(w * 0.64, h * 0.6, 110, 100, '#6a4a30');
      door(w * 0.32, 66, '#a8acb0', '#fff6dc');
      door(w * 0.32 + 66, 66, '#a8acb0', '#fff6dc');
      frame(2, '#a8acb0');
  }
}
