// The player's choice of colourway for the Baja Bug (settings.trailBuggyColor):
// the colour picker previews a livery on the one buggy model, and puts the
// chosen one back (on the buggy and its ghost) when it closes.

import { settings } from '../settings';
import { buggyGhost } from './ghost';
import { BUGGY_LIVERIES, buggyLivery } from './liveries';
import type { BuggyLivery } from './liveries';
import { buggyKit } from './mode';
import type { BuggyModel } from './buggy';

export { BUGGY_LIVERIES };

/** The colourway the player drives in. */
export const chosenLivery = (): BuggyLivery => buggyLivery(settings.trailBuggyColor);

const model = () => buggyKit().model as unknown as BuggyModel;

/** Shows a colourway on the buggy, without choosing it. */
export function previewLivery(index: number): void {
  model().setColors(BUGGY_LIVERIES[index].colors);
}

/** The buggy and its ghost back in the chosen colourway. */
export function wearChosenLivery(): void {
  const { colors } = chosenLivery();
  model().setColors(colors);
  buggyGhost(colors);
}
