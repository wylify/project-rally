// What stands about in the yards of a works (`SiteGood`, drawn by siteGoods.ts, made
// solid by siteSolids.ts) and how a works as a whole looks. Data only: the works'
// generator (works*.ts) puts it there.

/** Something in the yard. Its box is turned by `rot`; `y` is its foot over the site's ground. */
export interface SiteGood {
  k: string;
  x: number;
  z: number;
  y: number;
  rot: number;
  w: number;
  h: number;
  d: number;
  seed: number;
  /** A car runs into it. */
  solid: boolean;
}

/** How a site as a whole looks. */
export interface SiteStyle {
  fence: 'panels' | 'brick' | 'sheet' | 'mesh';
  /** Paint of railings and frames. */
  paint: number;
  /** Structural steel out of doors. */
  steel: number;
  /** Which invented name hangs over the gate (siteArt.ts `letterRect`). */
  name: number;
  /** 0 run down, 1 well kept. */
  care: number;
}
