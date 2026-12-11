# Hand-over: trail navigation and the screen before a start (nav7)

On branch `claude/trail-wp7-nav7-7d9250`, from `trail/wp0`. Not pushed, not merged.
Rally looks and drives as before.

## The arrow to the next gate

- A chunky 3D arrow with flat shading, a dark edge and a hard shadow, drawn small and blown up
  to match the game's look. It leans away into the screen and turns toward the gate.
- Bigger than before, and at the **top centre** by default. On an upright phone it sits just
  under the camera and pause buttons.
- **The swing-back is fixed.** The arrow used to aim at the very middle of the gate, which
  falls behind you a moment before the gate counts. It now aims *through* the gate, and moves to
  the next one the instant you cross. The finish line works the same way, and the arrow goes
  away once you finish. If you miss a gate, it still points you back to take it again.
- Checked by simulation on all six stages: 3900 passes at different angles, none swung back
  (the old way swung back on 1248 of them).

## Settings → NAVIGATION (trail only)

Arrow on/off, arrow position (top, bottom left, bottom, middle, top left), arrow size, distance
on/off, and minimap in trail (moved here from the MINIMAP page). Old saved settings load fine.
The arrow no longer follows the CO-DRIVER CALLS size and position: it has its own.
With both arrow and distance off, only warnings still show (go back, jump ahead, finish).
If you turn the minimap on and leave both at the top, on a computer the map sits beside the arrow.

## Conditions and the screen before a start

- TRAIL STAGES now has the same TIME OF DAY and WEATHER rows as rally's stage list.
- Every trail (fixed, seeded, saved, builder, endless, "next stage") now shows a screen first:
  name, landscape, length, style, number of smoke gates, conditions, the builder's choices,
  your best, a map with the height profile, and START.
- **RANDOM now really is random**, as in rally. Before, each trail always got the same "random"
  weather. Now it is rolled when the screen opens, and what you see is what you drive. RETRY
  keeps it.
- Terrain and gates are the same whatever the weather (checked on all six stages).
- A forever run has no map or gate count (it has no end).

## Checks

Typecheck clean. Gate test 47/47. Arrow test (new, `scripts/trail-arrow-test.ts`) 0 fails.
Code check 0 fails. Trail fingerprint 0 mismatches. Player bench: see the commit report.
Rally era check, tyre bench and crash bench identical.

Seen in the browser at computer and phone size (pictures in `wp7-nav7-shots/`).
**Not checked:** a real phone, a game controller, and the finish by actually driving to it.

## For merging

- New: `src/trail/arrow.ts`, `scripts/trail-arrow-test.ts`.
- Changed: `src/trail/mode.ts`, `src/main.ts`, `src/settings.ts`, `src/hudLayout.ts`, and a few
  lines in `src/preview.ts` (so it can draw a trail's map). `gates.ts`, `track.ts`, `camera.ts`,
  `vehicle.ts` and the mud and mark files are untouched.
- The screen's map does not mark the gates, and has no RESET TIME as rally's does.
