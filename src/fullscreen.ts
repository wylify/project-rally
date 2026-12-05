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

/** Hold phones in landscape; browsers only allow it in full screen, and some never. */
export function lockLandscape(): void {
  const o = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
  o?.lock?.('landscape').catch(() => {});
}

/** Called when full screen starts or ends, however it happened. */
export function onFullscreenChange(fn: (active: boolean) => void): void {
  const changed = () => fn(inFullscreen());
  // Browsers with the prefixed API only (older iPads) fire the prefixed event.
  document.addEventListener('onfullscreenchange' in document ? 'fullscreenchange' : 'webkitfullscreenchange', changed);
  // F11 and the installed app change the display mode without either event.
  matchMedia('(display-mode: fullscreen)').addEventListener?.('change', changed);
}
