// Generated works (docs/industry-rework-plan.md): from a seed, a kind and a
// length to a whole works: which spaces, in what order, where; then closed
// off, filled up and written out as a site (sites.ts). Data only.
//
//   chain()   spaces one after the other (worksSpaces.ts), taken back where stuck
//   close()   fences, fillers, markers, ways past the markers (worksClose.ts)
//   write()   a SitePlan in the works' own frame, heights over each pad's ground
//   settle    once it lies on some land: worksGround.ts

import { stream } from './noise';
import { close } from './worksClose';
import type { Closed } from './worksClose';
import { kindFor } from './worksInland';
import { LONG, partsFor, suits } from './worksParts';
import { Lay, odds, overlap, pick } from './worksLay';
import type { Call, Pad, WorksKind } from './worksLay';
import { layPit, styleFor, wayWith } from './worksPitLay';
import type { LaidPit } from './worksPitLay';
import { sampleWay, tightest } from './worksRoute';
import type { Way } from './worksRoute';
import { SPACES, fill } from './worksSpaces';
import type { SiteRect } from './sites';
import type { SiteKind } from './siteTypes';
import { planHarbor } from './worksHarborPlan';
import type { HarborPlace } from './worksHarborWater';

/** Road outside the gates that still belongs to the works (m). */
export const LEAD = 22;
/** Ground kept free before the way in and beyond the way out (m). */
const FREE = 84;

/** What a works is to be like. */
export interface WorksBrief {
  kind: SiteKind;
  seed: number;
  /** Metres of way, about. */
  len: number;
  /** Turned over, left to right. */
  mirror?: boolean;
  /** The spaces of the other works on the same stage: it shall have others. */
  others?: readonly (readonly string[])[];
  /** On hilly ground: many terraces, streets climbing from one to the next. */
  hills?: boolean;
  /** At the water: metres from the way in to the shore (worksHarbor.ts). */
  shore?: number;
  /** With the inland landscape's own spaces (worksInland.ts). */
  inland?: boolean;
}

/** How much of two works is the same spaces, 0 to 1. */
export function sharedSpaces(a: readonly string[], b: readonly string[]): number {
  const left = [...b];
  let n = 0;
  for (const x of a) {
    const i = left.indexOf(x);
    if (i >= 0) (left.splice(i, 1), n++);
  }
  return n / Math.max(1, a.length, b.length);
}

/** The spaces a layout is made of, in order. */
export const spacesOf = (L: { used: readonly string[] }): string[] => L.used.filter((u) => u !== 'gate' && u[0] !== '~');

/** How a works uses height: `flat`, one floor `up`, things `under` the ground, `high` up. */
export type Levels = 'flat' | 'up' | 'under' | 'high';

export interface Layout {
  L: Lay;
  way: Way;
  levels: Levels;
  score: number;
  /** A quarry's pit. */
  pit?: LaidPit;
  /** The water of a works by the sea. */
  harbor?: HarborPlace;
}

export interface Works extends Layout {
  brief: WorksBrief;
  k: WorksKind;
  /** Its own ground and buildings, before anything is built against them. */
  core: SiteRect[];
  /** Closed off and filled up; done when first asked for. */
  readonly closed: Closed;
}

/** Odds for how many floors a kind of works uses. */
const LEVELS: Partial<Record<SiteKind, [Levels, number][]>> = {
  steelworks: [['flat', 2], ['up', 5], ['under', 2.4]],
  brickworks: [['flat', 2], ['up', 3], ['under', 3], ['high', 1.4]],
  scrapyard: [['flat', 4], ['up', 1.4], ['under', 1]],
  warehouse: [['flat', 2.4], ['up', 3], ['high', 3], ['under', 1]],
  quarry: [['under', 1]],
};

/** No corner of the way is tighter (m). */
const TIGHT = 7.4;

/** How one comes into a works: the first thing seen of it, so there are five. Returns how deep it is (m). */
function wayIn(L: Lay, k: WorksKind): number {
  const r = L.r;
  const kind = odds(k.yard, r());
  const how = odds([['yard', 2], ['house', k.kind === 'scrapyard' || k.digs ? 0.8 : 2.6], ['park', k.digs ? 0.6 : 1.8], ['towers', 1.6], ['chicane', 1.6]] as ['yard' | 'house' | 'park' | 'towers' | 'chicane', number][], r());
  L.gates = how;
  if (how === 'house') {
    // Through the gatehouse.
    const [v, d, W] = [5 + r() * 5, 7 + r() * 5, 22 + r() * 20];
    const a = W * (0.3 + r() * 0.4);
    const deep = v + d + 8 + r() * 6;
    L.claim(-a, 0, W - a, deep, -0.6, 16);
    L.pad(-8, 0, 8, v, kind);
    L.to(0, 1, 14, { hw: 4.2 });
    L.hall(-a, v, W - a, v + d, 8.5 + r() * 4, { storeys: 2, roof: r() < 0.5 ? 'gable' : 'flat', plain: true }, kind);
    L.to(0, v - 1, 14, { hw: 3.5 }).to(0, v + d + 1, 14);
    L.pad(-8, v + d, 8, deep, kind);
    L.to(0, deep - 1, 14, { hw: 4 });
    L.exit(0, deep);
    return deep;
  }
  if (how === 'park') {
    // Across the car park before it, between what is parked there.
    const [deep, half] = [28 + r() * 16, 17 + r() * 5];
    L.claim(-half, 0, half, deep);
    L.pad(-half, 0, half, deep, k.digs ? kind : 'tarmac');
    for (const s of [-1, 1]) fill(L, s * 6.6, 4, s * (half - 0.8), deep - 3, r() < 0.6 ? 'cars' : 'trucks');
    L.to(0, 1, 14, { hw: 4.6 }).to(0, deep - 1);
    L.exit(0, deep);
    return deep;
  }
  if (how === 'towers') {
    // Between two big things of the works' own.
    const [deep, half] = [20 + r() * 6, 17];
    L.claim(-half, 0, half, deep, -0.6, 40);
    L.pad(-half, 0, half, deep, kind);
    const what = k.digs ? 'heap' : pick(k.posts ?? ['tank', 'chimney', 'house', 'tank'], r());
    for (const s of [-1, 1]) fill(L, s * 6, 3, s * (half - 0.6), deep - 3, what);
    L.to(0, 1, 14, { hw: 4.2 }).to(0, deep - 1);
    L.exit(0, deep);
    return deep;
  }
  if (how === 'chicane') {
    // Round barriers set across it.
    const deep = 38 + r() * 8;
    L.claim(-9.5, 0, 9.5, deep);
    L.pad(-9.5, 0, 9.5, deep, kind);
    const s = r() < 0.5 ? 1 : -1;
    L.to(0, 1, 14, { hw: 3.8 }).to(s * 3.6, deep * 0.33, 24).to(-s * 3.6, deep * 0.66, 24).to(0, deep - 5, 24);
    L.line(pick(k.hard, r()), [[-s * 1.6, deep * 0.3], [-s * 9, deep * 0.3]]);
    L.line(pick(k.hard, r()), [[s * 1.6, deep * 0.66], [s * 9, deep * 0.66]]);
    L.exit(0, deep);
    return deep;
  }
  const [deep, half] = [12 + r() * 8, 7 + r() * 5];
  L.claim(-half, 0, half, deep);
  L.pad(-half, 0, half, deep, kind);
  L.to(0, 1, 14, { hw: 4.2 }).to(0, deep - 1);
  L.exit(0, deep);
  return deep;
}

/** The road in, and the way through the gate. Returns the way so far (m). */
function begin(L: Lay, k: WorksKind): number {
  L.used.push('gate');
  L.pts.push({ x: 0, z: 0, up: 0, hw: 4.2, r: 14, space: 0, p: 0 });
  // The road in: nothing is built there.
  L.claims.push({ x: 0, z: LEAD - FREE / 2, rot: 0, hw: 11, hd: FREE / 2, y0: -30, y1: 40, terrace: -1, space: 0 });
  L.cur.z = LEAD;
  return LEAD + wayIn(L, k);
}

/** Is there room for the gate and the road out, in a direction that leads on? */
function freeOut(L: Lay): boolean {
  const h = Math.atan2(Math.sin(L.cur.h), Math.cos(L.cur.h));
  if (L.cur.up > 0.1 || Math.abs(h) > 1.7) return false;
  const o = { ...L.at(0, 8 + FREE / 2), rot: L.cur.h, hw: 11, hd: FREE / 2 + 8 };
  return !L.claims.some((c) => c.space !== L.space && overlap(o, c));
}

/** The yard at the way out, its gate and the road on. False: no room. */
function wayOut(L: Lay, k: WorksKind): boolean {
  const { r } = L;
  L.used.push('gate');
  const [d, w] = [11 + r() * 5, 7 + r() * 4];
  if (!L.claim(-w, 0, w, d)) return false;
  L.pad(-w, 0, w, d, odds(k.yard, r()));
  L.to(0, 2, 14, { hw: 4.2 });
  L.exit(0, d);
  L.claims.push({ ...L.at(0, FREE / 2), rot: L.cur.h, hw: 11, hd: FREE / 2, y0: -30, y1: 40, terrace: -1, space: L.space });
  L.to(0, LEAD, 14, { hw: 4.2 });
  return true;
}

/** One try at a quarry: a space or none, the pit, a space or none. */
function quarry(k: WorksKind, seed: number, len: number, mirror: 1 | -1, q: number): Layout | null {
  const r = stream(seed, 0x3a4b);
  const L = new Lay(r, k);
  let done = begin(L, k);
  /** One of the kind's own spaces, if one fits. */
  const extra = (only?: string) => {
    const list = Object.entries(k.spaces);
    for (let t = 0; t < 6; t++) {
      const name = only ?? odds(list, r());
      const undo = L.mark_();
      const cur = { ...L.cur };
      L.s = (r() < 0.5 ? mirror : -mirror) as 1 | -1;
      L.used.push(name);
      const before = L.pts.length;
      if (SPACES[name].put(L) && roomAhead(L) && Math.abs(L.cur.h) < 1.75 && tightest(L.pts.slice(Math.max(0, before - 4))) > TIGHT) {
        done += SPACES[name].len;
        return;
      }
      undo();
      L.cur = cur;
    }
  };
  const haul = k.haul && len > 820;
  if (haul) extra('haulRoad');
  else if (len > 760 && r() < 0.6) extra();
  const late = len > 960 && r() < 0.5;
  const pitLen = Math.max(380, len - done - 40 - (late ? 70 : 0));
  const style = styleFor(pitLen, q);
  // (Up one hillside there is only so much way.)
  const pit = layPit(L, Math.floor(r() * 2 ** 30), style === 'hillside' ? Math.min(pitLen, 620 + r() * 330) : pitLen, r, style);
  if (!pit) return null;
  if (late) extra(haul && !L.used.includes('haulRoad') ? 'haulRoad' : undefined);
  if (!freeOut(L) || !wayOut(L, k)) return null;
  const way = wayWith(L, pit);
  const { moves } = pit.plan;
  // Varied, near the length asked for; up and down more than round and round.
  let score = new Set(moves).size * 0.45 + (moves.includes('jump') ? 0.8 : 0) + (moves.includes('benchRoad') ? 1.4 : 0) - (Math.abs(way.xs.length - len) / len) * 5;
  score -= Math.abs(Math.atan2(Math.sin(L.cur.h), Math.cos(L.cur.h))) * 0.3 + (way.zs[way.zs.length - 1] < 0 ? 1.5 : 0);
  return { L, way, levels: 'under', score, pit };
}

/** What leads to another terrace. */
const CLIMBS = new Set(['grade', 'terraces']);

/** One try: spaces put down until the way is long enough and leads out. Null: stuck. */
function chain(k: WorksKind, seed: number, len: number, whole: Levels, mirror: 1 | -1, known: ReadonlySet<string>, hills = false, inland = false): Layout | null {
  const r = stream(seed, 0x3a4b);
  const L = new Lay(r, k);
  let done = begin(L, k);

  // A long one is made of quarters (null: a short one).
  const parts = partsFor(k, len, done, stream(seed, 0x9a27), inland, (q) => kindFor(q, inland));
  let part = 0;
  /** Where in `L.used` the quarter begins. */
  let since0 = 1;
  if (parts) L.k = parts[0].k;

  // The ground it is to fill: about as wide as deep, so that the way folds up and comes by itself again.
  const span = Math.sqrt(len * 52) * (0.9 + r() * 0.35);
  const wide = span * (0.75 + r() * 0.6);
  const aside = (r() - 0.5) * wide * 0.8 * mirror;
  const deepest = (span * span) / wide + LEAD + 20;
  /** How far the way leads out of that ground (m). */
  const strays = (): number => {
    const q = L.at(0, 34);
    return Math.max(0, Math.abs(q.x - aside) - wide / 2) + Math.max(0, q.z - deepest) + Math.max(0, LEAD + 8 - q.z);
  };

  type Mark = { undo: () => void; len: number; name: string; part: number; since: number };
  const stack: Mark[] = [];
  let fails = 0;
  const count = (n: string) => L.used.reduce((s, u) => s + (u === n ? 1 : 0), 0);
  const total = (from: number) => {
    let s = 0;
    for (let i = Math.max(1, from); i < L.pts.length; i++) s += Math.hypot(L.pts[i].x - L.pts[i - 1].x, L.pts[i].z - L.pts[i - 1].z);
    return s;
  };
  const weigh = (name: string, w: number): number => {
    const q = SPACES[name];
    const up = L.cur.up > 1;
    if ((q.from === 'up') !== up) return 0;
    const last = L.used[L.used.length - 1];
    const n = count(name);
    if (name === last) return 0;
    w /= (1 + n * 5) * (L.used.slice(-4).includes(name) ? 4 : 1) * (known.has(name) ? 3.5 : 1);
    const now = parts?.[part];
    // (Up and down again within its quarter.)
    const left = now ? Math.min(len, now.to) - done : len - done;
    const here = now ? L.used.slice(since0) : L.used;
    if (now && !up) w *= suits(now.mood, q);
    // One flat-out stretch to a large works, two to a huge one.
    if (q.fast) {
      const had = L.used.filter((u) => SPACES[u]?.fast).length;
      if (now) {
        // (One to a quarter, never two in a row.)
        if (here.some((u) => SPACES[u]?.fast) || L.used.slice(-3).some((u) => SPACES[u]?.fast) || q.len > len - done + 70) return 0;
        return w * (had ? 1.2 : 4 + (done / len) * 6);
      }
      if (len < (k.marks ? 520 : 660) || had >= (len > 1500 ? 2 : 1) || (had && left > len * 0.45)) return 0;
      w *= had ? 2 : (4 + (done / len) * 6) * (hills ? 5 : 1);
    }
    // Nothing that takes far more way than is left.
    if (q.len > (now ? len - done : left) + 70 && !up) return 0;
    // Under a roof and in the open by turns, about as much as the kind wants.
    const inside = L.used.filter((u) => SPACES[u]?.indoors).reduce((s, u) => s + SPACES[u].len, 0);
    const share = inside / Math.max(60, done);
    if (q.indoors) w *= share < L.k.indoors ? 1.7 : share > L.k.indoors + 0.2 ? 0.25 : 0.8;
    // Up and down the hill: a climb after every space or two.
    if (hills && !up) {
      let since = 0;
      for (let q = L.used.length - 1; q > 0 && !CLIMBS.has(L.used[q]); q--) since += SPACES[L.used[q]]?.len ?? 30;
      if (CLIMBS.has(name)) return since < 40 || left < 60 ? 0 : (since > 80 ? 70 : 14) / (1 + (L.used.slice(-5).includes(name) ? 1 : 0));
    } else if (name === 'terraces') return 0;
    // Quick after slow.
    const pace = SPACES[last]?.pace ?? 0.5;
    w *= 0.5 + Math.abs(q.pace - pace);
    // Levels as the brief has it.
    const did = (l: string) => here.some((u) => SPACES[u]?.levels === l);
    const levels = now ? (now.mood !== 'levels' ? 'flat' : (['up', 'high', 'under', 'up'] as const)[(seed + part) & 3]) : whole;
    if (up) {
      if (q.levels === 'down') {
        // (Off the edge rather than down a ramp, where there is room to land.)
        if (name === 'jumpDown' || name === 'gapBridge' || name === 'hallDrop') w *= 5;
        const m = stack.filter((s) => SPACES[s.name].from === 'up').length;
        w *= left < 60 ? 8 : left < 130 ? 3 : m > 3 ? 3 : m > 0 ? 1 : 0.5;
      } else if (q.levels === 'up') w *= levels === 'high' && left > 200 ? 3 : 0;
      else if (left < 40) w *= 0.1;
    } else {
      if (q.levels === 'up') w *= levels === 'flat' || levels === 'under' ? 0 : did('up') ? (len > 1100 ? 0.5 : 0) : left < (now ? 150 : 190) ? 0 : 5;
      if (name === 'parking' || name === 'spiralUp') w *= levels === 'high' ? 4 : 0.5;
      if (q.levels === 'under') w *= levels === 'under' ? (did('under') ? 0.6 : 5) : levels === 'flat' ? 0 : 0.35;
      if (q.levels === 'over') w *= levels === 'flat' ? 0.4 : 0.8;
    }
    return w;
  };
  for (let step = 0; step < 400; step++) {
    if (done >= len * (parts ? 0.93 : 0.86) && freeOut(L)) {
      const undo = L.mark_();
      if (wayOut(L, k)) {
        const way = sampleWay(L.pts);
        L.k = k;
        return { L, way, levels: whole, score: rate(L, way, k, len, whole) + (hills ? Math.min(1, L.used.filter((u) => CLIMBS.has(u)).length / Math.max(1, Math.round(len / 190))) * (len < 480 ? 2 : 5) : 0) };
      }
      undo();
    }
    // On to the next quarter, on the ground only: up there the ways down are its own.
    while (parts && L.cur.up <= 1 && done >= parts[part].to) {
      part++;
      since0 = L.used.length;
      L.k = parts[part].k;
    }
    const from = L.k.spaces;
    const list = Object.entries(hills ? { ...from, terraces: 2, grade: 1.4 } : from).map(([n, w]) => [n, weigh(n, w)] as [string, number]).filter(([, w]) => w > 0);
    let put = false;
    if (done < len * 1.25)
      for (let t = 0; t < 7 && list.length; t++) {
        const name = odds(list, r());
        list.splice(list.findIndex(([n]) => n === name), 1);
        const undo = L.mark_();
        const before = L.pts.length;
        const cur = { ...L.cur };
        const s0 = (r() < 0.5 ? 1 : -1) as 1 | -1;
        const was = strays();
        for (const s of [s0, -s0 as 1 | -1]) {
          L.s = (s * mirror) as 1 | -1;
          L.used.push(name);
          if (SPACES[name].put(L) && roomAhead(L) && tightest(L.pts.slice(Math.max(0, before - 4))) > TIGHT && (len - done < 90 || strays() <= was * 0.8 + 4 || (SPACES[name].fast && strays() < was + 70) || r() < 0.06)) {
            put = true;
            break;
          }
          undo();
          L.cur = { ...cur };
        }
        if (!put) continue;
        const m = total(before);
        stack.push({ undo, len: m, name, part, since: since0 });
        done += m;
        break;
      }
    if (put) continue;
    // Stuck: some of it is taken back.
    if (++fails > 26 || !stack.length) return null;
    for (let q = 1 + Math.floor(r() * Math.min(4, 1 + fails / 5)); q > 0 && stack.length; q--) {
      const e = stack.pop()!;
      e.undo();
      done -= e.len;
      if (parts) [part, since0, L.k] = [e.part, e.since, parts[e.part].k];
    }
  }
  return null;
}

/** Is there some ground left where the way comes out? */
function roomAhead(L: Lay): boolean {
  const o = { ...L.at(0, 15), rot: L.cur.h, hw: 5, hd: 13 };
  const [y0, y1] = L.cur.up > 1 ? [L.cur.up - 0.7, L.cur.up + 4.6] : [-0.5, 4.6];
  return !L.claims.some((c) => c.space !== L.space && y0 < c.y1 && y1 > c.y0 && overlap(o, c));
}

/** How good a layout is: varied, never dull for long, near the length asked for, not strung out. */
function rate(L: Lay, way: Way, k: WorksKind, len: number, levels: Levels): number {
  const names = L.used.slice(1, -1);
  const kinds = new Set(names).size;
  let score = (kinds / names.length) * 3;
  // Several things to a small works, and something to jump off.
  score += Math.min(names.length, 6) * 0.5 + (L.jumps.length ? 0.9 : 0);
  score -= Math.abs(way.xs.length - len) / len * 4;
  const inside = L.floors.filter((f) => f.inside >= 0).length ? names.filter((n) => SPACES[n].indoors).reduce((s, n) => s + SPACES[n].len, 0) / way.xs.length : 0;
  score -= Math.abs(inside - k.indoors) * 2.5;
  // Corners enough: a street straight up the hill is soon seen.
  let bends = 0;
  for (let i = 6; i < way.heads.length; i += 6) bends += Math.abs(Math.atan2(Math.sin(way.heads[i] - way.heads[i - 6]), Math.cos(way.heads[i] - way.heads[i - 6])));
  score -= Math.max(0, (len < 480 ? 5.2 : 4.4) - bends) * 2.2;
  // Always a building to drive through.
  if (!L.used.some((u) => SPACES[u]?.indoors)) score -= 9;
  // Straight on for long.
  let run = 0;
  let last = 0;
  for (const t of way.turns) {
    run = Math.max(run, t.from - last);
    last = t.from + t.len;
  }
  // (But for the stretch that is meant to be.)
  const fast = names.some((n) => SPACES[n].fast);
  score -= Math.max(0, Math.max(run, way.xs.length - last) - (fast ? 270 : 70)) * 0.03;
  if (len > 760) score += fast ? 3.2 : 0;
  if (levels !== 'flat' && !names.some((n) => SPACES[n].levels)) score -= 1.5;
  // Folded up rather than one long line; its way out not back where it came in.
  const n = way.xs.length - 1;
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  way.xs.forEach((x, i) => ([x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, way.zs[i]), Math.max(z1, way.zs[i])]));
  score -= Math.max(0, Math.max(x1 - x0, z1 - z0) / Math.sqrt(way.xs.length * 60) - 1) * 2.5;
  score -= way.zs[n] < 0 ? 1.5 : 0;
  score -= Math.abs(Math.atan2(Math.sin(way.heads[n]), Math.cos(way.heads[n]))) * 0.4;
  return score;
}

const made = new Map<string, Works | null>();

/** The works of a brief. The same brief always gives the same works; null where none was found (hardly ever). */
export function planWorks(b: WorksBrief): Works | null {
  const others = b.others ?? [];
  const key = `${b.kind} ${b.seed} ${Math.round(b.len)} ${b.mirror ? 1 : 0}${b.hills ? 'h' : ''}${b.inland ? 'i' : ''}${b.shore ? `s${b.shore}` : ''} ${others.map((o) => o.join(' ')).join('|')}`;
  if (made.has(key)) return made.get(key)!;
  const k = kindFor(b.kind, b.inland);
  if (!k) throw new Error(`No works of kind ${b.kind} yet`);
  const r = stream(b.seed, 0x77a1);
  let levels = odds<Levels>(k.levels ?? LEVELS[b.kind] ?? [['flat', 1]], r());
  if (b.len < 420 && (levels === 'up' || levels === 'high') && r() < 0.6) levels = 'flat';
  if (levels === 'high' && b.len < 560) levels = 'up';
  const known = new Set(others.flat());
  let best: Layout | null = null;
  let found = 0;
  // (Of few spaces there are few best ways to lay them: chance has more of a say in small works.)
  const luck = b.len < 700 ? 3.4 : b.hills ? 1.4 : 0.8;
  // (Tries go on while the best one has too much of another works on the stage.)
  const sort = r();
  const atSea = planHarbor(k, b, known, { begin, freeOut, wayOut });
  if (atSea) best = atSea;
  else if (atSea === null) best = null;
  else if (k.digs)
    for (let i = 0; i < 40 && found < 2; i++) {
      // (Which kind it is, is settled first: else the easiest one to lay out would win. After many tries any will do.)
      const l = quarry(k, Math.floor(r() * 2 ** 31), b.len, b.mirror ? -1 : 1, i < 8 ? sort : 0);
      if (!l) continue;
      found++;
      if (!best || l.score > best.score) best = l;
    }
  else for (let i = 0; i < 110 && (found < (b.len < LONG ? 10 : 4) || (found < (b.len < LONG ? 48 : 10) && best && others.some((o) => sharedSpaces(spacesOf(best!.L), o) > 0.33))); i++) {
    const l = chain(k, Math.floor(r() * 2 ** 31), b.len, levels, b.mirror ? -1 : 1, known, b.hills, b.inland);
    if (!l) continue;
    found++;
    l.score += r() * luck;
    for (const o of others) l.score -= Math.max(0, sharedSpaces(spacesOf(l.L), o) - 0.3) * 60;
    if (!best || l.score > best.score) best = l;
  }
  let out: Works | null = null;
  if (best) {
    const { L, way, pit } = best;
    let closed: Closed | null = null;
    const core = [...L.pads.map((q) => ({ x: q.x, z: q.z, rot: q.rot, hw: q.hw, hd: q.hd })), ...L.buildings.map((q) => ({ x: q.x, z: q.z, rot: q.rot, hw: q.w / 2, hd: q.d / 2 })), ...(pit?.strips ?? []), ...(best.harbor ? [...best.harbor.wets, ...best.harbor.docks] : [])];
    out = {
      ...best,
      brief: b,
      k,
      core,
      get closed() {
        return (closed ??= close(L, way, k, b.seed, pit));
      },
    };
  }
  if (made.size > 160) made.clear();
  made.set(key, out);
  return out;
}

export type { Call, Pad };
