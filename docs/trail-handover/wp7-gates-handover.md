# WP7 hand-over: mandatory gates and a real crossing test

Branch `claude/trail-wp7-gates`, from `trail/wp0` at aaebf56. Not pushed or merged. Rally is unchanged.

## Rules now

- **Every route gate is mandatory, with no time penalty.** `GATE_PENALTY`, the `+10 s` wording (menu subtitle,
  stage list, toast, clock, results PENALTY row) and the penalty in records are gone.
  The record is now the driving time; old records that included a penalty still load.
- **Gates are passed in order.** Only the next route gate is judged. A gate driven through out of turn doesn't count.
  A missed gate stays the next one, and the arrow keeps pointing back to it.
- **Missed gate.** Once the car is more than 60 m past it (`GATE_MISSED_PAST`: progress more than 60 samples past
  it and over 30 m beyond its line), the hint says `GATE 7 MISSED · GO BACK`. The arrow turns red and reads
  `GO BACK · GATE 7`.
- **Finish.** It only counts once every route gate is passed (`TrailRun.canFinish`). Until then the hint says
  `PASS ALL GATES TO FINISH · 2 LEFT` and the arrow says `GO BACK`.
- **Warning gates** (orange): mandatory too, since the follow-up below. Endless runs follow the same rule for each gate.
  Forever runs end with END RUN, as before, and their results now show the gates passed.
- **Quitting** with gates missing banks nothing, as before. A trail run only reaches its results with every gate
  passed (or by END RUN on a forever run).

## Gate detection (`src/trail/gates.ts`, new, no DOM)

`throughGate(road, gate, x0, z0, x1, z1)` takes the car's move over one physics step (`prevP` → `car.p`). The move
counts when it crosses the gate's line, from the near side to the far side, so it is heading forward (within ±90° of
the trail). It must cross between the sticks, widened on each side by `GATE_REACH` = 1.4 m (stick clearance 0.5 plus
half the buggy, 0.9). Moves longer than `GATE_MAX_STEP` = 8 m are resets or teleports and never count; at 120 Hz a
step is at most about 0.5 m.

The centreline `progress` plays no part in judging any more. It is used only for the "missed" hint, the finish and
resets.

`TrailRun.step(from, to, time)` returns true on a pass. `main.ts` passes `prevP` and `car.p` from `simStep` and
shows the gate time against the record, as before.

## Resets

- R goes to the **last gate passed** (`lastGate + 2`), or the start before the first gate.
- If that gate is more than 300 m behind the car's progress, R goes back onto the trail at the car's progress.
- In both cases it never goes past the next gate still to pass: it stops 20 m before that gate. So after missing a
  gate and driving on, R puts the car just in front of the missed gate.
- OUT OF BOUNDS (150 m) uses the same reset.
- The endless "350 m back = WRONG WAY" auto reset now measures from `TrailRun.backLimit()`, which is the next gate
  still to pass when that gate is behind. Going back for a missed gate is allowed, and the reset can't loop.
  For rally, `backLimit` isn't called and the limit is still `maxProgress`.

## Tests

- `deno run -A --unstable-sloppy-imports scripts/trail-gates-test.ts`: **42/42**.
  - It drives lines through `TrailRun` on a test road with a straight and a bend: through the middle, past the stick
    by half a car, just inside and just outside the reach, at 30–85° either way, backwards (no), along the line (no),
    at 0.5 m and 6 m a step, and a 20 m teleport (no).
  - Order and the rules: out of turn (no), missed then back, the warning gate skipped, the finish blocked and then
    allowed, and resets (before the first gate, at the last gate passed, stopped before a missed gate).
  - Every real gate on the 6 fixed stages: square through it, at 60°, and just outside it.
- `scripts/trail-bench.ts drive`: the autopilot now judges gates with `TrailRun`, and a buggy that misses a gate fails.
  **Every gate on all 6 stages, for the buggy and the rally car** (19, 30, 21, 23, 15, 23). `fails: 0`.
- Typecheck is clean. Rally era, tire, crash and fingerprint-120 are byte-identical. Trail fingerprint (24 seeds):
  0 streaming mismatches. Generation is untouched.
- Browser, Jungle Trail 4101 (15 gates):
  - The car launched through gate 1 at 45° counted.
  - Driving past gate 2 beside the sticks didn't count. 85 m on, the hint and the red arrow showed. R put the car
    20 m before gate 2, and driving through counted it (`2 / 15`).
  - At the finish with 12 gates left, the run didn't finish and the hint said so. 100 m teleports along the route
    never counted a gate.
  - A full run through all 15 gates finished, with results `GATES 15 / 15 · FINAL` and no penalty row.

## Notes

- After a reset the car may roll downhill on its own, and through the gate ahead. That counts, as any real crossing does.
- `progress` follows the car only in steps under 150 samples (main.ts, as for rally). Console teleports (`game.warp`
  plus moving `car.p`) can leave it behind. Normal driving can't.
- The stage files (`track.ts` etc.) are untouched. `scripts/trail-bench.ts` changed only in its drive section (gate
  judging and a gates column).

## Follow-up: the orange warning gates count too

Branch `claude/trail-wp7-warn-gates`, from `trail/wp0` at 3de18c8. The user's words were "all the smoke gates should be
counted in the totals".

- **Every gate is mandatory and in order, the orange warning gates before a hazard included.** They use the same
  crossing test (`gate.half` + `GATE_REACH`) and are counted the same everywhere: in `GATES n / total` and the counting
  copy (`trailGateList`), the gate times against the record, the go-back hint, the blocked finish and reset-to-last-gate.
  I haven't changed their width; the generator session sets it (now ≥ `GATE_FLOOR`).
- **The HUD keeps the warning.** When the next gate is orange, the arrow turns orange and names the hazard after it:
  "NEXT GATE · BIG JUMP". `hazardAfter` looks for the first feature within 150 m. Missed, it reads
  "GO BACK · GATE 2 · BIG JUMP", in red.
- **The next gate is found by position, not by list place.** `TrailRun` no longer keeps an index into `track.gates`:
  the next gate is the first one past `lastGate` (a sample). Gates are decided while the road streams in and inserted
  in order, so a gate added before the old pointer can no longer shift it. One step can pass two gates if they stand
  that close.
- **Old records** kept times for route gates only. `showGateTime` now compares only with a record that has the same
  number of gates, so it never shows wrong deltas.
- **Checks:**
  - `trail-gates-test.ts` passes 46/46: the orange gate is next, going round it or skipping to the gate after it doesn't
    count, a reset with it missed goes to the last gate passed, two gates in one step both count, and every real gate on
    the 6 stages counts, 14 of them orange.
  - The autopilot passes every gate on all 6 stages, buggy and rally car (21, 33, 21, 25, 18, 24).
  - Rally era, tire, crash and fingerprint-120 are byte-identical. The trail fingerprint has 0 streaming mismatches.
    The typecheck is clean.
  - In the browser, on Dune Run: `GATES 0 / 21` (5 orange), the orange arrow "NEXT GATE · BIG JUMP" before the first
    one, going past it gave "GATE 2 MISSED · GO BACK", R went back to gate 1, and driving through gave `2 / 21`.
