// What lines the way through a generated works and what stands loose on it
// (siteTypes.ts `SiteMarker`, `SiteLoose`): first as plain pieces with their
// places and sizes (`markerPieces`, `loosePieces`), then drawn. Tape hangs
// between posts and tears, cones and plastic fly, piles come apart piece by
// piece (knock.ts); concrete, rails and tires stop the car.

import { registerKnockKind } from './knock';
import { stream } from './noise';
import type { SiteSolid } from './siteKitPlan';
import { bank } from './siteMounds';
import type { Joint } from './siteMounds';
import { PIC } from './siteArt';
import { ST } from './siteTiles';
import { shade } from './siteSkin';
import type { Skin, V } from './siteSkin';
import type { SiteLoose, SiteMarker } from './siteTypes';
import { QUAY_FAR, QUAY_PIECES } from './siteKitHarborQuay';

// Light things: a bump and a rattle, hardly any speed (share lost = 1.3 m / (car + m)).
registerKnockKind('worksCone', { r: 0.24, h: 0.75, mass: 3, fling: 1.25, boom: 0.6 });
registerKnockKind('worksPlastic', { r: 0.5, h: 0.95, mass: 26, fling: 0.85, boom: 0.8 });
registerKnockKind('worksBoard', { r: 0.6, h: 1.7, mass: 12, fling: 0.95 });
registerKnockKind('worksPallet', { r: 0.6, h: 0.5, mass: 14, fling: 0.95 });
registerKnockKind('worksBarrel', { r: 0.34, h: 0.9, mass: 15, fling: 1, boom: 0.8 });
registerKnockKind('worksBox', { r: 0.34, h: 0.5, mass: 4, fling: 1.15 });
registerKnockKind('worksCrate', { r: 0.42, h: 0.75, mass: 15, fling: 0.95 });
registerKnockKind('worksSack', { r: 0.4, h: 0.3, mass: 16, fling: 0.7 });
registerKnockKind('worksPanel', { r: 0.5, h: 1, mass: 6, fling: 1.05 });

/** One thing as it stands: foot in the middle at (x, y, z), front +z, w along x. */
export interface WorksPiece {
  k: string;
  x: number;
  y: number;
  z: number;
  rot: number;
  w: number;
  h: number;
  d: number;
  hex: number;
  seed: number;
  /** A bank's: how it goes on at its -x and +x end (siteMounds.ts `Joint`). */
  joints?: [Joint, Joint];
  /** Knocked away by the car, as this kind of knock.ts. Left out: it stays. */
  knock?: string;
}

/** A length of tape from post to post, over the ground at each. */
export interface TapeRun {
  a: V;
  b: V;
}

type P3 = [number, number, number];
const HOT = [[0xd8302a, 0xf0ece4], [0xe8b820, 0x1c1c1e], [0xe86a20, 0xf0ece4]] as const;

/** Spots along a line about `step` apart, ends included, with the way it runs there. */
function spaced(pts: P3[], step: number, ends = true): { p: P3; rot: number }[] {
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]));
  const all = L[L.length - 1];
  const n = Math.max(1, Math.round(all / step));
  const out: { p: P3; rot: number }[] = [];
  for (let k = 0; k < (ends ? n + 1 : n); k++) {
    const s = ends ? (all * k) / n : (all * (k + 0.5)) / n;
    let i = 0;
    while (i + 2 < pts.length && L[i + 1] < s) i++;
    const t = (s - L[i]) / (L[i + 1] - L[i] || 1);
    const [a, b] = [pts[i], pts[i + 1] ?? pts[i]];
    out.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], rot: Math.atan2(b[0] - a[0], b[2] - a[2]) });
  }
  return out;
}

/** What a marker is made of. */
export function markerPieces(m: SiteMarker, style: { care: number; seed: number; stone?: number }, index: number): { pieces: WorksPiece[]; tapes: TapeRun[] } {
  const pieces: WorksPiece[] = [];
  const tapes: TapeRun[] = [];
  const r = stream(style.seed * 31 + index, 0x3d29);
  // Two colours to a works, so that they belong together.
  const [c0, c1] = HOT[style.seed % HOT.length];
  const put = (k: string, p: P3, rot: number, w: number, h: number, d: number, hex: number, knock?: string) => pieces.push({ k, x: p[0], y: p[1], z: p[2], rot, w, h, d, hex, seed: Math.floor(r() * 1e9), ...(knock ? { knock } : {}) });
  const loose = (kind: string) => (m.solid ? undefined : kind);
  if (m.pts.length < 2) return { pieces, tapes };
  switch (m.kind) {
    case 'tape': {
      const post = (['stake', 'pin', 'conepost'] as const)[(style.seed + (index % 5 === 0 ? 1 : 0)) % 3];
      const at = spaced(m.pts, 3);
      at.forEach((q) => put(post, q.p, r() * 3, 0.3, 1.02, 0.3, c0, 'tapePost'));
      for (let i = 1; i < at.length; i++) tapes.push({ a: at[i - 1].p, b: at[i].p });
      break;
    }
    case 'cones':
      for (const q of spaced(m.pts, 1.9)) put('cone', [q.p[0] + (r() - 0.5) * 0.16, q.p[1], q.p[2] + (r() - 0.5) * 0.16], r() * 3, 0.42, 0.75, 0.42, style.seed % 4 === 1 ? 0xd8d020 : 0xe85a1c, loose('worksCone'));
      break;
    case 'plastic':
      spaced(m.pts, 1.55, false).forEach((q, i) => put('plastic', q.p, q.rot + Math.PI / 2 + (r() - 0.5) * 0.08, 1.46, 0.95, 0.46, i % 2 ? c1 : c0, loose('worksPlastic')));
      break;
    case 'concrete': {
      // Cast blocks end to end, an odd one painted; between their ends the line bends.
      for (let i = 1; i < m.pts.length; i++)
        spaced([m.pts[i - 1], m.pts[i]], 3, false).forEach((q, k, l) => {
          const L = Math.hypot(m.pts[i][0] - m.pts[i - 1][0], m.pts[i][2] - m.pts[i - 1][2]) / l.length;
          put('concrete', q.p, q.rot + Math.PI / 2, L - 0.04, 0.92, 0.6, (k + index) % 3 === 0 ? c0 : 0, loose('worksPlastic'));
        });
      break;
    }
    case 'rail':
      for (let i = 1; i < m.pts.length; i++) {
        const [a, b] = [m.pts[i - 1], m.pts[i]];
        const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (L < 0.05) continue;
        const n = Math.max(1, Math.round(L / 3.6));
        for (const q of spaced([a, b], L / n, false)) pieces.push({ k: 'rail', x: q.p[0], y: q.p[1], z: q.p[2], rot: q.rot + Math.PI / 2, w: L / n + 0.06, h: 0.84, d: 0.24, hex: i === 1 && pieces.length === 0 ? c0 : 0, seed: Math.round(((b[1] - a[1]) / n) * 1000), ...(m.solid ? {} : { knock: 'worksPlastic' }) });
      }
      break;
    case 'tires':
      for (let i = 1; i < m.pts.length; i++) spaced([m.pts[i - 1], m.pts[i]], 0.7, false).forEach((q, k) => put('tires', q.p, r() * 3, 0.68, 0.84, 0.68, Math.floor(k / 2) % 2 ? c1 : c0, loose('worksPlastic')));
      break;
    case 'berm': {
      // A bank of rubble thrown up along an edge, length after length. (`seed`: how much it climbs over its length.)
      const at: P3[] = [];
      m.pts.forEach((b, i) => {
        const a = m.pts[i - 1];
        const n = a ? Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 3.2)) : 1;
        for (let k = 1; k <= n; k++) {
          const t = k / n;
          const p: P3 = a ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] : b;
          const o = at[at.length - 1];
          if (!o || Math.hypot(p[0] - o[0], p[2] - o[2]) > 0.05) at.push(p);
        }
      });
      const way = at.slice(1).map((b, i): [number, number] => {
        const [dx, dz] = [b[0] - at[i][0], b[2] - at[i][2]];
        const l = Math.hypot(dx, dz);
        return [dx / l, dz / l];
      });
      // (Where two lengths meet both are cut along the line that halves the bend.)
      const cut = (i: number, o: number): number | null => {
        const [d, e] = [way[i], way[o]];
        if (!e) return null;
        const q = -(e[1] * d[0] - e[0] * d[1]) / Math.max(0.3, 1 + d[0] * e[0] + d[1] * e[1]);
        return Math.max(-0.8, Math.min(0.8, q));
      };
      way.forEach((d, i) => {
        const [a, b] = [at[i], at[i + 1]];
        pieces.push({ k: 'berm', x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2, rot: Math.atan2(d[0], d[1]) + Math.PI / 2, w: Math.hypot(b[0] - a[0], b[2] - a[2]), h: 1.05, d: 2.3, hex: style.stone ?? 0xa89a84, seed: Math.round((b[1] - a[1]) * 1000), joints: [cut(i, i + 1), cut(i, i - 1)] });
      });
      break;
    }
    case 'chain':
    case 'kerb':
      for (let i = 1; i < m.pts.length; i++) {
        const [a, b] = [m.pts[i - 1], m.pts[i]];
        const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
        if (L < 0.05) continue;
        const n = Math.max(1, Math.round(L / (m.kind === 'chain' ? 3.2 : 4)));
        for (const q of spaced([a, b], L / n, false)) put(m.kind, q.p, q.rot + Math.PI / 2, L / n, m.kind === 'chain' ? 0.8 : 0.5, 0.45, 0);
      }
      break;
    case 'board': {
      const [a, b] = [m.pts[0], m.pts[m.pts.length - 1]];
      const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const mid: P3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      // (Its +x is the way the arrows point.)
      put('board', mid, Math.atan2(-(b[2] - a[2]), b[0] - a[0]), Math.max(1.4, L), 1.7, 0.5, c0, loose('worksBoard'));
      break;
    }
  }
  return { pieces, tapes };
}

/** What a pile of loose things is made of. */
export function loosePieces(l: SiteLoose): WorksPiece[] {
  const out: WorksPiece[] = [];
  const r = stream(l.seed, 0x5b1f);
  const [c, s] = [Math.cos(l.rot), Math.sin(l.rot)];
  const put = (k: string, u: number, y: number, v: number, rot: number, w: number, h: number, d: number, hex: number, knock: string) =>
    out.push({ k, x: l.x + u * c + v * s, y: l.y + y, z: l.z - u * s + v * c, rot: l.rot + rot, w, h, d, hex, seed: Math.floor(r() * 1e9), knock });
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const n = Math.max(1, Math.min(8, l.n));
  /** Spots of a loose cluster: a few in a bent row, then behind it. */
  const spot = (i: number, gap: number): [number, number] => {
    const across = Math.ceil(Math.sqrt(n * 1.6));
    const [q, row] = [i % across, Math.floor(i / across)];
    return [(q - (Math.min(n, across) - 1) / 2 + (row % 2) * 0.5) * gap + (r() - 0.5) * gap * 0.12, -row * gap * 0.9 + (r() - 0.5) * gap * 0.12];
  };
  switch (l.kind) {
    case 'pallets':
      for (let i = 0; i < n; i++) {
        const [u, v] = spot(i, 1.5);
        const rot = (r() - 0.5) * 0.3;
        // Two bundles to a stack, so that it topples apart.
        const k = 1 + Math.floor(r() * 2.4);
        for (let q = 0; q < Math.min(2, k); q++) put('pallet', u + (r() - 0.5) * 0.08, q * 0.45, v, rot + (r() - 0.5) * 0.12, 1.2, 0.45, 0.9, pick([0xb08a58, 0xa07c50, 0x4f7aa0]), 'worksPallet');
      }
      break;
    case 'barrels':
      for (let i = 0; i < n; i++) {
        const [u, v] = spot(i, 0.72);
        put(r() < 0.12 ? 'barrel-down' : 'barrel', u, 0, v, r() * 6, 0.6, 0.88, 0.6, pick([0x2f6a9a, 0xb8402e, 0x3f7a58, 0xd8a028, 0x5a6266]), 'worksBarrel');
      }
      break;
    case 'boxes': {
      // A heap of cartons, three high at most.
      const base = Math.max(2, Math.ceil(n * 1.1));
      for (let i = 0; i < base; i++) {
        const [u, v] = [((i % 3) - 1) * 0.66 + (r() - 0.5) * 0.08, (Math.floor(i / 3) - 0.5) * 0.62];
        const high = 1 + Math.floor(r() * 2.6);
        let y = 0;
        for (let q = 0; q < high; q++) {
          const h = 0.36 + r() * 0.16;
          put('box', u + (r() - 0.5) * 0.06, y, v, (r() - 0.5) * 0.3, 0.6, h, 0.54, pick([0xc8a070, 0xb88e5c, 0xd4b080, 0xc09868]), 'worksBox');
          y += h;
        }
      }
      break;
    }
    case 'crates':
      for (let i = 0; i < n; i++) {
        const [u, v] = spot(i, 0.95);
        put('crate', u, 0, v, (r() - 0.5) * 0.3, 0.8, 0.72, 0.8, pick([0xa8825a, 0x94704a, 0xb8905e]), 'worksCrate');
        if (r() < 0.4) put('crate', u + 0.05, 0.72, v, (r() - 0.5) * 0.5, 0.74, 0.66, 0.74, pick([0xa8825a, 0x94704a]), 'worksCrate');
      }
      break;
    case 'sacks':
      for (let i = 0; i < n; i++) {
        const [u, v] = spot(i, 1.0);
        for (let q = 0; q < 2 + Math.floor(r() * 2); q++) put('sack', u + (r() - 0.5) * 0.08, q * 0.24, v, q % 2 ? 1.57 : 0, 0.8, 0.26, 0.5, pick([0xc8b088, 0xd8ccb0, 0xb89a70]), 'worksSack');
      }
      break;
    case 'partition':
      // Thin boards on battens: each panel in two halves, one over the other.
      for (let i = 0; i < n; i++) {
        const u = (i - (n - 1) / 2) * 1.22;
        const hex = pick([0xd8d4c4, 0xc8b490, 0xb8c4bc]);
        for (const y of [0, 1.05]) put(y ? 'panel-top' : 'panel', u, y, 0, 0, 1.2, 1.05, 0.12, hex, 'worksPanel');
      }
      break;
  }
  return out;
}

/** The car's obstacles among them: one box a stretch, in the works' frame. */
export function markerSolids(m: SiteMarker): SiteSolid[] {
  if (!m.solid) return [];
  const [half, h] = ({ concrete: [0.3, 0.92], rail: [0.14, 0.84], tires: [0.36, 0.84], plastic: [0.23, 0.95], board: [0.2, 1.7], cones: [0.2, 0.7], tape: [0.05, 1], berm: [0.55, 0.95], chain: [0.12, 0.8], kerb: [0.24, 0.5] } as const)[m.kind];
  const out: SiteSolid[] = [];
  for (let i = 1; i < m.pts.length; i++) {
    const [a, b] = [m.pts[i - 1], m.pts[i]];
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (L < 0.05) continue;
    // In lengths of a few metres where it climbs, so that each one stands at its own height.
    const n = Math.max(1, Math.ceil(Math.abs(b[1] - a[1]) / 0.3));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const y = a[1] + (b[1] - a[1]) * t;
      out.push({ x: a[0] + (b[0] - a[0]) * t, z: a[2] + (b[2] - a[2]) * t, rot: Math.atan2(b[0] - a[0], b[2] - a[2]), hw: half, hd: L / n / 2, y0: y, y1: y + h, kind: 'rail' });
    }
  }
  return out;
}

// ------------------------------------------------------------------ drawn

type Draw = (sk: Skin, dec: Skin, p: WorksPiece, r: () => number) => void;
const cone = (sk: Skin, hex: number, h: number, r = 0.15) => {
  sk.set(ST.PANEL, 0x26282a).box(0, 0.03, 0, 0.42, 0.06, 0.42);
  const bands = [[0.06, 0.4, hex], [0.4, 0.62, 0xf0f0ec], [0.62, 1, hex]];
  for (const [a, b, c] of bands) sk.set(ST.PANEL, c).tube([0, a * h, 0], [0, b * h, 0], r * (1.06 - a * 0.85), r * (1.06 - b * 0.85), 7, b === 1 ? 1 : 0);
};

/** A steady random number (0-1) for a spot. */

const PIECES: Record<string, Draw> = {
  stake(sk, _d, p) {
    sk.set(ST.WOOD, 0xb89468).box(0, 0.5, 0, 0.055, 1.02, 0.055);
    sk.set(ST.PANEL, p.hex).box(0, 0.98, 0, 0.065, 0.12, 0.065);
  },
  pin(sk, _d, p) {
    // A steel pin in a rubber foot, a hook at its top.
    sk.set(ST.PANEL, 0x26282a).tube([0, 0, 0], [0, 0.07, 0], 0.19, 0.17, 8, 1);
    sk.set(ST.STEEL, p.hex).tube([0, 0.05, 0], [0, 1, 0], 0.025, 0.025, 5, 1);
    sk.set(ST.PANEL, 0xf0f0ec).tube([0, 0.86, 0], [0, 1.0, 0], 0.045, 0.045, 5, 1);
  },
  conepost(sk) {
    cone(sk, 0xe85a1c, 0.72);
    sk.set(ST.WOOD, 0xc8a878).box(0, 0.86, 0, 0.04, 0.3, 0.04);
  },
  cone: (sk, _d, p) => cone(sk, p.hex, p.h),
  plastic(sk, _d, p) {
    const [w, h, d] = [p.w / 2, p.h, p.d / 2];
    sk.set(ST.PANEL, p.hex);
    // A wide foot, a narrow top, two holes for the fork.
    const prof: [number, number][] = [[d, 0], [d, 0.16], [d * 0.5, 0.42], [d * 0.42, h - 0.06], [d * 0.24, h]];
    for (const s of [-1, 1]) for (let i = 1; i < prof.length; i++) sk.poly([[-w, prof[i - 1][1], s * prof[i - 1][0]], [w, prof[i - 1][1], s * prof[i - 1][0]], [w, prof[i][1], s * prof[i][0]], [-w, prof[i][1], s * prof[i][0]]], [0, 0.3, s]);
    sk.poly([[-w, h, -prof[4][0]], [w, h, -prof[4][0]], [w, h, prof[4][0]], [-w, h, prof[4][0]]], [0, 1, 0]);
    for (const s of [-1, 1]) sk.poly([...prof.map(([z, y]) => [s * w, y, z] as V), ...[...prof].reverse().map(([z, y]) => [s * w, y, -z] as V)], [s, 0, 0]);
    sk.set(ST.PANEL, shade(p.hex, 0.45));
    for (const s of [-1, 1]) for (const u of [-0.4, 0.4]) sk.box(u * w, 0.09, s * d, 0.2, 0.09, 0.02, 0);
    sk.set(ST.PANEL, 0xf4f4f0);
    for (const s of [-1, 1]) sk.box(0, 0.68, s * d * 0.47, w * 1.5, 0.13, 0.02, 0);
  },
  concrete(sk, _d, p, r) {
    const w = p.w / 2;
    const base = shade(0xaaa69a, 0.86 + r() * 0.2);
    const prof: [number, number][] = [[0.3, -0.1], [0.3, 0.09], [0.17, 0.32], [0.09, 0.92]];
    const n = p.hex ? 6 : 1;
    for (let k = 0; k < n; k++) {
      const [a, b] = [-w + (2 * w * k) / n, -w + (2 * w * (k + 1)) / n];
      sk.set(ST.CONC, base);
      for (const s of [-1, 1]) {
        for (let i = 1; i < prof.length; i++) {
          if (i === 3) sk.set(ST.CONC, p.hex ? (k % 2 ? shade(p.hex, 0.92) : 0xe4e0d6) : base);
          sk.poly([[a, prof[i - 1][1], s * prof[i - 1][0]], [b, prof[i - 1][1], s * prof[i - 1][0]], [b, prof[i][1], s * prof[i][0]], [a, prof[i][1], s * prof[i][0]]], [0, 0.2, s]);
          sk.set(ST.CONC, base);
        }
      }
    }
    sk.poly([[-w, 0.92, -0.09], [w, 0.92, -0.09], [w, 0.92, 0.09], [-w, 0.92, 0.09]], [0, 1, 0]);
    for (const s of [-1, 1]) sk.poly([...prof.map(([z, y]) => [s * w, y, z] as V), ...[...prof].reverse().map(([z, y]) => [s * w, y, -z] as V)], [s, 0, 0]);
    // The lifting slots at its foot, a chip out of an edge.
    sk.set(ST.CONC, 0x4a4844);
    for (const u of [-0.5, 0.5]) for (const s of [-1, 1]) sk.box(u * w, 0.03, s * 0.292, 0.4, 0.1, 0.03, 0);
  },
  rail(sk, _d, p) {
    // A steel beam with its fold, on posts; it climbs with the ground.
    const dy = p.seed / 1000;
    const w = p.w / 2;
    const c = (x: number, y: number, z: number): V => [x, y - (dy * x) / (2 * w), z];
    const hex = p.hex || 0xb0b6b6;
    for (const s of [-1, 1]) {
      const prof: [number, number][] = [[0.05, 0.42], [0.11, 0.5], [0.05, 0.6], [0.11, 0.7], [0.05, 0.78]];
      sk.set(ST.STEEL, hex);
      for (let i = 1; i < prof.length; i++) sk.poly([c(-w, prof[i - 1][1], s * prof[i - 1][0]), c(w, prof[i - 1][1], s * prof[i - 1][0]), c(w, prof[i][1], s * prof[i][0]), c(-w, prof[i][1], s * prof[i][0])], [0, i % 2 ? -0.5 : 0.5, s]);
    }
    sk.poly([c(-w, 0.78, -0.05), c(w, 0.78, -0.05), c(w, 0.78, 0.05), c(-w, 0.78, 0.05)], [0, 1, 0]);
    sk.set(ST.STEEL, 0x6e7678);
    for (const x of w > 1.2 ? [-w * 0.5, w * 0.5] : [0]) sk.box(x, 0.34 - (dy * x) / (2 * w), 0, 0.1, 0.92, 0.08);
    // A red eye every length.
    sk.set(ST.PANEL, 0xe04a30);
    for (const s of [-1, 1]) sk.box(0, 0.6, s * 0.07, 0.12, 0.08, 0.03, 0);
  },
  berm(sk, _d, p) {
    const [a, b] = p.joints ?? [null, null];
    bank(sk, p.w, p.h, p.d, p.x, p.z, p.rot, -p.seed / 1000, a, b, p.hex);
  },
  tires(sk, _d, p, r) {
    for (let k = 0; k < 3; k++) {
      const [ox, oz] = [(r() - 0.5) * 0.07, (r() - 0.5) * 0.07];
      const hex = k === 2 ? p.hex : k === 1 && p.hex % 3 === 0 ? p.hex : 0x2a2a2c;
      sk.set(ST.PANEL, hex === 0x1c1c1e ? 0x2a2a2c : hex).tube([ox, k * 0.28 + 0.01, oz], [ox, k * 0.28 + 0.14, oz], 0.29, 0.34, 9);
      sk.tube([ox, k * 0.28 + 0.14, oz], [ox, k * 0.28 + 0.28, oz], 0.34, 0.28, 9, k === 2 ? 1 : 0);
      if (k === 2) sk.set(ST.PANEL, 0x0c0c0e).disc([ox, 0.852, oz], [0, 1, 0], [1, 0, 0], 0.17, 8);
    }
  },
  board(sk, _d, p) {
    const w = p.w / 2;
    // On two legs with sandbags, arrows on both faces pointing the way (+x).
    for (const x of [-w * 0.7, w * 0.7]) {
      sk.set(ST.STEEL, 0x4a5054).box(x, 0.42, 0, 0.07, 0.84, 0.07);
      sk.box(x, 0.05, 0, 0.08, 0.07, 0.86);
      for (const s of [-1, 1]) sk.set(ST.CONC, 0xb09a70).box(x, 0.13, s * 0.3, 0.3, 0.13, 0.22);
    }
    const [y0, y1] = [0.74, 1.62];
    const dark = p.hex === 0xe8b820;
    const [bg, fg] = dark ? [0xe8b820, 0x1c1c1e] : [0xf0ece4, p.hex];
    sk.set(ST.PANEL, bg).box(0, (y0 + y1) / 2, 0, w * 2, y1 - y0, 0.05, 0);
    const n = Math.max(2, Math.round((w * 2) / 0.6));
    const m = (y0 + y1) / 2;
    const u = (2 * w) / n;
    for (const s of [-1, 1])
      for (let k = 0; k < n; k++) {
        const x = -w + (k + 0.12) * u;
        const [a, tip, z] = [u * 0.42, u * 0.36, s * 0.028];
        sk.set(ST.PANEL, fg);
        sk.poly([[x, y0 + 0.05, z], [x + a, y0 + 0.05, z], [x + a + tip, m, z], [x + tip, m, z]], [0, 0, s]);
        sk.poly([[x + tip, m, z], [x + a + tip, m, z], [x + a, y1 - 0.05, z], [x, y1 - 0.05, z]], [0, 0, s]);
      }
  },
  pallet(sk, _d, p, r) {
    // Three pallets lying on each other.
    for (let q = 0; q < 3; q++) {
      const y = q * 0.15;
      const hex = shade(p.hex, 0.82 + r() * 0.3);
      sk.set(ST.WOOD, shade(hex, 0.75));
      for (const x of [-0.5, 0, 0.5]) sk.box(x * p.w * 0.94, y + 0.055, 0, 0.1, 0.11, p.d, q ? 12 : 8);
      sk.set(ST.WOOD, hex).box(0, y + 0.128, 0, p.w, 0.036, p.d, 0);
    }
  },
  barrel(sk, _d, p) {
    sk.set(ST.STEEL, p.hex).tube([0, 0, 0], [0, p.h, 0], 0.29, 0.29, 9, 1);
    for (const y of [0.3, 0.6, 0.86]) sk.set(ST.STEEL, shade(p.hex, 0.75)).tube([0, y, 0], [0, y + 0.035, 0], 0.31, 0.31, 9);
  },
  'barrel-down'(sk, _d, p) {
    sk.set(ST.STEEL, p.hex).tube([-0.44, 0.29, 0], [0.44, 0.29, 0], 0.29, 0.29, 9, 3);
    for (const x of [-0.3, 0, 0.3]) sk.set(ST.STEEL, shade(p.hex, 0.75)).tube([x, 0.29, 0], [x + 0.035, 0.29, 0], 0.31, 0.31, 9);
  },
  box(sk, _d, p) {
    sk.set(ST.PANEL, p.hex).box(0, p.h / 2, 0, p.w, p.h - 0.01, p.d);
    // Brown tape over the lid and down its sides.
    sk.set(ST.PANEL, shade(p.hex, 0.72)).box(0, p.h / 2, 0, 0.07, p.h + 0.004, p.d + 0.008);
  },
  crate(sk, _d, p) {
    const [w, h] = [p.w, p.h];
    sk.set(ST.WOOD, p.hex).box(0, h / 2, 0, w * 0.94, h * 0.97, w * 0.94);
    sk.set(ST.WOOD, shade(p.hex, 0.7));
    for (const y of [0.05, h - 0.06]) sk.box(0, y, 0, w, 0.1, w, y > 0.1 ? 0 : 8);
    for (const x of [-1, 1]) for (const z of [-1, 1]) sk.box(x * w * 0.46, h / 2, z * w * 0.46, 0.09, h - 0.02, 0.09, 12);
  },
  sack(sk, _d, p) {
    const [a, b] = [p.w / 2, p.d / 2];
    sk.set(ST.CONC, p.hex).box(0, 0.12, 0, a * 1.7, 0.24, b * 1.9);
    for (const s of [-1, 1]) sk.poly([[s * a * 0.85, 0.02, -b * 0.8], [s * a * 0.85, 0.02, b * 0.8], [s * a, 0.12, b * 0.7], [s * a, 0.12, -b * 0.7]], [s, -0.3, 0]);
  },
  panel(sk, dec, p, r) {
    sk.set(ST.PANEL, p.hex).box(0, p.h / 2, 0, p.w - 0.02, p.h - 0.01, 0.04, 0);
    sk.set(ST.WOOD, 0x9a7a54);
    for (const x of [-0.45, 0.45]) sk.box(x * p.w, p.h / 2, -0.05, 0.06, p.h, 0.06, 0);
    if (p.k === 'panel') sk.box(0, 0.03, -0.05, p.w, 0.06, 0.4);
    else if (r() < 0.4) dec.set(0, 0xffffff).picture([-0.4, p.h * 0.5, 0.03], [0.8, 0, 0], [0, 0.2, 0], [0, 0, 1], PIC.DANGER);
  },
};
PIECES['panel-top'] = PIECES.panel;
Object.assign(PIECES, QUAY_PIECES);
PIECES.railing = (sk, _d, p) => {
  const dy = p.seed / 1000;
  const c = (x: number, y: number): V => [x, y + (dy * x) / p.w, 0];
  const w = p.w / 2;
  sk.set(ST.STEEL, p.hex);
  sk.beam(c(-w + 0.03, 0), c(-w + 0.03, 1.1), 0.07);
  for (const y of [1.08, 0.58]) sk.beam(c(-w, y), c(w, y), 0.06);
};

/** The same from afar: a box or two of its colour. */
export function drawFar(sk: Skin, p: WorksPiece): void {
  if (QUAY_FAR[p.k]) return QUAY_FAR[p.k](sk, p);
  if (p.k === 'berm') {
    const [a, b] = p.joints ?? [null, null];
    bank(sk.at(p.x, p.y, p.z, p.rot), p.w, p.h, p.d, p.x, p.z, p.rot, -p.seed / 1000, a, b, shade(p.hex, 0.95), false);
    sk.at();
    return;
  }
  const hex = { concrete: p.hex || 0xaaa69a, rail: 0xa8aeae, tires: 0x343436, board: p.hex, cone: 0xe85a1c }[p.k] ?? p.hex;
  const y = p.k === 'rail' || p.k === 'railing' || p.k === 'board' ? p.h * 0.5 : 0;
  sk.at(p.x, p.y, p.z, p.rot);
  sk.set(ST.PANEL, hex).box(0, (p.h + y) / 2, 0, p.w, p.h - y, p.k === 'concrete' ? 0.3 : p.d * 0.8, y ? 0 : 8);
  sk.at();
}

/** Draws one piece where it stands. */
export function drawPiece(sk: Skin, dec: Skin, p: WorksPiece): void {
  sk.at(p.x, p.y, p.z, p.rot);
  dec.at(p.x, p.y, p.z, p.rot);
  PIECES[p.k](sk, dec, p, stream(p.seed, 0x2f11));
  sk.at();
  dec.at();
}
