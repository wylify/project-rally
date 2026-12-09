# WP7 hand-over: trail HUD and rules from the playtest (B1–B4, A6, A7)

Branch `claude/inspiring-mahavira-8a22b0` (from `trail/wp0` at 9cb13cb), not pushed or merged.
Trail-only: rally has no visible or behavioural change.

## What changed

- **B1 · No co-driver, an arrow instead.** `upcomingNote()` returns nothing on a trail run, so no calls are shown or
  spoken. The arrow (`TrailHud` in `src/trail/mode.ts`) is always on during the countdown and the run. It points to the
  next route gate, or to the finish after the last one, with "NEXT GATE / FINISH" and the distance under it.
  It sits in the co-driver call's box (`#noteBox`): it follows the CO-DRIVER CALLS size and position settings,
  and `hudLayout.ts` keeps it clear of the rest of the HUD on every screen. It is an SVG arrowhead: about 57 px on
  desktop and 52 px on touch screens at MEDIUM size.
- **B2 · Minimap hidden in trail by default.** New setting `settings.trailMinimap` (default `false`).
  It is the **IN TRAIL** row at the top of Settings → MINIMAP. That row only shows in trail menus or during a trail run.
  The MINIMAP summary then starts with "OFF IN TRAIL ·".
- **B3 · Gate counter from the start:** `GATES 0 / 14`, then `3 / 14` (route gates passed / route gates on the trail).
  Gates are decided as the road streams in, so `trailGateList()` builds a second copy of the trail only to count them.
  It works for 800 ms behind the loading cover, then 3 ms a frame. Most fixed stages know their total by the start;
  until then the HUD shows `/ …`. The total is cached per share code, so a retry knows it at once.
  Once known, the gates are also marked on the progress bar, which shows no sector marks on trails.
  **Endless runs:** a fixed-length endless run works the same way. A forever run shows only `GATES n`, the gates passed,
  because there is no total.
- **B4 · No auto reset in trail.** R, the reset button and the pad button put the car back at the last gate it went by.
  A missed gate counts too: the arrow already points to the next one. Before the first gate, the car goes back to the start.
  If that gate is more than 300 m behind (today's trails can have 2 gates in 7 km), the car goes back onto the trail where
  it is instead. After a reset, `progress` follows the car.
  The only automatic reset is OUT OF BOUNDS: more than 150 m outside the corridor (`TRAIL_OUT_OF_BOUNDS`) for 1.5 s.
  From 120 m the hint says "TURN BACK · FAR OFF THE TRAIL". `TrailRun.offBy` now also works past ~90 m:
  the road's distance field stops there, so it scans the route samples within ±600 of `progress`.
  Driving into water still resets the car, and so does the endless "350 m back" WRONG WAY reset.
  The stuck and on-roof auto resets and `settings.autoReset` don't apply in trail; the "PRESS R TO RESET" hint stays.
- **WRONG WAY (relaxed for trail).** When the player cuts between gates, the nearest route sample can be the other leg
  of a hairpin, which heads the other way, so the warning could fire falsely. On a trail it now fires only when the car
  is also heading more than about 120° away from the next gate (`TrailRun.awayFromGate`). Rally is unchanged.
- **A6 · No route flags.** `TrailView.dressPiece` no longer builds flags. Their random draws are still made, so every
  cairn stays exactly where it was. The flags are also gone from the menu scenes (`menuScenes.ts`).
  `buildFlags` stays in `marks.ts`, which `marksPreview` still uses; delete it later if nobody needs it.
- **A7 · No sector splits in trail.** There are no SPLIT/SECTOR times, no sector toasts, no "SECTOR k/n" in the stage
  label, and no sector gantries. `EndlessView` has a new `sectorGantries` hook (true by default), and `TrailView`
  turns it off. A trail finishes at the finish line alone. Records (`TrailBest` = `BestRun` + `gates?`) keep the
  driving time at each route gate, for fixed routes only. On a later run, each gate shows `GATE 3  −1.24` in the
  split line, against the record. Old trail records still load, but their sector splits are no longer shown.
  The results show `GATES passed / total`.

## Checks

- `deno run -A npm:typescript/tsc --noEmit -p .`: clean.
- Rally baselines: era-check, tire-bench, crash-bench and fingerprint 120 are all byte-identical.
- Trail fingerprint (24 seeds): 0 streaming mismatches. It matches unmodified `trail/wp0` exactly, because generation
  did not change. **The committed `docs/baselines/trail-fingerprint-wip.txt` is stale:** on both this branch and
  plain `trail/wp0`, every row differs in its last column (the off-road height probe). That comes from an earlier merge,
  not this work. Re-record it at the freeze.
- In the browser pane, desktop (1024×768), phone portrait (375×812) and phone landscape (812×375, touch):
  the arrow, the counter (`0 / 4` → `1 / 4`), the gate marks, the hidden minimap and the IN TRAIL toggle all worked.
  So did a gate passed, a reset to the last gate, OUT OF BOUNDS at 200 m but not at 130 m, the results
  (`GATES 1 / 4 · 3 MISSED · +30 S`), the gate delta on a second run, a forever run (`GATES 1`) and the missing
  sector gantry. A rally stage afterwards still had its co-driver calls, minimap, split marks and no trail HUD.
  Not checked: a real phone, a gamepad reset button, WRONG WAY by real driving (the logic was checked by reading it).

## Notes for later

- The track still eases its width and raises clarity to 1 at the old sector boundaries (`gantryNear`/`nearGantry`
  in `track.ts`, `TRAIL_SECTOR_KM`), and rally crowds still gather there. Both are generation: drop them in the
  A1–A5 generator rework, which changes the fingerprint anyway.
- Once A4 gives 2–4 gates per km, `RESET_BACK_MAX` (300 m) will rarely apply.
- The arrow aims at the gate's centre sample. Very close to a gate it swings, which is harmless because the next gate
  takes over as soon as this one is judged.
- The counting copy of the trail is a whole second `TrailTrack` while it builds (about 250 ms of CPU for 6 km on desktop,
  around 0.8 s for 20 km). It is dropped once counted. If phones stutter at the start of long endless runs, move the
  count to a worker or lower its per-frame budget.
