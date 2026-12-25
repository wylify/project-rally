// The industrial hooks of the town kit (WP3): what each plot of Rust Yards and
// Docklands looks like. Brick terraces for the workers' estates, sheds with
// saw-tooth roofs, roller doors and loading bays for the warehouses, big
// halls (and the blast furnace) for the steelworks, round tanks for the tank
// farm, a forecourt for the gas station, scrap heaps and magnet cranes,
// wagons on sidings, ships on blocks; rust, broken windows and graffiti
// everywhere; sodium lamps and rack pipes. Each hook keeps the footprint the
// kit's colliders use (townKit.ts `layoutPlot`).

import { SURF } from './atlas';
import type { Link, Plot, Pole } from './fabric';
import { rope } from './highlandMesh';
import type { P3 } from './highlandMesh';
import { stream } from './noise';
import { SHEET, RUST, SAFETY, PAINT, bar, frustum, mul, weather } from './industryParts';
import type { Fx } from './industryParts';
import { marketStall, slabCanopy, wallAwning } from './awnings';
import { dockOf, furnacePlot } from './industryPlots';
import { LINK_TOP } from './linkEnds';
import { knockable } from './looseProps';
import { drawPlotDock, drawPlotSite, plotChimney, plotFurnace, plotSite, terraceHouse } from './industryKit';
import type { KitPen } from './industryKit';
import { passLamp } from './passLights';
import { GB } from './structures';
import { layoutPlot, linkSupports, toWorld } from './townKit';
import type { BuildingPart, PlotLayout, PropPart } from './townKit';
import { DEFAULT_HOOKS, tube } from './townKitMesh';
import type { Kit, TownHooks, V3 } from './townKitMesh';

const TOWN_SALT = 0x7d2b91c3;

/** The stretch being drawn: its smoke and its glow go here. Set by `Industry.build` around `buildTown`. */
let fx: Fx | null = null;
export function drawInto(f: Fx | null, kit: KitPen | null = null): void {
  fx = f;
  pen = kit;
}
/** The factory kit's skins of that stretch. */
let pen: KitPen | null = null;

const rnd = (r: () => number, a: number, b: number) => a + r() * (b - a);
const pick = <T>(r: () => number, a: T[]): T => a[Math.floor(r() * a.length)];

// ------------------------------------------------------------------ workers' houses

function terrace(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { pots } = terraceHouse(pen!, p, bp, full);
  const { gb, win, night } = k;
  const r = stream(bp.seed, TOWN_SALT);
  if (!full) return;
  for (const [x, y, z] of pots) if (fx && fx.smoke.length < 5 && r() < 0.15 && !night) fx.smoke.push({ x, y, z, r: 0.3, kind: 'smoke' });
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  const { w, d } = bp;
  // A corner shop now and then: shop window, awning and a lit sign.
  if (p.row === 0 && r() < 0.1 && w >= 7.5) {
    wallAwning(gb, 0, 3.05, d / 2, w - 1.0, 1.25, pick(r, [0x2a6a8a, 0x8a2a2a, 0x3a6a4a]));
    win.surf = SURF.GLASS;
    win.quad([-w / 2 + 0.7, 0.7, d / 2 + 0.06], [w / 2 - 0.7, 0.7, d / 2 + 0.06], [w / 2 - 0.7, 2.5, d / 2 + 0.06], [-w / 2 + 0.7, 2.5, d / 2 + 0.06], night ? 0xffe0a0 : 0x4a5c68);
    win.box(0, 3.6, d / 2 + 0.1, w * 0.6, 0.55, 0.1, night ? 0xffa030 : 0xd8c070);
  }
  // Washing on a line between two posts in the front yard.
  if (r() < 0.22 && p.row === 0) {
    const z = d / 2 + 1.6;
    gb.surf = SURF.STEEL;
    for (const sx of [-1, 1]) gb.box(sx * (w / 2 - 0.5), 0.9, z, 0.07, 1.8, 0.07, 0x5a5c60);
    rope(gb, { x: -w / 2 + 0.5, y: 1.75, z }, { x: w / 2 - 0.5, y: 1.75, z }, 0.15, 0.03, 0xd8d4c8, 4);
    gb.surf = SURF.PLASTER;
    for (let i = 0; i < 4; i++) {
      const x = -w / 2 + 1.1 + i * ((w - 2.2) / 3);
      gb.quad([x - 0.3, 1.0, z], [x + 0.3, 1.0, z], [x + 0.3, 1.7, z], [x - 0.3, 1.7, z], PAINT[Math.floor(r() * PAINT.length)]);
    }
  }
}

// ------------------------------------------------------------------ sheds and halls (siteKit.ts)

function shed(p: Plot, bp: BuildingPart, full: boolean): void {
  drawPlotSite(pen!, plotSite(p, bp), full);
}

function steelHall(p: Plot, bp: BuildingPart, full: boolean): void {
  if (furnacePlot(p, bp)) return plotFurnace(pen!, p, bp, fx?.smoke ?? []);
  const b = plotSite(p, bp);
  drawPlotSite(pen!, b, full);
  const r = stream(bp.seed, TOWN_SALT + 1);
  if (b.w > 20 && b.d > 12 && r() < 0.45) plotChimney(pen!, b, r, fx?.smoke ?? []);
}

// ------------------------------------------------------------------ tank farm

function tankFarm(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb } = k;
  const r = stream(bp.seed, TOWN_SALT + 2);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  const { w, d } = bp;
  // A bund wall round the plot, and one or two tanks inside it.
  gb.surf = SURF.CONCRETE;
  const bh = 1.1;
  gb.box(0, bh / 2, d / 2 - 0.25, w, bh, 0.5, 0x8a8a84, 0x9a9a94);
  gb.box(0, bh / 2, -d / 2 + 0.25, w, bh, 0.5, 0x8a8a84, 0x9a9a94);
  gb.box(w / 2 - 0.25, bh / 2, 0, 0.5, bh, d - 1, 0x8a8a84, 0x9a9a94);
  gb.box(-w / 2 + 0.25, bh / 2, 0, 0.5, bh, d - 1, 0x8a8a84, 0x9a9a94);
  gb.surf = SURF.GRAIN;
  gb.box(0, 0.04, 0, w - 1, 0.08, d - 1, 0x4a463e);
  const D = Math.min(Math.min(w, d) - 3, 20);
  if (D < 5) return;
  const two = w > D * 2.1 + 3;
  const tanks = two ? [-w * 0.25, w * 0.25] : [0];
  const tankH = rnd(r, 8, 14);
  const hex = pick(r, [0xc8c8c4, 0xb8bcc0, 0xd8d4c8, 0x9aa4a8, 0xb4402a]);
  for (const tx of tanks) {
    const R = Math.min(D, two ? w * 0.4 : D) / 2;
    gb.surf = SURF.METAL;
    frustum(gb, tx, 0, R, R, 0.1, tankH, hex, 18);
    gb.surf = SURF.STEEL;
    // Horizontal weld seams and a wind girder at the top.
    for (let y = 2.4; y < tankH; y += 2.4) frustum(gb, tx, 0, R + 0.03, R + 0.03, y, y + 0.1, mul(hex, 0.7), 18);
    frustum(gb, tx, 0, R + 0.5, R + 0.5, tankH - 0.7, tankH - 0.5, 0x6a6e72, 18);
    // The roof: a shallow cone with a vent.
    gb.surf = SURF.METAL;
    frustum(gb, tx, 0, R + 0.1, 0.4, tankH, tankH + R * 0.12, mul(hex, 0.8), 18, mul(hex, 0.75));
    gb.cylinder(tx + R * 0.25, 0, 0.35, tankH + R * 0.1, tankH + 1.1, 0x6a6e72, 0.3, 0x5a5e62, 6);
    // A spiral stair up the side, a pipe and a valve at the foot.
    if (full) {
      gb.surf = SURF.STEEL;
      const steps = 22;
      for (let s = 0; s < steps; s++) {
        const a = -1.0 + (s / steps) * 3.6;
        const y = 0.3 + (s / steps) * (tankH - 0.6);
        gb.box(tx + Math.cos(a + 1.5) * (R + 0.45), y, Math.sin(a + 1.5) * (R + 0.45), 0.9, 0.1, 0.5, 0x7a7e82);
      }
      gb.cylinder(tx - R * 0.6, d / 2 - 0.9, 0.2, 0.2, 1.3, 0x3a5a8a, 0, 0, 8);
      gb.box(tx, 0.8, R + 0.6, 0.35, 0.35, 2.5, 0x8a8a8e);
    }
  }
  // Steam from a vent now and then.
  if (fx && full && r() < 0.18 && fx.smoke.length < 5) fx.smoke.push({ x: c.x, y: p.y + tankH + 3, z: c.z, r: 0.5, kind: 'steam' });
  // The flare stack on one in several: a slim tower and a lit flame.
  if (r() < 0.16 && w > 18) {
    const fxp = w / 2 - 2;
    gb.surf = SURF.STEEL;
    frustum(gb, fxp, -d / 2 + 2, 0.5, 0.3, 0, 42, 0x8a8a8e, 8);
    for (let y = 4; y < 42; y += 5) frustum(gb, fxp, -d / 2 + 2, 0.55, 0.55, y, y + 0.1, 0x4a4c50, 8);
    if (fx) {
      const q = toWorld(c.x, c.z, p.rot, fxp, -d / 2 + 2);
      fx.glow.at(q.x, p.y + 42, q.z, 0);
      fx.glow.surf = SURF.GRAIN;
      fx.glow.cylinder(0, 0, 0.45, 0.3, 1.2, 0xff8a20, 2.6, 0xffd060, 6);
      fx.smoke.push({ x: q.x, y: p.y + 45, z: q.z, r: 0.5, kind: 'flare' });
      if (k.night) k.win.box(q.x, p.y + 42.6, q.z, 1.0, 1.0, 1.0, 0xff9a30);
    }
  }
}

// ------------------------------------------------------------------ gas station and the fish market

function shop(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb, win, night } = k;
  const r = stream(bp.seed, TOWN_SALT + 3);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  const { w, d } = bp;
  const h = Math.min(bp.h, 4.2);
  const brand = pick(r, [0xd0302a, 0x2a6ab0, 0x2a8a4a, 0xe0a020]);
  gb.surf = SURF.PLASTER;
  gb.box(0, h / 2, 0, w, h, d, 0xd8d6cc);
  gb.surf = SURF.CONCRETE;
  gb.box(0, h + 0.2, 0, w + 0.3, 0.4, d + 0.3, 0x8a8a8c, 0x6a6c6e);
  gb.box(0, h - 0.5, d / 2 + 0.06, w + 0.1, 0.9, 0.06, brand);
  if (!full) return;
  win.surf = SURF.GLASS;
  win.quad([-w / 2 + 0.6, 0.4, d / 2 + 0.05], [w / 2 - 0.6, 0.4, d / 2 + 0.05], [w / 2 - 0.6, h - 1.2, d / 2 + 0.05], [-w / 2 + 0.6, h - 1.2, d / 2 + 0.05], night ? 0xfff0c0 : 0x3a4c58);
  // A lit board on the roof and a canopy over the door.
  win.box(0, h + 1.0, d / 2 - 0.5, Math.min(5, w * 0.6), 1.0, 0.2, night ? 0xfff0c0 : brand);
  slabCanopy(gb, 0, Math.min(2.9, h - 1.05), d / 2 + 0.05, w * 0.5, 1.7, brand);
  weather(gb, r, w, h, d / 2 + 0.03, 0, 0.15, 0.3);
}

function fishHall(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const { gb, win, night } = k;
  const r = stream(bp.seed, TOWN_SALT + 4);
  const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
  gb.at(c.x, p.y + 0.03, c.z, p.rot);
  win.at(c.x, p.y + 0.03, c.z, p.rot);
  const { w, d } = bp;
  const h = Math.max(6, Math.min(bp.h, 7.5));
  // Solid at the back and ends (the footprint is a collider), an arcade of dark openings at the front.
  drawPlotSite(pen!, { ...plotSite(p, { ...bp, h }, 'brick'), doors: [], storeys: 1, roof: 'gable' }, full);
  if (!full) return;
  // The front: arches over dark openings, with stalls and boxes of ice in front.
  const n = Math.max(2, Math.floor(w / 5));
  const dock = dockOf(p, bp);
  const room = p.d / 2 - (bp.lz + d / 2);
  for (let i = 0; i < n; i++) {
    const x = ((i + 0.5) / n - 0.5) * (w - 1);
    gb.surf = SURF.GRAIN;
    gb.box(x, 2.2, d / 2 + 0.04, 3.2, 4.0, 0.08, 0x14161a);
    win.surf = SURF.GLASS;
    if (night) win.box(x, 3.6, d / 2 + 0.1, 2.6, 0.12, 0.1, 0xfff0c8);
    gb.surf = SURF.CONCRETE;
    gb.box(x, 4.3, d / 2 + 0.1, 3.8, 0.35, 0.2, 0x9a968c);
    // A stall before it where there is room (not on the loading dock), else an awning on the wall.
    const colour = i % 2 ? 0xa83a30 : 0x2a6a9a;
    const crate = pick(r, [0x3a7ab0, 0xe8f0f4]);
    const D = Math.min(2.1, room - 0.55);
    if (dock && Math.abs(x - dock.at) < dock.w / 2 + 1.7) continue;
    if (D < 1.5) wallAwning(gb, x, 4.05, d / 2 + 0.08, 3.4, Math.min(1.1, room - 0.1), colour);
    else {
      const q = toWorld(c.x, c.z, p.rot, x, d / 2 + 0.35 + D / 2);
      knockable(k, 'marketStall', q.x, p.y + 0.03, q.z, p.rot, () => marketStall(gb, 2.8, D, colour, [0xe8f0f4, crate, 0xe8f0f4]));
      gb.at(c.x, p.y + 0.03, c.z, p.rot);
      win.at(c.x, p.y + 0.03, c.z, p.rot);
    }
  }
  // A fish sign: a lit blue panel with a pale fish shape.
  win.surf = SURF.GLASS;
  // (V1: before the wall, not half inside its gable; held by two brackets.)
  gb.surf = SURF.STEEL;
  for (const s of [-1, 1]) gb.box(s * Math.min(3, w * 0.18), h + 0.1, d / 2 + 0.1, 0.12, 1.2, 0.2, 0x4a4c50);
  win.box(0, h + 0.6, d / 2 + 0.24, Math.min(8, w * 0.5), 1.1, 0.12, night ? 0x60c0ff : 0x3a6a9a);
  win.quad([-1.2, h + 0.3, d / 2 + 0.32], [1.0, h + 0.3, d / 2 + 0.32], [1.5, h + 0.6, d / 2 + 0.32], [1.0, h + 0.9, d / 2 + 0.32], 0xe8f0f4);
  win.quad([-1.2, h + 0.3, d / 2 + 0.32], [1.0, h + 0.9, d / 2 + 0.32], [-1.0, h + 0.6, d / 2 + 0.32], [-1.2, h + 0.9, d / 2 + 0.32], 0xe8f0f4);
}

// ------------------------------------------------------------------ the building hook

function building(k: Kit, p: Plot, bp: BuildingPart, full: boolean): void {
  const dist = p.district;
  const small = bp.w < 14;
  switch (dist) {
    case 'estate':
      return terrace(k, p, bp, full);
    case 'tankfarm':
      return tankFarm(k, p, bp, full);
    case 'steelworks':
      return small ? shed(p, bp, full) : steelHall(p, bp, full);
    case 'gasstation':
      return small || bp.w < 20 ? shop(k, p, bp, full) : shed(p, bp, full);
    case 'fishmarket':
      return small ? shed(p, bp, full) : fishHall(k, p, bp, full);
    case 'warehouses':
    case 'containers':
    case 'quay':
    case 'drydock':
    case 'railyard':
    case 'scrapyard':
      return shed(p, bp, full);
  }
  // The fringe and everything else: houses for the workers when small, sheds when big.
  if (bp.w < 13 && bp.h > 4) return terrace(k, p, bp, full);
  if (bp.w >= 16) return shed(p, bp, full);
  shed(p, bp, full);
}

// ------------------------------------------------------------------ props

/** A long cylinder lying along local x (a tank wagon, a pipe). */
function hcyl(gb: GB, len: number, r: number, y: number, z: number, hex: number, seg = 10): void {
  for (let s = 0; s < seg; s++) {
    const a0 = (s / seg) * Math.PI * 2;
    const a1 = ((s + 1) / seg) * Math.PI * 2;
    const shade = 0.78 + 0.22 * Math.sin(a0 + 1.0);
    gb.quad([-len / 2, y + Math.sin(a0) * r, z + Math.cos(a0) * r], [len / 2, y + Math.sin(a0) * r, z + Math.cos(a0) * r], [len / 2, y + Math.sin(a1) * r, z + Math.cos(a1) * r], [-len / 2, y + Math.sin(a1) * r, z + Math.cos(a1) * r], hex, shade);
  }
}

function weeds(k: Kit, r: () => number, w: number, d: number, n: number, birch: number): void {
  const { gb } = k;
  gb.surf = SURF.GRAIN;
  for (let i = 0; i < n; i++) {
    const x = (r() - 0.5) * w;
    const z = (r() - 0.5) * d;
    const hh = 0.3 + r() * 0.5;
    const g = [0x5a7a30, 0x6a8a38, 0x7a8a40, 0x8a8a48][Math.floor(r() * 4)];
    gb.tri([x - 0.25, 0, z], [x + 0.25, 0, z], [x + (r() - 0.5) * 0.3, hh, z + (r() - 0.5) * 0.3], g);
    gb.tri([x, 0, z - 0.25], [x, 0, z + 0.25], [x + (r() - 0.5) * 0.3, hh, z], mul(g, 0.9));
  }
  // Birch saplings pushing up through the concrete: pale stem, a few leaf tufts.
  for (let i = 0; i < birch; i++) {
    const x = (r() - 0.5) * (w - 1);
    const z = (r() - 0.5) * (d - 1);
    const hh = 2 + r() * 2.2;
    gb.surf = SURF.PLASTER;
    gb.box(x, hh / 2, z, 0.07, hh, 0.07, 0xe0dcd2);
    gb.surf = SURF.GRAIN;
    gb.cylinder(x, z, 0.5 + r() * 0.3, hh * 0.55, hh * 0.9, 0x8aa040, hh * 0.25, 0x9ab050, 5);
  }
}

function prop(k: Kit, p: Plot, q: PropPart): void {
  const { gb, metal, win, night } = k;
  const r = stream(q.seed, TOWN_SALT + 6);
  const c = toWorld(p.x, p.z, p.rot, q.lx, q.lz);
  const dist = p.district;
  const at = () => {
    gb.at(c.x, p.y + 0.03, c.z, p.rot);
    metal.at(c.x, p.y + 0.03, c.z, p.rot);
    win.at(c.x, p.y + 0.03, c.z, p.rot);
  };
  switch (q.kind) {
    case 'dock': {
      const bp = layoutPlot(p, 'industrial').buildings.find((b) => b.seed === q.seed);
      if (bp) drawPlotDock(pen!, p, bp);
      break;
    }
    case 'pile': {
      at();
      if (dist === 'steelworks') {
        // A slag heap: dark and crusted, with a red-hot seam showing at night.
        gb.surf = SURF.GRAIN;
        for (let i = 0; i < 4; i++) gb.cylinder((r() - 0.5) * q.w * 0.4, (r() - 0.5) * q.d * 0.4, q.w * (0.3 + r() * 0.14), 0, 0.3, mul(0x3a3634, 0.8 + r() * 0.5), q.h * (0.5 + r() * 0.6), mul(0x2e2a28, 0.8 + r() * 0.4), 7);
        if (fx) {
          fx.glow.at(c.x, p.y + 0.03, c.z, p.rot);
          fx.glow.surf = SURF.GRAIN;
          for (let i = 0; i < 2; i++) fx.glow.quad([-0.8 + i, q.h * 0.55, q.d * 0.1], [0.8 + i, q.h * 0.6, q.d * 0.1], [0.5 + i, q.h * 0.3, q.d * 0.3], [-0.4 + i, q.h * 0.3, q.d * 0.3], 0xff6a1a);
        }
        break;
      }
      if (dist === 'scrapyard') {
        // A heap of scrap: bent plates, cut beams, a car or two.
        gb.surf = SURF.METAL;
        const n = 10 + Math.floor(q.w * 1.2);
        for (let i = 0; i < n; i++) {
          const x = (r() - 0.5) * q.w * 0.8;
          const z = (r() - 0.5) * q.d * 0.8;
          const hh = (1 - Math.max(Math.abs(x) / (q.w * 0.5), Math.abs(z) / (q.d * 0.5))) * q.h;
          const col = r() < 0.5 ? mul(RUST[Math.floor(r() * RUST.length)], 0.8 + r() * 0.5) : pick(r, [0x7a8288, 0x5a5e62, 0x6a4a3a, 0xa09a8a]);
          gb.at(c.x + x * Math.cos(p.rot) + z * Math.sin(p.rot), p.y + 0.03, c.z - x * Math.sin(p.rot) + z * Math.cos(p.rot), p.rot + r() * 3);
          gb.box(0, Math.max(0.3, hh) * 0.6, 0, 0.8 + r() * 1.8, 0.3 + r() * 0.9, 0.5 + r() * 1.4, col);
        }
        // Wrecked cars on top: coloured boxes with the glass gone.
        for (let i = 0; i < 2; i++) {
          const x = (r() - 0.5) * q.w * 0.4;
          const z = (r() - 0.5) * q.d * 0.4;
          gb.at(c.x + x * Math.cos(p.rot) + z * Math.sin(p.rot), p.y + 0.03 + q.h * 0.35, c.z - x * Math.sin(p.rot) + z * Math.cos(p.rot), p.rot + r() * 3);
          const body = pick(r, [0x8a2a22, 0x2a4a7a, 0xa8a8a0, 0x4a4a4e, 0xb09030]);
          gb.box(0, 0.5, 0, 1.8, 0.7, 4.2, body);
          gb.box(0, 1.1, -0.2, 1.6, 0.5, 2.2, mul(body, 0.9));
          gb.surf = SURF.GRAIN;
          gb.box(0, 1.15, -0.2, 1.62, 0.3, 2.0, 0x0e0e10);
          gb.surf = SURF.METAL;
        }
        break;
      }
      DEFAULT_HOOKS.prop(k, p, q);
      weeds(k, r, q.w, q.d, 6, 0);
      break;
    }
    case 'container': {
      if (dist === 'scrapyard') {
        // Crushed cubes, stacked: a pressed car is a rusty bale with a bit of colour in it.
        at();
        gb.surf = SURF.METAL;
        const stack = Math.max(1, Math.round(q.h / 1.3));
        for (let s = 0; s < stack; s++)
          for (let i = 0; i < Math.max(1, Math.floor(q.w / 1.4)); i++) {
            const col = r() < 0.5 ? mul(RUST[Math.floor(r() * RUST.length)], 0.7 + r() * 0.5) : mul(pick(r, [0x8a2a22, 0x2a4a7a, 0x7a8288, 0x6a6a3a]), 0.7);
            gb.box(-q.w / 2 + 0.7 + i * 1.4, 0.65 + s * 1.3, (r() - 0.5) * 0.2, 1.3, 1.3, Math.min(1.6, q.d), col);
          }
        break;
      }
      DEFAULT_HOOKS.prop(k, p, q);
      if (dist === 'containers' || dist === 'quay') {
        // Door ends: dark lock bars on the short faces.
        at();
        gb.surf = SURF.STEEL;
        const units = Math.max(1, Math.round(q.h / 2.6));
        const long = q.w >= q.d;
        for (let u = 0; u < units; u++) for (const sx of [-0.12, 0.12]) {
          if (long) gb.box(q.w / 2 + 0.03, 1.3 + u * 2.6, sx * q.d, 0.04, 2.3, 0.06, 0x3a3c40);
          else gb.box(sx * q.w, 1.3 + u * 2.6, q.d / 2 + 0.03, 0.06, 2.3, 0.04, 0x3a3c40);
        }
      }
      break;
    }
    case 'tank': {
      // A silo or process vessel: taller, with a cone top, a ladder in a cage and a pipe.
      at();
      const R = q.w / 2;
      const hex = pick(r, [0xb4b8bc, 0xc8c4b8, 0x9aa4a8, 0xa87a50]);
      metal.surf = SURF.METAL;
      metal.cylinder(0, 0, R, 0, q.h, hex, R * 0.5, mul(hex, 0.85), 12);
      gb.surf = SURF.STEEL;
      for (let y = 1.6; y < q.h; y += 1.8) gb.cylinder(0, 0, R + 0.04, y, y + 0.1, mul(hex, 0.7), 0, 0, 12);
      gb.box(R + 0.1, q.h / 2, 0, 0.1, q.h, 0.5, 0x4a4c50);
      for (let y = 1; y < q.h; y += 0.4) gb.box(R + 0.1, y, 0, 0.06, 0.04, 0.46, 0x4a4c50);
      gb.surf = SURF.GRAIN;
      if (dist === 'steelworks' && fx && fx.smoke.length < 5 && r() < 0.25) fx.smoke.push({ x: c.x, y: p.y + q.h + R * 0.5 + 0.4, z: c.z, r: 0.35, kind: 'steam' });
      break;
    }
    case 'pump': {
      at();
      const long = q.w;
      // The island, the pumps on it, and the canopy over all with pillars at its four corners.
      gb.surf = SURF.CONCRETE;
      gb.box(0, 0.15, 0, long, 0.3, q.d, 0x8a8a86);
      gb.surf = SURF.METAL;
      const brand = pick(r, [0xd0302a, 0x2a6ab0, 0x2a8a4a, 0xe0a020]);
      for (const sx of [-1.6, 1.6]) {
        gb.box(sx, 1.2, 0, 0.55, 1.8, 0.45, 0xe8e8e0);
        gb.box(sx, 1.95, 0, 0.58, 0.35, 0.48, brand);
        win.surf = SURF.GLASS;
        win.box(sx, 1.4, 0.24, 0.35, 0.3, 0.03, night ? 0xb0ffd0 : 0x6a8a7a);
      }
      const cw = long + 3.2;
      const cd = q.d + 4.4;
      const ch = 5.0;
      gb.surf = SURF.STEEL;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) gb.box(sx * (cw / 2 - 0.5), ch / 2, sz * (cd / 2 - 0.5), 0.4, ch, 0.4, 0xd8d6d0);
      gb.surf = SURF.METAL;
      gb.box(0, ch + 0.25, 0, cw, 0.5, cd, 0xe8e6e0, 0xc8c6c0);
      gb.box(0, ch + 0.3, cd / 2 + 0.03, cw, 0.6, 0.08, brand);
      gb.box(0, ch + 0.3, -cd / 2 - 0.03, cw, 0.6, 0.08, brand);
      // Underside lit at night.
      win.surf = SURF.GLASS;
      win.box(0, ch - 0.02, 0, cw - 0.6, 0.04, cd - 0.6, night ? 0xfff4d0 : 0xb8b8b0);
      break;
    }
    case 'sign': {
      at();
      // A tall pole sign: two steel legs and a lit panel on top.
      gb.surf = SURF.STEEL;
      gb.box(0, q.h / 2, 0, 0.45, q.h, 0.45, 0x5a5c60);
      const brand = pick(r, [0xd0302a, 0x2a6ab0, 0x2a8a4a, 0xe0a020]);
      win.surf = SURF.GLASS;
      win.box(0, q.h - 0.9, 0, 3.4, 2.0, 0.35, night ? mul(brand, 1.5) : mul(brand, 1.0));
      win.box(0, q.h - 0.9, 0.2, 2.6, 1.2, 0.05, night ? 0xfff6d0 : 0xe8e0c8);
      win.box(0, q.h - 2.4, 0, 2.4, 0.8, 0.3, night ? 0xffe090 : 0x90805a);
      break;
    }
    case 'crane': {
      // A magnet crane: lattice mast, cab, a long jib, a counterweight and the magnet on its cable.
      at();
      gb.surf = SURF.STEEL;
      const H = q.h;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) gb.box(sx * 0.9, H / 2, sz * 0.9, 0.2, H, 0.2, 0xd0a020);
      for (let y = 0; y < H - 1; y += 2) for (const sg of [-1, 1]) bar(gb, -0.9, y, 0.9, y + 2, sg * 0.9, 0.1, 0xb08a1c);
      // The cab and jib turn on the mast (a `Swing` of its own, in the crane's frame about its axis).
      const sw = new GB();
      sw.at(0, 0, 0, 0);
      sw.surf = SURF.METAL;
      sw.box(0, H + 1.0, 0, 2.6, 2.0, 2.6, 0xd0a020);
      sw.surf = SURF.GLASS;
      sw.box(0, H + 1.2, 1.32, 1.5, 0.9, 0.05, night ? 0xffd27a : 0x28323e);
      sw.surf = SURF.STEEL;
      const jl = 14;
      sw.box(jl / 2 + 1, H + 2.0, 0, jl, 0.35, 0.5, 0xc09a1c);
      sw.box(jl / 2 + 1, H + 2.7, 0, jl, 0.12, 0.12, 0xb08a1c);
      for (let x = 1; x < jl; x += 2) bar(sw, x, H + 2.0, x + 2, H + 2.7, 0, 0.09, 0xb08a1c);
      sw.box(-3, H + 1.8, 0, 3.6, 1.2, 1.4, 0x6a6e72);
      // The magnet hangs on its cable over the heap.
      sw.box(jl - 1, H - 3.5, 0, 0.05, 11, 0.05, 0x2a2a2e);
      sw.cylinder(jl - 1, 0, 1.15, H - 9.2, H - 8.6, 0x3a3c40, 0, 0, 10);
      sw.cylinder(jl - 1, 0, 0.8, H - 8.6, H - 8.1, 0x6a6e72, 0.3, 0x5a5e62, 8);
      if (fx) fx.swing.push({ x: c.x, y: p.y + 0.03, z: c.z, rot: p.rot, amp: 0.5 + r() * 0.5, period: 50 + r() * 40, phase: r() * 6.28, gb: sw });
      break;
    }
    case 'wagon': {
      at();
      const L = q.w;
      // A siding under it: two rails and sleepers along the length, plus a stub of track either end.
      gb.surf = SURF.TIMBER;
      for (let x = -L / 2 - 1.5; x < L / 2 + 1.5; x += 0.8) gb.box(x, 0.06, 0, 0.24, 0.12, 2.4, 0x4a3a2c);
      gb.surf = SURF.STEEL;
      for (const z of [-0.72, 0.72]) gb.box(0, 0.2, z, L + 3, 0.12, 0.1, 0x7a6a5a);
      // Bogies, then the body by type.
      gb.surf = SURF.METAL;
      for (const x of [-L / 2 + 1.6, L / 2 - 1.6]) {
        gb.box(x, 0.65, 0, 2.4, 0.3, 2.3, 0x2a2a2e);
        for (const sx of [-0.9, 0.9]) gb.box(x + sx, 0.45, 0, 0.8, 0.8, 2.5, 0x1a1a1c);
      }
      const t = Math.floor(r() * 4);
      const col = pick(r, [0x6a3a2a, 0x3a4a5a, 0x4a4a3a, 0x7a2a22, 0x5a5a5e, 0x3a5a3a]);
      if (t === 0) {
        // Tanker.
        hcyl(gb, L - 0.8, 1.2, 2.3, 0, pick(r, [0x2a2a2e, 0xc8c8c4, 0x6a3a2a]), 12);
        gb.box(0, 3.65, 0, 1.2, 0.3, 0.6, 0x4a4c50);
      } else if (t === 1) {
        // Open hopper with a load.
        gb.box(0, 1.9, 0, L - 0.4, 2.2, 2.8, col);
        gb.surf = SURF.GRAIN;
        gb.box(0, 3.1, 0, L - 1.2, 0.2, 2.2, 0x3a3030);
      } else {
        // Boxcar with a sliding door and ribs.
        gb.box(0, 2.35, 0, L - 0.4, 3.4, 2.9, col);
        gb.box(0, 4.1, 0, L - 0.4, 0.15, 3.1, mul(col, 0.8));
        gb.surf = SURF.STEEL;
        gb.box(0, 2.0, 1.48, 2.2, 2.6, 0.1, mul(col, 1.3));
        for (let x = -L / 2 + 1; x < L / 2 - 0.5; x += 1.4) gb.box(x, 2.35, 1.46, 0.08, 3.3, 0.06, mul(col, 0.7));
      }
      break;
    }
    case 'hull': {
      at();
      hullShape(gb, q.w, q.d, q.h, 0, 0.8, 0x8a2a22, 0x1e2a3a, 0xc8c8c4);
      // Keel blocks and scaffolding along the side.
      gb.surf = SURF.TIMBER;
      for (let x = -q.w / 2 + 3; x < q.w / 2 - 2; x += 5) gb.box(x, 0.4, 0, 0.8, 0.8, 1.2, 0x7a5a38);
      gb.surf = SURF.STEEL;
      for (let x = -q.w / 3; x < q.w / 3; x += 4) {
        gb.box(x, 4, q.d / 2 + 1.2, 0.12, 8, 0.12, 0x6a6e72);
        gb.box(x, 3.5, q.d / 2 + 0.7, 4, 0.1, 1.1, 0x8a6a44);
      }
      break;
    }
    case 'rubble': {
      DEFAULT_HOOKS.prop(k, p, q);
      at();
      weeds(k, r, q.w + 2, q.d + 2, 8, r() < 0.5 ? 1 : 0);
      break;
    }
    default:
      DEFAULT_HOOKS.prop(k, p, q);
  }
}

/**
 * A hull lofted from stations along x (the bow at +x): flat bottom, flared
 * sides, a pointed bow and a blunt stern, bottom paint under the waterline.
 * `y0` is the keel. Draws into `gb` in its local frame (centred on the origin).
 */
export function hullShape(gb: GB, L: number, B: number, H: number, y0: number, waterline: number, bottom: number, topside: number, deck: number): void {
  const N = 12;
  const half = (t: number) => {
    // 0 stern .. 1 bow: full amidships, pinched at the bow, a flat transom aft.
    if (t > 0.72) {
      const u = (t - 0.72) / 0.28;
      return (B / 2) * Math.max(0.04, 1 - u * u);
    }
    return (B / 2) * (0.9 + 0.1 * Math.min(1, t / 0.15));
  };
  const rise = (t: number) => (t > 0.85 ? (t - 0.85) * 1.5 : 0);
  gb.surf = SURF.METAL;
  for (let s = 0; s < N; s++) {
    const t0 = s / N;
    const t1 = (s + 1) / N;
    const x0 = (t0 - 0.5) * L;
    const x1 = (t1 - 0.5) * L;
    const w0 = half(t0);
    const w1 = half(t1);
    const top0 = y0 + H + rise(t0);
    const top1 = y0 + H + rise(t1);
    const wl = y0 + waterline;
    for (const sd of [-1, 1]) {
      // Side: bottom paint to the waterline, then the black topside.
      gb.quad([x0, y0 + 0.5, sd * w0 * 0.7], [x1, y0 + 0.5, sd * w1 * 0.7], [x1, wl, sd * w1], [x0, wl, sd * w0], bottom, sd > 0 ? 0.95 : 0.8);
      gb.quad([x0, wl, sd * w0], [x1, wl, sd * w1], [x1, top1, sd * w1], [x0, top0, sd * w0], topside, sd > 0 ? 1 : 0.85);
    }
    gb.quad([x0, y0 + 0.5, -w0 * 0.7], [x1, y0 + 0.5, -w1 * 0.7], [x1, y0 + 0.5, w1 * 0.7], [x0, y0 + 0.5, w0 * 0.7], bottom, 0.5);
    // Deck.
    gb.surf = SURF.CONCRETE;
    gb.quad([x0, top0, -w0], [x1, top1, -w1], [x1, top1, w1], [x0, top0, w0], deck);
    gb.surf = SURF.METAL;
  }
  // Stern plate.
  const w = half(0);
  gb.quad([-L / 2, y0 + 0.5, -w * 0.7], [-L / 2, y0 + 0.5, w * 0.7], [-L / 2, y0 + H, w], [-L / 2, y0 + H, -w], mul(topside, 0.9));
}

// ------------------------------------------------------------------ pads (stains, weeds, allotments)

function pad(k: Kit, p: Plot, lay: PlotLayout): void {
  DEFAULT_HOOKS.pad(k, p, lay);
  const r = stream(p.seed, TOWN_SALT + 7);
  const { gb } = k;
  gb.at(p.x, p.y, p.z, p.rot);
  if (p.kind === 'yard' || p.kind === 'compound' || p.kind === 'parking') {
    // Oil stains and tufts coming through the cracks.
    gb.surf = SURF.GRAIN;
    for (let i = 0; i < 3; i++) {
      const x = (r() - 0.5) * (p.w - 3);
      const z = (r() - 0.5) * (p.d - 3);
      const s = 0.8 + r() * 1.8;
      // (V1: a spill, not a tile.)
      const edge = (k: number): V3 => {
        const a = ((k % 9) / 9) * Math.PI * 2;
        const e = s * (0.62 + 0.3 * Math.sin((k % 9) * 2.4 + s * 9));
        return [x + Math.cos(a) * e, 0.045, z + Math.sin(a) * e * 0.8];
      };
      for (let k = 0; k < 9; k++) gb.tri([x, 0.045, z], edge(k + 1), edge(k), 0x3a3836);
    }
    weeds(k, r, p.w - 1, p.d - 1, 5, p.density < 0.45 ? 1 : 0);
    gb.at(p.x, p.y, p.z, p.rot);
  }
  if (p.kind === 'garden' || (p.kind === 'empty' && p.density < 0.5 && r() < 0.5)) {
    // An allotment: raised beds, bean poles, a tin shed.
    gb.surf = SURF.GRAIN;
    const beds = Math.max(2, Math.floor((p.w - 3) / 2.2));
    for (let i = 0; i < beds; i++) {
      const x = ((i + 0.5) / beds - 0.5) * (p.w - 3);
      gb.box(x, 0.12, -p.d * 0.05, 1.2, 0.24, Math.min(7, p.d - 6), mul(k.b.fieldColor, 0.8 + r() * 0.3));
      if (i % 2) for (let z = -2; z <= 2; z += 1) gb.box(x, 0.8, z * 0.9, 0.04, 1.4, 0.04, 0x8a6a44);
    }
    gb.surf = SURF.METAL;
    gb.box(p.w / 2 - 2, 1.0, -p.d / 2 + 2, 2.2, 2.0, 1.8, pick(r, SHEET));
    gb.surf = SURF.CONCRETE;
    gb.box(p.w / 2 - 2, 2.1, -p.d / 2 + 2, 2.4, 0.16, 2.0, 0x6a6e72);
  }
}

// ------------------------------------------------------------------ poles and links

function pole(k: Kit, pl: { x: number; y: number; z: number; i: number; side: 1 | -1 }): void {
  DEFAULT_HOOKS.pole(k, pl as unknown as Pole);
  // The head is a sodium lamp: bigger and orange at night.
  if (!k.night) return;
  const { win, road } = k;
  const rx = road.dzs[pl.i] * pl.side;
  const rz = -road.dxs[pl.i] * pl.side;
  const yaw = Math.atan2(rx, rz);
  win.at(pl.x, pl.y, pl.z, yaw);
  win.surf = SURF.GLASS;
  win.box(0, 6.5, 1.55, 0.55, 0.12, 0.9, 0xffa23a);
  win.box(0, 6.35, 1.55, 0.3, 0.1, 0.5, 0xffd080);
  passLamp(pl.x + Math.sin(yaw) * 1.55, pl.y + 6.2, pl.z + Math.cos(yaw) * 1.55, 0xffa23a, 0.9, 12);
}

/** A pipe rack: bundles of lagged pipes on steel bents, with an expansion loop where they cross. */
function rack(k: Kit, l: Link): void {
  const { gb, metal } = k;
  const a: P3 = { x: l.a.x, y: l.a.y, z: l.a.z };
  const b: P3 = { x: l.b.x, y: l.b.y, z: l.b.z };
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  const r = stream(Math.round(a.x * 7) ^ Math.round(a.z * 13), TOWN_SALT + 8);
  const cols = [0x8a8a8e, 0xb08a30, 0x6a8a9a, 0xa04a30, 0xc8c8c4];
  const n = 3 + (l.over !== undefined ? 1 : 0);
  metal.surf = SURF.METAL;
  const loopAt = l.over !== undefined ? 0 : 0.5;
  for (let i = 0; i < n; i++) {
    const o = (i - (n - 1) / 2) * 0.62;
    const lift = (i % 2) * 0.55;
    const P = (t: number, up: number): P3 => ({ x: a.x + dx * t + nx * o, y: a.y + (b.y - a.y) * t + 0.3 + lift + up, z: a.z + dz * t + nz * o });
    const col = cols[(Math.floor(r() * 5) + i) % 5];
    if (len > 18 && r() < 0.5) {
      // An expansion loop: the pipe goes up, across and down again.
      const t0 = 0.4 + loopAt * 0.0;
      tube(metal, P(0, 0), P(t0, 0), 0.22, col);
      tube(metal, P(t0, 0), P(t0, 1.6), 0.22, col);
      tube(metal, P(t0, 1.6), P(t0 + 2.4 / len, 1.6), 0.22, col);
      tube(metal, P(t0 + 2.4 / len, 1.6), P(t0 + 2.4 / len, 0), 0.22, col);
      tube(metal, P(t0 + 2.4 / len, 0), P(1, 0), 0.22, col);
    } else tube(metal, P(0, 0), P(1, 0), 0.22 + (i % 2) * 0.06, col);
    // Lagging bands.
    gb.surf = SURF.STEEL;
    for (let q = 2; q < len - 1; q += 4) {
      const t = q / len;
      gb.box(a.x + dx * t + nx * o, a.y + (b.y - a.y) * t + 0.3 + lift, a.z + dz * t + nz * o, 0.5, 0.5, 0.5, 0x5a5e62);
    }
  }
  // Cross-members on every support, and a steel bent under each.
  gb.surf = SURF.STEEL;
  const half = k.halfNear;
  for (const s of linkSupports(l, k.road, half)) {
    const g = k.ground(s.x, s.z);
    gb.at(s.x, 0, s.z, Math.atan2(dx, dz));
    gb.box(0, (g + s.y) / 2 - 0.1, 0, 0.3, s.y - g + 0.4, 0.3, 0x5a5e62);
    gb.box(0, s.y - 0.1, 0, n * 0.7 + 0.8, 0.22, 0.3, 0x6a6e72);
  }
}

/** V1: an end over a roof, or with no wall to go into (linkEnds.ts): pipes turn down, the rest gets a housing. */
function capEnd(k: Kit, l: Link, e: Link['a'], o: Link['a']): void {
  if (e.cap === undefined) return;
  const { gb, metal, win } = k;
  const yaw = Math.atan2(o.x - e.x, o.z - e.z);
  gb.at(e.x, 0, e.z, yaw);
  const top = e.y + LINK_TOP[l.kind]!;
  if (l.kind === 'pipe') {
    const n = 3 + (l.over !== undefined ? 1 : 0);
    metal.at(0, 0, 0, 0);
    metal.surf = SURF.METAL;
    const [cx, cz] = [Math.cos(yaw), -Math.sin(yaw)];
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * 0.62;
      const [x, z] = [e.x + cx * u, e.z + cz * u];
      const y = e.y + 0.3 + (i % 2) * 0.55;
      tube(metal, { x, y: e.cap - 0.2, z }, { x, y: y + 0.12, z }, 0.24, 0x8a8a8e);
    }
    // A frame that carries them, on its own two legs.
    gb.surf = SURF.STEEL;
    for (const s of [-1, 1]) gb.box(s * (n * 0.31 + 0.3), (e.cap + e.y) / 2, 0, 0.2, e.y - e.cap + 0.5, 0.2, 0x5a5e62);
    gb.box(0, e.y - 0.05, 0, n * 0.62 + 0.8, 0.2, 0.26, 0x6a6e72);
    return;
  }
  const w = l.kind === 'walkway' ? 3.2 : 3;
  gb.surf = SURF.METAL;
  gb.box(0, (e.cap + top + 0.35) / 2, 0, w, top + 0.35 - e.cap, w, 0x6a7a80);
  gb.surf = SURF.STEEL;
  gb.box(0, top + 0.42, 0, w + 0.3, 0.16, w + 0.3, 0x4a4e52);
  win.at(e.x, 0, e.z, yaw);
  win.surf = SURF.GLASS;
  for (const s of [-1, 1]) win.box(s * (w / 2 + 0.02), top - 0.7, 0, 0.04, 0.7, 1.3, k.night ? 0xffd27a : 0x28323e);
}

function link(k: Kit, l: Link): void {
  capEnd(k, l, l.a, l.b);
  capEnd(k, l, l.b, l.a);
  if (l.kind === 'pipe') return rack(k, l);
  DEFAULT_HOOKS.link(k, l);
  if (l.kind === 'gantry' && l.over !== undefined) {
    // Hazard stripes on the underside where it crosses the road, and a lamp.
    const dx = l.b.x - l.a.x;
    const dz = l.b.z - l.a.z;
    const len = Math.hypot(dx, dz) || 1;
    const { gb, win } = k;
    gb.at(0, 0, 0, 0);
    gb.surf = SURF.CONCRETE;
    const my = (t: number) => l.a.y + (l.b.y - l.a.y) * t;
    for (let i = 0; i < 6; i++) {
      const t = 0.3 + i * 0.08;
      gb.quadW([l.a.x + dx * t - dz / len * 1.1, my(t) - 0.03, l.a.z + dz * t + dx / len * 1.1], [l.a.x + dx * t + dz / len * 1.1, my(t) - 0.03, l.a.z + dz * t - dx / len * 1.1], [l.a.x + dx * (t + 0.04) + dz / len * 1.1, my(t + 0.04) - 0.03, l.a.z + dz * (t + 0.04) - dx / len * 1.1], [l.a.x + dx * (t + 0.04) - dz / len * 1.1, my(t + 0.04) - 0.03, l.a.z + dz * (t + 0.04) + dx / len * 1.1], i % 2 ? 0x22221f : SAFETY);
    }
    if (k.night) {
      win.box(l.a.x + dx * 0.5, my(0.5) - 0.2, l.a.z + dz * 0.5, 0.5, 0.2, 0.5, 0xffd080);
      passLamp(l.a.x + dx * 0.5, my(0.5) - 0.4, l.a.z + dz * 0.5, 0xffd080, 0.9, 12);
    }
  }
}

export function industryHooks(): Partial<TownHooks> {
  return { building, prop, pad, pole: pole as TownHooks['pole'], link };
}
