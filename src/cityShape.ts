// Flat shapes the city is cut from: convex polygons on the map, with a note on
// every edge that survives cutting. Seen from outside, an edge runs from left to
// right, so its outward normal is (-dz, dx); such a ring faces up when drawn.

/** A corner, and the note of the edge that starts here. */
export interface Corner {
  x: number;
  z: number;
  /** What the edge from here to the next corner is: FRONT, or 0. */
  t: number;
}
export type Shape = Corner[];
export type Pt = [number, number];

/** The edge on the street the lot belongs to. */
export const FRONT = 1;

export function area(p: Shape): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    s += a.x * b.z - b.x * a.z;
  }
  return -s / 2;
}

export function centre(p: Shape): Pt {
  let [x, z, k] = [0, 0, 0];
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    const w = a.x * b.z - b.x * a.z;
    x += (a.x + b.x) * w;
    z += (a.z + b.z) * w;
    k += w * 3;
  }
  return Math.abs(k) < 1e-9 ? [p[0].x, p[0].z] : [x / k, z / k];
}

/** What of `p` lies behind the line through (x, z) with normal (nx, nz); the cut edge is noted `t`. */
export function clip(p: Shape, x: number, z: number, nx: number, nz: number, t = 0): Shape {
  const out: Shape = [];
  const d = p.map((c) => (c.x - x) * nx + (c.z - z) * nz);
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length;
    const [a, b] = [p[i], p[j]];
    const [da, db] = [d[i], d[j]];
    if (da <= 1e-7) out.push(da > -1e-7 && db > 1e-7 ? { ...a, t } : a);
    if ((da < -1e-7 && db > 1e-7) || (da > 1e-7 && db < -1e-7)) {
      const f = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, t: db > 0 ? t : a.t });
    }
  }
  // (No edges of a few millimetres.)
  const kept = out.filter((c, i) => {
    const n = out[(i + 1) % out.length];
    return Math.hypot(n.x - c.x, n.z - c.z) > 0.01;
  });
  return kept.length > 2 ? kept : [];
}

/** A box: its middle, the way its front looks, half its width and half its depth. */
export function box(x: number, z: number, nx: number, nz: number, half: number, deep: number): Shape {
  const at = (u: number, o: number, t: number): Corner => ({ x: x + nx * o + nz * u, z: z + nz * o - nx * u, t });
  return [at(-half, deep, FRONT), at(half, deep, 0), at(half, -deep, 0), at(-half, -deep, 0)];
}

export interface Edge {
  x: number;
  z: number;
  nx: number;
  nz: number;
  half: number;
  t: number;
}
export function edges(p: Shape): Edge[] {
  return p.map((a, i) => {
    const b = p[(i + 1) % p.length];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const l = Math.hypot(dx, dz) || 1;
    return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, nx: -dz / l, nz: dx / l, half: l / 2, t: a.t };
  });
}

/** How far two shapes are apart along the best line between them (negative: they overlap by so much). */
export function gap(a: Shape, b: Shape): number {
  let best = -Infinity;
  for (const [p, q] of [[a, b], [b, a]])
    for (let i = 0; i < p.length; i++) {
      const [c, d] = [p[i], p[(i + 1) % p.length]];
      const l = Math.hypot(d.x - c.x, d.z - c.z) || 1;
      const [nx, nz] = [-(d.z - c.z) / l, (d.x - c.x) / l];
      let near = Infinity;
      for (const o of q) near = Math.min(near, (o.x - c.x) * nx + (o.z - c.z) * nz);
      if (near > best) best = near;
    }
  return best;
}

/** Metres from a point to the shape: negative inside. */
export function off(p: Shape, x: number, z: number): number {
  let most = -Infinity;
  let near = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    const [dx, dz] = [b.x - a.x, b.z - a.z];
    const l = Math.hypot(dx, dz) || 1;
    most = Math.max(most, ((x - a.x) * -dz + (z - a.z) * dx) / l);
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (l * l)));
    near = Math.min(near, Math.hypot(a.x + dx * t - x, a.z + dz * t - z));
  }
  return most <= 0 ? most : near;
}

/** `p` cut back by the one edge of `by` that leaves the most of it. */
export function carve(p: Shape, by: Shape, spare = 0): Shape {
  let best: Shape = [];
  let most = 0;
  for (const e of edges(by)) {
    const q = clip(p, e.x + e.nx * spare, e.z + e.nz * spare, -e.nx, -e.nz);
    if (q.length < 3) continue;
    const a = area(q);
    if (a > most) [most, best] = [a, q];
  }
  return best;
}

/** All edges moved in by `d`; empty if nothing is left. Edges keep their notes. */
export function inset(p: Shape, d: number): Shape {
  let q = p;
  for (const e of edges(p)) {
    q = clip(q, e.x - e.nx * d, e.z - e.nz * d, e.nx, e.nz, e.t);
    if (q.length < 3) return [];
  }
  return q;
}

/** The smallest convex ring round some points. */
export function hull(pts: Pt[]): Shape {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Pt[]): Pt[] => {
    const h: Pt[] = [];
    for (const q of list) {
      while (h.length > 1) {
        const [a, b] = [h[h.length - 2], h[h.length - 1]];
        // (Turning the way the rings here run.)
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) < -1e-6) break;
        h.pop();
      }
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(s), ...half([...s].reverse())].map(([x, z]) => ({ x, z, t: 0 }));
}

/** Shapes by place. */
export class Places<T> {
  private cells = new Map<number, { p: Shape; v: T }[]>();
  constructor(private size = 24) {}

  private *keys(p: Shape, pad: number): Generator<number> {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const c of p) [x0, x1, z0, z1] = [Math.min(x0, c.x), Math.max(x1, c.x), Math.min(z0, c.z), Math.max(z1, c.z)];
    const S = this.size;
    for (let i = Math.floor((x0 - pad) / S); i <= Math.floor((x1 + pad) / S); i++) for (let j = Math.floor((z0 - pad) / S); j <= Math.floor((z1 + pad) / S); j++) yield (i + 5000) * 10000 + j + 5000;
  }

  add(p: Shape, v: T): void {
    const e = { p, v };
    for (const k of this.keys(p, 0)) {
      const c = this.cells.get(k);
      if (c) c.push(e);
      else this.cells.set(k, [e]);
    }
  }

  /** Everything whose cells `p`, grown by `pad`, touches. */
  near(p: Shape, pad = 0): Set<{ p: Shape; v: T }> {
    const out = new Set<{ p: Shape; v: T }>();
    for (const k of this.keys(p, pad)) for (const e of this.cells.get(k) ?? []) out.add(e);
    return out;
  }

  /** Everything overlapping `p` by more than `by`. */
  hits(p: Shape, by = 0.02): { p: Shape; v: T }[] {
    return [...this.near(p)].filter((e) => gap(p, e.p) < -by);
  }

  at(x: number, z: number): { p: Shape; v: T }[] {
    return this.cells.get((Math.floor(x / this.size) + 5000) * 10000 + Math.floor(z / this.size) + 5000) ?? [];
  }
}
