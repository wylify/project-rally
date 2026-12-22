// The tiles of the factory atlas by name (painted in siteArt.ts), kept free of
// drawing code so that plans and scripts can use them.

export const ST = {
  BRICK: 0,
  /** One tall round-arched window with many panes. */
  ARCH: 1,
  /** Two small windows under flat brick arches. */
  SEGM: 2,
  /** Steel-framed factory glazing, edge to edge, some panes painted or gone. */
  WORKS: 3,
  SHEET: 4,
  CONC: 5,
  /** Smooth white wall cassettes. */
  PANEL: 6,
  /** Ribbon window between smooth bands. */
  RIBBON: 7,
  /** Roof glass between bars. */
  GLAZE: 8,
  /** Roof sheets with standing seams. */
  SEAM: 9,
  SLATE: 10,
  WOOD: 11,
  STEEL: 12,
  RUBBLE: 13,
  /** Roller shutter. */
  SHUTTER: 14,
  /** Glass wall of an entrance. */
  CURTAIN: 15,
} as const;
export type SiteTile = (typeof ST)[keyof typeof ST];

/** Metres one repeat of a plain tile covers (window tiles are laid by the bay instead). */
export const ST_SIZE: number[] = [4.5, 4.5, 4.5, 4, 3, 4, 3, 4.5, 3, 3, 3, 2, 3, 3, 3, 4];
