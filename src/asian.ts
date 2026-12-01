// Layout of the East Asian landmarks: a walled temple courtyard and a little
// roadside market. Pure data in world space, shared by the stage and endless
// road (for colliders) and by the meshes (to draw them).

import type { Landmark } from './features';
import type { Obstacle } from './stage';

export interface Hall {
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  h: number;
}

export interface Seg {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface TemplePlan {
  halls: Hall[];
  walls: Seg[];
  /** The gateway in the front wall. */
  gate: Seg;
  burner: { x: number; z: number };
}

/** Local (x, z) of a landmark into the world (its +z faces `rot`). */
function toWorld(m: Landmark, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(m.rot);
  const s = Math.sin(m.rot);
  return { x: m.x + lx * c + lz * s, z: m.z - lx * s + lz * c };
}

/** A main hall at the back of a walled court, a hall down each side, a gate in front (facing +z). */
export function templePlan(m: Landmark): TemplePlan {
  const at = (lx: number, lz: number) => toWorld(m, lx, lz);
  const hall = (lx: number, lz: number, turn: number, w: number, d: number, h: number): Hall => ({ ...at(lx, lz), rot: m.rot + turn, w, d, h });
  const halls = [hall(0, -6, 0, 14, 9, 4.8), hall(-11.5, 4, Math.PI / 2, 8, 6, 3.6), hall(11.5, 4, -Math.PI / 2, 8, 6, 3.6)];
  const X = 17;
  const Z0 = -14;
  const Z1 = 15;
  const G = 3.4;
  const seg = (ax: number, az: number, bx: number, bz: number): Seg => {
    const a = at(ax, az);
    const b = at(bx, bz);
    return { x0: a.x, z0: a.z, x1: b.x, z1: b.z };
  };
  const walls = [seg(-X, Z0, X, Z0), seg(X, Z0, X, Z1), seg(-X, Z1, -X, Z0), seg(-X, Z1, -G, Z1), seg(G, Z1, X, Z1)];
  return { halls, walls, gate: seg(-G, Z1, G, Z1), burner: at(0, 5) };
}

export interface MarketPlan {
  stalls: Hall[];
  /** A lantern string along the front of the stalls. */
  lanterns: Seg;
}

/** A row of stalls along local x, facing +z (the road). */
export function marketPlan(m: Landmark): MarketPlan {
  const n = 4 + (m.seed % 3);
  const stalls: Hall[] = [];
  const span = n * 3.6;
  for (let k = 0; k < n; k++) {
    const p = toWorld(m, -span / 2 + 1.8 + k * 3.6, 0);
    stalls.push({ ...p, rot: m.rot, w: 3.0 + ((m.seed >> k) % 3) * 0.2, d: 2.2, h: 2.4 });
  }
  const a = toWorld(m, -span / 2 - 0.5, 2.2);
  const b = toWorld(m, span / 2 + 0.5, 2.2);
  return { stalls, lanterns: { x0: a.x, z0: a.z, x1: b.x, z1: b.z } };
}

/** What the car runs into at an East Asian landmark (a pagoda, temple or market). */
export function asianSolids(m: Landmark): Obstacle[] {
  const out: Obstacle[] = [];
  const box = (h: Hall, padW = 0, padD = 0): Obstacle => ({
    x: h.x,
    z: h.z,
    r: Math.min(h.w, h.d) / 2,
    kind: 'house',
    scale: 1,
    box: { cx: h.x, cz: h.z, ux: Math.cos(h.rot), uz: -Math.sin(h.rot), hw: h.w / 2 + padW, hd: h.d / 2 + padD },
  });
  const line = (s: Seg, r: number, step: number) => {
    const L = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
    for (let t = 0; t <= L; t += step) out.push({ x: s.x0 + ((s.x1 - s.x0) * t) / L, z: s.z0 + ((s.z1 - s.z0) * t) / L, r, kind: 'wall', scale: 1, h: 2.6 });
  };
  if (m.kind === 'pagoda') {
    out.push(box({ x: m.x, z: m.z, rot: m.rot, w: 9.5, d: 9.5, h: 20 }));
  } else if (m.kind === 'temple') {
    const p = templePlan(m);
    for (const h of p.halls) out.push(box(h, 1, 2.4));
    for (const w of p.walls) line(w, 0.5, 1.6);
    for (const e of [{ x: p.gate.x0, z: p.gate.z0 }, { x: p.gate.x1, z: p.gate.z1 }]) out.push({ ...e, r: 0.45, kind: 'house', scale: 1 });
    out.push({ ...p.burner, r: 0.8, kind: 'house', scale: 1 });
  } else if (m.kind === 'market') {
    const p = marketPlan(m);
    for (const s of p.stalls) out.push(box(s));
    for (const e of [{ x: p.lanterns.x0, z: p.lanterns.z0 }, { x: p.lanterns.x1, z: p.lanterns.z1 }]) out.push({ ...e, r: 0.15, kind: 'post', scale: 1 });
  }
  return out;
}
