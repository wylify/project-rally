// Set pieces of Japan in blossom (Sakura Pass, Sakura Valley): towns and
// their web of wires, shrines and torii, rice terraces, rock sheds, the
// railway, Mount Fuji on the horizon, and petals falling under the trees.
// WP0: the frame only (nothing is placed yet). WP4 and WP5 fill it, on the
// plots that fabric.ts (WP0b) lays out from the road. See docs/new-biomes-plan.md.

import type { Biome } from './biomes';
import { SetPieces } from './setpieces';
import type { Built, SetRoad, StretchCtx } from './setpieces';

/** Salt of this module's stretch seeds. Never change it once shipped. */
const SALT = 0x5ab1c3d7;

export class Nippon extends SetPieces<Built> {
  constructor(road: SetRoad, b: Biome, seed: number) {
    super(road, b, seed, 'japan', SALT);
    this.start();
  }

  protected build(_ctx: StretchCtx): Built | null {
    return null;
  }
}
