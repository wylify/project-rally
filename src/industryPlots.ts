// What the industrial districts add to a plot's layout (WP3): gas-station
// islands and signs, a magnet crane in the scrapyard, wagons on the rail
// yard's sidings, a hull on blocks in the dry dock. Called from
// `layoutPlot` (townKit.ts) after its own rolls, for the industrial family
// only, with a stream of its own: nothing that layoutPlot rolled changes.
// Pure data, so the colliders and the meshes see the same things.

import type { Plot } from './fabric';
import { stream } from './noise';
import type { PlotLayout, PropPart } from './townKit';

const EXTRA_SALT = 0x5e17c2a9;

const range = (r: () => number, a: number, b: number) => a + r() * (b - a);

/** Adds the district's own things to a plot of the industrial family. */
export function industrialExtras(p: Plot, out: PlotLayout): void {
  const r = stream(p.seed, EXTRA_SALT);
  const { w, d } = p;
  const seed = () => Math.floor(r() * 1e9);
  const prop = (kind: PropPart['kind'], lx: number, lz: number, pw: number, pd: number, h: number, solid: boolean): void => {
    out.props.push({ kind, lx, lz, w: pw, d: pd, h, seed: seed(), solid });
  };
  const clear = (lx: number, lz: number, pw: number, pd: number) =>
    out.buildings.every((b) => Math.abs(b.lx - lx) >= (b.w + pw) / 2 + 0.5 || Math.abs(b.lz - lz) >= (b.d + pd) / 2 + 0.5) &&
    out.props.every((q) => Math.abs(q.lx - lx) >= (q.w + pw) / 2 + 0.4 || Math.abs(q.lz - lz) >= (q.d + pd) / 2 + 0.4);

  switch (p.district) {
    case 'gasstation':
      if (p.kind !== 'parking' || w < 12 || d < 9) break;
      // No parked cars on the forecourt: pump islands under a canopy, and the tall lit sign.
      out.cars.length = 0;
      prop('pump', w > 26 ? -w * 0.2 : 0, -0.5, 6.4, 2.2, 1.3, true);
      if (w > 26) prop('pump', w * 0.2, -0.5, 6.4, 2.2, 1.3, true);
      prop('sign', w / 2 - 1.4, d / 2 - 1.6, 0.9, 0.9, 8.6, true);
      break;
    case 'scrapyard':
      if (p.kind !== 'yard' || w < 18 || d < 14 || r() > 0.45) break;
      if (clear(-w / 2 + 3, -d / 2 + 3, 2.6, 2.6)) prop('crane', -w / 2 + 3, -d / 2 + 3, 2.6, 2.6, 15, true);
      break;
    case 'railyard':
      if ((p.kind !== 'yard' && p.kind !== 'empty') || w < 20) break;
      // A siding along the plot with a string of wagons on it.
      out.props.length = 0;
      {
        const n = Math.min(3, Math.floor((w - 4) / 14));
        const z = range(r, -d / 4, d / 6);
        for (let k = 0; k < n; k++) if (r() < 0.8) prop('wagon', (k - (n - 1) / 2) * 14.2, z, 12.4, 3, 3.6, true);
      }
      break;
    case 'drydock':
      if (p.kind !== 'yard' || w < 26 || d < 18) break;
      // A ship up on blocks, scaffolds beside it.
      out.props.length = 0;
      prop('hull', 0, -d / 2 + Math.min(d / 2 - 1, 8), Math.min(w - 6, 44), Math.min(d - 8, 12), 9.5, true);
      break;
  }
}
