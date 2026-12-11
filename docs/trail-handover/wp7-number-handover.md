# WP7 number: pick the bug's racing number (branch claude/trail-wp7-number-a87e63)

TRAIL menu → **BUGGY** now has a **NUMBER** row under DRIVE THESE COLOURS. Any number from 0 to 99 goes on
both doors and the roof, and the rotating bug shows it straight away.

## How to use it
- **◀ ▶** (keys, pad or the on-screen arrows) step by one and wrap round (99 → 0).
- **Hold** left/right or a ◀ ▶ button: after a moment it keeps stepping, faster after a second and a half.
- **RND** picks a random number. **✕** goes back to the colourway's own number.
- Pressing the row (Enter, click, tap) lets you type a number. With a controller it picks a random one.
- **DRIVE THESE COLOURS** saves the colours and the number together. BACK / Esc puts the saved ones back.
- The TRAIL menu's BUGGY row now reads e.g. `CHERRY BOMB · #7`.

## Each colourway's own number
Before this, every bug wore 27. Now each colourway has its own, used until the player picks one:
TANGERINE 27, LAGOON 11, LEMON DROP 3, CHERRY BOMB 13, NIGHT GRAPE 66, SANDSTORM 44, SUN-FADED 57,
QUICKSILVER 8 (it already had 8 in its bonnet roundel), DUNE RAID 21, MINT JULEP 58. A picked number stays
the same while you step through colourways.

## Where it shows
- The door plates and the roof plate, on every colourway.
- QUICKSILVER's bonnet roundel shows the chosen number too (two digits are squeezed to fit). It now reads
  from behind, like the roof number. The old "8" was drawn sideways, which didn't show because 8 looks the
  same either way.
- One-digit numbers sit centred, and a lone 1 is centred too. Two digits sit side by side as before.

## How it works (no new shapes, no new draw calls)
- The plates keep their old seven-segment digit style. Every stroke a number could use is laid on each plate
  once, cut into small flat tiles that never overlap, so nothing flickers. Choosing a number only recolours
  tiles between ink and the plate's colour. The geometry never changes, it's never rebuilt, and dents stay.
- The digits used to be tiny raised boxes. They're now flat tiles 6 mm off the plate. At this resolution the
  look is the same, and the number never changes the bug's triangle count.
- Saved as `settings.trailBuggyNumber` (null = the colourway's own). It lives in the normal settings, so it's
  already in BACK UP / RESTORE (`scripts/save-test.ts`: 9/9).
- Dev page: `buggy.html?number=0-99` (with `?livery=` or `?liveries`).
- Shared files touched lightly: `input.ts` / `gamepad.ts` can now report whether left/right is held. `main.ts`
  has the NUMBER row and a `hold` option for stepper rows (only this row uses it). Rally rows behave as before.
  `mode.ts`, `view.ts`, `track.ts` and `vehicle.ts` are untouched.

## Ghost and replays
- The ghost is a simplified shape with no plates. It still takes the chosen colours and isn't affected.
- Trail has no replays, so there was nothing to break.

## Checked
- Typecheck passes.
- Rally baselines byte-identical: era-check, tire-bench and crash-bench.
- Draw calls: no mesh or material was added. The number only rewrites texture coordinates in the existing trim
  part, so draw calls are unchanged by construction (not re-measured with the perf harness).
- In the browser, with screenshots in the shared notes folder under `wp7-number-shots/`:
  - TANGERINE 0, CHERRY BOMB 7, LEMON DROP 0, DUNE RAID 99, and QUICKSILVER 7 and 99 (doors, roof and
    roundel).
  - ULTRA LOW MINT JULEP 1 (centred).
  - Holding the key ran 28→38 in 1.2 s. Holding the mouse ran 27→18. RND, saving, reloading, and backing out
    without saving all worked.

## Left / notes
- Not driven in a run with a picked number. The in-run bug is the same model, and it reads the saved number
  when it's built.
- `.claude/launch.json` gained `rally-http-number` (port 5219) for this session's preview.
