# WP7 group D: looks and sound (hand-over)

Branch `claude/trail-wp7-looks`, on top of `trail/wp0` 9cb13cb. Playtest notes D1–D4 (docs/trail-mode-plan.md, WP7).

## What changed

**D1 · Dirt and wear on the Baja Bug** (`src/trail/buggyGrime.ts`, new; `buggy.ts`; hook in `retro.ts`)
- Painted like the rally cars' `weather()` pass in `cars/paint.ts`: paint grain, a dust film, wet mud low on the
  sides, spray thrown back off each tyre, caked fender lips, clods on the running boards, stone chips on the nose,
  scratches, dust on the engine lid and the tail, caked floor, muddy sidewalls and rims, mud in the tread.
- The bug's paint is a palette texture, so the dirt is a second, livery-free atlas (512×256, 256×128 on ULTRA LOW,
  made once and shared) reached through a second set of texture coordinates, `aGrime`. Each triangle is projected
  onto the view it faces (side, top, front, rear, floor); wheels get their own picture. The crew stays clean.
- `retroMaterial({ grime })`: opt-in `GRIME` define (like `LIFT`): mixes the dirt over the colour and dulls the gloss
  under it. Nothing else uses it. Works with every livery and `setColors()`; crash scuffs still show. No extra draw
  calls or triangles (the bug is 9838 triangles before and after).

**D2 · Tyre tracks** (`src/trail/tyreTracks.ts`, `view.ts`)
- Short patches with long gaps (in-game `gaps 0.58`, `patch 8 m`), each wheel coming and going a little on its own,
  strength varying along. No more long continuous lines.
- Some stretches are ruts: the shader tilts the ground normal across the strip (a groove, its walls, a lip of earth
  each side) and lights it from the sun, with fine tread ridges close up that fade out before they shimmer. Same flat
  strip, no new geometry. Rut share per landscape: desert 0.25, alpine 0.4, moor 0.7, jungle 0.85 (`RUTS` in view.ts).
- Blending changed from multiply to 2× multiply (grey = no change), so lips can be lighter than the ground.
- Still one mesh per piece; fewer triangles, since faded rows are not built. The menu scenes keep their own options
  and pick up the new shading.

**D3 · Cairns break into stones** (`src/trail/rubble.ts`, new; hook in `knock.ts`; `view.ts`)
- `KindSpec.breaks` (knock.ts): a kind with it is not thrown as one rigid body; knock.ts slows the car, sets the impact
  (thud), hides the standing copy and lists it as down (a restart stands it up), and the kind draws its own pieces.
  Rally kinds don't have it: their code path is unchanged.
- Kind `cairn` (r 0.45, h 1.25, mass 35 kg): about 5% of the car's speed, the same thud as a chevron board, no damage.
- `Rubble`: one InstancedMesh of 40 stones for the whole run (one draw call, and none while nothing is loose). A hit
  takes the 8 oldest: they fly on with the car, bounce, settle, lie 9 s and sink away. Updated from
  `TrailView.update` (its own clock); attached to the view's root and detached before the view is disposed.
- Trail physics changes there only: hitting a cairn now costs a little speed (cairns stood free before).

**D4 · Jumps and landings** (`src/sound/offroad.ts`, `scripts/offroad-audio-check.ts`)
- New `takeoff` event, once per jump, after 0.1 s with all wheels off: the coilovers topping out (a clack, a short
  knock and a ringing spring) and a swelling rush of air. Strength from speed and how fast it rose.
- Landings scale with sink speed (`landingFull` 9 m/s): a hop is a soft thud, a big one a deep, long hit with a
  crack, the front then the rear axle reaching the bump stops, a sub boom, the frame and loose things rattling, and
  dirt pattering down. The air whoosh starts sooner and is louder. Voice cap 10 → 14 (6 → 8 at 24 kHz).
- The engine already flares in the air (shared `audio.ts`, rally too): left as it is. `bugProfiles.ts` not touched.
- Audio check: take-offs added as a column; smooth road and whoops 0 take-offs, big jump 1 take-off and 1 landing.
  Not tuned by ear (the pane has no sound here): listen to a few jumps and adjust gains in `takeoff()` / `landing()`.

## Checks
- Typecheck passes. Rally baselines byte-identical: era-check, tire-bench, crash-bench, fingerprint 120.
- Trail fingerprint identical to before the change, `streaming mismatches: 0`. Offroad audio check: fails 0.
- Browser (buggy.html, Heather Tracks): dirt on all liveries, after a livery change and a crash; tyre tracks; a
  cairn hit at 58 km/h breaking into 8 stones. No console errors.

## Draw calls · thousands of triangles (mean of 6 points, HIGH, chase camera)
Measured in the browser pane (hidden, so no frame times), every render pass of a frame counted.

| | Dune Run (desert) | Heather Tracks (moor) | Mud and Vines (jungle) |
|---|---|---|---|
| desktop 1024×768, before → after | 171 → 170 · 338 → 332 | 107 → 107 · 212 → 206 | 232 → 232 · 1454 → 1452 |
| phone 375×812, before → after | 156 → 155 · 312 → 307 | 92 → 92 · 177 → 172 | 193 → 193 · 1231 → 1229 |

Loose stones add one call only while some are lying about.

## Left / for later
- Sounds by ear (see D4). The dirt is static, like the rally cars' (it doesn't build up during a run).
- `.claude/launch.json` was given a `rally-looks` entry on port 5193 for this session; not committed.
- If the HUD session removes route flags (A6), `dressPiece` in view.ts is touched by both: the cairn lines are next
  to `buildFlags`.
