// What makes a site (sites.ts) a place of its own once its road is laid: the
// looks of its buildings, the ways they must keep clear, and what stands about
// in the yard: stockpiles, bunkers, tanks, parked vehicles, lamps, weeds along
// the fence. Data only; siteScene.ts draws it, siteSolids.ts makes it solid.
//
// The yard is filled in lots (a slab field, a row of bunkers, a lorry park),
// each a rectangle square to the site, set where nothing else is: off the road
// and its limits, off tracks and doors, and nothing tall on the inside of a
// bend where it would hide the way on.

import { stream } from './noise';
import { sitePlan } from './siteKitPlan';
import { OPEN, toLocal, toWorldAt } from './sites';
import type { SitePlan } from './sites';
import type { BuildingLook, SiteBuilding, SiteLane } from './siteTypes';

const SALT = 0x3ad95b17;
type Rng = () => number;
const pick = <T>(a: readonly T[], q: number): T => a[Math.min(a.length - 1, Math.floor(q * a.length))];

/** Something in the yard. Its box is turned by `rot`; `y` is its foot over the site's ground. */
export interface SiteGood {
  k: string;
  x: number;
  z: number;
  y: number;
  rot: number;
  w: number;
  h: number;
  d: number;
  seed: number;
  /** A car runs into it. */
  solid: boolean;
}

/** How a site as a whole looks. */
export interface SiteStyle {
  fence: 'panels' | 'brick' | 'sheet' | 'mesh';
  /** Paint of railings and frames. */
  paint: number;
  /** Structural steel out of doors. */
  steel: number;
  /** Which invented name hangs over the gate (siteArt.ts `letterRect`). */
  name: number;
  /** 0 run down, 1 well kept. */
  care: number;
}

const PAINT = [0xd8aa28, 0xd8aa28, 0xc85a34, 0x4f8a86, 0xb8bcb8, 0x5a86a8];
const STEEL = [0x5c6a70, 0x6a7466, 0x7a5a48, 0x59626a, 0x6e6a58];

/** The site's looks, out of its own seed: they change nothing about its road. */
export function dressLooks(s: SitePlan): void {
  const r = stream(s.seed, SALT);
  const care = 0.25 + r() * 0.65;
  s.style = { fence: pick(['panels', 'brick', 'sheet', 'mesh'] as const, r()), paint: pick(PAINT, r()), steel: pick(STEEL, r()), name: Math.floor(r() * 7), care };
  const hall = pick<BuildingLook>(['steel', 'steel', 'brick', 'concrete', 'steel'], r());
  const second = pick<BuildingLook>(hall === 'brick' ? ['steel', 'concrete', 'brick'] : ['brick', 'brick', 'concrete', 'steel'], r());
  const shed = pick<BuildingLook>(['brick', 'ruin', 'steel', 'concrete', 'ruin'], r());
  for (const b of s.buildings) {
    const q = [r(), r(), r()];
    const own = 0.15 * (q[2] - 0.5);
    b.care = Math.max(0.2, Math.min(0.95, care + own));
    if (b.id === 0) {
      b.look = hall;
      b.roof = pick(['monitor', 'monitor', 'gable', 'saw'] as const, q[0]);
      // (Dark enough for its fires, whole enough to be at work.)
      b.care = Math.max(0.45, b.care);
    } else if (b.id === 1) {
      b.look = second;
      b.roof = pick(['saw', 'saw', 'gable', 'monitor'] as const, q[0]);
      b.storeys = b.look === 'steel' ? 1 : 2;
    } else if (b.id === 2) b.look = q[0] < 0.6 ? 'brick' : 'modern';
    else if (b.id === 3) {
      b.look = pick(['brick', 'brick', 'concrete', 'modern'] as const, q[0]);
      b.roof = b.look === 'brick' && q[1] < 0.5 ? 'gable' : 'flat';
      if (b.look === 'modern') b.care = 0.95;
    } else if (b.id === 4) {
      b.look = pick(['brick', 'steel', 'concrete'] as const, q[0]);
      b.roof = pick(['gable', 'gable', 'saw'] as const, q[1]);
    } else if (b.id === 5) {
      b.look = shed;
      b.roof = shed === 'ruin' ? pick(['gable', 'saw'] as const, q[0]) : pick(['saw', 'gable', 'monitor'] as const, q[0]);
      if (shed === 'ruin') b.care = 0.35 + 0.35 * q[1];
    }
  }
}

/** The ways and neighbours each building keeps off, in its own frame. */
function clearWays(s: SitePlan): void {
  const box = (b: SiteBuilding, o: { x: number; z: number; rot: number; w: number; d: number }, top: number): SiteLane => {
    // A rectangle as a wide lane down its longer axis.
    const long = o.w > o.d;
    const [e, half] = [Math.max(0, Math.abs(o.w - o.d) / 2), Math.min(o.w, o.d) / 2 + 0.6];
    const pts = [-e, e].map((u) => {
      const p = toWorldAt(o, long ? u : 0, long ? 0 : u);
      return { ...toLocal(b, p.x, p.z), y: 0, half };
    });
    // (The lane's ends are round: reach into the corners as well.)
    return { pts, top };
  };
  for (const b of s.buildings) {
    const ways: SiteLane[] = [];
    const reach = 26;
    const near = (x: number, z: number): { x: number; z: number } | null => {
      const p = toLocal(b, x, z);
      return Math.abs(p.x) < b.w / 2 + reach && Math.abs(p.z) < b.d / 2 + reach ? p : null;
    };
    let run: SiteLane['pts'] = [];
    let top = 0;
    const close = () => {
      if (run.length) ways.push({ pts: run, top: top + 6.5 });
      run = [];
      top = 0;
    };
    for (let i = 0; i < s.xs.length; i += 2) {
      const p = near(s.xs[i], s.zs[i]);
      const hit = p && !(Math.abs(p.x) < b.w / 2 && Math.abs(p.z) < b.d / 2);
      if (!hit) {
        close();
        continue;
      }
      const lim = Math.max(s.left[i] < OPEN ? s.left[i] : s.hw[i] + 1.5, s.right[i] < OPEN ? s.right[i] : s.hw[i] + 1.5);
      // (A ramp stands on the ground: nothing under it either.)
      run.push({ ...p, y: Math.min(0, s.rise[i]), half: lim + 0.9 });
      top = Math.max(top, s.rise[i]);
    }
    close();
    for (const t of s.tracks) ways.push({ pts: [{ ...toLocal(b, t.x0, t.z0), y: 0, half: 2.3 }, { ...toLocal(b, t.x1, t.z1), y: 0, half: 2.3 }], top: 5.5 });
    for (const o of s.buildings) if (o !== b && near(o.x, o.z) === null ? Math.hypot(o.x - b.x, o.z - b.z) < (o.w + o.d + b.w + b.d) / 2 + reach : o !== b) ways.push(box(b, o, 60));
    for (const o of s.props) if (o.kind !== 'column' && o.kind !== 'bridge' && o.y - s.y < 0.5) ways.push(box(b, o, 60));
    // Whatever leans on a building already dressed.
    for (const o of s.buildings) {
      if (o === b) break;
      for (const i of sitePlan(o).outside) {
        if (!i.solid) continue;
        const p = toWorldAt(o, i.x, i.z);
        if (near(p.x, p.z)) ways.push(box(b, { ...p, rot: o.rot + i.rot, w: i.w, d: i.d }, i.h));
      }
    }
    b.clear = ways;
  }
}

// ---------------------------------------------------------------- the yard
/** The site's ground in cells of a metre, in the claim's own frame. */
class Ground {
  readonly nx: number;
  readonly nz: number;
  /** Metres to the nearest limit of the road (up to 24), 0 on it. */
  readonly away: Float32Array;
  /** 1: taken. */
  readonly used: Uint8Array;
  /** 1: a driver looks across here to see where the road goes. */
  readonly sight: Uint8Array;

  constructor(private readonly s: SitePlan) {
    const c = s.claim;
    this.nx = Math.ceil(c.hw * 2);
    this.nz = Math.ceil(c.hd * 2);
    this.away = new Float32Array(this.nx * this.nz).fill(24);
    this.used = new Uint8Array(this.nx * this.nz);
    this.sight = new Uint8Array(this.nx * this.nz);
  }

  local(x: number, z: number): { x: number; z: number } {
    const p = toLocal(this.s.claim, x, z);
    return { x: p.x + this.nx / 2, z: p.z + this.nz / 2 };
  }

  /** Every cell within `R` of (x, z), with its distance. */
  disc(x: number, z: number, R: number, f: (i: number, d: number) => void): void {
    const p = this.local(x, z);
    for (let j = Math.max(0, Math.floor(p.z - R)); j <= Math.min(this.nz - 1, Math.ceil(p.z + R)); j++)
      for (let i = Math.max(0, Math.floor(p.x - R)); i <= Math.min(this.nx - 1, Math.ceil(p.x + R)); i++) {
        const d = Math.hypot(i + 0.5 - p.x, j + 0.5 - p.z);
        if (d <= R) f(j * this.nx + i, d);
      }
  }

  /** Every cell of a turned rectangle grown by `pad`; stops when `f` says false. */
  rect(o: { x: number; z: number; rot: number; w: number; d: number }, pad: number, f: (i: number) => boolean | void): boolean {
    const p = this.local(o.x, o.z);
    const a = o.rot - this.s.claim.rot;
    const [c, n] = [Math.cos(a), Math.sin(a)];
    const [hw, hd] = [o.w / 2 + pad, o.d / 2 + pad];
    const [ex, ez] = [Math.abs(c) * hw + Math.abs(n) * hd, Math.abs(n) * hw + Math.abs(c) * hd];
    for (let j = Math.floor(p.z - ez); j <= Math.ceil(p.z + ez); j++)
      for (let i = Math.floor(p.x - ex); i <= Math.ceil(p.x + ex); i++) {
        const [dx, dz] = [i + 0.5 - p.x, j + 0.5 - p.z];
        if (Math.abs(dx * c - dz * n) > hw || Math.abs(dx * n + dz * c) > hd) continue;
        if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) {
          if (f(-1) === false) return false;
        } else if (f(j * this.nx + i) === false) return false;
      }
    return true;
  }

  take(o: { x: number; z: number; rot: number; w: number; d: number }, pad: number): void {
    this.rect(o, pad, (i) => {
      if (i >= 0) this.used[i] = 1;
    });
  }
}

/** A lot: its size, whether it stands high, and what is on it (x, z from its middle). */
interface Lot {
  k: string;
  w: number;
  d: number;
  tall: boolean;
  /** How far from the road's limits it wants to be at least, and at most (m). */
  from: number;
  to: number;
  goods: Omit<SiteGood, 'seed'>[];
}

type G = [string, number, number, number, number, number, number?, number?];
const good = ([k, x, z, w, h, d, rot = 0, y = 0]: G): Omit<SiteGood, 'seed'> => ({ k, x, z, w, h, d, rot, y, solid: true });

/** Rows of the same thing with aisles between. */
function rows(k: string, nx: number, nz: number, w: number, h: number, d: number, gx: number, gz: number, r: Rng, keep = 0.88, tiers = 1): Omit<SiteGood, 'seed'>[] {
  const out: Omit<SiteGood, 'seed'>[] = [];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      if (r() > keep) continue;
      const [x, z] = [(i - (nx - 1) / 2) * (w + gx) + (r() - 0.5) * 0.4, (j - (nz - 1) / 2) * (d + gz) + (r() - 0.5) * 0.2];
      const n = 1 + Math.floor(r() * tiers);
      for (let q = 0; q < n; q++) out.push(good([k, x, z, w, h, d, (r() - 0.5) * 0.03, q * h]));
    }
  return out;
}

const LOTS: Record<string, (r: Rng) => Lot> = {
  slabs: (r) => ({ k: 'slabs', w: 26, d: 17, tall: false, from: 1.5, to: 24, goods: rows('slabpile', 3, 4, 7.4, 1.5, 2.4, 1, 1.9, r, 0.86) }),
  billets: (r) => ({ k: 'billets', w: 26, d: 11, tall: false, from: 1.5, to: 24, goods: rows('beams', 2, 3, 11.4, 1.3, 2.4, 1.2, 1.3, r, 0.9) }),
  coils: (r) => ({ k: 'coils', w: 22, d: 13, tall: false, from: 1.5, to: 24, goods: rows('coils', 4, 4, 4.6, 2, 2, 0.7, 1.4, r, 0.85) }),
  tubes: (r) => ({ k: 'tubes', w: 21, d: 13, tall: false, from: 1.5, to: 24, goods: rows('tubes', 2, 3, 9.4, 2, 3.2, 1.2, 1.2, r, 0.9) }),
  bunkers: (r) => {
    const n = 3 + Math.floor(r() * 2);
    const goods = Array.from({ length: n }, (_, i) => good(['bunker', (i - (n - 1) / 2) * 7.6, -1.6, 7.6, 2.6, 7.4]));
    if (r() < 0.8) goods.push(good(['loader', (r() - 0.5) * 12, 6.6, 6.4, 3.1, 2.7, (r() - 0.5) * 0.7]));
    return { k: 'bunkers', w: n * 7.6 + 1, d: 18, tall: false, from: 2, to: 24, goods };
  },
  containers: (r) => ({ k: 'containers', w: 27, d: 13, tall: true, from: 3, to: 24, goods: rows('container', 2, 4, 12.2, 2.6, 2.44, 0.8, 0.5, r, 0.85, 2) }),
  lorries: (r) => ({ k: 'lorries', w: 24, d: 14, tall: true, from: 2.5, to: 24, goods: Array.from({ length: 5 }, (_, i) => i).filter(() => r() < 0.72).map((i) => good([r() < 0.6 ? 'truck' : 'flatbed', (i - 2) * 4.5, (r() - 0.5) * 2, 2.6, 3.5, 9.4, r() < 0.3 ? Math.PI : 0])) }),
  cars: (r) => ({ k: 'cars', w: 30, d: 8, tall: false, from: 2.5, to: 24, goods: Array.from({ length: 10 }, (_, i) => i).filter(() => r() < 0.62).map((i) => good(['car', (i - 4.5) * 2.9, (r() - 0.5) * 0.6, 1.8, 1.45, 4.3, r() < 0.5 ? Math.PI : 0])) }),
  scrap: (r) => ({ k: 'scrap', w: 24, d: 20, tall: true, from: 3, to: 24, goods: [good(['heap', -5, -1, 12, 4.2 + r(), 13]), good(['heap', 6, -3.5, 9, 2.8 + r(), 9]), good(['tub', 5, 5, 2.8, 1.9, 2.2, r()]), good(['skip', 9, 6.4, 6, 2, 2.4, 0.1])] }),
  tanks: (r) => ({ k: 'tanks', w: 23, d: 13, tall: true, from: 5, to: 24, goods: [good(['farm', 0, 0, 21, 8 + r() * 3, 11])] }),
  gantry: (r) => ({ k: 'gantry', w: 35, d: 19, tall: true, from: 6, to: 24, goods: [...rows('slabpile', 3, 3, 7.4, 1.5, 2.4, 1.1, 1.8, r, 0.8), good(['gantry', 0, 0, 31, 13, 8])] }),
  silos: (r) => ({ k: 'silos', w: 24, d: 10, tall: true, from: 8, to: 24, goods: [good(['silos', 0, 0, 22, 17 + r() * 5, 6.4])] }),
  holder: (r) => ({ k: 'holder', w: 25, d: 25, tall: true, from: 9, to: 24, goods: [good(['holder', 0, 0, 22, 15 + r() * 5, 22])] }),
  power: (r) => ({ k: 'power', w: 17, d: 13, tall: true, from: 4, to: 24, goods: [good(['power', 0, 0, 15, 5.5, 11, r() < 0.5 ? Math.PI : 0])] }),
  hut: (r) => ({ k: 'hut', w: 13, d: 10, tall: true, from: 5, to: 24, goods: [good(['hut', 0, 0, 8 + r() * 3, 3.6 + r(), 6])] }),
  stores: (r) => ({ k: 'stores', w: 16, d: 9, tall: false, from: 1.5, to: 24, goods: [...['pallets', 'crates', 'drums', 'pallets', 'spools', 'pipes', 'plates'].filter(() => r() < 0.75).map((k, i) => good([k, ((i % 4) - 1.5) * 3.8, i < 4 ? -2 : 2, k === 'pipes' ? 3.6 : 2.6, k === 'pipes' ? 2.4 : 1.5, 1.6])), good(['skip', 5.2, 2.4, 6, 2, 2.4])] }),
  sand: (r) => ({ k: 'sand', w: 16, d: 13, tall: false, from: 2, to: 24, goods: [good(['sand', -2, 0, 10, 2.4 + r() * 0.8, 9]), good([r() < 0.5 ? 'loader' : 'tub', 5.6, 3.6, r() < 0.5 ? 6.4 : 2.8, 2.8, 2.6, 1.3])] }),
};

/** What a steelworks sets out, the telling ones first; then the common ones over again. */
const FIRST = ['holder', 'gantry', 'tanks', 'lorries', 'cars', 'silos', 'power', 'bunkers'];
const MORE = ['slabs', 'coils', 'billets', 'tubes', 'bunkers', 'scrap', 'containers', 'stores', 'sand', 'slabs', 'hut', 'coils', 'stores', 'lorries'];

/** Fills the yard. The road is final and the buildings are dressed. */
export function furnish(s: SitePlan): void {
  dressLooks(s);
  clearWays(s);
  const r = stream(s.seed, SALT ^ 0x7f31);
  const g = new Ground(s);
  const n = s.xs.length;
  const goods: SiteGood[] = [];
  const lots: NonNullable<SitePlan['lots']> = [];
  const put = (q: Omit<SiteGood, 'seed'>) => goods.push({ ...q, seed: Math.floor(r() * 1e9) });
  // Where the road is, how far everything is from it, and where a driver looks.
  for (let i = 0; i < n; i++) {
    const lim = Math.max(s.left[i] < OPEN ? s.left[i] : s.hw[i] + 3, s.right[i] < OPEN ? s.right[i] : s.hw[i] + 3);
    if (i % 2 === 0) g.disc(s.xs[i], s.zs[i], lim + 24, (c, d) => (g.away[c] = Math.min(g.away[c], Math.max(0, d - lim))));
    if (i % 3) continue;
    const j = Math.min(n - 1, i + 42);
    if (Math.abs(s.rise[j] - s.rise[i]) > 2 || s.rise[i] > 3) continue;
    const L = Math.hypot(s.xs[j] - s.xs[i], s.zs[j] - s.zs[i]);
    for (let m = 0; m < L; m += 2) g.disc(s.xs[i] + ((s.xs[j] - s.xs[i]) * m) / L, s.zs[i] + ((s.zs[j] - s.zs[i]) * m) / L, 1.6, (c) => (g.sight[c] = 1));
  }
  for (const b of s.buildings) {
    g.take(b, 2.4);
    for (const i of sitePlan(b).outside) if (i.solid) g.take({ ...toWorldAt(b, i.x, i.z), rot: b.rot + i.rot, w: i.w, d: i.d }, 1.2);
    // Doors stay usable.
    for (const d of b.doors) {
      const half = (d.side % 2 ? b.w : b.d) / 2 + 5;
      const e = d.side < 2 ? half : -half;
      if (d.y < 1) g.take({ ...toWorldAt(b, d.side % 2 ? e : d.at, d.side % 2 ? d.at : e), rot: b.rot, w: d.side % 2 ? 10 : d.w, d: d.side % 2 ? d.w : 10 }, 0.5);
    }
  }
  for (const q of s.props) if (q.kind !== 'column' && q.kind !== 'pipe') g.take(q, 2);
  for (const t of s.tracks) g.take({ x: (t.x0 + t.x1) / 2, z: (t.z0 + t.z1) / 2, rot: Math.atan2(t.x1 - t.x0, t.z1 - t.z0), w: 3.6, d: Math.hypot(t.x1 - t.x0, t.z1 - t.z0) + 2 }, 0.8);

  const c = s.claim;
  const free = (o: { x: number; z: number; rot: number; w: number; d: number }, pad: number, from: number, tall: boolean): boolean =>
    g.rect(o, pad, (i) => i >= 0 && !g.used[i] && g.away[i] >= from && !(tall && g.sight[i]));
  const spot = (w: number, d: number, from: number, tall: boolean, tries: number, likes: (x: number, z: number, away: number) => number) => {
    let best: { x: number; z: number; rot: number } | null = null;
    let top = -Infinity;
    for (let k = 0; k < tries; k++) {
      const turn = Math.floor(r() * 4) * (Math.PI / 2);
      const across = Math.abs(Math.sin(turn)) > 0.5;
      const [ex, ez] = [c.hw - (across ? d : w) / 2 - 4, c.hd - (across ? w : d) / 2 - 4];
      if (ex < 0 || ez < 0) continue;
      const p = toWorldAt(c, (r() * 2 - 1) * ex, (r() * 2 - 1) * ez);
      const o = { ...p, rot: c.rot + turn, w, d };
      if (!free(o, 0.8, from, tall)) continue;
      const l = g.local(p.x, p.z);
      const v = likes(p.x, p.z, g.away[Math.floor(l.z) * g.nx + Math.floor(l.x)]) + r() * 3;
      if (v > top) [top, best] = [v, { ...p, rot: o.rot }];
    }
    return best;
  };
  // Near the road, where it is seen, and in rows with the buildings.
  const works = s.buildings.filter((b) => b.id !== 2);
  const byWorks = (x: number, z: number) => Math.min(...works.map((b) => Math.hypot(b.x - x, b.z - z) - (b.w + b.d) / 4));
  const office = s.buildings.find((b) => b.id === 3);
  const lay = (k: string): boolean => {
    const lot = LOTS[k](r);
    const at = spot(lot.w, lot.d, lot.from, lot.tall, 90, (x, z, away) => {
      if ((k === 'cars' || k === 'lorries') && office) return -Math.hypot(x - office.x, z - office.z) * 0.2;
      return -Math.max(0, away - lot.from - 4) * 0.5 - Math.max(0, byWorks(x, z)) * 0.06;
    });
    if (!at) return false;
    g.take({ ...at, w: lot.w, d: lot.d }, 2.6);
    lots.push({ k, ...at, w: lot.w, d: lot.d });
    for (const q of lot.goods) put({ ...q, ...toWorldAt(at, q.x, q.z), rot: at.rot + q.rot });
    return true;
  };
  for (const k of FIRST) if (r() < 0.75) lay(k);
  let failed = 0;
  for (let i = 0; i < 60 && failed < 12; i++) failed += lay(MORE[(i + (s.seed % MORE.length)) % MORE.length]) ? 0 : 1;

  // A wagon or two on the track, well off the road.
  for (const t of s.tracks) {
    const L = Math.hypot(t.x1 - t.x0, t.z1 - t.z0);
    const rot = Math.atan2(t.x1 - t.x0, t.z1 - t.z0);
    let run = 0;
    for (let m = 8; m < L - 8; m += 1) {
      const [x, z] = [t.x0 + ((t.x1 - t.x0) * m) / L, t.z0 + ((t.z1 - t.z0) * m) / L];
      const l = g.local(x, z);
      const cell = Math.floor(l.z) * g.nx + Math.floor(l.x);
      const inside = s.buildings.some((b) => {
        const p = toLocal(b, x, z);
        return Math.abs(p.x) < b.w / 2 + 1 && Math.abs(p.z) < b.d / 2 + 1;
      });
      run = !inside && g.away[cell] > 3 ? run + 1 : 0;
      if (run < 15) continue;
      // (Standing in the middle of the free stretch so far.)
      const back = 7.5 / L;
      put({ k: r() < 0.5 ? 'wagon' : 'ladlecar', x: x - (t.x1 - t.x0) * back, z: z - (t.z1 - t.z0) * back, y: 0, rot, w: 2.8, h: 3, d: 11.4, solid: true });
      run = 0;
      if (r() < 0.5) break;
    }
  }

  // Lamps on masts along the way, first on the outside of its bends.
  const lamp = (i: number, side: 1 | -1): boolean => {
    const lim = side > 0 ? s.right[i] : s.left[i];
    if (lim >= OPEN) return false;
    const h = s.heads[i];
    const o = lim + 1.7;
    // (Right of a heading h is (-cos h, sin h).)
    const [x, z] = [s.xs[i] - Math.cos(h) * side * o, s.zs[i] + Math.sin(h) * side * o];
    if (Math.abs(s.rise[i]) > 0.05 || !free({ x, z, rot: h, w: 0.8, d: 0.8 }, 0, 0.7, false)) return false;
    g.take({ x, z, rot: h, w: 1, d: 1 }, 0.4);
    // Its arm reaches out over the road.
    put({ k: 'mast', x, z, y: 0, rot: h + (side > 0 ? Math.PI / 2 : -Math.PI / 2), w: 0.4, h: 9.5, d: 0.4, solid: true });
    return true;
  };
  let last = -99;
  for (let i = 12; i < n - 12; i += 2) {
    const bend = s.heads[Math.min(n - 1, i + 8)] - s.heads[Math.max(0, i - 8)];
    const outer = bend > 0 ? 1 : -1;
    if (i - last < (Math.abs(bend) > 0.4 ? 24 : 38)) continue;
    if (lamp(i, outer) || lamp(i, -outer as 1 | -1)) last = i;
  }

  // What nobody clears away: weeds, saplings and rubble along the fence and in far corners.
  const wild = 260 - 160 * s.style!.care;
  for (let k = 0; k < wild; k++) {
    const edge = r() < 0.75;
    const depth = r() ** 2 * 12 + 1.6;
    const along = r() * 2 - 1;
    const sd = r() < 0.5 ? -1 : 1;
    const p = !edge ? [(r() * 2 - 1) * (c.hw - 3), (r() * 2 - 1) * (c.hd - 3)] : r() < c.hd / (c.hw + c.hd) ? [sd * (c.hw - depth), along * (c.hd - 3)] : [along * (c.hw - 3), sd * (c.hd - depth)];
    const at = toWorldAt(c, p[0], p[1]);
    const q = r();
    const tree = edge && q > 0.86;
    if (!free({ ...at, rot: 0, w: 1, d: 1 }, tree ? 1.6 : 0.3, tree ? 5 : 0.8, tree)) continue;
    if (tree) {
      const h = 4 + r() * 5;
      put({ k: 'birch', ...at, y: 0, rot: r() * 3, w: 1, h, d: 1, solid: true });
      g.take({ ...at, rot: 0, w: 1, d: 1 }, 1);
    } else if (q > 0.8) put({ k: 'rubble', ...at, y: 0, rot: r() * 3, w: 2.4 + r() * 1.4, h: 0.7, d: 2, solid: false });
    else put({ k: 'weeds', ...at, y: 0, rot: r() * 3, w: 1.6 + r(), h: 0.7 + r() * 0.5, d: 0.7, solid: false });
  }
  s.goods = goods;
  s.lots = lots;
}
