// What the car can knock over in the era-2 towns. Each thing is drawn into the
// stretch's merged meshes as before; its run of vertices is noted, and on a hit
// knock.ts collapses that run and throws a loose copy (no extra draw calls while
// it stands). Utility poles take their wires down with them. Temple and shrine
// things (torii, lanterns, komainu, hokora, censers, walls) and buildings are
// not listed, and keep their colliders.

import type * as THREE from 'three';
import { knock, registerKnockKind } from './knock';
import type { Plot } from './fabric';
import { isPostBox } from './nipponFixtures';
import type { GB } from './structures';
import type { PropPart } from './townKit';
import { LOOSE_PROPS, toWorld } from './townKit';
import type { Kit } from './townKitMesh';

// mass sets the speed lost (share = 1.3 m / (car + m), at most half) unless `loss` does, fling how far it is thrown.
// (A pole snaps at its foot: it costs a good part of the speed, not half of it.)
registerKnockKind('utilityPole', { r: 0.22, h: 8.4, mass: 700, fling: 0.12, dent: 0.55, topple: true, loss: 0.2 });
registerKnockKind('gaslamp', { r: 0.14, h: 3.7, mass: 80, fling: 0.4, dent: 0.35 });
registerKnockKind('vending', { r: 0.5, h: 1.84, mass: 400, fling: 0.18, dent: 0.55 });
registerKnockKind('postbox', { r: 0.25, h: 1.4, mass: 110, fling: 0.35 });
registerKnockKind('mailbox', { r: 0.15, h: 1.35, mass: 12, fling: 0.9 });
registerKnockKind('bikeRack', { r: 0.7, h: 2.1, mass: 90, fling: 0.45 });
registerKnockKind('bike', { r: 0.4, h: 1.05, mass: 16, fling: 0.9 });
registerKnockKind('guardRail', { r: 0.2, h: 0.85, mass: 55, fling: 0.45 });
registerKnockKind('paysign', { r: 0.25, h: 3.1, mass: 70, fling: 0.45 });
registerKnockKind('signPole', { r: 0.2, h: 2.7, mass: 30, fling: 0.7 });
registerKnockKind('mirror', { r: 0.18, h: 3.4, mass: 35, fling: 0.6 });
registerKnockKind('bin', { r: 0.4, h: 1.05, mass: 14, fling: 1.15 });
registerKnockKind('crate', { r: 0.5, h: 0.9, mass: 25, fling: 0.9 });
registerKnockKind('aboard', { r: 0.3, h: 0.95, mass: 6, fling: 1.2 });
registerKnockKind('pots', { r: 0.35, h: 0.7, mass: 9, fling: 1.1 });
registerKnockKind('pallet', { r: 0.6, h: 0.6, mass: 20, fling: 0.9 });
registerKnockKind('marketStall', { r: 1.0, h: 2.5, mass: 130, fling: 0.35 });
registerKnockKind('barrier', { r: 0.25, h: 1.05, mass: 18, fling: 0.95 });
registerKnockKind('barrierCone', { r: 0.22, h: 0.6, mass: 3, fling: 1.25 });

interface Run {
  g: GB;
  start: number;
  count: number;
}

export class LooseList {
  private items: { kind: string; x: number; y: number; z: number; rot: number; runs: Run[] }[] = [];
  private wires: { a: End; b: End; runs: Run[] }[] = [];

  private record(builders: GB[], draw: () => void): Run[] {
    const from = builders.map((g) => g.pos.length / 3);
    draw();
    return builders.map((g, i) => ({ g, start: from[i], count: g.pos.length / 3 - from[i] })).filter((r) => r.count > 0);
  }

  mark(kind: string, x: number, y: number, z: number, rot: number, builders: GB[], draw: () => void): void {
    const runs = this.record(builders, draw);
    if (runs.length) this.items.push({ kind, x, y, z, rot, runs });
  }

  wire(a: End, b: End, builders: GB[], draw: () => void): void {
    const runs = this.record(builders, draw);
    if (runs.length) this.wires.push({ a, b, runs });
  }

  /** Once the builders are meshes (at the origin of `owner`): hands everything to the knock system. */
  register(owner: THREE.Object3D, meshes: Map<GB, THREE.Mesh>, ground: (x: number, z: number) => number): void {
    const parts = (runs: Run[]) => runs.flatMap((r) => {
      const mesh = meshes.get(r.g);
      return mesh ? [{ mesh, index: -1, range: { start: r.start, count: r.count } }] : [];
    });
    for (const w of this.wires) for (const p of parts(w.runs)) knock.wire(owner, p.mesh, p.range, w.a, w.b, ground);
    for (const it of this.items) knock.add(owner, it.kind, { x: it.x, y: it.y, z: it.z, rot: it.rot, s: 1 }, parts(it.runs));
  }
}

/** One end of a wire: where it is, and whether it hangs on a pole. */
export interface End {
  x: number;
  y: number;
  z: number;
  pole?: number;
}

const builders = (k: Kit): GB[] => [k.gb, k.win, k.metal];

/**
 * Draws one knockable thing at (x, y, z) turned `rot`. `draw` draws it round its
 * own origin (the builders are posed for it), unless `posed`: it poses them itself.
 */
export function knockable(k: Kit, kind: string, x: number, y: number, z: number, rot: number, draw: () => void, posed = false): void {
  if (!posed) for (const g of builders(k)) g.at(x, y, z, rot);
  if (!k.loose) return draw();
  k.loose.mark(kind, x, y, z, rot, builders(k), draw);
}

export function looseWire(k: Kit, a: End, b: End, draw: () => void): void {
  if (!k.loose) return draw();
  k.loose.wire(a, b, builders(k), draw);
}

/** A plot prop: knockable ones are noted, rows of them as one piece each. */
export function looseProp(k: Kit, p: Plot, q: PropPart, draw: (k: Kit, p: Plot, q: PropPart) => void): void {
  const kind = LOOSE_PROPS[q.kind];
  if (!kind) return draw(k, p, q);
  // A run of rail or a bank of machines comes apart where it is struck.
  const step = q.kind === 'rail' ? 2 : q.kind === 'vend' ? 1 : 0;
  const n = step ? Math.max(1, Math.round(q.w / step)) : 1;
  for (let i = 0; i < n; i++) {
    const piece = n === 1 ? q : { ...q, w: q.w / n, lx: q.lx - q.w / 2 + ((i + 0.5) * q.w) / n, seed: q.seed + i };
    const c = toWorld(p.x, p.z, p.rot, piece.lx, piece.lz);
    // (The red post box is the heavy one of the two kinds of mailbox.)
    knockable(k, q.kind === 'mailbox' && isPostBox(q.seed) ? 'postbox' : kind, c.x, p.y + 0.03, c.z, p.rot, () => draw(k, p, piece), true);
  }
}
