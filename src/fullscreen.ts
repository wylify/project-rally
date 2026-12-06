// Full screen, in a browser tab or an installed app.
//
// Two different things fill the screen. The installed app can be opened that way
// by the manifest (`display: fullscreen`: Android does it; iOS and desktop fall
// back to an app window). Everywhere else the page asks through the Fullscreen
// API, which needs a tap, click or key press, and which iPhone Safari lacks.

type PrefixedElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type PrefixedDocument = Document & {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void;
};

const doc = (): PrefixedDocument => document as PrefixedDocument;
const root = (): PrefixedElement => document.documentElement as PrefixedElement;

/** Whether the page can switch full screen on and off itself. */
export function canFullscreen(): boolean {
  const el = root();
  if (!el.requestFullscreen && !el.webkitRequestFullscreen) return false;
  return (doc().fullscreenEnabled ?? doc().webkitFullscreenEnabled) !== false;
}

/** Full screen because the page asked for it. */
export function inFullscreen(): boolean {
  return !!(doc().fullscreenElement ?? doc().webkitFullscreenElement);
}

/** Full screen without the page asking (installed app, or the browser's F11): not ours to leave. */
export function shownFullscreen(): boolean {
  return !inFullscreen() && matchMedia('(display-mode: fullscreen)').matches;
}

/** Running as an installed app rather than in a browser tab. */
export function installedApp(): boolean {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    shownFullscreen() ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

/** Ask for the whole screen. False if the browser refused or can't. */
export async function enterFullscreen(): Promise<boolean> {
  if (inFullscreen()) return true;
  if (!canFullscreen()) return false;
  const el = root();
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else el.webkitRequestFullscreen!();
    return true;
  } catch {
    return false;
  }
}

export function exitFullscreen(): void {
  if (!inFullscreen()) return;
  if (document.exitFullscreen) void document.exitFullscreen().catch(() => {});
  else doc().webkitExitFullscreen?.();
}

export type OrientationPref = 'auto' | 'landscape' | 'portrait';

type Lockable = ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void };

/** Whether the last try held the screen in the chosen orientation (null: not tried, or 'auto'). */
let held: boolean | null = null;

/**
 * Hold the screen in landscape or portrait, or let it turn ('auto'). Browsers
 * allow a hold only in full screen or in an installed app (Android), and iOS
 * never does; call this again when either starts. Resolves to whether it held.
 */
export async function applyOrientation(pref: OrientationPref): Promise<boolean> {
  const o = screen.orientation as Lockable | undefined;
  if (pref === 'auto') {
    held = null;
    try {
      o?.unlock?.();
    } catch {
      /* not locked, or no API */
    }
    return true;
  }
  if (!o?.lock) return (held = false);
  try {
    await o.lock(pref);
    return (held = true);
  } catch {
    return (held = false);
  }
}

/** False once a hold was asked for and the browser refused it. */
export function orientationHeld(): boolean | null {
  return held;
}

// The size the game draws at. The canvas covers the largest viewport (100lvh,
// under system bars, browser toolbars and display cutouts), so bars that come
// and go, or a browser toolbar sliding away, never change it: only turning the
// device or resizing the window does. The menus and HUD stay inside the part
// that is visible (the --safe-* insets and fixed positioning do that).
let viewDirty = true;
let viewW = 0;
let viewH = 0;
const markView = () => (viewDirty = true);
addEventListener('resize', markView);
addEventListener('orientationchange', markView);

/** Width and height (CSS pixels) of the game's picture. */
export function viewSize(): { w: number; h: number } {
  if (viewDirty) {
    const c = document.getElementById('game');
    viewW = c?.clientWidth || innerWidth;
    viewH = c?.clientHeight || innerHeight;
    // Before the stylesheet has laid the canvas out, settle for the window.
    if (c && c.clientWidth) viewDirty = false;
  }
  return { w: viewW, h: viewH };
}

/** Called when full screen starts or ends, however it happened. */
export function onFullscreenChange(fn: (active: boolean) => void): void {
  const changed = () => fn(inFullscreen());
  // Browsers with the prefixed API only (older iPads) fire the prefixed event.
  document.addEventListener('onfullscreenchange' in document ? 'fullscreenchange' : 'webkitfullscreenchange', changed);
  // F11 and the installed app change the display mode without either event.
  matchMedia('(display-mode: fullscreen)').addEventListener?.('change', changed);
}
