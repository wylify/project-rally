// Set pieces of the industrial lands (Rust Yards, Docklands): halls, cranes,
// containers, rail yards, gas stations, the works' skyline and their life.
// WP0: the frame only (nothing is placed yet). WP3 fills it, on the plots
// that fabric.ts (WP0b) lays out from the road. See docs/new-biomes-plan.md.

import type { Biome } from './biomes';
import { SetPieces } from './setpieces';
import type { Built, SetRoad, StretchCtx } from './setpieces';

/** Salt of this module's stretch seeds. Never change it once shipped. */
const SALT = 0x1d0f4e7a;

export class Industry extends SetPieces<Built> {
  constructor(road: SetRoad, b: Biome, seed: number) {
    super(road, b, seed, 'industrial', SALT);
    this.start();
  }

  protected build(_ctx: StretchCtx): Built | null {
    return null;
  }
}
