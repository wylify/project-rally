// Small things of the onsen street, in their own frame like nipponOldMesh.ts's:
// twin-headed gas lamps, bamboo screens lit from below, steam boxes, planters.
// Drawn in deep snow in winter. `lampPost` is also the street's own lamp
// (nipponStreet.ts).

import { SURF } from './atlas';
import type { Plot } from './fabric';
import { mul } from './nipponHouses';
import { stream } from './noise';
import { evening, groundPool, pool } from './onsenGlow';
import { deepSnow, SNOW_EDGE, SNOW_TOP } from './onsenHouses';
import { settings } from './settings';
import type { PropPart } from './townKit';
import type { Kit } from './townKitMesh';

const PROP_SALT = 0x2a90c7e3;
const IRON = 0x2a2a2e;
const rich = () => settings.graphics === 'high';

/** A gas lamp with two heads on arms along local x (Ginzan), or one on top; a pool of light round its foot. */
export function lampPost(k: Pick<Kit, 'gb' | 'win' | 'b'>, x: number, y: number, z: number, twin: boolean): void {
  const { gb, win } = k;
  const ev = evening(k.b);
  gb.surf = SURF.STEEL;
  gb.cylinder(x, z, 0.075, y, y + 3.1, IRON, 0, 0, 5);
  gb.box(x, y + 0.22, z, 0.32, 0.44, 0.32, IRON);
  const head = (hx: number, hy: number) => {
    // A glass that widens upward, four sides, under a peaked iron cap.
    const a = 0.12;
    const b = 0.21;
    const P: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    win.surf = SURF.PLASTER;
    gb.surf = SURF.STEEL;
    for (let i = 0; i < 4; i++) {
      const [px, pz] = P[i];
      const [qx, qz] = P[(i + 1) % 4];
      win.quad([hx + px * a, hy, z + pz * a], [hx + qx * a, hy, z + qz * a], [hx + qx * b, hy + 0.46, z + qz * b], [hx + px * b, hy + 0.46, z + pz * b], ev >= 0.3 ? 0xffdc9a : 0xe8e4d8);
      gb.tri([hx + px * 0.27, hy + 0.46, z + pz * 0.27], [hx + qx * 0.27, hy + 0.46, z + qz * 0.27], [hx, hy + 0.76, z], IRON);
      if (deepSnow(k.b)) {
        gb.surf = SURF.SNOW;
        gb.tri([hx + px * 0.3, hy + 0.54, z + pz * 0.3], [hx + qx * 0.3, hy + 0.54, z + qz * 0.3], [hx, hy + 0.92, z], SNOW_TOP);
        gb.surf = SURF.STEEL;
      }
    }
  };
  if (twin) {
    gb.box(x, y + 3.02, z, 1.15, 0.06, 0.06, IRON);
    for (const s of [-1, 1]) {
      gb.quad([x, y + 2.6, z + 0.02], [x + s * 0.55, y + 3.0, z + 0.02], [x + s * 0.55, y + 3.06, z + 0.02], [x, y + 2.68, z + 0.02], IRON);
      head(x + s * 0.55, y + 3.06);
    }
    gb.cylinder(x, z, 0.05, y + 3.05, y + 3.4, IRON, 0.12, IRON, 5);
  } else head(x, y + 3.1);
  if (ev >= 0.3) {
    const c = gb.world([x, y + 0.1, z]);
    groundPool(c[0], c[1], c[2], 4.6, 0xffa850, 0.4);
    groundPool(c[0], c[1] + 0.02, c[2], 1.9, 0xffc070, 0.35);
  }
}

/** Draws a prop of the onsen street. Returns false for a kind it leaves to the old quarters' own. */
export function drawOnsenProp(k: Kit, p: Plot, q: PropPart): boolean {
  const { gb, win } = k;
  const r = stream(q.seed, PROP_SALT);
  const ev = evening(k.b);
  const snow = deepSnow(k.b);
  void p;
  switch (q.kind as string) {
    case 'gaslamp':
      lampPost(k, 0, 0, 0, p.look !== 'village');
      return true;
    case 'screen': {
      // Split bamboo tied to rails under a small roof, a lamp at its foot.
      const h = q.h;
      gb.surf = SURF.TIMBER;
      gb.box(0, h / 2, 0, q.w, h, 0.08, 0xb09a5e);
      for (const y of [0.45, h * 0.55, h - 0.2]) gb.box(0, y, 0.06, q.w, 0.08, 0.06, 0x4a3a24);
      gb.surf = SURF.TILES;
      gb.box(0, h + 0.08, 0, q.w, 0.14, 0.5, 0x3a3e44);
      if (snow) {
        gb.surf = SURF.SNOW;
        gb.box(0, h + 0.32, 0, q.w, 0.36, 0.62, SNOW_EDGE, SNOW_TOP);
      }
      win.surf = SURF.PLASTER;
      win.box(0, 0.16, 0.35, 0.3, 0.2, 0.16, ev >= 0.3 ? 0xffcc80 : 0xd8d0bc);
      if (ev >= 0.3) {
        const e = Math.max(q.w / 2, 0.8);
        pool([gb.world([-e, -0.9, 0.12]), gb.world([e, -0.9, 0.12]), gb.world([e, h * 0.95, 0.12]), gb.world([-e, h * 0.95, 0.12])], 0xffa850, 0.7);
      }
      return true;
    }
    case 'steambox': {
      // A wooden box over the hot pipe, eggs and greens steaming in it, its lid ajar; pipes into the ground.
      gb.surf = SURF.STONE;
      gb.box(0, 0.2, 0, q.w + 0.2, 0.4, q.d + 0.15, 0x86817a);
      gb.surf = SURF.BOARDS;
      gb.box(0, 0.62, 0, q.w, 0.45, q.d, 0x8a6a48);
      gb.quad([-q.w / 2, 0.9, q.d / 2], [q.w * 0.3, 0.9, q.d / 2], [q.w * 0.3, 1.12, -q.d / 2], [-q.w / 2, 1.12, -q.d / 2], 0xa08058);
      gb.surf = SURF.METAL;
      gb.box(q.w / 2 + 0.12, 0.5, 0, 0.09, 1.0, 0.09, 0x9a5a3a);
      gb.box(q.w / 2 - 0.1, 0.98, 0, 0.5, 0.08, 0.08, 0x9a5a3a);
      return true;
    }
    case 'planter': {
      gb.surf = SURF.BOARDS;
      gb.box(0, 0.2, 0, q.w, 0.4, q.d, 0x5a4230);
      gb.surf = snow ? SURF.SNOW : SURF.GRAIN;
      const leaf = k.b.season === 'autumn' ? 0x9a5a2a : k.b.season === 'winter' ? 0x3a5a3a : 0x4a7a36;
      const n = rich() ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * (q.w / n);
        const s = 0.3 + r() * 0.22;
        gb.box(x, 0.4 + s * 0.6, 0, s, s * 1.2, s * 0.9, mul(leaf, 0.85 + r() * 0.3), snow ? SNOW_TOP : leaf);
      }
      return true;
    }
    default:
      return false;
  }
}
