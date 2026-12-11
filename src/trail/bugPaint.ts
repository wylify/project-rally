// The player's choice of colourway and racing number for the Baja Bug
// (settings.trailBuggyColor, settings.trailBuggyNumber): the colour picker
// previews a livery and a number on the one buggy model, and puts the chosen
// ones back (on the buggy and its ghost) when it closes.

import { settings } from '../settings';
import { BuggyModel } from './buggy';
import { buggyGhost } from './ghost';
import { BUGGY_LIVERIES, buggyLivery } from './liveries';
import type { BuggyLivery } from './liveries';
import { buggyKit } from './mode';

export { BUGGY_LIVERIES };

/** The colourway the player drives in. */
export const chosenLivery = (): BuggyLivery => buggyLivery(settings.trailBuggyColor);

/** A picked racing number (0-99), or null for none. */
export const validNumber = (n: unknown): number | null => (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 99 ? n : null);

/** The number a colourway wears: the picked one, else its own. */
export const numberFor = (index: number, pick: number | null): number => validNumber(pick) ?? BUGGY_LIVERIES[index].number;

/** The racing number the player drives with. */
export const chosenNumber = (): number => numberFor(BUGGY_LIVERIES.indexOf(chosenLivery()), settings.trailBuggyNumber);

// Every bug is built wearing the player's number.
BuggyModel.firstNumber = chosenNumber;

const model = () => buggyKit().model as unknown as BuggyModel;

/** Shows a colourway and a number (null: the colourway's own) on the buggy, without choosing them. */
export function previewLivery(index: number, pick: number | null = null): void {
  model().setColors(BUGGY_LIVERIES[index].colors);
  model().setNumber(numberFor(index, pick));
}

/** The buggy and its ghost back in the chosen colourway and number. */
export function wearChosenLivery(): void {
  const { colors } = chosenLivery();
  model().setColors(colors);
  model().setNumber(chosenNumber());
  buggyGhost(colors);
}
