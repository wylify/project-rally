# Playtest fixes: finish smoke, fallen-stick smoke, the bug's rear engine

## What changed

1. **Finish smoke is one colour.** White in the desert, moor and alpine. In the jungle it is purple,
   because the jungle's own gates already use white. (Every common flare colour is used by some
   landscape's gates, so one colour for all four was not possible without changing a gate colour.)
   The chequered boards on the finish sticks stay. In the desert and alpine pictures the smoke is
   white and bright; the jungle one is purple.
2. **A knocked-down stick's smoke now behaves like its source has stopped.** The column lifts off the
   ground from the bottom, the lower part draws out thin and breaks up, and the top drifts with the
   wind, widens and dissolves. It is all gone after 1.7 seconds (before: 3.2).
3. **The bug's engine is in the back.**
   - A head-on crash now barely hurts the engine (about a sixth of what it did).
   - A rear crash hurts it as much as a head-on crash hurts a rally car's.
   - A hit from the side into the engine area at the back hurts it about half as much as that.
   - The broken-engine smoke now comes out of the engine at the back.
   - Bodywork, lights and suspension damage are unchanged. Rally cars are unchanged.

Pictures are in `wp7-smoke8-shots/`. The desert finish picture was taken just before the white was
made very slightly softer.

## Checks

- Typecheck passes. Gate test 47/47. Trail bench and player bench: 0 fails.
- Rally era check, tyre bench and crash bench: identical to the saved results.
- `scripts/marks-check.ts`: the smoke and knock-down checks pass. It still stops at its old tyre-track
  "faded" check, as before this change.

## Not checked

- Not tried on a phone. Finish smoke not looked at in the moor, or at night or in rain.
- The fade was judged from still pictures; how it looks in motion is for you to judge.
- No picture of the rear crash itself: the engine damage was set with a test hit.
