/** A "please wait" cover for work that holds up the page (building a stage and
 *  the like). The spinner is a CSS transform animation, which browsers mostly
 *  keep turning while the script is busy. */
let busy = false;

export const isBusy = (): boolean => busy;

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
 *  A second call while one is under way is ignored (a double press). */
export function whileBusy(label: string, work: () => void): void {
  if (busy) return;
  busy = true;
  const el = document.getElementById('busy')!;
  document.getElementById('busyLabel')!.textContent = label;
  el.classList.remove('hidden');
  afterPaint(() => {
    try {
      work();
    } finally {
      // One more frame covered, so taps made during the wait land on nothing.
      afterPaint(() => {
        el.classList.add('hidden');
        busy = false;
      });
    }
  });
}
