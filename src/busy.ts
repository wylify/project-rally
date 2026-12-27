/** A "please wait" cover for work that holds up the page (building a stage and
 *  the like). The spinner is a CSS transform animation, which browsers mostly
 *  keep turning while the script is busy. */
let busy = false;

export const isBusy = (): boolean => busy;

/** The work is done and the game runs again, still covered: its first pictures take long (all of the scenery goes to
 *  the graphics card with them). */
let settling = 0;
let frames = 0;
let even = 0;
/** Given up on at the latest (ms). */
const SETTLE = 4000;

export const isSettling = (): boolean => settling > 0;

/** Once a frame while settling, with the time since the last one (ms): two quick ones in a row and the cover goes. */
export function settle(ms: number): void {
  if (!settling) return;
  frames++;
  even = frames > 2 && ms < 45 ? even + 1 : 0;
  if (even < 2 && performance.now() - settling < SETTLE) return;
  settling = 0;
  busy = false;
  document.getElementById('busy')!.classList.add('hidden');
}

/** Runs `fn` once the screen has had a chance to show what changed before it. */
export function afterPaint(fn: () => void): void {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    clearTimeout(fallback);
    fn();
  };
  // A hidden tab gets no animation frames: don't wait for them for ever.
  const fallback = setTimeout(run, 250);
  requestAnimationFrame(() => requestAnimationFrame(run));
}

/** Shows the cover with `label`, does the work, then takes the cover away.
 *  A second call while one is under way is ignored (a double press).
 *  `run`: the work starts a run, so the cover stays until that runs evenly (`settle`). */
export function whileBusy(label: string, work: () => void, run = false): void {
  if (busy) return;
  busy = true;
  const el = document.getElementById('busy')!;
  document.getElementById('busyLabel')!.textContent = label;
  el.classList.remove('hidden');
  afterPaint(() => {
    let done = false;
    try {
      work();
      done = true;
    } finally {
      if (run && done) {
        settling = performance.now();
        frames = even = 0;
        return;
      }
      // One more frame covered, so taps made during the wait land on nothing.
      afterPaint(() => {
        el.classList.add('hidden');
        busy = false;
      });
    }
  });
}
