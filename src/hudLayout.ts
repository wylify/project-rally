// Puts the touch CAM, reset and pause buttons along the bottom when they fit,
// and keeps the two movable pieces of the HUD, the co-driver call and the minimap,
// off everything else. The stylesheet puts them where Settings says; on screens
// where that spot is taken (a small phone, a large map, big pace notes, the
// touch pedals, system bars) they move to the nearest free one.
//
// This runs only when the layout changes (screen, insets, settings, controls
// shown or hidden), never per frame.

import { settings } from './settings';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const GAP = 6;
const FITS = [1, 0.85, 0.7, 0.55];

const hits = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * The spot nearest to `want` where a box of its size lies inside `area` and
 * touches nothing in `taken`; null when there is none. Spots over `keepClear`
 * (the car and the road ahead) are used only when little else is free.
 */
export function freeSpot(want: Box, area: Box, taken: Box[], keepClear: Box): Box | null {
  const w = want.right - want.left;
  const h = want.bottom - want.top;
  const at = (left: number, top: number): Box => ({ left, top, right: left + w, bottom: top + h });
  const fits = (b: Box): boolean =>
    b.left >= area.left - 0.5 && b.right <= area.right + 0.5 && b.top >= area.top - 0.5 && b.bottom <= area.bottom + 0.5 && !taken.some((t) => hits(b, t));
  if (fits(want)) return want;
  // A free spot nearest to the wanted one always rests against an edge of
  // something (or keeps one of the wanted coordinates), so only those are tried.
  const xs = [want.left, area.left, (area.left + area.right - w) / 2, area.right - w];
  const ys = [want.top, area.top, area.bottom - h];
  for (const t of taken) {
    xs.push(t.right + GAP, t.left - GAP - w);
    ys.push(t.bottom + GAP, t.top - GAP - h);
  }
  let best: Box | null = null;
  let bestCost = Infinity;
  for (const x of xs)
    for (const y of ys) {
      // Moving up or down keeps a piece closer to what the player chose.
      let cost = Math.abs(x - want.left) * 1.5 + Math.abs(y - want.top);
      if (cost >= bestCost) continue;
      const b = at(x, y);
      if (!fits(b)) continue;
      if (hits(b, keepClear)) cost += 250;
      if (cost < bestCost) {
        best = b;
        bestCost = cost;
      }
    }
  return best;
}

/** Everything that stays where the stylesheet puts it. */
const FIXED = ['#hud .tl', '#hud .tr', '#hud .br', '#damage', '#touch .t-small', '#touch .t-btn'];
/** A long co-driver call: room is kept for it, so nothing jumps as calls change. */
const LONG_CALL = '<span class="arrow">◀</span><span>RIGHT 4 TIGHTENS 2 LONG</span><span class="dist">150m</span>';

export class HudLayout {
  private queued = false;
  private readonly hud = document.getElementById('hud')!;
  private readonly noteBox = document.getElementById('noteBox')!;
  private readonly note = document.getElementById('note')!;
  private readonly map = document.getElementById('minimap')!;

  constructor() {
    // Covers rotation, window and inset changes, and pieces appearing or growing.
    const seen = new ResizeObserver(() => this.schedule());
    for (const q of ['#hud', '#hud .tl', '#hud .tr', '#hud .br', '#damage', '#touch .t-top', '#touch .t-pedals', '#touch .t-steer-btns']) {
      const el = document.querySelector(q);
      if (el) seen.observe(el);
    }
  }

  /** Lay out again before the next frame (after a settings change). */
  schedule(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.run();
    });
  }

  run(): void {
    const hud = this.hud.getBoundingClientRect();
    if (!hud.width) return; // not on screen: laid out when it shows
    // Touch controls not up yet (or behind a menu): wait until they are.
    if (document.body.classList.contains('touch') && document.getElementById('touch')?.classList.contains('hidden')) return;
    this.noteBox.style.translate = '';
    this.note.style.scale = '';
    this.map.style.translate = '';
    this.map.style.removeProperty('--mm-fit');
    this.placeButtons();

    const area: Box = { left: hud.left + 2, top: hud.top + 2, right: hud.right - 2, bottom: hud.bottom - 2 };
    const keepClear: Box = {
      left: hud.left + hud.width * 0.36,
      right: hud.left + hud.width * 0.64,
      top: hud.top + hud.height * 0.5,
      bottom: hud.top + hud.height * 0.75,
    };
    const taken: Box[] = [];
    for (const el of document.querySelectorAll(FIXED.join(','))) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) taken.push(r);
    }

    // The co-driver call first: it matters more than the map. Both move, and
    // shrink if even that is not enough. On a trail the navigation arrow is
    // there instead.
    const arrowBox = document.getElementById('arrowBox');
    const arrow = arrowBox?.firstElementChild as HTMLElement | undefined;
    if (arrowBox) arrowBox.style.translate = '';
    if (arrow) arrow.style.scale = '';
    if (arrowBox && arrow && arrow.getBoundingClientRect().width) {
      taken.push(this.place(arrowBox, arrow, (fit) => (arrow.style.scale = fit < 1 ? String(fit) : ''), area, taken, keepClear));
    } else {
      const shown = this.note.innerHTML;
      this.note.innerHTML = LONG_CALL;
      taken.push(this.place(this.noteBox, this.note, (fit) => (this.note.style.scale = fit < 1 ? String(fit) : ''), area, taken, keepClear));
      this.note.innerHTML = shown;
    }
    this.place(this.map, this.map, (fit) => (fit < 1 ? this.map.style.setProperty('--mm-fit', String(fit)) : this.map.style.removeProperty('--mm-fit')), area, taken, keepClear);
  }

  /** CAM, reset and pause go to the bottom, out of the view, unless the driving controls leave no room. */
  private placeButtons(): void {
    const row = document.querySelector<HTMLElement>('#touch .t-top');
    if (!row) return;
    row.classList.toggle('low', settings.touchButtons === 'bottom');
    const r = row.getBoundingClientRect();
    const crowded = [...document.querySelectorAll('#touch .t-btn')].some((el) => {
      const b = el.getBoundingClientRect();
      // Room to spare on both sides, so a thumb on the pedals does not catch them.
      return b.width > 0 && hits({ left: r.left - 16, right: r.right + 16, top: r.top, bottom: r.bottom }, b);
    });
    if (crowded) row.classList.remove('low');
  }

  /** Moves `mover` so that `piece` is clear of everything; returns where the piece ends up. */
  private place(mover: HTMLElement, piece: HTMLElement, resize: (fit: number) => void, area: Box, taken: Box[], keepClear: Box): Box {
    for (const fit of FITS) {
      resize(fit);
      const from = piece.getBoundingClientRect();
      const to = freeSpot(from, area, taken, keepClear);
      if (!to) continue;
      this.move(mover, from, to);
      return to;
    }
    // Nowhere is free: leave it where the player put it, at full size.
    resize(1);
    return piece.getBoundingClientRect();
  }

  private move(el: HTMLElement, from: Box, to: Box): void {
    const x = Math.round(to.left - from.left);
    const y = Math.round(to.top - from.top);
    if (x || y) el.style.translate = `${x}px ${y}px`;
  }
}
