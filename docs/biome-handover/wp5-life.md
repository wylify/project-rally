# WP5: life and effects (petals, birds, a train, sparks, cranes, sound)

Branch `claude/biomes-wp5-1236bb` (after WP4). Not merged, not pushed. Older landscapes are untouched: everything
below is gated on the land having a `family`, on spring in a blossom land, or on the feature being present.
Every random roll is a `stream(seed, SALT)` with a new salt (`0x7e3b9a15` petals, `0x2c9f41d7` birds,
`0x61b8e3a5` train, `0x4d17c92b` sparks); no existing generator is drawn from.

## What exists

| File | What |
| --- | --- |
| `src/petals.ts` | `Petals`: one instanced mesh (a camera-facing quad per petal; flat on the ground once laid), motion on the CPU. Spawns only from crowns within 60 m of the camera: roadside sakura of the land's own scatter (`obstaclesNear`, species from `o.sp` on endless roads, and for stages the same hash stageMesh uses to pick one) plus the sakura the Japan set pieces plant (`Nippon.crownsNear`). Falls 0.4–0.9 m/s on the wind of `precip.ts` (`RAIN_DRIFT`, gusting like the trees' sway) with a flutter, lies a few seconds, fades. `kick()` lifts petals near a wheel (called from the dust loop in `main.ts`, with the wheel's contact point). Budgets: 1500 on HIGH, 500 on LOW and on touch devices, none on ULTRA LOW (`setQuality`). Rain 40 %, snow none; hidden under roofs like the precip. Light and fog come from `retroUniforms`, so petals follow the time of day. |
| `src/era2Life.ts` | `Era2Life`: **birds** (pigeons by towns and in halls, gulls on the Docklands quay) as three instanced meshes (body, two wings), perched in flocks that lift off when the car comes within 15 m (more at speed), flap, climb and fly away (hall birds stay under the roof for 3 s and leave along the road); none at night. **A freight train** (loco and 9–15 wagons, two draw calls) on a railway line 88–150 m off the road (side and distance picked for the smoothest, driest ground), with ballast, sleepers and rails in a ribbon rebuilt every 400 m; one every 60–120 s, 13–19 m/s, either way. It runs beside the road and never crosses it. **Sparks** (one Points object, additive) from a small machine in steelworks halls (and half of scrapyard halls) at night: bursts that bounce on the floor; the two nearest sources within 220 m. |
| `src/industry*.ts` | **Cranes turn.** `Fx.swing` collects the turning parts of a crane (cab, jib, counterweight, hook, cable, magnet) drawn about the mast axis (`industryParts.ts`); `Industry.build` makes one mesh per crane (the town kit's lit material) and `tick` swings it ±0.45–1 rad with a 50–95 s period while the camera is within 420 m. Jib cranes of the Docklands quay (`industryHarbour.ts`) and the magnet cranes of scrapyards (`industryTown.ts`, `crane` prop). Gantry cranes stay still. |
| `src/railClank.ts` | `RailClank`: each wheel rings once as it climbs onto a rail head (`railBump` over `yards.rails`), as loud as the car is fast. |
| `src/sound/world.ts`, `src/audio.ts`, `src/sound/trackside.ts` | `WorldSound.clank` (two inharmonic pings plus a tick), `WorldSound.boom` (a hollow drum: falling sine, ring, thump); both go out through the crash bus, so they echo. `Echo.hollow` (0 unless `TracksideFrame.covered`): a third convolver send with a short, dull, dense impulse, made the first time a hall is entered and so costing nothing elsewhere; set by `main.ts` when `stage.yards` has halls or sheds and `ceilingAt` is finite at the car. |
| Boom triggers | cones: `KindSpec.boom` on the `cone` knock kind (`knock.boom`, read and cleared each physics step in `main.ts`); barrels: `Obstacle.boom` set on the colliders of `barrel` props in `townKit.kitColliders`, found by `main.ts` on a hard impact (>2) within 3.1 m of the car, only where `stage.yards` exists. |
| Small shared edits | `setpieces.ts` `forEachBuilt`; `nippon.ts` records crowns per stretch (`NBuilt.crowns`) and `crownsNear`; `precip.ts` exports `RAIN_DRIFT` / `SNOW_DRIFT` (the shader source is unchanged: same numbers); `stage.ts` `Obstacle.boom`; `main.ts` wiring (petals, era2Life, clank, boom, `game.petals`, `game.era2Life`, `game.audio`). |

## Checks

- `tsc --noEmit` clean; `scripts/era2-check.ts 6`: fails 0.
- Baselines (as `wp0-foundation.md`): era check bad 0, moved 0 (output identical to the branch head's); tyre bench on the first 16 landscapes, crash bench and trail fingerprint identical; the 120-seed fingerprint with random builds and endless rows on the first 16 landscapes (temporary copy in `scripts/`, deleted): 0 diff lines against `docs/baselines/fingerprint-120.txt`.
- Browser (rally-http-cached copy on its own port):
  - Sakura Valley in spring: petals fall under the avenue trees and the roadside sakura, are pink in daylight; endless seed 99.
  - Rust Yards: train on its line over hilly ground; steelworks hall at night with the machine and its sparks; Docklands: jib crane over the quay, gulls on the quay edge that lift off when the car is brought close.
  - Console: no errors from the new code (only the dev server's "beforeunload" notes from page reloads).
- Cost (wp7 perf harness, desktop and a 375x812 phone viewport):
  - Petals, 60 crowns around the camera, the cap reached (1500 on desktop, 500 on the phone): `update` 0.09 ms a frame, `kick` 0.002 ms, **+1 draw call**, no extra triangles worth naming (2 per petal).
  - `Era2Life` (birds, rail ribbon, train): 0.02–0.06 ms a frame, **+4 draw calls** (+2 while a train runs, +2 for sparks at night).
  - Crane swing: one extra mesh per crane (the cab and jib used to be part of the merged stretch mesh): +1 draw call per crane in view.

## Not done / open

- **Steam drift** (onsen river, WP4's): not touched; it already drifts with its own cheap wind.
- Birds are not heard (no cooing, no gull cries), and the train has no sound or horn; a distant rumble would be cheap in `trackside.ts`.
- The train rides a ribbon track at its own offset: it does not follow plots, so a house in its path would stand through it. The offset picker avoids water and rough ground only; the 88 m minimum keeps it clear of nearly every plot row. On Docklands it may run along the shore on the inland side.
- Petals under the background forest (the stage's scatter that is not in the obstacle list) and under garden trees of the town kit are not made: only trees beside the road and the avenue's.
- Boom of barrels relies on the hit being found near the car after the fact (an impact > 2 with a boomed obstacle within 3.1 m); a barrel knocked while a wall is hit at the same moment also booms.
- The hollow echo's level was set by ear in the code, not heard; check it in the hall of `seed:4+B16E2` (index ~1700) and a rock shed. Sparks and wheel clanks were not heard either (no audio in the test browser); call `game.audio.clank(1, 0)` and `game.audio.boom(1)` after a first click to hear them.
- `.claude/launch.json` carries a local `wp5-life` entry (port 5233), not committed.
