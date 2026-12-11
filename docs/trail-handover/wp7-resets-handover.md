# WP7 resets hand-over: flips, stuck cars and R

Branch `claude/trail-wp7-resets-5a9b93`, on top of `trail/wp0` cfd3213. Not pushed or merged.

## How resets work now

**Both modes: "on its side or roof" is detected properly.** `tipped()` in `src/trail/recover.ts`: the car's up
points below 0.3, **or** fewer than two wheels carry real weight (new `Vehicle.wheelsDown()`) while it barely moves
(under 1.5 m/s and 1.5 rad/s). The old test (`up.y < 0.3` only) missed a car lying on its side propped in a ditch
or against a bank (up.y about 0.43; see the test below).

**Rally** (rule unchanged, user's decision): with Settings → AUTO RESET on, a car on its side/roof or stuck for
4 s goes back to the road ("ON ITS SIDE / ON THE ROOF / STUCK · BACK ON THE ROAD"). With it off, the HUD says
PRESS R TO RESET and waits. R puts it back on the road where it last drove, as before.

**Trail:**
- On its side or roof for 3 s: set back on its wheels **where it lies**, facing the same way, toast
  "BACK ON YOUR WHEELS". The spot is nudged up to 10 m to be dry, no steeper than ~22°, with no drop or bank
  close, and clear of rocks, trees and cacti (bushes are fine). It is never moved further past the next gate it
  still has to pass. If there's nowhere clear, it goes onto the trail (below).
- R on its side/roof: the same, at once. R on its wheels (stuck): onto the **nearest point of the trail**, on the
  racing line, facing along it.
- Out of bounds (150 m) and water: automatic, onto the nearest point of the trail.
- No reset goes back to the last gate any more, and no reset ever goes past a gate still to pass (it stops 20 m
  short of it). `TrailRun.reset(car, at)` now places the car at sample `at`, capped at the next gate;
  `TrailRun.nearest()` finds the sample. `RESET_BACK_MAX` is gone.

## Rally side-roll launch (user approved)

`springGuard: 1` for rally too. `scripts/rally-roll-bench.ts` (before → after):

| case | travel m | energy added J/kg |
|---|---|---|
| sliding on its side 40 km/h | 54 → 10 | 91 → 0.5 |
| 70 km/h | 213 → 27 | 148 → 0.2 |
| 100 km/h | 262 → 55 | 201 → 0 |
| dropped on its side at rest | 2.6 → 0 | 15 → 1.4 |
| sliding 50 km/h into a rock | 36 → 12 | 113 → 0.4 |

Side effect: landing on an armco that knocks the car fully onto its side used to be undone by the springs
throwing it back up; now it stays on its side (crash bench landing sweep 1 → 15 of 42). Rally baselines: see
`docs/baselines/README.md`.

## Checks

- Typecheck passes. Era check, tyre bench, 120-seed rally fingerprint: identical. Crash bench re-recorded.
- Trail fingerprint (24): identical to `trail-fingerprint-wip.txt`, 0 streaming mismatches.
- `scripts/trail-bench.ts`: fails 0, all gates on all 6 stages, buggy 0 resets.
- `scripts/trail-gates-test.ts`: 47/47 (reset expectations updated to the new rule).
- New `scripts/trail-recover-test.ts`: 0 fails. Rolls the buggy onto side/roof on flat trail, slopes, steep banks,
  against rocks, trees and cacti, at lake edges, and ringed by rocks (falls back to the trail, short of the gate);
  rally and buggy leaning on banks, rocks and in a V ditch; parked, braked on slopes and airborne never count.
- Browser (port 5191, Dune Run): on its side → righted after 3 s at the same spot (0.09 m), toast shown; R on its
  roof → righted in place; R upright 40 m off → nearest trail point facing along it; R past a missed gate → 20 m
  short of it; 190 m off → OUT OF BOUNDS, back on the trail. Rally (Forest Gravel): Auto reset off waits with the
  hint; on → reset fired.
- Browser re-check of the rally toasts (Forest Gravel, after the last edit). Auto reset on: on its side →
  "ON ITS SIDE · BACK ON THE ROAD", on its roof → "ON THE ROOF · BACK ON THE ROAD", each about 5 s after the
  flip (about 1 s to fall and settle, then the 4 s timer). Auto reset off: side and roof both stay put for 7 s with
  PRESS R TO RESET, and no toast; R then puts the car back on its wheels.
