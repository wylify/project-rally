// The Baja Bug's windscreen and rear window: intact, cracked, then smashed.
//
// Both panes are one extra mesh (one draw call) that shares the shell's vertex
// buffers and only indexes the painted pane quads, so dents, scuffs and repair
// move the glass with the body for free. A stage change rewrites the pane's UVs
// into one atlas, shared by every bug: clean glass, a starburst, a smashed hole.
// The stages come from damage.ts (`windscreen` and `rearGlass`), as on the rally
// cars; BuggyWreck feeds them in and hands back the shards for debris.ts.
//
// ULTRA LOW: the mesh stays hidden until a pane is damaged (the shell's painted
// window is the intact look), and no shards are thrown.

import * as THREE from 'three';
import type { CarModel } from '../cars/model';
import { Wreck } from '../cars/wreck';
import type { Loose } from '../cars/wreck';
import type { Damage, PartState } from '../damage';
import { retroMaterial } from '../retro';

/** A run of the shell's vertices: [first, one past the last]. */
export type VertexRange = [number, number];
export interface PaneRanges {
  windscreen: VertexRange;
  rearGlass: VertexRange;
}

// Atlas layout, in pixels. A pane shows a WINDOW sized piece of it.
const SIZE = 256;
const WINDOW = { w: 160, h: 64 };
/** The starburst's area is bigger than a window, so it can be slid under it. */
const CRACK = { x: 128, y: 64, h: 128 };
const CLEAN_Y = 128;
const BROKEN_Y = 192;

let atlas: THREE.CanvasTexture | null = null;

function glassAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const ctx = c.getContext('2d')!;
  let n = 90210;
  const rnd = () => (n = (n * 16807) % 2147483647) / 2147483647;
  const line = (pts: [number, number][], width: number, style: string) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  const fill = (pts: [number, number][], style: string) => {
    ctx.fillStyle = style;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.fill();
  };
  /** Tinted glass, a little lighter towards the top where it mirrors the sky. */
  const tinted = (y: number, h: number) => {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#34587a');
    g.addColorStop(1, '#1d3249');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, SIZE, h);
  };

  // The starburst: a crushed middle, jagged rays and broken rings round them.
  tinted(0, CRACK.h);
  const rays: [number, number][] = [];
  for (let i = 0; i < 15; i++) {
    const a = ((i + rnd() * 0.6) / 15) * Math.PI * 2;
    rays.push([Math.cos(a), Math.sin(a)]);
    const pts: [number, number][] = [[CRACK.x, CRACK.y]];
    const reach = i % 3 ? 55 + rnd() * 45 : 140;
    for (let r = 12; r < reach; r += 14 + rnd() * 12) pts.push([CRACK.x + Math.cos(a) * r + rnd() * 6 - 3, CRACK.y + Math.sin(a) * r + rnd() * 6 - 3]);
    line(pts, i % 3 ? 1.2 : 1.8, 'rgba(214,232,246,0.85)');
  }
  for (const [r, a] of [[6, 0.95], [13, 0.8], [23, 0.65], [38, 0.45]]) {
    const ring = rays.map(([x, y]): [number, number] => {
      const k = r * (0.75 + rnd() * 0.5);
      return [CRACK.x + x * k, CRACK.y + y * k];
    });
    ring.forEach((p, i) => (r < 10 || rnd() > 0.25) && line([p, ring[(i + 1) % ring.length]], 1.1, `rgba(214,232,246,${a})`));
  }
  fill(rays.map(([x, y]) => [CRACK.x + x * (2 + rnd() * 4), CRACK.y + y * (2 + rnd() * 4)]), '#e6f2fc');

  // Clean glass with two slanting glints.
  tinted(CLEAN_Y, WINDOW.h);
  for (const [x, w, a] of [[28, 15, 0.75], [51, 5, 0.5]]) {
    fill([[x + 20, CLEAN_Y], [x + 20 + w, CLEAN_Y], [x + w, CLEAN_Y + WINDOW.h], [x, CLEAN_Y + WINDOW.h]], `rgba(132,178,214,${a})`);
  }

  // Smashed: a dark cabin with the seat backs low in it, and what is left of the
  // pane in the seal: big pieces in two corners, small splinters elsewhere.
  const at = (x: number, y: number): [number, number] => [x, BROKEN_Y + y];
  ctx.fillStyle = '#0d0e12';
  ctx.fillRect(0, BROKEN_Y, SIZE, WINDOW.h);
  ctx.fillStyle = '#1b1c24';
  for (const x of [30, 100]) ctx.fillRect(x, BROKEN_Y + 42, 28, WINDOW.h - 42);
  const shard = (pts: [number, number][]) => {
    fill(pts, '#2f5072');
    // Bright broken edges; the first side lies hidden in the seal.
    line(pts.slice(1).concat([pts[0]]), 1.2, '#b9d6ec');
  };
  shard([at(0, 64), at(0, 12), at(13, 30), at(11, 41), at(35, 46), at(30, 55), at(58, 64)]);
  shard([at(160, 0), at(160, 44), at(147, 29), at(150, 18), at(126, 15), at(118, 6), at(98, 0)]);
  shard([at(0, 0), at(34, 0), at(15, 6), at(9, 17), at(0, 9)]);
  shard([at(160, 64), at(121, 64), at(139, 56), at(143, 45), at(160, 55)]);
  for (let x = 38; x < 98; x += 9 + rnd() * 14) shard([at(x, 0), at(x + 5 + rnd() * 7, 0), at(x + rnd() * 8, 3 + rnd() * 9)]);
  for (let x = 60; x < 118; x += 9 + rnd() * 14) shard([at(x, 64), at(x + 5 + rnd() * 8, 64), at(x + rnd() * 9, 60 - rnd() * 10)]);

  atlas = new THREE.CanvasTexture(c);
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.generateMipmaps = false;
  atlas.minFilter = THREE.LinearFilter;
  return atlas;
}

const PANES = ['windscreen', 'rearGlass'] as const;
type PaneName = (typeof PANES)[number];

interface Pane {
  range: VertexRange;
  /** Across (0 left, +x) and up (0 foot) for each of its vertices. */
  st: [number, number][];
  /** Middle of the pane, car local. */
  at: THREE.Vector3;
  state: PartState;
  /** Where the starburst sits on it, set when it cracks. */
  hit: [number, number];
}

export class BuggyGlass {
  readonly mesh: THREE.Mesh;
  private uv: THREE.BufferAttribute;
  private panes: Record<PaneName, Pane>;
  private low: boolean;

  constructor(shell: THREE.Mesh, ranges: PaneRanges, low: boolean) {
    this.low = low;
    const src = shell.geometry;
    const position = src.getAttribute('position');
    this.uv = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
    const index: number[] = [];
    const pane = (range: VertexRange): Pane => {
      const box = new THREE.Box3();
      const p = new THREE.Vector3();
      for (let i = range[0]; i < range[1]; i++) {
        index.push(i);
        box.expandByPoint(p.fromBufferAttribute(position, i));
      }
      const st: [number, number][] = [];
      for (let i = range[0]; i < range[1]; i++) st.push([(box.max.x - position.getX(i)) / (box.max.x - box.min.x), (position.getY(i) - box.min.y) / (box.max.y - box.min.y)]);
      return { range, st, at: box.getCenter(new THREE.Vector3()).add(shell.position), state: 0, hit: [0.62, 0.5] };
    };
    this.panes = { windscreen: pane(ranges.windscreen), rearGlass: pane(ranges.rearGlass) };

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', position);
    geo.setAttribute('normal', src.getAttribute('normal'));
    geo.setAttribute('color', src.getAttribute('color'));
    geo.setAttribute('uv', this.uv);
    geo.setIndex(index);
    geo.boundingSphere = src.boundingSphere?.clone() ?? null;
    const mat = retroMaterial({ map: glassAtlas(), texGain: 1, reflect: 0.2, spec: 0.35, gloss: 70 });
    // The same corners as the painted window underneath: draw in front of it.
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -4;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'screens';
    shell.add(this.mesh);
    this.reset();
  }

  /** Brings the panes in line with `d`. Returns the glass that just smashed. */
  apply(d: Damage): Loose[] {
    const loose: Loose[] = [];
    for (const name of PANES) {
      const pane = this.panes[name];
      const next = d.part(name);
      if (next === pane.state) continue;
      if (next === 1) pane.hit = impact(d, pane.at);
      if (next === 2 && !this.low) loose.push({ mesh: null, at: pane.at.clone(), glass: true });
      pane.state = next;
      this.draw(pane);
    }
    this.show();
    return loose;
  }

  reset(): void {
    for (const name of PANES) {
      this.panes[name].state = 0;
      this.draw(this.panes[name]);
    }
    this.show();
  }

  private show(): void {
    this.mesh.visible = !this.low || PANES.some((name) => this.panes[name].state > 0);
  }

  private draw(pane: Pane): void {
    const { state, hit } = pane;
    // Top left of the window on the atlas.
    const x = state === 1 ? CRACK.x - hit[0] * WINDOW.w : 0;
    const y = state === 1 ? CRACK.y - (1 - hit[1]) * WINDOW.h : state ? BROKEN_Y : CLEAN_Y;
    pane.st.forEach(([s, t], i) => {
      // Half a texel in, so the neighbouring picture never shows.
      this.uv.setXY(pane.range[0] + i, (x + 0.5 + s * (WINDOW.w - 1)) / SIZE, 1 - (y + 0.5 + (1 - t) * (WINDOW.h - 1)) / SIZE);
    });
    this.uv.needsUpdate = true;
  }
}

/** Where the starburst goes: towards the side, top or foot nearest the blow. */
function impact(d: Damage, at: THREE.Vector3): [number, number] {
  let best: { x: number; y: number } | null = null;
  let score = 0;
  for (const q of d.dents) {
    const s = q.depth / (0.4 + Math.hypot(q.x - at.x, q.y - at.y, q.z - at.z));
    if (s > score) {
      score = s;
      best = q;
    }
  }
  if (!best) return [0.62, 0.5];
  const across = Math.abs(best.x) < 0.1 ? 0.62 : THREE.MathUtils.clamp(0.5 - best.x * 0.6, 0.2, 0.8);
  return [across, best.y > 0.55 ? 0.72 : 0.3];
}

/** The rally cars' Wreck, plus the bug's two screens. */
export class BuggyWreck extends Wreck {
  private glass: BuggyGlass;

  constructor(model: { glazing: BuggyGlass }) {
    // Wreck is typed for CarModel but only uses `parts` and `setLamps`.
    super(model as unknown as CarModel);
    this.glass = model.glazing;
  }

  override apply(d: Damage): Loose[] {
    return [...super.apply(d), ...this.glass.apply(d)];
  }

  override repair(): void {
    super.repair();
    this.glass.reset();
  }
}
