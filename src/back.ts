// Keeps "back" (Android gesture/button, browser back, Alt+Left, mouse side
// button) from leaving the game: one spare history entry sits on top of the
// page, so going back removes that entry and we handle it in the game.
//
// Browsers skip entries added without a tap or key press, so the entry is only
// (re)added from one. Two backs with no input in between therefore still leave.

const MARK = 'retroRallyBack';

// The iOS home-screen app has no history, so its edge swipe does nothing. An
// extra entry would only give the swipe something to go back to.
const iosApp = (): boolean => (navigator as unknown as { standalone?: boolean }).standalone === true;

export function initBackGuard(onBack: () => void): void {
  if (iosApp()) return;
  const guarded = () => !!history.state?.[MARK];
  const arm = () => {
    // Some events (Esc, the start of a touch) don't count as a user gesture.
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    if (!guarded()) history.pushState({ [MARK]: true }, '');
  };
  // Capture phase, so a handler that stops propagation can't hide the gesture.
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) addEventListener(type, arm, { capture: true });
  addEventListener('popstate', () => {
    if (!guarded()) onBack();
  });
}

/** Ask before closing or reloading the page while `busy()` is true. */
export function warnBeforeLeaving(busy: () => boolean): void {
  addEventListener('beforeunload', (e) => {
    if (!busy()) return;
    e.preventDefault();
    e.returnValue = ''; // older browsers need this to show the prompt
  });
}
