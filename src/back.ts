// Keeps "back" (Android gesture/button, browser back, Alt+Left, mouse side
// button) from leaving the game: one spare history entry sits on top of the
// page, so going back removes that entry and we handle it in the game.
//
// Browsers skip entries added without a tap or key press, so the entry is first
// added from one. After that it is put straight back each time a back is
// handled, so repeated backs (e.g. swiping back again on the home screen) stay
// in the game instead of closing it.

const MARK = 'projectRallyBack';

// The iOS home-screen app has no history, so its edge swipe does nothing. An
// extra entry would only give the swipe something to go back to.
const iosApp = (): boolean => (navigator as unknown as { standalone?: boolean }).standalone === true;

export function initBackGuard(onBack: () => void): void {
  if (iosApp()) return;
  const guarded = () => !!history.state?.[MARK];
  const push = () => history.pushState({ [MARK]: true }, '');
  const arm = () => {
    // Some events (Esc, the start of a touch) don't count as a user gesture.
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    if (!guarded()) push();
  };
  // Capture phase, so a handler that stops propagation can't hide the gesture.
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) addEventListener(type, arm, { capture: true });
  addEventListener('popstate', () => {
    if (guarded()) return;
    onBack();
    // Re-arm right away. The page has had user input by now (the entry we just
    // left was added from some), so the browser keeps this one too.
    push();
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
