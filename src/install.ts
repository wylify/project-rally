// "Install app" support: Chromium browsers fire `beforeinstallprompt`, which we stash and
// replay from a menu item. iOS/iPadOS Safari has no install API, so there we can only
// explain the Share → Add to Home Screen steps.

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
let onChange: () => void = () => {};

const standalone = (): boolean =>
  matchMedia('(display-mode: standalone)').matches ||
  matchMedia('(display-mode: fullscreen)').matches ||
  (navigator as unknown as { standalone?: boolean }).standalone === true;

const isIOS = (): boolean =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // keep the browser's own mini-infobar away; we offer our own button
  deferred = e as InstallPromptEvent;
  onChange();
});
addEventListener('appinstalled', () => {
  deferred = null;
  onChange();
});

/** Called whenever install availability changes, so the menu can redraw. */
export function onInstallChange(fn: () => void): void {
  onChange = fn;
}

/** Whether to show the install button at all. */
export function canInstall(): boolean {
  if (standalone()) return false;
  return deferred !== null || isIOS();
}

/**
 * Trigger the install. Must be called from a user gesture (click/tap/key).
 * Returns a message to show when the browser can't prompt itself (iOS).
 */
export async function install(): Promise<string | null> {
  if (deferred) {
    const ev = deferred;
    deferred = null; // a prompt event can only be used once
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    onChange();
    return outcome === 'accepted' ? 'Installing Retro Rally…' : null;
  }
  if (isIOS()) return 'Tap the Share button, then "Add to Home Screen"';
  return null;
}
