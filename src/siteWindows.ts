// What makes the windows of one works building differ from the next: how they are grouped (single, twin, high and
// low, slots, every other bay), the colour of their panes, and what has become of single ones over the years
// (boarded up, bricked in, a sheet over them). The painted tiles stay the same few; nothing here costs a texture.

import { stream } from './noise';
import { ST } from './siteTiles';
import type { SitePlan, WallPlan, WinCell } from './siteKitPlan';

type Way = 'whole' | 'twin' | 'split' | 'low' | 'slots' | 'skip' | 'quad' | 'steel';
const choose = <T>(l: readonly [T, number][], q: number): T => {
  let k = q * l.reduce((s, e) => s + e[1], 0);
  for (const [v, w] of l) if ((k -= w) < 0) return v;
  return l[l.length - 1][0];
};
/** Panes: clear, then greenish, bluish, amber and whitewashed. */
const PANES: readonly [number, number][] = [[0xffffff, 5], [0xc4e2d0, 2], [0xc2d8f4, 2], [0xf4dcae, 1.6], [0xe4e8dc, 1]];

/** One steel-framed window: about 0.8 m to a pane, whatever its size. */
const framed = (c: WinCell, u0: number, u1: number, y0: number, y1: number, recess = c.recess): WinCell => ({ ...c, u0, u1, y0, y1, tile: ST.WORKS, recess, nu: Math.max(1, Math.round((u1 - u0) / 0.8)) / 5, nv: Math.max(2, Math.round((y1 - y0) / 0.8)) / 5 });

/** Regroups the windows of a wall. Every new one lies within an old one, so doors, floors and gables stay clear. */
export function varyWindows(p: SitePlan, w: WallPlan): void {
  const { b, style } = p;
  if (!w.cells.length || style.lights === 'high') {
    const pane = choose(PANES, stream(b.seed, 0x57a1)());
    for (const c of w.cells) if (c.tile === ST.WORKS) c.hex = pane;
    return;
  }
  const own = stream(b.seed, 0x57a1);
  const pane = choose(PANES, own());
  const painted = w.cells.some((c) => c.tile === ST.ARCH || c.tile === ST.SEGM);
  const ways: readonly [Way, number][] = painted
    ? [['whole', 4], ['quad', b.type === 'mill' ? 0 : 2], ['skip', 1.4], ['steel', 2.4]]
    : [['whole', 2.4], ['twin', 2.4], ['split', style.tall ? 0 : 2], ['low', style.tall ? 0 : 1.6], ['slots', style.narrow ? 0 : 1.6], ['skip', 1]];
  const front = choose(ways, own());
  const modern = choose([['strip', 2], ['panes', 2], ['upright', 2], ['squares', 1.2]] as ['strip' | 'panes' | 'upright' | 'squares', number][], own());
  const other = own() < 0.45 ? choose(ways, own()) : front;
  // (Its ends may be made otherwise than its long sides.)
  const way = w.side % 2 ? other : front;
  const r = stream(b.seed * 7 + w.side, 0x57a2);
  const out: WinCell[] = [];
  const odd = r() < 0.5 ? 1 : 0;
  for (const c of w.cells) {
    const [W, H] = [c.u1 - c.u0, c.y1 - c.y0];
    if (c.tile === ST.RIBBON) {
      // A plain new hall: its long strip, or whole panes, upright slots, single squares.
      const glass = (u0: number, u1: number, y0: number, y1: number, nu: number): WinCell => ({ ...c, tile: ST.CURTAIN, hex: pane, u0, u1, y0, y1, nu, nv: 0.5, recess: 0.12 });
      if (modern === 'strip' || H < 1.6) out.push(c);
      else if (modern === 'panes') out.push(glass(c.u0 + 0.25, c.u1 - 0.25, c.y0 + 0.2, c.y1 - 0.3, 1));
      else if (modern === 'upright') for (const k of [0.2, 0.5, 0.8]) out.push(glass(c.u0 + W * k - 0.45, c.u0 + W * k + 0.45, c.y0 + 0.1, c.y1 - 0.2, 0.25));
      else out.push(glass(c.u0 + W * 0.5 - H * 0.3, c.u0 + W * 0.5 + H * 0.3, c.y0 + H * 0.2, c.y1 - H * 0.2, 0.5));
      continue;
    }
    const m = (c.u0 + c.u1) / 2;
    const bay = w.bays.findIndex((u) => u > m);
    const works = c.tile === ST.WORKS;
    const base: WinCell = works ? { ...c, hex: pane } : c;
    if (way === 'skip' && bay % 2 === odd) {
      // Every other bay walled up long ago.
      if (r() < 0.5) out.push({ ...base, fill: style.look === 'steel' ? ST.SHEET : style.wallTile, recess: 0.1 });
      continue;
    }
    if (way === 'twin' && W > 2.6) out.push(framed(base, c.u0, m - 0.28, c.y0, c.y1), framed(base, m + 0.28, c.u1, c.y0, c.y1));
    else if (way === 'split' && H > 2.8) out.push(framed(base, c.u0, c.u1, c.y0, c.y0 + H * 0.5 - 0.2), framed(base, c.u0, c.u1, c.y0 + H * 0.5 + 0.35, c.y1));
    else if (way === 'low' && H > 2.2) out.push(framed(base, c.u0, c.u1, c.y1 - Math.max(1.3, H * 0.45), c.y1));
    else if (way === 'slots' && W > 3) for (const k of [0.16, 0.5, 0.84]) out.push(framed(base, c.u0 + W * k - 0.5, c.u0 + W * k + 0.5, c.y0, c.y1, 0.28));
    else if (way === 'quad' && !works && H > 3 && W > 2.6) {
      // Four small ones for a big one, each in the shape it was painted in.
      const [a, e] = [W * 0.47, H * 0.47];
      for (const u of [c.u0, c.u1 - a]) for (const y of [c.y0, c.y1 - e]) out.push({ ...base, u0: u, u1: u + a, y0: y, y1: y + e });
    } else if (way === 'steel' && !works) out.push({ ...framed(base, c.u0 + W * 0.16, c.u1 - W * 0.16, c.y0 + H * 0.12, c.y1 - H * 0.08, 0.16), hex: pane });
    else out.push(base);
  }
  // What became of single ones.
  const worn = (1 - b.care) * 0.2 + 0.02;
  for (const c of out) {
    if (c.fill !== undefined || c.tile === ST.RIBBON || c.tile === ST.CURTAIN) continue;
    const q = r();
    if (q < worn * 0.6) c.fill = ST.WOOD;
    else if (q < worn * 0.85) c.fill = ST.SHEET;
    else if (q < worn && style.look !== 'steel') c.fill = ST.BRICK;
    if (c.fill !== undefined) {
      // (A painted window has its wall round it: the boards lie on the window alone.)
      if (c.tile !== ST.WORKS) {
        const [W, H] = [c.u1 - c.u0, c.y1 - c.y0];
        [c.u0, c.u1, c.y0, c.y1] = [c.u0 + W * 0.26, c.u1 - W * 0.26, c.y0 + H * 0.2, c.y1 - H * 0.16];
      }
      c.recess = 0.08;
    }
  }
  w.cells = out;
}

/** The colour of what a window is filled with. */
export function fillHex(c: WinCell, wall: number): number {
  const k = Math.abs(Math.round(c.u0 * 13 + c.y0 * 7)) % 3;
  if (c.fill === ST.WOOD) return [0x9a7c58, 0x7f6a50, 0xa88a60][k];
  if (c.fill === ST.SHEET) return [0x8a9296, 0x9a6a50, 0x74808a][k];
  if (c.fill === ST.BRICK) return [0xa8664a, 0x8a5a48, 0x9a6a54][k];
  const dim = (s: number) => Math.round(((wall >> s) & 255) * 0.84) << s;
  return dim(16) | dim(8) | dim(0);
}
